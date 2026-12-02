"""Nattlig oppdatering av topplistedatabasen («klover» i D1) med bare de nye regnskapene.

Å hente alle de rundt 440 000 regnskapene på nytt tar over fire timer. Enhetsregisteret oppgir for hver enhet det siste
regnskapsåret den har levert (sisteInnsendteAarsregnskap), og tabellen «hentet» husker hvilket år vi sist hentet. Hver
natt hentes derfor bare selskapene som har levert et nyere regnskap, nye selskaper og de som er fjernet.

Årene tas vare på: radene oppdateres, de skrives aldri over. Regnskapsregisteret gir bare de tre siste årene, og år som
faller ut der, blir liggende hos oss (se bygg_database.py).

Stegene (i .github/workflows/oppdater-regnskap.yml):
  1. Last ned Enhetsregisteret og kjør enheter_kompakt.py (data/regnskap_alle/enheter.jsonl).
  2. Hent tabellen «hentet» fra D1:
       npx wrangler d1 export klover --remote -c proxy/wrangler.toml --table hentet --no-schema --output data/regnskap_nye/hentet.sql
  3. python3 scripts/oppdater_regnskap.py velg [--maks 60000]   -> data/regnskap_nye/orgnr.txt og fjern.txt
  4. python3 scripts/hent_alle_regnskap.py --liste data/regnskap_nye/orgnr.txt --mappe data/regnskap_nye
  5. python3 scripts/oppdater_regnskap.py bygg                   -> data/regnskap_nye/d1/*.sql (importeres i rekkefølge)
  6. python3 scripts/oppdater_regnskap.py meta                   -> data/topp-meta.json (spør D1 om antall per år)

Første gang må «hentet» fylles med det som allerede er hentet (fra en lokal full innhenting):
       python3 scripts/oppdater_regnskap.py frø                  -> data/regnskap_nye/d1/40-hentet-*.sql
"""
import argparse, glob, json, os, re, shutil, subprocess, sys, time

sys.path.insert(0, os.path.dirname(__file__))
import bygg_database as B  # noqa: E402  (samme retting av tallene og samme SQL som den fulle byggingen)

ROOT = os.path.join(os.path.dirname(__file__), "..")
ALLE = os.path.join(ROOT, "data", "regnskap_alle")
NYE = os.path.join(ROOT, "data", "regnskap_nye")
SQLDIR = os.path.join(NYE, "d1")
ENHETER = os.path.join(ALLE, "enheter.jsonl")
UTE = ("NUF",)  # utenlandske foretak er ikke med i listene
# Nye selskaper vi ikke har hentet før, tas med når de er aksjeselskaper (som i den fulle innhentingen fra
# aksjeeierboken). Andre former som allerede er med (stiftelser, samvirkeforetak ...), oppdateres som før.
NYE_FORMER = ("AS", "ASA")
NYLIG = int(time.strftime("%Y")) - 2


def enheter():
    """Enhetsregisteret, kompakt: {orgnr: enhet}."""
    with open(ENHETER, encoding="utf-8") as f:
        return {line[8:17]: line for line in f}


def siste_aar(e):
    v = str(e.get("siste") or "")
    return int(v) if v.isdigit() else 0


def med(e):
    """Selskapet skal være med i listene (som i bygg_database.py)."""
    return not (e.get("konkurs") or e.get("avvikling") or e.get("form") in UTE)


def les_hentet(path):
    """Eksporten av «hentet» fra D1: INSERT INTO "hentet" ("org","siste") VALUES('915136613',2025);"""
    ut = {}
    if os.path.exists(path):
        for m in re.finditer(r"VALUES\s*\('(\d{9})',\s*(-?\d+)\)", open(path, encoding="utf-8").read()):
            ut[m.group(1)] = int(m.group(2))
    return ut


def ny_mappe():
    os.makedirs(SQLDIR, exist_ok=True)
    for gammel in glob.glob(os.path.join(SQLDIR, "*.sql")):
        os.remove(gammel)


