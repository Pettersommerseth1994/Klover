// Offentlig eierskap (stat og kommune) og kundekontroll (et datagrunnlag for KYC/AML).
// Bygger på de andre verktøyene, så tallene er de samme som der.
import { hentJson, nice, rensk, runde, lenke } from './felles.js';
import { selskap, roller, konsern, regnskap } from './brreg.js';
import { aksjonaerer, endeligeRader } from './eierskap.js';
import { sjekk } from './sanksjoner.js';
import { godkjenninger, finanstilsynet } from './godkjenninger.js';
import { lei } from './lei.js';
import { smilefjes } from './smilefjes.js';
import { pepSjekk, PEP_PRO } from './pep.js';

const ER = 'https://data.brreg.no/enhetsregisteret/api';

// Sektorkodene i Enhetsregisteret som betyr offentlig eierskap
const SEKTOR = {
  6100: { hvem: 'stat', tekst: 'Statsforvaltningen (departementer og statlige etater og fond)' },
  1120: { hvem: 'stat', tekst: 'Statlig eid selskap' },
  3100: { hvem: 'stat', tekst: 'Norges Bank' },
  6500: { hvem: 'kommune', tekst: 'Kommune eller fylkeskommune' },
  1520: { hvem: 'kommune', tekst: 'Kommunalt eid selskap' },
};
const OM_OFFENTLIG = 'Andelene er regnet ut ved å følge eierkjeden i Aksjonærregisteret oppover og gange andelene. Eierne er sortert etter sektorkoden i Enhetsregisteret: 6100 statsforvaltningen (departementer og statlige fond som Folketrygdfondet), 1120 statlig eide selskaper, 3100 Norges Bank, 6500 kommuner og fylkeskommuner og 1520 kommunalt eide selskaper.';

async function sektorkode(org) {
  const e = await hentJson(`${ER}/enheter/${org}`, 86400, 'Enhetsregisteret').catch(() => null);
  return e?.institusjonellSektorkode || null;
}

// Hvor mye staten og kommunene eier, direkte og gjennom andre selskaper
export async function offentligEierskap(env, o, ferdig = {}) {
  // Alle de endelige eierne, ikke bare de største: staten og kommunene kan ha små andeler bak mange personer
  const [s, eiere, endelige] = await Promise.all([ferdig.selskap || selskap(o), ferdig.eiere || aksjonaerer(env, o, 10), endeligeRader(env, o, 5000)]);
  if (s.funnet === false) return s;
  const kode = String(s.sektor || '').slice(0, 4);
  const kandidater = endelige.filter(e => e.orgnr && e.andel_prosent >= 0.01).slice(0, 40);
  const koder = await Promise.all(kandidater.map(e => sektorkode(e.orgnr)));
  const offentlige = [];
  kandidater.forEach((e, i) => {
    const k = koder[i], t = k && SEKTOR[k.kode];
    if (t) offentlige.push({ navn: e.navn, orgnr: e.orgnr, eier: t.hvem === 'stat' ? 'Staten' : 'Kommune', sektor: `${k.kode} ${k.beskrivelse}`, andel_prosent: e.andel_prosent, eier_gjennom: e.eier_gjennom, veier: e.veier });
  });
  const sum = hvem => runde(offentlige.filter(x => x.eier === hvem).reduce((a, x) => a + x.andel_prosent, 0), 2);
  const stat = sum('Staten'), komm = sum('Kommune');
  const egen = SEKTOR[kode];
  return rensk({
    orgnr: o, navn: s.navn,
    sektor: s.sektor || 'Ingen sektorkode registrert',
    sektor_betyr: egen ? egen.tekst : null,
    statens_andel_prosent: eiere.i_registeret === false ? null : stat,
    kommunenes_andel_prosent: eiere.i_registeret === false ? null : komm,
    offentlige_eiere: offentlige,
    merknad: eiere.i_registeret === false
      ? 'Selskapet er ikke i Aksjonærregisteret (gjelder bare AS og ASA), så eierandelene kan ikke regnes ut. Sektorkoden sier likevel om det er offentlig eid.'
      : 'Majoritetseid betyr over 50 %. Folketrygdfondet og andre statlige fond er regnet med i statens andel; se offentlige_eiere for fordelingen.',
    om_beregningen: OM_OFFENTLIG,
    kilde: `Enhetsregisteret (sektorkoder) og ${eiere.kilde || 'Aksjonærregisteret, Skatteetaten'}`,
  });
}

