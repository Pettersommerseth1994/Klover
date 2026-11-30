"""Bygger kundelistene til regnskapsførere og revisorer (D1-databasen «klover-mcp») fra Enhetsregisteret.

Hver virksomhet har regnskapsfører og revisor registrert som roller. Ved å snu rollene får vi alle kundene et
regnskapsbyrå eller revisjonsselskap har. Alt er åpne data (NLOD) fra Brønnøysundregistrene.

Laster ned (til data/roller/raw/, ignorert av Git):
    https://data.brreg.no/enhetsregisteret/api/roller/totalbestand   alle roller i alle virksomheter (ca. 130 MB, gzip)
    https://data.brreg.no/enhetsregisteret/api/enheter/lastned        alle hovedenheter (ca. 210 MB, gzip)

Bare roller der regnskapsføreren eller revisoren er en virksomhet tas med. Personer lagres ikke, og ingen
fødselsdatoer eller personnavn fra rollefilen lagres. Kundene er virksomheter med navn slik de står i registeret.

Skriver:
    data/roller/regnskapskunder.db   SQLite-kopi for testing
    data/roller/d1/*.sql              samme data som SQL, for import til D1

Kjør:  python3 scripts/bygg_regnskapskunder.py
Importer lokalt (fra rotmappen, én fil om gangen):
    for f in data/roller/d1/*.sql; do npx wrangler d1 execute klover-mcp --local -c mcp/wrangler.dev.toml --persist-to proxy/.wrangler/state --file "$f"; done
"""
import datetime, glob, json, os, sqlite3, sys, time, urllib.request

sys.path.insert(0, os.path.dirname(__file__))
from enheter_kompakt import stream  # leser store JSON-lister ett objekt om gangen

ROOT = os.path.join(os.path.dirname(__file__), "..")
DIR = os.path.join(ROOT, "data", "roller")
RAW, SQLDIR, DB = os.path.join(DIR, "raw"), os.path.join(DIR, "d1"), os.path.join(DIR, "regnskapskunder.db")
ROLLER_URL = "https://data.brreg.no/enhetsregisteret/api/roller/totalbestand"
ENHETER_URL = "https://data.brreg.no/enhetsregisteret/api/enheter/lastned"
ENHETER_ACCEPT = "application/vnd.brreg.enhetsregisteret.enhet.v2+gzip;charset=UTF-8"
ROLLE = {"REGN": "R", "REVI": "V"}  # R = regnskapsfører, V = revisor
MAX_STMT = 90_000

SCHEMA = """
DROP TABLE IF EXISTS regnkunde;
DROP TABLE IF EXISTS regnbyraa;
DROP TABLE IF EXISTS regnkunde_meta;
CREATE TABLE regnkunde (byraa TEXT NOT NULL, rolle TEXT NOT NULL, klient TEXT NOT NULL, dato TEXT,
  navn TEXT NOT NULL, form TEXT, knr TEXT, nace TEXT, ans INTEGER, status TEXT,
  PRIMARY KEY (byraa, rolle, klient)) WITHOUT ROWID;
CREATE TABLE regnbyraa (orgnr TEXT NOT NULL, rolle TEXT NOT NULL, navn TEXT NOT NULL, form TEXT, godkjenning TEXT, knr TEXT,
  kunder INTEGER NOT NULL, PRIMARY KEY (orgnr, rolle)) WITHOUT ROWID;
CREATE TABLE regnkunde_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
"""
INDEXES = """
CREATE INDEX regnkunde_knr ON regnkunde (rolle, knr, byraa);
CREATE INDEX regnkunde_nace ON regnkunde (rolle, nace, byraa);
CREATE INDEX regnkunde_klient ON regnkunde (klient);
CREATE INDEX regnbyraa_kunder ON regnbyraa (rolle, kunder);
CREATE INDEX regnbyraa_knr ON regnbyraa (rolle, knr, kunder);
"""


