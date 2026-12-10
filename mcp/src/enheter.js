// Innloggede enheter: høyst tre nettlesere i Kløver Dashboard og tre Claude-kontoer per bruker, så ett abonnement ikke
// deles av mange (vilkårene sier at abonnementet gjelder én bruker med Basis og tre med Pro, brukere.js). «kunde» her er
// brukeren (personen som logger inn), ikke kontoen. Logger kunden inn på en fjerde, blir den eldste
// logget ut. Kontosiden i dashboardet viser enhetene, og kunden kan logge ut hver av dem.
//
// Dashboardet: tabellen «okter» i MCP_DB har én rad per innlogging (kunde, hash av økt-ID-en, nettleser, tider). Selve
// økten ligger kryptert i KV under «kd:<hash>» (dashboard.js), så raden kan ikke brukes til å logge inn.
// Claude: hver Claude-konto som kobler til, får en egen tilgang (grant) hos OAuth-pakken, lagret i OAUTH_KV.
import { env } from 'cloudflare:workers';
import { getOAuthApi } from '@cloudflare/workers-oauth-provider';

export const MAKS_ENHETER = 3;
const OKT_DAGER = 30;

// Bruker-ID-en hos OAuth-pakken (innlogging.js), som ikke godtar kolon: kunde-ID-en fra innloggingen (user_…) og
// testinnloggingen («test») brukes som de er. Koblinger fra før byttet av innlogging har «shopify-123».
export const brukerId = kunde => {
  const k = String(kunde || '');
  return k.startsWith('gid://shopify/') ? `shopify-${k.split('/').pop()}` : k;
};

// «Chrome på Mac» fra User-Agent. Bare nettleser og type enhet, ingen IP-adresse.
export function enhetAv(ua = '') {
  const nett = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Nettleser';
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${nett} på ${os}` : nett;
}

// ---------- Dashboardet ----------
let tabell = null;
const sikre = () => (tabell ??= env.MCP_DB.prepare('CREATE TABLE IF NOT EXISTS okter (kunde TEXT NOT NULL, id TEXT NOT NULL, enhet TEXT NOT NULL, opprettet TEXT NOT NULL, brukt TEXT NOT NULL, PRIMARY KEY (kunde, id)) WITHOUT ROWID').run()
  .catch(e => { tabell = null; throw e; }));
const utlopt = () => new Date(Date.now() - OKT_DAGER * 86400000).toISOString();

// Sletter én innlogging: økten i KV og raden
export async function slettOkt(kunde, id) {
  await Promise.all([env.OAUTH_KV.delete(`kd:${id}`), sikre().then(() => env.MCP_DB.prepare('DELETE FROM okter WHERE kunde = ? AND id = ?').bind(String(kunde), id).run())]);
}

// Kunden logger ut en av sine egne enheter (kontosiden). Raden må tilhøre kunden før økten slettes.
export async function slettEgen(kunde, id) {
  await sikre();
  const finnes = await env.MCP_DB.prepare('SELECT 1 AS ja FROM okter WHERE kunde = ? AND id = ?').bind(String(kunde), id).first();
  if (finnes) await slettOkt(kunde, id);
  return !!finnes;
}

// Ny innlogging: raden lagres, gamle rader (økten er utløpt i KV) slettes, og de eldste over grensen logges ut
export async function nyOkt(kunde, id, enhet) {
  await sikre();
  const k = String(kunde), naa = new Date().toISOString();
  await env.MCP_DB.prepare('INSERT OR REPLACE INTO okter VALUES (?, ?, ?, ?, ?)').bind(k, id, enhet, naa, naa).run();
  await env.MCP_DB.prepare('DELETE FROM okter WHERE kunde = ? AND brukt < ?').bind(k, utlopt()).run();
  const { results } = await env.MCP_DB.prepare('SELECT id FROM okter WHERE kunde = ? ORDER BY brukt DESC').bind(k).all();
  await Promise.all(results.slice(MAKS_ENHETER).map(r => slettOkt(k, r.id)));
}

// Innloggingen er brukt (kalles når økten fornyes, høyst én gang i timen). Økter fra før grensen kom, får sin rad her.
export async function merkBrukt(kunde, id, enhet) {
  await sikre();
  const naa = new Date().toISOString();
  await env.MCP_DB.prepare('INSERT INTO okter VALUES (?, ?, ?, ?, ?) ON CONFLICT (kunde, id) DO UPDATE SET brukt = excluded.brukt').bind(String(kunde), id, enhet, naa, naa).run();
}

export async function listOkter(kunde) {
  await sikre();
  return (await env.MCP_DB.prepare('SELECT id, enhet, opprettet, brukt FROM okter WHERE kunde = ? AND brukt >= ? ORDER BY brukt DESC').bind(String(kunde), utlopt()).all()).results;
}

// ---------- Claude-koblingene ----------
// Hjelperne til OAuth-pakken utenfor selve OAuth-flyten (dashboardet). De bruker bare OAUTH_KV.
const ingen = { fetch: () => new Response(null, { status: 404 }) };
let api = null;
const oauthApi = () => (api ??= getOAuthApi({
  apiRoute: '/mcp', apiHandler: ingen, defaultHandler: ingen, authorizeEndpoint: '/authorize', tokenEndpoint: '/oauth/token',
  clientRegistrationEndpoint: '/oauth/register', clientIdMetadataDocumentEnabled: true, resourceMetadata: { resource: env.MCP_RESOURCE },
}, env));

export async function listKoblinger(kunde, oauth = oauthApi()) {
  const { items } = await oauth.listUserGrants(brukerId(kunde));
  return [...items].sort((a, b) => b.createdAt - a.createdAt);
}
export const fjernKobling = (kunde, id) => oauthApi().revokeGrant(id, brukerId(kunde));

// Etter en ny kobling (innlogging.js): de eldste over grensen kobles fra
export async function begrensKoblinger(oauth, kunde) {
  const alle = await listKoblinger(kunde, oauth);
  await Promise.all(alle.slice(MAKS_ENHETER).map(g => oauth.revokeGrant(g.id, brukerId(kunde))));
}
