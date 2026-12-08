// Kundene til regnskapsførere og revisorer. Bygges hver natt med scripts/bygg_regnskapskunder.py fra rollene i
// Enhetsregisteret, og ligger i D1 (binding MCP_DB). Omsetningen hentes fra regnskapsdatabasen (binding DB).
import { Kildefeil, FRA_DASHBOARD, rensk, nice, runde, kommunenummer, kommunenavn } from './felles.js';

const KILDE = 'Enhetsregisteret (roller), Brønnøysundregistrene';
const ROLLE = { regnskapsforer: 'R', revisor: 'V' };
const NAVN = { R: 'regnskapsfører', V: 'revisor' };
const MERKNAD = 'Bygget fra rollene i Enhetsregisteret: virksomhetene som har registrert selskapet som regnskapsfører eller revisor. Ikke alle virksomheter må registrere regnskapsfører, så et selskap kan ha flere kunder enn dette. «registrert» er datoen rollen sist ble endret, som regel da selskapet ble registrert hos kunden.';
const UTEN = 'Uten norsk adresse';
const SORT = { flest_ansatte: 'coalesce(ans, -1) DESC, navn', navn: 'navn', nyeste: 'dato DESC, navn' };

function db(env) {
  if (!env.MCP_DB) throw new Kildefeil('Kundelistene er ikke tilgjengelige akkurat nå.');
  return env.MCP_DB;
}

// Filtre på kundene: kommune, næringskode (starten på koden) og organisasjonsform
async function filtre(a, p = '') {
  const where = [], binds = [];
  if (a.kommune) { where.push(`${p}knr = ?`); binds.push(await kommunenummer(a.kommune)); }
  if (a.naeringskode) { where.push(`${p}nace >= ? AND ${p}nace < ?`); binds.push(a.naeringskode, `${a.naeringskode}~`); }
  if (a.organisasjonsform) { where.push(`${p}form = ?`); binds.push(a.organisasjonsform.toUpperCase()); }
  return { where, binds };
}

async function meta(d) {
  const m = await d.prepare("SELECT v FROM regnkunde_meta WHERE k = 'meta'").first();
  return m ? JSON.parse(m.v) : {};
}

// Siste omsetning for kundene på siden, fra regnskapsdatabasen
async function omsetning(env, orgnr) {
  if (!env.DB || !orgnr.length) return new Map();
  const r = await env.DB.prepare(`SELECT org, ar, rev FROM aar WHERE org IN (${orgnr.map(() => '?').join(',')}) ORDER BY ar`).bind(...orgnr).all();
  return new Map(r.results.map(x => [x.org, x]));
}

// Omsetning per kunde for byråer: byråets siste omsetning delt på alle kundene det har som regnskapsfører og revisor
// (kundene i begge rollene, siden omsetningen gjelder hele byrået). Gir { omsetning, omsetning_aar, omsetning_per_kunde }.
const PER_KUNDE = 'omsetning_per_kunde er selskapets omsetning fra siste regnskap delt på alle kundene selskapet har som regnskapsfører og revisor. Selskapet kan også ha inntekter fra andre tjenester, så tallet er et snitt, ikke et honorar.';
async function perKunde(env, d, orgnr) {
  if (!orgnr.length) return new Map();
  const [oms, alle] = await Promise.all([
    omsetning(env, orgnr),
    d.prepare(`SELECT orgnr, sum(kunder) AS n FROM regnbyraa WHERE orgnr IN (${orgnr.map(() => '?').join(',')}) GROUP BY orgnr`).bind(...orgnr).all(),
  ]);
  const n = new Map(alle.results.map(x => [x.orgnr, x.n]));
  return new Map(orgnr.map(o => {
    const r = oms.get(o), k = n.get(o), pk = r?.rev != null && k ? Math.round(r.rev / k) : null;
    // Under 500 kr per kunde er som regel en feil i registeret (omsetning ført i tusen kroner) eller et byrå der
    // omsetningen ligger i et annet selskap i kjeden. Da vises ikke tallet.
    return [o, pk >= 500 ? { omsetning: r.rev, omsetning_aar: r.ar, omsetning_per_kunde: pk } : {}];
  }));
}

