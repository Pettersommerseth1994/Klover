// Betalingsløsningen (Stripe): kassen, abonnementene, kvitteringene og kundeportalen (kort og plan).
// Workeren snakker med Stripe-API-et direkte, uten Stripes pakke. Varslene fra Stripe tas imot i betaling.js.
//
// Innstillinger (wrangler.toml / hemmeligheter):
//   STRIPE_SECRET_KEY      den hemmelige nøkkelen (wrangler secret put, aldri i filer). En begrenset nøkkel (rk_…) holder.
//   STRIPE_WEBHOOK_SECRET  hemmeligheten for varslene (whsec_…), wrangler secret put
//   STRIPE_MVA             valgfri: ID-en til momssatsen (txr_…), 25 % som kommer i tillegg til prisen (eksklusiv)
// Prisene finnes med oppslagsnøklene (lookup key i Stripe), så nye priser ikke krever ny kode:
//   Basis  klover_maaned og klover_aar (produktet «Kløver Basis»)
//   Pro    klover_pro_maaned og klover_pro_aar (produktet «Kløver Pro», pakke=pro i metadata)
import { env } from 'cloudflare:workers';

export const stripeKlar = () => !!env.STRIPE_SECRET_KEY;
export const PROEVE_DAGER = 7;
export const OPPSLAG = {
  basis: { maaned: 'klover_maaned', aar: 'klover_aar' },
  pro: { maaned: 'klover_pro_maaned', aar: 'klover_pro_aar' },
};
const ALLE_OPPSLAG = Object.values(OPPSLAG).flatMap(Object.values);

// Stripe tar skjemaformat med klammer for nøstede felt: line_items[0][price]=…
function skjema(o, forstavelse = '', ut = new URLSearchParams()) {
  for (const [k, v] of Object.entries(o)) {
    if (v === undefined || v === null) continue;
    const navn = forstavelse ? `${forstavelse}[${k}]` : k;
    if (typeof v === 'object') skjema(v, navn, ut);
    else ut.append(navn, String(v));
  }
  return ut;
}

// Ett kall til Stripe. Kaster ved feil, med statuskode og Stripes feilkode, men aldri persondata eller ID-er.
export async function stripe(metode, sti, data, { idempotens } = {}) {
  const headers = { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` };
  let url = `https://api.stripe.com/v1${sti}`, body;
  if (data && metode === 'GET') url += `?${skjema(data)}`;
  else if (data) { body = skjema(data); headers['Content-Type'] = 'application/x-www-form-urlencoded'; }
  if (idempotens) headers['Idempotency-Key'] = idempotens;
  const r = await fetch(url, { method: metode, headers, body });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    // Navnet på feltet Stripe klager på (param) tas med, men ikke meldingen, som kan inneholde verdier
    const felt = /^[\w[\].]{1,80}$/.test(d.error?.param || '') ? ` (${d.error.param})` : '';
    const e = new Error(`Stripe ${metode} ${sti.replace(/\/[a-z]+_[A-Za-z0-9]+/g, '/…')} svarte ${r.status} ${d.error?.code || d.error?.type || ''}${felt}`.trim());
    e.status = r.status;
    e.kode = d.error?.code || null;
    throw e;
  }
  return d;
}

// Prisene, med oppslagsnøkkelen som nøkkel. Huskes i ti minutter.
let prisMinne = null;
export async function priser() {
  if (prisMinne && prisMinne.til > Date.now()) return prisMinne.p;
  const d = await stripe('GET', '/prices', { lookup_keys: ALLE_OPPSLAG, active: 'true', limit: 10 });
  const p = Object.fromEntries(d.data.map(x => [x.lookup_key, x]));
  prisMinne = { p, til: Date.now() + 600_000 };
  return p;
}

// Kunden hos Stripe, med Kløvers kunde-ID i metadata. Samme kunde-ID gir samme Stripe-kunde i et døgn (idempotens).
export const lagKunde = (kunde, epost) =>
  stripe('POST', '/customers', { email: epost, metadata: { kunde }, preferred_locales: ['nb'] }, { idempotens: `kunde-${kunde}` });

// Kassen (Stripe Checkout) for abonnementet, i pakken basis eller pro. Med prøveperiode trekkes ingenting før den er over.
export async function lagKasse({ kunde, stripeKunde, valg, pakke = 'basis', proeve, origin }) {
  const nokkel = (OPPSLAG[pakke] || OPPSLAG.basis)[valg === 'aar' ? 'aar' : 'maaned'];
  const pris = (await priser())[nokkel];
  if (!pris) throw new Error(`Stripe: fant ingen aktiv pris med oppslagsnøkkelen ${nokkel}`);
  const s = await stripe('POST', '/checkout/sessions', {
    mode: 'subscription',
    customer: stripeKunde,
    client_reference_id: kunde,
    line_items: [{ price: pris.id, quantity: 1, tax_rates: env.STRIPE_MVA ? [env.STRIPE_MVA] : undefined }],
    subscription_data: { metadata: { kunde, pakke }, trial_period_days: proeve ? PROEVE_DAGER : undefined },
    metadata: { kunde, pakke },
    locale: 'nb',
    // Bedrifter kan legge inn organisasjonsnummer, som da står på kvitteringene
    tax_id_collection: { enabled: 'true' },
    customer_update: { name: 'auto', address: 'auto' },
    allow_promotion_codes: 'true',
    custom_text: { submit: { message: 'Tilgangen starter med en gang. Er du forbruker, ber du om at tjenesten starter i angrefristen. Vilkår og angrerett står på kloverdata.no.' } },
    success_url: `${origin}/api/kjop/ferdig?okt={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/?kjop=avbrutt`,
  });
  return s.url;
}

