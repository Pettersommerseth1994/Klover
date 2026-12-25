// Aksjonærregisteret fra D1-databasen «klover-eiere» (scripts/bygg_eierdatabase.py).
// Brukes av klover-proxy (nettsiden) og klover-mcp, så reglene for persondata er de samme begge steder:
// skjulte personer vises ikke, og postnummeret fjernes fra stedet. Landkoden til utenlandske eiere blir landets navn.
import { eierLand } from './land.js';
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
export const tidyOwners = (rec, hid) => ({ ...rec, o: rec.o.map(o => (o[0] === 'f' ? [...o.slice(0, 4), eierLand(o[4]), ...o.slice(5)] : o[0] !== 'p' ? o
  : hid.has(o[1]) ? ['h', '', 'Skjult person', '', '', ...o.slice(5)]
  : [o[0], o[1], o[2], o[3], sted(o[4]), ...o.slice(5)])) });
export const tidyHold = rec => (['p', 'f'].includes(rec.i?.[0]) ? { ...rec, i: [rec.i[0], rec.i[1], rec.i[2], rec.i[0] === 'f' ? eierLand(rec.i[3]) : sted(rec.i[3])] } : rec);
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

// Aksjonærene i ett selskap, i samme form som eierskapPost: { orgnr: post }. Tom når selskapet ikke er i registeret.
export async function eierePost(env, org) {
  const [got, hid] = await Promise.all([many(env, 'eiere', 'org', [org]), skjulte(env)]);
  return got[org] ? { [org]: tidyOwners(got[org], hid) } : {};
}

// Endelige eiere: eierskapet følges oppover gjennom alle selskaper til det ender hos noen som ikke selv har aksjonærer i
// registeret: personer, utenlandske eiere, og for eksempel staten, kommuner, stiftelser og samvirkeforetak. Et selskap
// som har aksjonærer i registeret, er aldri en endelig eier. Andelene ganges gjennom leddene, og alle veier til samme
// eier legges sammen. Egne aksjer i selskapene underveis, og selskaper som eier hverandre i ring, fordeles på de andre
// eierne: andelen går en ny runde til den er delt ut. Egne aksjer i selskapet det spørres om, står for seg (s).
// Veier med under 0,001 % av selskapet følges ikke videre. De havner i «andre», som er alt som ikke er i listen.
const MIN_VEI = 1e-5, MAKS_SELSKAPER = 1500, MAKS_RUNDER = 80, VEIER_VIST = 5;
// Gir null når selskapet ikke er i registeret, ellers { eiere: [{ t, id, n, yr, sted, p, veier: [{ p, via }], av }], andre }:
//   t      p person, c selskap uten aksjonærer i registeret, f utenlandsk eier, h skjult person, s egne aksjer
//   p      andelen i prosent. via er navnene på selskapene mellom, nærmest eieren først. av er antallet veier i alt
//   andre  alt som ikke er i listen: { n: kjente eiere til, flere: om det finnes flere enn dem, x: antallet små aksjonærer
//          registeret har slått sammen i selskapet selv, p: andelen deres samlet }
export async function endeligeEiere(env, org, antall = 100) {
  const hid = await skjulte(env), recs = {}, navn = {}, ut = new Map();
  const hent = async ids => {
    const got = await many(env, 'eiere', 'org', ids);
    for (const i of ids) recs[i] = got[i] ? tidyOwners(got[i], hid) : null;
  };
  await hent([org]);
  if (!recs[org]) return null;
  const legg = (nokkel, eier, sti, m) => {
    let e = ut.get(nokkel);
    if (!e) ut.set(nokkel, e = { ...eier, m: 0, veier: new Map() });
    const k = sti.join(), v = e.veier.get(k) || { m: 0, sti };
    v.m += m; e.m += m;
    e.veier.set(k, v);
  };
  // Et lag er veiene som skal ett ledd videre: selskapene på veien (sti, der det siste er det vi står i) og andelen (m)
  let lag = new Map([[org, { sti: [org], m: 1 }]]), lest = 1;
  for (let runde = 0; lag.size && runde < MAKS_RUNDER; runde++) {
    const nye = [...new Set([...lag.values()].sort((a, b) => b.m - a.m).map(x => x.sti.at(-1)).filter(i => !(i in recs)))].slice(0, MAKS_SELSKAPER - lest);
    if (nye.length) { await hent(nye); lest += nye.length; }
    const neste = new Map();
    for (const { sti, m } of lag.values()) {
      const id = sti.at(-1), rec = recs[id];
      if (rec === undefined) continue; // over MAKS_SELSKAPER: havner i «andre»
      if (!rec) { legg(id, { t: 'c', id, n: navn[id] }, sti.slice(0, -1), m); continue; }
      for (const o of rec.o) {
        const w = m * o[6] / 100;
        if (o[1] === org) legg('s', { t: 's', id: org, n: rec.n }, sti, w);
        else if (o[0] !== 'c') legg(o[0] + o[1], { t: o[0], id: o[1], n: o[2], yr: o[3], sted: o[4] }, sti, w);
        else if (w >= MIN_VEI) {
          navn[o[1]] = o[2];
          // Er selskapet alt på veien, eier det seg selv gjennom en ring: gå tilbake dit i stedet for å gjøre veien lengre
          const i = sti.indexOf(o[1]), ny = i < 0 ? [...sti, o[1]] : sti.slice(0, i + 1), k = ny.join(), x = neste.get(k);
          if (x) x.m += w; else neste.set(k, { sti: ny, m: w });
        }
      }
    }
    lag = neste;
  }
  const pst = m => Math.round(m * 1e6) / 1e4;
  const alle = [...ut.values()].sort((a, b) => b.m - a.m), vist = alle.slice(0, antall), sum = l => l.reduce((a, x) => a + x.m, 0);
  const ukjent = 1 - sum(alle), resten = Math.max(0, 1 - sum(vist));
  return {
    eiere: vist.map(({ m, veier, ...e }) => ({ ...e, p: pst(m), av: veier.size,
      veier: [...veier.values()].sort((a, b) => b.m - a.m).slice(0, VEIER_VIST).map(v => ({ p: pst(v.m), via: v.sti.slice(1).reverse().map(i => navn[i]) })) })),
    andre: resten >= 5e-5 ? { n: alle.length - vist.length, flere: ukjent >= 5e-5, x: recs[org].x?.[0], p: pst(resten) } : null,
  };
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