// Sammenligning av omsetning per kunde med andre byråer. Grunnlaget er byråene som er godkjent av Finanstilsynet, har
// minst 20 kunder og et tall for omsetning per kunde (samme regel som over). Listen er lik for alle byråer, så den
// mellomlagres i et døgn per bygging av kundetabellene. Tre grupper: alle, de 50 nærmeste i antall kunder og samme fylke.
// Gjennomsnittet er med, men noen få byråer med svært høy omsetning per kunde trekker det langt opp, så de fleste byråene
// ligger under det. Medianen sier derfor mer om et vanlig byrå, og hver gruppe har også tallene for 10.–90. persentil.
const FYLKE = { '03': 'Oslo', 11: 'Rogaland', 15: 'Møre og Romsdal', 18: 'Nordland', 31: 'Østfold', 32: 'Akershus', 33: 'Buskerud', 34: 'Innlandet',
  39: 'Vestfold', 40: 'Telemark', 42: 'Agder', 46: 'Vestland', 50: 'Trøndelag', 55: 'Troms', 56: 'Finnmark' };
// Fordelingen: antall byråer per 2 500 kr (per 5 000 kr i grupper under 400 byråer, så søylene ikke blir for tynne),
// fra 0 til 100 000 kr. Den siste søylen er 100 000 kr og mer.
const FORDELING_TIL = 100000, FIN_FRA = 400;
// Holdingselskaper blant kundene: samme regel som topplisten over holdingselskaper (scripts/bygg_holding.py), uten kravet
// om en personlig eier. Holdingselskaper har som regel enkle regnskap, så byråer med mange av dem får lav omsetning per kunde.
const HOLDING = "(nace IN ('64.210', '64.220', '64.323') OR (form = 'AS' AND (navn LIKE '%HOLDING%' OR navn LIKE '%INVEST%')))";
const MIN_UTEN = 20; // omsetning per kunde uten holdingselskaper bare for regnskapsselskaper med minst så mange andre kunder
const SAMMENLIGNING = 'Sammenligningen gjelder regnskapsselskaper som er godkjent av Finanstilsynet, har minst 20 kunder og omsetning i Regnskapsregisteret, og tar ikke med selskapet selv. lavere er hvor mange regnskapsselskaper i gruppen som har lavere omsetning per kunde, og persentil er det samme i prosent av gruppen (fra 1 til 99; 91 betyr at 91 % har lavere). Bruk gjerne persentiler når du forklarer: regnskapsførere er vant til dem. median er regnskapsselskapet i midten (50. persentil) når gruppen sorteres etter omsetning per kunde: halvparten har mer og halvparten mindre. gjennomsnitt er summen av omsetning per kunde delt på antall regnskapsselskaper; noen få regnskapsselskaper med svært høy omsetning per kunde trekker det opp, og under_gjennomsnittet er hvor mange som ligger under det. nedre_kvartil og ovre_kvartil er 25. og 75. persentil. fordeling er antall regnskapsselskaper per fordeling_steg kr i omsetning per kunde, fra 0 til 100 000 kr, og den siste søylen er 100 000 kr og mer. persentil_10_til_90 er de samme tallene bare for regnskapsselskapene fra 10. til 90. persentil i gruppen (fra fra_kr til til_kr), så noen få regnskapsselskaper med svært høy eller lav omsetning per kunde ikke trekker gjennomsnittet. uten_holding er omsetning per kunde når holdingselskapene ikke regnes med blant kundene (næringskode for holding eller egeninvestering, eller aksjeselskaper med «Holding» eller «Invest» i navnet), for regnskapsselskaper med minst 20 andre kunder. Omsetningen er den samme, så tallet blir høyere, mest for regnskapsselskaper med mange holdingselskaper. uten_holding i naermest_i_storrelse er det samme tallet for hvert regnskapsselskap. uten_naeringskode er aksjeselskapene blant kundene som står uten næringskode (00.000) i Enhetsregisteret. Mange av dem ser ut som holdingselskaper, men de regnes ikke med, så holdingandelen er heller for lav enn for høy.';

