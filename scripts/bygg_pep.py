"""Bygger PEP-listen (politisk eksponerte personer i Norge) i D1-databasen «klover-mcp», fra offisielle kilder.

Stillingene følger forskrift 1. oktober 2026 om stillinger og funksjoner som medfører status som politisk eksponert
person (Finansdepartementet, hjemmel i hvitvaskingsloven § 2 bokstav f). Rapporteringspliktige skal bruke den senest
1. januar 2027. Forskriften er en uttømmende liste over 64 stillinger, uten kommuner og fylker.

Kilder (alle åpne data under NLOD):
    Stortinget        data.stortinget.no: stortingsrepresentantene, vararepresentantene som møter nå, og regjeringen
    Regjeringen       regjeringen.no: statssekretærene, fra sidene om politisk ledelse i hvert departement
    Enhetsregisteret  Brønnøysundregistrene: departementsrådene, lederne og styrene i etatene og foretakene
                      forskriften nevner, og sentralstyrene i partiene på Stortinget
    Kongen            fast oppføring (Grunnloven)

Dekker ikke (se DEKKER_IKKE i mcp/src/pep.js, som vises i svarene): dommerne i Høyesterett, de andre dommerne i
Arbeidsretten, norske dommere ved internasjonale domstoler, ambassadørene, generalløytnantene og viseadmiralene,
riksrevisjonskollegiet, lederen i Gjenopptakelseskommisjonen, lederen for NBIM, direktøren i RME, lederen i IOM Norge
og direktøren i UNDPs senter for godt styresett. Heller ikke familiemedlemmer, kjente medarbeidere eller utenlandske PEP-er.

Personvern: bare navn og fødselsår lagres, ikke fødselsdatoen. Personnøkkelen verv_id (personnokkel.py) er en HMAC av
navnet og fødselsdatoen, så personene kan kobles helt sikkert til rollene i Enhetsregisteret. Uten den hemmelige
nøkkelen lagres verv_id som NULL, og MCP-en sammenligner bare navn og fødselsår.

D1: tabellen pep oppdateres, den byttes ikke ut. Hver rad har forst_sett og sist_sett. En person som ikke lenger er i
stillingen, blir liggende med sist_sett fra siste gang kilden viste personen, og slettes etter to år (hvitvaskingsloven
krever forsterkede tiltak i minst ett år etter at en PEP har gått av). pep_meta har datoen hver kilde sist ble hentet
uten feil («hentet:Stortinget» osv.). En rad er nåværende når sist_sett er lik den datoen. Feiler en kilde, skrives
verken radene eller datoen for den kilden, så ingen ser ut til å ha sluttet.

Kjør:  python3 scripts/bygg_pep.py
Importer lokalt (fra rotmappen):
    npx wrangler d1 execute klover-mcp --local -c mcp/wrangler.dev.toml --persist-to proxy/.wrangler/state --file data/pep/pep.sql
"""
import datetime, hashlib, html, json, os, re, sys, time, urllib.parse, urllib.request

sys.path.insert(0, os.path.dirname(__file__))

ROOT = os.path.join(os.path.dirname(__file__), "..")
DIR = os.path.join(ROOT, "data", "pep")
UA = "Mozilla/5.0 (compatible; Kloverdata/1.0; +https://kloverdata.no)"
ER = "https://data.brreg.no/enhetsregisteret/api"
REGJ = "https://www.regjeringen.no"
BEHOLD_DAGER = 730

# Departementene: daglig leder i Enhetsregisteret er departementsråden (regjeringsråden i SMK, utenriksråden i UD)
DEPARTEMENTER = {
    "972417777": "Statsministerens kontor", "983887457": "Arbeids- og inkluderingsdepartementet",
    "972417793": "Barne- og familiedepartementet", "932384469": "Digitaliserings- og forvaltningsdepartementet",
    "977161630": "Energidepartementet", "972417807": "Finansdepartementet", "972417823": "Forsvarsdepartementet",
    "983887406": "Helse- og omsorgsdepartementet", "972417831": "Justis- og beredskapsdepartementet",
    "972417882": "Klima- og miljødepartementet", "972417858": "Kommunal- og distriktsdepartementet",
    "972417866": "Kultur- og likestillingsdepartementet", "872417842": "Kunnskapsdepartementet",
    "972417874": "Landbruks- og matdepartementet", "912660680": "Nærings- og fiskeridepartementet",
    "972417904": "Samferdselsdepartementet", "972417920": "Utenriksdepartementet",
}

