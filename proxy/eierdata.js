// Aksjonærregisteret fra D1-databasen «klover-eiere» (scripts/bygg_eierdatabase.py).
// Brukes av klover-proxy (nettsiden) og klover-mcp, så reglene for persondata er de samme begge steder:
// skjulte personer vises ikke, og postnummeret fjernes fra stedet.
// «0784 OSLO» -> «OSLO»: stedet er nok til å skille personer med samme navn
export const sted = s => (s || '').replace(/^\d{4}\s+/, '');
// Personer som har bedt om å ikke vises (tabellen skjult, se scripts/skjul_person.py). Lastes på nytt hvert minutt.
let SKJULT = { ids: new Set(), t: 0 };
export async function skjulte(env) {
  if (Date.now() - SKJULT.t > 60_000) {
    try {
      const { results } = await env.EIERE.prepare('SELECT id FROM skjult').all();
      SKJULT = { ids: new Set(results.map(r => r.id)), t: Date.now() };
    } catch (e) {
      console.error('skjult', e?.message || e); // tabellen mangler: ingen skjult
      SKJULT = { ids: SKJULT.ids, t: Date.now() };
    }
  }
  return SKJULT.ids;
}
// Skjulte personer står igjen som «Skjult person» med andelen, så summen av eierne stemmer
export const tidyOwners = (rec, hid) => ({ ...rec, o: rec.o.map(o => (o[0] !== 'p' ? o
  : hid.has(o[1]) ? ['h', '', 'Skjult person', '', '', ...o.slice(5)]
  : [o[0], o[1], o[2], o[3], sted(o[4]), ...o.slice(5)])) });
export const tidyHold = rec => (rec.i?.[0] === 'p' ? { ...rec, i: [rec.i[0], rec.i[1], rec.i[2], sted(rec.i[3])] } : rec);
export const normTok = s => String(s || '').toLowerCase().replace(/[^a-zæøåäöü0-9 ]/g, ' ').split(/\s+/).filter(Boolean);

// Henter poster for flere nøkler i én spørring (D1 tåler maks 100 parametre)
export async function many(env, table, col, ids) {
  const out = {};
  for (let i = 0; i < ids.length; i += 90) {
    const part = ids.slice(i, i + 90);
    const { results } = await env.EIERE.prepare(`SELECT ${col} AS k, d FROM ${table} WHERE ${col} IN (${part.map(() => '?').join(',')})`).bind(...part).all();
    for (const r of results) out[r.k] = JSON.parse(r.d);
  }
  return out;
}

// Selskapet og eierne oppover i kjeden (holdingselskaper), så siden kan regne ut endelige eiere uten nye oppslag
export async function eierePost(env, org) {
  const recs = {}, seen = new Set([org]), hid = await skjulte(env);
  let level = [org];
  for (let depth = 0; depth < 7 && level.length && Object.keys(recs).length < 120; depth++) {
    const got = await many(env, 'eiere', 'org', level);
    const next = [];
    for (const [k, rec] of Object.entries(got)) {
      recs[k] = tidyOwners(rec, hid);
      for (const o of rec.o) if (o[0] === 'c' && !seen.has(o[1])) { seen.add(o[1]); next.push(o[1]); }
    }
    level = next.slice(0, 120 - Object.keys(recs).length);
  }
  return recs;
}

// Eieren og selskapene nedover i kjeden, til eiertreet på personsiden
export async function eierskapPost(env, id) {
  if ((await skjulte(env)).has(id)) return {};
  const recs = {}, seen = new Set([id]);
  let level = [id];
  for (let depth = 0; depth < 7 && level.length && Object.keys(recs).length < 200; depth++) {
    const got = await many(env, 'eierskap', 'id', level);
    const next = [];
    for (const [k, rec] of Object.entries(got)) {
      recs[k] = tidyHold(rec);
      for (const h of rec.h) if (!seen.has(h[0])) { seen.add(h[0]); next.push(h[0]); }
    }
    level = next.slice(0, 200 - Object.keys(recs).length);
  }
  return recs;
}

// Personsøk: slår opp på det lengste ordet (minst tre tegn), og sjekker resten av ordene her
export async function personsok(env, q, max) {
  const toks = normTok(q);
  // Hvert ord på minst tre bokstaver (høyst tre ord) slås opp for seg. Ordet med færrest treff brukes, og de andre ordene filtrerer.
  const keys = [...new Set(toks.filter(t => t.length >= 3))].sort((a, b) => b.length - a.length).slice(0, 3);
  if (!keys.length) return [];
  const stmt = env.EIERE.prepare('SELECT id, navn, yr, sted, n FROM navn WHERE tok >= ? AND tok < ? ORDER BY n DESC LIMIT 2000');
  const sets = (await env.EIERE.batch(keys.map(k => stmt.bind(k, k + '\uffff')))).map(r => r.results);
  const results = sets.reduce((a, b) => (b.length < a.length ? b : a));
  const out = [], seen = new Set(), hid = await skjulte(env);
  for (const r of results) {
    if (seen.has(r.id) || hid.has(r.id)) continue;
    const nt = normTok(r.navn);
    if (toks.every(t => nt.some(x => x.startsWith(t)))) { seen.add(r.id); out.push([r.id, r.navn, r.yr, sted(r.sted), r.n]); if (out.length >= max) break; }
  }
  return out;
}