async function grunnlag(env, d, hentet) {
  const key = new Request(new URL(`/_mellomlager/byraa-per-kunde-2/${encodeURIComponent(hentet || 'ukjent')}`, env.MCP_RESOURCE || 'http://localhost/').href);
  const hit = await caches.default.match(key).catch(() => null);
  if (hit) return hit.json();
  const b = (await d.prepare(`SELECT orgnr, max(navn) AS navn, max(knr) AS knr, sum(kunder) AS n FROM regnbyraa GROUP BY orgnr
    HAVING n >= 20 AND max(godkjenning LIKE 'Godkjent%') = 1`).all()).results;
  const ids = JSON.stringify(b.map(x => x.orgnr));
  const [oms, hold] = await Promise.all([
    env.DB.prepare(`SELECT a.org, a.rev FROM aar a JOIN json_each(?) k ON k.value = a.org WHERE a.ar = (SELECT max(ar) FROM aar b WHERE b.org = a.org)`).bind(ids).all(),
    d.prepare(`SELECT byraa, count(*) AS h FROM regnkunde WHERE byraa IN (SELECT value FROM json_each(?)) AND ${HOLDING} GROUP BY byraa`).bind(ids).all(),
  ]);
  const rev = new Map(oms.results.map(x => [x.org, x.rev])), hk = new Map(hold.results.map(x => [x.byraa, x.h]));
  // pk: omsetning per kunde. pu: omsetning per kunde uten holdingselskaper (0 når byrået har for få andre kunder).
  const liste = b.map(x => {
    const r = rev.get(x.orgnr), h = hk.get(x.orgnr) || 0;
    return { o: x.orgnr, navn: x.navn, knr: x.knr, n: x.n, pk: r != null ? Math.round(r / x.n) : 0, pu: r != null && x.n - h >= MIN_UTEN ? Math.round(r / (x.n - h)) : 0 };
  }).filter(x => x.pk >= 500);
  await caches.default.put(key, new Response(JSON.stringify(liste), { headers: { 'Cache-Control': 'max-age=86400' } })).catch(() => {});
  return liste;
}

const kvantil = (v, p) => { const i = p * (v.length - 1), l = Math.floor(i); return Math.round(v[l] + (v[Math.ceil(i)] - v[l]) * (i - l)); };
// Tallene for én gruppe. v er omsetning per kunde sortert stigende, pk byråets eget tall.
function gruppe(v, pk, steg = v.length >= FIN_FRA ? 2500 : 5000) {
  const soyler = FORDELING_TIL / steg + 1, fordeling = Array(soyler).fill(0);
  for (const x of v) fordeling[Math.min(soyler - 1, Math.floor(x / steg))]++;
  const snitt = Math.round(v.reduce((s, x) => s + x, 0) / v.length);
  return { antall_byraaer: v.length, lavere: v.filter(x => x < pk).length, median: kvantil(v, 0.5), gjennomsnitt: snitt,
    under_gjennomsnittet: v.filter(x => x < snitt).length, nedre_kvartil: kvantil(v, 0.25), ovre_kvartil: kvantil(v, 0.75), fordeling_steg: steg, fordeling };
}
const kort = g => ({ antall_byraaer: g.antall_byraaer, lavere: g.lavere, median: g.median, gjennomsnitt: g.gjennomsnitt, under_gjennomsnittet: g.under_gjennomsnittet });
// Gruppen, byråets persentil i den, og de samme tallene for byråene fra 10. til 90. persentil. Dashboardet tegner alt (full). Claude får fordelingen bare for hele
// gruppen med alle kundene, som før, og de andre tallene uten fordelingen.
function variant(tall, pk, full, medFordeling = full) {
  const v = [...tall].sort((a, b) => a - b), g = gruppe(v, pk), fra = kvantil(v, 0.1), til = kvantil(v, 0.9);
  const m = gruppe(v.filter(x => x >= fra && x <= til), pk, g.fordeling_steg);
  const persentil = Math.min(99, Math.max(1, Math.round((g.lavere / g.antall_byraaer) * 100)));
  return { ...(medFordeling ? g : kort(g)), persentil, persentil_10_til_90: { fra_kr: fra, til_kr: til, ...(full ? m : kort(m)) } };
}

