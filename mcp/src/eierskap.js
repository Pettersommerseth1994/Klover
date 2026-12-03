// Eierskap fra Aksjonærregisteret: aksjonærer, endelige eiere og alt en eier eier, direkte og indirekte.
// Oppslagene og reglene for persondata (skjulte personer, ingen postnummer) er de samme som på nettsiden,
// fordi de kommer fra proxy/eierdata.js. Utregningene følger regUltimate() og regTree() i assets/app.js.
import { eierePost, many, skjulte, sted } from '../../proxy/eierdata.js';
import { nice, runde, lenke, rensk } from './felles.js';

const TYPE = { c: 'Selskap', p: 'Person', f: 'Utenlandsk eier', h: 'Skjult person' };

// Året registeret gjelder for, fra meta-tabellen. Caches så lenge Workeren lever.
let META = null;
export async function registerMeta(env) {
  if (!META) {
    const r = await env.EIERE.prepare("SELECT v FROM meta WHERE k = 'meta'").first();
    META = r ? JSON.parse(r.v) : {};
  }
  return META;
}
export const kildeTekst = meta => `Aksjonærregisteret, Skatteetaten (eierskap per 31.12.${meta.år})`;

const eierRad = (o, org) => {
  const self = o[1] === org;
  return {
    type: self ? 'Egne aksjer' : TYPE[o[0]] || o[0],
    navn: self ? 'Egne aksjer' : o[0] === 'h' ? 'Skjult person' : nice(o[2]),
    orgnr: o[0] === 'c' && !self ? o[1] : null,
    person_id: o[0] === 'p' || o[0] === 'f' ? o[1] : null,
    fodselsaar: o[0] === 'p' ? o[3] : null,
    sted: o[0] === 'p' || o[0] === 'c' ? nice(sted(o[4])) : null,
    land: o[0] === 'f' ? nice(o[4]) : null,
    aksjer: o[5],
    andel_prosent: runde(o[6], 2),
    andel_aaret_foer: runde(o[7], 2),
  };
};

// Endelige eiere: følg eierkjeden oppover gjennom selskaper og gang andelene (samme regel som nettsiden)
function endelige(org, recs) {
  const res = [];
  let budget = 80;
  const walk = (id, mult, via, seen, depth) => {
    const rec = recs[id];
    if (!rec) return false;
    for (const o of rec.o) {
      const m = mult * o[6] / 100;
      if (m < 0.0005) continue;
      const self = o[1] === org, nm = self ? 'Egne aksjer' : o[0] === 'h' ? 'Skjult person' : nice(o[2]);
      if (o[0] === 'c' && !self && !seen.has(o[1]) && depth < 6 && budget > 0) {
        budget--;
        if (walk(o[1], m, [...via, nm], new Set([...seen, o[1]]), depth + 1)) continue;
      }
      res.push({ key: o[1], o, self, nm, pct: m * 100, via });
    }
    if (depth === 0 && rec.x) res.push({ key: '_rest', rest: rec.x, pct: rec.x[1], via: [] });
    return true;
  };
  walk(org, 1, [], new Set([org]), 0);
  const g = new Map();
  for (const r of res) {
    const x = g.get(r.key) || { ...r, pct: 0, veier: [] };
    x.pct += r.pct;
    x.veier.push({ andel_prosent: runde(r.pct, 2), via: [...r.via].reverse() });
    g.set(r.key, x);
  }
  return [...g.values()].sort((a, b) => (a.key === '_rest') - (b.key === '_rest') || b.pct - a.pct).map(x => {
    if (x.key === '_rest') return { type: 'Andre aksjonærer', navn: `${x.rest[0]} andre aksjonærer`, andel_prosent: runde(x.pct, 2) };
    const r = eierRad(x.o, org);
    return {
      type: r.type, navn: r.navn, orgnr: r.orgnr, person_id: r.person_id, fodselsaar: r.fodselsaar, land: r.land,
      andel_prosent: runde(x.pct, 2),
      // Én vei: «eier gjennom» rett på raden. Flere veier: hver for seg.
      eier_gjennom: x.veier.length === 1 && x.veier[0].via.length ? x.veier[0].via : null,
      veier: x.veier.length > 1 ? x.veier : null,
    };
  });
}

