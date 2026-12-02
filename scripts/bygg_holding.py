"""Bygger topplisten over personlige holdingselskaper: tabellen «holding» i D1-databasen «klover-eiere».

Et personlig holdingselskap er her et aksjeselskap med næringskode for holding eller egeninvestering (64.210, 64.220,
64.323), eller med «Holding» eller «Invest» i navnet, der én person eier minst halvparten av aksjene.

Tallene er holdingselskapets egne fra Regnskapsregisteret (egenkapital, bankinnskudd og kontanter, finansresultat,
årsresultat og sum eiendeler). Eieren og eierandelen er fra aksjonærregisteret. Listen sier ingenting om personens
formue, og utbytte er ikke med (det finnes ikke i registrene). Tabellen ligger i eierdatabasen i EU, som resten av
aksjonærregisteret, og nås bare gjennom klover-proxy (/holding).

Bygg på nytt når regnskapene (bygg_database.py) eller aksjonærregisteret (bygg_eierdatabase.py) er bygget på nytt.

Leser (ignorert av Git):
    data/regnskap_alle/klover.db         regnskapene, rettet for valuta og feil enhet (bygg_database.py)
    data/regnskap_alle/regnskap.jsonl    bankinnskudd og finansresultat (ikke med i klover.db)
    data/aksjonaerregister/eiere.db      aksjonærene og personene som har bedt om å skjules (bygg_eierdatabase.py)

Skriver (ignorert av Git, inneholder personopplysninger):
    data/aksjonaerregister/d1-holding/*.sql   tabellen holding_ny, som den siste filen bytter inn som holding

Kjør:  python3 scripts/bygg_holding.py
Importer én fil om gangen, lokalt (for «wrangler dev» i proxy) og i Cloudflare:
    for f in data/aksjonaerregister/d1-holding/*.sql; do npx wrangler d1 execute klover-eiere --local -c proxy/wrangler.dev.toml --file "$f"; done
    for f in data/aksjonaerregister/d1-holding/*.sql; do npx wrangler d1 execute klover-eiere --remote -c proxy/wrangler.toml --file "$f" -y; done
"""
import glob, json, os, re, sqlite3, time

ROOT = os.path.join(os.path.dirname(__file__), "..")
KLOVER = os.path.join(ROOT, "data", "regnskap_alle", "klover.db")
REGNSKAP = os.path.join(ROOT, "data", "regnskap_alle", "regnskap.jsonl")
EIERE = os.path.join(ROOT, "data", "aksjonaerregister", "eiere.db")
SQLDIR = os.path.join(ROOT, "data", "aksjonaerregister", "d1-holding")
MAX_STMT = 90_000      # D1 tåler maks 100 kB per SQL-setning
MAX_FIL = 2_000_000    # omtrent like store filer som eierdatabasen
AR = 2025
HOLDING_NACE = {"64.210", "64.220", "64.323"}
HOLDING_NAVN = re.compile(r"\b(HOLDING|INVEST)")
MIN_ANDEL = 50.0
MAAL = ("eq", "bank", "fin", "net", "ass")


def main():
    t0 = time.time()
    k = sqlite3.connect(KLOVER)
    kand = {}
    for org, form, fylke, knr, nace, ans, net, eq, ass, navn, kommune in k.execute(
            "SELECT a.org, a.form, a.fylke, a.knr, a.nace, a.ans, a.net, a.eq, a.ass, s.navn, s.kommune "
            "FROM aar a JOIN selskap s USING (org) WHERE a.ar = ? AND a.form IN ('AS', 'ASA')", (AR,)):
        if nace in HOLDING_NACE or HOLDING_NAVN.search(navn or ""):
            kand[org] = {"org": org, "navn": navn, "kommune": kommune or "", "fylke": fylke or "", "nace": nace, "ans": ans,
                         "net": net, "eq": eq, "ass": ass}
    print(f"holding etter næringskode eller navn: {len(kand):,}")

    # Eieren: personen med størst andel, minst halvparten. Personer som har bedt om å skjules, er ikke med.
    e = sqlite3.connect(EIERE)
    skjult = {r[0] for r in e.execute("SELECT id FROM skjult")}
    for org in list(kand):
        r = e.execute("SELECT d FROM eiere WHERE org = ?", (org,)).fetchone()
        pers = [o for o in (json.loads(r[0]).get("o", []) if r else []) if o[0] == "p" and (o[6] or 0) >= MIN_ANDEL]
        if not pers or pers[0][1] in skjult:
            del kand[org]
            continue
        p = max(pers, key=lambda o: o[6])
        kand[org]["eier"] = [p[1], p[2], p[3] or "", round(p[6], 2)]
    print(f"med én person som eier minst {MIN_ANDEL:.0f} %: {len(kand):,}")

    # Bankinnskudd og finansresultat fra rådataene, i samme enhet som de rettede tallene (sum eiendeler som målestokk)
    with open(REGNSKAP, encoding="utf-8") as f:
        for linje in f:
            org = linje[8:17]
            if org not in kand:
                continue
            raa = json.loads(linje).get("år", {}).get(str(AR), {})
            c = kand[org]
            faktor = c["ass"] / raw if c.get("ass") and (raw := raa.get("ass")) else 1
            for felt in ("bank", "fin"):
                v = raa.get(felt)
                c[felt] = round(v * faktor) if v is not None else None
            if c.get("bank") is not None and c.get("ass") and c["bank"] > c["ass"] * 1.01:
                c["bank"] = None  # mer i banken enn sum eiendeler: feil i tallene
    skriv_sql(list(kand.values()))
    print(f"ferdig på {time.time() - t0:.0f} s")