async function sammenlign(env, d, b, n, per, hentet, full) {
  const pk = per?.omsetning_per_kunde;
  if (!env.DB || !pk) return null;
  const [liste, hr] = await Promise.all([grunnlag(env, d, hentet), d.prepare(`SELECT sum(${HOLDING}) AS h, sum(nace = '00.000' AND form = 'AS') AS u FROM regnkunde WHERE byraa = ?`).bind(b.orgnr).first()]);
  const alle = liste.filter(x => x.o !== b.orgnr);
  if (alle.length < 50) return null;
  const h = hr?.h || 0, uten = n - h, pu = uten >= MIN_UTEN ? Math.round(per.omsetning / uten) : null;
  const naer = [...alle].sort((x, y) => Math.abs(x.n - n) - Math.abs(y.n - n) || y.n - x.n);
  const str = naer.slice(0, 50), fra = Math.min(...str.map(x => x.n)), til = Math.max(...str.map(x => x.n));
  const fnr = String(b.knr || '').slice(0, 2), fylke = FYLKE[fnr], iFylke = fylke ? alle.filter(x => String(x.knr || '').startsWith(fnr)) : [];
  // Hver gruppe med alle kundene (fordelingen er med i Claude, som før) og uten holdingselskapene blant kundene
  const tall = (l, navn, beskrivelse, ekstra) => {
    const u = l.filter(x => x.pu >= 500);
    return { ...navn, beskrivelse, ...ekstra, ...variant(l.map(x => x.pk), pk, full, true),
      uten_holding: pu && u.length >= 10 ? variant(u.map(x => x.pu), pu, full) : null };
  };
  return {
    grupper: [
      tall(alle, { gruppe: 'alle', navn: 'Alle selskaper' }, 'alle godkjente regnskapsselskaper i Norge'),
      tall(str, { gruppe: 'storrelse', navn: 'Samme størrelse' }, `de 50 selskapene som ligner mest i antall kunder (${fra}–${til} kunder)`, { fra_kunder: fra, til_kunder: til }),
      ...(iFylke.length >= 10 ? [tall(iFylke, { gruppe: 'fylke', navn: fylke }, `selskapene i ${fylke}`)] : []),
    ],
    uten_holding: { holdingkunder: h, andel_holding_prosent: n ? runde((h / n) * 100, 1) : null, kunder: uten, omsetning_per_kunde: pu, uten_naeringskode: hr?.u || 0 },
    naermest_i_storrelse: [...naer.slice(0, 6).map(x => ({ orgnr: x.o, navn: nice(x.navn), kunder: x.n, omsetning_per_kunde: x.pk, uten_holding: x.pu || null })),
      { orgnr: b.orgnr, navn: nice(b.navn), kunder: n, omsetning_per_kunde: pk, uten_holding: pu, dette_byraaet: true }].sort((x, y) => y.omsetning_per_kunde - x.omsetning_per_kunde),
    merknad: SAMMENLIGNING,
  };
}

// Største kunder etter omsetning: omsetningen ligger i regnskapsdatabasen, så kundene sendes dit som én JSON-liste
// (json_each slipper grensen på 100 parametere). Bare kunder med regnskap i Regnskapsregisteret kommer med.
async function etterOmsetning(env, d, o, r, W, B, antall, side) {
  if (!env.DB) throw new Kildefeil('Regnskapstallene er ikke tilgjengelige akkurat nå.');
  const alle = (await d.prepare(`SELECT klient FROM regnkunde WHERE ${W}`).bind(...B).all()).results.map(x => x.klient);
  const ids = JSON.stringify(alle);
  const SISTE = 'a.ar = (SELECT max(ar) FROM aar b WHERE b.org = a.org) AND a.rev IS NOT NULL';
  const [topp, ant] = await env.DB.batch([
    env.DB.prepare(`SELECT a.org FROM aar a JOIN json_each(?) k ON k.value = a.org WHERE ${SISTE} ORDER BY a.rev DESC LIMIT ? OFFSET ?`).bind(ids, antall, side * antall),
    env.DB.prepare(`SELECT count(*) AS n FROM aar a JOIN json_each(?) k ON k.value = a.org WHERE ${SISTE}`).bind(ids),
  ]);
  const rekke = topp.results.map(x => x.org);
  const rader = rekke.length ? (await d.prepare(`SELECT * FROM regnkunde WHERE byraa = ? AND rolle = ? AND klient IN (SELECT value FROM json_each(?))`).bind(o, r, JSON.stringify(rekke)).all()).results : [];
  const pos = new Map(rekke.map((k, i) => [k, i]));
  return { rader: rader.sort((x, y) => pos.get(x.klient) - pos.get(y.klient)), medRegnskap: ant.results[0]?.n ?? 0 };
}

