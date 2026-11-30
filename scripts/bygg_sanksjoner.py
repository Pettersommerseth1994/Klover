"""Bygger sanksjonsdatabasen (tabellene i D1-databasen «klover-mcp») fra de offisielle sanksjonslistene.

Laster ned (til data/sanksjoner/raw/, ignorert av Git):
    EU    Konsolidert liste over finansielle sanksjoner (FSF), Europakommisjonen
    FN    Sikkerhetsrådets konsoliderte liste
    UK    UK Sanctions List, FCDO (Open Government Licence v3.0)
    OFAC  SDN-lista og den konsoliderte lista (non-SDN), US Treasury
Norge har ingen egen samlet liste og følger i hovedsak EU (forskriftene står på Lovdata).

Skriver:
    data/sanksjoner/sanksjoner.db    SQLite-kopi for testing
    data/sanksjoner/d1/*.sql          samme data som SQL, for import til D1

Tabeller:
    sanksjon       én rad per oppføring: liste, type, navn, alias, fødselsår, nasjonalitet, program, dato for oppføring
    sanksjon_tok   ett ord per rad fra alle navn og alias (normalisert), så navnesøket er raskt
    sanksjon_meta  når hver liste ble hentet og hvor mange oppføringer den har

Kjør:  python3 scripts/bygg_sanksjoner.py
Importer lokalt (fra rotmappen, én fil om gangen):
    for f in data/sanksjoner/d1/*.sql; do npx wrangler d1 execute klover-mcp --local -c mcp/wrangler.dev.toml --persist-to proxy/.wrangler/state --file "$f"; done
"""
import datetime, glob, json, os, re, sqlite3, time, unicodedata, urllib.request
import xml.etree.ElementTree as ET

ROOT = os.path.join(os.path.dirname(__file__), "..")
DIR = os.path.join(ROOT, "data", "sanksjoner")
RAW, SQLDIR, DB = os.path.join(DIR, "raw"), os.path.join(DIR, "d1"), os.path.join(DIR, "sanksjoner.db")
MAX_STMT = 90_000  # D1 tåler maks 100 kB per SQL-setning

KILDER = {
    "EU": "https://webgate.ec.europa.eu/fsd/fsf/public/files/xmlFullSanctionsList_1_1/content?token=dG9rZW4tMjAxNw",
    "FN": "https://scsanctions.un.org/resources/xml/en/consolidated.xml",
    "UK": "https://sanctionslist.fcdo.gov.uk/docs/UK-Sanctions-List.xml",
    "OFAC": "https://sanctionslistservice.ofac.treas.gov/api/PublicationPreview/exports/SDN.XML",
    "OFAC-CONS": "https://sanctionslistservice.ofac.treas.gov/api/PublicationPreview/exports/CONSOLIDATED.XML",
}

SCHEMA = """
DROP TABLE IF EXISTS sanksjon;
DROP TABLE IF EXISTS sanksjon_tok;
DROP TABLE IF EXISTS sanksjon_meta;
CREATE TABLE sanksjon (id TEXT PRIMARY KEY, liste TEXT NOT NULL, ref TEXT, type TEXT, navn TEXT NOT NULL, alias TEXT, fodt TEXT, land TEXT, program TEXT, oppfort TEXT) WITHOUT ROWID;
CREATE TABLE sanksjon_tok (tok TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY (tok, id)) WITHOUT ROWID;
CREATE TABLE sanksjon_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
"""

# Samme normalisering som mcp/src/sanksjoner.js: små bokstaver, uten aksenter, æ/ø/å som ae/o/a
FOLD = str.maketrans({"æ": "ae", "ø": "o", "å": "a", "ß": "ss", "œ": "oe", "ł": "l", "đ": "d", "ð": "d", "þ": "th", "ı": "i"})
# Ord som ikke skiller navn fra hverandre: selskapsformer og småord
STOPP = set("as asa ab oy ltd llc llp lp plc inc co corp company limited gmbh ag sa sarl srl spa bv nv ooo oao zao pao jsc pjsc cjsc ojsc fze fzco the of and for og "
            "joint stock liability public open closed obshchestvo ogranichennoy ogranichennoi otvetstvennostyu otvetstvennostiu aktsionernoe publichnoe zakrytoe otkrytoe kompaniya".split())


