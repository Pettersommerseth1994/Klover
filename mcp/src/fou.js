// Forskningsmidler: prosjektene et selskap har fått penger til fra Forskningsrådet (der selskapet er prosjektansvarlig,
// NLOD 2.0) og fra EUs forskningsprogrammer Horisont 2020 og Horisont Europa (CORDIS, Europakommisjonen, fritt gjenbruk
// med kildeangivelse). Prosjektene hentes hver uke til D1-tabellen fou (scripts/bygg_fou.py). Forskningsrådet registrerer
// prosjektansvarlig på lavest mulig nivå, ofte en underenhet, så underenhetene til selskapet slås også opp.
import { hentJson, rensk } from './felles.js';

const ER = 'https://data.brreg.no/enhetsregisteret/api';
const PROGRAM = { h2020: 'Horisont 2020', horisont_europa: 'Horisont Europa' };
const sum = (rader, felt = 'belop') => Math.round(rader.reduce((a, r) => a + (r[felt] || 0), 0));

export async function forskningsmidler(env, o) {
  const u = await hentJson(`${ER}/underenheter?overordnetEnhet=${o}&size=10000`, 86400, 'Enhetsregisteret').catch(() => null);
  const orgnr = [o, ...(u?._embedded?.underenheter || []).map(x => x.organisasjonsnummer)];
  let rader, meta;
  try {
    [rader, meta] = await Promise.all([
      env.MCP_DB.prepare('SELECT * FROM fou WHERE orgnr IN (SELECT value FROM json_each(?)) ORDER BY fra DESC, prosjekt DESC').bind(JSON.stringify(orgnr)).all().then(r => r.results),
      env.MCP_DB.prepare("SELECT v FROM fou_meta WHERE k = 'meta'").first().then(r => (r ? JSON.parse(r.v) : null)),
    ]);
  } catch {
    return { orgnr: o, merknad: 'Forskningsprosjektene er ikke tilgjengelige akkurat nå. Prøv igjen senere.' };
  }
  const kilde = `Forskningsrådet (Prosjektbanken, åpne data) og CORDIS (Europakommisjonen)${meta?.hentet ? `, hentet ${meta.hentet}` : ''}`;
  if (!rader.length) return { orgnr: o, antall_prosjekter: 0, merknad: 'Fant ingen prosjekter fra Forskningsrådet eller EUs forskningsprogrammer for selskapet eller underenhetene.', kilde };

  const nfr = rader.filter(r => r.kilde === 'forskningsradet'), eu = rader.filter(r => r.kilde !== 'forskningsradet');
  return rensk({
    orgnr: o,
    antall_prosjekter: rader.length,
    forskningsradet: nfr.length ? {
      antall_prosjekter: nfr.length,
      sum_tildelt_kr: sum(nfr),
      pagaende: nfr.filter(r => r.status === 'Pågår').length,
      prosjekter: nfr.slice(0, 100).map(r => rensk({
        prosjekt: r.prosjekt, tittel: r.tittel, program: r.program, type: r.type, fra: r.fra, til: r.til, status: r.status, tildelt_kr: Math.round(r.belop || 0),
        prosjektansvarlig: r.mottaker, lenke: `https://prosjektbanken.forskningsradet.no/project/FORISS/${r.prosjekt}`,
      })),
    } : null,
    eu: eu.length ? {
      antall_prosjekter: eu.length,
      sum_eu_bidrag_euro: sum(eu),
      som_koordinator: eu.filter(r => r.rolle === 'Koordinator').length,
      prosjekter: eu.slice(0, 100).map(r => rensk({
        prosjekt: r.prosjekt, akronym: r.akronym, tittel: r.tittel, program: PROGRAM[r.kilde], ordning: r.program, rolle: r.rolle,
        fra: r.fra, til: r.til, status: r.status, eu_bidrag_euro: Math.round(r.belop || 0), lenke: `https://cordis.europa.eu/project/id/${r.prosjekt}`,
      })),
    } : null,
    merknad: 'Forskningsrådet: prosjekter der selskapet (eller en av underenhetene) er prosjektansvarlig, med tildelt beløp for hele prosjektperioden. Samarbeidspartnere er ikke offentlige, og SkatteFUNN er ikke med. EU: selskapets andel av EU-bidraget i Horisont 2020 og Horisont Europa, i euro.',
    kilde,
  });
}
