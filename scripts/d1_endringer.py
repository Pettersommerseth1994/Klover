"""Felles for de nattlige jobbene mot D1-databasen «klover-mcp»: nedlasting fra Brreg, lesing av det som ligger i D1,
og SQL-filer som bare skriver endringene.

D1 tar betalt per skrevne rad (over 50 millioner i måneden, og hver indeks teller som en rad til), så store tabeller
skrives ikke på nytt hver natt. Hver rad har en kort hash (kolonnen h) av innholdet. Jobben leser nøkkel og hash fra
D1, sammenligner med dagens data og skriver bare nye, endrede og fjernede rader. Det som kommer til eller forsvinner,
logges i vervlogg, og det er den som blir rollehistorikken.

Lesingen skjer med vanlige spørringer i sider, ikke med «wrangler d1 export», som blokkerer databasen mens den kjører.
"""
import glob, gzip, hashlib, json, os, subprocess, time, urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
WRANGLER = ["npx", "--yes", "wrangler@4.169.1"]
MAX_STMT = 90_000   # D1 tåler 100 kB per setning
MAX_FIL = 4_000_000

# Endringslogg for roller: personer (pid) og regnskapsførere/revisorer (pid = «o» + organisasjonsnummeret)
VERVLOGG = """
CREATE TABLE IF NOT EXISTS vervlogg (pid TEXT NOT NULL, orgnr TEXT NOT NULL, rolle TEXT NOT NULL, endring TEXT NOT NULL,
  dato TEXT NOT NULL, registrert TEXT, navn TEXT, aar TEXT, PRIMARY KEY (orgnr, pid, rolle, endring, dato)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS vervlogg_pid ON vervlogg (pid, dato);
CREATE INDEX IF NOT EXISTS vervlogg_dato ON vervlogg (dato, rolle);
"""


