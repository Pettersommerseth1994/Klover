// Flere brukere på én konto (Pro). Eieren av abonnementet inviterer opptil to kolleger med e-postadressen, og de blir
// med når de logger inn med den adressen (innloggingen hos Clerk har bekreftet at adressen er deres).
//
// Kontoen er eierens kunde-ID. Alt som hører til kontoen, er felles for brukerne: abonnementet, overvåkingslisten,
// kundekontrollrapportene, de lagrede segmentene, firmanavnet og logoen. Hver bruker har sitt eget: navn og rolle,
// innloggingene og Claude-koblingene (høyst tre av hver, enheter.js), døgngrensene (verktoy.js) og e-posten med endringer.
// Bare eieren kan endre abonnementet og invitere eller fjerne brukere. De andre har tilgang bare så lenge kontoen har Pro.
//
// Tabellen medlemmer i MCP_DB: én rad per invitert e-postadresse, med kontoen, og brukeren (kunde-ID) når invitasjonen
// er tatt imot. En adresse kan bare være med i én konto, og en bruker med eget abonnement kan ikke være med i en annen.
//
//   GET  /api/konto/brukere                 eieren: brukerne og invitasjonene. Andre: hvem som eier kontoen.
//   POST /api/konto/brukere {epost}         eieren inviterer (Pro). E-posten sendes gjennom Resend.
//   POST /api/konto/brukere {send: epost}   eieren sender invitasjonen på nytt (til en som ikke har logget inn ennå)
//   POST /api/konto/brukere {fjern: epost}  eieren fjerner en bruker eller invitasjon, og brukeren logges ut overalt
//   POST /api/konto/brukere {forlat: true}  en bruker går ut av kontoen, og logges ut overalt
import { env } from 'cloudflare:workers';
import { hentKunde, harLopende } from './betaling.js';
import { harTilgang, pakkeNaa } from './abonnementsregel.js';
import { listOkter, slettOkt, listKoblinger, fjernKobling } from './enheter.js';
import { hentProfil } from './profil.js';

