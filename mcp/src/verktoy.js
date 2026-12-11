// Verktøyene Claude kan bruke. Hvert verktøy svarer med kompakt JSON og oppgir kilden.
// Regel for hele Kløver: bare sikre tall fra registrene, ingen anslag.
import { McpServer } from '@modelcontextprotocol/server';
import { getMcpAuthContext } from 'agents/mcp/server';
import { env } from 'cloudflare:workers';
import { z } from 'zod';
import { Kildefeil, BRANSJER, FRA_DASHBOARD, kommunenummer, kommunenavn, nice, rensk } from './felles.js';
import { orgnr, sokSelskap, selskap, regnskap, roller, konsern, nyeOgAvviklinger, aarsregnskapPdf, revisjonsberetning } from './brreg.js';
import { aksjonaerer, eierskap, eierkart, registerMeta, kildeTekst } from './eierskap.js';
import { personsok, sted } from '../../proxy/eierdata.js';
import { hentTopp, normaliserTopp, LISTER, FYLKER } from '../../proxy/topplister.js';
import { segment, normaliser } from '../../proxy/segment.js';
import { hentHolding, normaliserHolding } from '../../proxy/holding.js';
import { innenfor } from '../../proxy/grenser.js';
import { offentligEierskap, kundekontroll, sanksjonssjekk, personerTilPep } from './kontroll.js';
import { pepSjekk } from './pep.js';
import { godkjenninger } from './godkjenninger.js';
import { lei } from './lei.js';
import { smilefjes } from './smilefjes.js';
import { forskningsmidler } from './fou.js';
import { bransjetall } from './ssb.js';
import { anbud } from './anbud.js';
import { offentligStotte } from './stotte.js';
import { kunder, storsteByraa } from './regnskapskunder.js';
import { verv, rolleendringer } from './verv.js';
import { overvaking, endringer, antallKunder, MAKS_LISTE } from './overvaking.js';
import { pakkeFor, hentKunde } from './betaling.js';
import { listeRapporter, antallRapporter, hentRapport, lagreRapport, LAGRES_AAR, MAKS_VURDERING, FRA } from './rapporter.js';

const INSTRUKSJONER = `Kløver gir data fra offentlige registre om norske selskaper og bransjer: Enhetsregisteret, Regnskapsregisteret og Støtteregisteret (Brønnøysundregistrene), Aksjonærregisteret (Skatteetaten), SSB, Doffin, TED og sanksjonslistene til EU (som også har FNs sanksjoner), Storbritannia og USA.
Verktøyene:
- sok_selskap, selskap, roller, konsern: grunndata, kontaktinfo, ledelse, styre, signatur, prokura og konsernstruktur. lei (gjennom flere_funksjoner): LEI-koden, morselskap og datterselskaper også i utlandet, og ISIN-koder, fra GLEIF
- regnskapsforer_kunder og storste_regnskapsforere: kundene til et regnskapsselskap eller revisjonsselskap, og hvem som har flest kunder. Kall dem regnskapsselskaper og revisorer, ikke byråer
- verv: alle verv en person har og nettverket rundt hen. rolleendringer: hvem som har kommet inn i og gått ut av roller
- overvaking og endringer: en liste over selskaper brukeren følger (med Pro også alle kundene til regnskapsselskaper og revisorer, automatisk), og hva som har skjedd med dem i en periode (endringer i registeret, nye årsregnskap, konkurs og avvikling, roller og offentlig støtte). Brukeren kan be deg sjekke endringene jevnlig, for eksempel hver mandag. Med Pro får brukeren også endringene på e-post når noe har endret seg: hver mandag, eller hver dag eller en annen ukedag brukeren velger under Overvåking i Kløver Dashboard (der kan den også slås av)
- regnskap: resultat, balanse og nøkkeltall for de siste årene. aarsregnskap_pdf: selve årsregnskapet som sider (noter, faktisk avsatt utbytte, eldre år). revisjonsberetning (gjennom flere_funksjoner): revisors konklusjon, forbehold og merknader
- eiere, eierskap, sok_person: aksjonærer, endelige eiere og alt en person eller et selskap eier. offentlig_eierskap: statlig og kommunalt eierskap
- topplister: rangere aksjeselskaper etter regnskapstall. holdingselskaper (gjennom flere_funksjoner): personlige holdingselskaper der én person eier minst halvparten, rangert etter holdingselskapets egne regnskapstall. bransjetall_ssb: offisiell bransjestatistikk fra SSB
- segmentering: finne alle virksomheter som oppfyller kriterier (bransje, næringskode, område, selskapsform, stiftelsesdato, ansatte, omsetning, driftsresultat og om de har registrert telefon, e-post, nettside eller postadresse), med antall treff
- nyetableringer_og_avviklinger: nye selskaper, konkurser, avviklinger og slettinger i en periode
- anbud: offentlige anskaffelser. offentlig_stotte: offentlig støtte et selskap har fått. forskningsmidler (gjennom flere_funksjoner): prosjekter fra Forskningsrådet og EUs forskningsprogrammer. smilefjes (gjennom flere_funksjoner): Mattilsynets smilefjestilsyn med spisestedene til et selskap
- sanksjonssjekk og kundekontroll: grunnlag for kundekontroll (KYC/AML). Med Pro har kundekontroll også PEP-sjekk, og pep_sjekk (Pro, gjennom flere_funksjoner) sjekker ett selskap eller én person mot norske PEP-stillinger. lagre_kundekontroll (Pro): lagrer kundekontrollen som rapport i fem år, med brukerens risikonivå og vurdering. kundekontrollrapporter (gjennom flere_funksjoner): rapportene som er lagret. godkjenninger (gjennom flere_funksjoner): tillatelser fra Finanstilsynet, godkjenning fra Arbeidstilsynet (renhold, bemanningsforetak, bilpleie) og sentral godkjenning fra DiBK
- flere_funksjoner: funksjoner som er lagt til etter at koblingen ble satt opp. Sjekk den når ingen av de andre verktøyene passer
Regler:
- Bruk bare tallene verktøyene gir. Ikke anslå, regn ut på egen hånd eller fyll inn tall som mangler. Si fra når noe ikke finnes.
- Spør brukeren om utbytte, les helst det faktisk avsatte utbyttet i aarsregnskap_pdf (disponering av årsresultatet). Det eneste anslaget Kløver gir, er anslått utbytte i regnskap. Når du nevner det, si alltid at det er et anslag og ta med forbeholdet som følger med. Ikke lag andre anslag selv. Gjør du en egen tolkning, si tydelig at det er en tolkning.
- Oppgi kilde og år når du svarer.
- Har du bare navnet på et selskap, finn organisasjonsnummeret med sok_selskap først.
- «Endelige eiere» er beregnet fra Aksjonærregisteret og er ikke det samme som Registeret over reelle rettighetshavere.
- Treff i sanksjonssjekken er navnetreff, ikke bekreftet identitet. Si alltid det, og ta med forbeholdet.
- Treff i PEP-sjekken må kontrolleres. Si hvor sterkt treffet er, og at listen bare dekker norske PEP-stillinger og ikke alle (dekker_ikke). Familiemedlemmer, kjente medarbeidere og utenlandske PEP-er må brukeren spørre kunden om.
- Kundekontroll er et datagrunnlag, ikke en vurdering. Den rapporteringspliktige har selv ansvaret etter hvitvaskingsloven.
- Lagre en kundekontrollrapport bare når brukeren ber om det. Risikonivået og vurderingen er brukerens: bruk brukerens egne ord, eller et utkast brukeren har lest og godkjent. Velg aldri risikonivå på egen hånd.
- Svarene kan inneholde personopplysninger (navn, fødselsår og bosted). Bruk dem bare til det brukeren spør om.`;

const LES = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
// Verktøyene som lagrer noe: overvåkingslisten (kundens egen liste) og kundekontrollrapportene. En ny rapport lagres
// hver gang, så lagre_kundekontroll er ikke idempotent.
const SKRIV = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const LAGRE = { ...SKRIV, idempotentHint: false };
// Et svar med _bilder får bildene lagt ved (sidene i et årsregnskap), så Claude kan lese dem
const svar = o => {
  if (!o?._bilder) return { content: [{ type: 'text', text: JSON.stringify(o) }] };
  const { _bilder, ...rest } = o;
  return { content: [{ type: 'text', text: JSON.stringify(rensk(rest)) }, ..._bilder.map(b => ({ type: 'image', data: b.data, mimeType: b.mimeType }))] };
};
const feil = melding => ({ content: [{ type: 'text', text: melding }], isError: true });

