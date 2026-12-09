// PEP-sjekk: navn mot norske politisk eksponerte personer (PEP) etter forskrift 1. oktober 2026 om stillinger og
// funksjoner som medfører status som politisk eksponert person (Finansdepartementet). Listen bygges med
// scripts/bygg_pep.py fra Stortinget, regjeringen.no og Enhetsregisteret, og ligger i D1 (tabellene pep og pep_meta).
//
// Treffene er i tre styrker:
//   «Samme person»            personnøkkelen (verv_id, navn og fødselsdato) er den samme som i Enhetsregisteret
//   «Samme navn og fødselsår» navnet og fødselsåret stemmer
//   «Samme navn»              navnet stemmer, men fødselsåret mangler hos den ene (statssekretærene har ikke fødselsår)
// Har begge fødselsår og de er ulike, er det ikke et treff. Har begge personnøkkel og nøyaktig samme navn, men ulik
// nøkkel, er det to personer med samme navn og fødselsår, og ikke et treff.
import { normer } from './sanksjoner.js';
import { rensk } from './felles.js';

export const PEP_DEKKER = 'Kongen, statsministeren og statsrådene, statssekretærene, departementsrådene og regjeringsråden, stortingsrepresentantene og vararepresentantene som møter, sentralstyrene i partiene på Stortinget, hovedstyret i Norges Bank, lederne i etatene forskriften nevner (blant andre riksadvokaten, forsvarssjefen, skattedirektøren, politidirektøren og revisjonsdirektøren i Riksrevisjonen), og ledelse og styre i Finanstilsynet, Advokattilsynet, Domstoladministrasjonen, Eksportfinansiering Norge, Bane NOR, Enova, Gassnova, Innovasjon Norge, Norsk helsenett og Statnett.';
export const PEP_DEKKER_IKKE = [
  'Dommerne i Høyesterett og Arbeidsretten (lederen av Arbeidsretten er med) og norske dommere ved internasjonale domstoler',
  'Norske ambassadører og chargé d\'affaires',
  'Generalløytnanter og viseadmiraler (forsvarssjefen er med)',
  'Riksrevisjonskollegiet (revisjonsdirektøren er med)',
  'Lederen i Gjenopptakelseskommisjonen, lederen for NBIM, direktøren i RME, lederen i IOM Norge og direktøren i UNDPs senter for godt styresett',
  'Familiemedlemmer og kjente medarbeidere til PEP-er',
  'Utenlandske PEP-er og PEP-er i internasjonale organisasjoner',
];
const FORBEHOLD = 'Et treff betyr at navnet, og fødselsåret når det er kjent, stemmer med en person i en PEP-stilling. Kontroller identiteten før du konkluderer. Sjekken gjelder norske PEP-stillinger etter forskriften, men ikke alle (se hva listen ikke dekker). Familiemedlemmer, kjente medarbeidere og utenlandske PEP-er er ikke med, så spør kunden om dem, for eksempel med en egenerklæring. En PEP regnes som PEP i minst ett år etter at vedkommende gikk av. Den rapporteringspliktige har selv ansvaret for vurderingen etter hvitvaskingsloven.';
const KILDE = 'Stortinget (data.stortinget.no), regjeringen.no og Enhetsregisteret (Brønnøysundregistrene), etter forskrift 1. oktober 2026 om stillinger og funksjoner som medfører status som politisk eksponert person';
const STYRKE = ['Samme person', 'Samme navn og fødselsår', 'Samme navn'];
const MAKS_TREFF = 80;

const ordI = s => [...new Set(normer(s).split(' ').filter(t => t.length >= 2))];
// Samme normalisering som personnøkkelen (norm i verv.js): små bokstaver og ett mellomrom
const rent = s => String(s || '').toLowerCase().split(/\s+/).filter(Boolean).join(' ');

// Listen er liten (under tusen personer), så den hentes i sin helhet og holdes i minnet en time
let LISTE = null, LISTE_T = 0;
async function liste(env) {
  if (LISTE && Date.now() - LISTE_T < 3_600_000) return LISTE;
  const [a, b] = await env.MCP_DB.batch([env.MCP_DB.prepare('SELECT * FROM pep'), env.MCP_DB.prepare('SELECT k, v FROM pep_meta')]);
  const hentet = Object.fromEntries(b.results.filter(r => r.k.startsWith('hentet:')).map(r => [r.k.slice(7), r.v]));
  const rader = a.results.map(r => ({ ...r, ord: ordI(r.navn), naa: r.sist_sett >= (hentet[r.kilde] || '9999') }));
  LISTE = { rader, hentet, oppdatert: Object.values(hentet).sort().pop() || null, naa: new Set(rader.filter(r => r.naa).map(r => r.verv_id || `${rent(r.navn)}|${r.fodselsaar}`)).size };
  LISTE_T = Date.now();
  return LISTE;
}

