// Lagrede kundekontrollrapporter (Pro). En rapport er et fast øyeblikksbilde av kundekontrollen (kontroll.js) med kundens
// egen vurdering og risikonivå, lagret per kunde i D1-databasen klover-mcp (binding MCP_DB, i EU). Hver rapport slettes
// automatisk 5 år etter at den ble lagret. Kunden kan slette den før.
//
// Kløver Dashboard (dashboard.js):
//   GET  /api/rapporter                                 listen uten innholdet, nyeste først (?orgnr=… for ett selskap)
//   GET  /api/rapporter/<id>                            én rapport med innholdet
//   POST /api/rapporter {orgnr, risiko?, vurdering?}    henter kundekontrollen på nytt og lagrer den. Bare Pro.
//   POST /api/rapporter {slett: id}                     sletter en
// Kløver MCP for Claude (verktoy.js): lagre_kundekontroll lagrer (bare Pro), og kundekontrollrapporter leser. Å slette
// går bare i dashboardet, så en rapport kunden må ta vare på etter hvitvaskingsloven ikke slettes fra en samtale.
//
// Alle innloggede kan lese og slette rapportene sine, også etter å ha gått til Basis eller sagt opp abonnementet, så
// rapportene er tilgjengelige i alle de 5 årene de lagres. Bare Pro kan lagre nye.
// Innholdet lagres pakket (gzip). Kontrollsummen er SHA-256 av rapporten (JSON) slik den ble lagret, og sjekkes hver
// gang den leses, så det går an å vise at innholdet ikke er endret.
import { env } from 'cloudflare:workers';
import { dashboardFunksjon } from './verktoy.js';

