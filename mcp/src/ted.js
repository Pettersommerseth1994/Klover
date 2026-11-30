// Offentlige anbud fra TED (Tenders Electronic Daily, EUs kunngjøringsbase), API v3 uten nøkkel.
// Norske kunngjøringer over EØS-terskelverdiene ligger der. Mindre anskaffelser som bare er på Doffin, kobles på
// når vi har en nøkkel til Doffins API. Lisens: fritt gjenbruk (Kommisjonens gjenbrukspolicy), kilde TED.
import { Kildefeil, rensk } from './felles.js';

const TYPE = { 'cn-standard': 'Konkurranse', 'cn-social': 'Konkurranse', 'can-standard': 'Tildeling', 'can-social': 'Tildeling', 'can-modif': 'Endring av kontrakt', 'pin-only': 'Forhåndskunngjøring', 'pin-buyer': 'Forhåndskunngjøring', 'veat': 'Intensjonskunngjøring' };
const FELT = ['publication-number', 'notice-type', 'notice-title', 'buyer-name', 'organisation-identifier-buyer', 'winner-name', 'winner-identifier', 'total-value', 'tender-value', 'tender-value-cur', 'publication-date', 'classification-cpv', 'deadline-receipt-tender-date-lot'];

const spraak = o => (o ? o.nor || o.nob || o.eng || Object.values(o)[0] : null);
const forst = v => (Array.isArray(v) ? v[0] : v);
const unike = a => [...new Set((a || []).filter(Boolean))];
const dato = s => (s ? String(s).slice(0, 10) : null);

export async function anbud(a) {
  const ledd = [];
  const org = a.orgnr ? String(a.orgnr).replace(/\D/g, '') : null;
  if (org && !/^\d{9}$/.test(org)) throw new Kildefeil('Organisasjonsnummeret må ha ni siffer.');
  if (org) ledd.push(a.rolle === 'innkjoper' ? `organisation-identifier-buyer=${org}` : `winner-identifier=${org}`);
  else ledd.push('buyer-country=NOR');
  const sok = String(a.sok || '').replace(/["\\]/g, ' ').trim();
  if (sok) ledd.push(`FT~"${sok}"`);
  if (a.cpv) ledd.push(`classification-cpv=${a.cpv}`);
  if (a.fra_dato) ledd.push(`publication-date>=${a.fra_dato.replace(/-/g, '')}`);
  const idag = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  if (a.type === 'aapne') ledd.push(`notice-type=cn-standard AND deadline-receipt-tender-date-lot>=${idag}`);
  if (a.type === 'tildelinger') ledd.push('notice-type IN (can-standard can-social)');
  if (!org && !sok && !a.cpv) throw new Kildefeil('Oppgi et organisasjonsnummer, et søkeord eller en CPV-kode.');
  const antall = a.antall ?? 10;

  const key = new Request(`https://ted-sok.klover/${encodeURIComponent(ledd.join(' AND '))}/${antall}`);
  let d;
  const hit = await caches.default.match(key);
  if (hit) d = await hit.json();
  else {
    const r = await fetch('https://api.ted.europa.eu/v3/notices/search', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query: `${ledd.join(' AND ')} SORT BY publication-date DESC`, fields: FELT, limit: antall, scope: 'ALL' }),
    }).catch(() => null);
    if (!r) throw new Kildefeil('TED svarte ikke. Prøv igjen om litt.');
    if (r.status === 400) throw new Kildefeil('TED godtok ikke søket. Prøv et enklere søkeord.');
    if (!r.ok) throw new Kildefeil(`TED svarte med en feil (${r.status}). Prøv igjen om litt.`);
    d = await r.json();
    await caches.default.put(key, new Response(JSON.stringify(d), { headers: { 'Cache-Control': 'public, max-age=21600' } }));
  }

  return rensk({
    sok: { orgnr: org, rolle: org ? (a.rolle === 'innkjoper' ? 'Innkjøper' : 'Vinner') : null, sokeord: sok || null, cpv: a.cpv, type: a.type },
    treff_totalt: d.totalNoticeCount, viser: d.notices?.length || 0,
    kunngjoringer: (d.notices || []).map(n => {
      const frister = unike(n['deadline-receipt-tender-date-lot']).map(dato).sort();
      const vinnerNavn = unike(spraak(n['winner-name']));
      const vinnerOrg = unike(n['winner-identifier']);
      return {
        id: n['publication-number'],
        type: TYPE[n['notice-type']] || n['notice-type'],
        tittel: spraak(n['notice-title']),
        innkjoper: unike(spraak(n['buyer-name'])).join(', '),
        innkjoper_orgnr: unike(n['organisation-identifier-buyer']).filter(x => /^\d{9}$/.test(x)).slice(0, 3),
        vinnere: vinnerNavn.slice(0, 10),
        antall_vinnere: vinnerOrg.length || vinnerNavn.length || null,
        verdi: n['total-value'] != null ? { belop: +forst(n['total-value']), valuta: forst(n['tender-value-cur']) || null } : null,
        publisert: dato(n['publication-date']),
        frist: frister[0] || null,
        cpv: unike(n['classification-cpv']).slice(0, 3),
        lenke: `https://ted.europa.eu/no/notice/-/detail/${n['publication-number']}`,
      };
    }),
    merknad: 'TED har norske kunngjøringer over EØS-terskelverdiene. Mindre anskaffelser som bare er kunngjort på Doffin, er ikke med ennå. Verdien er den samlede kontraktsverdien i kunngjøringen, ikke nødvendigvis det vinneren fikk.',
    kilde: 'TED (Tenders Electronic Daily), Den europeiske unions publikasjonskontor',
  });
}