def hent(url, path, accept=None, maks_alder=12 * 3600):
    """Laster ned på nytt hvis filen er eldre enn tolv timer. Brreg bryter av og til forbindelsen, så vi prøver flere ganger."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    navn = os.path.basename(path)
    if os.path.exists(path) and time.time() - os.path.getmtime(path) < maks_alder:
        print(f"Bruker nedlastingen fra i dag: {navn}, {os.path.getsize(path) / 1e6:.0f} MB", flush=True)
        return path
    headers = {"User-Agent": "Mozilla/5.0 (compatible; dataimport)"}
    if accept:
        headers["Accept"] = accept
    for forsok in range(1, 6):
        tmp = path + ".del"
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=300) as r, open(tmp, "wb") as f:
                while True:
                    b = r.read(1 << 20)
                    if not b:
                        break
                    f.write(b)
            with gzip.open(tmp) as g:  # sjekker at filen er hel
                while g.read(1 << 24):
                    pass
            os.replace(tmp, path)
            print(f"Hentet {navn}: {os.path.getsize(path) / 1e6:.0f} MB", flush=True)
            return path
        except Exception as e:
            print(f"Forsøk {forsok} på {navn} feilet: {e}", flush=True)
            time.sleep(20)
    raise SystemExit(f"Klarte ikke å laste ned {navn}")


def hash_av(*verdier):
    return hashlib.sha1("\x1f".join("" if v is None else str(v) for v in verdier).encode()).hexdigest()[:10]


def sql_val(v):
    if v is None:
        return "NULL"
    if isinstance(v, bool):
        return "1" if v else "0"
    if isinstance(v, (int, float)):
        return str(v)
    return "'" + str(v).replace("'", "''") + "'"


def _mal(lokal):
    return ["--local", "-c", "mcp/wrangler.dev.toml", "--persist-to", "proxy/.wrangler/state"] if lokal else ["--remote", "-c", "mcp/wrangler.toml"]


def sporring(sql, lokal=False, db="klover-mcp"):
    for forsok in range(1, 4):
        r = subprocess.run(WRANGLER + ["d1", "execute", db, "--json", "--command", sql] + _mal(lokal),
                           cwd=ROOT, capture_output=True, text=True)
        if r.returncode == 0:
            return json.loads(r.stdout)[0]["results"]
        feil = (r.stderr or "") + (r.stdout or "")
        if "no such table" in feil or "no such column" in feil:
            raise LookupError(feil)
        print(f"Spørringen feilet (forsøk {forsok}): {feil[-400:]}", flush=True)
        time.sleep(15)
    raise SystemExit("Klarte ikke å lese fra D1")


def les(tabell, nokler, lokal=False, side=50_000):
    """(nøkkel -> h, mangler_h) for hele tabellen, lest i sider sortert på primærnøkkelen.
    Gir (None, False) når tabellen ikke finnes. Mangler tabellen kolonnen h (laget før endringsloggen), leses
    nøklene med h = None, så alle radene skrives én gang med hash."""
    kol = ", ".join(nokler)
    hcol, mangler_h = "h", False
    ut, siste, t0 = {}, None, time.time()
    while True:
        hvor = f"WHERE ({kol}) > ({', '.join(sql_val(v) for v in siste)})" if siste else ""
        try:
            rader = sporring(f"SELECT {kol}, {hcol} AS h FROM {tabell} {hvor} ORDER BY {kol} LIMIT {side}", lokal)
        except LookupError as e:
            if "no such column" in str(e) and not mangler_h:
                hcol, mangler_h = "NULL", True
                continue
            return None, False
        for r in rader:
            ut[tuple(r[k] for k in nokler)] = r["h"]
        if len(rader) < side:
            print(f"Leste {len(ut):,} rader fra {tabell} i D1 ({time.time() - t0:.0f} s)", flush=True)
            return ut, mangler_h
        siste = tuple(rader[-1][k] for k in nokler)


class Skriver:
    """Skriver SQL-filer på rundt 4 MB, med mange rader per setning. Filene importeres i rekkefølge."""

    def __init__(self, mappe):
        self.mappe = mappe
        os.makedirs(mappe, exist_ok=True)
        for f in glob.glob(os.path.join(mappe, "*.sql")):
            os.remove(f)
        self.nr, self.buf, self.size, self.setninger = 0, [], 0, 0

    def sql(self, s):
        self.buf.append(s)
        self.size += len(s)
        self.setninger += 1
        if self.size > MAX_FIL:
            self.ny_fil()

    def ny_fil(self):
        if self.buf:
            with open(os.path.join(self.mappe, f"{self.nr:03d}.sql"), "w", encoding="utf-8") as fo:
                fo.write("\n".join(self.buf) + "\n")
            self.nr += 1
            self.buf, self.size = [], 0

    def sett_inn(self, tabell, rader, modus="INSERT OR REPLACE"):
        stmt, slen = [], 0
        for row in rader:
            v = "(" + ",".join(sql_val(x) for x in row) + ")"
            if slen + len(v) > MAX_STMT and stmt:
                self.sql(f"{modus} INTO {tabell} VALUES " + ",".join(stmt) + ";")
                stmt, slen = [], 0
            stmt.append(v)
            slen += len(v) + 1
        if stmt:
            self.sql(f"{modus} INTO {tabell} VALUES " + ",".join(stmt) + ";")

    def for_noklene(self, start, nokler, verdier):
        """«start WHERE (nøkler) IN (VALUES ...)» for alle nøklene, delt opp så hver setning holder seg under grensen."""
        kol = ", ".join(nokler)
        stmt, slen = [], 0
        for row in verdier:
            v = "(" + ",".join(sql_val(x) for x in row) + ")"
            if slen + len(v) > MAX_STMT and stmt:
                self.sql(f"{start} WHERE ({kol}) IN (VALUES " + ",".join(stmt) + ");")
                stmt, slen = [], 0
            stmt.append(v)
            slen += len(v) + 1
        if stmt:
            self.sql(f"{start} WHERE ({kol}) IN (VALUES " + ",".join(stmt) + ");")

    def slett(self, tabell, nokler, verdier):
        self.for_noklene(f"DELETE FROM {tabell}", nokler, verdier)

    def lukk(self):
        self.ny_fil()
        return self.nr


def endringer(gammel, ny, maks_fjernet=0.05, navn="tabellen"):
    """gammel: nøkkel -> h fra D1, eller None når tabellen ikke finnes. ny: nøkkel -> (h, rad).
    Gir (nye nøkler, endrede nøkler, fjernede nøkler, første_gang). Første gang logges ingenting."""
    if gammel is None:
        return list(ny), [], [], True
    nye = [k for k in ny if k not in gammel]
    endret = [k for k, (h, _) in ny.items() if k in gammel and gammel[k] != h]
    fjernet = [k for k in gammel if k not in ny]
    if gammel and len(fjernet) > maks_fjernet * len(gammel):
        raise SystemExit(f"{len(fjernet):,} av {len(gammel):,} rader i {navn} ville blitt fjernet. Det ser feil ut, avbryter uten å skrive noe.")
    return nye, endret, fjernet, False