def normer(s):
    s = unicodedata.normalize("NFKD", (s or "").lower().translate(FOLD))
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]", " ", s)).strip()


def ord_i(s):
    return [t for t in normer(s).split() if len(t) >= 2 and t not in STOPP]


def latinsk(s):
    return bool(s) and sum(c.isascii() for c in s) >= 0.8 * len(s.replace(" ", "") or "x")


def aar_i(*tekster):
    return sorted({int(m) for t in tekster if t for m in re.findall(r"\b(19\d\d|20[0-2]\d)\b", str(t))})


def hent(navn, url):
    os.makedirs(RAW, exist_ok=True)
    path = os.path.join(RAW, f"{navn}.xml")
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; dataimport)"})
    with urllib.request.urlopen(req, timeout=300) as r, open(path, "wb") as f:
        while True:
            b = r.read(1 << 20)
            if not b:
                break
            f.write(b)
    print(f"Hentet {navn}: {os.path.getsize(path) / 1e6:.1f} MB", flush=True)
    return path


def lokal(tag):
    return tag.rsplit("}", 1)[-1]


def barn(el, navn):
    return [c for c in el if lokal(c.tag) == navn]


def tekst(el, navn):
    for c in el.iter():
        if lokal(c.tag) == navn and (c.text or "").strip():
            return c.text.strip()
    return None


def alle_tekster(el, navn):
    return [c.text.strip() for c in el.iter() if lokal(c.tag) == navn and (c.text or "").strip()]


def elementer(path, navn):
    """Går gjennom filen ett element om gangen, så store filer ikke må ligge i minnet."""
    for _, el in ET.iterparse(path, events=("end",)):
        if lokal(el.tag) == navn:
            yield el
            el.clear()


TYPE = {"person": "Person", "individual": "Person", "enterprise": "Enhet", "entity": "Enhet", "ship": "Fartøy", "vessel": "Fartøy", "aircraft": "Fly"}


def eu(path):
    for e in elementer(path, "sanctionEntity"):
        st = barn(e, "subjectType")
        typ = TYPE.get((st[0].get("code") if st else "").lower(), "Enhet")
        navn = [a.get("wholeName") for a in barn(e, "nameAlias") if a.get("wholeName")]
        sterk = [a.get("wholeName") for a in barn(e, "nameAlias") if a.get("wholeName") and a.get("strong") == "true"]
        fodt = aar_i(*[b.get("birthdate") or b.get("year") for b in barn(e, "birthdate")])
        land = sorted({c.get("countryIso2Code") for c in barn(e, "citizenship") if c.get("countryIso2Code") and c.get("countryIso2Code") != "00"})
        reg = barn(e, "regulation")
        yield dict(ref=e.get("euReferenceNumber") or e.get("logicalId"), id=f"EU:{e.get('logicalId')}", type=typ,
                   navn=(sterk or navn or ["?"])[0], alias=navn, fodt=fodt, land=land,
                   program=", ".join(sorted({r.get("programme") for r in reg if r.get("programme")})), oppfort=e.get("designationDate"))


def fn(path):
    for kind in ("INDIVIDUAL", "ENTITY"):
        for e in elementer(path, kind):
            deler = [tekst(e, k) for k in ("FIRST_NAME", "SECOND_NAME", "THIRD_NAME", "FOURTH_NAME")]
            hoved = " ".join(d for d in deler if d)
            alias = [a for a in alle_tekster(e, "ALIAS_NAME")]
            fodt = aar_i(*alle_tekster(e, "DATE"), *alle_tekster(e, "YEAR"), *alle_tekster(e, "FROM_YEAR"))
            yield dict(ref=tekst(e, "REFERENCE_NUMBER"), id=f"FN:{tekst(e, 'DATAID')}", type="Person" if kind == "INDIVIDUAL" else "Enhet",
                       navn=hoved or (alias or ["?"])[0], alias=[hoved] + alias, fodt=fodt if kind == "INDIVIDUAL" else [],
                       land=sorted(set(alle_tekster(barn(e, "NATIONALITY")[0], "VALUE"))) if barn(e, "NATIONALITY") else [],
                       program=tekst(e, "UN_LIST_TYPE"), oppfort=tekst(e, "LISTED_ON"))


