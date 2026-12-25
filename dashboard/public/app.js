// Kløver Dashboard. Henter alt fra /api/ (mcp/src/dashboard.js), de samme funksjonene som i Kløver MCP for Claude.
// Adresser: #/ oversikt, #/overvaking, #/selskap/<orgnr>/<fane>, #/person/<id>.
// Sikkerhetsreglene (_headers) tillater ingen innebygde stiler, så stolper tegnes med SVG og <progress>, ikke style="…".
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
// Squircle-hjørner (som hos Apple) der nettleseren kan tegne dem: Chrome og Edge i dag, Safari når Apple slipper det.
// Lager et ekstra stilark med en kopi av hver regel som har border-radius: 1,6 × radiusen og corner-shape superellipse(1.8).
// Da er hjørnet like dypt som før, men overgangen mot sidene blir glattere. Piller (90 px og mer), sirkler (%) og
// små radiuser (under 6 px) forblir runde. Nettlesere uten corner-shape beholder de vanlige runde hjørnene.
(function squircle() {
  if (!window.CSS?.supports?.('corner-shape', 'superellipse(1.8)') || !('adoptedStyleSheets' in document)) return;
  const HJ = ['top-left', 'top-right', 'bottom-right', 'bottom-left'], rot = getComputedStyle(document.documentElement);
  // Omtrentlig størrelse i px, bare for å skille piller og små radiuser fra resten
  const px = t => {
    const m = /^(-?[\d.]+)(px|r?em)?$/.exec(t.replace(/var\((--[\w-]+)\)/g, (_, n) => rot.getPropertyValue(n).trim()));
    return m ? +m[1] * (m[2] && m[2] !== 'px' ? 16 : 1) : NaN;
  };
  const hjorner = st => HJ.map(h => {
    const p = `border-${h}-radius`, f = `corner-${h}-shape`, v = st.getPropertyValue(p).trim();
    if (!v) return '';
    const imp = st.getPropertyPriority(p) ? '!important' : '', d = v.split(/\s+/), n = d.map(px);
    if (v === 'inherit') return `${f}:inherit${imp};`;
    if (d.some(t => t.includes('%')) || n.some(x => x >= 90) || !n.some(x => x >= 6)) return `${f}:round${imp};`;
    return `${p}:${d.map(t => `calc(${t} * 1.6)`).join(' ')}${imp};${f}:superellipse(1.8)${imp};`;
  }).join('');
  const kopi = regler => [...regler].map(r => {
    if (r instanceof CSSStyleRule) { const d = hjorner(r.style); return d ? `${r.selectorText}{${d}}` : ''; }
    if (!r.cssRules || r instanceof CSSKeyframesRule) return '';
    const inn = kopi(r.cssRules);
    return inn ? `${r.cssText.slice(0, r.cssText.indexOf('{'))}{${inn}}` : '';
  }).join('');
  const ark = new CSSStyleSheet();
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, ark];
  const lag = () => ark.replaceSync([...document.styleSheets].map(s => { try { return kopi(s.cssRules); } catch (e) { return ''; } }).join(''));
  lag();
  // Et stilark som ikke er ferdig lastet ennå, tas med når det kommer
  document.querySelectorAll('link[rel="stylesheet"]').forEach(l => l.sheet || l.addEventListener('load', lag, { once: true }));
})();
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const nf = new Intl.NumberFormat('nb-NO');
const nf1 = new Intl.NumberFormat('nb-NO', { maximumFractionDigits: 1 });
const app = $('#app');
// Abonnementet: månedlig eller årlig, som på kloverdata.no. /api/kjop (mcp/src/dashboard.js) sender kunden til kassen
// hos betalingsløsningen, med prøveperiode første gang. AAR_KLAR: årsvalget vises bare når årsprisen finnes.
const AAR_KLAR = true;
const ABO = {
  maaned: { url: '/api/kjop?valg=maaned', kr: '159 kr', per: 'i måneden eks. mva.', binding: 'Ingen binding. Si opp når du vil' },
  aar: { url: '/api/kjop?valg=aar', kr: '1 499 kr', per: 'i året eks. mva.', binding: 'Betales for ett år om gangen. Si opp når du vil' },
};
// Pro på kjøpssiden (når PRO_KLAR): samme priser som på kloverdata.no (PAKKE_PRIS i assets/app.js)
const ABO_PRO = {
  maaned: { ...ABO.maaned, url: '/api/kjop?valg=maaned&pakke=pro', kr: '349 kr' },
  aar: { ...ABO.aar, url: '/api/kjop?valg=aar&pakke=pro', kr: '3 290 kr' },
};
const ABO_SPAR = 20; // 12 × 159 kr = 1 908 kr, så årsprisen er 21 % lavere (Pro: 12 × 349 kr = 4 188 kr, 21 %). Vi skriver 20 %.
const NETTSIDE = 'https://kloverdata.no';
const PDF = 'https://data.brreg.no/regnskapsregisteret/regnskap/aarsregnskap/kopi';
const LOGO = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M8.5 2a6.5 6.5 0 0 1 6.5 6.5V15H8.5a6.5 6.5 0 1 1 0-13z"/><path d="M23.5 2a6.5 6.5 0 1 1 0 13H17V8.5A6.5 6.5 0 0 1 23.5 2z"/><path d="M17 17h6.5a6.5 6.5 0 1 1-6.5 6.5z"/><path d="M8.5 17H15v6.5A6.5 6.5 0 1 1 8.5 17z"/></svg>';
// Logoen folder seg ut første gang den vises i et besøk (.kl-ut i stil.css). Klassen tas bort når det siste bladet er
// ute, så logoen står stille når siden tegnes på nytt.
try { if (!sessionStorage.getItem('kl-ut')) { sessionStorage.setItem('kl-ut', '1'); document.documentElement.classList.add('kl-ut'); } } catch { /* uten lagring: ingen animasjon */ }
addEventListener('animationend', e => { if (e.animationName === 'kl-ut' && !e.target.nextElementSibling) document.documentElement.classList.remove('kl-ut'); });
// Logoen i menyen folder seg ut igjen, blad for blad, når den trykkes. Ikke på nytt mens den fortsatt folder seg ut.
// Ingenting skjer når musa er over den.
document.addEventListener('click', e => {
  const h = document.documentElement;
  if (!e.target.closest('.meny .logo') || h.classList.contains('kl-ut')) return;
  void h.offsetWidth;
  h.classList.add('kl-ut');
});
const HAKE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>';
const SOK = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
// Ikonene i menyen (strek, farge fra teksten)
const ikon = d => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
// Alle brytere (.bryter) glir som bryterne på kløver.com: en tommel bak knappen som er valgt (aria-pressed), som flytter
// seg når valget endres. Brytere som tegnes på nytt (samme aria-label), glir fra der tommelen var. Tommelen plasseres
// på nytt når bryteren endrer størrelse eller blir synlig. Stilen settes fra skriptet (CSSOM), som CSP-en tillater.
const tommelSist = new Map();
function tommel(el) {
  if (!el?.isConnected) return;
  let th = el.querySelector(':scope > .tommel');
  const ny = !th;
  if (ny) { th = document.createElement('span'); th.className = 'tommel'; th.setAttribute('aria-hidden', 'true'); el.prepend(th); }
  const on = el.querySelector(':scope > [aria-pressed="true"]');
  if (!on || !on.offsetWidth) { th.style.opacity = '0'; return; }
  const navn = el.getAttribute('aria-label'), key = navn ? `${location.hash.split('/').slice(0, 3).join('/')}|${navn}` : null;
  // Målt med desimaler (offsetWidth og offsetLeft rundes til hele piksler, og i Safari ble tommelen da litt for bred og
  // stakk ut på høyre side). k tar høyde for at bryteren kan være skalert, for eksempel mens et vindu åpnes.
  const er = el.getBoundingClientRect(), r = on.getBoundingClientRect(), k = el.offsetWidth ? er.width / el.offsetWidth : 1;
  const pos = { w: r.width / k, h: r.height / k, x: (r.left - er.left) / k - el.clientLeft, y: (r.top - er.top) / k - el.clientTop };
  const sett = q => Object.assign(th.style, { opacity: '1', width: `${q.w}px`, height: `${q.h}px`, transform: `translate(${q.x}px,${q.y}px)` });
  if (ny) {
    const fra = key && tommelSist.get(key);
    th.style.transition = 'none';
    sett(fra || pos);
    void th.offsetWidth; th.style.transition = '';
    if (fra) sett(pos);
  } else sett(pos);
  if (key) tommelSist.set(key, pos);
}
const tommelRO = typeof ResizeObserver === 'function' ? new ResizeObserver(es => es.forEach(e => tommel(e.target))) : null;
const tommelKjent = new WeakSet();
function glid(el) {
  if (!tommelKjent.has(el)) { tommelKjent.add(el); el.classList.add('glir'); tommelRO?.observe(el); }
  tommel(el);
}
new MutationObserver(ms => {
  const nye = new Set();
  for (const m of ms) {
    if (m.type === 'attributes') { const f = m.target.parentElement; if (f && tommelKjent.has(f)) nye.add(f); continue; }
    for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches('.bryter')) nye.add(n); n.querySelectorAll('.bryter').forEach(x => nye.add(x)); }
  }
  nye.forEach(glid);
}).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-pressed'] });
document.querySelectorAll('.bryter').forEach(glid);
const IKON = {
  // De samme strekikonene som i prototypen (hus, øye, skjold, flagg, dokument, trakt, personer, lag, spire og søyler)
  oversikt: ikon('<path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z"/>'),
  overvaking: ikon('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>'),
  kundekontroll: ikon('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>'),
  sanksjonssjekk: ikon('<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>'),
  rapporter: ikon('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>'),
  segmentering: ikon('<path d="M4 5h16l-6 7.5V19l-4 1.5v-8z"/>'),
  regnskapsforere: ikon('<circle cx="9" cy="8.5" r="3"/><path d="M3.5 19c.6-3 2.8-4.6 5.5-4.6s4.9 1.6 5.5 4.6"/><path d="M15.5 5.8a3 3 0 0 1 0 5.4M17.5 14.6c1.6.6 2.7 2 3 4.4"/>'),
  nyetableringer: ikon('<path d="M12 21v-9M12 12c0-4 3-6.5 7-6.5 0 4-3 6.5-7 6.5zM12 14c0-3-2.3-5-5.5-5 0 3 2.3 5 5.5 5z"/>'),
  bransjetall: ikon('<path d="M4 20h16M7 16v-4M12 16V7M17 16v-7"/>'),
  holding: ikon('<path d="M12 3 3 7.5 12 12l9-4.5z"/><path d="m3 12 9 4.5 9-4.5M3 16.5 12 21l9-4.5"/>'),
  nettside: ikon('<path d="M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>'),
  ut: ikon('<path d="M15 4h3.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H15"/><path d="M10 16.5 14.5 12 10 7.5"/><path d="M14.5 12H4"/>'),
  kopi: ikon('<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'),
  // Kontokortet øverst i menyen, faktaene og dokumentene på selskapssiden
  velg: ikon('<path d="m8 9 4-4 4 4M8 15l4 4 4-4"/>'),
  mappe: ikon('<path d="M3.5 7.5a2 2 0 0 1 2-2h3.8l2 2h7.2a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>'),
  klode: ikon('<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.3 2.4 3.5 5.2 3.5 8.5s-1.2 6.1-3.5 8.5c-2.3-2.4-3.5-5.2-3.5-8.5s1.2-6.1 3.5-8.5z"/>'),
  liste: ikon('<path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01"/>'),
  person: ikon('<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5"/>'),
  bygg: ikon('<path d="M4 20V6.5L12 3l8 3.5V20"/><path d="M9 20v-5h6v5M8 9.5h.01M12 9.5h.01M16 9.5h.01"/>'),
  kalender: ikon('<rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M4 10h16M9 3v4M15 3v4"/>'),
  stjerne: '<svg class="i stjerne" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5c.4 4.6 3.9 8.1 8.5 8.5-4.6.4-8.1 3.9-8.5 8.5-.4-4.6-3.9-8.1-8.5-8.5 4.6-.4 8.1-3.9 8.5-8.5z"/></svg>',
  pluss: ikon('<path d="M12 5v14M5 12h14"/>'),
  hake: ikon('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
  konto: ikon('<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c.6-3.6 3.4-5.5 7-5.5s6.4 1.9 7 5.5"/>'),
  kort: ikon('<rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="M3 10h18"/><path d="M7 15h3"/>'),
  claude: ikon('<path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8"/>'),
  hjelp: ikon('<circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.6"/><path d="M12 17h.01"/>'),
  meny: ikon('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  lukk: ikon('<path d="M6 6l12 12M18 6 6 18"/>'),
  dok: ikon('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>'),
  revisor: ikon('<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4"/><path d="m9.8 14.2 2 2 3.6-4"/>'),
  pil: ikon('<path d="m9 6 6 6-6 6"/>'),
  opp: ikon('<path d="m7 14 5-5 5 5"/>'),
  mer: ikon('<path d="M5 12h.01M12 12h.01M19 12h.01"/>'),
  last: ikon('<path d="M12 4v11"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M5 19.5h14"/>'),
  slett: ikon('<path d="M4.5 7h15"/><path d="M9.5 7V4.5h5V7"/><path d="m6.5 7 .9 12.5h9.2L17.5 7"/><path d="M10.5 11v5M13.5 11v5"/>'),
};
// ⌘K på Mac, Ctrl K ellers
const SOKTAST = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘K' : 'Ctrl K';
const PLUSS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';

// ---------- Formatering ----------
const initialer = navn => String(navn || '').split(/\s+/).filter(w => /^[A-Za-zÆØÅæøå]/.test(w)).slice(0, 2).map(w => w[0]).join('').toUpperCase();
const orgnrTekst = o => String(o || '').replace(/^(\d{3})(\d{3})(\d{3})$/, '$1 $2 $3');
const dato = v => (/^\d{4}-\d{2}-\d{2}/.test(v || '') ? v.slice(0, 10).split('-').reverse().join('.') : v);
const pst = p => (p == null || p === '' ? '' : `${nf1.format(+p)} %`);
// Beløp kort: 1,61 mrd. kr, 21,6 mill. kr, 412 000 kr
// Byråets omsetning delt på alle kundene (regnskapsforer_kunder i MCP-en): to store tall, og hvor byrået ligger blant
// andre godkjente byråer (sammenligning). Gruppen (alle, samme størrelse, fylke), kundene (alle eller uten
// holdingselskaper) og om grafen viser alle byråene eller 10.–90. persentil, velges i tre nedtrekkslister og tegnes på
// nytt uten nytt kall. Høyder og posisjoner settes med CSSOM i sammStil, siden CSP-en ikke tillater style="…".
// Byråets orgnr → { s: sammenligning, b: byraa, g: valgt gruppe, k: 'alle' eller 'uten' (holdingselskaper), m: false for hele fordelingen }
const SAMM = new Map();
// Fordelingen kommer fra MCP-en: antall byråer per fordeling_steg kr (2 500 eller 5 000), og den siste søylen er 100 000 kr og mer
const sammSkala = g => {
  const steg = g.fordeling_steg || 10000, n = g.fordeling.length, bredde = steg * n;
  return { steg, n, x: v => (Math.min(Math.max(v, 0), bredde - 1) / bredde) * 100, nr: v => Math.min(n - 1, Math.floor(v / steg)) };
};
// Persentilen til byrået: andelen av gruppen som har lavere omsetning per kunde, fra 1 til 99 (samme regel som i MCP-en)
const persentil = (lavere, antall) => Math.min(99, Math.max(1, Math.round((lavere / antall) * 100)));
// 10.–90. persentil: persentil_10_til_90 fra MCP-en (midterste_80_prosent i eldre svar)
const p1090 = g => g.persentil_10_til_90 || g.midterste_80_prosent;
const kortNavn = n => String(n || '').replace(/\s+(AS|ASA|SA|ANS|DA)$/i, '');
// «Alle byråer» står først og er valgt fra start (eldre svar fra MCP-en hadde den sist)
const sammGrupper = s => [...s.grupper].sort((x, y) => (y.gruppe === 'alle') - (x.gruppe === 'alle'));
// Grafen er laget som SSBs lønnsfordeling: søylene under snittet er mørke og de over lyse, medianen er en stiplet strek og
// snittet en hel, med tallet ved siden av. Byrået selv har en tynn strek og navnet på samme høyde, og søylen der det ligger
// er svart. Høyden følger den høyeste vanlige søylen, så den siste (100 000 kr og mer) kan bli kuttet. Da er den litt
// lavere enn de høyeste og får tallet over seg. Overskriften gjelder alltid hele gruppen, også når grafen viser 10.–90. persentil.
function sammenligning(orgnr) {
  const e = SAMM.get(orgnr) || {}, { s, b } = e;
  if (!s?.grupper?.length || !b?.omsetning_per_kunde) return '';
  const grupper = sammGrupper(s), G = grupper.find(x => x.gruppe === e.g) || grupper[0], hu = s.uten_holding;
  const kanUten = !!(G.uten_holding && hu?.omsetning_per_kunde), uten = kanUten && e.k === 'uten';
  const hel = uten ? G.uten_holding : G, kanMidt = !!p1090(hel)?.fordeling, midt = kanMidt && e.m !== false;
  const g = midt ? p1090(hel) : hel, pk = uten ? hu.omsetning_per_kunde : b.omsetning_per_kunde;
  const { steg, n, x: sx, nr } = sammSkala(g), snitt = g.gjennomsnitt, harSnitt = snitt != null;
  const maks = Math.max(1, ...g.fordeling.slice(0, -1)), her = nr(pk);
  const soyler = g.fordeling.map((ant, i) => {
    const fra = i * steg, siste = i === n - 1, side = i === her ? 'her' : harSnitt && fra + steg / 2 >= snitt ? 'over' : 'under';
    const kuttet = siste && ant > maks;
    return `<i class="${side}${siste ? ' siste' : ''}" data-hp="${kuttet ? 88 : (ant / maks) * 100}" title="${nf.format(fra)}${siste ? ' kr og mer' : `–${nf.format(fra + steg)} kr`}: ${nf.format(ant)} ${ant === 1 ? 'selskap' : 'selskaper'}">${kuttet ? `<b>${nf.format(ant)}</b>` : ''}</i>`;
  }).join('');
  const xm = sx(g.median), xs = harSnitt ? sx(snitt) : 0, xb = sx(pk), navn = esc(kortNavn(b.navn));
  const andel = harSnitt && g.antall_byraaer ? Math.round((g.under_gjennomsnittet / g.antall_byraaer) * 100) : null;
  const verdi = y => (uten ? y.uten_holding : y.omsetning_per_kunde);
  const naboer = (s.naermest_i_storrelse || []).filter(y => verdi(y) != null).sort((x, y) => verdi(y) - verdi(x)), nmaks = Math.max(1, ...naboer.map(verdi));
  const hvem = G.gruppe === 'storrelse' ? `selskaper med ${nf.format(G.fra_kunder)}–${nf.format(G.til_kunder)} kunder` : G.beskrivelse;
  const hva = uten ? 'omsetning per kunde uten holdingselskaper' : 'omsetning per kunde', m80 = p1090(hel);
  const holding = hu?.holdingkunder != null ? `${nf.format(hu.holdingkunder)} av kundene til ${navn} (${Math.round(hu.andel_holding_prosent || 0)} %) er holdingselskaper: næringskode for holding eller egeninvestering, eller «Holding» eller «Invest» i navnet.` : '';
  // Aksjeselskaper uten næringskode (00.000) er ikke regnet som holdingselskaper, selv om mange av dem ser slik ut
  const uoppgitt = hu?.uten_naeringskode ? ` I tillegg står ${nf.format(hu.uten_naeringskode)} ${hu.uten_naeringskode === 1 ? 'aksjeselskap' : 'aksjeselskaper'} blant kundene uten næringskode i registeret, og mange av dem ser ut som holdingselskaper. Andelen er derfor heller for lav enn for høy.` : '';
  return `<div class="samm" data-samm="${esc(orgnr)}">
    <div class="samm-h"><b>${persentil(hel.lavere, hel.antall_byraaer)}. persentil blant ${esc(hvem)}</b>
      <span>${nf.format(hel.lavere)} av ${nf.format(hel.antall_byraaer)} har lavere ${hva} enn ${navn}, som har ${kr(pk)}.</span></div>
    <div class="samm-valg">
      <label class="sfelt">Sammenlign med<select data-v="g">${grupper.map(y => `<option value="${esc(y.gruppe)}"${y.gruppe === G.gruppe ? ' selected' : ''}>${esc(y.navn)} (${nf.format((uten && y.uten_holding ? y.uten_holding : y).antall_byraaer)})</option>`).join('')}</select></label>
      ${kanUten ? `<label class="sfelt">Kunder<select data-v="k"><option value="alle">Alle kunder</option><option value="uten"${uten ? ' selected' : ''}>Uten holdingselskaper</option></select></label>` : ''}
      ${kanMidt ? `<label class="sfelt">Utvalg<select data-v="m"><option value="p">10.–90. persentil</option><option value="alle"${midt ? '' : ' selected'}>Hele fordelingen</option></select></label>` : ''}
    </div>
    <div class="hist" role="img" aria-label="Fordelingen av ${hva} blant ${esc(hvem)}${midt ? ', 10.–90. persentil' : ''}. Medianen er ${kr(g.median)}${harSnitt ? `, gjennomsnittet er ${kr(snitt)}, og ${andel} % ligger under gjennomsnittet` : ''}. ${esc(b.navn)} har ${kr(pk)}.">
      <span class="byraalinje" data-l="b" data-x="${xb}"></span><span class="medianlinje" data-l="m" data-x="${xm}"></span>${harSnitt ? `<span class="snittlinje" data-l="s" data-x="${xs}"></span>` : ''}
      <span class="tag m" data-x="${xm}" aria-hidden="true"><small>Median</small>${kr(g.median)}</span>
      ${harSnitt ? `<span class="tag s" data-x="${xs}" aria-hidden="true"><small>Snitt</small>${kr(snitt)}</span>` : ''}
      <span class="tag b" data-x="${xb}" aria-hidden="true"><small>${navn}</small>${kr(pk)}</span>
      <div class="soyler">${soyler}</div>
      <div class="hist-akse">${[0, 25000, 50000, 75000, 100000].map(v => `<span data-x="${sx(v)}">${v ? `${nf.format(v)}${v === 100000 ? '+' : ''}` : '0 kr'}</span>`).join('')}</div>
    </div>
    <div class="forklaring"><span><i class="under"></i>Under snittet</span><span><i class="over"></i>Over snittet</span>${andel != null ? `<span class="andel"><b>${andel} %</b> ligger under snittet</span>` : ''}</div>
    ${midt ? `<p class="mut liten">Grafen viser selskapene fra 10. til 90. persentil, fra ${kr(m80.fra_kr)} til ${kr(m80.til_kr)} per kunde. Selskapene under 10. og over 90. persentil er tatt ut, så noen få med svært høy omsetning per kunde, for eksempel fordi de har andre inntekter enn regnskap, ikke trekker snittet opp. Medianen (50. persentil) er den samme.</p>`
      : harSnitt ? '<p class="mut liten">Noen få selskaper har svært høy omsetning per kunde, for eksempel fordi de har andre inntekter enn regnskap. De trekker snittet opp, så de fleste ligger under det. Medianen (50. persentil) er selskapet i midten: halvparten har mer og halvparten mindre.</p>' : ''}
    ${holding ? `<p class="mut liten">${uten ? `Uten holdingselskaper er omsetningen til hvert selskap delt på kundene som ikke er holdingselskaper. ${holding}` : `${holding} De har som regel enkle regnskap, så selskaper med mange av dem får lavere omsetning per kunde.`}${uoppgitt}</p>` : ''}
    ${naboer.length > 1 ? `<h3>Nærmest i størrelse</h3>
    <div class="naboer">${naboer.map(y => `<div class="nabo${y.dette_byraaet ? ' her' : ''}"><span>${y.dette_byraaet ? esc(y.navn) : `<a href="#/selskap/${esc(y.orgnr)}/kunder">${esc(y.navn)}</a>`}<span class="s">${nf.format(y.kunder)} kunder</span></span>
      <span class="bar"><i data-w="${(verdi(y) / nmaks) * 100}"></i></span><b>${kr(verdi(y))}</b></div>`).join('')}</div>` : ''}
  </div>`;
}
// Taggene over strekene: median, snitt og selskapet, med en pil ned mot sin strek. Hver tagg prøver først å stå litt til
// siden (median til venstre, snitt til høyre, selskapet midt over), og går en rad opp når den ikke får plass. Streken
// starter under sin egen tagg. Taggen dekker helst ikke streken til en tagg i en høyere rad, men gjør det heller enn å
// ikke få plass.
function sammTagger(h) {
  const W = h.clientWidth;
  if (!W) return;
  const ts = ['m', 's', 'b'].map(k => $(`.tag.${k}`, h)).filter(Boolean), rader = [], plassert = [];
  ts.forEach(t => { t.style.left = '0px'; });
  const radH = Math.max(...ts.map(t => t.offsetHeight)), mell = 9, pxAv = t => (+t.dataset.x / 100) * W;
  let maksRad = 0;
  ts.forEach(t => {
    const w = t.offsetWidth, px = pxAv(t), k = t.classList[1], midt = px - w / 2, v = px - w + 12, hy = px - 12;
    const valg = (k === 'm' ? [v, midt, hy] : k === 's' ? [hy, midt, v] : [midt, hy, v]).map(l => Math.min(Math.max(l, 0), W - w));
    const ledig = (l, r) => (rader[r] || []).every(([a, b]) => l + w + 4 <= a || l >= b + 4);
    const dekker = (l, r) => plassert.some(o => +o.dataset.r < r && Math.abs(pxAv(o) - (l + w / 2)) < w / 2 + 3);
    for (const streng of [true, false]) for (let r = 0; r < 4; r++) {
      const l = valg.find(x => ledig(x, r) && (!streng || !dekker(x, r)));
      if (l == null) continue;
      (rader[r] || (rader[r] = [])).push([l, l + w]);
      t.style.left = `${l}px`; t.style.top = `${r * (radH + mell)}px`; t.dataset.r = r;
      t.style.setProperty('--p', `${Math.min(Math.max(px - l, 6), w - 6)}px`);
      plassert.push(t); maksRad = Math.max(maksRad, r);
      return;
    }
  });
  h.style.paddingTop = `${(maksRad + 1) * (radH + mell) + 2}px`;
  ts.forEach(t => { const l = $(`[data-l="${t.classList[1]}"]`, h); if (l) l.style.top = `${+t.dataset.r * (radH + mell) + t.offsetHeight + 4}px`; });
}
function sammStil(rot) {
  $$('.samm [data-hp]', rot).forEach(el => { el.style.height = `${el.dataset.hp}%`; });
  $$('.samm [data-x]', rot).forEach(el => { el.style.left = `${el.dataset.x}%`; });
  $$('.samm [data-w]', rot).forEach(el => { el.style.width = `${el.dataset.w}%`; });
  $$('.samm .hist', rot).forEach(sammTagger);
}
let sammTid;
addEventListener('resize', () => { clearTimeout(sammTid); sammTid = setTimeout(() => $$('.samm .hist').forEach(sammTagger), 120); });
document.addEventListener('change', e => {
  const k = e.target.closest('.samm select[data-v]');
  if (!k) return;
  const gml = k.closest('.samm'), st = SAMM.get(gml.dataset.samm), v = k.dataset.v;
  if (!st) return;
  if (v === 'g') st.g = k.value;
  else if (v === 'k') st.k = k.value;
  else st.m = k.value !== 'alle';
  const t = document.createElement('div');
  t.innerHTML = sammenligning(gml.dataset.samm);
  const ny = t.firstElementChild;
  if (!ny) return;
  // Nedtrekkslistene blir stående (bare tallene i dem oppdateres), og resten byttes rundt dem. Byttes listen selv, mister
  // den fokus, og settes fokus tilbake, åpner iPhone velgeren igjen.
  const valg = $('.samm-valg', gml), nyValg = $('.samm-valg', ny), typer = el => $$('select', el).map(x => x.dataset.v).join();
  if (valg && nyValg && typer(valg) === typer(nyValg)) {
    $$('select', nyValg).forEach(x => {
      const o = $(`select[data-v="${x.dataset.v}"]`, valg);
      [...x.options].forEach((op, i) => { if (o.options[i] && o.options[i].textContent !== op.textContent) o.options[i].textContent = op.textContent; });
      if (o.value !== x.value) o.value = x.value;
    });
    [...gml.children].forEach(c => { if (c !== valg) c.remove(); });
    let foran = true;
    [...ny.children].forEach(c => { if (c === nyValg) { foran = false; return; } if (foran) valg.before(c); else gml.append(c); });
    sammStil(gml);
    return;
  }
  gml.replaceWith(ny); sammStil(ny.parentNode);
  if (matchMedia('(hover: hover)').matches) $(`select[data-v="${v}"]`, ny)?.focus();
});
// Toppen av kundekortet: antall kunder og omsetning per kunde side om side, forklaringen og sammenligningen
function perKundeTopp(d, orgnr) {
  const b = d.byraa || {};
  if (d.sammenligning) SAMM.set(orgnr, { s: d.sammenligning, b });
  if (!b.omsetning_per_kunde) return `<p class="stort">${nf.format(d.antall_kunder || 0)}</p>`;
  return `<div class="to-tall"><div><b>${nf.format(d.antall_kunder || 0)}</b><span>kunder som ${esc(b.rolle || 'regnskapsfører')}</span></div>
      <div class="hoved"><b>${kr(b.omsetning_per_kunde)}</b><span>i omsetning per kunde</span></div></div>
    <p class="mut liten">Omsetningen i ${esc(b.omsetning_aar)} (${kr(b.omsetning)}) delt på alle kundene${d.annen_rolle ? ' selskapet har som regnskapsfører og revisor' : ''}. Selskapet kan også ha andre inntekter, så det er et snitt, ikke et honorar.</p>
    ${sammenligning(orgnr)}`;
}
function kr(n) {
  if (n == null || n === '') return '';
  const a = Math.abs(n);
  if (a >= 1e9) return `${nf1.format(n / 1e9)} mrd. kr`;
  if (a >= 1e6) return `${nf1.format(n / 1e6)} mill. kr`;
  return `${nf.format(Math.round(n))} kr`;
}
const endring = (na, for_) => (na == null || !for_ ? null : ((na - for_) / Math.abs(for_)) * 100);
// Endringen fra året før som et lite merke med pil, som i prototypen: «↑ 6,2 %». Året står for skjermlesere og i tipset.
const deltaMerke = (e, aar) => (e == null ? '' : `<span class="delta ${e >= 0 ? 'opp' : 'ned'}" title="Endring fra ${esc(aar)}"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="${e >= 0 ? 'M6 10V2.5M2.5 6 6 2.5 9.5 6' : 'M6 2v7.5M2.5 6 6 9.5 9.5 6'}"/></svg><span class="sr">${e >= 0 ? 'Opp' : 'Ned'} </span>${nf1.format(Math.abs(e))} %<span class="sr"> fra ${esc(aar)}</span></span>`);
const endringTekst = (e, aar) => (e == null ? '' : `<span class="${e >= 0 ? 'opp' : 'ned'}">${e >= 0 ? '+' : '−'}${nf1.format(Math.abs(e))} % fra ${esc(aar)}</span>`);
const lenkeSelskap = (orgnr, navn) => (orgnr ? `<a href="#/selskap/${esc(orgnr)}">${esc(navn || orgnrTekst(orgnr))}</a>` : esc(navn));
const lenkePerson = (id, navn) => (id ? `<a href="#/person/${esc(id)}">${esc(navn)}</a>` : esc(navn));
const laster = (tekst = 'Henter …') => `<div class="kort"><p class="tom">${esc(tekst)}</p></div>`;
const feilKort = e => `<div class="kort"><p class="varsel" role="alert">${esc(e?.message || e)}</p></div>`;
const kilde = t => (t ? `<p class="kilde">Kilde: ${esc(t)}</p>` : '');

// ---------- Visning av vilkårlige data (kundekontroll, sanksjoner og lignende) ----------
const ETIKETT = {
  orgnr: 'Organisasjonsnummer', navn: 'Navn', aar: 'År', dato: 'Dato', rolle: 'Rolle', type: 'Type', sted: 'Sted', land: 'Land',
  fodselsaar: 'Født', organisasjonsform: 'Organisasjonsform', form: 'Form', naering: 'Næring', sektor: 'Sektor', ansatte: 'Ansatte',
  stiftet: 'Stiftet', status: 'Status', kommune: 'Kommune', bransje: 'Bransje', omsetning: 'Omsetning', omsetning_aar: 'År',
  forretningsadresse: 'Forretningsadresse', postadresse: 'Postadresse', mva_registrert: 'MVA-registrert', kapital: 'Kapital',
  registrert_i_foretaksregisteret: 'Registrert i Foretaksregisteret', tidligere_navn: 'Tidligere navn', andel_prosent: 'Andel',
  andel_aaret_foer: 'Andel året før', aksjer: 'Aksjer', eier_gjennom: 'Eier gjennom', belop: 'Beløp', giver: 'Giver', formaal: 'Formål',
  instrument: 'Støtteinstrument', kategori: 'Kategori', valuta: 'Valuta', antall: 'Antall', sum: 'Sum', sum_oppgitte_belop: 'Sum',
  resultat: 'Resultat', antall_navn_sjekket: 'Navn sjekket', lister: 'Listene', hentet: 'Hentet', antall_oppforinger: 'Oppføringer',
  driftsinntekter: 'Driftsinntekter', aarsresultat: 'Årsresultat', egenkapital: 'Egenkapital', sum_eiendeler: 'Sum eiendeler',
  egenkapitalandel_prosent: 'Egenkapitalandel', revisjon: 'Revisjon', statens_andel_prosent: 'Statens andel', kommunenes_andel_prosent: 'Kommunenes andel',
  i_konsern: 'I konsern', registrert: 'Registrert', hva: 'Hva', fra: 'Fra', til: 'Til', treff: 'Treff', liste: 'Liste', person_id: 'Person',
  plass: 'Plass', kunder: 'Kunder', godkjenning: 'Godkjenning', sjekket_navn: 'Sjekket navn', styrke: 'Treff', navn_paa_listen: 'Navn på listen',
  fodt: 'Født', program: 'Program', oppfort: 'Oppført', referanse: 'Referanse', foretak: 'Foretak', sysselsatte: 'Sysselsatte',
  netto_omsetning_mill_kr: 'Netto omsetning', standard: 'Standard', kode: 'Kode', naeringskode: 'Næringskode',
  har_registrert: 'Har registrert', driftsresultat: 'Driftsresultat', aarsverk: 'Årsverk', bedrifter: 'Bedrifter',
  omsetning_mill_kr: 'Omsetning', produksjonsverdi_mill_kr: 'Produksjonsverdi', bearbeidingsverdi_mill_kr: 'Bearbeidingsverdi',
  revisor_og_regnskapsforer: 'Revisor og regnskapsfører', punkter_aa_se_naermere_paa: 'Verdt å se nærmere på', finanstilsynet: 'Finanstilsynet',
  gyldig_til: 'Gyldig til', register: 'Register', godkjenninger: 'Godkjenninger og tillatelser', lei: 'LEI (GLEIF)', neste_fornyelse: 'Neste fornyelse',
  oeverste_morselskap: 'Øverste morselskap', morselskap: 'Morselskap', datterselskaper_i_utlandet: 'Datterselskaper i utlandet',
  pep_stilling: 'PEP-stilling', organisasjon: 'Organisasjon', parti: 'Parti',
  brutto_driftsresultat_mill_kr: 'Brutto driftsresultat', lonnskostnader_mill_kr: 'Lønnskostnader', bruttoinvesteringer_mill_kr: 'Bruttoinvesteringer', lonn_mill_kr: 'Lønn',
};
const SKJUL = new Set(['lenke', 'kilde', 'person_id', 'verv_id', 'id', 'giver_orgnr', 'forbehold', 'merknad']);
const etikett = k => ETIKETT[k] || (k.charAt(0).toUpperCase() + k.slice(1)).replace(/_prosent$/, '').replace(/_/g, ' ');
const BELOP = /(belop|^sum|omsetning$|driftsinntekter|driftsresultat|aarsresultat|egenkapital$|eiendeler|kapital$)/;
function verdi(k, v, rad = {}) {
  if (v == null || v === '') return '';
  if (typeof v === 'boolean') return v ? 'Ja' : 'Nei';
  if (typeof v === 'number') return /(^|_)aar$|fodselsaar|regnskapsaar/.test(k) ? String(v) : /_mill_kr$/.test(k) ? nf.format(v) : /prosent|^andel/.test(k) ? pst(v) : BELOP.test(k) ? kr(v) : nf.format(v);
  if (Array.isArray(v)) return v.every(x => typeof x !== 'object') ? v.map(esc).join(', ') : tabell(v);
  if (typeof v === 'object') return k === 'kapital' && v.belop != null ? `${kr(v.belop)}${v.antall_aksjer ? `, ${nf.format(v.antall_aksjer)} aksjer` : ''}` : liste(v);
  if (k === 'navn' && rad.orgnr) return lenkeSelskap(rad.orgnr, v);
  if (k === 'navn' && rad.person_id) return lenkePerson(rad.person_id, v);
  if (k === 'orgnr') return lenkeSelskap(v);
  return esc(/^\d{4}-\d{2}-\d{2}$/.test(v) ? dato(v) : v);
}
function liste(o) {
  const rader = Object.entries(o).filter(([k, v]) => !SKJUL.has(k) && v != null && v !== '' && !(Array.isArray(v) && !v.length));
  return `<dl class="felt">${rader.map(([k, v]) => `<div${typeof v === 'object' && !Array.isArray(v) ? ' class="hel"' : Array.isArray(v) && typeof v[0] === 'object' ? ' class="hel"' : ''}><dt>${esc(etikett(k))}</dt><dd>${verdi(k, v, o)}</dd></div>`).join('')}</dl>`;
}
// ekstra: en kolonne til slutt med HTML fra funksjonen (rad => HTML), for eksempel knappen «Åpne» (kildeKnapp)
function tabell(rader, kolonner, ekstra) {
  if (!rader?.length) return '<p class="tom">Ingen.</p>';
  const k = kolonner || [...new Set(rader.flatMap(r => Object.keys(r)))].filter(x => !SKJUL.has(x)).slice(0, 7);
  return `<div class="tabellboks"><table><thead><tr>${k.map(x => `<th scope="col">${esc(etikett(x))}</th>`).join('')}${ekstra ? '<th scope="col"><span class="sr">Kilde</span></th>' : ''}</tr></thead>
    <tbody>${rader.map(r => `<tr>${k.map(x => `<td>${verdi(x, r[x], r)}</td>`).join('')}${ekstra ? `<td class="t-kilde">${ekstra(r)}</td>` : ''}</tr>`).join('')}</tbody></table></div>`;
}
// Smilefjes fra Mattilsynet: smil, strekmunn eller sur munn, og fargen på merket
const FJES_KLASSE = { Smil: 'aktiv', Strekmunn: 'middels', 'Sur munn': 'stopp' };
const fjes = f => `<svg class="fjes" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle class="fyll" cx="9" cy="10" r="1"/><circle class="fyll" cx="15" cy="10" r="1"/>
  <path d="${f === 'Smil' ? 'M8 14c1.1 1.7 2.4 2.5 4 2.5s2.9-.8 4-2.5' : f === 'Strekmunn' ? 'M8.5 15.5h7' : 'M8 16.8c1.1-1.7 2.4-2.5 4-2.5s2.9.8 4 2.5'}"/></svg>`;
// Én rad per spisested med smilefjes, navn, adresse og dato. Med tema = true står bruddene under, som i Kundekontroll.
const smilRad = (x, tema = false) => `<div class="rad"><span class="fjes-ikon ${FJES_KLASSE[x.smilefjes] || ''}">${fjes(x.smilefjes)}</span>
  <span class="t"><a href="${esc(x.lenke)}" target="_blank" rel="noopener">${esc(x.spisested || 'Spisested')}</a><span class="s">${esc(x.adresse || '')}${x.adresse ? ' · ' : ''}${esc(dato(x.siste_tilsyn))}</span>
  ${tema && x.tema_med_brudd?.length ? `<span class="s">${x.tema_med_brudd.map(esc).join('<br>')}</span>` : ''}</span>
  <span class="chips"><span class="${FJES_KLASSE[x.smilefjes] || ''}">${esc(x.smilefjes || '')}</span></span></div>`;
// Et kort med overskrift, og forbehold og merknad fra svaret under
const kort = (tittel, innhold, d = {}) => `<section class="kort">${tittel ? `<h2>${esc(tittel)}</h2>` : ''}${innhold}
  ${d.forbehold ? `<p class="merk">${esc(d.forbehold)}</p>` : ''}${d.merknad ? `<p class="kilde">${esc(d.merknad)}</p>` : ''}${kilde(d.kilde)}</section>`;
// Stolper med <progress>, siden innebygde stiler ikke er tillatt
const stolpe = (tekst, verdiTekst, p) => `<div class="stolpe"><div><span>${tekst}</span><b>${verdiTekst}</b></div><progress max="100" value="${Math.max(0, Math.min(100, +p || 0))}">${esc(verdiTekst)}</progress></div>`;

// ---------- Pro ----------
// PRO_KLAR: Pro kan kjøpes. Samme bryter som PRO_KLAR i assets/app.js på kloverdata.no, og de to settes til true samtidig.
// Før det viser vinduet «Pro kommer snart» og en e-post til ventelisten. Etterpå går «Oppgrader til Pro» til siden
// «Bytt pakke» (#/konto/pakke/pro), som bytter pakken i abonnementet hos betalingsløsningen.
const PRO_KLAR = true;
let minPakke = null;
const harPro = () => minPakke === 'pro';
// minEier: den innloggede eier kontoen. De andre brukerne i en Pro-konto (Brukere på kontosiden) kan ikke endre abonnementet.
let minEier = true;
// Alt som er med i Pro: knapper og lenker med data-pro="<nøkkel>" åpner vinduet for Basis-kunder i stedet for å gjøre noe.
// Nøkkelen velger overskriften og teksten øverst. Nye Pro-funksjoner legges til her.
const PRO_FUNKSJON = {
  eksport: { t: 'Last ned lister med Pro', p: 'Med Pro laster du ned listene som Excel eller CSV, med opptil 2 000 selskaper i hver fil. Rett inn i regnearket eller kundesystemet ditt.' },
  overvaking: { t: 'Følg flere selskaper med Pro', p: 'Basis har plass til 200 selskaper i overvåkingslisten. Med Pro kan du følge opptil 2 000.' },
  epostvarsel: { t: 'Endringer på e-post med Pro', p: 'Med Pro får du en e-post med det som har skjedd med selskapene du følger, hver dag eller hver uke på dagen du velger: konkurs og avvikling, nye i ledelsen og styret, nytt årsregnskap og mer.' },
  kundekontroll: { t: 'Lagre kundekontrollen med Pro', p: 'Med Pro lagrer du kundekontrollen som en rapport med vurderingen og risikonivået ditt, her eller fra Claude. Rapporten tas vare på i 5 år, og kan skrives ut eller lagres som PDF når noen spør etter dokumentasjonen.' },
  byraa: { t: 'Følg alle kundene til regnskapsselskaper og revisorer med Pro', p: 'Med Pro velger du regnskapsselskaper eller revisorer, ditt eget eller for eksempel en konkurrent, og Kløver følger alle kundene deres automatisk. Nye kunder kommer med hver natt, og kunder som slutter, faller ut.' },
  konto: { t: 'Oppgrader til Pro', p: 'Pro har alt i Basis, og verktøyene for deg som må kjenne kundene dine etter hvitvaskingsloven.' },
  pep: { t: 'PEP-sjekk med Pro', p: 'Med Pro sjekker kundekontrollen ledelsen, styret og eierne mot norske PEP-stillinger etter forskriften som gjelder fra 1. januar 2027: statsråder, statssekretærer, stortingsrepresentanter, partienes sentralstyrer, lederne i statlige etater og flere. Også fra Claude.' },
  firmarapport: { t: 'Firmarapport med Pro', p: 'Med Pro laster du ned en firmarapport som PDF: grunndata, regnskapet for tre år, roller og signatur, eiere og konsern, med kilde på alt. Klar til å sende eller legge i kundemappen.' },
  brukere: { t: 'Flere brukere med Pro', p: 'Med Pro kan tre personer bruke kontoen: du og to kolleger. Dere deler overvåkingslisten, kundekontrollrapportene og de lagrede segmentene, og hver logger inn med sin egen e-post.' },
};
// Det samme som står om Pro på prissiden (PK_PRO i assets/app.js), uten det som er merket «Kommer»
const PRO_PUNKTER = ['Last ned lister som Excel og CSV', 'Følg opptil 2 000 selskaper', 'Kundekontrollrapport som lagres i 5 år', 'Sjekk av politisk eksponerte personer (PEP)', 'Følg alle kundene til regnskapsselskaper og revisorer automatisk', 'E-post hver dag eller uke med det som har endret seg', 'Firmarapport som PDF', 'Alle norske anbud fra Doffin', '3 brukere'];
const PRO_MAILTO = `mailto:kontakt@kloverdata.no?subject=${encodeURIComponent('Venteliste for Pro')}&body=${encodeURIComponent('Hei!\n\nJeg vil gjerne få beskjed når Pro er klar.\n')}`;
function proModal(nokkel) {
  const f = PRO_FUNKSJON[nokkel] || PRO_FUNKSJON.konto;
  const d = document.createElement('dialog');
  d.className = 'modal pro-modal';
  d.setAttribute('aria-labelledby', 'modal-tittel');
  d.innerHTML = `<div class="modal-inn">
    <button type="button" class="ikonknapp modal-x" data-lukk aria-label="Lukk">${IKON.lukk}</button>
    <span class="merke pro-merke">${PRO_KLAR ? 'Pro' : 'Pro kommer snart'}</span>
    <h2 id="modal-tittel">${esc(f.t)}</h2>
    <p>${esc(f.p)}</p>
    <div class="modal-del"><h3>Dette får du med Pro</h3><ul class="pro-liste">${PRO_PUNKTER.map(x => `<li>${HAKE}<span>${esc(x)}</span></li>`).join('')}</ul></div>
    <p class="pro-pris"><b>349 kr</b> i måneden eller <b>3 290 kr</b> i året, eks. mva. ${PRO_KLAR ? 'Du kan bytte tilbake til Basis når du vil.' : 'Pro er ikke klar ennå. Send oss en e-post, så sier vi fra når den er det.'}</p>
    <p class="pro-feil" role="alert"></p>
    <div class="modal-knapper"><button type="button" class="knapp" data-lukk>Ikke nå</button>
      ${PRO_KLAR ? `<button type="button" class="knapp gul" data-oppgrader>Oppgrader til Pro${IKON.pil}</button>` : `<a class="knapp gul" href="${PRO_MAILTO}">Få beskjed når Pro er klar${IKON.pil}</a>`}</div>
    <p class="kilde"><a href="${NETTSIDE}/#/priser?til=sammenlign" target="_blank" rel="noopener">Se alt som er med i Pro</a></p>
  </div>`;
  document.body.append(d);
  d.addEventListener('click', async e => {
    if (e.target === d || e.target.closest('[data-lukk]')) { d.close(); return; }
    // Til siden «Bytt pakke», med Pro valgt
    if (!e.target.closest('[data-oppgrader]')) return;
    d.close();
    location.hash = '#/konto/pakke/pro';
  });
  d.addEventListener('close', () => d.remove());
  d.showModal();
}
// Egen bekreftelse i stedet for nettleserens confirm() og alert(), i samme stil som Pro-vinduet. Gir true når brukeren
// trykker på hovedknappen, og false ved Avbryt, krysset, Esc eller klikk utenfor. fare: hovedknappen er rød (sletting),
// og Avbryt har fokus. Uten nei er det bare en melding med OK (visMelding).
function bekreft({ tittel, tekst = '', ja = 'OK', nei = 'Avbryt', fare = false }) {
  return new Promise(ferdig => {
    const d = document.createElement('dialog');
    d.className = 'modal bekreft-modal';
    d.setAttribute('aria-labelledby', 'bekreft-tittel');
    d.innerHTML = `<div class="modal-inn">
      <button type="button" class="ikonknapp modal-x" data-nei aria-label="Lukk">${IKON.lukk}</button>
      <h2 id="bekreft-tittel">${esc(tittel)}</h2>${tekst ? `<p>${esc(tekst)}</p>` : ''}
      <div class="modal-knapper">${nei ? `<button type="button" class="knapp" data-nei>${esc(nei)}</button>` : ''}<button type="button" class="knapp ${fare ? 'rod' : 'svart'}" data-ja>${esc(ja)}</button></div>
    </div>`;
    let svar = false;
    d.addEventListener('click', e => {
      if (e.target.closest('[data-ja]')) { svar = true; d.close(); } else if (e.target === d || e.target.closest('[data-nei]')) d.close();
    });
    d.addEventListener('close', () => { d.remove(); ferdig(svar); });
    document.body.append(d);
    d.showModal();
    $(fare && nei ? '.modal-knapper [data-nei]' : '[data-ja]', d).focus();
  });
}
const visMelding = (tekst, tittel = 'Det gikk ikke') => bekreft({ tittel, tekst, nei: null });
// Basis-kunder som trykker på noe som er med i Pro, får vinduet i stedet. Fanges før knappens egen handling.
document.addEventListener('click', e => {
  const p = e.target.closest('[data-pro]');
  if (!p || harPro()) return;
  e.preventDefault();
  e.stopPropagation();
  proModal(p.dataset.pro);
}, true);

// ---------- Nedlasting som Excel og CSV (Pro) ----------
// Knappen «Last ned» over listene med selskaper. Alle ser den, men bare Pro kan bruke den (Basis får vinduet over). Filene lages i nettleseren:
// Excel-filen (.xlsx) skrives her uten bibliotek, og CSV-filen har semikolon og UTF-8, slik norsk Excel leser den.
// Lister med flere sider hentes side for side, høyst EKSPORT_MAKS rader (de tunge søkene teller mot døgngrensen).
const EKSPORT_MAKS = 2000; // samme som plassen i overvåkingslisten i Pro, og de 40 sidene segmenteringen gir
const EKSPORT = new Map();
let eksportNr = 0;
// navn: til filnavnet. kolonner: nøkler eller [nøkkel, overskrift]. hent: radene, eller en funksjon som henter dem.
function lastNed(navn, kolonner, hent) {
  for (const id of EKSPORT.keys()) if (!document.querySelector(`[data-eksport="${id}"]`)) EKSPORT.delete(id);
  const id = `e${++eksportNr}`;
  EKSPORT.set(id, { navn, kolonner: kolonner.map(k => (Array.isArray(k) ? k : [k, EKSPORT_ETIKETT[k] || etikett(k)])), hent });
  return `<div class="last-ned" data-eksport="${id}"><span class="last-ned-s mut liten" role="status"></span><span class="mut liten">Last ned</span>${harPro() ? '' : '<span class="merke">Pro</span>'}
    <button type="button" class="knapp liten lys" data-format="xlsx" data-pro="eksport">${IKON.last}Excel</button><button type="button" class="knapp liten lys" data-format="csv" data-pro="eksport">${IKON.last}CSV</button></div>`;
}
const EKSPORT_ETIKETT = { omsetning_per_kunde: 'Omsetning per kunde', kunder_totalt: 'Kunder totalt', omsetning_aar: 'Regnskapsår', regnskapsaar: 'Regnskapsår', lagt_til: 'Fulgt fra', naering: 'Næring', fylke: 'Fylke', har_registrert: 'Har registrert' };
// Alle sidene i en liste. side(n) gir { rader, flere }. Gir { rader, kuttet } (kuttet: det finnes flere enn EKSPORT_MAKS).
async function alleSider(side, vis) {
  const rader = [];
  for (let n = 0; ; n++) {
    const d = await side(n);
    rader.push(...d.rader);
    vis(Math.min(rader.length, EKSPORT_MAKS));
    if (rader.length >= EKSPORT_MAKS) return { rader: rader.slice(0, EKSPORT_MAKS), kuttet: rader.length > EKSPORT_MAKS || d.flere };
    if (!d.flere || !d.rader.length) return { rader, kuttet: false };
  }
}
// Verdien i en celle: tall som tall, ja/nei, lister med komma, og ingenting for objekter
const celleVerdi = v => (v == null ? '' : typeof v === 'boolean' ? (v ? 'Ja' : 'Nei') : typeof v === 'number' ? (Number.isFinite(v) ? v : '')
  : Array.isArray(v) ? v.filter(x => typeof x !== 'object').join(', ') : typeof v === 'object' ? '' : String(v));
const TUSEN = k => BELOP.test(k) || /^(ansatte|kunder|kunder_totalt|omsetning_per_kunde)$/.test(k);

function csv(kol, rader) {
  const felt = v => {
    let t = typeof v === 'number' ? String(v).replace('.', ',') : String(v);
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(t)) t = `'${t}`; // ikke formler i Excel
    return /[";\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const linjer = [kol.map(([, t]) => felt(t)).join(';'), ...rader.map(r => kol.map(([k]) => felt(celleVerdi(r[k]))).join(';'))];
  return new Blob(['﻿' + linjer.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
}

// Excel: én arbeidsbok med ett ark, fet og fast overskriftsrad, og tall med tusenskille. Pakket som zip uten komprimering.
const xmlTekst = v => String(v).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const kolBokstav = i => { let t = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) t = String.fromCharCode(65 + ((n - 1) % 26)) + t; return t; };
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const NS = 'http://schemas.openxmlformats.org';
function xlsx(kol, rader) {
  const celle = (v, ref, stil) => (v === '' ? '' : typeof v === 'number'
    ? `<c r="${ref}"${stil}><v>${v}</v></c>`
    : `<c r="${ref}" t="inlineStr"${stil}><is><t xml:space="preserve">${xmlTekst(v)}</t></is></c>`);
  const bredde = kol.map(([k, t]) => Math.min(50, Math.max(10, t.length + 2, ...rader.slice(0, 200).map(r => String(celleVerdi(r[k])).length + 2))));
  const hode = `<row r="1">${kol.map(([, t], c) => celle(t, `${kolBokstav(c)}1`, ' s="1"')).join('')}</row>`;
  const kropp = rader.map((r, i) => `<row r="${i + 2}">${kol.map(([k], c) => {
    const v = celleVerdi(r[k]);
    return celle(v, `${kolBokstav(c)}${i + 2}`, typeof v === 'number' && TUSEN(k) ? ' s="2"' : '');
  }).join('')}</row>`).join('');
  const ark = `${XML}<worksheet xmlns="${NS}/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
    + `<cols>${bredde.map((b, i) => `<col min="${i + 1}" max="${i + 1}" width="${b}" customWidth="1"/>`).join('')}</cols><sheetData>${hode}${kropp}</sheetData></worksheet>`;
  return zip([
    ['[Content_Types].xml', `${XML}<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
      + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
    ['_rels/.rels', `${XML}<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${XML}<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><sheets><sheet name="Kløver" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${XML}<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${NS}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${XML}<styleSheet xmlns="${NS}/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>`
      + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
      + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
      + '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>'
      + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'],
    ['xl/worksheets/sheet1.xml', ark],
  ], 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}
// Zip uten komprimering (lagret), med UTF-8 i filnavnene
const CRC_TAB = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC_TAB[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function zip(filer, type) {
  const enc = new TextEncoder(), deler = [], sentral = [];
  let pos = 0;
  for (const [navn, tekst] of filer) {
    const n = enc.encode(navn), d = enc.encode(tekst), crc = crc32(d);
    const l = new DataView(new ArrayBuffer(30));
    [[0, 0x04034b50, 4], [4, 20], [6, 0x0800], [8, 0], [10, 0], [12, 0x21], [14, crc, 4], [18, d.length, 4], [22, d.length, 4], [26, n.length], [28, 0]]
      .forEach(([o, v, b]) => (b === 4 ? l.setUint32(o, v, true) : l.setUint16(o, v, true)));
    const c = new DataView(new ArrayBuffer(46));
    [[0, 0x02014b50, 4], [4, 20], [6, 20], [8, 0x0800], [10, 0], [12, 0], [14, 0x21], [16, crc, 4], [20, d.length, 4], [24, d.length, 4], [28, n.length], [30, 0], [32, 0], [34, 0], [36, 0], [38, 0, 4], [42, pos, 4]]
      .forEach(([o, v, b]) => (b === 4 ? c.setUint32(o, v, true) : c.setUint16(o, v, true)));
    deler.push(new Uint8Array(l.buffer), n, d);
    sentral.push(new Uint8Array(c.buffer), n);
    pos += 30 + n.length + d.length;
  }
  const str = sentral.reduce((a, b) => a + b.length, 0), e = new DataView(new ArrayBuffer(22));
  [[0, 0x06054b50, 4], [4, 0], [6, 0], [8, filer.length], [10, filer.length], [12, str, 4], [16, pos, 4], [20, 0]]
    .forEach(([o, v, b]) => (b === 4 ? e.setUint32(o, v, true) : e.setUint16(o, v, true)));
  return new Blob([...deler, ...sentral, new Uint8Array(e.buffer)], { type });
}
const filnavn = navn => `klover-${navn.toLowerCase().replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/å/g, 'a').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${new Date().toLocaleDateString('sv-SE')}`;
function lagreFil(blob, navn) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = navn;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-eksport] [data-format]');
  if (!b) return;
  const boks = b.closest('[data-eksport]'), x = EKSPORT.get(boks.dataset.eksport), status = $('.last-ned-s', boks);
  if (!x || boks.dataset.henter) return;
  boks.dataset.henter = '1';
  const knapper = [...boks.querySelectorAll('button')];
  knapper.forEach(k => (k.disabled = true));
  try {
    const { rader, kuttet } = typeof x.hent === 'function' ? await x.hent(n => { status.textContent = `Henter ${nf.format(n)} rader …`; }) : { rader: x.hent, kuttet: false };
    if (!rader.length) throw new Error('Listen er tom.');
    lagreFil(b.dataset.format === 'xlsx' ? xlsx(x.kolonner, rader) : csv(x.kolonner, rader), `${filnavn(x.navn)}.${b.dataset.format}`);
    status.textContent = kuttet ? `Lastet ned de første ${nf.format(rader.length)} radene. Én fil har plass til ${nf.format(EKSPORT_MAKS)}.` : `Lastet ned ${nf.format(rader.length)} rader.`;
  } catch (err) {
    status.textContent = err.message || 'Nedlastingen gikk ikke. Prøv igjen.';
  } finally {
    knapper.forEach(k => (k.disabled = false));
    delete boks.dataset.henter;
  }
});

// ---------- Profilen ----------
// Firmanavn, navn og rolle, og logoen på firmarapporten (/api/profil, mcp/src/profil.js). Første gang noen logger inn,
// spør et vindu om firmanavn, navn og rolle. Det kommer ikke igjen når det er lagret eller hoppet over, og alt kan
// endres på kontosiden.
let profilLast = null;
const profilData = () => (profilLast ??= fetch('/api/profil').then(r => (r.ok ? r.json() : Promise.reject(new Error('Klarte ikke å hente profilen akkurat nå.')))).catch(e => { profilLast = null; throw e; }));
async function lagreProfil(endring) {
  const r = await fetch('/api/profil', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(endring) });
  const svar = await r.json().catch(() => ({ feil: 'Uventet svar fra Kløver.' }));
  if (!r.ok) throw new Error(svar.feil || 'Klarte ikke å lagre profilen.');
  profilLast = Promise.resolve(svar);
  visProfilNavn(svar);
  return svar;
}
const ROLLER = ['Regnskapsfører', 'Revisor', 'Daglig leder eller eier', 'Økonomisjef eller controller', 'Salg og marked', 'Advokat', 'Bank, finans eller investor', 'Journalist eller analytiker', 'Annet'];
const rolleValg = valgt => `<option value="">Velg rolle</option>${[...ROLLER, ...(valgt && !ROLLER.includes(valgt) ? [valgt] : [])].map(r => `<option${r === valgt ? ' selected' : ''}>${esc(r)}</option>`).join('')}`;
// Navnet og firmaet nederst i menyen, når de er fylt ut
function visProfilNavn(p) {
  const k = $('#profil');
  if (!k) return;
  const epost = $('.t b', k).title;
  $('.t b', k).textContent = p?.navn || epost || 'Innlogget';
  $('.av', k).textContent = p?.navn ? p.navn.split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0]).join('').toUpperCase() : epostInitialer(epost || '?');
  // Kortet øverst i menyen: firmaet, eller navnet eller e-posten når firmaet ikke er fylt ut
  const f = $('#firma b');
  if (f) f.textContent = p?.firma || p?.navn || epost || 'Kontoen';
}
// Pakken under firmanavnet øverst i menyen. Antallet brukere står bare der kontoen faktisk har tallet: Pro, og når du eier
// kontoen (/api/konto/brukere gir da de andre brukerne). Ellers står bare pakkenavnet.
function visFirma() {
  const t = $('#firma small');
  if (!t) return;
  const pakke = PAKKE[minPakke] || 'Basis';
  t.textContent = pakke;
  if (!harPro() || !minEier) return;
  brukerApi().then(d => {
    if (!d?.eier || !Array.isArray(d.brukere) || !$('#firma small')) return;
    const n = 1 + d.brukere.filter(b => b.med).length;
    $('#firma small').textContent = `${pakke} · ${n} ${n === 1 ? 'bruker' : 'brukere'}`;
  }).catch(() => {});
}
function profilModal(p = {}) {
  const d = document.createElement('dialog');
  d.className = 'modal profil-modal';
  d.setAttribute('aria-labelledby', 'profil-tittel');
  d.innerHTML = `<form class="modal-inn" id="profil-f">
    <span class="merke pro-merke">Velkommen til Kløver</span>
    <h2 id="profil-tittel">Fortell oss litt om deg</h2>
    <p>Navnet ditt vises i dashboardet, og firmanavnet kan stå på firmarapportene du laster ned. Rollen hjelper oss å gjøre Kløver bedre.</p>
    <div class="stabel liten-gap">
      <label class="sfelt"><span>Firmanavn</span><input type="text" name="firma" autocomplete="organization" maxlength="120" value="${esc(p.firma || '')}"></label>
      <label class="sfelt"><span>Ditt navn</span><input type="text" name="navn" autocomplete="name" maxlength="100" value="${esc(p.navn || '')}"></label>
      <label class="sfelt"><span>Din rolle</span><select name="rolle">${rolleValg(p.rolle)}</select></label>
    </div>
    <p class="pro-feil" role="alert"></p>
    <div class="modal-knapper"><button type="button" class="knapp" data-hopp>Hopp over</button><button type="submit" class="knapp svart">Lagre</button></div>
    <p class="kilde">Du kan endre dette når du vil under Konto og abonnement.</p>
  </form>`;
  document.body.append(d);
  let lagret = false;
  const f = $('#profil-f', d);
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const b = $('[type=submit]', f), v = Object.fromEntries(new FormData(f));
    b.disabled = true; b.textContent = 'Lagrer …';
    try { await lagreProfil({ firma: v.firma, navn: v.navn, rolle: v.rolle, spurt: true }); lagret = true; d.close(); }
    catch (x) { b.disabled = false; b.textContent = 'Lagre'; $('.pro-feil', d).textContent = x.message; }
  });
  $('[data-hopp]', d).addEventListener('click', () => d.close());
  // Hoppet over (knappen eller Esc): ikke spør igjen
  d.addEventListener('close', () => { if (!lagret) lagreProfil({ spurt: true }).catch(() => {}); d.remove(); });
  d.showModal();
  $('[name=firma]', d).focus();
}

// ---------- Firmarapport som PDF (Pro) ----------
// Knappen på selskapssiden. Basis får Pro-vinduet (data-pro over). Koden som lager PDF-en ligger i firmarapport.js og
// hentes første gang noen trykker, så resten av dashboardet slipper å laste den.
let rapportLast = null;
const lastFirmarapport = () => (rapportLast ??= new Promise((ok, feil) => {
  const sk = document.createElement('script');
  sk.src = '/firmarapport.js';
  sk.onload = ok;
  sk.onerror = () => { rapportLast = null; sk.remove(); feil(new Error('Fikk ikke lastet firmarapporten. Prøv igjen.')); };
  document.head.append(sk);
}));
// Logoen øverst på rapporten velges hver gang rapporten lages: Kløvers, kundens egen (lastet opp under Profil på
// kontosiden) eller ingen. Valget lagres i profilen (rapportlogo), så det er valgt neste gang. Gir null ved Avbryt.
const RAPPORTLOGO = { klover: 'Kløvers logo', egen: 'Din egen logo', uten: 'Ingen logo' };
function rapportValg(p) {
  return new Promise(ferdig => {
    const harLogo = !!p?.logo;
    let valgt = ['egen', 'uten'].includes(p?.rapportlogo) ? p.rapportlogo : 'klover';
    if (valgt === 'egen' && !harLogo) valgt = 'klover';
    const vis = {
      klover: `<span class="lv-klover">${LOGO}<b>Kløver</b></span>`,
      egen: harLogo ? `<img src="${esc(p.logo)}" alt="">` : '<span class="mut">Ingen logo lastet opp</span>',
      uten: '<span class="lv-uten">Firmarapport</span>',
    };
    const d = document.createElement('dialog');
    d.className = 'modal rapport-modal';
    d.setAttribute('aria-labelledby', 'rv-tittel');
    d.innerHTML = `<form class="modal-inn" id="rv-f">
      <button type="button" class="ikonknapp modal-x" data-nei aria-label="Lukk">${IKON.lukk}</button>
      <h2 id="rv-tittel">Lag firmarapport</h2>
      <fieldset class="logo-valg"><legend>Logo øverst på rapporten</legend>
        ${Object.entries(RAPPORTLOGO).map(([k, t]) => `<label class="lv${k === 'egen' && !harLogo ? ' mangler' : ''}"><input type="radio" class="sr" name="logo" value="${k}"${k === valgt ? ' checked' : ''}${k === 'egen' && !harLogo ? ' disabled' : ''}>
          <span class="lv-bilde">${vis[k]}</span><span class="lv-navn">${t}</span></label>`).join('')}
      </fieldset>
      <p class="kilde">${harLogo ? 'Valget huskes til neste gang.' : 'Vil du ha logoen din på rapporten, last den opp under <a href="#/konto" data-nei>Profil på kontosiden</a>.'}</p>
      <div class="modal-knapper"><button type="button" class="knapp" data-nei>Avbryt</button><button type="submit" class="knapp svart">${IKON.last}Last ned PDF</button></div>
    </form>`;
    let svar = null;
    d.addEventListener('click', e => { if (e.target === d || e.target.closest('[data-nei]')) d.close(); });
    $('#rv-f', d).addEventListener('submit', e => { e.preventDefault(); svar = new FormData(e.currentTarget).get('logo') || 'klover'; d.close(); });
    d.addEventListener('close', () => { d.remove(); ferdig(svar); });
    document.body.append(d);
    d.showModal();
    $('[type=submit]', d).focus();
  });
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-firmarapport]');
  if (!b || b.disabled) return;
  const orgnr = b.dataset.firmarapport, tekst = $('span', b), for_ = tekst.textContent;
  // Firmanavnet og navnet fra profilen, og logoen kunden velger
  const p = await profilData().catch(() => null);
  const logo = await rapportValg(p);
  if (!logo) return;
  if (p && logo !== p.rapportlogo) lagreProfil({ rapportlogo: logo }).catch(() => {});
  b.disabled = true; tekst.textContent = 'Lager rapporten …';
  try {
    const [s] = await Promise.all([api('selskap', { orgnr }), lastFirmarapport()]);
    await window.firmarapport(orgnr, s, { ...p, rapportlogo: logo });
    tekst.textContent = 'Lastet ned';
  } catch (err) {
    tekst.textContent = 'Prøv igjen';
    b.title = err.message || 'Rapporten ble ikke laget.';
  } finally {
    setTimeout(() => { b.disabled = false; tekst.textContent = for_; b.removeAttribute('title'); }, 2500);
  }
});

// ---------- API ----------
const FEIL = {
  betaling: 'Vi fikk ikke åpnet betalingen. Prøv igjen om litt.',
  grense: 'For mange forsøk. Vent et minutt og prøv igjen.',
  'ikke-klar': 'Betalingen er ikke klar ennå.',
};
// Svarene huskes i økten, så det å bytte fane ikke henter det samme på nytt (og ikke teller mot døgngrensen)
const minne = new Map();
async function api(navn, args, { husk = true } = {}) {
  const nokkel = navn + JSON.stringify(args || {});
  if (husk && minne.has(nokkel)) return minne.get(nokkel);
  const kall = (async () => {
    const r = await fetch(`/api/f/${navn}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args || {}) });
    if (r.status === 401) { visInnlogging((await r.json().catch(() => ({}))).feil); throw new Error('Du er logget ut.'); }
    if (r.status === 402) { visKjop(await hentMeg()); throw new Error('Abonnementet er ikke aktivt.'); }
    const d = await r.json().catch(() => ({ feil: 'Uventet svar fra Kløver.' }));
    if (!r.ok) throw new Error(d.feil || 'Noe gikk galt.');
    return d;
  })();
  if (husk) { minne.set(nokkel, kall); kall.catch(() => minne.delete(nokkel)); }
  return kall;
}
const glem = navn => { for (const k of minne.keys()) if (k.startsWith(navn + '{')) minne.delete(k); };

// ---------- Innlogging og kjøp ----------
// Innloggingen skjer på en egen side (/logg-inn, logg-inn.js). Siden man ville til (for eksempel et selskap fra
// kloverdata.no) tas med dit og tilbake. Kontosiden tas ikke med: etter innloggingen lander kunden på oversikten.
function visInnlogging(melding) {
  const p = new URLSearchParams();
  if (/^#\/(selskap|person|overvaking)/.test(location.hash)) p.set('til', location.hash);
  if (melding) p.set('feil', 'igjen');
  location.replace(`/logg-inn${p.toString() ? `?${p}` : ''}`);
}
const hentMeg = () => fetch('/api/meg').then(r => (r.ok ? r.json() : {})).catch(() => ({}));

// Innlogget, men uten et abonnement som gir tilgang: velg Basis eller Pro (når PRO_KLAR), månedlig eller årlig, med
// prøveperiode første gang. Har kunden hatt abonnement før, vises kvitteringene under.
const KJOP_PUNKTER = { basis: ['Dashboardet og Kløver MCP for Claude', 'Følg opptil 200 selskaper'], pro: ['Dashboardet og Kløver MCP for Claude', ...PRO_PUNKTER] };
function visKjop(meg = {}, melding) {
  document.title = 'Velg abonnement – Kløver Dashboard';
  const proeve = !!meg.proeve, dager = meg.proeve_dager || 7;
  const knappTekst = proeve ? `Prøv gratis i ${dager} dager →` : 'Kjøp abonnement →';
  const valgt = { pakke: 'basis', valg: 'maaned' };
  const pris = () => (valgt.pakke === 'pro' ? ABO_PRO : ABO)[valgt.valg];
  const punkter = () => [...(proeve ? [`Prøv gratis i ${dager} dager`] : []), pris().binding, ...KJOP_PUNKTER[valgt.pakke]]
    .map(p => `<li>${HAKE}<span>${esc(p)}</span></li>`).join('');
  app.innerHTML = `<div class="inn">
    <aside class="inn-side">
      <a class="logo" href="${NETTSIDE}/">${LOGO}Kløver</a>
      <h1>Alt om norsk næringsliv.<br><span>Rett fra registrene.</span></h1>
      <p>Ett abonnement gir deg både Kløver Dashboard i nettleseren og Kløver MCP for Claude.</p>
      <ul>
        <li>${HAKE}Regnskap, roller, eiere og konsern for alle selskaper</li>
        <li>${HAKE}Kundekontroll og sanksjonssjekk</li>
        <li>${HAKE}Samme tall i dashboardet og i Claude, med kilde på hvert tall</li>
      </ul>
    </aside>
    <main class="inn-hoved">
      <div class="inn-boks">
        <a class="logo inn-logo" href="${NETTSIDE}/">${LOGO}Kløver <span class="merke">Dashboard</span></a>
        <div><h2>${meg.har_hatt ? 'Abonnementet er ikke aktivt' : 'Velg abonnement'}</h2><p class="mut ingress">${proeve
          ? `Prøv gratis i ${dager} dager. Du legger inn kort nå, men ingenting trekkes før prøveperioden er over. Sier du opp før det, betaler du ingenting.`
          : meg.har_hatt ? 'Velg abonnement for å få tilgang til dashboardet og Claude igjen.' : 'Ett abonnement gir deg både dashboardet og Kløver MCP for Claude.'}</p></div>
        ${melding ? `<p class="varsel" role="alert">${esc(melding)}</p>` : ''}
        <div class="kjop">
          <div class="kjop-valg">
            ${PRO_KLAR ? '<div class="bryter pakke" role="group" aria-label="Pakke"><button type="button" data-pakke="basis" aria-pressed="true">Basis</button><button type="button" data-pakke="pro" aria-pressed="false">Pro</button></div>' : ''}
            <div class="bryter periode" role="group" aria-label="Betaling"${AAR_KLAR ? '' : ' hidden'}><button type="button" data-abo="maaned" aria-pressed="true">Månedlig</button><button type="button" data-abo="aar" aria-pressed="false">Årlig <span class="spar">Spar ${ABO_SPAR} %</span></button></div>
          </div>
          <div class="kjop-pris"><b data-abo-t="kr">${ABO.maaned.kr}</b><span data-abo-t="per">${ABO.maaned.per}</span></div>
          <ul id="kjop-punkter">${punkter()}</ul>
          <a class="knapp svart stor" id="kjop" href="${ABO.maaned.url}">${knappTekst}</a>
          <p class="mut liten">Tilgangen starter med en gang. Er du forbruker, ber du med kjøpet om at tjenesten starter i angrefristen. Se <a href="${NETTSIDE}/#/angrerett">angrerett</a>.</p>
        </div>
        <div id="kjop-rap"></div>
        <div id="kjop-kvitt"></div>
        <p class="mut liten">Innlogget som <b>${esc(meg.epost || '')}</b>. <button type="button" class="lenkeknapp" id="kjop-ut">Logg ut</button></p>
      </div>
    </main>
  </div>`;
  // Basis eller Pro, månedlig eller årlig: pris, tekst, punktene og kjøpslenken følger valget
  $('.kjop-valg', app).addEventListener('click', e => {
    const b = e.target.closest('[data-abo],[data-pakke]');
    if (!b) return;
    if (b.dataset.pakke) valgt.pakke = b.dataset.pakke; else valgt.valg = b.dataset.abo;
    $$('[data-abo]', app).forEach(x => x.setAttribute('aria-pressed', x.dataset.abo === valgt.valg));
    $$('[data-pakke]', app).forEach(x => x.setAttribute('aria-pressed', x.dataset.pakke === valgt.pakke));
    const v = pris();
    $$('[data-abo-t]', app).forEach(el => { el.textContent = v[el.dataset.aboT]; });
    $('#kjop-punkter', app).innerHTML = punkter();
    $('#kjop', app).href = v.url;
  });
  $('#kjop-ut').addEventListener('click', loggUt);
  if (meg.har_hatt) {
    kontoData().then(d => {
      if (d.kvitteringer?.length && $('#kjop-kvitt')) $('#kjop-kvitt').innerHTML = `<div class="stabel liten-gap"><h3>Kvitteringer</h3>${kvitteringerHtml(d.kvitteringer)}</div>`;
    }).catch(() => {});
    // Kundekontrollrapportene kan leses uten abonnement (utenAbonnement). Lenken laster siden på nytt, så den virker
    // også når kjøpssiden kom opp midt i en økt (abonnementet utløp).
    fetch('/api/rapporter').then(r => (r.ok ? r.json() : null)).then(d => {
      const n = d?.rapporter?.length;
      if (n && $('#kjop-rap')) $('#kjop-rap').innerHTML = `<p class="merk">Du har ${nf.format(n)} ${n === 1 ? 'lagret kundekontrollrapport' : 'lagrede kundekontrollrapporter'}. De tas vare på i ${RAPPORT_AAR} år fra de ble lagret, også uten abonnement. <a href="/?rapporter=1#/rapporter">Se rapportene</a></p>`;
    }).catch(() => {});
  }
}
// Logger ut i dashboardet, og hos innloggingen (/logg-inn?ut=1)
async function loggUt() {
  const d = await fetch('/api/ut', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then(r => r.json()).catch(() => ({}));
  minne.clear(); kontoLast = null;
  location.replace(typeof d.videre === 'string' && d.videre.startsWith('/logg-inn') ? d.videre : '/logg-inn');
}

// ---------- Rammen: meny, søkepanel og profil ----------
const menyPunkt = (sti, navn, tekst, ekstra = '') => `<a href="#/${sti}" data-meny="${navn}">${IKON[navn]}<span>${esc(tekst)}</span>${ekstra}</a>`;
// «petter.sommerseth@…» blir «PS»
function epostInitialer(epost) {
  const deler = String(epost).split('@')[0].split(/[._+-]+/).filter(Boolean);
  return (deler.length > 1 ? deler[0][0] + deler[1][0] : (deler[0] || '?').slice(0, 2)).toUpperCase();
}
// Antall selskaper man følger, ved Overvåking i menyen
function oppdaterTeller() {
  api('overvaking', {}).then(ov => {
    const t = $('#teller');
    if (!t) return;
    t.textContent = ov.antall ? nf.format(ov.antall) : '';
    t.hidden = !ov.antall;
    t.setAttribute('aria-label', `Du følger ${ov.antall || 0} selskaper`);
  }).catch(() => {});
}

// Kontoen: abonnementet, kvitteringene og bruken i dag (/api/konto). Hentes når den trengs, og huskes til den endres.
let kontoLast = null;
// Rett etter kjøpet (?kjopt=1): en takk øverst på kontosiden
let velkommen = false;
const kontoData = () => (kontoLast ??= fetch('/api/konto').then(r => (r.ok ? r.json() : Promise.reject(new Error('Klarte ikke å hente kontoen akkurat nå.')))).catch(e => { kontoLast = null; throw e; }));
const PLAN = { maaned: 'Månedlig', aar: 'Årlig', annet: 'Abonnement' };
// Pakken på abonnementet (basis eller pro). Abonnementer fra før pakkene kom, er Basis.
const PAKKE = { basis: 'Basis', pro: 'Pro' };
const aboNavn = a => `${PAKKE[a.pakke] || 'Basis'} · ${(PLAN[a.plan] || 'Abonnement').toLowerCase()}`;
const STATUS = { trialing: 'Prøveperiode', active: 'Aktivt', past_due: 'Betalingen feilet', canceled: 'Avsluttet', unpaid: 'Ubetalt', incomplete: 'Ikke fullført', incomplete_expired: 'Utløpt', paused: 'Satt på pause' };
const statusAv = a => (a.avsluttes && a.tilgang ? 'Sagt opp' : STATUS[a.status] || a.status);
const hovedAbo = d => (d?.abonnementer || []).find(a => a.tilgang) || (d?.abonnementer || [])[0] || null;
const datoLang = v => (v ? new Date(v).toLocaleDateString('nb-NO', { day: 'numeric', month: 'long', year: 'numeric' }) : '');

function visRamme(meg) {
  app.innerHTML = `<div class="ramme">
    <aside class="meny" id="meny">
      <div class="meny-topp">
        <a class="logo" href="#/" aria-label="Kløver Dashboard – oversikt"><span class="tile mesh drift">${LOGO}</span>Kløver <span class="merke">Dashboard</span></a>
        <button type="button" class="ikonknapp" id="meny-knapp" aria-expanded="false" aria-controls="meny-innhold" aria-label="Åpne menyen">${IKON.meny}</button>
      </div>
      <div class="meny-innhold" id="meny-innhold">
        <a class="firma" id="firma" href="#/konto" title="Konto og abonnement"><span class="orb mesh v2" aria-hidden="true"></span><span class="firma-t"><b>${esc(meg.epost || 'Kontoen')}</b><small>${esc(PAKKE[minPakke] || 'Basis')}</small></span>${IKON.velg}</a>
        <button type="button" class="meny-sok" id="sok-knapp">${SOK}<span>Søk</span><kbd>${SOKTAST}</kbd></button>
        <nav aria-label="Dashboard">
          ${menyPunkt('', 'oversikt', 'Oversikt')}
          <p class="meny-h">Oppfølging</p>
          ${menyPunkt('overvaking', 'overvaking', 'Overvåking', '<b class="teller" id="teller" hidden></b>')}
          <p class="meny-h">Kontroll</p>
          ${menyPunkt('kundekontroll', 'kundekontroll', 'Kundekontroll')}
          ${menyPunkt('sanksjonssjekk', 'sanksjonssjekk', 'Sanksjonssjekk')}
          ${menyPunkt('rapporter', 'rapporter', 'Rapporter')}
          <p class="meny-h">Analyse</p>
          ${menyPunkt('segmentering', 'segmentering', 'Segmentering')}
          ${menyPunkt('regnskapsforere', 'regnskapsforere', 'Regnskapsførere')}
          ${menyPunkt('holding', 'holding', 'Holdingselskaper')}
          ${menyPunkt('nyetableringer', 'nyetableringer', 'Nyetableringer')}
          ${menyPunkt('bransjetall', 'bransjetall', 'Bransjetall')}
        </nav>
        <div class="meny-bunn">
          <a class="meny-lenke" href="${NETTSIDE}/" target="_blank" rel="noopener">${IKON.nettside}<span>Til kloverdata.no</span></a>
          <div class="profilmeny" id="profilmeny" role="menu" aria-label="Profil" hidden>
            <div class="pm-topp"><b>${esc(meg.epost || 'Innlogget')}</b><span id="pm-plan">Henter abonnementet …</span></div>
            <a role="menuitem" href="#/konto">${IKON.kort}<span>Konto og abonnement</span></a>
            <a role="menuitem" href="${NETTSIDE}/#/claude?til=oppsett" target="_blank" rel="noopener">${IKON.claude}<span>Koble Kløver til Claude</span></a>
            <a role="menuitem" href="${NETTSIDE}/#/claude?til=faq" target="_blank" rel="noopener">${IKON.hjelp}<span>Hjelp og spørsmål</span></a>
            <hr>
            <button type="button" role="menuitem" id="ut">${IKON.ut}<span>Logg ut</span></button>
          </div>
          <button type="button" class="bruker" id="profil" aria-haspopup="menu" aria-expanded="false" aria-controls="profilmeny">
            <span class="av">${esc(epostInitialer(meg.epost || '?'))}</span>
            <span class="t"><b title="${esc(meg.epost || '')}">${esc(meg.epost || 'Innlogget')}</b><span>Konto og abonnement</span></span>${IKON.opp}
          </button>
        </div>
      </div>
    </aside>
    <main class="innhold">
      <header class="topp" id="topp"><nav class="smuler" id="smuler" aria-label="Brødsmuler"></nav><div class="topp-r" id="topp-r"></div></header>
      <div id="vis"></div>
    </main>
    <div class="sokpanel" id="sokpanel" hidden>
      <div class="sokpanel-boks" role="dialog" aria-modal="true" aria-label="Søk">
        <label class="sok">${SOK}<span class="sr">Søk</span><input id="sok" type="search" autocomplete="off" role="combobox" aria-expanded="true" aria-controls="sokliste" placeholder="Søk etter selskap, person eller organisasjonsnummer"><kbd>Esc</kbd></label>
        <div id="sokliste" class="sokpanel-liste" role="listbox"></div>
        <p class="sokpanel-hint"><kbd>↑</kbd><kbd>↓</kbd> for å velge, <kbd>Enter</kbd> for å åpne</p>
      </div>
    </div>
  </div>`;
  oppdaterTeller();
  visFirma();
  $('#ut').addEventListener('click', loggUt);
  // Menyen på mobil
  $('#meny-knapp').addEventListener('click', () => settMeny(!$('#meny').classList.contains('apen')));
  // Søkepanelet
  koblSok($('#sok'), $('#sokliste'), { panel: true, lukk: lukkSok });
  $('#sok-knapp').addEventListener('click', apneSok);
  $('#sokpanel').addEventListener('mousedown', e => { if (e.target.id === 'sokpanel') lukkSok(); });
  // Profilen
  $('#profil').addEventListener('click', () => settProfil($('#profilmeny').hidden));
  $('#profilmeny').addEventListener('click', e => { if (e.target.closest('a')) settProfil(false); });
}
function settMeny(apen) {
  const m = $('#meny');
  if (!m) return;
  m.classList.toggle('apen', apen);
  document.body.classList.toggle('meny-apen', apen);
  $('#meny-knapp').setAttribute('aria-expanded', apen);
  $('#meny-knapp').setAttribute('aria-label', apen ? 'Lukk menyen' : 'Åpne menyen');
  $('#meny-knapp').innerHTML = apen ? IKON.lukk : IKON.meny;
}
function settProfil(apen) {
  const pm = $('#profilmeny');
  if (!pm) return;
  pm.hidden = !apen;
  $('#profil').setAttribute('aria-expanded', apen);
  // På mobil åpnes menyen under kortet nederst i menypanelet: rull så hele menyen synes
  if (apen && matchMedia('(max-width:860px)').matches) requestAnimationFrame(() => pm.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  if (apen) kontoData().then(visPlan).catch(() => { $('#pm-plan').textContent = 'Se kontoen for abonnementet'; });
}
// Planen øverst i profilmenyen
function visPlan(d) {
  const a = hovedAbo(d);
  const nar = !a ? '' : a.avsluttes && a.tilgang ? ` · tilgang til ${dato(a.slutter)}` : a.status === 'trialing' ? ` · gratis til ${dato(a.proeve_til)}`
    : a.status === 'active' ? ` · fornyes ${dato(a.periode_slutt)}` : '';
  $('#pm-plan').textContent = a ? `${aboNavn(a)} · ${statusAv(a)}${nar}` : d.abonnementer ? 'Ingen abonnement funnet' : 'Se kontoen for abonnementet';
}
// Endringer i abonnementet (/api/konto/si-opp og /api/konto/fortsett). Gir den nye kontoen, eller kaster med feilmeldingen.
async function endreAbo(sti, id) {
  const r = await fetch(sti, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
  const svar = await r.json().catch(() => ({ feil: 'Uventet svar fra Kløver.' }));
  if (!r.ok) throw new Error(svar.feil || 'Klarte ikke å endre abonnementet.');
  kontoLast = Promise.resolve(svar);
  if ($('#k-abo')) tegnKonto(svar, ruteNr);
  return svar;
}
// Kundeportalen hos betalingsløsningen: bytt kort, bytt plan eller se alle betalinger
async function tilPortal(hva, id) {
  const r = await fetch('/api/konto/portal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hva, id }) });
  const svar = await r.json().catch(() => ({ feil: 'Uventet svar fra Kløver.' }));
  if (!r.ok || typeof svar.url !== 'string' || !svar.url.startsWith('https://')) throw new Error(svar.feil || 'Fikk ikke åpnet betalingsløsningen.');
  location.href = svar.url;
}
// Kvitteringene: dato, beløp og lenker til kvitteringen og PDF-en hos betalingsløsningen
const pengar = (b, valuta = 'NOK') => `${nf.format(b)} ${valuta === 'NOK' ? 'kr' : esc(valuta)}`;
const kvitteringerHtml = liste => `<div class="rader">${liste.map(k => `<div class="rad enkel kvitt"><span class="t"><b>${pengar(k.belop, k.valuta)}${k.betalt ? '' : ' <span class="merke rod">Ikke betalt</span>'}</b><span class="s">${esc(datoLang(k.dato))}${k.nummer ? ` · ${esc(k.nummer)}` : ''}</span></span>
  <span class="knapper">${k.url ? `<a class="knapp liten" href="${esc(k.url)}" target="_blank" rel="noopener">${k.betalt ? 'Vis' : 'Betal'}</a>` : ''}${k.pdf ? `<a class="knapp liten" href="${esc(k.pdf)}" target="_blank" rel="noopener">PDF</a>` : ''}</span></div>`).join('')}</div>`;
function apneSok() {
  const p = $('#sokpanel');
  if (!p) return;
  settMeny(false); settProfil(false);
  p.hidden = false;
  document.body.classList.add('sok-apen');
  $('#sok').value = ''; $('#sokliste').innerHTML = '';
  setTimeout(() => $('#sok').focus(), 0);
}
function lukkSok() {
  const p = $('#sokpanel');
  if (!p || p.hidden) return;
  p.hidden = true;
  document.body.classList.remove('sok-apen');
}
// Tastene: ⌘K eller Ctrl K og / åpner søket, Esc lukker paneler. Koblet én gang.
document.addEventListener('keydown', e => {
  if (!$('#sokpanel')) return;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#sokpanel').hidden ? apneSok() : lukkSok(); }
  else if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '') && $('#sokpanel').hidden) { e.preventDefault(); apneSok(); }
  else if (e.key === 'Escape') { settProfil(false); settMeny(false); lukkAboMeny(true); }
});
document.addEventListener('click', e => { if ($('#profilmeny') && !e.target.closest('.meny-bunn')) settProfil(false); if (!e.target.closest('.abo-mer')) lukkAboMeny(); });
// Menyen bak de tre prikkene på abonnementet. Med Esc går fokus tilbake til knappen.
function lukkAboMeny(fokus) {
  document.querySelectorAll('[data-abo-meny][aria-expanded=true]').forEach(k => { k.setAttribute('aria-expanded', 'false'); document.getElementById(k.getAttribute('aria-controls')).hidden = true; if (fokus) k.focus(); });
}

// Søket: brukes i søkepanelet og i søkefeltet på oversikten. Piltastene velger, Enter åpner.
function koblSok(inp, boks, { panel = false, lukk = () => {} } = {}) {
  let t, nr = 0, aktiv = -1;
  const valg = () => $$('a[role=option]', boks);
  const marker = i => {
    const l = valg();
    aktiv = l.length ? (i + l.length) % l.length : -1;
    l.forEach((a, j) => a.setAttribute('aria-selected', j === aktiv));
    l[aktiv]?.scrollIntoView({ block: 'nearest' });
  };
  const skjul = () => { if (!panel) { boks.hidden = true; inp.setAttribute('aria-expanded', 'false'); } };
  const ferdig = () => { inp.value = ''; boks.innerHTML = ''; skjul(); lukk(); };
  inp.addEventListener('input', () => { clearTimeout(t); const q = inp.value.trim(); t = setTimeout(() => sok(q, ++nr), 220); });
  inp.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); marker(aktiv + (e.key === 'ArrowDown' ? 1 : -1)); }
    else if (e.key === 'Enter') { const a = valg()[Math.max(aktiv, 0)]; if (a) { e.preventDefault(); location.hash = a.getAttribute('href'); ferdig(); } }
    else if (e.key === 'Escape') { e.stopPropagation(); if (panel) lukk(); else { skjul(); inp.blur(); } }
  });
  if (!panel) inp.addEventListener('blur', () => setTimeout(skjul, 180));
  boks.addEventListener('click', e => { if (e.target.closest('a')) ferdig(); });
  async function sok(q, mitt) {
    if (q.length < 2) { boks.innerHTML = ''; skjul(); return; }
    if (!panel) { boks.hidden = false; inp.setAttribute('aria-expanded', 'true'); }
    boks.innerHTML = '<p class="tom">Søker …</p>';
    const erOrgnr = /^\d[\d\s]{8,10}$/.test(q);
    const [s, p] = await Promise.all([
      api('sok_selskap', { navn: erOrgnr ? q.replace(/\s/g, '') : q, antall: 8 }).catch(e => ({ feil: e.message })),
      !erOrgnr && q.split(/\s+/).some(w => w.length >= 3) ? api('sok_person', { navn: q, antall: 5 }).catch(() => ({ treff: [] })) : { treff: [] },
    ]);
    if (mitt !== nr) return;
    const pers = (p.treff || []).map(x => `<a role="option" aria-selected="false" href="#/person/${esc(x.person_id)}"><span class="av pe">${esc(initialer(x.navn))}</span><span class="t"><b>${esc(x.navn)}</b><span class="s">${[x.fodselsaar && `Født ${x.fodselsaar}`, x.sted, `Eier i ${x.antall_selskaper} selskap${x.antall_selskaper === 1 ? '' : 'er'}`].filter(Boolean).map(esc).join(' · ')}</span></span></a>`).join('');
    const sel = (s.selskaper || []).map(x => `<a role="option" aria-selected="false" href="#/selskap/${esc(x.orgnr)}"><span class="av">${esc(initialer(x.navn))}</span><span class="t"><b>${esc(x.navn)}</b><span class="s">${[orgnrTekst(x.orgnr), x.form, x.kommune, x.status].filter(Boolean).map(esc).join(' · ')}</span></span></a>`).join('');
    boks.innerHTML = `${s.feil ? `<p class="varsel">${esc(s.feil)}</p>` : ''}
      ${sel ? `<div class="sek">Selskaper${s.treff_totalt > 8 ? ` (${nf.format(s.treff_totalt)} treff)` : ''}</div>${sel}` : ''}
      ${pers ? `<div class="sek">Personer</div>${pers}` : ''}
      ${!pers && !sel && !s.feil ? `<p class="tom">Ingen treff på «${esc(q)}».</p>` : ''}`;
    aktiv = -1;
  }
}

// Nylig sett: selskaper og personer du har åpnet, i denne nettleseren
function huskNylig(href, navn, sub, type) {
  try {
    const l = JSON.parse(localStorage.getItem('kd-nylig') || '[]').filter(x => x.href !== href);
    l.unshift({ href, navn, sub, type });
    localStorage.setItem('kd-nylig', JSON.stringify(l.slice(0, 8)));
  } catch { /* privat modus */ }
}
const nylig = () => { try { return JSON.parse(localStorage.getItem('kd-nylig') || '[]'); } catch { return []; } };

// ---------- Topplinjen ----------
// Øverst i innholdet, som i prototypen: brødsmulene eller sidetittelen til venstre og knappene til høyre.
// smuler: [[tekst, href], …, [tekst]]. Den siste er siden man står på.
function settTopp(smuler, knapper = toppKnapper()) {
  const n = $('#smuler'), k = $('#topp-r');
  if (!n || !k) return;
  n.innerHTML = smuler.map(([t, h], i) => (i === smuler.length - 1 ? `<span aria-current="page" id="smule-sist">${t}</span>` : `<a href="${esc(h)}">${esc(t)}</a><span class="sl" aria-hidden="true">/</span>`)).join('');
  k.innerHTML = knapper;
}
// Knappene på oversikten og verktøysidene: Claude-koblingen på kontosiden, det siste selskapet eller personen du så
// (nylig sett, i denne nettleseren), og en ny kundekontroll
function toppKnapper() {
  const sist = nylig()[0];
  return `<a class="topp-lenke" href="#/konto/claude">Koble til Claude</a>${sist?.href ? `<a class="knapp liten skjul-mob" href="${esc(sist.href)}" title="${esc(sist.navn || '')}">Sist sett</a>` : ''}<a class="knapp liten svart" href="#/kundekontroll">${PLUSS}Ny kundekontroll</a>`;
}
const SIDETITTEL = { overvaking: 'Overvåking', konto: 'Konto og abonnement', segmentering: 'Segmentering', kundekontroll: 'Kundekontroll', rapporter: 'Rapporter',
  sanksjonssjekk: 'Sanksjonssjekk', regnskapsforere: 'Regnskapsførere', holding: 'Holdingselskaper', nyetableringer: 'Nyetableringer', bransjetall: 'Bransjetall' };

// ---------- Adressene ----------
let ruteNr = 0;
async function rute() {
  const deler = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const mitt = ++ruteNr;
  const meny = !deler.length ? 'oversikt' : VERKTOY[deler[0]] || deler[0] === 'overvaking' ? deler[0] : '';
  document.querySelectorAll('[data-meny]').forEach(a => (a.dataset.meny === meny ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  settMeny(false); settProfil(false); lukkSok();
  // Selskapssiden går helt ut til kantene (fanene og panelet til høyre). De andre sidene har luft rundt seg.
  const sel = deler[0] === 'selskap' && /^\d{9}$/.test(deler[1] || '');
  $('#vis')?.classList.toggle('vis-selskap', sel);
  // Selskapssiden setter topplinjen selv (visSelskap), og lar den stå når man bytter fane
  if (sel) { /* visSelskap */ } else if (deler[0] === 'person' && deler[1]) settTopp([['Personer', '#/'], [sk('sk-navn')]]);
  else if (deler[0] === 'konto' && deler[1] === 'pakke') settTopp([['Konto og abonnement', '#/konto'], ['Bytt pakke']]);
  else if (deler[0] === 'rapporter' && deler[1]) settTopp([['Rapporter', '#/rapporter'], ['Rapport']]);
  else settTopp([[esc(SIDETITTEL[deler[0]] || 'Oversikt')]]);
  window.scrollTo(0, 0);
  if (deler[0] === 'selskap' && /^\d{9}$/.test(deler[1] || '')) await visSelskap(deler[1], deler[2] || 'oversikt', mitt);
  else if (deler[0] === 'person' && deler[1]) await visPerson(deler[1], mitt);
  else if (deler[0] === 'overvaking') { ovvSide = 0; await visOvervaking(mitt); }
  else if (deler[0] === 'konto' && deler[1] === 'pakke') await visPakkebytte(mitt, deler[2]);
  else if (deler[0] === 'konto') await visKonto(mitt);
  else if (VERKTOY[deler[0]]) await VERKTOY[deler[0]](mitt, deler[1]);
  else await visOversikt(mitt);
}
const gjeldende = mitt => mitt === ruteNr;

// ---------- Oversikt ----------
const SNARVEIER = [
  ['segmentering', 'Segmentering', 'Finn alle virksomheter etter bransje, sted og størrelse'],
  ['kundekontroll', 'Kundekontroll', 'Grunnlaget for KYC og hvitvasking i ett oppslag'],
  ['sanksjonssjekk', 'Sanksjonssjekk', 'Sjekk navn mot EU, Storbritannia og USA'],
  ['regnskapsforere', 'Regnskapsførere', 'Selskapene med flest kunder, og hvem kundene er'],
  ['nyetableringer', 'Nyetableringer', 'Nye selskaper, konkurser og avviklinger'],
  ['bransjetall', 'Bransjetall', 'Offisiell statistikk fra SSB for en hel bransje'],
];
async function visOversikt(mitt) {
  document.title = 'Kløver Dashboard';
  const h = new Date().getHours();
  const hilsen = h < 5 ? 'God natt' : h < 10 ? 'God morgen' : h < 18 ? 'God dag' : 'God kveld';
  const vis = $('#vis');
  vis.innerHTML = `<div class="stabel stor-gap">
    <section class="velkommen">
      <div class="velk-bg mesh drift" aria-hidden="true"><div class="shade"></div></div>
      <p class="hilsen">${hilsen}</p>
      <h1>Hva vil du finne ut i dag?</h1>
      <div class="sokvegg">
        <label class="sok stor">${SOK}<span class="sr">Søk</span><input id="ov-sok" type="search" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="ov-sokliste" placeholder="Søk etter selskap, person eller organisasjonsnummer"><kbd>${SOKTAST}</kbd></label>
        <div id="ov-sokliste" class="sokliste" role="listbox" hidden></div>
      </div>
    </section>
    <section class="stabel blokk">
      <h2 class="seksjon-h">Verktøy</h2>
      <div class="snarveier">${SNARVEIER.map(([k, t, d]) => `<a class="snarvei" href="#/${k}"><span class="ik">${IKON[k]}</span><span><b>${esc(t)}</b><span>${esc(d)}</span></span></a>`).join('')}</div>
    </section>
    <div class="ov-to"><div id="ov-folger">${laster()}</div><div id="ov-hoyre" class="stabel">${laster()}</div></div>
  </div>`;
  koblSok($('#ov-sok'), $('#ov-sokliste'));
  const ov = await api('overvaking', {}).catch(e => ({ feil: e.message }));
  if (!gjeldende(mitt)) return;
  $('#ov-folger').innerHTML = folgerKort(ov);
  // Ved siden av: endringene i selskapene du følger, eller det du har sett nylig og noen tips
  if (!ov.selskaper?.length) { $('#ov-hoyre').innerHTML = nyligKort() || tipsKort(); return; }
  const e = await api('endringer', {}).catch(x => ({ feil: x.message }));
  if (!gjeldende(mitt)) return;
  $('#ov-hoyre').innerHTML = hendelserKort('Endringer siste 7 dager', e) + nyligKort();
}
// Listekort som i prototypen: overskrift med en knapp eller kilde til høyre, og rader med hårstrek mellom
const listeKort = (tittel, hoyre, rader) => `<section class="kort liste-kort"><div class="kort-h"><h2>${esc(tittel)}</h2>${hoyre}</div>${rader}</section>`;
const lkRad = (href, av, navn, sub, hoyre = '', person = false) => `<li><a href="${esc(href)}"><span class="av rund${person ? ' pe' : ''}">${esc(av)}</span><span class="rad-t"><b>${esc(navn)}</b><small>${esc(sub)}</small></span>${hoyre ? `<span class="rad-m">${hoyre}</span>` : ''}</a></li>`;
function folgerKort(ov) {
  if (ov.feil) return feilKort(ov.feil);
  const sel = (ov.selskaper || []).slice(0, 8);
  if (!sel.length) return kort('Selskaper du følger', `<div class="tomt"><span class="ik">${IKON.overvaking}</span><p><b>Følg selskapene du jobber med</b>Åpne et selskap og trykk «Følg selskapet». Da ser du her og under Overvåking hva som endrer seg: roller, adresse, regnskap, konkurs og mer. Listen er den samme som i Claude.</p></div>`);
  // Til høyre: hvem selskapet er kunde av, eller når du begynte å følge det
  const hoyre = s => (s.kunde_av?.length ? kundeAv(s.kunde_av.slice(0, 1)) : s.lagt_til ? `Fulgt fra ${esc(dato(s.lagt_til))}` : '');
  return listeKort('Selskaper du følger', '<a class="knapp liten" href="#/overvaking">Se alle</a>',
    `<ul class="lk-rader">${sel.map(s => lkRad(`#/selskap/${s.orgnr}`, initialer(s.navn), s.navn, [orgnrTekst(s.orgnr), s.kommune].filter(Boolean).join(' · '), hoyre(s))).join('')}</ul>`);
}
function nyligKort() {
  const l = nylig();
  if (!l.length) return '';
  return listeKort('Nylig sett', '', `<ul class="lk-rader">${l.slice(0, 6).map(x => lkRad(x.href, initialer(x.navn), x.navn, x.sub || '', '', x.type === 'person')).join('')}</ul>`);
}
const tipsKort = () => kort('Kom i gang', `<ul class="tips">
  <li><span class="nr">1</span><span><b>Søk etter et selskap eller en person</b>Trykk ${SOKTAST} hvor som helst, eller bruk feltet over.</span></li>
  <li><span class="nr">2</span><span><b>Følg selskapene du jobber med</b>Du får endringene samlet her og under Overvåking.</span></li>
  <li><span class="nr">3</span><span><b>Bruk de samme tallene i Claude</b>Abonnementet gir også Kløver MCP for Claude. <a href="${NETTSIDE}/#/claude?til=oppsett" target="_blank" rel="noopener">Slik kobler du til</a></span></li>
</ul>`);
// Dato som «4. aug.», med året når det ikke er i år: «25. juni 2025»
function datoKort(v, medAar = false) {
  const d = /^\d{4}-\d{2}-\d{2}/.test(v || '') ? new Date(`${v.slice(0, 10)}T12:00:00`) : null;
  if (!d || Number.isNaN(+d)) return esc(v || '');
  return d.toLocaleDateString('nb-NO', { day: 'numeric', month: 'short', ...(!medAar && d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
}
// Ikonet for en endring etter hvor den kommer fra
const hendIkon = k => (k === 'Roller' ? IKON.regnskapsforere : k === 'Enhetsregisteret' ? IKON.bygg : IKON.dok);
// Endringene i selskapene du følger, som én liste med ikonfliser: hva, hvilket selskap og datoen. Raden åpner fanen
// Endringer for selskapet, der «Åpne» går videre til kunngjøringen.
function hendelserKort(tittel, e) {
  if (e.feil) return feilKort(e.feil);
  const alle = (e.selskaper || []).flatMap(s => (s.endringer || []).map(x => ({ ...x, s }))).sort((a, b) => String(b.dato).localeCompare(String(a.dato)));
  const rader = alle.slice(0, 8).map(x => `<li><a href="#/selskap/${esc(x.s.orgnr)}/endringer"><span class="ik">${hendIkon(x.kilde)}</span><span class="rad-t"><b>${esc(x.hva)}</b><small>${esc(x.s.navn || orgnrTekst(x.s.orgnr))}${x.s.status ? ` · ${esc(x.s.status)}` : ''}</small></span><span class="d">${datoKort(x.dato)}</span></a></li>`).join('');
  return listeKort(tittel, e.kilde ? `<span class="kilde">${esc(e.kilde)}</span>` : '',
    rader ? `<ul class="lk-hend">${rader}</ul>${alle.length > 8 ? '<a class="lk-mer" href="#/overvaking">Se alle endringene</a>' : ''}` : '<p class="tom lk-tom">Ingen endringer i perioden.</p>');
}
// Hvem et selskap er kunde av, når du følger kundene til et selskap (Overvåking)
const kundeAv = av => (av || []).map(n => `<span class="kunde-av">Kunde av ${esc(n)}</span>`).join('');
// Knappen «Åpne» på én endring: /api/kilde i MCP-en (kildelenke.js) sender videre til kunngjøringen, tildelingen i
// Støtteregisteret eller selskapets side hos Brønnøysundregistrene. Bare teksten før kolon sendes med, så navn på
// personer ikke havner i adressen.
const kildeUrl = (orgnr, x) => `/api/kilde?${new URLSearchParams({ orgnr, dato: String(x.dato || '').slice(0, 10), kilde: x.kilde || '', hva: String(x.hva || '').split(':')[0].replace(/\s*\(.*$/, '') })}`;
function kildeKnapp(orgnr, x) {
  const hvor = x.kilde === 'Støtteregisteret' ? 'Støtteregisteret' : 'Brønnøysundregistrene';
  return `<a class="endr-kilde" href="${esc(kildeUrl(orgnr, x))}" target="_blank" rel="noopener" title="Åpne endringen hos ${hvor}">Åpne${IKON.nettside}<span class="sr"> hos ${hvor}</span></a>`;
}
// Rolleendringene på fanen Endringer: uten selskap og organisasjonsnummer (det er selskapet du står på), og med «Åpne».
// «registrert» er når rollene ble endret i registeret, og treffer kunngjøringen bedre enn natten Kløver så endringen.
// Byråer (revisor og regnskapsfører) står i samme kolonne som personene.
function rolleTabell(orgnr, rader) {
  const r2 = rader.map(r => ({ ...r, hvem: r.byraa || r.person }));
  const kol = ['dato', 'endring', 'rolle', 'hvem', 'fodselsaar'].filter(k => r2.some(r => r[k] != null && r[k] !== ''));
  return tabell(r2, kol, r => kildeKnapp(orgnr, { dato: r.registrert || r.dato, kilde: 'Roller', hva: r.rolle }));
}
const endringRad = (orgnr, x, merke = false) => `<li><span class="mut">${esc(dato(x.dato))}</span><span class="endr-t">${merke ? `<span class="merke">${esc(x.kilde)}</span> ` : ''}${esc(x.hva)}</span>${kildeKnapp(orgnr, x)}</li>`;
function endringKort(tittel, e) {
  if (e.feil) return feilKort(e.feil);
  const sel = (e.selskaper || []).filter(s => s.endringer?.length);
  const innhold = sel.length ? sel.map(s => `<div class="endr"><div class="endr-topp"><b>${lenkeSelskap(s.orgnr, s.navn)}</b>${s.status ? `<span class="merke rod">${esc(s.status)}</span>` : ''}${kundeAv(s.kunde_av)}</div>
      <ul>${s.endringer.slice(0, 8).map(x => endringRad(s.orgnr, x)).join('')}</ul></div>`).join('')
    : '<p class="tom">Ingen endringer i perioden.</p>';
  return kort(tittel, innhold, { kilde: e.kilde });
}

// ---------- Overvåking ----------
const OVV_PER_SIDE = 20;
let ovvSide = 0;
async function visOvervaking(mitt, melding) {
  document.title = 'Overvåking – Kløver Dashboard';
  const vis = $('#vis');
  vis.innerHTML = `<div class="stabel">${sidehode('Overvåking', 'Selskapene du følger, og hva som har skjedd med dem. Listen er den samme som i Kløver MCP for Claude.')}
    <div class="rutenett to ovv-rutenett"><div class="stabel"><div id="ovv-byraa"></div><div id="ovv-liste">${laster()}</div></div><div class="stabel"><div id="ovv-epost"></div><div id="ovv-endr">${laster()}</div></div></div></div>`;
  visEpost(mitt);
  const ov = await api('overvaking', {}).catch(e => ({ feil: e.message }));
  if (!gjeldende(mitt)) return;
  if (ov.feil) { $('#ovv-liste').innerHTML = feilKort(ov.feil); return; }
  visKundeneTil(ov, melding);
  // Alle kan fjernes én og én, også kundene til selskapene du følger kundene til. De kommer da ikke tilbake neste natt.
  const radHtml = s => `<div class="rad"><span class="av">${esc(initialer(s.navn))}</span><span class="t"><a href="#/selskap/${esc(s.orgnr)}"><b>${esc(s.navn)}</b></a><span class="s">${[orgnrTekst(s.orgnr), s.kommune].filter(Boolean).map(esc).join(' · ')}</span>${s.lagt_til ? `<span class="s">Fulgt fra ${esc(dato(s.lagt_til))}</span>` : ''}${s.kunde_av?.length ? `<span class="kunde-av-rad">${kundeAv(s.kunde_av)}</span>` : ''}</span>
    <button type="button" class="fjern-knapp" data-fjern="${esc(s.orgnr)}" aria-label="Fjern ${esc(s.navn || orgnrTekst(s.orgnr))} fra listen">${IKON.lukk}<span>Fjern</span></button></div>`;
  const eksport = (ov.selskaper || []).map(s => ({ ...s, kunde_av: (s.kunde_av || []).join(', ') }));
  // 20 selskaper per side. Siden huskes til du forlater overvåkingen, så du blir stående der når du fjerner et selskap.
  const alle = ov.selskaper || [], sider = Math.ceil(alle.length / OVV_PER_SIDE);
  ovvSide = Math.min(ovvSide, Math.max(0, sider - 1));
  const tegnListe = () => {
    const del = alle.slice(ovvSide * OVV_PER_SIDE, (ovvSide + 1) * OVV_PER_SIDE);
    $('#ovv-liste').innerHTML = kort(`Du følger ${nf.format(ov.antall || 0)} selskaper`, alle.length ? `${lastNed('overvaking', ['orgnr', 'navn', 'kommune', 'status', 'lagt_til', ['kunde_av', 'Kunde av']], eksport)}<div class="rader">${del.map(radHtml).join('')}</div>${blaKnapper(ovvSide, sider)}<p class="kilde">Plass til ${nf.format(ov.plass_til || 200)} selskaper.${harPro() ? '' : ' <button type="button" class="lenkeknapp" data-pro="overvaking">Følg opptil 2 000 med Pro</button>'}</p>`
      : '<p class="tom">Du følger ingen selskaper ennå. Søk etter et selskap og trykk «Følg selskapet».</p>');
  };
  tegnListe();
  $('#ovv-liste').onclick = async e => {
    const bla = e.target.closest('[data-bla]');
    // Siden blir stående der du er: blaknappene havner på samme sted på skjermen, og fokus blir på samme knapp
    if (bla) {
      const fra = bla.closest('.bla').getBoundingClientRect().top, retning = bla.dataset.bla;
      ovvSide += +retning; tegnListe();
      const ny = $('#ovv-liste .bla');
      if (ny) { scrollBy(0, ny.getBoundingClientRect().top - fra); (ny.querySelector(`[data-bla="${retning}"]`) || ny.querySelector('[data-bla]'))?.focus({ preventScroll: true }); }
      return;
    }
    const b = e.target.closest('[data-fjern]');
    if (!b) return;
    b.disabled = true;
    await api('overvaking', { handling: 'fjern', orgnr: [b.dataset.fjern] }, { husk: false }).catch(() => {});
    glem('overvaking'); glem('endringer');
    oppdaterTeller();
    visOvervaking(++ruteNr);
  };
  const velg = `<label class="velg">Periode <select id="periode"><option value="7">Siste 7 dager</option><option value="30">Siste 30 dager</option><option value="90">Siste 90 dager</option><option value="365">Siste år</option></select></label>`;
  const visEndr = async dager => {
    $('#ovv-endr').innerHTML = laster();
    const fra = new Date(Date.now() - dager * 86400000).toISOString().slice(0, 10);
    const e = ov.selskaper?.length ? await api('endringer', { fra_dato: fra }).catch(x => ({ feil: x.message })) : { selskaper: [] };
    if (!gjeldende(mitt)) return;
    $('#ovv-endr').innerHTML = endringKort('Endringer', e).replace('<h2>Endringer</h2>', `<div class="kort-topp"><h2>Endringer</h2>${velg}</div>`);
    $('#periode').value = String(dager);
    $('#periode').onchange = ev => visEndr(+ev.target.value);
  };
  visEndr(7);
}

// E-posten med endringene (Pro, /api/epost, mcp/src/epostvarsel.js), hver dag (mandag til fredag) eller hver uke på
// en dag kunden velger. Pro-kunder får den hver mandag uten å slå den på, og kan endre det eller slå den av her eller med
// lenken i e-posten. Navn på personer står ikke i e-posten, bare her i dashboardet.
const EPOST_DAGER = ['mandag', 'tirsdag', 'onsdag', 'torsdag', 'fredag'];
async function epostApi(body) {
  const r = await fetch('/api/epost', body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  if (r.status === 401) { visInnlogging(); throw new Error('Du er logget ut.'); }
  const d = await r.json().catch(() => ({ feil: 'Uventet svar fra Kløver.' }));
  if (!r.ok) throw new Error(d.feil || 'Noe gikk galt.');
  return d;
}
async function visEpost(mitt) {
  const boks = $('#ovv-epost');
  let d;
  try { d = await epostApi(); } catch { if (gjeldende(mitt)) boks.innerHTML = ''; return; }
  if (!gjeldende(mitt)) return;
  const T = 'E-post med endringer';
  if (!d.pro) {
    boks.innerHTML = kort(T, `<p class="mut">Med Pro får du en e-post med det som har skjedd med selskapene du følger, hver dag eller hver uke på dagen du velger.</p>
      <div class="knapper"><button type="button" class="knapp liten" data-pro="epostvarsel">Få e-post <span class="merke">Pro</span></button></div>`);
    return;
  }
  const tegn = (feil = '') => {
    const bryter = `<div class="bryter" role="group" aria-label="${T}"><button type="button" data-epost="1" aria-pressed="${d.pa}">På</button><button type="button" data-epost="0" aria-pressed="${!d.pa}">Av</button></div>`;
    const daglig = d.frekvens === 'dag', dag = EPOST_DAGER[(d.dag || 1) - 1] || 'mandag';
    const til = d.epost ? ` til <b>${esc(d.epost)}</b>` : '';
    const valg = `<div class="knapper">
      <label class="velg">Hvor ofte <select data-epost-felt="frekvens"><option value="uke"${daglig ? '' : ' selected'}>Hver uke</option><option value="dag"${daglig ? ' selected' : ''}>Hver dag</option></select></label>
      ${daglig ? '' : `<label class="velg">Dag <select data-epost-felt="dag">${EPOST_DAGER.map((n, i) => `<option value="${i + 1}"${i + 1 === (d.dag || 1) ? ' selected' : ''}>${n[0].toUpperCase()}${n.slice(1)}</option>`).join('')}</select></label>`}
    </div>`;
    boks.innerHTML = kort(T, (d.pa
      ? `<p class="mut">${daglig
        ? `Hver morgen fra mandag til fredag får du en e-post${til} med det som har skjedd med selskapene du følger siden forrige e-post.`
        : `Hver ${dag} får du en e-post${til} med det som har skjedd med selskapene du følger ${d.dag === 1 ? 'uken før' : 'de sju dagene før'}.`} Den kommer bare når noe har endret seg, og navn på personer står bare her i dashboardet.</p>${valg}`
      : '<p class="mut">E-posten er slått av. Slå den på for å få endringene i selskapene du følger på e-post, hver dag eller hver uke.</p>')
      + (d.sist_sendt ? `<p class="mut liten">Sist sendt ${esc(datoLang(d.sist_sendt))}.</p>` : '')
      + (feil ? `<p class="varsel" role="alert">${esc(feil)}</p>` : '')).replace(`<h2>${T}</h2>`, `<div class="kort-topp"><h2>${T}</h2>${bryter}</div>`);
  };
  const lagre = async endring => {
    $$('[data-epost], [data-epost-felt]', boks).forEach(x => { x.disabled = true; });
    try { d = { ...d, ...(await epostApi(endring)) }; tegn(); } catch (x) { tegn(x.message); }
  };
  tegn();
  boks.onclick = e => {
    const b = e.target.closest('[data-epost]');
    if (b && b.getAttribute('aria-pressed') !== 'true') lagre({ pa: b.dataset.epost === '1' });
  };
  boks.onchange = e => {
    const s = e.target.closest('[data-epost-felt]');
    if (s) lagre(s.dataset.epostFelt === 'dag' ? { dag: +s.value } : { frekvens: s.value });
  };
}

// Kundene til et selskap (Pro): alle kundene til regnskapsbyråer og revisjonsselskaper følges automatisk, så mange
// selskaper du vil. Kundene hentes hver natt fra rollene i Enhetsregisteret (overvaking.js i MCP-en), så nye kunder kommer
// med og kunder som slutter, faller ut. Kunder som fjernes én og én, kommer ikke tilbake før de tas med igjen.
function visKundeneTil(ov, melding) {
  const boks = $('#ovv-byraa'), valgt = ov.kundene_til || [], pro = harPro();
  const ok = melding ? `<p class="ok-tekst" role="status">${esc(melding)}</p>` : '';
  const tekst = valgt.length
    ? `<p class="mut">${pro ? 'Kløver følger automatisk alle selskapene som har disse som regnskapsfører eller revisor i Enhetsregisteret. Nye kunder kommer med hver natt, og kunder som slutter, faller ut.' : 'Kundene følges bare automatisk med Pro.'}</p>`
    : '<p class="mut">Velg et regnskapsselskap eller en revisor, ditt eget eller for eksempel en konkurrent, så følger Kløver alle selskapene som har det som regnskapsfører eller revisor i Enhetsregisteret. Du kan velge flere. Nye kunder kommer med hver natt, og kunder som slutter, faller ut.</p>';
  const valgte = valgt.length ? `<div class="rader">${valgt.map(b => {
    const navn = b.navn || orgnrTekst(b.orgnr);
    return `<div class="rad"><span class="av">${esc(initialer(navn))}</span><span class="t"><a href="#/selskap/${esc(b.orgnr)}/kunder"><b>${esc(navn)}</b></a>
      <span class="s">${[orgnrTekst(b.orgnr), pro && b.kunder != null && `${nf.format(b.kunder)} ${b.kunder === 1 ? 'kunde' : 'kunder'}`].filter(Boolean).map(esc).join(' · ')}</span>${b.fulgt_fra ? `<span class="s">Fulgt fra ${esc(dato(b.fulgt_fra))}</span>` : ''}</span>
      <button type="button" class="knapp liten lys" data-slutt="${esc(b.orgnr)}" data-navn="${esc(navn)}">${pro ? 'Slutt å følge' : 'Fjern'}</button></div>`;
  }).join('')}</div>` : '';
  const n = pro ? ov.fjernet_fra_listen || 0 : 0;
  const fjernet = n ? `<p class="mut liten">Du har fjernet ${nf.format(n)} av kundene fra listen. <button type="button" class="lenkeknapp" data-ta-med>Ta ${n === 1 ? 'den' : 'dem'} med igjen</button></p>` : '';
  const sok = pro
    ? `<form class="skjema rad-skjema" id="byraa-f">${felt(valgt.length ? 'Legg til et selskap' : 'Regnskapsselskap eller revisor', tekstfelt('q', 'Navn eller organisasjonsnummer', true))}<button type="submit" class="knapp svart">Finn selskapet</button></form><div id="byraa-treff"></div>`
    : `<div class="knapper"><button type="button" class="knapp liten${valgt.length ? ' gul' : ''}" data-pro="byraa">${valgt.length ? 'Om Pro' : 'Velg selskap <span class="merke">Pro</span>'}</button></div>`;
  boks.innerHTML = kort(valgt.length ? 'Kundene til regnskapsselskaper og revisorer' : 'Følg kundene til regnskapsselskaper og revisorer', `${ok}${tekst}${valgte}${fjernet}${sok}`);

  boks.onsubmit = async e => {
    if (e.target.id !== 'byraa-f') return;
    e.preventDefault();
    const q = (lesSkjema(e.target).q || '').trim(), treff = $('#byraa-treff');
    if (!q) return;
    treff.innerHTML = laster('Søker …');
    const nr = /^\d[\d\s]{8,10}$/.test(q) ? q.replace(/\s/g, '') : null;
    const d = await api('sok_selskap', { navn: nr || q, antall: 20 }).catch(x => ({ feil: x.message }));
    if (d.feil) { treff.innerHTML = `<p class="varsel">${esc(d.feil)}</p>`; return; }
    const sel = (d.selskaper || []).slice(0, 20);
    // Antall kunder i registeret for hvert treff. Uten tallene vises regnskapsførere og revisorer (næringskode 69.2).
    const ant = sel.length ? await api('antall_kunder', { orgnr: sel.map(x => x.orgnr) }).then(r => r.kunder || {}).catch(() => null) : {};
    // Bare selskaper med kunder. Med organisasjonsnummer vises treffet uansett.
    const liste = sel.filter(x => nr || (ant ? ant[x.orgnr] > 0 : erByraa(x))).slice(0, 8);
    const folger = new Set(valgt.map(b => b.orgnr));
    treff.innerHTML = liste.length
      ? `<div class="rader">${liste.map(x => {
        const k = ant?.[x.orgnr];
        const kunder = k == null ? null : k ? `${nf.format(k)} ${k === 1 ? 'kunde' : 'kunder'}` : 'Ingen kunder i registeret';
        const knapp = folger.has(x.orgnr) ? `<span class="knapp liten folger">${HAKE}Følger</span>`
          : k === 0 ? '' : `<button type="button" class="knapp liten gul" data-folg-byraa="${esc(x.orgnr)}">Følg kundene</button>`;
        return `<div class="rad"><span class="av">${esc(initialer(x.navn))}</span><span class="t"><b>${esc(x.navn)}</b><span class="s">${[orgnrTekst(x.orgnr), x.kommune].filter(Boolean).map(esc).join(' · ')}${kunder ? ` · <span class="ant-kunder">${esc(kunder)}</span>` : ''}</span></span>${knapp}</div>`;
      }).join('')}</div>`
      : '<p class="tom">Fant ingen regnskapsførere eller revisorer med det navnet. Prøv med organisasjonsnummeret.</p>';
  };
  boks.onclick = async e => {
    const f = e.target.closest('[data-folg-byraa]'), s = e.target.closest('[data-slutt]'), t = e.target.closest('[data-ta-med]');
    const knapp = f || s || t;
    if (!knapp) return;
    if (s && !(await bekreft({
      tittel: `Slutte å følge kundene til ${s.dataset.navn}?`,
      tekst: 'Kundene til selskapet fjernes fra listen. Selskapene du har lagt til selv, blir i listen.',
      ja: 'Slutt å følge',
    }))) return;
    knapp.disabled = true;
    try {
      const r = await api('overvaking', f ? { handling: 'folg_byraa', byraa: f.dataset.folgByraa } : s ? { handling: 'slutt_byraa', byraa: s.dataset.slutt } : { handling: 'ta_med_igjen' }, { husk: false });
      glem('overvaking'); glem('endringer');
      oppdaterTeller();
      visOvervaking(++ruteNr, r.resultat);
    } catch (x) {
      knapp.disabled = false;
      boks.querySelector('.byraa-feil')?.remove();
      knapp.closest('.kort').insertAdjacentHTML('beforeend', `<p class="varsel byraa-feil" role="alert">${esc(x.message)}</p>`);
    }
  };
}

// Knappen «Følg alle kundene» på fanen Kunder hos en regnskapsfører eller revisor (Pro). Basis-kunder får Pro-vinduet
// (data-pro). Du kan følge kundene til flere selskaper, så knappen legger bare til.
async function byraaKnapp(orgnr) {
  const b = $('#ku-folg');
  const ov = b && harPro() ? await api('overvaking', {}).catch(() => null) : null;
  if (!b || !ov) return;
  if ((ov.kundene_til || []).some(x => x.orgnr === orgnr)) {
    b.classList.add('folger'); b.innerHTML = `${HAKE}Følger alle kundene`; b.title = 'Se og endre under Overvåking';
    b.onclick = () => { location.hash = '#/overvaking'; };
    return;
  }
  b.onclick = async () => {
    b.disabled = true;
    try {
      await api('overvaking', { handling: 'folg_byraa', byraa: orgnr }, { husk: false });
      glem('overvaking'); glem('endringer');
      oppdaterTeller();
      b.disabled = false;
      byraaKnapp(orgnr);
    } catch (x) { b.disabled = false; visMelding(x.message); }
  };
}

// ---------- Selskapet ----------
const FANER = [['oversikt', 'Oversikt'], ['regnskap', 'Regnskap'], ['aarsregnskap', 'Årsregnskap og noter'], ['roller', 'Roller og signatur'],
  ['eiere', 'Eiere og konsern'], ['kunder', 'Kunder'], ['kundekontroll', 'Kundekontroll'], ['sanksjoner', 'Sanksjoner'], ['stotte', 'Anbud og støtte'], ['endringer', 'Endringer']];
// Regnskapsførere og revisorer (næringskode 69.2) har kundelister
const erByraa = s => [].concat(s.naering || []).some(n => /^69\.2/.test(n));

// Selskapssiden som i prototypen: brødsmulene og knappene i topplinjen, fanene under, og så navnet, nøkkeltallene og
// fanen til venstre og faktaene, de største eierne og Claude i et panel til høyre. På smale skjermer ligger panelet under.
const selskapKnapper = orgnr => `<button type="button" class="topp-lenke" id="kopier-nr" aria-label="Kopier organisasjonsnummeret">${IKON.kopi}<span>Kopier org.nr</span></button>
  <button type="button" class="knapp liten kun-ikon-mob" data-firmarapport="${esc(orgnr)}" data-pro="firmarapport">${IKON.dok}<span>Firmarapport</span>${harPro() ? '' : '<span class="merke">Pro</span>'}</button>
  <button type="button" class="knapp liten svart" id="folg" disabled>${PLUSS}<span>Følg selskapet</span></button>`;
const faneMeny = (orgnr, faner) => `<nav class="faner" aria-label="Om selskapet">${faner.map(([k, t]) => `<a href="#/selskap/${esc(orgnr)}/${k}" data-fane="${k}">${esc(t)}</a>`).join('')}</nav>`;
// Navnet med flisen, og status, selskapsform, kommune og ansatte på linjen under
function selskapTopp(orgnr, s) {
  const form = s.organisasjonsform?.replace(/ \(.*\)$/, ''), kommune = s.kommune?.replace(/ \(\d+\)$/, '');
  const tidligere = (s.tidligere_navn || []).map(h => h.navn).filter(Boolean);
  const meta = [
    s.status && `<span class="st${s.status === 'Aktiv' ? '' : ' stopp'}"><i class="dot"></i>${esc(s.status)}</span>`,
    form && `<span>${esc(form)}</span>`, kommune && `<span>${esc(kommune)}</span>`,
    typeof s.ansatte === 'number' && `<span>${nf.format(s.ansatte)} ${s.ansatte === 1 ? 'ansatt' : 'ansatte'}</span>`,
  ].filter(Boolean).join('');
  return `<div class="sel-id">
        <span class="tile lg mesh drift v3" aria-hidden="true">${LOGO}</span>
        <div class="sel-id-t"><h1 class="sel-n">${esc(s.navn)}</h1>${meta ? `<p class="sel-c">${meta}</p>` : ''}${tidligere.length ? `<p class="sel-tidl">Tidligere navn: ${tidligere.map(esc).join(', ')}</p>` : ''}</div>
      </div>`;
}
// Mens selskapet hentes: flisen står, og skjelett der navnet og linjen under kommer
const selskapToppSk = () => `<div class="sel-id" aria-busy="true"><span class="tile lg mesh drift v3" aria-hidden="true">${LOGO}</span><div class="sel-id-t"><h1 class="sel-n">${sk('sk-h1')}</h1><p class="sel-c">${sk('sk-naering')}</p></div></div>`;

// Panelet til høyre: fakta (fra selskapet og rollene), de største eierne og kortet om Claude
const fakta = (ik, etikett_, verdi) => `<li>${ik}<span><small>${etikett_}</small>${verdi}</span></li>`;
function panelFakta(orgnr, s, ro) {
  const finn = navn => (ro?.grupper || []).flatMap(g => g.roller).find(x => x.rolle === navn);
  const hvem = x => (x.person_id ? lenkePerson(x.person_id, x.navn) : x.orgnr ? lenkeSelskap(x.orgnr, x.navn) : esc(x.navn));
  const n = [].concat(s?.naering || [])[0];
  const rader = [fakta(IKON.bygg, 'Org.nr', esc(orgnrTekst(orgnr)))];
  if (!s) rader.push(fakta(IKON.kalender, 'Stiftet', sk('sk-fakta')));
  else {
    if (s.stiftet) rader.push(fakta(IKON.kalender, 'Stiftet', esc(dato(s.stiftet))));
    if (n) rader.push(fakta(IKON.liste, 'Næring', esc(n)));
  }
  const roller = [['Daglig leder', IKON.person], ['Styrets leder', IKON.regnskapsforere], ['Revisor', IKON.kundekontroll], ['Regnskapsfører', IKON.dok]];
  if (ro === undefined) roller.slice(0, 2).forEach(([r, ik]) => rader.push(fakta(ik, r, sk('sk-navn'))));
  else roller.forEach(([r, ik]) => { const x = finn(r); if (x) rader.push(fakta(ik, r, hvem(x))); });
  return `<ul class="fakta">${rader.join('')}</ul>`;
}
const panelEiere = ei => (ei?.aksjonaerer?.length ? `<p class="panel-h panel-h2">${IKON.holding}Største eiere</p>
  <ul class="eiere">${ei.aksjonaerer.slice(0, 5).map(a => `<li><span class="ee-n">${a.orgnr ? lenkeSelskap(a.orgnr, a.navn) : a.person_id ? lenkePerson(a.person_id, a.navn) : esc(a.navn)}</span><progress max="100" value="${Math.max(0, Math.min(100, +a.andel_prosent || 0))}">${esc(pst(a.andel_prosent))}</progress><b>${esc(pst(a.andel_prosent))}</b></li>`).join('')}</ul>
  ${ei.kilde ? `<p class="kilde">${esc(ei.kilde)}</p>` : ''}` : '');
const selskapPanel = orgnr => `<aside class="panel" aria-label="Fakta om selskapet">
    <p class="panel-h">${IKON.liste}Fakta</p>
    <div data-panel="fakta">${panelFakta(orgnr, null, undefined)}</div>
    <div data-panel="eiere"></div>
    <a class="claude-kort mesh drift v4" href="#/konto/claude"><span class="shade" aria-hidden="true"></span>${IKON.stjerne}<span><b>Spør Claude om selskapet</b><small>Kløver MCP for Claude</small></span></a>
    <a class="panel-lenke" href="${NETTSIDE}/#/selskap/${esc(orgnr)}" target="_blank" rel="noopener">${IKON.nettside}<span>Åpne på kloverdata.no</span></a>
  </aside>`;

async function visSelskap(orgnr, fane, mitt) {
  const vis = $('#vis');
  if (!FANER.some(([k]) => k === fane)) fane = 'oversikt';
  // Kallene for fanen startes med en gang, samtidig med selskapet (kundene til regnskapsførere på oversikten venter,
  // de trenger næringen). api husker svarene, så fanen får de samme kallene når den fylles.
  if (fane === 'oversikt') oversiktKall(orgnr, false); else FANE_KALL[fane]?.(orgnr);
  // Siden tegnes med en gang og fylles ovenfra: toppen når selskapet er hentet, så fanen. Til da står skjelettet bare
  // der navnet, faktaene og tallene kommer. Topplinjen og panelet blir stående når man bytter fane.
  let ramme = vis.querySelector(`[data-selskap="${orgnr}"]`);
  if (!ramme) {
    settTopp([['Selskaper', '#/'], [sk('sk-navn')]], selskapKnapper(orgnr));
    vis.innerHTML = `<div data-selskap="${esc(orgnr)}">
      ${faneMeny(orgnr, FANER.filter(([k]) => k !== 'kunder'))}
      <div class="sel-g"><div class="sel-h">${selskapToppSk()}<div id="fane"></div></div>${selskapPanel(orgnr)}</div>
    </div>`;
    ramme = vis.firstElementChild;
    $('#kopier-nr')?.addEventListener('click', async e => {
      const b = e.currentTarget;
      try { await navigator.clipboard.writeText(orgnr); } catch (er) { return; }
      b.classList.add('ok'); b.innerHTML = `${IKON.hake}<span>Kopiert</span>`;
      setTimeout(() => { b.classList.remove('ok'); b.innerHTML = `${IKON.kopi}<span>Kopier org.nr</span>`; }, 1600);
    });
    // Panelet: rollene og eierne er de samme kallene som oversikten bruker
    const panel = $('.panel', ramme);
    api('roller', { orgnr }).catch(() => null).then(ro => { if (panel.isConnected) { panel.dataset.ro = '1'; panelRoller.set(orgnr, ro); fyllFakta(orgnr, panel); } });
    api('eiere', { orgnr }).catch(() => null).then(ei => { const el = panel.isConnected && $('[data-panel="eiere"]', panel); if (el) el.innerHTML = panelEiere(ei); });
  }
  const merkFane = () => {
    ramme.querySelectorAll('[data-fane]').forEach(a => (a.dataset.fane === fane ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
    // Panelet står ved oversikten. De andre fanene har brede tabeller og kart, og får hele bredden.
    $('.sel-g', ramme)?.classList.toggle('uten-panel', fane !== 'oversikt');
    // På mobil kan fanene sveipes: vis fanen man står på
    const fr = ramme.querySelector('.faner'), valgt = fr?.querySelector('[aria-current]');
    if (valgt && fr.scrollWidth > fr.clientWidth) fr.scrollLeft += valgt.getBoundingClientRect().left - fr.getBoundingClientRect().left - 16;
  };
  merkFane();
  const boks = $('#fane'), forst = fane;
  boks.innerHTML = fane === 'oversikt' ? SK_OVERSIKT : FANE[fane](orgnr);
  let s;
  try { s = await api('selskap', { orgnr }); } catch (e) { if (gjeldende(mitt)) vis.innerHTML = feilKort(e); return; }
  if (!gjeldende(mitt)) return;
  if (s.funnet === false) { vis.innerHTML = feilKort(s.merknad || 'Fant ikke selskapet.'); return; }
  const faner = FANER.filter(([k]) => k !== 'kunder' || erByraa(s));
  if (!faner.some(([k]) => k === fane)) fane = 'oversikt';
  document.title = `${s.navn} – Kløver Dashboard`;
  huskNylig(`#/selskap/${orgnr}`, s.navn, [orgnrTekst(orgnr), s.kommune?.replace(/ \(\d+\)$/, '')].filter(Boolean).join(' · '), 'selskap');
  if (!ramme.dataset.klar) {
    ramme.dataset.klar = '1';
    if ($('#smule-sist')) $('#smule-sist').textContent = s.navn;
    $('.sel-id', ramme).outerHTML = selskapTopp(orgnr, s);
    $('.faner', ramme).outerHTML = faneMeny(orgnr, faner);
    panelSelskap.set(orgnr, s);
    fyllFakta(orgnr, $('.panel', ramme));
    oppdaterFolg(orgnr);
  }
  merkFane();
  // Så fanen. Oversikten tegnes på nytt med grunndataene og ansatte fra selskapet. De andre fanene står allerede med
  // skjelettet, og fylles inn del for del (FANE_ETTER).
  try {
    if (fane === 'oversikt' || fane !== forst) {
      const html = await FANE[fane](orgnr, s);
      if (!gjeldende(mitt)) return;
      boks.innerHTML = html;
    }
    FANE_ETTER[fane]?.(orgnr, s, boks);
  } catch (e) {
    if (gjeldende(mitt)) boks.innerHTML = feilKort(e);
  }
}
// Faktaene i panelet fylles når selskapet og rollene er hentet, i den rekkefølgen svarene kommer
const panelSelskap = new Map(), panelRoller = new Map();
function fyllFakta(orgnr, panel) {
  const el = panel?.isConnected && $('[data-panel="fakta"]', panel);
  if (el) el.innerHTML = panelFakta(orgnr, panelSelskap.get(orgnr), panel.dataset.ro ? panelRoller.get(orgnr) : undefined);
}

async function oppdaterFolg(orgnr) {
  const b = $('#folg');
  const ov = await api('overvaking', {}).catch(() => null);
  if (!b || !ov) return;
  // Knappen i topplinjen: «Følg selskapet» (svart), eller «Følger» med hake (hvit). Trykk på «Følger» for å slutte å
  // følge. Kunder av selskapene du følger kundene til, kan også fjernes, og kommer da ikke tilbake med kundelisten.
  const rad = (ov.selskaper || []).find(x => x.orgnr === orgnr), folger = !!rad;
  b.disabled = false; b.classList.toggle('svart', !folger);
  b.innerHTML = folger ? `${IKON.hake}<span>Følger</span>` : `${PLUSS}<span>Følg selskapet</span>`;
  b.title = folger ? `${rad.kunde_av?.length ? `Kunde av ${rad.kunde_av.join(' og ')}. ` : ''}Trykk for å slutte å følge.` : '';
  b.onclick = async () => {
    b.disabled = true;
    try {
      await api('overvaking', { handling: folger ? 'fjern' : 'legg_til', orgnr: [orgnr] }, { husk: false });
      glem('overvaking'); glem('endringer');
      oppdaterTeller();
      oppdaterFolg(orgnr);
    } catch (e) {
      b.disabled = false;
      if (!harPro() && /Listen er full/.test(e.message)) proModal('overvaking'); else visMelding(e.message);
    }
  };
}

// Linjene i regnskapet, i rekkefølgen de vises
const REGNSKAP = [
  ['Resultat', 'resultat', [['sum_driftsinntekter', 'Driftsinntekter'], ['salgsinntekter', 'Salgsinntekter'], ['loennskostnad', 'Lønnskostnad'], ['sum_driftskostnader', 'Driftskostnader'],
    ['driftsresultat', 'Driftsresultat', 1], ['finansinntekter', 'Finansinntekter'], ['finanskostnader', 'Finanskostnader'], ['rentekostnader', 'Rentekostnader'], ['netto_finans', 'Netto finans'],
    ['resultat_foer_skatt', 'Resultat før skatt'], ['skattekostnad', 'Skattekostnad'], ['aarsresultat', 'Årsresultat', 1]]],
  ['Balanse', 'balanse', [['goodwill', 'Goodwill'], ['anleggsmidler', 'Anleggsmidler'], ['fordringer', 'Fordringer'], ['bank_og_kontanter', 'Bank og kontanter'], ['omloepsmidler', 'Omløpsmidler'],
    ['sum_eiendeler', 'Sum eiendeler', 1], ['innskutt_egenkapital', 'Innskutt egenkapital'], ['opptjent_egenkapital', 'Opptjent egenkapital'], ['egenkapital', 'Egenkapital', 1],
    ['langsiktig_gjeld', 'Langsiktig gjeld'], ['kortsiktig_gjeld', 'Kortsiktig gjeld'], ['sum_gjeld', 'Sum gjeld', 1]]],
  ['Nøkkeltall', 'noekkeltall', [['driftsmargin_prosent', 'Driftsmargin', 0, 1], ['egenkapitalandel_prosent', 'Egenkapitalandel', 0, 1], ['endring_driftsinntekter_prosent', 'Endring i driftsinntekter', 0, 1]]],
];
// Tallene år for år, som grafen på selskapssiden på kløver.com: nøkkeltallene til venstre (verdien for valgt år og
// endringen fra året før) og søyler til høyre med valgt år i gult. Trykk på et nøkkeltall eller et år for å bytte. Grafen
// tegnes når kortet er på plass (FANE_ETTER.oversikt), så den får riktig bredde.
const GRAF_TALL = [
  ['Driftsinntekter', a => a.resultat?.sum_driftsinntekter],
  ['Driftsresultat', a => a.resultat?.driftsresultat],
  ['Årsresultat', a => a.resultat?.aarsresultat, false, ['Resultatmargin', a => (a.resultat?.sum_driftsinntekter > 0 && a.resultat?.aarsresultat != null ? a.resultat.aarsresultat / a.resultat.sum_driftsinntekter * 100 : null)]],
  ['Egenkapital', a => a.balanse?.egenkapital],
  ['Sum eiendeler', a => a.balanse?.sum_eiendeler],
  ['Driftsmargin', a => a.noekkeltall?.driftsmargin_prosent, true],
];
const GRAF = new Map(); // orgnr → { aar, v }, fra oversikten til grafen
// Det fjerde feltet er en liten grå linje under verdien: resultatmarginen under årsresultatet (årsresultat delt på
// driftsinntekter, som på kloverdata.no). Vises bare når selskapet har driftsinntekter.
// Beløp med valutakoden når regnskapet ikke er i kroner (Equinor fører i USD)
const belopI = (n, v) => (v && n != null && n !== '' ? kr(n).replace(/ kr$/, ` ${v}`) : kr(n));
// Kort form til aksen og over søylene: 1 132,3 mrd., 400 mill., 850 k
function kortTall(n) {
  const a = Math.abs(n);
  if (a >= 1e9) return `${nf1.format(n / 1e9)} mrd.`;
  if (a >= 1e6) return `${a >= 1e8 ? nf.format(Math.round(n / 1e6)) : nf1.format(n / 1e6)} mill.`;
  if (a >= 1e4) return `${nf.format(Math.round(n / 1e3))} k`;
  return nf.format(Math.round(n));
}
const fortegn = (d, tekst) => `<span class="${d >= 0 ? 'opp' : 'ned'}">${d >= 0 ? '+' : '−'}${tekst}</span>`;
function grafMeny(aar, k, si, v) {
  return GRAF_TALL.map(([navn, fn, prosent, under], j) => {
    const x = fn(aar[si]), f = si > 0 ? fn(aar[si - 1]) : null, u = under?.[1](aar[si]);
    let c = '';
    if (x != null && f != null) {
      if (prosent) c = fortegn(x - f, `${nf1.format(Math.abs(x - f))} pp`);
      else { const e = endring(x, f); if (e != null) c = fortegn(e, `${nf1.format(Math.abs(e))} %`); }
    }
    return `<button type="button" role="tab" aria-selected="${j === k}" data-gk="${j}"><span class="t">${esc(navn)}</span><span class="c">${c}</span><span class="v">${esc((prosent ? pst(x) : belopI(x, v)) || '–')}</span>${u != null ? `<span class="m">${esc(under[0])} ${esc(pst(u))}</span>` : ''}</button>`;
  }).join('');
}
function grafSVG(aar, k, si, cw, v, hh = 0) {
  const [navn, fn, prosent] = GRAF_TALL[k];
  const vals = aar.map(fn), def = vals.filter(x => x != null);
  const lang = x => (prosent ? pst(x) : belopI(x, v)), kort_ = x => (prosent ? pst(x) : kortTall(x));
  const T = aksetall(Math.min(0, ...def), Math.max(0, ...def), 4), lo = T[0], hi = T.at(-1);
  const W = Math.max(280, Math.round(cw)), sm = W < 480, H = hh || (sm ? 210 : 250), L = sm ? 56 : 68, R = 8, Tp = 28, B = 36;
  const Y = x => Tp + (hi - x) / (hi - lo || 1) * (H - Tp - B);
  const n = aar.length, plotW = W - L - R, gap = sm ? 10 : 14;
  const bw = Math.min(sm ? 64 : 112, (plotW - gap * (n - 1)) / n * 0.8), x0 = L + (plotW - (n * bw + (n - 1) * gap)) / 2;
  let g = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(navn)} per år: ${esc(aar.map((a, i) => `${a.aar} ${lang(vals[i]) || 'mangler'}`).join(', '))}">`;
  T.forEach(t => { g += `<line class="${t === 0 ? 'zl' : 'gl'}" x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}"/><text class="ax" x="${L - 10}" y="${Y(t) + 4}" text-anchor="end">${esc(kort_(t))}</text>`; });
  aar.forEach((a, i) => {
    const x = vals[i], f = i > 0 ? vals[i - 1] : null, xx = x0 + i * (bw + gap), cx = xx + bw / 2, on = i === si;
    let tips = `${a.aar}\n${navn}: ${lang(x) || 'mangler'}`;
    if (x != null && f != null) tips += prosent ? `\nEndring fra ${aar[i - 1].aar}: ${nf1.format(x - f)} prosentpoeng` : endring(x, f) != null ? `\nEndring fra ${aar[i - 1].aar}: ${nf1.format(endring(x, f))} %` : '';
    if (x != null) {
      // Søylen starter rett over nullinjen (under for negative tall), så den ikke dekker streken
      const y0 = Y(0), y1 = Y(x), h = Math.max(2, Math.abs(y1 - y0) - 1), yb = x >= 0 ? y0 - 1 - h : y0 + 1;
      g += `<rect class="bar${x < 0 ? ' neg' : ''}${on ? ' on' : ''}" x="${xx}" y="${yb}" width="${bw}" height="${h}" rx="2"/>`;
      if (on || n <= 6) g += `<text class="vl${on ? ' on' : ''}" x="${cx}" y="${x >= 0 ? Math.min(y0, y1) - 9 : Math.max(y0, y1) + 18}" text-anchor="middle">${esc(kort_(x))}</text>`;
    }
    g += `<text class="yr${on ? ' on' : ''}" x="${cx}" y="${H - 12}" text-anchor="middle">${esc(a.aar)}</text>`;
    g += `<rect class="hit" x="${xx - gap / 2}" y="${Tp - 20}" width="${bw + gap}" height="${H - Tp - B + 40}" data-i="${i}"><title>${esc(tips)}</title></rect>`;
  });
  return g + '</svg>';
}

// Antall ansatte måned for måned (ansatte_per_maaned fra selskap). Grafen tegnes når kortet er på plass (FANE_ETTER), så
// den får riktig bredde. Hver måned har en usynlig rute med tallet som verktøytips. Y-aksen starter ikke på null, så
// tallene står langs aksen.
const mndNavn = (k, lang) => new Date(+k.slice(0, 4), +k.slice(5, 7) - 1, 15).toLocaleDateString('nb-NO', { month: lang ? 'long' : 'short', year: 'numeric' });
// Pene tall på y-aksen fra min til maks (heltall: aldri brøker, som for antall ansatte)
function aksetall(min, max, n = 3, heltall = false) {
  if (min === max) max = min + 1;
  const s0 = (max - min) / n, mag = 10 ** Math.floor(Math.log10(s0)), e = s0 / mag;
  let steg = (e >= 7.5 ? 10 : e >= 3.5 ? 5 : e >= 1.5 ? 2 : 1) * mag;
  if (heltall) steg = Math.max(1, steg);
  const ut = [];
  for (let i = Math.floor(min / steg); i <= Math.ceil(max / steg); i++) ut.push(+(i * steg).toFixed(10));
  return ut;
}
// Myk linje som ikke går over eller under punktene (monoton kubisk kurve)
function glattLinje(p) {
  const r = x => Math.round(x * 10) / 10, n = p.length;
  if (n < 3) return p.map((q, i) => `${i ? 'L' : 'M'}${r(q[0])} ${r(q[1])}`).join(' ');
  const dx = [], m = [], t = [];
  for (let i = 0; i < n - 1; i++) { dx[i] = p[i + 1][0] - p[i][0]; m[i] = (p[i + 1][1] - p[i][1]) / dx[i]; }
  t[0] = m[0]; t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
    const a = t[i] / m[i], b = t[i + 1] / m[i], h = a * a + b * b;
    if (h > 9) { const k = 3 / Math.sqrt(h); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
  }
  let d = `M${r(p[0][0])} ${r(p[0][1])}`;
  for (let i = 0; i < n - 1; i++) d += ` C${r(p[i][0] + dx[i] / 3)} ${r(p[i][1] + t[i] * dx[i] / 3)} ${r(p[i + 1][0] - dx[i] / 3)} ${r(p[i + 1][1] - t[i + 1] * dx[i] / 3)} ${r(p[i + 1][0])} ${r(p[i + 1][1])}`;
  return d;
}
// Grafen: svg-en og punktene (i px, siden bredden er lik boksen), så markøren kan plasseres på månedene
function ansatteSVG(s, cw = 600) {
  const W = Math.max(240, Math.round(cw)), sm = W < 480, H = sm ? 170 : 190, L = sm ? 46 : 56, R = 10, Tp = 12, B = 30;
  const vals = s.map(p => p.ansatte), T = aksetall(Math.min(...vals), Math.max(...vals), 3, true), lo = T[0], hi = T.at(-1);
  const X = i => L + i / Math.max(1, s.length - 1) * (W - L - R), Y = v => Tp + (hi - v) / (hi - lo || 1) * (H - Tp - B);
  const pts = s.map((p, i) => [X(i), Y(p.ansatte)]), linje = glattLinje(pts), bunn = H - B;
  let g = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Antall ansatte hver måned fra ${esc(mndNavn(s[0].maaned, true))} til ${esc(mndNavn(s.at(-1).maaned, true))}">
    <defs><linearGradient id="ans-fyll" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#EA750D" stop-opacity=".28"/><stop offset="1" stop-color="#F3A62B" stop-opacity=".03"/></linearGradient></defs>`;
  T.forEach(t => { g += `<line class="gl" x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}"/><text class="ax" x="${L - 8}" y="${Y(t) + 4}" text-anchor="end">${nf.format(t)}</text>`; });
  g += `<path d="${linje} L${pts.at(-1)[0]} ${bunn} L${pts[0][0]} ${bunn} Z" fill="url(#ans-fyll)"/><path class="linje" d="${linje}"/>`;
  // Månedene under: første og siste, og hver tredje (hver sjette på smale skjermer) imellom
  const steg = sm ? 6 : 3, vis = new Set([0, s.length - 1]);
  for (let i = steg; i < s.length - steg; i += steg) vis.add(i);
  s.forEach((p, i) => { if (vis.has(i)) g += `<text class="yr" x="${X(i)}" y="${H - 8}" text-anchor="${i === 0 ? 'start' : i === s.length - 1 ? 'end' : 'middle'}">${esc(mndNavn(p.maaned))}</text>`; });
  // Markøren (loddrett strek og punkt) flyttes til måneden man holder over eller trykker på
  g += `<circle class="pkt" cx="${pts.at(-1)[0]}" cy="${pts.at(-1)[1]}" r="4"/><line class="strek" x1="0" x2="0" y1="${Tp}" y2="${bunn}"/><circle class="valgt" cx="0" cy="0" r="5"/>`;
  return { svg: g + '</svg>', pts, W };
}
// Gjør grafen trykkbar: med musen vises måneden under pekeren, med fingeren den man trykker på, og piltastene blar.
// En boble over punktet viser antallet. Samme oppsett som på kløver.com (ansatteMarkor i assets/app.js).
function ansatteMarkor(boks, s) {
  let pts = [], W = 1, valgt = null;
  const skala = () => ($('svg', boks)?.getBoundingClientRect().width || W) / W;
  const vis = i => {
    if (!pts[i]) return;
    valgt = i;
    const k = skala(), [x, y] = pts[i], svg = $('svg', boks), tips = $('.ans-tips', boks);
    for (const a of ['x1', 'x2']) $('.strek', svg).setAttribute(a, x);
    $('.valgt', svg).setAttribute('cx', x); $('.valgt', svg).setAttribute('cy', y);
    tips.innerHTML = `<b>${nf.format(s[i].ansatte)} ansatte</b><span>${esc(mndNavn(s[i].maaned, true))}</span>`;
    // Plasseringen settes gjennom style-objektet, som sikkerhetsreglene tillater (ikke style="…" i HTML)
    tips.style.left = `${x * k}px`; tips.style.top = `${y * k}px`;
    tips.classList.toggle('v', x * k < 70); tips.classList.toggle('h', x * k > boks.clientWidth - 70);
    boks.classList.add('vis');
  };
  const skjul = () => { valgt = null; boks.classList.remove('vis'); };
  const naermest = e => {
    const r = $('svg', boks).getBoundingClientRect(), x = (e.clientX - r.left) / skala();
    return pts.reduce((b, p, i) => (Math.abs(p[0] - x) < Math.abs(pts[b][0] - x) ? i : b), 0);
  };
  boks.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && pts.length) vis(naermest(e)); });
  boks.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') skjul(); });
  boks.addEventListener('click', e => { if (pts.length) vis(naermest(e)); });
  boks.addEventListener('keydown', e => {
    if (e.key === 'Escape') { skjul(); return; }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    vis(Math.max(0, Math.min(pts.length - 1, (valgt ?? pts.length - 1) + (e.key === 'ArrowRight' ? 1 : valgt == null ? 0 : -1))));
  });
  // Tegner grafen i gitt bredde og beholder valgt måned
  return bredde => {
    const r = ansatteSVG(s, bredde);
    pts = r.pts; W = r.W;
    boks.innerHTML = `${r.svg}<div class="ans-tips" aria-live="polite"></div>`;
    if (valgt != null) vis(valgt);
  };
}
function ansatteKort(s) {
  const am = s.ansatte_per_maaned;
  if (!(am?.length >= 3)) return '';
  const diff = am.at(-1).ansatte - am[0].ansatte, fra = esc(mndNavn(am[0].maaned, true));
  const endr = diff ? `<span class="${diff > 0 ? 'opp' : 'ned'}">${diff > 0 ? '+' : '−'}${nf.format(Math.abs(diff))} siden ${fra}</span>` : `<span class="mut liten">Uendret siden ${fra}</span>`;
  return kort('Ansatte', `<div class="ans-topp"><p class="stort">${nf.format(am.at(-1).ansatte)}</p>${endr}</div><div class="ans-graf" data-ans tabindex="0" aria-label="Graf over antall ansatte. Trykk på en måned, eller bruk piltastene."></div>`,
    { merknad: s.om_ansatte_per_maaned, kilde: s.kilde });
}

// ---------- Oversikten, del for del ----------
// Kallene bak oversikten. api() husker løftene, så visSelskap kan starte dem før selskapet er hentet, og FANE.oversikt og
// FANE_ETTER.oversikt får de samme svarene uten nye kall.
const oversiktKall = (orgnr, byraa) => ({
  r: api('regnskap', { orgnr }).catch(() => null), ro: api('roller', { orgnr }).catch(() => null), ei: api('eiere', { orgnr }).catch(() => null),
  ku: byraa ? api('regnskapsforer_kunder', { orgnr, antall: 1 }).catch(() => null) : Promise.resolve(null),
  gk: api('godkjenninger', { orgnr }).catch(() => null), sm: api('smilefjes', { orgnr }).catch(() => null),
});
// Skjelett: grå, glidende felt der tallene og navnene kommer. Overskriftene og etikettene står fra start.
const sk = (b = '') => `<span class="sk ${b}" aria-hidden="true"></span>`;
const skKort = (tittel, linjer = 3) => kort(tittel, `<div class="sk-linjer" aria-busy="true">${Array.from({ length: linjer }, (_, i) => sk(i % 3 === 2 ? 'sk-kort' : 'sk-lang')).join('')}</div>`);
const SK_NOKKELTALL = `<div class="rutenett fire" aria-busy="true">${['Driftsinntekter', 'Driftsresultat', 'Årsresultat', 'Egenkapital']
  .map(n => `<div class="kort tall"><span class="mut">${n}</span><b>${sk('sk-tall')}</b>${sk('sk-kort')}</div>`).join('')}</div><p class="kilde stats-src">${sk('sk-linje')}</p>`;
const SK_GRAF = `<section class="kort sk-graf" aria-busy="true"><b class="mut">Tallene år for år</b>${sk('sk-flate')}</section>`;
const OV = {
  regnskap(orgnr, r) {
    const aar = [...(r?.aar || [])].sort((a, b) => (a.aar > b.aar ? 1 : -1));
    const [siste, forrige] = [aar.at(-1), aar.at(-2)];
    // Regnskap i annen valuta (Equinor fører i USD): beløpene får valutakoden, ikke «kr»
    const v = siste?.valuta && siste.valuta !== 'NOK' ? siste.valuta : null;
    const belop = n => (v && n != null && n !== '' ? kr(n).replace(/ kr$/, ` ${v}`) : kr(n));
    const tall = (navn, fn) => `<div class="kort tall"><span class="mut">${navn}</span><b>${belop(fn(siste))}</b>${forrige ? deltaMerke(endring(fn(siste), fn(forrige)), forrige.aar) : ''}</div>`;
    const nokkeltall = siste ? `<div class="rutenett fire">${tall(`Driftsinntekter ${esc(siste.aar)}`, a => a.resultat?.sum_driftsinntekter)}${tall('Driftsresultat', a => a.resultat?.driftsresultat)}${tall('Årsresultat', a => a.resultat?.aarsresultat)}${tall('Egenkapital', a => a.balanse?.egenkapital)}</div>
      <p class="kilde stats-src">${r.type === 'konsern' ? 'Konsern' : 'Selskap'}${siste.valuta && siste.valuta !== 'NOK' ? `, beløp i ${esc(siste.valuta)}` : ''}${r.kilde ? `. Kilde: ${esc(r.kilde)}` : ''}</p>`
      : '<div class="kort"><p class="tom">Regnskapsregisteret har ingen regnskap for dette selskapet.</p></div>';
    GRAF.set(orgnr, { aar, v });
    const utvikling = aar.length > 1 ? `<section class="kort gk" data-gk-kort><div class="gk-meny" role="tablist" aria-label="Velg nøkkeltall"></div>
      <div class="gk-plot"><div class="gk-topp"><b data-gk-navn></b><span class="mut liten">${esc(aar[0].aar)}–${esc(aar.at(-1).aar)}${v ? `, beløp i ${esc(v)}` : ''}</span></div>
        <div class="gk-graf" data-gk-graf tabindex="0" aria-label="Graf. Bruk piltastene for å bytte år."></div>${kilde(r.kilde)}</div></section>` : '';
    return { nokkeltall, utvikling };
  },
  kunder(orgnr, ku) {
    const pkb = ku?.byraa?.omsetning_per_kunde;
    const kunder = ku?.antall_kunder ? kort(pkb ? 'Kunder og omsetning per kunde' : `Kunder som ${ku.byraa?.rolle || 'regnskapsfører'}`, `${perKundeTopp(ku, orgnr)}
      ${pkb ? '<h3>Kundene etter selskapsform</h3>' : ''}${(ku.fordeling?.organisasjonsform || []).slice(0, 4).map(f => stolpe(esc(f.form), nf.format(f.antall), (f.antall / ku.antall_kunder) * 100)).join('')}
      <a class="mer" href="#/selskap/${esc(orgnr)}/kunder">Se kundelisten →</a>`, ku.sammenligning
      ? { merknad: 'Sammenligningen gjelder selskaper som er godkjent av Finanstilsynet og har minst 20 kunder.', kilde: `${ku.kilde}, Regnskapsregisteret (omsetning) og Finanstilsynet (godkjente regnskapsførere)` }
      : { kilde: ku.kilde }) : '';
    return kunder;
  },
  godkj(orgnr, gk) {
    // Godkjenninger og tillatelser (Finanstilsynet, Arbeidstilsynet, DiBK), bare når selskapet står i et av registrene
    const godkj = gk?.godkjenninger?.length || gk?.aa_se_naermere_paa?.length ? kort('Godkjenninger', `<div class="rader">${(gk.godkjenninger || []).map(g => `<div class="rad enkel">
        <span class="t"><span>${esc(g.godkjenning)}</span><span class="s">${esc(g.register)}${g.gyldig_til ? `, gyldig til ${esc(dato(g.gyldig_til))}` : g.fra ? `, fra ${esc(dato(g.fra))}` : ''}</span></span>
        <span class="chips"><span class="${/^(Godkjent|Har tillatelse)/.test(g.status) ? 'aktiv' : /behandling/i.test(g.status) ? '' : 'stopp'}">${esc(g.status)}</span></span></div>`).join('')}</div>
      ${(gk.aa_se_naermere_paa || []).map(t => `<p class="merk">${esc(t)}</p>`).join('')}
      <a class="mer" href="#/selskap/${esc(orgnr)}/kundekontroll">Se kundekontrollen →</a>`, { kilde: gk.kilde }) : '';
    return godkj;
  },
  smil(orgnr, sm) {
    // Smilefjes fra Mattilsynet for spisestedene, bare når selskapet har hatt tilsyn
    const steder = sm?.spisesteder || [], f = sm?.siste_tilsyn_per_sted || {};
    const smil = sm?.antall_spisesteder ? kort('Smilefjes', `<p class="mut liten">${nf.format(sm.antall_spisesteder)} ${sm.antall_spisesteder === 1 ? 'spisested' : 'spisesteder'} med tilsyn fra Mattilsynet. Siste tilsyn: ${nf.format(f.smil || 0)} smil, ${nf.format(f.strekmunn || 0)} strekmunn og ${nf.format(f.sur_munn || 0)} sur munn.</p>
      <div class="rader">${steder.slice(0, 5).map(x => smilRad(x)).join('')}</div>
      ${steder.length > 5 ? `<details class="fjes-mer"><summary>Vis alle ${nf.format(steder.length)}</summary><div class="rader">${steder.slice(5).map(x => smilRad(x)).join('')}</div></details>` : ''}`, { kilde: sm.kilde }) : '';
    return smil;
  },
};

// Kallene for hver fane (unntatt oversikten, se oversiktKall). De startes i visSelskap med en gang, samtidig med
// selskapet, og fanen kaller dem på nytt når den fylles: api husker svarene. Feil blir til { feil } eller null, så hver
// del av fanen viser sin egen feil.
const feilSvar = e => ({ feil: e.message });
// Endringene det siste året for ett selskap (fanen Endringer og kunngjøringene på oversikten)
const endrArgs = o => ({ orgnr: [o], fra_dato: new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10) });
const FANE_KALL = {
  regnskap: o => ({ r: api('regnskap', { orgnr: o, type: 'selskap' }).catch(feilSvar) }),
  aarsregnskap: o => ({ d: api('aarsregnskap_pdf', { orgnr: o }).catch(feilSvar) }),
  roller: o => ({ d: api('roller', { orgnr: o }).catch(feilSvar) }),
  eiere: o => ({ ei: api('eiere', { orgnr: o, antall: 50 }).catch(feilSvar), ko: api('konsern', { orgnr: o }).catch(() => null), of: api('offentlig_eierskap', { orgnr: o }).catch(() => null),
    le: api('lei', { orgnr: o }).catch(() => null), ek: api('eierkart', { orgnr: o }).catch(() => null) }),
  kunder: o => ({ d: api('regnskapsforer_kunder', { orgnr: o, sortering: 'storst_omsetning', antall: 25, side: 0 }).catch(feilSvar) }),
  kundekontroll: o => ({ d: api('kundekontroll', { orgnr: o }).catch(feilSvar) }),
  sanksjoner: o => ({ d: api('sanksjonssjekk', { orgnr: o }).catch(feilSvar) }),
  stotte: o => ({ st: api('offentlig_stotte', { orgnr: o }).catch(feilSvar), an: api('anbud', { orgnr: o, antall: 20 }).catch(feilSvar), fo: api('forskningsmidler', { orgnr: o }).catch(() => null) }),
  endringer: o => ({ e: api('endringer', endrArgs(o)).catch(feilSvar),
    re: api('rolleendringer', { orgnr: o }).catch(() => null) }),
};
// Fyller en del av fanen når svaret kommer, så lenge fanen fortsatt vises. Tomme deler skjules (CSS: [data-del]:empty).
const fyllDel = (boks, navn, html) => {
  const el = $(`[data-del="${navn}"]`, boks);
  if (!el?.isConnected) return null;
  el.innerHTML = html || '';
  return el;
};
// Tabell der kolonneoverskriftene står og cellene er grå
const skTabell = (kolonner, rader = 5) => `<div class="tabellboks" aria-busy="true"><table><thead><tr>${kolonner.map(k => `<th scope="col">${esc(etikett(k))}</th>`).join('')}</tr></thead>
  <tbody>${Array.from({ length: rader }, () => `<tr>${kolonner.map((k, j) => `<td>${sk(j ? 'sk-celle' : 'sk-navn')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
// «Dokumenter og kunngjøringer» på oversikten, som i prototypen: en bryter mellom de to listene og et filter over dem.
// Dokumentene er årsregnskapene som PDF, fanene med roller og eiere og nettsiden. Kunngjøringene er endringene det siste
// året, og hver åpner kunngjøringen hos Brønnøysundregistrene (kildeUrl).
const dlHode = (filter = true) => `<div class="liste-h"><h2 class="seksjon-h">Dokumenter og kunngjøringer</h2>
  <div class="bryter" role="group" aria-label="Dokumenter eller kunngjøringer"><button type="button" data-dl="dok" aria-pressed="true">Dokumenter</button><button type="button" data-dl="kun" aria-pressed="false">Kunngjøringer</button></div></div>
  <label class="sokfelt">${SOK}<span class="sr">Søk i listen</span><input type="search" autocomplete="off" placeholder="Søk i dokumentene …" data-dl-filter${filter ? '' : ' disabled'}></label>`;
const SK_DOK = `${dlHode(false)}<ul class="dokliste" aria-busy="true">${Array.from({ length: 4 }, () => `<li><span class="dl-rad">${sk('sk-av')}${sk('sk-navn')}${sk('sk-celle')}</span></li>`).join('')}</ul>`;
const dlRad = (ik, tekst, d, href, ut = false) => `<li><a href="${esc(href)}"${ut ? ' target="_blank" rel="noopener"' : ''}>${ik}<span class="dl-t">${esc(tekst)}</span><span class="d">${d}</span></a></li>`;
function dokSeksjon(orgnr, s, ar, e, ei) {
  const aar = (ar?.aar_med_kopi || []).map(Number).filter(Boolean).sort((a, b) => b - a);
  const nett = s.kontakt?.nettside;
  const dok = [
    aar.length && dlRad(IKON.mappe, 'Årsregnskap og noter', esc(aar.length > 1 ? `${aar.at(-1)}–${aar[0]}` : aar[0]), `#/selskap/${orgnr}/aarsregnskap`),
    ...aar.slice(0, 3).map(a => dlRad(IKON.dok, `Årsregnskap ${a}.pdf`, 'Regnskapsregisteret', `${PDF}/${orgnr}/${a}`, true)),
    dlRad(IKON.mappe, 'Roller og signatur', 'Enhetsregisteret', `#/selskap/${orgnr}/roller`),
    dlRad(IKON.mappe, 'Eiere og konsern', esc(ei?.kilde || 'Aksjonærregisteret'), `#/selskap/${orgnr}/eiere`),
    nett && dlRad(IKON.klode, nett.replace(/^https?:\/\//, ''), 'Nettside', /^https?:\/\//.test(nett) ? nett : `https://${nett}`, true),
  ].filter(Boolean).join('');
  const endr = [...(e?.selskaper?.[0]?.endringer || [])].sort((a, b) => String(b.dato).localeCompare(String(a.dato)));
  const kun = endr.length ? endr.map(x => dlRad(hendIkon(x.kilde), x.hva, datoKort(x.dato, true), kildeUrl(orgnr, x), true)).join('')
    : `<li class="dl-tom">${e?.feil ? esc(e.feil) : 'Ingen kunngjøringer det siste året.'}</li>`;
  return `${dlHode()}<ul class="dokliste" data-dl-liste="dok">${dok}</ul><ul class="dokliste" data-dl-liste="kun" hidden>${kun}</ul>
    <p class="dl-ingen tom" hidden>Ingen treff i listen.</p>`;
}
function koblDok(el) {
  const inp = $('[data-dl-filter]', el), ingen = $('.dl-ingen', el);
  let valgt = 'dok';
  const filtrer = () => {
    const q = inp.value.trim().toLowerCase();
    let synlige = 0;
    $$('[data-dl-liste] li', el).forEach(li => { li.hidden = !!q && !li.textContent.toLowerCase().includes(q); if (!li.hidden && li.closest('[data-dl-liste]').dataset.dlListe === valgt) synlige++; });
    ingen.hidden = !q || synlige > 0;
  };
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-dl]');
    if (!b) return;
    valgt = b.dataset.dl;
    $$('[data-dl]', el).forEach(x => x.setAttribute('aria-pressed', x === b));
    $$('[data-dl-liste]', el).forEach(l => { l.hidden = l.dataset.dlListe !== valgt; });
    inp.placeholder = valgt === 'dok' ? 'Søk i dokumentene …' : 'Søk i kunngjøringene …';
    filtrer();
  });
  inp.addEventListener('input', filtrer);
}
// Oversikten før selskapet er hentet: de samme delene som FANE.oversikt tegner, uten grunndataene og ansatte
const SK_OVERSIKT = `<div class="stabel ov-stabel"><div>${SK_NOKKELTALL}</div><section class="dl">${SK_DOK}</section>${SK_GRAF}${skKort('Grunndata', 5)}</div>`;
// Regnskapet mens det hentes: linjene står, og tallene for fem år er grå. valg: bryteren mellom selskap og konsern.
const skRegnskap = (valg = '') => `<div class="kort-topp"><span class="mut liten sk-topplinje">${sk('sk-linje')}</span>${valg}</div>
  ${REGNSKAP.map(([tittel, , linjer]) => kort(tittel, `<div class="tabellboks"><table class="tall" aria-busy="true"><thead><tr><th scope="col"></th>${Array.from({ length: 5 }, () => `<th scope="col">${sk('sk-aar')}</th>`).join('')}</tr></thead>
    <tbody>${linjer.map(([, navn, sum]) => `<tr${sum ? ' class="sum"' : ''}><th scope="row">${esc(navn)}</th>${Array.from({ length: 5 }, () => `<td>${sk('sk-celle')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`)).join('')}`;
const regnskapsBryter = type => `<div class="bryter" role="group" aria-label="Regnskapstype"><button type="button" data-type="selskap" aria-pressed="${type === 'selskap'}">Selskap</button><button type="button" data-type="konsern" aria-pressed="${type === 'konsern'}">Konsern</button></div>`;
// Kundene til regnskapsførere og revisorer mens de hentes
const KU_KOLONNER = ['navn', 'form', 'kommune', 'bransje', 'ansatte', 'omsetning', 'omsetning_aar'];
const skKunder = () => `${skKort('Kunder og omsetning per kunde', 4)}<section class="kort"><div class="kort-topp"><h2>Kundelisten</h2></div><div class="ku-tabell">${skTabell(KU_KOLONNER, 8)}</div></section>`;
// Kundekontrollen mens den hentes: de faste delene, med skjelett der innholdet kommer
const SK_KUNDEKONTROLL = `<div class="stabel">${['selskap', 'ledelse_og_styre', 'revisor_og_regnskapsforer', 'eiere', 'konsern', 'siste_regnskap'].map((k, i) => skKort(etikett(k), i ? 3 : 5)).join('')}</div>`;
// Årsregnskap og noter: knappene til PDF-ene og «Bemerkninger fra revisor»
const AR_INGRESS = '<p class="mut">Det innsendte årsregnskapet med noter, disponering av årsresultatet og revisjonsberetning, som PDF fra Brønnøysundregistrene.</p>';
const revRad = aar => `<button type="button" class="rev-rad" data-revisor data-aar="${esc(aar)}"${aar ? '' : ' disabled'}><span class="rev-ikon">${IKON.revisor}</span>
  <span class="rev-t"><b>Bemerkninger fra revisor</b><span>Konklusjon, forbehold og merknader i revisjonsberetningen</span></span>${IKON.pil}</button>`;
function arKort(orgnr, d) {
  if (d.feil) return feilKort(d.feil);
  if (d.funnet === false || !d.aar_med_kopi?.length) return kort('Årsregnskap og noter', `<p class="tom">${esc(d.merknad || 'Ingen kopier av årsregnskap.')}</p>`);
  return kort('Årsregnskap og noter', `${AR_INGRESS}
    <div class="aarliste">${d.aar_med_kopi.map(a => `<a class="knapp" href="${PDF}/${esc(orgnr)}/${esc(a)}" target="_blank" rel="noopener">Årsregnskap ${esc(a)} (PDF)</a>`).join('')}</div>
    ${revRad(Math.max(...d.aar_med_kopi.map(Number)))}`, { kilde: d.kilde });
}
// Roller og signatur
function rollerFane(d) {
  if (d.feil) return feilKort(d.feil);
  const grupper = (d.grupper || []).map(g => kort(g.gruppe, `<div class="rader">${g.roller.map(x => `<div class="rad enkel"><span class="mut">${esc(x.rolle)}</span><span>${x.person_id ? lenkePerson(x.person_id, x.navn) : x.orgnr ? lenkeSelskap(x.orgnr, x.navn) : esc(x.navn)}${x.fodselsaar ? ` <span class="mut">f. ${esc(x.fodselsaar)}</span>` : ''}${x.avdod ? ' <span class="mut">(død)</span>' : ''}</span></div>`).join('')}</div>`)).join('');
  const fullmakt = (tittel, f) => (f ? kort(tittel, `${f.regel ? `<p><b>${esc(f.regel)}</b></p>` : ''}
    ${f.kan_alene?.length ? `<h3>Kan signere alene</h3><ul class="punkter">${f.kan_alene.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    ${f.personer_med_egen_fullmakt?.length ? `<h3>Har fullmakt</h3><ul class="punkter">${f.personer_med_egen_fullmakt.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    ${f.kombinasjoner?.length ? `<h3>Kan signere sammen</h3><ul class="punkter">${f.kombinasjoner.map(x => `<li>${esc(x.forklaring)}: ${x.personer.map(esc).join(' og ')}</li>`).join('')}</ul>` : ''}`, { merknad: f.merknad }) : '');
  return `<div class="stabel"><div class="rutenett to">${fullmakt('Signatur', d.signatur)}${fullmakt('Prokura', d.prokura)}</div><div class="rutenett to">${grupper}</div>${d.merknad ? `<p class="kilde">${esc(d.merknad)}</p>` : ''}${kilde(d.kilde)}</div>`;
}
// Mens rollene hentes: signaturen og to grupper med roller, med skjelett der navnene kommer
const SK_ROLLER_FANE = `<div class="stabel"><div class="rutenett to">${skKort('Signatur', 3)}</div><div class="rutenett to">${[3, 4].map(n => `<section class="kort"><h2>${sk('sk-navn')}</h2><div class="rader" aria-busy="true">${Array.from({ length: n }, () => `<div class="rad enkel">${sk('sk-celle')}${sk('sk-navn')}</div>`).join('')}</div></section>`).join('')}</div></div>`;
// Eiere og konsern: hver del tegnes når svaret kommer (FANE_ETTER.eiere)
// Eierne står i en tabell på store skjermer. På mobil blir de en liste med navn og andel, og resten når raden åpnes.
const eierListe = (rader, felt) => {
  const rad = x => `<details class="eier"><summary><span class="eier-navn">${esc(x.navn)}</span><b>${pst(x.andel_prosent)}</b>${IKON.opp}</summary>
    <dl class="eier-felt">${felt(x).filter(([, v]) => v != null && v !== '' && !(Array.isArray(v) && !v.length)).map(([k, v]) => `<dt>${k}</dt><dd>${Array.isArray(v) ? v.map(esc).join('<br>') : esc(v)}</dd>`).join('')}</dl>
    ${x.orgnr ? `<a class="mer" href="#/selskap/${esc(x.orgnr)}">Åpne selskapet →</a>` : x.person_id ? `<a class="mer" href="#/person/${esc(x.person_id)}">Åpne personen →</a>` : ''}</details>`;
  return `<div class="eierliste">${rader.slice(0, 10).map(rad).join('')}${rader.length > 10 ? `<details class="fjes-mer"><summary>Vis ${nf.format(rader.length - 10)} til</summary>${rader.slice(10).map(rad).join('')}</details>` : ''}</div>`;
};
// De endelige eierne: hvem de er, og selskapene de eier gjennom. Eier de gjennom flere veier, vises den største og antallet til.
const endeligType = x => (x.type === 'Selskap' ? 'Ingen eiere i registeret' : x.type === 'Andre aksjonærer' ? '' : x.type);
const veierTil = x => { const n = (x.antall_veier || x.veier?.length || 1) - 1; return n > 0 ? ` og ${n === 1 ? 'én vei' : `${nf.format(n)} veier`} til` : ''; };
const eierGjennom = x => (['Egne aksjer', 'Andre aksjonærer'].includes(x.type) ? '' : `${(x.eier_gjennom || x.veier?.[0]?.via || []).join(' → ') || 'Direkte'}${veierTil(x)}`);
const EI = {
  aksj(ei) {
    if (ei.feil) return feilKort(ei.feil);
    const aksjFelt = x => [['Type', x.type], ['Sted', x.sted], ['Land', x.land], ['Født', x.fodselsaar],
      ['Aksjer', x.aksjer != null ? `${nf.format(x.aksjer)}${ei.totalt_aksjer ? ` av ${nf.format(ei.totalt_aksjer)}` : ''}` : null], ['Andel året før', pst(x.andel_aaret_foer)]];
    const aksjSum = ei.antall_aksjonaerer && ei.totalt_aksjer ? `<p class="mut eier-sum">${nf.format(ei.antall_aksjonaerer)} ${ei.antall_aksjonaerer === 1 ? 'aksjonær' : 'aksjonærer'} · ${nf.format(ei.totalt_aksjer)} aksjer</p>` : '';
    return kort(`Aksjonærer ${ei.aar || ''}`, ei.aksjonaerer?.length ? `${aksjSum}<div class="eier-tabell">${tabell(ei.aksjonaerer.map(x => ({ ...x, sted: x.sted || x.land })), ['navn', 'type', 'sted', 'aksjer', 'andel_prosent', 'andel_aaret_foer'])}</div>${eierListe(ei.aksjonaerer, aksjFelt)}` : '<p class="tom">Ingen aksjonærer i Aksjonærregisteret.</p>', { kilde: ei.kilde });
  },
  endelige(ei) {
    if (ei.feil) return '';
    const endeligFelt = x => [['Type', endeligType(x)], ['Land', x.land], ['Født', x.fodselsaar],
      ['Eier gjennom', x.veier ? x.veier.map(v => `${v.via?.length ? v.via.join(' → ') : 'Direkte'} (${pst(v.andel_prosent)})`) : eierGjennom(x)]];
    return ei.endelige_eiere?.length ? kort('Endelige eiere', `<div class="eier-tabell">${tabell(ei.endelige_eiere.map(x => ({ ...x, type: endeligType(x), eier_gjennom: eierGjennom(x) })), ['navn', 'type', 'land', 'andel_prosent', 'eier_gjennom'])}</div>${eierListe(ei.endelige_eiere, endeligFelt)}`, { merknad: ei.om_endelige_eiere }) : '';
  },
  konsern(ko) {
    return ko?.i_konsern ? kort('Konsern', liste(ko)) : ko ? kort('Konsern', `<p class="tom">${esc(ko.merknad || 'Ikke del av et konsern.')}</p>`) : '';
  },
  offentlig(of) {
    return of && (of.statens_andel_prosent || of.kommunenes_andel_prosent) ? kort('Offentlig eierskap', `${liste({ sektor: of.sektor, statens_andel_prosent: of.statens_andel_prosent, kommunenes_andel_prosent: of.kommunenes_andel_prosent })}${of.offentlige_eiere?.length ? tabell(of.offentlige_eiere, ['navn', 'eier', 'sektor', 'andel_prosent']) : ''}`, { merknad: of.om_beregningen, kilde: of.kilde }) : '';
  },
  lei(le) {
    // LEI fra GLEIF: morselskap og datterselskaper også i utlandet, bare for selskaper med LEI
    const morRad = (tittel, m) => (m ? `<div class="rad enkel"><span class="mut">${tittel}</span>${m.navn ? `<span>${m.orgnr ? lenkeSelskap(m.orgnr, m.navn) : esc(m.navn)}${m.land ? ` <span class="mut">(${esc(m.land)})</span>` : ''}</span>` : `<span class="mut">${esc(m.ikke_oppgitt || '')}</span>`}</div>` : '');
    const datter = le?.datterselskaper_direkte || [];
    return le?.har_lei ? kort('Konsern i utlandet (LEI)', `<div class="rader">
        <div class="rad enkel"><span class="mut">LEI-kode</span><span>${esc(le.lei)} <span class="chips"><span class="${le.lei_status === 'Gyldig' ? 'aktiv' : 'stopp'}">${esc(le.lei_status || '')}</span></span></span></div>
        ${morRad('Morselskap', le.morselskap)}${morRad('Øverste morselskap', le.oeverste_morselskap)}
        ${le.antall_isin ? `<div class="rad enkel"><span class="mut">Verdipapirer (ISIN)</span><span>${nf.format(le.antall_isin)}</span></div>` : ''}</div>
      ${datter.length ? `<h3>Datterselskaper med LEI (${nf.format(le.antall_datterselskaper_direkte || datter.length)})</h3>
        ${tabell(datter.slice(0, 30), ['navn', 'land', 'sted'])}` : ''}
      <a class="mer" href="${esc(le.lenke)}" target="_blank" rel="noopener">Se hos GLEIF →</a>`, { merknad: le.merknad, kilde: le.kilde }) : '';
  },
  ek(ek) {
    // Eierkartet: alt selskapet eier, direkte og gjennom andre selskaper, som på kløver.com. Kartet åpnes i en modal.
    return ek?.tre?.length ? kort(`Eierkart ${ek.aar || ''}`, `<p class="ek-ingress">${ekTekst(ekModell(ek))[0]}</p>
      <button type="button" class="knapp gul" data-eierkart aria-haspopup="dialog">Åpne eierkartet${IKON.pil}</button>`) : '';
  },
};
// Eierkartet øverst i fanen, likt det på kloverdata.no: de største eierne øverst, selskapet på meshen i midten og selskapene
// det eier direkte nederst, med prosenten på pilene. De fem største endelige eierne står i panelet til høyre.
// CSP-en tillater ingen style="…": stolpene er <progress>, og pilene og pillene tegnes av ekrKart når kartet er på plass.
function eierkartKort(ei, ek, s) {
  if (!ei || ei.feil) return '';
  const navn = s?.navn || ei.navn || '';
  const aksj = [...(ei.aksjonaerer || [])].sort((a, b) => (b.andel_prosent || 0) - (a.andel_prosent || 0));
  const egne = aksj.find(a => a.type === 'Egne aksjer'), eiere = aksj.filter(a => a.type !== 'Egne aksjer');
  const tre = [...(ek?.tre || [])].sort((a, b) => (b.a || 0) - (a.a || 0));
  if (!eiere.length && !egne && !tre.length) return '';
  const aksjer = a => (a.aksjer != null ? `<br>${nf.format(a.aksjer)} aksjer` : '');
  const tekst = a => (a.type === 'Selskap' ? `Org.nr ${orgnrTekst(a.orgnr)}`
    : a.type === 'Person' ? [a.fodselsaar && `Født ${a.fodselsaar}`, a.sted && esc(a.sted)].filter(Boolean).join(' · ') || 'Person'
    : a.type === 'Utenlandsk eier' ? `Utenlandsk${a.land ? ` · ${esc(a.land)}` : ''}`
    : a.type === 'Egne aksjer' ? 'Selskapets egne aksjer' : a.type === 'Skjult person' ? 'Har bedt om å ikke bli vist' : esc(a.type || ''));
  const lenke = a => (a.orgnr ? `#/selskap/${esc(a.orgnr)}` : a.person_id ? `#/person/${esc(a.person_id)}` : '');
  const node = ({ href, ikon, tittel, under, pct, blek }) => { const t = href ? 'a' : 'div';
    return `<${t} class="ekn${blek ? ' blek' : ''}"${href ? ` href="${href}"` : ''}${pct ? ` data-pct="${esc(pct)}"` : ''}><div class="ekn-h">${ikon}<span>${esc(tittel)}</span>${pct ? `<b class="ekn-pct">${esc(pct)}</b>` : ''}</div><div class="ekn-p">${under}</div></${t}>`; };
  const plass = egne ? 3 : eiere.length > 4 ? 3 : 4;
  const ovre = eiere.slice(0, plass).map(a => node({ href: lenke(a), ikon: a.type === 'Person' || a.type === 'Skjult person' ? IKON.person : IKON.bygg, tittel: a.navn, under: tekst(a) + aksjer(a), pct: pst(a.andel_prosent) }));
  const andreN = Math.max(0, (ei.antall_aksjonaerer || aksj.length) - ovre.length - (egne ? 1 : 0));
  const andreP = Math.max(0, 100 - eiere.slice(0, plass).reduce((x, a) => x + (a.andel_prosent || 0), 0) - (egne?.andel_prosent || 0));
  if (egne) ovre.push(node({ ikon: IKON.bygg, tittel: 'Egne aksjer', under: tekst(egne) + aksjer(egne), pct: pst(egne.andel_prosent), blek: true }));
  else if (andreN > 0) ovre.push(node({ ikon: IKON.regnskapsforere, tittel: `${nf.format(andreN)} andre aksjonærer`, under: 'Til sammen', pct: pst(andreP), blek: true }));
  const holdN = tre.length;
  const nedre = tre.slice(0, holdN > 4 ? 3 : 4).map(x => node({ href: `#/selskap/${esc(x.o)}`, ikon: IKON.bygg, tittel: x.n, under: `Org.nr ${orgnrTekst(x.o)}`, pct: pst(x.a) }));
  if (holdN > 4) nedre.push(node({ ikon: IKON.pluss, tittel: `${nf.format(holdN - 3)} selskaper til`, under: `${esc(navn)} eier ${nf.format(holdN)} selskaper direkte`, blek: true }));
  const form = s?.organisasjonsform?.replace(/ \(.*\)$/, ''), kommune = s?.kommune?.replace(/ \(\d+\)$/, '');
  const antall = ei.antall_aksjonaerer || aksj.length;
  const midtTekst = [form && `${esc(form)}${kommune ? ` i ${esc(kommune)}` : ''}`,
    holdN ? `Eier ${nf.format(holdN)} ${holdN === 1 ? 'selskap' : 'selskaper'} direkte` : antall ? `${nf.format(antall)} ${antall === 1 ? 'aksjonær' : 'aksjonærer'}` : ''].filter(Boolean).join('<br>');
  const midt = `<div class="ekn ekn-c mesh drift v3"><span class="shade"></span><div class="ekn-h"><span class="ekr-flis">${LOGO}</span><span>${esc(navn)}</span></div>${midtTekst ? `<div class="ekn-p">${midtTekst}</div>` : ''}</div>`;
  // Panelet: de fem største endelige eierne, og resten samlet nederst
  const alle = ei.endelige_eiere || [], rest = alle.find(x => x.type === 'Andre aksjonærer');
  const EU = alle.filter(x => x.type !== 'Egne aksjer' && x.type !== 'Andre aksjonærer'), topp = EU.slice(0, 5);
  const resten = 100 - topp.reduce((x, u) => x + (u.andel_prosent || 0), 0);
  const via = u => { const v = (u.eier_gjennom || u.veier?.[0]?.via)?.[0];
    return u.type === 'Utenlandsk eier' ? 'Utenlandsk eier' : u.type === 'Skjult person' ? 'Har bedt om å ikke bli vist' : u.type === 'Selskap' ? endeligType(u) : `${v ? `Via ${esc(v)}` : 'Direkte'}${veierTil(u)}`; };
  const rad = (u, x) => { const h = !x && lenke(u), t = h ? 'a' : 'span';
    return `<li${x ? ' class="eep-x"' : ''}><${t} class="eep-n"${h ? ` href="${h}"` : ''}>${esc(u.navn)}${x ? '' : `<small>${via(u)}</small>`}</${t}><progress class="eep-b" max="100" value="${Math.max(0, Math.min(100, +u.andel_prosent || 0))}">${esc(pst(u.andel_prosent))}</progress><b>${esc(pst(u.andel_prosent))}</b></li>`; };
  // API-et gir de 30 største endelige eierne og alle de andre samlet i én rad til slutt (rest)
  const til = Math.max(0, EU.length - 5), n = (rest?.antall || 0) + til;
  const restNavn = rest && rest.antall == null ? `${rest.navn}${til && !/ og flere$/.test(rest.navn) ? ' og flere' : ''}`
    : n ? `${rest?.flere ? 'Mer enn ' : ''}${nf.format(n)} ${n === 1 ? 'annen eier' : 'andre eiere'}` : 'Andre eiere';
  // Er det flere eiere enn de fem, åpner restraden en liste med dem rett under
  const egneE = alle.find(x => x.type === 'Egne aksjer');
  const andre = [...EU.slice(5).map(u => rad(u)), egneE ? rad(egneE, true) : '',
    rest ? rad(rest, true) : ''].filter(Boolean);
  const apnes = resten > .05 && andre.length > 1;
  const restRad = resten <= .05 ? '' : apnes
    ? `<li class="eep-x eep-ap"><button class="eep-knapp" type="button" data-eep-mer aria-expanded="false" aria-controls="eep-mer"><span class="eep-n">${esc(restNavn)}${ikon('<path d="m7 10 5 5 5-5"/>')}</span><progress class="eep-b" max="100" value="${Math.max(0, Math.min(100, resten))}">${esc(pst(resten))}</progress><b>${esc(pst(resten))}</b></button></li>`
    : andre[0] || rad({ navn: restNavn, andel_prosent: resten }, true);
  const merListe = apnes ? `<div class="eep-mer" id="eep-mer"><div><ul class="eep-l">${andre.join('')}</ul></div></div>` : '';
  const panel = topp.length ? `<aside class="eep"><h3 class="eep-h">Endelige eiere</h3><ul class="eep-l${apnes ? ' eep-l-m' : ''}">${topp.map(u => rad(u)).join('')}${restRad}</ul>${merListe}<p class="kilde">Kilde: Aksjonærregisteret, Skatteetaten</p></aside>` : '';
  const kart = `<div class="ekr"><svg class="ekr-l" aria-hidden="true"><defs><marker id="ekr-pil" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M1 1.5 8 5 1 8.5"/></marker></defs></svg>
    ${ovre.length ? `<div class="ekr-rad ekr-eiere">${ovre.join('')}</div>` : ''}<div class="ekr-rad ekr-midt">${midt}</div>${nedre.length ? `<div class="ekr-rad ekr-datter">${nedre.join('')}</div>` : ''}</div>`;
  return `<section class="ekr-seksjon" aria-label="Eierkart for ${esc(navn)}"><div class="ekr-topp"><h2>Hvem eier ${esc(navn)}?</h2>${ei.aar ? `<span class="ekr-chip">Aksjonærregisteret ${esc(ei.aar)}</span>` : ''}</div>
    <div class="ekr-g${panel ? '' : ' uten-panel'}">${kart}${panel}</div></section>`;
}
// Pilene fra hver eier ned til selskapet og fra selskapet ned til det det eier, med prosenten i en mørk pille.
// Tegnes på nytt når kartet endrer størrelse. Når kartet er en liste (smal flate), er pilene skjult i CSS og tegnes ikke.
// «Andre eiere» i panelet med de endelige eierne: åpner og lukker resten av eierne under
document.addEventListener('click', e => {
  const k = e.target.closest('[data-eep-mer]'), m = k?.closest('.eep')?.querySelector('.eep-mer');
  if (!m) return;
  const apen = !m.classList.contains('apen');
  m.classList.toggle('apen', apen);
  k.setAttribute('aria-expanded', apen);
});
function ekrKart(rot) {
  const ek = rot && $('.ekr', rot);
  if (!ek) return;
  const svg = $('.ekr-l', ek), midt = $('.ekn-c', ek);
  let ro;
  const tegn = () => {
    if (!ek.isConnected) { ro?.disconnect(); return; }
    $$('.e', svg).forEach(p => p.remove());
    $$('.ekr-pille', ek).forEach(p => p.remove());
    if (getComputedStyle(svg).display === 'none') return;
    const o = ek.getBoundingClientRect(), c = midt.getBoundingClientRect();
    const linje = (x1, y1, x2, y2, pct, blek) => {
      const k = (y2 - y1) * .55;
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', `M${x1} ${y1}C${x1} ${y1 + k} ${x2} ${y2 - k} ${x2} ${y2 - 3}`);
      p.setAttribute('class', `e${blek ? ' blek' : ''}`);
      p.setAttribute('marker-end', 'url(#ekr-pil)');
      svg.appendChild(p);
      if (!pct) return;
      const sp = document.createElement('span');
      sp.className = `ekr-pille${blek ? ' blek' : ''}`;
      sp.setAttribute('aria-hidden', 'true');
      sp.textContent = pct;
      sp.style.left = `${(x1 + x2) / 2}px`;
      sp.style.top = `${(y1 + y2) / 2}px`;
      ek.appendChild(sp);
    };
    const ov = $$('.ekr-eiere .ekn', ek);
    ov.forEach((n, i) => { const r = n.getBoundingClientRect(); linje(r.left - o.left + r.width / 2, r.bottom - o.top, c.left - o.left + c.width * (i + 1) / (ov.length + 1), c.top - o.top, n.dataset.pct, n.classList.contains('blek')); });
    const ne = $$('.ekr-datter .ekn', ek);
    ne.forEach((n, i) => { const r = n.getBoundingClientRect(); linje(c.left - o.left + c.width * (i + 1) / (ne.length + 1), c.bottom - o.top, r.left - o.left + r.width / 2, r.top - o.top, n.dataset.pct, n.classList.contains('blek')); });
  };
  if (typeof ResizeObserver === 'function') { ro = new ResizeObserver(() => requestAnimationFrame(tegn)); ro.observe(ek); } else tegn();
  document.fonts?.ready.then(tegn);
}
// Mens eierne hentes: aksjonærene som tabell (liste på mobil), endelige eiere og konsernet, med skjelett der navnene og andelene kommer
const skEierListe = n => `<div class="eierliste" aria-busy="true">${Array.from({ length: n }, () => `<div class="eier"><div class="eier-sk"><span class="eier-navn">${sk('sk-navn')}</span>${sk('sk-pst')}</div></div>`).join('')}</div>`;
// Skjelettet til eierkartet mens eierne hentes
const SK_EIERKART = `<section class="ekr-seksjon" aria-busy="true"><div class="ekr-topp"><h2>${sk('sk-linje')}</h2>${sk('sk-chip')}</div>
  <div class="ekr-g"><div class="ekr ekr-sk"><div class="ekr-rad">${'<div class="ekn ekn-sk"></div>'.repeat(4)}</div><div class="ekr-rad ekr-midt"><div class="ekn ekn-sk ekn-c-sk"></div></div></div>
  <aside class="eep"><h3 class="eep-h">Endelige eiere</h3>${skEierListe(5)}</aside></div></section>`;
const SK_EIERE_FANE = `<div class="stabel">
  <div data-del="kart">${SK_EIERKART}</div>
  <div data-del="aksj"><section class="kort"><h2>Aksjonærer ${sk('sk-aar')}</h2><p class="mut eier-sum">${sk('sk-linje')}</p><div class="eier-tabell">${skTabell(['navn', 'type', 'sted', 'aksjer', 'andel_prosent', 'andel_aaret_foer'], 5)}</div>${skEierListe(5)}</section></div>
  <div data-del="endelige"><section class="kort"><h2>Endelige eiere</h2><div class="eier-tabell">${skTabell(['navn', 'type', 'land', 'andel_prosent', 'eier_gjennom'], 3)}</div>${skEierListe(3)}</section></div>
  <div data-del="ek"></div>
  <div class="rutenett to"><div data-del="ko">${skKort('Konsern', 2)}</div><div data-del="of"></div></div>
  <div data-del="lei"></div>
</div>`;
// Sanksjonssjekken
function sankFane(d) {
  if (d.feil) return feilKort(d.feil);
  const { orgnr: _, navn, resultat, antall_navn_sjekket: n, lister, forbehold, kilde: k, ...resten } = d;
  const treff = Object.entries(resten).filter(([, v]) => v && typeof v === 'object').map(([nokkel, v]) => kort(etikett(nokkel), Array.isArray(v) ? tabell(v) : liste(v))).join('');
  return `<div class="stabel">${kort('Sanksjonssjekk', `<p class="stort">${esc(resultat || '')}</p><p class="mut">${nf.format(n || 0)} navn sjekket: selskapet, alle med roller og endelige eiere over 5 %.</p>
    ${lister ? `<p class="mut liten">Listene hentet ${esc(dato(lister.hentet))}: ${Object.entries(lister.antall_oppforinger || {}).map(([l, a]) => `${esc(l)} ${nf.format(a)}`).join(', ')} oppføringer.</p>` : ''}`, { forbehold, kilde: k })}${treff}</div>`;
}
// Anbud og støtte: hver del tegnes når svaret kommer (FANE_ETTER.stotte)
const STO = {
  stotte(st) {
    return st.feil ? feilKort(st.feil) : kort('Offentlig støtte', st.antall_tildelinger ? `<p class="stort">${nf.format(st.antall_tildelinger)} tildelinger</p>
      ${st.per_aar?.length ? `<h3>Per år</h3>${tabell(st.per_aar, ['aar', 'antall', 'sum_oppgitte_belop'])}` : ''}
      ${st.storste_givere?.length ? `<h3>Største givere</h3>${tabell(st.storste_givere, ['navn', 'antall', 'sum'])}` : ''}
      <h3>Tildelinger</h3>${tabell(st.tildelinger, ['dato', 'belop', 'giver', 'formaal', 'instrument'])}` : '<p class="tom">Ingen tildelinger i Støtteregisteret.</p>', { merknad: st.merknad, kilde: st.kilde });
  },
  anbud(an) {
    // Anbud vunnet (Doffin med Pro, TED ellers): tittelen lenker til kunngjøringen, type, innkjøper og dato under, og den
    // estimerte verdien til høyre. Med Doffin er antallet «minst» når navnet står i flere kunngjøringer enn Kløver henter.
    const anbudRad = x => `<div class="rad"><span class="t"><a href="${esc(x.lenke)}" target="_blank" rel="noopener">${esc(x.tittel || x.id)}</a>
      <span class="s">${esc([x.type, x.innkjoper, dato(x.publisert)].filter(Boolean).join(' · '))}</span></span><b class="fou-belop">${x.verdi?.belop ? esc(kr(x.verdi.belop)) : ''}</b></div>`;
    const kunngj = an.kunngjoringer || [];
    return an.feil ? feilKort(an.feil) : kort('Offentlige anbud vunnet', kunngj.length ? `<p class="stort">${an.flere_finnes ? 'Minst ' : ''}${nf.format(an.treff_totalt)} ${an.treff_totalt === 1 ? 'kunngjøring' : 'kunngjøringer'}</p>
      <div class="rader">${kunngj.slice(0, 6).map(anbudRad).join('')}</div>
      ${kunngj.length > 6 ? `<details class="fjes-mer"><summary>Vis ${nf.format(kunngj.length - 6)} til</summary><div class="rader">${kunngj.slice(6).map(anbudRad).join('')}</div></details>` : ''}`
      : '<p class="tom">Fant ingen kontrakter selskapet har vunnet.</p>', { merknad: an.merknad, kilde: an.kilde });
  },
  forskning(fo) {
    // Forskningsmidler fra Forskningsrådet og EU, bare når selskapet har prosjekter
    const fouRad = (x, belop) => `<div class="rad"><span class="t"><a href="${esc(x.lenke)}" target="_blank" rel="noopener">${esc(x.akronym ? `${x.akronym}: ${x.tittel || ''}` : x.tittel || x.prosjekt)}</a>
      <span class="s">${esc([x.type || x.program, x.rolle, [x.fra, x.til].filter(Boolean).map(d => String(d).slice(0, 4)).join('–'), x.status].filter(Boolean).join(' · '))}</span></span><b class="fou-belop">${belop}</b></div>`;
    const fouListe = (liste, belop) => `<div class="rader">${liste.slice(0, 6).map(x => fouRad(x, belop(x))).join('')}</div>
      ${liste.length > 6 ? `<details class="fjes-mer"><summary>Vis alle ${nf.format(liste.length)}</summary><div class="rader">${liste.slice(6).map(x => fouRad(x, belop(x))).join('')}</div></details>` : ''}`;
    const euro = n => kr(n).replace(/ kr$/, ' euro');
    const nfr = fo?.forskningsradet, eu = fo?.eu;
    return fo?.antall_prosjekter ? kort('Forskningsmidler', `${nfr ? `<h3>Forskningsrådet</h3><p class="mut liten">${nf.format(nfr.antall_prosjekter)} ${nfr.antall_prosjekter === 1 ? 'prosjekt' : 'prosjekter'} som prosjektansvarlig, ${esc(kr(nfr.sum_tildelt_kr))} tildelt${nfr.pagaende ? `, ${nf.format(nfr.pagaende)} pågår` : ''}.</p>
      ${fouListe(nfr.prosjekter || [], x => esc(kr(x.tildelt_kr)))}` : ''}
      ${eu ? `<h3>EU (Horisont 2020 og Horisont Europa)</h3><p class="mut liten">${nf.format(eu.antall_prosjekter)} ${eu.antall_prosjekter === 1 ? 'prosjekt' : 'prosjekter'}, ${esc(euro(eu.sum_eu_bidrag_euro))} i EU-bidrag${eu.som_koordinator ? `, koordinator i ${nf.format(eu.som_koordinator)}` : ''}.</p>
      ${fouListe(eu.prosjekter || [], x => (x.eu_bidrag_euro ? esc(euro(x.eu_bidrag_euro)) : '<span class="mut">Uten EU-bidrag</span>'))}` : ''}`, { merknad: fo.merknad, kilde: fo.kilde }) : '';
  },
};
// Endringer: selskapet og rollene, hver for seg når svaret kommer (FANE_ETTER.endringer)
const EN = {
  endr(orgnr, e) {
    const sel = e.selskaper?.[0];
    return e.feil ? feilKort(e.feil) : kort('Endringer siste år', sel?.endringer?.length ? `<ul class="tidslinje">${sel.endringer.map(x => endringRad(orgnr, x, true)).join('')}</ul>` : '<p class="tom">Ingen endringer i perioden.</p>', { merknad: e.merknad, kilde: e.kilde });
  },
  roll(orgnr, re) {
    return re ? kort('Endringer i roller', re.antall ? rolleTabell(orgnr, Object.values(re).find(v => Array.isArray(v)) || []) : `<p class="tom">Ingen endringer i rollene siden ${esc(dato(re.historikk_fra))}.</p>`, { merknad: re.merknad, kilde: re.kilde }) : '';
  },
};

const FANE = {
  // Oversikten tegnes med en gang: grunndata og ansatte (fra selskapet), og skjelett bare der tallene kommer. Hver del
  // fylles inn når svaret kommer (FANE_ETTER.oversikt), så nøkkeltallene øverst ikke venter på resten. Kallene startes
  // allerede i visSelskap, før selskapet er hentet.
  async oversikt(orgnr, s) {
    const byraa = erByraa(s), ansatte = ansatteKort(s);
    oversiktKall(orgnr, byraa);
    const k = s.kontakt || {};
    const grunn = kort('Grunndata', liste({ organisasjonsform: s.organisasjonsform, naering: [].concat(s.naering || []), forretningsadresse: s.forretningsadresse, postadresse: s.postadresse,
      epost: k.epost, telefon: k.telefon || k.mobil, nettside: k.nettside, mva_registrert: s.mva_registrert, kapital: s.kapital, stiftet: s.stiftet, sektor: s.sektor,
      i_konsern: s.i_konsern, siste_aarsregnskap: s.siste_aarsregnskap }), { kilde: s.kilde });
    return `<div class="stabel ov-stabel"><div data-ov="nokkeltall">${SK_NOKKELTALL}</div>
      <section class="dl" data-ov="dok">${SK_DOK}</section>
      <div data-ov="utvikling">${SK_GRAF}</div>${ansatte ? `<div>${ansatte}</div>` : ''}
      ${byraa ? `<div data-ov="kunder">${skKort('Kunder og omsetning per kunde', 4)}</div>` : ''}<div data-ov="godkj"></div><div data-ov="smil"></div>
      ${grunn}</div>`;
  },

  regnskap() {
    return `<div id="rs-type" class="stabel">${skRegnskap()}</div>`;
  },

  aarsregnskap() {
    return `<div data-del="ar">${kort('Årsregnskap og noter', `${AR_INGRESS}<div class="aarliste" aria-busy="true">${sk('sk-knapp')}${sk('sk-knapp')}${sk('sk-knapp')}</div>${revRad('')}`)}</div>`;
  },

  roller() {
    return `<div data-del="roller">${SK_ROLLER_FANE}</div>`;
  },

  eiere() {
    return SK_EIERE_FANE;
  },

  kunder() {
    return `<div id="ku" class="stabel">${skKunder()}</div>`;
  },

  kundekontroll(orgnr) {
    return `<div class="stabel"><div data-del="rap">${rapportBoks(orgnr, null)}</div><div data-del="kk">${SK_KUNDEKONTROLL}</div></div>`;
  },

  sanksjoner() {
    return `<div data-del="sank">${kort('Sanksjonssjekk', `<div class="sk-linjer" aria-busy="true">${sk('sk-stort')}${sk('sk-lang')}${sk('sk-kort')}</div>`)}</div>`;
  },

  stotte() {
    return `<div class="stabel"><div data-del="st">${skKort('Offentlig støtte', 3)}</div><div data-del="fo"></div><div data-del="an">${skKort('Offentlige anbud vunnet', 4)}</div></div>`;
  },

  endringer() {
    return `<div class="stabel"><div data-del="endr">${skKort('Endringer siste år', 4)}</div><div data-del="roll">${skKort('Endringer i roller', 3)}</div></div>`;
  },
};

// Fanene som kan endres etter at de er vist (bytte regnskapstype, sortere og bla i kundelisten)
// «Bemerkninger fra revisor» i Årsregnskap og noter. Dashboardet leser ikke revisjonsberetningen selv: sidene er skannede
// bilder og krever mye regnetid (se DASHBOARD_VERKTOY i mcp/src/dashboard.js). Modalen forklarer at Kløver MCP for Claude
// henter den automatisk, og hvordan man finner den i PDF-en.
function revisorModal(navn, aar) {
  const d = document.createElement('dialog');
  d.className = 'modal';
  d.setAttribute('aria-labelledby', 'modal-tittel');
  d.innerHTML = `<div class="modal-inn">
    <button type="button" class="ikonknapp modal-x" data-lukk aria-label="Lukk">${IKON.lukk}</button>
    <h2 id="modal-tittel">Bemerkninger fra revisor</h2>
    <div class="modal-del"><h3>${IKON.claude}Automatisk med Claude</h3>
      <p>Vil du ha bemerkningene hentet ut automatisk, bruker du Kløver MCP for Claude, som er med i abonnementet ditt. Claude finner revisjonsberetningen og forklarer hva revisor skriver. Spør for eksempel:</p>
      <p class="modal-sp">Har revisor tatt forbehold i årsregnskapet til ${esc(navn)} for ${esc(aar)}?</p></div>
    <div class="modal-del"><h3>${IKON.dok}Selv i PDF-en</h3>
      <p>Åpne årsregnskapet for året du vil se, og bla til revisjonsberetningen. Den står som regel bakerst, etter noter og årsberetning. Sidene er skannede bilder, så søk i PDF-en finner den ofte ikke.</p></div>
    <p class="kilde">Har selskapet valgt bort revisjon, finnes det ingen revisjonsberetning.</p>
    <div class="modal-knapper"><button type="button" class="knapp" data-lukk>Lukk</button>
      <a class="knapp gul" href="${NETTSIDE}/#/claude?til=oppsett" target="_blank" rel="noopener">Slik kobler du Kløver til Claude${IKON.pil}</a></div>
  </div>`;
  document.body.append(d);
  // Lukk med knappene, Esc eller et klikk utenfor
  d.addEventListener('click', e => { if (e.target === d || e.target.closest('[data-lukk]')) d.close(); });
  d.addEventListener('close', () => d.remove());
  d.showModal();
}

// ---------- Eierkartet ----------
// Det samme eierkartet som på kløver.com (fullGraph, flowBox, drawFlow, ovMap og eierkartModal i assets/app.js): alt
// selskapet eier, direkte og gjennom andre selskaper. Trykk på et selskap for å se hele veien dit og hvordan andelen er
// regnet ut. Treet kommer fra eierkart (mcp/src/eierskap.js), med de samme reglene som eierskap i Claude.
// CSP-en tillater ingen style="…", så farger, kolonner og høyder står i data-attributter og settes fra skriptet (ekStil),
// og strekene får fargen som SVG-attributter.
const EK_FARGER = ['#EA750D', '#0F0D0B', '#F6C796', '#6F6963', '#C9C4BE'];
const EK_MIN = 1;
const pcp = v => (v == null ? '–' : v < .01 ? '< 0,01 %' : `${(+v).toLocaleString('nb-NO', { maximumFractionDigits: v < 1 ? 2 : 1 })} %`);
const ekIni = n => String(n || '').replace(/\b(AS|ASA|A\/S)\b/gi, '').trim().split(/\s+/).filter(w => /^[\p{L}\d]/u.test(w)).slice(0, 2).map(w => w[0]).join('').toUpperCase();
const ekPil = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
// Treet i samme form som regTree på nettsiden: kjeden fra eieren og ned, med eierandelen i hvert ledd
const ekTre = (ns, kjede = []) => (ns || []).map(x => {
  const ch = [...kjede, { selskap: x.o, andel: x.a, name: x.n }];
  return { id: x.o, name: x.n, andel: x.a, eff: x.e, chain: ch, kids: ekTre(x.k, ch), hidden: x.s || 0, why: x.w || '' };
});
// Samme selskap kan eies gjennom flere veier: veiene legges sammen
function ekSamle(nodes, map = new Map()) {
  for (const n of nodes) { const x = map.get(n.id) || { id: n.id, total: 0, paths: [] }; x.total += n.eff; x.paths.push(n); map.set(n.id, x); ekSamle(n.kids, map); }
  return map;
}
function ekMaal(agg, id) {
  const a = agg.get(id);
  if (!a) return null;
  const paths = [...a.paths].sort((x, y) => y.eff - x.eff).map((n, i) => ({ eff: n.eff, chain: n.chain, c: EK_FARGER[i % EK_FARGER.length] }));
  return { id, name: a.paths[0].name, total: Math.min(100, a.total), paths };
}
const ekVia = p => `Via ${p.chain.slice(0, -1).map(c => esc(c.name)).join(' og ')}`;
const ekRegn = p => (p.chain.length > 1 ? `${p.chain.map(c => pcp(c.andel)).join(' × ')} = <b>${pcp(p.eff)}</b>` : `direkte <b>${pcp(p.eff)}</b>`);
// Grafen: hver gren (direkte eierskap) får sin farge. De 14 selskapene med størst samlet andel er med.
function ekGraf(tree, agg, navn, max = 14) {
  const top = new Set([...agg.values()].sort((a, b) => b.total - a.total).slice(0, max).map(a => a.id));
  const all = []; (function walk(ns) { ns.forEach(n => { all.push(n); walk(n.kids); }); })(tree);
  const keep = all.filter(n => top.has(n.id));
  const branch = new Map(tree.map((n, i) => [n.id, EK_FARGER[i % (EK_FARGER.length - 1)]]));
  const col = new Map();
  keep.forEach(n => n.chain.forEach((c, k) => col.set(c.selskap, Math.max(col.get(c.selskap) || 0, k + 1))));
  const cols = Math.max(1, ...col.values()) + 1;
  const nodes = new Map([['P', { id: 'P', name: navn, col: 0, rot: 1, pi: new Set(keep.map((_, j) => j)), sub: `${agg.size} selskaper` }]]);
  const links = new Map(), occ = new Set();
  keep.forEach((n, j) => {
    let prev = 'P', prod = 100;
    n.chain.forEach((c, k) => {
      prod *= c.andel / 100;
      if (!nodes.has(c.selskap)) nodes.set(c.selskap, { id: c.selskap, name: c.name, col: col.get(c.selskap), pi: new Set(), total: agg.get(c.selskap)?.total || 0, br: branch.get(n.chain[0].selskap) });
      nodes.get(c.selskap).pi.add(j);
      const key = `${prev}>${c.selskap}`;
      if (!links.has(key)) links.set(key, { key, f: prev, t: c.selskap, w: 0, c: branch.get(n.chain[0].selskap), lb: pcp(c.andel), pi: [], tip: `${nodes.get(prev).name} eier ${pcp(c.andel)} av ${c.name}` });
      const l = links.get(key), o = n.chain.slice(0, k + 1).map(x => x.selskap).join('>');
      if (!occ.has(o)) { occ.add(o); l.w += prod; }
      if (!l.pi.includes(j)) l.pi.push(j);
      prev = c.selskap;
    });
  });
  const ns = [...nodes.values()].sort((a, b) => a.col - b.col || EK_FARGER.indexOf(a.br) - EK_FARGER.indexOf(b.br) || (b.total || 0) - (a.total || 0));
  ns.forEach(n => { if (!n.rot) n.sub = `Reell andel <b>${pcp(n.total)}</b>`; });
  return { cols, nodes: ns, links: [...links.values()], keep };
}
// Boksene i kolonner (på mobil i rader). Store kart (klassen «lv»): ett ledd per rad, med etikett over.
const ekLedd = i => (i === 1 ? 'Eier direkte' : i === 2 ? 'Gjennom ett selskap' : `Gjennom ${i - 1} selskaper`);
function ekBoks(G, lv) {
  const kol = Array.from({ length: G.cols }, (_, i) => {
    const ns = G.nodes.filter(n => n.col === i);
    return `<div class="ek-kol${lv && ns.length > 6 ? ' mange' : ''}">${lv && i ? `<span class="ek-ledd">${ekLedd(i)}</span>` : ''}${ns.map(n => `<button type="button" class="ek-n${n.rot ? ' rot' : ''}${n.blek ? ' blek' : ''}" data-n="${esc(n.id)}" data-pi="${[...n.pi].join(',')}">
      <span class="ek-hd">${n.blek ? IKON.pluss : n.rot ? `<span class="ek-fl">${LOGO}</span>` : IKON.bygg}<span class="ek-nn">${esc(n.name)}</span></span>${n.sub ? `<span class="ek-ns">${n.sub}</span>` : ''}</button>`).join('')}</div>`;
  }).join('');
  return `<div class="ek-flyt${lv ? ' lv' : ''}" data-cols="${G.cols}" data-links="${esc(JSON.stringify(G.links))}"><svg class="ek-l"></svg>${kol}<div class="ek-tips" hidden></div></div>`;
}
// Strekene tegnes når boksene har fått plass: tynne grå piler fra boksen over til boksen under, fordelt jevnt langs
// kanten, med andelen i en mørk pille midt på. Står pillen bak en boks (rader som er brutt i to), flyttes den nærmere
// boksen den peker på. Piller som overlapper, skyves fra hverandre.
let ekPilNr = 0;
function ekTegn(fl) {
  const svg = fl && $('.ek-l', fl);
  if (!svg) return;
  const R = fl.getBoundingClientRect(), vert = getComputedStyle(fl).display !== 'grid';
  const pos = new Map($$('.ek-n', fl).map(el => { const r = el.getBoundingClientRect(); return [el.dataset.n, { x: r.left - R.left, y: r.top - R.top, w: r.width, h: r.height }]; }));
  const links = JSON.parse(fl.dataset.links), outs = new Map(), ins = new Map();
  const push = (m, k, l) => (m.get(k) || m.set(k, []).get(k)).push(l);
  links.forEach(l => { if (pos.has(l.f) && pos.has(l.t)) { push(outs, l.f, l); push(ins, l.t, l); } });
  const mid = id => (vert ? pos.get(id).x + pos.get(id).w / 2 : pos.get(id).y + pos.get(id).h / 2);
  outs.forEach(a => a.sort((x, y) => mid(x.t) - mid(y.t)));
  ins.forEach(a => a.sort((x, y) => mid(x.f) - mid(y.f)));
  const spre = (arr, l, size) => (arr.length < 2 ? 0 : size * .72 * ((arr.indexOf(l) + 1) / (arr.length + 1) - .5));
  const pil = fl.dataset.pil || (fl.dataset.pil = `ek-pil-${++ekPilNr}`);
  let s = '';
  const labs = [];
  links.forEach(l => {
    if (!pos.has(l.f) || !pos.has(l.t)) return;
    const a = pos.get(l.f), b = pos.get(l.t);
    let x1, y1, x2, y2, d, cp;
    if (!vert) {
      x1 = a.x + a.w; y1 = a.y + a.h / 2 + spre(outs.get(l.f), l, a.h); x2 = b.x; y2 = b.y + b.h / 2 + spre(ins.get(l.t), l, b.h);
      const k = (x2 - x1) * .55; d = `M${x1.toFixed(1)} ${y1.toFixed(1)}C${(x1 + k).toFixed(1)} ${y1.toFixed(1)} ${(x2 - k).toFixed(1)} ${y2.toFixed(1)} ${(x2 - 3).toFixed(1)} ${y2.toFixed(1)}`;
      cp = [x1 + k, y1, x2 - k, y2];
    } else {
      x1 = a.x + a.w / 2 + spre(outs.get(l.f), l, a.w); y1 = a.y + a.h; x2 = b.x + b.w / 2 + spre(ins.get(l.t), l, b.w); y2 = b.y;
      const k = (y2 - y1) * .55; d = `M${x1.toFixed(1)} ${y1.toFixed(1)}C${x1.toFixed(1)} ${(y1 + k).toFixed(1)} ${x2.toFixed(1)} ${(y2 - k).toFixed(1)} ${x2.toFixed(1)} ${(y2 - 3).toFixed(1)}`;
      cp = [x1, y1 + k, x2, y2 - k];
    }
    const pi = l.pi.join(',');
    s += `<g class="ek-lk" data-pi="${pi}"><path class="ek-lk-b" d="${d}" marker-end="url(#${pil})"/><path class="ek-lk-h" d="${d}" stroke-width="18" data-tips="${esc(l.tip)}" data-pi="${pi}"/></g>`;
    if (!l.lb) return;
    const lw = l.lb.length * 7.2 + 24, bz = (t, p0, p1, p2, p3) => { const u = 1 - t; return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3; };
    const iBoks = (x, y) => [...pos.values()].some(r => x + lw / 2 > r.x - 4 && x - lw / 2 < r.x + r.w + 4 && y + 14 > r.y - 4 && y - 14 < r.y + r.h + 4);
    let lx, ly;
    for (const t of [.5, .6, .7, .8, .88, .94]) { lx = bz(t, x1, cp[0], cp[2], x2); ly = bz(t, y1, cp[1], cp[3], y2); if (!iBoks(lx, ly)) break; }
    labs.push({ x: lx, y: ly, w: lw, pi, lb: l.lb });
  });
  const ax = vert ? 'x' : 'y', size = q => (vert ? q.w : 28);
  labs.sort((p, q) => p[ax] - q[ax]);
  for (let i = 0; i < labs.length; i++) for (let j = 0; j < i; j++) {
    const a = labs[j], b = labs[i];
    if (Math.abs(a.x - b.x) < (a.w + b.w) / 2 + 2 && Math.abs(a.y - b.y) < 30) b[ax] = a[ax] + (size(a) + size(b)) / 2 + 4;
  }
  svg.innerHTML = `<defs><marker id="${pil}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M1 1.5 8 5 1 8.5"/></marker></defs>${s}`
    + labs.map(q => `<g class="ek-lb" data-pi="${q.pi}" transform="translate(${q.x.toFixed(1)} ${q.y.toFixed(1)})"><rect x="${-q.w / 2}" y="-14" width="${q.w}" height="28" rx="14"/><text text-anchor="middle" dy="4.5">${esc(q.lb)}</text></g>`).join('');
}
// Fremhev veiene med disse nummerne (null = alle)
function ekHl(box, pis) {
  if (!box) return;
  $$('[data-pi]', box).forEach(el => {
    const on = !pis || el.dataset.pi.split(',').some(i => pis.includes(+i));
    el.classList.toggle('dim', !on); el.classList.toggle('hl', !!pis && on);
  });
}
// Små aksjeposter: eid direkte, under 1 %, uten noe under seg og uten større eierskap gjennom andre selskaper
const ekSmaa = (tree, agg) => {
  const s = tree.filter(n => n.eff < EK_MIN && !n.kids.length && (agg.get(n.id)?.total ?? 0) < EK_MIN);
  return s.length >= 2 ? s : [];
};
// Kartet og kortet til høyre. sv.side: -1 er kortet for småpostene i samme høyde som kortet for et selskap (sv.hoyde),
// ellers side nummer sv.side med 20 om gangen.
function ekKart(tree, agg, navn, tid, sv = {}) {
  const smaa = ekSmaa(tree, agg), ut = new Set(smaa.map(n => n.id));
  const G = ut.size ? ekGraf(tree.filter(n => !ut.has(n.id)), new Map([...agg].filter(([k]) => !ut.has(k))), navn) : ekGraf(tree, agg, navn);
  if (ut.size) {
    const pi = G.keep.length;
    G.nodes.find(n => n.id === 'P').sub = `${agg.size} selskaper`;
    G.nodes.push({ id: 'smaa', name: `${smaa.length} aksjeposter under 1 %`, col: 1, pi: new Set([pi]), br: '#cfcfcf', blek: 1, sub: `${smaa.slice(0, 2).map(n => n.name.replace(/ ASA$/i, '')).join(', ')}${smaa.length > 2 ? ` og ${smaa.length - 2} til` : ''}` });
    G.links.push({ key: 'P>smaa', f: 'P', t: 'smaa', w: 2, c: '#cfcfcf', lb: '< 1 %', pi: [pi], tip: `${smaa.length} selskaper der ${navn} eier under 1 %` });
  }
  const T = tid === 'smaa' ? null : ekMaal(agg, tid);
  const pis = G.keep.map((n, j) => (n.id === tid ? j : -1)).filter(j => j >= 0);
  const SIDE = 20, alle = [...smaa].sort((a, b) => b.eff - a.eff), side = sv.side ?? -1;
  const rad = n => `<a class="ek-mp ek-lenke" href="#/selskap/${esc(n.id)}" data-c="#cfcfcf"><span class="ek-dot"></span><div><span>${esc(n.name)}</span><span class="ek-tall">${pcp(n.eff)} · direkte</span></div></a>`;
  let liste = '', fot = '';
  if (side < 0) {
    const k = sv.hoyde ? Math.max(2, Math.floor((sv.hoyde - 205) / 46)) : 5;
    liste = alle.slice(0, k).map(rad).join('');
    if (alle.length > k) fot = `<button type="button" class="knapp ek-sm ek-mer" data-smaa="mer">Vis flere (${nf.format(alle.length - k)})</button>`;
  } else {
    const sider = Math.ceil(alle.length / SIDE), si = Math.min(side, sider - 1);
    liste = alle.slice(si * SIDE, si * SIDE + SIDE).map(rad).join('');
    fot = `${sider > 1 ? `<div class="ek-sider"><button type="button" class="ek-rund" data-smaa="-1" aria-label="Forrige side"${si === 0 ? ' disabled' : ''}>${ekPil('m15 5-7 7 7 7')}</button>
        <span>${nf.format(si * SIDE + 1)}–${nf.format(Math.min(alle.length, (si + 1) * SIDE))} av ${nf.format(alle.length)}</span>
        <button type="button" class="ek-rund" data-smaa="1" aria-label="Neste side"${si >= sider - 1 ? ' disabled' : ''}>${ekPil('m9 5 7 7-7 7')}</button></div>` : ''}
      <button type="button" class="ek-faerre" data-smaa="faerre">Vis færre</button>`;
  }
  const kort = tid === 'smaa'
    ? `<aside class="ek-kort ek-smaa${side < 0 ? ' kompakt' : ''}" aria-live="polite"${side < 0 && sv.hoyde ? ` data-hoyde="${sv.hoyde}"` : ''}><span class="ek-k">Samlet i kartet</span><h4>${smaa.length} aksjeposter under 1 %</h4>
      <p class="ek-smaa-t">Små eierandeler ${esc(navn)} har direkte, som regel aksjer i børsnoterte selskaper.</p>
      <div class="ek-veier">${liste}</div>${fot}</aside>`
    : T ? `<aside class="ek-kort" aria-live="polite"><span class="ek-k">Valgt selskap</span><h4>${esc(T.name)}</h4>
      <div class="ek-tot"><div><b>${pcp(T.total)}</b><span>Eies av ${esc(navn)}${T.paths.length > 1 ? `, gjennom ${T.paths.length} veier` : ''}</span></div></div>
      <progress class="ek-b" max="100" value="${Math.max(0, Math.min(100, T.total))}">${pcp(T.total)}</progress>
      <div class="ek-veier">${T.paths.map(p => `<div class="ek-mp" data-c="${p.c}"><span class="ek-dot"></span><div><span>${p.chain.length > 1 ? ekVia(p) : 'Direkte'}</span><span class="ek-tall">${ekRegn(p)}</span></div></div>`).join('')}
      ${T.paths.length > 1 ? `<div class="ek-mp sum"><div><span>Til sammen</span><span class="ek-tall">${T.paths.map(p => pcp(p.eff)).join(' + ')} = <b>${pcp(T.total)}</b></span></div></div>` : ''}</div>
      <a class="knapp ek-sm" href="#/selskap/${esc(T.id)}">Åpne selskapet${IKON.pil}</a></aside>` : '';
  const vist = G.nodes.length - 1 - (ut.size ? 1 : 0) + ut.size;
  // Kartet tegnes alltid ovenfra og ned, med ett ledd per rad, som eierkartet øverst i fanen
  const lv = true;
  return `<div class="ek-m" data-selpi="${pis.join(',')}">
    <div class="ek-grid${lv ? ' lv' : ''}">${ekBoks(G, lv)}${kort}</div>
    <p class="kilde">Tallet på hver pil er eierandelen i det leddet. Reell andel er det som til slutt havner hos ${esc(navn)}.${agg.size > vist ? ` Viser de ${vist} største av ${agg.size} selskaper.` : ''}</p></div>`;
}
// Fargene, kolonnene og høyden fra data-attributtene (CSSOM, som CSP-en tillater)
function ekStil(rot) {
  $$('[data-br]', rot).forEach(el => el.style.setProperty('--br', el.dataset.br));
  $$('[data-c]', rot).forEach(el => el.style.setProperty('--c', el.dataset.c));
  $$('[data-cols]', rot).forEach(el => el.style.setProperty('--cols', el.dataset.cols));
  $$('[data-hoyde]', rot).forEach(el => { el.style.height = `${el.dataset.hoyde}px`; });
}
// Teksten om eierkartet: første setning vises alltid, resten bak «Les mer» i modalen
function ekTekst(EK) {
  const { tree, agg, navn } = EK, direkte = tree.length;
  let skjultN = 0, skjultAsa = 0; (function tell(ns) { ns.forEach(n => { skjultN += n.hidden || 0; if (n.why === 'asa') skjultAsa += n.hidden || 0; tell(n.kids); }); })(tree);
  const skjult = skjultN && (() => {
    const asa = skjultAsa && `${nf.format(skjultAsa)} ${skjultAsa === 1 ? 'datterselskap' : 'datterselskaper'} til børsselskaper (ASA)`;
    const lite = skjultN - skjultAsa && `${nf.format(skjultN - skjultAsa)} ${skjultN - skjultAsa === 1 ? 'selskap' : 'selskaper'} under selskaper der ${esc(navn)} eier under 1 %`;
    return `${asa && lite ? `${nf.format(skjultN)} selskaper lenger ned i kjeden er ikke tatt med: ${asa} og ${lite}` : `${asa || lite} er ikke tatt med`}, fordi det er selskapenes egen virksomhet.`;
  })();
  return [
    agg.size > direkte
      ? `${esc(navn)} eier noe i ${nf.format(agg.size)} selskaper, ${nf.format(direkte)} direkte og ${nf.format(agg.size - direkte)} gjennom andre selskaper, ifølge Aksjonærregisteret.`
      : `${esc(navn)} eier aksjer i ${nf.format(direkte)} ${direkte === 1 ? 'selskap' : 'selskaper'}, ifølge Aksjonærregisteret.`,
    agg.size > direkte && 'Prosentene er den reelle andelen, ganget gjennom alle ledd og lagt sammen når det finnes flere veier.',
    ekSmaa(tree, agg).length && 'Små aksjeposter under 1 % er samlet i én boks.',
    skjult,
  ].filter(Boolean);
}
const ekModell = d => { const tree = ekTre(d.tre); return { tree, agg: ekSamle(tree), navn: d.navn, aar: d.aar, kilde: d.kilde }; };
function eierkartModal(d) {
  const EK = ekModell(d), { tree, agg, navn } = EK;
  const smaa = ekSmaa(tree, agg);
  // Valgt selskap: først det som eies gjennom flest veier, men ikke en av småpostene
  let tid = [...agg.values()].sort((a, b) => b.paths.length - a.paths.length || b.total - a.total)[0]?.id || null;
  if (smaa.some(n => n.id === tid)) tid = smaa.length < agg.size ? [...agg.values()].filter(a => !smaa.some(n => n.id === a.id)).sort((a, b) => b.total - a.total)[0].id : 'smaa';
  const [forste, ...resten] = ekTekst(EK);
  const dlg = document.createElement('dialog');
  dlg.className = 'ekmodal';
  dlg.setAttribute('aria-labelledby', 'ekmodal-t');
  dlg.innerHTML = `<div class="ekmodal-inn"><button type="button" class="ikonknapp ekmodal-x" data-lukk aria-label="Lukk">${IKON.lukk}</button>
    <div class="ekmodal-hd"><span class="ek-k">Eierkart · Aksjonærregisteret${EK.aar ? ` ${esc(EK.aar)}` : ''}</span><h2 id="ekmodal-t">${esc(navn)}</h2>
      <p>${forste}${resten.length ? `<span class="ek-resten" id="ek-resten" hidden> ${resten.join(' ')}</span> <button type="button" class="ek-lesmer" data-les-mer aria-expanded="false" aria-controls="ek-resten">Les mer</button>` : ''}</p>
      <p class="ek-trykk">Trykk på et selskap for å se hele veien dit og hvordan andelen er regnet ut.</p></div>
    <div class="ek-boks"></div>${EK.kilde ? `<p class="kilde">Kilde: ${esc(EK.kilde)}</p>` : ''}</div>`;
  const boks = $('.ek-boks', dlg);
  let kortH = 0, side = -1;
  const selPis = () => { const m = $('.ek-m', boks); return m?.dataset.selpi ? m.dataset.selpi.split(',').map(Number) : null; };
  const paint = () => {
    const m = $('.ek-m', boks); if (!m) return;
    if (tid !== 'smaa') kortH = $('.ek-kort', m)?.offsetHeight || kortH;
    ekTegn($('.ek-flyt', m)); ekHl($('.ek-flyt', m), selPis());
    $$('.ek-n', m).forEach(f => f.classList.toggle('valgt', f.dataset.n === tid));
  };
  const tegn = () => { boks.innerHTML = ekKart(tree, agg, navn, tid, { side, hoyde: kortH }); ekStil(boks); requestAnimationFrame(paint); };
  // Lukk med knappen, Esc, et klikk utenfor eller når man går til et selskap
  dlg.addEventListener('click', e => {
    if (e.target === dlg || e.target.closest('[data-lukk]') || e.target.closest('a[href^="#/"]')) { dlg.close(); return; }
    const lm = e.target.closest('[data-les-mer]');
    if (lm) { const r = $('.ek-resten', dlg), apen = r.hidden; r.hidden = !apen; lm.textContent = apen ? 'Vis mindre' : 'Les mer'; lm.setAttribute('aria-expanded', apen); return; }
    const sm = e.target.closest('[data-smaa]');
    if (sm) { const v = sm.dataset.smaa; side = v === 'mer' ? 0 : v === 'faerre' ? -1 : Math.max(0, side + +v); tegn(); return; }
    const f = e.target.closest('.ek-n'); if (f && f.dataset.n !== 'P' && f.dataset.n !== tid) { tid = f.dataset.n; side = -1; tegn(); }
  });
  // Pek (mus): fremhev veiene du peker på, og vis hva streken betyr
  const hover = matchMedia('(hover: hover)').matches;
  const tilbake = () => ekHl($('.ek-m .ek-flyt', boks), selPis());
  boks.addEventListener('pointermove', e => {
    if (!hover) return;
    const fl = e.target.closest('.ek-flyt'), tp = fl && $('.ek-tips', fl), h = e.target.closest('[data-tips]');
    if (tp) { if (h) { const R = fl.getBoundingClientRect(); tp.textContent = h.dataset.tips; tp.hidden = false; tp.style.left = `${e.clientX - R.left}px`; tp.style.top = `${e.clientY - R.top}px`; } else tp.hidden = true; }
    const area = $('.ek-m .ek-flyt', boks), el = e.target.closest('[data-pi]');
    if (area && el && area.contains(el)) ekHl(area, el.dataset.pi.split(',').map(Number)); else tilbake();
  });
  boks.addEventListener('pointerleave', () => { tilbake(); $$('.ek-tips', boks).forEach(x => { x.hidden = true; }); });
  const ac = new AbortController();
  let raf = 0;
  const ro = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(paint); });
  ro.observe(boks);
  addEventListener('hashchange', () => dlg.close(), { signal: ac.signal });
  dlg.addEventListener('close', () => { ac.abort(); ro.disconnect(); dlg.remove(); $('[data-eierkart]')?.focus({ preventScroll: true }); });
  document.body.append(dlg);
  tegn();
  dlg.showModal();
}

const FANE_ETTER = {
  // De fleste fanene står med skjelett (FANE) og fylles inn del for del når svarene kommer, så lenge fanen vises.
  // Kallene er startet i visSelskap (FANE_KALL).
  eiere(orgnr, s, boks) {
    const k = FANE_KALL.eiere(orgnr);
    k.ei.then(ei => { fyllDel(boks, 'aksj', EI.aksj(ei)); fyllDel(boks, 'endelige', EI.endelige(ei)); });
    Promise.all([k.ei, k.ek]).then(([ei, ek]) => ekrKart(fyllDel(boks, 'kart', eierkartKort(ei, ek, s))));
    // Eierkartet åpnes i en modal. Svaret er allerede hentet (api husker det), så det åpnes med en gang.
    k.ek.then(ek => {
      const b = fyllDel(boks, 'ek', EI.ek(ek))?.querySelector('[data-eierkart]');
      if (b) b.onclick = () => api('eierkart', { orgnr }).then(eierkartModal).catch(() => {});
    });
    k.ko.then(ko => fyllDel(boks, 'ko', EI.konsern(ko)));
    k.of.then(of => fyllDel(boks, 'of', EI.offentlig(of)));
    k.le.then(le => fyllDel(boks, 'lei', EI.lei(le)));
  },
  async aarsregnskap(orgnr, s, boks) {
    const el = fyllDel(boks, 'ar', arKort(orgnr, await FANE_KALL.aarsregnskap(orgnr).d));
    const b = el && $('[data-revisor]', el);
    if (b) b.onclick = () => revisorModal(s.navn, b.dataset.aar);
  },
  async roller(orgnr, s, boks) {
    fyllDel(boks, 'roller', rollerFane(await FANE_KALL.roller(orgnr).d));
  },
  async sanksjoner(orgnr, s, boks) {
    fyllDel(boks, 'sank', sankFane(await FANE_KALL.sanksjoner(orgnr).d));
  },
  stotte(orgnr, s, boks) {
    const k = FANE_KALL.stotte(orgnr);
    k.st.then(st => fyllDel(boks, 'st', STO.stotte(st)));
    k.fo.then(fo => fyllDel(boks, 'fo', STO.forskning(fo)));
    k.an.then(an => fyllDel(boks, 'an', STO.anbud(an)));
  },
  endringer(orgnr, s, boks) {
    const k = FANE_KALL.endringer(orgnr);
    k.e.then(e => fyllDel(boks, 'endr', EN.endr(orgnr, e)));
    k.re.then(re => fyllDel(boks, 'roll', EN.roll(orgnr, re)));
  },
  // De lagrede rapportene øverst, og kundekontrollen under. Har selskapet spisesteder, hentes alle med smilefjes
  // (kundekontrollen har bare de med brudd).
  async kundekontroll(orgnr, s, boks) {
    rapApi(`?orgnr=${orgnr}`).catch(() => null).then(r => fyllDel(boks, 'rap', rapportBoks(orgnr, r?.rapporter || [])));
    const d = await FANE_KALL.kundekontroll(orgnr).d;
    if (d.feil) { fyllDel(boks, 'kk', feilKort(d.feil)); return; }
    const sm = d.tilsyn_mattilsynet ? await api('smilefjes', { orgnr }).catch(() => null) : null;
    fyllDel(boks, 'kk', kkVisning(d, orgnr, sm));
  },
  // Delene fylles inn etter hvert som svarene kommer (FANE.oversikt tegner skjelettet). Ansattegrafen og grafen over
  // tallene år for år tegnes med bredden kortet faktisk fikk, og på nytt når bredden endres.
  async oversikt(orgnr, s, boks) {
    // Tegner på nytt bare når bredden faktisk endres. Observatøren stopper når elementet er borte.
    const folgBredde = (el, tegn) => {
      let bredde = 0;
      const sjekk = () => { if (el.clientWidth && el.clientWidth !== bredde) { bredde = el.clientWidth; tegn(bredde); } };
      sjekk();
      const ro = new ResizeObserver(() => (el.isConnected ? sjekk() : ro.disconnect()));
      ro.observe(el);
    };
    // Tallene år for år
    const startGraf = () => {
    const gk = $('[data-gk-kort]', boks), data = GRAF.get(orgnr);
    if (gk && data?.aar.length > 1) {
      const { aar, v } = data, meny = $('.gk-meny', gk), plot = $('[data-gk-graf]', gk);
      let k = 0, si = aar.length - 1;
      // Ved siden av menyen fyller grafen hele høyden. På mobil ligger menyen over, og grafen har fast høyde.
      const graf = () => {
        if (!plot.clientWidth) return;
        const ved = getComputedStyle(meny).flexDirection === 'column';
        plot.innerHTML = grafSVG(aar, k, si, plot.clientWidth, v, ved ? Math.max(210, meny.offsetHeight - 86) : 0);
      };
      const alt = () => { meny.innerHTML = grafMeny(aar, k, si, v); $('[data-gk-navn]', gk).textContent = GRAF_TALL[k][0]; graf(); };
      gk.addEventListener('click', e => {
        const b = e.target.closest('[data-gk]'); if (b) { k = +b.dataset.gk; alt(); return; }
        const h = e.target.closest('[data-i]'); if (h) { si = +h.dataset.i; alt(); }
      });
      plot.addEventListener('keydown', e => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        si = Math.max(0, Math.min(aar.length - 1, si + (e.key === 'ArrowRight' ? 1 : -1)));
        alt();
      });
      alt();
      folgBredde(plot, graf);
    }
    };
    // Ansatte måned for måned
    const g = $('[data-ans]', boks), am = s.ansatte_per_maaned;
    if (g && am) folgBredde(g, ansatteMarkor(g, am));
    // Hver del fylles inn når svaret kommer, så lenge oversikten fortsatt vises. Tomme deler skjules (CSS: [data-ov]:empty).
    const k = oversiktKall(orgnr, erByraa(s));
    const fyll = (navn, html) => {
      const el = $(`[data-ov="${navn}"]`, boks);
      if (!el?.isConnected) return null;
      el.innerHTML = html || '';
      return el;
    };
    k.r.then(r => { const d = OV.regnskap(orgnr, r); fyll('nokkeltall', d.nokkeltall); if (fyll('utvikling', d.utvikling)) startGraf(); });
    // Dokumenter og kunngjøringer: årsregnskapene, fanene med roller og eiere, nettsiden og endringene det siste året.
    // Kallene er de samme som fanene Årsregnskap og noter og Endringer bruker, så de hentes ikke på nytt der.
    Promise.all([FANE_KALL.aarsregnskap(orgnr).d, api('endringer', endrArgs(orgnr)).catch(feilSvar), k.ei]).then(([ar, e, ei]) => {
      const el = fyll('dok', dokSeksjon(orgnr, s, ar, e, ei));
      if (el) koblDok(el);
    });
    k.ku.then(ku => { const el = fyll('kunder', OV.kunder(orgnr, ku)); if (el) sammStil(el); });
    k.gk.then(gk => fyll('godkj', OV.godkj(orgnr, gk)));
    k.sm.then(sm => fyll('smil', OV.smil(orgnr, sm)));
  },
  async regnskap(orgnr, s, boks) {
    const mal = $('#rs-type', boks);
    const vis = async (type, forst = false) => {
      // Skjelettet står fra start. Ved bytte mellom selskap og konsern blir tallene grå, og bryteren blir stående.
      if (!forst) mal.innerHTML = skRegnskap(regnskapsBryter(type));
      let d;
      try { d = await api('regnskap', { orgnr, type }); } catch (e) { if (mal.isConnected) mal.innerHTML = feilKort(e); return; }
      if (!mal.isConnected) return;
      // Eldste år til venstre og siste til høyre, som på nettsiden
      const aar = [...(d.aar || [])].sort((a, b) => (a.aar > b.aar ? 1 : -1));
      // Bryteren vises bare når selskapet også har konsernregnskap (eller det er det som vises), ellers gjør den ingenting
      const harKonsern = type === 'konsern' || (d.andre_typer || []).includes('konsern');
      if (!aar.length) {
        mal.innerHTML = kort('Regnskap', `<p class="tom">Regnskapsregisteret har ingen ${type === 'konsern' ? 'konsernregnskap' : 'regnskap'} her.</p>${type === 'konsern' ? '<div class="knapper"><button type="button" class="knapp liten" data-type="selskap">Vis selskapsregnskapet</button></div>' : ''}`);
        mal.querySelectorAll('[data-type]').forEach(b => (b.onclick = () => vis(b.dataset.type)));
        return;
      }
      const valg = !harKonsern ? '' : regnskapsBryter(type);
      const tabeller = REGNSKAP.map(([tittel, del, linjer]) => {
        const finnes = linjer.filter(([k]) => aar.some(a => a[del]?.[k] != null));
        if (!finnes.length) return '';
        return kort(tittel, `<div class="tabellboks"><table class="tall"><thead><tr><th scope="col"></th>${aar.map(a => `<th scope="col">${esc(a.aar)}</th>`).join('')}</tr></thead>
          <tbody>${finnes.map(([k, t, sum, prosent]) => `<tr${sum ? ' class="sum"' : ''}><th scope="row">${esc(t)}</th>${aar.map(a => `<td>${a[del]?.[k] == null ? '' : prosent ? pst(a[del][k]) : nf.format(a[del][k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      }).join('');
      mal.innerHTML = `<div class="kort-topp"><span class="mut liten">Beløp i hele ${esc(aar[0].valuta === 'NOK' || !aar[0].valuta ? 'kroner' : aar[0].valuta)}. ${aar.map(a => `${esc(a.aar)}: ${esc(a.revisjon || '')}`).join(', ')}.</span>${valg}</div>${tabeller}${kilde(d.kilde)}`;
      mal.querySelectorAll('[data-type]').forEach(b => (b.onclick = () => vis(b.dataset.type)));
      // På mobil er tabellene bredere enn skjermen: start helt til høyre, ved det siste året
      $$('.tabellboks', mal).forEach(t => { t.scrollLeft = t.scrollWidth; });
    };
    vis('selskap', true);
  },
  async kunder(orgnr, s, boks) {
    const mal = $('#ku', boks);
    let side = 0, sortering = 'storst_omsetning';
    // retning: blaknappen som ble trykket (-1 eller 1). Da blir blaknappene stående der de var på skjermen.
    const vis = async (forst = false, retning = 0) => {
      // Skjelettet står fra start. Ved sortering og blaing blir bare tabellen grå, med like mange rader som før.
      const fra = retning && $('.bla', mal)?.getBoundingClientRect().top;
      const tb = $('.ku-tabell', mal);
      if (!forst && tb) {
        tb.innerHTML = skTabell(KU_KOLONNER, Math.max(5, tb.querySelectorAll('tbody tr').length));
        mal.querySelectorAll('[data-side], #ku-sort').forEach(b => (b.disabled = true));
      } else if (!forst) mal.innerHTML = skKunder();
      let d;
      try { d = await api('regnskapsforer_kunder', { orgnr, sortering, antall: 25, side }); } catch (e) { if (mal.isConnected) mal.innerHTML = feilKort(e); return; }
      if (!mal.isConnected) return;
      const fordeling = (tittel, rader, felt) => (rader?.length ? `<div><h3>${tittel}</h3>${rader.slice(0, 6).map(r => stolpe(esc(r[felt]), nf.format(r.antall), (r.antall / d.antall_kunder) * 100)).join('')}</div>` : '');
      const sider = d.flere ? `<div class="bla">${side > 0 ? '<button type="button" class="knapp liten" data-side="-1">← Forrige</button>' : ''}<span class="mut liten">${esc(d.flere)}</span>${/Bruk side/.test(d.flere) ? '<button type="button" class="knapp liten" data-side="1">Neste →</button>' : ''}</div>` : '';
      mal.innerHTML = `${kort(d.byraa?.omsetning_per_kunde ? 'Kunder og omsetning per kunde' : `Kunder som ${d.byraa?.rolle || 'regnskapsfører'}`, `${perKundeTopp(d, orgnr)}
        ${d.konkurs_eller_avvikling ? `<p class="mut">${nf.format(d.konkurs_eller_avvikling)} av kundene er konkurs eller under avvikling.</p>` : ''}
        <div class="rutenett tre">${fordeling('Selskapsform', d.fordeling?.organisasjonsform, 'form')}${fordeling('Bransje', d.fordeling?.bransje, 'bransje')}${fordeling('Kommune', d.fordeling?.kommune, 'kommune')}</div>`, { merknad: d.merknad, kilde: d.kilde })}
        <section class="kort"><div class="kort-topp"><h2>Kundelisten</h2><span class="ku-valg"><button type="button" class="knapp liten" id="ku-folg" data-pro="byraa">${PLUSS}Følg alle kundene</button><label class="velg ku-sort"><span class="ku-sort-t">Sorter</span> <select id="ku-sort">
          <option value="storst_omsetning">Størst omsetning</option><option value="flest_ansatte">Flest ansatte</option><option value="nyeste">Sist registrert</option><option value="navn">Navn</option></select></label></span></div>
          ${lastNed(`kunder ${s?.navn || orgnr}`, ['orgnr', 'navn', 'form', 'kommune', 'bransje', 'ansatte', 'omsetning', 'omsetning_aar', 'status', 'registrert'],
            // Sortert etter omsetning er bare kundene med regnskap med, så nedlastingen tar da alle etter antall ansatte
            (sort => vis => alleSider(async n => { const x = await api('regnskapsforer_kunder', { orgnr, sortering: sort, antall: 50, side: n }); return { rader: x.kunder || [], flere: /Bruk side/.test(x.flere || '') }; }, vis))(sortering === 'storst_omsetning' ? 'flest_ansatte' : sortering))}
          <div class="ku-tabell">${tabell(d.kunder, KU_KOLONNER)}</div>${sider}${d.sortering ? `<p class="kilde">${esc(d.sortering)}</p>` : ''}</section>`;
      sammStil(mal);
      byraaKnapp(orgnr);
      $('#ku-sort').value = sortering;
      $('#ku-sort').onchange = e => { sortering = e.target.value; side = 0; vis(); };
      mal.querySelectorAll('[data-side]').forEach(b => (b.onclick = () => { side = Math.max(0, side + +b.dataset.side); vis(false, b.dataset.side); }));
      const ny = retning && $('.bla', mal);
      if (ny && fra != null) {
        scrollBy(0, ny.getBoundingClientRect().top - fra);
        (ny.querySelector(`[data-side="${retning}"]`) || ny.querySelector('[data-side]'))?.focus({ preventScroll: true });
      }
    };
    vis(true);
  },
};

// ---------- Verktøysidene ----------
const BRANSJER = {
  A: 'Jordbruk, skogbruk og fiske', B: 'Bergverk og utvinning', C: 'Industri', D: 'Kraftforsyning', E: 'Vann, avløp og renovasjon',
  F: 'Bygg og anlegg', G: 'Varehandel', H: 'Transport og lagring', I: 'Overnatting og servering', J: 'Informasjon og kommunikasjon',
  K: 'Finans og forsikring', L: 'Eiendom', M: 'Faglig og teknisk tjenesteyting', N: 'Forretningsmessig tjenesteyting',
  O: 'Offentlig administrasjon', P: 'Undervisning', Q: 'Helse og sosial', R: 'Kultur og fritid', S: 'Annen tjenesteyting',
};
const FYLKER = ['Oslo', 'Akershus', 'Østfold', 'Buskerud', 'Vestfold', 'Telemark', 'Agder', 'Rogaland', 'Vestland', 'Møre og Romsdal', 'Trøndelag', 'Nordland', 'Troms', 'Finnmark', 'Innlandet'];
const FORMER = [['AS', 'Aksjeselskap'], ['ASA', 'Allmennaksjeselskap'], ['ENK', 'Enkeltpersonforetak'], ['NUF', 'Utenlandsk foretak'], ['ANS', 'Ansvarlig selskap'],
  ['DA', 'Delt ansvar'], ['SA', 'Samvirkeforetak'], ['STI', 'Stiftelse'], ['FLI', 'Forening, lag eller innretning'], ['BRL', 'Borettslag'], ['ESEK', 'Eierseksjonssameie']];
// Vanlige bransjer som hurtigvalg på siden for bransjetall. Tosifrede koder, som SSB har etter begge næringsstandardene.
const SSB_VALG = [['69', 'Regnskap og juss'], ['62', 'IT-tjenester'], ['41', 'Oppføring av bygg'], ['43', 'Håndverkere'], ['47', 'Detaljhandel'], ['56', 'Servering'], ['68', 'Eiendom'], ['86', 'Helsetjenester']];
const valg = (navn, liste, tom = 'Alle') => `<select name="${navn}">${tom === null ? '' : `<option value="">${esc(tom)}</option>`}${liste.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('')}</select>`;
const felt = (etikett_, innhold) => `<label class="sfelt"><span>${esc(etikett_)}</span>${innhold}</label>`;
// Fødselsår: et vanlig tekstfelt med tall-tastatur, uten pilene i tallfelt
const aarfelt = (navn, ph = '') => `<input type="text" name="${navn}" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" placeholder="${esc(ph)}">`;
// Faste valg for beløp, ansatte og år, de samme som i segmenteringen på kløver.com
const KR_VALG = [[1e5, '100 000 kr'], [5e5, '500 000 kr'], [1e6, '1 mill.'], [5e6, '5 mill.'], [1e7, '10 mill.'], [5e7, '50 mill.'], [1e8, '100 mill.'], [5e8, '500 mill.'], [1e9, '1 mrd.'], [1e10, '10 mrd.']];
const RES_VALG = [[-1e8, 'Minus 100 mill.'], [-1e7, 'Minus 10 mill.'], [-1e6, 'Minus 1 mill.'], [0, '0 kr'], [1e6, '1 mill.'], [1e7, '10 mill.'], [1e8, '100 mill.'], [1e9, '1 mrd.']];
const ANS_VALG = [0, 1, 5, 10, 20, 50, 100, 250, 500, 1000].map(n => [n, nf.format(n)]);
const AAR_VALG = [...Array.from({ length: new Date().getFullYear() - 1999 }, (_, i) => String(new Date().getFullYear() - i)), '1990', '1980', '1970', '1960', '1950', '1900'].map(y => [y, y]);
const fraTil = (etikett_, navn, liste) => felt(`${etikett_} fra`, valg(`min_${navn}`, liste, 'Ingen grense')) + felt(`${etikett_} til`, valg(`maks_${navn}`, liste, 'Ingen grense'));
const tekstfelt = (navn, ph = '', krav = false) => `<input type="text" name="${navn}" placeholder="${esc(ph)}"${krav ? ' required' : ''}>`;
const datofelt = navn => `<input type="date" name="${navn}">`;
const sidehode = (tittel, ingress) => `<div class="stabel liten-gap"><h1>${esc(tittel)}</h1>${ingress ? `<p class="mut">${esc(ingress)}</p>` : ''}</div>`;
function lesSkjema(f) {
  const o = {};
  for (const el of f.elements) {
    if (!el.name) continue;
    if (el.type === 'checkbox') { if (el.checked) o[el.name] = true; } else if (el.value.trim() !== '') o[el.name] = el.value.trim();
  }
  return o;
}
function fyllSkjema(f, o) {
  for (const el of f.elements) {
    if (!el.name) continue;
    if (el.type === 'checkbox') el.checked = !!o[el.name]; else el.value = o[el.name] ?? '';
  }
}
const listeAv = v => String(v || '').split(',').map(x => x.trim()).filter(Boolean);
// Knapper for å bla mellom sidene i et resultat
const blaKnapper = (side, sider) => (sider > 1 ? `<div class="bla">${side > 0 ? '<button type="button" class="knapp liten" data-bla="-1">← Forrige</button>' : ''}<span class="mut liten">Side ${side + 1} av ${nf.format(sider)}</span>${side + 1 < sider ? '<button type="button" class="knapp liten" data-bla="1">Neste →</button>' : ''}</div>` : '');

// ---------- Kundekontrollen og kundekontrollrapportene (Pro) ----------
// Kundekontrollen vises likt i fanen på selskapet, på siden Kundekontroll og i en lagret rapport
// PEP-sjekken i kundekontrollen (pep.js i MCP-en). Bare med Pro. Basis får en knapp som åpner Pro-vinduet.
const pepStatus = t => (/^Ikke lenger/.test(t.status || '') ? `Ikke lenger i stillingen, sist registrert ${dato((t.status.match(/\d{4}-\d{2}-\d{2}/) || [])[0])}` : t.status || '') + (t.merknad ? `. ${t.merknad}` : '');
// navn = true: ett navn fra siden Sanksjonssjekk, ikke et selskap
function pepKort(v, navn = false) {
  if (v?.med_i_pro) return kort('PEP-sjekk', `<p>Sjekk ${navn ? 'navnet' : 'ledelsen, styret og eierne'} mot norske PEP-stillinger etter forskriften som gjelder fra 1. januar 2027.</p>
    <div class="knapper"><button type="button" class="knapp liten" data-pro="pep">Sjekk PEP <span class="merke">Pro</span></button></div>`);
  if (!v?.resultat) return kort('PEP-sjekk', `<p class="tom">${esc(v?.merknad || 'PEP-sjekken er ikke tilgjengelig akkurat nå.')}</p>`);
  const rader = (v.treff || []).map(t => ({ ...t, pep_stilling: [t.pep_stilling, t.organisasjon && !t.pep_stilling.includes(t.organisasjon) ? t.organisasjon : null, t.parti].filter(Boolean).join(', '), status: pepStatus(t) }));
  const apne = t => (/^https:\/\//.test(t.lenke || '') ? `<a class="endr-kilde" href="${esc(t.lenke)}" target="_blank" rel="noopener" title="Åpne hos ${esc(t.kilde)}">Åpne${IKON.nettside}<span class="sr"> hos ${esc(t.kilde)}</span></a>` : '');
  return kort('PEP-sjekk', `<p class="stort">${esc(v.resultat)}</p>
    <p class="mut liten">${navn ? 'Navnet er sjekket mot norske PEP-stillinger.' : `${nf.format(v.antall_navn_sjekket || 0)} personer sjekket: alle med roller og endelige eiere over 5 %.`}${v.listen?.oppdatert ? ` Listen er oppdatert ${esc(dato(v.listen.oppdatert))} og har ${nf.format(v.listen.antall_personer || 0)} personer.` : ''}</p>
    ${rader.length ? tabell(rader, ['sjekket_navn', 'rolle', 'styrke', 'pep_stilling', 'fodselsaar', 'status'], apne) : ''}${v.flere_treff ? `<p class="mut liten">${esc(v.flere_treff)}</p>` : ''}
    <details class="fjes-mer"><summary>Hva listen dekker</summary><p class="mut liten">${esc(v.dekker || '')}</p>
      ${v.dekker_ikke?.length ? `<p class="mut liten">Ikke med:</p><ul class="mut liten">${v.dekker_ikke.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</details>`,
  { forbehold: v.forbehold, kilde: v.kilde });
}

// sm: alle spisestedene med smilefjes (funksjonen smilefjes), når den er hentet. Lagrede rapporter har den ikke.
function kkVisning(d, orgnr, sm = null) {
  const { forbehold, orgnr: _, kilde: k, lenke, ...resten } = d;
  // Smilefjes fra Mattilsynet: alle spisestedene med smilefjes, som på oversikten, og bruddene under dem. Uten hele
  // listen (lagrede rapporter): oppsummeringen og spisestedene med brudd ved siste tilsyn.
  const mattilsynet = t => {
    const f = t.siste_tilsyn || {}, b = t.spisesteder_med_brudd || [], n = t.antall_spisesteder, brudd = (f.strekmunn || 0) + (f.sur_munn || 0);
    const alle = sm?.spisesteder || [];
    // Brudd først, så de nyeste tilsynene
    const rang = x => (x.smilefjes === 'Sur munn' ? 0 : x.smilefjes === 'Strekmunn' ? 1 : 2);
    const sortert = [...alle].sort((x, y) => rang(x) - rang(y) || String(y.siste_tilsyn || '').localeCompare(String(x.siste_tilsyn || '')));
    return kort('Smilefjes fra Mattilsynet', `<p class="mut liten">${nf.format(n)} ${n === 1 ? 'spisested' : 'spisesteder'} med tilsyn. Siste tilsyn: ${nf.format(f.smil || 0)} smil, ${nf.format(f.strekmunn || 0)} strekmunn og ${nf.format(f.sur_munn || 0)} sur munn.</p>
      ${sortert.length ? `<div class="rader">${sortert.slice(0, 5).map(x => smilRad(x, true)).join('')}</div>
        ${sortert.length > 5 ? `<details class="fjes-mer"><summary>Vis alle ${nf.format(sortert.length)}</summary><div class="rader">${sortert.slice(5).map(x => smilRad(x, true)).join('')}</div></details>` : ''}`
      : b.length ? `<div class="rader">${b.map(x => smilRad(x, true)).join('')}</div>${brudd > b.length ? `<p class="mut liten">Viser ${nf.format(b.length)} av ${nf.format(brudd)} spisesteder med brudd.</p>` : ''}`
        : `<p>${n === 1 ? 'Spisestedet' : `Alle ${nf.format(n)} spisestedene`} fikk smil ved siste tilsyn.</p>`}
      ${sortert.length ? '' : `<a class="mer" href="#/selskap/${esc(orgnr)}">Se alle spisestedene på oversikten →</a>`}`,
    { merknad: 'Smilefjeset gjelder det siste tilsynet ved hvert spisested. Strekmunn betyr brudd på regelverket og sur munn alvorlige brudd.' });
  };
  // Eierne som rader, ikke tabeller, så de leses på mobil: navnet, hva slags eier og eierkjeden under, og andelen til høyre
  const eierRad = x => {
    const navn = x.orgnr ? lenkeSelskap(x.orgnr, x.navn) : x.person_id ? lenkePerson(x.person_id, x.navn) : esc(x.navn || '');
    const om = [x.merknad ? endeligType(x) : x.type, x.orgnr ? orgnrTekst(x.orgnr) : null, x.fodselsaar ? `f. ${x.fodselsaar}` : null, x.land && x.land !== 'Norge' ? x.land : null].filter(Boolean).map(esc).join(' · ');
    const via = x.eier_gjennom?.length ? `<span class="s">Gjennom ${x.eier_gjennom.map(esc).join(' → ')}</span>` : x.veier?.length ? `<span class="s">${x.veier[0].via?.length ? 'Gjennom ' : ''}${esc(eierGjennom(x))}</span>` : '';
    return `<div class="rad"><span class="av${x.orgnr || x.type === 'Andre aksjonærer' ? '' : ' pe'}">${esc(initialer(x.navn) || '–')}</span><span class="t"><b>${navn}</b>${om ? `<span class="s">${om}</span>` : ''}${via}</span><b class="kk-andel">${pst(x.andel_prosent)}</b></div>`;
  };
  const eiere = v => {
    if (!v) return '';
    const del = (tittel, l) => (l?.length ? `<h3>${tittel}</h3><div class="rader">${l.map(eierRad).join('')}</div>` : '');
    const innhold = del('Aksjonærer med minst 5 %', v.aksjonaerer_over_5_prosent) + del('Endelige eiere med over 25 %', v.endelige_eiere_over_25_prosent) + del('Endelige eiere med 5–25 %', v.endelige_eiere_5_til_25_prosent);
    if (!innhold) return kort('Eiere', `<p class="tom">${esc(v.merknad || 'Ingen aksjonærer med minst 5 %.')}</p>`);
    return kort('Eiere', `${v.aar ? `<p class="mut liten">Fra aksjonærregisteret for ${esc(v.aar)}.</p>` : ''}${innhold}`,
      { merknad: v.endelige_eiere_over_25_prosent?.length || v.endelige_eiere_5_til_25_prosent?.length ? 'Endelige eiere er beregnet ved å følge eierkjeden oppover gjennom selskaper og gange andelene. Det er ikke Registeret over reelle rettighetshavere.' : '' });
  };
  const konsern = v => {
    const m = v?.morselskap_paa_toppen;
    if (!m) return kort('Konsern', '<p class="tom">Ikke del av et konsern.</p>');
    const hvor = v.plassering ? `Selskapet ${v.plassering.charAt(0).toLowerCase()}${v.plassering.slice(1)}.` : '';
    const antall = v.antall_selskaper_i_konsernet ? ` Konsernet har ${nf.format(v.antall_selskaper_i_konsernet)} ${v.antall_selskaper_i_konsernet === 1 ? 'datterselskap' : 'datterselskaper'}.` : '';
    return kort('Konsern', `<div class="rader"><div class="rad"><span class="av">${esc(initialer(m.navn))}</span><span class="t"><b>${lenkeSelskap(m.orgnr, m.navn)}</b><span class="s">Morselskapet på toppen · ${esc(orgnrTekst(m.orgnr))}</span></span></div></div>
      ${hvor || antall ? `<p class="mut liten">${esc(hvor + antall)}</p>` : ''}`);
  };
  const deler = Object.entries(resten).map(([nokkel, v]) => nokkel === 'pep_sjekk' ? pepKort(v) : nokkel === 'tilsyn_mattilsynet' ? (v ? mattilsynet(v) : '') : nokkel === 'eiere' ? eiere(v) : nokkel === 'konsern' ? konsern(v) : (v && typeof v === 'object' ? kort(etikett(nokkel), Array.isArray(v) ? (v.some(x => x && typeof x === 'object') ? tabell(v) : v.map(x => `<p class="merk">${esc(x)}</p>`).join('')) : liste(v)) : kort(etikett(nokkel), `<p>${verdi(nokkel, v)}</p>`))).join('');
  return `<div class="stabel">${forbehold ? `<p class="varsel">${esc(forbehold)}</p>` : ''}${deler}${kilde(k)}</div>`;
}

// Lagrede kundekontrollrapporter (/api/rapporter, mcp/src/rapporter.js). En rapport er kundekontrollen slik den var da den ble
// lagret, med vurderingen og risikonivået kunden valgte, og slettes automatisk 5 år etter. Serveren henter kundekontrollen
// selv når rapporten lagres. Alle kan se og slette sine egne rapporter, men bare Pro kan lagre nye (knappen har data-pro).
const RAPPORT_AAR = 5;
const RISIKO = { lav: ['Lav risiko', 'aktiv'], middels: ['Middels risiko', 'middels'], hoy: ['Høy risiko', 'stopp'] };
const risikoMerke = r => `<span class="chips"><span${RISIKO[r] ? ` class="${RISIKO[r][1]}"` : ''}>${esc(RISIKO[r]?.[0] || 'Ikke vurdert')}</span></span>`;
const tidLang = v => (v ? new Date(v).toLocaleString('nb-NO', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
async function rapApi(sti = '', body) {
  const r = await fetch(`/api/rapporter${sti}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  if (r.status === 401) { visInnlogging(); throw new Error('Du er logget ut.'); }
  if (r.status === 402) { visKjop(await hentMeg()); throw new Error('Abonnementet er ikke aktivt.'); }
  const d = await r.json().catch(() => ({ feil: 'Uventet svar fra Kløver.' }));
  if (!r.ok) throw Object.assign(new Error(d.feil || 'Noe gikk galt.'), { pro: !!d.pro });
  return d;
}
const rapRad = x => `<a class="rad" href="#/rapporter/${esc(x.id)}"><span class="av">${esc(initialer(x.navn))}</span>
  <span class="t"><b>${esc(x.navn)}</b><span class="s">${[orgnrTekst(x.orgnr), `Lagret ${tidLang(x.lagret)}`, x.lagret_av].filter(Boolean).map(esc).join(' · ')}</span></span>${risikoMerke(x.risiko)}</a>`;
// Øverst i kundekontrollen: knappen som lagrer den som rapport, og rapportene som er lagret om selskapet
const rapportBoks = (orgnr, l) => `<section class="kort"><div class="kort-topp"><div class="stabel liten-gap"><h2>${!l ? sk('sk-navn') : l.length ? 'Lagrede rapporter' : 'Lagre som rapport'}</h2>
    <p class="mut liten">Lagre kundekontrollen med vurderingen og risikonivået ditt. Rapporten tas vare på i ${RAPPORT_AAR} år.</p></div>
    <div class="knapper rapport-knapp">${harPro() ? '' : '<span class="merke">Pro</span>'}<button type="button" class="knapp liten svart" data-lagre-rapport="${esc(orgnr)}" data-pro="kundekontroll">Lagre som rapport</button></div></div>
  ${l?.length ? `<div class="rader">${l.map(rapRad).join('')}</div>` : ''}</section>`;

// Vinduet der kunden velger risikonivå og skriver vurderingen før rapporten lagres. Etterpå vises rapporten.
function lagreRapport(orgnr, navn) {
  const til = new Date();
  til.setFullYear(til.getFullYear() + RAPPORT_AAR);
  const d = document.createElement('dialog');
  d.className = 'modal';
  d.setAttribute('aria-labelledby', 'modal-tittel');
  d.innerHTML = `<form class="modal-inn">
    <button type="button" class="ikonknapp modal-x" data-lukk aria-label="Lukk">${IKON.lukk}</button>
    <h2 id="modal-tittel">Lagre kundekontrollen</h2>
    <p class="mut">Rapporten tar vare på kundekontrollen av ${esc(navn)} slik den er nå, med vurderingen din. Den lagres til ${esc(datoLang(til))}, og slettes automatisk etterpå. Kløver lagrer den for deg etter <a class="lenke" href="${NETTSIDE}/#/databehandleravtale" target="_blank" rel="noopener">databehandleravtalen</a>.</p>
    <div class="sfelt"><span id="risiko-t">Risikonivå</span><div class="bryter" role="group" aria-labelledby="risiko-t">
      <button type="button" data-risiko="" aria-pressed="true">Ikke vurdert</button>${Object.entries(RISIKO).map(([k, [t]]) => `<button type="button" data-risiko="${k}" aria-pressed="false">${esc(t.replace(' risiko', ''))}</button>`).join('')}</div></div>
    <label class="sfelt"><span>Vurderingen din</span><textarea name="vurdering" rows="6" maxlength="4000" placeholder="Hva du har sjekket, hvorfor du valgte risikonivået, og hva som må følges opp"></textarea></label>
    <p class="pro-feil" role="alert"></p>
    <div class="modal-knapper"><button type="button" class="knapp" data-lukk>Avbryt</button><button type="submit" class="knapp svart">Lagre rapporten</button></div>
  </form>`;
  document.body.append(d);
  const f = $('form', d);
  let risiko = '';
  d.addEventListener('click', e => {
    // Et trykk utenfor vinduet lukker det bare når ingenting er skrevet
    if (e.target.closest('[data-lukk]') || (e.target === d && !f.elements.vurdering.value.trim())) { d.close(); return; }
    const r = e.target.closest('[data-risiko]');
    if (r) { risiko = r.dataset.risiko; $$('[data-risiko]', d).forEach(x => x.setAttribute('aria-pressed', String(x === r))); }
  });
  f.onsubmit = async e => {
    e.preventDefault();
    const knapp = $('[type=submit]', f), feil = $('.pro-feil', d);
    knapp.disabled = true; knapp.textContent = 'Lagrer …'; feil.textContent = '';
    try {
      const svar = await rapApi('', { orgnr, risiko: risiko || null, vurdering: f.elements.vurdering.value });
      d.close();
      location.hash = `#/rapporter/${svar.rapport.id}`;
    } catch (x) {
      knapp.disabled = false; knapp.textContent = 'Lagre rapporten'; feil.textContent = x.message;
      if (x.pro) { minPakke = 'basis'; d.close(); proModal('kundekontroll'); }
    }
  };
  d.addEventListener('close', () => d.remove());
  d.showModal();
}
// Basis-kunder får Pro-vinduet i stedet (data-pro fanges før dette)
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-lagre-rapport]');
  if (!b) return;
  const orgnr = b.dataset.lagreRapport;
  lagreRapport(orgnr, (await api('selskap', { orgnr }).catch(() => null))?.navn || orgnrTekst(orgnr));
});

// Én lagret rapport: vurderingen, når, av hvem og hvorfra den ble lagret, kontrollsummen og kundekontrollen slik den var da.
// Rapporter lagret før 8. desember 2026 har ikke lagret_fra (alle de ble lagret i dashboardet).
const LAGRET_FRA = { dashboard: 'Kløver Dashboard', claude: 'Claude (Kløver MCP for Claude)' };
async function visRapport(mitt, id) {
  document.title = 'Kundekontrollrapport – Kløver Dashboard';
  const vis = $('#vis');
  vis.innerHTML = laster('Henter rapporten …');
  let r;
  try { r = await rapApi(`/${encodeURIComponent(id)}`); } catch (x) {
    if (gjeldende(mitt)) vis.innerHTML = `<div class="stabel">${feilKort(x)}<a class="mer" href="#/rapporter">← Alle rapportene</a></div>`;
    return;
  }
  if (!gjeldende(mitt)) return;
  document.title = `Kundekontroll av ${r.navn} – Kløver Dashboard`;
  if ($('#smule-sist')) $('#smule-sist').textContent = r.navn || 'Rapport';
  vis.innerHTML = `<div class="stabel rapport">
    <div class="kort-topp ikke-utskrift"><a class="mer" href="#/rapporter">← Alle rapportene</a>
      <div class="knapper"><button type="button" class="knapp liten" data-skriv-ut>Skriv ut eller lagre som PDF</button><button type="button" class="knapp liten" data-slett-rapport>Slett</button></div></div>
    <div class="stabel liten-gap"><p class="mut liten">Kundekontrollrapport fra Kløver</p><h1>${esc(r.navn)} <span class="mut">${esc(orgnrTekst(r.orgnr))}</span></h1></div>
    ${kort('Vurdering', `${risikoMerke(r.risiko)}${r.vurdering ? `<p class="rapport-vurdering">${esc(r.vurdering)}</p>` : '<p class="mut">Ingen vurdering skrevet.</p>'}`)}
    ${kort('Om rapporten', `<dl class="felt">
      <div><dt>Lagret</dt><dd>${esc(tidLang(r.lagret))}</dd></div><div><dt>Lagret av</dt><dd>${esc(r.lagret_av || 'Ukjent')}</dd></div>
      ${LAGRET_FRA[r.lagret_fra] ? `<div><dt>Lagret fra</dt><dd>${LAGRET_FRA[r.lagret_fra]}</dd></div>` : ''}
      <div><dt>Slettes automatisk</dt><dd>${esc(datoLang(r.slettes))}</dd></div>
      <div class="hel"><dt>Kontrollsum (SHA-256)</dt><dd><code class="rapport-sum">${esc(r.sjekksum)}</code>
        ${r.sjekksum_stemmer ? 'Innholdet er det samme som da rapporten ble lagret.' : '<b>Kontrollsummen stemmer ikke med innholdet.</b>'}</dd></div></dl>`)}
    <p class="mut">Opplysningene fra registrene under er slik de var da rapporten ble lagret.${minPakke ? ` <a class="ikke-utskrift" href="#/kundekontroll/${esc(r.orgnr)}">Gjør en ny kundekontroll</a>` : ''}</p>
    ${kkVisning(r.kundekontroll || {}, r.orgnr)}
  </div>`;
  $('[data-skriv-ut]', vis).onclick = () => print();
  $('[data-slett-rapport]', vis).onclick = async e => {
    const knapp = e.currentTarget;
    if (!(await bekreft({ tittel: 'Slette rapporten?', tekst: `Rapporten om ${r.navn} fra ${tidLang(r.lagret)} slettes for godt, og kan ikke hentes tilbake.`, ja: 'Slett rapporten', fare: true }))) return;
    knapp.disabled = true;
    try { await rapApi('', { slett: r.id }); location.hash = '#/rapporter'; } catch (x) { knapp.disabled = false; visMelding(x.message); }
  };
}

// Innlogget uten aktivt abonnement (sagt opp eller utløpt): kjøpssiden, men kundekontrollrapportene kan fortsatt leses,
// skrives ut og slettes under #/rapporter, siden de lagres i 5 år. Da vises en enkel ramme uten menyen, og bare rapportsidene.
function utenAbonnement(meg, melding) {
  const vis = () => {
    if (!/^#\/rapporter(\/|$)/.test(location.hash)) { visKjop(meg, melding); melding = null; return; }
    if (!$('#vis')) {
      app.innerHTML = `<div class="arkiv">
        <header class="arkiv-topp ikke-utskrift"><a class="logo" href="#/rapporter">${LOGO}Kløver <span class="merke">Dashboard</span></a>
          <div class="knapper"><a class="knapp liten svart" href="#/abonnement">Velg abonnement</a><button type="button" class="knapp liten" id="arkiv-ut">Logg ut</button></div></header>
        <p class="varsel ikke-utskrift">Abonnementet ditt er ikke aktivt. Du kan fortsatt lese, skrive ut og slette kundekontrollrapportene dine. De tas vare på i ${RAPPORT_AAR} år fra de ble lagret.</p>
        <main class="innhold">
      <header class="topp" id="topp"><nav class="smuler" id="smuler" aria-label="Brødsmuler"></nav><div class="topp-r" id="topp-r"></div></header>
      <div id="vis"></div>
    </main></div>`;
      $('#arkiv-ut').addEventListener('click', loggUt);
    }
    window.scrollTo(0, 0);
    VERKTOY.rapporter(++ruteNr, location.hash.replace(/^#\/?/, '').split('/')[1]);
  };
  window.addEventListener('hashchange', vis);
  vis();
}

// Lagrede segmenter (/api/segmenter i mcp/src/dashboard.js)
async function segApi(body) {
  const r = await fetch('/api/segmenter', body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  if (r.status === 401) { visInnlogging(); throw new Error('Du er logget ut.'); }
  const d = await r.json().catch(() => ({ feil: 'Uventet svar fra Kløver.' }));
  if (!r.ok) throw new Error(d.feil || 'Noe gikk galt.');
  return d.segmenter || [];
}
// Filtrene i et lagret segment som én linje, for eksempel «Bygg og anlegg · Bergen · AS · 10–50 ansatte»
function segTekst(o = {}) {
  const tall = (liste, v) => (liste.find(([x]) => String(x) === String(v)) || [null, nf.format(+v)])[1];
  const fraTil = (navn, liste, foran, etter = '') => {
    const fra = o[`min_${navn}`], til = o[`maks_${navn}`];
    if (fra == null && til == null) return null;
    if (fra != null && til != null) return `${foran}${tall(liste, fra)}–${tall(liste, til)}${etter}`;
    return `${foran}${fra != null ? 'fra' : 'til'} ${tall(liste, fra ?? til)}${etter}`;
  };
  const har = [['har_telefon', 'telefon'], ['har_epost', 'e-post'], ['har_nettside', 'nettside'], ['har_postadresse', 'postadresse'], ['bare_med_regnskap', 'regnskap']].filter(([k]) => o[k]).map(([, t]) => t);
  const deler = [
    o.bransje ? BRANSJER[o.bransje] || o.bransje : null,
    o.naeringskode ? `næringskode ${o.naeringskode}` : null,
    o.kommune || o.fylke || null,
    o.form || null,
    o.min_ansatte != null && o.maks_ansatte == null ? `minst ${o.min_ansatte} ansatte` : o.maks_ansatte != null && o.min_ansatte == null ? `høyst ${o.maks_ansatte} ansatte` : fraTil('ansatte', ANS_VALG, '', ' ansatte'),
    fraTil('omsetning', KR_VALG, 'omsetning '),
    fraTil('driftsresultat', RES_VALG, 'driftsresultat '),
    o.stiftet_fra && o.stiftet_til ? `stiftet ${o.stiftet_fra}–${o.stiftet_til}` : o.stiftet_fra ? `stiftet fra ${o.stiftet_fra}` : o.stiftet_til ? `stiftet til ${o.stiftet_til}` : null,
    har.length ? `med ${har.length > 1 ? `${har.slice(0, -1).join(', ')} og ${har.at(-1)}` : har[0]}` : null,
    o.status === 'konkurs_eller_avvikling' ? 'konkurs eller avvikling' : o.status === 'alle' ? 'alle statuser' : null,
  ].filter(Boolean);
  const t = deler.length ? deler.join(' · ') : 'Alle aktive virksomheter';
  return t.charAt(0).toUpperCase() + t.slice(1);
}
// «Følg alle i overvåkingen» på treffene i et segment: henter segmentet 50 om gangen (det meste segmentering gir per side),
// hopper over selskapene som allerede følges, og legger til 200 om gangen (det meste overvaking tar per kall), til listen er
// full. Basis har plass til 200 selskaper, Pro til 2 000. status(tekst) viser hvor langt det har kommet.
async function folgSegment(args, totalt, status) {
  const ov = await api('overvaking', { handling: 'vis' }, { husk: false });
  const ledig = Math.max((ov.plass_til || 0) - (ov.antall || 0), 0);
  if (!ledig) {
    if (!harPro()) { proModal('overvaking'); return; }
    throw new Error(`Overvåkingslisten er full (${nf.format(ov.plass_til || 0)} selskaper). Fjern noen før du legger til flere.`);
  }
  // Segmenteringen sier «over 10 000» i stedet for et tall når treffene er mange (totalt er da null)
  const over = totalt == null, n = over ? ledig : Math.min(totalt, ledig), sider = Math.ceil(n / 50);
  const plass = `Overvåkingslisten har plass til ${nf.format(ov.plass_til || 0)} selskaper${ov.antall ? `, og du følger ${nf.format(ov.antall)} nå` : ''}.`;
  const tekst = over || totalt > ledig
    ? `Segmentet har ${over ? 'over 10 000' : nf.format(totalt)} treff. ${plass} Derfor legges bare de første ${nf.format(ledig)} til, i samme rekkefølge som listen. Selskaper du allerede følger, hoppes over.${harPro() ? '' : ' Med Pro kan du følge opptil 2 000 selskaper.'}`
    : `Alle ${nf.format(totalt)} selskapene i segmentet legges til. Selskaper du allerede følger, blir ikke lagt til på nytt. ${plass}`;
  const bruk = sider > 1 ? ` Å hente listen bruker ${nf.format(sider)} av søkene i hele registre du har per dag.` : '';
  const forMange = over || totalt > ledig;
  if (!(await bekreft({ tittel: forMange ? `Følge de første ${nf.format(n)} selskapene?` : `Følge ${nf.format(n)} selskaper?`, tekst: tekst + bruk, ja: forMange ? `Følg de første ${nf.format(n)}` : 'Følg selskapene' }))) return;
  const har = new Set((ov.selskaper || []).map(x => x.orgnr)), nye = [];
  for (let s = 0; nye.length < ledig; s++) {
    status(`Henter selskapene … ${nf.format(nye.length)} av ${nf.format(n)}`);
    const x = await api('segmentering', { ...args, antall: 50, side: s });
    for (const v of x.virksomheter || []) if (v.orgnr && !har.has(v.orgnr)) { har.add(v.orgnr); nye.push(v.orgnr); }
    if (s + 1 >= (x.sider || 0) || !(x.virksomheter || []).length) break;
  }
  const liste = nye.slice(0, ledig);
  for (let i = 0; i < liste.length; i += 200) {
    status(`Legger til … ${nf.format(i)} av ${nf.format(liste.length)}`);
    await api('overvaking', { handling: 'legg_til', orgnr: liste.slice(i, i + 200) }, { husk: false });
  }
  glem('overvaking');
  oppdaterTeller();
  status('');
  const etter = await api('overvaking', { handling: 'vis' }, { husk: false }).catch(() => null);
  visMelding(`${liste.length ? `La til ${nf.format(liste.length)} selskaper.` : 'Du følger allerede alle selskapene i segmentet.'}${etter ? ` Du følger nå ${nf.format(etter.antall)} av ${nf.format(etter.plass_til)} mulige.` : ''} Se dem under Overvåking.`, liste.length ? 'Selskapene følges' : 'Ingen nye selskaper');
}
// Skjemaet om til argumentene til segmentering (samme som i Claude)
function segArgs(o) {
  const a = {};
  if (o.bransje) a.bransje = [o.bransje];
  if (o.naeringskode) a.naeringskode = listeAv(o.naeringskode);
  if (o.fylke) a.fylke = [o.fylke];
  if (o.kommune) a.kommune = listeAv(o.kommune);
  if (o.form) a.form = [o.form];
  for (const k of ['min_ansatte', 'maks_ansatte', 'min_omsetning', 'maks_omsetning', 'min_driftsresultat', 'maks_driftsresultat']) if (o[k] != null && isFinite(+o[k])) a[k] = Math.trunc(+o[k]);
  for (const k of ['stiftet_fra', 'stiftet_til']) if (/^\d{4}$/.test(o[k] || '')) a[k] = o[k];
  for (const k of ['har_telefon', 'har_epost', 'har_nettside', 'har_postadresse', 'bare_med_regnskap']) if (o[k]) a[k] = true;
  if (o.status) a.status = o.status;
  if (o.sorter) a.sorter = o.sorter;
  return a;
}

// Personlige holdingselskaper: tallene fra regnskapet, slik de heter i svaret fra holdingselskaper, og overskriften per liste
const HOLD_KOL = [['egenkapital', 'Egenkapital', 'Mest egenkapital'], ['bankinnskudd_og_kontanter', 'Bankinnskudd og kontanter', 'Mest bankinnskudd og kontanter'],
  ['finansresultat', 'Finansresultat', 'Størst finansresultat'], ['aarsresultat', 'Årsresultat', 'Størst årsresultat'], ['sum_eiendeler', 'Sum eiendeler', 'Størst sum eiendeler']];
const VERKTOY = {
  async segmentering() {
    document.title = 'Segmentering – Kløver Dashboard';
    $('#vis').innerHTML = `<div class="stabel">${sidehode('Segmentering', 'Finn alle virksomheter som passer filtrene, blant alle hovedenhetene i Enhetsregisteret. Lagre filtrene du bruker ofte.')}
      <div class="rutenett seg">
        <form class="kort skjema" id="seg-f">
          <div class="skjema-rad">
            ${felt('Bransje', valg('bransje', Object.entries(BRANSJER).map(([k, v]) => [k, `${k} ${v}`])))}
            ${felt('Næringskode', tekstfelt('naeringskode', 'For eksempel 56.1 eller 62'))}
            ${felt('Fylke', valg('fylke', FYLKER.map(f => [f, f]), 'Hele landet'))}
            ${felt('Kommune', tekstfelt('kommune', 'For eksempel Bergen'))}
            ${felt('Selskapsform', valg('form', FORMER.map(([k, t]) => [k, `${k} ${t}`])))}
            ${felt('Status', valg('status', [['alle', 'Alle'], ['konkurs_eller_avvikling', 'Konkurs eller avvikling']], 'Aktive'))}
            ${fraTil('Ansatte', 'ansatte', ANS_VALG)}
            ${fraTil('Omsetning', 'omsetning', KR_VALG)}
            ${fraTil('Driftsresultat', 'driftsresultat', RES_VALG)}
            ${felt('Stiftet fra', valg('stiftet_fra', AAR_VALG, 'Ingen grense'))}${felt('Stiftet til', valg('stiftet_til', AAR_VALG, 'Ingen grense'))}
            ${felt('Sorter', valg('sorter', [['driftsresultat', 'Størst driftsresultat'], ['ansatte', 'Flest ansatte'], ['nyeste', 'Nyeste'], ['navn', 'Navn']], 'Størst omsetning'))}
          </div>
          <fieldset class="avkrysning"><legend>Bare de som har</legend>
            ${[['har_telefon', 'Telefon'], ['har_epost', 'E-post'], ['har_nettside', 'Nettside'], ['har_postadresse', 'Postadresse'], ['bare_med_regnskap', 'Regnskap']]
              .map(([n, t]) => `<label class="chip"><input type="checkbox" class="sr" name="${n}">${t}</label>`).join('')}
          </fieldset>
          <div class="knapper"><button type="submit" class="knapp svart">Søk</button><button type="button" class="knapp" id="seg-null">Nullstill</button></div>
        </form>
        <aside id="seg-lagret">${laster()}</aside>
      </div>
      <div id="seg-res"></div></div>`;
    const f = $('#seg-f'), res = $('#seg-res'), lagret = $('#seg-lagret');
    let side = 0, filter = {}, aktiv = null;
    // Hvert segment med navnet og filtrene. Et trykk kjører søket, og søppelbøtta sletter etter at kunden har bekreftet.
    const visLagret = liste => {
      lagret.innerHTML = kort('Lagrede segmenter', liste.length ? `<div class="segl-liste">${liste.map(x => `<div class="segl${x.id === aktiv ? ' aktiv' : ''}">
          <button type="button" class="segl-bruk" data-bruk="${esc(x.id)}"${x.id === aktiv ? ' aria-current="true"' : ''}><span class="segl-ikon">${IKON.segmentering}</span><span class="segl-t"><b>${esc(x.navn)}</b><span>${esc(segTekst(x.filter))}</span></span></button>
          <button type="button" class="ikonknapp segl-slett" data-slett="${esc(x.id)}" aria-label="Slett segmentet ${esc(x.navn)}" title="Slett">${IKON.slett}</button></div>`).join('')}</div>`
        : '<p class="tom">Ingen ennå. Søk, og trykk «Lagre segmentet» over treffene.</p>');
      lagret.onclick = async e => {
        const bruk = e.target.closest('[data-bruk]'), slett = e.target.closest('[data-slett]');
        if (bruk) { const x = liste.find(y => y.id === bruk.dataset.bruk); if (x) { aktiv = x.id; visLagret(liste); fyllSkjema(f, x.filter); filter = x.filter; side = 0; kjor(); } }
        if (slett) {
          const x = liste.find(y => y.id === slett.dataset.slett);
          if (!x || !(await bekreft({ tittel: `Slette «${x.navn}»?`, tekst: 'Bare det lagrede segmentet slettes. Selskapene du følger, blir i overvåkingen.', ja: 'Slett', fare: true }))) return;
          slett.disabled = true;
          if (aktiv === x.id) aktiv = null;
          visLagret(await segApi({ slett: x.id }).catch(() => liste));
        }
      };
    };
    segApi().then(visLagret).catch(e => { lagret.innerHTML = feilKort(e); });
    const kjor = async () => {
      res.innerHTML = laster('Søker …');
      let d;
      try { d = await api('segmentering', { ...segArgs(filter), antall: 25, side }); } catch (e) { res.innerHTML = feilKort(e); return; }
      const rader = (d.virksomheter || []).map(v => ({ navn: v.navn, orgnr: v.orgnr, form: v.form, kommune: v.kommune, naeringskode: v.naeringskode, ansatte: v.ansatte,
        omsetning: v.siste_regnskap?.omsetning, driftsresultat: v.siste_regnskap?.driftsresultat, har_registrert: (v.har_registrert || []).join(', '), status: v.status }));
      const antall = typeof d.treff_totalt === 'number' ? nf.format(d.treff_totalt) : String(d.treff_totalt || 0);
      res.innerHTML = `<section class="kort"><div class="kort-topp"><h2>${esc(antall)} treff</h2>
          <form class="lagre" id="seg-lagre"><label class="sr" for="seg-navn">Navn på segmentet</label><input id="seg-navn" type="text" maxlength="80" placeholder="Navn på segmentet" required><button type="submit" class="knapp liten">Lagre segmentet</button></form></div>
        <div class="seg-verktoy">${d.treff_totalt ? `<div class="seg-folg"><button type="button" class="knapp liten lys" id="seg-folg">${IKON.overvaking}Følg alle i overvåkingen</button><span class="mut liten" id="seg-folg-s" role="status"></span></div>` : ''}
        ${lastNed('segment', ['orgnr', 'navn', 'form', 'kommune', 'fylke', 'bransje', 'naeringskode', 'ansatte', 'stiftet', 'regnskapsaar', 'omsetning', 'driftsresultat', 'har_registrert', 'status'],
          (args => vis => alleSider(async n => {
            const x = await api('segmentering', { ...args, antall: 50, side: n });
            return { rader: (x.virksomheter || []).map(v => ({ ...v, regnskapsaar: v.siste_regnskap?.aar, omsetning: v.siste_regnskap?.omsetning, driftsresultat: v.siste_regnskap?.driftsresultat })), flere: n + 1 < (x.sider || 0) };
          }, vis))(segArgs(filter)))}</div>
        ${tabell(rader, ['navn', 'form', 'kommune', 'naeringskode', 'ansatte', 'omsetning', 'driftsresultat', 'har_registrert', ...(filter.status ? ['status'] : [])])}
        ${blaKnapper(d.side || 0, d.sider || 0)}${d.merknad ? `<p class="kilde">${esc(d.merknad)}</p>` : ''}${kilde(d.kilde)}</section>`;
      res.querySelectorAll('[data-bla]').forEach(b => (b.onclick = () => { side += +b.dataset.bla; kjor(); window.scrollTo(0, res.offsetTop - 20); }));
      const fk = $('#seg-folg');
      if (fk) fk.onclick = async () => {
        fk.disabled = true;
        try { await folgSegment(segArgs(filter), typeof d.treff_totalt === 'number' ? d.treff_totalt : null, t => { $('#seg-folg-s').textContent = t; }); }
        catch (x) { $('#seg-folg-s').textContent = ''; visMelding(x.message); }
        fk.disabled = false;
      };
      $('#seg-lagre').onsubmit = async e => {
        e.preventDefault();
        const navn = $('#seg-navn').value.trim();
        if (!navn) return;
        try { visLagret(await segApi({ navn, filter })); $('#seg-navn').value = ''; $('#seg-navn').placeholder = 'Lagret'; } catch (x) { visMelding(x.message); }
      };
    };
    // Et eget søk eller Nullstill: ingen av de lagrede segmentene er valgt lenger
    const ikkeAktiv = () => { aktiv = null; lagret.querySelectorAll('.segl.aktiv').forEach(r => { r.classList.remove('aktiv'); $('[aria-current]', r)?.removeAttribute('aria-current'); }); };
    f.onsubmit = e => { e.preventDefault(); ikkeAktiv(); filter = lesSkjema(f); side = 0; kjor(); };
    $('#seg-null').onclick = () => { ikkeAktiv(); f.reset(); filter = {}; res.innerHTML = ''; };
  },

  async kundekontroll(mitt, orgnr) {
    document.title = 'Kundekontroll – Kløver Dashboard';
    $('#vis').innerHTML = `<div class="stabel">${sidehode('Kundekontroll', 'Grunnlaget for kundekontroll (KYC og hvitvasking) av et selskap i ett oppslag: grunndata, ledelse, eiere over 5 og 25 %, konsern, offentlig eierskap, siste regnskap, smilefjes fra Mattilsynet og sanksjonssjekk.')}
      <form class="kort skjema rad-skjema" id="kk-f">${felt('Selskap', tekstfelt('q', 'Navn eller organisasjonsnummer', true))}<button type="submit" class="knapp svart">Finn selskapet</button></form>
      <div id="kk-res"></div></div>`;
    const res = $('#kk-res');
    $('#kk-f').onsubmit = async e => {
      e.preventDefault();
      const q = lesSkjema(e.target).q || '';
      res.innerHTML = laster('Søker …');
      const d = await api('sok_selskap', { navn: /^\d[\d\s]{8,10}$/.test(q) ? q.replace(/\s/g, '') : q, antall: 10 }).catch(x => ({ feil: x.message }));
      if (d.feil) { res.innerHTML = feilKort(d.feil); return; }
      if (d.selskaper?.length === 1) { location.hash = `#/kundekontroll/${d.selskaper[0].orgnr}`; return; }
      res.innerHTML = kort('Velg selskapet', d.selskaper?.length ? `<div class="rader">${d.selskaper.map(x => `<a class="rad" href="#/kundekontroll/${esc(x.orgnr)}"><span class="av">${esc(initialer(x.navn))}</span><span class="t"><b>${esc(x.navn)}</b><span class="s">${[orgnrTekst(x.orgnr), x.form, x.kommune, x.status].filter(Boolean).map(esc).join(' · ')}</span></span></a>`).join('')}</div>` : `<p class="tom">Ingen treff på «${esc(q)}».</p>`);
    };
    if (/^\d{9}$/.test(orgnr || '')) {
      // Navnet øverst, og kundekontrollen under med skjelett som fylles del for del, som fanen på selskapet
      FANE_KALL.kundekontroll(orgnr);
      res.innerHTML = `<div class="stabel"><div class="kort-topp"><h2><span id="kk-navn">${sk('sk-navn')}</span> <span class="mut">${esc(orgnrTekst(orgnr))}</span></h2><a class="knapp liten" href="#/selskap/${esc(orgnr)}">Åpne selskapet</a></div><div id="kk-innhold">${FANE.kundekontroll(orgnr)}</div></div>`;
      const s = await api('selskap', { orgnr }).catch(x => ({ feil: x.message }));
      if (!gjeldende(mitt)) return;
      if (s.feil || s.funnet === false) { res.innerHTML = feilKort(s.feil || s.merknad || 'Fant ikke selskapet.'); return; }
      $('#kk-navn').textContent = s.navn;
      FANE_ETTER.kundekontroll(orgnr, s, $('#kk-innhold'));
    }
  },

  // Kundekontrollrapportene: alle som er lagret (#/rapporter), eller én (#/rapporter/<id>)
  async rapporter(mitt, id) {
    if (id) return visRapport(mitt, id);
    document.title = 'Rapporter – Kløver Dashboard';
    $('#vis').innerHTML = `<div class="stabel">${sidehode('Kundekontrollrapporter', `Kundekontrollene du har lagret her eller fra Claude, med vurderingen og risikonivået ditt. Hver rapport tas vare på i ${RAPPORT_AAR} år fra den ble lagret, og slettes automatisk etterpå.`)}
      <div id="rap-res">${laster()}</div>
      <p class="kilde">Kløver lagrer rapportene for deg etter <a href="${NETTSIDE}/#/databehandleravtale" target="_blank" rel="noopener">databehandleravtalen</a>.</p></div>`;
    let l;
    try { l = (await rapApi()).rapporter || []; } catch (x) { if (gjeldende(mitt)) $('#rap-res').innerHTML = feilKort(x); return; }
    if (!gjeldende(mitt)) return;
    const res = $('#rap-res');
    if (!l.length) {
      res.innerHTML = !minPakke ? kort('Ingen rapporter', '<p>Du har ingen lagrede kundekontrollrapporter.</p>') : kort('Ingen rapporter ennå', harPro()
        ? '<p>Gjør en kundekontroll, velg risikonivå, skriv vurderingen din og trykk «Lagre som rapport». Da havner den her. Du kan også be Claude lagre kundekontrollen som rapport, med vurderingen din.</p><div class="knapper"><a class="knapp liten svart" href="#/kundekontroll">Gå til kundekontroll</a></div>'
        : `<p>Med Pro lagrer du kundekontrollen som en rapport med vurderingen og risikonivået ditt. Rapportene tas vare på i ${RAPPORT_AAR} år, og kan skrives ut eller lagres som PDF.</p><div class="knapper"><button type="button" class="knapp liten gul" data-pro="kundekontroll">Lagre rapporter med Pro</button></div>`);
      return;
    }
    const tegn = (q = '') => {
      const ord = q.toLowerCase().replace(/\s/g, '');
      const v = ord ? l.filter(x => `${x.navn}${x.orgnr}`.toLowerCase().replace(/\s/g, '').includes(ord)) : l;
      $('#rap-liste').innerHTML = v.length ? `<div class="rader">${v.map(rapRad).join('')}</div>` : `<p class="tom">Ingen rapporter om «${esc(q)}».</p>`;
    };
    res.innerHTML = kort(`${nf.format(l.length)} ${l.length === 1 ? 'rapport' : 'rapporter'}`, `${l.length > 5 ? `<label class="sok rapport-sok">${SOK}<span class="sr">Søk i rapportene</span><input id="rap-sok" type="search" autocomplete="off" placeholder="Søk etter selskap eller organisasjonsnummer"></label>` : ''}<div id="rap-liste"></div>`);
    tegn();
    $('#rap-sok')?.addEventListener('input', e => tegn(e.target.value));
  },

  async sanksjonssjekk() {
    document.title = 'Sanksjonssjekk – Kløver Dashboard';
    $('#vis').innerHTML = `<div class="stabel">${sidehode('Sanksjonssjekk', 'Sjekk et navn mot sanksjonslistene til EU (som også har FNs sanksjoner), Storbritannia og USA, og en person mot norske PEP-stillinger med Pro. For et selskap med alle roller og eiere: åpne selskapet og fanen Sanksjoner eller Kundekontroll.')}
      <form class="kort skjema" id="sk-f"><div class="skjema-rad">${felt('Navn', tekstfelt('navn', 'Person eller selskap', true))}${felt('Fødselsår', aarfelt('fodselsaar', 'Gjør sjekken sikrere'))}
        ${felt('Type', valg('type', [['person', 'Person'], ['selskap', 'Selskap']], 'Begge'))}</div>
        <div class="knapper"><button type="submit" class="knapp svart">Sjekk navnet</button></div></form>
      <div id="sk-res"></div></div>`;
    $('#sk-f').onsubmit = async e => {
      e.preventDefault();
      const o = lesSkjema(e.target), res = $('#sk-res');
      res.innerHTML = laster('Sjekker …');
      let d, pep = '';
      // Personer sjekkes også mot PEP-listen med Pro. Basis får kortet med knappen til Pro-vinduet.
      const pepSvar = o.type === 'selskap' ? null : harPro() ? api('pep_sjekk', { navn: o.navn, ...(o.fodselsaar ? { fodselsaar: +o.fodselsaar } : {}) }).catch(x => ({ merknad: x.message })) : { med_i_pro: true };
      try { d = await api('sanksjonssjekk', { navn: o.navn, ...(o.fodselsaar ? { fodselsaar: +o.fodselsaar } : {}), ...(o.type ? { type: o.type } : {}) }); } catch (x) { res.innerHTML = feilKort(x); return; }
      if (pepSvar) pep = pepKort(await pepSvar, true);
      res.innerHTML = `<div class="stabel">${kort(d.resultat || 'Resultat', `${d.treff?.length ? tabell(d.treff, ['navn_paa_listen', 'styrke', 'liste', 'type', 'fodt', 'program', 'oppfort']) : '<p class="tom">Ingen navnetreff.</p>'}
        ${d.lister ? `<p class="mut liten">Listene hentet ${esc(dato(d.lister.hentet))}: ${Object.entries(d.lister.antall_oppforinger || {}).map(([l, a]) => `${esc(l)} ${nf.format(a)}`).join(', ')} oppføringer.</p>` : ''}`, { forbehold: d.forbehold, kilde: d.kilde })}${pep}</div>`;
    };
  },

  async regnskapsforere() {
    document.title = 'Regnskapsførere – Kløver Dashboard';
    $('#vis').innerHTML = `<div class="stabel">${sidehode('Regnskapsførere og revisorer', 'Selskapene med flest kunder i Enhetsregisteret. Avgrens til kunder i en kommune, en bransje eller en selskapsform, eller til selskaper i en kommune.')}
      <form class="kort skjema" id="rf-f"><div class="skjema-rad">
        ${felt('Rolle', valg('rolle', [['regnskapsforer', 'Regnskapsfører'], ['revisor', 'Revisor']], null))}
        ${felt('Kundenes kommune', tekstfelt('kommune', 'For eksempel Bodø'))}${felt('Kundenes næringskode', tekstfelt('naeringskode', 'For eksempel 62'))}
        ${felt('Kundenes selskapsform', valg('organisasjonsform', FORMER.map(([k, t]) => [k, `${k} ${t}`])))}${felt('Selskapets kommune', tekstfelt('byraa_kommune', 'For eksempel Oslo'))}
        ${felt('Antall', valg('antall', [['20', '20'], ['50', '50']], null))}</div>
        <div class="knapper"><button type="submit" class="knapp svart">Vis selskapene</button></div></form>
      <div id="rf-res"></div></div>`;
    const kjor = async o => {
      const res = $('#rf-res');
      res.innerHTML = laster();
      let d;
      try { d = await api('storste_regnskapsforere', { ...o, antall: +(o.antall || 20) }); } catch (x) { res.innerHTML = feilKort(x); return; }
      const rader = d.byraaer || [];
      res.innerHTML = kort(`${nf.format(d.antall_byraaer || 0)} selskaper, ${nf.format(d.kundeforhold_totalt || 0)} kundeforhold`, `${lastNed(`regnskapsforere ${o.rolle || ''}`, ['plass', 'orgnr', 'navn', 'form', 'kommune', 'godkjenning', 'kunder', 'kunder_totalt', 'omsetning', 'omsetning_aar', 'omsetning_per_kunde'], rader)}<div class="tabellboks"><table><thead><tr><th scope="col">Plass</th><th scope="col">Selskap</th><th scope="col">Kommune</th><th scope="col">Godkjenning</th><th scope="col">Kunder</th><th scope="col">Omsetning per kunde</th></tr></thead>
        <tbody>${rader.map(b => `<tr><td>${nf.format(b.plass)}</td><td><a href="#/selskap/${esc(b.orgnr)}/kunder">${esc(b.navn)}</a></td><td>${esc(b.kommune || '')}</td><td>${esc(b.godkjenning || '')}</td><td>${nf.format(b.kunder || 0)}</td><td>${b.omsetning_per_kunde ? kr(b.omsetning_per_kunde) : ''}</td></tr>`).join('')}</tbody></table></div>`, { merknad: d.merknad, kilde: d.kilde });
    };
    $('#rf-f').onsubmit = e => { e.preventDefault(); kjor(lesSkjema(e.target)); };
    kjor({ rolle: 'regnskapsforer' });
  },

  async nyetableringer() {
    document.title = 'Nyetableringer og avviklinger – Kløver Dashboard';
    $('#vis').innerHTML = `<div class="stabel">${sidehode('Nyetableringer og avviklinger', 'Nye selskaper, konkurser, avviklinger og slettede enheter i en periode, fra Enhetsregisteret.')}
      <form class="kort skjema" id="ny-f"><div class="skjema-rad">
        ${felt('Hva', valg('type', [['nye', 'Nye selskaper'], ['konkurser', 'Konkurser'], ['avvikling', 'Frivillig avvikling'], ['tvangsavvikling', 'Tvangsavvikling'], ['slettet', 'Slettet']], null))}
        ${felt('Fra', datofelt('fra_dato'))}${felt('Til', datofelt('til_dato'))}
        ${felt('Kommune', tekstfelt('kommune', 'For eksempel Tromsø'))}${felt('Næringskode', tekstfelt('naeringskode', 'For eksempel 56'))}
        ${felt('Selskapsform', valg('organisasjonsform', FORMER.map(([k, t]) => [k, `${k} ${t}`])))}</div>
        <p class="mut liten">Uten datoer vises de siste 30 dagene.</p>
        <div class="knapper"><button type="submit" class="knapp svart">Vis</button></div></form>
      <div id="ny-res"></div></div>`;
    let o = { type: 'nye' }, side = 0;
    const kjor = async () => {
      const res = $('#ny-res');
      res.innerHTML = laster();
      let d;
      try { d = await api('nyetableringer_og_avviklinger', { ...o, antall: 50, side }); } catch (x) { res.innerHTML = feilKort(x); return; }
      const sider = Math.ceil((d.treff_totalt || 0) / 50);
      res.innerHTML = kort(`${nf.format(d.treff_totalt || 0)} treff${d.periode ? ` fra ${dato(d.periode.fra)} til ${dato(d.periode.til)}` : ''}`,
        `${lastNed({ nye: 'nyetableringer', konkurser: 'konkurser', avvikling: 'avviklinger', tvangsavvikling: 'tvangsavviklinger', slettet: 'slettede' }[o.type] || 'nyetableringer', ['orgnr', 'navn', 'form', 'kommune', 'naering', 'ansatte', 'stiftet', 'status'],
          (args => vis => alleSider(async n => { const x = await api('nyetableringer_og_avviklinger', { ...args, antall: 100, side: n }); return { rader: x.selskaper || [], flere: (n + 1) * 100 < (x.treff_totalt || 0) }; }, vis))({ ...o }))}
        ${tabell(d.selskaper, ['dato', 'navn', 'form', 'kommune', 'naering', 'ansatte', 'stiftet'])}${blaKnapper(side, sider)}`, { merknad: d.merknad, kilde: d.kilde });
      res.querySelectorAll('[data-bla]').forEach(b => (b.onclick = () => { side += +b.dataset.bla; kjor(); }));
    };
    $('#ny-f').onsubmit = e => { e.preventDefault(); o = lesSkjema(e.target); side = 0; kjor(); };
    kjor();
  },

  async bransjetall(mitt) {
    document.title = 'Bransjetall – Kløver Dashboard';
    $('#vis').innerHTML = `<div class="stabel">${sidehode('Bransjetall fra SSB', 'Offisiell statistikk for en hel bransje: antall foretak, sysselsatte og omsetning, og hovedtallene for de siste årene. Kan også gi tall for ett fylke.')}
      <form class="kort skjema" id="br-f">
        <div class="br-valg"><span class="mut liten" id="br-valg-t">Vanlige bransjer</span><div class="br-chips" role="group" aria-labelledby="br-valg-t">${SSB_VALG.map(([k, t]) => `<button type="button" class="chip" data-kode="${k}" aria-pressed="false">${esc(t)} <span class="br-kode">${k}</span></button>`).join('')}</div></div>
        <div class="skjema-rad">${felt('Næringskode', tekstfelt('naeringskode', 'For eksempel 62, 56.101 eller bokstaven F', true))}
        ${felt('Fylke', valg('fylke', FYLKER.map(f => [f, f]), 'Hele landet'))}</div>
        <div class="knapper"><button type="submit" class="knapp svart">Vis bransjetall</button></div></form>
      <div id="br-res"></div></div>`;
    const f = $('#br-f'), kodeFelt = f.elements.naeringskode;
    const merkValgt = () => f.querySelectorAll('[data-kode]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.kode === kodeFelt.value.trim())));
    const kjor = async o => {
      const res = $('#br-res');
      res.innerHTML = laster();
      let d;
      try { d = await api('bransjetall_ssb', o); } catch (x) { if (gjeldende(mitt)) res.innerHTML = feilKort(x); return; }
      if (!gjeldende(mitt)) return;
      const h = d.hovedtall, fy = d.fylke, mill = '<p class="mut liten">Beløp i millioner kroner.</p>';
      const kol = rader => [...new Set((rader || []).flatMap(r => Object.keys(r)))];
      const fl = d.siste_aar_foreloepig?.[0];
      // Nøkkeltallene øverst. De foreløpige tallene og hovedtallene er etter hver sin næringsstandard, så de sammenlignes ikke
      // med hverandre; endringen står bare på hovedtallene, fra året før etter samme standard.
      const hs = [...(h?.aar || [])].sort((a, b) => b.aar - a.aar), [na, for_] = hs;
      const flis = (navn, verdi, ekstra = '') => `<div class="br-tall"><span class="mut">${navn}</span><b>${verdi}</b>${ekstra}</div>`;
      const millKr = m => (m == null ? '–' : `${kortTall(m * 1e6)} kr`);
      const antall = n => (n == null ? '–' : nf.format(n));
      const endr = (k, aar) => (for_ ? endringTekst(endring(na[k], for_[k]), aar) : '');
      res.innerHTML = `<div class="stabel">
        ${fl ? kort(`${esc(fl.bransje)}`, `<p class="mut liten">Foreløpige tall for ${esc(fl.aar)}, ${esc(fl.standard)} ${esc(fl.kode)}.</p>
          <div class="br-tallrad">${flis('Foretak', antall(fl.foretak))}${flis('Sysselsatte', antall(fl.sysselsatte))}${flis('Netto omsetning', millKr(fl.netto_omsetning_mill_kr))}</div>`) : ''}
        ${na ? kort(`Hovedtall: ${esc(h.bransje)}`, `<p class="mut liten">${esc(h.standard)} ${esc(h.kode)}, ${esc(hs.at(-1).aar)}–${esc(na.aar)}.</p>
          <div class="br-tallrad">${flis('Omsetning', millKr(na.omsetning_mill_kr), endr('omsetning_mill_kr', for_?.aar))}${flis('Brutto driftsresultat', millKr(na.brutto_driftsresultat_mill_kr), endr('brutto_driftsresultat_mill_kr', for_?.aar))}
            ${flis('Lønnskostnader', millKr(na.lonnskostnader_mill_kr), endr('lonnskostnader_mill_kr', for_?.aar))}${flis('Årsverk', antall(na.aarsverk), endr('aarsverk', for_?.aar))}</div>
          ${tabell(hs, kol(hs))}<p class="mut liten">Beløp i millioner kroner.${h.oppdatert ? ` Oppdatert ${esc(dato(h.oppdatert))}.` : ''}</p>`) : ''}
        ${fy ? kort(`${esc(fy.fylke)}: ${esc(fy.bransje)} (${esc(fy.standard)} ${esc(fy.kode)})`, `${tabell([fy], ['aar', 'bedrifter', 'sysselsatte', 'omsetning_mill_kr', 'lonn_mill_kr'])}${mill}`) : ''}
        ${!fl && !na && !fy ? '<div class="kort"><p class="tom">Fant ingen tall for næringskoden.</p></div>' : ''}
        ${d.merknad ? `<p class="kilde">${esc(d.merknad)}</p>` : ''}${kilde(d.kilde)}</div>`;
    };
    f.onsubmit = e => { e.preventDefault(); merkValgt(); kjor(lesSkjema(e.target)); };
    kodeFelt.addEventListener('input', merkValgt);
    f.querySelector('.br-chips').onclick = e => {
      const b = e.target.closest('[data-kode]');
      if (!b) return;
      kodeFelt.value = b.dataset.kode;
      f.requestSubmit();
    };
    // Siden starter med regnskap og juss, så den ikke står tom
    kodeFelt.value = SSB_VALG[0][0];
    f.requestSubmit();
  },
  async holding() {
    document.title = 'Personlige holdingselskaper – Kløver Dashboard';
    $('#vis').innerHTML = `<div class="stabel">${sidehode('Personlige holdingselskaper', 'Holdingselskaper der én person eier minst halvparten, rangert etter holdingselskapets egne tall i regnskapet. Tallene sier ikke hva personen eier til sammen.')}
      <form class="kort skjema" id="hl-f"><div class="skjema-rad">
        ${felt('Rangert etter', valg('liste', HOLD_KOL.map(([k, t]) => [k, t]), null))}
        ${felt('Fylke', valg('fylke', FYLKER.map(f => [f, f]), 'Hele landet'))}
        ${felt('Eierandel', valg('andel', [['50', 'Minst 50 %'], ['100', 'Eier alt (100 %)']], null))}
        ${felt('Antall', valg('antall', [['25', '25'], ['50', '50'], ['100', '100']], null))}</div>
        <div class="knapper"><button type="submit" class="knapp svart">Vis listen</button></div></form>
      <div id="hl-res"></div></div>`;
    const kjor = async o => {
      const res = $('#hl-res');
      res.innerHTML = laster();
      let d;
      try { d = await api('holdingselskaper', { liste: o.liste || 'egenkapital', ...(o.fylke ? { fylke: o.fylke } : {}), ...(o.andel === '100' ? { eier_alt: true } : {}), antall: +(o.antall || 25) }); } catch (x) { res.innerHTML = feilKort(x); return; }
      const valgt = d.liste || 'egenkapital', rader = d.selskaper || [];
      // Tallet listen er rangert etter, først blant tallene, så det ikke havner utenfor skjermen
      const kol = [...HOLD_KOL.filter(([k]) => k === valgt), ...HOLD_KOL.filter(([k]) => k !== valgt)];
      const tittel = `${HOLD_KOL.find(([k]) => k === valgt)?.[2] || 'Holdingselskaper'} i ${d.fylke || 'hele landet'}`;
      res.innerHTML = kort(tittel, rader.length ? `<div class="tabellboks"><table class="hl-tabell"><thead><tr><th scope="col">Plass</th><th scope="col">Holdingselskap</th><th scope="col">Eier</th><th scope="col">Født</th><th scope="col" class="tall">Eierandel</th><th scope="col">Kommune</th>
        ${kol.map(([k, t]) => `<th scope="col" class="tall${k === valgt ? ' sortert' : ''}">${esc(t)}</th>`).join('')}</tr></thead>
        <tbody>${rader.map(r => `<tr><td>${nf.format(r.plass)}</td><td>${lenkeSelskap(r.orgnr, r.navn)}</td><td>${lenkePerson(r.eier?.person_id, r.eier?.navn || '')}</td><td>${esc(r.eier?.fodselsaar || '')}</td><td class="tall">${pst(r.eier?.andel_prosent)}</td><td>${esc(r.kommune || '')}</td>
          ${kol.map(([k]) => `<td class="tall${k === valgt ? ' sortert' : ''}">${kr(r[k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
        : '<p class="tom">Ingen holdingselskaper passer filtrene.</p>', { merknad: d.merknad, kilde: d.kilde });
    };
    $('#hl-f').onsubmit = e => { e.preventDefault(); kjor(lesSkjema(e.target)); };
    kjor({ liste: 'egenkapital' });
  },
};

// ---------- Konto og abonnement ----------
// ---------- Bytt pakke ----------
// #/konto/pakke: Basis eller Pro, månedlig eller årlig, i det samme abonnementet (/api/konto/pakker og /api/konto/bytt
// i mcp/src/dashboard.js). Prisene kommer fra betalingsløsningen. Før byttet vises hva det koster nå. #/konto/pakke/pro
// (fra «Oppgrader til Pro») setter fokus på Pro.
const PAKKE_PUNKTER = {
  basis: ['Kløver Dashboard og Kløver MCP for Claude', 'Regnskap, roller, eiere og konsern for alle selskaper', 'Kundekontroll og sanksjonssjekk', 'Følg opptil 200 selskaper'],
  pro: ['Alt i Basis', ...PRO_PUNKTER],
};
const PER = { maaned: 'i måneden eks. mva.', aar: 'i året eks. mva.' };
async function visPakkebytte(mitt, onsket) {
  if (!minEier) { location.replace('#/konto'); return; }
  document.title = 'Bytt pakke – Kløver Dashboard';
  const vis = $('#vis');
  vis.innerHTML = `<div class="stabel">
    ${sidehode('Bytt pakke', 'Velg pakken og hvordan du vil betale. Byttet gjelder med en gang, i det samme abonnementet.')}
    <div id="pk">${laster()}</div></div>`;
  let d;
  try {
    const r = await fetch('/api/konto/pakker');
    d = await r.json().catch(() => ({ feil: 'Uventet svar fra Kløver.' }));
    if (!r.ok) throw new Error(d.feil || 'Fikk ikke hentet pakkene.');
  } catch (e) { if (gjeldende(mitt)) $('#pk').innerHTML = feilKort(e); return; }
  if (!gjeldende(mitt)) return;
  const a = d.abonnement, naa = { pakke: a.pakke === 'pro' ? 'pro' : 'basis', plan: a.plan === 'aar' ? 'aar' : 'maaned' };
  const valgt = { plan: naa.plan };
  const pris = (pakke, plan) => d.valg.find(v => v.pakke === pakke && v.plan === plan);
  const stengt = a.avsluttes ? 'Abonnementet er sagt opp. Fortsett abonnementet på kontosiden først, så kan du bytte pakke.'
    : a.status === 'past_due' ? 'Siste betaling gikk ikke gjennom. Oppdater kortet på kontosiden først, så kan du bytte pakke.' : '';
  const knappTekst = pakke => (pakke === naa.pakke && valgt.plan === naa.plan ? 'Dette er pakken din'
    : pakke !== naa.pakke ? `Bytt til ${PAKKE[pakke]}` : valgt.plan === 'aar' ? 'Bytt til årlig betaling' : 'Bytt til månedlig betaling');
  const kortHtml = pakke => {
    const v = pris(pakke, valgt.plan), denne = pakke === naa.pakke && valgt.plan === naa.plan;
    return `<section class="kjop pakke-kort${pakke === naa.pakke ? ' naa' : ''}" aria-labelledby="pk-${pakke}">
      <div class="pakke-topp"><h2 id="pk-${pakke}">${PAKKE[pakke]}</h2>${pakke === naa.pakke ? '<span class="merke gronn">Din pakke</span>' : pakke === 'pro' ? '<span class="merke pro-merke">Pro</span>' : ''}</div>
      <div class="kjop-pris"><b>${v ? pengar(v.pris, v.valuta) : '–'}</b><span>${PER[valgt.plan]}</span></div>
      <ul>${PAKKE_PUNKTER[pakke].map(x => `<li>${HAKE}<span>${esc(x)}</span></li>`).join('')}</ul>
      <button type="button" class="knapp stor ${pakke === 'pro' && naa.pakke !== 'pro' ? 'gul' : 'svart'}" data-velg="${pakke}"${denne || stengt || !v ? ' disabled' : ''}>${esc(knappTekst(pakke))}</button>
    </section>`;
  };
  const tegn = () => {
    $('#pk-kort').innerHTML = kortHtml('basis') + kortHtml('pro');
    $$('[data-plan]', $('#pk')).forEach(x => x.setAttribute('aria-pressed', x.dataset.plan === valgt.plan));
  };
  $('#pk').innerHTML = `<div class="stabel">
    ${stengt ? `<p class="varsel">${esc(stengt)}</p>` : ''}
    <div class="pk-valg"><span class="mut">Du har nå <b>${esc(aboNavn(a))}</b>${a.status === 'trialing' && a.proeve_til ? `, gratis til ${esc(datoLang(a.proeve_til))}` : ''}.</span>
      <div class="bryter periode" role="group" aria-label="Betaling"${AAR_KLAR ? '' : ' hidden'}><button type="button" data-plan="maaned" aria-pressed="false">Månedlig</button><button type="button" data-plan="aar" aria-pressed="false">Årlig <span class="spar">Spar ${ABO_SPAR} %</span></button></div></div>
    <div class="pakker" id="pk-kort"></div>
    <p class="pk-feil varsel" role="alert" hidden></p>
    <p class="kilde">${a.status === 'trialing'
      ? 'I prøveperioden trekkes ingenting. Når den er over, betaler du for pakken du har da.'
      : 'Bytter du til noe dyrere, betaler du mellomlegget for resten av perioden med en gang. Bytter du til noe billigere, får du resten til gode, og det trekkes fra de neste betalingene. Bytter du mellom månedlig og årlig, starter en ny periode i dag.'}
      Kort og kvitteringer finner du på <a href="#/konto">kontosiden</a>.</p>
  </div>`;
  tegn();
  if (onsket === 'pro' && naa.pakke !== 'pro') $('[data-velg="pro"]')?.focus();
  const feil = tekst => { const f = $('.pk-feil'); f.innerHTML = tekst; f.hidden = !tekst; };
  $('#pk').addEventListener('click', async e => {
    const pl = e.target.closest('[data-plan]'), ve = e.target.closest('[data-velg]');
    if (pl) { valgt.plan = pl.dataset.plan; feil(''); tegn(); return; }
    if (!ve || ve.disabled) return;
    const pakke = ve.dataset.velg, plan = valgt.plan, v = pris(pakke, plan), tekst = ve.textContent;
    const send = async utfor => {
      const r = await fetch('/api/konto/bytt', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: a.id, pakke, plan, utfor }) });
      const svar = await r.json().catch(() => ({ feil: 'Uventet svar fra Kløver.' }));
      if (!r.ok) { const x = new Error(svar.feil || 'Byttet gikk ikke gjennom.'); x.betal = svar.betal; throw x; }
      return svar;
    };
    feil('');
    ve.disabled = true; ve.textContent = 'Regner ut …';
    try {
      const f = await send(false);
      const deretter = `Deretter betaler du ${pengar(v.pris, v.valuta)} ${PER[plan]}.`;
      const kost = f.proeve ? `Du er i prøveperioden, så ingenting trekkes nå. Når den er over, betaler du ${pengar(v.pris, v.valuta)} ${PER[plan]}.`
        : f.eks_mva == null ? `Dette er et testabonnement, så ingenting trekkes. ${deretter}`
        : f.eks_mva > 0 ? `Nå trekkes ${pengar(f.eks_mva, f.valuta)} eks. mva. fra kortet ditt. ${plan !== naa.plan ? 'Det er prisen for en ny periode fra i dag, minus det du har til gode fra perioden du er i.' : 'Det er mellomlegget for resten av perioden.'} ${deretter}`
        : f.eks_mva < 0 ? `Du får ${pengar(-f.eks_mva, f.valuta)} eks. mva. til gode for resten av perioden, og det trekkes fra de neste betalingene. ${deretter}`
        : `Ingenting trekkes nå. ${deretter}`;
      // Fra Pro til Basis: de andre brukerne på kontoen mister tilgangen
      const andre = pakke === 'basis' && naa.pakke === 'pro' ? ((await brukerApi().catch(() => null))?.brukere || []).filter(b => b.med).length : 0;
      const mister = andre ? ` ${andre === 1 ? 'Den andre brukeren' : `De ${andre} andre brukerne`} på kontoen mister tilgangen til du bytter tilbake til Pro.` : '';
      ve.textContent = tekst; ve.disabled = false;
      if (!(await bekreft({ tittel: `Bytte til ${PAKKE[pakke]} · ${PLAN[plan].toLowerCase()}?`, tekst: kost + mister, ja: 'Bytt pakke' }))) return;
      ve.disabled = true; ve.textContent = 'Bytter …';
      await send(true);
      // Ny pakke: kontoen, pakken og alt som er husket, hentes på nytt
      kontoLast = null; minne.clear();
      const meg = await fetch('/api/meg').then(r => (r.ok ? r.json() : null)).catch(() => null);
      if (meg?.pakke) minPakke = meg.pakke;
      oppdaterTeller();
      location.hash = '#/konto';
      visMelding(`Du har nå ${PAKKE[pakke]} · ${PLAN[plan].toLowerCase()}. ${pakke === 'pro' && naa.pakke !== 'pro' ? 'Alt i Pro er klart til bruk, både her og i Claude.' : 'Endringen gjelder både her og i Claude.'}`, 'Pakken er byttet');
    } catch (x) {
      ve.textContent = tekst; ve.disabled = false;
      feil(`${esc(x.message)}${typeof x.betal === 'string' && x.betal.startsWith('https://') ? ` <a href="${esc(x.betal)}" target="_blank" rel="noopener">Fullfør betalingen</a>` : ''}`);
    }
  });
}

async function visKonto(mitt) {
  document.title = 'Konto og abonnement – Kløver Dashboard';
  const vis = $('#vis');
  vis.innerHTML = `<div class="stabel">${sidehode('Konto og abonnement', 'Abonnementet ditt, bruken i dag og hvordan du kobler Kløver til Claude.')}
    <div class="rutenett to"><div class="stabel"><div id="k-abo" class="stabel">${laster()}</div><div id="k-brukere"></div><div id="k-kvitt"></div><div id="k-enheter"></div></div><div class="stabel"><div id="k-bruk">${laster()}</div><div id="k-profil"></div><div id="k-claude"></div><div id="k-konto"></div></div></div></div>`;
  profilData().then(p => { if (gjeldende(mitt)) tegnProfil(p); }).catch(e => { if (gjeldende(mitt)) $('#k-profil').innerHTML = feilKort(e); });
  let d;
  try { d = await kontoData(); } catch (e) { if (gjeldende(mitt)) vis.querySelector('#k-abo').innerHTML = feilKort(e); return; }
  if (!gjeldende(mitt)) return;
  tegnKonto(d, mitt);
  if (/^#\/konto\/claude/.test(location.hash)) requestAnimationFrame(() => $('#k-claude')?.scrollIntoView({ block: 'start', behavior: 'instant' }));
}
// Profilen på kontosiden: firmanavn, navn og rolle, og logoen til firmaet. Hvilken logo som står øverst på
// firmarapporten, velges når rapporten lages (rapportValg). Logoen gjøres mindre i nettleseren (høyst 600 × 240 punkter)
// før den lagres.
async function logoFraFil(fil) {
  if (!/^image\/(png|jpeg)$/.test(fil.type)) throw new Error('Velg et bilde i PNG- eller JPEG-format.');
  if (fil.size > 10e6) throw new Error('Bildet er for stort. Velg et bilde på under 10 MB.');
  const bm = await createImageBitmap(fil).catch(() => { throw new Error('Klarte ikke å lese bildet.'); });
  const lag = (maksB, maksH, jpeg) => {
    const k = Math.min(1, maksB / bm.width, maksH / bm.height), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bm.width * k)); c.height = Math.max(1, Math.round(bm.height * k));
    const g = c.getContext('2d');
    if (jpeg) { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
    g.imageSmoothingQuality = 'high';
    g.drawImage(bm, 0, 0, c.width, c.height);
    return c.toDataURL(jpeg ? 'image/jpeg' : 'image/png', 0.9);
  };
  let url = lag(600, 240, fil.type === 'image/jpeg');
  if (url.length > 280_000) url = lag(400, 160, true);
  bm.close?.();
  return url;
}
function tegnProfil(p) {
  const ny = { logo: p.logo };
  const forhand = () => (ny.logo ? `<img src="${esc(ny.logo)}" alt="Logoen din">` : '<span class="mut">Ingen logo lastet opp ennå</span>');
  $('#k-profil').innerHTML = kort('Profil', `<form class="stabel" id="kp-f">
      <div class="skjema-rad">
        ${felt('Firmanavn', `<input type="text" name="firma" autocomplete="organization" maxlength="120" value="${esc(p.firma || '')}">`)}
        ${felt('Ditt navn', `<input type="text" name="navn" autocomplete="name" maxlength="100" value="${esc(p.navn || '')}">`)}
        ${felt('Din rolle', `<select name="rolle">${rolleValg(p.rolle)}</select>`)}
      </div>
      <div class="kp-egen">
        <span class="kp-etikett">Logo</span>
        <div class="kp-logo" id="kp-logo">${forhand()}</div>
        <div class="knapper"><label class="knapp liten"><span id="kp-last">${ny.logo ? 'Bytt logo' : 'Last opp logo'}</span><input type="file" class="sr" id="kp-fil" accept="image/png,image/jpeg"></label><button type="button" class="knapp liten" id="kp-fjern"${ny.logo ? '' : ' hidden'}>Fjern logoen</button></div>
        <p class="kilde">PNG eller JPEG. En bred logo passer best, og gjennomsiktig bakgrunn blir med. Når du lager en firmarapport, velger du om logoen din skal stå øverst.</p>
      </div>
      <div class="knapper kp-lagre"><button type="submit" class="knapp liten svart">Lagre</button><span class="mut liten" id="kp-status" role="status"></span></div>
    </form>`);
  const f = $('#kp-f'), status = $('#kp-status');
  f.addEventListener('input', () => { status.textContent = 'Ikke lagret'; });
  f.addEventListener('change', async e => {
    if (e.target.id === 'kp-fil' && e.target.files[0]) {
      status.textContent = 'Leser bildet …';
      try { ny.logo = await logoFraFil(e.target.files[0]); $('#kp-logo').innerHTML = forhand(); $('#kp-last').textContent = 'Bytt logo'; $('#kp-fjern').hidden = false; status.textContent = 'Ikke lagret'; }
      catch (x) { status.textContent = x.message; }
      e.target.value = '';
    }
  });
  $('#kp-fjern').addEventListener('click', e => {
    ny.logo = null;
    $('#kp-logo').innerHTML = forhand(); $('#kp-last').textContent = 'Last opp logo'; e.currentTarget.hidden = true;
    status.textContent = 'Ikke lagret';
  });
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(f)), b = $('[type=submit]', f);
    b.disabled = true; status.textContent = 'Lagrer …';
    try {
      const svar = await lagreProfil({ firma: v.firma, navn: v.navn, rolle: v.rolle, ...(ny.logo !== p.logo ? { logo: ny.logo } : {}), spurt: true });
      p = svar;
      status.textContent = 'Lagret';
    } catch (x) { status.textContent = x.message; }
    b.disabled = false;
  });
}
function tegnKonto(d, mitt) {
  // Abonnementene som gir tilgang, eller som har en betaling som har feilet
  const abo = (d.abonnementer || []).filter(a => a.tilgang || a.status === 'past_due');
  const aboHtml = a => {
    const pris = a.pris != null ? pengar(a.pris, a.valuta) : '';
    const per = a.plan === 'aar' ? 'i året eks. mva.' : a.plan === 'maaned' ? 'i måneden eks. mva.' : 'eks. mva.';
    const proeve = a.status === 'trialing', feilet = a.status === 'past_due';
    const merke = a.avsluttes || feilet ? 'rod' : 'gronn';
    const felt = [
      proeve && !a.avsluttes ? ['Første trekk', `${datoLang(a.proeve_til)}, når prøveperioden er over`] : null,
      a.status === 'active' && !a.avsluttes ? ['Neste trekk', datoLang(a.periode_slutt)] : null,
      a.avsluttes ? ['Tilgang til', datoLang(a.slutter)] : null,
      ['Gir tilgang til', 'Kløver Dashboard og Kløver MCP for Claude'],
      ['Følg opptil', a.pakke === 'pro' ? '2 000 selskaper' : '200 selskaper'],
    ].filter(Boolean);
    const knapper = !d.eier ? '' : a.avsluttes
      ? `<button type="button" class="knapp liten svart" data-fortsett="${esc(a.id)}">Fortsett abonnementet</button>`
      : `${feilet && d.portal ? `<button type="button" class="knapp liten svart" data-portal="kort">Oppdater kortet</button>` : ''}${!feilet ? '<a class="knapp liten" href="#/konto/pakke">Bytt pakke</a>' : ''}${d.portal && !feilet ? '<button type="button" class="knapp liten" data-portal="kort">Endre kort</button>' : ''}${a.pakke !== 'pro' && !harPro() && !feilet ? '<a class="knapp liten gul" href="#/konto/pakke/pro">Oppgrader til Pro</a>' : ''}`;
    // Oppsigelsen ligger i menyen bak de tre prikkene, ikke blant de vanlige knappene
    const mer = a.avsluttes || !d.eier ? '' : `<div class="abo-mer"><button type="button" class="abo-mer-k" data-abo-meny aria-haspopup="menu" aria-expanded="false" aria-controls="abo-meny-${esc(a.id)}" aria-label="Flere valg for abonnementet">${IKON.mer}</button>
        <div class="abo-meny" id="abo-meny-${esc(a.id)}" role="menu" aria-label="Flere valg" hidden><button type="button" role="menuitem" data-si-opp="${esc(a.id)}">Si opp abonnementet</button></div></div>`;
    return `<div class="abo">
      <div class="abo-topp"><b>${esc(aboNavn(a))}</b><span class="abo-h"><span class="merke ${merke}">${esc(statusAv(a))}</span>${mer}</span></div>
      ${pris ? `<p class="abo-pris">${pris} <span>${per}</span></p>` : ''}
      ${feilet ? '<p class="varsel">Siste betaling gikk ikke gjennom. Oppdater kortet for å beholde tilgangen.</p>' : ''}
      <dl class="felt">${felt.map(([t, v]) => `<div><dt>${t}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      ${knapper ? `<div class="knapper">${knapper}</div>` : ''}
      ${!d.eier ? '<p class="mut liten">Abonnementet styres av den som eier kontoen.</p>' : a.avsluttes ? '<p class="mut liten">Angrer du oppsigelsen, fortsetter abonnementet som før.</p>' : ''}
      <div class="bekreft" data-bekreft="${esc(a.id)}" hidden><p><b>Vil du si opp abonnementet?</b> ${proeve
        ? `Du har tilgang ut prøveperioden, til ${esc(datoLang(a.proeve_til))}, og ingenting blir trukket.`
        : `Du har tilgang til dashboardet og Claude ut perioden du har betalt for, til ${esc(datoLang(a.periode_slutt))}. Etter det stopper tilgangen.`}</p>
        <div class="knapper"><button type="button" class="knapp liten svart" data-ja="${esc(a.id)}">Ja, si opp</button><button type="button" class="knapp liten" data-avbryt>Avbryt</button></div></div>
    </div>`;
  };
  const kAbo = $('#k-abo');
  kAbo.innerHTML = `${velkommen ? `<section class="kort ok"><h2>Takk! Abonnementet er i gang.</h2><p>Du har nå tilgang til dashboardet og Kløver MCP for Claude. Koble Kløver til Claude med adressen på denne siden.</p></section>` : ''}${kort('Abonnement', d.abonnementer === null
    ? '<p class="varsel">Klarte ikke å hente abonnementet akkurat nå. Prøv igjen om litt.</p>'
    : abo.length ? `<div class="stabel liten-gap">${abo.map(aboHtml).join('')}</div>`
    : `<p class="tom">Du har ikke et aktivt abonnement.</p><a class="knapp gul" href="${ABO.maaned.url}">Velg abonnement</a>`)}`;
  velkommen = false;
  kAbo.onclick = async e => {
    const so = e.target.closest('[data-si-opp]'), ja = e.target.closest('[data-ja]'), nei = e.target.closest('[data-avbryt]');
    const fo = e.target.closest('[data-fortsett]'), po = e.target.closest('[data-portal]'), mk = e.target.closest('[data-abo-meny]');
    if (mk) { const apen = mk.getAttribute('aria-expanded') !== 'true'; lukkAboMeny(); if (apen) { mk.setAttribute('aria-expanded', 'true'); const m = document.getElementById(mk.getAttribute('aria-controls')); m.hidden = false; m.querySelector('[role=menuitem]').focus(); } }
    if (so) { lukkAboMeny(); const b = kAbo.querySelector(`[data-bekreft="${CSS.escape(so.dataset.siOpp)}"]`); b.hidden = false; b.querySelector('[data-avbryt]').focus(); }
    if (nei) nei.closest('.bekreft').hidden = true;
    const prov = async (knapp, tekst, fn) => {
      const for_ = knapp.textContent;
      knapp.disabled = true; knapp.textContent = tekst;
      try { await fn(); } catch (x) { knapp.disabled = false; knapp.textContent = for_; knapp.closest('.abo').insertAdjacentHTML('beforeend', `<p class="varsel">${esc(x.message)}</p>`); }
    };
    if (ja) await prov(ja, 'Sier opp …', () => endreAbo('/api/konto/si-opp', ja.dataset.ja));
    if (fo) await prov(fo, 'Fortsetter …', () => endreAbo('/api/konto/fortsett', fo.dataset.fortsett));
    if (po) await prov(po, 'Åpner …', () => tilPortal(po.dataset.portal, po.dataset.id));
  };
  tegnBrukere(mitt, d.epost);
  // Kvitteringene (bare for eieren av kontoen)
  const kv = d.kvitteringer, harProeve = abo.some(a => a.status === 'trialing' && !a.avsluttes);
  $('#k-kvitt').innerHTML = !d.eier ? '' : kort('Kvitteringer', kv === null
    ? '<p class="varsel">Klarte ikke å hente kvitteringene akkurat nå. Prøv igjen om litt.</p>'
    : kv?.length ? kvitteringerHtml(kv)
    : `<p class="tom">Ingen kvitteringer ennå.${harProeve ? ' Den første kommer når prøveperioden er over.' : ''}</p>`);
  if (d.portal) {
    $('#k-kvitt .kort').insertAdjacentHTML('beforeend', '<p class="kilde">Kvitteringene ligger også hos betalingsløsningen. <button type="button" class="lenkeknapp" data-portal="oversikt">Se alle betalinger</button></p>');
    $('#k-kvitt').onclick = e => { const b = e.target.closest('[data-portal]'); if (b) tilPortal('oversikt').catch(x => { b.insertAdjacentHTML('afterend', ` <span class="varsel">${esc(x.message)}</span>`); }); };
  }
  // Innloggede enheter: nettlesere i dashboardet og Claude-kontoer (høyst tre av hver)
  const naar = v => { const t = new Date(v), i = new Date(); const dager = Math.floor((new Date(i.toDateString()) - new Date(t.toDateString())) / 864e5); return dager <= 0 ? 'i dag' : dager === 1 ? 'i går' : datoLang(v); };
  const enh = d.enheter || [], kob = d.koblinger || [], maks = d.maks_enheter || 3;
  const kEnh = $('#k-enheter');
  kEnh.innerHTML = kort('Innloggede enheter', `<h3>Kløver Dashboard</h3>
    <div class="rader">${enh.map(e => `<div class="rad enkel"><span class="t"><b>${esc(e.enhet)}${e.denne ? ' <span class="merke gronn">Denne</span>' : ''}</b><span class="s">Sist brukt ${esc(naar(e.brukt))}</span></span><button type="button" class="knapp liten" data-enhet="${esc(e.id)}">Logg ut</button></div>`).join('') || '<p class="tom">Ingen.</p>'}</div>
    ${enh.some(e => !e.denne) ? '<button type="button" class="knapp liten" id="andre-ut">Logg ut på alle andre</button>' : ''}
    <h3>Claude</h3>
    <div class="rader">${kob.map(g => `<div class="rad enkel"><span class="t"><b>${esc(g.navn)}</b><span class="s">Koblet til ${esc(naar(g.opprettet))}</span></span><button type="button" class="knapp liten" data-kobling="${esc(g.id)}">Koble fra</button></div>`).join('') || '<p class="tom">Kløver er ikke koblet til Claude ennå.</p>'}</div>
    <p class="kilde">Du kan være innlogget i dashboardet på høyst ${maks} nettlesere og ha Kløver koblet til høyst ${maks} Claude-kontoer. Logger du inn på en ny, blir den eldste logget ut.</p>`);
  kEnh.onclick = async e => {
    const b = e.target.closest('[data-enhet],[data-kobling],#andre-ut');
    if (!b) return;
    b.disabled = true;
    const [sti, body] = b.dataset.enhet ? ['/api/konto/enhet', { id: b.dataset.enhet }] : b.dataset.kobling ? ['/api/konto/kobling', { id: b.dataset.kobling }] : ['/api/konto/andre-ut', {}];
    const r = await fetch(sti, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const svar = await r.json().catch(() => ({ feil: 'Uventet svar fra Kløver.' }));
    if (svar.innlogget === false) { minne.clear(); kontoLast = null; location.replace('/logg-inn'); return; }
    if (!r.ok) { b.disabled = false; kEnh.querySelector('.kilde').insertAdjacentHTML('beforebegin', `<p class="varsel">${esc(svar.feil || 'Noe gikk galt.')}</p>`); return; }
    kontoLast = Promise.resolve(svar);
    tegnKonto(svar, mitt);
  };
  // Bruken i dag
  const b = d.bruk || {};
  const pst_ = (x, m) => (m ? Math.min(100, x / m * 100) : 0);
  $('#k-bruk').innerHTML = kort('Bruk i dag', `${stolpe('Oppslag', `${nf.format(b.kall || 0)} av ${nf.format(b.maks_kall || 5000)}`, pst_(b.kall, b.maks_kall))}
    ${stolpe('Søk i hele registre', `${nf.format(b.tunge || 0)} av ${nf.format(b.maks_tunge || 300)}`, pst_(b.tunge, b.maks_tunge))}
    ${stolpe('Oppslag på personer', `${nf.format(b.personer || 0)} av ${nf.format(b.maks_personer || 300)}`, pst_(b.personer, b.maks_personer))}
    <p class="kilde">Gjelder dashboardet og Claude til sammen, og nullstilles ved midnatt.${d.pakke === 'pro' ? ' Hver bruker på kontoen har sine egne grenser.' : ''} Søk i hele registre er segmentering, topplister og kundelister. Oppslag på personer er søk etter personer, eierskap og verv.</p>`);
  // Claude-koblingen
  $('#k-claude').innerHTML = d.claude ? kort('Koble Kløver til Claude', `<p class="mut liten">Abonnementet gir også Kløver MCP for Claude. Legg til denne adressen som egen kobling i Claude, og logg inn med samme e-post (${esc(d.epost || '')}).</p>
    <div class="kode"><code id="mcp-url">${esc(d.claude)}</code><button type="button" class="knapp liten" id="kopier">Kopier</button></div>
    <a class="mer" href="${NETTSIDE}/#/claude?til=oppsett" target="_blank" rel="noopener">Se hvordan du gjør det →</a>`) : '';
  $('#kopier')?.addEventListener('click', async e => { try { await navigator.clipboard.writeText(d.claude); e.target.textContent = 'Kopiert'; } catch { /* ingen tilgang til utklippstavlen */ } });
  // Kontoen
  $('#k-konto').innerHTML = kort('Konto', `<dl class="felt"><div class="hel"><dt>E-post</dt><dd>${esc(d.epost || '')}</dd></div></dl>
    <div class="knapper"><button type="button" class="knapp liten" id="k-ut">${IKON.ut}Logg ut</button></div>
    <p class="kilde"><a href="${NETTSIDE}/#/vilkar" target="_blank" rel="noopener">Vilkår</a> · <a href="${NETTSIDE}/#/personvern" target="_blank" rel="noopener">Personvern</a> · <a href="${NETTSIDE}/#/angrerett" target="_blank" rel="noopener">Angrerett</a> · <a href="${NETTSIDE}/#/databehandleravtale" target="_blank" rel="noopener">Databehandleravtale</a></p>`);
  $('#k-ut').onclick = () => $('#ut').click();
}

// ---------- Brukerne på kontoen ----------
// Pro: eieren inviterer opptil to kolleger med e-postadressen, og de blir med når de logger inn med den
// (/api/konto/brukere, mcp/src/brukere.js). De deler kontoens data; navn, innlogginger, døgngrenser og e-posten med
// endringer har hver sine egne. De andre brukerne ser hvem som eier kontoen, og kan gå ut av den.
async function brukerApi(body) {
  const r = await fetch('/api/konto/brukere', body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const svar = await r.json().catch(() => ({ feil: 'Uventet svar fra Kløver.' }));
  if (!r.ok) throw new Error(svar.feil || 'Noe gikk galt.');
  return svar;
}
const forbokstav = (navn, epost) => (navn && initialer(navn)) || String(epost || '?')[0].toUpperCase();
async function gaUtAvKontoen(knapp) {
  if (!(await bekreft({ tittel: 'Gå ut av kontoen?', tekst: 'Du logges ut her og i Claude, og mister tilgangen til det dere deler. Du kan bli med igjen hvis du blir invitert på nytt.', ja: 'Gå ut av kontoen', fare: true }))) return;
  knapp.disabled = true;
  try {
    await brukerApi({ forlat: true });
    minne.clear(); kontoLast = null;
    location.replace('/logg-inn?ut=1');
  } catch (x) {
    knapp.disabled = false;
    knapp.closest('.knapper').insertAdjacentHTML('afterend', `<p class="varsel" role="alert">${esc(x.message)}</p>`);
  }
}
const sendtTekst = epost => `Invitasjonen er sendt til <b>${esc(epost)}</b>. Kommer den ikke i løpet av noen minutter, kan den ligge i søppelposten.`;
async function tegnBrukere(mitt, minEpost, d) {
  const boks = $('#k-brukere');
  if (!boks) return;
  if (!d) {
    try { d = await brukerApi(); } catch (e) { if (gjeldende(mitt)) boks.innerHTML = feilKort(e); return; }
  }
  if (!gjeldende(mitt) || !boks.isConnected) return;
  if (!d.eier) {
    const k = d.konto || {}, hvem = k.navn || k.epost || 'den som eier kontoen';
    boks.innerHTML = kort('Brukere', `<p>Du er med i Kløver-kontoen til <b>${esc(k.firma || hvem)}</b>${k.firma && (k.navn || k.epost) ? ` (${esc(k.navn || k.epost)})` : ''}.</p>
      <p class="mut liten">Dere deler overvåkingslisten, kundekontrollrapportene, de lagrede segmentene, firmanavnet og logoen. Abonnementet og brukerne styres av ${esc(hvem)}${k.navn && k.epost ? ` (${esc(k.epost)})` : ''}.</p>
      <div class="knapper"><button type="button" class="knapp liten" id="kb-forlat">Gå ut av kontoen</button></div>`);
    $('#kb-forlat').onclick = e => gaUtAvKontoen(e.currentTarget);
    return;
  }
  const liste = d.brukere || [], maks = d.maks || 3, ledig = maks - 1 - liste.length;
  // Basis uten brukere: hva Pro gir
  if (!d.pro && !liste.length) {
    boks.innerHTML = kort('Brukere', `<p class="mut">Med Pro kan tre personer bruke kontoen: du og to kolleger. Dere deler overvåkingslisten, kundekontrollrapportene og de lagrede segmentene, og hver logger inn med sin egen e-post.</p>
      <div class="knapper"><button type="button" class="knapp liten gul" data-pro="brukere">Inviter kolleger</button></div>`);
    return;
  }
  const status = b => (b.med ? `Med siden ${datoLang(b.akseptert)}${b.sist_inne ? ` · sist innlogget ${datoLang(b.sist_inne)}` : ''}` : `Invitert ${datoLang(b.invitert)}. Har ikke logget inn ennå.`);
  // Klassen er kb-rad, ikke bruker: .bruker er profilknappen nederst i sidemenyen
  const rad = b => `<div class="rad kb-rad"><span class="av pe">${esc(forbokstav(b.navn, b.epost))}</span>
      <span class="t"><span class="kb-navn"><b>${esc(b.navn || b.epost)}</b>${b.med ? '' : '<span class="merke">Invitert</span>'}</span><span class="s">${b.navn ? `${esc(b.epost)} · ` : ''}${esc(status(b))}</span>
      ${b.med ? '' : `<button type="button" class="lenkeknapp kb-igjen" data-igjen="${esc(b.epost)}">Send invitasjonen på nytt</button>`}</span>
      <button type="button" class="ikonknapp kb-fjern" data-fjern="${esc(b.epost)}" aria-label="${b.med ? 'Fjern' : 'Trekk tilbake invitasjonen til'} ${esc(b.navn || b.epost)}" title="${b.med ? 'Fjern' : 'Trekk tilbake'}">${IKON.slett}</button></div>`;
  const meg = `<div class="rad kb-rad"><span class="av pe">${esc(forbokstav($('#kp-f [name=navn]')?.value, minEpost))}</span>
      <span class="t"><span class="kb-navn"><b>Du</b><span class="merke gronn">Eier</span></span><span class="s">${esc(minEpost || '')}</span></span></div>`;
  boks.innerHTML = kort(`Brukere · ${1 + liste.length} av ${maks}`, `
    ${!d.pro ? '<p class="varsel">De andre brukerne har ikke tilgang med Basis. Bytt til Pro for å gi dem tilgang igjen.</p>' : ''}
    <div class="rader">${meg}${liste.map(rad).join('')}</div>
    ${d.pro && ledig > 0 ? `<form class="lagre kb-inviter" id="kb-f" novalidate><label class="sr" for="kb-epost">E-postadressen til kollegaen</label><input id="kb-epost" type="email" maxlength="254" placeholder="kollega@firma.no" autocomplete="off" spellcheck="false" required><button type="submit" class="knapp liten svart">Inviter</button></form>`
      : d.pro ? `<p class="mut liten">Alle de ${maks} plassene er i bruk. Fjern en bruker for å invitere en ny.</p>` : ''}
    <p class="kb-svar" role="status"></p>
    <p class="kilde">Kollegaen får en e-post med invitasjonen, og blir med ved å logge inn med den e-postadressen. Dere deler overvåkingslisten, kundekontrollrapportene, de lagrede segmentene, firmanavnet og logoen. Hver bruker har sitt eget navn, sine egne innlogginger og døgngrenser og sin egen e-post med endringer. Bare du kan endre abonnementet.</p>`);
  const svar = (tekst, feil) => { const p = $('.kb-svar', boks); p.className = `kb-svar ${feil ? 'varsel' : 'mut liten'}`; p.innerHTML = tekst; };
  $('#kb-f')?.addEventListener('submit', async e => {
    e.preventDefault();
    const felt = $('#kb-epost'), knapp = $('#kb-f button'), epost = felt.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(epost)) { svar('Skriv inn en gyldig e-postadresse.', true); felt.focus(); return; }
    knapp.disabled = true; knapp.textContent = 'Inviterer …';
    try {
      const ny = await brukerApi({ epost });
      tegnBrukere(mitt, minEpost, ny);
      svar(ny.varsel ? esc(ny.varsel) : sendtTekst(ny.sendt || epost), !!ny.varsel);
    } catch (x) {
      knapp.disabled = false; knapp.textContent = 'Inviter';
      svar(esc(x.message), true);
    }
  });
  boks.onclick = async e => {
    const igjen = e.target.closest('[data-igjen]');
    if (igjen) {
      igjen.disabled = true; igjen.textContent = 'Sender …';
      try {
        const ny = await brukerApi({ send: igjen.dataset.igjen });
        tegnBrukere(mitt, minEpost, ny);
        svar(ny.varsel ? esc(ny.varsel) : sendtTekst(ny.sendt || igjen.dataset.igjen), !!ny.varsel);
      } catch (y) { igjen.disabled = false; igjen.textContent = 'Send invitasjonen på nytt'; svar(esc(y.message), true); }
      return;
    }
    const b = e.target.closest('[data-fjern]');
    if (!b) return;
    const x = liste.find(y => y.epost === b.dataset.fjern), hvem = x?.navn || x?.epost || b.dataset.fjern;
    if (!(await bekreft(x?.med
      ? { tittel: `Fjerne ${hvem}?`, tekst: `${hvem} logges ut med en gang, her og i Claude, og mister tilgangen til kontoen. Det dere har lagret, blir liggende.`, ja: 'Fjern brukeren', fare: true }
      : { tittel: 'Trekke tilbake invitasjonen?', tekst: `Logger ${x?.epost || hvem} inn senere, blir adressen ikke med i kontoen.`, ja: 'Trekk tilbake', fare: true }))) return;
    b.disabled = true;
    try { tegnBrukere(mitt, minEpost, await brukerApi({ fjern: b.dataset.fjern })); } catch (y) { b.disabled = false; svar(esc(y.message), true); }
  };
}
// Med i en annen konto som ikke har Pro nå (eieren har byttet til Basis eller sagt opp)
async function utenTilgangMedlem(meg) {
  document.title = 'Kontoen har ikke Pro – Kløver Dashboard';
  const d = await brukerApi().catch(() => ({}));
  const k = d.konto || {}, hvem = k.navn || k.epost || 'den som eier kontoen';
  app.innerHTML = `<div class="inn"><main class="inn-hoved"><div class="inn-boks">
    <a class="logo" href="${NETTSIDE}/">${LOGO}Kløver <span class="merke">Dashboard</span></a>
    <div><h2>Kontoen har ikke Pro nå</h2><p class="mut ingress">Du er logget inn som ${esc(meg.epost || '')} og er med i Kløver-kontoen til ${esc(k.firma || hvem)}. Flere brukere er med i Pro, og kontoen har ikke Pro nå.</p></div>
    <p>Be ${esc(hvem)}${k.navn && k.epost ? ` (${esc(k.epost)})` : ''} om å bytte til Pro, så får du tilgang igjen. Vil du heller ha ditt eget abonnement, går du ut av kontoen først.</p>
    <div class="knapper"><button type="button" class="knapp svart" id="m-forlat">Gå ut av kontoen</button><button type="button" class="knapp" id="m-ut">Logg ut</button></div>
  </div></main></div>`;
  $('#m-forlat').onclick = e => gaUtAvKontoen(e.currentTarget);
  $('#m-ut').onclick = loggUt;
}

// ---------- Personen ----------
// Rader med et ikon, et navn og en linje under, mens de hentes
const skRaderAv = n => `<div class="rader" aria-busy="true">${Array.from({ length: n }, () => `<div class="rad">${sk('sk-av')}<span class="t">${sk('sk-navn')}${sk('sk-under')}</span></div>`).join('')}</div>`;
async function visPerson(id, mitt) {
  const vis = $('#vis');
  // Siden tegnes med en gang og fylles ovenfra: navnet og eierskapet, så vervene. Til da står skjelettet bare der navnet,
  // selskapene og vervene kommer.
  vis.innerHTML = `<div class="stabel">
    <h1>${sk('sk-h1')}</h1>
    <div class="sk-chips" aria-hidden="true">${sk('sk-chip')}${sk('sk-chip')}${sk('sk-chip')}</div>
    <div class="rutenett to"><section class="kort"><h2>Eierskap ${sk('sk-aar')}</h2>${skRaderAv(5)}</section>${kort('Verv', skRaderAv(5))}</div>
  </div>`;
  let d;
  try { d = await api('eierskap', { id }); } catch (e) { if (gjeldende(mitt)) vis.innerHTML = feilKort(e); return; }
  if (!gjeldende(mitt)) return;
  const p = d.eier || {};
  document.title = `${p.navn} – Kløver Dashboard`;
  if ($('#smule-sist')) $('#smule-sist').textContent = p.navn || 'Person';
  huskNylig(`#/person/${id}`, p.navn, [p.fodselsaar && `Født ${p.fodselsaar}`, p.sted].filter(Boolean).join(' · '), 'person');
  const eierskap = (d.selskaper || []).slice(0, 50).map(x => `<a class="rad" href="#/selskap/${esc(x.orgnr)}"><span class="av">${esc(initialer(x.navn))}</span><span class="t"><b>${esc(x.navn)}</b><span class="s">${esc(x.eierform)}</span></span><b>${pst(x.reell_andel_prosent)}</b></a>`).join('');
  vis.innerHTML = `<div class="stabel">
    <h1>${esc(p.navn)}</h1>
    <div class="chips">${p.fodselsaar ? `<span>Født ${esc(p.fodselsaar)}</span>` : ''}${p.sted ? `<span>${esc(p.sted)}</span>` : ''}${p.land ? `<span>${esc(p.land)}</span>` : ''}<span>Eier i ${nf.format(d.antall_selskaper_totalt || 0)} selskaper</span></div>
    <div class="rutenett to">${kort(`Eierskap ${d.aar || ''}`, eierskap ? `<div class="rader">${eierskap}</div>${d.flere ? `<p class="kilde">${esc(d.flere)}</p>` : ''}` : '<p class="tom">Ingen eierskap.</p>', { merknad: d.regel, kilde: d.kilde })}
      <div id="verv">${p.fodselsaar ? kort('Verv', skRaderAv(5)) : ''}</div></div>
  </div>`;
  if (!p.fodselsaar) return;
  const v = await api('verv', { navn: p.navn, fodselsaar: +p.fodselsaar }).catch(() => null);
  if (!gjeldende(mitt) || !$('#verv')) return;
  const verv = v?.verv?.length ? v.verv.map(x => `<a class="rad" href="#/selskap/${esc(x.orgnr)}"><span class="av">${esc(initialer(x.selskap))}</span><span class="t"><b>${esc(x.selskap)}</b><span class="s">${[x.rolle, x.form, x.kommune, x.status].filter(Boolean).map(esc).join(' · ')}</span></span></a>`).join('') : '';
  const nettverk = v?.nettverk?.length ? `<h3>Sitter oftest sammen med</h3><ul class="punkter">${v.nettverk.slice(0, 8).map(x => `<li>${esc(x.navn)}${x.fodselsaar ? ` <span class="mut">f. ${esc(x.fodselsaar)}</span>` : ''}: ${nf.format(x.felles_selskaper)} selskaper</li>`).join('')}</ul>` : '';
  $('#verv').innerHTML = kort(`Verv${v?.antall_verv ? ` (${nf.format(v.antall_verv)})` : ''}`, verv ? `<div class="rader">${verv}</div>${nettverk}` : `<p class="tom">${esc(v?.merknad || 'Fant ingen verv.')}</p>`, { kilde: v?.kilde });
}

// ---------- Start ----------
(async function start() {
  const q = new URLSearchParams(location.search);
  const feil = q.get('feil'), avbrutt = q.get('kjop') === 'avbrutt';
  // ?oppgrader=1: Basis-kunden trykket på Pro på kloverdata.no (/api/kjop). Oversikten med Pro-vinduet, der
  // «Oppgrader til Pro» går til siden «Bytt pakke».
  const oppgrader = q.get('oppgrader') === '1';
  velkommen = q.get('kjopt') === '1';
  if (q.toString()) history.replaceState(null, '', '/' + location.hash);
  const r = await fetch('/api/meg').catch(() => null);
  if (!r) { app.innerHTML = '<p class="laster">Fikk ikke kontakt med Kløver. Prøv igjen om litt.</p>'; return; }
  if (r.status === 401) { const d = await r.json().catch(() => ({})); visInnlogging(d.feil); return; }
  const meg = await r.json();
  minEier = meg.eier !== false;
  // Med i en annen konto som ikke har Pro nå: be eieren om Pro, eller gå ut av kontoen
  if (!meg.aktiv && !minEier) { utenTilgangMedlem(meg); return; }
  // Uten abonnement som gir tilgang: velg abonnement (også når kjøpet ble avbrutt)
  if (!meg.aktiv) { utenAbonnement(meg, avbrutt ? 'Kjøpet ble avbrutt. Ingenting er trukket.' : FEIL[feil]); return; }
  minPakke = meg.pakke || 'basis';
  visRamme(meg);
  try {
    const til = sessionStorage.getItem('kd-til');
    sessionStorage.removeItem('kd-til');
    if (til && /^#\/(selskap|person|overvaking)/.test(til) && !location.hash.replace(/^#\/?/, '')) history.replaceState(null, '', '/' + til);
  } catch { /* privat modus */ }
  window.addEventListener('hashchange', rute);
  rute();
  if (oppgrader && PRO_KLAR && !harPro()) proModal('konto');
  // Profilen: navnet i menyen, og spørsmålene første gang (ikke samtidig med Pro-vinduet)
  profilData().then(p => { visProfilNavn(p); if (!p.spurt && !document.querySelector('dialog[open]')) profilModal(p); }).catch(() => {});
})();
