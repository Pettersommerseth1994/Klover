// Topplisten over personlige holdingselskaper: tabellen «holding» i D1-databasen «klover-eiere» (scripts/bygg_holding.py).
// Holdingselskaper der én person eier minst halvparten, med holdingselskapets egne tall fra Regnskapsregisteret.
// Samme regler for persondata som resten av aksjonærregisteret (eierdata.js): skjulte personer vises ikke.
import { skjulte } from './eierdata.js';
import { FYLKER } from './topplister.js';

// Tallet listen rangeres etter. Kolonnenavnene er herfra, aldri fra brukeren.
export const HOLDING_LISTER = ['eq', 'bank', 'fin', 'net', 'ass'];
const MAKS = 100;

// Fast form på søket, så mellomlageret ikke får en ny nøkkel for ukjente parametere eller en annen rekkefølge
export function normaliserHolding(q) {
  const ut = new URLSearchParams({ liste: q.get('liste') || 'eq' });
  if (q.get('fylke')) ut.set('fylke', q.get('fylke'));
  if (q.get('andel') === '100') ut.set('andel', '100');
  ut.set('n', String(Math.min(Math.max(Math.trunc(+q.get('n')) || 25, 1), MAKS)));
  return ut;
}

export async function hentHolding(env, sok) {
  const q = normaliserHolding(sok);
  const col = q.get('liste');
  if (!HOLDING_LISTER.includes(col)) return { feil: 'Ukjent liste' };
  const where = [`${col} IS NOT NULL`], args = [];
  const fylke = q.get('fylke');
  if (fylke) { if (!FYLKER.includes(fylke)) return { feil: 'Ukjent fylke' }; where.push('fylke = ?'); args.push(fylke); }
  if (q.get('andel') === '100') where.push('andel >= 99.99');
  const n = +q.get('n'), hid = await skjulte(env);
  // Litt flere enn det vises, så listen er full selv om noen er skjult etter at tabellen ble bygget
  const [rader, meta] = await env.EIERE.batch([
    env.EIERE.prepare(`SELECT org, navn, kommune, fylke, eq, bank, fin, net, ass, pid, pnavn, fodt, andel FROM holding WHERE ${where.join(' AND ')} ORDER BY ${col} DESC LIMIT ?`).bind(...args, n + 20),
    env.EIERE.prepare("SELECT v FROM holding_meta WHERE k = 'meta'"),
  ]);
  return {
    meta: meta.results[0] ? JSON.parse(meta.results[0].v) : null,
    rader: rader.results.filter(r => !hid.has(r.pid)).slice(0, n)
      .map(r => [r.org, r.navn, r.kommune, r.fylke, r.eq, r.bank, r.fin, r.net, r.ass, [r.pid, r.pnavn, r.fodt || '', r.andel]]),
  };
}