// ---------- Kundekontroll ----------
const FORBEHOLD = 'Dette er et datagrunnlag fra offentlige registre, ikke en fullstendig kundekontroll etter hvitvaskingsloven. Endelige eiere er beregnet fra Aksjonærregisteret og er ikke Registeret over reelle rettighetshavere. Den rapporteringspliktige har selv ansvaret for kundetiltakene og vurderingene.';

// Navnene som sanksjonssjekkes for et selskap: selskapet selv, rollene og endelige eiere med minst 5 %
function navnTilSjekk(s, alleRoller, ei) {
  return [
    { navn: s.navn, type: 'Selskap', rolle: 'Selskapet' },
    ...alleRoller.filter(r => r.navn).map(r => ({ navn: r.navn, fodselsaar: r.fodselsaar, type: r.fodselsaar ? 'Person' : 'Selskap', rolle: r.rolle })),
    ...(ei?.endelige_eiere || []).filter(e => e.andel_prosent >= 5 && !['Andre aksjonærer', 'Skjult person', 'Egne aksjer'].includes(e.type))
      .map(e => ({ navn: e.navn, fodselsaar: e.fodselsaar, type: e.type === 'Person' ? 'Person' : e.type === 'Selskap' ? 'Selskap' : null, rolle: `Endelig eier (${e.andel_prosent} %)` })),
  ];
}

// Personene som PEP-sjekkes for et selskap: alle med roller og endelige eiere med minst 5 %. En person med flere roller
// sjekkes én gang, med rollene samlet. verv_id gjør at personer fra Enhetsregisteret kan kobles helt sikkert.
export function personerTilPep(alleRoller, ei) {
  const per = new Map();
  const legg = (navn, fodselsaar, verv_id, rolle) => {
    const k = `${String(navn).toLowerCase().split(/\s+/).join(' ')}|${fodselsaar || ''}`;
    const p = per.get(k);
    if (p) { if (!p.roller.includes(rolle)) p.roller.push(rolle); p.verv_id ||= verv_id; } else per.set(k, { navn, fodselsaar, verv_id, roller: [rolle] });
  };
  for (const r of alleRoller) if (r.navn && r.fodselsaar) legg(r.navn, r.fodselsaar, r.verv_id, r.rolle);
  for (const e of ei?.endelige_eiere || []) if (e.type === 'Person' && e.navn && e.andel_prosent >= 5) legg(e.navn, e.fodselsaar, null, `Endelig eier (${e.andel_prosent} %)`);
  return [...per.values()].map(p => ({ navn: p.navn, fodselsaar: p.fodselsaar, verv_id: p.verv_id, rolle: p.roller.join(', ') }));
}

// Sanksjonssjekk av et selskap med roller og eiere, eller av ett navn
export async function sanksjonssjekk(env, { orgnr: o, navn, fodselsaar, type }) {
  if (navn) return sjekk(env, [{ navn, fodselsaar, type: type === 'person' ? 'Person' : type === 'selskap' ? 'Selskap' : null, rolle: 'Søkt navn' }]);
  const s = await selskap(o);
  if (s.funnet === false) return s;
  const [ro, ei] = await Promise.all([roller(env, o).catch(() => null), aksjonaerer(env, o, 15).catch(() => null)]);
  const alleRoller = (ro?.grupper || []).flatMap(g => g.roller);
  return { orgnr: o, navn: s.navn, ...(await sjekk(env, navnTilSjekk(s, alleRoller, ei))) };
}

