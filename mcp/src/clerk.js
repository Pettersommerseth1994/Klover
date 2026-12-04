// Innloggingen (Clerk). Kunden logger inn på vår egen side (dashboard.kloverdata.no/logg-inn, se dashboard.js og
// dashboard/public/logg-inn.js) med e-post og en kode. Siden sender innloggingsbeviset (en JWT fra Clerk, gyldig i
// ett minutt) hit, og vi sjekker det og henter e-posten hos Clerk. Kløver-kunden er Clerks bruker-ID (user_…).
//
// Innstillinger (wrangler.toml / hemmeligheter):
//   CLERK_PUBLISHABLE_KEY  den publiserbare nøkkelen (pk_live_…). Den er offentlig og står i wrangler.toml.
//   CLERK_SECRET_KEY       den hemmelige nøkkelen (sk_live_…), wrangler secret put, aldri i filer
import { env } from 'cloudflare:workers';
import { sjekkJwt } from './signatur.js';

export const clerkKlar = () => !!(fapi() && env.CLERK_SECRET_KEY);

// Clerks adresse for nettleseren (Frontend API) står i den publiserbare nøkkelen: pk_live_<base64 av «clerk.kloverdata.no$»>
export function fapi(pk = env.CLERK_PUBLISHABLE_KEY) {
  const m = /^pk_(?:test|live)_([A-Za-z0-9+/=]+)$/.exec(pk || '');
  if (!m) return null;
  try {
    const vert = atob(m[1]).replace(/\$$/, '');
    return /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(vert) ? vert : null;
  } catch {
    return null;
  }
}

// De offentlige nøklene til Clerk. Huskes i en time. En ukjent nøkkel-ID gir nytt oppslag, høyst ett i minuttet.
let jwks = { nokler: [], hentet: 0 };
async function nokler(kid) {
  const kjent = jwks.nokler.some(k => k.kid === kid);
  const gammel = Date.now() - jwks.hentet > 3600_000;
  if ((kjent && !gammel) || (!kjent && !gammel && Date.now() - jwks.hentet < 60_000)) return jwks.nokler;
  const r = await fetch(`https://${fapi()}/.well-known/jwks.json`);
  if (!r.ok) throw new Error(`Clerk JWKS svarte ${r.status}`);
  jwks = { nokler: (await r.json()).keys || [], hentet: Date.now() };
  return jwks.nokler;
}
const kidAv = jwt => {
  try { return JSON.parse(atob(String(jwt).split('.')[0].replace(/-/g, '+').replace(/_/g, '/'))).kid; } catch { return null; }
};

// Brukeren hos Clerk: e-posten og om kontoen er sperret. { finnes: false } når brukeren er slettet. Kaster når Clerk ikke svarer.
export async function hentBruker(id) {
  const r = await fetch(`https://api.clerk.com/v1/users/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${env.CLERK_SECRET_KEY}` } });
  if (r.status === 404) return { finnes: false };
  if (!r.ok) throw new Error(`Clerk svarte ${r.status}`);
  const u = await r.json();
  const e = (u.email_addresses || []).find(x => x.id === u.primary_email_address_id);
  return {
    finnes: true,
    id: u.id,
    epost: e?.verification?.status === 'verified' ? e.email_address : null,
    sperret: !!(u.banned || u.locked || u.deprovisioned),
  };
}

// Sjekker innloggingsbeviset fra siden. opphav: adressen til siden (Origin), som må stemme med azp i beviset.
// Gir { kunde, epost }, eller null når beviset ikke holder eller kontoen ikke kan brukes.
export async function innloggingFra(bevis, opphav) {
  if (!clerkKlar() || typeof bevis !== 'string' || bevis.length > 8000) return null;
  const c = await sjekkJwt(bevis, { nokler: await nokler(kidAv(bevis)), utsteder: `https://${fapi()}`, tillatteOpphav: [opphav] });
  if (!c || !/^user_[A-Za-z0-9]+$/.test(c.sub)) return null;
  const b = await hentBruker(c.sub);
  if (!b.finnes || b.sperret || !b.epost) return null;
  return { kunde: b.id, epost: b.epost };
}

// Er brukeren fortsatt i orden hos Clerk (ikke slettet eller sperret)? true, false, eller null når Clerk ikke svarer.
export async function brukerGyldig(id) {
  if (!clerkKlar() || !/^user_/.test(String(id))) return null;
  const b = await hentBruker(id).catch(() => null);
  return b ? b.finnes && !b.sperret : null;
}