def velg(a):
    """Selskapene som skal hentes i natt, og de som skal fjernes."""
    hentet = les_hentet(os.path.join(NYE, "hentet.sql"))
    if not hentet and not a.tom:
        sys.exit("Fant ikke data/regnskap_nye/hentet.sql med innhold. Fyll «hentet» først (se frø), eller bruk --tom.")
    ents = enheter()
    kandidater, fjern = [], []
    for o, line in ents.items():
        e = json.loads(line)
        s, h = siste_aar(e), hentet.get(o)
        if not med(e):
            if h is not None and h >= 0:
                fjern.append(o)
            continue
        if s and (h is not None and s > h or h is None and e.get("form") in NYE_FORMER and s >= NYLIG):
            # Nyere regnskap enn vi har, eller et nytt aksjeselskap med et regnskap fra de siste årene
            kandidater.append((-s, o))
    # Selskaper som er slettet fra Enhetsregisteret, fjernes også
    fjern += [o for o, h in hentet.items() if h >= 0 and o not in ents]
    # De nyeste regnskapsårene først. Resten hentes de neste nettene.
    valgt = [o for _, o in sorted(kandidater)][: a.maks or None]
    os.makedirs(NYE, exist_ok=True)
    for navn in ("regnskap.jsonl", "mangler.txt", "feil.txt"):  # en ny natt starter med tomme filer
        if os.path.exists(os.path.join(NYE, navn)):
            os.remove(os.path.join(NYE, navn))
    open(os.path.join(NYE, "orgnr.txt"), "w", encoding="utf-8").write("".join(o + "\n" for o in valgt))
    open(os.path.join(NYE, "fjern.txt"), "w", encoding="utf-8").write("".join(o + "\n" for o in sorted(fjern)))
    print(f"{len(hentet):,} hentet fra før. Henter {len(valgt):,} av {len(kandidater):,} med nyere regnskap, "
          f"fjerner {len(fjern):,}.", flush=True)


def bygg(a):
    """SQL for selskapene som ble hentet i natt: nye og oppdaterte rader, og fjerning."""
    fx = B.rates()
    ents = enheter()
    hentede, acc, cur = set(), {}, {}
    if os.path.exists(os.path.join(NYE, "regnskap.jsonl")):
        for line in open(os.path.join(NYE, "regnskap.jsonl"), encoding="utf-8"):
            d = json.loads(line)
            hentede.add(d["org"])
            if d["år"]:
                acc[d["org"]], cur[d["org"]] = d["år"], d.get("valuta")
    for navn in ("mangler.txt", "feil.txt"):
        if os.path.exists(os.path.join(NYE, navn)):
            hentede |= {o.strip() for o in open(os.path.join(NYE, navn), encoding="utf-8") if len(o.strip()) == 9}
    fjern = {o.strip() for o in open(os.path.join(NYE, "fjern.txt"), encoding="utf-8") if len(o.strip()) == 9} \
        if os.path.exists(os.path.join(NYE, "fjern.txt")) else set()

    sel_rows, aar_rows, siste = [], [], {}
    for o in sorted(hentede):
        e = json.loads(ents[o]) if o in ents else None
        siste[o] = siste_aar(e) if e else 0
        if not e or not med(e):
            fjern.add(o)
            continue
        if o not in acc:
            continue
        e["fylke"] = B.FYLKER.get((e.get("knr") or "")[:2])
        e["kommune"] = (e.get("kommune") or "").title() or None
        sel_rows.append((o, e["navn"], e["kommune"]))
        aar_rows.extend(B.rows_for(e, acc[o], cur[o], fx))
    for o in fjern:
        siste[o] = -1

    ny_mappe()
    open(os.path.join(SQLDIR, "00-skjema.sql"), "w", encoding="utf-8").write(B.SCHEMA)
    files = B.write_sql("10-selskap", "selskap", ("org", "navn", "kommune"), sel_rows, sqldir=SQLDIR)
    naering = json.load(open(os.path.join(ALLE, "naering.json"), encoding="utf-8"))
    files += B.write_sql("20-naering", "naering", ("kode", "navn"), naering.items(), sqldir=SQLDIR)
    files += B.write_sql("30-aar", "aar", B.COLS, aar_rows, sqldir=SQLDIR)
    if fjern:
        liste = sorted(fjern)
        with open(os.path.join(SQLDIR, "35-fjern.sql"), "w", encoding="utf-8") as f:
            for i in range(0, len(liste), 500):
                inn = ",".join(f"'{o}'" for o in liste[i:i + 500])
                f.write(f"DELETE FROM aar WHERE org IN ({inn});\nDELETE FROM selskap WHERE org IN ({inn});\n")
        files.append(f.name)
    files += B.write_sql("40-hentet", "hentet", ("org", "siste"), sorted(siste.items()), sqldir=SQLDIR)
    # Kommunene til selskapene i natt, så filteret på topplistesiden får med nye kommuner (meta)
    kom = {}
    for o, _, k in sel_rows:
        e = json.loads(ents[o])
        if e.get("knr") and k and B.FYLKER.get(e["knr"][:2]):
            kom[e["knr"]] = (k, B.FYLKER[e["knr"][:2]])
    json.dump({"kommuner": kom, "valuta": fx}, open(os.path.join(NYE, "natt.json"), "w", encoding="utf-8"), ensure_ascii=False)
    print(f"{len(hentede):,} hentet: {len(sel_rows):,} selskaper med {len(aar_rows):,} rader, {len(fjern):,} fjernes. "
          f"-> {len(files)} filer i {SQLDIR}", flush=True)


