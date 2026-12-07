// Tester regelen for om et abonnement gir tilgang, og hvordan abonnementet fra Stripe lagres. Kjør: node --test mcp/test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fraStripe, harTilgang, loper, planAv, pakkeAv, pakkeNaa, FORNYING_DAGER } from '../src/abonnementsregel.js';

const DAG = 864e5;
const s = iso => Date.parse(iso) / 1000;
const naa = Date.parse('2026-12-15T12:00:00Z');
const MND = { id: 'price_m', lookup_key: 'klover_maaned', unit_amount: 15900, currency: 'nok', recurring: { interval: 'month', interval_count: 1 } };
const AAR = { id: 'price_a', lookup_key: 'klover_aar', unit_amount: 149900, currency: 'nok', recurring: { interval: 'year', interval_count: 1 } };
// Abonnementet slik Stripe sender det. ny: perioden på linjen (nyere API-versjoner), ellers på abonnementet.
const sub = (status, { start = '2026-12-01T10:00:00Z', slutt = '2027-01-01T10:00:00Z', pris = MND, ny = false, ...resten } = {}) => {
  const periode = { current_period_start: s(start), current_period_end: s(slutt) };
  return { id: 'sub_1', object: 'subscription', customer: 'cus_1', metadata: { kunde: 'user_1' }, status,
    items: { data: [{ price: pris, ...(ny ? periode : {}) }] }, ...(ny ? {} : periode), cancel_at_period_end: false, cancel_at: null, ...resten };
};
const gir = (x, t = naa) => harTilgang([fraStripe(x)], t);

test('aktivt abonnement gir tilgang ut perioden og noen dager til mens det fornyes', () => {
  const a = sub('active');
  assert.equal(gir(a), true);
  assert.equal(gir(a, Date.parse('2027-01-01T10:00:00Z') + (FORNYING_DAGER - 1) * DAG), true);
  assert.equal(gir(a, Date.parse('2027-01-01T10:00:00Z') + (FORNYING_DAGER + 1) * DAG), false);
});

test('perioden leses både fra abonnementet og fra linjen', () => {
  assert.equal(fraStripe(sub('active')).periode_slutt, '2027-01-01T10:00:00.000Z');
  assert.equal(fraStripe(sub('active', { ny: true })).periode_slutt, '2027-01-01T10:00:00.000Z');
  assert.equal(gir(sub('active', { ny: true })), true);
});

test('prøveperioden gir tilgang, og merkes som brukt', () => {
  const a = fraStripe(sub('trialing', { start: '2026-12-14T10:00:00Z', slutt: '2026-12-21T10:00:00Z', trial_end: s('2026-12-21T10:00:00Z') }));
  assert.equal(harTilgang([a], naa), true);
  assert.equal(a.proeve_til, '2026-12-21T10:00:00.000Z');
  assert.equal(a.hadde_proeve, true);
  assert.equal(fraStripe(sub('active')).hadde_proeve, false);
});

test('oppsagt abonnement gir tilgang nøyaktig ut perioden, uten ekstra dager', () => {
  const a = sub('active', { cancel_at_period_end: true });
  assert.equal(fraStripe(a).avsluttes, 1);
  assert.equal(fraStripe(a).slutter, '2027-01-01T10:00:00.000Z');
  assert.equal(gir(a, Date.parse('2027-01-01T09:59:59Z')), true);
  assert.equal(gir(a, Date.parse('2027-01-01T10:00:01Z')), false);
});

test('oppsigelse med dato (cancel_at) stopper på datoen', () => {
  const a = sub('active', { cancel_at: s('2026-12-20T00:00:00Z') });
  assert.equal(fraStripe(a).slutter, '2026-12-20T00:00:00.000Z');
  assert.equal(gir(a), true);
  assert.equal(gir(a, Date.parse('2026-12-20T00:00:01Z')), false);
});

test('oppsagt i prøveperioden: tilgang ut prøveperioden', () => {
  const a = sub('trialing', { start: '2026-12-14T10:00:00Z', slutt: '2026-12-21T10:00:00Z', trial_end: s('2026-12-21T10:00:00Z'), cancel_at_period_end: true });
  assert.equal(gir(a), true);
  assert.equal(gir(a, Date.parse('2026-12-21T10:00:01Z')), false);
});

test('mislykket betaling: tilgang i høyst 14 dager fra periodens start', () => {
  const a = sub('past_due');
  assert.equal(gir(a, Date.parse('2026-12-14T10:00:00Z')), true);
  assert.equal(gir(a, Date.parse('2026-12-15T10:00:01Z')), false);
});

