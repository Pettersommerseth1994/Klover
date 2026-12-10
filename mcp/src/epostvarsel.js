// E-post med endringene i selskapene kunden følger (Pro), hver dag (mandag til fredag) eller hver uke på en dag kunden
// velger (mandag til fredag, først mandag), og bare når noe har endret seg. Innholdet er det samme som endringer i
// overvaking.js, men uten navn på personer: e-posten går gjennom Resend, som lagrer den i USA i 30 dager, så navnene
// ses bare i Kløver Dashboard.
//
// Perioden: hver e-post dekker dagene fra og med dagen etter det forrige e-post dekket (dekket_til), til og med dagen
// før den sendes, men høyst sju dager. Ukentlig er det de sju dagene før sendedagen (mandag: uken før, mandag til
// søndag). Daglig er det dagen før (mandag: fredag til søndag). Bytter kunden frekvens eller dag, kommer derfor ingen
// endring to ganger, og ingen faller mellom to e-poster.
//
// Utsendelsen: Cron i wrangler.toml kjører sendEpostvarsel hvert kvarter om morgenen hver dag. Hver kjøring tar høyst
// PER_KJORING kunder som skal ha e-post i dag og ikke har fått den, så det som ikke rekkes eller feiler, sendes i en
// senere kjøring. En ukentlig e-post som ikke kom fram på dagen, sendes opptil ETTERSLEP dager etter.
// Tabellen epostvarsel husker per kunde om e-posten er slått av, frekvens og dag, hvor langt e-postene har dekket og en
// tilfeldig nøkkel til avmeldingslenken. I en konto med flere brukere (brukere.js) har hver bruker sin egen rad og sin egen
// e-post, med endringene i kontoens felles overvåkingsliste. Pro-kunder får e-posten uten å slå den på (hver mandag); de kan endre det eller
// melde seg av med lenken eller i dashboardet.
//
//   GET/POST /api/epost/avmeld?t=…   avmeldingen fra e-posten (uten innlogging; nøkkelen er tilgangen). GET viser en knapp,
//                                    POST melder av. E-postprogrammer sender POST med List-Unsubscribe=One-Click (RFC 8058).
//   GET/POST /api/epost              innstillingen i dashboardet {pa, frekvens: 'dag'|'uke', dag: 1–5} (innlogget, dashboard.js)
//   GET  /api/epost/forhandsvis      bare lokalt (TESTINNLOGGING): den siste e-posten etter innstillingen som HTML
//                                    (?tekst=1, ?fra=, ?til=)
//
// Hemmeligheten RESEND_API_KEY settes med wrangler secret put. Uten den sendes ingenting (lokalt logges e-posten).
import { env } from 'cloudflare:workers';
import { endringer, MAKS_LISTE } from './overvaking.js';
import { pakkeFor, hentKunde } from './betaling.js';
import { LOGO } from './innloggingsside.js';
import { kontoFor, sikreMedlemmer } from './brukere.js';

const PER_KJORING = 40, MAKS_SELSKAPER = 100, MAKS_ENDRINGER = 8, ETTERSLEP = 2;
const FREKVENSER = ['dag', 'uke'];
const DAGER = ['mandag', 'tirsdag', 'onsdag', 'torsdag', 'fredag', 'lørdag', 'søndag'];
const DASH = () => env.DASHBOARD_URL || 'https://dashboard.kloverdata.no';
const FRA = () => env.EPOST_FRA || 'Kløver <varsel@kloverdata.no>';
const SVAR_TIL = 'kontakt@kloverdata.no';
const AVSENDER = 'Kløver · Pesom Holding AS, Agathe Grøndahls gate 46, 0478 Oslo';
const TEST = () => env.TESTINNLOGGING === '1';
// Endringer som bør sjekkes med en gang. De kommer først i e-posten.
const VIKTIG = /^(Konkurs|Under avvikling|Under tvangsavvikling|Slettet fra Enhetsregisteret|Slettet fra Merverdiavgiftsregisteret|Slettet fra Foretaksregisteret)/;

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const nyNokkel = () => hex(crypto.getRandomValues(new Uint8Array(16)));
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const orgnrTekst = o => String(o).replace(/^(\d{3})(\d{3})(\d{3})$/, '$1 $2 $3');

