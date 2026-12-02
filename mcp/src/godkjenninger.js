// Godkjenninger og tillatelser fra offentlige registre, slått opp på organisasjonsnummer. Bare foretak: flere av
// registrene har også personer (revisorer, regnskapsførere, meglere), og de opplysningene skal ikke brukes kommersielt.
//   Finanstilsynet   virksomhetsregisteret (api.finanstilsynet.no, NLOD 2.0): konsesjoner som bank, forsikring,
//                    verdipapirforetak, inkasso, eiendomsmegling, revisjonsselskap og regnskapsselskap, og hvilke
//                    foretak selskapet er agent for.
//   Arbeidstilsynet  bemanningsforetak og bilpleie (API per organisasjonsnummer) og renhold (filen hentes hver natt til
//                    D1-tabellen renhold, se scripts/bygg_renhold.py). Godkjenningen er lovpålagt i disse bransjene, og
//                    den som kjøper tjenestene, har plikt til å sjekke den.
//   DiBK             sentral godkjenning for ansvarsrett i byggesaker. DiBK ber om at dataene ikke lagres, så svaret
//                    mellomlagres bare en time.
// Ingen treff betyr bare at selskapet ikke står i disse registrene. De fleste bransjer har ingen godkjenningsordning.
import { hentJson, rensk, lenke } from './felles.js';

const FT = 'https://api.finanstilsynet.no/registry/v2';
const AT = 'https://data.arbeidstilsynet.no';
const dato = s => (s ? String(s).slice(0, 10) : null);
// Kildene, som de står i svaret (bare de registrene selskapet står i, eller alle når det ikke står i noen)
const KILDER = {
  ft: 'Finanstilsynets virksomhetsregister', ren: 'Arbeidstilsynets renholdsregister', bem: 'Arbeidstilsynets bemanningsforetaksregister',
  bil: 'Arbeidstilsynets bilpleieregister', sg: 'sentral godkjenning (Direktoratet for byggkvalitet)',
};
const unik = (liste, nokkel) => [...new Map(liste.map(x => [nokkel(x), x])).values()];

// Finanstilsynets virksomhetsregister: egne tillatelser, og agentrollene for andre foretak. null når foretaket ikke står der.
export async function finanstilsynet(o) {
  const s = await hentJson(`${FT}/legal-entities/search?query=${o}`, 21600, 'Finanstilsynet');
  const treff = (s?.legalEntities || []).find(e => e.organisationNumber === o);
  if (!treff) return null;
  const e = (await hentJson(`${FT}/legal-entities?ids=${treff.legalEntityId}`, 21600, 'Finanstilsynet'))?.legalEntities?.[0];
  if (!e) return null;
  const egen = l => l.licensedEntity?.legalEntityId === e.legalEntityId;
  return {
    tillatelser: unik((e.licences || []).filter(egen).map(l => {
      const tilsyn = l.supervisoryAuthority, land = tilsyn?.country?.iso3;
      return rensk({
        type: l.licenceType?.name?.norwegian, registrert: dato(l.registeredDate),
        tilsyn: land && land !== 'NOR' ? `${tilsyn.legalEntityName} (${tilsyn.country.name?.norwegian || land})` : null,
      });
    }), t => t.type),
    agent_for: unik((e.licences || []).filter(l => !egen(l)).map(l => ({ foretak: l.licensedEntity?.legalEntityName, type: l.licenceType?.name?.norwegian })),
      a => `${a.foretak} ${a.type}`),
  };
}

// Arbeidstilsynets registre for bemanningsforetak og bilpleie. Gjelder bare hovedenheter.
async function arbeidstilsynet(register, o) {
  const v = (await hentJson(`${AT}/${register}/api/virksomheter/${o}`, 21600, 'Arbeidstilsynet'))?.data;
  return v ? { status: v.registerstatusTekst || v.godkjenningsstatus, godkjent: v.godkjenningsstatus === 'Godkjent' } : null;
}

// Renholdsregisteret, fra D1. undefined når tabellen ikke finnes ennå (før den første nattlige oppdateringen).
async function renhold(env, o) {
  if (!env.MCP_DB) return undefined;
  const r = await env.MCP_DB.prepare('SELECT status FROM renhold WHERE orgnr = ?').bind(o).first().catch(() => undefined);
  if (r === undefined) return undefined;
  return r ? { status: r.status, godkjent: /^Godkjent/.test(r.status) } : null;
}

