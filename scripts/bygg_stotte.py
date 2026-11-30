"""Bygger tabellen over offentlig støtte (D1-databasen «klover-mcp») fra Støtteregisteret (Register for offentlig støtte,
Brønnøysundregistrene). Registeret har ikke noe søke-API, bare en full nedlasting som lages på nytt hver natt.

Laster ned (til data/stotte/raw/, ignorert av Git):
    https://stotte.brreg.no/nb/oppslag/stoettetildeling/totalbestand/csv   (UTF-16, semikolon)

Bare tildelinger til virksomheter med organisasjonsnummer tas med. Tildelinger til personer (med fødselsdato og navn)
hoppes over, så ingen personopplysninger lagres.

Skriver:
    data/stotte/stotte.db     SQLite-kopi for testing
    data/stotte/d1/*.sql       samme data som SQL, for import til D1

Kjør:  python3 scripts/bygg_stotte.py
Importer lokalt (fra rotmappen, én fil om gangen):
    for f in data/stotte/d1/*.sql; do npx wrangler d1 execute klover-mcp --local -c mcp/wrangler.dev.toml --persist-to proxy/.wrangler/state --file "$f"; done
"""
import csv, datetime, glob, io, json, os, re, sqlite3, time, urllib.request

ROOT = os.path.join(os.path.dirname(__file__), "..")
DIR = os.path.join(ROOT, "data", "stotte")
RAW, SQLDIR, DB = os.path.join(DIR, "raw"), os.path.join(DIR, "d1"), os.path.join(DIR, "stotte.db")
URL = "https://stotte.brreg.no/nb/oppslag/stoettetildeling/totalbestand/csv"
MAX_STMT = 90_000

SCHEMA = """
DROP TABLE IF EXISTS stotte;
DROP TABLE IF EXISTS stotte_meta;
CREATE TABLE stotte (id TEXT PRIMARY KEY, orgnr TEXT NOT NULL, dato TEXT, belop REAL, valuta TEXT, fra REAL, til REAL,
  giver_orgnr TEXT, giver TEXT, formaal TEXT, instrument TEXT, kategori TEXT, type TEXT, status TEXT) WITHOUT ROWID;
CREATE TABLE stotte_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
"""
INDEXES = """
CREATE INDEX stotte_orgnr ON stotte (orgnr, dato);
CREATE INDEX stotte_giver ON stotte (giver_orgnr, dato);
"""


def hent():
    os.makedirs(RAW, exist_ok=True)
    path = os.path.join(RAW, "stotte.csv")
    if os.path.exists(path) and time.time() - os.path.getmtime(path) < 12 * 3600:
        print(f"Bruker nedlastingen fra i dag: {os.path.getsize(path) / 1e6:.0f} MB", flush=True)
        return path
    req = urllib.request.Request(URL, headers={"User-Agent": "Mozilla/5.0 (compatible; dataimport)"})
    with urllib.request.urlopen(req, timeout=900) as r, open(path, "wb") as f:
        while True:
            b = r.read(1 << 20)
            if not b:
                break
            f.write(b)
    print(f"Hentet Støtteregisteret: {os.path.getsize(path) / 1e6:.0f} MB", flush=True)
    return path


def dato(s):
    m = re.match(r"(\d\d)\.(\d\d)\.(\d{4})", s or "")
    return f"{m.group(3)}-{m.group(2)}-{m.group(1)}" if m else None


def tall(s):
    s = (s or "").replace("\xa0", "").replace(" ", "").replace(",", ".")
    try:
        return float(s) if s else None
    except ValueError:
        return None


def sql_val(v):
    if v is None:
        return "NULL"
    if isinstance(v, float):
        return repr(round(v, 2))
    return "'" + str(v).replace("'", "''") + "'"