export const LAGRES_AAR = 5;
export const MAKS_VURDERING = 4000;
const MAKS_RAPPORTER = 10_000;
export const RISIKO = ['lav', 'middels', 'hoy'];
// Hvor rapporten ble lagret fra. Står i selve rapporten (lagret_fra), ikke i en egen kolonne.
export const FRA = { dashboard: 'Kløver Dashboard', claude: 'Kløver MCP for Claude' };

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const sha256 = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const nyId = () => hex(crypto.getRandomValues(new Uint8Array(8)));
const pakk = async s => new Uint8Array(await new Response(new Blob([s]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
// D1 gir BLOB-kolonner som en liste med tall (eller ArrayBuffer), så det pakkes inn i Uint8Array først
const pakkUt = async b => new Response(new Blob([new Uint8Array(b)]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
// Samme dag og måned 5 år senere (29. februar blir 1. mars)
export function slettesAv(lagret) {
  const d = new Date(lagret);
  d.setUTCFullYear(d.getUTCFullYear() + LAGRES_AAR);
  return d.toISOString();
}

let tabell = null;
const sikre = () => (tabell ??= env.MCP_DB.batch([
  env.MCP_DB.prepare('CREATE TABLE IF NOT EXISTS kk_rapporter (kunde TEXT NOT NULL, id TEXT NOT NULL, orgnr TEXT NOT NULL, navn TEXT NOT NULL, lagret TEXT NOT NULL, slettes TEXT NOT NULL, lagret_av TEXT, risiko TEXT, sjekksum TEXT NOT NULL, innhold BLOB NOT NULL, PRIMARY KEY (kunde, id)) WITHOUT ROWID'),
  env.MCP_DB.prepare('CREATE INDEX IF NOT EXISTS kk_rapporter_kunde ON kk_rapporter (kunde, lagret)'),
  env.MCP_DB.prepare('CREATE INDEX IF NOT EXISTS kk_rapporter_slettes ON kk_rapporter (slettes)'),
]).catch(e => { tabell = null; throw e; }));

// Rapporter som har vært lagret i 5 år, slettes. Kjøres når rapportene brukes, høyst én gang i timen per instans.
let ryddet = 0;
async function rydd() {
  if (Date.now() - ryddet < 3600_000) return;
  ryddet = Date.now();
  await env.MCP_DB.prepare('DELETE FROM kk_rapporter WHERE slettes <= ?').bind(new Date().toISOString()).run();
}
// Før rapportene brukes: tabellen finnes, og gamle rapporter er slettet
async function klar() {
  await sikre();
  await rydd().catch(e => console.error('rapporter rydd', e?.message || e));
}

const META = 'id, orgnr, navn, lagret, slettes, lagret_av, risiko, sjekksum';
const visMeta = r => ({ id: r.id, orgnr: r.orgnr, navn: r.navn, lagret: r.lagret, slettes: r.slettes, lagret_av: r.lagret_av, risiko: r.risiko, sjekksum: r.sjekksum });

// Rapportene til en kunde uten innholdet, nyeste først. Med orgnr: bare de om ett selskap.
export async function listeRapporter(kunde, orgnr, maks = orgnr ? 500 : 2000) {
  await klar();
  const q = orgnr
    ? env.MCP_DB.prepare(`SELECT ${META} FROM kk_rapporter WHERE kunde = ? AND orgnr = ? ORDER BY lagret DESC LIMIT ?`).bind(String(kunde), orgnr, maks)
    : env.MCP_DB.prepare(`SELECT ${META} FROM kk_rapporter WHERE kunde = ? ORDER BY lagret DESC LIMIT ?`).bind(String(kunde), maks);
  return (await q.all()).results.map(visMeta);
}
export async function antallRapporter(kunde) {
  await klar();
  return (await env.MCP_DB.prepare('SELECT count(*) AS n FROM kk_rapporter WHERE kunde = ?').bind(String(kunde)).first())?.n || 0;
}

// Én rapport med innholdet, og om kontrollsummen stemmer. null når den ikke finnes (eller er slettet).
export async function hentRapport(kunde, id) {
  await klar();
  const r = await env.MCP_DB.prepare('SELECT * FROM kk_rapporter WHERE kunde = ? AND id = ?').bind(String(kunde), String(id)).first();
  if (!r) return null;
  const tekst = await pakkUt(r.innhold);
  return { ...visMeta(r), ...JSON.parse(tekst), sjekksum_stemmer: (await sha256(tekst)) === r.sjekksum };
}

// Lagrer kundekontrollen av et selskap som rapport. b: {orgnr, risiko?, vurdering?}. fra: 'dashboard' eller 'claude'.
// Sjekker ikke pakken; det gjør dashboard.js og verktoy.js. Gir { rapport } eller { feil, status }.
export async function lagreRapport(kunde, epost, b, fra, person = kunde) {
  await klar();
  kunde = String(kunde);
  const orgnr = String(b.orgnr || '').replace(/\s/g, '');
  if (!/^\d{9}$/.test(orgnr)) return { feil: 'Ugyldig organisasjonsnummer.', status: 400 };
  const risiko = b.risiko == null || b.risiko === '' ? null : String(b.risiko);
  if (risiko && !RISIKO.includes(risiko)) return { feil: 'Ugyldig risikonivå.', status: 400 };
  const vurdering = String(b.vurdering ?? '').replace(/\r\n?/g, '\n').trim();
  if (vurdering.length > MAKS_VURDERING) return { feil: `Vurderingen kan være høyst ${MAKS_VURDERING} tegn.`, status: 400 };
  if ((await antallRapporter(kunde)) >= MAKS_RAPPORTER) return { feil: `Du har ${MAKS_RAPPORTER} lagrede rapporter, som er det meste. Slett noen gamle først.`, status: 400 };

  // Kundekontrollen hentes på nytt her, så rapporten er det registrene viste da den ble lagret (ikke noe klienten
  // sender). Den hentes som i dashboardet, så rapporter fra Claude og dashboardet ser like ut.
  const r = await dashboardFunksjon('kundekontroll', { orgnr }, kunde, String(person));
  if (r.feil) return { feil: r.feil, status: r.status || 400 };
  if (r.data?.funnet === false) return { feil: 'Fant ikke selskapet i Enhetsregisteret.', status: 404 };

  const lagret = new Date().toISOString();
  const rapport = { versjon: 1, orgnr, navn: r.data?.selskap?.navn || orgnr, lagret, lagret_av: epost || null, lagret_fra: FRA[fra] ? fra : null, risiko, vurdering: vurdering || null, kundekontroll: r.data };
  const tekst = JSON.stringify(rapport);
  const meta = { id: nyId(), orgnr, navn: rapport.navn, lagret, slettes: slettesAv(lagret), lagret_av: rapport.lagret_av, risiko, sjekksum: await sha256(tekst) };
  await env.MCP_DB.prepare('INSERT INTO kk_rapporter (kunde, id, orgnr, navn, lagret, slettes, lagret_av, risiko, sjekksum, innhold) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(kunde, meta.id, orgnr, meta.navn, lagret, meta.slettes, meta.lagret_av, risiko, meta.sjekksum, await pakk(tekst)).run();
  return { rapport: meta };
}

// Rutene under /api/rapporter for en innlogget kunde, med eller uten abonnement (dashboard.js). pro: kunden har Pro nå.
export async function rapporter(req, sti, okt, pro) {
  const kunde = String(okt.kunde);
  const id = sti.match(/^\/api\/rapporter\/([a-f0-9]{16})$/)?.[1];
  if (req.method === 'GET' && id) {
    const r = await hentRapport(kunde, id);
    return r ? json(r) : json({ feil: 'Fant ikke rapporten. Den kan være slettet.' }, 404);
  }
  if (req.method === 'GET' && sti === '/api/rapporter') {
    const orgnr = new URL(req.url).searchParams.get('orgnr');
    return json({ rapporter: await listeRapporter(kunde, /^\d{9}$/.test(orgnr || '') ? orgnr : null), lagres_aar: LAGRES_AAR });
  }
  if (req.method !== 'POST' || sti !== '/api/rapporter') return json({ feil: 'Ikke funnet' }, 404);
  if (!(req.headers.get('Content-Type') || '').startsWith('application/json')) return json({ feil: 'Bare JSON' }, 415);
  const b = await req.json().catch(() => null);
  if (!b || typeof b !== 'object' || Array.isArray(b)) return json({ feil: 'Ugyldig forespørsel' }, 400);
  if (b.slett) {
    await klar();
    await env.MCP_DB.prepare('DELETE FROM kk_rapporter WHERE kunde = ? AND id = ?').bind(kunde, String(b.slett)).run();
    return json({ slettet: true });
  }
  if (!pro) return json({ feil: 'Å lagre kundekontrollen som rapport er med i Pro.', pro: true }, 403);
  const r = await lagreRapport(kunde, okt.epost, b, 'dashboard', okt.bruker || kunde);
  return r.feil ? json({ feil: r.feil }, r.status) : json(r);
}
