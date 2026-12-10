// Profilen til kunden i dashboardet: firmanavn, navn og rolle (spørres om ved første innlogging), og logoen øverst på
// firmarapporten (Kløvers, kundens egen eller ingen). Ligger i D1-tabellen profiler, én rad per kunde.
// I en konto med flere brukere (brukere.js) er firmanavnet og logoen felles og ligger på eierens rad, mens navnet og
// rollen er hver brukers egne og ligger på brukerens rad.
//   GET  /api/profil   { firma, navn, rolle, logo, rapportlogo, spurt }
//   POST /api/profil   { firma?, navn?, rolle?, logo?, rapportlogo?, spurt? }. Felt som ikke er med, endres ikke.
//                      logo: et PNG- eller JPEG-bilde som data-adresse (dashboardet gjør det mindre først), eller null for å fjerne det.
//                      spurt: true når kunden har svart på eller hoppet over spørsmålene ved første innlogging.
import { env } from 'cloudflare:workers';

export const RAPPORTLOGO = ['klover', 'egen', 'uten'];
// Logoen lagres som data-adresse. Dashboardet skalerer den ned til høyst 600 × 240 punkter før den sendes.
const MAKS_LOGO = 300_000;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

let tabell = null;
const sikre = () => (tabell ??= env.MCP_DB.prepare(`CREATE TABLE IF NOT EXISTS profiler (kunde TEXT PRIMARY KEY, firma TEXT, navn TEXT, rolle TEXT, logo TEXT,
  rapportlogo TEXT NOT NULL DEFAULT 'klover', spurt TEXT, endret TEXT NOT NULL) WITHOUT ROWID`).run().catch(e => { tabell = null; throw e; }));

const tom = { firma: null, navn: null, rolle: null, logo: null, rapportlogo: 'klover', spurt: false };
export async function hentProfil(kunde) {
  await sikre();
  const r = await env.MCP_DB.prepare('SELECT firma, navn, rolle, logo, rapportlogo, spurt FROM profiler WHERE kunde = ?').bind(String(kunde)).first();
  return r ? { firma: r.firma, navn: r.navn, rolle: r.rolle, logo: r.logo, rapportlogo: RAPPORTLOGO.includes(r.rapportlogo) ? r.rapportlogo : 'klover', spurt: !!r.spurt } : { ...tom };
}

// Tekstfeltene: trimmet, uten kontrolltegn, høyst n tegn. Tom tekst blir null.
const tekst = (v, n) => {
  const t = String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
  return t || null;
};
// Bare PNG og JPEG, og innholdet må faktisk være det bildet adressen sier (de første bytene)
function sjekkLogo(v) {
  if (v === null || v === '') return null;
  const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(v));
  if (!m || v.length > MAKS_LOGO) throw new Error('Logoen må være et PNG- eller JPEG-bilde på høyst 200 kB.');
  const b = Uint8Array.from(atob(m[2].slice(0, 16)), c => c.charCodeAt(0));
  const png = b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47, jpg = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (!(m[1] === 'png' ? png : jpg)) throw new Error('Logoen må være et PNG- eller JPEG-bilde.');
  return v;
}

const FELLES = ['firma', 'logo', 'rapportlogo'];
const lagre = (kunde, p, naa) => env.MCP_DB.prepare(`INSERT INTO profiler VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(kunde) DO UPDATE SET firma = excluded.firma, navn = excluded.navn,
    rolle = excluded.rolle, logo = excluded.logo, rapportlogo = excluded.rapportlogo, spurt = excluded.spurt, endret = excluded.endret`)
  .bind(String(kunde), p.firma, p.navn, p.rolle, p.logo, p.rapportlogo, p.spurt ? naa : null, naa).run();

// kunde: kontoen. person: den som er logget inn (eieren eller en av de andre brukerne).
export async function profil(req, kunde, person = kunde) {
  kunde = String(kunde); person = String(person);
  const felles = kunde !== person;
  const les = async () => {
    const p = await hentProfil(person);
    if (!felles) return p;
    const k = await hentProfil(kunde);
    return { ...p, firma: k.firma, logo: k.logo, rapportlogo: k.rapportlogo };
  };
  if (req.method === 'GET') return json(await les());
  if (req.method !== 'POST') return json({ feil: 'Ikke tillatt' }, 405);
  if (!(req.headers.get('Content-Type') || '').startsWith('application/json')) return json({ feil: 'Bare JSON' }, 415);
  const b = await req.json().catch(() => null);
  if (!b || typeof b !== 'object' || Array.isArray(b)) return json({ feil: 'Ugyldig forespørsel' }, 400);
  const p = await les();
  try {
    if ('firma' in b) p.firma = tekst(b.firma, 120);
    if ('navn' in b) p.navn = tekst(b.navn, 100);
    if ('rolle' in b) p.rolle = tekst(b.rolle, 60);
    if ('logo' in b) p.logo = sjekkLogo(b.logo);
    if ('rapportlogo' in b) {
      if (!RAPPORTLOGO.includes(b.rapportlogo)) return json({ feil: 'Velg Kløvers logo, din egen eller ingen logo.' }, 400);
      p.rapportlogo = b.rapportlogo;
    }
    if (b.spurt === true) p.spurt = true;
  } catch (e) {
    return json({ feil: e.message }, 400);
  }
  // Egen logo krever at det er lastet opp en. Fjernes logoen, brukes Kløvers igjen.
  if (p.rapportlogo === 'egen' && !p.logo) p.rapportlogo = 'klover';
  const naa = new Date().toISOString();
  if (!felles) await lagre(kunde, p, naa);
  else {
    // Navnet og rollen på brukerens egen rad, firmanavnet og logoen på eierens
    await lagre(person, { ...(await hentProfil(person)), navn: p.navn, rolle: p.rolle, spurt: p.spurt }, naa);
    if (FELLES.some(f => f in b)) await lagre(kunde, { ...(await hentProfil(kunde)), firma: p.firma, logo: p.logo, rapportlogo: p.rapportlogo }, naa);
  }
  return json(p);
}
