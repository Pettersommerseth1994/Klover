// Kundene og abonnementene i Kløver (D1-databasen klover-mcp, binding MCP_DB, i EU), og varslene fra Stripe.
//
//   kunder        én rad per kunde: kunde-ID fra innloggingen (Clerk), e-post, kunden hos Stripe og om prøveperioden er brukt
//   abonnementer  én rad per abonnement hos Stripe, oppdatert av varslene (webhook) og av kall fra dashboardet.
//                 pakke er basis eller pro (abonnementsregel.js, pakkeAv).
//
// Tilgangen til Kløver MCP for Claude og dashboardet avgjøres av abonnementene her (abonnementsregel.js), så
// innloggingen trenger ikke spørre Stripe. Varslene kommer til POST /stripe/webhook på klover-mcp (index.js).
import { env } from 'cloudflare:workers';
import { fraStripe, harTilgang, loper, pakkeNaa } from './abonnementsregel.js';
import { sjekkStripeSignatur } from './signatur.js';

let tabeller = null;
const sikre = () => (tabeller ??= env.MCP_DB.batch([
  env.MCP_DB.prepare('CREATE TABLE IF NOT EXISTS kunder (id TEXT PRIMARY KEY, epost TEXT NOT NULL, stripe TEXT, proeve_brukt TEXT, opprettet TEXT NOT NULL, sist_inne TEXT NOT NULL) WITHOUT ROWID'),
  env.MCP_DB.prepare('CREATE INDEX IF NOT EXISTS kunder_epost ON kunder (epost)'),
  env.MCP_DB.prepare('CREATE UNIQUE INDEX IF NOT EXISTS kunder_stripe ON kunder (stripe)'),
  env.MCP_DB.prepare("CREATE TABLE IF NOT EXISTS abonnementer (id TEXT PRIMARY KEY, kunde TEXT NOT NULL, status TEXT NOT NULL, plan TEXT NOT NULL, pris REAL, valuta TEXT, periode_slutt TEXT, avsluttes INTEGER NOT NULL DEFAULT 0, slutter TEXT, proeve_til TEXT, tilgang_til TEXT, endret INTEGER NOT NULL, pakke TEXT NOT NULL DEFAULT 'basis') WITHOUT ROWID"),
  env.MCP_DB.prepare('CREATE INDEX IF NOT EXISTS abonnementer_kunde ON abonnementer (kunde)'),
])
  // Tabeller laget før pakkene kom, får kolonnen pakke her (feilen når den finnes, ignoreres)
  .then(() => env.MCP_DB.prepare("ALTER TABLE abonnementer ADD COLUMN pakke TEXT NOT NULL DEFAULT 'basis'").run().catch(() => {}))
  .catch(e => { tabeller = null; throw e; }));

// ---------- Kundene ----------
// Ved hver innlogging: kunden lagres, eller e-posten oppdateres hvis den er endret i innloggingen
export async function lagreInnlogging(id, epost) {
  await sikre();
  const naa = new Date().toISOString();
  await env.MCP_DB.prepare('INSERT INTO kunder (id, epost, opprettet, sist_inne) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET epost = excluded.epost, sist_inne = excluded.sist_inne')
    .bind(String(id), String(epost || ''), naa, naa).run();
}
export async function hentKunde(id) {
  await sikre();
  return env.MCP_DB.prepare('SELECT * FROM kunder WHERE id = ?').bind(String(id)).first();
}
export async function settStripeKunde(id, stripe) {
  await sikre();
  await env.MCP_DB.prepare('UPDATE kunder SET stripe = ? WHERE id = ? AND (stripe IS NULL OR stripe = ?)').bind(stripe, String(id), stripe).run();
}
async function kundeMedStripe(stripe) {
  await sikre();
  return env.MCP_DB.prepare('SELECT id FROM kunder WHERE stripe = ?').bind(stripe).first();
}
const merkProeve = async id => env.MCP_DB.prepare('UPDATE kunder SET proeve_brukt = COALESCE(proeve_brukt, ?) WHERE id = ?').bind(new Date().toISOString(), String(id)).run();

