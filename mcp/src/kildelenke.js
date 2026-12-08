// «Åpne hos Brønnøysundregistrene» på én endring i dashboardet (Overvåking, oversikten og fanen Endringer).
// Dashboardet lenker til GET /api/kilde?orgnr=&dato=&kilde=&hva=, og her finner vi siden som viser endringen:
//  - Offentlig støtte: siden for tildelingen i Støtteregisteret (støttetiltaksnummeret er id i tabellen stotte).
//  - Det som kunngjøres (styre, daglig leder, revisor, adresse, navn, kapital, vedtekter, årsregnskap, konkurs og mer):
//    kunngjøringen fra samme dag i kunngjøringslisten til selskapet. Er den ikke kunngjort (for eksempel en rolle som
//    ikke kunngjøres), selskapets side, som viser det som gjelder nå. Svarer ikke kunngjøringene, hele listen.
//  - Det som ikke kunngjøres (ansatte, MVA, kontaktinformasjon, næringskode): selskapets side hos Brønnøysundregistrene.
// hva er bare teksten før kolon i endringen (for eksempel «Ny styreleder»), så navn på personer ikke står i adressen.
import { env } from 'cloudflare:workers';

const KUNNGJORINGER = o => `https://w2.brreg.no/kunngjoring/hent_nr.jsp?orgnr=${o}`;
const VIRKSOMHET = o => `https://virksomhet.brreg.no/nb/oppslag/enheter/${o}`;
const STOTTE = id => `https://stotte.brreg.no/nb/oppslag/stoettetildeling/${encodeURIComponent(id)}`;
const STOTTE_SOK = o => `https://stotte.brreg.no/nb/oppslag/stoettetildeling?searchField=${o}`;

// Endringen (hva) og titlene på kunngjøringene som kan høre til den. Rekkefølgen teller: «daglig leder» før «leder».
const ROLLER = /styre|daglig leder|revisor|regnskapsfører|signatur|prokura|kontaktperson|innehaver|deltaker|forretningsfører|komplementar|representant|reder/;
const KUNNGJORT = [
  [/årsregnskap/, /årsregnskap/],
  [/adresse/, /adresse/],
  [/registrert i (foretaks|enhets)registeret/, /nyregistrering/],
  [/slettet fra (foretaks|enhets)registeret/, /sletting|oppløsning|døde/],
  [/konkurs|bostyrer/, /konkurs|bo(behandling|styrer)|avslutning av bo/],
  [/avvikling|oppløsning/, /avvikling|oppløsning/],
  [/valgt bort revisjon/, /revisjon|revisor/],
  [/revisor/, /revisor/],
  [/regnskapsfører/, /regnskapsfører/],
  [/daglig leder/, /daglig leder/],
  [/styre|varamedlem|nestleder|observatør/, /styre/],
  [/signatur/, /signatur/],
  [/prokura/, /prokura/],
  [/kontaktperson|innehaver|deltaker|forretningsfører|komplementar|representant|reder/, ROLLER],
  [/rollene ble endret/, ROLLER],
  [/aksjekapital/, /kapital/],
  [/vedtekter/, /vedtekt/],
  [/formål/, /formål|virksomhet/],
  [/nytt navn/, /navn/],
  [/organisasjonsform/, /omdanning|organisasjonsform/],
];

const dag = s => Date.parse(`${s}T00:00:00Z`) / 864e5;

// Kunngjøringene til selskapet som [{dato, tittel, url}], nyeste først. Siden er HTML i ISO-8859-1, én rad per kunngjøring.
async function kunngjoringer(orgnr) {
  const url = KUNNGJORINGER(orgnr), cache = caches.default, key = new Request(url);
  let res = await cache.match(key);
  if (!res) {
    const up = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Kløver)' }, signal: AbortSignal.timeout(6000) });
    if (!up.ok) throw new Error(`Kunngjøringene svarte ${up.status}`);
    res = new Response(new TextDecoder('iso-8859-1').decode(await up.arrayBuffer()), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=900' } });
    await cache.put(key, res.clone());
  }
  // Har flere kunngjøringer samme dato, står datoen bare på den første raden. De neste får datoen fra raden over.
  const html = await res.text(), ut = [];
  let dato = null;
  for (const rad of html.split(/<tr[\s>]/i)) {
    const d = rad.match(/<p>(\d\d)\.(\d\d)\.(\d{4})<\/p>/), a = rad.match(/href="(hent_en\.jsp\?kid=\d+[^"]*)"[^>]*>([^<]+)</);
    if (d) dato = `${d[3]}-${d[2]}-${d[1]}`;
    if (!a || !dato) continue;
    ut.push({ dato, tittel: avkod(a[2]).trim().toLowerCase(), url: `https://w2.brreg.no/kunngjoring/${avkod(a[1])}` });
  }
  return ut;
}
const ENT = { amp: '&', aring: 'å', Aring: 'Å', oslash: 'ø', Oslash: 'Ø', aelig: 'æ', AElig: 'Æ', nbsp: ' ', quot: '"' };
const avkod = s => s.replace(/&(#\d+|[a-zA-Z]+);/g, (m, k) => (k[0] === '#' ? String.fromCharCode(+k.slice(1)) : ENT[k] ?? m));

// Adressen brukeren skal sendes til. Den finnes alltid: uten treff blir det selskapets side eller kunngjøringslisten.
export async function kildeLenke(sok) {
  const orgnr = sok.get('orgnr') || '', dato = sok.get('dato') || '', kilde = sok.get('kilde') || '';
  const hva = (sok.get('hva') || '').slice(0, 120).toLowerCase();
  if (!/^\d{9}$/.test(orgnr)) return 'https://www.brreg.no/';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dato)) return VIRKSOMHET(orgnr);

  if (kilde === 'Støtteregisteret') {
    const r = await env.MCP_DB.prepare('SELECT id FROM stotte WHERE orgnr = ? AND dato = ? LIMIT 2').bind(orgnr, dato).all().then(x => x.results).catch(() => []);
    return r.length === 1 ? STOTTE(r[0].id) : STOTTE_SOK(orgnr);
  }

  const tema = KUNNGJORT.find(([re]) => re.test(hva));
  if (!tema) return VIRKSOMHET(orgnr);
  // Kunngjøringen har norsk dato. Endringsloggen bruker UTC (kan være dagen før), og rolleloggen natten etter (dagen etter
  // eller litt senere). Derfor fire dager før til én dag etter, og den nærmeste.
  const k = await kunngjoringer(orgnr).catch(e => (console.error('kunngjøringer', orgnr, e?.message || e), null));
  if (!k) return KUNNGJORINGER(orgnr);
  const d0 = dag(dato);
  const treff = k.filter(x => tema[1].test(x.tittel) && dag(x.dato) >= d0 - 4 && dag(x.dato) <= d0 + 1)
    .sort((a, b) => Math.abs(dag(a.dato) - d0) - Math.abs(dag(b.dato) - d0));
  return treff[0]?.url || VIRKSOMHET(orgnr);
}