// Aksjonærene i et selskap og de endelige eierne
export async function aksjonaerer(env, org, antall = 25) {
  const [recs, meta] = await Promise.all([eierePost(env, org), registerMeta(env)]);
  const rec = recs[org];
  if (!rec) return { orgnr: org, i_registeret: false, merknad: `Selskapet finnes ikke i Aksjonærregisteret for ${meta.år}. Registeret gjelder aksjeselskaper og allmennaksjeselskaper.`, kilde: kildeTekst(meta) };
  const ult = endelige(org, recs);
  return rensk({
    orgnr: org, navn: nice(rec.n), aar: meta.år, totalt_aksjer: rec.t,
    antall_aksjonaerer: rec.o.length + (rec.x?.[0] || 0),
    aksjonaerer: rec.o.slice(0, antall).map(o => eierRad(o, org)),
    flere_aksjonaerer: rec.o.length > antall ? `${rec.o.length - antall} til er ikke vist. Be om flere med antall.` : null,
    andre_aksjonaerer: rec.x ? { antall: rec.x[0], andel_prosent: runde(rec.x[1], 2), merknad: 'Små aksjonærer som er slått sammen i registeret' } : null,
    endelige_eiere: ult.slice(0, 30),
    om_endelige_eiere: 'Beregnet ved å følge eierkjeden oppover gjennom selskaper og gange andelene. Dette er ikke Registeret over reelle rettighetshavere.',
    lenke: lenke(org),
    kilde: kildeTekst(meta),
  });
}

// Alt en person eller et selskap eier, direkte og gjennom andre selskaper.
// Som på nettsiden går vi ikke videre ned i allmennaksjeselskaper (ASA) eller i selskaper der den reelle andelen
// er under 1 %: datterselskapene der er selskapets virksomhet, ikke eierens, og kan bli hundrevis.
const TREE_MIN = 1, MAKS_NODER = 150;
const isAsa = n => /\bASA$/i.test(String(n || '').trim());

// Går gjennom alt eieren eier, ledd for ledd. Gir radene (én per vei til et selskap) og det samme som et tre, der hver
// node har eierandelen i leddet og den reelle andelen: { o: orgnr, n: navn, a: andel, e: reell, k: [noder under],
// s: selskaper under som ikke er tatt med, w: hvorfor (asa eller liten) }.
async function gjennomgang(env, id) {
  const [hid, meta] = await Promise.all([skjulte(env), registerMeta(env)]);
  if (hid.has(id)) return { meta, merknad: 'Ingen treff.' };
  const recs = {};
  const hent = async ids => {
    const need = [...new Set(ids)].filter(i => !(i in recs));
    if (!need.length) return;
    const got = await many(env, 'eierskap', 'id', need);
    for (const i of need) recs[i] = got[i] || null;
  };
  await hent([id]);
  const root = recs[id];
  if (!root) return { meta, merknad: `Eieren finnes ikke i Aksjonærregisteret for ${meta.år}.` };

  const rader = [], tre = [];
  let level = [{ id, mult: 1, chain: [], seen: new Set([id]), depth: 0, ut: tre }], budget = MAKS_NODER;
  while (level.length) {
    await hent(level.map(n => n.id));
    const next = [];
    for (const n of level) {
      const h = recs[n.id];
      if (!h) continue;
      for (const x of h.h) {
        if (n.seen.has(x[0])) continue;
        const m = n.mult * x[3] / 100, navn = nice(x[1]);
        const node = { o: x[0], n: navn, a: runde(x[3], 4), e: runde(m * 100, 4), k: [] };
        n.ut.push(node);
        const rad = { orgnr: x[0], navn, reell: m * 100, direkte: n.depth === 0, andel: x[3], aksjer: x[2], via: n.chain, node };
        rader.push(rad);
        rad.stopp = isAsa(x[1]) ? 'asa' : m * 100 < TREE_MIN ? 'liten' : '';
        if (!rad.stopp && n.depth < 6 && budget > 0) {
          budget--;
          next.push({ id: x[0], mult: m, chain: [...n.chain, navn], seen: new Set([...n.seen, x[0]]), depth: n.depth + 1, ut: node.k });
        }
      }
    }
    level = next;
  }
  // Antall datterselskaper som ikke er tatt med under selskapene vi stoppet ved
  await hent(rader.filter(r => r.stopp).map(r => r.orgnr));
  for (const r of rader) if (r.stopp && recs[r.orgnr]?.n) { r.node.s = recs[r.orgnr].n; r.node.w = r.stopp; }
  return { meta, root, recs, rader, tre };
}