let tabell = null;
const sikre = () => (tabell ??= env.MCP_DB.batch([
  env.MCP_DB.prepare(`CREATE TABLE IF NOT EXISTS epostvarsel (kunde TEXT PRIMARY KEY, av INTEGER NOT NULL DEFAULT 0, frekvens TEXT NOT NULL DEFAULT 'uke',
    dag INTEGER NOT NULL DEFAULT 1, nokkel TEXT NOT NULL, dekket_til TEXT, sendt TEXT, endret TEXT) WITHOUT ROWID`),
  env.MCP_DB.prepare('CREATE UNIQUE INDEX IF NOT EXISTS epostvarsel_nokkel ON epostvarsel (nokkel)'),
]).catch(e => { tabell = null; throw e; }));

// Innstillingen til en kunde. Raden lages første gang, med en ny nøkkel til avmeldingslenken.
async function rad(kunde) {
  await sikre();
  await env.MCP_DB.prepare('INSERT OR IGNORE INTO epostvarsel (kunde, nokkel) VALUES (?, ?)').bind(kunde, nyNokkel()).run();
  return env.MCP_DB.prepare('SELECT * FROM epostvarsel WHERE kunde = ?').bind(kunde).first();
}

// ---------- Perioden ----------
const MND = ['januar', 'februar', 'mars', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'desember'];
const MND_KORT = ['jan.', 'feb.', 'mars', 'apr.', 'mai', 'juni', 'juli', 'aug.', 'sep.', 'okt.', 'nov.', 'des.'];
const dato = s => new Date(`${s}T12:00:00Z`);
const iso = d => d.toISOString().slice(0, 10);
const pluss = (s, dager) => iso(new Date(dato(s).getTime() + dager * 864e5));
const ukedag = s => ((dato(s).getUTCDay() + 6) % 7) + 1; // 1 = mandag … 7 = søndag
const idag = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Oslo' });
const kortDato = s => { const d = dato(s); return `${d.getUTCDate()}. ${MND_KORT[d.getUTCMonth()]}`; };
const langDato = (d, aar = true) => `${d.getUTCDate()}. ${MND[d.getUTCMonth()]}${aar ? ` ${d.getUTCFullYear()}` : ''}`;
// «7. desember», «5.–7. desember», «30. november – 6. desember» (med året når aar, og alltid over et årsskifte)
function spenn(fra, til, aar = true) {
  const a = dato(fra), b = dato(til);
  if (fra === til) return langDato(b, aar);
  if (a.getUTCFullYear() !== b.getUTCFullYear()) return `${langDato(a)} – ${langDato(b)}`;
  if (a.getUTCMonth() !== b.getUTCMonth()) return `${langDato(a, false)} – ${langDato(b, aar)}`;
  return `${a.getUTCDate()}.–${langDato(b, aar)}`;
}
// ISO-ukenummeret: uken med årets første torsdag er uke 1
function isoUke(d) {
  const tor = new Date(d.getTime() + (3 - ((d.getUTCDay() + 6) % 7)) * 864e5);
  const jan4 = new Date(Date.UTC(tor.getUTCFullYear(), 0, 4));
  const tor1 = new Date(jan4.getTime() + (3 - ((jan4.getUTCDay() + 6) % 7)) * 864e5);
  return 1 + Math.round((tor - tor1) / (7 * 864e5));
}
export const hvorOfte = s => (s.frekvens === 'dag' ? 'hver dag fra mandag til fredag' : `hver ${DAGER[(s.dag || 1) - 1]}`);

