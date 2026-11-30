// Regelen for om et abonnement gir tilgang. Egen fil uten avhengigheter, så den kan testes direkte
// (node mcp/test/abonnementsregel.test.mjs).
//   Aktivt abonnement: tilgang.
//   Oppsagt abonnement: tilgang ut perioden kunden har betalt for (siste ordre pluss ett intervall), så stopper det.
//   Alt annet (pause, mislykket betaling, utløpt): ingen tilgang.

export const leggTil = (dato, intervall, antall) => {
  const d = new Date(dato);
  if (intervall === 'DAY') d.setUTCDate(d.getUTCDate() + antall);
  else if (intervall === 'WEEK') d.setUTCDate(d.getUTCDate() + 7 * antall);
  else if (intervall === 'YEAR') d.setUTCFullYear(d.getUTCFullYear() + antall);
  else d.setUTCMonth(d.getUTCMonth() + antall);
  return d;
};

export function vurderAbonnement(kontrakter, produkt = '', naa = Date.now()) {
  const p = String(produkt || '').toLowerCase();
  const passer = l => !p || [l.title, l.name].some(t => String(t || '').toLowerCase().includes(p));
  let til = null;
  const aktiv = (kontrakter || []).some(c => {
    if (!c.lines?.nodes?.some(passer)) return false;
    if (c.status === 'ACTIVE') return true;
    if (c.status !== 'CANCELLED') return false;
    const sist = (c.orders?.nodes || []).map(o => o.processedAt).filter(Boolean).sort().pop();
    if (!sist) return false;
    const betaltTil = leggTil(sist, c.billingPolicy?.interval, c.billingPolicy?.intervalCount?.count || 1);
    if (betaltTil.getTime() > naa) { til = betaltTil.toISOString(); return true; }
    return false;
  });
  return { aktiv, til };
}
