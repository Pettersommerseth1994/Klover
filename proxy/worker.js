// klover-proxy – Cloudflare Worker for Kløver.
//   GET /regnskap/{orgnr}  Regnskapsregisteret sender ikke CORS-headere, så nettleseren kan ikke kalle det direkte.
//                          Svaret caches i ett døgn.
//   GET /topp?liste=...    Topplister fra D1-databasen «klover» (bygget med scripts/bygg_database.py).
//   GET /segment?...       Segmentering av alle virksomheter fra «klover-mcp» (scripts/bygg_segment.py).
//   GET /eiere/meta, /eiere/{orgnr}, /eierskap/{id}, /personsok?q=..., /verv/{id}, /endringer/{orgnr}
//                          Aksjonærregisteret fra D1-databasen «klover-eiere» (scripts/bygg_eierdatabase.py).
//                          Bare når databasen er koblet til (binding EIERE); ellers svarer de 404 og siden bruker eksempeldata.
//                          /verv/{id}: vervene og de nærmeste forbindelsene til en person, fra «klover-mcp» (binding MCP_DB).
//                          /endringer/{orgnr}: endringer i ledelse, styre, regnskapsfører og revisor som Kløver har logget.
import { hentTopp } from './topplister.js';
import { segment } from './segment.js';
import { eierePost, eierskapPost, personsok } from './eierdata.js';
import { vervForEier, endringerForSelskap } from './vervdata.js';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };
const json = (body, status = 200, cache = 'no-store') =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': cache, ...CORS } });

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

// ---------- Aksjonærregisteret ----------
// Persondata: bare oppslag på ett selskap eller én person om gangen, bare fra Kløver, og uten postnummer.
const EIER_ORIGINS = ['https://xn--klver-wua.com', 'https://www.xn--klver-wua.com', 'http://localhost:5173', 'http://127.0.0.1:5173'];
const eierHeaders = req => {
  const o = req.headers.get('Origin');
  return { 'Access-Control-Allow-Origin': EIER_ORIGINS.includes(o) ? o : EIER_ORIGINS[0], 'Access-Control-Allow-Methods': 'GET, OPTIONS', Vary: 'Origin' };
};
async function eiere(url, env) {
  const p = url.pathname;
  if (p === '/eiere/meta') {
    const r = await env.EIERE.prepare("SELECT v FROM meta WHERE k = 'meta'").first();
    return r ? JSON.parse(r.v) : null;
  }
  let m = p.match(/^\/eiere\/(\d{9})$/);
  if (m) return { recs: await eierePost(env, m[1]) };
  m = p.match(/^\/eierskap\/(\d{9}|[pf][0-9a-f]{10})$/);
  if (m) return { recs: await eierskapPost(env, m[1]) };
  if (p === '/personsok') return personsok(env, url.searchParams.get('q') || '', Math.min(Math.max(+url.searchParams.get('n') || 6, 1), 40));
  m = p.match(/^\/verv\/(p[0-9a-f]{10})$/);
  if (m) return (await vervForEier(env, m[1])) ?? undefined;
  m = p.match(/^\/endringer\/(\d{9})$/);
  if (m) return (await endringerForSelskap(env, m[1])) ?? undefined;
  return undefined;
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const isEier = /^\/(eiere|eierskap|personsok|verv|endringer)(\/|$)/.test(url.pathname);
    if (req.method === 'OPTIONS') return new Response(null, { headers: isEier ? eierHeaders(req) : CORS });
    if (req.method !== 'GET') return new Response('Ikke funnet', { status: 404, headers: CORS });
    if (isEier) {
      const h = eierHeaders(req);
      if (!env.EIERE) return new Response('Ikke funnet', { status: 404, headers: h });
      // Grense per IP-adresse (binding EIER_GRENSE), så registeret ikke kan lastes ned automatisk
      if (env.EIER_GRENSE) {
        const { success } = await env.EIER_GRENSE.limit({ key: req.headers.get('CF-Connecting-IP') || 'ukjent' });
        if (!success) return new Response(JSON.stringify({ feil: 'For mange oppslag. Vent et minutt og prøv igjen.' }),
          { status: 429, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Retry-After': '60', ...h } });
      }
      // Svaret caches uten CORS-headere (de avhenger av hvem som spør) og får dem lagt på her
      const cache = caches.default, key = new Request(url.toString());
      const hit = await cache.match(key);
      if (hit) return new Response(hit.body, { status: hit.status, headers: { ...Object.fromEntries(hit.headers), ...h } });
      let body;
      try { body = await eiere(url, env); } catch (e) { console.error('eiere', url.pathname, e?.message || e); return json({ feil: 'Databasen svarte ikke' }, 500); }
      if (body === undefined) return new Response('Ikke funnet', { status: 404, headers: h });
      // Én time, så en person som skjules forsvinner fra svarene innen en time
      const res = new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
      ctx.waitUntil(cache.put(key, res.clone()));
      return new Response(res.body, { headers: { ...Object.fromEntries(res.headers), ...h } });
    }
    const m = url.pathname.match(/^\/regnskap\/(\d{9})$/);
    // Grense per IP-adresse på topplister og regnskap (binding GRENSE): stopper skraping, ikke vanlig bruk
    if ((m || url.pathname === '/topp' || url.pathname === '/segment') && env.GRENSE) {
      const { success } = await env.GRENSE.limit({ key: req.headers.get('CF-Connecting-IP') || 'ukjent' });
      if (!success) return new Response(JSON.stringify({ feil: 'For mange oppslag. Vent et minutt og prøv igjen.' }),
        { status: 429, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Retry-After': '60', ...CORS } });
    }
    if (m) return regnskap(url, m[1], ctx);
    if (url.pathname === '/segment') {
      // Tabellen endres bare om natten, så svarene caches i ti minutter
      const cache = caches.default, key = new Request(url.toString());
      const hit = await cache.match(key);
      if (hit) return hit;
      try {
        const d = await segment(url.searchParams, env);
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
      const cache = caches.default;
      const key = new Request(url.toString());
      const hit = await cache.match(key);
      if (hit) return hit;
      // Prøver én gang til hvis databasen svarer med en forbigående feil
      for (let i = 0; i < 2; i++) {
        try {
          const d = await hentTopp(url.searchParams, env);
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