// Perioden e-posten skal dekke når den sendes på dagen `dag` (norsk dato), eller null når kunden ikke skal ha e-post da.
// s: raden i epostvarsel. alltid: den siste perioden etter innstillingen uansett dag og hva som er dekket (forhåndsvisningen).
export function periodeFor(s, dag = idag(), alltid = false) {
  const w = ukedag(dag);
  let fra, til;
  if (s.frekvens === 'dag') {
    if (w > 5 && !alltid) return null;
    til = pluss(dag, -1);
    fra = w === 1 ? pluss(dag, -3) : til;
  } else {
    const etter = (w - (s.dag || 1) + 7) % 7; // dager siden ukedagen kunden har valgt
    if (etter > ETTERSLEP && !alltid) return null;
    til = pluss(dag, -etter - 1);
    fra = pluss(til, -6);
  }
  if (s.dekket_til && !alltid) {
    if (s.dekket_til >= til) return null;
    const neste = pluss(s.dekket_til, 1), tidligst = pluss(til, -6);
    fra = neste > tidligst ? neste : tidligst;
  }
  const uke = ukedag(fra) === 1 && pluss(fra, 6) === til ? isoUke(dato(fra)) : null;
  return { fra, til, uke, naar: uke ? `i uke ${uke}` : spenn(fra, til, false), periode: spenn(fra, til), hvorOfte: hvorOfte(s), nokkel: `${fra}_${til}` };
}