def q(v):
    """En verdi som SQL"""
    if v is None:
        return "NULL"
    if isinstance(v, (int, float)):
        return str(v)
    return "'" + str(v).replace("'", "''") + "'"


def skriv_sql(rader):
    os.makedirs(SQLDIR, exist_ok=True)
    for f in glob.glob(os.path.join(SQLDIR, "*.sql")):
        os.remove(f)
    filer = [["DROP TABLE IF EXISTS holding_ny;",
              "CREATE TABLE holding_ny (org TEXT PRIMARY KEY, navn TEXT NOT NULL, kommune TEXT, fylke TEXT, eq INTEGER, bank INTEGER, "
              "fin INTEGER, net INTEGER, ass INTEGER, pid TEXT NOT NULL, pnavn TEXT NOT NULL, fodt TEXT, andel REAL NOT NULL) WITHOUT ROWID;"]]
    storrelse, setning = 0, []
    def tom():
        nonlocal setning, storrelse
        if setning:
            linje = "INSERT INTO holding_ny VALUES " + ",".join(setning) + ";"
            if storrelse + len(linje) > MAX_FIL:
                filer.append([])
                storrelse = 0
            filer[-1].append(linje)
            storrelse += len(linje)
            setning = []
    lengde = 0
    for c in rader:
        pid, pnavn, fodt, andel = c["eier"]
        v = "(" + ",".join(q(x) for x in (c["org"], c["navn"], c["kommune"], c["fylke"], c.get("eq"), c.get("bank"), c.get("fin"),
                                          c.get("net"), c.get("ass"), pid, pnavn, fodt or None, andel)) + ")"
        if lengde + len(v) > MAX_STMT:
            tom()
            lengde = 0
        setning.append(v)
        lengde += len(v) + 1
    tom()
    meta = {"regnskapsår": AR, "eierår": AR, "holdingselskaper": len(rader), "min_andel": MIN_ANDEL, "generert": time.strftime("%Y-%m-%d")}
    # Den siste filen bytter inn den nye tabellen. Indeksene lages her, etter at den gamle tabellen (med samme
    # indeksnavn) er slettet. Ett tall per liste, og fylket foran tallet når listen filtreres på fylke.
    filer.append(["DROP TABLE IF EXISTS holding;",
                  *[f"CREATE INDEX holding_{m} ON holding_ny ({m});" for m in MAAL],
                  *[f"CREATE INDEX holding_fylke_{m} ON holding_ny (fylke, {m});" for m in MAAL],
                  "ALTER TABLE holding_ny RENAME TO holding;",
                  "CREATE TABLE IF NOT EXISTS holding_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);",
                  f"INSERT OR REPLACE INTO holding_meta VALUES ('meta', {q(json.dumps(meta, ensure_ascii=False))});"])
    for i, linjer in enumerate(filer):
        navn = "90-bytt.sql" if i == len(filer) - 1 else f"{i:02d}-holding.sql"
        with open(os.path.join(SQLDIR, navn), "w", encoding="utf-8") as f:
            f.write("\n".join(linjer) + "\n")
    mb = sum(os.path.getsize(f) for f in glob.glob(os.path.join(SQLDIR, "*.sql"))) / 1e6
    print(f"skrev {len(rader):,} rader i {len(filer)} filer til {os.path.relpath(SQLDIR, ROOT)} ({mb:.1f} MB)")

if __name__ == "__main__":
    main()
