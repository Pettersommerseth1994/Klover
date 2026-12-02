// Smilefjes fra Mattilsynet (smilefjesordningen, CC BY 4.0): resultatene fra tilsynene med serveringssteder siden 2016.
// Tilsynene står på underenheten (spisestedet), så et oppslag på et selskap henter underenhetene fra Enhetsregisteret
// og slår opp alle, i tillegg til selskapet selv. Tilsynene hentes hver natt til D1-tabellen smilefjes
// (scripts/bygg_smilefjes.py). Karakterene: 0 ingen brudd og 1 mindre brudd gir smil, 2 brudd gir strekmunn og
// 3 alvorlig brudd gir sur munn. Det samme gjelder hvert av de fire temaene.
import { hentJson, rensk, nice } from './felles.js';

const ER = 'https://data.brreg.no/enhetsregisteret/api';
const TEMA = ['Rutiner og ledelse', 'Lokaler og utstyr', 'Mathåndtering og tilberedning', 'Merking og sporbarhet'];
const FJES = k => (k == null ? null : k <= 1 ? 'Smil' : k === 2 ? 'Strekmunn' : 'Sur munn');
const KARAKTER = ['Ingen brudd', 'Mindre brudd', 'Brudd', 'Alvorlig brudd'];
const slug = t => String(t || 'spisested').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'spisested';
// Siden til spisestedet hos Mattilsynet. Bare ID-en betyr noe, men navn og sted gjør adressen lesbar.
const side = r => `https://smilefjes.mattilsynet.no/spisested/${slug(r.poststed)}/${slug(r.navn)}.${r.objekt}/`;

export async function smilefjes(env, o) {
  const u = await hentJson(`${ER}/underenheter?overordnetEnhet=${o}&size=10000`, 86400, 'Enhetsregisteret').catch(() => null);
  const orgnr = [o, ...(u?._embedded?.underenheter || []).map(x => x.organisasjonsnummer)];
  let rader, meta;
  try {
    [rader, meta] = await Promise.all([
      env.MCP_DB.prepare('SELECT * FROM smilefjes WHERE orgnr IN (SELECT value FROM json_each(?)) ORDER BY dato DESC').bind(JSON.stringify(orgnr)).all().then(r => r.results),
      env.MCP_DB.prepare("SELECT v FROM smilefjes_meta WHERE k = 'meta'").first().then(r => (r ? JSON.parse(r.v) : null)),
    ]);
  } catch {
    return { orgnr: o, merknad: 'Smilefjestilsynene er ikke tilgjengelige akkurat nå. Prøv igjen senere.' };
  }
  const kilde = `Mattilsynet (smilefjesordningen)${meta?.hentet ? `, hentet ${meta.hentet}` : ''}`;
  if (!rader.length) return { orgnr: o, antall_spisesteder: 0, merknad: 'Mattilsynet har ingen smilefjestilsyn for selskapet eller underenhetene. Smilefjes gjelder serveringssteder.', kilde };

  // Ett spisested per tilsynsobjekt, med det siste tilsynet først
  const steder = new Map();
  for (const r of rader) (steder.get(r.objekt) || steder.set(r.objekt, []).get(r.objekt)).push(r);
  const liste = [...steder.values()].map(t => {
    const s = t[0];
    return rensk({
      spisested: s.navn, adresse: [s.adresse, [s.postnr, s.poststed && nice(s.poststed)].filter(Boolean).join(' ')].filter(Boolean).join(', '),
      orgnr: s.orgnr, siste_tilsyn: s.dato, smilefjes: FJES(s.karakter), karakter: KARAKTER[s.karakter],
      oppfolgingstilsyn: s.oppfolging ? true : null,
      tema_med_brudd: TEMA.map((navn, i) => [navn, s[`k${i + 1}`]]).filter(([, k]) => k >= 2 && k <= 3).map(([navn, k]) => `${navn}: ${KARAKTER[k].toLowerCase()}`),
      tidligere: t.slice(1, 6).map(x => `${x.dato}: ${FJES(x.karakter)}`),
      antall_tilsyn: t.length,
      lenke: side(s),
    });
  }).sort((a, b) => (a.siste_tilsyn < b.siste_tilsyn ? 1 : -1));
  const telle = f => liste.filter(s => s.smilefjes === f).length;
  return rensk({
    orgnr: o,
    antall_spisesteder: liste.length,
    antall_tilsyn: rader.length,
    siste_tilsyn_per_sted: { smil: telle('Smil'), strekmunn: telle('Strekmunn'), sur_munn: telle('Sur munn') },
    spisesteder: liste.slice(0, 200),
    merknad: 'Smilefjeset gjelder det siste tilsynet ved hvert spisested. Smil betyr ingen eller små brudd på regelverket, strekmunn brudd og sur munn alvorlige brudd. Spisesteder som er lagt ned, kan fortsatt stå med gamle tilsyn.',
    kilde,
  });
}