export async function kunder(env, o, a = {}) {
  const d = db(env);
  const byr = (await d.prepare('SELECT * FROM regnbyraa WHERE orgnr = ?').bind(o).all()).results;
  const r = ROLLE[a.rolle] || (byr.sort((x, y) => y.kunder - x.kunder)[0]?.rolle ?? 'R');
  const b = byr.find(x => x.rolle === r), annen = byr.find(x => x.rolle !== r);
  if (!b) {
    return rensk({
      orgnr: o, rolle: NAVN[r], antall_kunder: 0,
      merknad: `Ingen virksomheter har registrert ${o} som ${NAVN[r]}.${annen ? ` Selskapet er registrert som ${NAVN[annen.rolle]} for ${annen.kunder} virksomheter: spør med rolle «${annen.rolle === 'R' ? 'regnskapsforer' : 'revisor'}».` : ' Sjekk at det er organisasjonsnummeret til regnskapsføreren eller revisoren, for eksempel med sok_selskap.'}`,
      kilde: KILDE,
    });
  }
  const f = await filtre(a);
  const W = ['byraa = ?', 'rolle = ?', ...f.where].join(' AND '), B = [o, r, ...f.binds];
  const antall = Math.min(a.antall || 25, 50), side = a.side || 0;
  const ettAar = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
  const [tot, former, bransjer, kommuner, liste, m] = await Promise.all([
    d.prepare(`SELECT count(*) AS n, sum(dato >= ?) AS nye, sum(status IS NOT NULL) AS urolige FROM regnkunde WHERE ${W}`).bind(ettAar, ...B).first(),
    d.prepare(`SELECT form, count(*) AS n FROM regnkunde WHERE ${W} GROUP BY form ORDER BY n DESC LIMIT 8`).bind(...B).all(),
    d.prepare(`SELECT nace, count(*) AS n FROM regnkunde WHERE ${W} AND nace IS NOT NULL GROUP BY nace ORDER BY n DESC LIMIT 10`).bind(...B).all(),
    d.prepare(`SELECT knr, count(*) AS n FROM regnkunde WHERE ${W} GROUP BY knr ORDER BY n DESC LIMIT 10`).bind(...B).all(),
    a.sortering === 'storst_omsetning' ? etterOmsetning(env, d, o, r, W, B, antall, side)
      : d.prepare(`SELECT * FROM regnkunde WHERE ${W} ORDER BY ${SORT[a.sortering] || SORT.flest_ansatte} LIMIT ? OFFSET ?`).bind(...B, antall, side * antall).all().then(x => ({ rader: x.results })),
    meta(d),
  ]);
  const koder = [...new Set([...bransjer.results.map(x => x.nace), ...liste.rader.map(x => x.nace)].filter(Boolean))];
  const [knavn, nnavn, oms, pk] = await Promise.all([
    kommunenavn(),
    env.DB && koder.length ? env.DB.prepare(`SELECT kode, navn FROM naering WHERE kode IN (${koder.map(() => '?').join(',')})`).bind(...koder).all().then(x => new Map(x.results.map(y => [y.kode, y.navn]))) : new Map(),
    omsetning(env, liste.rader.map(x => x.klient)),
    perKunde(env, d, [o]),
  ]);
  const bransje = k => (k ? `${k} ${nnavn.get(k) || ''}`.trim() : null);
  // Sammenligningen med andre byråer bare på første side uten filtre (den gjelder byrået, ikke kundeutvalget)
  const sam = !f.where.length && !side && pk.get(o)?.omsetning_per_kunde
    ? await sammenlign(env, d, b, byr.reduce((s, x) => s + x.kunder, 0), pk.get(o), m.hentet, !!a[FRA_DASHBOARD]).catch(e => { console.error('sammenligning', e?.message || e); return null; })
    : null;
  return rensk({
    byraa: { orgnr: o, navn: nice(b.navn), form: b.form, godkjenning: b.godkjenning, kommune: knavn.get(b.knr), rolle: NAVN[r], ...pk.get(o) },
    sammenligning: sam,
    antall_kunder: tot.n,
    totalt_som_rolle: f.where.length ? b.kunder : null,
    nye_siste_12_maaneder: tot.nye,
    konkurs_eller_avvikling: tot.urolige || null,
    filter: rensk({ kommune: a.kommune, naeringskode: a.naeringskode, organisasjonsform: a.organisasjonsform }),
    fordeling: {
      organisasjonsform: former.results.map(x => ({ form: x.form, antall: x.n })),
      bransje: bransjer.results.map(x => ({ bransje: bransje(x.nace), antall: x.n })),
      kommune: kommuner.results.map(x => ({ kommune: x.knr ? knavn.get(x.knr) || x.knr : UTEN, antall: x.n })),
    },
    kunder: liste.rader.map(x => {
      const reg = oms.get(x.klient);
      return {
        orgnr: x.klient, navn: nice(x.navn), form: x.form, kommune: x.knr ? knavn.get(x.knr) || x.knr : UTEN, bransje: bransje(x.nace), ansatte: x.ans,
        omsetning: reg?.rev, omsetning_aar: reg?.rev != null ? reg.ar : null, status: x.status, registrert: x.dato,
      };
    }),
    sortering: a.sortering === 'storst_omsetning' ? `Etter siste omsetning. ${liste.medRegnskap} av ${tot.n} kunder har regnskap i Regnskapsregisteret; de andre (for eksempel enkeltpersonforetak) er ikke med i denne sorteringen.` : null,
    side, flere: (liste.medRegnskap ?? tot.n) > (side + 1) * antall ? `Viser ${side * antall + 1} til ${side * antall + liste.rader.length} av ${liste.medRegnskap ?? tot.n}. Bruk side ${side + 1} for flere.` : null,
    annen_rolle: annen ? `Selskapet er også registrert som ${NAVN[annen.rolle]} for ${annen.kunder} virksomheter.` : null,
    merknad: `${MERKNAD} Omsetningen er fra siste regnskap i Regnskapsregisteret, i hele kroner.${pk.get(o)?.omsetning_per_kunde ? ` ${PER_KUNDE}` : ''}`,
    oppdatert: m.hentet,
    kilde: KILDE,
  });
}