def hent(url, navn, accept=None):
    """Laster ned på nytt hvis filen er eldre enn tolv timer. Brreg bryter av og til forbindelsen, så vi prøver flere ganger."""
    os.makedirs(RAW, exist_ok=True)
    path = os.path.join(RAW, navn)
    if os.path.exists(path) and time.time() - os.path.getmtime(path) < 12 * 3600:
        print(f"Bruker nedlastingen fra i dag: {navn}, {os.path.getsize(path) / 1e6:.0f} MB", flush=True)
        return path
    headers = {"User-Agent": "Mozilla/5.0 (compatible; dataimport)"}
    if accept:
        headers["Accept"] = accept
    for forsok in range(1, 6):
        tmp = path + ".del"
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=300) as r, open(tmp, "wb") as f:
                while True:
                    b = r.read(1 << 20)
                    if not b:
                        break
                    f.write(b)
            import gzip
            with gzip.open(tmp) as g:  # sjekker at filen er hel
                while g.read(1 << 24):
                    pass
            os.replace(tmp, path)
            print(f"Hentet {navn}: {os.path.getsize(path) / 1e6:.0f} MB", flush=True)
            return path
        except Exception as e:
            print(f"Forsøk {forsok} på {navn} feilet: {e}", flush=True)
            time.sleep(20)
    raise SystemExit(f"Klarte ikke å laste ned {navn}")


def les_enheter(path):
    """Organisasjonsnummer -> det kundelistene trenger om virksomheten."""
    t0, ut = time.time(), {}
    for e in stream(path):
        adr = e.get("forretningsadresse") or e.get("postadresse") or {}
        status = "Konkurs" if e.get("konkurs") else "Under tvangsavvikling" if e.get("underTvangsavviklingEllerTvangsopplosning") \
            else "Under avvikling" if e.get("underAvvikling") else None
        ut[e["organisasjonsnummer"]] = (
            e.get("navn") or "", (e.get("organisasjonsform") or {}).get("kode"), adr.get("kommunenummer"),
            (e.get("naeringskode1") or {}).get("kode"), e.get("antallAnsatte"), status,
        )
    print(f"Lest {len(ut):,} enheter ({time.time() - t0:.0f} s)", flush=True)
    return ut


def les_roller(path, enheter):
    t0, kunder, byraa, n, uten_enhet, personer, ukjent = time.time(), [], {}, 0, 0, 0, 0
    for o in stream(path):
        n += 1
        klient = o.get("organisasjonsnummer")
        for g in o.get("rollegrupper") or []:
            rolle = ROLLE.get((g.get("type") or {}).get("kode"))
            if not rolle:
                continue
            for r in g.get("roller") or []:
                if r.get("avregistrert") or r.get("fratraadt"):
                    continue
                e = r.get("enhet")
                if not e:
                    personer += 1  # regnskapsfører eller revisor som er en person: lagres ikke
                    continue
                if e.get("erSlettet"):
                    continue
                k = enheter.get(klient)
                if not k:
                    ukjent += 1  # kunden finnes ikke blant hovedenhetene (slettet eller underenhet)
                    continue
                b = e.get("organisasjonsnummer")
                kunder.append((b, rolle, klient, g.get("sistEndret"), *k))
                rec = byraa.setdefault((b, rolle), [" ".join(e.get("navn") or []), (e.get("organisasjonsform") or {}).get("kode"),
                                                     e.get("godkjenningsstatus"), (enheter.get(b) or (None, None, None))[2], 0])
                rec[4] += 1
        if n % 250_000 == 0:
            print(f"{n:,} virksomheter med roller ({time.time() - t0:.0f} s)", flush=True)
    print(f"Lest roller for {n:,} virksomheter: {len(kunder):,} kundeforhold, {len(byraa):,} byråer. "
          f"Hoppet over {personer:,} personer og {ukjent:,} kunder som ikke er hovedenheter ({time.time() - t0:.0f} s)", flush=True)
    return kunder, byraa


def sql_val(v):
    if v is None:
        return "NULL"
    if isinstance(v, int):
        return str(v)
    return "'" + str(v).replace("'", "''") + "'"


