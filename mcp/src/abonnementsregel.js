// Regelen for om et abonnement gir tilgang, og hvordan et abonnement fra betalingsløsningen (Stripe) lagres i Kløver.
// Egen fil uten avhengigheter, så den kan testes direkte (node --test mcp/test/).
//   Løpende abonnement (også i prøveperioden): tilgang ut perioden, pluss noen dager mens det fornyes.
//   Sagt opp: tilgang ut perioden kunden har betalt for (eller ut prøveperioden), så stopper det.
//   Mislykket betaling: tilgang mens betalingen prøves på nytt, høyst 14 dager fra perioden startet.
//   Alt annet (avsluttet, ubetalt, ufullført, pause): ingen tilgang.

const DAG = 864e5;
// Når et abonnement fornyes, trekkes betalingen inntil en time etter at perioden er over, og varselet om den nye
// perioden kan bli forsinket. Løpende abonnementer gir derfor tilgang tre dager etter periodens slutt, til varselet kommer.
export const FORNYING_DAGER = 3;
// Mislykket betaling: Stripe prøver igjen i inntil to uker. Kunden beholder tilgangen så lenge, regnet fra periodens start.
export const PURRING_DAGER = 14;

const iso = s => (s ? new Date(s * 1000).toISOString() : null);

// Planen ut fra prisen: oppslagsnøkkelen (klover_maaned, klover_aar, klover_pro_maaned, klover_pro_aar), ellers hvor ofte den fornyes
export function planAv(pris) {
  const r = pris?.recurring, nokkel = pris?.lookup_key || '';
  if (/^klover_(pro_)?aar$/.test(nokkel) || (r?.interval === 'year' && r.interval_count === 1) || (r?.interval === 'month' && r.interval_count === 12)) return 'aar';
  if (/^klover_(pro_)?maaned$/.test(nokkel) || (r?.interval === 'month' && r.interval_count === 1)) return 'maaned';
  return 'annet';
}

// Pakken ut fra prisen: Pro-prisene har oppslagsnøkler som begynner med klover_pro_ og pakke=pro i metadata. Alt annet er Basis.
export const pakkeAv = pris => (pris?.metadata?.pakke === 'pro' || /^klover_pro_/.test(pris?.lookup_key || '') ? 'pro' : 'basis');

// Abonnementet fra Stripe slik det lagres i Kløver (tabellen abonnementer, betaling.js). Periodens start og slutt
// ligger på abonnementet i eldre API-versjoner og på abonnementslinjen i nyere, så begge leses.
export function fraStripe(sub) {
  const linje = sub.items?.data?.[0] || {};
  const start = sub.current_period_start ?? linje.current_period_start;
  const slutt = sub.current_period_end ?? linje.current_period_end;
  const avsluttes = !!(sub.cancel_at_period_end || sub.cancel_at);
  const sluttes = avsluttes ? (sub.cancel_at || slutt) : null;
  let tilgang = null;
  if ((sub.status === 'active' || sub.status === 'trialing') && slutt) tilgang = avsluttes ? sluttes * 1000 : slutt * 1000 + FORNYING_DAGER * DAG;
  else if (sub.status === 'past_due' && slutt) tilgang = Math.min(slutt * 1000, (start || slutt) * 1000 + PURRING_DAGER * DAG);
  const pris = linje.price || {};
  return {
    id: sub.id,
    kunde: sub.metadata?.kunde || null,
    stripe_kunde: typeof sub.customer === 'string' ? sub.customer : sub.customer?.id || null,
    status: sub.status,
    plan: planAv(pris),
    pakke: pakkeAv(pris),
    pris: pris.unit_amount != null ? pris.unit_amount / 100 : null,
    valuta: String(pris.currency || 'nok').toUpperCase(),
    periode_slutt: iso(slutt),
    avsluttes: avsluttes ? 1 : 0,
    slutter: avsluttes ? iso(sluttes) : iso(sub.ended_at),
    proeve_til: sub.status === 'trialing' ? iso(sub.trial_end) : null,
    tilgang_til: tilgang ? new Date(tilgang).toISOString() : null,
    // Har abonnementet hatt prøveperiode? Da er prøveperioden brukt opp for kunden.
    hadde_proeve: !!sub.trial_end,
  };
}

// Gir minst ett av abonnementene tilgang nå?
export const harTilgang = (abonnementer, naa = Date.now()) => (abonnementer || []).some(a => a.tilgang_til && Date.parse(a.tilgang_til) > naa);

// Den beste pakken blant abonnementene som gir tilgang nå: 'pro', 'basis', eller null uten tilgang.
// Rader lagret før pakkene kom, har ingen pakke og er Basis.
export function pakkeNaa(abonnementer, naa = Date.now()) {
  const med = (abonnementer || []).filter(a => harTilgang([a], naa));
  if (!med.length) return null;
  return med.some(a => a.pakke === 'pro') ? 'pro' : 'basis';
}

// Et abonnement som løper videre (ikke sagt opp, ikke avsluttet). Da skal kunden ikke kunne kjøpe et til.
export const loper = (abonnementer, naa = Date.now()) => (abonnementer || []).some(a => !a.avsluttes && ['active', 'trialing', 'past_due'].includes(a.status) && harTilgang([a], naa));
