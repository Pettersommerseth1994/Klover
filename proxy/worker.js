// klover-proxy – Cloudflare Worker for Kløver.
//   GET /regnskap/{orgnr}  Regnskapsregisteret sender ikke CORS-headere, så nettleseren kan ikke kalle det direkte.
//                          Svaret caches i ett døgn.
//   GET /topp?liste=...    Topplister fra D1-databasen «klover» (bygget med scripts/bygg_database.py).
//   GET /segment?...       Segmentering av alle virksomheter fra «klover-mcp» (scripts/bygg_segment.py).
//   GET /eiere/meta, /eiere/{orgnr}, /endelige/{orgnr}, /eierskap/{id}, /personsok?q=..., /verv/{id}, /endringer/{orgnr}
//                          Aksjonærregisteret fra D1-databasen «klover-eiere» (scripts/bygg_eierdatabase.py).
//                          Bare når databasen er koblet til (binding EIERE); ellers svarer de 404 og siden bruker eksempeldata.
//                          /endelige/{orgnr}: de endelige eierne, regnet ut gjennom alle ledd (eierdata.js).
//                          /verv/{id}: vervene og de nærmeste forbindelsene til en person, fra «klover-mcp» (binding MCP_DB).
//                          /endringer/{orgnr}: endringer i ledelse, styre, regnskapsfører og revisor som Kløver har logget.
//   GET /holding?liste=... Personlige holdingselskaper fra tabellen holding i «klover-eiere» (scripts/bygg_holding.py).
//   GET /sokt, POST /sokt  «Mest søkt på» i søket: listen, og telleren nettsiden sender ID-en til når noen åpner et treff
//                          fra søket (soktdata.js, tabellen sokt i «klover-eiere»).
import { hentTopp, normaliserTopp } from './topplister.js';
import { segment, normaliser } from './segment.js';
import { eierePost, endeligeEiere, eierskapPost, personsok, normTok } from './eierdata.js';
import { vervForEier, endringerForSelskap } from './vervdata.js';
import { hentHolding, normaliserHolding } from './holding.js';
import { tellSok, mestSokt } from './soktdata.js';
import { ipNokkel, innenfor } from './grenser.js';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };
const json = (body, status = 200, cache = 'no-store') =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': cache, ...CORS } });
const forMange = (melding, headers = CORS) => new Response(JSON.stringify({ feil: melding }),
  { status: 429, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Retry-After': '60', ...headers } });

// Søk som ikke ligger i mellomlageret, går til databasen, og D1 tar betalt per lest rad. De har derfor egne grenser:
// per besøkende (TUNG_GRENSE) og for alle samlet per Cloudflare-lokasjon (TUNG_NORGE og TUNG_UTLAND). Den samlede
// grensen er strengere for trafikk fra utlandet, så et angrep derfra ikke stopper søkene for brukerne i Norge.
// Grensene teller enheter på 50 000 leste rader: hvert søk trekker én enhet før det kjøres, og et tungt søk trekker
// resten etterpå. Grensene blir dermed et tak på hvor mange rader som kan leses per minutt, uansett hvilke søk som brukes.
const ENHET = 50000;
const tungeNokler = (req, env) => [[env.TUNG_GRENSE, ipNokkel(req)], [req.cf?.country === 'NO' ? env.TUNG_NORGE : env.TUNG_UTLAND, 'alle']];
async function tungGrense(req, env) {
  const [[per, ip], [alle, k]] = tungeNokler(req, env);
  if (!(await innenfor(per, ip))) return 'For mange søk. Vent et minutt og prøv igjen.';
  if (!(await innenfor(alle, k))) return 'Mange søker akkurat nå. Prøv igjen om et minutt.';
  return null;
}
function trekkResten(req, env, ctx, lest) {
  const ekstra = Math.min(Math.ceil((lest || 0) / ENHET) - 1, 60);
  if (ekstra <= 0) return;
  const nokler = tungeNokler(req, env);
  ctx.waitUntil(Promise.all(Array.from({ length: ekstra }, () => Promise.all(nokler.map(([b, k]) => innenfor(b, k))))).catch(() => {}));
}

async function regnskap(url, org, ctx) {
  const cache = caches.default;
  const key = new Request(url.origin + url.pathname);
  const hit = await cache.match(key);
  if (hit) return hit;
  const up = await fetch(`https://data.brreg.no/regnskapsregisteret/regnskap/${org}`, { headers: { Accept: 'application/json' } });
  const res = new Response(up.body, {
    status: up.status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': up.ok ? 'public, max-age=86400' : 'no-store', ...CORS },
  });
  if (up.ok) ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}

// Kopien av årsregnskapet som PDF. Brønnøysund sender den som nedlasting (Content-Disposition: attachment), så her
// sendes den videre med «inline», så nettleseren viser den i en ny fane. Mellomlagres en uke (dokumentet endres ikke).
async function aarsregnskapPdf(org, aar, ctx) {
  const cache = caches.default, key = new Request(`https://klover-proxy/aarsregnskap/${org}/${aar}`);
  const hit = await cache.match(key);
  if (hit) return hit;
  const up = await fetch(`https://data.brreg.no/regnskapsregisteret/regnskap/aarsregnskap/kopi/${org}/${aar}`).catch(() => null);
  if (!up?.ok) return new Response(up?.status === 404 ? 'Fant ikke årsregnskapet' : 'Brønnøysundregistrene svarte ikke. Prøv igjen om litt.',
    { status: up?.status === 404 ? 404 : 502, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
  const res = new Response(up.body, { headers: {
    'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="aarsregnskap-${aar}_${org}.pdf"`,
    'Cache-Control': 'public, max-age=604800', 'X-Content-Type-Options': 'nosniff',
  } });
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}

// ---------- Aksjonærregisteret ----------
// Persondata: bare oppslag på ett selskap eller én person om gangen, bare fra Kløver, og uten postnummer.
// Forespørsler uten opphav (Origin) fra Kløver avvises. Det stopper andre nettsider og enkle skript, men ikke
// den som forfalsker opphavet, så grensene per besøkende er den egentlige begrensningen.
const EIER_ORIGINS = ['https://kloverdata.no', 'https://www.kloverdata.no', 'https://xn--klver-wua.com', 'https://www.xn--klver-wua.com', 'http://localhost:5173', 'http://127.0.0.1:5173'];
const eierHeaders = req => {
  const o = req.headers.get('Origin');
  return { 'Access-Control-Allow-Origin': EIER_ORIGINS.includes(o) ? o : EIER_ORIGINS[0], 'Access-Control-Allow-Methods': 'GET, OPTIONS', Vary: 'Origin' };
};
// Nøkkelen i mellomlageret: bare stien, for personsøket de normaliserte ordene og antallet, og for holdinglisten det
// normaliserte søket
function eierNokkel(url) {
  if (url.pathname === '/holding') return `${url.origin}/holding?${normaliserHolding(url.searchParams)}`;
  if (url.pathname !== '/personsok') return url.origin + url.pathname;
  const q = new URLSearchParams({ q: normTok(url.searchParams.get('q')).join(' '), n: String(eierAntall(url)) });
  return `${url.origin}/personsok?${q}`;
}
const eierAntall = url => Math.min(Math.max(Math.trunc(+url.searchParams.get('n')) || 6, 1), 40);

async function eiere(url, env) {
  const p = url.pathname;
  if (p === '/eiere/meta') {
    const r = await env.EIERE.prepare("SELECT v FROM meta WHERE k = 'meta'").first();
    return r ? JSON.parse(r.v) : null;
  }
  let m = p.match(/^\/eiere\/(\d{9})$/);
  if (m) return { recs: await eierePost(env, m[1]) };
  m = p.match(/^\/endelige\/(\d{9})$/);
  if (m) return await endeligeEiere(env, m[1]);
  m = p.match(/^\/eierskap\/(\d{9}|[pf][0-9a-f]{12})$/);
  if (m) return { recs: await eierskapPost(env, m[1]) };
  if (p === '/personsok') return personsok(env, url.searchParams.get('q') || '', eierAntall(url));
  if (p === '/holding') return hentHolding(env, url.searchParams);
  if (p === '/sokt') return mestSokt(env);
  m = p.match(/^\/verv\/(p[0-9a-f]{12})$/);
  if (m) return (await vervForEier(env, m[1])) ?? undefined;
  m = p.match(/^\/endringer\/(\d{9})$/);
  if (m) return (await endringerForSelskap(env, m[1])) ?? undefined;
  return undefined;
}

// Telleren til «Mest søkt på». Svarer alltid 204 når forespørselen kommer fra Kløver, så nettsiden ikke venter på noe.
// Et treff telles høyst én gang i minuttet per besøkende (binding SOKT_GRENSE), så det tar tid å dytte noe opp på listen.
async function sokt(req, env) {
  const h = eierHeaders(req), tom = status => new Response(null, { status, headers: h });
  if (!env.EIERE) return tom(404);
  if (!EIER_ORIGINS.includes(req.headers.get('Origin'))) return tom(403);
  if (+(req.headers.get('Content-Length') || 0) > 64) return tom(413);
  const id = (await req.text()).trim();
  if (!(await innenfor(env.EIER_GRENSE, ipNokkel(req))) || !(await innenfor(env.SOKT_GRENSE, `${ipNokkel(req)}|${id}`))) return tom(204);
  try { await tellSok(env, id); } catch (e) { console.error('sokt', e?.message || e); }
  return tom(204);
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const isEier = /^\/(eiere|endelige|eierskap|personsok|verv|endringer|holding|sokt)(\/|$)/.test(url.pathname);
    if (req.method === 'OPTIONS') return new Response(null, { headers: isEier ? eierHeaders(req) : CORS });
    if (req.method === 'POST' && url.pathname === '/sokt') return sokt(req, env);
    if (req.method !== 'GET') return new Response('Ikke funnet', { status: 404, headers: CORS });
    if (isEier) {
      const h = eierHeaders(req);
      if (!env.EIERE) return new Response('Ikke funnet', { status: 404, headers: h });
      if (!EIER_ORIGINS.includes(req.headers.get('Origin'))) return new Response('Bare for kloverdata.no', { status: 403, headers: h });
      // Grense per besøkende (binding EIER_GRENSE), så det tar lang tid å hente ut registeret automatisk
      if (!(await innenfor(env.EIER_GRENSE, ipNokkel(req)))) return forMange('For mange oppslag. Vent et minutt og prøv igjen.', h);
      // Svaret caches uten CORS-headere (de avhenger av hvem som spør) og får dem lagt på her
      const cache = caches.default, key = new Request(eierNokkel(url));
      const hit = await cache.match(key);
      if (hit) return new Response(hit.body, { status: hit.status, headers: { ...Object.fromEntries(hit.headers), ...h } });
      // Personsøket leser mange rader, så søk som ikke er mellomlagret har samme grense som de andre søkene
      if (url.pathname === '/personsok') { const stopp = await tungGrense(req, env); if (stopp) return forMange(stopp, h); }
      let body;
      try { body = await eiere(url, env); } catch (e) { console.error('eiere', url.pathname, e?.message || e); return json({ feil: 'Databasen svarte ikke' }, 500); }
      if (body === undefined) return new Response('Ikke funnet', { status: 404, headers: h });
      if (body?.feil) return new Response(JSON.stringify(body), { status: 400, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...h } });
      // Én time, så en person som skjules forsvinner fra svarene innen en time
      const res = new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
      ctx.waitUntil(cache.put(key, res.clone()));
      return new Response(res.body, { headers: { ...Object.fromEntries(res.headers), ...h } });
    }
    const m = url.pathname.match(/^\/regnskap\/(\d{9})$/);
    const pdf = url.pathname.match(/^\/aarsregnskap\/(\d{9})\/(\d{4})$/);
    // Grense per besøkende på topplister, segmentering og regnskap (binding GRENSE): stopper skraping, ikke vanlig bruk
    if ((m || pdf || url.pathname === '/topp' || url.pathname === '/segment') && !(await innenfor(env.GRENSE, ipNokkel(req))))
      return forMange('For mange oppslag. Vent et minutt og prøv igjen.');
    if (m) return regnskap(url, m[1], ctx);
    if (pdf) return aarsregnskapPdf(pdf[1], pdf[2], ctx);
    if (url.pathname === '/segment') {
      // Tabellen endres bare om natten, så svarene caches i ti minutter. Nøkkelen er det normaliserte søket.
      const q = normaliser(url.searchParams);
      const cache = caches.default, key = new Request(`${url.origin}/segment?${q}`);
      const hit = await cache.match(key);
      if (hit) return hit;
      const stopp = await tungGrense(req, env);
      if (stopp) return forMange(stopp);
      try {
        const { lest, ...d } = await segment(q, env);
        trekkResten(req, env, ctx, lest);
        const res = d.feil ? json(d, 503) : json(d, 200, 'public, max-age=600');
        if (res.ok) ctx.waitUntil(cache.put(key, res.clone()));
        return res;
      } catch (e) {
        console.error('segment', url.search, e?.message || e);
        return json({ feil: 'Databasen svarte ikke' }, 500);
      }
    }
    if (url.pathname === '/topp') {
      // Topplistene endres bare når databasen bygges på nytt, så svarene caches i seks timer
      const q = normaliserTopp(url.searchParams);
      const cache = caches.default, key = new Request(`${url.origin}/topp?${q}`);
      const hit = await cache.match(key);
      if (hit) return hit;
      const stopp = await tungGrense(req, env);
      if (stopp) return forMange(stopp);
      // Prøver én gang til hvis databasen svarer med en forbigående feil
      for (let i = 0; i < 2; i++) {
        try {
          const { lest, ...d } = await hentTopp(q, env);
          trekkResten(req, env, ctx, lest);
          const res = d.feil ? json(d, 400) : json(d, 200, 'public, max-age=21600');
          if (res.ok) ctx.waitUntil(cache.put(key, res.clone()));
          return res;
        } catch (e) {
          console.error('topp', url.search, e?.message || e);
        }
      }
      return json({ feil: 'Databasen svarte ikke' }, 500);
    }
    return new Response('Ikke funnet', { status: 404, headers: CORS });
  },
};