def uk(path):
    for e in elementer(path, "Designation"):
        navn, hoved = [], None
        for n in e.iter():
            if lokal(n.tag) != "Name":
                continue
            deler = [tekst(n, f"Name{i}") for i in range(1, 7)]
            full = " ".join(d for d in deler if d)
            if full:
                navn.append(full)
                if tekst(n, "NameType") == "Primary Name" and not hoved:
                    hoved = full
        dato = tekst(e, "DateDesignated")
        if dato and re.match(r"\d\d/\d\d/\d{4}", dato):
            dato = f"{dato[6:10]}-{dato[3:5]}-{dato[0:2]}"
        yield dict(ref=tekst(e, "UniqueID"), id=f"UK:{tekst(e, 'UniqueID')}", type=TYPE.get((tekst(e, "IndividualEntityShip") or "").lower(), "Enhet"),
                   navn=hoved or (navn or ["?"])[0], alias=navn, fodt=aar_i(*alle_tekster(e, "DOB")),
                   land=sorted(set(alle_tekster(e, "Nationality"))), program=tekst(e, "RegimeName"), oppfort=dato)


def ofac(path, liste):
    for e in elementer(path, "sdnEntry"):
        hoved = " ".join(x for x in (tekst(e, "firstName"), tekst(e, "lastName")) if x)
        alias = [hoved]
        for a in e.iter():
            if lokal(a.tag) == "aka":
                alias.append(" ".join(x for x in ((a.find("{*}firstName").text if a.find("{*}firstName") is not None else None),
                                                  (a.find("{*}lastName").text if a.find("{*}lastName") is not None else None)) if x))
        yield dict(ref=tekst(e, "uid"), id=f"{liste}:{tekst(e, 'uid')}", type=TYPE.get((tekst(e, "sdnType") or "").lower(), "Enhet"),
                   navn=hoved or "?", alias=alias, fodt=aar_i(*alle_tekster(e, "dateOfBirth")),
                   land=sorted(set(alle_tekster(e, "country"))) if False else sorted({c for n in e.iter() if lokal(n.tag) == "nationality" for c in [tekst(n, "country")] if c}),
                   program=", ".join(sorted(set(alle_tekster(e, "program")))), oppfort=None)


def sql_val(v):
    if v is None:
        return "NULL"
    return "'" + str(v).replace("'", "''") + "'"


