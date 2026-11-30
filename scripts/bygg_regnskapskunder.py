"""Bygger kundelistene til regnskapsførere og revisorer (D1-databasen «klover-mcp») fra Enhetsregisteret.

Hver virksomhet har regnskapsfører og revisor registrert som roller. Ved å snu rollene får vi alle kundene et
regnskapsbyrå eller revisjonsselskap har. Alt er åpne data (NLOD) fra Brønnøysundregistrene.

Laster ned (til data/roller/raw/, ignorert av Git):
    https://data.brreg.no/enhetsregisteret/api/roller/totalbestand   alle roller i alle virksomheter (ca. 130 MB, gzip)
    https://data.brreg.no/enhetsregisteret/api/enheter/lastned        alle hovedenheter (ca. 210 MB, gzip)

Bare roller der regnskapsføreren eller revisoren er en virksomhet tas med. Personer lagres ikke, og ingen
fødselsdatoer eller personnavn fra rollefilen lagres. Kundene er virksomheter med navn slik de står i registeret.

Bare endringene skrives til D1 (se d1_endringer.py): skriptet leser hva som ligger der, og lager SQL for nye,
endrede og fjernede kundeforhold. Nye og tapte kunder logges i vervlogg.

Skriver:
    data/roller/regnskapskunder.db   SQLite-kopi av hele tabellen, for testing
    data/roller/d1/*.sql              endringene som SQL, for import til D1

Kjør mot Cloudflare:      python3 scripts/bygg_regnskapskunder.py
Kjør mot lokal kopi:      python3 scripts/bygg_regnskapskunder.py --lokal
Importer lokalt (fra rotmappen, én fil om gangen):
    for f in data/roller/d1/*.sql; do npx wrangler d1 execute klover-mcp --local -c mcp/wrangler.dev.toml --persist-to proxy/.wrangler/state --file "$f"; done
"""
import datetime, json, os, sqlite3, sys, time

sys.path.insert(0, os.path.dirname(__file__))
from enheter_kompakt import stream  # leser store JSON-lister ett objekt om gangen
from d1_endringer import hent, les, endringer, Skriver, hash_av, sql_val, VERVLOGG

ROOT = os.path.join(os.path.dirname(__file__), "..")
DIR = os.path.join(ROOT, "data", "roller")
RAW, SQLDIR, DB = os.path.join(DIR, "raw"), os.path.join(DIR, "d1"), os.path.join(DIR, "regnskapskunder.db")
ROLLER_URL = "https://data.brreg.no/enhetsregisteret/api/roller/totalbestand"
ENHETER_URL = "https://data.brreg.no/enhetsregisteret/api/enheter/lastned"
ENHETER_ACCEPT = "application/vnd.brreg.enhetsregisteret.enhet.v2+gzip;charset=UTF-8"
ROLLE = {"REGN": "R", "REVI": "V"}  # R = regnskapsfører, V = revisor
ROLLEKODE = {v: k for k, v in ROLLE.items()}

SCHEMA = """
CREATE TABLE IF NOT EXISTS regnkunde (byraa TEXT NOT NULL, rolle TEXT NOT NULL, klient TEXT NOT NULL, dato TEXT,
  navn TEXT NOT NULL, form TEXT, knr TEXT, nace TEXT, ans INTEGER, status TEXT, h TEXT,
  PRIMARY KEY (byraa, rolle, klient)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS regnbyraa (orgnr TEXT NOT NULL, rolle TEXT NOT NULL, navn TEXT NOT NULL, form TEXT, godkjenning TEXT, knr TEXT,
  kunder INTEGER NOT NULL, PRIMARY KEY (orgnr, rolle)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS regnkunde_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
"""
INDEXES = """
CREATE INDEX IF NOT EXISTS regnkunde_knr ON regnkunde (rolle, knr, byraa);
CREATE INDEX IF NOT EXISTS regnkunde_nace ON regnkunde (rolle, nace, byraa);
CREATE INDEX IF NOT EXISTS regnkunde_klient ON regnkunde (klient);
CREATE INDEX IF NOT EXISTS regnbyraa_kunder ON regnbyraa (rolle, kunder);
CREATE INDEX IF NOT EXISTS regnbyraa_knr ON regnbyraa (rolle, knr, kunder);
"""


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