# Etatene og foretakene i forskriften: orgnr → (navn, stillingen til daglig leder, om styret er med)
ORGANER = {
    "971525681": ("Arbeidsretten", "Dommer i Arbeidsretten (leder av domstolen)", False),
    "971524758": ("Riksadvokaten", "Riksadvokaten", False),
    "986105174": ("Forsvaret", "Forsvarssjefen", False),
    "916075855": ("Forsvarsmateriell", "Direktøren for Forsvarsmateriell", False),
    "974760843": ("Riksrevisjonen", "Revisjonsdirektøren i Riksrevisjonen", False),
    "937884117": ("Norges Bank", None, True),
    "974761076": ("Skatteetaten", "Skattedirektøren", False),
    "974761343": ("Tolletaten", "Tolldirektøren", False),
    "840747972": ("Finanstilsynet", "Direktøren i Finanstilsynet", True),
    "914459265": ("Advokattilsynet", "Direktøren i Advokattilsynet", True),
    "926721720": ("Domstoladministrasjonen", "Direktøren i Domstoladministrasjonen", True),
    "982391490": ("Lotteri- og stiftelsestilsynet", "Direktøren i Lotteri- og stiftelsestilsynet", False),
    "974761246": ("Konkurransetilsynet", "Direktøren i Konkurransetilsynet", False),
    "974761335": ("Forbrukertilsynet", "Direktøren i Forbrukertilsynet", False),
    "982531950": ("Politidirektoratet", "Politidirektøren", False),
    "987248890": ("Spesialenheten for politisaker", "Sjefen for Spesialenheten for politisaker", False),
    "974769484": ("Politiets sikkerhetstjeneste (PST)", "Sjefen for Politiets sikkerhetstjeneste (PST)", False),
    "986186999": ("Statens sivilrettsforvaltning", "Direktøren i Statens sivilrettsforvaltning", False),
    "911830868": ("Kriminalomsorgsdirektoratet", "Direktøren i Kriminalomsorgsdirektoratet", False),
    "974760983": ("Direktoratet for samfunnssikkerhet og beredskap (DSB)", "Direktøren i DSB", False),
    "985165262": ("Nasjonal sikkerhetsmyndighet (NSM)", "Direktøren i NSM", False),
    "918929673": ("Sivil klareringsmyndighet", "Direktøren i Sivil klareringsmyndighet", False),
    "933024091": ("Direktoratet for eksportkontroll og sanksjoner (DEKSA)", "Direktøren for DEKSA", False),
    "983544622": ("Helsedirektoratet", "Direktøren i Helsedirektoratet", False),
    "983744516": ("Folkehelseinstituttet", "Direktøren i Folkehelseinstituttet", False),
    "974761122": ("Direktoratet for medisinske produkter", "Direktøren i Direktoratet for medisinske produkter", False),
    "985399077": ("Mattilsynet", "Administrerende direktør i Mattilsynet", False),
    "867668292": ("Direktoratet for strålevern og atomsikkerhet (DSA)", "Direktøren i DSA", False),
    "970205039": ("Norges vassdrags- og energidirektorat (NVE)", "Direktøren i NVE", False),
    "999601391": ("Miljødirektoratet", "Direktøren i Miljødirektoratet", False),
    "971032081": ("Statens vegvesen", "Direktøren i Statens vegvesen", False),
    "916810962": ("Jernbanedirektoratet", "Direktøren i Jernbanedirektoratet", False),
    "874783242": ("Kystverket", "Direktøren i Kystverket", False),
    "981105516": ("Luftfartstilsynet", "Direktøren i Luftfartstilsynet", False),
    "974761262": ("Sjøfartsdirektoratet", "Direktøren i Sjøfartsdirektoratet", False),
    "986174613": ("Havindustritilsynet", "Direktøren i Havindustritilsynet", False),
    "971203420": ("Fiskeridirektoratet", "Direktøren i Fiskeridirektoratet", False),
    "889640782": ("Arbeids- og velferdsetaten (NAV)", "Direktøren i Arbeids- og velferdsetaten (NAV)", False),
    "974761211": ("Arbeidstilsynet", "Direktøren i Arbeidstilsynet", False),
    "942114184": ("Husbanken", "Direktøren i Husbanken", False),
    "971278374": ("Statsbygg", "Direktøren i Statsbygg", False),
    "974446871": ("Nasjonal kommunikasjonsmyndighet (Nkom)", "Direktøren i Nkom", False),
    "974760746": ("Utlendingsdirektoratet (UDI)", "Direktøren i UDI", False),
    "971277882": ("Direktoratet for utviklingssamarbeid (Norad)", "Direktøren i Norad", False),
    "981544315": ("Landbruksdirektoratet", "Administrerende direktør i Landbruksdirektoratet", False),
    "971456523": ("Sysselmesteren på Svalbard", "Sysselmester på Svalbard", False),
    "926718304": ("Eksportfinansiering Norge", "Administrerende direktør i Eksportfinansiering Norge", True),
    "917082308": ("Bane NOR SF", "Daglig leder i Bane NOR SF", True),
    "983609155": ("Enova SF", "Daglig leder i Enova SF", True),
    "991627626": ("Gassnova SF", "Daglig leder i Gassnova SF", True),
    "986399445": ("Innovasjon Norge", "Daglig leder i Innovasjon Norge", True),
    "994598759": ("Norsk helsenett SF", "Daglig leder i Norsk helsenett SF", True),
    "962986633": ("Statnett SF", "Daglig leder i Statnett SF", True),
}