export const MAKS_BRUKERE = 3; // eieren og to til
const INVITASJONER_PER_DOGN = 10;
const DASH = () => env.DASHBOARD_URL || 'https://dashboard.kloverdata.no';
const FRA = () => env.EPOST_FRA || 'Kløver <varsel@kloverdata.no>';
const AVSENDER = 'Kløver · Pesom Holding AS, Agathe Grøndahls gate 46, 0478 Oslo';
const TEST = () => env.TESTINNLOGGING === '1';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const norm = e => String(e || '').trim().toLowerCase();
const EPOST = /^[^\s@<>"]{1,64}@[^\s@<>"]+\.[^\s@<>"]{2,}$/;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

let tabell = null;
const sikre = () => (tabell ??= env.MCP_DB.batch([
  env.MCP_DB.prepare('CREATE TABLE IF NOT EXISTS medlemmer (epost TEXT PRIMARY KEY, konto TEXT NOT NULL, bruker TEXT, invitert TEXT NOT NULL, akseptert TEXT) WITHOUT ROWID'),
  env.MCP_DB.prepare('CREATE INDEX IF NOT EXISTS medlemmer_konto ON medlemmer (konto)'),
  env.MCP_DB.prepare('CREATE UNIQUE INDEX IF NOT EXISTS medlemmer_bruker ON medlemmer (bruker)'),
]).catch(e => { tabell = null; throw e; }));
export const sikreMedlemmer = () => sikre();

// Kontoen en person bruker: eierens kunde-ID når personen er med i en annen konto, ellers personens egen.
// Med e-posten tas en ventende invitasjon imot her (ved innloggingen), så sant personen ikke har et eget abonnement.
export async function kontoFor(person, epost) {
  const p = String(person || '');
  if (!p || !env.MCP_DB) return p;
  await sikre();
  const med = await env.MCP_DB.prepare('SELECT konto FROM medlemmer WHERE bruker = ?').bind(p).first();
  if (med) return String(med.konto);
  const e = norm(epost);
  if (!e) return p;
  const inv = await env.MCP_DB.prepare('SELECT konto FROM medlemmer WHERE epost = ? AND bruker IS NULL').bind(e).first();
  if (!inv || String(inv.konto) === p || (await harLopende(p))) return p;
  const r = await env.MCP_DB.prepare('UPDATE medlemmer SET bruker = ?, akseptert = ? WHERE epost = ? AND bruker IS NULL')
    .bind(p, new Date().toISOString(), e).run();
  return r.meta?.changes ? String(inv.konto) : p;
}

// Tilgang for en person i en konto: eieren har tilgang med Basis eller Pro, de andre brukerne bare med Pro
export const tilgangI = (abo, konto, person) => (String(person || konto) === String(konto) ? harTilgang(abo) : pakkeNaa(abo) === 'pro');

// Brukerne i en konto (uten eieren), med navnet fra profilen og når de sist logget inn
export async function brukere(konto) {
  await sikre();
  const { results } = await env.MCP_DB.prepare('SELECT epost, bruker, invitert, akseptert FROM medlemmer WHERE konto = ? ORDER BY invitert').bind(String(konto)).all();
  return Promise.all(results.map(async r => {
    const [k, p] = r.bruker ? await Promise.all([hentKunde(r.bruker).catch(() => null), hentProfil(r.bruker).catch(() => null)]) : [null, null];
    return { epost: r.epost, med: !!r.bruker, navn: p?.navn || null, rolle: p?.rolle || null, invitert: r.invitert, akseptert: r.akseptert, sist_inne: k?.sist_inne || null };
  }));
}

// Logger ut en bruker overalt: innloggingene i dashboardet og Claude-koblingene
async function loggUt(bruker) {
  const [okter, koblinger] = await Promise.all([listOkter(bruker).catch(() => []), listKoblinger(bruker).catch(() => [])]);
  await Promise.all([...okter.map(o => slettOkt(bruker, o.id)), ...koblinger.map(g => fjernKobling(bruker, g.id))]);
}

// Høyst INVITASJONER_PER_DOGN e-poster med invitasjon per konto i døgnet, så ingen kan sende mange
async function innenforDogn(konto) {
  const n = `inv:${konto}:${new Date().toISOString().slice(0, 10)}`;
  const brukt = Number(await env.OAUTH_KV.get(n)) || 0;
  if (brukt >= INVITASJONER_PER_DOGN) return false;
  await env.OAUTH_KV.put(n, String(brukt + 1), { expirationTtl: 2 * 86400 });
  return true;
}

// E-posten med invitasjonen. Den går gjennom Resend (som e-posten med endringer), så den har bare det som trengs:
// hvem som inviterer, og lenken til innloggingen. Lokalt uten nøkkel logges bare emnet.
export function lagInvitasjon(til, fra) {
  const hvem = fra.navn ? `${fra.navn}${fra.firma ? ` i ${fra.firma}` : ''}` : fra.firma || fra.epost;
  const emne = `${hvem} har invitert deg til Kløver`;
  const inn = `${DASH()}/logg-inn`;
  const F = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  const avsnitt = [
    `${hvem} har invitert deg til å bruke Kløver-kontoen ${fra.firma ? `til ${fra.firma}` : 'sin'}. Kløver samler opplysninger om norske selskaper fra de offentlige registrene, i Kløver Dashboard og i Claude.`,
    'Dere deler overvåkingslisten, kundekontrollrapportene og de lagrede segmentene.',
    `Logg inn med denne e-postadressen (${til}) for å bli med. Du får en kode på e-post, og trenger ikke passord.`,
  ];
  const html = `<!doctype html>
<html lang="nb"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(emne)}</title></head>
<body style="margin:0;padding:0;background:#F7F6F1">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F7F6F1"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FEFDFA;border:1px solid #e3e3e3;border-radius:12px">
<tr><td style="padding:26px 28px;${F}">
  <div style="font-weight:700;font-size:16px;color:#111">Kløver</div>
  <h1 style="margin:18px 0 12px;font-size:22px;line-height:1.25;color:#111">${esc(emne)}</h1>
  ${avsnitt.map(t => `<p style="margin:0 0 10px;color:#333;font-size:15px;line-height:1.5">${esc(t)}</p>`).join('')}
  <p style="margin:18px 0 0"><a href="${esc(inn)}" style="display:inline-block;background:#111;color:#fff;padding:11px 18px;border-radius:8px;text-decoration:none;font-weight:600;font-size:14px">Logg inn i Kløver Dashboard</a></p>
</td></tr>
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px"><tr><td style="padding:16px 28px;${F};color:#6b6f76;font-size:12px;line-height:1.5">
  <p style="margin:0 0 6px">Kjenner du ikke til dette, kan du se bort fra e-posten. Du blir bare med hvis du logger inn.</p>
  <p style="margin:0">${esc(AVSENDER)}</p>
</td></tr></table>
</td></tr></table>
</body></html>`;
  const tekst = [emne, '', ...avsnitt, '', `Logg inn i Kløver Dashboard: ${inn}`, '', 'Kjenner du ikke til dette, kan du se bort fra e-posten. Du blir bare med hvis du logger inn.', AVSENDER].join('\n');
  return { emne, html, tekst };
}

async function sendInvitasjon(til, fra) {
  const m = lagInvitasjon(til, fra);
  if (!env.RESEND_API_KEY) {
    if (!TEST()) throw new Error('RESEND_API_KEY mangler');
    console.log(`invitasjon (lokalt, ikke sendt): «${m.emne}»`);
    return;
  }
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FRA(), to: [til], reply_to: 'kontakt@kloverdata.no', subject: m.emne, html: m.html, text: m.tekst }),
  });
  if (!r.ok) {
    // Hele svaret logges (uten adressen), så det går an å se hvorfor, for eksempel et domene som ikke er godkjent
    const tekst = (await r.text().catch(() => '')).slice(0, 300);
    throw new Error(`Resend svarte ${r.status}: ${tekst}`);
  }
  console.log(`invitasjon sendt (${r.status})`);
}