// pro: PEP-sjekken er med i Pro. Uten Pro står det bare at den er med i Pro.
export async function kundekontroll(env, o, { pro = false } = {}) {
  const s = await selskap(o);
  if (s.funnet === false) return s;
  const [ro, ei, ko, rs, gk, le, sm] = await Promise.all([
    roller(env, o).catch(() => null),
    aksjonaerer(env, o, 15).catch(() => null),
    konsern(o).catch(() => null),
    regnskap(env, o).catch(() => null),
    godkjenninger(env, o, { selskap: s }).catch(() => null),
    lei(o).catch(() => null),
    smilefjes(env, o).catch(() => null),
  ]);
  const off = await offentligEierskap(env, o, { selskap: s, eiere: ei || {} }).catch(() => null);
  const alleRoller = (ro?.grupper || []).flatMap(g => g.roller.map(r => ({ ...r, gruppe: g.gruppe })));
  // Raden som samler alle de andre, er ikke én eier, uansett hvor stor andelen er
  const endelige = (ei?.endelige_eiere || []).filter(e => e.type !== 'Andre aksjonærer');
  const sist = rs?.aar?.[0];
  // Revisoren og regnskapsføreren slås opp i Finanstilsynets virksomhetsregister (revisjonsselskap og regnskapsselskap)
  const revRf = alleRoller.filter(r => ['Revisor', 'Regnskapsfører'].includes(r.rolle));
  const revRfFt = await Promise.all(revRf.map(r => (r.orgnr ? finanstilsynet(r.orgnr).catch(() => undefined) : undefined)));

  // Fakta som ofte ses nærmere på i en kundekontroll. Ingen vurdering, bare det registrene viser.
  const punkter = [];
  if (s.status && s.status !== 'Aktiv') punkter.push(`Status: ${s.status}.`);
  const aarSiden = s.stiftet ? (Date.now() - Date.parse(s.stiftet)) / 3.156e10 : null;
  if (aarSiden != null && aarSiden < 1) punkter.push(`Stiftet for under ett år siden (${s.stiftet}).`);
  if (sist?.revisjon === 'Fravalgt') punkter.push(`Revisjon er fravalgt i regnskapet for ${sist.aar}.`);
  if (sist?.balanse?.egenkapital < 0) punkter.push(`Negativ egenkapital i ${sist.aar}.`);
  const iAar = new Date().getFullYear();
  if (s.siste_aarsregnskap && +s.siste_aarsregnskap < iAar - 2) punkter.push(`Siste innsendte årsregnskap er for ${s.siste_aarsregnskap}.`);
  if (!rs?.aar?.length && /AS|ASA/.test(s.organisasjonsform || '')) punkter.push('Fant ikke regnskap i Regnskapsregisteret.');
  if ((ei?.aksjonaerer || []).some(a => a.type === 'Utenlandsk eier')) punkter.push('Har utenlandske aksjonærer.');
  if ((ei?.aksjonaerer || []).some(a => a.type === 'Skjult person')) punkter.push('En aksjonær er skjult på Kløver etter ønske fra personen.');
  if ((s.tidligere_navn || []).some(n => n.til && Date.now() - Date.parse(n.til) < 3.156e10)) punkter.push('Har byttet navn det siste året.');
  if (!alleRoller.some(r => r.rolle === 'Daglig leder') && /AS|ASA/.test(s.organisasjonsform || '')) punkter.push('Ingen daglig leder registrert.');
  if (off?.statens_andel_prosent > 50) punkter.push(`Majoritetseid av staten (${off.statens_andel_prosent} %).`);
  revRf.forEach((r, i) => {
    const ft = revRfFt[i];
    if (r.rolle !== 'Revisor' || !r.orgnr || ft === undefined) return;
    if (ft === null) punkter.push(`Revisoren ${r.navn} står ikke i Finanstilsynets virksomhetsregister.`);
    else if (!ft.tillatelser.some(t => /revisjon/i.test(t.type || ''))) punkter.push(`Revisoren ${r.navn} har ikke tillatelse som revisjonsselskap hos Finanstilsynet.`);
  });
  punkter.push(...(gk?.aa_se_naermere_paa || []));
  if (le?.oeverste_morselskap_i_utlandet) punkter.push(`Øverste morselskap er i utlandet: ${le.oeverste_morselskap.navn} (${le.oeverste_morselskap.land}), ifølge GLEIF.`);
  if (le?.har_lei && le.lei_status !== 'Gyldig') punkter.push(`LEI-koden er ${String(le.lei_status).toLowerCase()} hos GLEIF.`);
  // Smilefjes fra Mattilsynet: strekmunn og sur munn ved siste tilsyn er brudd på regelverket for mat
  const fjes = sm?.siste_tilsyn_per_sted || {};
  const steder = n => `${n} ${n === 1 ? 'spisested' : 'spisesteder'}`;
  if (fjes.sur_munn) punkter.push(`Sur munn (alvorlige brudd) ved siste tilsyn fra Mattilsynet på ${steder(fjes.sur_munn)}.`);
  if (fjes.strekmunn) punkter.push(`Strekmunn (brudd) ved siste tilsyn fra Mattilsynet på ${steder(fjes.strekmunn)}.`);

  const [sanksjonssjekk, pep_sjekk] = await Promise.all([
    env.MCP_DB ? sjekk(env, navnTilSjekk(s, alleRoller, ei)) : null,
    pro ? pepSjekk(env, personerTilPep(alleRoller, ei)) : PEP_PRO,
  ]);
  const pepNavn = [...new Set((pep_sjekk?.treff || []).map(t => `${t.sjekket_navn} (${t.pep_stilling.charAt(0).toLowerCase()}${t.pep_stilling.slice(1)})`))];
  if (pepNavn.length) punkter.push(`Mulig politisk eksponert person: ${pepNavn.slice(0, 5).join(', ')}${pepNavn.length > 5 ? ` og ${pepNavn.length - 5} til` : ''}. Se PEP-sjekken.`);

  return rensk({
    orgnr: o,
    forbehold: FORBEHOLD,
    selskap: {
      navn: s.navn, organisasjonsform: s.organisasjonsform, status: s.status, stiftet: s.stiftet,
      registrert_i_foretaksregisteret: s.registrert_i_foretaksregisteret, mva_registrert: s.mva_registrert,
      forretningsadresse: s.forretningsadresse, naering: s.naering, sektor: s.sektor, ansatte: s.ansatte,
      kapital: s.kapital, tidligere_navn: s.tidligere_navn,
    },
    ledelse_og_styre: alleRoller.filter(r => ['Daglig leder', 'Styrets leder', 'Nestleder', 'Styremedlem', 'Innehaver', 'Kontaktperson', 'Deltaker med solidarisk ansvar (fullt ansvarlig)', 'Deltaker med proratarisk ansvar (delt ansvar)', 'Komplementar'].includes(r.rolle))
      .map(r => ({ rolle: r.rolle, navn: r.navn, fodselsaar: r.fodselsaar, orgnr: r.orgnr, person_id: r.person_id })),
    revisor_og_regnskapsforer: revRf.map((r, i) => {
      const ft = revRfFt[i];
      return { rolle: r.rolle, navn: r.navn, orgnr: r.orgnr,
        finanstilsynet: ft === undefined ? null : ft ? (ft.tillatelser.map(t => t.type).join(', ') || 'Står i registeret, uten egen tillatelse') : 'Står ikke i registeret' };
    }),
    godkjenninger: gk?.godkjenninger?.length ? gk.godkjenninger : null,
    lei: le?.har_lei ? { lei: le.lei, status: le.lei_status, neste_fornyelse: le.neste_fornyelse, morselskap: le.morselskap?.navn ? `${le.morselskap.navn} (${le.morselskap.land})` : le.morselskap?.ikke_oppgitt,
      oeverste_morselskap: le.oeverste_morselskap?.navn ? `${le.oeverste_morselskap.navn} (${le.oeverste_morselskap.land})` : le.oeverste_morselskap?.ikke_oppgitt,
      datterselskaper_i_utlandet: le.antall_datterselskaper_i_utlandet || null } : null,
    eiere: ei?.i_registeret === false ? { merknad: ei.merknad } : {
      aar: ei?.aar,
      aksjonaerer_over_5_prosent: (ei?.aksjonaerer || []).filter(a => a.andel_prosent >= 5).map(a => ({ type: a.type, navn: a.navn, orgnr: a.orgnr, fodselsaar: a.fodselsaar, land: a.land, andel_prosent: a.andel_prosent })),
      endelige_eiere_over_25_prosent: endelige.filter(e => e.andel_prosent > 25),
      endelige_eiere_5_til_25_prosent: endelige.filter(e => e.andel_prosent >= 5 && e.andel_prosent <= 25),
    },
    konsern: ko?.morselskap_paa_toppen ? { morselskap_paa_toppen: ko.morselskap_paa_toppen, plassering: ko.valgt_selskap, antall_selskaper_i_konsernet: ko.antall_datterselskaper } : { i_konsern: false },
    offentlig_eierskap: off ? { sektor: off.sektor, statens_andel_prosent: off.statens_andel_prosent, kommunenes_andel_prosent: off.kommunenes_andel_prosent } : null,
    siste_regnskap: sist ? {
      aar: sist.aar, valuta: sist.valuta, revisjon: sist.revisjon,
      driftsinntekter: sist.resultat?.sum_driftsinntekter, aarsresultat: sist.resultat?.aarsresultat,
      egenkapital: sist.balanse?.egenkapital, sum_eiendeler: sist.balanse?.sum_eiendeler,
      egenkapitalandel_prosent: sist.noekkeltall?.egenkapitalandel_prosent,
      revisjonsberetning: sist.revisjon === 'Revidert' ? 'Revisors konklusjon og merknader kan leses med flere_funksjoner, funksjonen «revisjonsberetning».' : null,
    } : null,
    // Bare for selskaper med serveringssteder. Spisestedene med brudd ved siste tilsyn listes, de med smil telles.
    tilsyn_mattilsynet: sm?.antall_spisesteder ? {
      antall_spisesteder: sm.antall_spisesteder,
      siste_tilsyn: { smil: fjes.smil || 0, strekmunn: fjes.strekmunn || 0, sur_munn: fjes.sur_munn || 0 },
      spisesteder_med_brudd: (sm.spisesteder || []).filter(x => x.smilefjes && x.smilefjes !== 'Smil').slice(0, 25)
        .map(x => ({ spisested: x.spisested, adresse: x.adresse, siste_tilsyn: x.siste_tilsyn, smilefjes: x.smilefjes, tema_med_brudd: x.tema_med_brudd, lenke: x.lenke })),
      merknad: 'Smilefjeset gjelder det siste tilsynet ved hvert spisested. Strekmunn betyr brudd på regelverket og sur munn alvorlige brudd. Alle spisestedene finnes med funksjonen «smilefjes».',
    } : null,
    sanksjonssjekk,
    pep_sjekk,
    punkter_aa_se_naermere_paa: punkter,
    lenke: lenke(o),
    kilder: 'Enhetsregisteret og Regnskapsregisteret (Brønnøysundregistrene), Aksjonærregisteret (Skatteetaten), Finanstilsynets virksomhetsregister, Arbeidstilsynets registre for renhold, bemanningsforetak og bilpleie, sentral godkjenning (DiBK)' + (le?.har_lei ? ', GLEIF' : '') + (sm?.antall_spisesteder ? ', Mattilsynet (smilefjes)' : '') + (sanksjonssjekk ? ', sanksjonslistene fra EU (som også har FNs sanksjoner), Storbritannia og USA' : '') + (pro ? ', PEP-listen (Stortinget, regjeringen.no og Enhetsregisteret)' : ''),
  });
}