// Byråene med flest kunder, eventuelt bare kunder i en kommune eller bransje, eller byråer i en kommune
export async function storsteByraa(env, a = {}) {
  const d = db(env), r = ROLLE[a.rolle] || 'R', antall = Math.min(a.antall || 20, 50);
  const f = await filtre(a, 'k.');
  const byk = a.byraa_kommune ? await kommunenummer(a.byraa_kommune) : null;
  let rader, totalt;
  if (f.where.length) {
    const W = ['k.rolle = ?', ...f.where, ...(byk ? ['b.knr = ?'] : [])].join(' AND '), B = [r, ...f.binds, ...(byk ? [byk] : [])];
    [rader, totalt] = await Promise.all([
      d.prepare(`SELECT k.byraa AS orgnr, count(*) AS n, b.navn, b.form, b.godkjenning, b.knr, b.kunder FROM regnkunde k
        JOIN regnbyraa b ON b.orgnr = k.byraa AND b.rolle = k.rolle WHERE ${W} GROUP BY k.byraa ORDER BY n DESC LIMIT ?`).bind(...B, antall).all(),
      d.prepare(`SELECT count(*) AS n FROM regnkunde k JOIN regnbyraa b ON b.orgnr = k.byraa AND b.rolle = k.rolle WHERE ${W}`).bind(...B).first(),
    ]);
  } else {
    const W = ['rolle = ?', ...(byk ? ['knr = ?'] : [])].join(' AND '), B = [r, ...(byk ? [byk] : [])];
    [rader, totalt] = await Promise.all([
      d.prepare(`SELECT orgnr, kunder AS n, navn, form, godkjenning, knr, kunder FROM regnbyraa WHERE ${W} ORDER BY kunder DESC LIMIT ?`).bind(...B, antall).all(),
      d.prepare(`SELECT sum(kunder) AS n, count(*) AS byraaer FROM regnbyraa WHERE ${W}`).bind(...B).first(),
    ]);
  }
  const [knavn, m, pk] = await Promise.all([kommunenavn(), meta(d), perKunde(env, d, rader.results.map(x => x.orgnr))]);
  return rensk({
    rolle: NAVN[r],
    filter: rensk({ kundenes_kommune: a.kommune, kundenes_naeringskode: a.naeringskode, kundenes_organisasjonsform: a.organisasjonsform, byraaets_kommune: a.byraa_kommune }),
    kundeforhold_totalt: totalt?.n,
    antall_byraaer: totalt?.byraaer,
    byraaer: rader.results.map((x, i) => ({
      plass: i + 1, orgnr: x.orgnr, navn: nice(x.navn), form: x.form, godkjenning: x.godkjenning, kommune: knavn.get(x.knr),
      kunder: x.n, kunder_totalt: f.where.length ? x.kunder : null,
      andel: f.where.length && totalt?.n ? `${runde(x.n / totalt.n * 100, 1)} %` : null,
      ...pk.get(x.orgnr),
    })),
    merknad: `${MERKNAD} Kjeder med flere selskaper (for eksempel ett selskap per kontor) står som hvert sitt selskap. ${PER_KUNDE}`,
    oppdatert: m.hentet,
    kilde: KILDE,
  });
}