# Partiene på Stortinget (partikoden hos Stortinget → hovedorganisasjonen i Enhetsregisteret). Styret der er sentralstyret.
PARTIER = {
    "A": "971526939", "FrP": "970374825", "H": "870168012", "KrF": "939909494", "MDG": "971377461",
    "R": "971491450", "SV": "971526971", "Sp": "971278404", "V": "971278390",
}

STYRE = {"LEDE": "Leder", "NEST": "Nestleder", "MEDL": "Medlem"}
# Noen statlige organer har flere personer registrert som daglig leder samtidig. Alle tas med, med denne merknaden.
FLERE_LEDERE = "Enhetsregisteret har flere personer registrert som daglig leder i {}. Kontroller hvem som har stillingen nå."
VARA_MERKNAD = "Vararepresentanter er PEP når de møter fast i over 12 måneder."
DEPARTEMENTER_REGJ = "aid/id165 bfd/id298 dfd/id810 ed/id750 fd/id380 fin/id216 hod/id421 jd/id463 kd/id586 kdd/id504 kld/id668 kud/id545 lmd/id627 nfd/id709 sd/id791 smk/id875 ud/id833".split()


def hent(url, tekst=False, forsok=3):
    for i in range(forsok):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html" if tekst else "application/json"})
            t = time.time()
            with urllib.request.urlopen(req, timeout=40) as r:
                data = r.read().decode("utf-8", "replace")
            if time.time() - t > 10:
                print(f"  tregt svar ({time.time() - t:.0f} s): {url}", flush=True)
            return data if tekst else json.loads(data)
        except Exception as e:
            print(f"  feil ({e}): {url}", flush=True)
            if i == forsok - 1:
                raise
            time.sleep(2 + 3 * i)


def norm(s):
    return " ".join(str(s or "").lower().split())


def fullt_navn(n):
    return " ".join(x for x in (n.get("fornavn"), n.get("mellomnavn"), n.get("etternavn")) if x and x.strip())


def verv_id(navn, fodselsdato):
    """Samme personnøkkel som rollene i Enhetsregisteret (bygg_verv.py og mcp/src/verv.js). None uten den hemmelige nøkkelen."""
    if not fodselsdato:
        return None
    try:
        from personnokkel import nokkel
        return nokkel("v", norm(navn), fodselsdato)
    except SystemExit:
        return None


def ms_dato(v):
    """Datoene fra Stortinget kommer som /Date(461282400000+0200)/"""
    m = re.match(r"/Date\((-?\d+)([+-]\d{4})?\)/", str(v or ""))
    if not m:
        return None
    t = datetime.datetime(1970, 1, 1) + datetime.timedelta(milliseconds=int(m.group(1)))
    if m.group(2):
        t += datetime.timedelta(hours=int(m.group(2)[:3]), minutes=int(m.group(2)[0] + m.group(2)[3:]))
    return t.date().isoformat()


