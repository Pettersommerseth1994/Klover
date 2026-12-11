// Offentlige anbud fra Doffin, den nasjonale kunngjøringsdatabasen til DFØ (Public API v2, nøkkel i DOFFIN_NOKKEL).
// Doffin har alle norske kunngjøringer fra 2017, også de under EØS-terskelverdiene som ikke kommer i TED (ted.js).
//
// Søket kan ikke avgrenses på organisasjonsnummer. Innkjøperens organisasjonsnummer finnes som søkeord, men vinnerens
// gjør det ikke (prøvd 2026-12-10). Kontrakter et selskap har vunnet, finnes derfor ved å søke på navnet og ta med
// kunngjøringene der selskapet står som vinner. Doffin skriver organisasjonsnummeret på flere måter («984 024 290»,
// «984024290mva») og noen ganger ikke i det hele tatt, så da sammenlignes navnet.
// Grensen er 30 søk i minuttet for hele Kløver (én nøkkel). Svarene mellomlagres derfor, og 429 gir en tydelig feil.
import { env } from 'cloudflare:workers';
import { Kildefeil, hentJson, rensk } from './felles.js';

export const doffinKlar = () => !!env.DOFFIN_NOKKEL;
const KILDE = 'Doffin, Direktoratet for forvaltning og økonomistyring (DFØ)';
// Så mange kunngjøringer hentes når søket gjelder ett selskap (største side hos Doffin)
const SIDE = 100;

const TYPE = {
  PLANNING: 'Planlegging', NOTICE_ON_BUYER_PROFILE: 'Kunngjøring på kjøperprofil', ADVISORY_NOTICE: 'Veiledende kunngjøring',
  PRE_ANNOUNCEMENT: 'Forhåndskunngjøring', COMPETITION: 'Konkurranse', ANNOUNCEMENT_OF_COMPETITION: 'Konkurranse',
  DYNAMIC_PURCHASING_SCHEME: 'Dynamisk innkjøpsordning', QUALIFICATION_SCHEME: 'Kvalifikasjonsordning', RESULT: 'Tildeling',
  ANNOUNCEMENT_OF_INTENT: 'Intensjonskunngjøring', ANNOUNCEMENT_OF_CONCLUSION_OF_CONTRACT: 'Tildeling',
  CHANGE_OF_CONCLUSION_OF_CONTRACT: 'Endring av kontrakt', CANCELLED_OR_MISSING_CONCLUSION_OF_CONTRACT: 'Avlyst eller ikke tildelt',
};
// Status finnes bare på konkurranser. Fristen (deadline) er tilbudsfristen bare for dem: på en tildeling er den noe annet.
const STATUS = { ACTIVE: 'Åpen', EXPIRED: 'Fristen er ute', AWARDED: 'Tildelt', CANCELLED: 'Avlyst' };
// Typene i anbud-verktøyet som filtre hos Doffin. aapne: konkurranser med frist fram i tid, nærmeste frist først.
const FILTER = { aapne: [['status', 'ACTIVE']], tildelinger: [['type', 'ANNOUNCEMENT_OF_CONCLUSION_OF_CONTRACT']] };