// Grenser per kunde per døgn (norsk tid), i tillegg til 120 kall i minuttet (KUNDE_GRENSE). De tunge verktøyene søker
// gjennom hele registre, og D1 tar betalt per lest rad, så de har en egen, lavere grense. Oppslag på personer har også
// en egen grense, så ingen kan hente ut store deler av Aksjonærregisteret og rollene på én konto (interesseavveiningen).
// Tellerne slettes etter sju dager.
const KALL_PER_DOGN = 5000, TUNGE_PER_DOGN = 300, PERSONER_PER_DOGN = 300;
const TUNGE = new Set(['segmentering', 'topplister', 'storste_regnskapsforere', 'regnskapsforer_kunder', 'rolleendringer', 'holdingselskaper']);
const PERSONER = new Set(['sok_person', 'eierskap', 'verv', 'holdingselskaper', 'pep_sjekk']);
const norskDato = (d = new Date()) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Oslo' });
// Tabellen med tellerne. Tabeller laget før persongrensen, får kolonnen «personer» her (feilen når den finnes, ignoreres).
let brukTabell = null;
const sikreBruk = () => (brukTabell ??= (async () => {
  await env.MCP_DB.prepare('CREATE TABLE IF NOT EXISTS bruk (kunde TEXT NOT NULL, dag TEXT NOT NULL, kall INTEGER NOT NULL, tunge INTEGER NOT NULL, personer INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (kunde, dag)) WITHOUT ROWID').run();
  await env.MCP_DB.prepare('ALTER TABLE bruk ADD COLUMN personer INTEGER NOT NULL DEFAULT 0').run().catch(() => {});
})().catch(e => { brukTabell = null; throw e; }));
async function dognGrense(kunde, tung, person) {
  if (!env.MCP_DB) return null;
  try {
    await sikreBruk();
    const r = await env.MCP_DB.prepare('INSERT INTO bruk (kunde, dag, kall, tunge, personer) VALUES (?, ?, 1, ?, ?) ON CONFLICT (kunde, dag) DO UPDATE SET kall = kall + 1, tunge = tunge + excluded.tunge, personer = personer + excluded.personer RETURNING kall, tunge, personer')
      .bind(kunde, norskDato(), tung ? 1 : 0, person ? 1 : 0).first();
    if (r.kall === 1) await env.MCP_DB.prepare('DELETE FROM bruk WHERE dag < ?').bind(norskDato(new Date(Date.now() - 7 * 86400000))).run();
    if (r.kall > KALL_PER_DOGN) return 'Du har nådd grensen på 5 000 oppslag i døgnet. Grensen gjelder abonnementet, i Claude og Kløver Dashboard til sammen, og nullstilles ved midnatt.';
    if (tung && r.tunge > TUNGE_PER_DOGN) return `Du har nådd grensen på ${TUNGE_PER_DOGN} søk i døgnet med segmentering, topplister og andre søk i hele registre. Grensen nullstilles ved midnatt. Oppslag på enkeltselskaper virker som før.`;
    if (person && r.personer > PERSONER_PER_DOGN) return `Du har nådd grensen på ${PERSONER_PER_DOGN} oppslag på personer i døgnet (søk etter personer, eierskap og verv). Grensen nullstilles ved midnatt. Oppslag på selskaper virker som før.`;
  } catch (e) {
    // En feil i telleren skal ikke stoppe kunden
    console.error('døgngrense', e?.message || e);
  }
  return null;
}

// Bruken i dag for en kunde, til kontosiden i dashboardet
export async function brukIDag(kunde) {
  const r = env.MCP_DB ? await sikreBruk().then(() => env.MCP_DB.prepare('SELECT kall, tunge, personer FROM bruk WHERE kunde = ? AND dag = ?').bind(kunde, norskDato()).first()).catch(() => null) : null;
  return { kall: r?.kall || 0, tunge: r?.tunge || 0, personer: r?.personer || 0, maks_kall: KALL_PER_DOGN, maks_tunge: TUNGE_PER_DOGN, maks_personer: PERSONER_PER_DOGN };
}

// Svarene fra segmenteringen og topplistene caches som på nettsiden, med det normaliserte søket som nøkkel
async function mellomlagret(sti, sekunder, fn) {
  const key = new Request(new URL(`/_mellomlager/${sti}`, env.MCP_RESOURCE || 'http://localhost/').href);
  const hit = await caches.default.match(key).catch(() => null);
  if (hit) return hit.json();
  const d = await fn();
  if (!d.feil) await caches.default.put(key, new Response(JSON.stringify(d), { headers: { 'Cache-Control': `max-age=${sekunder}` } })).catch(() => {});
  return d;
}

// Verktøyene som bare leser, så de også kan kalles gjennom flere_funksjoner. Verktøy som lagrer noe, må kalles direkte.
// ALLE har alle verktøyene, også de som lagrer noe, og brukes av Kløver Dashboard (dashboard.js).
const KATALOG = new Map(), SKRIVENDE = new Set(), ALLE = new Map();

// Kjører et verktøy for en kunde, med grensene per minutt og per døgn. Gir { data } eller { feil }.
// Brukes av MCP-en (kjor) og av dashboardet (dashboardFunksjon), så begge får de samme tallene og grensene.
// kunde er kontoen (dataene, som overvåkingslisten), person den som spør (grensene). De er like, unntatt for de andre
// brukerne i en Pro-konto (brukere.js), som har sine egne grenser.
async function utfor(navn, fn, args, kunde, person = kunde) {
  if (!(await innenfor(env.KUNDE_GRENSE, person))) return { feil: 'For mange oppslag på kort tid. Vent et minutt og prøv igjen.', status: 429 };
  const stopp = await dognGrense(person, TUNGE.has(navn), PERSONER.has(navn));
  if (stopp) return { feil: stopp, status: 429 };
  try {
    return { data: await fn(args, kunde, person) };
  } catch (e) {
    if (e instanceof Kildefeil) return { feil: e.message, status: 422 };
    console.error('verktøy', navn, e?.stack || e);
    return { feil: 'Noe gikk galt i Kløver. Prøv igjen om litt.', status: 500 };
  }
}

async function kjor(navn, fn, args) {
  const props = getMcpAuthContext()?.props, kunde = String(props?.kunde || 'ukjent');
  const r = await utfor(navn, fn, args, kunde, String(props?.bruker || kunde));
  return r.feil ? feil(r.feil) : svar(r.data);
}

// Kløver Dashboard: kjør et verktøy med navn og argumenter for en innlogget kunde (se dashboard.js)
export async function dashboardFunksjon(navn, args, kunde, person = kunde) {
  if (!ALLE.size) lagServer(); // fyller katalogen første gang
  const f = NYE[navn] || ALLE.get(navn) || BARE_DASHBOARD[navn];
  if (!f) return { feil: `Fant ingen funksjon som heter «${navn}».`, status: 404 };
  const p = z.object(f.input).safeParse(args ?? {});
  if (!p.success) return { feil: `Feil i argumentene til ${navn}: ${z.prettifyError(p.error)}`, status: 400 };
  return utfor(navn, f.fn, { ...p.data, [FRA_DASHBOARD]: true }, kunde, person);
}

function verktoy(server, navn, tittel, beskrivelse, input, fn, annotations = LES) {
  ALLE.set(navn, { tittel, beskrivelse, input, fn });
  if (annotations === LES) KATALOG.set(navn, { tittel, beskrivelse, input, fn });
  else SKRIVENDE.add(navn);
  server.registerTool(navn, { title: tittel, description: beskrivelse, inputSchema: z.object(input), annotations }, args => kjor(navn, fn, args));
}

// Kundekontrollrapportene (rapporter.js) i Claude: lagre_kundekontroll lagrer, kundekontrollrapporter leser. Lenkene går
// til rapporten i Kløver Dashboard, der den kan skrives ut og slettes.
const rapportLenke = id => `${env.DASHBOARD_URL || 'https://dashboard.kloverdata.no'}/#/rapporter/${id}`;
const RISIKO_TEKST = { lav: 'lav', middels: 'middels', hoy: 'høy' };
const rapportRad = r => ({ id: r.id, orgnr: r.orgnr, navn: r.navn, lagret: r.lagret, lagret_av: r.lagret_av, risiko: RISIKO_TEKST[r.risiko] || 'ikke vurdert', slettes: r.slettes.slice(0, 10), lenke: rapportLenke(r.id) });

const erPro = async kunde => !!kunde && kunde !== 'ukjent' && (await pakkeFor(kunde).catch(() => null)) === 'pro';

async function lagreKundekontroll(kunde, a, person = kunde) {
  if (!kunde || kunde === 'ukjent') throw new Kildefeil('Fant ikke kontoen. Koble til Kløver på nytt.');
  if ((await pakkeFor(kunde).catch(() => null)) !== 'pro') throw new Kildefeil('Å lagre kundekontrollen som rapport krever Pro.');
  // Rapporten viser hvem som lagret den: e-posten til den som er koblet til, også når kontoen har flere brukere
  const epost = (await hentKunde(person).catch(() => null))?.epost || null;
  const r = await lagreRapport(kunde, epost, { ...a, orgnr: orgnr(a.orgnr) }, 'claude', person);
  if (r.feil) throw new Kildefeil(r.feil);
  return rensk({
    lagret: true,
    rapport: rapportRad(r.rapport),
    merknad: `Rapporten er lagret og slettes automatisk ${r.rapport.slettes.slice(0, 10)}, ${LAGRES_AAR} år etter. Kundekontrollen i rapporten er hentet på nytt fra registrene nå, med risikonivået og vurderingen over. Den kan ikke endres, men brukeren kan lese den, skrive den ut som PDF og slette den i Kløver Dashboard (lenke).`,
  });
}