def rad(kategori, navn, fodt, stilling, organisasjon, kilde, url, orgnr=None, parti=None, merknad=None):
    navn = " ".join(str(navn).split())
    nokkel = "|".join([kilde, kategori, orgnr or organisasjon or "", norm(navn), fodt or ""])
    return {
        "id": hashlib.sha1(nokkel.encode()).hexdigest()[:16], "kategori": kategori, "navn": navn,
        "fodselsaar": int(fodt[:4]) if fodt else None, "verv_id": verv_id(navn, fodt), "stilling": stilling,
        "organisasjon": organisasjon, "orgnr": orgnr, "parti": parti, "kilde": kilde, "kilde_url": url, "merknad": merknad,
    }


# ---------- Kildene ----------
def kongen():
    return [rad("kongen", "Harald V", "1937-02-21", "Kongen", "Kongehuset", "Grunnloven", "https://www.kongehuset.no/")]


def stortinget():
    ut = []
    d = hent("https://data.stortinget.no/eksport/dagensrepresentanter?format=json")["dagensrepresentanter_liste"]
    if len(d) < 150:
        raise RuntimeError(f"bare {len(d)} representanter fra Stortinget")
    for r in d:
        navn = f"{r['fornavn']} {r['etternavn']}"
        url = f"https://www.stortinget.no/no/Representanter-og-komiteer/Representantene/Representant/?perid={urllib.parse.quote(r['id'])}"
        parti = (r.get("parti") or {}).get("navn")
        if r.get("vara_representant"):
            ut.append(rad("vara", navn, ms_dato(r.get("foedselsdato")), "Vararepresentant som møter på Stortinget", "Stortinget", "Stortinget", url, parti=parti, merknad=VARA_MERKNAD))
        else:
            ut.append(rad("stortinget", navn, ms_dato(r.get("foedselsdato")), "Stortingsrepresentant", "Stortinget", "Stortinget", url, parti=parti))
    g = hent("https://data.stortinget.no/eksport/regjering?format=json")["regjeringsmedlemmer_liste"]
    if len(g) < 10:
        raise RuntimeError(f"bare {len(g)} medlemmer av regjeringen fra Stortinget")
    for r in g:
        tittel = r.get("tittel") or "Statsråd"
        stilling = "Statsminister" if tittel == "Statsminister" else f"Statsråd ({tittel.lower()})"
        ut.append(rad("regjering", f"{r['fornavn']} {r['etternavn']}", ms_dato(r.get("foedselsdato")), stilling, r.get("departement") or "Regjeringen",
                      "Stortinget", "https://www.regjeringen.no/no/om-regjeringa/noverande/regjeringens-medlemmer/id2577/", parti=(r.get("parti") or {}).get("navn")))
    return ut


def regjeringen():
    """Statssekretærene. Sidene om politisk ledelse ligger ulikt i hvert departement, så skriptet leter gjennom
    forsiden, statsrådenes sider og sidene om politisk ledelse, og tar lenkene der teksten begynner med «Statssekretær»."""
    funnet = {}
    for d in DEPARTEMENTER_REGJ:
        dep = d.split("/")[0]
        sett, ko, sider = set(), [f"/no/dep/{d}/"], 0
        while ko and sider < 14:
            sti = ko.pop(0)
            if sti in sett:
                continue
            sett.add(sti)
            try:
                t = hent(REGJ + sti, tekst=True)
            except Exception as e:
                print(f"  regjeringen.no {sti}: {e}", flush=True)
                continue
            sider += 1
            time.sleep(0.3)
            for href, tekst in re.findall(r'href="([^"]+)"[^>]*>\s*([^<]{3,140}?)\s*<', t):
                tekst = html.unescape(tekst).strip()
                m = re.match(r"Statssekretær\s+(?:og\s+[a-zæøå ]+?\s+)?([A-ZÆØÅ][^()]+?)(?:\s*\(([^)]+)\))?$", tekst)
                if m and f"/no/dep/{dep}/" in href:
                    navn = " ".join(m.group(1).split())
                    funnet.setdefault((dep, norm(navn)), (navn, m.group(2), REGJ + href.split("?")[0], dep))
            for href in re.findall(rf'href="(/no/dep/{dep}/[^"#?]*/id\d+/)"', t):
                h = href.lower()
                if re.search(r"pol[a-z]*[_-]?(ledelse|leiing)|politisk|minister", h) and "statssekretar-" not in h and "radgiver" not in h:
                    ko.append(href)
    ut = []
    for (dep, _), (navn, parti, url, _) in sorted(funnet.items()):
        ut.append(rad("statssekretaer", navn, None, "Statssekretær", DEP_NAVN.get(dep, dep.upper()), "Regjeringen", url, parti=PARTI_KORT.get(parti, parti)))
    if len(ut) < 25:
        raise RuntimeError(f"bare {len(ut)} statssekretærer fra regjeringen.no")
    return ut