def main():
    t0 = time.time()
    paths = {k: hent(k, url) for k, url in KILDER.items()}
    poster = []
    tellere = {}
    for liste, gen in (("EU", eu(paths["EU"])), ("FN", fn(paths["FN"])), ("UK", uk(paths["UK"])),
                       ("OFAC", ofac(paths["OFAC"], "OFAC")), ("OFAC", ofac(paths["OFAC-CONS"], "OFAC-CONS"))):
        for p in gen:
            # Bare navn med latinske bokstaver kan treffe norske navn; like alias slås sammen
            seen, alias = set(), []
            for a in [p["navn"]] + p["alias"]:
                n = normer(a)
                if a and latinsk(a) and n and n not in seen:
                    seen.add(n)
                    alias.append(a.strip())
            if not alias:
                continue
            p.update(liste=liste, navn=alias[0], alias=alias[1:40])
            poster.append(p)
            tellere[liste] = tellere.get(liste, 0) + 1
    print(f"Lest {len(poster):,} oppføringer: {tellere} ({time.time() - t0:.0f} s)", flush=True)
    # Stopp før noe skrives hvis en liste ikke ble lest riktig (for eksempel endret format hos kilden)
    for liste, minst in (("EU", 4000), ("FN", 500), ("UK", 4000), ("OFAC", 12000)):
        if tellere.get(liste, 0) < minst:
            raise SystemExit(f"For få oppføringer fra {liste} ({tellere.get(liste, 0)}), avbryter uten å skrive noe")

    os.makedirs(SQLDIR, exist_ok=True)
    for f in glob.glob(os.path.join(SQLDIR, "*.sql")):
        os.remove(f)
    if os.path.exists(DB):
        os.remove(DB)
    con = sqlite3.connect(DB)
    con.executescript(SCHEMA)
    rows, toks = [], set()
    for p in poster:
        rows.append((p["id"], p["liste"], p["ref"], p["type"], p["navn"], json.dumps(p["alias"], ensure_ascii=False) if p["alias"] else None,
                     json.dumps(p["fodt"]) if p["fodt"] else None, ", ".join(p["land"]) or None, p["program"], p["oppfort"]))
        for a in [p["navn"]] + p["alias"]:
            for t in ord_i(a):
                toks.add((t, p["id"]))
    con.executemany("INSERT OR REPLACE INTO sanksjon VALUES (?,?,?,?,?,?,?,?,?,?)", rows)
    con.executemany("INSERT OR IGNORE INTO sanksjon_tok VALUES (?,?)", sorted(toks))
    meta = {"hentet": datetime.date.today().isoformat(), "antall": tellere, "kilder": {k: v.split("?")[0] for k, v in KILDER.items()}}
    con.execute("INSERT INTO sanksjon_meta VALUES ('meta', ?)", (json.dumps(meta, ensure_ascii=False),))
    con.commit()
    print(f"SQLite: {len(rows):,} oppføringer, {len(toks):,} ord ({time.time() - t0:.0f} s)", flush=True)

    # SQL-filer for D1: dataene lastes inn i nye tabeller (_ny) og byttes inn til slutt, så MCP-en aldri ser en halv liste
    ny = SCHEMA.replace("sanksjon_meta", "sanksjon_meta_ny").replace("sanksjon_tok", "sanksjon_tok_ny").replace("TABLE sanksjon ", "TABLE sanksjon_ny ").replace("EXISTS sanksjon;", "EXISTS sanksjon_ny;")
    filnr, buf, size = 0, [ny], len(ny)

    def skriv():
        nonlocal filnr, buf, size
        if buf:
            with open(os.path.join(SQLDIR, f"{filnr:03d}.sql"), "w", encoding="utf-8") as f:
                f.write("\n".join(buf) + "\n")
            filnr += 1
            buf, size = [], 0

    for tabell, kolonner, data in (("sanksjon_ny", 10, rows), ("sanksjon_tok_ny", 2, sorted(toks)), ("sanksjon_meta_ny", 2, [("meta", json.dumps(meta, ensure_ascii=False))])):
        stmt, slen = [], 0
        for r in data:
            v = "(" + ",".join(sql_val(x) for x in r) + ")"
            if slen + len(v) > MAX_STMT:
                s = f"INSERT INTO {tabell} VALUES " + ",".join(stmt) + ";"
                buf.append(s); size += len(s); stmt, slen = [], 0
                if size > 4_000_000:
                    skriv()
            stmt.append(v); slen += len(v) + 1
        if stmt:
            s = f"INSERT INTO {tabell} VALUES " + ",".join(stmt) + ";"
            buf.append(s); size += len(s)
    buf.append("""DROP TABLE IF EXISTS sanksjon; ALTER TABLE sanksjon_ny RENAME TO sanksjon;
DROP TABLE IF EXISTS sanksjon_tok; ALTER TABLE sanksjon_tok_ny RENAME TO sanksjon_tok;
DROP TABLE IF EXISTS sanksjon_meta; ALTER TABLE sanksjon_meta_ny RENAME TO sanksjon_meta;""")
    skriv()
    print(f"Skrev {filnr} SQL-filer til {SQLDIR} ({time.time() - t0:.0f} s)")


if __name__ == "__main__":
    main()
