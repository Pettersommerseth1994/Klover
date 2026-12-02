"""Bygger tabellen smilefjes i D1-databasen «klover-mcp» fra Mattilsynets smilefjestilsyn.

Laster ned alle tilsynene med serveringssteder siden 2016 (CSV, oppdateres daglig av Mattilsynet, CC BY 4.0):
    https://smilefjes.mattilsynet.no/api/tilsyn.csv
Hvert tilsyn står på spisestedet (tilsynsobjektet) og organisasjonsnummeret til underenheten. Karakterene er
0 ingen brudd og 1 mindre brudd (smil), 2 brudd (strekmunn) og 3 alvorlig brudd (sur munn), også for hvert av de fire
temaene. 4 er ikke aktuelt og 5 ikke vurdert.

Brukes av smilefjes i MCP-en og Kløver Dashboard (mcp/src/smilefjes.js).

Skriver:
    data/smilefjes/d1/*.sql   tabellene smilefjes og smilefjes_meta, for import til D1 (én fil om gangen, i rekkefølge)

Tabeller:
    smilefjes       ett tilsyn per rad: tilsynid, orgnr, objekt (tilsynsobjektet), navn, adresse, postnr, poststed,
                    dato (ÅÅÅÅ-MM-DD), karakter (samlet), k1-k4 (temaene), oppfolging (1 for oppfølgingstilsyn)
    smilefjes_meta  når filen ble hentet, og antall tilsyn

Kjør:  python3 scripts/bygg_smilefjes.py
Importer lokalt (fra rotmappen, én fil om gangen):
    for f in data/smilefjes/d1/*.sql; do npx wrangler d1 execute klover-mcp --local -c mcp/wrangler.dev.toml --persist-to proxy/.wrangler/state --file "$f"; done
"""
import csv, io, json, os, time, urllib.request

ROOT = os.path.join(os.path.dirname(__file__), "..")
DIR = os.path.join(ROOT, "data", "smilefjes")
SQLDIR = os.path.join(DIR, "d1")
KILDE = "https://smilefjes.mattilsynet.no/api/tilsyn.csv"
MAX_STMT = 90_000      # D1 tar høyst 100 kB per setning
MAX_FIL = 4_000_000    # og en fil om gangen bør ikke være for stor

# Dataene lastes inn i en ny tabell (_ny) og byttes inn til slutt, så MCP-en aldri ser en halv liste
SCHEMA = """DROP TABLE IF EXISTS smilefjes_ny;
DROP TABLE IF EXISTS smilefjes_meta_ny;
CREATE TABLE smilefjes_ny (tilsynid TEXT PRIMARY KEY, orgnr TEXT, objekt TEXT NOT NULL, navn TEXT, adresse TEXT, postnr TEXT, poststed TEXT,
  dato TEXT NOT NULL, karakter INTEGER, k1 INTEGER, k2 INTEGER, k3 INTEGER, k4 INTEGER, oppfolging INTEGER) WITHOUT ROWID;
CREATE TABLE smilefjes_meta_ny (k TEXT PRIMARY KEY, v TEXT NOT NULL);"""
BYTT = """DROP TABLE IF EXISTS smilefjes; ALTER TABLE smilefjes_ny RENAME TO smilefjes;
CREATE INDEX IF NOT EXISTS smilefjes_orgnr ON smilefjes (orgnr);
DROP TABLE IF EXISTS smilefjes_meta; ALTER TABLE smilefjes_meta_ny RENAME TO smilefjes_meta;"""


def sql_val(v):
    if v is None:
        return "NULL"
    if isinstance(v, int):
        return str(v)
    return "'" + str(v).replace("'", "''") + "'"


def tall(s):
    s = (s or "").strip()
    return int(s) if s.isdigit() else None


def main():
    t0 = time.time()
    os.makedirs(SQLDIR, exist_ok=True)
    for f in os.listdir(SQLDIR):
        os.remove(os.path.join(SQLDIR, f))
    req = urllib.request.Request(KILDE, headers={"User-Agent": "Mozilla/5.0 (compatible; dataimport)"})
    with urllib.request.urlopen(req, timeout=300) as r:
        tekst = r.read().decode("utf-8-sig")

    rader = {}
    for r in csv.DictReader(io.StringIO(tekst), delimiter=";"):
        d = (r.get("dato") or "").strip()
        if len(d) != 8 or not r.get("tilsynid") or not r.get("tilsynsobjektid"):
            continue
        orgnr = (r.get("orgnummer") or "").strip()
        adresse = ", ".join(x.strip() for x in (r.get("adrlinje1"), r.get("adrlinje2")) if x and x.strip()) or None
        rader[r["tilsynid"]] = (
            r["tilsynid"], orgnr if len(orgnr) == 9 and orgnr.isdigit() else None, r["tilsynsobjektid"].replace("_Tilsynsobjekt", ""),
            (r.get("navn") or "").strip() or None, adresse, (r.get("postnr") or "").strip() or None, (r.get("poststed") or "").strip() or None,
            f"{d[4:]}-{d[2:4]}-{d[:2]}", tall(r.get("total_karakter")), tall(r.get("karakter1")), tall(r.get("karakter2")),
            tall(r.get("karakter3")), tall(r.get("karakter4")), 1 if (r.get("tilsynsbesoektype") or "").strip() == "1" else 0,
        )
    if len(rader) < 10_000:
        raise SystemExit(f"Smilefjesfilen ser ufullstendig ut ({len(rader)} tilsyn), lar tabellen stå")

    meta = {"hentet": time.strftime("%Y-%m-%d"), "tilsyn": len(rader), "siste_tilsyn": max(x[7] for x in rader.values())}
    filnr, buf, size = 0, [SCHEMA], len(SCHEMA)

    def skriv():
        nonlocal filnr, buf, size
        if buf:
            with open(os.path.join(SQLDIR, f"{filnr:03d}.sql"), "w", encoding="utf-8") as f:
                f.write("\n".join(buf) + "\n")
            filnr += 1
            buf, size = [], 0

    stmt, slen = [], 0
    for r in sorted(rader.values()):
        v = "(" + ",".join(sql_val(x) for x in r) + ")"
        if slen + len(v) > MAX_STMT:
            s = "INSERT INTO smilefjes_ny VALUES " + ",".join(stmt) + ";"
            buf.append(s)
            size += len(s)
            stmt, slen = [], 0
            if size > MAX_FIL:
                skriv()
        stmt.append(v)
        slen += len(v) + 1
    if stmt:
        buf.append("INSERT INTO smilefjes_ny VALUES " + ",".join(stmt) + ";")
    buf.append(f"INSERT INTO smilefjes_meta_ny VALUES ('meta', {sql_val(json.dumps(meta, ensure_ascii=False))});")
    buf.append(BYTT)
    skriv()
    print(f"Smilefjes: {len(rader):,} tilsyn, siste {meta['siste_tilsyn']}, {filnr} SQL-filer ({time.time() - t0:.0f} s)")


if __name__ == "__main__":
    main()
