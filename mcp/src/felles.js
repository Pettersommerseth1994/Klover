// Felles hjelpere for verktøyene: navn, oppslag mot åpne API-er med cache, og kommuner.

// Pene navn fra STORE BOKSTAVER, samme regel som på nettsiden (nice() i assets/app.js):
// «NÆRINGS- OG FISKERIDEPARTEMENTET» blir «Nærings- og Fiskeridepartementet», «AS» og «N.A.» beholdes
const UP = new Set(['AS', 'ASA', 'ANS', 'DA', 'SA', 'BA', 'NUF', 'KS', 'IKS', 'A/S', 'HF', 'IL', 'BKS', 'BDO', 'SMN', 'DNB', 'DNV', 'OBOS']);
const SMALL = new Set(['og', 'i', 'av', 'for', 'på', 'til', 'med', 'fra', 'von', 'van', 'der', 'den', 'de', 'la', 'du']);
export const nice = n => String(n || '').toLowerCase().split(' ').map((w, i) => (UP.has(w.toUpperCase().replace(/,$/, '')) || (w.length <= 4 && /^[^aeiouyæøå\d]+$/.test(w)) || /^(\p{L}\.)+\p{L}?\.?,?$/u.test(w) ? w.toUpperCase()
  : i > 0 && SMALL.has(w) ? w : w.replace(/(^|[-/(])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()))).join(' ');

// Fjerner tomme felt, så svarene til Claude blir korte
export const rensk = o => {
  if (Array.isArray(o)) return o.map(rensk);
  if (!o || typeof o !== 'object') return o;
  const out = {};
  for (const [k, v] of Object.entries(o)) {
    if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) continue;
    out[k] = rensk(v);
  }
  return out;
};
export const runde = (x, d = 2) => (x == null || !isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
export const lenke = org => `https://kloverdata.no/#/selskap/${org}`;

// En feil i en kilde (registeret svarer ikke). Meldingen vises til brukeren.
export class Kildefeil extends Error {}

// Merket dashboardet setter på argumentene (dashboardFunksjon i verktoy.js), for svar som er større i dashboardet enn i
// Claude. Et symbol kommer ikke med i Object.entries, URLSearchParams eller JSON: det kan ikke sendes fra Claude og
// havner ikke i nøklene til mellomlageret.
export const FRA_DASHBOARD = Symbol('dashboard');

// Henter JSON fra et åpent API og cacher svaret i ttl sekunder. Gir null når registeret ikke har enheten (404),
// og { slettet: true, ... } når enheten er slettet (410).
export async function hentJson(url, ttl = 86400, kilde = 'Registeret') {
  const cache = caches.default, key = new Request(url);
  let res = await cache.match(key);
  if (!res) {
    let up;
    try {
      up = await fetch(url, { headers: { Accept: 'application/json' } });
    } catch (e) {
      throw new Kildefeil(`${kilde} svarte ikke. Prøv igjen om litt.`);
    }
    if (up.status === 404) return null;
    if (up.status === 410) return { slettet: true, ...(await up.json().catch(() => ({}))) };
    if (up.status === 400) throw new Kildefeil(`${kilde} godtok ikke søket. Sjekk verdiene og prøv igjen.`);
    if (!up.ok) throw new Kildefeil(`${kilde} svarte med en feil (${up.status}). Prøv igjen om litt.`);
    res = new Response(up.body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${ttl}` } });
    await cache.put(key, res.clone());
  }
  return res.json();
}

// ---------- Kommuner ----------
// Brønnøysund har lista over gjeldende kommuner (nummer og navn). Den caches i en uke.
let KOMMUNER = null;
async function kommuner() {
  if (!KOMMUNER) {
    const d = await hentJson('https://data.brreg.no/enhetsregisteret/api/kommuner?size=1000', 604800, 'Enhetsregisteret');
    KOMMUNER = (d?._embedded?.kommuner || []).map(k => ({ nummer: k.nummer, navn: nice(k.navn) }));
  }
  return KOMMUNER;
}
// Kommunenummer -> navn
export const kommunenavn = async () => new Map((await kommuner()).map(k => [k.nummer, k.navn]));
const normer = s => String(s || '').toLowerCase().normalize('NFC').replace(/\s+kommune$/, '').trim();
// «Bærum», «bærum kommune» eller «3201» blir kommunenummeret. Kaster en Kildefeil med forslag når navnet er ukjent.
export async function kommunenummer(s) {
  const v = String(s).trim();
  if (/^\d{4}$/.test(v)) return v;
  const liste = await kommuner(), n = normer(v);
  const lik = liste.filter(k => normer(k.navn) === n);
  if (lik.length === 1) return lik[0].nummer;
  // Starten på navnet, eller starten på et ord i det («Høland» gir Aurskog-Høland), men ikke midt i et ord («Fjell» er ikke Hattfjelldal)
  const delvis = liste.filter(k => normer(k.navn).startsWith(n) || normer(k.navn).includes(' ' + n) || normer(k.navn).includes('-' + n));
  if (delvis.length === 1) return delvis[0].nummer;
  const forslag = (lik.length ? lik : delvis).slice(0, 8).map(k => `${k.navn} (${k.nummer})`);
  throw new Kildefeil(forslag.length ? `Flere kommuner passer: ${forslag.join(', ')}. Oppgi kommunenummeret.` : `Fant ingen kommune som heter «${v}».`);
}

// Næringshovedområder, samme inndeling som topplistene (scripts/bygg_database.py og SECTIONS i assets/app.js)
export const BRANSJER = {
  A: 'Jordbruk, skogbruk og fiske', B: 'Bergverk og utvinning', C: 'Industri', D: 'Kraftforsyning', E: 'Vann, avløp og renovasjon',
  F: 'Bygg og anlegg', G: 'Varehandel', H: 'Transport og lagring', I: 'Overnatting og servering', J: 'Informasjon og kommunikasjon',
  K: 'Finans og forsikring', L: 'Eiendom', M: 'Faglig og teknisk tjenesteyting', N: 'Forretningsmessig tjenesteyting',
  O: 'Offentlig administrasjon', P: 'Undervisning', Q: 'Helse og sosial', R: 'Kultur og fritid', S: 'Annen tjenesteyting',
};
