// Innlogging med Shopify-kundekontoen (Customer Account API, Headless-kanalen) og sjekk av abonnementet.
// Kunden logger inn hos Shopify med e-posten fra kjøpet og en kode Shopify sender. Vi lagrer ingen kundedata:
// Shopify-tokenet ligger kryptert i innloggingen (props), og abonnementet sjekkes ved innlogging og ved hver fornyelse.
//
// Innstillinger (wrangler.toml / hemmeligheter):
//   SHOPIFY_BUTIKK             butikkens domene, for eksempel «klover.myshopify.com»
//   SHOPIFY_BUTIKK_ID          butikkens nummer i innloggingsadressene (fra /.well-known/openid-configuration)
//   SHOPIFY_API_VERSJON        versjonen av kunde-API-et, for eksempel «2026-10»
//   SHOPIFY_KLIENT_ID          klient-ID fra Customer Account API-innstillingene i Headless-kanalen
//   SHOPIFY_KLIENT_HEMMELIGHET klienthemmeligheten (wrangler secret put, aldri i filer)
//   SHOPIFY_PRODUKT            produkt-ID-en (gid://shopify/Product/...) eller navnet på abonnementsproduktet
import { env } from 'cloudflare:workers';
import { vurderAbonnement, leggTil } from './abonnementsregel.js';

export const shopifyKlar = () => !!(env.SHOPIFY_BUTIKK && env.SHOPIFY_KLIENT_ID && env.SHOPIFY_KLIENT_HEMMELIGHET);

// Shopify avviser forespørsler fra Workers uten User-Agent (403), så alle kall har et navn
const HODE = { 'User-Agent': 'Kloever-MCP/1.0 (+https://xn--klver-wua.com)' };