test('avsluttet, ubetalt, ufullført og pause gir ikke tilgang', () => {
  for (const st of ['canceled', 'unpaid', 'incomplete', 'incomplete_expired', 'paused']) assert.equal(gir(sub(st, { ended_at: s('2026-12-10T00:00:00Z') })), false, st);
});

test('ett abonnement med tilgang av flere er nok', () => {
  assert.equal(harTilgang([fraStripe(sub('canceled')), fraStripe(sub('active'))], naa), true);
  assert.equal(harTilgang([], naa), false);
  assert.equal(harTilgang(undefined, naa), false);
});

test('planen leses fra oppslagsnøkkelen eller intervallet', () => {
  assert.equal(planAv(MND), 'maaned');
  assert.equal(planAv(AAR), 'aar');
  assert.equal(planAv({ recurring: { interval: 'month', interval_count: 12 } }), 'aar');
  assert.equal(planAv({ recurring: { interval: 'week', interval_count: 1 } }), 'annet');
  const a = fraStripe(sub('active', { pris: AAR }));
  assert.deepEqual([a.plan, a.pris, a.valuta], ['aar', 1499, 'NOK']);
});

test('et oppsagt abonnement løper ikke videre, så kunden kan kjøpe nytt', () => {
  assert.equal(loper([fraStripe(sub('active'))], naa), true);
  assert.equal(loper([fraStripe(sub('trialing', { trial_end: s('2026-12-21T10:00:00Z') }))], naa), true);
  assert.equal(loper([fraStripe(sub('active', { cancel_at_period_end: true }))], naa), false);
  assert.equal(loper([fraStripe(sub('canceled'))], naa), false);
});

test('kunde-ID og Stripe-kunden følger med', () => {
  const a = fraStripe(sub('active', { customer: { id: 'cus_9' } }));
  assert.equal(a.kunde, 'user_1');
  assert.equal(a.stripe_kunde, 'cus_9');
});

// ---------- Pakkene: Basis og Pro ----------
const PRO_MND = { id: 'price_pm', lookup_key: 'klover_pro_maaned', unit_amount: 34900, currency: 'nok', metadata: { pakke: 'pro' }, recurring: { interval: 'month', interval_count: 1 } };
const PRO_AAR = { id: 'price_pa', lookup_key: 'klover_pro_aar', unit_amount: 329000, currency: 'nok', metadata: { pakke: 'pro' }, recurring: { interval: 'year', interval_count: 1 } };

test('pakken leses fra oppslagsnøkkelen eller metadata, og alt annet er Basis', () => {
  assert.equal(pakkeAv(MND), 'basis');
  assert.equal(pakkeAv(AAR), 'basis');
  assert.equal(pakkeAv(PRO_MND), 'pro');
  assert.equal(pakkeAv({ lookup_key: 'klover_pro_aar' }), 'pro');
  assert.equal(pakkeAv({ metadata: { pakke: 'pro' } }), 'pro');
  assert.equal(pakkeAv(undefined), 'basis');
});

test('Pro-prisene gir riktig plan og pakke på abonnementet', () => {
  assert.equal(planAv(PRO_MND), 'maaned');
  assert.equal(planAv(PRO_AAR), 'aar');
  const a = fraStripe(sub('active', { pris: PRO_AAR, slutt: '2027-12-01T10:00:00Z' }));
  assert.equal(a.plan, 'aar');
  assert.equal(a.pakke, 'pro');
  assert.equal(a.pris, 3290);
  assert.equal(fraStripe(sub('active')).pakke, 'basis');
});

test('pakken nå er den beste blant abonnementene som gir tilgang', () => {
  const basis = fraStripe(sub('active'));
  const pro = { ...fraStripe(sub('active', { pris: PRO_MND })), id: 'sub_2' };
  const proUte = { ...fraStripe(sub('canceled', { pris: PRO_MND, ended_at: s('2026-12-10T10:00:00Z') })), id: 'sub_3' };
  assert.equal(pakkeNaa([basis], naa), 'basis');
  assert.equal(pakkeNaa([basis, pro], naa), 'pro');
  assert.equal(pakkeNaa([basis, proUte], naa), 'basis');
  assert.equal(pakkeNaa([proUte], naa), null);
  assert.equal(pakkeNaa([], naa), null);
  // Rader lagret før pakkene kom, har ingen pakke og er Basis
  assert.equal(pakkeNaa([{ ...basis, pakke: undefined }], naa), 'basis');
});
