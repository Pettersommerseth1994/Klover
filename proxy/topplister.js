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
// Tellingen stopper her, og svaret sier da «over 10 000». Å telle alle treffene leser opptil 400 000 rader,
// og D1 tar betalt per lest rad.
export const MAKS_TELLING = 10000;

// Fast form på søket: bare kjente parametere, standardverdiene fylt inn og tallene skrevet likt. Nettsidens Worker
// bruker den som nøkkel i mellomlageret, så ukjente parametere eller en annen rekkefølge ikke gir et nytt databasesøk.
// Ugyldige verdier beholdes, så hentTopp kan svare med en feilmelding (uten å spørre databasen).
export function normaliserTopp(q) {
  const ut = new URLSearchParams({ liste: q.get('liste') || 'lonnsom', ar: String(+(q.get('ar') || 2025)) });
  for (const k of ['fylke', 'kommune', 'bransje', 'form', 'ans']) if (q.get(k)) ut.set(k, q.get(k));
  const nace = [...new Set((q.get('nace') || '').split(',').filter(Boolean))].sort();
  if (nace.length) ut.set('nace', nace.join(','));
  for (const k of ['minans', 'min']) if (+q.get(k) > 0) ut.set(k, String(+q.get(k)));
  if (+q.get('dir')) ut.set('dir', +q.get('dir') < 0 ? '-1' : '1');
  ut.set('n', String(Math.min(Math.max(Math.trunc(+q.get('n')) || 25, 1), 500)));
  if (q.get('total') === '0') ut.set('total', '0');
  return ut;
}

export async function hentTopp(sok, env) {
  const q = normaliserTopp(sok);
  const l = LISTER[q.get('liste') || 'lonnsom'];
  if (!l) return { feil: 'Ukjent liste' };
  const ar = +(q.get('ar') || 2025);
  // Databasen tar vare på eldre år (scripts/oppdater_regnskap.py), og nye år kommer når regnskapene leveres
  if (!(ar >= 2015 && ar <= new Date().getFullYear())) return { feil: 'Ukjent år' };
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
  const n = +q.get('n');

  const w = where.join(' AND ');
  // total=0: bare listen, uten telling. Tellingen trengs ikke når totalen ikke vises (forsiden).
  const wantTotal = q.get('total') !== '0';
  const [count, top] = await env.DB.batch([
    wantTotal ? env.DB.prepare(`SELECT count(*) AS total FROM (SELECT 1 FROM aar WHERE ${w} LIMIT ${MAKS_TELLING + 1})`).bind(...args) : env.DB.prepare('SELECT NULL AS total'),
    env.DB.prepare(`SELECT t.*, s.navn, s.kommune, b.navn AS bransje FROM (
        SELECT org, form, nace, ans, rev, op, net, eq, ass, ${val} AS v FROM aar WHERE ${w} ORDER BY v ${dir}, org LIMIT ?
      ) t JOIN selskap s ON s.org = t.org LEFT JOIN naering b ON b.kode = t.nace ORDER BY t.v ${dir}, t.org`).bind(...args, n),
  ]);
  const t = count.results[0].total;
  // over: det er flere treff enn total (tellingen stoppet)
  return {
    ar, total: t === null ? null : Math.min(t, MAKS_TELLING), over: t > MAKS_TELLING, rader: top.results,
    // Leste rader, til grensene i nettsidens Worker (fjernes før svaret sendes)
    lest: (count.meta?.rows_read || 0) + (top.meta?.rows_read || 0),
  };
}