// Alle ordene er like, eller den ene har ett mellomnavn mer. Etternavnet (siste ord) må finnes i begge.
function navnLikt(q, n) {
  if (q.length < 2 || n.length < 2 || !n.includes(q[q.length - 1]) || !q.includes(n[n.length - 1])) return false;
  const felles = q.filter(t => n.includes(t)).length;
  if (felles < 2) return false;
  return (felles === q.length && n.length - felles <= 1) || (felles === n.length && q.length - felles <= 1);
}

// personer: [{ navn, fodselsaar?, verv_id?, rolle? }]
export async function pepSjekk(env, personer) {
  const l = env.MCP_DB ? await liste(env).catch(e => { console.error('pep', e?.message || e); return null; }) : null;
  if (!l?.rader.length) return { merknad: 'PEP-listen er ikke tilgjengelig akkurat nå. Prøv igjen senere.' };
  const sjekket = personer.filter(p => p?.navn && ordI(p.navn).length >= 2);
  const treff = [], sett = new Set();
  let utelatt = 0;
  for (const p of sjekket) {
    const q = ordI(p.navn), aar = p.fodselsaar ? +p.fodselsaar : null;
    for (const r of l.rader) {
      let styrke = null;
      if (p.verv_id && r.verv_id && p.verv_id === r.verv_id) styrke = STYRKE[0];
      else if (navnLikt(q, r.ord)) {
        if (p.verv_id && r.verv_id && rent(p.navn) === rent(r.navn)) { utelatt++; continue; }
        if (aar && r.fodselsaar) {
          if (aar !== r.fodselsaar) { utelatt++; continue; }
          styrke = STYRKE[1];
        } else styrke = STYRKE[2];
      }
      if (!styrke) continue;
      const k = `${rent(p.navn)}|${p.rolle || ''}|${r.id}`;
      if (sett.has(k)) continue;
      sett.add(k);
      treff.push({
        sjekket_navn: p.navn, rolle: p.rolle, styrke,
        navn_paa_listen: rent(r.navn) !== rent(p.navn) ? r.navn : null,
        pep_stilling: r.stilling, organisasjon: r.organisasjon, parti: r.parti && r.parti !== r.organisasjon ? r.parti : null,
        fodselsaar: r.fodselsaar || 'Ikke oppgitt i kilden',
        status: r.naa ? 'I stillingen nå' : `Ikke lenger i stillingen (sist registrert ${r.sist_sett}). PEP i minst ett år etter at vedkommende gikk av.`,
        merknad: r.merknad, kilde: r.kilde, lenke: r.kilde_url,
      });
    }
  }
  treff.sort((a, b) => STYRKE.indexOf(a.styrke) - STYRKE.indexOf(b.styrke));
  const personerMedTreff = new Set(treff.map(t => rent(t.sjekket_navn))).size;
  return rensk({
    resultat: treff.length ? `${personerMedTreff} ${personerMedTreff === 1 ? 'person' : 'personer'} med mulig PEP-treff som må kontrolleres` : 'Ingen treff på norske PEP-stillinger',
    antall_navn_sjekket: sjekket.length,
    treff: treff.slice(0, MAKS_TREFF),
    flere_treff: treff.length > MAKS_TREFF ? `Viser ${MAKS_TREFF} av ${treff.length} treff.` : null,
    utelatt_fordi_fodselsaaret_ikke_stemmer: utelatt || null,
    listen: { oppdatert: l.oppdatert, antall_personer: l.naa },
    dekker: PEP_DEKKER,
    dekker_ikke: PEP_DEKKER_IKKE,
    forbehold: FORBEHOLD,
    kilde: KILDE,
  });
}

export const PEP_PRO = { med_i_pro: 'Sjekk mot norske PEP-stillinger (politisk eksponerte personer) etter forskriften er med i Pro.' };
