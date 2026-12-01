// Segmentering: finn virksomheter etter bransje, område, selskapsform, omsetning, driftsresultat, ansatte og om de har
// telefon, e-post, postadresse eller nettside. Fra tabellen segment i «klover-mcp» (scripts/bygg_segment.py).
// Svarene viser bare om kontaktopplysningene finnes; selve opplysningene står på selskapssiden.
// Brukes av nettsiden (GET /segment) og av MCP-verktøyet segmentering.
//
// D1 tar betalt per lest rad, og tabellen har over en million rader. Derfor:
// - sorteringen følger indeksene, så en side leser bare radene som vises
// - tellingen stopper ved MAKS_TELLING, og svaret sier da «over 10 000»
// - antallet for de vanligste visningene (hele landet, fylke, bransje og kommune) er regnet ut hver natt
// - når et søk gir mange treff, går databasen gjennom sorteringsindeksen og plukker treffene i stedet for å sortere alle
import { FYLKER, MAKS_TELLING } from './topplister.js';

const MAKS_SIDE = 40, MAKS_N = 50;
// NULL kommer sist ved DESC i SQLite, så virksomheter uten tall havner nederst
const SORT = {
  rev: 'rev DESC, orgnr DESC', op: 'op DESC, orgnr DESC', ans: 'ans DESC, orgnr DESC',
  navn: 'navn, orgnr', nyeste: 'stiftet DESC, orgnr DESC',
};
const LISTER = {
  nace: [v => /^\d{2}(\.\d{1,3})?$/.test(v), 20],
  bransje: [v => /^[A-S]$/.test(v), 19],
  fylke: [v => FYLKER.includes(v), 15],
  kommune: [v => /^\d{4}$/.test(v), 400],
  form: [v => /^[A-ZÆØÅ]{2,5}$/.test(v), 20],
};
const TALL = ['rev_min', 'rev_max', 'op_min', 'op_max', 'ans_min', 'ans_max'];
const FLAGG = ['tlf', 'epost', 'post', 'web', 'regnskap'];
const DATO = /^\d{4}(-\d{2}(-\d{2})?)?$/;
const FYLKE_AV_KNR = { '03': 'Oslo', 31: 'Østfold', 32: 'Akershus', 33: 'Buskerud', 34: 'Innlandet', 39: 'Vestfold', 40: 'Telemark',
  42: 'Agder', 11: 'Rogaland', 46: 'Vestland', 15: 'Møre og Romsdal', 50: 'Trøndelag', 18: 'Nordland', 55: 'Troms', 56: 'Finnmark' };

// Gjør søket om til en fast form: bare kjente parametere med gyldige verdier, i fast rekkefølge. Nettsidens Worker
// bruker den som nøkkel i mellomlageret, så ukjente parametere eller en annen rekkefølge ikke gir et nytt databasesøk.
export function normaliser(q) {
  const ut = new URLSearchParams();
  for (const [k, [gyldig, maks]] of Object.entries(LISTER)) {
    const v = [...new Set((q.get(k) || '').split(',').map(x => x.trim()).filter(gyldig))].sort().slice(0, maks);
    if (v.length) ut.set(k, v.join(','));
  }
  for (const k of TALL) {
    const v = (q.get(k) || '').trim();
    if (v !== '' && isFinite(+v)) ut.set(k, String(+v));
  }
  for (const k of ['stiftet_min', 'stiftet_max']) if (DATO.test(q.get(k) || '')) ut.set(k, q.get(k));
  for (const k of FLAGG) if (q.get(k) === '1') ut.set(k, '1');
  // aktiv: 1 (standard) bare aktive, 0 alle, «inaktiv» bare konkurs, tvangsavvikling og avvikling
  if (['0', 'inaktiv'].includes(q.get('aktiv'))) ut.set('aktiv', q.get('aktiv'));
  if (SORT[q.get('sort')] && q.get('sort') !== 'rev') ut.set('sort', q.get('sort'));
  ut.set('n', String(Math.min(Math.max(Math.trunc(+q.get('n')) || 25, 1), MAKS_N)));
  ut.set('side', String(Math.min(Math.max(Math.trunc(+q.get('side')) || 0, 0), MAKS_SIDE - 1)));
  return ut;
}