DEP_NAVN = {"aid": "Arbeids- og inkluderingsdepartementet", "bfd": "Barne- og familiedepartementet", "dfd": "Digitaliserings- og forvaltningsdepartementet",
            "ed": "Energidepartementet", "fd": "Forsvarsdepartementet", "fin": "Finansdepartementet", "hod": "Helse- og omsorgsdepartementet",
            "jd": "Justis- og beredskapsdepartementet", "kd": "Kunnskapsdepartementet", "kdd": "Kommunal- og distriktsdepartementet",
            "kld": "Klima- og miljødepartementet", "kud": "Kultur- og likestillingsdepartementet", "lmd": "Landbruks- og matdepartementet",
            "nfd": "Nærings- og fiskeridepartementet", "sd": "Samferdselsdepartementet", "smk": "Statsministerens kontor", "ud": "Utenriksdepartementet"}
PARTI_KORT = {"Ap": "Arbeiderpartiet", "H": "Høyre", "FrP": "Fremskrittspartiet", "Frp": "Fremskrittspartiet", "SV": "Sosialistisk Venstreparti",
              "Sp": "Senterpartiet", "R": "Rødt", "MDG": "Miljøpartiet De Grønne", "KrF": "Kristelig Folkeparti", "V": "Venstre"}


def roller(orgnr):
    d = hent(f"{ER}/enheter/{orgnr}/roller")
    for g in d.get("rollegrupper", []):
        for r in g.get("roller", []):
            p = r.get("person")
            if not p or r.get("fratraadt") or r.get("avregistrert") or p.get("erDoed"):
                continue
            yield r["type"]["kode"], fullt_navn(p.get("navn") or {}), p.get("fodselsdato")


def enhetsregisteret():
    ut, feil = [], 0
    url = lambda o: f"https://virksomhet.brreg.no/nb/oppslag/enheter/{o}"
    for o, depnavn in DEPARTEMENTER.items():
        try:
            alle = [x for x in roller(o) if x[0] == "DAGL"]
            for kode, navn, fodt in alle:
                stilling = "Regjeringsråd" if o == "972417777" else "Utenriksråd (departementsråd)" if o == "972417920" else "Departementsråd"
                ut.append(rad("departement", navn, fodt, stilling, depnavn, "Enhetsregisteret", url(o), orgnr=o, merknad=FLERE_LEDERE.format(depnavn) if len(alle) > 1 else None))
        except Exception as e:
            feil += 1; print(f"  {depnavn}: {e}", flush=True)
        time.sleep(0.1)
    for o, (organ, leder, styre) in ORGANER.items():
        try:
            alle = list(roller(o))
            flere = sum(1 for k, _, _ in alle if k == "DAGL") > 1
            for kode, navn, fodt in alle:
                if kode == "DAGL" and leder:
                    ut.append(rad("leder", navn, fodt, leder, organ, "Enhetsregisteret", url(o), orgnr=o, merknad=FLERE_LEDERE.format(organ) if flere else None))
                elif kode in STYRE and styre:
                    stilling = f"{STYRE[kode]} av hovedstyret i Norges Bank" if o == "937884117" else f"{STYRE[kode]} av styret i {organ}"
                    ut.append(rad("styre", navn, fodt, stilling, organ, "Enhetsregisteret", url(o), orgnr=o))
        except Exception as e:
            feil += 1; print(f"  {organ}: {e}", flush=True)
        time.sleep(0.1)
    for pid, o in PARTIER.items():
        try:
            e = hent(f"{ER}/enheter/{o}")
            parti = " ".join(w.capitalize() if w not in ("DE",) else "De" for w in e["navn"].split()).replace("Sv - ", "SV – ")
            for kode, navn, fodt in roller(o):
                if kode in STYRE:
                    ut.append(rad("parti", navn, fodt, f"{STYRE[kode]} av sentralstyret", parti, "Enhetsregisteret", url(o), orgnr=o, parti=parti))
        except Exception as e:
            feil += 1; print(f"  parti {pid}: {e}", flush=True)
        time.sleep(0.1)
    if feil > 5 or len(ut) < 150:
        raise RuntimeError(f"{feil} feil og {len(ut)} personer fra Enhetsregisteret")
    return ut


