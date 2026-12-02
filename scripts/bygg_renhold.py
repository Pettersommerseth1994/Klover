"""Bygger tabellen renhold i D1-databasen «klover-mcp» fra Arbeidstilsynets renholdsregister.

Laster ned registeret (XML, lages på nytt hver natt av Arbeidstilsynet, NLOD 2.0):
    https://registerdata.arbeidstilsynet.no/renhold_register.xml
Filen har virksomhetene med næringskode for rengjøring (81.2) og godkjenningsstatusen deres: «Godkjent med ansatte»,
«Godkjent uten ansatte», «Ikke godkjent», «Søknad under behandling» eller «HMS-kortbestilling under behandling».
Underenhetene får samme status som hovedenheten, så et oppslag på en avdeling også gir svar.

Brukes av godkjenninger og kundekontroll i MCP-en (mcp/src/godkjenninger.js).

Skriver:
    data/renhold/d1/000.sql   tabellene renhold og renhold_meta, for import til D1

Tabeller:
    renhold       orgnr, hovedenhet (orgnr til hovedenheten, eller det samme for hovedenheter), navn, status
    renhold_meta  når registeret ble laget hos Arbeidstilsynet, og antall virksomheter

Kjør:  python3 scripts/bygg_renhold.py
Importer lokalt (fra rotmappen):
    npx wrangler d1 execute klover-mcp --local -c mcp/wrangler.dev.toml --persist-to proxy/.wrangler/state --file data/renhold/d1/000.sql
"""
import json, os, time, urllib.request
import xml.etree.ElementTree as ET

ROOT = os.path.join(os.path.dirname(__file__), "..")
DIR = os.path.join(ROOT, "data", "renhold")
SQLDIR = os.path.join(DIR, "d1")
KILDE = "https://registerdata.arbeidstilsynet.no/renhold_register.xml"
MAX_STMT = 90_000  # D1 tar høyst 100 kB per setning

# Dataene lastes inn i nye tabeller (_ny) og byttes inn til slutt, så MCP-en aldri ser et halvt register
SCHEMA = """DROP TABLE IF EXISTS renhold_ny;
DROP TABLE IF EXISTS renhold_meta_ny;
CREATE TABLE renhold_ny (orgnr TEXT PRIMARY KEY, hovedenhet TEXT NOT NULL, navn TEXT, status TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE renhold_meta_ny (k TEXT PRIMARY KEY, v TEXT NOT NULL);"""
BYTT = """DROP TABLE IF EXISTS renhold; ALTER TABLE renhold_ny RENAME TO renhold;
DROP TABLE IF EXISTS renhold_meta; ALTER TABLE renhold_meta_ny RENAME TO renhold_meta;"""


def sql_val(v):
    return "NULL" if v is None else "'" + str(v).replace("'", "''") + "'"


def main():
    t0 = time.time()
    os.makedirs(SQLDIR, exist_ok=True)
    for f in os.listdir(SQLDIR):
        os.remove(os.path.join(SQLDIR, f))
    fil = os.path.join(DIR, "renhold_register.xml")
    req = urllib.request.Request(KILDE, headers={"User-Agent": "Mozilla/5.0 (compatible; dataimport)"})
    with urllib.request.urlopen(req, timeout=300) as r, open(fil, "wb") as ut:
        ut.write(r.read())

    rot = ET.parse(fil).getroot()
    rader, statuser = {}, {}
    for v in rot.findall("Virksomhet"):
        h = v.find("Hovedenhet")
        orgnr, status = (h.findtext("Organisasjonsnummer") or "").strip(), (h.findtext("Godkjenningsstatus") or "").strip()
        if len(orgnr) != 9 or not status:
            continue
        rader[orgnr] = (orgnr, orgnr, (h.findtext("Navn") or "").strip() or None, status)
        statuser[status] = statuser.get(status, 0) + 1
        for a in v.findall("Underenheter/Avdeling"):
            u = (a.findtext("Organisasjonsnummer") or "").strip()
            if len(u) == 9 and u not in rader:
                rader[u] = (u, orgnr, (a.findtext("Navn") or "").strip() or None, status)
    if len(statuser) == 0 or sum(statuser.values()) < 1000:
        raise SystemExit(f"Renholdsregisteret ser ufullstendig ut ({sum(statuser.values())} virksomheter), lar tabellen stå")

    meta = {"laget": rot.findtext("Metadata/DatoTidGenerert"), "hentet": time.strftime("%Y-%m-%d"), "virksomheter": sum(statuser.values()), "status": statuser}
    buf, stmt, slen = [SCHEMA], [], 0
    for r in sorted(rader.values()):
        v = "(" + ",".join(sql_val(x) for x in r) + ")"
        if slen + len(v) > MAX_STMT:
            buf.append("INSERT INTO renhold_ny VALUES " + ",".join(stmt) + ";")
            stmt, slen = [], 0
        stmt.append(v)
        slen += len(v) + 1
    if stmt:
        buf.append("INSERT INTO renhold_ny VALUES " + ",".join(stmt) + ";")
    buf.append(f"INSERT INTO renhold_meta_ny VALUES ('meta', {sql_val(json.dumps(meta, ensure_ascii=False))});")
    buf.append(BYTT)
    with open(os.path.join(SQLDIR, "000.sql"), "w", encoding="utf-8") as f:
        f.write("\n".join(buf) + "\n")
    print(f"Renhold: {meta['virksomheter']:,} virksomheter, {len(rader):,} rader med underenheter, {statuser} ({time.time() - t0:.0f} s)")


if __name__ == "__main__":
    main()