// Stiftelsesdato som år, år-måned eller hel dato; «til» tar med hele året eller måneden
const dato = (v, til) => (v.length === 4 ? v + (til ? '-12-31' : '-01-01') : v.length === 7 ? v + (til ? '-31' : '-01') : v);
// En næringskode som prefiks blir et intervall, så indeksen kan brukes: «56.1» gir fra «56.1» til «56.2»
const etter = k => k.slice(0, -1) + String.fromCharCode(k.charCodeAt(k.length - 1) + 1);

// Metadataene og de ferdig opptalte antallene endres bare om natten, så de holdes i minnet i ti minutter
let minne = null;
async function metadata(db) {
  if (minne && Date.now() - minne.t < 600000) return minne;
  const { results } = await db.prepare("SELECT k, v FROM segment_meta WHERE k IN ('meta', 'antall')").all();
  const m = Object.fromEntries(results.map(r => [r.k, JSON.parse(r.v)]));
  return (minne = { t: Date.now(), meta: m.meta ?? null, antall: m.antall ?? null });
}

// Antallet når søket bare har aktive virksomheter i ett fylke, én bransje og/eller én kommune (se bygg_segment.py)
function ferdigTalt(q, antall) {
  if (!antall || [...q.keys()].some(k => !['fylke', 'bransje', 'kommune', 'n', 'side', 'sort'].includes(k))) return null;
  const [b, f, k] = ['bransje', 'fylke', 'kommune'].map(x => q.get(x));
  if ([b, f, k].some(v => v?.includes(',')) || (b && k)) return null;
  return antall[[b && `b:${b}`, f && `f:${f}`, k && `k:${k}`].filter(Boolean).join('|')] ?? null;
}

// Anslått antall treff ut fra andelen i hvert filter, som om filtrene var uavhengige. null når søket har filtre som
// ikke kan anslås (intervaller, næringskode, status).
const ANSLAG_UTEN = ['nace', 'rev_min', 'rev_max', 'op_min', 'op_max', 'ans_min', 'ans_max', 'stiftet_min', 'stiftet_max', 'aktiv', 'regnskap'];
function anslag(q, antall) {
  const N = antall?.[''];
  if (!N || ANSLAG_UTEN.some(k => q.has(k))) return null;
  const deler = [];
  for (const [p, n] of [['bransje', 'b'], ['fylke', 'f'], ['kommune', 'k'], ['form', 'o']]) {
    if (q.has(p) && !(p === 'fylke' && q.has('kommune'))) deler.push(q.get(p).split(',').reduce((s, v) => s + (antall[`${n}:${v}`] || 0), 0));
  }
  for (const x of ['tlf', 'epost', 'post', 'web']) if (q.has(x)) deler.push(antall[`x:${x}`] || 0);
  return deler.reduce((a, n) => (a * n) / N, N);
}
// Med minst så mange treff er det billigere å gå gjennom sorteringsindeksen og plukke treffene (omtrent 25 rader per
// andel av tabellen) enn å hente alle treffene og sortere dem. Bare for navn, som alle har: omsetning, ansatte og
// stiftelsesdato mangler for mange (for eksempel de fleste enkeltpersonforetak), og da kan gjennomgangen bli lang.
const MANGE_TREFF = 20000, PLUKK = ['navn'];

