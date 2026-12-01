// Segmentering: finn virksomheter etter bransje, område, selskapsform, omsetning, driftsresultat, ansatte og om de har
// telefon, e-post, postadresse eller nettside. Fra tabellen segment i «klover-mcp» (scripts/bygg_segment.py).
// Svarene viser bare om kontaktopplysningene finnes; selve opplysningene står på selskapssiden.
// Brukes av nettsiden (GET /segment) og av MCP-verktøyet segmentering.
const MAKS_SIDE = 40, MAKS_N = 50;
const SORT = {
  rev: 'rev IS NULL, rev DESC', op: 'op IS NULL, op DESC', ans: 'ans IS NULL, ans DESC',
  navn: 'navn ASC', nyeste: 'stiftet IS NULL, stiftet DESC',
};
// Næringshovedområder etter de to første sifrene i næringskoden, som i scripts/bygg_segment.py
const SEKSJONER = [['A', 1, 3], ['B', 5, 9], ['C', 10, 33], ['D', 35, 35], ['E', 36, 39], ['F', 41, 43], ['G', 45, 47], ['H', 49, 53],
  ['I', 55, 56], ['J', 58, 63], ['K', 64, 66], ['L', 68, 68], ['M', 69, 75], ['N', 77, 82], ['O', 84, 84], ['P', 85, 85],
  ['Q', 86, 88], ['R', 90, 93], ['S', 94, 96]];
const seksjonAv = kode => SEKSJONER.find(([, a, b]) => +kode.slice(0, 2) >= a && +kode.slice(0, 2) <= b)?.[0];
// Stiftelsesdato som år, år-måned eller hel dato; «til» tar med hele året eller måneden
const dato = (v, til) => {
  if (!/^\d{4}(-\d{2}(-\d{2})?)?$/.test(v || '')) return null;
  return v.length === 4 ? v + (til ? '-12-31' : '-01-01') : v.length === 7 ? v + (til ? '-31' : '-01') : v;
};
const liste = (q, k) => (q.get(k) || '').split(',').map(x => x.trim()).filter(Boolean).slice(0, 400);
const tall = (q, k) => (q.get(k) === null || q.get(k) === '' || !isFinite(+q.get(k)) ? null : +q.get(k));

export async function segment(q, env) {
  if (!env.MCP_DB) return { feil: 'Segmenteringen er ikke tilgjengelig' };
  const w = [], b = [];
  const iListe = (kol, verdier) => { if (verdier.length) { w.push(`${kol} IN (SELECT value FROM json_each(?))`); b.push(JSON.stringify(verdier)); } };
  // Næringskoder er prefikser («56» eller «56.101»). Hovedområdet legges til, så spørringen kan bruke indeksen.
  const nace = liste(q, 'nace').filter(k => /^\d{2}(\.\d{1,3})?$/.test(k)).slice(0, 20);
  if (nace.length) {
    w.push(`(${nace.map(() => 'nace LIKE ?').join(' OR ')})`); b.push(...nace.map(k => k + '%'));
    const sk = nace.map(seksjonAv);
    if (!liste(q, 'bransje').length && sk.every(Boolean)) iListe('seksjon', [...new Set(sk)]);
  }
  iListe('seksjon', liste(q, 'bransje'));
  iListe('fylke', liste(q, 'fylke'));
  iListe('knr', liste(q, 'kommune'));
  iListe('form', liste(q, 'form'));
  for (const [k, kol] of [['rev', 'rev'], ['op', 'op'], ['ans', 'coalesce(ans, 0)']]) {
    const min = tall(q, k + '_min'), maks = tall(q, k + '_max');
    if (min !== null) { w.push(`${kol} >= ?`); b.push(min); }
    if (maks !== null) { w.push(`${kol} <= ?`); b.push(maks); }
  }
  const fra = dato(q.get('stiftet_min')), til = dato(q.get('stiftet_max'), true);
  if (fra) { w.push('stiftet >= ?'); b.push(fra); }
  if (til) { w.push('stiftet <= ?'); b.push(til); }
  for (const k of ['tlf', 'epost', 'post', 'web']) if (q.get(k) === '1') w.push(`${k} = 1`);
  // aktiv: 1 (standard) bare aktive, 0 alle, «inaktiv» bare konkurs, tvangsavvikling og avvikling
  if (q.get('aktiv') === 'inaktiv') w.push('status IS NOT NULL');
  else if (q.get('aktiv') !== '0') w.push('status IS NULL');
  if (q.get('regnskap') === '1') w.push('rev IS NOT NULL');
  const hvor = w.length ? `WHERE ${w.join(' AND ')}` : '';
  const n = Math.min(Math.max(+q.get('n') || 25, 1), MAKS_N), side = Math.min(Math.max(+q.get('side') || 0, 0), MAKS_SIDE - 1);
  const sort = SORT[q.get('sort')] || SORT.rev;
  const [tot, rader, meta] = await env.MCP_DB.batch([
    env.MCP_DB.prepare(`SELECT count(*) AS n FROM segment ${hvor}`).bind(...b),
    env.MCP_DB.prepare(`SELECT orgnr, navn, form, knr, fylke, seksjon, nace, ans, stiftet, status, tlf, epost, post, web, ar, rev, op FROM segment ${hvor} ORDER BY ${sort}, orgnr LIMIT ? OFFSET ?`).bind(...b, n, side * n),
    env.MCP_DB.prepare("SELECT v FROM segment_meta WHERE k = 'meta'"),
  ]);
  return {
    total: tot.results[0]?.n ?? 0,
    side, n, maks_sider: MAKS_SIDE,
    rader: rader.results,
    meta: meta.results[0] ? JSON.parse(meta.results[0].v) : null,
  };
}