// Kassen etter kjøpet, med abonnementet
export const hentKasse = id => stripe('GET', `/checkout/sessions/${encodeURIComponent(id)}`, { expand: ['subscription'] });

// Si opp ved periodens slutt (avslutt = true), eller angre oppsigelsen (false). Gir abonnementet slik det er nå.
export const endreOppsigelse = (id, avslutt) => stripe('POST', `/subscriptions/${encodeURIComponent(id)}`, { cancel_at_period_end: avslutt ? 'true' : 'false' });

// Kvitteringene: betalte og ubetalte fakturaer, nyeste først. Fakturaer på 0 kr (prøveperioden) tas ikke med.
export async function kvitteringer(stripeKunde) {
  const d = await stripe('GET', '/invoices', { customer: stripeKunde, limit: 24 });
  return d.data.filter(f => (f.status === 'paid' || f.status === 'open') && f.total > 0).map(f => ({
    id: f.id,
    nummer: f.number || null,
    dato: new Date((f.status_transitions?.paid_at || f.created) * 1000).toISOString(),
    belop: (f.status === 'paid' ? f.amount_paid : f.amount_due) / 100,
    valuta: String(f.currency || 'nok').toUpperCase(),
    betalt: f.status === 'paid',
    url: f.hosted_invoice_url || null,
    pdf: f.invoice_pdf || null,
  }));
}

// Bytt pakke (Basis eller Pro) eller plan (måned eller år) i det samme abonnementet: abonnementslinjen får den nye prisen.
// Mellomlegget faktureres med en gang (always_invoice). Dyrere gir et trekk nå, billigere gir et beløp til gode som trekkes
// fra neste betaling. Med pending_if_incomplete blir byttet bare gjort når betalingen går gjennom. I prøveperioden
// trekkes ingenting, og byttet gjelder med en gang.
// Uten utfor: bare hva byttet koster nå { total, eks_mva, valuta, proeve }, i kroner. Negativt er et beløp til gode. Med utfor: { abonnement, betal } der betal er
// adressen til fakturaen når betalingen må fullføres hos Stripe (for eksempel BankID eller 3D Secure på kortet).
export async function byttPris(abonnementId, nokkel, { utfor = false } = {}) {
  const pris = (await priser())[nokkel];
  if (!pris) throw new Error(`Stripe: fant ingen aktiv pris med oppslagsnøkkelen ${nokkel}`);
  const sub = await stripe('GET', `/subscriptions/${encodeURIComponent(abonnementId)}`);
  const linje = sub.items?.data?.[0];
  if (!linje) throw new Error('Stripe: abonnementet har ingen abonnementslinje');
  const proeve = sub.status === 'trialing';
  // Momsen (tax_rates) står på abonnementslinjen og blir med når prisen byttes. Den sendes ikke på nytt, siden
  // pending_if_incomplete bare tillater noen felt.
  const items = [{ id: linje.id, price: pris.id }];
  const pakke = /^klover_pro_/.test(nokkel) ? 'pro' : 'basis';
  const proration = proeve ? 'none' : 'always_invoice';
  if (!utfor) {
    const f = await stripe('POST', '/invoices/create_preview', {
      customer: typeof sub.customer === 'string' ? sub.customer : sub.customer?.id, subscription: sub.id,
      subscription_details: { items, proration_behavior: proration, proration_date: Math.floor(Date.now() / 1000) },
    });
    const eks = f.total_excluding_tax ?? f.subtotal ?? f.total;
    return { total: proeve ? 0 : f.total / 100, eks_mva: proeve ? 0 : eks / 100, valuta: String(f.currency || 'nok').toUpperCase(), proeve };
  }
  const ny = await stripe('POST', `/subscriptions/${encodeURIComponent(sub.id)}`, {
    items, proration_behavior: proration, payment_behavior: proeve ? undefined : 'pending_if_incomplete', expand: ['latest_invoice'],
    // Med pending_if_incomplete kan bare noen felt endres samtidig, så metadata settes i et eget kall etterpå
  });
  const betal = ny.pending_update ? ny.latest_invoice?.hosted_invoice_url || null : null;
  if (!ny.pending_update && sub.metadata?.pakke !== pakke) {
    await stripe('POST', `/subscriptions/${encodeURIComponent(sub.id)}`, { metadata: { pakke } }).catch(e => console.error('pakke i metadata', e?.message || e));
  }
  return { abonnement: ny, betal, ventende: !!ny.pending_update };
}

// Kundeportalen hos Stripe: bytt kort (kort), bytt plan (plan) eller hele oversikten. Gir adressen.
export async function portal(stripeKunde, tilbake, hva, abonnement) {
  const flyt = hva === 'kort' ? { type: 'payment_method_update' }
    : hva === 'plan' && abonnement ? { type: 'subscription_update', subscription_update: { subscription: abonnement } } : null;
  const d = await stripe('POST', '/billing_portal/sessions', {
    customer: stripeKunde, return_url: tilbake, locale: 'nb',
    flow_data: flyt ? { ...flyt, after_completion: { type: 'redirect', redirect: { return_url: tilbake } } } : undefined,
  });
  return d.url;
}