// Prøveperioden gjelder én gang per kunde og per e-post, og bare for den som ikke har hatt abonnement før
export async function proeveLov(kunde) {
  await sikre();
  const k = await hentKunde(kunde);
  if (!k || k.proeve_brukt) return false;
  const brukt = await env.MCP_DB.prepare('SELECT 1 AS ja FROM kunder WHERE epost = ? AND proeve_brukt IS NOT NULL LIMIT 1').bind(k.epost).first();
  const hatt = await env.MCP_DB.prepare('SELECT 1 AS ja FROM abonnementer WHERE kunde = ? LIMIT 1').bind(String(kunde)).first();
  return !brukt && !hatt;
}

// ---------- Abonnementene ----------
export async function abonnementer(kunde) {
  await sikre();
  return (await env.MCP_DB.prepare('SELECT * FROM abonnementer WHERE kunde = ? ORDER BY COALESCE(tilgang_til, slutter, periode_slutt) DESC').bind(String(kunde)).all()).results;
}
export const tilgang = async kunde => harTilgang(await abonnementer(kunde));
export const harLopende = async kunde => loper(await abonnementer(kunde));
// Pakken kunden har tilgang til nå: 'pro', 'basis' eller null
export const pakkeFor = async kunde => pakkeNaa(await abonnementer(kunde));

// Lagrer et abonnement (fra fraStripe). endret er tiden hos Stripe (sekunder): et eldre varsel overskriver aldri et nyere,
// siden Stripe ikke lover at varslene kommer i rekkefølge.
export async function lagreAbonnement(a, kunde, endret = Math.floor(Date.now() / 1000)) {
  await sikre();
  await env.MCP_DB.prepare(`INSERT INTO abonnementer (id, kunde, status, plan, pakke, pris, valuta, periode_slutt, avsluttes, slutter, proeve_til, tilgang_til, endret)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (id) DO UPDATE SET status = excluded.status, plan = excluded.plan, pakke = excluded.pakke, pris = excluded.pris, valuta = excluded.valuta,
      periode_slutt = excluded.periode_slutt, avsluttes = excluded.avsluttes, slutter = excluded.slutter, proeve_til = excluded.proeve_til,
      tilgang_til = excluded.tilgang_til, endret = excluded.endret
    WHERE excluded.endret >= abonnementer.endret`)
    .bind(a.id, String(kunde), a.status, a.plan, a.pakke || 'basis', a.pris, a.valuta, a.periode_slutt, a.avsluttes, a.slutter, a.proeve_til, a.tilgang_til, endret).run();
  if (a.hadde_proeve) await merkProeve(kunde);
}

// Et abonnement fra Stripe (varsel eller svar på et kall): finner kunden og lagrer det
export async function lagreFraStripe(sub, endret) {
  const a = fraStripe(sub);
  const kunde = a.kunde || (a.stripe_kunde && (await kundeMedStripe(a.stripe_kunde))?.id);
  if (!kunde) {
    console.error('stripe: abonnement uten kjent kunde', a.status);
    return null;
  }
  if (a.stripe_kunde) await settStripeKunde(kunde, a.stripe_kunde);
  await lagreAbonnement(a, kunde, endret);
  return { ...a, kunde };
}

// ---------- Varslene fra Stripe ----------
// POST /stripe/webhook. Signaturen sjekkes med STRIPE_WEBHOOK_SECRET. Svarer 200 på alt som er tatt imot, også
// hendelser vi ikke bruker, og 500 ved feil hos oss, så Stripe prøver igjen.
const SVAR = (tekst, status = 200) => new Response(tekst, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
export async function stripeVarsel(req) {
  if (req.method !== 'POST') return SVAR('Metoden er ikke støttet', 405);
  if (!env.STRIPE_WEBHOOK_SECRET) return SVAR('Ikke satt opp', 503);
  const innhold = await req.text();
  if (!(await sjekkStripeSignatur(innhold, req.headers.get('Stripe-Signature'), env.STRIPE_WEBHOOK_SECRET))) return SVAR('Ugyldig signatur', 400);
  let h;
  try { h = JSON.parse(innhold); } catch { return SVAR('Ugyldig innhold', 400); }
  const o = h.data?.object || {};
  try {
    if (h.type?.startsWith('customer.subscription.') && o.object === 'subscription') await lagreFraStripe(o, h.created);
    else if (h.type === 'checkout.session.completed' && o.mode === 'subscription' && o.client_reference_id && o.customer) {
      await settStripeKunde(o.client_reference_id, typeof o.customer === 'string' ? o.customer : o.customer.id);
    }
  } catch (e) {
    console.error('stripe varsel', h.type, e?.message || e);
    return SVAR('Feil', 500);
  }
  return SVAR('ok');
}