// Sentral godkjenning for ansvarsrett (DiBK)
async function sentralGodkjenning(o) {
  const g = (await hentJson(`https://sgregister.dibk.no/api/enterprises/${o}`, 3600, 'DiBK'))?.['dibk-sgdata'];
  if (!g) return null;
  return {
    godkjent: g.status?.approved === true, gyldig_til: g.status?.approval_period_to || null, godkjenningsbevis: g.status?.approval_certificate || null,
    omraader: (g.valid_approval_areas || []).map(a => `${a.function}: ${a.subject_area}${a.grade ? `, tiltaksklasse ${a.grade}` : ''}`),
  };
}

// Alle registrene for ett selskap. ferdig.selskap brukes for næringskodene, så kundekontrollen slipper å hente selskapet to ganger.
export async function godkjenninger(env, o, ferdig = {}) {
  const feilet = [];
  const trygt = (navn, p) => p.catch(() => { feilet.push(navn); return undefined; });
  const [ft, bem, bil, ren, sg] = await Promise.all([
    trygt('Finanstilsynet', finanstilsynet(o)),
    trygt('bemanningsforetaksregisteret', arbeidstilsynet('bemanningsforetaksregisteret2', o)),
    trygt('bilpleieregisteret', arbeidstilsynet('bilpleieregisteret', o)),
    trygt('renholdsregisteret', renhold(env, o)),
    trygt('sentral godkjenning (DiBK)', sentralGodkjenning(o)),
  ]);

  const rader = [], kilder = new Set();
  for (const t of ft?.tillatelser || []) rader.push(rensk({ register: 'Finanstilsynet', godkjenning: t.type, status: 'Har tillatelse', fra: t.registrert, tilsyn: t.tilsyn }));
  if (ft) kilder.add(KILDER.ft);
  if (ren) { rader.push({ register: 'Arbeidstilsynet', godkjenning: 'Renholdsvirksomhet', status: ren.status }); kilder.add(KILDER.ren); }
  if (bem) { rader.push({ register: 'Arbeidstilsynet', godkjenning: 'Bemanningsforetak', status: bem.status }); kilder.add(KILDER.bem); }
  if (bil) { rader.push({ register: 'Arbeidstilsynet', godkjenning: 'Bilpleie og bilverksted', status: bil.status }); kilder.add(KILDER.bil); }
  if (sg) { rader.push(rensk({ register: 'DiBK', godkjenning: 'Sentral godkjenning for ansvarsrett', status: sg.godkjent ? 'Godkjent' : 'Ikke godkjent', gyldig_til: sg.gyldig_til })); kilder.add(KILDER.sg); }

  // Fakta som er verdt å se nærmere på. Bare det registrene viser, ingen vurdering.
  if (ren === undefined && !feilet.includes('renholdsregisteret')) feilet.push('renholdsregisteret');
  const punkter = [];
  if (ren && !ren.godkjent) punkter.push(`Står som «${ren.status}» i renholdsregisteret.`);
  if (bem && !bem.godkjent) punkter.push(`Står som «${bem.status}» i bemanningsforetaksregisteret.`);
  if (bil && !bil.godkjent) punkter.push(`Står som «${bil.status}» i bilpleieregisteret.`);
  if (sg && !sg.godkjent) punkter.push('Står som ikke godkjent i registeret for sentral godkjenning.');
  const koder = [].concat(ferdig.selskap?.naering || []).map(n => String(n).split(' ')[0]);
  if (ren === null && koder.some(k => k.startsWith('81.2'))) {
    punkter.push('Har næringskode for rengjøring (81.2), men står ikke i renholdsregisteret. Renholdsvirksomheter må være godkjent av Arbeidstilsynet.');
    kilder.add(KILDER.ren);
  }
  if (bem === null && koder.some(k => k.startsWith('78.2'))) {
    punkter.push('Har næringskode for utleie av arbeidskraft (78.2), men står ikke i bemanningsforetaksregisteret. Bemanningsforetak må være registrert hos Arbeidstilsynet.');
    kilder.add(KILDER.bem);
  }

  return rensk({
    orgnr: o,
    godkjenninger: rader,
    omraader_sentral_godkjenning: sg?.omraader?.length ? sg.omraader : null,
    godkjenningsbevis: sg?.godkjenningsbevis,
    agent_for: ft?.agent_for?.length ? ft.agent_for : null,
    aa_se_naermere_paa: punkter,
    merknad: rader.length
      ? 'Status slik registrene viser den nå.'
      : 'Fant ikke selskapet i noen av registrene. De fleste bransjer har ingen godkjenningsordning, så det er vanlig.',
    sjekket: Object.values(KILDER).join(', '),
    ikke_sjekket: feilet,
    lenke: lenke(o),
    kilde: kilder.size ? [...kilder].join(', ') : Object.values(KILDER).join(', '),
  });
}
