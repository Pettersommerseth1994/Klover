// Topplistene fra D1-databasen «klover» (bygget med scripts/bygg_database.py).
// Brukes av klover-proxy (/topp) og klover-mcp (verktøyet topplister), så begge gir de samme listene.
// col/expr er SQL fra denne listen, aldri fra brukeren.
export const LISTER = {
  // Margin og egenkapitalandel bare for selskaper med ansatte, ellers fylles listene av holdingselskaper med 100 %
  lonnsom: { col: 'margin', dir: -1, where: 'ans > 0' },
  tjente: { col: 'net', dir: -1 },
  tapte: { col: 'net', dir: 1 },
  ek: { col: 'eq', dir: -1 },
  oms: { col: 'rev', dir: -1 },
  vekst: { col: 'vekst', dir: -1 },
  solid: { col: 'solid', dir: -1, where: 'ans > 0' },
  ansatte: { col: 'ans', dir: -1, where: 'ans > 0' },
  drift_per_ansatt: { expr: 'op * 1.0 / ans', dir: -1, where: 'ans > 0 AND op IS NOT NULL' },
  resultat_per_ansatt: { expr: 'net * 1.0 / ans', dir: -1, where: 'ans > 0 AND net IS NOT NULL' },
  oms_per_ansatt: { expr: 'rev * 1.0 / ans', dir: -1, where: 'ans > 0 AND rev IS NOT NULL' },
};
export const FYLKER = ['Oslo', 'Akershus', 'Østfold', 'Buskerud', 'Vestfold', 'Telemark', 'Agder', 'Rogaland', 'Vestland', 'Møre og Romsdal', 'Trøndelag', 'Nordland', 'Troms', 'Finnmark', 'Innlandet'];
export const ANS = { a: [0, 9], b: [10, 49], c: [50, 249], d: [250, 999], e: [1000, 1e9] };
export const FORMER = { '': ['AS', 'ASA'], AS: ['AS'], ASA: ['ASA'] };

export async function hentTopp(q, env) {
  const l = LISTER[q.get('liste') || 'lonnsom'];
  if (!l) return { feil: 'Ukjent liste' };
  const ar = +(q.get('ar') || 2025);
  if (!(ar >= 2023 && ar <= 2025)) return { feil: 'Ukjent år' };
  const val = l.expr || l.col;
  const where = ['ar = ?'], args = [ar];
  if (l.col) where.push(`${l.col} IS NOT NULL`);
  if (l.where) where.push(l.where);
  const fylke = q.get('fylke');
  if (fylke) { if (!FYLKER.includes(fylke)) return { feil: 'Ukjent fylke' }; where.push('fylke = ?'); args.push(fylke); }
  const knr = q.get('kommune');
  if (knr) { if (!/^\d{4}$/.test(knr)) return { feil: 'Ukjent kommune' }; where.push('knr = ?'); args.push(knr); }
  const sek = q.get('bransje');
  if (sek) { if (!/^[A-S]$/.test(sek)) return { feil: 'Ukjent bransje' }; where.push('seksjon = ?'); args.push(sek); }
  const nace = (q.get('nace') || '').split(',').filter(Boolean);
  if (nace.length) {
    if (nace.length > 10 || !nace.every(k => /^\d\d\.\d{3}$/.test(k))) return { feil: 'Ukjent næringskode' };
    where.push(`nace IN (${nace.map(() => '?').join(',')})`); args.push(...nace);
  }
  const form = q.get('form') || '';
  if (form !== 'alle') {
    const f = FORMER[form]; if (!f) return { feil: 'Ukjent selskapsform' };
    where.push(`form IN (${f.map(() => '?').join(',')})`); args.push(...f);
  }
  const ans = q.get('ans');
  if (ans) { const r = ANS[ans]; if (!r) return { feil: 'Ukjent antall ansatte' }; where.push('ans BETWEEN ? AND ?'); args.push(...r); }
  const minans = +q.get('minans') || 0;
  if (minans > 0) { where.push('ans >= ?'); args.push(minans); }
  const min = +q.get('min') || 0;
  if (min > 0) { where.push('rev >= ?'); args.push(min); }
  const dir = (+q.get('dir') || l.dir) < 0 ? 'DESC' : 'ASC';
  const n = Math.min(Math.max(+q.get('n') || 25, 1), 500);

  const w = where.join(' AND ');
  // total=0: bare listen, uten telling. Tellingen må lese alle radene som passer (opptil 400 000), og trengs ikke
  // når totalen ikke vises (forsiden). Mange tellinger samtidig gjør at D1 sier at databasen er overbelastet.
  const wantTotal = q.get('total') !== '0';
  const [count, top] = await env.DB.batch([
    wantTotal ? env.DB.prepare(`SELECT COUNT(*) AS total FROM aar WHERE ${w}`).bind(...args) : env.DB.prepare('SELECT NULL AS total'),
    env.DB.prepare(`SELECT t.*, s.navn, s.kommune, b.navn AS bransje FROM (
        SELECT org, form, nace, ans, rev, op, net, eq, ass, ${val} AS v FROM aar WHERE ${w} ORDER BY v ${dir}, org LIMIT ?
      ) t JOIN selskap s ON s.org = t.org LEFT JOIN naering b ON b.kode = t.nace ORDER BY t.v ${dir}, t.org`).bind(...args, n),
  ]);
  return { ar, total: count.results[0].total, rader: top.results };
}