def main():
    lokal = "--lokal" in sys.argv  # mot den lokale kopien («wrangler dev»), ellers mot Cloudflare
    t0, idag = time.time(), datetime.date.today().isoformat()
    enheter = les_enheter(hent(ENHETER_URL, os.path.join(RAW, "enheter.json.gz"), ENHETER_ACCEPT))
    kunder, byraa = les_roller(hent(ROLLER_URL, os.path.join(RAW, "roller.json.gz")), enheter)
    del enheter
    antall = {r: sum(1 for k in kunder if k[1] == r) for r in "RV"}
    if antall["R"] < 300_000 or antall["V"] < 100_000:
        raise SystemExit(f"For få kundeforhold ({antall}), avbryter uten å skrive noe")
    byraa_rader = [(b, r, *v) for (b, r), v in byraa.items()]
    meta = {"hentet": idag, "regnskapsforer": antall["R"], "revisor": antall["V"], "byraaer": len(byraa_rader)}

    # SQLite-kopi for testing
    if os.path.exists(DB):
        os.remove(DB)
    con = sqlite3.connect(DB)
    con.executescript(SCHEMA)
    con.executemany("INSERT OR REPLACE INTO regnkunde VALUES (?,?,?,?,?,?,?,?,?,?,?)", [(*k, hash_av(*k[3:])) for k in kunder])
    con.executemany("INSERT OR REPLACE INTO regnbyraa VALUES (?,?,?,?,?,?,?)", byraa_rader)
    con.executescript(INDEXES)
    con.commit()
    con.close()

    # Bare endringene skrives til D1 (se d1_endringer.py)
    ny = {k[:3]: (h, (*k, h)) for k in kunder for h in (hash_av(*k[3:]),)}
    gammel, mangler_h = les("regnkunde", ["byraa", "rolle", "klient"], lokal)
    nye, endret, fjernet, forste = endringer(gammel, ny, navn="regnkunde")
    print(f"Endringer: {len(nye):,} nye, {len(endret):,} endrede og {len(fjernet):,} fjernede kundeforhold", flush=True)

    s = Skriver(SQLDIR)
    s.sql(SCHEMA + INDEXES + VERVLOGG)
    if mangler_h:
        s.sql("ALTER TABLE regnkunde ADD COLUMN h TEXT;")
    if not forste:
        # Nye og tapte kunder logges i vervlogg, med byrået som «person» (o + organisasjonsnummeret)
        navn = {b: v[0] for (b, _), v in byraa.items()}
        logg = [("o" + k[0], k[2], ROLLEKODE[k[1]], "inn", idag, ny[k][1][3], navn.get(k[0]), None) for k in nye]
        logg += [("o" + k[0], k[2], ROLLEKODE[k[1]], "ut", idag, None, navn.get(k[0]), None) for k in fjernet]
        s.sett_inn("vervlogg", logg, "INSERT OR IGNORE")
    s.slett("regnkunde", ["byraa", "rolle", "klient"], fjernet)
    s.sett_inn("regnkunde", [ny[k][1] for k in nye + endret])
    s.ny_fil()  # byråene byttes ut samlet i en egen fil, så tabellen aldri står tom mellom to filer
    s.sql("DELETE FROM regnbyraa;")
    s.sett_inn("regnbyraa", byraa_rader)
    s.sql(f"INSERT OR REPLACE INTO regnkunde_meta VALUES ('meta', {sql_val(json.dumps(meta))});")
    filer = s.lukk()
    print(f"Ferdig: {meta}. Skrev {filer} SQL-filer til {SQLDIR} ({time.time() - t0:.0f} s)")


if __name__ == "__main__":
    main()