def d1(sql):
    """Spør D1-databasen «klover» (krever CLOUDFLARE_API_TOKEN og CLOUDFLARE_ACCOUNT_ID)."""
    npx = shutil.which("npx") or "npx"
    ut = subprocess.run([npx, "--yes", "wrangler@4.169.1", "d1", "execute", "klover", "--remote", "-c", "proxy/wrangler.toml",
                         "--json", "--command", sql], cwd=ROOT, capture_output=True, text=True, check=True).stdout
    return json.loads(ut[ut.index("["):])[0]["results"]


def meta(a):
    """data/topp-meta.json: dato, antall selskaper og per år, valutakursene og kommunene i listene."""
    m = json.load(open(B.META, encoding="utf-8")) if os.path.exists(B.META) else {}
    natt = json.load(open(os.path.join(NYE, "natt.json"), encoding="utf-8")) if os.path.exists(os.path.join(NYE, "natt.json")) else {}
    per_aar = {str(r["ar"]): r["n"] for r in d1("SELECT ar, count(*) AS n FROM aar GROUP BY ar ORDER BY ar")}
    selskaper = d1("SELECT count(*) AS n FROM selskap")[0]["n"]
    kom = {k: (n, f) for k, n, f in m.get("kommuner", [])}
    kom.update({k: tuple(v) for k, v in natt.get("kommuner", {}).items()})
    fx = natt.get("valuta") or m.get("valuta") or {}
    ny = {"generert": time.strftime("%Y-%m-%d"), "selskaper": selskaper, "per_år": per_aar,
          "valuta": {k: {y: round(r, 6) for y, r in v.items()} for k, v in fx.items()},
          "kommuner": sorted([[k, n, f] for k, (n, f) in kom.items()], key=lambda x: x[1])}
    # Datoen er når tallene sist endret seg: uten endringer skrives ikke filen (og det blir ingen ny commit)
    if {**ny, "generert": None} == {**m, "generert": None}:
        print("Ingen endringer i tallene.", flush=True)
        return
    json.dump(ny, open(B.META, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(f"-> {B.META}: {selskaper:,} selskaper, per år {per_aar}", flush=True)


def fro(a):
    """Fyller «hentet» med det en lokal full innhenting (data/regnskap_alle) allerede har hentet, så første natt
    bare henter det som er nytt siden da. Året er sisteInnsendteAarsregnskap i enheter.jsonl fra samme innhenting."""
    ents = enheter()
    hentede = set()
    for line in open(os.path.join(ALLE, "regnskap.jsonl"), encoding="utf-8"):
        hentede.add(line[8:17])
    for navn in ("mangler.txt", "feil.txt"):
        if os.path.exists(os.path.join(ALLE, navn)):
            hentede |= {o.strip() for o in open(os.path.join(ALLE, navn), encoding="utf-8") if len(o.strip()) == 9}
    siste = {o: (siste_aar(json.loads(ents[o])) if o in ents else 0) for o in hentede}
    ny_mappe()
    open(os.path.join(SQLDIR, "00-skjema.sql"), "w", encoding="utf-8").write(B.SCHEMA)
    files = B.write_sql("40-hentet", "hentet", ("org", "siste"), sorted(siste.items()), sqldir=SQLDIR)
    print(f"{len(siste):,} selskaper -> {len(files) + 1} filer i {SQLDIR}", flush=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="steg", required=True)
    v = sub.add_parser("velg")
    v.add_argument("--maks", type=int, default=60000, help="høyst så mange selskaper i én natt (rundt 25 i sekundet)")
    v.add_argument("--tom", action="store_true", help="tillat at «hentet» er tom (henter alt)")
    sub.add_parser("bygg")
    sub.add_parser("meta")
    sub.add_parser("frø")
    a = ap.parse_args()
    {"velg": velg, "bygg": bygg, "meta": meta, "frø": fro}[a.steg](a)


if __name__ == "__main__":
    main()