// Endepunktene. Med SHOPIFY_BUTIKK_ID brukes de faste adressene Shopify dokumenterer; ellers butikkens discovery-dokumenter.
async function oppdag(sti) {
  if (env.SHOPIFY_BUTIKK_ID) {
    const a = `https://shopify.com/authentication/${env.SHOPIFY_BUTIKK_ID}/oauth`;
    return sti === 'openid-configuration'
      ? { authorization_endpoint: `${a}/authorize`, token_endpoint: `${a}/token` }
      : { graphql_api: `https://shopify.com/${env.SHOPIFY_BUTIKK_ID}/account/customer/api/${env.SHOPIFY_API_VERSJON || '2026-10'}/graphql` };
  }
  const url = `https://${env.SHOPIFY_BUTIKK}/.well-known/${sti}`;
  const cache = caches.default, key = new Request(url);
  let res = await cache.match(key);
  if (!res) {
    const r = await fetch(url, { headers: HODE });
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
      ...HODE,
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${btoa(`${env.SHOPIFY_KLIENT_ID}:${env.SHOPIFY_KLIENT_HEMMELIGHET}`)}`,
    },
    body: new URLSearchParams({ client_id: env.SHOPIFY_KLIENT_ID, ...params }),
  });
  const d = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, ...d };
}
// Utlogging hos Shopify (end_session_endpoint i OpenID-oppsettet). Uten den husker Shopify innloggingen i nettleseren,
// og neste «Logg inn» går rett inn på samme konto. Adressen kunden sendes tilbake til, må stå som utloggings-URL
// i innstillingene for Customer Account API i Headless-kanalen.
export function utloggingsUrl(idToken, tilbake) {
  if (!idToken || !env.SHOPIFY_BUTIKK_ID) return null;
  const u = new URL(`https://shopify.com/authentication/${env.SHOPIFY_BUTIKK_ID}/logout`);
  u.searchParams.set('id_token_hint', idToken);
  u.searchParams.set('post_logout_redirect_uri', tilbake);
  return u.toString();
}

export const byttKode = ({ code, verifier, callback }) => token({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: callback });
export const fornyToken = refresh => token({ grant_type: 'refresh_token', refresh_token: refresh });

// Kassen for abonnementet, månedlig eller årlig. Planen finnes via Storefront API (åpen tilgang uten nøkkel) og velges
// etter hvor ofte den fornyes, så nye plan-ID-er i Shopify ikke ødelegger kjøpslenkene. Månedlig og årlig ligger som
// to produkter i Shopify (klover-for-claude og klover), så vi ser i begge. Gir adressen til kassen, eller null.
export const PRODUKTER = ['klover-for-claude', 'klover'];
export const erPlan = (valg, b) => !!b && (valg === 'aar'
  ? (b.interval === 'YEAR' && b.intervalCount === 1) || (b.interval === 'MONTH' && b.intervalCount === 12)
  : b.interval === 'MONTH' && b.intervalCount === 1);
export async function kassen(valg) {
  const api = `https://${env.SHOPIFY_BUTIKK}/api/2026-10/graphql.json`;
  const gql = async (query, variables) => (await fetch(api, { method: 'POST', headers: { ...HODE, 'Content-Type': 'application/json' }, body: JSON.stringify({ query, variables }) })).json();
  const p = await gql(`{ ${PRODUKTER.map((h, i) => `p${i}: product(handle: "${h}") { variants(first: 1) { nodes { id } } sellingPlanGroups(first: 10) { nodes { sellingPlans(first: 20) { nodes { id billingPolicy { ... on SellingPlanRecurringBillingPolicy { interval intervalCount } } } } } } }`).join(' ')} }`);
  let plan = null, variant = null;
  for (const prod of Object.values(p?.data || {})) {
    plan = (prod?.sellingPlanGroups?.nodes || []).flatMap(g => g.sellingPlans.nodes).find(x => erPlan(valg, x.billingPolicy));
    variant = prod?.variants?.nodes?.[0]?.id;
    if (plan && variant) break;
  }
  if (!plan || !variant) return null;
  const c = await gql('mutation($l: [CartLineInput!]!) { cartCreate(input: { lines: $l }) { cart { checkoutUrl } } }', { l: [{ merchandiseId: variant, quantity: 1, sellingPlanId: plan.id }] });
  return c?.data?.cartCreate?.cart?.checkoutUrl || null;
}

// Har kunden et gyldig abonnement på produktet? Aktivt, eller sagt opp men fortsatt innenfor perioden det er betalt for
// (siste ordre pluss én periode). Bare felt som finnes i Customer Account API (SubscriptionLine har ikke productId).
const SPORRING = `query {
  customer {
    id
    subscriptionContracts(first: 20) {
      nodes {
        id status
        billingPolicy { interval intervalCount { count } }
        lines(first: 10) { nodes { name title } }
        orders(first: 5) { nodes { processedAt } }
      }
    }
  }
}`;
async function kundeGql(api, accessToken, query, variables) {
  const r = await fetch(api.graphql_api, {
    method: 'POST',
    headers: { ...HODE, 'Content-Type': 'application/json', Authorization: accessToken },
    body: JSON.stringify({ query, variables }),
  });
  return { ok: r.ok, status: r.status, d: await r.json().catch(() => ({})) };
}
export async function abonnement(accessToken) {
  const api = await kundeApi();
  const { ok, status, d } = await kundeGql(api, accessToken, SPORRING);
  if (!ok || d.errors) {
    // Logg hvilke felt Shopify faktisk har (ingen persondata), så spørringen kan rettes
    const typer = await kundeGql(api, accessToken, '{ c: __type(name: "SubscriptionContract") { fields { name } } l: __type(name: "SubscriptionLine") { fields { name } } }').catch(() => null);
    console.error('shopify abonnement', status, JSON.stringify(d.errors || '').slice(0, 600),
      'felt:', JSON.stringify({ kontrakt: typer?.d?.data?.c?.fields?.map(f => f.name), linje: typer?.d?.data?.l?.fields?.map(f => f.name) }));
    throw new Error(`Shopify kunde-API svarte ${status}`);
  }
  const kunde = d.data?.customer;
  const { aktiv, til } = vurderAbonnement(kunde?.subscriptionContracts?.nodes, env.SHOPIFY_PRODUKT);
  return { kunde: kunde?.id || null, aktiv, til };
}

// Abonnementene til kunden, til kontosiden i dashboardet: plan, pris, status, neste trekk og hvor lenge et oppsagt
// abonnement varer. Bare abonnementer på Kløver (SHOPIFY_PRODUKT). Kaster ved feil fra Shopify.
const KONTO_SPORRING = `query {
  customer {
    subscriptionContracts(first: 20) {
      nodes {
        id status
        billingPolicy { interval intervalCount { count } }
        lines(first: 5) { nodes { title currentPrice { amount currencyCode } } }
        upcomingBillingCycles(first: 1) { nodes { billingAttemptExpectedDate } }
        orders(first: 5) { nodes { processedAt } }
      }
    }
  }
}`;
export async function kontrakter(accessToken) {
  const { ok, status, d } = await kundeGql(await kundeApi(), accessToken, KONTO_SPORRING);
  if (!ok || d.errors) {
    console.error('shopify kontrakter', status, JSON.stringify(d.errors || '').slice(0, 600));
    throw new Error(`Shopify kunde-API svarte ${status}`);
  }
  const p = String(env.SHOPIFY_PRODUKT || '').toLowerCase();
  return (d.data?.customer?.subscriptionContracts?.nodes || [])
    .filter(c => !p || c.lines?.nodes?.some(l => String(l.title || '').toLowerCase().includes(p)))
    .map(c => {
      const b = c.billingPolicy || {}, n = b.intervalCount?.count || 1;
      const plan = b.interval === 'YEAR' || (b.interval === 'MONTH' && n === 12) ? 'aar' : b.interval === 'MONTH' && n === 1 ? 'maaned' : 'annet';
      const linje = c.lines?.nodes?.[0];
      const sist = (c.orders?.nodes || []).map(o => o.processedAt).filter(Boolean).sort().pop() || null;
      return {
        id: c.id, status: c.status, plan,
        pris: linje?.currentPrice ? +linje.currentPrice.amount : null, valuta: linje?.currentPrice?.currencyCode || 'NOK',
        neste_trekk: c.status === 'ACTIVE' ? c.upcomingBillingCycles?.nodes?.[0]?.billingAttemptExpectedDate || null : null,
        betalt_til: sist ? leggTil(sist, b.interval, n).toISOString() : null,
      };
    });
}

// Sier opp et abonnement. Shopify sjekker selv at abonnementet tilhører kunden. Gir { status } eller { feil }.
export async function siOpp(accessToken, id) {
  const { ok, status, d } = await kundeGql(await kundeApi(), accessToken,
    'mutation($id: ID!) { subscriptionContractCancel(subscriptionContractId: $id) { contract { id status } userErrors { message code } } }', { id });
  const r = d.data?.subscriptionContractCancel;
  if (!ok || d.errors || !r) {
    console.error('shopify si opp', status, JSON.stringify(d.errors || '').slice(0, 600));
    return { feil: 'Oppsigelsen gikk ikke gjennom. Prøv igjen, eller si opp under kvitteringer og betalinger.' };
  }
  if (r.userErrors?.length) return { feil: r.userErrors.map(e => e.message).join(' ') };
  return { status: r.contract?.status || 'CANCELLED' };
}
