"""Bygger tabellen for segmentering (D1-databasen «klover-mcp», tabellen segment): alle hovedenheter i Enhetsregisteret
med bransje, område, selskapsform, ansatte, om de har telefon, e-post, postadresse og nettside, og siste omsetning og
driftsresultat fra regnskapsdatabasen («klover», tabellen aar).

Selve kontaktopplysningene lagres ikke her, bare om de finnes. Selskapssiden henter dem fra Enhetsregisteret ved oppslag.

Bare endringene skrives til D1 (se d1_endringer.py).

Laster ned (til data/roller/raw/, ignorert av Git):
    https://data.brreg.no/enhetsregisteret/api/enheter/lastned

Kjør mot Cloudflare:   python3 scripts/bygg_segment.py          (regnskapet leses fra D1-databasen klover)
Kjør mot lokal kopi:   python3 scripts/bygg_segment.py --lokal  (regnskapet leses fra data/regnskap_alle/klover.db)
Importer lokalt (fra rotmappen):
    for f in data/roller/segment/*.sql; do npx wrangler d1 execute klover-mcp --local -c mcp/wrangler.dev.toml --persist-to proxy/.wrangler/state --file "$f"; done
"""
import collections, datetime, json, os, sqlite3, sys, time

sys.path.insert(0, os.path.dirname(__file__))
from enheter_kompakt import stream
from d1_endringer import hent, les, endringer, Skriver, hash_av, sql_val, sporring

ROOT = os.path.join(os.path.dirname(__file__), "..")
RAW, SQLDIR = os.path.join(ROOT, "data", "roller", "raw"), os.path.join(ROOT, "data", "roller", "segment")
KLOVER_DB = os.path.join(ROOT, "data", "regnskap_alle", "klover.db")
ENHETER_URL = "https://data.brreg.no/enhetsregisteret/api/enheter/lastned"
ENHETER_ACCEPT = "application/vnd.brreg.enhetsregisteret.enhet.v2+gzip;charset=UTF-8"

# Fylke fra de to første sifrene i kommunenummeret (kommuneinndelingen fra 2024)
FYLKE = {"03": "Oslo", "31": "Østfold", "32": "Akershus", "33": "Buskerud", "34": "Innlandet", "39": "Vestfold", "40": "Telemark",
         "42": "Agder", "11": "Rogaland", "46": "Vestland", "15": "Møre og Romsdal", "50": "Trøndelag", "18": "Nordland",
         "55": "Troms", "56": "Finnmark"}
# Næringshovedområder, samme inndeling som SECTIONS i assets/app.js
SEKSJONER = [("A", 1, 3), ("B", 5, 9), ("C", 10, 33), ("D", 35, 35), ("E", 36, 39), ("F", 41, 43), ("G", 45, 47), ("H", 49, 53),
             ("I", 55, 56), ("J", 58, 63), ("K", 64, 66), ("L", 68, 68), ("M", 69, 75), ("N", 77, 82), ("O", 84, 84), ("P", 85, 85),
             ("Q", 86, 88), ("R", 90, 93), ("S", 94, 96)]

SCHEMA = """
CREATE TABLE IF NOT EXISTS segment (orgnr TEXT PRIMARY KEY, navn TEXT NOT NULL, form TEXT, knr TEXT, fylke TEXT, seksjon TEXT,
  nace TEXT, ans INTEGER, stiftet TEXT, status TEXT, tlf INTEGER, epost INTEGER, post INTEGER, web INTEGER,
  ar INTEGER, rev INTEGER, op INTEGER, h TEXT) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS segment_fylke ON segment (fylke, seksjon, rev);
CREATE INDEX IF NOT EXISTS segment_seksjon ON segment (seksjon, rev);
CREATE INDEX IF NOT EXISTS segment_rev ON segment (rev);
CREATE INDEX IF NOT EXISTS segment_fylke_rev ON segment (fylke, rev);
CREATE INDEX IF NOT EXISTS segment_knr ON segment (knr, rev);
CREATE INDEX IF NOT EXISTS segment_form ON segment (form, rev);
CREATE INDEX IF NOT EXISTS segment_nace ON segment (nace);
CREATE INDEX IF NOT EXISTS segment_ans ON segment (ans);
CREATE INDEX IF NOT EXISTS segment_op ON segment (op);
CREATE INDEX IF NOT EXISTS segment_stiftet ON segment (stiftet);
CREATE INDEX IF NOT EXISTS segment_navn ON segment (navn);
CREATE INDEX IF NOT EXISTS segment_inaktiv ON segment (rev) WHERE status IS NOT NULL;
CREATE TABLE IF NOT EXISTS segment_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
"""


def seksjon(nace):
    try:
        n = int((nace or "")[:2])
    except ValueError:
        return None
    return next((k for k, a, b in SEKSJONER if a <= n <= b), None)


# D1 tar betalt per lest rad. Indeksene over gjør at hvert filter og hver sortering kan bruke en indeks, så et søk
# ikke leser hele tabellen. Nattjobben lager dem hvis de mangler, men en ny indeks bør legges til for hånd først
# (npx wrangler d1 execute klover-mcp --remote --command "CREATE INDEX ..."), siden det tar tid på over en million rader.