// ---------- E-posten ----------
// e: svaret fra endringer(). p: periodeFor(). Gir { emne, html, tekst, forhand } (forhand: teksten e-postprogrammet
// viser etter emnet).
export function lagEpost(e, p, nokkel) {
  const avmeld = `${DASH()}/api/epost/avmeld?t=${nokkel}`, oversikt = `${DASH()}/#/overvaking`;
  const sel = (e.selskaper || []).map(s => ({ ...s, viktig: s.status === 'Slettet' || s.endringer.some(x => VIKTIG.test(x.hva)) }));
  const viktige = sel.filter(s => s.viktig), andre = sel.filter(s => !s.viktig);
  const vist = [...viktige, ...andre].slice(0, MAKS_SELSKAPER), visteViktige = vist.filter(s => s.viktig), visteAndre = vist.filter(s => !s.viktig);
  const n = sel.length, alle = e.antall_selskaper || n;
  const roller = sel.some(s => s.endringer.some(x => x.kilde === 'Roller'));
  const emne = `${n === 1 ? 'Ett' : n} av selskapene du følger har endringer ${p.naar}`;
  const overskrift = `Endringer ${p.naar}`;
  const forhand = vist.slice(0, 3).map(s => `${s.navn || orgnrTekst(s.orgnr)}: ${s.endringer[0].hva}`).join(' · ');
  const sammendrag = `${p.periode}. ${n === 1 ? 'Ett' : n} av de ${alle.toLocaleString('nb-NO')} selskapene du følger har endringer.`;
  const hvorfor = `Du får denne e-posten ${p.hvorOfte} fordi du har Kløver Pro og følger selskaper i Kløver, og bare når noe har endret seg.`;

  // HTML: tabeller og stiler i elementene, som e-postprogrammene viser likt
  const F = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  const blokk = s => {
    const navn = s.navn || orgnrTekst(s.orgnr), info = [orgnrTekst(s.orgnr), s.kommune].filter(Boolean).join(' · ');
    const merke = s.viktig && s.status ? ` <span style="display:inline-block;padding:1px 7px;border-radius:6px;background:#fbe9e7;color:#b3372b;font-size:12px;font-weight:600">${esc(s.status)}</span>` : '';
    const rest = s.endringer.length - MAKS_ENDRINGER;
    return `<tr><td style="padding:14px 28px;border-top:1px solid #ecebe6;${F}">
      <a href="${esc(`${DASH()}/#/selskap/${s.orgnr}`)}" style="color:#111;font-weight:600;font-size:15px;text-decoration:none">${esc(navn)}</a>${merke}
      <div style="color:#6b6f76;font-size:13px">${esc(info)}</div>
      <ul style="margin:8px 0 0;padding-left:18px;color:#111;font-size:14px;line-height:1.5">${s.endringer.slice(0, MAKS_ENDRINGER).map(x => `<li style="margin:2px 0"><span style="color:#6b6f76">${esc(kortDato(x.dato))}</span>&nbsp; ${esc(x.hva)}</li>`).join('')}${rest > 0 ? `<li style="margin:2px 0;color:#6b6f76">og ${rest} ${rest === 1 ? 'endring' : 'endringer'} til</li>` : ''}</ul>
    </td></tr>`;
  };
  const tittel = t => `<tr><td style="padding:18px 28px 6px;${F};font-size:12px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:#6b6f76">${esc(t)}</td></tr>`;
  const flere = n > vist.length ? `<tr><td style="padding:14px 28px;border-top:1px solid #ecebe6;${F};color:#6b6f76;font-size:14px">Og ${n - vist.length} selskaper til med endringer. Se alle i Kløver Dashboard.</td></tr>` : '';
  const merknader = [
    e.avkortet ? esc(e.avkortet) : null,
    roller ? 'Navn på personer står ikke i e-posten. Du ser dem i Kløver Dashboard.' : null,
  ].filter(Boolean).map(t => `<p style="margin:0 0 6px">${t}</p>`).join('');
  const html = `<!doctype html>
<html lang="nb"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(emne)}</title></head>
<body style="margin:0;padding:0;background:#F7F6F1">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(forhand)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F7F6F1"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FEFDFA;border:1px solid #e3e3e3;border-radius:12px">
<tr><td style="padding:26px 28px 14px;${F}">
  <div style="font-weight:700;font-size:16px;color:#111">Kløver</div>
  <h1 style="margin:18px 0 6px;font-size:22px;line-height:1.25;color:#111">${esc(overskrift)}</h1>
  <p style="margin:0;color:#6b6f76;font-size:14px">${esc(sammendrag)}</p>
</td></tr>
${visteViktige.length ? tittel('Bør sjekkes') + visteViktige.map(blokk).join('') : ''}
${visteAndre.length ? (visteViktige.length ? tittel('Andre endringer') : '') + visteAndre.map(blokk).join('') : ''}
${flere}
<tr><td style="padding:20px 28px 26px;border-top:1px solid #ecebe6;${F}">
  <a href="${esc(oversikt)}" style="display:inline-block;background:#111;color:#fff;padding:11px 18px;border-radius:8px;text-decoration:none;font-weight:600;font-size:14px">Se endringene i Kløver Dashboard</a>
  ${merknader ? `<div style="margin-top:16px;color:#6b6f76;font-size:13px">${merknader}</div>` : ''}
</td></tr>
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px"><tr><td style="padding:16px 28px;${F};color:#6b6f76;font-size:12px;line-height:1.5">
  <p style="margin:0 0 6px">${esc(hvorfor)} <a href="${esc(avmeld)}" style="color:#6b6f76">Meld deg av</a> eller velg hvor ofte under <a href="${esc(oversikt)}" style="color:#6b6f76">Overvåking</a>.</p>
  <p style="margin:0 0 6px">Kilder: Enhetsregisteret og Støtteregisteret (Brønnøysundregistrene), og Kløvers logg over rolleendringer.</p>
  <p style="margin:0">${esc(AVSENDER)}</p>
</td></tr></table>
</td></tr></table>
</body></html>`;

  const tekstBlokk = s => [`${s.navn || orgnrTekst(s.orgnr)} (${[orgnrTekst(s.orgnr), s.kommune].filter(Boolean).join(', ')})${s.viktig && s.status ? ` – ${s.status}` : ''}`,
    ...s.endringer.slice(0, MAKS_ENDRINGER).map(x => `- ${kortDato(x.dato)}: ${x.hva}`),
    ...(s.endringer.length > MAKS_ENDRINGER ? [`- og ${s.endringer.length - MAKS_ENDRINGER} til`] : []),
    `  ${DASH()}/#/selskap/${s.orgnr}`].join('\n');
  const tekst = [
    overskrift, sammendrag, '',
    ...(visteViktige.length ? ['BØR SJEKKES', '', ...visteViktige.map(s => `${tekstBlokk(s)}\n`), ...(visteAndre.length ? ['ANDRE ENDRINGER', ''] : [])] : []),
    ...visteAndre.map(s => `${tekstBlokk(s)}\n`),
    ...(n > vist.length ? [`Og ${n - vist.length} selskaper til med endringer.`, ''] : []),
    `Se endringene i Kløver Dashboard: ${oversikt}`,
    ...(e.avkortet ? [e.avkortet] : []),
    ...(roller ? ['Navn på personer står ikke i e-posten. Du ser dem i Kløver Dashboard.'] : []),
    '', '--',
    hvorfor,
    `Meld deg av: ${avmeld}`,
    `Velg hvor ofte: ${oversikt}`,
    'Kilder: Enhetsregisteret og Støtteregisteret (Brønnøysundregistrene), og Kløvers logg over rolleendringer.',
    AVSENDER,
  ].join('\n');
  return { emne, html, tekst, forhand };
}