export async function segment(sok, env) {
  if (!env.MCP_DB) return { feil: 'Segmenteringen er ikke tilgjengelig' };
  const q = normaliser(sok);
  const w = [], b = [];
  const verdier = k => (q.get(k) || '').split(',').filter(Boolean);
  const { meta, antall } = await metadata(env.MCP_DB);
  // Mange treff: listen bruker sorteringsindeksen. «+» foran kolonnen hindrer databasen i å bruke indeksen for filteret.
  const pluss = PLUKK.includes(q.get('sort')) && (anslag(q, antall) ?? 0) >= MANGE_TREFF ? '+' : '';
  // Én verdi gir «=», så indeksen også kan brukes til sorteringen. wl er vilkårene for listen, w for tellingen.
  const wl = [];
  const iListe = (kol, v) => {
    if (v.length === 1) { w.push(`${kol} = ?`); wl.push(`${pluss}${kol} = ?`); b.push(v[0]); }
    else if (v.length) { w.push(`${kol} IN (SELECT value FROM json_each(?))`); wl.push(`${pluss}${kol} IN (SELECT value FROM json_each(?))`); b.push(JSON.stringify(v)); }
  };
  const vilkar = sql => { w.push(sql); wl.push(sql); };
  const nace = verdier('nace');
  if (nace.length) { vilkar(`(${nace.map(() => '(nace >= ? AND nace < ?)').join(' OR ')})`); for (const k of nace) b.push(k, etter(k)); }
  // Fylket følger av de to første sifrene i kommunenummeret (som i bygg_segment.py). Med kommune trengs ikke fylket i
  // spørringen, og databasen bruker da kommuneindeksen i stedet for å gå gjennom hele fylket.
  let fylker = verdier('fylke'), kommuner = verdier('kommune');
  const iFylket = kommuner.filter(k => fylker.includes(FYLKE_AV_KNR[k.slice(0, 2)]));
  if (fylker.length && iFylket.length) { kommuner = iFylket; fylker = []; }
  iListe('seksjon', verdier('bransje'));
  iListe('fylke', fylker);
  iListe('knr', kommuner);
  iListe('form', verdier('form'));
  for (const [k, kol] of [['rev', 'rev'], ['op', 'op'], ['ans', 'coalesce(ans, 0)']]) {
    if (q.has(k + '_min')) { vilkar(`${kol} >= ?`); b.push(+q.get(k + '_min')); }
    if (q.has(k + '_max')) { vilkar(`${kol} <= ?`); b.push(+q.get(k + '_max')); }
  }
  if (q.has('stiftet_min')) { vilkar('stiftet >= ?'); b.push(dato(q.get('stiftet_min'))); }
  if (q.has('stiftet_max')) { vilkar('stiftet <= ?'); b.push(dato(q.get('stiftet_max'), true)); }
  for (const k of ['tlf', 'epost', 'post', 'web']) if (q.has(k)) vilkar(`${k} = 1`);
  if (q.get('aktiv') === 'inaktiv') vilkar('status IS NOT NULL');
  else if (!q.has('aktiv')) vilkar('status IS NULL');
  if (q.has('regnskap')) vilkar('rev IS NOT NULL');
  const hvor = w.length ? `WHERE ${w.join(' AND ')}` : '', hvorListe = wl.length ? `WHERE ${wl.join(' AND ')}` : '';
  const n = +q.get('n'), side = +q.get('side');
  const kjent = ferdigTalt(q, antall);
  const sporringer = [env.MCP_DB.prepare(`SELECT orgnr, navn, form, knr, fylke, seksjon, nace, ans, stiftet, status, tlf, epost, post, web, ar, rev, op FROM segment ${hvorListe} ORDER BY ${SORT[q.get('sort') || 'rev']} LIMIT ? OFFSET ?`).bind(...b, n, side * n)];
  if (kjent === null) sporringer.push(env.MCP_DB.prepare(`SELECT count(*) AS n FROM (SELECT 1 FROM segment ${hvor} LIMIT ${MAKS_TELLING + 1})`).bind(...b));
  const [rader, telling] = await env.MCP_DB.batch(sporringer);
  const talt = kjent ?? telling.results[0]?.n ?? 0;
  return {
    // over: det er flere treff enn total (tellingen stoppet)
    total: kjent ?? Math.min(talt, MAKS_TELLING), over: kjent === null && talt > MAKS_TELLING,
    side, n, maks_sider: MAKS_SIDE,
    rader: rader.results,
    meta,
    // Leste rader, til grensene i nettsidens Worker (fjernes før svaret sendes)
    lest: (rader.meta?.rows_read || 0) + (telling?.meta?.rows_read || 0),
  };
}