def antall_aktive(ny):
    """Antall aktive virksomheter i hele landet, per fylke, bransje, fylke og bransje, og kommune (med og uten fylke).
    proxy/segment.js bruker dem når søket bare har disse filtrene, så de vanligste visningene får nøyaktig antall uten
    å telle i databasen. Nøkkelen er delene i fast rekkefølge, for eksempel «b:I|f:Vestland» eller «f:Vestland|k:4601».
    Antallet per selskapsform («o:ENK») og med telefon, e-post, postadresse og nettside («x:tlf») brukes til å anslå
    hvor mange treff et søk får, så segment.js kan velge den billigste måten å sortere på."""
    ut = collections.Counter()
    for _, r in ny.values():
        if r[9] is not None:  # status: konkurs, tvangsavvikling eller avvikling
            continue
        knr, fylke, seksjon = r[3], r[4], r[5]
        b, f, k = seksjon and f"b:{seksjon}", fylke and f"f:{fylke}", knr and f"k:{knr}"
        for deler in ((), (b,), (f,), (b, f), (k,), (f, k)):
            if all(deler):
                ut["|".join(deler)] += 1
        if r[2]:
            ut[f"o:{r[2]}"] += 1
        for i, x in ((10, "tlf"), (11, "epost"), (12, "post"), (13, "web")):
            if r[i]:
                ut[f"x:{x}"] += 1
    return dict(sorted(ut.items()))


def regnskap(lokal):
    """Organisasjonsnummer -> (år, omsetning, driftsresultat) for siste regnskapsår."""
    t0 = time.time()
    if lokal and os.path.exists(KLOVER_DB):
        con = sqlite3.connect(KLOVER_DB)
        ut = {r[0]: r[1:] for r in con.execute("SELECT org, max(ar), rev, op FROM aar GROUP BY org")}
        con.close()
    else:
        ut, siste = {}, ""
        while True:
            rader = sporring(f"SELECT org, max(ar) AS ar, rev, op FROM aar WHERE org > {sql_val(siste)} GROUP BY org ORDER BY org LIMIT 50000", db="klover")
            for r in rader:
                ut[r["org"]] = (r["ar"], r["rev"], r["op"])
            if len(rader) < 50000:
                break
            siste = rader[-1]["org"]
    print(f"Leste siste regnskap for {len(ut):,} selskaper ({time.time() - t0:.0f} s)", flush=True)
    return ut


def main():
    lokal = "--lokal" in sys.argv
    t0, idag = time.time(), datetime.date.today().isoformat()
    rs = regnskap(lokal)
    ny = {}
    for e in stream(hent(ENHETER_URL, os.path.join(RAW, "enheter.json.gz"), ENHETER_ACCEPT)):
        org = e.get("organisasjonsnummer")
        adr = e.get("forretningsadresse") or e.get("postadresse") or {}
        knr = adr.get("kommunenummer")
        nace = (e.get("naeringskode1") or {}).get("kode")
        status = "K" if e.get("konkurs") else "T" if e.get("underTvangsavviklingEllerTvangsopplosning") else "A" if e.get("underAvvikling") else None
        ar, rev, op = rs.get(org, (None, None, None))
        rad = (org, e.get("navn") or "", (e.get("organisasjonsform") or {}).get("kode"), knr, FYLKE.get((knr or "")[:2]),
               seksjon(nace), nace, e.get("antallAnsatte"), e.get("stiftelsesdato"), status,
               1 if (e.get("telefon") or e.get("mobil")) else 0, 1 if e.get("epostadresse") else 0,
               1 if e.get("postadresse") else 0, 1 if e.get("hjemmeside") else 0, ar, rev, op)
        h = hash_av(*rad[1:])
        ny[(org,)] = (h, (*rad, h))
    if len(ny) < 1_000_000:
        raise SystemExit(f"For få enheter ({len(ny):,}), avbryter uten å skrive noe")
    meta = {"hentet": idag, "enheter": len(ny), "med_regnskap": sum(1 for _, r in ny.values() if r[15] is not None)}

    gammel, mangler_h = les("segment", ["orgnr"], lokal)
    nye, endret, fjernet, _ = endringer(gammel, ny, maks_fjernet=0.05, navn="segment")
    print(f"Endringer: {len(nye):,} nye, {len(endret):,} endrede og {len(fjernet):,} fjernede enheter", flush=True)
    s = Skriver(SQLDIR)
    s.sql(SCHEMA)
    s.slett("segment", ["orgnr"], fjernet)
    s.sett_inn("segment", [ny[k][1] for k in nye + endret])
    s.sql(f"INSERT OR REPLACE INTO segment_meta VALUES ('meta', {sql_val(json.dumps(meta))});")
    s.sql(f"INSERT OR REPLACE INTO segment_meta VALUES ('antall', {sql_val(json.dumps(antall_aktive(ny), separators=(',', ':')))});")
    filer = s.lukk()
    print(f"Ferdig: {meta}. Skrev {filer} SQL-filer til {SQLDIR} ({time.time() - t0:.0f} s)")


if __name__ == "__main__":
    main()
