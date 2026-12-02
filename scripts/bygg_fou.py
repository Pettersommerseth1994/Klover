"""Bygger tabellen fou i D1-databasen «klover-mcp»: forskningsprosjekter norske selskaper har fått penger til.

Laster ned:
    Forskningsrådet  søknadene og prosjektene (datasets/soknader2/dataset.csv i github.com/Forskningsradet/open-data,
                     NLOD 2.0). Bare prosjekter som har fått bevilgning (fasene Bevilgning og Avsluttet), med
                     organisasjonsnummeret til prosjektansvarlig. Personlige stipend og prosjektlederens navn er ikke med.
    EU (CORDIS)      prosjektene og deltakerne i Horisont 2020 og Horisont Europa (Europakommisjonen, fritt gjenbruk med
                     kildeangivelse). Bare norske deltakere med momsnummer på formen NO<organisasjonsnummer>MVA.
Beløpene er tildelt beløp for hele prosjektperioden i kroner (Forskningsrådet) og EU-bidraget til deltakeren i euro (EU).

Brukes av forskningsmidler i MCP-en og Kløver Dashboard (mcp/src/fou.js).

Skriver:
    data/fou/d1/*.sql   tabellene fou og fou_meta, for import til D1 (én fil om gangen, i rekkefølge)

Tabell fou: id, kilde (forskningsradet, h2020 eller horisont_europa), orgnr, prosjekt, akronym, tittel, program (aktiviteten
hos Forskningsrådet, ordningen i EU), type (søknadstypen hos Forskningsrådet, som Innovasjonsprosjekt), rolle, fra, til, status, belop, valuta, mottaker (navnet hos kilden)

Kjør:  python3 scripts/bygg_fou.py
Importer lokalt (fra rotmappen, én fil om gangen):
    for f in data/fou/d1/*.sql; do npx wrangler d1 execute klover-mcp --local -c mcp/wrangler.dev.toml --persist-to proxy/.wrangler/state --file "$f"; done
"""
import csv, io, json, os, re, time, urllib.request, zipfile

ROOT = os.path.join(os.path.dirname(__file__), "..")
DIR = os.path.join(ROOT, "data", "fou")
SQLDIR = os.path.join(DIR, "d1")
NFR = "https://raw.githubusercontent.com/Forskningsradet/open-data/main/datasets/soknader2/dataset.csv"
CORDIS = {"horisont_europa": "https://cordis.europa.eu/data/cordis-HORIZONprojects-csv.zip",
          "h2020": "https://cordis.europa.eu/data/cordis-h2020projects-csv.zip"}
MAX_STMT = 90_000
MAX_FIL = 4_000_000
ROLLE = {"coordinator": "Koordinator", "participant": "Deltaker", "partner": "Partner", "associatedPartner": "Assosiert partner",
         "thirdParty": "Tredjepart", "internationalPartner": "Internasjonal partner"}
STATUS_EU = {"SIGNED": "Pågår", "CLOSED": "Avsluttet", "TERMINATED": "Avbrutt"}
STATUS_NFR = {"Bevilgning": "Pågår", "Avsluttet": "Avsluttet"}

SCHEMA = """DROP TABLE IF EXISTS fou_ny;
DROP TABLE IF EXISTS fou_meta_ny;
CREATE TABLE fou_ny (id TEXT PRIMARY KEY, kilde TEXT NOT NULL, orgnr TEXT NOT NULL, prosjekt TEXT NOT NULL, akronym TEXT, tittel TEXT, program TEXT,
  type TEXT, rolle TEXT, fra TEXT, til TEXT, status TEXT, belop REAL, valuta TEXT, mottaker TEXT) WITHOUT ROWID;
CREATE TABLE fou_meta_ny (k TEXT PRIMARY KEY, v TEXT NOT NULL);"""
BYTT = """DROP TABLE IF EXISTS fou; ALTER TABLE fou_ny RENAME TO fou;
CREATE INDEX IF NOT EXISTS fou_orgnr ON fou (orgnr);
DROP TABLE IF EXISTS fou_meta; ALTER TABLE fou_meta_ny RENAME TO fou_meta;"""


def hent(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; dataimport)"})
    with urllib.request.urlopen(req, timeout=600) as r:
        return r.read()


def sql_val(v):
    if v is None:
        return "NULL"
    if isinstance(v, (int, float)):
        return repr(v)
    return "'" + str(v).replace("'", "''") + "'"


def tall(s):
    try:
        return round(float((s or "").replace(",", ".")), 2)
    except ValueError:
        return None


def ren(t):
    return re.sub(r"\s+", " ", t or "").strip() or None


