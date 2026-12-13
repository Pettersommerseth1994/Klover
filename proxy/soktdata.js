// «Mest søkt på» i søket på nettsiden: selskaper og personer som er åpnet fra søket minst MEST_MIN ganger.
// Tabellen sokt ligger i «klover-eiere» (EU), siden den har person-ID-er. Den slettes ikke når eierdataene bygges på
// nytt (scripts/bygg_eierdatabase.py), og lages her første gang noe telles. Bare ID-en, antallet og datoen for siste
// gang lagres, ikke hvem som søkte eller hva som ble skrevet. Skjulte personer telles ikke og vises ikke.
import { many, skjulte, sted } from './eierdata.js';

export const MEST_MIN = 500;
const ANTALL = 10;
const GYLDIG = /^(\d{9}|[pf][0-9a-f]{12})$/;
const LAG = [
  'CREATE TABLE IF NOT EXISTS sokt (id TEXT PRIMARY KEY, n INTEGER NOT NULL, sist TEXT NOT NULL) WITHOUT ROWID',
  'CREATE INDEX IF NOT EXISTS sokt_n ON sokt (n)',
];
const mangler = e => /no such table/i.test(String(e?.message || e));

// Ett treff er åpnet fra søket
export async function tellSok(env, id) {
  if (!GYLDIG.test(id) || (await skjulte(env)).has(id)) return false;
  const opp = env.EIERE.prepare('INSERT INTO sokt (id, n, sist) VALUES (?, 1, ?) ON CONFLICT (id) DO UPDATE SET n = n + 1, sist = excluded.sist')
    .bind(id, new Date().toISOString().slice(0, 10));
  try {
    await opp.run();
  } catch (e) {
    if (!mangler(e)) throw e;
    await env.EIERE.batch(LAG.map(s => env.EIERE.prepare(s)));
    await opp.run();
  }
  return true;
}

// Navn, selskapsform og poststed fra Enhetsregisteret, for alle selskapene i ett kall
async function selskaper(org) {
  const r = await fetch(`https://data.brreg.no/enhetsregisteret/api/enheter?organisasjonsnummer=${org.join(',')}&size=${org.length}`,
    { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error(`Enhetsregisteret svarte ${r.status}`);
  const d = await r.json();
  return Object.fromEntries((d?._embedded?.enheter || []).map(e =>
    [e.organisasjonsnummer, [e.navn, e.organisasjonsform?.kode || '', (e.forretningsadresse || e.postadresse)?.poststed || '']]));
}

// Listen, med de mest søkte først. Selskaper: ['c', orgnr, navn, selskapsform, poststed]. Personer: ['p', id, navn,
// fødselsår, sted]. Antallet sendes ikke med: nettsiden viser bare tall fra registrene.
export async function mestSokt(env) {
  let rader;
  try {
    ({ results: rader } = await env.EIERE.prepare('SELECT id FROM sokt WHERE n >= ? ORDER BY n DESC LIMIT ?').bind(MEST_MIN, ANTALL + 5).all());
  } catch (e) {
    if (mangler(e)) return { liste: [] };
    throw e;
  }
  const hid = await skjulte(env);
  const ids = rader.map(r => r.id).filter(id => !hid.has(id));
  const pers = ids.filter(id => !/^\d/.test(id)), org = ids.filter(id => /^\d{9}$/.test(id));
  const [p, s] = await Promise.all([pers.length ? many(env, 'eierskap', 'id', pers) : {}, org.length ? selskaper(org) : {}]);
  const liste = ids.map(id => (p[id]?.i ? ['p', id, p[id].i[1], p[id].i[2] || '', sted(p[id].i[3])] : s[id] ? ['c', id, ...s[id]] : null))
    .filter(Boolean).slice(0, ANTALL);
  return { liste };
}