def main():
    t0 = time.time()
    enheter = les_enheter(hent(ENHETER_URL, "enheter.json.gz", ENHETER_ACCEPT))
    kunder, byraa = les_roller(hent(ROLLER_URL, "roller.json.gz"), enheter)
    del enheter
    antall = {r: sum(1 for k in kunder if k[1] == r) for r in "RV"}
    if antall["R"] < 300_000 or antall["V"] < 100_000:
        raise SystemExit(f"For få kundeforhold ({antall}), avbryter uten å skrive noe")
    byraa_rader = [(b, r, *v) for (b, r), v in byraa.items()]
    meta = {"hentet": datetime.date.today().isoformat(), "regnskapsforer": antall["R"], "revisor": antall["V"], "byraaer": len(byraa_rader)}

    os.makedirs(SQLDIR, exist_ok=True)
    for f in glob.glob(os.path.join(SQLDIR, "*.sql")):
        os.remove(f)
    if os.path.exists(DB):
        os.remove(DB)
    con = sqlite3.connect(DB)
    con.executescript(SCHEMA)
    con.executemany("INSERT OR REPLACE INTO regnkunde VALUES (?,?,?,?,?,?,?,?,?,?)", kunder)
    con.executemany("INSERT OR REPLACE INTO regnbyraa VALUES (?,?,?,?,?,?,?)", byraa_rader)
    con.execute("INSERT INTO regnkunde_meta VALUES ('meta', ?)", (json.dumps(meta),))
    con.executescript(INDEXES)
    con.commit()
    con.close()

    # Dataene lastes inn i nye tabeller (_ny) og byttes inn til slutt, så MCP-en aldri ser en halv tabell
    ny = SCHEMA
    for t in ("regnkunde_meta", "regnbyraa", "regnkunde"):
        ny = ny.replace(f"EXISTS {t};", f"EXISTS {t}_ny;").replace(f"TABLE {t} (", f"TABLE {t}_ny (")
    filnr, buf, size = 0, [ny], len(ny)

    def skriv():
        nonlocal filnr, buf, size
        if buf:
            with open(os.path.join(SQLDIR, f"{filnr:03d}.sql"), "w", encoding="utf-8") as fo:
                fo.write("\n".join(buf) + "\n")
            filnr += 1
            buf, size = [], 0

    def inserts(tabell, rader):
        nonlocal size
        seen, stmt, slen = set(), [], 0
        for row in rader:
            nokkel = row[:3] if tabell == "regnkunde_ny" else row[:2]
            if nokkel in seen:
                continue
            seen.add(nokkel)
            v = "(" + ",".join(sql_val(x) for x in row) + ")"
            if slen + len(v) > MAX_STMT:
                s = f"INSERT INTO {tabell} VALUES " + ",".join(stmt) + ";"
                buf.append(s); size += len(s); stmt, slen = [], 0
                if size > 4_000_000:
                    skriv()
            stmt.append(v); slen += len(v) + 1
        if stmt:
            s = f"INSERT INTO {tabell} VALUES " + ",".join(stmt) + ";"
            buf.append(s); size += len(s)

    inserts("regnkunde_ny", kunder)
    inserts("regnbyraa_ny", byraa_rader)
    buf.append(f"INSERT INTO regnkunde_meta_ny VALUES ('meta', {sql_val(json.dumps(meta))});")
    buf.append("DROP TABLE IF EXISTS regnkunde; ALTER TABLE regnkunde_ny RENAME TO regnkunde;\n"
               "DROP TABLE IF EXISTS regnbyraa; ALTER TABLE regnbyraa_ny RENAME TO regnbyraa;\n"
               "DROP TABLE IF EXISTS regnkunde_meta; ALTER TABLE regnkunde_meta_ny RENAME TO regnkunde_meta;")
    buf.append(INDEXES)
    skriv()
    print(f"Ferdig: {meta}. Skrev {filnr} SQL-filer til {SQLDIR} ({time.time() - t0:.0f} s)")


if __name__ == "__main__":
    main()