async function kundekontrollrapporter(kunde, a) {
  if (a.id) {
    const r = await hentRapport(kunde, a.id);
    if (!r) throw new Kildefeil('Fant ikke rapporten. Den kan være slettet, eller id-en er feil.');
    return rensk({
      ...rapportRad(r), lagret_fra: FRA[r.lagret_fra] || null, vurdering: r.vurdering || 'Ingen vurdering skrevet.',
      kontrollsum_sha256: r.sjekksum,
      kontrollsum_stemmer: r.sjekksum_stemmer ? 'Ja, innholdet er det samme som da rapporten ble lagret.' : 'Nei, kontrollsummen stemmer ikke med innholdet. Si fra til brukeren.',
      kundekontroll: r.kundekontroll,
      merknad: 'Kundekontrollen er slik registrene viste den da rapporten ble lagret, ikke slik den er nå. Bruk kundekontroll for dagens opplysninger.',
    });
  }
  const o = a.orgnr ? orgnr(a.orgnr) : null;
  const [l, n] = await Promise.all([listeRapporter(kunde, o, 50), o ? null : antallRapporter(kunde)]);
  const antall = o ? l.length : n;
  return rensk({
    antall,
    rapporter: l.map(rapportRad),
    merknad: !l.length ? `Ingen lagrede kundekontrollrapporter${o ? ' om selskapet' : ''}. Med Pro kan brukeren lagre en med lagre_kundekontroll.`
      : antall > l.length ? `Viser de ${l.length} nyeste. Bruk orgnr for å se rapportene om ett selskap.` : null,
  });
}

// Nye funksjoner etter lanseringen. Claude lagrer verktøylisten når koblingen legges til, og nye verktøy, nye
// argumenter og nye beskrivelser når ikke kundene før de oppdaterer listen. Nye funksjoner legges derfor inn her og
// kalles gjennom flere_funksjoner, som alltid finnes. Nye argumenter i et vanlig verktøy virker også der, siden
// flere_funksjoner alltid bruker de nyeste argumentene.
// Format: navn: { tittel, beskrivelse, input: { argument: zod-skjema }, fn: (args, kunde) => svar }
const ORGNR = z.string().describe('Organisasjonsnummer (ni siffer, mellomrom er greit)');
// Listene i holdingselskaper og kolonnene i tabellen holding (proxy/holding.js)
const HOLDING_LISTE = { egenkapital: 'eq', bankinnskudd_og_kontanter: 'bank', finansresultat: 'fin', aarsresultat: 'net', sum_eiendeler: 'ass' };
// Funksjoner bare for dashboardet, ikke verktøy i Claude: eierkartet er det samme som eierskap, som et tre for kartet
const BARE_DASHBOARD = {
  eierkart: { input: { orgnr: ORGNR }, fn: a => eierkart(env, orgnr(a.orgnr)) },
  // Antall kunder per selskap i søket etter selskaper å følge kundene til (Overvåking i dashboardet)
  antall_kunder: { input: { orgnr: z.array(ORGNR).min(1).max(50) }, fn: a => antallKunder(env, a.orgnr.map(orgnr)) },
};
const NYE = {
  pep_sjekk: {
    tittel: 'PEP-sjekk (Pro)',
    beskrivelse: 'Sjekker om personer er politisk eksponerte personer (PEP) i Norge, mot stillingene i forskriften om PEP-stillinger som gjelder fra 1. januar 2027: kongen, statsministeren og statsrådene, statssekretærene, stortingsrepresentantene, sentralstyrene i partiene på Stortinget, departementsrådene, lederne i etatene forskriften nevner og styrene i blant andre Norges Bank, Finanstilsynet og Statnett. Med organisasjonsnummer sjekkes alle med roller og endelige eiere med minst 5 %. Med navn sjekkes én person, gjerne med fødselsår. Gir treff som må kontrolleres, sier om personen er i stillingen nå, og hvilke PEP-stillinger listen ikke dekker. Kundekontroll har den samme sjekken. Krever Pro.',
    input: {
      orgnr: ORGNR.optional(),
      navn: z.string().min(3).optional().describe('Fullt navn på personen'),
      fodselsaar: z.number().int().min(1900).max(2030).optional().describe('Fødselsår, gjør sjekken sikrere'),
    },
    fn: async (a, kunde) => {
      if (!(await erPro(kunde))) throw new Kildefeil('PEP-sjekken er med i Pro. Brukeren kan bytte til Pro i Kløver Dashboard.');
      if (a.orgnr) {
        const o = orgnr(a.orgnr);
        const [s, ro, ei] = await Promise.all([selskap(o), roller(env, o).catch(() => null), aksjonaerer(env, o, 15).catch(() => null)]);
        if (s.funnet === false) return s;
        return { orgnr: o, navn: s.navn, ...(await pepSjekk(env, personerTilPep((ro?.grupper || []).flatMap(g => g.roller), ei))) };
      }
      if (!a.navn) throw new Kildefeil('Oppgi et organisasjonsnummer eller et navn.');
      return pepSjekk(env, [{ navn: a.navn, fodselsaar: a.fodselsaar, rolle: 'Søkt navn' }]);
    },
  },
  kundekontrollrapporter: {
    tittel: 'Lagrede kundekontrollrapporter',
    // Teksten bruker ikke LAGRES_AAR: rapporter.js og denne filen importerer hverandre, og NYE lages når filen lastes
    beskrivelse: 'Kundekontrollrapportene brukeren har lagret, med lagre_kundekontroll eller i Kløver Dashboard. Uten argumenter: de nyeste rapportene. Med orgnr: rapportene om ett selskap, for eksempel for å se om og når selskapet er kontrollert før, og hva vurderingen var. Med id: én rapport med risikonivået, vurderingen, når og av hvem den ble lagret, kontrollsummen og kundekontrollen slik registrene viste den da. Rapportene lagres i fem år og kan ikke endres. Å slette en rapport går bare i Kløver Dashboard.',
    input: {
      orgnr: ORGNR.optional(),
      id: z.string().regex(/^[a-f0-9]{16}$/).optional().describe('Rapportens id fra listen'),
    },
    fn: (a, kunde) => kundekontrollrapporter(kunde, a),
  },
  forskningsmidler: {
    tittel: 'Forskningsmidler fra Forskningsrådet og EU',
    beskrivelse: 'Forskningsprosjektene et selskap har fått penger til: fra Forskningsrådet (prosjekter der selskapet eller en underenhet er prosjektansvarlig, med tittel, program, år, status og tildelt beløp i kroner for hele perioden) og fra EUs forskningsprogrammer Horisont 2020 og Horisont Europa (rolle som koordinator eller deltaker, ordning, datoer, status og selskapets andel av EU-bidraget i euro). Med summer og lenker til Prosjektbanken og CORDIS. SkatteFUNN er ikke med, og samarbeidspartnere i Forskningsrådets prosjekter er ikke offentlige.',
    input: { orgnr: ORGNR },
    fn: a => forskningsmidler(env, orgnr(a.orgnr)),
  },
  smilefjes: {
    tittel: 'Smilefjes fra Mattilsynet',
    beskrivelse: 'Smilefjestilsynene fra Mattilsynet for alle spisestedene til et selskap (underenhetene i Enhetsregisteret), siden 2016: smilefjeset ved siste tilsyn (smil, strekmunn eller sur munn), datoen, hvilke temaer som hadde brudd, de forrige tilsynene og lenke til Mattilsynets side for spisestedet. Gjelder serveringssteder som restauranter, kafeer og gatekjøkken.',
    input: { orgnr: ORGNR },
    fn: a => smilefjes(env, orgnr(a.orgnr)),
  },
  lei: {
    tittel: 'LEI og konsern i utlandet',
    beskrivelse: 'LEI-koden til et selskap fra GLEIF (Global Legal Entity Identifier Foundation): om den er gyldig og når den må fornyes, morselskapet og det øverste morselskapet (også i utlandet, med land, eller grunnen til at det ikke er oppgitt), de direkte datterselskapene med land og sted, antall datterselskaper i alle ledd, og ISIN-kodene til verdipapirene selskapet har utstedt. Konsern viser bare norske selskaper, så bruk denne for utenlandske eiere og datterselskaper. Bare selskaper med LEI står hos GLEIF (typisk børsnoterte, banker, forsikring og selskaper som handler verdipapirer eller derivater).',
    input: { orgnr: ORGNR },
    fn: a => lei(orgnr(a.orgnr)),
  },
  godkjenninger: {
    tittel: 'Godkjenninger og tillatelser',
    beskrivelse: 'Godkjenninger og tillatelser et selskap har i offentlige registre: konsesjoner fra Finanstilsynet (bank, forsikring, verdipapirforetak, inkasso, eiendomsmegling, revisjonsselskap, regnskapsselskap og flere, og hvilke foretak selskapet er agent for), godkjenning fra Arbeidstilsynet for renhold, bemanningsforetak og bilpleie (også «Ikke godkjent» og søknader under behandling), og sentral godkjenning for ansvarsrett fra DiBK (godkjenningsområder og utløpsdato). Sier også fra når næringskoden tilsier renhold eller utleie av arbeidskraft uten at selskapet står i registeret. Ingen treff er vanlig, siden de fleste bransjer ikke har en godkjenningsordning. Kundekontrollen har det samme, og sjekker i tillegg revisoren og regnskapsføreren hos Finanstilsynet.',
    input: { orgnr: ORGNR },
    fn: async a => { const o = orgnr(a.orgnr); return godkjenninger(env, o, { selskap: await selskap(o).catch(() => null) }); },
  },
  revisjonsberetning: {
    tittel: 'Revisjonsberetning',
    beskrivelse: 'Revisors beretning fra kopien av årsregnskapet i Regnskapsregisteret: konklusjonen (med eller uten forbehold), vesentlig usikkerhet om fortsatt drift, presiseringer og merknader om brudd på lover og regler, som bokføring, skattetrekk og lån til aksjonærer. Finner sidene med beretningen og sender dem som bilder, så du kan lese dem selv. Uten år: det siste året med kopi. Selskaper som har valgt bort revisjon, har ingen beretning.',
    input: {
      orgnr: ORGNR,
      aar: z.number().int().min(1990).max(2030).optional().describe('Regnskapsåret. Standard: det siste året med kopi'),
    },
    fn: a => revisjonsberetning(orgnr(a.orgnr), a.aar),
  },
  holdingselskaper: {
    tittel: 'Personlige holdingselskaper',
    beskrivelse: 'Toppliste over personlige holdingselskaper: aksjeselskaper der én person eier minst halvparten, rangert etter holdingselskapets egne tall i regnskapet (egenkapital, bankinnskudd og kontanter, finansresultat, årsresultat eller sum eiendeler). Gir eieren (person_id, navn, fødselsår og eierandel) og tallene til holdingselskapet. Tallene sier ikke hva personen eier til sammen, og utbytte til eieren er ikke med, for det står ikke i registrene. Finansresultatet omfatter utbytte holdingselskapet har fått fra selskapene det eier.',
    input: {
      liste: z.enum(Object.keys(HOLDING_LISTE)).describe('Tallet listen rangeres etter: egenkapital, bankinnskudd_og_kontanter, finansresultat (finansinntekter minus finanskostnader), aarsresultat eller sum_eiendeler'),
      fylke: z.enum(FYLKER).optional(),
      eier_alt: z.boolean().optional().describe('Bare holdingselskaper personen eier alle aksjene i. Standard: minst halvparten'),
      antall: z.number().int().min(1).max(100).optional().describe('Standard 25'),
    },
    fn: async a => {
      const q = normaliserHolding(new URLSearchParams({ liste: HOLDING_LISTE[a.liste], ...(a.fylke ? { fylke: a.fylke } : {}), ...(a.eier_alt ? { andel: '100' } : {}), n: String(a.antall ?? 25) }));
      const d = await mellomlagret(`holding?${q}`, 3600, () => hentHolding(env, q));
      if (d.feil) throw new Kildefeil(d.feil);
      const ar = d.meta?.regnskapsår || 2025;
      return rensk({
        liste: a.liste, fylke: a.fylke || 'hele landet', regnskapsaar: ar, holdingselskaper_totalt: d.meta?.holdingselskaper,
        selskaper: d.rader.map((r, i) => ({
          plass: i + 1, orgnr: r[0], navn: nice(r[1]), kommune: r[2], fylke: r[3],
          eier: { person_id: r[9][0], navn: nice(r[9][1]), fodselsaar: r[9][2] || null, andel_prosent: Math.round(r[9][3] * 10) / 10 },
          egenkapital: r[4], bankinnskudd_og_kontanter: r[5], finansresultat: r[6], aarsresultat: r[7], sum_eiendeler: r[8],
        })),
        merknad: 'Tallene er holdingselskapets egne fra regnskapet, i kroner, og sier ikke hva personen eier til sammen. Med er aksjeselskaper med næringskode for holding eller egeninvestering, eller med «Holding» eller «Invest» i navnet, der én person eier minst halvparten av aksjene. Utbytte holdingselskapet har betalt til eieren, står ikke i registrene.',
        lenke: `https://kloverdata.no/#/topplister/holding?${new URLSearchParams({ liste: HOLDING_LISTE[a.liste], ...(a.fylke ? { fylke: a.fylke } : {}), ...(a.eier_alt ? { andel: '100' } : {}) })}`,
        kilde: `Regnskapsregisteret, Brønnøysundregistrene (årsregnskap ${ar}), og Aksjonærregisteret, Skatteetaten (eierskap per 31.12.${d.meta?.eierår || ar})`,
      });
    },
  },
};
// Det som er nytt eller endret, nyeste først, én setning per endring med dato. Vises i oversikten i flere_funksjoner.
const NYHETER = ['9. desember 2026: pep_sjekk (Pro) sjekker personer mot norske PEP-stillinger etter forskriften som gjelder fra 1. januar 2027. Med Pro har kundekontroll den samme sjekken av alle med roller og endelige eiere med minst 5 %.',
  '8. desember 2026: lagre_kundekontroll (Pro) lagrer kundekontrollen av et selskap som rapport i fem år, med brukerens risikonivå og vurdering. Det er et eget verktøy, siden det lagrer noe. kundekontrollrapporter gir rapportene som er lagret.',
  '2. desember 2026: forskningsmidler gir prosjektene et selskap har fått penger til fra Forskningsrådet og fra EUs forskningsprogrammer Horisont 2020 og Horisont Europa.',
  '2. desember 2026: smilefjes gir Mattilsynets smilefjestilsyn for alle spisestedene til et selskap.',
  '2. desember 2026: lei gir LEI-koden, morselskap og datterselskaper i utlandet og ISIN-koder fra GLEIF. Kundekontrollen har LEI-koden og sier fra når det øverste morselskapet er i utlandet.',
  '2. desember 2026: godkjenninger viser tillatelser fra Finanstilsynet, godkjenning fra Arbeidstilsynet (renhold, bemanningsforetak og bilpleie) og sentral godkjenning fra DiBK. Kundekontrollen har dem også, og sjekker om revisoren og regnskapsføreren står hos Finanstilsynet.',
  '2. desember 2026: holdingselskaper gir topplisten over personlige holdingselskaper, med eieren og holdingselskapets egne tall i regnskapet.',
  '2. desember 2026: revisjonsberetning leser revisors konklusjon, forbehold og merknader fra årsregnskapet.'];

