// Segmentering: finn virksomheter etter bransje, område, selskapsform, omsetning, driftsresultat, ansatte og om de har
// telefon, e-post, postadresse eller nettside. Fra tabellen segment i «klover-mcp» (scripts/bygg_segment.py).
// Svarene viser bare om kontaktopplysningene finnes; selve opplysningene står på selskapssiden.
const MAKS_SIDE = 40, MAKS_N = 50;
const SORT = {
  rev: 'rev IS NULL, rev DESC', op: 'op IS NULL, op DESC', ans: 'ans IS NULL, ans DESC',
  navn: 'navn ASC', nyeste: 'stiftet IS NULL, stiftet DESC',
};
const liste = (q, k) => (q.get(k) || '').split(',').map(x => x.trim()).filter(Boolean).slice(0, 400);
const tall = (q, k) => (q.get(k) === null || q.get(k) === '' || !isFinite(+q.get(k)) ? null : +q.get(k));

export async function segment(q, env) {
  if (!env.MCP_DB) return { feil: 'Segmenteringen er ikke tilgjengelig' };
  const w = [], b = [];
  const iListe = (kol, verdier) => { if (verdier.length) { w.push(`${kol} IN (SELECT value FROM json_each(?))`); b.push(JSON.stringify(verdier)); } };
  iListe('seksjon', liste(q, 'bransje'));
  iListe('fylke', liste(q, 'fylke'));
  iListe('knr', liste(q, 'kommune'));
  iListe('form', liste(q, 'form'));
  for (const [k, kol] of [['rev', 'rev'], ['op', 'op'], ['ans', 'coalesce(ans, 0)']]) {
    const min = tall(q, k + '_min'), maks = tall(q, k + '_max');
    if (min !== null) { w.push(`${kol} >= ?`); b.push(min); }
    if (maks !== null) { w.push(`${kol} <= ?`); b.push(maks); }
  }
  for (const k of ['tlf', 'epost', 'post', 'web']) if (q.get(k) === '1') w.push(`${k} = 1`);
  if (q.get('aktiv') !== '0') w.push('status IS NULL');
  if (q.get('regnskap') === '1') w.push('rev IS NOT NULL');
  const hvor = w.length ? `WHERE ${w.join(' AND ')}` : '';
  const n = Math.min(Math.max(+q.get('n') || 25, 1), MAKS_N), side = Math.min(Math.max(+q.get('side') || 0, 0), MAKS_SIDE - 1);
  const sort = SORT[q.get('sort')] || SORT.rev;
  const [tot, rader, meta] = await env.MCP_DB.batch([
    env.MCP_DB.prepare(`SELECT count(*) AS n FROM segment ${hvor}`).bind(...b),
    env.MCP_DB.prepare(`SELECT orgnr, navn, form, knr, fylke, seksjon, ans, stiftet, tlf, epost, post, web, ar, rev, op FROM segment ${hvor} ORDER BY ${sort}, orgnr LIMIT ? OFFSET ?`).bind(...b, n, side * n),
    env.MCP_DB.prepare("SELECT v FROM segment_meta WHERE k = 'meta'"),
  ]);
  return {
    total: tot.results[0]?.n ?? 0,
    side, n, maks_sider: MAKS_SIDE,
    rader: rader.results,
    meta: meta.results[0] ? JSON.parse(meta.results[0].v) : null,
  };
}