// Sender invitasjonen og svarer med kortet. Feiler e-posten, er invitasjonen likevel lagret, og eieren får beskjed.
async function sendOgSvar(svar, konto, okt, e) {
  const p = await hentProfil(konto).catch(() => null);
  try {
    await sendInvitasjon(e, { navn: p?.navn || null, firma: p?.firma || null, epost: okt.epost || null });
  } catch (x) {
    console.error('invitasjon', x?.message || x);
    return svar({ varsel: `Invitasjonen er lagret, men e-posten ble ikke sendt. Prøv «Send invitasjonen på nytt» om litt, eller be kollegaen logge inn på ${DASH().replace(/^https?:\/\//, '')} med ${e}.` });
  }
  return svar({ sendt: e });
}

// ---------- Dashboardet ----------
// okt: { kunde (kontoen), bruker (personen), epost }. pro: kontoen har Pro nå.
export async function brukereRute(req, okt, pro) {
  const konto = String(okt.kunde), person = String(okt.bruker || okt.kunde), eier = konto === person;
  await sikre();
  const svar = async (ekstra = {}) => {
    if (!eier) {
      const [k, p] = await Promise.all([hentKunde(konto).catch(() => null), hentProfil(konto).catch(() => null)]);
      return json({ eier: false, konto: { epost: k?.epost || null, navn: p?.navn || null, firma: p?.firma || null }, ...ekstra });
    }
    return json({ eier: true, pro, maks: MAKS_BRUKERE, brukere: await brukere(konto), ...ekstra });
  };
  if (req.method === 'GET') return svar();
  if (req.method !== 'POST') return json({ feil: 'Ikke tillatt' }, 405);
  if (!(req.headers.get('Content-Type') || '').startsWith('application/json')) return json({ feil: 'Bare JSON' }, 415);
  const b = await req.json().catch(() => null);
  if (!b || typeof b !== 'object' || Array.isArray(b)) return json({ feil: 'Ugyldig forespørsel' }, 400);

  // En bruker går ut av kontoen
  if (b.forlat === true) {
    if (eier) return json({ feil: 'Du eier kontoen. Si opp abonnementet i stedet.' }, 400);
    await env.MCP_DB.prepare('DELETE FROM medlemmer WHERE konto = ? AND bruker = ?').bind(konto, person).run();
    await loggUt(person);
    return json({ ok: true, innlogget: false });
  }
  if (!eier) return json({ feil: 'Bare den som eier kontoen, kan invitere og fjerne brukere.' }, 403);

  // Send invitasjonen på nytt (bare til en som ikke har logget inn ennå, og innenfor grensen per døgn)
  if (typeof b.send === 'string') {
    const e = norm(b.send);
    const r = await env.MCP_DB.prepare('SELECT bruker FROM medlemmer WHERE konto = ? AND epost = ?').bind(konto, e).first();
    if (!r) return json({ feil: 'Fant ikke invitasjonen.' }, 400);
    if (r.bruker) return json({ feil: 'Kollegaen har allerede logget inn og er med i kontoen.' }, 400);
    if (!pro) return json({ feil: 'Flere brukere er med i Pro.', pro: true }, 403);
    if (!(await innenforDogn(konto))) return json({ feil: 'Du har sendt mange invitasjoner i dag. Prøv igjen i morgen.' }, 429);
    return sendOgSvar(svar, konto, okt, e);
  }

  if (typeof b.fjern === 'string') {
    const e = norm(b.fjern);
    const r = await env.MCP_DB.prepare('SELECT bruker FROM medlemmer WHERE konto = ? AND epost = ?').bind(konto, e).first();
    if (!r) return json({ feil: 'Fant ikke brukeren.' }, 400);
    await env.MCP_DB.prepare('DELETE FROM medlemmer WHERE konto = ? AND epost = ?').bind(konto, e).run();
    if (r.bruker) await loggUt(String(r.bruker));
    return svar();
  }

  const e = norm(b.epost);
  if (!e || e.length > 254 || !EPOST.test(e)) return json({ feil: 'Skriv inn en gyldig e-postadresse.' }, 400);
  if (!pro) return json({ feil: 'Flere brukere er med i Pro.', pro: true }, 403);
  if (e === norm(okt.epost)) return json({ feil: 'Det er din egen e-postadresse. Du er allerede med som eier.' }, 400);
  const finnes = await env.MCP_DB.prepare('SELECT konto FROM medlemmer WHERE epost = ?').bind(e).first();
  if (finnes && String(finnes.konto) === konto) return json({ feil: 'Denne e-postadressen er allerede invitert.' }, 400);
  const antall = (await env.MCP_DB.prepare('SELECT count(*) AS n FROM medlemmer WHERE konto = ?').bind(konto).first())?.n || 0;
  if (antall >= MAKS_BRUKERE - 1) return json({ feil: `Pro har plass til ${MAKS_BRUKERE} brukere: deg og ${MAKS_BRUKERE - 1} til. Fjern en før du inviterer en ny.` }, 400);
  // En adresse kan bare være med i én konto, og ikke ha et eget abonnement som løper
  const egne = (await env.MCP_DB.prepare('SELECT id FROM kunder WHERE lower(epost) = ?').bind(e).all()).results;
  const harEget = (await Promise.all(egne.map(k => harLopende(k.id).catch(() => false)))).some(Boolean);
  if (finnes || harEget) return json({ feil: 'Denne e-postadressen kan ikke inviteres, fordi den allerede er med i en annen Kløver-konto eller har sitt eget abonnement. Den kan bare være med i én konto.' }, 400);
  if (!(await innenforDogn(konto))) return json({ feil: 'Du har sendt mange invitasjoner i dag. Prøv igjen i morgen.' }, 429);

  await env.MCP_DB.prepare('INSERT INTO medlemmer (epost, konto, invitert) VALUES (?, ?, ?)').bind(e, konto, new Date().toISOString()).run();
  return sendOgSvar(svar, konto, okt, e);
}