const oversikt = () => rensk({
  nye_funksjoner: Object.entries(NYE).map(([navn, f]) => ({ navn, tittel: f.tittel, beskrivelse: f.beskrivelse, argumenter: z.toJSONSchema(z.object(f.input)) })),
  nyheter: NYHETER.length ? NYHETER : null,
  merknad: Object.keys(NYE).length ? null : 'Ingen nye funksjoner ennå. Alt Kløver kan, finnes som egne verktøy.',
  andre_verktoy: 'Alle de andre verktøyene unntatt overvaking og lagre_kundekontroll kan også kalles her, med verktøynavnet som funksjon og de samme argumentene. De to lagrer noe og må kalles direkte.',
});

export function lagServer() {
  // Ikonene vises der klienten støtter det (MCP-spesifikasjonen 2025-11-25 og senere)
  const ikoner = env.MCP_RESOURCE ? [
    { src: new URL('/ikon.png', env.MCP_RESOURCE).href, mimeType: 'image/png', sizes: ['192x192'] },
    { src: new URL('/ikon-512.png', env.MCP_RESOURCE).href, mimeType: 'image/png', sizes: ['512x512'] },
    { src: new URL('/ikon.svg', env.MCP_RESOURCE).href, mimeType: 'image/svg+xml', sizes: ['any'] },
  ] : undefined;
  const server = new McpServer({ name: 'Kløver', title: 'Kløver', version: '0.3.0', websiteUrl: 'https://kloverdata.no', icons: ikoner }, { instructions: INSTRUKSJONER });

  verktoy(server, 'sok_selskap', 'Søk etter selskaper',
    'Søk i Enhetsregisteret etter navn eller organisasjonsnummer, og filtrer på kommune, næringskode, organisasjonsform, antall ansatte, stiftelsesdato og status. Gir organisasjonsnummeret som de andre verktøyene trenger. For å rangere selskaper etter omsetning, resultat eller vekst: bruk topplister.',
    {
      navn: z.string().min(2).optional().describe('Hele eller deler av navnet, eller et organisasjonsnummer'),
      kommune: z.string().optional().describe('Kommunenavn eller kommunenummer, for eksempel «Bærum» eller «3201»'),
      naeringskode: z.string().regex(/^\d{2}(\.\d{1,3})?$/).optional().describe('Næringskode eller starten på den, for eksempel «62» (IT) eller «56.101»'),
      organisasjonsform: z.string().regex(/^[A-Za-zÆØÅæøå]{2,5}$/).optional().describe('For eksempel AS, ASA, ENK, NUF, ANS, DA, SA eller STI'),
      min_ansatte: z.number().int().min(0).optional(),
      maks_ansatte: z.number().int().min(0).optional(),
      stiftet_fra: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('Dato, ÅÅÅÅ-MM-DD'),
      stiftet_til: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('Dato, ÅÅÅÅ-MM-DD'),
      konkurs: z.boolean().optional(),
      under_avvikling: z.boolean().optional(),
      mva_registrert: z.boolean().optional(),
      sortering: z.enum(['relevans', 'flest_ansatte', 'nyeste', 'eldste', 'navn']).optional(),
      antall: z.number().int().min(1).max(100).optional().describe('Treff per side, standard 20'),
      side: z.number().int().min(0).optional().describe('Sidenummer, første side er 0'),
    },
    a => sokSelskap(a));

  verktoy(server, 'selskap', 'Selskapsinformasjon',
    'Grunndata om et selskap fra Enhetsregisteret: navn, organisasjonsform, status (aktiv, konkurs, avvikling), adresse, kontaktinformasjon (e-post, telefon, nettside når selskapet har registrert det), næring, sektor, ansatte (med antall ansatte måned for måned fra september 2025), aksjekapital, MVA, stiftelsesdato, formål og tidligere navn.',
    { orgnr: ORGNR },
    a => selskap(orgnr(a.orgnr)));

  verktoy(server, 'regnskap', 'Regnskap',
    'Resultat, balanse og nøkkeltall for de siste årene (som regel tre) fra Regnskapsregisteret. Beløp i hele kroner (eller valutaen selskapet rapporterer i). Velg konsern for konsernregnskapet når det finnes. Selskapsregnskapet har også anslått utbytte per år: det er et anslag, ikke et registertall, og forbeholdet må alltid følge med når det brukes.',
    { orgnr: ORGNR, type: z.enum(['selskap', 'konsern']).optional().describe('Standard: selskap') },
    a => regnskap(env, orgnr(a.orgnr), a.type || 'selskap'));

  verktoy(server, 'roller', 'Roller',
    'Nåværende roller i et selskap: daglig leder, styreleder, styremedlemmer, varamedlemmer, revisor, regnskapsfører og andre. Personer har navn og fødselsår, verv_id (bruk den med verv for alle vervene personen har) og person_id når de finnes i Aksjonærregisteret (bruk den med eierskap). Har også signatur og prokura: den registrerte regelen, hvem som kan signere alene og hvilke kombinasjoner som kan signere sammen.',
    { orgnr: ORGNR },
    a => roller(env, orgnr(a.orgnr)));

  verktoy(server, 'konsern', 'Konsernstruktur',
    'Konsernet et selskap er en del av, slik Enhetsregisteret har registrert det: morselskapet på toppen og alle datterselskaper med nivå og eierandel.',
    { orgnr: ORGNR },
    a => konsern(orgnr(a.orgnr)));

  verktoy(server, 'eiere', 'Aksjonærer og endelige eiere',
    'Aksjonærene i et aksjeselskap fra Aksjonærregisteret (antall aksjer og andel, også året før), og de endelige eierne regnet ut ved å følge eierkjeden oppover gjennom holdingselskaper.',
    { orgnr: ORGNR, antall: z.number().int().min(1).max(300).optional().describe('Antall aksjonærer som vises, standard 25') },
    a => aksjonaerer(env, orgnr(a.orgnr), a.antall ?? 25));

  verktoy(server, 'eierskap', 'Eierskap',
    'Alt en person eller et selskap eier i aksjeselskaper, direkte og gjennom andre selskaper, med reell andel (andelene ganget gjennom alle ledd). Bruk person_id fra sok_person, eiere eller roller, eller et organisasjonsnummer.',
    { id: z.string().regex(/^(\d{9}|[pf][0-9a-f]{12}|\d{3}\s?\d{3}\s?\d{3})$/).describe('person_id (for eksempel «p3fa81c09d2e4») eller organisasjonsnummer') },
    a => eierskap(env, a.id.replace(/\s/g, '')));

  verktoy(server, 'sok_person', 'Søk etter person',
    'Søk etter en person i Aksjonærregisteret på navn. Gir person_id, fødselsår, bosted og hvor mange selskaper personen eier aksjer i. Personer skilles på navn, fødselsår og sted, så samme person kan dukke opp flere ganger hvis vedkommende har flyttet.',
    { navn: z.string().min(3).describe('Fornavn og etternavn, gjerne hele navnet'), antall: z.number().int().min(1).max(40).optional().describe('Standard 10') },
    async a => {
      const meta = await registerMeta(env);
      const r = await personsok(env, a.navn, a.antall ?? 10);
      return rensk({
        treff: r.map(x => ({ person_id: x[0], navn: nice(x[1]), fodselsaar: x[2], sted: nice(sted(x[3])), antall_selskaper: x[4] })),
        merknad: r.length ? null : 'Ingen treff. Søket trenger minst tre bokstaver i ett av ordene, og finner bare personer som eier aksjer.',
        kilde: kildeTekst(meta),
      });
    });

  verktoy(server, 'topplister', 'Topplister og segmentering',
    'Ranger aksjeselskaper etter regnskapstall: omsetning, resultat, lønnsomhet, egenkapital, vekst eller ansatte, og filtrer på år, fylke, kommune, bransje, næringskode, antall ansatte og minste omsetning. For å finne alle virksomheter som oppfyller kriterier, også andre selskapsformer og med kontaktinformasjon, bruk segmentering.',
    {
      liste: z.enum(Object.keys(LISTER)).describe('lonnsom: høyest driftsmargin (selskaper med ansatte). tjente: høyest årsresultat. tapte: størst underskudd. ek: størst egenkapital. oms: størst omsetning. vekst: størst vekst i omsetning. solid: høyest egenkapitalandel (med ansatte). ansatte: flest ansatte. drift_per_ansatt, resultat_per_ansatt og oms_per_ansatt: per ansatt.'),
      aar: z.number().int().min(2023).max(2025).optional().describe('Regnskapsår, standard 2025'),
      fylke: z.enum(FYLKER).optional(),
      kommune: z.string().optional().describe('Kommunenavn eller kommunenummer'),
      bransje: z.enum(Object.keys(BRANSJER)).optional().describe(Object.entries(BRANSJER).map(([k, v]) => `${k}: ${v}`).join('. ')),
      naeringskode: z.string().regex(/^\d{2}(\.\d{1,3})?$/).optional().describe('Næringskode eller starten på den, for eksempel «62» eller «56.101»'),
      form: z.enum(['AS', 'ASA', 'alle']).optional().describe('Standard: både AS og ASA'),
      min_ansatte: z.number().int().min(0).optional(),
      maks_ansatte: z.number().int().min(0).optional(),
      min_omsetning: z.number().int().min(0).optional().describe('Kroner'),
      antall: z.number().int().min(1).max(100).optional().describe('Standard 25'),
    },
    async a => {
      const q = new URLSearchParams({ liste: a.liste, ar: a.aar ?? 2025, n: a.antall ?? 25 });
      if (a.fylke) q.set('fylke', a.fylke);
      if (a.kommune) q.set('kommune', await kommunenummer(a.kommune));
      if (a.bransje) q.set('bransje', a.bransje);
      if (a.naeringskode) {
        const { results } = await env.DB.prepare('SELECT kode FROM naering WHERE kode LIKE ? ORDER BY kode LIMIT 11').bind(`${a.naeringskode}%`).all();
        if (!results.length) throw new Kildefeil(`Fant ingen næringskoder som begynner med ${a.naeringskode}.`);
        if (results.length > 10) throw new Kildefeil(`For mange næringskoder begynner med ${a.naeringskode}. Bruk bransje, eller en lengre kode.`);
        q.set('nace', results.map(r => r.kode).join(','));
      }
      if (a.form) q.set('form', a.form === 'alle' ? 'alle' : a.form);
      if (a.min_ansatte) q.set('minans', a.min_ansatte);
      if (a.min_omsetning) q.set('min', a.min_omsetning);
      const nq = normaliserTopp(q);
      const d = await mellomlagret(`topp?${nq}`, 21600, () => hentTopp(nq, env));
      if (d.feil) throw new Kildefeil(d.feil);
      let rader = d.rader;
      if (a.maks_ansatte != null) rader = rader.filter(r => r.ans <= a.maks_ansatte);
      return rensk({
        liste: a.liste, aar: d.ar, treff_totalt: d.over ? 'over 10 000' : d.total,
        merknad: a.maks_ansatte != null ? 'maks_ansatte er brukt på listen etter rangeringen, så den kan bli kortere enn antall.' : null,
        selskaper: rader.map((r, i) => ({
          plass: i + 1, orgnr: r.org, navn: nice(r.navn), kommune: r.kommune, bransje: r.bransje, form: r.form, ansatte: r.ans,
          omsetning: r.rev, driftsresultat: r.op, aarsresultat: r.net, egenkapital: r.eq, sum_eiendeler: r.ass,
          verdi: ['lonnsom', 'solid', 'vekst'].includes(a.liste) ? `${Math.round(r.v * 10) / 10} %` : null,
        })),
        lenke: 'https://kloverdata.no/#/topplister',
        kilde: 'Regnskapsregisteret, Brønnøysundregistrene (årsregnskap for aksjeselskaper)',
      });
    });

  verktoy(server, 'segmentering', 'Segmentering av alle virksomheter',
    'Finn virksomheter som oppfyller kriterier blant alle hovedenhetene i Enhetsregisteret, også enkeltpersonforetak, foreninger og andre selskapsformer: bransje, næringskode, fylke, kommune, selskapsform, stiftelsesdato, antall ansatte, omsetning og driftsresultat fra siste årsregnskap, og om virksomheten har registrert telefon, e-post, nettside eller postadresse. Gir antall treff og én side med virksomheter. Listen viser om kontaktopplysningene finnes; selve opplysningene for en virksomhet står i verktøyet selskap. Flere verdier i samme filter betyr «eller».',
    {
      bransje: z.array(z.enum(Object.keys(BRANSJER))).optional().describe(Object.entries(BRANSJER).map(([k, v]) => `${k}: ${v}`).join('. ')),
      naeringskode: z.array(z.string().regex(/^\d{2}(\.\d{1,3})?$/)).max(20).optional().describe('Næringskoder eller starten på dem, for eksempel ["56.101"] for restauranter eller ["62"] for IT-tjenester'),
      fylke: z.array(z.enum(FYLKER)).optional(),
      kommune: z.array(z.string()).max(50).optional().describe('Kommunenavn eller kommunenummer'),
      form: z.array(z.string().regex(/^[A-ZÆØÅ]{2,5}$/)).max(20).optional().describe('Organisasjonsform, for eksempel AS, ASA, ENK, NUF, DA, ANS, SA, FLI, STI, BA, KS eller IKS. Standard: alle'),
      stiftet_fra: z.string().regex(/^\d{4}(-\d{2}(-\d{2})?)?$/).optional().describe('Stiftet denne datoen eller senere: år, år-måned eller dato (2020, 2020-06 eller 2020-06-15)'),
      stiftet_til: z.string().regex(/^\d{4}(-\d{2}(-\d{2})?)?$/).optional().describe('Stiftet denne datoen eller tidligere. Et år eller en måned tar med hele perioden'),
      min_ansatte: z.number().int().min(0).optional(),
      maks_ansatte: z.number().int().min(0).optional().describe('Virksomheter uten registrerte ansatte regnes som 0'),
      min_omsetning: z.number().int().optional().describe('Driftsinntekter i kroner, siste årsregnskap'),
      maks_omsetning: z.number().int().optional(),
      min_driftsresultat: z.number().int().optional().describe('Kroner, kan være negativt'),
      maks_driftsresultat: z.number().int().optional(),
      bare_med_regnskap: z.boolean().optional().describe('Bare virksomheter med årsregnskap i Regnskapsregisteret'),
      har_telefon: z.boolean().optional(),
      har_epost: z.boolean().optional(),
      har_nettside: z.boolean().optional(),
      har_postadresse: z.boolean().optional(),
      status: z.enum(['aktive', 'alle', 'konkurs_eller_avvikling']).optional().describe('Standard: aktive (ikke konkurs, tvangsavvikling eller avvikling)'),
      sorter: z.enum(['omsetning', 'driftsresultat', 'ansatte', 'nyeste', 'navn']).optional().describe('Standard: omsetning. nyeste: sist stiftet først'),
      antall: z.number().int().min(1).max(50).optional().describe('Virksomheter per side, standard 25'),
      side: z.number().int().min(0).max(39).optional().describe('Side, fra 0. Bare de 40 første sidene kan hentes, så avgrens søket ved mange treff'),
    },
    async a => {
      const q = new URLSearchParams();
      const settListe = (k, v) => { if (v?.length) q.set(k, v.join(',')); };
      settListe('bransje', a.bransje);
      settListe('nace', a.naeringskode);
      settListe('fylke', a.fylke);
      if (a.kommune?.length) settListe('kommune', await Promise.all(a.kommune.map(kommunenummer)));
      settListe('form', a.form);
      if (a.stiftet_fra) q.set('stiftet_min', a.stiftet_fra);
      if (a.stiftet_til) q.set('stiftet_max', a.stiftet_til);
      for (const [k, v] of [['ans_min', a.min_ansatte], ['ans_max', a.maks_ansatte], ['rev_min', a.min_omsetning], ['rev_max', a.maks_omsetning], ['op_min', a.min_driftsresultat], ['op_max', a.maks_driftsresultat]])
        if (v != null) q.set(k, v);
      for (const [k, v] of [['regnskap', a.bare_med_regnskap], ['tlf', a.har_telefon], ['epost', a.har_epost], ['web', a.har_nettside], ['post', a.har_postadresse]])
        if (v) q.set(k, '1');
      q.set('aktiv', a.status === 'alle' ? '0' : a.status === 'konkurs_eller_avvikling' ? 'inaktiv' : '1');
      q.set('sort', { omsetning: 'rev', driftsresultat: 'op', ansatte: 'ans', nyeste: 'nyeste', navn: 'navn' }[a.sorter || 'omsetning']);
      q.set('n', a.antall ?? 25);
      q.set('side', a.side ?? 0);
      const nq = normaliser(q);
      const [d, knavn] = await Promise.all([mellomlagret(`segment?${nq}`, 600, () => segment(nq, env)), kommunenavn()]);
      if (d.feil) throw new Kildefeil(d.feil);
      const sider = Math.ceil(d.total / d.n);
      const STATUS = { K: 'Konkurs', T: 'Tvangsavvikling', A: 'Avvikling' };
      return rensk({
        treff_totalt: d.over ? 'over 10 000' : d.total,
        side: d.side, sider: Math.min(sider, d.maks_sider),
        merknad: d.over ? `Over 10 000 treff. Bare de ${d.maks_sider} første sidene kan hentes, så avgrens søket for å se resten.`
          : sider > d.maks_sider ? `Treffene fordeler seg på ${sider} sider, men bare de ${d.maks_sider} første kan hentes. Avgrens søket for å se resten.` : null,
        virksomheter: d.rader.map((r, i) => ({
          plass: d.side * d.n + i + 1, orgnr: r.orgnr, navn: nice(r.navn), form: r.form,
          kommune: knavn.get(r.knr) || r.knr, fylke: r.fylke, bransje: BRANSJER[r.seksjon], naeringskode: r.nace, ansatte: r.ans, stiftet: r.stiftet,
          status: STATUS[r.status] || null,
          siste_regnskap: r.ar ? { aar: r.ar, omsetning: r.rev, driftsresultat: r.op } : null,
          har_registrert: [r.tlf && 'telefon', r.epost && 'e-post', r.web && 'nettside', r.post && 'postadresse'].filter(Boolean),
        })),
        lenke: 'https://kloverdata.no/#/segmenter',
        kilde: `Enhetsregisteret og Regnskapsregisteret, Brønnøysundregistrene${d.meta?.hentet ? `. Oppdatert ${d.meta.hentet}` : ''}`,
      });
    });

  verktoy(server, 'offentlig_eierskap', 'Statlig og kommunalt eierskap',
    'Om et selskap er eid av staten eller kommuner: sektorkoden i Enhetsregisteret, og statens og kommunenes andel regnet ut gjennom eierkjeden i Aksjonærregisteret, med hvilke departementer, statlige fond, kommuner og offentlige selskaper som eier.',
    { orgnr: ORGNR },
    a => offentligEierskap(env, orgnr(a.orgnr)));

  verktoy(server, 'kundekontroll', 'Kundekontroll (KYC/AML)',
    'Samler grunnlaget for kundekontroll av et selskap i ett svar: grunndata og status, ledelse og styre, revisor og regnskapsfører, aksjonærer over 5 %, endelige eiere over 25 % og mellom 5 og 25 %, konsern, offentlig eierskap, siste regnskap, smilefjes fra Mattilsynet for selskaper med spisesteder, sanksjonssjekk, PEP-sjekk mot norske PEP-stillinger (Pro) og fakta som ofte ses nærmere på. Er et datagrunnlag fra registrene, ikke en vurdering.',
    { orgnr: ORGNR },
    async (a, kunde) => kundekontroll(env, orgnr(a.orgnr), { pro: await erPro(kunde) }));

  verktoy(server, 'lagre_kundekontroll', 'Lagre kundekontrollen som rapport (Pro)',
    `Lagrer kundekontrollen av et selskap som en kundekontrollrapport på brukerens konto i Kløver, med risikonivået og vurderingen brukeren har valgt. Kløver henter kundekontrollen på nytt fra registrene når rapporten lagres. Rapporten kan ikke endres, får en kontrollsum, lagres i ${LAGRES_AAR} år og slettes automatisk etterpå. Brukeren finner den i Kløver Dashboard under Rapporter, der den kan skrives ut som PDF og slettes. Bare med Pro. Lagre bare når brukeren ber om det. Risikonivået og vurderingen er brukerens: bruk brukerens egne ord, eller et utkast brukeren har lest og godkjent, og velg aldri risikonivå på egen hånd. Kundekontrollen er et datagrunnlag; ansvaret etter hvitvaskingsloven ligger hos brukeren.`,
    {
      orgnr: ORGNR,
      risiko: z.enum(['lav', 'middels', 'hoy']).optional().describe('Risikonivået brukeren har valgt: lav, middels eller hoy (høy). Utelat når brukeren ikke har valgt'),
      vurdering: z.string().max(MAKS_VURDERING).optional().describe(`Brukerens vurdering med brukerens ord: hva som er sjekket, hvorfor risikonivået ble valgt og hva som må følges opp. Høyst ${MAKS_VURDERING} tegn`),
    },
    (a, kunde, person) => lagreKundekontroll(kunde, a, person),
    LAGRE);

  verktoy(server, 'bransjetall_ssb', 'Bransjetall fra SSB',
    'Offisiell statistikk for en hel bransje fra SSB: antall foretak, sysselsatte og omsetning for siste år (foreløpig), og de tre siste årene med fulle hovedtall (omsetning, produksjonsverdi, brutto driftsresultat, lønnskostnader og investeringer). Kan også gi tall for ett fylke. Bruk næringskoden fra selskap eller sok_selskap for å sammenligne et selskap med bransjen.',
    {
      naeringskode: z.string().describe('Næringskode slik Enhetsregisteret oppgir den (SN2025), for eksempel «62», «62.100» eller «56.101», eller bokstaven for et næringshovedområde'),
      sn2007_kode: z.string().optional().describe('Kode i den eldre standarden SN2007, for mer detaljerte hovedtall, for eksempel «62.010»'),
      fylke: z.string().optional().describe('Fylkesnavn, for eksempel «Vestland»'),
    },
    a => bransjetall(a));

  verktoy(server, 'anbud', 'Offentlige anbud',
    'Offentlige anskaffelser: kontrakter et selskap har vunnet, konkurranser et offentlig organ har kunngjort som innkjøper, eller konkurranser på et søkeord, en CPV-kode eller med frist fram i tid. Med Pro søkes det i Doffin, som har alle norske kunngjøringer fra 2017, også under EØS-terskelverdiene. Uten Pro søkes det i TED (EUs kunngjøringsbase), som bare har dem over terskelverdiene. Nyeste først, og åpne konkurranser med nærmeste frist først.',
    {
      orgnr: z.string().optional().describe('Organisasjonsnummer til leverandøren (vinner) eller innkjøperen'),
      rolle: z.enum(['vunnet', 'innkjoper']).optional().describe('vunnet: kontrakter selskapet har vunnet (standard). innkjoper: konkurranser organet har kunngjort.'),
      sok: z.string().optional().describe('Søkeord i kunngjøringene, for eksempel «renhold» eller «drone»'),
      cpv: z.string().regex(/^\d{8}$/).optional().describe('CPV-kode med åtte siffer, for eksempel «72000000» for IT-tjenester'),
      type: z.enum(['alle', 'aapne', 'tildelinger']).optional().describe('aapne: konkurranser med frist fram i tid, nærmeste frist først. tildelinger: inngåtte kontrakter. Standard: alle. Med Pro kan aapne brukes alene, uten søkeord'),
      fra_dato: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('Bare kunngjøringer publisert fra denne datoen, ÅÅÅÅ-MM-DD'),
      antall: z.number().int().min(1).max(50).optional().describe('Standard 10'),
    },
    async (a, kunde) => anbud(a, { pro: await erPro(kunde) }));

  verktoy(server, 'sanksjonssjekk', 'Sanksjonssjekk',
    'Sjekker navn mot sanksjonslistene til EU (som også har FNs sanksjoner), Storbritannia og USA (OFAC). Med organisasjonsnummer sjekkes selskapet, alle med roller og endelige eiere med minst 5 %. Med navn sjekkes ett navn, gjerne med fødselsår. Gir navnetreff som må kontrolleres, ikke bekreftet identitet.',
    {
      orgnr: z.string().optional().describe('Organisasjonsnummer: sjekk selskapet, rollene og eierne'),
      navn: z.string().min(2).optional().describe('Ett navn å sjekke (person eller selskap)'),
      fodselsaar: z.number().int().min(1900).max(2030).optional().describe('Fødselsår, gjør sjekken av personer sikrere'),
      type: z.enum(['person', 'selskap']).optional(),
    },
    a => {
      if (!a.orgnr && !a.navn) throw new Kildefeil('Oppgi et organisasjonsnummer eller et navn.');
      return sanksjonssjekk(env, { ...a, orgnr: a.orgnr ? orgnr(a.orgnr) : null });
    });

  verktoy(server, 'nyetableringer_og_avviklinger', 'Nyetableringer og avviklinger',
    'Nye selskaper, konkurser, frivillige avviklinger, tvangsavviklinger eller slettede enheter i en periode, fra Enhetsregisteret. Kan filtreres på kommune, næringskode og organisasjonsform (ikke for slettede). Gir antall og listen med dato.',
    {
      type: z.enum(['nye', 'konkurser', 'avvikling', 'tvangsavvikling', 'slettet']),
      fra_dato: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('ÅÅÅÅ-MM-DD. Standard: 30 dager før til-datoen'),
      til_dato: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('ÅÅÅÅ-MM-DD. Standard: i dag'),
      kommune: z.string().optional().describe('Kommunenavn eller kommunenummer'),
      naeringskode: z.string().regex(/^\d{2}(\.\d{1,3})?$/).optional(),
      organisasjonsform: z.string().regex(/^[A-Za-zÆØÅæøå]{2,5}$/).optional().describe('For eksempel AS'),
      antall: z.number().int().min(1).max(100).optional().describe('Standard 25'),
      side: z.number().int().min(0).optional(),
    },
    a => nyeOgAvviklinger(a));

  verktoy(server, 'aarsregnskap_pdf', 'Årsregnskap som PDF',
    'Leser kopien av det innsendte årsregnskapet fra Regnskapsregisteret, ofte 10 til 15 år tilbake. Uten år: hvilke år som finnes. Med år: sidene i dokumentet som bilder (standard side 1 til 6), med resultatregnskap, disponering av årsresultatet (der faktisk avsatt utbytte står), balanse, noter, årsberetning og revisjonsberetning. Brukes når regnskap ikke har svaret, for eksempel for utbytte, noter eller eldre år.',
    {
      orgnr: ORGNR,
      aar: z.number().int().min(1990).max(2030).optional().describe('Regnskapsåret'),
      sider: z.string().regex(/^[\d\s,-]+$/).optional().describe('Sidene som skal vises, for eksempel «1-6» (standard) eller «7-12». Høyst 8 om gangen.'),
    },
    a => aarsregnskapPdf(orgnr(a.orgnr), a.aar, a.sider));

  verktoy(server, 'offentlig_stotte', 'Offentlig støtte',
    'Offentlig støtte fra Støtteregisteret: tildelinger et selskap har fått (beløp, dato, støttegiver, formål og støtteinstrument), eller tildelinger et offentlig organ har gitt. Gir også sum per år og de største giverne eller mottakerne.',
    { orgnr: ORGNR, rolle: z.enum(['mottaker', 'giver']).optional().describe('mottaker: støtte selskapet har fått (standard). giver: støtte organet har gitt.') },
    a => offentligStotte(env, orgnr(a.orgnr), a.rolle || 'mottaker'));

  const KUNDEFILTER = {
    kommune: z.string().optional().describe('Bare kunder i denne kommunen (navn eller kommunenummer)'),
    naeringskode: z.string().regex(/^\d{2}(\.\d{1,3})?$/).optional().describe('Bare kunder med næringskode som starter slik, for eksempel «62» eller «56.101»'),
    organisasjonsform: z.string().regex(/^[A-Za-zÆØÅæøå]{2,5}$/).optional().describe('Bare kunder med denne organisasjonsformen, for eksempel AS eller ENK'),
  };
  verktoy(server, 'regnskapsforer_kunder', 'Kundene til en regnskapsfører eller revisor',
    'Alle virksomhetene som har registrert et regnskapsselskap som regnskapsfører, eller et revisjonsselskap som revisor, i Enhetsregisteret. Gir antall kunder, nye kunder siste 12 måneder, fordeling på organisasjonsform, bransje og kommune, og kundelisten med kommune, bransje, ansatte og siste omsetning. Gir også selskapets omsetning per kunde, sammenlignet med andre godkjente regnskapsselskaper av samme størrelse, i samme fylke og i hele landet (median, plassering og fordeling). Kan filtreres på kundenes kommune, bransje og organisasjonsform. Oppgi organisasjonsnummeret til regnskapsselskapet eller revisoren (finn det med sok_selskap).',
    {
      orgnr: ORGNR,
      rolle: z.enum(['regnskapsforer', 'revisor']).optional().describe('Standard: den rollen selskapet har flest kunder i'),
      ...KUNDEFILTER,
      sortering: z.enum(['storst_omsetning', 'flest_ansatte', 'nyeste', 'navn']).optional().describe('storst_omsetning: størst omsetning i siste regnskap (bare kunder med regnskap). nyeste: sist registrerte kunder først. Standard: flest_ansatte'),
      antall: z.number().int().min(1).max(50).optional().describe('Kunder per side, standard 25'),
      side: z.number().int().min(0).optional().describe('Sidenummer, første side er 0'),
    },
    a => kunder(env, orgnr(a.orgnr), a));

  verktoy(server, 'storste_regnskapsforere', 'Regnskapsførere og revisorer med flest kunder',
    'Rangerer regnskapsselskaper (eller revisjonsselskaper) etter hvor mange virksomheter som har registrert dem i Enhetsregisteret. Kan avgrenses til kunder i en kommune, en bransje eller en organisasjonsform, og til selskaper som ligger i en bestemt kommune. Svarer for eksempel på «hvilke regnskapsselskaper har flest kunder i Bodø» eller «hvem er revisor for flest IT-selskaper».',
    {
      rolle: z.enum(['regnskapsforer', 'revisor']).optional().describe('Standard: regnskapsforer'),
      ...KUNDEFILTER,
      byraa_kommune: z.string().optional().describe('Bare regnskapsselskaper og revisorer med forretningsadresse i denne kommunen'),
      antall: z.number().int().min(1).max(50).optional().describe('Standard 20'),
    },
    a => storsteByraa(env, a));

  verktoy(server, 'verv', 'Verv og nettverk for en person',
    'Alle verv en person har i norske virksomheter ifølge Enhetsregisteret: daglig leder, styreleder, styremedlem, varamedlem, innehaver, deltaker og andre, med selskap, kommune og status. Gir også nettverket (personene hen sitter i flest selskaper sammen med) og endringer i vervene siden historikken startet. Søk på fullt navn, gjerne med fødselsår, eller bruk verv_id fra roller eller et tidligere svar. Gir person_id for eierskap når personen finnes i Aksjonærregisteret.',
    {
      navn: z.string().min(2).optional().describe('Fornavn og etternavn, for eksempel «Petter Stordalen»'),
      fodselsaar: z.number().int().min(1900).max(2030).optional().describe('Fødselsår, skiller personer med samme navn'),
      verv_id: z.string().regex(/^v[0-9a-f]{12}$/).optional().describe('Personnøkkelen fra roller eller et tidligere svar'),
    },
    a => verv(env, a));

  verktoy(server, 'rolleendringer', 'Endringer i roller',
    'Hvem som har kommet inn i eller gått ut av roller, slik Kløver har logget det fra Enhetsregisteret hver natt. Med organisasjonsnummer: endringer i selskapets daglige leder, styre, regnskapsfører og revisor (og for et regnskapsselskap eller revisjonsselskap: kunder som har kommet til eller forsvunnet). Med verv_id: endringer for én person. Med rolle: alle endringer i den rollen i en periode, for eksempel nye daglige ledere siste uke. Historikken starter da loggingen begynte; eldre endringer finnes ikke.',
    {
      orgnr: z.string().optional().describe('Organisasjonsnummer'),
      verv_id: z.string().regex(/^v[0-9a-f]{12}$/).optional().describe('Personnøkkelen fra roller eller verv'),
      rolle: z.enum(['DAGL', 'LEDE', 'NEST', 'MEDL', 'VARA', 'INNH', 'KONT', 'REGN', 'REVI']).optional().describe('DAGL daglig leder, LEDE styreleder, NEST nestleder, MEDL styremedlem, VARA varamedlem, INNH innehaver, KONT kontaktperson, REGN regnskapsfører, REVI revisor'),
      endring: z.enum(['inn', 'ut']).optional().describe('Bare nye i rollen (inn) eller bare de som har gått ut (ut)'),
      fra_dato: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('ÅÅÅÅ-MM-DD. Uten orgnr og verv_id er standard siste sju dager'),
      til_dato: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('ÅÅÅÅ-MM-DD'),
      antall: z.number().int().min(1).max(100).optional().describe('Standard 50'),
    },
    a => rolleendringer(env, { ...a, orgnr: a.orgnr ? orgnr(a.orgnr) : undefined }));

  const ORGNR_LISTE = z.array(z.string()).max(200).optional().describe('Organisasjonsnumre (ni siffer)');
  // Plassen i listen følger pakken: 200 selskaper i Basis og 2 000 i Pro (MAKS_LISTE i overvaking.js)
  // Med Pro følges også alle kundene til selskapene brukeren har valgt (overvaking.js, «Kundene til et selskap»)
  const plan = async kunde => {
    const pakke = await pakkeFor(kunde).catch(() => null);
    return [MAKS_LISTE[pakke] || MAKS_LISTE.basis, pakke === 'pro'];
  };
  verktoy(server, 'overvaking', 'Overvåkingsliste',
    'Brukerens egen liste over selskaper å følge med på, lagret på kontoen i Kløver og den samme som i Kløver Dashboard (plass til 200 selskaper i Basis og 2 000 i Pro). Legg til høyst 200 om gangen. Vis listen, legg til eller fjern selskaper, eller tøm listen. Med Pro kan brukeren også følge alle kundene til regnskapsselskaper og revisjonsselskaper automatisk, så mange brukeren vil (folg_byraa med byraa, og slutt_byraa med byraa): kundene hentes hver natt fra Enhetsregisteret, så nye kunder kommer med og kunder som slutter, faller ut. Kunder kan fjernes én og én med fjern, og ta_med_igjen tar med alle som er fjernet. Bruk endringer for å se hva som har skjedd med selskapene. Legg bare til selskaper brukeren ber om.',
    {
      handling: z.enum(['vis', 'legg_til', 'fjern', 'tom', 'folg_byraa', 'slutt_byraa', 'ta_med_igjen']).optional().describe('Standard: vis. folg_byraa krever byraa og Pro. slutt_byraa trenger byraa når brukeren følger kundene til flere selskaper'),
      orgnr: ORGNR_LISTE,
      byraa: z.string().optional().describe('Organisasjonsnummeret til selskapet (regnskapsfører eller revisor) når handling er folg_byraa eller slutt_byraa'),
    },
    async (a, kunde) => overvaking(env, kunde, { ...a, orgnr: (a.orgnr || []).map(orgnr), byraa: a.byraa ? orgnr(a.byraa) : undefined }, ...(await plan(kunde))),
    SKRIV);

  verktoy(server, 'endringer', 'Endringer i selskaper',
    'Hva som har skjedd med en gruppe selskaper i en periode: endringer i Enhetsregisteret (navn, adresse, ansatte, konkurs, avvikling, sletting, nytt årsregnskap, MVA, aksjekapital), hvem som har kommet inn i og gått ut av ledelse, styre, regnskapsfører og revisor, og ny offentlig støtte. Uten organisasjonsnumre brukes overvåkingslisten. Standard er siste sju dager. Fint til faste sjekker, for eksempel «hva har skjedd med selskapene mine siden forrige uke».',
    {
      orgnr: ORGNR_LISTE,
      fra_dato: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('ÅÅÅÅ-MM-DD. Standard: sju dager før i dag. Høyst ett år tilbake'),
      til_dato: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('ÅÅÅÅ-MM-DD. Standard: i dag'),
    },
    async (a, kunde) => endringer(env, kunde, { ...a, orgnr: (a.orgnr || []).map(orgnr) }, ...(await plan(kunde))));

  server.registerTool('flere_funksjoner', {
    title: 'Flere funksjoner',
    description: 'Funksjoner i Kløver som er lagt til etter at koblingen ble satt opp, og de nyeste argumentene i de andre verktøyene. Kall uten funksjon for å se hva som finnes, med beskrivelse og argumenter. Kall med funksjon og argumenter for å bruke en av dem. Alle de andre verktøyene unntatt overvaking og lagre_kundekontroll, som lagrer noe, kan også kalles her, med verktøynavnet som funksjon. Sjekk her når ingen av de andre verktøyene passer, eller når et verktøy mangler et argument du trenger.',
    inputSchema: z.object({
      funksjon: z.string().optional().describe('Navnet på funksjonen eller verktøyet. Uten: oversikten over funksjonene'),
      argumenter: z.record(z.string(), z.unknown()).optional().describe('Argumentene, som et objekt, for eksempel {"orgnr": "923609016"}'),
    }),
    annotations: LES,
  }, async ({ funksjon, argumenter }) => {
    if (!funksjon) return svar(oversikt());
    const f = NYE[funksjon] || KATALOG.get(funksjon);
    // Verktøy som lagrer noe, skal Claude kunne be brukeren om lov til (annotations), så de kalles ikke herfra.
    // lagre_kundekontroll er nyere enn koblingen til mange kunder, så de får vite hvordan de lagrer rapporten likevel.
    if (SKRIVENDE.has(funksjon)) {
      const o = /^\d{9}$/.test(String(argumenter?.orgnr || '').replace(/\s/g, '')) ? String(argumenter.orgnr).replace(/\s/g, '') : '';
      const ny = funksjon === 'lagre_kundekontroll'
        ? ` Finnes ikke verktøyet i listen din, er koblingen satt opp før det kom. Da kan brukeren koble Kløver til på nytt i Claude, eller lagre rapporten i Kløver Dashboard: ${env.DASHBOARD_URL || 'https://dashboard.kloverdata.no'}/#/kundekontroll${o ? `/${o}` : ''}`
        : '';
      return feil(`${funksjon} lagrer noe og kan ikke kalles her. Bruk verktøyet ${funksjon} direkte.${ny}`);
    }
    if (!f) return feil(`Fant ingen funksjon som heter «${funksjon}». Kall flere_funksjoner uten funksjon for å se hva som finnes.`);
    const p = z.object(f.input).safeParse(argumenter ?? {});
    if (!p.success) return feil(`Feil i argumentene til ${funksjon}:\n${z.prettifyError(p.error)}`);
    return kjor(funksjon, f.fn, p.data);
  });

  return server;
}