// Eierkartet i Kløver Dashboard: det samme som eierkartet på nettsiden (regTree i assets/app.js), som et tre.
// Ikke et verktøy i Claude: der gir eierskap det samme som en liste.
export async function eierkart(env, id) {
  const g = await gjennomgang(env, id);
  if (!g.root) return { funnet: false, merknad: g.merknad, kilde: kildeTekst(g.meta) };
  const sorter = ns => { ns.sort((a, b) => b.e - a.e); for (const x of ns) { sorter(x.k); if (!x.k.length) delete x.k; } };
  sorter(g.tre);
  return { id, navn: nice(g.root.i?.[1] || ''), aar: g.meta.år, tre: g.tre, regel: 'Reell andel er andelene ganget gjennom alle ledd. Vi går ikke videre ned i allmennaksjeselskaper (ASA) eller i selskaper der den reelle andelen er under 1 %.', kilde: kildeTekst(g.meta) };
}

export async function eierskap(env, id) {
  const g = await gjennomgang(env, id);
  if (!g.root) return { funnet: false, merknad: g.merknad, kilde: kildeTekst(g.meta) };
  const { meta, root, recs, rader } = g;

  // Samme selskap kan eies gjennom flere veier: summer den reelle andelen
  const per = new Map();
  for (const r of rader) {
    const x = per.get(r.orgnr) || { orgnr: r.orgnr, navn: r.navn, reell: 0, direkte: null, veier: [], stopp: r.stopp };
    x.reell += r.reell;
    if (r.direkte) x.direkte = { aksjer: r.aksjer, andel: r.andel };
    else x.veier.push({ andel_prosent: runde(r.reell, 2), via: r.via });
    per.set(r.orgnr, x);
  }
  const alle = [...per.values()].sort((a, b) => b.reell - a.reell).map(x => {
    const skjult = x.stopp ? recs[x.orgnr]?.n || 0 : 0;
    return {
      orgnr: x.orgnr, navn: x.navn,
      eierform: x.direkte && x.veier.length ? 'Direkte og indirekte' : x.direkte ? 'Direkte' : 'Indirekte',
      reell_andel_prosent: runde(x.reell, 2),
      direkte_andel_prosent: x.direkte ? runde(x.direkte.andel, 2) : null,
      direkte_aksjer: x.direkte?.aksjer,
      indirekte_gjennom: x.veier.length ? x.veier.slice(0, 5) : null,
      eierskap_under_ikke_tatt_med: skjult ? `${skjult} selskap${skjult === 1 ? '' : 'er'} (${x.stopp === 'asa' ? 'allmennaksjeselskap' : 'reell andel under 1 %'})` : null,
    };
  });
  const i = root.i || [];
  return rensk({
    eier: {
      id, type: TYPE[i[0]] || (/^\d{9}$/.test(id) ? 'Selskap' : 'Person'),
      navn: nice(i[1]), fodselsaar: i[0] === 'p' ? i[2] : null,
      sted: i[0] === 'p' ? nice(sted(i[3])) : null, land: i[0] === 'f' ? nice(i[3]) : null,
      lenke: /^\d{9}$/.test(id) ? lenke(id) : `https://kloverdata.no/#/person/${id}`,
    },
    aar: meta.år,
    antall_direkte: root.n,
    antall_selskaper_totalt: alle.length,
    selskaper: alle.slice(0, 100),
    flere: alle.length > 100 ? `${alle.length - 100} selskaper med lavere reell andel er ikke vist.` : null,
    regel: 'Reell andel er andelene ganget gjennom alle ledd. Vi går ikke videre ned i allmennaksjeselskaper (ASA) eller i selskaper der den reelle andelen er under 1 %.',
    kilde: kildeTekst(meta),
  });
}
