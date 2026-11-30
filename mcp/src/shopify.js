// Innlogging med Shopify-kundekontoen (Customer Account API, Headless-kanalen) og sjekk av abonnementet.
// Kunden logger inn hos Shopify med e-posten fra kjøpet og en kode Shopify sender. Vi lagrer ingen kundedata:
// Shopify-tokenet ligger kryptert i innloggingen (props), og abonnementet sjekkes ved innlogging og ved hver fornyelse.
//
// Innstillinger (wrangler.toml / hemmeligheter):
//   SHOPIFY_BUTIKK             butikkens domene, for eksempel «klover.myshopify.com»
//   SHOPIFY_KLIENT_ID          klient-ID fra Customer Account API-innstillingene i Headless-kanalen
//   SHOPIFY_KLIENT_HEMMELIGHET klienthemmeligheten (wrangler secret put, aldri i filer)
//   SHOPIFY_PRODUKT            produkt-ID-en (gid://shopify/Product/...) eller navnet på abonnementsproduktet
import { env } from 'cloudflare:workers';

export const shopifyKlar = () => !!(env.SHOPIFY_BUTIKK && env.SHOPIFY_KLIENT_ID && env.SHOPIFY_KLIENT_HEMMELIGHET);

// Endepunktene finnes i butikkens discovery-dokumenter. Caches i et døgn.
async function oppdag(sti) {
  const url = `https://${env.SHOPIFY_BUTIKK}/.well-known/${sti}`;
  const cache = caches.default, key = new Request(url);
  let res = await cache.match(key);
  if (!res) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`Shopify discovery ${sti}: ${r.status}`);
    res = new Response(await r.text(), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=86400' } });
    await cache.put(key, res.clone());
  }
  return res.json();
}
const openid = () => oppdag('openid-configuration');
const kundeApi = () => oppdag('customer-account-api');

const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const tilfeldig = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
const s256 = async v => b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)));

// Adressen kunden sendes til for å logge inn hos Shopify
export async function innloggingsUrl({ state, verifier, callback }) {
  const o = await openid();
  const u = new URL(o.authorization_endpoint);
  u.searchParams.set('client_id', env.SHOPIFY_KLIENT_ID);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('redirect_uri', callback);
  u.searchParams.set('scope', 'openid email customer-account-api:full');
  u.searchParams.set('state', state);
  u.searchParams.set('code_challenge', await s256(verifier));
  u.searchParams.set('code_challenge_method', 'S256');
  u.searchParams.set('locale', 'nb');
  return u.toString();
}

async function token(params) {
  const o = await openid();
  const r = await fetch(o.token_endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${btoa(`${env.SHOPIFY_KLIENT_ID}:${env.SHOPIFY_KLIENT_HEMMELIGHET}`)}`,
    },
    body: new URLSearchParams({ client_id: env.SHOPIFY_KLIENT_ID, ...params }),
  });
  const d = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, ...d };
}
export const byttKode = ({ code, verifier, callback }) => token({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: callback });
export const fornyToken = refresh => token({ grant_type: 'refresh_token', refresh_token: refresh });

// Har kunden et gyldig abonnement på produktet? Aktivt, eller sagt opp men fortsatt innenfor perioden det er betalt for.
const SPORRING = `query {
  customer {
    id
    subscriptionContracts(first: 20) {
      nodes { id status nextBillingDate lines(first: 10) { nodes { name productId } } }
    }
  }
}`;
export async function abonnement(accessToken) {
  const api = await kundeApi();
  const r = await fetch(api.graphql_api, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: accessToken },
    body: JSON.stringify({ query: SPORRING }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.errors) throw new Error(`Shopify kunde-API: ${r.status} ${JSON.stringify(d.errors || '').slice(0, 300)}`);
  const kunde = d.data?.customer;
  const produkt = String(env.SHOPIFY_PRODUKT || '');
  const passer = l => !produkt || l.productId === produkt || String(l.name || '').toLowerCase().includes(produkt.toLowerCase());
  const naa = Date.now();
  const gyldige = (kunde?.subscriptionContracts?.nodes || []).filter(c =>
    c.lines?.nodes?.some(passer) &&
    (c.status === 'ACTIVE' || (c.status === 'CANCELLED' && c.nextBillingDate && Date.parse(c.nextBillingDate) > naa)));
  return { kunde: kunde?.id || null, aktiv: gyldige.length > 0, til: gyldige.map(c => c.nextBillingDate).filter(Boolean).sort().pop() || null };
}