const unike = a => [...new Set((a || []).filter(Boolean))];
const dato = s => (s ? String(s).slice(0, 10) : null);
const orgnrAv = s => {
  const o = String(s || '').replace(/\D/g, '');
  return /^\d{9}$/.test(o) ? o : null;
};
// Navn uten «(hovedenhet)», store bokstaver og tegn, for å kjenne igjen en vinner uten organisasjonsnummer
const navnNokkel = s => String(s || '').toLowerCase().replace(/\(hovedenhet\)/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// Ett søk hos Doffin. q er parameterne som [navn, verdi]-par (samme navn flere ganger er lov). Mellomlagres en time.
async function sok(q) {
  const qs = new URLSearchParams(q).toString();
  // Nøkkelen til mellomlageret har ikke Doffin-nøkkelen i seg
  const key = new Request(`https://doffin-sok.klover/v2/search?${qs}`);
  const hit = await caches.default.match(key);
  if (hit) return hit.json();
  const r = await fetch(`https://api.doffin.no/public/v2/search?${qs}`, {
    headers: { Accept: 'application/json', 'Ocp-Apim-Subscription-Key': env.DOFFIN_NOKKEL },
  }).catch(() => null);
  if (!r) throw new Kildefeil('Doffin svarte ikke. Prøv igjen om litt.');
  if (!r.ok) console.error('doffin', r.status); // bare statuskoden, aldri nøkkelen eller søket
  if (r.status === 429) throw new Kildefeil('Doffin har fått for mange søk akkurat nå. Prøv igjen om et minutt.');
  if (r.status === 400) throw new Kildefeil('Doffin godtok ikke søket. Prøv et enklere søkeord.');
  if (!r.ok) throw new Kildefeil(`Doffin svarte med en feil (${r.status}). Prøv igjen om litt.`);
  const d = await r.json();
  await caches.default.put(key, new Response(JSON.stringify(d), { headers: { 'Cache-Control': 'public, max-age=3600' } }));
  return d;
}

// En kunngjøring fra Doffin i samme form som fra TED (ted.js), så Claude og dashboardet kan vise begge
function rad(h) {
  const vinnere = (h.lots || []).flatMap(l => l.winner || []);
  const verdi = h.estimatedValue?.amount;
  const konkurranse = h.status === 'ACTIVE' || h.status === 'EXPIRED';
  return {
    id: h.id,
    type: TYPE[h.type] || h.type || null,
    status: STATUS[h.status] || null,
    tittel: h.heading || null,
    innkjoper: unike((h.buyer || []).map(b => b.name)).join(', '),
    innkjoper_orgnr: unike((h.buyer || []).map(b => orgnrAv(b.organizationId))).slice(0, 3),
    vinnere: unike(vinnere.map(w => String(w.name || '').replace(/\s*\(hovedenhet\)/i, ''))).slice(0, 10),
    antall_vinnere: unike(vinnere.map(w => orgnrAv(w.organizationId) || navnNokkel(w.name))).length || null,
    // 0 betyr at tallet mangler (for eksempel på rammeavtaler med mange vinnere)
    antall_tilbud: h.receivedTenders || null,
    verdi: verdi != null ? { belop: Math.round(+verdi), valuta: h.estimatedValue?.currencyCode || 'NOK' } : null,
    publisert: dato(h.publicationDate || h.issueDate),
    frist: konkurranse ? dato(h.deadline) : null,
    cpv: unike(h.cpvCodes).slice(0, 3),
    lenke: `https://doffin.no/notices/${encodeURIComponent(h.id)}`,
  };
}

// Anbud-verktøyet (anbud.js) med Doffin som kilde. Samme argumenter og samme svar som TED.
export async function doffinAnbud(a) {
  if (!doffinKlar()) throw new Kildefeil('Doffin er ikke koblet til.');
  const org = a.orgnr ? String(a.orgnr).replace(/\D/g, '') : null;
  if (org && !/^\d{9}$/.test(org)) throw new Kildefeil('Organisasjonsnummeret må ha ni siffer.');
  const innkjoper = a.rolle === 'innkjoper';
  const sokeord = String(a.sok || '').replace(/["\\]/g, ' ').trim();
  if (!org && !sokeord && !a.cpv && !FILTER[a.type] && !a.fra_dato) throw new Kildefeil('Oppgi et organisasjonsnummer, et søkeord, en CPV-kode, en type eller en dato.');
  const antall = a.antall ?? 10;

  // Vinneren søkes på navnet i Enhetsregisteret, innkjøperen på organisasjonsnummeret
  let navn = null;
  if (org && !innkjoper) {
    const e = await hentJson(`https://data.brreg.no/enhetsregisteret/api/enheter/${org}`, 86400, 'Enhetsregisteret');
    if (!e?.navn) throw new Kildefeil('Fant ikke selskapet i Enhetsregisteret.');
    navn = e.navn;
  }
  const tekst = [org ? (innkjoper ? org : `"${navn.replace(/["\\]/g, ' ')}"`) : null, sokeord || null].filter(Boolean).join(' ');
  const q = [['numHitsPerPage', String(org ? SIDE : antall)], ['page', '1']];
  if (tekst) q.push(['searchString', tekst]);
  if (a.cpv) q.push(['cpvCode', a.cpv]);
  if (a.fra_dato) q.push(['issueDateFrom', a.fra_dato]);
  q.push(...(FILTER[a.type] || []));
  q.push(['sortBy', a.type === 'aapne' ? 'DEADLINE' : 'PUBLICATION_DATE_DESC']);
  const d = await sok(q);
  let treff = Array.isArray(d.hits) ? d.hits : [];

  if (org) {
    const nokkel = navnNokkel(navn);
    const er = x => (orgnrAv(x.organizationId) ? orgnrAv(x.organizationId) === org : !!nokkel && navnNokkel(x.name) === nokkel);
    treff = treff.filter(h => (innkjoper ? (h.buyer || []).some(er) : (h.lots || []).some(l => (l.winner || []).some(er))));
  }
  const alle = d.numHitsTotal ?? treff.length;
  const merknad = [
    'Doffin har alle norske kunngjøringer fra 2017, også de under EØS-terskelverdiene. Verdien er den estimerte verdien i kunngjøringen, ikke nødvendigvis det kontrakten endte på.',
    org && !innkjoper ? `Doffin kan ikke søke på vinnerens organisasjonsnummer. Søket er gjort på navnet «${navn}», og bare kunngjøringer der selskapet står som vinner, er tatt med${alle > SIDE ? `, blant de ${SIDE} nyeste som nevner navnet` : ''}.` : null,
    org && innkjoper && alle > SIDE ? `Viser kunngjøringer blant de ${SIDE} nyeste.` : null,
  ].filter(Boolean).join(' ');

  return rensk({
    sok: { orgnr: org, navn, rolle: org ? (innkjoper ? 'Innkjøper' : 'Vinner') : null, sokeord: sokeord || null, cpv: a.cpv, type: a.type, fra_dato: a.fra_dato },
    treff_totalt: org ? treff.length : alle,
    flere_finnes: org ? alle > SIDE : undefined,
    viser: Math.min(treff.length, antall),
    kunngjoringer: treff.slice(0, antall).map(rad),
    merknad,
    kilde: KILDE,
  });
}
