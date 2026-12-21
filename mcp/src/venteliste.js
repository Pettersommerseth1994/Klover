// Ventelisten på prissiden (kloverdata.no/#/priser): nettsiden sender POST /venteliste med { epost, pakke, behov, annet }.
// Påmeldingen lagres i tabellen venteliste i MCP_DB (i EU), én rad per e-post og pakke. Melder noen seg på igjen,
// oppdateres raden. For hver ny påmelding får Kløver en e-post til kontakt@kloverdata.no gjennom Resend (svar går rett
// til den som meldte seg på), høyst MAKS_VARSEL om dagen. Den som melder seg på, får ingen e-post før pakken er klar.
// Grense per IP-adresse: INNLOGGING_GRENSE (30 i minuttet). Workeren logger aldri e-postadressene.
//
// Se listen:
//   npx wrangler d1 execute klover-mcp --remote -c mcp/wrangler.toml --command "SELECT * FROM venteliste ORDER BY opprettet DESC"
import { env } from 'cloudflare:workers';
import { ipNokkel, innenfor } from '../../proxy/grenser.js';

const OPPRINNELSER = ['https://kloverdata.no', 'https://www.kloverdata.no', 'https://xn--klver-wua.com', 'https://www.xn--klver-wua.com'];
const PAKKER = { max: 'Max', pro: 'Pro' };
const TIL = 'kontakt@kloverdata.no';
const MAKS_VARSEL = 50, MAKS_BEHOV = 10, MAKS_ANNET = 500, MAKS_BODY = 4096;
const TEST = () => env.TESTINNLOGGING === '1';
const EPOST = /^[^\s@<>()",;:]{1,64}@[^\s@<>()",;:]+\.[^\s@<>()",;:]{2,}$/;

// Bare nettsiden kan melde på (og nettsiden på localhost når workeren kjører lokalt)
const tillatt = o => OPPRINNELSER.includes(o) || (TEST() && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(o || ''));
const cors = o => (tillatt(o) ? { 'Access-Control-Allow-Origin': o, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' } : { Vary: 'Origin' });
const svar = (status, h, feil) => new Response(feil ? JSON.stringify({ feil }) : null, { status, headers: { ...h, ...(feil ? { 'Content-Type': 'application/json; charset=utf-8' } : {}) } });
const tekst = (s, maks) => String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, maks);

let tabell;
const sikre = () => (tabell ??= env.MCP_DB.prepare(`CREATE TABLE IF NOT EXISTS venteliste (epost TEXT NOT NULL, pakke TEXT NOT NULL, behov TEXT NOT NULL,
  annet TEXT NOT NULL, opprettet TEXT NOT NULL, oppdatert TEXT NOT NULL, PRIMARY KEY (epost, pakke)) WITHOUT ROWID`).run().catch(e => { tabell = null; throw e; }));

export async function venteliste(req, ctx) {
  const o = req.headers.get('Origin'), h = cors(o);
  if (req.method === 'OPTIONS') return svar(tillatt(o) ? 204 : 403, h);
  if (req.method !== 'POST') return svar(405, { ...h, Allow: 'POST, OPTIONS' });
  if (!tillatt(o)) return svar(403, h, 'Bare for kloverdata.no');
  if (!(await innenfor(env.INNLOGGING_GRENSE, `/venteliste ${ipNokkel(req)}`))) return svar(429, { ...h, 'Retry-After': '60' }, 'For mange forsøk. Vent et minutt og prøv igjen.');
  if (!env.MCP_DB) return svar(503, h, 'Ventelisten er ikke tilgjengelig akkurat nå.');
  const raa = await req.text();
  if (raa.length > MAKS_BODY) return svar(413, h, 'For mye tekst.');
  let d;
  try { d = JSON.parse(raa); } catch { return svar(400, h, 'Ugyldig forespørsel.'); }
  const epost = tekst(d?.epost, 254).toLowerCase(), pakke = String(d?.pakke || '');
  if (!EPOST.test(epost)) return svar(400, h, 'Skriv inn en gyldig e-postadresse.');
  if (!PAKKER[pakke]) return svar(400, h, 'Ukjent pakke.');
  const behov = [...new Set((Array.isArray(d.behov) ? d.behov : []).map(b => tekst(b, 60)).filter(Boolean))].slice(0, MAKS_BEHOV);
  const annet = tekst(d.annet, MAKS_ANNET);
  const naa = new Date().toISOString();
  try {
    await sikre();
    const rad = await env.MCP_DB.prepare(`INSERT INTO venteliste VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(epost, pakke) DO UPDATE SET
      behov = excluded.behov, annet = excluded.annet, oppdatert = excluded.oppdatert RETURNING opprettet`)
      .bind(epost, pakke, JSON.stringify(behov), annet, naa, naa).first();
    // Ny påmelding (ikke en oppdatering): si fra til Kløver, uten å la den som melder seg på, vente på e-posten
    if (rad?.opprettet === naa) ctx?.waitUntil?.(varsle({ epost, pakke, behov, annet, dag: naa.slice(0, 10) }).catch(e => console.error('venteliste: varselet feilet', e?.message || e)));
  } catch (e) {
    console.error('venteliste: lagringen feilet', e?.message || e);
    return svar(503, h, 'Noe gikk galt. Prøv igjen om litt.');
  }
  return svar(204, h);
}

// E-posten til Kløver om en ny påmelding. Lokalt uten RESEND_API_KEY logges bare at den ville blitt sendt.
async function varsle({ epost, pakke, behov, annet, dag }) {
  const { n } = await env.MCP_DB.prepare('SELECT count(*) AS n FROM venteliste WHERE opprettet >= ?').bind(dag).first();
  if (n > MAKS_VARSEL) return;
  const { n: totalt } = await env.MCP_DB.prepare('SELECT count(*) AS n FROM venteliste WHERE pakke = ?').bind(pakke).first();
  const emne = `Ny på ventelisten for ${PAKKER[pakke]}: ${epost}`;
  const linjer = [
    `${epost} har meldt seg på ventelisten for ${PAKKER[pakke]}.`, '',
    `Trenger mest: ${behov.length ? behov.join(', ') : 'ikke oppgitt'}`,
    ...(annet ? ['', 'Skrev:', annet] : []), '',
    `Nå står ${totalt} på ventelisten for ${PAKKER[pakke]}.`,
    'Svarer du på denne e-posten, går svaret til den som meldte seg på.',
  ];
  if (!env.RESEND_API_KEY) { console.log(`venteliste (lokalt, ikke sendt): ny påmelding for ${PAKKER[pakke]}`); return; }
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': `venteliste-${pakke}-${epost}` },
    body: JSON.stringify({ from: env.EPOST_FRA || 'Kløver <varsel@kloverdata.no>', to: [TIL], reply_to: epost, subject: emne, text: linjer.join('\n') }),
  });
  if (!r.ok && r.status !== 409) throw new Error(`Resend svarte ${r.status}`);
}
