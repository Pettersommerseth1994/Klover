// Verktøyene Claude kan bruke. Hvert verktøy svarer med kompakt JSON og oppgir kilden.
// Regel for hele Kløver: bare sikre tall fra registrene, ingen anslag.
import { McpServer } from '@modelcontextprotocol/server';
import { getMcpAuthContext } from 'agents/mcp/server';
import { env } from 'cloudflare:workers';
import { z } from 'zod';
import { Kildefeil, BRANSJER, kommunenummer, nice, rensk } from './felles.js';
import { orgnr, sokSelskap, selskap, regnskap, roller, konsern } from './brreg.js';
import { aksjonaerer, eierskap, registerMeta, kildeTekst } from './eierskap.js';
import { personsok, sted } from '../../proxy/eierdata.js';
import { hentTopp, LISTER, FYLKER } from '../../proxy/topplister.js';

const INSTRUKSJONER = `Kløver gir data fra offentlige registre om norske selskaper: Enhetsregisteret og Regnskapsregisteret (Brønnøysundregistrene) og Aksjonærregisteret (Skatteetaten).
- Bruk bare tallene verktøyene gir. Ikke anslå, regn ut på egen hånd eller fyll inn tall som mangler. Si fra når noe ikke finnes.
- Det eneste anslaget Kløver gir, er anslått utbytte i regnskap. Når du nevner det, si alltid at det er et anslag og ta med forbeholdet som følger med. Ikke lag andre anslag selv. Gjør du en egen tolkning, si tydelig at det er en tolkning.
- Oppgi kilde og år når du svarer.
- Har du bare navnet på et selskap, finn organisasjonsnummeret med sok_selskap først.
- «Endelige eiere» er beregnet fra Aksjonærregisteret og er ikke det samme som Registeret over reelle rettighetshavere.
- Svarene kan inneholde personopplysninger (navn, fødselsår og bosted). Bruk dem bare til det brukeren spør om.`;

const LES = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const svar = o => ({ content: [{ type: 'text', text: JSON.stringify(o) }] });
const feil = melding => ({ content: [{ type: 'text', text: melding }], isError: true });

function verktoy(server, navn, tittel, beskrivelse, input, fn) {
  server.registerTool(navn, { title: tittel, description: beskrivelse, inputSchema: z.object(input), annotations: LES }, async args => {
    const kunde = String(getMcpAuthContext()?.props?.kunde || 'ukjent');
    if (env.KUNDE_GRENSE) {
      const { success } = await env.KUNDE_GRENSE.limit({ key: kunde });
      if (!success) return feil('For mange oppslag på kort tid. Vent et minutt og prøv igjen.');
    }
    try {
      return svar(await fn(args));
    } catch (e) {
      if (e instanceof Kildefeil) return feil(e.message);
      console.error('verktøy', navn, e?.stack || e);
      return feil('Noe gikk galt i Kløver. Prøv igjen om litt.');
    }
  });
}

const ORGNR = z.string().describe('Organisasjonsnummer (ni siffer, mellomrom er greit)');

export function lagServer() {
  const server = new McpServer({ name: 'Kløver', version: '0.1.0' }, { instructions: INSTRUKSJONER });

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
    'Grunndata om et selskap fra Enhetsregisteret: navn, organisasjonsform, status (aktiv, konkurs, avvikling), adresse, kontaktinformasjon (e-post, telefon, nettside når selskapet har registrert det), næring, sektor, ansatte, aksjekapital, MVA, stiftelsesdato, formål og tidligere navn.',
    { orgnr: ORGNR },
    a => selskap(orgnr(a.orgnr)));

  verktoy(server, 'regnskap', 'Regnskap',
    'Resultat, balanse og nøkkeltall for de siste årene (som regel tre) fra Regnskapsregisteret. Beløp i hele kroner (eller valutaen selskapet rapporterer i). Velg konsern for konsernregnskapet når det finnes. Selskapsregnskapet har også anslått utbytte per år: det er et anslag, ikke et registertall, og forbeholdet må alltid følge med når det brukes.',
    { orgnr: ORGNR, type: z.enum(['selskap', 'konsern']).optional().describe('Standard: selskap') },
    a => regnskap(env, orgnr(a.orgnr), a.type || 'selskap'));

  verktoy(server, 'roller', 'Roller',
    'Nåværende roller i et selskap: daglig leder, styreleder, styremedlemmer, varamedlemmer, revisor, regnskapsfører og andre. Personer har navn og fødselsår, og person_id når de finnes i Aksjonærregisteret (bruk den med eierskap). Signatur og prokura er ikke med.',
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
    { id: z.string().regex(/^(\d{9}|[pf][0-9a-f]{10}|\d{3}\s?\d{3}\s?\d{3})$/).describe('person_id (for eksempel «pb3ea34e8f3») eller organisasjonsnummer') },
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
    'Ranger aksjeselskaper etter regnskapstall: omsetning, resultat, lønnsomhet, egenkapital, vekst eller ansatte, og filtrer på år, fylke, kommune, bransje, næringskode, antall ansatte og minste omsetning. Brukes også til å finne selskaper som oppfyller kriterier (segmentering).',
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
      const d = await hentTopp(q, env);
      if (d.feil) throw new Kildefeil(d.feil);
      let rader = d.rader;
      if (a.maks_ansatte != null) rader = rader.filter(r => r.ans <= a.maks_ansatte);
      return rensk({
        liste: a.liste, aar: d.ar, treff_totalt: d.total,
        merknad: a.maks_ansatte != null ? 'maks_ansatte er brukt på listen etter rangeringen, så den kan bli kortere enn antall.' : null,
        selskaper: rader.map((r, i) => ({
          plass: i + 1, orgnr: r.org, navn: nice(r.navn), kommune: r.kommune, bransje: r.bransje, form: r.form, ansatte: r.ans,
          omsetning: r.rev, driftsresultat: r.op, aarsresultat: r.net, egenkapital: r.eq, sum_eiendeler: r.ass,
          verdi: ['lonnsom', 'solid', 'vekst'].includes(a.liste) ? `${Math.round(r.v * 10) / 10} %` : null,
        })),
        lenke: 'https://kløver.com/#/topplister',
        kilde: 'Regnskapsregisteret, Brønnøysundregistrene (årsregnskap for aksjeselskaper)',
      });
    });

  return server;
}