def main():
    t0 = time.time()
    path = hent()
    with open(path, "rb") as fb:
        start = fb.read(4)
    # Filen er UTF-16, med eller uten BOM (uten BOM: annenhver byte er 0)
    enc = "utf-16" if start[:2] in (b"\xff\xfe", b"\xfe\xff") else "utf-16-le" if start[1:2] == b"\x00" else "utf-8-sig"
    rows, hoppet, statuser = [], 0, {}
    with open(path, encoding=enc, newline="") as f:
        r = csv.DictReader(f, delimiter=";")
        for x in r:
            org = (x.get("Organisasjonsnummer støttemottaker") or "").strip()
            if not re.fullmatch(r"\d{9}", org):
                hoppet += 1  # person eller annen aktør uten organisasjonsnummer: lagres ikke
                continue
            st = x.get("Status") or ""
            statuser[st] = statuser.get(st, 0) + 1
            rows.append((
                x.get("Støttetiltaksnummer"), org, dato(x.get("Tildelingsdato")), tall(x.get("Tildelt beløp")), x.get("Tildelt beløp valuta") or None,
                tall(x.get("Beløpsintervall fra beløp")), tall(x.get("Beløpsintervall til beløp")),
                (x.get("Organisasjonsnummer støttegiver") or "").strip() or None, x.get("Navn støttegiver") or None,
                x.get("Formål") or None, x.get("Støtteinstrument") or None, x.get("Statsstøttekategori") or None,
                x.get("Støttetiltakstype") or None, st or None,
            ))
    print(f"Lest {len(rows):,} tildelinger til virksomheter, hoppet over {hoppet:,} uten organisasjonsnummer. Status: {statuser} ({time.time() - t0:.0f} s)", flush=True)
    if len(rows) < 300_000:
        raise SystemExit(f"For få tildelinger ({len(rows)}), avbryter uten å skrive noe")

    os.makedirs(SQLDIR, exist_ok=True)
    for f in glob.glob(os.path.join(SQLDIR, "*.sql")):
        os.remove(f)
    if os.path.exists(DB):
        os.remove(DB)
    con = sqlite3.connect(DB)
    con.executescript(SCHEMA)
    con.executemany("INSERT OR REPLACE INTO stotte VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)", rows)
    meta = {"hentet": datetime.date.today().isoformat(), "antall": len(rows)}
    con.execute("INSERT INTO stotte_meta VALUES ('meta', ?)", (json.dumps(meta),))
    con.executescript(INDEXES)
    con.commit()

    # Dataene lastes inn i nye tabeller (_ny) og byttes inn til slutt, så MCP-en aldri ser en halv tabell
    ny = SCHEMA.replace("stotte_meta", "stotte_meta_ny").replace("TABLE stotte ", "TABLE stotte_ny ").replace("EXISTS stotte;", "EXISTS stotte_ny;")
    filnr, buf, size = 0, [ny], len(ny)

    def skriv():
        nonlocal filnr, buf, size
        if buf:
            with open(os.path.join(SQLDIR, f"{filnr:03d}.sql"), "w", encoding="utf-8") as fo:
                fo.write("\n".join(buf) + "\n")
            filnr += 1
            buf, size = [], 0

    seen = set()
    stmt, slen = [], 0
    for row in rows:
        if row[0] in seen:
            continue
        seen.add(row[0])
        v = "(" + ",".join(sql_val(x) for x in row) + ")"
        if slen + len(v) > MAX_STMT:
            s = "INSERT INTO stotte_ny VALUES " + ",".join(stmt) + ";"
            buf.append(s); size += len(s); stmt, slen = [], 0
            if size > 4_000_000:
                skriv()
        stmt.append(v); slen += len(v) + 1
    if stmt:
        buf.append("INSERT INTO stotte_ny VALUES " + ",".join(stmt) + ";")
    buf.append(f"INSERT INTO stotte_meta_ny VALUES ('meta', {sql_val(json.dumps(meta))});")
    buf.append("DROP TABLE IF EXISTS stotte; ALTER TABLE stotte_ny RENAME TO stotte;\nDROP TABLE IF EXISTS stotte_meta; ALTER TABLE stotte_meta_ny RENAME TO stotte_meta;")
    buf.append(INDEXES)
    skriv()
    print(f"Skrev {filnr} SQL-filer til {SQLDIR} ({time.time() - t0:.0f} s)")


if __name__ == "__main__":
    main()