// ---------- Sendingen ----------
const vent = ms => new Promise(r => setTimeout(r, ms));
// Sender gjennom Resend. Lokalt uten nøkkel logges bare emnet. Feil har .stopp når kvoten hos Resend er brukt opp.
async function send({ til, emne, html, tekst, nokkel, idem }, forsok = 0) {
  const avmeld = `${DASH()}/api/epost/avmeld?t=${nokkel}`;
  const body = {
    from: FRA(), to: [til], reply_to: SVAR_TIL, subject: emne, html, text: tekst,
    headers: { 'List-Unsubscribe': `<${avmeld}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  };
  if (!env.RESEND_API_KEY) {
    console.log(`epostvarsel (lokalt, ikke sendt): «${emne}», ${html.length} tegn HTML`);
    return;
  }
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': idem },
    body: JSON.stringify(body),
  });
  if (r.ok) return;
  const d = await r.json().catch(() => ({}));
  // Samme Idempotency-Key brukt før (innen 24 timer): e-posten er alt sendt
  if (r.status === 409 && /idempotent/.test(d.name || '')) return;
  // For mange kall i sekundet (10 hos Resend): vent og prøv én gang til
  if (r.status === 429 && !/quota/.test(d.name || '') && forsok < 1) {
    await vent(1500);
    return send({ til, emne, html, tekst, nokkel, idem }, forsok + 1);
  }
  throw Object.assign(new Error(`Resend svarte ${r.status} ${d.name || ''}: ${d.message || ''}`), { stopp: r.status === 429 || r.status === 401 || r.status === 403 });
}

// Én bruker: e-posten for perioden, eller ingenting når kontoen ikke har Pro, brukeren ikke har e-post eller ingen
// endringer. Perioden merkes som dekket i alle tilfellene, så brukeren ikke tas med igjen før neste gang.
// kunde er brukeren (raden i epostvarsel og adressen); listen er kontoens (eierens, når brukeren er med i en annen konto).
async function enKunde(kunde, dag) {
  const r = await rad(kunde);
  const konto = await kontoFor(kunde);
  const p = periodeFor(r, dag);
  if (r.av || !p) return 'ikke nå'; // innstillingen ble endret etter utvalget
  const ferdig = sendt => env.MCP_DB.prepare('UPDATE epostvarsel SET dekket_til = ?, sendt = coalesce(?, sendt) WHERE kunde = ?').bind(p.til, sendt, kunde).run();
  if ((await pakkeFor(konto)) !== 'pro') { await ferdig(null); return 'ikke pro'; }
  const epost = (await hentKunde(kunde))?.epost;
  if (!epost) { await ferdig(null); return 'uten adresse'; }
  // Regnes som bruk av overvåkingslisten (overvaking.js), så listen ikke slettes mens kunden får e-posten
  const e = await endringer(env, konto, { fra_dato: p.fra, til_dato: p.til, uten_personnavn: true }, MAKS_LISTE.pro, true);
  if (!e.selskaper?.length) { await ferdig(null); return 'ingen endringer'; }
  const m = lagEpost(e, p, r.nokkel);
  await send({ til: epost, ...m, nokkel: r.nokkel, idem: `epostvarsel-${kunde}-${p.nokkel}` });
  await ferdig(new Date().toISOString());
  return 'sendt';
}

// Cron (index.js). Kundene som følger noe (selv eller gjennom byrået), og de andre brukerne i kontoene deres, som ikke
// har meldt seg av og skal ha e-post i dag:
// daglig på hverdager, ukentlig på dagen de har valgt eller opptil ETTERSLEP dager etter, når perioden ikke er dekket.
// Kunder uten rad i epostvarsel har standarden: hver mandag. Logger bare antall, aldri kunder eller adresser.
export async function sendEpostvarsel(dag = idag()) {
  if (!env.MCP_DB) return;
  if (!env.RESEND_API_KEY && !TEST()) { console.error('epostvarsel: RESEND_API_KEY mangler, ingen e-post sendt'); return; }
  await sikre();
  const w = ukedag(dag), vilkar = [], verdier = [];
  if (w <= 5) {
    vilkar.push("(coalesce(e.frekvens, 'uke') = 'dag' AND (e.dekket_til IS NULL OR e.dekket_til < ?))");
    verdier.push(pluss(dag, -1));
  }
  for (let etter = 0; etter <= ETTERSLEP; etter++) {
    const valgt = ((w - etter - 1 + 7) % 7) + 1;
    if (valgt > 5) continue;
    vilkar.push("(coalesce(e.frekvens, 'uke') = 'uke' AND coalesce(e.dag, 1) = ? AND (e.dekket_til IS NULL OR e.dekket_til < ?))");
    verdier.push(valgt, pluss(dag, -etter - 1));
  }
  if (!vilkar.length) return;
  let kunder;
  try {
    await sikreMedlemmer();
    // Eierne av listene (men ikke en som nå er med i en annen konto), og brukerne som er med i kontoene deres
    const lister = 'SELECT kunde FROM overvaking UNION SELECT kunde FROM overvaking_byraa';
    kunder = (await env.MCP_DB.prepare(`SELECT k.kunde FROM (
        SELECT kunde FROM (${lister}) WHERE kunde NOT IN (SELECT bruker FROM medlemmer WHERE bruker IS NOT NULL)
        UNION SELECT bruker AS kunde FROM medlemmer WHERE bruker IS NOT NULL AND konto IN (${lister})) k
      LEFT JOIN epostvarsel e ON e.kunde = k.kunde WHERE coalesce(e.av, 0) = 0 AND (${vilkar.join(' OR ')}) LIMIT ?`).bind(...verdier, PER_KJORING).all()).results.map(r => r.kunde);
  } catch (e) {
    if (/no such table/.test(e?.message || '')) return; // ingen har brukt overvåkingen ennå
    throw e;
  }
  const telt = {};
  for (const kunde of kunder) {
    try {
      const r = await enKunde(kunde, dag);
      telt[r] = (telt[r] || 0) + 1;
    } catch (e) {
      telt.feil = (telt.feil || 0) + 1;
      console.error('epostvarsel', e?.message || e);
      if (e?.stopp) break; // kvoten eller nøkkelen hos Resend: prøv igjen i neste kjøring
    }
  }
  if (kunder.length) console.log(`epostvarsel ${dag}: ${Object.entries(telt).map(([k, v]) => `${v} ${k}`).join(', ')}`);
}

// ---------- Dashboardet ----------
// GET: innstillingen. POST {pa?: true|false, frekvens?: 'dag'|'uke', dag?: 1–5}: endrer det som er med.
// pro: kunden har Pro nå.
// Innstillingen er brukerens egen (okt.bruker), også i en konto med flere brukere.
export async function epostInnstilling(req, okt, pro) {
  const kunde = String(okt.bruker || okt.kunde);
  const r = await rad(kunde);
  if (req.method === 'POST') {
    const b = await req.json().catch(() => null);
    const gyldig = b && typeof b === 'object' && !Array.isArray(b)
      && (b.pa === undefined || typeof b.pa === 'boolean')
      && (b.frekvens === undefined || FREKVENSER.includes(b.frekvens))
      && (b.dag === undefined || (Number.isInteger(b.dag) && b.dag >= 1 && b.dag <= 5))
      && (b.pa !== undefined || b.frekvens !== undefined || b.dag !== undefined);
    if (!gyldig) return json({ feil: 'Ugyldig forespørsel' }, 400);
    if (b.pa !== undefined) r.av = b.pa ? 0 : 1;
    if (b.frekvens !== undefined) r.frekvens = b.frekvens;
    if (b.dag !== undefined) r.dag = b.dag;
    await env.MCP_DB.prepare('UPDATE epostvarsel SET av = ?, frekvens = ?, dag = ?, endret = ? WHERE kunde = ?')
      .bind(r.av, r.frekvens, r.dag, new Date().toISOString(), kunde).run();
  }
  return json({ pa: !r.av, frekvens: r.frekvens, dag: r.dag, pro, epost: okt.epost || null, sist_sendt: r.sendt || null });
}

// Bare lokalt: den siste e-posten etter innstillingen til innlogget kunde, for å se hvordan den blir
// (?fra=…&til=… for en annen periode)
export async function forhandsvis(okt, url) {
  const kunde = String(okt.kunde), r = await rad(String(okt.bruker || okt.kunde)), p = periodeFor(r, idag(), true);
  const fra = url.searchParams.get('fra'), til = url.searchParams.get('til');
  if (/^\d{4}-\d{2}-\d{2}$/.test(fra || '')) p.fra = fra;
  if (/^\d{4}-\d{2}-\d{2}$/.test(til || '')) p.til = til;
  if (fra || til) Object.assign(p, { uke: null, naar: `${p.fra} – ${p.til} (test)`, periode: `${p.fra} – ${p.til} (test)` });
  const e = await endringer(env, kunde, { fra_dato: p.fra, til_dato: p.til, uten_personnavn: true }, MAKS_LISTE.pro, true);
  if (!e.selskaper?.length) return new Response(`Ingen endringer ${p.fra}–${p.til}`, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  const m = lagEpost(e, p, r.nokkel);
  return url.searchParams.get('tekst')
    ? new Response(`Emne: ${m.emne}\n\n${m.tekst}`, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
    : new Response(m.html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

// ---------- Avmeldingen ----------
const CSP = "default-src 'none'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'";
const side = (tittel, innhold, status = 200) => new Response(`<!doctype html>
<html lang="nb"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(tittel)} – Kløver</title><meta name="robots" content="noindex">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400;500;600;700&amp;display=swap"><link rel="stylesheet" href="/stil.css"></head>
<body><div class="inn"><main class="inn-hoved"><div class="inn-boks">
<a class="logo" href="https://kloverdata.no/">${LOGO}Kløver</a>
<h1>${esc(tittel)}</h1>${innhold}
</div></main></div></body></html>`, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': CSP, 'Referrer-Policy': 'no-referrer' } });

// GET viser en knapp (lenkesjekkere i e-postprogrammer åpner lenker, og skal ikke melde av). POST melder av.
export async function avmeld(req, url) {
  const t = url.searchParams.get('t') || '';
  const lenke = `<p><a class="knapp" href="${esc(DASH())}/#/overvaking">Til Kløver Dashboard</a></p>`;
  if (!/^[a-f0-9]{32}$/.test(t)) return side('Lenken virker ikke', '<p>Lenken for å melde av e-posten er ikke riktig. Du kan slå av e-posten under Overvåking i Kløver Dashboard.</p>' + lenke, 400);
  await sikre();
  const r = await env.MCP_DB.prepare('SELECT av FROM epostvarsel WHERE nokkel = ?').bind(t).first();
  if (!r) return side('Lenken virker ikke', '<p>Fant ikke e-posten lenken hører til. Du kan slå av e-posten under Overvåking i Kløver Dashboard.</p>' + lenke, 404);
  const pa = '<p>Du får ikke lenger e-posten med endringer i selskapene du følger. Du kan slå den på igjen under Overvåking i Kløver Dashboard.</p>';
  if (req.method === 'POST') {
    await env.MCP_DB.prepare('UPDATE epostvarsel SET av = 1, endret = ? WHERE nokkel = ?').bind(new Date().toISOString(), t).run();
    if ((await req.text().catch(() => '')).includes('List-Unsubscribe=One-Click')) return new Response(null, { status: 200 });
    return side('Du er meldt av', pa + lenke);
  }
  if (r.av) return side('Du er meldt av', pa + lenke);
  return side('Meld av e-posten med endringer', `<p>Vil du slutte å få e-posten med endringer i selskapene du følger? Overvåkingslisten blir som den er. Du kan også velge hvor ofte e-posten kommer, under Overvåking i Kløver Dashboard.</p>
<form method="post" action="/api/epost/avmeld?t=${t}"><button type="submit" class="knapp svart">Meld meg av</button></form>`);
}