def forskningsradet():
    rader = []
    tekst = hent(NFR).decode("utf-8-sig")
    for r in csv.DictReader(io.StringIO(tekst)):
        orgnr = (r.get("organisasjonsnummer") or "").strip()
        if r.get("prosjektfase") not in STATUS_NFR or r.get("prosjektansvarlig_type") != "Organisasjon" or not re.fullmatch(r"\d{9}", orgnr):
            continue
        belop = tall(r.get("tildelt_belop"))
        rader.append((f"nfr|{r['prosjektnummer']}", "forskningsradet", orgnr, r["prosjektnummer"].strip(), None, ren(r.get("prosjekttittel")),
                      ren(r.get("aktivitet")) or ren(r.get("hovedaktivitet")), ren(r.get("soknadstype")), "Prosjektansvarlig", (r.get("prosjektstart") or "").strip() or None,
                      (r.get("prosjektslutt") or "").strip() or None, STATUS_NFR[r["prosjektfase"]], belop, "NOK", ren(r.get("prosjektansvarlig_navn"))))
    return rader


def cordis(kilde, url):
    zf = zipfile.ZipFile(io.BytesIO(hent(url)))
    navn = zf.namelist()
    les = lambda slutt: csv.DictReader(io.StringIO(zf.read([n for n in navn if n.endswith(slutt)][0]).decode("utf-8-sig")), delimiter=";")
    prosjekter = {p["id"]: p for p in les("project.csv")}
    rader = {}
    for o in les("organization.csv"):
        m = re.fullmatch(r"NO(\d{9})MVA", (o.get("vatNumber") or "").replace(" ", "").upper())
        if o.get("country") != "NO" or not m:
            continue
        p = prosjekter.get(o["projectID"], {})
        rolle = ROLLE.get(o.get("role"), o.get("role"))
        nokkel = f"{kilde}|{o['projectID']}|{m.group(1)}|{o.get('role')}"
        belop = tall(o.get("ecContribution"))
        if nokkel in rader:  # samme selskap flere ganger i samme rolle (for eksempel flere avdelinger): beløpene legges sammen
            gammel = list(rader[nokkel])
            gammel[12] = round((gammel[12] or 0) + (belop or 0), 2)
            rader[nokkel] = tuple(gammel)
            continue
        rader[nokkel] = (nokkel, kilde, m.group(1), o["projectID"], ren(o.get("projectAcronym") or p.get("acronym")), ren(p.get("title")),
                         ren(p.get("fundingScheme")), None, rolle, (p.get("startDate") or "")[:10] or None, (p.get("endDate") or "")[:10] or None,
                         STATUS_EU.get(p.get("status"), p.get("status")), belop, "EUR", ren(o.get("name")))
    return list(rader.values())


def main():
    t0 = time.time()
    os.makedirs(SQLDIR, exist_ok=True)
    for f in os.listdir(SQLDIR):
        os.remove(os.path.join(SQLDIR, f))
    nfr = forskningsradet()
    eu = {k: cordis(k, u) for k, u in CORDIS.items()}
    if len(nfr) < 20_000 or any(len(v) < 1_000 for v in eu.values()):
        raise SystemExit(f"Dataene ser ufullstendige ut (Forskningsrådet {len(nfr)}, EU {[len(v) for v in eu.values()]}), lar tabellen stå")
    rader = nfr + [r for v in eu.values() for r in v]
    meta = {"hentet": time.strftime("%Y-%m-%d"), "forskningsradet": len(nfr), **{k: len(v) for k, v in eu.items()}}

    filnr, buf, size = 0, [SCHEMA], len(SCHEMA)

    def skriv():
        nonlocal filnr, buf, size
        if buf:
            with open(os.path.join(SQLDIR, f"{filnr:03d}.sql"), "w", encoding="utf-8") as f:
                f.write("\n".join(buf) + "\n")
            filnr += 1
            buf, size = [], 0

    stmt, slen = [], 0
    for r in sorted(rader):
        v = "(" + ",".join(sql_val(x) for x in r) + ")"
        if slen + len(v) > MAX_STMT:
            s = "INSERT INTO fou_ny VALUES " + ",".join(stmt) + ";"
            buf.append(s)
            size += len(s)
            stmt, slen = [], 0
            if size > MAX_FIL:
                skriv()
        stmt.append(v)
        slen += len(v) + 1
    if stmt:
        buf.append("INSERT INTO fou_ny VALUES " + ",".join(stmt) + ";")
    buf.append(f"INSERT INTO fou_meta_ny VALUES ('meta', {sql_val(json.dumps(meta, ensure_ascii=False))});")
    buf.append(BYTT)
    skriv()
    print(f"FoU: {meta}, {filnr} SQL-filer ({time.time() - t0:.0f} s)")


if __name__ == "__main__":
    main()
