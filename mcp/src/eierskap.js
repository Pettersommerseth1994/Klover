// Eierskap fra Aksjonærregisteret: aksjonærer, endelige eiere og alt en eier eier, direkte og indirekte.
// Oppslagene og reglene for persondata (skjulte personer, ingen postnummer) er de samme som på nettsiden,
// fordi de kommer fra proxy/eierdata.js. Der regnes også de endelige eierne ut. Eierkartet følger regTree() i assets/app.js.
import { eierePost, endeligeEiere, many, skjulte, sted } from '../../proxy/eierdata.js';
import { eierLand } from '../../proxy/land.js';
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
    land: o[0] === 'f' ? o[4] : null,
    aksjer: o[5],
    andel_prosent: runde(o[6], 2),
    andel_aaret_foer: runde(o[7], 2),
  };
};

// De endelige eierne som rader: de største først, og resten samlet i én rad til slutt (type «Andre aksjonærer»)
const andreNavn = a => (a.x ? `${a.x.toLocaleString('nb-NO')} andre aksjonærer${a.n ? ' og flere' : ''}`
  : a.n ? `${a.flere ? 'Mer enn ' : ''}${a.n.toLocaleString('nb-NO')} ${a.n === 1 ? 'annen eier' : 'andre eiere'}` : 'Andre eiere');
export async function endeligeRader(env, org, antall) {
  const d = await endeligeEiere(env, org, antall);
  if (!d) return [];
  const via = v => v.via.map(nice);
  const rader = d.eiere.map(e => ({
    type: e.t === 's' ? 'Egne aksjer' : TYPE[e.t], navn: e.t === 's' ? 'Egne aksjer' : e.t === 'h' ? 'Skjult person' : nice(e.n),
    orgnr: e.t === 'c' ? e.id : null, person_id: e.t === 'p' || e.t === 'f' ? e.id : null,
    fodselsaar: e.t === 'p' ? e.yr : null, land: e.t === 'f' ? e.sted : null,
    merknad: e.t === 'c' ? 'Har ingen aksjonærer i registeret' : null,
    andel_prosent: runde(e.p, 2),
    // Én vei: «eier gjennom» rett på raden. Flere veier: de største hver for seg, og antallet når det er flere enn dem.
    eier_gjennom: e.av === 1 && e.veier[0].via.length ? via(e.veier[0]) : null,
    veier: e.av > 1 ? e.veier.map(v => ({ andel_prosent: runde(v.p, 2), via: via(v) })) : null,
    antall_veier: e.av > e.veier.length ? e.av : null,
  }));
  if (d.andre) rader.push({ type: 'Andre aksjonærer', navn: andreNavn(d.andre), antall: d.andre.x ? null : d.andre.n, flere: d.andre.flere || null, andel_prosent: runde(d.andre.p, 2) });
  return rader;
}

// Aksjonærene i et selskap og de endelige eierne
export async function aksjonaerer(env, org, antall = 25) {
  const [recs, ult, meta] = await Promise.all([eierePost(env, org), endeligeRader(env, org, 30), registerMeta(env)]);
  const rec = recs[org];
  if (!rec) return { orgnr: org, i_registeret: false, merknad: `Selskapet finnes ikke i Aksjonærregisteret for ${meta.år}. Registeret gjelder aksjeselskaper og allmennaksjeselskaper.`, kilde: kildeTekst(meta) };
  return rensk({
    orgnr: org, navn: nice(rec.n), aar: meta.år, totalt_aksjer: rec.t,
    antall_aksjonaerer: rec.o.length + (rec.x?.[0] || 0),
    aksjonaerer: rec.o.slice(0, antall).map(o => eierRad(o, org)),
    flere_aksjonaerer: rec.o.length > antall ? `${rec.o.length - antall} til er ikke vist. Be om flere med antall.` : null,
    andre_aksjonaerer: rec.x ? { antall: rec.x[0], andel_prosent: runde(rec.x[1], 2), merknad: 'Små aksjonærer som er slått sammen i registeret' } : null,
    endelige_eiere: ult,
    om_endelige_eiere: 'Beregnet ved å følge eierkjeden oppover gjennom alle selskaper og gange andelene. Egne aksjer i selskapene underveis er fordelt på de andre eierne. Staten, kommuner, stiftelser og andre uten aksjonærer i registeret står med eget navn. Dette er ikke Registeret over reelle rettighetshavere.',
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
      sted: i[0] === 'p' ? nice(sted(i[3])) : null, land: i[0] === 'f' ? eierLand(i[3]) : null,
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
