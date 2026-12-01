"""Bygger vervene til personer (D1-databasen «klover-mcp») fra rollefilen i Enhetsregisteret, og logger endringene.

Rollefilen har alle roller i alle virksomheter: daglig leder, styreleder, styremedlem, varamedlem, innehaver,
kontaktperson og andre. Her samles de per person, så MCP-en kan svare på hvilke verv en person har, hvem hen sitter
i styrer sammen med (nettverk), og hva som har endret seg siden historikken startet.

Personvern:
  - Bare navn og fødselsår lagres, ikke fødselsdatoen. Personnøkkelen (verv_id, «v» + 12 tegn) er en HMAC av navnet
    og fødselsdatoen med en hemmelig nøkkel (personnokkel.py), så personer med samme navn og fødselsår holdes fra
    hverandre uten at datoen lagres eller kan regnes ut fra nøkkelen.
  - Personer som har bedt om å ikke vises (tabellen skjult i klover-eiere), filtreres bort i MCP-en.
  - Alt er åpne data (NLOD) fra Brønnøysundregistrene.

Bare endringene skrives til D1 (se d1_endringer.py). Roller som kommer til eller forsvinner, logges i vervlogg.
Første gang lastes alt inn uten logging, så historikken starter dagen etter. Endringer eldre enn fem år slettes
(det står i personvernerklæringen).

Laster ned (til data/roller/raw/, ignorert av Git):
    https://data.brreg.no/enhetsregisteret/api/roller/totalbestand

Kjør mot Cloudflare:   python3 scripts/bygg_verv.py
Kjør mot lokal kopi:   python3 scripts/bygg_verv.py --lokal
Importer lokalt (fra rotmappen):
    for f in data/roller/verv/*.sql; do npx wrangler d1 execute klover-mcp --local -c mcp/wrangler.dev.toml --persist-to proxy/.wrangler/state --file "$f"; done
"""
import datetime, json, os, sys, time

sys.path.insert(0, os.path.dirname(__file__))
from enheter_kompakt import stream
from d1_endringer import hent, les, endringer, Skriver, hash_av, sql_val, VERVLOGG
from personnokkel import nokkel

ROOT = os.path.join(os.path.dirname(__file__), "..")
DIR = os.path.join(ROOT, "data", "roller")
RAW, SQLDIR = os.path.join(DIR, "raw"), os.path.join(DIR, "verv")
ROLLER_URL = "https://data.brreg.no/enhetsregisteret/api/roller/totalbestand"
NOKKEL = ["pid", "orgnr", "rolle"]
OPPBEVARING_AAR = 5  # så lenge endringene i vervlogg tas vare på

SCHEMA = """
CREATE TABLE IF NOT EXISTS verv (pid TEXT NOT NULL, orgnr TEXT NOT NULL, rolle TEXT NOT NULL, navn TEXT NOT NULL,
  en TEXT NOT NULL, fn TEXT NOT NULL, aar TEXT, doed INTEGER, dato TEXT, h TEXT,
  PRIMARY KEY (pid, orgnr, rolle)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS verv_org ON verv (orgnr);
CREATE INDEX IF NOT EXISTS verv_navn ON verv (en, fn);
CREATE TABLE IF NOT EXISTS verv_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
"""


def norm(s):
    return " ".join(str(s or "").lower().split())


# Samme utregning som i mcp/src/verv.js (vervId), så rollene i Enhetsregisteret kan kobles til vervene
def verv_id(fullt_navn, fodselsdato):
    return nokkel("v", norm(fullt_navn), fodselsdato)


def les_verv(path):
    t0, ut, n_org = time.time(), {}, 0
    for o in stream(path):
        org = o.get("organisasjonsnummer")
        n_org += 1
        for g in o.get("rollegrupper") or []:
            dato = g.get("sistEndret")
            for r in g.get("roller") or []:
                p = r.get("person")
                if not p or r.get("avregistrert") or r.get("fratraadt"):
                    continue
                nv = p.get("navn") or {}
                fullt = " ".join(x for x in (nv.get("fornavn"), nv.get("mellomnavn"), nv.get("etternavn")) if x)
                fd = p.get("fodselsdato") or ""
                if not fullt:
                    continue
                rolle = (r.get("type") or {}).get("kode")
                rad = (verv_id(fullt, fd), org, rolle, fullt, norm(nv.get("etternavn")),
                       norm(" ".join(x for x in (nv.get("fornavn"), nv.get("mellomnavn")) if x)), fd[:4] or None,
                       1 if p.get("erDoed") else None, dato)
                h = hash_av(*rad[3:])
                ut[rad[:3]] = (h, (*rad, h))
        if n_org % 250_000 == 0:
            print(f"{n_org:,} virksomheter ({time.time() - t0:.0f} s)", flush=True)
    print(f"Lest {len(ut):,} verv i {n_org:,} virksomheter ({time.time() - t0:.0f} s)", flush=True)
    return ut


def main():
    lokal = "--lokal" in sys.argv
    t0, idag = time.time(), datetime.date.today().isoformat()
    ny = les_verv(hent(ROLLER_URL, os.path.join(RAW, "roller.json.gz")))
    if len(ny) < 2_000_000:
        raise SystemExit(f"For få verv ({len(ny):,}), avbryter uten å skrive noe")
    personer = len({k[0] for k in ny})
    gammel, _ = les("verv", NOKKEL, lokal)
    nye, endret, fjernet, forste = endringer(gammel, ny, maks_fjernet=0.05, navn="verv")
    print(f"Endringer: {len(nye):,} nye, {len(endret):,} endrede og {len(fjernet):,} fjernede verv", flush=True)

    s = Skriver(SQLDIR)
    s.sql(SCHEMA + VERVLOGG)
    if not forste:
        # Rollene som forsvinner, logges fra tabellen før de slettes (med navn og fødselsår), så kommer de nye
        s.for_noklene(f"INSERT OR IGNORE INTO vervlogg SELECT pid, orgnr, rolle, 'ut', {sql_val(idag)}, NULL, navn, aar FROM verv",
                      NOKKEL, fjernet)
        s.sett_inn("vervlogg", [(*k, "inn", idag, ny[k][1][8], ny[k][1][3], ny[k][1][6]) for k in nye], "INSERT OR IGNORE")
    s.slett("verv", NOKKEL, fjernet)
    s.sett_inn("verv", [ny[k][1] for k in nye + endret])
    meta = {"hentet": idag, "verv": len(ny), "personer": personer}
    s.sql(f"INSERT OR REPLACE INTO verv_meta VALUES ('meta', {sql_val(json.dumps(meta))});")
    # Endringer eldre enn fem år slettes (også regnskapsførere og revisorer, som ligger i samme logg)
    i_dag = datetime.date.today()
    try:
        grense = i_dag.replace(year=i_dag.year - OPPBEVARING_AAR)
    except ValueError:  # 29. februar
        grense = i_dag.replace(year=i_dag.year - OPPBEVARING_AAR, day=28)
    s.sql(f"DELETE FROM vervlogg WHERE dato < {sql_val(grense.isoformat())};")
    # Historikken starter dagen etter første innlasting
    s.sql(f"INSERT OR IGNORE INTO verv_meta VALUES ('historikk_fra', {sql_val((datetime.date.today() + datetime.timedelta(days=1)).isoformat())});")
    filer = s.lukk()
    print(f"Ferdig: {meta}. Skrev {filer} SQL-filer til {SQLDIR} ({time.time() - t0:.0f} s)")


if __name__ == "__main__":
    main()