def sql_val(v):
    if v is None:
        return "NULL"
    if isinstance(v, int):
        return str(v)
    return "'" + str(v).replace("'", "''") + "'"


KOLONNER = ["id", "kategori", "navn", "fodselsaar", "verv_id", "stilling", "organisasjon", "orgnr", "parti", "kilde", "kilde_url", "merknad", "forst_sett", "sist_sett"]
SCHEMA = f"""CREATE TABLE IF NOT EXISTS pep (id TEXT PRIMARY KEY, kategori TEXT NOT NULL, navn TEXT NOT NULL, fodselsaar INTEGER, verv_id TEXT,
  stilling TEXT NOT NULL, organisasjon TEXT, orgnr TEXT, parti TEXT, kilde TEXT NOT NULL, kilde_url TEXT, merknad TEXT,
  forst_sett TEXT NOT NULL, sist_sett TEXT NOT NULL) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS pep_verv ON pep (verv_id);
CREATE TABLE IF NOT EXISTS pep_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID;"""


def main():
    t0, idag = time.time(), datetime.date.today().isoformat()
    os.makedirs(DIR, exist_ok=True)
    kilder = {"Kongen": kongen, "Stortinget": stortinget, "Regjeringen": regjeringen, "Enhetsregisteret": enhetsregisteret}
    rader, hentet = {}, {}
    for navn, fn in kilder.items():
        try:
            r = fn()
        except Exception as e:
            print(f"{navn}: hoppet over ({e})", flush=True)
            continue
        hentet["Grunnloven" if navn == "Kongen" else navn] = len(r)
        for x in r:
            rader.setdefault(x["id"], x)
        print(f"{navn}: {len(r)} personer ({time.time() - t0:.0f} s)", flush=True)
    if not hentet:
        raise SystemExit("Ingen kilder kunne hentes.")
    uten_nokkel = sum(1 for x in rader.values() if x["verv_id"] is None and x["fodselsaar"])
    if uten_nokkel:
        print(f"Merk: {uten_nokkel} personer med fødselsår fikk ikke verv_id (fant ikke den hemmelige nøkkelen).", flush=True)

    linjer = [SCHEMA]
    data = [[x.get(k) for k in KOLONNER[:-2]] + [idag, idag] for x in sorted(rader.values(), key=lambda x: x["id"])]
    oppdater = ", ".join(f"{k}=excluded.{k}" for k in KOLONNER if k not in ("id", "forst_sett"))
    for i in range(0, len(data), 200):
        verdier = ",".join("(" + ",".join(sql_val(v) for v in r) + ")" for r in data[i:i + 200])
        linjer.append(f"INSERT INTO pep ({','.join(KOLONNER)}) VALUES {verdier} ON CONFLICT(id) DO UPDATE SET {oppdater};")
    for k, n in hentet.items():
        linjer.append(f"INSERT INTO pep_meta VALUES ({sql_val('hentet:' + k)}, {sql_val(idag)}) ON CONFLICT(k) DO UPDATE SET v=excluded.v;")
    grense = (datetime.date.today() - datetime.timedelta(days=BEHOLD_DAGER)).isoformat()
    linjer.append(f"DELETE FROM pep WHERE sist_sett < {sql_val(grense)};")
    with open(os.path.join(DIR, "pep.sql"), "w", encoding="utf-8") as f:
        f.write("\n".join(linjer) + "\n")
    per = {}
    for x in rader.values():
        per[x["kategori"]] = per.get(x["kategori"], 0) + 1
    print(f"Skrev {len(rader)} rader til data/pep/pep.sql: {json.dumps(per, ensure_ascii=False)} ({time.time() - t0:.0f} s)")


if __name__ == "__main__":
    main()
