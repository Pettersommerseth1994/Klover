'use strict';
/* Kløver – prototype. Åpne data fra Brønnøysundregistrene (NLOD) + eksempeldata for eierskap.
   Designsystem: hvitt papir, glass og Rav-meshen (Inter Tight, aksent #EA750D, se toppen av styles.css). */

// Adressen til Cloudflare-proxyen for Regnskapsregisteret (se proxy/). Tom = bruk lagret utdrag.
const PROXY = 'https://klover-proxy.klover.workers.dev';

// ---------- Hjelpere ----------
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
// Glidende markering (som i Claude): en «tommel» bak knappene flytter seg til den valgte (.on).
// Brukes av brytere (.seg) og seksjonsmenyen. Beholderen må ha data-thumb.
// Brytere som tegnes på nytt (samme side og samme aria-label), glir fra der tommelen var sist.
const glidSist = new Map();
function thumb(el) {
  if (!el || !el.isConnected) return;
  let th = el.querySelector(':scope > .thumb');
  const fresh = !th;
  if (fresh) { th = document.createElement('span'); th.className = 'thumb'; th.setAttribute('aria-hidden', 'true'); el.prepend(th); }
  const on = el.querySelector(':scope > .on');
  if (!on || !on.offsetWidth) { th.style.opacity = '0'; return; }
  const navn = el.getAttribute('aria-label'), key = navn ? `${location.hash.split('?')[0]}|${navn}` : null;
  // Målt med desimaler (offsetWidth og offsetLeft rundes til hele piksler, og i Safari ble tommelen da litt for bred og
  // stakk ut på høyre side). k tar høyde for at bryteren kan være skalert, for eksempel mens et vindu åpnes.
  const er = el.getBoundingClientRect(), r = on.getBoundingClientRect(), k = el.offsetWidth ? er.width / el.offsetWidth : 1;
  const pos = { w: r.width / k, h: r.height / k, x: (r.left - er.left) / k - el.clientLeft, y: (r.top - er.top) / k - el.clientTop };
  const sett = q => Object.assign(th.style, { opacity: '1', width: `${q.w}px`, height: `${q.h}px`, transform: `translate(${q.x}px,${q.y}px)` });
  if (fresh) {
    const fra = key && glidSist.get(key);
    th.style.transition = 'none';
    sett(fra || pos);
    void th.offsetWidth; th.style.transition = '';
    if (fra) sett(pos);
  } else sett(pos);
  if (key) glidSist.set(key, pos);
}
addEventListener('resize', () => $$('[data-thumb]').forEach(thumb));
document.fonts?.ready.then(() => $$('[data-thumb]').forEach(thumb));
// Alle pilleknapper glir som bryteren i megamenyen: brytere (.seg) og rekkene med valgknapper (.lists, .hn-chips).
// Nye får data-thumb automatisk. Tommelen flytter seg når valget endres (klassen .on), og plasseres på nytt når
// bryteren endrer størrelse eller blir synlig (for eksempel når en meny eller modal åpnes).
const GLID = '.seg, .lists, .hn-chips';
const glidRO = typeof ResizeObserver === 'function' ? new ResizeObserver(es => es.forEach(e => thumb(e.target))) : null;
const glidKjent = new WeakSet();
function glid(el) {
  if (!glidKjent.has(el)) { glidKjent.add(el); el.setAttribute('data-thumb', ''); glidRO?.observe(el); }
  thumb(el);
}
new MutationObserver(ms => {
  const nye = new Set();
  for (const m of ms) {
    if (m.type === 'attributes') { const f = m.target.parentElement; if (f && glidKjent.has(f)) nye.add(f); continue; }
    for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches(GLID)) nye.add(n); n.querySelectorAll(GLID).forEach(x => nye.add(x)); }
  }
  nye.forEach(glid);
}).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
$$(GLID).forEach(glid);
const V = $('#view');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = new Intl.NumberFormat('nb-NO');
const dec = (v, d = 1) => v.toLocaleString('nb-NO', { maximumFractionDigits: d });
function kr(v) {
  if (v == null || !isFinite(v)) return '–';
  const a = Math.abs(v);
  if (a >= 1e9) return dec(v / 1e9) + ' mrd. kr';
  if (a >= 1e6) return dec(v / 1e6) + ' mill. kr';
  return nf.format(Math.round(v)) + ' kr';
}
function krShort(v) {
  const a = Math.abs(v);
  if (a >= 1e9) return dec(v / 1e9) + ' mrd.';
  if (a >= 1e6) return dec(v / 1e6, a >= 1e8 ? 0 : 1) + ' mill.';
  if (a >= 1e4) return dec(v / 1e3, 0) + ' k';
  return nf.format(Math.round(v));
}
const pc = (v, d = 1) => (v == null || !isFinite(v) ? '–' : dec(v, d) + ' %');
const sgn = v => (v == null || !isFinite(v) ? '–' : (v > 0 ? '+' : v < 0 ? '−' : '') + dec(Math.abs(v), 1) + ' %');
const chg = (a, b) => (a != null && b ? (a - b) / Math.abs(b) * 100 : null);
// Skrå pil med strek: opp til høyre for økning, ned til høyre for nedgang
const trend = up => `<svg class="ar" viewBox="0 0 12 12" aria-hidden="true"><path d="${up ? 'M3 9 9 3M4 3h5v5' : 'M3 3l6 6M9 4v5H4'}"/></svg>`;
const arrow = v => (v == null ? '' : `<span class="${v >= 0 ? 'up' : 'dn'}">${trend(v >= 0)}${dec(Math.abs(v), 1)} %</span>`);
const fmtOrg = o => String(o).replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3');
const fmtDate = d => (d ? d.slice(0, 10).split('-').reverse().join('.') : '');
const UP = new Set(['II', 'III', 'AS', 'ASA', 'ANS', 'DA', 'SA', 'BA', 'NUF', 'KS', 'IKS', 'A/S', 'HF', 'IL', 'BKS', 'BDO', 'SMN', 'DNB', 'DNV', 'OBOS', 'IBM']);
const SMALL = new Set(['og', 'i', 'av', 'for', 'på', 'til', 'med', 'fra', 'von', 'van', 'der', 'den', 'de', 'la', 'du']);
// Pene navn fra STORE BOKSTAVER: «NÆRINGS- OG FISKERIDEPARTEMENTET» → «Nærings- og Fiskeridepartementet», «N.A.» beholdes
const nice = n => String(n || '').toLowerCase().split(' ').map((w, i) => (UP.has(w.toUpperCase().replace(/,$/, '')) || (w.length <= 4 && /^[^aeiouyæøå\d]+$/.test(w)) || /^(\p{L}\.)+\p{L}?\.?,?$/u.test(w) ? w.toUpperCase()
  : i > 0 && SMALL.has(w) ? w : w.replace(/(^|[-/(])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()))).join(' ');
const ini = n => String(n || '').replace(/\b(AS|ASA|A\/S)\b/gi, '').trim().split(/\s+/).filter(w => /^[\p{L}\d]/u.test(w)).slice(0, 2).map(w => w[0]).join('').toUpperCase();
const first = n => String(n).split(' ')[0];
const sleep = ms => new Promise(r => setTimeout(r, ms));
let timers = [];
const every = (fn, ms) => timers.push(setInterval(fn, ms));

// ---------- API ----------
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const getJSON = u => fetch(u, { headers: { Accept: 'application/json' } }).then(r => (r.ok ? r.json() : null)).catch(() => null);
async function api(p) {
  if (LOCAL) return getJSON('/api/' + p);
  const m = p.match(/^regnskapsregisteret\/regnskap\/(\d{9})$/);
  if (m) {
    if (PROXY) {
      try { const r = await fetch(`${PROXY}/regnskap/${m[1]}`); if (r.ok) return await r.json(); if (r.status === 404) return []; } catch (e) { /* faller tilbake */ }
    }
    // Registeret svarer ikke: lagret kopi for selskapene i topplistene, merket så kildelinjen kan si det
    const lagret = await getJSON(`data/regnskap/${m[1]}.json`);
    if (lagret) { lagret.lagret = true; return lagret; }
    return { mangler: true };
  }
  return getJSON('https://data.brreg.no/' + p);
}

// ---------- Ikoner og illustrasjoner ----------
const P = {
  // Fra rebrand-prototypen: skjold med hake, søyler, bjelle, gangetegn og stjerne
  skjold: '<path d="M12 3.5 19 6v5.5c0 4.4-3 7.6-7 9-4-1.4-7-4.6-7-9V6z"/><path d="m9 12 2.2 2.2L15.5 10"/>', graf: '<path d="M4 20h16M7 16v-4M11.5 16V7M16 16v-6"/>',
  bjelle: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10.5 20a1.8 1.8 0 0 0 3 0"/>', gange: '<circle cx="8" cy="8" r="3"/><circle cx="16" cy="16" r="3"/><path d="M18 6 6 18"/>',
  stjerne: '<path d="M12 3.5c.4 4.6 3.9 8.1 8.5 8.5-4.6.4-8.1 3.9-8.5 8.5-.4-4.6-3.9-8.1-8.5-8.5 4.6-.4 8.1-3.9 8.5-8.5z"/>',
  pluss: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  gave: '<rect x="3.5" y="8" width="17" height="4" rx="1"/><path d="M5 12v7.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V12M12 8v12.5M12 8C10.5 4 7 3.5 7 6s3.5 2 5 2m0 0c1.5-4 5-4.5 5-2s-3.5 2-5 2"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', right: '<path d="m9 18 6-6-6-6"/>', pluss: '<path d="M12 5v14M5 12h14"/>', bygg: '<path d="M4 20V6.5L12 3l8 3.5V20"/><path d="M9 20v-5h6v5M8 9.5h.01M12 9.5h.01M16 9.5h.01"/>', left: '<path d="m15 18-6-6 6-6"/>',
  ext: '<path d="M7 17 17 7M8 7h9v9"/>', dok: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>', mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 7 8.5 6 8.5-6"/>',
  phone: '<path d="M6 3h3l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v3a2 2 0 0 1-2 2C10.7 20 4 13.3 4 5a2 2 0 0 1 2-2"/>', arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>', copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/>',
  filter: '<path d="M3 5h18M6 12h12M10 19h4"/>', user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.5-7 8-7s8 3 8 7"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', check: '<path d="m5 12 5 5L20 7"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>', chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  tree: '<rect x="9" y="2" width="6" height="5" rx="1"/><rect x="2" y="17" width="6" height="5" rx="1"/><rect x="16" y="17" width="6" height="5" rx="1"/><path d="M12 7v5M5 17v-3h14v3"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-4 3-6 7-6s7 2 7 6"/><path d="M16 4a3.5 3.5 0 0 1 0 7M22 20c0-3-1.5-5-4-5.7"/>', down: '<path d="m6 9 6 6 6-6"/>',
  kunder: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8.5 7V5.5A1.5 1.5 0 0 1 10 4h4a1.5 1.5 0 0 1 1.5 1.5V7"/><path d="M3 12.5h18"/>',
  kort: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/>', plugg: '<path d="M9 2v5M15 2v5M6 7h12v4a6 6 0 0 1-12 0zM12 17v5"/>',
  sted: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0C18.5 15.4 12 21 12 21z"/><circle cx="12" cy="10" r="2.4"/>',
  las: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>', prat: '<path d="M21 12a8 8 0 0 1-11.8 7L4 20l1.1-4.4A8 8 0 1 1 21 12z"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
};
const ic = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${P[n] || ''}</svg>`;

// Tallene på forsiden: postene som ruller forbi i regnskapskortet, kommunene som sammenlignes og selskapene søkefeltet skriver.
// Antallene og stedene hentes fra Enhetsregisteret når siden åpnes. Navnene her vises bare om registeret ikke svarer.
const TL_POSTER = ['Driftsinntekter · Varekostnad · Lønnskostnader · Avskrivninger · Driftsresultat · Finansinntekter · ',
  'Årsresultat · Utbytte · Egenkapital · Sum eiendeler · Kortsiktig gjeld · Langsiktig gjeld · ',
  'Bankinnskudd · Kundefordringer · Varelager · Skattekostnad · Revisors beretning · Noter · '];
const TL_KOMMUNER = [['0301', 'Oslo'], ['4601', 'Bergen'], ['5001', 'Trondheim']];
const TL_EKS = [['923609016', 'Equinor ASA'], ['964118191', 'Mowi ASA'], ['947942638', 'Tine SA'], ['943753709', 'Kongsberg Gruppen ASA'], ['937901003', 'Sparebank 1 SMN'], ['982463718', 'Telenor ASA']];
const STAR = '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 4 37 32 32 60 27 32Z"/><path d="M32 4 37 32 32 60 27 32Z" transform="rotate(90 32 32)"/></svg>';
const twinkles = pts => pts.map(([x, y, s, d]) => `<span class="tw" style="left:${x}%;top:${y}%;--s:${s}px;animation-delay:${d}s" aria-hidden="true">${STAR}</span>`).join('');

// Stjernefelt (samme tegneprimitiv som Stetinden)
const RM = matchMedia('(prefers-reduced-motion:reduce)').matches, G = '#D9D4CE', O = '#F3A62B';
function star(cx, x, y, r, c) {
  const L = r * 2.3, w = L * .2; cx.fillStyle = c; cx.beginPath();
  cx.moveTo(x, y - L); cx.lineTo(x + w, y); cx.lineTo(x, y + L); cx.lineTo(x - w, y); cx.closePath();
  cx.moveTo(x - L, y); cx.lineTo(x, y - w); cx.lineTo(x + L, y); cx.lineTo(x, y + w); cx.closePath(); cx.fill();
}
const hs = (x, y) => { const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return n - Math.floor(n); };
let FIELDS = [];
function mountCanvas(cv, draw) {
  const f = { cv, cx: cv.getContext('2d'), W: 0, H: 0, mx: null, my: null, vis: true, draw };
  f.size = () => { const D = Math.min(2, devicePixelRatio || 1); f.W = cv.clientWidth; f.H = cv.clientHeight; cv.width = f.W * D; cv.height = f.H * D; f.cx.setTransform(D, 0, 0, D, 0, 0); f.init?.(); };
  const host = cv.parentElement;
  host.addEventListener('pointermove', e => { if (e.pointerType !== 'mouse') return; const r = cv.getBoundingClientRect(); f.mx = e.clientX - r.left; f.my = e.clientY - r.top; });
  host.addEventListener('pointerleave', () => { f.mx = f.my = null; });
  new IntersectionObserver(e => { f.vis = e[0].isIntersecting; }).observe(cv);
  FIELDS.push(f);
  return f;
}
function starField(cv, { mode = 'follow', sp = 12, mouse = true } = {}) {
  const f = mountCanvas(cv, t => {
    const { cx, W, H } = f; cx.clearRect(0, 0, W, H);
    if (mode === 'follow') {
      const px = f.mx ?? W * .6 + Math.cos(t * .7) * W * .3, py = f.my ?? H * .55 + Math.sin(t * 1.1) * H * .3;
      for (let y = sp / 2; y < H; y += sp) for (let x = sp / 2; x < W; x += sp) {
        const k = Math.exp(-((x - px) ** 2 + (y - py) ** 2) / (2 * 80 * 80)), amb = .5 + .5 * Math.sin(t + x * .02 + y * .03);
        star(cx, x, y, .55 + amb * .3 + k * 1.9, k > .35 ? O : G);
      }
    } else {
      for (let y = sp / 2; y < H; y += sp) for (let x = sp / 2; x < W; x += sp) {
        const h = hs(x, y); let r = .45 + (Math.sin(t * 1.3 + y * .045 + x * .008) + 1) * .6, col = G;
        if (h > .985 && Math.sin(t * 3 + h * 90) > .85) { r = 1.8; col = O; }
        if (mouse && f.mx != null) { const k = Math.exp(-((x - f.mx) ** 2 + (y - f.my) ** 2) / (2 * 70 * 70)); r += k * 1.4; if (k > .4) col = O; }
        star(cx, x, y, r, col);
      }
    }
  });
  f.size(); if (RM) f.draw(2);
  return f;
}
addEventListener('resize', () => FIELDS.forEach(f => f.size()));
if (!RM) (function loop(ms) { const t = ms / 1000; FIELDS = FIELDS.filter(f => f.cv.isConnected); FIELDS.forEach(f => f.vis && f.draw(t)); requestAnimationFrame(loop); })(0);

// Tall som skal stå på én linje (nøkkeltallene på selskapssiden). Skriften i hele gruppen krympes like mye, til det
// lengste tallet får plass, så kortene ser like ut. Kjøres igjen når vinduet endrer størrelse.
function enLinje(els) {
  if (!els.length) return;
  els.forEach(el => { el.style.fontSize = ''; });
  const f = Math.max(...els.map(el => el.scrollWidth / Math.max(1, el.clientWidth)));
  if (f > 1) { const px = parseFloat(getComputedStyle(els[0]).fontSize) / f * .98; els.forEach(el => { el.style.fontSize = `${px.toFixed(1)}px`; }); }
}

// ---------- Avsløring ved scroll og tellere ----------
let io;
function reveal(root = document) {
  io ??= new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return;
    const el = e.target; el.classList.add('in'); io.unobserve(el);
    const sp = $('[data-n]:not(.fn)', el);
    if (sp) { const N = +sp.dataset.n, t0 = performance.now(); (function f(t) { const p = Math.min(1, (t - t0) / 2200), e2 = 1 - Math.pow(1 - p, 3); sp.textContent = nf.format(Math.round(N * e2)); if (p < 1) requestAnimationFrame(f); })(t0); }
  }), { threshold: .12 });
  $$('.rv,.lab,.kpi-big', root).forEach(el => io.observe(el));
}

// ---------- Tooltips ----------
const TIP = $('#tip');
let tipEl = null;
function tipShow(el) {
  const t = el.dataset.tip; if (!t) return;
  TIP.innerHTML = (el.dataset.tipT ? `<b>${esc(el.dataset.tipT)}</b>` : '') + esc(t).replace(/\n/g, '<br>');
  TIP.classList.add('on'); tipEl = el; el.setAttribute('aria-describedby', 'tip');
  const r = el.getBoundingClientRect(), w = TIP.offsetWidth, h = TIP.offsetHeight;
  let x = r.left + r.width / 2 - w / 2; x = Math.max(8, Math.min(innerWidth - w - 8, x));
  let y = r.top - h - 10; if (y < 70) y = r.bottom + 10;
  TIP.style.left = x + 'px'; TIP.style.top = y + 'px';
}
function tipHide() { tipPinned = false; TIP.classList.remove('on'); if (tipEl) { tipEl.removeAttribute('aria-describedby'); if (tipEl.matches('.info')) tipEl.setAttribute('aria-expanded', 'false'); } tipEl = null; }
let tipPinned = false; // åpnet med klikk/trykk – blir stående til man klikker et annet sted
document.addEventListener('pointerover', e => {
  if (e.pointerType === 'touch' || tipPinned) return;
  const t = e.target.closest?.('[data-tip]');
  if (t && t !== tipEl) tipShow(t); else if (!t && tipEl) tipHide();
});
document.addEventListener('focusin', e => { const t = e.target.closest?.('[data-tip]'); if (t && !tipPinned) tipShow(t); });
document.addEventListener('focusout', () => { if (!tipPinned) tipHide(); });
document.addEventListener('click', e => {
  const t = e.target.closest('button.info');
  if (t) {
    e.preventDefault();
    if (tipPinned && tipEl === t) { tipPinned = false; tipHide(); return; }
    tipPinned = false; tipShow(t); tipPinned = true; t.setAttribute('aria-expanded', 'true');
  } else if (tipEl && !e.target.closest('[data-tip]')) { tipPinned = false; tipHide(); }
});
addEventListener('scroll', () => { if (tipEl) { tipPinned = false; tipHide(); } }, { passive: true });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && tipEl) { tipPinned = false; tipHide(); } });

// Forklaringer (som Proff sine «i»-ikoner)
const GL = {
  salg: 'Inntekter fra salg av varer og tjenester i selskapets vanlige virksomhet.',
  rev: 'Alle inntekter fra den ordinære driften: salgsinntekter pluss andre driftsinntekter, som leieinntekter og gevinst ved salg av driftsmidler. Ofte kalt omsetning.',
  wage: 'Lønn, feriepenger, arbeidsgiveravgift, pensjon og andre ytelser til de ansatte.',
  cost: 'Alle kostnader knyttet til driften: varekjøp, lønn, avskrivninger og andre driftskostnader.',
  op: 'Driftsinntekter minus driftskostnader. Viser hva selskapet tjener på selve driften, før renter, finansposter og skatt.',
  finInn: 'Renteinntekter, utbytte fra andre selskaper, valutagevinster og lignende.',
  finKost: 'Rentekostnader på lån, valutatap og nedskrivning av finansielle eiendeler.',
  pre: 'Driftsresultat pluss netto finansposter. Det selskapet tjente før skatten er trukket fra.',
  tax: 'Beregnet skatt på årets resultat, inkludert endring i utsatt skatt. Er ikke nødvendigvis det som faktisk ble betalt i året.',
  net: 'Bunnlinja: det som er igjen etter alle kostnader og skatt. Kan deles ut som utbytte eller beholdes i selskapet.',
  anlegg: 'Eiendeler som skal brukes over lang tid, som bygninger, maskiner, programvare og langsiktige investeringer.',
  varer: 'Verdien av varelageret: råvarer, varer under arbeid og ferdigvarer.',
  fordr: 'Penger selskapet har til gode, for eksempel fra kunder som ikke har betalt ennå.',
  bank: 'Penger på konto og i kasse ved årsslutt.',
  omlop: 'Eiendeler som ventes brukt eller gjort om til penger innen ett år: varer, fordringer og kontanter.',
  ass: 'Alt selskapet eier til sammen. Er alltid lik summen av egenkapital og gjeld.',
  innskutt: 'Penger eierne har skutt inn i selskapet, som aksjekapital og overkurs.',
  opptjent: 'Overskudd som er tjent opp over tid og holdt tilbake i selskapet, eller tap som har spist av egenkapitalen.',
  eq: 'Eiernes del av selskapet: innskutt pluss opptjent egenkapital. Det som ville vært igjen om all gjeld ble betalt.',
  lang: 'Gjeld som forfaller om mer enn ett år, for eksempel banklån og obligasjoner.',
  kort: 'Gjeld som forfaller innen ett år: leverandørgjeld, skyldige avgifter, betalbar skatt og avsatt utbytte.',
  gjeld: 'Langsiktig og kortsiktig gjeld til sammen.',
  r_margin: 'Driftsresultat delt på driftsinntekter. Hvor mange øre av hver krone i omsetning som blir igjen fra driften.',
  r_nm: 'Årsresultat delt på driftsinntekter. Hvor mye av omsetningen som blir igjen helt nederst.',
  r_ek: 'Egenkapital delt på sum eiendeler. Et mål på hvor godt selskapet tåler tap. Over 30 % regnes ofte som solid.',
  r_tkr: '(Resultat før skatt + finanskostnader) delt på sum eiendeler. Hvor godt selskapet forrenter alt det eier, uansett hvordan det er finansiert.',
  r_ekr: 'Årsresultat delt på egenkapital. Avkastningen eierne får på pengene som står i selskapet.',
  r_lik: 'Omløpsmidler delt på kortsiktig gjeld. Over 1 betyr at kortsiktig gjeld kan dekkes av eiendeler som snart blir penger. Ofte ønsker man over 1,5.',
  r_lonn: 'Hvor stor del av driftsinntektene som går til lønn og andre personalkostnader.',
  ope: 'Driftsinntektene delt på antall ansatte. Antall ansatte er det Enhetsregisteret oppgir i dag, så for tidligere år er det dagens antall som er brukt.',
};
const info = (k, title) => (GL[k] ? `<button class="info" type="button" aria-label="Hva betyr ${esc(title)}?" aria-expanded="false" data-tip-t="${esc(title)}" data-tip="${esc(GL[k])}">i</button>` : '');

// ---------- Data ----------
let OWN, TMETA;
// Topplistene hentes fra databasen bak Workeren. Lokalt kjøres Workeren med «npx wrangler dev -c proxy/wrangler.toml».
const TOPP_API = LOCAL ? 'http://localhost:8787' : PROXY;
const loadMeta = async () => {
  if (!TMETA) { TMETA = await getJSON('data/topp-meta.json'); TMETA?.kommuner.sort((a, b) => a[1].localeCompare(b[1], 'nb')); }
  return TMETA;
};
const kommuneNavn = knr => TMETA?.kommuner.find(k => k[0] === knr)?.[1] || knr;
// Årene i topplistene, nyeste først. Databasen tar vare på år som Brønnøysund ikke lenger gir ut, og et nytt år kommer
// med etter hvert som regnskapene leveres. Bare år med mange nok selskaper til at listene gir mening, vises.
const toppAar = () => {
  const ar = Object.entries(TMETA?.per_år || {}).filter(([, n]) => n >= 50000).map(([y]) => y).sort().reverse();
  return ar.length ? ar : ['2025', '2024', '2023'];
};
const loadOwn = async () => (OWN ??= await fetch('data/ownership.json').then(r => r.json()));
const E = id => OWN.enheter[id];
const ownersOf = id => OWN.eierskap.filter(e => e.selskap === id);
const holdingsOf = id => OWN.eierskap.filter(e => e.eier === id);
const entHref = id => (E(id)?.type === 'person' ? `#/person/${id}` : `#/selskap/${id}`);
function ultimate(id, mult = 1, chain = [], seen = new Set([id])) {
  const out = [];
  for (const e of ownersOf(id)) {
    if (seen.has(e.eier)) continue;
    const m = mult * e.andel / 100, ch = [...chain, e];
    if (E(e.eier)?.type === 'person') out.push({ person: e.eier, pct: m * 100, chain: ch });
    else out.push(...ultimate(e.eier, m, ch, new Set([...seen, e.eier])));
  }
  return out;
}
function groupUltimate(id) {
  const g = new Map();
  for (const u of ultimate(id)) { const x = g.get(u.person) || { person: u.person, pct: 0, paths: [] }; x.pct += u.pct; x.paths.push(u); g.set(u.person, x); }
  return [...g.values()].sort((a, b) => b.pct - a.pct);
}
function buildTree(id, mult = 1, chain = [], seen = new Set([id])) {
  return holdingsOf(id).filter(e => !seen.has(e.selskap)).map(e => {
    const m = mult * e.andel / 100, name = E(e.selskap).navn, ch = [...chain, { selskap: e.selskap, andel: e.andel, name }];
    return { id: e.selskap, name, andel: e.andel, eff: m * 100, chain: ch, kids: buildTree(e.selskap, m, ch, new Set([...seen, e.selskap])) };
  });
}

// ---------- Aksjonærregisteret (eierdatabasen bak Workeren, se proxy/worker.js) ----------
// Svarer ikke Workeren (databasen er ikke koblet til), brukes eksempeldataene.
// Lokalt: «npx wrangler dev -c proxy/wrangler.dev.toml», med dataene importert som beskrevet i scripts/bygg_eierdatabase.py.
const REG_API = LOCAL ? 'http://localhost:8787' : PROXY;
const REG = { meta: undefined, metaP: null, own: new Map(), ult: new Map(), hold: new Map(), sok: new Map() };
// Feiler oppslaget (nett, eller for mange oppslag), prøves det igjen neste gang i stedet for å huskes som «ingen data»
async function regMeta() {
  if (!REG.metaP) {
    REG.metaP = getJSON(`${REG_API}/eiere/meta`).then(d => { REG.meta = d; if (!d) setTimeout(() => { REG.metaP = null; }, 15000); return d; });
  }
  return REG.metaP;
}
// Et oppslag på eierskap gir også postene nedover i kjeden; de huskes, så eiertreet kan bygges uten nye kall
function regGet(kind, id) {
  const m = kind === 'eiere' ? REG.own : REG.hold;
  if (!m.has(id)) {
    m.set(id, getJSON(`${REG_API}/${kind}/${id}`).then(d => {
      if (!d) { m.delete(id); return null; } // feil eller for mange oppslag: prøv igjen neste gang
      for (const [k, v] of Object.entries(d.recs || {})) if (k !== id && !m.has(k)) m.set(k, Promise.resolve(v));
      return d?.recs?.[id] || null;
    }));
  }
  return m.get(id);
}
const isRegKey = k => /^[pf][0-9a-f]{12}$/.test(k);
const regOwners = org => regGet('eiere', org);
const regHold = key => regGet('eierskap', key);
const normTok = s => String(s || '').toLowerCase().replace(/[^a-zæøåäöü0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
// Personsøk i Workeren: trenger minst tre tegn i ett av ordene
async function regSearchPeople(q, max = 6) {
  const toks = normTok(q);
  if (!toks.some(t => t.length >= 3) || !(await regMeta())) return [];
  const k = `${toks.join(' ')}|${max}`;
  if (!REG.sok.has(k)) REG.sok.set(k, getJSON(`${REG_API}/personsok?${new URLSearchParams({ q: toks.join(' '), n: max })}`).then(d => {
    if (!Array.isArray(d)) { REG.sok.delete(k); return []; }
    return d;
  }));
  return REG.sok.get(k);
}
const regPersonItem = r => ({ sec: 'Personer', href: `#/person/${r[0]}`, title: nice(r[1]), kind: 'pe',
  sub: [r[2] && `Født ${r[2]}`, nice(r[3] || ''), `Eier i ${r[4]} selskap${r[4] === 1 ? '' : 'er'}`].filter(Boolean).join(' · ') });
const ownerHref = (t, id, org) => (t === 'c' && id !== org ? `#/selskap/${id}` : t === 'p' || t === 'f' ? `#/person/${id}` : '');
// Navnet på raden som samler eierne som ikke står i listen. til er antallet i listen som regnes med i samleraden.
const andreEiere = (a, til = 0) => {
  const n = (a?.n || 0) + til;
  return a?.x ? `${nf.format(a.x)} andre aksjonærer${n ? ' og flere' : ''}` : n ? `${a?.flere ? 'Mer enn ' : ''}${nf.format(n)} ${n === 1 ? 'annen eier' : 'andre eiere'}` : 'Andre eiere';
};
// Endelige eiere: regnes ut i Workeren (endeligeEiere i proxy/eierdata.js), gjennom alle ledd til det ender i et navn
// uten egne aksjonærer i registeret. De 100 største kommer hver for seg, resten samlet.
async function regUltimate(org) {
  if (!REG.ult.has(org)) REG.ult.set(org, getJSON(`${REG_API}/endelige/${org}`).then(d => {
    if (!d?.eiere) { REG.ult.delete(org); return []; } // feil eller for mange oppslag: prøv igjen neste gang
    const eiere = d.eiere.map(e => ({ key: e.t + e.id, type: e.t === 's' ? 'self' : e.t, pct: e.p, href: ownerHref(e.t, e.id, org), veier: e.av,
      name: e.t === 's' ? 'Egne aksjer' : e.t === 'h' ? 'Skjult person' : nice(e.n), paths: e.veier.map(v => ({ pct: v.p, via: v.via.map(nice) })) }));
    return d.andre ? [...eiere, { key: '_rest', type: 'rest', name: andreEiere(d.andre), andre: d.andre, pct: d.andre.p, paths: [], href: '' }] : eiere;
  }));
  return REG.ult.get(org);
}
// Eiertre nedover fra en person eller et selskap
// Regel for store eiertrær: vi går ikke videre ned i allmennaksjeselskaper (ASA, som regel børsnoterte) eller i selskaper
// der personen eier under 1 %. Datterselskapene der er selskapets virksomhet, ikke personens eierskap, og kan bli hundrevis.
// Selskapet vises, med antallet datterselskaper som ikke er tatt med.
const TREE_MIN = 1;
const isAsa = n => /\bASA$/i.test(String(n || '').trim());
async function regTree(key) {
  let budget = 150;
  const build = async (id, mult, chain, seen, depth) => {
    const h = await regHold(id);
    if (!h) return [];
    const out = [];
    for (const x of h.h) {
      if (seen.has(x[0])) continue;
      const m = mult * x[3] / 100, name = nice(x[1]), ch = [...chain, { selskap: x[0], andel: x[3], name }];
      let kids = [], hidden = 0, why = '';
      const stop = isAsa(x[1]) ? 'asa' : m * 100 < TREE_MIN ? 'liten' : '';
      if (stop) { hidden = (await regHold(x[0]))?.n || 0; if (hidden) why = stop; }
      else if (depth < 6 && budget > 0) { budget--; kids = await build(x[0], m, ch, new Set([...seen, x[0]]), depth + 1); }
      out.push({ id: x[0], name, andel: x[3], eff: m * 100, chain: ch, kids, hidden, why });
    }
    return out.sort((a, b) => b.eff - a.eff);
  };
  return build(key, 1, [], new Set([key]), 0);
}
// Felles eierstruktur for selskapssiden – ekte register lokalt, ellers eksempeldata
async function ownership(id) {
  if (!id.startsWith('d-') && await regMeta()) {
    const [rec, hold, ult] = await Promise.all([regOwners(id), regHold(id), regUltimate(id)]);
    const base = { src: 'reg', year: REG.meta.år, prevYear: REG.meta.tidligere?.[0] };
    if (!rec && !hold) return { ...base, none: true, direct: [], ult: [], holds: [] };
    return { ...base, total: rec?.t, rest: rec?.x,
      direct: (rec?.o || []).map(o => ({ type: o[1] === id ? 'self' : o[0], id: o[1], name: o[1] === id ? 'Egne aksjer' : o[0] === 'h' ? 'Skjult person' : nice(o[2]), yr: o[3], place: o[0] === 'f' ? o[4] : nice(o[4] || ''), shares: o[5], pct: o[6], prev: o[7], href: ownerHref(o[0], o[1], id) })),
      ult,
      // Egne aksjer står blant eierne, så selskapet selv er ikke med blant selskapene det eier
      holds: (hold?.h || []).filter(h => h[0] !== id).map(h => ({ id: h[0], name: nice(h[1]), shares: h[2], pct: h[3], href: `#/selskap/${h[0]}` })), holdsN: (hold?.n || 0) - ((hold?.h || []).some(h => h[0] === id) ? 1 : 0) };
  }
  await loadOwn();
  const ent = E(id), direct = ownersOf(id).sort((a, b) => b.andel - a.andel), holds = holdingsOf(id);
  if (!direct.length && !holds.length) return { src: null, direct: [], ult: [], holds: [] };
  return { src: 'demo',
    direct: direct.map(e => ({ type: E(e.eier).type === 'person' ? 'p' : 'c', id: e.eier, name: E(e.eier).navn, shares: ent?.aksjer ? Math.round(ent.aksjer * e.andel / 100) : null, pct: e.andel, href: entHref(e.eier) })),
    ult: groupUltimate(id).map(u => ({ key: u.person, name: E(u.person).navn, type: 'p', pct: u.pct, href: `#/person/${u.person}`, paths: u.paths.map(p => ({ pct: p.pct, via: p.chain.slice(0, -1).map(e => E(e.eier).navn).reverse() })) })),
    holds: holds.map(e => ({ id: e.selskap, name: E(e.selskap).navn, pct: e.andel, href: `#/selskap/${e.selskap}` })), holdsN: holds.length };
}
// Kobler styremedlemmer og ledere til personsidene deres (navn + fødselsår)
async function roleLinksFor(ro) {
  const links = new Map();
  if (!(await regMeta())) return links;
  const ppl = (ro?.rollegrupper || []).flatMap(g => g.roller).filter(r => r.person && !r.fratraadt);
  await Promise.all(ppl.map(async r => {
    const n = [r.person.navn?.fornavn, r.person.navn?.mellomnavn, r.person.navn?.etternavn].filter(Boolean).join(' ');
    const yr = r.person.fodselsdato?.slice(0, 4), want = normTok(n);
    const hit = (await regSearchPeople(n, 40)).find(x => x[2] === yr && want.every(t => normTok(x[1]).includes(t)));
    if (hit) links.set(n.toLowerCase(), `#/person/${hit[0]}`);
  }));
  return links;
}
function aggregate(nodes, map = new Map()) {
  for (const n of nodes) { const x = map.get(n.id) || { id: n.id, total: 0, paths: [] }; x.total += n.eff; x.paths.push(n); map.set(n.id, x); aggregate(n.kids, map); }
  return map;
}

// Nylig besøkt (bare i denne nettleseren)
const RK = 'klover.recent';
const recent = {
  // Eldre oppføringer ble lagret med «f. 1977»
  // Personlenker med de gamle nøklene (ti tegn, før 1. desember 2026) virker ikke lenger, så de tas ut
  get() { try { return (JSON.parse(localStorage.getItem(RK)) || []).filter(x => !/^#\/person\/[pf][0-9a-f]{10}$/.test(x.href || '')).map(x => ({ ...x, sub: x.sub?.replace(/^f\. /, 'Født ') })); } catch (e) { return []; } },
  add(x) { try { localStorage.setItem(RK, JSON.stringify([x, ...recent.get().filter(y => y.href !== x.href)].slice(0, 6))); } catch (e) { /* privat modus */ } },
};

// Logoen øverst folder seg ut igjen, blad for blad, når den trykkes: klassen kl-ut tas av og settes på igjen, så
// animasjonen starter på nytt. Ikke på nytt mens den fortsatt folder seg ut. Ingenting skjer når musa er over den.
let klUt = 0;
const foldUt = () => {
  if (Date.now() - klUt < 900) return;
  klUt = Date.now();
  const h = document.documentElement;
  h.classList.remove('kl-ut');
  void h.offsetWidth;
  h.classList.add('kl-ut');
};
document.addEventListener('click', e => { if (e.target.closest('.hd .lgo')) foldUt(); });
// Logoen (øverst og i footeren) tar deg alltid til toppen av forsiden. Står du allerede på #/, endres ikke adressen
// og siden tegnes ikke på nytt, så da scroller vi opp selv.
document.addEventListener('click', e => {
  if (!e.target.closest('a.lgo') || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return;
  if (location.hash !== '#/') return;
  e.preventDefault();
  scrollTo({ top: 0, behavior: RM ? 'instant' : 'smooth' });
});

// ---------- Søk ----------
// Person-ID-ene lages av navn, fødselsår og poststed med en hemmelig nøkkel (scripts/personnokkel.py), så de må sjekkes
// etter hver ny import av aksjonærregisteret
const EXAMPLES = [
  { href: '#/selskap/982463718', title: 'Telenor ASA', sub: 'Bærum', kind: 'co' },
  { href: '#/selskap/965920358', title: 'Norwegian Air Shuttle ASA', sub: 'Bærum', kind: 'co' },
  { href: '#/person/p1a29bde700e0', title: 'Kjell Inge Røkke', sub: 'Født 1958', kind: 'pe' },
  { href: '#/person/p415692fb019b', title: 'Petter Stordalen', sub: 'Født 1962', kind: 'pe' },
];
async function searchAll(q) {
  const ql = q.toLowerCase(), out = [], d = q.replace(/\s/g, '');
  const brreg = api(/^\d{9}$/.test(d) ? `enhetsregisteret/api/enheter?organisasjonsnummer=${d}` : `enhetsregisteret/api/enheter?navn=${encodeURIComponent(q)}&size=7`);
  if (await regMeta()) out.push(...(await regSearchPeople(q)).map(regPersonItem));
  else {
    await loadOwn();
    for (const [id, e] of Object.entries(OWN.enheter)) {
      if (e.ekte || !e.navn.toLowerCase().includes(ql)) continue;
      const pe = e.type === 'person';
      out.push({ sec: pe ? 'Personer' : 'Eksempelselskaper', href: entHref(id), title: e.navn, kind: pe ? 'pe' : 'co', sub: pe ? `Eier i ${aggregate(buildTree(id)).size} selskaper · eksempeldata` : `Eksempelselskap · ${e.sted}` });
    }
  }
  const r = await brreg;
  const cos = (r?._embedded?.enheter || []).map(e => ({ sec: 'Selskaper', href: `#/selskap/${e.organisasjonsnummer}`, title: nice(e.navn), kind: 'co',
    sub: [fmtOrg(e.organisasjonsnummer), e.organisasjonsform?.kode, nice(e.forretningsadresse?.poststed || e.postadresse?.poststed || '')].filter(Boolean).join(' · ') }));
  return [...out.filter(x => x.kind === 'pe'), ...cos, ...out.filter(x => x.kind === 'co')];
}
// «Mest søkt på»: selskaper og personer som er åpnet fra søket minst 500 ganger (proxy/soktdata.js). Hentes én gang per
// besøk. Treffene som åpnes fra søket, telles der: bare hvilket selskap eller hvilken person, ikke hva som ble skrevet.
let MEST = null, MEST_LISTE = null;
const mestItem = ([t, id, navn, a, b]) => (t === 'p'
  ? { href: `#/person/${id}`, title: nice(navn), kind: 'pe', sub: [a && `Født ${a}`, nice(b || '')].filter(Boolean).join(' · ') }
  : { href: `#/selskap/${id}`, title: nice(navn), kind: 'co', sub: [fmtOrg(id), a, nice(b || '')].filter(Boolean).join(' · ') });
const mestSokt = () => (MEST ??= getJSON(`${REG_API}/sokt`).then(d => (MEST_LISTE = (Array.isArray(d?.liste) ? d.liste : [])
  .filter(r => /^(\d{9}|[pf][0-9a-f]{12})$/.test(r?.[1])).map(mestItem))));
const tellSok = x => {
  const id = x?.sok && /^#\/(?:selskap|person)\/(\d{9}|[pf][0-9a-f]{12})$/.exec(x.href)?.[1];
  if (!id) return;
  try { if (!navigator.sendBeacon(`${REG_API}/sokt`, id)) fetch(`${REG_API}/sokt`, { method: 'POST', body: id, keepalive: true }).catch(() => {}); } catch (e) { /* telles ikke */ }
};
function makeSearch({ mode = 'hero', placeholder = innerWidth < 560 ? 'Søk etter selskap eller person' : 'Søk etter selskap, organisasjonsnummer eller person' } = {}) {
  const w = document.createElement('div');
  w.className = 'search';
  const id = 'sr' + Math.random().toString(36).slice(2, 7);
  w.innerHTML = `<div class="sbox glass-hi">${ic('search')}<input type="search" autocomplete="off" spellcheck="false" placeholder="${esc(placeholder)}" aria-label="Søk" role="combobox" aria-expanded="false" aria-controls="${id}" aria-autocomplete="list">${mode === 'hero' ? '<button class="go" type="button">Søk</button>' : '<span class="kbd">Esc</span>'}</div><div class="drop" id="${id}" role="listbox" ${mode === 'palette' ? '' : 'hidden'}></div>`;
  const inp = $('input', w), drop = $('.drop', w);
  let items = [], act = -1, t, seq = 0;
  const render = () => {
    let sec = '';
    drop.innerHTML = items.length ? items.map((x, i) => (x.sec !== sec ? `<div class="sec-h">${esc((sec = x.sec))}</div>` : '') +
      `<a class="it ${i === act ? 'act' : ''}" href="${x.href}" role="option" id="${id}-${i}" aria-selected="${i === act}">${x.nr ? `<span class="rn num${x.nr <= 3 ? ' topp' : ''}" aria-hidden="true">${String(x.nr).padStart(2, '0')}</span>` : ''}<span class="av ${x.kind}">${esc(ini(x.title))}</span><div><b>${esc(x.title)}</b><span class="s">${esc(x.sub)}</span></div><span class="go-i">${ic('arrow')}</span></a>`).join('')
      : `<div class="empty">Ingen treff på «${esc(inp.value.trim())}». Prøv et annet navn eller et organisasjonsnummer.</div>`;
    drop.hidden = false; inp.setAttribute('aria-expanded', 'true');
    if (act >= 0) { inp.setAttribute('aria-activedescendant', `${id}-${act}`); $(`#${id}-${act}`)?.scrollIntoView({ block: 'nearest' }); }
  };
  // Uten noe skrevet: nylig besøkt, og «Mest søkt på» som en toppliste. Er listen tom, kommer eksemplene i stedet.
  // Med listen vises bare de tre siste besøkte, så listen synes uten å rulle.
  const suggest = () => {
    const my = ++seq;
    const tegn = mest => {
      if (my !== seq) return;
      const rc = recent.get().slice(0, mest.length ? 3 : 6).map(x => ({ ...x, sec: 'Nylig besøkt' }));
      const ellers = mest.length ? mest.map((x, i) => ({ ...x, sec: 'Mest søkt på', nr: i + 1 }))
        : EXAMPLES.filter(x => !rc.some(r => r.href === x.href)).map(x => ({ ...x, sec: 'Prøv' }));
      items = [...rc, ...ellers]; act = -1; render();
    };
    if (MEST_LISTE) return tegn(MEST_LISTE);
    tegn([]);
    mestSokt().then(m => { if (m.length && !inp.value.trim()) tegn(m); });
  };
  const run = async () => {
    const q = inp.value.trim(), my = ++seq;
    if (q.length < 2) { suggest(); return; }
    drop.hidden = false;
    const res = await searchAll(q);
    if (my !== seq) return;
    items = res.map(x => ({ ...x, sok: true })); act = res.length ? 0 : -1; render();
  };
  const go = x => { if (!x) return; tellSok(x); closePalette(); location.hash = x.href; };
  inp.addEventListener('input', () => { clearTimeout(t); t = setTimeout(run, 160); });
  inp.addEventListener('focus', () => { if (!inp.value.trim()) suggest(); else if (items.length) drop.hidden = false; });
  if (mode !== 'palette') inp.addEventListener('blur', () => setTimeout(() => { drop.hidden = true; inp.setAttribute('aria-expanded', 'false'); }, 160));
  inp.addEventListener('keydown', async e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!items.length) return; act = (act + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; render(); }
    else if (e.key === 'Enter') { e.preventDefault(); if (inp.value.trim().length > 1 && !items.length) await run(); go(items[Math.max(act, 0)]); }
    else if (e.key === 'Escape') { if (mode === 'palette') closePalette(); else { drop.hidden = true; inp.blur(); } }
  });
  drop.addEventListener('click', e => { const a = e.target.closest('.it'); if (!a) return; tellSok(items[+a.id.slice(id.length + 1)]); closePalette(); });
  $('.go', w)?.addEventListener('click', async () => { if (inp.value.trim().length < 2) return inp.focus(); await run(); go(items[0]); });
  mestSokt();
  if (mode === 'palette') suggest();
  return { el: w, input: inp };
}

// Kommandopalett (⌘K / Ctrl+K / «/»)
const CMDK = $('#cmdk');
function openPalette() {
  const s = makeSearch({ mode: 'palette' });
  $('#cmdk-panel').replaceChildren(s.el);
  s.el.insertAdjacentHTML('beforeend', '<div class="foot-h glass" style="border-radius:0 0 4px 4px;border-top:0"><span>↑↓ for å velge</span><span>↵ for å åpne</span><span>Esc for å lukke</span></div>');
  $('.drop', s.el).style.borderRadius = '0';
  CMDK.classList.add('open'); document.body.style.overflow = 'hidden';
  setTimeout(() => s.input.focus(), 30);
}
function closePalette() { if (!CMDK.classList.contains('open')) return; CMDK.classList.remove('open'); document.body.style.overflow = ''; }
CMDK.addEventListener('mousedown', e => { if (e.target === CMDK) closePalette(); });
document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); CMDK.classList.contains('open') ? closePalette() : openPalette(); }
  else if (e.key === '/' && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); openPalette(); }
});
$$('[data-cmdk],[data-cmdk-link]').forEach(b => b.addEventListener('click', e => { e.preventDefault(); openPalette(); }));
$$('[data-kbd]').forEach(k => (k.textContent = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'));

// Header: fremdrift, krymping, mobilmeny
const onScroll = () => { document.body.classList.toggle('scr', scrollY > 40); };
addEventListener('scroll', onScroll, { passive: true });
// Produkter i mobilmenyen lukkes også når menyen lukkes (etter at den har tonet ut). Settes av mobilMeny.
let lukkProdukter = null;
const mb = $('[data-menu]');
// Teksten «Meny»/«Lukk» og krysset animeres i CSS (body.menu). Skjermlesere får navnet fra aria-label.
const settMeny = o => {
  const varApen = document.body.classList.contains('menu');
  document.body.classList.toggle('menu', o);
  mb.setAttribute('aria-expanded', o); mb.setAttribute('aria-label', o ? 'Lukk menyen' : 'Åpne menyen');
  if (!o && varApen) setTimeout(() => lukkProdukter?.(), 350);
};
mb.addEventListener('click', () => settMeny(!document.body.classList.contains('menu')));
const closeMenu = () => settMeny(false);
// Et trykk på den dempede siden bak, eller Escape, lukker menyen
$('.mscrim')?.addEventListener('click', closeMenu);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('menu')) { closeMenu(); mb.focus(); } });
// Lenkene i mobilmenyen lukker den, også de som legges inn senere (Produkter)
$('#mnav').addEventListener('click', e => { if (e.target.closest('a')) closeMenu(); });

// ---------- Router ----------
let firstRoute = true, pageAC = new AbortController();
// Lyttere på #view som hører til én side – fjernes når man navigerer videre
const onV = (type, fn) => V.addEventListener(type, fn, { signal: pageAC.signal });
function parseHash() { const h = location.hash.slice(1) || '/'; const [path, qs] = h.split('?'); return { path: path || '/', q: new URLSearchParams(qs || '') }; }
async function route() {
  timers.forEach(clearInterval); timers = []; tipHide(); closePalette(); closeMenu(); lukkNedtrekk();
  pageAC.abort(); pageAC = new AbortController();
  const { path, q } = parseHash();
  const seg = path.split('/').filter(Boolean);
  $$('.hd nav [data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === (seg[0] === 'person' ? 'eiere' : seg[0] === 'lister' ? 'topplister' : seg[0])));
  window.scrollTo({ top: 0, behavior: 'instant' });
  if (!firstRoute) V.focus({ preventScroll: true });
  firstRoute = false;
  if (!seg.length) await home(q);
  else if (seg[0] === 'topplister' && seg[1] === 'holding') await holdingListe(q);
  else if (seg[0] === 'topplister') await toplists(q);
  else if (seg[0] === 'segmenter') await segmentering(q);
  else if (seg[0] === 'lister') await listIdeas();
  else if (seg[0] === 'selskap' && seg[1]) { await company(seg[1]); if (q.get('til')) rullTil(q.get('til'), false); }
  else if (seg[0] === 'person' && seg[1]) await person(seg[1]);
  else if (seg[0] === 'eiere') { history.replaceState(null, '', '#/?til=eiersok'); await home(new URLSearchParams('til=eiersok')); } // den gamle Eiersøk-siden er fjernet
  else if (seg[0] === 'om') await about();
  else if (seg[0] === 'personvern') privacy();
  else if (seg[0] === 'claude') claudePage(q);
  else if (seg[0] === 'dashboard') dashboardPage(q);
  else if (seg[0] === 'priser') priserPage(q);
  else if (seg[0] === 'regnskap') regnskapPage(q);
  else if (seg[0] === 'vilkar') vilkar();
  else if (seg[0] === 'angrerett') angrerett();
  else if (seg[0] === 'databehandleravtale') databehandleravtale();
  else await home();
  reveal(V); onScroll();
  $$('.pk-g,.po-g', V).forEach(karusell);
}
addEventListener('hashchange', route);

// ---------- Topplister: data ----------
const PRESETS = [
  { k: 'lonnsom', t: 'Mest lønnsomme', s: 'Høyest driftsmargin', f: v => pc(v), dir: -1, min: 10e6, sub: y => 'Driftsresultat ' + kr(y.op) },
  { k: 'tjente', t: 'Tjente mest', s: 'Høyest årsresultat', f: kr, dir: -1, sub: y => 'Omsetning ' + kr(y.rev) },
  { k: 'tapte', t: 'Tapte mest', s: 'Lavest årsresultat', f: kr, dir: 1, sub: y => 'Omsetning ' + kr(y.rev) },
  { k: 'ek', t: 'Mest egenkapital', s: 'Størst sum egenkapital', f: kr, dir: -1, sub: y => (y.ass ? 'Egenkapitalandel ' + pc(y.eq / y.ass * 100, 0) : '') },
  { k: 'oms', t: 'Størst omsetning', s: 'Sum driftsinntekter', f: kr, dir: -1, sub: y => 'Årsresultat ' + kr(y.net) },
  { k: 'vekst', t: 'Raskest vekst', s: 'Omsetningsvekst fra året før', f: sgn, dir: -1, min: 10e6, sub: y => 'Omsetning ' + kr(y.rev) },
  { k: 'solid', t: 'Mest solide', s: 'Høyest egenkapitalandel', f: v => pc(v), dir: -1, min: 10e6, sub: y => 'Egenkapital ' + kr(y.eq) },
  { k: 'ansatte', t: 'Flest ansatte', s: 'Fra Enhetsregisteret', f: v => nf.format(v), dir: -1, sub: y => 'Omsetning ' + kr(y.rev) },
  { k: 'oms_per_ansatt', t: 'Omsetning per ansatt', s: 'Driftsinntekter delt på dagens antall ansatte, minst 5 ansatte', f: kr, dir: -1, min: 10e6, minans: 5, sub: y => `${nf.format(y.ans)} ansatte · omsetning ${kr(y.rev)}` },
];
const FYLKER = ['Oslo', 'Akershus', 'Østfold', 'Buskerud', 'Vestfold', 'Telemark', 'Agder', 'Rogaland', 'Vestland', 'Møre og Romsdal', 'Trøndelag', 'Nordland', 'Troms', 'Finnmark', 'Innlandet'];
const SECTIONS = [['A', 1, 3, 'Jordbruk, skogbruk og fiske'], ['B', 5, 9, 'Bergverk og utvinning'], ['C', 10, 33, 'Industri'], ['D', 35, 35, 'Kraftforsyning'], ['E', 36, 39, 'Vann, avløp og renovasjon'], ['F', 41, 43, 'Bygg og anlegg'], ['G', 45, 47, 'Varehandel'], ['H', 49, 53, 'Transport og lagring'], ['I', 55, 56, 'Overnatting og servering'], ['J', 58, 63, 'Informasjon og kommunikasjon'], ['K', 64, 66, 'Finans og forsikring'], ['L', 68, 68, 'Eiendom'], ['M', 69, 75, 'Faglig og teknisk tjenesteyting'], ['N', 77, 82, 'Forretningsmessig tjenesteyting'], ['O', 84, 84, 'Offentlig administrasjon'], ['P', 85, 85, 'Undervisning'], ['Q', 86, 88, 'Helse og sosial'], ['R', 90, 93, 'Kultur og fritid'], ['S', 94, 96, 'Annen tjenesteyting']];
const ANS_T = { a: '0–9 ansatte', b: '10–49 ansatte', c: '50–249 ansatte', d: '250–999 ansatte', e: '1000+ ansatte' };
const MIN_T = { 1e6: 'Over 1 mill.', 1e7: 'Over 10 mill.', 1e8: 'Over 100 mill.', 1e9: 'Over 1 mrd.' };
const TQ = new Map();
// Rått oppslag mot /topp i Workeren: { ar, total, rader }. Svarene huskes til siden lastes på nytt.
function topp(o) {
  const qs = new URLSearchParams({ liste: o.liste, ar: o.år || '2025' });
  for (const k of ['fylke', 'kommune', 'bransje', 'ans', 'form', 'nace', 'minans', 'min', 'dir']) if (o[k]) qs.set(k, o[k]);
  qs.set('n', o.n || 25);
  if (o.total === 0) qs.set('total', '0');
  const url = `${TOPP_API}/topp?${qs}`;
  if (!TQ.has(url)) TQ.set(url, getJSON(url).then(d => { if (!d?.rader) TQ.delete(url); return d?.rader ? d : null; }));
  return TQ.get(url);
}
// Én av topplistene i PRESETS: { p, rows: [{ c, y, v }], total }
async function rankRows(o) {
  const p = PRESETS.find(x => x.k === o.liste) || PRESETS[0];
  const d = await topp({ ...o, liste: p.k, minans: o.minans ?? p.minans });
  if (!d) return { p, rows: [], total: 0, feil: true };
  return { p, total: d.total, over: d.over, rows: d.rader.map(r => ({ c: { org: r.org, navn: r.navn, kommune: r.kommune || '', bransje: r.bransje || '', ansatte: r.ans }, y: r, v: r.v })) };
}
// ---------- Plassering år for år ----------
// Plasseringsgrafen: hvilken plass selskapene har hatt på en toppliste de tre siste regnskapsårene. Hvert selskap er en
// linje, og plassen er høyden. Var et selskap utenfor plassene som vises et år (eller uten regnskap det året), kommer
// linjen inn nedenfra. Grønn: steget siden første år. Rød: falt. Grå: samme plass.
// Plassene på en toppliste: { aar, per: Map(org → { org, navn, plass: { år: nr }, v: { år: verdi } }), total, over, lengde }
async function plassData(liste, q = {}, n = 40, tilAar) {
  const p = PRESETS.find(x => x.k === liste) || PRESETS[0];
  const aar = toppAar().filter(y => !tilAar || +y <= +tilAar).slice(0, 3).reverse().map(Number);
  const svar = await Promise.all(aar.map((y, i) => topp({ minans: p.minans, min: p.min, ...q, liste: p.k, år: String(y), n, total: i === aar.length - 1 ? undefined : 0 })));
  if (!svar.at(-1)) return null;
  const per = new Map();
  svar.forEach((s, i) => (s?.rader || []).forEach((r, k) => {
    const x = per.get(r.org) || { org: r.org, navn: nice(r.navn), plass: {}, v: {} };
    x.plass[aar[i]] = k + 1; x.v[aar[i]] = r.v; per.set(r.org, x);
  }));
  // hel: lista det året er kortere enn n, så et selskap som mangler, var ikke med i det hele tatt
  const hel = Object.fromEntries(aar.map((y, i) => [y, (svar[i]?.rader?.length || 0) < n]));
  return { aar, per, n, hel, total: svar.at(-1).total, over: svar.at(-1).over, lengde: svar.at(-1).rader.length, f: p.f };
}
// Steget, falt eller samme plass fra første til siste år. Uten plass første år: kommet inn utenfra, altså steget.
const pgRetning = (P, x) => { const a = x.plass[P.aar[0]], b = x.plass[P.aar.at(-1)]; return a == null || a > b ? 'opp' : a < b ? 'ned' : 'lik'; };
// Plass 1 til «til». Selskaper som var lenger ned et år, står i en egen rad under («11+») med åpne punkter, så man ser
// at de kom inn utenfra.
function plassGraf(P, til) {
  const siste = P.aar.at(-1), nr = Array.from({ length: til }, (_, i) => i + 1);
  const ved = new Map([...P.per.values()].filter(x => x.plass[siste] <= til).map(x => [x.plass[siste], x]));
  return `<div class="pg" data-til="${til}">
    <ol class="pg-nr" aria-hidden="true">${nr.map(r => `<li>${r}</li>`).join('')}<li class="pg-ut">${til + 1}+</li></ol>
    <svg class="pg-l" aria-hidden="true"></svg>
    <ol class="pg-navn" aria-label="Plassering i ${siste}">${nr.map(r => {
      const x = ved.get(r);
      if (!x) return '<li></li>';
      const fr = P.aar.filter(y => y !== siste).map(y => `${y}: ${x.plass[y] ? `plass ${x.plass[y]}` : 'ikke med'}`).join(', ');
      return `<li data-org="${esc(x.org)}" class="${pgRetning(P, x)}"><a href="#/selskap/${esc(x.org)}" aria-label="${r}. ${esc(x.navn)}, ${esc(P.f(x.v[siste]))}. ${fr}">
        <span class="pg-nn">${esc(x.navn)}</span><span class="pg-v num">${P.f(x.v[siste])}</span></a></li>`;
    }).join('')}<li class="pg-ut" aria-hidden="true"></li></ol>
    <div class="pg-tips" hidden></div></div>`;
}
// Strekene tegnes med bredden grafen faktisk fikk: rett ut fra hvert punkt, så en myk S-kurve til neste plass
function tegnPlass(pg, P, ny) {
  const svg = $('.pg-l', pg); if (!svg?.clientWidth) return;
  const W = svg.clientWidth, rad = $('.pg-nr li', pg)?.offsetHeight || 44, TOP = 30;
  const til = +pg.dataset.til, H = TOP + (til + 1) * rad;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('height', H);
  const pad = 14, xs = P.aar.map((_, i) => (P.aar.length > 1 ? pad + i * (W - 2 * pad) / (P.aar.length - 1) : W / 2));
  const inne = r => r != null && r <= til;
  const Y = r => TOP + ((inne(r) ? r - 1 : til) + .5) * rad;
  const kurve = pts => pts.map((p, i) => {
    if (!i) return `M${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
    const q = pts[i - 1], dx = p[0] - q[0];
    return `L${(q[0] + dx * .16).toFixed(1)} ${q[1].toFixed(1)}C${(q[0] + dx * .5).toFixed(1)} ${q[1].toFixed(1)} ${(p[0] - dx * .5).toFixed(1)} ${p[1].toFixed(1)} ${(p[0] - dx * .16).toFixed(1)} ${p[1].toFixed(1)}L${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
  }).join('');
  const siste = P.aar.at(-1), orden = { lik: 0, ned: 1, opp: 2 };
  const rader = [...P.per.values()].filter(x => inne(x.plass[siste])).map(x => ({ x, k: pgRetning(P, x) })).sort((a, b) => orden[a.k] - orden[b.k]);
  const serie = ({ x, k }) => {
    const d = kurve(P.aar.map((y, i) => [xs[i], Y(x.plass[y])]));
    const prikker = P.aar.map((y, i) => `<circle${inne(x.plass[y]) ? '' : ' class="ut"'} cx="${xs[i].toFixed(1)}" cy="${Y(x.plass[y]).toFixed(1)}" r="${inne(x.plass[y]) ? 5 : 4}" data-ar="${y}"/>`).join('');
    return `<g class="pg-s ${k}" data-org="${esc(x.org)}"><path class="pg-b" d="${d}" pathLength="1"/><path class="pg-h" d="${d}"/>${prikker}</g>`;
  };
  // Mobil: navnet og verdien står over punktet for siste år, i stedet for i en egen kolonne, så linjene får hele bredden.
  // Lenkene her er utenfor tabulatorrekkefølgen. Med tastatur og skjermleser brukes navnelista, som er skjult på mobil.
  const kort = t => (t.length > 26 ? `${t.slice(0, 25).trimEnd()}…` : t);
  const navn = !PG_SMAL.matches ? '' : `<g>${rader.map(({ x, k }) => `<a href="#/selskap/${esc(x.org)}" tabindex="-1" class="pg-lab ${k}" data-org="${esc(x.org)}"><text x="${(W - pad + 5).toFixed(1)}" y="${(Y(x.plass[siste]) - 11).toFixed(1)}" text-anchor="end">${esc(kort(x.navn))}<tspan class="pg-lab-v" dx="6">${esc(P.f(x.v[siste]))}</tspan></text></a>`).join('')}</g>`;
  svg.classList.toggle('tegn', !!ny && !RM);
  // Inntegningen skjer bare første gang. Klassen tas bort etterpå, ellers starter animasjonen på nytt (og linjen blir
  // usynlig) hver gang en linje flyttes øverst når man peker på den.
  if (ny && !RM) setTimeout(() => svg.classList.remove('tegn'), 1500);
  const felt = (y0, h) => `<rect class="pg-felt" x="0" y="${y0.toFixed(1)}" width="${W}" height="${h.toFixed(1)}" rx="8"/>`;
  svg.innerHTML = `${felt(TOP + til * rad + 3, rad - 6)}
    ${P.aar.map((y, i) => `<text class="pg-aar" x="${xs[i].toFixed(1)}" y="15" text-anchor="middle">${y}</text>`).join('')}
    <g>${rader.map(serie).join('')}</g>${navn}`;
  // Selskapet man peker på eller har trykket på, ligger øverst og er fortsatt fremhevet etter at grafen er tegnet på nytt
  const paOrg = $('.pg-navn li.pa', pg)?.dataset.org;
  if (paOrg) $(`.pg-s[data-org="${paOrg}"]`, svg)?.classList.add('pa');
  const pa = $('.pg-s.pa', svg);
  if (pa) pa.parentNode.append(pa);
}
// Pek på en linje eller et navn: det selskapet fremheves. Trykk på en linje: det blir stående fremhevet.
function visPlass(el, P, til) {
  el.innerHTML = plassGraf(P, til);
  const pg = $('.pg', el), tips = $('.pg-tips', pg);
  let fast = null;
  const merk = org => {
    pg.classList.toggle('aktiv', !!org);
    $$('[data-org]', pg).forEach(x => x.classList.toggle('pa', x.dataset.org === org));
    // Linjen legges øverst, så den ikke dekkes av de andre. Et element som flyttes, starter animasjonen sin på nytt, så er
    // inntegningen ikke ferdig, vises grafen ferdig tegnet med en gang.
    const g = org && $(`.pg-s[data-org="${org}"]`, pg);
    if (g && g.nextElementSibling) { $('.pg-l', pg)?.classList.remove('tegn'); g.parentNode.append(g); }
  };
  // Mus: pek for å fremheve og se plassen. Mobil: bare trykk teller, så en finger som scroller over grafen ikke
  // fremhever linjer eller blinker med bobler. Et trykk fremhever selskapet og viser plassen i året nærmest trykket.
  const tipsTekst = c => {
    const x = P.per.get(c.closest('[data-org]').dataset.org), y = +c.dataset.ar;
    return `<b>${esc(x.navn)}</b><br>${y}: ${x.plass[y] ? `plass ${x.plass[y]} · ${P.f(x.v[y])}` : (P.hel[y] ? 'ikke på lista' : `ikke blant de ${P.n} første`)}`;
  };
  // Boblen står over punktet, og snus inn mot midten nær kantene så den ikke klippes
  const visTips = (html, x, y) => {
    tips.innerHTML = html; tips.hidden = false; tips.style.left = `${x}px`; tips.style.top = `${y}px`;
    tips.classList.toggle('v', x < 90); tips.classList.toggle('h', x > pg.clientWidth - 90);
  };
  const skjulTips = () => { tips.hidden = true; };
  let peker = 'mouse';
  pg.addEventListener('pointerdown', e => { peker = e.pointerType; });
  pg.addEventListener('pointerover', e => { if (e.pointerType !== 'mouse') return; const x = e.target.closest('[data-org]'); if (x) merk(x.dataset.org); });
  pg.addEventListener('pointerleave', e => { if (e.pointerType !== 'mouse') return; merk(fast); skjulTips(); });
  pg.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    const c = e.target.closest('circle[data-ar]');
    if (!c) { skjulTips(); return; }
    const R = pg.getBoundingClientRect();
    visTips(tipsTekst(c), e.clientX - R.left, e.clientY - R.top);
  });
  pg.addEventListener('click', e => {
    const g = e.target.closest('.pg-s, .pg-navn [data-org]');
    if (!g) { if (peker !== 'mouse') { fast = null; merk(null); skjulTips(); } return; }
    fast = fast === g.dataset.org ? null : g.dataset.org; merk(fast);
    if (peker === 'mouse') return;
    const punkter = fast ? $$(`.pg-s[data-org="${fast}"] circle[data-ar]`, pg) : [];
    if (!punkter.length) { skjulTips(); return; }
    const avstand = p => Math.abs(p.getBoundingClientRect().left - e.clientX);
    const c = g.matches('.pg-s') ? punkter.reduce((b, p) => (avstand(p) < avstand(b) ? p : b)) : punkter[punkter.length - 1];
    const R = pg.getBoundingClientRect(), r = c.getBoundingClientRect();
    visTips(tipsTekst(c), r.left + r.width / 2 - R.left, r.top + r.height / 2 - R.top);
  });
  // Et trykk utenfor grafen slipper selskapet man trykket på
  document.addEventListener('click', e => { if (fast && peker !== 'mouse' && !pg.contains(e.target)) { fast = null; merk(null); skjulTips(); } }, { signal: pageAC.signal });
  requestAnimationFrame(() => tegnPlass(pg, P, true));
  el._pgRo?.disconnect();
  let bredde = 0;
  const ro = new ResizeObserver(() => { if (pg.clientWidth !== bredde) { const forste = !bredde; bredde = pg.clientWidth; if (!forste) tegnPlass(pg, P); } });
  ro.observe(pg); el._pgRo = ro;
  pageAC.signal.addEventListener('abort', () => ro.disconnect(), { once: true });
}
// «Pek på» med mus, «Trykk på» på mobil
const PEK = matchMedia('(hover: hover)').matches ? 'Pek på' : 'Trykk på';
// Smal skjerm: navnene står i grafen (tegnPlass). Samme grense som i styles.css.
const PG_SMAL = matchMedia('(max-width:560px)');
const pgFot = (P, tekst) => `<div class="pg-fot"><span><i class="opp"></i>Steget siden ${P.aar[0]}</span><span><i class="ned"></i>Falt</span><span><i class="lik"></i>Samme plass</span><span class="pg-fot-t">${tekst}</span></div>`;
const pgSkjelett = n => `<div class="pg-sk" aria-hidden="true">${Array.from({ length: n }, (_, i) => `<span class="skel" style="width:${skelW(i)}%"></span>`).join('')}</div>`;

// Forsiden, under topplistene: de ti største konsulentselskapene i Oslo (IT-konsulenter og bedriftsrådgivning, minst
// fem ansatte, som på Nye topplister), år for år, etter omsetning, resultat eller egenkapital. Knappen åpner den samme
// grafen på topplistesiden, der man kan endre filtrene.
const PG_KONS = { fylke: 'Oslo', nace: '70.200,62.200', minans: 5 };
const pgLenke = liste => `#/topplister?${new URLSearchParams({ liste, ...PG_KONS, vis: 'graf' })}`;
function pgForside() {
  const el = $('#pg-f'); if (!el) return;
  let liste = 'oms', tok = 0;
  const vis = async () => {
    const my = ++tok;
    const P = await slow(plassData(liste, PG_KONS, 40), 120, () => { if (my === tok) el.innerHTML = pgSkjelett(10); });
    if (my !== tok || !el.isConnected) return;
    if (!P?.lengde) { el.innerHTML = '<p class="muted">Klarte ikke å hente topplistene akkurat nå.</p>'; return; }
    visPlass(el, P, Math.min(10, P.lengde));
    el.insertAdjacentHTML('beforeend', pgFot(P, `${PEK} et selskap for å følge det.`));
  };
  $('#pg-valg')?.addEventListener('click', e => {
    const b = e.target.closest('[data-pg]'); if (!b || b.dataset.pg === liste) return;
    liste = b.dataset.pg;
    $$('#pg-valg button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', x === b); });
    $('#pg-cta').href = pgLenke(liste);
    vis();
  });
  vis();
}

const sel = (name, opts, cur, label) => `<span class="sel"><select data-f="${name}" aria-label="${esc(label)}">${opts.map(([v, t]) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></span>`;

// ---------- Skjelett mens data lastes ----------
// Radene vises bare hvis svaret tar mer enn litt tid, så hurtige svar ikke blinker
const skelW = i => [62, 48, 71, 55, 66, 44, 58, 69, 51, 63][i % 10];
const skelRows = n => `<ol class="irows" aria-hidden="true">${Array.from({ length: n }, (_, i) => `<li><div class="irow sk"><span class="skel" style="width:14px;height:12px"></span><span class="ir-t"><span class="skel" style="width:${skelW(i)}%;height:13px"></span><span class="skel" style="width:${skelW(i + 3) - 18}%;height:10px;margin-top:6px"></span></span><span class="skel" style="width:64px;height:13px"></span></div></li>`).join('')}</ol>`;
const skelRrows = n => Array.from({ length: n }, (_, i) => `<div class="rrow sk" aria-hidden="true"><span class="skel" style="width:22px;height:16px"></span><div><span class="skel" style="width:${skelW(i)}%;height:14px;display:block"></span><span class="skel" style="width:${skelW(i + 4) - 20}%;height:10px;display:block;margin-top:7px"></span></div><div class="val"><span class="skel" style="width:70px;height:14px;justify-self:end;grid-column:2"></span></div></div>`).join('');
const skelCard = n => `<article class="card glass" aria-hidden="true"><span class="skel" style="width:40%;height:11px;display:block"></span><span class="skel" style="width:62%;height:20px;display:block;margin:10px 0 14px"></span>${skelRows(n)}</article>`;
// Kjører fn etter ms millisekunder hvis løftet ikke er ferdig ennå
const slow = (promise, ms, fn) => { const t = setTimeout(fn, ms); return promise.finally(() => clearTimeout(t)); };

const hlRows = (rows, empty = 'Ingen treff.') => (rows?.length ? `<ol class="irows">${rows.map((r, i) => `<li><a class="irow" href="${r.href}"><span class="ir-n num">${i + 1}</span><span class="ir-t"><b>${esc(r.name)}</b><span>${r.sub}</span></span><span class="ir-v num">${r.val}</span></a></li>`).join('')}</ol>`
  : `<p class="muted ir-empty">${rows ? empty : 'Klarte ikke å hente listen akkurat nå.'}</p>`);
// ---------- Forsideforslag: paneler med topplister som ruller inn (#/?hero=1–3) ----------
// Hvert panel bytter mellom tre lister hvert 5. sekund. Kortene er bare bilder av listene; hele panelet lenker til listen.
const PN = [
  { bg: 'pn-lys', cap: 'Bransjer', items: [
    // Smakebit på kundelistene i Kløver Dashboard: navnene er sladdet og tallene er eksempler. Går til bunnen av
    // selskapssiden til Sanna Regnskap AS, der boksen om Kløver Dashboard står.
    { kick: 'Kundeliste · Sanna Regnskap AS', title: 'Hvilke kunder har Sanna?', href: '#/selskap/935989493?til=kd', kunder: true, fot: 'Se i Kløver Dashboard',
      rader: [['Eiendom', '18,4 mill. kr'], ['Bygg og anlegg', '11,2 mill. kr'], ['Varehandel', '7,9 mill. kr'], ['Servering', '4,6 mill. kr'], ['IT-tjenester', '2,3 mill. kr']].map(([sub, val]) => ({ sub, val })) },
    { kick: 'Oslo · Konsulentselskaper', title: 'Størst omsetning', href: '#/lister', q: { liste: 'oms', nace: '70.200,62.200', kommune: '0301', minans: 5 }, sub: r => `${nf.format(r.ans)} ansatte` },
    { kick: 'Konsern · Regnskap 2023–2025', title: 'Wikborg Rein i tall', href: '#/selskap/916782195', table: '916782195', konsern: true },
    { kick: 'Hele landet · Advokatselskaper', title: 'Tjente mest', href: '#/lister', q: { liste: 'tjente', nace: '69.100', minans: 5 }, sub: r => `Omsetning ${kr(r.rev)}` },
    { kick: 'Oslo · Regnskapsselskaper', title: 'Høyest driftsmargin', href: '#/lister', q: { liste: 'lonnsom', nace: '69.202', kommune: '0301', min: 3e6 }, pct: true, sub: r => `Omsetning ${kr(r.rev)}` },
  ] },
  { bg: 'pn-mork', cap: 'Eierskap', items: [
    { kick: 'Eierkart · 2025', title: 'Hva eier Petter Stordalen?', href: '#/person/p415692fb019b', map: 'p415692fb019b', root: 'Petter Stordalen', fot: 'Se hele eierkartet' },
    { kick: 'Eierskap · 2025', title: 'Hvem eier Equinor?', href: '#/selskap/923609016', own: '923609016', root: 'Equinor ASA' },
    { kick: 'Eierkart · 2025', title: 'Hva eier Reitan?', href: '#/selskap/912609987', map: '912609987', root: 'Reitan AS' },
  ] },
  { bg: 'pn-krem', cap: 'Topplister', items: [
    { kick: 'Konsern · Regnskap 2023–2025', title: 'NorgesGruppen-konsernet i tall', href: '#/selskap/819731322', table: '819731322', konsern: true },
    { kick: 'Konkurs · Regnskap 2023–2025', title: 'Norse Atlantic Airways i tall', href: '#/selskap/926493647', table: '926493647' },
    { kick: 'Hele landet · 2025', title: 'Størst omsetning', href: '#/topplister?liste=oms', q: { liste: 'oms' }, sub: r => `${r.kommune} · ${r.bransje}` },
    { kick: 'Konsern · Regnskap 2023–2025', title: 'Equinor i tall', href: '#/selskap/923609016', table: '923609016', konsern: true },
    { kick: 'Hele landet · 2025', title: 'Tjente mest', href: '#/topplister?liste=tjente', q: { liste: 'tjente' }, sub: r => `${r.kommune} · ${r.bransje}` },
    { kick: 'Hele landet · 2025', title: 'Mest lønnsomme', href: '#/topplister?liste=lonnsom', q: { liste: 'lonnsom', min: 1e7 }, pct: true, sub: r => `${r.kommune} · ${r.bransje}` },
  ] },
];
// Radene i et kort: [{ name, sub (ferdig escapet), val }]
// Eiertreet: de tre største aksjonærene og resten samlet, fra aksjonærregisteret
const pnOwners = async (it, n) => {
  const rec = await regOwners(it.own);
  if (!rec) return null;
  const top = rec.o.slice(0, n - 2), restPct = Math.max(0, 100 - top.reduce((t, o) => t + o[6], 0)), restN = rec.o.length - top.length + (rec.x?.[0] || 0);
  return [...top.map(o => ({ name: o[1] === it.own ? 'Egne aksjer' : nice(o[2]), sub: o[1] === it.own ? 'Selskapet eier egne aksjer' : o[0] === 'c' ? 'Selskap' : o[0] === 'f' ? 'Utenlandsk eier' : 'Person', val: pcp(o[6]) })),
    ...(restN > 0 ? [{ name: `${nf.format(restN)} andre aksjonærer`, sub: 'Samlet', val: pcp(restPct) }] : [])];
};
// Eierkart i kortet: de to største grenene, og ett selskap per ledd under hver, så kartet passer i et stående kort
const pnPrune = tree => {
  const best = ns => [...ns].sort((a, b) => (b.kids.length > 0) - (a.kids.length > 0) || b.eff - a.eff);
  return best(tree).slice(0, 2).map(a => ({ ...a, kids: best(a.kids).slice(0, 1).map(b => ({ ...b, kids: best(b.kids).slice(0, 1).map(c => ({ ...c, kids: [] })) })) }));
};
const pnMap = async it => {
  const tree = await regTree(it.map);
  if (!tree?.length) return null;
  const slim = ns => ns.map(n => ({ id: n.id, eff: n.eff, chain: n.chain.map(c => ({ selskap: c.selskap, andel: c.andel, name: c.name })), kids: slim(n.kids) }));
  return slim(pnPrune(tree));
};
// Bare et bilde: boksene er ikke knapper, hele panelet er lenken
const pnMapHtml = (it, T) => flowBox(fullGraph(T, aggregate(T), it.root, 7), 'map mini').replace(/<button type="button" class="fn/g, '<span class="fn').replace(/<\/button>/g, '</span>').replace(/Reell andel /g, '');
const pnTable = async it => {
  const [rs] = await Promise.all([api(`regnskapsregisteret/regnskap/${it.table}`), loadMeta()]);
  const ys = parseYears(rs, it.konsern ? 'KONSERN' : 'SELSKAP').slice(-3).map(y => Object.fromEntries(['y', 'rev', 'op', 'net', 'eq', 'r_margin', 'fx', 'cur'].filter(k => y[k] != null).map(k => [k, y[k]])));
  return ys.length ? ys : null;
};
const PN_TAB = [['Inntekter', 'rev'], ['Driftsresultat', 'op'], ['Årsresultat', 'net'], ['Egenkapital', 'eq'], ['Driftsmargin', 'r_margin', 1]];
// Korte tall i tabellen: «765 mrd.», «57,8 mrd.», «908 mill.»
const tabKr = v => { const a = Math.abs(v); return a >= 1e9 ? dec(v / 1e9, a >= 1e11 ? 0 : 1) + ' mrd.' : a >= 1e6 ? dec(v / 1e6, a >= 1e8 ? 0 : 1) + ' mill.' : krShort(v); };
const pnData1 = (it, n) => it.rader ? Promise.resolve(it.rader) : it.table ? pnTable(it) : it.map ? pnMap(it) : it.own ? pnOwners(it, n) : topp({ ...it.q, år: '2025', n, total: 0 }).then(d => d?.rader.map(r => ({ name: nice(r.navn), sub: esc(it.sub(r)), val: it.pct ? pc(r.v) : kr(r.v) })) ?? null);
// Prøver én gang til hvis listen ikke kunne hentes
const pnData = (it, n) => pnData1(it, n).then(rows => rows ?? pnData1(it, n));
// Nytt øyeblikksbilde av kortene: kjør copy(await pnSnapshot()) i konsollen på localhost og lim inn i PN_SNAP.
// Ett kort om gangen, så databasen ikke får mange spørringer samtidig.
async function pnSnapshot() {
  const out = [];
  for (const P of PN) { const r = []; for (const it of P.items) r.push(await pnData(it, PN_ROWS)); out.push(r); }
  return `const PN_SNAP = ${JSON.stringify(out)};`;
}
// Kundelisten med sladdede navn (kortet om Sanna Regnskap): et grått felt i stedet for navnet, i ulike lengder
const pnKunder = rows => `<ol class="pc-l pc-sladd">${rows.map((r, i) => `<li><span class="pc-n">${i + 1}</span><span class="pc-x"><b><span class="sladd s${(i % 5) + 1}" aria-hidden="true"></span><span class="sr">Navnet er skjult</span></b><small>${esc(r.sub)}</small></span><span class="pc-v">${esc(r.val)}</span></li>`).join('')}</ol>`;
// rows: undefined = skjelett mens listen hentes, null = kunne ikke hentes
const pnCard = (it, rows, n) => `<div class="pc"><div class="pc-h"><span class="pc-k">${esc(it.kick)}</span>${it.kunder ? '<span class="pc-eks">Eksempeltall</span>' : ''}</div><b class="pc-t">${esc(it.title)}</b>
  ${it.kunder ? pnKunder(rows || []) : it.table && rows ? `<table class="pc-tab"><thead><tr><th scope="col"><span class="sr">Post</span></th>${rows.map(y => `<th scope="col">${y.y}</th>`).join('')}</tr></thead>
    <tbody>${PN_TAB.map(([t, k, pct]) => `<tr><th scope="row">${t}</th>${rows.map(y => `<td class="${y[k] < 0 ? 'neg' : ''}">${y[k] == null ? '–' : pct ? pc(y[k], 0) : tabKr(y[k])}</td>`).join('')}</tr>`).join('')}</tbody></table>
    ${rows.some(y => y.fx) ? `<p class="pc-note">Regnet om fra ${esc(rows.find(y => y.fx).cur)} til kroner</p>` : '<p class="pc-note">Beløp i kroner</p>'}`
    : it.table && rows === null ? '<p class="pc-e">Klarte ikke å hente regnskapet akkurat nå.</p>'
    : it.map ? (rows ? `<div class="pc-map">${pnMapHtml(it, rows)}</div>` : rows === null ? '<p class="pc-e">Klarte ikke å hente eierkartet akkurat nå.</p>' : `<div class="pc-map sk">${'<span class="skel"></span>'.repeat(4)}</div>`) : `<ol class="pc-l${it.own ? ' pc-tree' : ''}">${it.own && rows ? `<li class="pc-root"><b>${esc(it.root)}</b></li>` : ''}${rows ? rows.map((r, i) => `<li><span class="pc-n">${i + 1}</span><span class="pc-x"><b>${esc(r.name)}</b><small>${r.sub}</small></span><span class="pc-v">${r.val}</span></li>`).join('')
    : rows === null ? '<li class="pc-e">Klarte ikke å hente listen akkurat nå.</li>'
    : Array.from({ length: n }, (_, i) => `<li class="sk"><span class="skel" style="width:10px;height:11px"></span><span class="pc-x"><span class="skel" style="width:${skelW(i)}%;height:12px"></span><span class="skel" style="width:${skelW(i + 3) - 20}%;height:9px;margin-top:6px"></span></span><span class="skel" style="width:54px;height:12px"></span></li>`).join('')}</ol>`}
  <div class="pc-f">${it.fot || (it.map || it.own || it.table ? 'Åpne selskapet' : 'Se hele listen')} ${ic('arrow')}</div></div>`;
const PN_ROWS = 5, PN_TID = 7000;
// Øyeblikksbilde av kortene (29.11.2026; konsernkortene og Petter Stordalen 2.12.2026), så forsiden ikke henter noe. Lages med pnSnapshot().
const PN_SNAP = [[null,[{"name":"Microsoft Norge AS","sub":"254 ansatte","val":"30,3 mrd. kr"},{"name":"Sopra Steria AS","sub":"3 684 ansatte","val":"6 mrd. kr"},{"name":"Vivicta AS","sub":"843 ansatte","val":"3,3 mrd. kr"},{"name":"Capgemini Norge AS","sub":"1 455 ansatte","val":"3,2 mrd. kr"},{"name":"Accenture AS","sub":"872 ansatte","val":"3,1 mrd. kr"}],[{"y":"2023","rev":1549324000,"op":747529000,"net":742478000,"eq":771319000,"r_margin":48.24872008695405,"cur":"NOK"},{"y":"2024","rev":1906756000,"op":959247000,"net":955337000,"eq":973725000,"r_margin":50.30780026390372,"cur":"NOK"},{"y":"2025","rev":2023830000,"op":1032304000,"net":1022058000,"eq":1081550000,"r_margin":51.00744627760236,"cur":"NOK"}],[{"name":"Wikborg Rein Advokatfirma AS","sub":"Omsetning 1,7 mrd. kr","val":"908,1 mill. kr"},{"name":"Advokatfirmaet Wiersholm AS","sub":"Omsetning 1,4 mrd. kr","val":"592,6 mill. kr"},{"name":"Advokatfirmaet Schjødt AS","sub":"Omsetning 536 mill. kr","val":"341,5 mill. kr"},{"name":"Advokatfirmaet Selmer AS","sub":"Omsetning 706,1 mill. kr","val":"316,7 mill. kr"},{"name":"Sands Advokatfirma AS","sub":"Omsetning 749,2 mill. kr","val":"299,8 mill. kr"}],[{"name":"Easy Accounting AS","sub":"Omsetning 21,1 mill. kr","val":"39 %"},{"name":"Econpartner AS","sub":"Omsetning 83,6 mill. kr","val":"34,1 %"},{"name":"Talera Oslo AS","sub":"Omsetning 12,6 mill. kr","val":"33,7 %"},{"name":"Enimente AS","sub":"Omsetning 6,9 mill. kr","val":"29,7 %"},{"name":"Økonomispesialisten AS","sub":"Omsetning 7,7 mill. kr","val":"28,6 %"}]],[[{"id":"990727716","eff":100,"chain":[{"selskap":"990727716","andel":100,"name":"Strawberry Fields AS"}],"kids":[{"id":"927080540","eff":100,"chain":[{"selskap":"990727716","andel":100,"name":"Strawberry Fields AS"},{"selskap":"927080540","andel":100,"name":"Strawberry Shopping AS"}],"kids":[{"id":"926446347","eff":5.2748,"chain":[{"selskap":"990727716","andel":100,"name":"Strawberry Fields AS"},{"selskap":"927080540","andel":100,"name":"Strawberry Shopping AS"},{"selskap":"926446347","andel":5.2748,"name":"Aurora Eiendom AS"}],"kids":[]}]}]},{"id":"985430764","eff":25,"chain":[{"selskap":"985430764","andel":25,"name":"Strawberry Holding AS"}],"kids":[{"id":"982410614","eff":25,"chain":[{"selskap":"985430764","andel":25,"name":"Strawberry Holding AS"},{"selskap":"982410614","andel":100,"name":"Strawberry Group AS"}],"kids":[{"id":"917784620","eff":25,"chain":[{"selskap":"985430764","andel":25,"name":"Strawberry Holding AS"},{"selskap":"982410614","andel":100,"name":"Strawberry Group AS"},{"selskap":"917784620","andel":100,"name":"Strawberry Advisory AS"}],"kids":[]}]}]}],[{"name":"Nærings- og Fiskeridepartementet","sub":"Selskap","val":"67 %"},{"name":"Folketrygdfondet","sub":"Selskap","val":"3,1 %"},{"name":"Jpmorgan Chase Bank, N.A., London","sub":"Selskap","val":"2,8 %"},{"name":"131 589 andre aksjonærer","sub":"Samlet","val":"27,1 %"}],[{"id":"914526647","eff":100,"chain":[{"selskap":"914526647","andel":100,"name":"Reitan Retail AS"}],"kids":[{"id":"883409442","eff":100,"chain":[{"selskap":"914526647","andel":100,"name":"Reitan Retail AS"},{"selskap":"883409442","andel":100,"name":"Rema 1000 AS"}],"kids":[{"id":"982254604","eff":100,"chain":[{"selskap":"914526647","andel":100,"name":"Reitan Retail AS"},{"selskap":"883409442","andel":100,"name":"Rema 1000 AS"},{"selskap":"982254604","andel":100,"name":"Rema 1000 Norge AS"}],"kids":[]}]}]},{"id":"916775962","eff":100,"chain":[{"selskap":"916775962","andel":100,"name":"Britannia Hotel AS"}],"kids":[{"id":"977389674","eff":7.098699999999999,"chain":[{"selskap":"916775962","andel":100,"name":"Britannia Hotel AS"},{"selskap":"977389674","andel":7.0987,"name":"De Historiske AS"}],"kids":[{"id":"929601556","eff":7.098699999999999,"chain":[{"selskap":"916775962","andel":100,"name":"Britannia Hotel AS"},{"selskap":"977389674","andel":7.0987,"name":"De Historiske AS"},{"selskap":"929601556","andel":100,"name":"Travel Tech AS"}],"kids":[]}]}]}]],[[{"y":"2023","rev":111984382000,"op":4739778000,"net":3174028000,"eq":29777962000,"r_margin":4.232534854726438,"cur":"NOK"},{"y":"2024","rev":117776556000,"op":5144822000,"net":3673955000,"eq":32370343000,"r_margin":4.368290409171075,"cur":"NOK"},{"y":"2025","rev":125080897000,"op":5085338000,"net":3667650000,"eq":34378623000,"r_margin":4.065639215874827,"cur":"NOK"}],[{"y":"2023","rev":2582371879.8,"op":-829836055.6,"net":-760404847.2,"eq":-1835912436.6000001,"r_margin":-32.13464575304581,"fx":10.5647,"cur":"USD"},{"y":"2024","rev":3637111985.1,"op":-492505101.9,"net":-748528684.1999999,"eq":-2573772381,"r_margin":-13.541103598614077,"fx":10.7433,"cur":"USD"},{"y":"2025","rev":4613256369.599999,"op":-471116225.59999996,"net":-721377886.4,"eq":-2004961257.6,"r_margin":-10.212227282760983,"fx":10.3912,"cur":"USD"}],[{"name":"Equinor ASA","sub":"Stavanger · Utvinning av råolje","val":"706,1 mrd. kr"},{"name":"Equinor Energy AS","sub":"Stavanger · Utvinning av naturgass","val":"386,8 mrd. kr"},{"name":"Aker BP ASA","sub":"Bærum · Utvinning av råolje","val":"113,7 mrd. kr"},{"name":"Vår Energi ASA","sub":"Sandnes · Utvinning av naturgass","val":"84,1 mrd. kr"},{"name":"Hydro Aluminium AS","sub":"Oslo · Produksjon av aluminium","val":"75,2 mrd. kr"}],[{"y":"2023","rev":1132261157800,"op":377899319000,"net":125762188800,"eq":512387950000,"r_margin":33.37563214958852,"fx":10.5647,"cur":"USD"},{"y":"2024","rev":1114875214200,"op":332268782400,"net":94852595700,"eq":455301054000,"r_margin":29.80322624164049,"fx":10.7433,"cur":"USD"},{"y":"2025","rev":1106267934400,"op":263448093600,"net":52558689600,"eq":420812426400,"r_margin":23.81413086359452,"fx":10.3912,"cur":"USD"}],[{"name":"Equinor Energy AS","sub":"Stavanger · Utvinning av naturgass","val":"63 mrd. kr"},{"name":"Equinor ASA","sub":"Stavanger · Utvinning av råolje","val":"59,6 mrd. kr"},{"name":"Telenor Mobile Holding AS","sub":"Bærum · Kabelbasert, satellittbasert og trådløs telekommunikasjon","val":"52,2 mrd. kr"},{"name":"Ge Healthcare Norway Holding AS","sub":"Oslo · Produksjon av farmasøytiske råvarer","val":"31,2 mrd. kr"},{"name":"Statkraft AS","sub":"Oslo · Produksjon av elektrisitet fra vannkraft","val":"12,3 mrd. kr"}],[{"name":"Zurhaar Eiendom AS","sub":"Bergen · Utleie av egen eller leid fast eiendom","val":"97 %"},{"name":"Storebrand ASA","sub":"Bærum · Holdingforetak i finanskonsern","val":"96,3 %"},{"name":"Laerdal Invest AS","sub":"Stavanger · Utvikling og salg av byggeprosjekter","val":"95,8 %"},{"name":"Vegamot AS","sub":"Trondheim · Offentlig administrasjon tilknyttet næringsvirksomhet og arbeidsmarked","val":"94,8 %"},{"name":"Ferde AS","sub":"Bergen · Offentlig administrasjon tilknyttet næringsvirksomhet og arbeidsmarked","val":"94,1 %"}]]];
// Kortene som har data i øyeblikksbildet
const pnItems = pi => PN[pi].items.map((it, i) => [it, it.rader || PN_SNAP[pi]?.[i]]).filter(([, rows]) => rows);
const pnPanels = () => `<div class="pn-row">${PN.map((P, i) => { const [it, rows] = pnItems(i)[0] || [P.items[0], null]; return `<a class="pn ${P.bg}" href="${it.href}" aria-label="${esc(P.cap)}: ${esc(it.title)}">
  <span class="pc-w">${pnCard(it, rows, PN_ROWS)}</span></a>`; }).join('')}</div>`;
// Bytter liste hvert 7. sekund: radene glir ut og de nye inn, én og én. Panelene bytter forskjøvet i tid.
// Strekene i eierkartene tegnes når boksene har fått plass
const pnDraw = el => el.querySelectorAll('.flow').forEach(drawFlow);
// Alle kortene i toppen er like høye som det høyeste kortet noen av dem kan vise. Ellers endres høyden på raden når et
// kort bytter, og alt under hopper opp og ned. Hvert kort måles i en usynlig kopi med samme bredde.
function pnHoyde() {
  const pn = $$('.pn-row > .pn');
  if (!pn.length) return;
  let maks = 0;
  pn.forEach((el, pi) => {
    const w = $('.pc-w', el), m = document.createElement('span');
    m.className = 'pc-w pc-maal';
    m.style.width = `${w.getBoundingClientRect().width}px`;
    el.appendChild(m);
    for (const [it, rows] of pnItems(pi)) { m.innerHTML = pnCard(it, rows, PN_ROWS); maks = Math.max(maks, m.getBoundingClientRect().height); }
    m.remove();
  });
  if (maks) pn.forEach(el => { $('.pc-w', el).style.minHeight = `${Math.ceil(maks)}px`; });
}
function pnStart() {
  addEventListener('resize', () => pnDraw(V), { signal: pageAC.signal });
  pnHoyde();
  document.fonts?.ready.then(() => { if ($('.pn-row')?.isConnected) { pnHoyde(); pnDraw(V); } });
  let rh; addEventListener('resize', () => { clearTimeout(rh); rh = setTimeout(pnHoyde, 150); }, { signal: pageAC.signal });
  // Bare kortene i toppen; Claude-samtalen bruker samme ramme, men har egen veksling
  $$('.pn-row > .pn').forEach((el, pi) => {
    const P = PN[pi], w = $('.pc-w', el), items = pnItems(pi);
    pnDraw(w);
    if (items.length < 2) return;
    let cur = 0;
    const next = () => {
      if (!el.isConnected) return;
      cur = (cur + 1) % items.length;
      const [it, rows] = items[cur];
      el.href = it.href; el.setAttribute('aria-label', `${P.cap}: ${it.title}`);
      $('.pc', w).classList.add('rout');
      setTimeout(() => { w.innerHTML = pnCard(it, rows, PN_ROWS); $('.pc', w).classList.add('rin'); pnDraw(w); }, RM ? 0 : 380);
    };
    timers.push(setTimeout(() => { next(); every(next, PN_TID); }, PN_TID + pi * 2300));
  });
}

// Tegningen på holdingkortet: en kube i tynne streker, som de andre strekikonene på forsiden.
const HL_TEGN = `<svg class="iso hl-tegn" viewBox="0 0 96 96" aria-hidden="true"><path d="M48 16 76 32 48 48 20 32Z"/><path d="M20 32v32l28 16 28-16V32M48 48v32"/><path class="f" d="M48 37.5 59 44 48 50.5 37 44Z M37 44v12l11 6.5 11-6.5V44M48 50.5v12"/></svg>`;

// Eiersøk på forsiden: mørk mesh, søket og kjente navn å prøve til venstre, og det Kløver gjør til høyre
const ES3_EX = [['#/selskap/923609016', 'Equinor ASA'], ['#/selskap/982463718', 'Telenor ASA']];
const esSection = () => `<section class="sec es3" id="eiersok"><div class="wrap"><div class="es3-p rv">
  <div class="es3-in"><div class="lab es3-lab">Eiersøk</div>
    <h2 class="h2">Hvem eier hva?</h2>
    <p class="lead" id="es-sub">Søk blant alle personer og selskaper i Aksjonærregisteret. Vi følger eierskapet gjennom alle holdingselskapene og regner ut den reelle andelen.</p>
    <div class="es3-s" id="es"></div>
    <div class="es3-ex"><span>Prøv</span>${ES3_EX.map(([h, t, pe]) => `<a class="es3-c" href="${h}"><span class="av${pe ? ' pe' : ''}">${esc(ini(t))}</span>${esc(t)}</a>`).join('')}</div>
  </div>
  <ul class="es3-f">
    <li>${ic('gange')}<div><b>Reell andel</b><span>Andelene ganges gjennom hvert ledd og legges sammen når det finnes flere veier.</span></div></li>
    <li>${ic('tree')}<div><b>Eierkart</b><span>Se alle veiene fra en person til selskapene de eier.</span></div></li>
    <li>${ic('stjerne')}<div><b>Endelige eiere</b><span>Se hvem som står bak et selskap, helt til topps.</span></div></li>
  </ul>
</div></div></section>`;

// ---------- Forside ----------
async function home(q) {
  document.title = 'Kløver – din agent for kundekontroll i Claude';
  V.innerHTML = `
  <section class="ph ag-hero" aria-labelledby="h-hero"><div class="ag-felt" aria-hidden="true"></div><div class="wrap">${agTopp()}</div></section>
  <section class="sec" id="jobber"><div class="wrap">
    <div class="lab">Det agenten gjør</div>
    <h2 class="h2 rv" style="margin-bottom:40px">Du spør.<br><span class="mut2">Claude gjør jobben.</span></h2>
    <div class="cl-ev ag-ev">${AG_JOBB.map(([i, t, d, q]) => `<div class="cl-e glass rv">${ic(i)}<h3>${t}</h3><p>${d}</p><q>${q}</q></div>`).join('')}</div>
    ${agKar()}
  </div></section>
  ${sitSeksjon()}
  <section class="sec" id="arkivet"><div class="wrap"><div class="fsg arkiv-g">
    <div class="fsg-t rv">
      <div class="lab in">Kløver Dashboard</div>
      <h2 class="h2">Alt lagres<br><span class="mut2">og dokumenteres.</span></h2>
      <p>Kundekontrollene du lagrer fra Claude, havner i Kløver Dashboard med vurderingen din, risikonivået, hvem som lagret og når. De tas vare på i fem år. Der ser du også overvåkingen, og kollegaer som ikke bruker Claude, kan gjøre kundekontrollen selv.</p>
      <a class="btn lg" href="#/dashboard">Om Kløver Dashboard ${ic('arrow')}</a>
    </div>
    <div class="arkiv-scene rv"><div class="shade"></div>
      <div class="ag-rap"><div class="ag-rap-h"><span class="tile-kl">${KLOVER_SVG}</span><span><small>Rapport</small><b>Kundekontroll</b></span></div>
        <ul>${AG_RAPPORT.map(x => `<li><span class="hk">${ic('check')}</span><span>${x}</span></li>`).join('')}</ul>
        <p class="cl-fine">Lagres etter <a class="pv-lenke" href="#/databehandleravtale">databehandleravtalen</a>.</p></div>
    </div>
  </div></div></section>
  ${rkSeksjon()}
  <section class="sec" id="med"><div class="wrap">${clFunksjoner()}</div></section>
  <section class="sec fri-sec" id="sla-opp" aria-labelledby="h-fri"><div class="wrap"><div class="fri">
    <div class="fri-in">
      <h2 class="h1 fri-h" id="h-fri">Slå opp et selskap.</h2>
      <p class="fri-lead">Regnskap, eiere, roller og topplister for alle norske selskaper. Gratis, rett fra registrene.</p>
      <div id="hs"></div>
      <div class="fri-chips"><a class="chip-d" href="#/selskap/819731322">Norgesgruppen ASA</a><a class="chip-d" href="#/selskap/975959171?til=eiere">Hvem eier Kiwi?</a><a class="chip-d" href="#/topplister">Topplister 2025</a></div>
    </div>
    ${pnPanels()}
  </div></div></section>
  <section class="sec" id="tl-prev"><div class="wrap">
    <div class="lab">Topplister</div>
    <div class="block-h"><h2 class="h2 rv">Hvem tjener mest<br>der du bor?</h2>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap" class="rv">${sel('fy', [['', 'Hele landet'], ...FYLKER.map(f => [f, f])], '', 'Velg fylke')}<a class="btn" href="#/topplister">Alle topplister ${ic('arrow')}</a></div></div>
    <div class="grid3 tl-prev" id="tlp">${skelCard(5).repeat(3)}</div>
    <div class="hl-inng rv">${HL_TEGN}
      <div class="hl-inng-t"><span class="hl-inng-lab">Toppliste</span><a class="hl-inng-a" href="#/topplister/holding"><b>Hvem har mest i holdingselskapet?</b></a><span class="hl-inng-tx" id="hl-p">Holdingselskapene der én person eier minst halvparten, rangert etter egne tall i regnskapet.</span></div>
      <span class="btn hl-inng-k" aria-hidden="true">Se hele lista${ic('arrow')}</span></div>
  </div></section>
  <section class="sec alt" id="pg-sec"><div class="wrap">
    <div class="block-h"><div><h2 class="h2 rv">Hvem er størst,<br><span class="mut2">år for år?</span></h2>
      <p>De ti største konsulentselskapene i Oslo, innen IT og rådgivning, og plassen deres på topplista de tre siste regnskapsårene.</p></div>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap" class="rv"><div class="seg" id="pg-valg" data-thumb role="tablist" aria-label="Toppliste"><button type="button" role="tab" class="on" aria-selected="true" data-pg="oms">Omsetning</button><button type="button" role="tab" aria-selected="false" data-pg="tjente">Resultat</button><button type="button" role="tab" aria-selected="false" data-pg="ek">Egenkapital</button></div>
        <a class="btn" id="pg-cta" href="${pgLenke('oms')}">Lag din egen graf ${ic('arrow')}</a></div></div>
    <div class="pg-kort" id="pg-f">${pgSkjelett(10)}</div>
  </div></section>
  ${esSection()}
  <section class="sec sec-tall"><div class="wrap">
    <h2 class="h2 rv tl-h">Hele næringslivet,<br><span class="mut2">rett fra registrene.</span></h2>
    <div class="tl">
      <article class="kpi-big tl-stor">
        <div class="n num"><span data-n="1182031" id="n-tot">0</span></div>
        <p class="tl-p">Virksomheter i Enhetsregisteret akkurat nå</p>
        <div class="tl-prikk" aria-hidden="true"></div>
        <div class="tl-sok" aria-hidden="true">
          <span class="tl-sted">${ic('sted')}<span id="tl-sted">Enhetsregisteret</span></span>
          <div class="tl-skriv"><span id="tl-navn"></span><i class="tl-mark"></i></div>
          <div class="tl-org" id="tl-org"></div>
        </div>
        <p class="tl-fot">Slå opp et hvilket som helst selskap, og se regnskapet, eierne og rollene.</p>
      </article>
      <article class="kpi-big tl-kort">
        <div class="n num"><span data-n="397000" id="n-topp">0</span></div>
        <p class="tl-p">Selskaper med regnskap i topplistene</p>
        <div class="tl-les" aria-hidden="true">
          <div class="tl-linje"><span>${TL_POSTER[0]}</span><span>${TL_POSTER[0]}</span></div>
          <div class="tl-linje"><span>${TL_POSTER[1]}</span><span>${TL_POSTER[1]}</span></div>
          <div class="tl-linje"><span>${TL_POSTER[2]}</span><span>${TL_POSTER[2]}</span></div>
          <span class="tl-pille"><i></i>Leser regnskapene</span>
        </div>
      </article>
      <article class="kpi-big tl-kort">
        <div class="n num"><span data-n="15">0</span><small>fylker</small></div>
        <p class="tl-p">Sammenlign helt ned på kommunenivå</p>
        <div class="tl-kom" id="tl-kom">
          <div class="tl-kh">Virksomheter per kommune</div>
          ${TL_KOMMUNER.map(([nr, navn]) => `<div class="tl-r" data-kn="${nr}"><span class="tl-av">${ic('sted')}</span><span class="tl-kn">${navn}</span><span class="tl-b"><i></i></span><span class="tl-v num"></span></div>`).join('')}
        </div>
      </article>
    </div>
    <p class="src kpi-src">Kilder: Enhetsregisteret og Regnskapsregisteret.</p>
  </div></section>
  <section class="sec alt"><div class="wrap">
    <div class="lab in">Segmenter</div>
    <div class="fsg">
      <div class="fsg-t rv">
        <h2 class="h2">Finn selskapene<br><span class="mut2">som passer deg.</span></h2>
        <p>Velg bransje, område, selskapsform, antall ansatte, omsetning, driftsresultat og om de har telefon, e-post eller nettside. Kløver går gjennom hele Enhetsregisteret og regnskapene, og viser antall treff med en gang.</p>
        <a class="btn lg fs-cta" href="#/segmenter">Åpne Segmenter ${ic('arrow')}</a>
      </div>
      <div class="sgd glass rv" id="sgd" aria-label="Eksempler fra Segmenter"></div>
    </div>
  </div></section>
  ${kigSlutt()}
  <section class="sec kontakt"><div class="wrap">
    <div class="lab in">Kontakt oss</div>
    <div class="fs">
      <h2 class="h2 rv">Spørsmål eller innspill?<br><span class="mut2">Skriv til oss.</span></h2>
      <div class="fs-t rv">
        <p>Om abonnementet, Kløver MCP for Claude, Kløver Dashboard eller noe du savner. Ser du et tall som ikke stemmer, si fra, så sjekker vi det.</p>
        <div class="fk-epost"><span class="fk-adr">${ic('mail')}<span>kontakt@kloverdata.no</span></span><button class="fk-kopi" type="button" data-kopier="kontakt@kloverdata.no" aria-label="Kopier e-postadressen">${ic('copy')}<span data-t="Kopier">Kopier</span></button></div>
      </div>
    </div>
  </div></section>
`;
  pnStart();
  karStart();
  segDemo();
  tallStart();
  ordStart();
  sitStart();
  vlKoble();
  rkLoop($('.rk-demo', V));
  $('#hs').append(makeSearch({ mode: 'hero' }).el);
  $('#es').append(makeSearch({ mode: 'hero', placeholder: 'Søk etter person eller selskap' }).el);
  kigSok();
  // Tallene kommer fra aksjonærregisteret i eierdatabasen
  regMeta().then(m => {
    const sub = $('#es-sub');
    if (sub && m) sub.textContent = `Søk blant ${nf.format(m.personer)} personer og ${nf.format(m.selskaper)} aksjeselskaper i Aksjonærregisteret. Vi følger eierskapet gjennom alle holdingselskapene og regner ut den reelle andelen.`;
  });
  // Antallet holdingselskaper på holdingkortet. Samme oppslag som boksen på topplistesiden, så svaret huskes dit.
  holdingTopp({ liste: 'eq', n: 5 }).then(d => {
    const p = $('#hl-p'), n = d?.meta?.holdingselskaper;
    if (p && n) p.textContent = `${nf.format(n)} holdingselskaper der én person eier minst halvparten, rangert etter egne tall i regnskapet.`;
  });
  $$('[data-scroll]').forEach(el => el.addEventListener('click', () => $(el.dataset.scroll).scrollIntoView({ behavior: 'smooth', block: 'start' })));
  api('enhetsregisteret/api/enheter?size=1').then(d => {
    const n = d?.page?.totalElements; if (!n) return;
    const el = $('#n-tot'); if (el) { el.dataset.n = n; if (el.closest('.in')) el.textContent = nf.format(n); }
  });
  loadMeta().then(m => {
    const el = $('#n-topp'); if (!m || !el) return;
    el.dataset.n = m.selskaper; if (el.closest('.in')) el.textContent = nf.format(m.selskaper);
  });
  const fySel = $('#tl-prev select');
  let fy = ''; try { fy = localStorage.getItem('klover.fylke') || ''; } catch (e) { /* */ }
  fySel.value = fy;
  let tok = 0;
  const renderPrev = async () => {
    const base = { fylke: fy, år: '2025', n: 5 }, my = ++tok;
    const job = Promise.all([['lonnsom', 1e7], ['oms', 0], ['tjente', 0]].map(([k, min]) => rankRows({ ...base, liste: k, min, total: 0 })));
    const lists = await slow(job, 120, () => { if (my === tok && $('#tlp')) $('#tlp').innerHTML = skelCard(5).repeat(3); });
    if (my !== tok || !$('#tlp')) return;
    $('#tlp').innerHTML = lists.map(({ p, rows, feil }) => {
      const k = p.k, qs = new URLSearchParams({ liste: k, ...(fy ? { fylke: fy } : {}) });
      return `<article class="card glass rv in"><div class="vt">${esc(p.s)}</div><h3>${esc(p.t)}<a class="lnk" style="font-size:11.44px" href="#/topplister?${qs}">Se alle</a></h3>
        ${rows.map((r, i) => `<a class="mrow" href="#/selskap/${r.c.org}"><span class="n">${i + 1}</span><b>${esc(nice(r.c.navn))}</b><span class="v num">${p.f(r.v)}</span></a>`).join('') || `<p class="muted">${feil ? 'Klarte ikke å hente listen akkurat nå.' : 'Ingen treff.'}</p>`}</article>`;
    }).join('');
  };
  fySel.addEventListener('change', () => { fy = fySel.value; try { localStorage.setItem('klover.fylke', fy); } catch (e) { /* */ } renderPrev(); });
  renderPrev();
  pgForside();
  onV('click', kjopKlikk); // kjøpsknappen i Claude-seksjonen
  clVeksle();
  if (q?.get('til')) rullTil(q.get('til'), false);
}

// ---------- Segmentering (#/segmenter) ----------
// Samme oppsett som «Lag din egen liste» på topplistesiden, med filtrene Proff har i tillegg: selskapsform, driftsinntekter,
// driftsresultat, antall ansatte og om virksomheten har registrert telefon, e-post, postadresse eller nettside.
// Data fra /segment i Workeren (proxy/segment.js), som dekker alle hovedenheter i Enhetsregisteret.
const SEG_FORMER = [['AS', 'Aksjeselskap'], ['ASA', 'Allmennaksjeselskap'], ['ENK', 'Enkeltpersonforetak'], ['NUF', 'Utenlandsk foretak (NUF)'],
  ['ANS', 'Ansvarlig selskap'], ['DA', 'Selskap med delt ansvar'], ['SA', 'Samvirkeforetak'], ['STI', 'Stiftelse'],
  ['FLI', 'Forening, lag eller innretning'], ['BRL', 'Borettslag'], ['ESEK', 'Eierseksjonssameie']];
const SEG_KONTAKT = [['tlf', 'Telefon'], ['epost', 'E-post'], ['post', 'Postadresse'], ['web', 'Nettside']];
const SEG_SORT = [['rev', 'Størst omsetning'], ['op', 'Størst driftsresultat'], ['ans', 'Flest ansatte'], ['nyeste', 'Nyeste'], ['navn', 'Navn']];
const SEG_KR = [[1e5, '100 000 kr'], [5e5, '500 000 kr'], [1e6, '1 mill.'], [5e6, '5 mill.'], [1e7, '10 mill.'], [5e7, '50 mill.'], [1e8, '100 mill.'], [5e8, '500 mill.'], [1e9, '1 mrd.'], [1e10, '10 mrd.']];
const SEG_RES = [[-1e8, 'Minus 100 mill.'], [-1e7, 'Minus 10 mill.'], [-1e6, 'Minus 1 mill.'], [0, '0 kr'], [1e6, '1 mill.'], [1e7, '10 mill.'], [1e8, '100 mill.'], [1e9, '1 mrd.']];
const SEG_ANS = [[0, '0'], [1, '1'], [5, '5'], [10, '10'], [20, '20'], [50, '50'], [100, '100'], [250, '250'], [500, '500'], [1000, '1 000']];
// Stiftelsesår: hvert år tilbake til 2000, deretter hvert tiår
const SEG_AAR = [...Array.from({ length: new Date().getFullYear() - 1999 }, (_, i) => String(new Date().getFullYear() - i)), '1990', '1980', '1970', '1960', '1950', '1900'].map(y => [y, y]);
const SEG_TOM = { fylke: '', kommune: '', bransje: '', nace: '', form: '', rev_min: '', rev_max: '', op_min: '', op_max: '', ans_min: '', ans_max: '', stiftet_min: '', stiftet_max: '', tlf: '', epost: '', post: '', web: '', aktiv: '1', sort: 'rev' };
const SEG_EKSTRA = ['nace', 'rev_min', 'rev_max', 'op_min', 'op_max', 'ans_min', 'ans_max', 'stiftet_min', 'stiftet_max', 'tlf', 'epost', 'post', 'web'];
// Næringskodene med navn og antall aktive virksomheter (data/naeringskoder.json, laget med scripts/bygg_naeringskoder.py)
let NK = null;
const lastNk = async () => NK || (NK = await getJSON('data/naeringskoder.json'));
const seksjonAv = k => SECTIONS.find(s => +k.slice(0, 2) >= s[1] && +k.slice(0, 2) <= s[2])?.[0];
const nkTekst = k => (k.length === 6 ? `${k} ${NK?.find(x => x[0] === k)?.[1] || ''}`.trim() : `Næringskoder som begynner på ${k}`);

async function segmentering(q) {
  await loadMeta();
  document.title = 'Segmentering – Kløver';
  const st = { ...SEG_TOM };
  for (const k of Object.keys(SEG_TOM)) if (q.has(k)) st[k] = q.get(k);
  if (st.nace) await lastNk();
  let open = SEG_EKSTRA.some(k => st[k]) || st.aktiv === '0', side = 0, rader = [], total = 0, over = false, tok = 0, kNy = false;
  // Tellingen stopper ved 10 000 (proxy/segment.js), og da står det «Over 10 000»
  const antallTekst = () => `${over ? 'Over ' : ''}${nf.format(total)} virksomheter`;
  V.innerHTML = `<div class="tl-page sg-page">
  <section class="ph sg-ph"><canvas class="field" aria-hidden="true"></canvas><div class="wrap"><h1 class="h1" id="sg-h1">Virksomheter</h1></div></section>
  <div class="wrap" style="padding-bottom:80px">
    <section class="tl-build" aria-labelledby="sg-h1">
      <div class="lists" role="tablist" aria-label="Sorter etter">${SEG_SORT.map(([k, t]) => `<button class="chip" role="tab" data-sort="${k}">${esc(t)}</button>`).join('')}</div>
      <div class="tb glass" id="sg-tb"></div>
      <div class="fpanel glass sg-fp" id="sg-fp" hidden></div>
      <div class="active-f" id="sg-af"></div>
      <p class="sr" aria-live="polite" id="sg-cnt"></p>
      <div class="rows glass" id="sg-rows">${skelRrows(10)}</div>
      <div id="sg-more" style="text-align:center;margin-top:16px"></div>
      <p class="note">${ic('info')} <span>Segmenteringen omfatter alle hovedenheter i Enhetsregisteret og oppdateres hver natt. Omsetning og driftsresultat er fra siste regnskap i Regnskapsregisteret, så virksomheter uten regnskap, som de fleste enkeltpersonforetak, har ikke tall. Listen viser om telefon og e-post er registrert. Selve opplysningene står på selskapssiden.</span></p>
    </section>
  </div></div>`;
  starField($('.ph .field'), { mode: 'breathe', sp: 11 });

  const qs = () => {
    const o = new URLSearchParams();
    for (const [k, v] of Object.entries(st)) if (v !== '' && v !== SEG_TOM[k]) o.set(k, v);
    return o;
  };
  const kort = v => (Math.abs(v) >= 1e6 ? tabKr(v) : nf.format(v) + ' kr');
  const naceListe = () => st.nace.split(',').filter(Boolean);
  const omrade = () => (st.kommune && kommuneNavn(st.kommune)) || st.fylke || 'hele Norge';
  const brikker = () => [
    st.fylke && ['fylke', st.fylke], st.kommune && ['kommune', kommuneNavn(st.kommune)],
    st.bransje && ['bransje', SECTIONS.find(s => s[0] === st.bransje)?.[3]], ...naceListe().map(k => ['nace:' + k, nkTekst(k)]), st.form && ['form', st.form],
    (st.rev_min || st.rev_max) && ['rev', `Driftsinntekter ${st.rev_min && st.rev_max ? `${kort(+st.rev_min)} til ${kort(+st.rev_max)}` : st.rev_min ? `over ${kort(+st.rev_min)}` : `under ${kort(+st.rev_max)}`}`],
    (st.op_min || st.op_max) && ['op', `Driftsresultat ${st.op_min && st.op_max ? `${kort(+st.op_min)} til ${kort(+st.op_max)}` : st.op_min ? `over ${kort(+st.op_min)}` : `under ${kort(+st.op_max)}`}`],
    (st.ans_min || st.ans_max) && ['ans', `${st.ans_min && st.ans_max ? `${st.ans_min} til ${st.ans_max}` : st.ans_min ? `Minst ${st.ans_min}` : `Høyst ${st.ans_max}`} ansatte`],
    (st.stiftet_min || st.stiftet_max) && ['stiftet', st.stiftet_min && st.stiftet_min === st.stiftet_max ? `Stiftet i ${st.stiftet_min}` : st.stiftet_min && st.stiftet_max ? `Stiftet ${st.stiftet_min} til ${st.stiftet_max}` : st.stiftet_min ? `Stiftet ${st.stiftet_min} eller senere` : `Stiftet ${st.stiftet_max} eller tidligere`],
    ...SEG_KONTAKT.filter(([k]) => st[k]).map(([k, t]) => [k, `Med ${t.toLowerCase()}`]),
    st.aktiv === '0' && ['aktiv', 'Også konkurs og avvikling'],
  ].filter(Boolean);

  // Verdien til høyre i raden følger sorteringen, som i topplistene
  const verdi = r => (st.sort === 'op' ? [r.op != null ? kr(r.op) : '–', r.rev != null ? 'Omsetning ' + kr(r.rev) : '', r.op]
    : st.sort === 'ans' ? [r.ans != null ? nf.format(r.ans) + ' ansatte' : '–', r.rev != null ? 'Omsetning ' + kr(r.rev) : '', r.ans]
    : st.sort === 'nyeste' ? [r.stiftet ? fmtDate(r.stiftet) : '–', 'Stiftet', null]
    : [r.rev != null ? kr(r.rev) : '–', r.op != null ? 'Driftsresultat ' + kr(r.op) : st.sort === 'navn' ? 'Omsetning' : '', st.sort === 'navn' ? null : r.rev]);
  const radHtml = (r, i) => {
    const [v, sub] = verdi(r);
    const kt = [r.tlf && 'Tlf', r.epost && 'E-post', r.web && 'Web'].filter(Boolean);
    return `<a class="rrow" href="#/selskap/${r.orgnr}"><span class="rn num">${String(i + 1).padStart(2, '0')}</span>
      <div style="min-width:0"><b>${esc(nice(r.navn))}</b><span class="s">${(() => { const k = r.knr ? kommuneNavn(r.knr) : '', mer = [SECTIONS.find(s => s[0] === r.seksjon)?.[3], r.form].filter(Boolean).join(' · '); return esc(k) + (mer ? `<span class="sg-mer">${k ? ' · ' : ''}${esc(mer)}</span>` : ''); })()}</span>${kt.length ? `<span class="sg-kt">${kt.map(t => `<i>${t}</i>`).join('')}</span>` : ''}</div>
      <div class="val"><strong class="num">${esc(v)}</strong><span class="s">${esc(sub)}</span></div></a>`;
  };

  const nkBoks = document.createElement('div');
  nkBoks.className = 'sg-nk';
  nkBoks.innerHTML = `<label for="sg-nk-in">Næringskode</label>
    <div class="sg-nk-s">${ic('search')}<input id="sg-nk-in" type="search" autocomplete="off" spellcheck="false" placeholder="Søk etter næring eller kode, for eksempel restaurant eller 56.1" role="combobox" aria-expanded="false" aria-controls="sg-nk-l" aria-autocomplete="list"></div>
    <ul class="sg-nk-l" id="sg-nk-l" role="listbox" aria-label="Næringskoder" hidden></ul>`;
  const nkInn = $('input', nkBoks), nkL = $('ul', nkBoks);
  let nkValg = [], nkAktiv = -1;
  // Forslag: kode eller starten på en kode («56», «56.1», «561»), eller ord i navnet. Mest brukte koder først.
  const nkForslag = s => {
    const q = s.trim().toLowerCase().replace(',', '.');
    if (!q || !NK) return [];
    const valgt = new Set(naceListe()), iBransje = k => !st.bransje || seksjonAv(k) === st.bransje;
    let ut = [];
    if (/^\d{2}(\.\d{0,3})?$/.test(q) || /^\d{3,5}$/.test(q)) {
      const pre = /^\d{3,5}$/.test(q) ? q.slice(0, 2) + '.' + q.slice(2) : q.replace(/\.$/, '');
      const treff = NK.filter(([k]) => k.startsWith(pre) && iBransje(k));
      if (pre.length < 6 && treff.length > 1) ut.push([pre, `Alle som begynner på ${pre}`, treff.reduce((t, x) => t + x[2], 0), 1]);
      ut.push(...treff);
    } else {
      // Ord som ikke gir treff, kortes ned til minst fire bokstaver («frisør» finner Frisering, «regnskapsfører» finner Regnskap)
      let ord = q.split(/\s+/);
      const finn = o => NK.filter(([k, n]) => iBransje(k) && o.every(w => n.toLowerCase().includes(w)));
      ut = finn(ord);
      for (let L = Math.max(...ord.map(o => o.length)) - 1; !ut.length && L >= 4; L--) ut = finn(ord = ord.map(o => o.slice(0, L)));
      // Treff i starten av et ord først, deretter de mest brukte kodene
      const iStart = n => ord.filter(o => new RegExp('(^|[^a-zæøå])' + o.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(n.toLowerCase())).length;
      ut.sort((a, b) => iStart(b[1]) - iStart(a[1]) || b[2] - a[2]);
    }
    return ut.filter(x => !valgt.has(x[0])).slice(0, 8);
  };
  const nkMarker = () => {
    $$('li[data-nk]', nkL).forEach((li, i) => li.setAttribute('aria-selected', i === nkAktiv));
    if (nkAktiv >= 0) nkInn.setAttribute('aria-activedescendant', 'sg-nk-' + nkAktiv); else nkInn.removeAttribute('aria-activedescendant');
  };
  const nkLukk = () => { nkL.hidden = true; nkInn.setAttribute('aria-expanded', 'false'); nkInn.removeAttribute('aria-activedescendant'); };
  const nkTegn = async () => {
    if (!NK) { await lastNk(); if (!NK) { nkL.innerHTML = '<li class="sg-nk-tom">Klarte ikke å hente næringskodene</li>'; nkL.hidden = false; return; } }
    nkValg = nkForslag(nkInn.value); nkAktiv = nkValg.length ? 0 : -1;
    nkL.innerHTML = nkValg.map(([k, n, a, pre], i) => `<li role="option" id="sg-nk-${i}" data-nk="${esc(k)}"><b>${esc(pre ? k + '…' : k)}</b><span>${esc(n)}</span><small title="Aktive virksomheter">${nf.format(a)}</small></li>`).join('')
      || (nkInn.value.trim() ? `<li class="sg-nk-tom">Ingen næringskoder passer${st.bransje ? ' i bransjen du har valgt' : ''}</li>` : '');
    nkL.hidden = !nkL.innerHTML; nkInn.setAttribute('aria-expanded', String(!nkL.hidden)); nkMarker();
  };
  const nkVelg = k => {
    const l = naceListe();
    if (!l.includes(k) && l.length < 20) l.push(k);
    st.nace = l.join(',');
    // En næringskode i en annen bransje enn den som er valgt, ville gitt null treff
    if (st.bransje && seksjonAv(k) !== st.bransje) st.bransje = '';
    nkInn.value = ''; nkLukk(); hent(); nkInn.focus();
  };
  nkInn.addEventListener('focus', () => lastNk());
  nkInn.addEventListener('input', nkTegn);
  nkInn.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (nkL.hidden) { nkTegn(); return; }
      e.preventDefault(); nkAktiv = (nkAktiv + (e.key === 'ArrowDown' ? 1 : -1) + nkValg.length) % Math.max(nkValg.length, 1); nkMarker();
    } else if (e.key === 'Enter') { e.preventDefault(); if (nkValg[nkAktiv]) nkVelg(nkValg[nkAktiv][0]); }
    else if (e.key === 'Escape') nkLukk();
  });
  // mousedown, så valget skjer før feltet mister fokus
  nkL.addEventListener('mousedown', e => { const li = e.target.closest('[data-nk]'); if (li) { e.preventDefault(); nkVelg(li.dataset.nk); } });
  nkBoks.addEventListener('focusout', () => setTimeout(() => { if (!nkBoks.contains(document.activeElement)) nkLukk(); }, 0));

  const tegnKontroller = () => {
    $$('[data-sort]').forEach(b => { b.classList.toggle('on', b.dataset.sort === st.sort); b.setAttribute('aria-selected', b.dataset.sort === st.sort); });
    const kommuner = (TMETA?.kommuner || []).filter(k => k[2] === st.fylke);
    $('#sg-tb').innerHTML = `<label class="tl-f">Fylke${sel('fylke', [['', 'Hele landet'], ...FYLKER.map(f => [f, f])], st.fylke, 'Fylke')}</label>
      ${st.fylke ? `<label class="tl-f tl-kom${kNy ? ' ny' : ''}">Kommune${sel('kommune', [['', `Hele ${st.fylke}`], ...kommuner.map(k => [k[0], k[1]])], st.kommune, 'Kommune')}</label>` : ''}
      <label class="tl-f">Bransje${sel('bransje', [['', 'Alle bransjer'], ...SECTIONS.map(s => [s[0], s[3]])], st.bransje, 'Bransje')}</label>
      <label class="tl-f">Selskapsform${sel('form', [['', 'Alle selskapsformer'], ...SEG_FORMER.map(([k, t]) => [k, `${k} · ${t}`])], st.form, 'Selskapsform')}</label>
      <button class="btn ghost" data-sg="open" aria-expanded="${open}" aria-controls="sg-fp">${ic('filter')} Flere filtre</button><span class="sp"></span><span class="muted num" style="font-size:12.32px" id="sg-tot">${total ? antallTekst() : ''}</span>`;
    kNy = false;
    const grense = [['', 'Ingen grense']];
    $('#sg-fp').hidden = !open;
    $('#sg-fp').innerHTML = `<label>Driftsinntekter fra${sel('rev_min', [...grense, ...SEG_KR], st.rev_min, 'Driftsinntekter fra')}</label>
      <label>Driftsinntekter til${sel('rev_max', [...grense, ...SEG_KR], st.rev_max, 'Driftsinntekter til')}</label>
      <label>Driftsresultat fra${sel('op_min', [...grense, ...SEG_RES], st.op_min, 'Driftsresultat fra')}</label>
      <label>Driftsresultat til${sel('op_max', [...grense, ...SEG_RES], st.op_max, 'Driftsresultat til')}</label>
      <label>Ansatte fra${sel('ans_min', [...grense, ...SEG_ANS], st.ans_min, 'Ansatte fra')}</label>
      <label>Ansatte til${sel('ans_max', [...grense, ...SEG_ANS], st.ans_max, 'Ansatte til')}</label>
      <label>Stiftet fra${sel('stiftet_min', [...grense, ...SEG_AAR], st.stiftet_min, 'Stiftet fra')}</label>
      <label>Stiftet til${sel('stiftet_max', [...grense, ...SEG_AAR], st.stiftet_max, 'Stiftet til')}</label>
      <label>Vis${sel('aktiv', [['1', 'Bare aktive'], ['0', 'Også konkurs og avvikling']], st.aktiv, 'Vis')}</label>
      <div class="sg-kt-f"><span>Vis kun virksomheter med</span><div>${SEG_KONTAKT.map(([k, t]) => `<button type="button" class="chip${st[k] ? ' on' : ''}" data-kt="${k}" aria-pressed="${!!st[k]}">${t}</button>`).join('')}</div></div>`;
    $('#sg-fp').prepend(nkBoks);
    const af = brikker();
    $('#sg-af').innerHTML = af.length ? af.map(([k, t]) => `<button class="chip ex" data-rm="${k}" aria-label="Fjern filter ${esc(t)}">${esc(t)}<span class="x" aria-hidden="true">✕</span></button>`).join('') + '<button class="lnk" data-sg="reset" style="font-size:11.44px">Nullstill</button>' : '';
  };

  const hent = async (mer = false) => {
    const my = ++tok;
    if (!mer) {
      side = 0; rader = [];
      history.replaceState(null, '', '#/segmenter' + (qs().toString() ? '?' + qs() : ''));
      tegnKontroller();
      $('#sg-h1').innerHTML = `Virksomheter <span class="muted">i ${esc(omrade())}</span>`;
    }
    const o = qs(); o.set('side', side); o.set('n', 25);
    const d = await slow(getJSON(`${TOPP_API}/segment?${o}`), 120, () => { if (my === tok && !mer) { $('#sg-rows').innerHTML = skelRrows(10); $('#sg-more').innerHTML = ''; } });
    if (my !== tok || !$('#sg-rows')) return;
    if (!d || d.feil) {
      $('#sg-rows').innerHTML = '<div class="empty">Klarte ikke å hente listen akkurat nå. <button class="lnk" data-sg="retry">Prøv igjen</button></div>';
      $('#sg-tot').textContent = ''; $('#sg-more').innerHTML = ''; return;
    }
    total = d.total; over = !!d.over; rader = mer ? [...rader, ...d.rader] : d.rader;
    $('#sg-tot').textContent = antallTekst();
    $('#sg-cnt').textContent = `${antallTekst()} passer filtrene`;
    $('#sg-rows').innerHTML = rader.length ? rader.map((r, i) => radHtml(r, i)).join('')
      : '<div class="empty">Ingen virksomheter passer filtrene. <button class="lnk" data-sg="reset">Nullstill filtrene</button></div>';
    const igjen = total - rader.length, kan = side + 1 < (d.maks_sider || 40);
    $('#sg-more').innerHTML = igjen > 0 && kan ? `<button class="btn" data-sg="more">Vis flere (${nf.format(Math.min(25, igjen))} til)</button>`
      : igjen > 0 ? `<p class="muted" style="font-size:11.44px">Viser de ${nf.format(rader.length)} første. Snevre inn filtrene for å se flere.</p>` : '';
  };

  onV('click', e => {
    const t = e.target.closest('[data-sort],[data-sg],[data-rm],[data-kt]'); if (!t) return;
    if (t.dataset.sort) st.sort = t.dataset.sort;
    if (t.dataset.sg === 'open') { open = !open; tegnKontroller(); return; }
    if (t.dataset.sg === 'more') { side++; hent(true); return; }
    if (t.dataset.sg === 'reset') Object.assign(st, SEG_TOM, { sort: st.sort });
    if (t.dataset.kt) st[t.dataset.kt] = st[t.dataset.kt] ? '' : '1';
    if (t.dataset.rm) {
      const k = t.dataset.rm;
      if (k.startsWith('nace:')) st.nace = naceListe().filter(x => x !== k.slice(5)).join(',');
      else if (['rev', 'op', 'ans', 'stiftet'].includes(k)) { st[k + '_min'] = ''; st[k + '_max'] = ''; } else st[k] = SEG_TOM[k];
      if (k === 'fylke') st.kommune = '';
    }
    hent();
  });
  onV('change', e => {
    const f = e.target.dataset.f; if (!f || !(f in st)) return;
    st[f] = e.target.value;
    if (f === 'fylke') { st.kommune = ''; kNy = !!st.fylke; }
    // Næringskoder utenfor den nye bransjen fjernes
    if (f === 'bransje' && st.bransje) st.nace = naceListe().filter(k => seksjonAv(k) === st.bransje).join(',');
    hent();
  });
  hent();
}

// ---------- Topplister-side ----------
// ---------- Nye topplister (#/lister) ----------
// Tre lister fra databasen.
async function listIdeas() {
  document.title = 'Nye topplister – Kløver';
  const Y = '2025';
  const st = { kons: 'mest', adv: 'net' };
  const short = c => (c.nace === '62.200' ? 'IT-konsulent' : c.nace === '70.200' ? 'Rådgivning' : '');
  const co = (c, val, sub) => ({ href: `#/selskap/${c.org}`, name: nice(c.navn), val, sub });
  const ans = c => `${nf.format(c.ans)} ansatte`;
  // Spørringene mot databasen. Bare AS og ASA (standard i Workeren).
  const Q = {
    kons: () => ({ liste: 'drift_per_ansatt', nace: '70.200,62.200', kommune: '0301', minans: 5, min: 5e6, dir: st.kons === 'mest' ? -1 : 1, n: 10 }),
    adv: () => ({ liste: { net: 'tjente', rev: 'oms', per: 'resultat_per_ansatt' }[st.adv], nace: '69.100', minans: 5, n: 10 }),
    regn: () => ({ liste: 'lonnsom', nace: '69.202', kommune: '0301', min: 3e6, n: 10 }),
  };
  const R = {
    // 1. Konsulentselskaper i Oslo: driftsresultat per ansatt
    kons: d => d?.rader.map(c => co(c, kr(c.v), `${short(c)} · ${ans(c)} · driftsresultat ${kr(c.op)}`)),
    // 3. Advokatselskaper: tjente mest
    adv: d => d?.rader.map(c => co(c, kr(c.v), st.adv === 'rev' ? `Årsresultat ${kr(c.net)} · ${ans(c)}` : `Omsetning ${kr(c.rev)} · ${ans(c)}`)),
    // 4. Regnskapsselskaper i Oslo: høyest driftsmargin
    regn: d => d?.rader.map(c => co(c, pc(c.v), `Driftsresultat ${kr(c.op)} · omsetning ${kr(c.rev)}`)),
  };
  const seg = (k, opts) => `<div class="seg" data-thumb data-idea="${k}" role="tablist">${opts.map(([v, t]) => `<button type="button" role="tab" data-v="${v}" class="${st[k] === v ? 'on' : ''}" aria-selected="${st[k] === v}">${t}</button>`).join('')}</div>`;
  const card = (id, kick, title, sub, ctl, foot) => `<article class="idea glass" id="${id}"><span class="ov-k">${kick}</span><h3>${title}</h3><p class="idea-s">${sub}</p>${ctl}<div class="idea-b">${skelRows(10)}</div><p class="idea-f">${foot}</p></article>`;
  // Siden tegnes med en gang med skjelett i listene, og hver liste fylles når den er hentet
  V.innerHTML = `<section class="ph"><canvas class="field" aria-hidden="true"></canvas><div class="wrap">
    <div class="crumb"><a href="#/topplister">Topplister</a><span>/</span><span>Nye lister</span></div>
    <h1 class="h1" style="font-size:clamp(36px,5.22vw,75.6px)">Nye topplister</h1>
    <p class="lead" style="margin-top:18px">Tre nye lister med regnskapene for ${Y}, for alle norske aksjeselskaper i bransjen.</p></div></section>
  <div class="wrap" style="padding-bottom:110px"><div class="ideas">
    ${card('i-kons', 'Oslo · Konsulentselskaper', 'Mest og minst lønnsomme per ansatt', `Driftsresultat delt på antall ansatte, ${Y}. Bedriftsrådgivning og IT-konsulenter med minst 5 ansatte og 5 mill. kr i omsetning.`, seg('kons', [['mest', 'Mest lønnsomme'], ['minst', 'Minst lønnsomme']]), '<span data-tot="kons"></span> Antall ansatte er det Enhetsregisteret oppgir i dag.')}
    ${card('i-adv', 'Hele landet · Advokatselskaper', `Advokatselskapene som tjente mest i ${Y}`, 'Juridisk tjenesteyting med minst 5 ansatte. Mange advokatfirmaer er organisert som DA eller ANS og har ikke offentlig regnskap, så de er ikke med.', seg('adv', [['net', 'Årsresultat'], ['rev', 'Omsetning'], ['per', 'Per ansatt']]), '<span data-tot="adv"></span>')}
    ${card('i-regn', 'Oslo · Regnskapsselskaper', `Høyest driftsmargin i ${Y}`, 'Driftsresultat delt på omsetning. Regnskapsføring og bokføring med ansatte og minst 3 mill. kr i omsetning.', '', '<span data-tot="regn"></span>')}
  </div>
  <p class="note">${ic('info')} <span>Kilder: Enhetsregisteret og Regnskapsregisteret (åpne data, NLOD). Bare aksjeselskaper (AS og ASA) er med. Bransjekodene er de nye fra SSB (SN2025).</span></p></div>`;
  starField($('.ph .field'), { mode: 'breathe', sp: 11 });
  $$('.ideas [data-thumb]').forEach(thumb);
  const ids = { kons: 'i-kons', adv: 'i-adv', regn: 'i-regn' };
  // Henter én liste; skjelettet vises igjen bare hvis svaret tar tid
  const load = async k => {
    const want = st[k], body = $(`#${ids[k]} .idea-b`);
    if (!body) return;
    const job = topp({ ...Q[k](), år: Y }).then(d => ({ rows: R[k](d), total: d?.total, over: d?.over }));
    const res = await slow(job, 120, () => { if (st[k] === want) body.innerHTML = skelRows(10); });
    if (st[k] !== want || !body.isConnected) return;
    body.innerHTML = hlRows(res.rows);
    const tot = $(`[data-tot="${k}"]`);
    if (tot && res.total != null) tot.textContent = `${res.over ? 'Over ' : ''}${nf.format(res.total)} selskaper med regnskap.`;
  };
  ['kons', 'adv', 'regn'].forEach(load);
  onV('click', e => {
    const b = e.target.closest('.idea [data-v]'); if (!b) return;
    const box = b.closest('[data-idea]'), k = box.dataset.idea; if (st[k] === b.dataset.v) return;
    st[k] = b.dataset.v;
    $$('button', box).forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', x === b); }); thumb(box);
    load(k);
  });
}

// Flere ideer på topplistesiden: fem tilfeldige av disse om gangen, som lastes inn i «Lag din egen liste»
const TL_POOL = [
  { liste: 'tjente', fylke: 'Vestland', kommune: '4601', t: 'Tjente mest i Bergen' },
  { liste: 'vekst', fylke: 'Trøndelag', t: 'Raskest vekst i Trøndelag' },
  { liste: 'ansatte', fylke: 'Oslo', t: 'Flest ansatte i Oslo' },
  { liste: 'lonnsom', bransje: 'J', t: 'Mest lønnsomme i IT og kommunikasjon' },
  { liste: 'tapte', t: 'Tapte mest i hele landet' },
  { liste: 'oms_per_ansatt', fylke: 'Rogaland', t: 'Omsetning per ansatt i Rogaland' },
  { liste: 'oms', bransje: 'F', t: 'Størst omsetning i bygg og anlegg' },
  { liste: 'solid', fylke: 'Nordland', t: 'Mest solide i Nordland' },
  { liste: 'tjente', bransje: 'I', t: 'Tjente mest på overnatting og servering' },
  { liste: 'vekst', fylke: 'Oslo', kommune: '0301', t: 'Raskest vekst i Oslo' },
  { liste: 'ek', fylke: 'Agder', t: 'Mest egenkapital i Agder' },
  { liste: 'lonnsom', fylke: 'Troms', t: 'Mest lønnsomme i Troms' },
  { liste: 'tjente', fylke: 'Trøndelag', kommune: '5001', t: 'Tjente mest i Trondheim' },
  { liste: 'oms', bransje: 'G', t: 'Størst omsetning i varehandel' },
  { liste: 'vekst', bransje: 'M', t: 'Raskest vekst i faglig tjenesteyting' },
];
const shuffle = a => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };

// ---------- Topplister: personlige holdingselskaper (#/topplister/holding) ----------
// Fra tabellen holding i eierdatabasen (proxy/holding.js, bygget med scripts/bygg_holding.py): holdingselskaper der
// én person eier minst halvparten, med holdingselskapets egne tall fra regnskapet. Ingen summer per person, for det
// ville vært et anslag på formue. Utbytte til eieren står ikke i registrene og er ikke med.
const HOLD_LISTER = [
  { k: 'eq', n: 'Egenkapital', t: 'Mest egenkapital', s: 'Sum egenkapital i balansen til holdingselskapet', i: 4, under: r => `Sum eiendeler ${kr(r[8])}` },
  { k: 'bank', n: 'Bankinnskudd og kontanter', t: 'Mest bankinnskudd og kontanter', s: 'Bankinnskudd og kontanter i balansen til holdingselskapet', i: 5, under: r => `Sum eiendeler ${kr(r[8])}` },
  { k: 'fin', n: 'Finansresultat', t: 'Størst finansresultat', s: 'Finansinntekter minus finanskostnader, blant annet utbytte fra selskapene holdingselskapet eier', i: 6, under: r => `Årsresultat ${kr(r[7])}` },
  { k: 'net', n: 'Årsresultat', t: 'Størst årsresultat', s: 'Årsresultatet til holdingselskapet', i: 7, under: r => `Finansresultat ${kr(r[6])}` },
  { k: 'ass', n: 'Sum eiendeler', t: 'Størst sum eiendeler', s: 'Sum eiendeler i balansen til holdingselskapet', i: 8, under: r => `Egenkapital ${kr(r[4])}` },
];
const HQ = new Map();
function holdingTopp(o) {
  const qs = new URLSearchParams({ liste: o.liste });
  if (o.fylke) qs.set('fylke', o.fylke);
  if (o.andel) qs.set('andel', o.andel);
  qs.set('n', o.n);
  const url = `${REG_API}/holding?${qs}`;
  if (!HQ.has(url)) HQ.set(url, getJSON(url).then(d => { if (!d?.rader) HQ.delete(url); return d?.rader ? d : null; }));
  return HQ.get(url);
}
// Topplistesiden åpner med de personlige holdingselskapene i en mørk boks: de fem første, og faner for tallet det
// rangeres etter. Hele lista med filtre er på #/topplister/holding.
const HSP_VALG = [['eq', 'Egenkapital'], ['bank', 'Bankinnskudd'], ['fin', 'Finansresultat']];
const hspSkel = () => Array.from({ length: 5 }, (_, i) => `<li class="hsp-rad"><span class="hsp-n num">${i + 1}</span><div class="hsp-m"><span class="skel hsp-sk1"></span><span class="skel hsp-sk2"></span></div><div class="hsp-v"><span class="skel hsp-sk3"></span></div></li>`).join('');
const hspBoks = () => `<section class="hsp" aria-labelledby="hsp-h">
  <div class="hsp-l">
    <div class="hsp-lab">${ic('user')}Personlige holdingselskaper</div>
    <h2 class="hsp-h" id="hsp-h">Hvem har mest i holding&shy;selskapet?</h2>
    <p class="hsp-p" id="hsp-p">Holdingselskapene der én person eier minst halvparten, rangert etter holdingselskapets egne tall i regnskapet.</p>
    <div class="hsp-t" role="tablist" aria-label="Ranger etter">${HSP_VALG.map(([k, t], i) => `<button type="button" role="tab" data-hsp="${k}" class="${i ? '' : 'on'}" aria-selected="${!i}" aria-controls="hsp-r">${t}</button>`).join('')}</div>
    <a class="btn hsp-cta" id="hsp-cta" href="#/topplister/holding">Se topp 100 ${ic('arrow')}</a>
  </div>
  <ol class="hsp-r" id="hsp-r">${hspSkel()}</ol>
</section>`;
// Eieren og eierandelen er fra aksjonærregisteret, tallet er holdingselskapets eget fra regnskapet
function hspRader(d, k) {
  const L = HOLD_LISTER.find(l => l.k === k);
  return d.rader.map((x, i) => {
    const [pid, pnavn, fodt, andel] = x[9];
    return `<li class="hsp-rad"><span class="hsp-n num">${i + 1}</span>
      <div class="hsp-m"><a href="#/selskap/${x[0]}"><b>${esc(nice(x[1]))}</b></a><span>Eies av <a href="#/person/${esc(pid)}">${esc(nice(pnavn))}</a>${fodt ? `, f. ${esc(fodt)}` : ''} · ${pc(andel)}</span></div>
      <div class="hsp-v"><strong class="num">${kr(x[L.i])}</strong></div></li>`;
  }).join('');
}
// «Øverst på listene»: nummer én i hele landet på seks av listene, med nummer to og tre under
const TL_REK = ['tjente', 'oms', 'ansatte', 'vekst', 'lonnsom', 'tapte'];
function rekKort(k, res) {
  const p = PRESETS.find(y => y.k === k), [a, ...rest] = res?.rows || [];
  const under = `${p.s}${p.min ? ` · ${MIN_T[p.min].toLowerCase()} i omsetning` : ''}`;
  const innhold = a ? `<strong class="rek-v num">${p.k === 'ansatte' ? `${nf.format(a.v)} ansatte` : p.f(a.v)}</strong>
      <a class="rek-n" href="#/selskap/${a.c.org}">${esc(nice(a.c.navn))}</a>
      <ol class="rek-f">${rest.map((r, i) => `<li><span class="num">${i + 2}</span><a href="#/selskap/${r.c.org}">${esc(nice(r.c.navn))}</a><span class="num">${p.f(r.v)}</span></li>`).join('')}</ol>`
    : res ? `<p class="muted rek-tom">${res.feil ? 'Klarte ikke å hente listen akkurat nå.' : 'Ingen treff.'}</p>`
    : '<span class="skel rek-sk1"></span><span class="skel rek-sk2"></span><span class="skel rek-sk3"></span>';
  return `<article class="rek glass" data-rek="${k}"><div class="rek-h"><h3>${esc(p.t)}</h3><span>${esc(under)}</span></div>${innhold}
    <button class="lnk rek-l" type="button" data-l="${k}" data-bygg>Se hele lista ${ic('arrow')}</button></article>`;
}
async function holdingListe(q) {
  const st = {
    liste: HOLD_LISTER.some(l => l.k === q.get('liste')) ? q.get('liste') : 'eq',
    fylke: FYLKER.includes(q.get('fylke')) ? q.get('fylke') : '', andel: q.get('andel') === '100' ? '100' : '', n: 25,
  };
  let tok = 0;
  V.innerHTML = `<div class="tl-page">
  <section class="ph"><canvas class="field" aria-hidden="true"></canvas><div class="wrap">
    <nav class="crumb" aria-label="Brødsmuler"><a href="#/topplister">Topplister</a><span aria-hidden="true">/</span><span>Holdingselskaper</span></nav>
    <h1 class="h1">Personlige holdingselskaper</h1>
    <p class="lead">Holdingselskapene der én person eier minst halvparten, rangert etter holdingselskapets egne tall i regnskapet.</p></div></section>
  <div class="wrap" style="padding-bottom:80px">
    <section class="tl-build hl-build" aria-label="Topplisten">
      <div class="lists" role="tablist" aria-label="Velg tall fra regnskapet">${HOLD_LISTER.map(l => `<button class="chip" role="tab" data-hl="${l.k}">${esc(l.n)}</button>`).join('')}</div>
      <div class="tb glass" id="tb"></div>
      <p class="sr" aria-live="polite" id="cnt"></p>
      <div class="rows glass" id="rows">${skelRrows(10)}</div>
      <div id="more" style="text-align:center;margin-top:16px"></div>
      <p class="note">${ic('info')} <span>Tallene er holdingselskapets egne fra Regnskapsregisteret, og sier ikke hva personen eier til sammen. Eieren og eierandelen er fra aksjonærregisteret hos Skatteetaten. Med er aksjeselskaper med næringskode for holding eller egeninvestering, eller med «Holding» eller «Invest» i navnet, der én person eier minst halvparten av aksjene. Utbytte fra selskapene holdingselskapet eier, regnes som finansinntekt. Utbytte holdingselskapet har betalt til eieren, står ikke i registrene og er derfor ikke med.</span></p>
    </section>
  </div></div>`;
  starField($('.ph .field'), { mode: 'breathe', sp: 11 });
  const sync = () => {
    const o = new URLSearchParams();
    if (st.liste !== 'eq') o.set('liste', st.liste);
    if (st.fylke) o.set('fylke', st.fylke);
    if (st.andel) o.set('andel', st.andel);
    history.replaceState(null, '', `#/topplister/holding${String(o) ? `?${o}` : ''}`);
  };
  const render = async () => {
    const my = ++tok, L = HOLD_LISTER.find(l => l.k === st.liste);
    document.title = `${L.t} – personlige holdingselskaper – Kløver`;
    $$('[data-hl]').forEach(b => { b.classList.toggle('on', b.dataset.hl === st.liste); b.setAttribute('aria-selected', b.dataset.hl === st.liste); });
    $('#tb').innerHTML = `<label class="tl-f">Fylke${sel('fylke', [['', 'Hele landet'], ...FYLKER.map(f => [f, f])], st.fylke, 'Fylke')}</label>
      <label class="tl-f">Eierandel${sel('andel', [['', 'Minst 50 %'], ['100', 'Eier alt (100 %)']], st.andel, 'Eierandel')}</label>`;
    const rows = $('#rows');
    const d = await slow(holdingTopp(st), 150, () => { if (my === tok) rows.innerHTML = skelRrows(10); });
    if (my !== tok) return;
    if (!d) {
      rows.innerHTML = '<div class="empty">Klarte ikke å hente listen akkurat nå. <button class="lnk" data-hl-igjen>Prøv igjen</button></div>';
      $('#more').innerHTML = '';
      return;
    }
    rows.innerHTML = d.rader.length ? d.rader.map((r, i) => {
      const [pid, pnavn, fodt, andel] = r[9];
      return `<div class="rrow hl-rad"><span class="rn num">${String(i + 1).padStart(2, '0')}</span>
      <div style="min-width:0"><a href="#/selskap/${r[0]}"><b>${esc(nice(r[1]))}</b></a><span class="s">Eies av <a href="#/person/${esc(pid)}">${esc(nice(pnavn))}</a>${fodt ? ` (f. ${esc(fodt)})` : ''} · ${pc(andel)}${r[2] ? ` · ${esc(r[2])}` : ''}</span></div>
      <div class="val"><strong class="num">${kr(r[L.i])}</strong><span class="s">${esc(L.under(r))}</span></div></div>`;
    }).join('') : '<div class="empty">Ingen holdingselskaper passer filtrene.</div>';
    $('#cnt').textContent = `Viser ${d.rader.length} holdingselskaper.`;
    $('#more').innerHTML = d.rader.length >= st.n && st.n < 100 ? '<button class="btn" data-hl-mer>Vis flere</button>' : '';
  };
  onV('click', e => {
    const l = e.target.closest('[data-hl]');
    if (l) { st.liste = l.dataset.hl; st.n = 25; sync(); render(); return; }
    if (e.target.closest('[data-hl-mer]')) { st.n = Math.min(100, st.n + 25); render(); return; }
    if (e.target.closest('[data-hl-igjen]')) render();
  });
  onV('change', e => {
    const f = e.target.closest('[data-f]');
    if (f) { st[f.dataset.f] = f.value; st.n = 25; sync(); render(); }
  });
  render();
}

async function toplists(q) {
  await loadMeta();
  const st = {
    liste: q.get('liste') || 'lonnsom', fylke: q.get('fylke') || '', kommune: q.get('kommune') || '', bransje: q.get('bransje') || '',
    år: q.get('år') || '2025', ans: q.get('ans') || '', form: q.get('form') || '', dir: +q.get('dir') || 0, n: +q.get('n') || 25,
    vis: q.get('vis') === 'graf' ? 'graf' : 'liste',
    // Fra lenker (grafen på forsiden): næringskoder og minste antall ansatte. Uten minans gjelder listas egen grense.
    nace: q.get('nace') || '', minans: q.has('minans') ? +q.get('minans') : undefined,
  };
  if (st.nace) await lastNk();
  const p0 = PRESETS.find(x => x.k === st.liste) || PRESETS[0];
  st.liste = p0.k;
  st.min = q.has('min') ? +q.get('min') : p0.min || 0;
  // Eldre lenker brukte kommunenavnet
  if (st.kommune && !/^\d{4}$/.test(st.kommune)) st.kommune = TMETA?.kommuner.find(k => k[1].toLowerCase() === st.kommune.toLowerCase())?.[0] || '';
  let open = !!(st.ans || st.form || (st.min && st.min !== (p0.min || 0))), tok = 0, picks = [], kNy = false;
  V.innerHTML = `<div class="tl-page">
  <section class="ph"><canvas class="field" aria-hidden="true"></canvas><div class="wrap">
    <h1 class="h1">Topplister</h1><p class="lead">Hvem tjener mest, vokser raskest og har flest ansatte blant ${TMETA ? nf.format(TMETA.selskaper) : 'alle'} norske aksjeselskaper.</p></div></section>
  <div class="wrap" style="padding-bottom:80px">
    ${hspBoks()}
    <section class="tl-rek" aria-labelledby="tl-rk">
      <div class="tl-sh"><div><h2 class="h3" id="tl-rk">Øverst på listene</h2><p class="muted">Nummer én i hele landet i regnskapsåret 2025.</p></div></div>
      <div class="rek-g" id="rek-g">${TL_REK.map(k => rekKort(k)).join('')}</div>
      <div class="tl-ide"><span class="tl-ide-l">Flere ideer:</span><span class="tl-ide-c" id="tl-ide"></span><button class="lnk" type="button" data-a="shuffle">Vis andre</button></div>
    </section>
    <section class="tl-build" id="bygg" aria-labelledby="tl-h2">
      <div class="tl-sh"><div><span class="lab">Lag din egen liste</span><h2 class="h2" id="tl-h2"></h2><p class="muted" id="tl-s"></p></div>
        <div class="seg" id="tl-vis" data-thumb role="tablist" aria-label="Visning"><button type="button" role="tab" data-v="liste" class="${st.vis === 'graf' ? '' : 'on'}" aria-selected="${st.vis !== 'graf'}">Liste</button><button type="button" role="tab" data-v="graf" class="${st.vis === 'graf' ? 'on' : ''}" aria-selected="${st.vis === 'graf'}">Graf</button></div></div>
      <div class="lists" role="tablist" aria-label="Velg toppliste">${PRESETS.map(x => `<button class="chip" role="tab" data-l="${x.k}">${esc(x.t)}</button>`).join('')}</div>
      <div class="tb glass" id="tb"></div>
      <div class="fpanel glass" id="fp" hidden></div>
      <div class="active-f" id="af"></div>
      <p class="sr" aria-live="polite" id="cnt"></p>
      <div class="rows glass" id="rows">${skelRrows(10)}</div>
      <div class="pg-kort glass" id="tl-pg" hidden></div>
      <div id="more" style="text-align:center;margin-top:16px"></div>
      <p class="note">${ic('info')} <span>Topplistene omfatter ${TMETA ? nf.format(TMETA.selskaper) : 'alle'} norske selskaper med regnskap i Regnskapsregisteret${TMETA ? `, hentet ${fmtDate(TMETA.generert)}` : ''}. Selskaper som er konkurs eller under avvikling, og utenlandske foretak (NUF) er ikke med. Regnskap i utenlandsk valuta er regnet om til kroner med Norges Banks årssnitt. Mest lønnsomme og mest solide gjelder selskaper med ansatte. Omsetning per ansatt bruker dagens antall ansatte fra Enhetsregisteret.</span></p>
    </section>
  </div></div>`;
  starField($('.ph .field'), { mode: 'breathe', sp: 11 });

  // Flere ideer: fem tilfeldige lister med sted eller bransje, som lastes inn i byggeren under
  let pool = shuffle(TL_POOL), at = 0;
  const showPicks = () => {
    picks = pool.slice(at, at + 5);
    if (picks.length < 5) { pool = shuffle(TL_POOL); at = 0; picks = pool.slice(0, 5); }
    at += 5;
    $('#tl-ide').innerHTML = picks.map((x, j) => `<button class="chip" type="button" data-pick="${j}">${esc(x.t)}</button>`).join('');
  };
  // Holdingselskapene: de fem første etter tallet i fanen
  let hspTok = 0;
  const hspLast = async k => {
    const my = ++hspTok, r = $('#hsp-r');
    $$('.hsp-t [data-hsp]').forEach(b => { b.classList.toggle('on', b.dataset.hsp === k); b.setAttribute('aria-selected', b.dataset.hsp === k); });
    $('#hsp-cta').href = `#/topplister/holding${k === 'eq' ? '' : `?liste=${k}`}`;
    const d = await slow(holdingTopp({ liste: k, n: 5 }), 150, () => { if (my === hspTok && r.isConnected) r.innerHTML = hspSkel(); });
    if (my !== hspTok || !r.isConnected) return;
    if (!d?.rader?.length) { r.innerHTML = `<li class="hsp-tom">Klarte ikke å hente listen akkurat nå. <button class="lnk" type="button" data-hsp="${k}">Prøv igjen</button></li>`; return; }
    if (d.meta?.holdingselskaper) $('#hsp-p').textContent = `${nf.format(d.meta.holdingselskaper)} holdingselskaper der én person eier minst halvparten, rangert etter holdingselskapets egne tall i regnskapet for ${d.meta.regnskapsår || 2025}.`;
    r.innerHTML = hspRader(d, k);
  };

  const sync = () => {
    const o = new URLSearchParams();
    Object.entries({ liste: st.liste, fylke: st.fylke, kommune: st.kommune, bransje: st.bransje, år: st.år !== '2025' && st.år, ans: st.ans, form: st.form, dir: st.dir || '', n: st.n !== 25 && st.n, nace: st.nace, minans: st.minans, vis: st.vis === 'graf' && 'graf' }).forEach(([k, v]) => v && o.set(k, v));
    const p = PRESETS.find(x => x.k === st.liste); if (st.min !== (p.min || 0)) o.set('min', st.min);
    history.replaceState(null, '', '#/topplister?' + o);
  };
  const render = async () => {
    const my = ++tok, p = PRESETS.find(x => x.k === st.liste);
    const where = (st.kommune && kommuneNavn(st.kommune)) || st.fylke || 'hele Norge';
    document.title = `${p.t} i ${where} – Kløver`;
    $('#tl-h2').innerHTML = `${esc(p.t)} <span class="muted">i ${esc(where)}</span>`;
    $('#tl-s').textContent = `${p.s} · regnskapsår ${st.år}.`;
    $$('[data-l]').forEach(b => { b.classList.toggle('on', b.dataset.l === st.liste); b.setAttribute('aria-selected', b.dataset.l === st.liste); });
    // Velger man et fylke, vises kommunene i fylket med en gang ved siden av
    const kommuner = (TMETA?.kommuner || []).filter(k => k[2] === st.fylke);
    $('#tb').innerHTML = `<label class="tl-f">Fylke${sel('fylke', [['', 'Hele landet'], ...FYLKER.map(f => [f, f])], st.fylke, 'Fylke')}</label>
      ${st.fylke ? `<label class="tl-f tl-kom${kNy ? ' ny' : ''}">Kommune${sel('kommune', [['', `Hele ${st.fylke}`], ...kommuner.map(k => [k[0], k[1]])], st.kommune, 'Kommune')}</label>` : ''}
      <label class="tl-f">Bransje${sel('bransje', [['', 'Alle bransjer'], ...SECTIONS.map(s => [s[0], s[3]])], st.bransje, 'Bransje')}</label>
      <label class="tl-f">År${sel('år', toppAar().map(y => [y, y]), st.år, 'Regnskapsår')}</label>
      <label class="tl-f">Rekkefølge${sel('dir', [[0, p.dir < 0 ? 'Høyest først' : 'Lavest først'], [p.dir < 0 ? 1 : -1, p.dir < 0 ? 'Lavest først' : 'Høyest først']], st.dir, 'Rekkefølge')}</label>
      <button class="btn ghost" data-a="open" aria-expanded="${open}" aria-controls="fp">${ic('filter')} Flere filtre</button><span class="sp"></span><span class="muted num" style="font-size:12.32px" id="tot"><span class="skel" style="width:90px;height:12px;display:inline-block;vertical-align:middle"></span></span>`;
    kNy = false;
    $('#fp').hidden = !open;
    $('#fp').innerHTML = `<label>Minste omsetning${sel('min', [[0, 'Ingen grense'], ...Object.entries(MIN_T)], st.min, 'Minste omsetning')}</label>
      <label>Ansatte${sel('ans', [['', 'Alle'], ...Object.entries(ANS_T)], st.ans, 'Ansatte')}</label>
      <label>Selskapsform${sel('form', [['', 'AS og ASA'], ['AS', 'AS'], ['ASA', 'ASA (børsnotert)'], ['alle', 'Alle selskapsformer']], st.form, 'Selskapsform')}</label>`;
    const af = [
      st.fylke && ['fylke', st.fylke], st.kommune && ['kommune', kommuneNavn(st.kommune)], st.bransje && ['bransje', SECTIONS.find(s => s[0] === st.bransje)?.[3]],
      ...st.nace.split(',').filter(Boolean).map(k => ['nace:' + k, nkTekst(k)]), st.minans != null && ['minans', `Minst ${st.minans} ansatte`],
      st.min && ['min', MIN_T[st.min] + ' i omsetning'], st.ans && ['ans', ANS_T[st.ans]], st.form && ['form', st.form === 'alle' ? 'Alle selskapsformer' : st.form], st.år !== '2025' && ['år', 'År ' + st.år],
    ].filter(Boolean);
    $('#af').innerHTML = af.length ? af.map(([k, t]) => `<button class="chip ex" data-rm="${k}" aria-label="Fjern filter ${esc(t)}">${esc(t)}<span class="x" aria-hidden="true">✕</span></button>`).join('') + '<button class="lnk" data-a="reset" style="font-size:11.44px;margin-left:6px">Nullstill</button>' : '';
    sync();
    // Kontrollene tegnes med en gang, radene når databasen har svart
    const { rows, total, over, feil } = await slow(rankRows(st), 120, () => { if (my === tok && $('#rows')) { $('#rows').innerHTML = skelRrows(10); $('#more').innerHTML = ''; } });
    if (my !== tok || !$('#rows')) return;
    $('#tot').textContent = feil ? '' : `${over ? 'Over ' : ''}${nf.format(total)} selskaper`;
    $('#cnt').textContent = feil ? 'Klarte ikke å hente topplisten' : `${over ? 'Over ' : ''}${nf.format(total)} selskaper passer filtrene`;
    $('#rows').innerHTML = rows.length ? rows.map((r, i) => `<a class="rrow" href="#/selskap/${r.c.org}"><span class="rn num">${String(i + 1).padStart(2, '0')}</span>
      <div style="min-width:0"><b>${esc(nice(r.c.navn))}</b><span class="s">${esc(r.c.kommune)} · ${esc(r.c.bransje)}</span></div>
      <div class="val"><strong class="num">${p.f(r.v)}</strong><span class="s">${esc(p.sub(r.y) || '')}</span></div></a>`).join('')
      : feil ? '<div class="empty">Klarte ikke å hente topplisten akkurat nå. <button class="lnk" data-a="retry">Prøv igjen</button></div>'
      : '<div class="empty">Ingen selskaper passer filtrene. <button class="lnk" data-a="reset">Nullstill filtrene</button></div>';
    $('#more').innerHTML = total > rows.length && st.n < 500 ? `<button class="btn" data-a="more">Vis flere (${nf.format(Math.min(25, total - rows.length))} til)</button>` : '';
    // Graf: de ti første på lista med de samme filtrene, og plassen deres de tre årene fram til året som er valgt
    const graf = st.vis === 'graf' && rows.length > 0;
    $('#rows').style.display = graf ? 'none' : ''; $('#more').style.display = graf ? 'none' : ''; $('#tl-pg').hidden = !graf;
    if (!graf) return;
    $('#tl-pg').innerHTML = pgSkjelett(Math.min(10, rows.length));
    const P = await plassData(st.liste, { fylke: st.fylke, kommune: st.kommune, bransje: st.bransje, nace: st.nace, ans: st.ans, form: st.form, dir: st.dir, min: st.min, ...(st.minans != null && { minans: st.minans }) }, 40, st.år);
    if (my !== tok || !$('#tl-pg')) return;
    if (!P?.lengde) { $('#tl-pg').innerHTML = '<p class="muted">Klarte ikke å hente listene for de andre årene.</p>'; return; }
    visPlass($('#tl-pg'), P, Math.min(10, P.lengde));
    $('#tl-pg').insertAdjacentHTML('beforeend', pgFot(P, `${PEK} et selskap for å følge det.`));
  };
  $('#tl-vis').addEventListener('click', e => {
    const b = e.target.closest('[data-v]'); if (!b || b.dataset.v === st.vis) return;
    st.vis = b.dataset.v;
    $$('#tl-vis button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', x === b); });
    render();
  });
  const toBuild = () => $('#bygg').scrollIntoView({ behavior: RM ? 'auto' : 'smooth', block: 'start' });
  onV('click', e => {
    const t = e.target.closest('[data-l],[data-a],[data-rm],[data-pick]'); if (!t) return;
    if (t.dataset.a === 'shuffle') { showPicks(); return; }
    if (t.dataset.pick) {
      // «Åpne og filtrer»: listen lastes inn i byggeren under, med samme filtre
      const x = picks[+t.dataset.pick], p = PRESETS.find(y => y.k === x.liste);
      Object.assign(st, { liste: x.liste, fylke: x.fylke || '', kommune: x.kommune || '', bransje: x.bransje || '', nace: '', minans: undefined, ans: '', form: '', dir: 0, år: '2025', n: 25, min: p.min || 0 });
      render(); toBuild(); return;
    }
    if ('bygg' in t.dataset) {
      // «Se hele lista» under Øverst på listene: hele landet, regnskapsår 2025
      const p = PRESETS.find(y => y.k === t.dataset.l);
      Object.assign(st, { liste: p.k, fylke: '', kommune: '', bransje: '', nace: '', minans: undefined, ans: '', form: '', dir: 0, år: '2025', n: 25, min: p.min || 0 });
      render(); toBuild(); return;
    }
    if (t.dataset.l) { const p = PRESETS.find(x => x.k === t.dataset.l); Object.assign(st, { liste: p.k, min: p.min || 0, dir: 0, n: 25 }); }
    if (t.dataset.a === 'open') { open = !open; }
    if (t.dataset.a === 'more') st.n += 25;
    if (t.dataset.a === 'reset') Object.assign(st, { fylke: '', kommune: '', bransje: '', nace: '', minans: undefined, ans: '', form: '', dir: 0, år: '2025', n: 25, min: PRESETS.find(x => x.k === st.liste).min || 0 });
    if (t.dataset.rm?.startsWith('nace:')) st.nace = st.nace.split(',').filter(k => k !== t.dataset.rm.slice(5)).join(',');
    else if (t.dataset.rm === 'minans') st.minans = undefined;
    else if (t.dataset.rm) { st[t.dataset.rm] = t.dataset.rm === 'min' ? 0 : t.dataset.rm === 'år' ? '2025' : ''; if (t.dataset.rm === 'fylke') st.kommune = ''; }
    render();
  });
  onV('change', e => {
    const f = e.target.dataset.f; if (!f) return;
    st[f] = ['min', 'dir'].includes(f) ? +e.target.value : e.target.value;
    if (f === 'fylke') { st.kommune = ''; kNy = !!st.fylke; }
    st.n = 25; render();
  });
  onV('click', e => { const b = e.target.closest('[data-hsp]'); if (b) hspLast(b.dataset.hsp); });
  hspLast('eq');
  // Nummer én på listene. Kortet byttes ut når lista har kommet.
  TL_REK.forEach(async k => {
    const p = PRESETS.find(y => y.k === k);
    const res = await rankRows({ liste: k, år: '2025', n: 3, total: 0, min: p.min || 0 });
    const el = $(`#rek-g [data-rek="${k}"]`);
    if (el) el.outerHTML = rekKort(k, res);
  });
  showPicks();
  render();
  // Kom man hit med en bestemt liste (fra forsiden eller en delt lenke), vises den med en gang
  if (q.has('liste')) requestAnimationFrame(() => $('#bygg')?.scrollIntoView({ block: 'start' }));
}

// ---------- Selskap ----------
const g = (o, ...p) => { for (const k of p) { if (o == null) return null; o = o[k]; } return typeof o === 'number' ? o : null; };
const MONEY_KEYS = ['salg', 'rev', 'wage', 'cost', 'op', 'finInn', 'finKost', 'pre', 'tax', 'net', 'anlegg', 'varer', 'fordr', 'bank', 'omlop', 'ass', 'innskutt', 'opptjent', 'eq', 'lang', 'kort', 'gjeld'];
// «Regnskapet føres i USD …»-merknaden når tallene er regnet om
const fxNote = ys => {
  const c = ys.find(x => x.fx);
  if (!c) return '';
  const last = ys.filter(x => x.fx).at(-1), unknown = ys.some(x => x.cur !== 'NOK' && !x.fx);
  return `Regnskapet føres i ${esc(c.cur)}. Tallene er regnet om til kroner med Norges Banks årssnitt for hvert år (1 ${esc(last.cur)} = ${dec(last.fx, 2)} kr i ${last.y}). Endringene fra år til år påvirkes derfor også av kursen.${unknown ? ' Noen år mangler kurs og vises i originalvaluta.' : ''}`;
};
// type: SELSKAP (selskapet alene) eller KONSERN (morselskapet og datterselskapene samlet, når konsernet leverer konsernregnskap)
function parseYears(rs, type = 'SELSKAP') {
  const ys = (Array.isArray(rs) ? rs : []).filter(r => r.regnskapstype === type).map(r => {
    const R = r.resultatregnskapResultat || {}, A = r.eiendeler || {}, B = r.egenkapitalGjeld || {};
    return {
      y: r.regnskapsperiode.tilDato.slice(0, 4), fravalg: r.revisjon?.fravalgRevisjon,
      salg: g(R, 'driftsresultat', 'driftsinntekter', 'salgsinntekter'), rev: g(R, 'driftsresultat', 'driftsinntekter', 'sumDriftsinntekter'),
      wage: g(R, 'driftsresultat', 'driftskostnad', 'loennskostnad'), cost: g(R, 'driftsresultat', 'driftskostnad', 'sumDriftskostnad'),
      op: g(R, 'driftsresultat', 'driftsresultat'), finInn: g(R, 'finansresultat', 'finansinntekt', 'sumFinansinntekter'),
      finKost: g(R, 'finansresultat', 'finanskostnad', 'sumFinanskostnad'), pre: g(R, 'ordinaertResultatFoerSkattekostnad'),
      tax: g(R, 'ordinaertResultatSkattekostnad'), net: g(R, 'aarsresultat'),
      anlegg: g(A, 'anleggsmidler', 'sumAnleggsmidler'), varer: g(A, 'sumVarer'), fordr: g(A, 'sumFordringer'), bank: g(A, 'sumBankinnskuddOgKontanter'),
      omlop: g(A, 'omloepsmidler', 'sumOmloepsmidler'), ass: g(A, 'sumEiendeler'),
      innskutt: g(B, 'egenkapital', 'innskuttEgenkapital', 'sumInnskuttEgenkaptial'), opptjent: g(B, 'egenkapital', 'opptjentEgenkapital', 'sumOpptjentEgenkapital'),
      eq: g(B, 'egenkapital', 'sumEgenkapital'), lang: g(B, 'gjeldOversikt', 'langsiktigGjeld', 'sumLangsiktigGjeld'),
      kort: g(B, 'gjeldOversikt', 'kortsiktigGjeld', 'sumKortsiktigGjeld'), gjeld: g(B, 'gjeldOversikt', 'sumGjeld'),
      cur: r.valuta || 'NOK',
    };
  }).sort((a, b) => a.y - b.y);
  // Regnskap i annen valuta (Equinor, Aker BP, Mowi ...) regnes om til kroner med Norges Banks årssnitt, som i topplistene
  for (const c of ys) {
    const r = c.cur !== 'NOK' && TMETA?.valuta?.[c.cur];
    if (!r) continue;
    c.fx = r[c.y] ?? r[Object.keys(r).sort().at(-1)];
    for (const k of MONEY_KEYS) if (c[k] != null) c[k] *= c.fx;
  }
  ys.forEach((c, i) => {
    const p = ys[i - 1];
    const r = (a, b) => (a != null && b ? a / b * 100 : null);
    Object.assign(c, { r_margin: r(c.op, c.rev), r_nm: r(c.net, c.rev), r_ek: r(c.eq, c.ass), r_tkr: c.pre != null && c.ass ? (c.pre + (c.finKost || 0)) / c.ass * 100 : null,
      r_ekr: c.eq > 0 ? r(c.net, c.eq) : null, r_lik: c.omlop != null && c.kort ? c.omlop / c.kort : null, r_lonn: c.wage ? r(c.wage, c.rev) : null });
  });
  return ys;
}


// Graf
const METRICS = [['rev', 'Omsetning'], ['op', 'Driftsresultat'], ['net', 'Årsresultat'], ['eq', 'Egenkapital'], ['ass', 'Sum eiendeler'], ['r_margin', 'Driftsmargin']];
function ticks(min, max, n = 4) {
  if (min === max) max = min + 1;
  const step0 = (max - min) / n, mag = 10 ** Math.floor(Math.log10(step0)), e = step0 / mag;
  const step = (e >= 7.5 ? 10 : e >= 3.5 ? 5 : e >= 1.5 ? 2 : 1) * mag;
  const out = [];
  for (let v = Math.floor(min / step) * step; v <= Math.ceil(max / step) * step + step / 2; v += step) out.push(+v.toFixed(10));
  return out;
}
function chartSVG(ys, key, si, cw = 820, hh = 0) {
  const isPct = key.startsWith('r_'), fmt = v => (isPct ? pc(v) : kr(v)), short = v => (isPct ? pc(v, 0) : krShort(v));
  const label = METRICS.find(m => m[0] === key)[1];
  const vals = ys.map(y => y[key]);
  const T = ticks(Math.min(0, ...vals.filter(v => v != null)), Math.max(0, ...vals.filter(v => v != null)));
  const W = Math.max(300, Math.round(cw)), sm = W < 560, H = hh || (sm ? 200 : 230), L = sm ? 50 : 64, R = 8, Tp = 30, B = 40, lo = T[0], hi = T.at(-1);
  const Y = v => Tp + (hi - v) / (hi - lo) * (H - Tp - B);
  const n = ys.length, plotW = W - L - R, gap = sm ? 10 : 14;
  const bw = Math.min(sm ? 64 : 112, (plotW - gap * (n - 1)) / n * .8), x0 = L + (plotW - (n * bw + (n - 1) * gap)) / 2;
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)} per år">`;
  T.forEach(t => { s += `<line class="${t === 0 ? 'zl' : 'gl'}" x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}"/><text class="ax" x="${L - 10}" y="${Y(t) + 4}" text-anchor="end">${short(t)}</text>`; });
  ys.forEach((y, i) => {
    const v = y[key], x = x0 + i * (bw + gap), cx = x + bw / 2, on = i === si;
    const tip = `${label}: ${fmt(v)}` + (i > 0 && v != null && ys[i - 1][key] ? `\nEndring fra ${ys[i - 1].y}: ${isPct ? dec(v - ys[i - 1][key], 1) + ' prosentpoeng' : sgn(chg(v, ys[i - 1][key]))}` : '') + '\nKlikk for å velge året';
    s += `<rect class="hit" x="${x - gap / 2}" y="${Tp - 20}" width="${bw + gap}" height="${H - Tp - B + 40}" data-i="${i}" data-tip-t="${y.y}" data-tip="${esc(tip)}"/>`;
    if (v != null) {
      // Søylen starter rett over nullinjen (under for negative tall), så den ikke dekker streken
      const y0 = Y(0), y1 = Y(v), h = Math.max(2, Math.abs(y1 - y0) - 1), yb = v >= 0 ? y0 - 1 - h : y0 + 1;
      s += `<rect class="bar ${v < 0 ? 'neg' : ''} ${on ? 'on' : ''}" x="${x}" y="${yb}" width="${bw}" height="${h}" rx="2" data-i="${i}" data-tip-t="${y.y}" data-tip="${esc(tip)}" style="pointer-events:none"/>`;
      s += `<text class="vl" x="${cx}" y="${v >= 0 ? Math.min(y0, y1) - 9 : Math.max(y0, y1) + 18}" text-anchor="middle" style="opacity:${on || ys.length <= 6 ? 1 : 0};font-weight:${on ? 600 : 500}">${short(v)}</text>`;
    }
    s += `<text class="yr ${on ? 'on' : ''}" x="${cx}" y="${H - 12}" text-anchor="middle">${y.y}</text>`;
  });
  return s + '</svg>';
}

const ROWS = [
  ['g', 'Resultatregnskap'], ['Salgsinntekter', 'salg'], ['Sum driftsinntekter', 'rev', 1], ['Lønnskostnad', 'wage'], ['Sum driftskostnader', 'cost'],
  ['Driftsresultat', 'op', 1], ['Finansinntekter', 'finInn'], ['Finanskostnader', 'finKost'], ['Resultat før skatt', 'pre', 1], ['Skattekostnad', 'tax'],
  ['Årsresultat', 'net', 1],
  ['g', 'Eiendeler'], ['Sum anleggsmidler', 'anlegg'], ['Varer', 'varer'], ['Fordringer', 'fordr'], ['Bankinnskudd og kontanter', 'bank'], ['Sum omløpsmidler', 'omlop'], ['Sum eiendeler', 'ass', 1],
  ['g', 'Egenkapital og gjeld'], ['Innskutt egenkapital', 'innskutt'], ['Opptjent egenkapital', 'opptjent'], ['Sum egenkapital', 'eq', 1], ['Langsiktig gjeld', 'lang'], ['Kortsiktig gjeld', 'kort'], ['Sum gjeld', 'gjeld', 1],
  ['g', 'Nøkkeltall'], ['Driftsmargin', 'r_margin', 0, '%'], ['Resultatmargin', 'r_nm', 0, '%'], ['Egenkapitalandel', 'r_ek', 0, '%'], ['Totalkapitalrentabilitet', 'r_tkr', 0, '%'],
  ['Egenkapitalrentabilitet', 'r_ekr', 0, '%'], ['Likviditetsgrad 1', 'r_lik', 0, 'x'], ['Lønn i % av inntekter', 'r_lonn', 0, '%'],
];
function finTable(ys, si, cmp) {
  const cols = ys.map((y, i) => ({ ...y, i })); // eldste år først, nyeste sist
  const big = Math.max(...ys.map(y => Math.abs(y.rev || 0)), ...ys.map(y => Math.abs(y.ass || 0)));
  const unit = big >= 1e7 ? 1000 : 1;
  const na = '<span class="cd na">–</span>';
  // Endring fra året før: grønn pil opp eller rød pil ned
  const delta = (v, p, u) => {
    if (v == null || p == null) return na;
    let d, txt;
    if (u === '%') { d = v - p; txt = dec(Math.abs(d), 1) + ' pp'; }
    else if (u === 'x') { d = v - p; txt = dec(Math.abs(d), 2); }
    else { if (!p) return na; d = (v - p) / Math.abs(p) * 100; txt = dec(Math.abs(d), 1) + ' %'; }
    if (Math.abs(d) < .05) return '<span class="cd">±0</span>';
    return `<span class="cd ${d > 0 ? 'up' : 'dn'}" aria-label="${d > 0 ? 'opp' : 'ned'} ${txt}">${trend(d > 0)}${txt}</span>`;
  };
  const fmt = (v, u) => (v == null ? '–' : u === '%' ? pc(v) : u === 'x' ? dec(v, 2) : nf.format(Math.round(v / unit)));
  // Alle årskolonner får samme bredde: tallet får fast bredde (lengste tall i tabellen) og endringen fast plass ved siden av
  const vw = Math.max(4, ...ROWS.filter(r => r[0] !== 'g').flatMap(([, key, , u]) => ys.map(y => fmt(y[key], u).length)));
  let html = '', grp = null;
  for (const [label, key, sum, u] of ROWS) {
    if (label === 'g') { grp = `${html ? `<tr class="gap" aria-hidden="true"><td colspan="${cols.length + 1}"></td></tr>` : ''}<tr class="grp"><td colspan="${cols.length + 1}">${key}</td></tr>`; continue; }
    if (ys.every(y => y[key] == null)) continue;
    if (grp) { html += grp; grp = null; }
    html += `<tr class="${sum ? 'sum' : ''}"><td><span class="rl">${label}${info(key, label)}</span></td>${cols.map(y => {
      const v = y[key], on = y.i === si;
      const d = y.i > 0 ? delta(v, ys[y.i - 1][key], u) : '<span class="cd"></span>'; // samme plass i alle kolonner, skjules med CSS
      return `<td class="${on ? 'on' : ''}${v == null ? ' na' : ''}"><span class="cv">${fmt(v, u)}</span>${d}</td>`;
    }).join('')}</tr>`;
  }
  return { html: `<div class="tbl-wrap"><table class="fin${cmp ? '' : ' nocmp'}" style="--vw:${vw + 1}ch"><thead><tr><th scope="col">${unit === 1000 ? 'Beløp i 1000 kr' : 'Beløp i kr'}</th>${cols.map(y => `<th scope="col" class="${y.i === si ? 'on' : ''}" data-yi="${y.i}" tabindex="0" aria-label="Velg ${y.y}">${y.y}</th>`).join('')}</tr></thead><tbody>${html}</tbody></table></div>`, unit };
}

// Regnskapstabellen skal aldri scrolle sidelengs. Blir den for bred, legges endringen under tallet.
// Er det fortsatt for trangt (mobil), vises bare året som er valgt – og på de smaleste skjermene
// legges endringen i tillegg under tallet.
function fitFin() {
  const w = $('.tbl-wrap'), t = w && $('table.fin', w);
  if (!t) return;
  for (const c of [[], ['fin-stack'], ['fin-one'], ['fin-one', 'fin-stack']]) {
    t.classList.remove('fin-stack', 'fin-one');
    t.classList.add(...c);
    if (w.scrollWidth <= w.clientWidth + 1) break;
  }
}
// Sjekk på nytt når plassen eller selve tabellen endrer størrelse. Tabellen kan bli bredere etter at den
// er tegnet, for eksempel når skriften Inter Tight er ferdig lastet første gang siden åpnes.
let finRO = null, finRaf = 0;
function watchFin() {
  const tb = $('#tbl'), t = tb && $('table.fin', tb);
  if (!t || !window.ResizeObserver) return;
  finRO?.disconnect();
  finRO = new ResizeObserver(() => { cancelAnimationFrame(finRaf); finRaf = requestAnimationFrame(fitFin); });
  finRO.observe(tb); finRO.observe(t);
}
document.fonts?.addEventListener?.('loadingdone', () => fitFin());
document.fonts?.ready.then(fitFin);

const pcp = v => (v == null ? '–' : v < .01 ? '< 0,01 %' : pc(v, v < 1 ? 2 : 1));
// ---------- Eiere på selskapssiden: kartet og kortet fra personsidene, og listene under ----------
const eieIngress = 'Trykk på en eier eller et selskap i kartet for å se mer.';
// Boksene i kartet: de største eierne over selskapet, og de største selskapene det eier under. Er det flere enn fire i en
// rad, samles resten i den siste boksen. Kortet for den viser de neste.
const EK_MAKS = 4;
function eierModell(own, name, info = {}) {
  const D = [...own.direct].sort((a, b) => b.pct - a.pct), H = [...own.holds].sort((a, b) => b.pct - a.pct);
  const restN = own.rest?.[0] || 0, holdN = Math.max(own.holdsN || 0, H.length), eiereN = D.length + restN;
  const visD = eiereN > EK_MAKS ? EK_MAKS - 1 : D.length, visH = holdN > EK_MAKS ? EK_MAKS - 1 : H.length;
  // En eier kan eie mer gjennom andre selskaper. Da er tallet i boksen den reelle andelen, som på personsidene.
  const reell = d => (d.href && own.ult.find(u => u.href === d.href && u.paths?.length > 1 && u.pct - d.pct >= .05)) || null;
  return { own, name, info, D, H, restN, holdN, eiereN, visD, visH, reell, std: D.length ? 'o0' : H.length ? 'e0' : null };
}
function eierkartHtml(M, valgt, sv = {}) {
  const { own, name, info, D, H, restN, holdN, eiereN, visD, visH, reell } = M, nodes = [], links = [];
  const over = D.length > 0, under = H.length > 0, c0 = over ? 1 : 0, andreN = eiereN - visD, merN = holdN - visH;
  const andreP = D.slice(visD).reduce((x, d) => x + d.pct, 0) + (own.rest?.[1] || 0);
  let pi = 0;
  const boks = (n, fra, til, lb, tip) => { nodes.push({ ...n, pi: new Set([++pi]) }); links.push({ key: `l${pi}`, f: fra, t: til, w: 25, c: PATH_C[0], lb, pi: [pi], tip }); };
  if (over) {
    D.slice(0, visD).forEach((d, i) => { const u = reell(d);
      boks({ id: `o${i}`, name: d.name, col: 0, ikon: d.type === 'p' || d.type === 'h' ? 'user' : 'bygg', sub: `${u ? 'Reell andel' : 'Eier'} <b class="num">${pcp(u ? u.pct : d.pct)}</b>` }, `o${i}`, 'S', pcp(d.pct), d.type === 'self' ? `${name} eier ${pcp(d.pct)} av egne aksjer` : `${d.name} eier ${pcp(d.pct)} av ${name}`); });
    if (andreN > 0) boks({ id: 'andre', name: `${nf.format(andreN)} ${andreN === 1 ? 'annen aksjonær' : 'andre aksjonærer'}`, col: 0, blek: 1, ikon: 'users', sub: `Til sammen <b class="num">${pcp(andreP)}</b>` }, 'andre', 'S', pcp(andreP), `${nf.format(andreN)} andre eier ${pcp(andreP)} av ${name}`);
  }
  const midt = { id: 'S', name, col: c0, pe: 1, rot: 1,
    sub: [info.form && `${esc(info.form)}${info.sted ? ` i ${esc(info.sted)}` : ''}`, holdN ? `Eier ${nf.format(holdN)} ${holdN === 1 ? 'selskap' : 'selskaper'} direkte` : eiereN ? `${nf.format(eiereN)} ${eiereN === 1 ? 'aksjonær' : 'aksjonærer'}` : ''].filter(Boolean).join('<br>') };
  nodes.push(midt);
  if (under) {
    H.slice(0, visH).forEach((h, i) => boks({ id: `e${i}`, name: h.name, col: c0 + 1, sub: `Eies <b class="num">${pcp(h.pct)}</b>` }, 'S', `e${i}`, pcp(h.pct), `${name} eier ${pcp(h.pct)} av ${h.name}`));
    if (merN > 0) boks({ id: 'mer', name: `${nf.format(merN)} ${merN === 1 ? 'selskap' : 'selskaper'} til`, col: c0 + 1, blek: 1, sub: H.slice(visH, visH + 2).map(h => esc(h.name)).join(', ') || 'Eies direkte' }, 'S', 'mer', '', `${name} eier ${nf.format(holdN)} selskaper direkte`);
  }
  midt.pi = new Set(links.flatMap(l => l.pi));
  const G = { cols: c0 + 1 + (under ? 1 : 0), nodes, links, labs: [...(over ? ['Eiere'] : []), '', 'Eier selv'] };

  // Kortet for det som er valgt i kartet. fakta: aksjer, endring og organisasjonsnummer. På mobil er de skjult til man drar
  // kortet opp, så det er lavt når det åpnes.
  const rad = (k, v, kl = '') => (v ? `<div class="mp${kl}"><div><span>${k}</span><span class="num">${v}</span></div></div>` : '');
  const ramme = (etikett, tittel, inn, knapp = '') => `<aside class="${kortKl(sv.ny)}" aria-live="polite">${kortTopp()}${kortLukk()}<span class="ov-k">${etikett}</span><h4>${esc(tittel)}</h4>${inn}${knapp}</aside>`;
  const tall = (p, tekst) => `<div class="map-tot"><div><b class="num">${pcp(p)}</b><span>${tekst}</span></div></div><span class="map-b"><i style="width:${Math.min(100, Math.max(0, p))}%"></i></span>`;
  const apne = (href, tekst) => (href ? `<a class="btn ghost sm" href="${href}">${tekst} ${ic('arrow')}</a>` : '');
  const aksjer = x => (x.shares != null ? nf.format(x.shares) : '');
  let kort = '';
  if (valgt === 'andre') {
    const rader = [...D.slice(visD).map(d => kortRad(d.href, d.name, pcp(d.pct))), ...(restN ? [kortRad('', `${nf.format(restN)} til`, pcp(own.rest[1]))] : [])];
    const [liste, fot] = kortListe(rader, sv.side ?? -1, 6, 'ekside');
    kort = ramme('Samlet i kartet', `${nf.format(andreN)} ${andreN === 1 ? 'annen aksjonær' : 'andre aksjonærer'}`, `<p class="map-smaa">Eier til sammen ${pcp(andreP)} av ${esc(name)}.</p><div class="map-paths">${liste}</div>${fot}`);
  } else if (valgt === 'mer') {
    const rader = [...H.slice(visH).map(h => kortRad(h.href, h.name, pcp(h.pct))), ...(holdN > H.length ? [kortRad('', `${nf.format(holdN - H.length)} ${holdN - H.length === 1 ? 'selskap' : 'selskaper'} til`, '')] : [])];
    const [liste, fot] = kortListe(rader, sv.side ?? -1, 6, 'ekside');
    kort = ramme('Samlet i kartet', `${nf.format(merN)} ${merN === 1 ? 'selskap' : 'selskaper'} til`, `<p class="map-smaa">${esc(name)} eier ${nf.format(holdN)} selskaper direkte.</p><div class="map-paths">${liste}</div>${fot}`);
  } else if (valgt?.[0] === 'o') {
    const d = D[+valgt.slice(1)], u = reell(d), veier = u ? Math.max(u.veier || 0, u.paths.length) : 1;
    const kjent = u ? u.paths.reduce((x, p) => x + p.pct, 0) : 0;
    const endret = own.src === 'reg' && own.prevYear && (d.prev == null ? `Ny i ${own.year}` : Math.abs(d.pct - d.prev) < .05 ? 'Uendret' : `${d.pct > d.prev ? 'Opp' : 'Ned'} ${dec(Math.abs(d.pct - d.prev), 1)} prosentpoeng, fra ${pcp(d.prev)}`);
    kort = ramme('Valgt eier', d.name, `${tall(u ? u.pct : d.pct, d.type === 'self' ? 'Aksjer selskapet eier i seg selv' : `Eierandel i ${esc(name)}${u ? `, gjennom ${nf.format(veier)} veier` : ''}`)}
      <div class="map-paths${u ? '' : ' fakta'}">${u ? `${u.paths.map(p => rad(p.via?.length ? `Via ${p.via.map(esc).join(' og ')}` : 'Direkte', `<b>${pcp(p.pct)}</b>`)).join('')}${veier > u.paths.length ? rad(`${nf.format(veier - u.paths.length)} ${veier - u.paths.length === 1 ? 'vei' : 'veier'} til`, `<b>${pcp(Math.max(0, u.pct - kjent))}</b>`) : ''}` : ''}
      ${rad(u ? 'Aksjer direkte' : 'Aksjer', aksjer(d), ' fakta')}${rad(`Siden ${own.prevYear}`, endret, ' fakta')}
      ${d.type === 'c' ? rad('Organisasjonsnummer', fmtOrg(d.id), ' fakta') : d.type === 'f' ? rad('Utenlandsk eier', esc(d.place || ''), ' fakta') : d.type === 'h' ? rad('Skjult person', 'Har bedt om å ikke bli vist', ' fakta') : d.type === 'p' && (d.yr || d.place) ? rad(d.yr ? `Født ${esc(d.yr)}` : 'Bosted', esc(d.place || 'Ukjent sted'), ' fakta') : ''}</div>`,
      apne(d.href, d.type === 'p' ? 'Åpne personen' : d.type === 'f' ? 'Åpne eieren' : 'Åpne selskapet'));
  } else if (valgt?.[0] === 'e') {
    const h = H[+valgt.slice(1)];
    kort = ramme('Valgt selskap', h.name, `${tall(h.pct, `Eies av ${esc(name)}`)}<div class="map-paths fakta">${rad('Aksjer', aksjer(h))}${/^\d{9}$/.test(h.id) ? rad('Organisasjonsnummer', fmtOrg(h.id)) : ''}</div>`, apne(h.href, 'Åpne selskapet'));
  }
  return `<div class="ov-m"><div class="map-grid lv">${flowBox(G, 'map lv')}${kort}</div></div>`;
}
// Kartet på siden. Som på personsidene er den største eieren valgt fra start på store skjermer. På mobil åpnes kortet
// nederst på skjermen når man trykker på en boks.
function eierkart(boks, M) {
  if (!boks) return;
  let valgt = kartSmal.matches ? null : M.std, side = -1;
  const paint = () => {
    const fl = $('.flow', boks); if (!fl) return;
    drawFlow(fl); restore();
    $$('.fn', fl).forEach(f => f.classList.toggle('is-sel', f.dataset.n === valgt));
  };
  // Alle boksene er like tydelige. Bare streken til den valgte er mørkere.
  const restore = () => { const fl = $('.flow', boks), pi = $$('.fn', boks).find(f => f.dataset.n === valgt)?.dataset.pi; hlFlow(fl, null); if (pi) $$(`.flow-l [data-pi="${pi}"]`, boks).forEach(x => x.classList.add('hl')); };
  const tegn = ny => { boks.innerHTML = eierkartHtml(M, valgt, { side, ny }); requestAnimationFrame(paint); };
  const lukk = fokus => { const n = valgt; valgt = null; tegn(); if (fokus) $$('.fn', boks).find(f => f.dataset.n === n)?.focus({ preventScroll: true }); };
  boks.addEventListener('click', e => {
    if (e.target.closest('a')) return;
    const b = e.target.closest('[data-ekside]'); if (b) { side = kortBla(side, b.dataset.ekside); tegn(); return; }
    if (e.target.closest('[data-kort-lukk]')) { lukk(true); return; }
    const f = e.target.closest('.fn');
    if (f && f.dataset.n !== 'S' && f.dataset.n !== valgt) { const ny = !valgt; valgt = f.dataset.n; side = -1; tegn(ny); kortSynlig(boks, valgt, window); }
    else if (!f && valgt && kartSmal.matches && e.target.closest('.flow')) lukk(true);
  });
  kartFolg(boks, { paint, restore, bredde: () => { valgt = kartSmal.matches ? null : M.std; tegn(); }, borte: () => { if (valgt && kartSmal.matches) lukk(); } });
  tegn();
}
// Listene under kartet: de største eierne gjennom alle ledd, de direkte aksjonærene og selskapene det eier selv. Man bytter
// med bryteren, som på personsidene. Hver liste viser 20 om gangen. hale er raden som samler dem registeret ikke gir hver
// for seg, og den står på siste side.
const EIE_SIDE = 20;
let eieL = [], eieV = 0;
const eieSider = l => Math.max(1, Math.ceil(l.rader.length / EIE_SIDE));
function eieListe() {
  const l = eieL[eieV], n = l.rader.length, siste = l.side === eieSider(l) - 1, fra = l.side * EIE_SIDE + 1, til = Math.min(n, (l.side + 1) * EIE_SIDE);
  const vis = [...l.rader.slice(fra - 1, til), ...(siste && l.hale ? [l.hale] : [])];
  const pil = (steg, av) => `<button type="button" class="rbtn" data-eie-steg="${steg}" aria-label="${steg < 0 ? 'Forrige' : 'Neste'} side"${av ? ' disabled' : ''}>${ic(steg < 0 ? 'left' : 'right')}</button>`;
  // Lange lister står i to kolonner på store skjermer
  return `${l.hode ? `<table class="own-t"><thead><tr>${l.hode}</tr></thead><tbody>${vis.join('')}</tbody></table>` : `<ul class="ee-l${vis.length > 6 ? ' to' : ''}" style="--r:${Math.ceil(vis.length / 2)}">${vis.join('')}</ul>`}
    ${eieSider(l) < 2 ? '' : `<div class="map-sider eie-sider">${pil(-1, l.side === 0)}<span class="num" aria-live="polite">${nf.format(fra)}${til > fra ? `–${nf.format(til)}` : ''} av ${l.hale ? `de ${nf.format(n)} største` : nf.format(n)}</span>${pil(1, siste)}</div>`}`;
}
function eieTegn() { $('#eie-p').textContent = eieL[eieV].tekst || ''; $('#eie').innerHTML = eieListe(); }
function eieBla(steg) {
  const l = eieL[eieV], boks = $('#eie');
  if (!l || !boks) return;
  l.side = Math.min(eieSider(l) - 1, Math.max(0, l.side + steg));
  eieTegn();
  ($(`[data-eie-steg="${steg}"]:not(:disabled)`, boks) || $('[data-eie-steg]:not(:disabled)', boks))?.focus({ preventScroll: true });
  if (boks.getBoundingClientRect().top < 120) boks.scrollIntoView({ block: 'start', behavior: 'instant' });
}
function eieVelg(knapp) {
  if (+knapp.dataset.eieV === eieV) return;
  eieV = +knapp.dataset.eieV;
  $$('#eie-seg button').forEach(x => { x.classList.toggle('on', x === knapp); x.setAttribute('aria-selected', x === knapp); });
  thumb($('#eie-seg')); eieTegn();
}
function ownershipBlock(own, name) {
  const badge = own.src === 'reg' ? `<span class="chip">Aksjonærregisteret ${own.year}</span>` : own.src === 'demo' ? '<span class="demo">Eksempeldata</span>' : '';
  const tom = !own.src || own.none;
  const head = `<div class="block-h"><div><h2 class="h2">Hvem eier ${esc(name)}?</h2><p>${own.src === 'reg' ? `Per 31.12.${own.year}. ` : ''}${tom ? '' : eieIngress}</p></div>${badge}</div>`;
  if (!own.src) return head + `<div class="glass card own-empty"><div><b>Klarte ikke å hente eierne akkurat nå</b><p class="muted">Prøv igjen om litt.</p></div><button class="btn" type="button" onclick="location.reload()">Prøv igjen</button></div>`;
  if (own.none) return head + `<div class="glass card own-empty"><div><b>Ikke i aksjonærregisteret</b><p class="muted">Registeret gjelder aksjeselskaper. ${esc(name)} har ingen registrerte aksjonærer for ${own.year}.</p></div></div>`;
  const chg = d => {
    if (own.src !== 'reg' || !own.prevYear) return '';
    if (d.prev == null) return `<span class="new">Ny i ${own.year}</span>`;
    const x = d.pct - d.prev;
    return Math.abs(x) < .05 ? '' : `<span class="${x > 0 ? 'up' : 'dn'}">${trend(x > 0)}${dec(Math.abs(x), 1)} pp</span>`;
  };
  const sub = d => (d.type === 'p' ? [d.yr && `Født ${d.yr}`, esc(d.place)].filter(Boolean).join(' · ') : d.type === 'c' ? `Org.nr ${fmtOrg(d.id)}` : d.type === 'f' ? `Utenlandsk${d.place ? ` · ${esc(d.place)}` : ''}` : d.type === 'self' ? 'Selskapets egne aksjer' : d.type === 'h' ? 'Har bedt om å ikke bli vist' : '');
  const viaTekst = u => { const p = (u.paths || [])[0], til = (u.veier || u.paths?.length || 1) - 1;
    return u.type === 'self' ? '' : u.type === 'f' ? 'Utenlandsk eier' : u.type === 'h' ? 'Har bedt om å ikke bli vist' : u.type === 'c' ? 'Ingen eiere i registeret'
      : `${p?.via?.length ? `Via ${esc(p.via[0])}` : 'Direkte'}${til > 0 ? ` og ${til === 1 ? 'én vei' : `${nf.format(til)} veier`} til` : ''}`; };
  const navn = (n, under, href) => { const t = href ? 'a' : 'span'; return `<${t} class="ee-n"${href ? ` href="${href}"` : ''}><span title="${esc(n)}">${esc(n)}</span>${under ? `<small>${under}</small>` : ''}</${t}>`; };
  const eeRad = (n, under, href, pct, x) => `<li${x ? ' class="ee-x"' : ''}>${navn(n, under, href)}<span class="ee-b"><i style="width:${Math.min(100, Math.max(0, pct))}%"></i></span><b class="num">${pcp(pct)}</b></li>`;
  const tr = (href, celler, x) => `<tr${x ? ' class="own-x"' : ''}${href ? ` data-href="${href}"` : ''}>${celler}</tr>`;
  const U = own.ult.filter(u => u.type !== 'rest'), rest = own.ult.find(u => u.type === 'rest'), endring = own.src === 'reg' && own.prevYear;
  const D = [...own.direct].sort((a, b) => b.pct - a.pct), H = [...own.holds].sort((a, b) => b.pct - a.pct), holdN = Math.max(own.holdsN || 0, H.length);
  eieV = 0;
  eieL = [
    U.length && { t: 'Største eiere', tekst: 'Regnet ut gjennom alle ledd, også via holdingselskaper.', rader: U.map(u => eeRad(u.name, viaTekst(u), u.href, u.pct, u.type === 'self')), hale: rest ? eeRad(andreEiere(rest.andre), '', '', rest.pct, true) : '' },
    D.length && { t: 'Direkte aksjonærer', n: D.length + (own.rest?.[0] || 0), hode: `<th>Eier</th><th class="sh">Aksjer</th><th>Andel</th>${endring ? `<th class="ch">Fra ${own.prevYear}</th>` : ''}`,
      rader: D.map(d => tr(d.href, `<td>${navn(d.name, sub(d), d.href)}</td><td class="sh num">${d.shares != null ? nf.format(d.shares) : ''}</td><td class="num">${pcp(d.pct)}</td>${endring ? `<td class="ch num">${chg(d)}</td>` : ''}`)),
      hale: own.rest ? tr('', `<td>${navn(`${nf.format(own.rest[0])} ${own.rest[0] === 1 ? 'annen aksjonær' : 'andre aksjonærer'}`)}</td><td class="sh"></td><td class="num">${pcp(own.rest[1])}</td>${endring ? '<td class="ch"></td>' : ''}`, true) : '' },
    H.length && { t: 'Eier selv', n: holdN, tekst: `Selskaper ${name} eier direkte.`, rader: H.map(h => eeRad(h.name, `Org.nr ${fmtOrg(h.id)}`, h.href, h.pct)), hale: holdN > H.length ? `<li class="ee-x">${navn(`${nf.format(holdN - H.length)} ${holdN - H.length === 1 ? 'selskap' : 'selskaper'} til`)}</li>` : '' },
  ].filter(Boolean).map(l => ({ ...l, side: 0 }));
  if (!eieL.length) return head;
  const topp = eieL.length > 1 ? `<div class="seg" id="eie-seg" data-thumb role="tablist" aria-label="Visning">${eieL.map((l, i) => `<button type="button" role="tab" data-eie-v="${i}"${i ? '' : ' class="on"'} aria-selected="${!i}">${l.t}${l.n ? ` <span class="num">${nf.format(l.n)}</span>` : ''}</button>`).join('')}</div>` : `<h3>${eieL[0].t}</h3>`;
  return `${head}<div id="ek"></div><div class="tv-bar eie-bar">${topp}<p id="eie-p">${esc(eieL[0].tekst || '')}</p></div><div class="eie" id="eie">${eieListe()}</div>`;
}
// Kjønn i styret, anslått ut fra fornavn: Brønnøysundregistrene oppgir ikke kjønn.
// Listene er vanlige fornavn i Norge. Navn som ikke står her, eller brukes av begge kjønn, regnes som ukjent.
const NAMES_K = new Set(('anne inger kari marit ingrid liv eva berit astrid bjørg hilde anna solveig marianne randi ida nina maria elisabeth kristin bente heidi silje hanne gerd linda tone tove elin anita wenche camilla monica monika ragnhild hege kirsten ellen julie karin gunn mari turid sissel janne ann line kjersti trine laila unni grete torill toril reidun irene siri sigrid emma nora sara sofie thea emilie ingeborg mette lene kristine aud jorunn marte marthe stine helene vigdis åse britt synnøve ruth else jenny guro kamilla karoline caroline vilde amalie maja hanna ella olivia leah frida tuva selma ingvild oda aurora mia linnea live mathilde hedda ane malin cecilie susanne tonje gunhild margrethe margit åshild eli ellinor eirin elise ina iselin katrine kine kristina lise lisbeth lill lillian merete mona nanna oddny oddrun petra rakel renate rita rønnaug sandra signe sigrun siv solfrid sonja stina svanhild therese tina torunn trude unn vibeke victoria viktoria yvonne åslaug hilda magnhild borghild jorid gro grethe gry hildegunn edel bodil dagny dagrun ester gudrun hjørdis inga kirsti klara lena lotte magni marie maren martine mina mira nathalie pernille agnes alma amanda andrea annette aslaug beate birgit birgitte bergljot brit carina charlotte christina christine dorthe ebba eline elsa emilia erle evelyn frøydis guri helga hedvig henriette ingunn isabel isabella jane janicke jannicke johanne josefine june karen kaja karina kathrine katharina kristiane laura lea liss louise madeleine mariann marion marita marlene maud mille miriam nikoline paula ronja rose sanna saga tiril tirill torhild tora ulrikke vera veronica veronika wilma agnete alexandra aina eldbjørg elna embla gunvor ingebjørg lisa mariell melissa oline rannveig runa seline sunniva tilde vilja ylva benedicte benedikte cathrine catrine elisabet gunhilde hildur inger-lise kjellaug liv-marit marit-anne randveig sølvi wencke ingerid fernanda dawn jennifer susan sarah rebecca rachel catherine katherine elizabeth mary patricia barbara margaret nancy betty helen donna carol sharon michelle kimberly deborah jessica amy angela brenda nicole samantha katarzyna agnieszka joanna ewa natalia olga irina svetlana tatiana elena julia sofia sophia claudia francesca giulia chiara isabelle sophie valerie sylvie monique birgitta annika åsa ulla kerstin johanna sanne femke ilse sabine heike gabriele ursula renata ana lucia carmen rosa teresa marta beatriz alice grace emily hannah charlotte lucy anne-marie annemarie mai maiken tonje-marie siw kristine-marie clare claire fiona gillian alison kirsty heather shirley jacqueline denise').split(' '));
const NAMES_M = new Set(('jan per bjørn ole lars kjell knut svein arne hans geir thomas tor morten terje odd erik martin andreas john rune anders trond harald jon tore espen olav gunnar arild helge stein øyvind kristian marius rolf leif magnus tom daniel christian einar fredrik jonas jørgen nils kåre dag steinar sverre tormod kenneth roger frode stian petter henrik even eirik vegard vidar ivar sindre sigurd emil william oliver noah lucas lukas filip isak jakob jacob mathias matias sander tobias elias aksel mats markus håkon haakon alexander aleksander kristoffer sebastian joakim joachim adrian benjamin oskar oscar johannes simon ludvig liam theodor teodor kasper vetle sondre brage ola halvor hallvard audun asbjørn atle bård bernt birger bjarne børge eivind endre erlend finn frank gaute georg gjermund glenn gudmund gustav hallgeir hugo idar inge ingvar jarle jens jo johan jostein karl ketil kjetil kolbjørn kurt leiv lasse magne mikael michael mikkel nicolai nikolai njål oddvar paul pål peder preben ragnar reidar richard rikard robert roar ronny ruben runar sigmund snorre stig svend sveinung sølve thor torbjørn thorbjørn tord torgeir torkel torstein trygve tron vebjørn viggo vilhelm vincent åge øystein øivind ørjan amund anton are arnt asle bendik bent birk dan david dennis edvard egil eilif elling erling fabian ferdinand gard gisle gorm halfdan harry herman hermann ingvald jarl jesper jim jonny jørn kristen leon mads mohammad mohammed muhammad odin olaf olve patrick peter ralf raymond rasmus roald rudolf sjur stefan steffen sten stephan sveinar tim tomas torleif truls ulf vemund walter yngve øistein aage alf arvid arve audun bjørge eskil gerhard gunstein hallstein helge ivan jørund kåre lorentz ottar per-olav reidulf sigve sivert sturla svenn tarjei torfinn torvald ulrik james joseph charles christopher mark donald steven andrew joshua kevin brian george edward ronald timothy jason jeffrey ryan gary eric stephen larry scott justin brandon alan philip tony mario marco giovanni francesco luca pierre jacques francois philippe nicolas olivier laurent carlos juan jose luis miguel pedro antonio manuel javier piotr tomasz krzysztof pawel marcin michal andrzej jakub sergei dmitri alexei igor vladimir mikhail ahmed ali omar hassan hussein mustafa yusuf abdul lennart göran sven bengt björn mikko juha jukka matti pekka timo antti heikki jørgen-andreas henning niels claus klaus hans-petter jan-erik tor-arne callum graham stuart iain ian neil gordon duncan alistair alasdair hamish craig colin keith malcolm derek trevor nigel').split(' '));
const genderOf = r => { const f = String(r.person?.navn?.fornavn || '').toLowerCase().split(/[\s-]+/)[0]; return NAMES_K.has(f) ? 'k' : NAMES_M.has(f) ? 'm' : 'u'; };
function genderBlock(board, nameOf) {
  const g = { k: 0, m: 0, u: 0 }; board.forEach(r => g[genderOf(r)]++);
  const known = g.k + g.m, pk = known ? Math.round(g.k / known * 100) : null;
  const parts = [g.k && `<span class="k">${g.k} ${g.k === 1 ? 'kvinne' : 'kvinner'}</span>`, g.m && `<span class="m">${g.m} ${g.m === 1 ? 'mann' : 'menn'}</span>`, g.u && `${g.u} ukjent`].filter(Boolean).join(' · ');
  const tip = 'Brønnøysundregistrene oppgir ikke kjønn. Vi anslår kjønnet ut fra fornavnet, så det kan bli feil. Gjelder styreleder, nestleder og styremedlemmer, ikke varamedlemmer.';
  const order = { k: 0, m: 1, u: 2 };
  return { g, pk, html: `<div class="gend"><div class="gend-p" aria-hidden="true">${[...board].sort((a, b) => order[genderOf(a)] - order[genderOf(b)]).map(r => `<i class="${genderOf(r)}" title="${esc(nameOf(r))}"></i>`).join('')}</div>
    <div class="gend-t">${pk != null ? `<b>${pk} % kvinner</b>` : '<b>Kjønn ukjent</b>'}<span>${parts}</span><button class="info" type="button" aria-label="Hvordan regnes kjønnsfordelingen ut?" aria-expanded="false" data-tip-t="Kjønnsfordeling i styret" data-tip="${esc(tip)}">i</button></div></div>` };
}
const ROLE_COLS = [
  ['Ledelse', ['DAGL', 'INNH', 'FFØR', 'BEST', 'KOMP', 'DTPR', 'DTSO']],
  ['Styret', ['LEDE', 'NEST', 'MEDL', 'VARA', 'OBS']],
  ['Revisor og regnskap', ['REVI', 'REGN']],
];
function rolesBlock(ro, links = new Map()) {
  const all = (ro?.rollegrupper || []).flatMap(gr => gr.roller).filter(r => !r.fratraadt && !r.avregistrert);
  const people = Object.entries(OWN.enheter).filter(([, e]) => e.type === 'person');
  const nameOf = r => (r.person ? [r.person.navn?.fornavn, r.person.navn?.mellomnavn, r.person.navn?.etternavn].filter(Boolean).join(' ') : nice([].concat(r.enhet?.navn || []).join(' ')));
  const order = ['DAGL', 'LEDE', 'NEST', 'MEDL', 'VARA'];
  const cols = ROLE_COLS.map(([t, codes]) => [t, all.filter(r => codes.includes(r.type.kode)).sort((a, b) => order.indexOf(a.type.kode) - order.indexOf(b.type.kode))]);
  const known = ROLE_COLS.flatMap(c => c[1]);
  const rest = all.filter(r => !known.includes(r.type.kode));
  if (rest.length) cols.push(['Andre roller', rest]);
  const item = r => {
    const n = nameOf(r), yr = r.person?.fodselsdato ? ` · f. ${r.person.fodselsdato.slice(0, 4)}` : '';
    const demoHit = !REG.meta && people.find(([, e]) => e.navn.toLowerCase() === n.toLowerCase());
    const plink = links.get(n.toLowerCase()) || (demoHit ? `#/person/${demoHit[0]}` : '');
    const match = !!plink;
    const link = plink || (r.enhet?.organisasjonsnummer ? `#/selskap/${r.enhet.organisasjonsnummer}` : '');
    const lead = ['DAGL', 'LEDE'].includes(r.type.kode);
    return `<${link ? `a href="${link}"` : 'div'} class="pp"><span class="av ${r.person ? 'pe' : ''} ${lead ? 'lead' : ''}">${esc(ini(n))}</span><div><b>${esc(n)}</b><span>${esc(r.type.beskrivelse)}${yr}${match ? ' · se eierskap' : ''}</span></div></${link ? 'a' : 'div'}>`;
  };
  const board = cols[1][1];
  // Kjønnsfordeling: styreleder, nestleder og styremedlemmer (personer, ikke vara)
  const voting = all.filter(r => r.person && ['LEDE', 'NEST', 'MEDL'].includes(r.type.kode));
  const gb = voting.length > 1 ? genderBlock(voting, nameOf) : null;
  const dl = all.find(r => r.type.kode === 'DAGL'), sl = all.find(r => r.type.kode === 'LEDE'), rev = all.find(r => r.type.kode === 'REVI');
  const summary = [
    dl && `Daglig leder: <b>${esc(nameOf(dl))}</b>`,
    board.length && `<b>${board.length}</b> i styret`,
    gb?.pk != null && `<b>${gb.pk} %</b> kvinner i styret`,
    dl && sl && nameOf(dl) === nameOf(sl) && 'Samme person er daglig leder og styreleder',
    rev ? `Revisor: <b>${esc(nameOf(rev))}</b>` : 'Ingen revisor',
  ].filter(Boolean).join('<span class="dot"></span>');
  const body = all.length ? `<div class="org glass">
    <div class="org-sum">${summary}</div>
    <div class="org-cols">${cols.filter(c => c[1].length).map(([t, rs]) => `<div class="org-col ${rs.length > 3 ? 'wide' : ''}"><div class="org-t">${t}<span class="num">${rs.length}</span></div>
      ${t === 'Styret' && rs.length > 1 ? `<div class="stack" aria-hidden="true">${rs.map(r => `<span class="av pe ${r.type.kode === 'LEDE' ? 'lead' : ''}">${esc(ini(nameOf(r)))}</span>`).join('')}</div>` : ''}
      ${t === 'Styret' && gb ? gb.html : ''}
      <div class="pp-grid">${rs.slice(0, 6).map(item).join('')}${rs.length > 6 ? `<div class="pp-more" hidden>${rs.slice(6).map(item).join('')}</div>` : ''}</div>
      ${rs.length > 6 ? `<button class="lnk" type="button" data-more-roles style="font-size:11.44px;margin-top:6px">Vis alle ${rs.length}</button>` : ''}</div>`).join('')}</div></div>` : '<p class="muted">Ingen roller registrert.</p>';
  return `<div class="block-h"><div><h2 class="h2">Hvem leder selskapet?</h2></div><span class="muted" style="font-size:10.56px">Kilde: Enhetsregisteret</span></div>${body}`;
}

// E-post og telefon slik virksomheten har registrert dem i Enhetsregisteret, som knapper ved siden av nettsiden
// Kopierer tekst. Faller tilbake på den gamle metoden når nettleseren ikke gir tilgang til utklippstavlen.
const kopier = t => (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).catch(() => {
  const ta = Object.assign(document.createElement('textarea'), { value: t });
  ta.style.cssText = 'position:fixed;top:0;opacity:0';
  document.body.append(ta); ta.select();
  const ok = document.execCommand('copy'); ta.remove();
  if (!ok) throw new Error('Kunne ikke kopiere');
});
// Knapper med data-kopier kopierer teksten i attributtet: e-posten i Kontakt oss og i bunnteksten (i stedet for å åpne
// e-postprogrammet) og adressen til Kløver i oppsettet på Claude-siden.
// Ikonet blir en hake, og teksten i [data-t] blir «Kopiert», en liten stund.
document.addEventListener('click', e => {
  const b = e.target.closest('[data-kopier]');
  if (!b) return;
  kopier(b.dataset.kopier).then(() => {
    const t = b.querySelector('[data-t]'), svg = b.querySelector('svg.i');
    b.classList.add('ok');
    if (svg) svg.innerHTML = P.check;
    if (t) t.textContent = 'Kopiert';
    clearTimeout(b.kopiTid);
    b.kopiTid = setTimeout(() => { b.classList.remove('ok'); if (svg) svg.innerHTML = P.copy; if (t) t.textContent = t.dataset.t; }, 1800);
  }).catch(() => {});
});
function kontaktKnapper(ent) {
  if (!ent) return '';
  const epost = String(ent.epostadresse || '').replace(/\s+/g, '');
  const tel = [ent.telefon, ent.mobil].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i);
  return [
    epost && `<span class="chip kt kt-ep"><a href="mailto:${esc(epost)}" title="Send e-post">${ic('mail')}${esc(epost)}</a><button class="kt-kopi" type="button" data-copy="${esc(epost)}" data-label="Kopier e-postadressen" aria-label="Kopier e-postadressen" title="Kopier e-postadressen">${ic('copy')}</button></span>`,
    ...tel.map(t => `<a class="chip kt" href="tel:${esc(t.replace(/[^\d+]/g, ''))}" title="Ring">${ic('phone')}${esc(t)}</a>`),
  ].filter(Boolean).join('');
}

// «Utfyllende informasjon» nederst på selskapssiden: det samme som i Kløver MCP for Claude, i Kløver Dashboard.
// Knappen går rett til selskapet i dashboardet (innloggingen husker hvor man skulle).
const LAS = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
// Overskriften står alltid på to linjer: blir første linje for bred, gjøres skriften mindre i stedet for å bryte
function tilpassUkdTittel() {
  const h = $('#ukd-h');
  if (!h) return;
  h.style.fontSize = '';
  h.classList.remove('bryt');
  const maks = parseFloat(getComputedStyle(h).fontSize), bredde = h.clientWidth, tekst = $('.l1', h).scrollWidth;
  if (!bredde || tekst <= bredde) return;
  const ny = Math.floor(maks * bredde / tekst * 0.98);
  if (ny >= 12.6) h.style.fontSize = ny + 'px';
  else { h.style.fontSize = '12.6px'; h.classList.add('bryt'); } // svært lange navn får bryte heller enn å bli uleselige
}
// ---------- Kunder hos regnskapsførere og revisorer ----------
// «Kunder» i menyen går til boksen under (#kd). For regnskapsførere og revisorer (69.2) spør den rett ut etter kundene,
// med en sladdet kundeliste ved siden av. Ingen tall i listen: navnene og bransjene er grå felt.
const kdKunderUrl = id => `${DASHBOARD}/#/selskap/${id}/kunder`;
const kdRader = n => Array.from({ length: n }, (_, i) => `<div class="kd-rad"><span class="n">${i + 1}</span><span class="sladd s${(i % 5) + 1}"></span><i class="sladd t"></i></div>`).join('');
const KD_PUNKTER = ['Alle kundene i én liste', 'Bransje, kommune og selskapsform', 'Ansatte og omsetning for hver kunde', 'Sorter etter omsetning, ansatte eller nyeste', 'Fordeling på bransjer og selskapsformer', 'Pluss regnskap, eiere, kundekontroll og mer'];
function kdKunder(id, name) {
  return `<section class="block ukd kd-a" id="kd" aria-labelledby="ukd-h"><div class="ukd-p">
    <div class="ukd-v">
      <div class="ukd-lab"><i></i>Kunder</div>
      <h2 class="h2 ukd-tittel" id="ukd-h"><span class="l1"><span class="a">Hvem er kundene til</span> <span class="b">${esc(name)}?</span></span><span class="l2">Se dem i Kløver Dashboard.</span></h2>
      <p>Kundelisten viser alle selskapene som har ${esc(name)} som regnskapsfører eller revisor, hentet fra rollene i Enhetsregisteret.</p>
      <ul>${KD_PUNKTER.map(t => `<li>${ic('check')}${t}</li>`).join('')}</ul>
      <div class="ukd-k"><a class="ukd-btn" href="${kdKunderUrl(id)}">Se kundene til ${esc(name)} ${ic('arrow')}</a><a class="ukd-inn" href="${DASHBOARD}/">${innTekst('Har du bruker? Logg inn', 'Åpne dashboardet')}</a></div>
      <p class="ukd-f">Prøv gratis i ${PROEVE_DAGER} dager, så ${ABO.maaned.kr} i måneden uten binding${AAR_KLAR ? `, eller ${ABO.aar.kr} i året` : ''}, eks. mva. Gir både dashboardet og Kløver MCP for Claude.</p>
    </div>
    <div class="ukd-h" aria-hidden="true">
      <div class="ukd-t"><b>${esc(name)}</b><span>Kløver Dashboard</span></div>
      <div class="ukd-f2"><span>Oversikt</span><span>Regnskap</span><span>Roller</span><span>Eiere</span><span class="on">Kunder</span></div>
      <div class="kd-liste"><div class="kd-rad h"><span>#</span><span>Kunde</span><span>Bransje</span></div>${kdRader(5)}<div class="kd-laas">${LAS}Kundelisten er i Kløver Dashboard</div></div>
      <p>Kilde: Enhetsregisteret, Brønnøysundregistrene</p>
    </div>
  </div></section>`;
}

function utfyllendeKD(id, name, ys, ent) {
  const byraa = /^69\.2/.test(ent?.naeringskode1?.kode || '');
  if (byraa) return kdKunder(id, name);
  const L = ys.at(-1);
  const tall = [L?.rev != null && [`Driftsinntekter ${L.y}`, kr(L.rev)], ent?.harRegistrertAntallAnsatte && Number.isFinite(ent.antallAnsatte) && ['Ansatte', nf.format(ent.antallAnsatte)], ent?.stiftelsesdato && ['Stiftet', ent.stiftelsesdato.slice(0, 4)]].filter(Boolean).slice(0, 2);
  const punkter = ['Regnskap og nøkkeltall', 'Årsregnskap med noter', 'Signatur og prokura', 'Endelige eiere og konsern', 'Kundekontroll (KYC)', 'Sanksjonssjekk', byraa ? 'Kundeliste' : 'Anbud og offentlig støtte', 'Endringer i roller'];
  const laast = byraa ? ['Signatur', 'Kundelisten', 'Sanksjonssjekk'] : ['Signatur', 'Endelige eiere', 'Sanksjonssjekk'];
  return `<section class="block ukd" id="kd" aria-labelledby="ukd-h"><div class="ukd-p">
    <div class="ukd-v">
      <h2 class="h2 ukd-tittel" id="ukd-h"><span class="l1">Alt om ${esc(name)},</span><span class="l2">på én side.</span></h2>
      <p>I Kløver Dashboard får du det samme som i Kløver MCP for Claude: regnskap for flere år, signatur og prokura, endelige eiere, kundekontroll og sanksjonssjekk.</p>
      <ul>${punkter.map(t => `<li>${ic('check')}${t}</li>`).join('')}</ul>
      <div class="ukd-k"><a class="ukd-btn" href="${DASHBOARD}/#/selskap/${id}">Åpne i Kløver Dashboard ${ic('arrow')}</a><a class="ukd-inn" href="${DASHBOARD}/">${innTekst('Har du bruker? Logg inn', 'Åpne dashboardet')}</a></div>
      <p class="ukd-f">Prøv gratis i ${PROEVE_DAGER} dager, så ${ABO.maaned.kr} i måneden uten binding${AAR_KLAR ? `, eller ${ABO.aar.kr} i året` : ''}, eks. mva. Gir både dashboardet og Kløver MCP for Claude.</p>
    </div>
    <div class="ukd-h" aria-hidden="true">
      <div class="ukd-t"><b>${esc(name)}</b><span>Kløver Dashboard</span></div>
      <div class="ukd-f2"><span class="on">Oversikt</span><span>Regnskap</span><span>Roller</span><span>Eiere</span><span>${byraa ? 'Kunder' : 'Kundekontroll'}</span></div>
      ${tall.length ? `<div class="ukd-tall">${tall.map(([t, v]) => `<div><span>${esc(t)}</span><b>${esc(v)}</b></div>`).join('')}</div>` : ''}
      ${laast.map(t => `<div class="ukd-l"><span>${t}</span><i></i>${LAS}</div>`).join('')}
      <p>Kilde: Brønnøysundregistrene</p>
    </div>
  </div></section>`;
}

// Årsregnskapene som PDF: Regnskapsregisteret gir tallene bare for de tre siste årene, men kopien av hele
// årsregnskapet (med noter, årsberetning og revisjonsberetning) finnes ofte tilbake til 2011
async function pdfAar(id) {
  const aar = await api(`regnskapsregisteret/regnskap/aarsregnskap/kopi/${id}/aar`).catch(() => null);
  const boks = $('#pdfaar');
  if (!boks || !Array.isArray(aar) || !aar.length) return;
  const liste = [...aar].sort().reverse(), eldste = liste[liste.length - 1];
  // Gjennom proxyen, som sender PDF-en slik at den vises i en ny fane i stedet for å lastes ned
  const lenke = y => `${LOCAL ? 'http://localhost:8787' : PROXY}/aarsregnskap/${id}/${y}`;
  // Ett valg av år og én knapp, så boksen ikke vokser med antall år. Knappen er en vanlig lenke til PDF-en.
  boks.innerHTML = `<div class="pdf-aar glass card">
    <div class="pdf-aar-h">${ic('dok')}<div><h3>Hele årsregnskapet som PDF</h3>
      <p>Med noter, årsberetning og revisjonsberetning. Finnes ${eldste === liste[0] ? `for ${eldste}` : `fra ${eldste} til ${liste[0]}`}, også for år uten tall over.</p></div></div>
    <div class="pdf-aar-v"><span class="sel"><select aria-label="Velg regnskapsår">${liste.map(y => `<option value="${y}">${y}</option>`).join('')}</select></span>
      <a class="btn ghost" href="${lenke(liste[0])}" target="_blank" rel="noopener">Åpne PDF${ic('ext')}</a></div>
  </div>`;
  const valg = $('select', boks), knapp = $('a', boks);
  valg.addEventListener('change', () => { knapp.href = lenke(valg.value); });
}

// Forsiden: et levende utsnitt av Segmenter. Tre eksempler med ekte treff fra databasen (samme søk som på
// segmenteringssiden), et tall som teller opp og de største selskapene. Bytter eksempel av seg selv til man velger ett.
const SEG_DEMO = () => {
  const aar = new Date().getFullYear();
  return [
    { t: 'Regnskap i Vestland', k: 'Regnskap', q: 'nace=69.2&fylke=Vestland', sort: 'rev', f: ['Regnskap og revisjon', 'Vestland', 'Størst omsetning'] },
    { t: 'Bygg, 10–50 ansatte', k: 'Bygg', q: 'bransje=F&ans_min=10&ans_max=50', sort: 'rev', f: ['Bygg og anlegg', '10–50 ansatte', 'Størst omsetning'] },
    { t: `Nye AS i Oslo ${aar}`, k: 'Nye AS', q: `fylke=Oslo&form=AS&stiftet_min=${aar}`, sort: 'nyeste', f: ['Oslo', 'Aksjeselskap', `Stiftet i ${aar}`] },
  ];
};
async function segDemo() {
  const boks = $('#sgd');
  if (!boks) return;
  const D = SEG_DEMO();
  let valgt = 0, tok = 0, auto = null, vist = 0;
  boks.innerHTML = `<div class="sgd-hd"><span class="sgd-ikon">${ic('filter')}</span><b>Segmenter</b></div>
    <div class="seg sgd-tabs" role="tablist" aria-label="Eksempler">${D.map((d, i) => `<button type="button" role="tab" data-sgd="${i}" class="${i ? '' : 'on'}" aria-selected="${!i}" aria-label="${esc(d.t)}"><span class="sgd-l">${esc(d.t)}</span><span class="sgd-k">${esc(d.k)}</span></button>`).join('')}</div>
    <div class="sgd-filtre" aria-label="Filtre"></div>
    <div class="sgd-tall"><b class="num" id="sgd-n">0</b><span>virksomheter passer</span></div>
    <div class="sgd-rader"></div>
    <a class="sgd-fot" href="#/segmenter">Se alle i Segmenter ${ic('arrow')}</a>`;
  await loadMeta().catch(() => null);
  // Tallet teller opp (eller ned) til det nye antallet
  const tell = (til, over) => {
    const el = $('#sgd-n', boks), fra = vist, t0 = performance.now();
    const steg = now => {
      const k = Math.min(1, (now - t0) / 700), v = Math.round(fra + (til - fra) * (1 - Math.pow(1 - k, 3)));
      if (!el.isConnected) return;
      el.textContent = nf.format(v) + (k === 1 && over ? '+' : '');
      if (k < 1) requestAnimationFrame(steg); else vist = til;
    };
    requestAnimationFrame(steg);
  };
  const vis = async i => {
    const my = ++tok, d = D[i];
    valgt = i;
    $$('[data-sgd]', boks).forEach(b => { const on = +b.dataset.sgd === i; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
    $('.sgd-filtre', boks).innerHTML = d.f.map(f => `<span class="sgd-f">${esc(f)}</span>`).join('');
    $('.sgd-fot', boks).href = `#/segmenter?${d.q}${d.sort === 'rev' ? '' : `&sort=${d.sort}`}`;
    const rader = $('.sgd-rader', boks);
    rader.classList.add('laster');
    const r = await getJSON(`${TOPP_API}/segment?${d.q}&sort=${d.sort}&n=4`).catch(() => null);
    if (my !== tok || !boks.isConnected) return;
    rader.classList.remove('laster');
    if (!r || r.feil || !r.rader) { rader.innerHTML = '<p class="sgd-tom">Klarte ikke å hente eksemplet akkurat nå.</p>'; return; }
    tell(r.total, r.over);
    const max = Math.max(...r.rader.map(x => x.rev || 0), 1);
    rader.innerHTML = r.rader.map(x => {
      const sted = x.knr ? kommuneNavn(x.knr) : x.fylke || '';
      const sub = [sted, x.ans ? `${nf.format(x.ans)} ansatte` : ''].filter(Boolean).join(' · ');
      const verdi = d.sort === 'rev' ? (x.rev != null ? krShort(x.rev) + ' kr' : '–') : `Stiftet ${fmtDate(x.stiftet)}`;
      return `<a class="sgd-rad" href="#/selskap/${x.orgnr}"><span class="sgd-av">${esc(nice(x.navn).slice(0, 1))}</span>
        <span class="sgd-n"><b>${esc(nice(x.navn))}</b><span>${esc(sub)}</span></span>
        <span class="sgd-v"><b class="num">${esc(verdi)}</b>${d.sort === 'rev' && x.rev ? `<i style="--w:${Math.max(4, x.rev / max * 100)}%"></i>` : ''}</span></a>`;
    }).join('');
  };
  boks.addEventListener('click', e => {
    const b = e.target.closest('[data-sgd]');
    if (!b) return;
    clearInterval(auto);
    vis(+b.dataset.sgd);
  });
  // Bytter eksempel hvert 7. sekund så lenge siden vises og ingen har valgt selv
  auto = setInterval(() => {
    if (!boks.isConnected) return clearInterval(auto);
    if (document.hidden) return;
    vis((valgt + 1) % D.length);
  }, 7000);
  vis(0);
}

// Selskapssiden tegnes i trinn, så toppen ikke venter på resten. Alle kallene startes med en gang, men siden fylles
// ovenfra: navnet og fakta når Enhetsregisteret svarer, nøkkeltall og regnskap når regnskapet kommer, og eiere og roller
// til slutt. Overskriftene og etikettene står fra start, og skjelettet står bare der navnene og tallene kommer.
const skI = (b, h = '.8em') => `<span class="skel ski" style="width:${b};height:${h}"></span>`;
const CO_FAKTA = ['Selskapsform', 'Stiftet', 'Ansatte', 'Kommune', 'Revisjon'];
const CO_NOKKEL = ['Driftsinntekter', 'Driftsresultat', 'Årsresultat', 'Sum egenkapital', 'Driftsmargin', 'Egenkapitalandel', 'Egenkapitalrentabilitet'];
const coFaner = (demo, byraa) => (demo ? [['eiere', 'Eiere', 'tree']] : [['oversikt', 'Oversikt', 'grid'], ['regnskap', 'Regnskap', 'chart'], ['eiere', 'Eiere', 'tree'], ['roller', 'Roller', 'users'], ['hendelser', 'Hendelser', 'clock'], ...(byraa ? [['kd', 'Kunder', 'kunder']] : [])]);
const coMeny = (tabs, aar = '') => `<nav class="subnav glass-hi" aria-label="Seksjoner"><button class="sn-cur" type="button" data-sncur aria-expanded="false" aria-controls="sn-tabs"><span id="sn-cur-t">${tabs[0][1]}</span>${ic('down')}</button>
      <div class="tabs" id="sn-tabs" data-thumb>${tabs.map(([k, t, icn], i) => `<a href="javascript:void 0" data-go="${k}" class="${i ? '' : 'on'}"><span class="sn-i">${ic(icn)}</span><span class="sn-t">${t}</span></a>`).join('')}</div>${aar}</nav>`;
const eiereSkjelett = name => `<div class="block-h"><div><h2 class="h2">${name ? `Hvem eier ${esc(name)}?` : skI('min(420px,70%)')}</h2><p>${eieIngress}</p></div></div><div class="map-grid"><div class="flow eie-sk"></div><div class="eie-sk-kort">${skelRows(4)}</div></div>`;
const rollerSkjelett = () => `<div class="block-h"><div><h2 class="h2">Hvem leder selskapet?</h2></div><span class="muted" style="font-size:10.56px">Kilde: Enhetsregisteret</span></div><div class="glass card">${skelRows(4)}</div>`;
// Siden før Enhetsregisteret har svart: organisasjonsnummeret er kjent, resten er skjelett
const coSkjelett = id => `<div class="co-page">
  <section class="ph"><canvas class="field" aria-hidden="true"></canvas><div class="wrap">
    <nav class="crumb" aria-label="Brødsmuler"><a href="#/">Kløver</a><span>/</span><span id="co-bransje">${skI('180px', '11px')}</span></nav>
    <div class="co-top" id="co-top"><div class="co-id"><h1 class="co-h">${skI('min(560px,85%)')}</h1></div>
      <aside class="co-fk" aria-label="Nøkkelinformasjon"><dl class="co-fakta"><div><dt>Org.nr</dt><dd>${fmtOrg(id)}</dd></div>${CO_FAKTA.map((k, i) => `<div><dt>${k}</dt><dd>${skI(`${[96, 72, 40, 64, 70][i]}px`, '12px')}</dd></div>`).join('')}</dl></aside></div></div></section>
  <div class="wrap" style="padding-bottom:40px" id="co-kropp">${coMeny(coFaner(false))}
    <section class="block" id="oversikt"><div class="block-h"><div><h2 class="h2">Nøkkeltall</h2><p>${skI('min(360px,70%)', '12px')}</p></div></div>
      <div class="kpi"><div class="spot"><span class="skel"></span></div><div class="kpi-g">${CO_NOKKEL.slice(1).map(t => `<div class="nk"><p class="nk-k">${t}</p><p class="nk-v num">${skI('64%')}</p></div>`).join('')}</div></div></section>
    <section class="block" id="regnskap"><div class="block-h"><div><h2 class="h2">Tallene år for år</h2></div></div><div class="chart-card glass sk-graf"><span class="skel"></span></div></section>
    <section class="block" id="eiere">${eiereSkjelett()}</section>
    <section class="block" id="roller">${rollerSkjelett()}</section>
  </div></div>`;
async function company(id) {
  const demo = id.startsWith('d-'), sig = pageAC.signal;
  // Alle kallene startes med en gang. Siden fylles likevel ovenfra, så eiere og roller tegnes aldri før toppen.
  const ownLast = loadOwn();
  const entP = demo ? Promise.resolve(null) : api(`enhetsregisteret/api/enheter/${id}`);
  const rsP = demo ? Promise.resolve(null) : api(`regnskapsregisteret/regnskap/${id}`);
  const roP = demo ? Promise.resolve(null) : api(`enhetsregisteret/api/enheter/${id}/roller`);
  const metaP = loadMeta();
  const ownP = ownership(id).catch(() => ({ src: null, direct: [], ult: [], holds: [] }));
  const linkP = demo ? Promise.resolve(new Map()) : roP.then(roleLinksFor).catch(() => new Map());
  if (demo) { await ownLast; if (!E(id)) { location.hash = '#/'; return; } }
  V.innerHTML = coSkjelett(id);
  thumb($('#sn-tabs'));

  // 1. Toppen: navn, bransje, kontakt og fakta. Revisjon kommer med regnskapet.
  const ent = await entP;
  if (sig.aborted) return;
  if (!demo && !ent?.navn) { V.innerHTML = `<section class="ph"><div class="wrap"><div class="lab nl">Selskap</div><h1 class="h2">Fant ikke selskapet</h1><p class="lead" style="margin-top:16px">Vi fant ingen enhet med organisasjonsnummer ${esc(fmtOrg(id))} i Enhetsregisteret.</p><button class="btn" style="margin-top:24px" data-cmdk-open>${ic('search')} Søk på nytt</button></div></section>`; $('[data-cmdk-open]').onclick = openPalette; return; }
  const name = demo ? E(id).navn : nice(ent.navn);
  document.title = `${name} – Kløver`;
  recent.add({ href: `#/selskap/${id}`, title: name, sub: demo ? 'Eksempelselskap' : `${fmtOrg(id)} · ${nice(ent.forretningsadresse?.poststed || '')}`, kind: 'co' });
  const ksP = !demo && ent?.erIKonsern ? api(`enhetsregisteret/api/konsernstruktur/${id}`).catch(() => null) : Promise.resolve(null);
  const hn = (ent?.historiskeNavn || []).map(h => nice(h.navn));
  const dl = demo ? [['Type', 'Oppdiktet eksempelselskap'], ['Sted', E(id).sted]] : [
    ['Org.nr', `${fmtOrg(id)}<button class="copy" type="button" data-copy="${id}" aria-label="Kopier organisasjonsnummer">${ic('copy')}</button>`],
    ['Selskapsform', esc(ent.organisasjonsform?.beskrivelse || '')], ['Stiftet', fmtDate(ent.stiftelsesdato) || '–'],
    ['Ansatte', ent.harRegistrertAntallAnsatte && Number.isFinite(ent.antallAnsatte) ? nf.format(ent.antallAnsatte) : 'Ikke registrert'], ['Kommune', esc(nice(ent.forretningsadresse?.kommune || '–'))],
    ['Revisjon', `<span id="co-revisjon">${skI('70px', '12px')}</span>`],
  ];
  const bransje = demo ? 'Eksempelselskap' : ent.naeringskode1?.beskrivelse || '';
  const borte = ent?.konkurs || ent?.underAvvikling || ent?.underTvangsavviklingEllerTvangsopplosning;
  $('#co-bransje').closest('.crumb').innerHTML = `<a href="#/">Kløver</a><span>/</span><span aria-current="page">${esc(name)}</span>`;
  $('#co-top').innerHTML = `<div class="co-id">
        <div class="co-st chips">${demo ? '<span class="demo">Eksempeldata</span>' : borte ? '<span class="status ex"><i class="dot"></i>Konkurs eller avvikling</span>' : ent?.slettedato ? '<span class="status ex"><i class="dot"></i>Slettet</span>' : '<span class="status"><i class="dot"></i>Aktiv</span>'}${kontaktKnapper(ent)}${ent?.hjemmeside ? `<a class="chip" href="https://${esc(ent.hjemmeside.replace(/^https?:\/\//, ''))}" target="_blank" rel="noopener">${esc(ent.hjemmeside)} ${ic('ext')}</a>` : ''}</div>
        <div class="co-hr"><h1 class="co-h">${esc(name)}</h1>${demo ? '' : `<a class="co-folg" href="https://dashboard.kloverdata.no/#/selskap/${id}">${ic('pluss')}<span>Følg</span></a>`}</div>${hn.length ? `<p class="was">Tidligere navn: ${hn.map(esc).join(', ')}</p>` : ''}
        ${bransje ? `<p class="co-n">${esc(bransje)}</p>` : ''}
        ${ent?.aktivitet?.length ? `<p class="desc" id="desc">${esc(ent.aktivitet.join(' ').replace(/\s+/g, ' ').trim())}</p>${ent.aktivitet.join(' ').length > 150 ? '<button class="lnk" type="button" data-more style="font-size:11.44px;margin-top:6px">Vis mer</button>' : ''}` : ''}
        ${demo ? '' : `<div class="co-btns"><a class="btn" href="https://dashboard.kloverdata.no/#/selskap/${id}">${ic('dok')}<span>Firmarapport</span></a><a class="btn soft" href="https://dashboard.kloverdata.no/#/selskap/${id}" target="_blank" rel="noopener">Åpne i Dashboard</a></div>`}</div>
      <aside class="co-fk" aria-label="Nøkkelinformasjon"><dl class="co-fakta">${dl.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl></aside>`;

  // 2. Nøkkeltall og regnskap
  const rs = await rsP;
  await metaP;
  if (sig.aborted) return;
  // Konsern som leverer konsernregnskap, vises som konsern først: morselskapet alene kan være lite (NorgesGruppen ASA
  // omsatte for 674 mill. kr i 2025, konsernet for 125 mrd. kr). Bryteren «Konsern / Selskap» bytter mellom dem.
  const ysS = parseYears(rs), ysK = demo ? [] : parseYears(rs, 'KONSERN');
  let type = ysK.length ? 'konsern' : 'selskap', ys = type === 'konsern' ? ysK : ysS;
  // Ansatte i Enhetsregisteret gjelder selskapet, ikke konsernet, så omsetning per ansatt regnes bare for selskapet
  const ansNå = ent?.harRegistrertAntallAnsatte && ent.antallAnsatte > 0 ? ent.antallAnsatte : 0;
  if (ansNå) ysS.forEach(c => { if (c.rev != null) c.ope = c.rev / ansNå; });
  const typeBryter = () => (ysK.length && ysS.length ? `<div class="seg co-type" role="group" aria-label="Regnskap for konsernet eller selskapet">${[['konsern', 'Konsern'], ['selskap', 'Selskap']].map(([k, t]) => `<button type="button" data-rtype="${k}" class="${type === k ? 'on' : ''}" aria-pressed="${type === k}">${t}</button>`).join('')}</div>` : '');
  const typeTekst = () => (type === 'konsern' ? 'Tallene er for konsernet: morselskapet og datterselskapene samlet.' : ysK.length ? 'Tallene er for selskapet alene, uten datterselskapene.' : '');
  let si = ys.length - 1, metric = 'rev', cmp = true;
  try { cmp = localStorage.getItem('klover.cmp') !== '0'; } catch (e) { /* privat modus */ }
  // Regnskapsførere og revisorer (69.2) får «Kunder», som går til boksen om Kløver Dashboard nederst (kundelisten er der)
  const byraa = !demo && /^69\.2/.test(ent?.naeringskode1?.kode || '');
  const tabs = coFaner(demo, byraa);
  const rev = $('#co-revisjon');
  if (rev) rev.textContent = ys.at(-1)?.fravalg ? 'Fravalgt' : ys.length ? 'Revidert' : '–';
  // Konsernkartet eller eierkartet: knappen kommer når konsernstrukturen og eierne er hentet (trinn 3)
  let KMp = null, ekart = false;
  $('#co-kropp').innerHTML = `${coMeny(tabs, ys.length ? `<div class="yearnav" role="group" aria-label="Velg regnskapsår"><span class="lbl">Regnskapsår</span><button class="rbtn" data-y="-1" aria-label="Forrige år">${ic('left')}</button><b class="num" aria-live="polite" id="yr"></b><button class="rbtn" data-y="1" aria-label="Neste år">${ic('right')}</button></div>` : '')}
    ${!demo ? `<section class="block" id="oversikt"><div class="block-h"><div><h2 class="h2" id="ov-h"></h2><p id="ov-p"></p></div><div class="co-ctl">${typeBryter()}</div></div><div class="kpi" id="kpis"></div>${fxNote(ys) ? `<p class="note fx-note">${ic('info')} <span>${fxNote(ys)}</span></p>` : ''}<div id="ansatte"></div></section>` : ''}
    ${!demo ? `<section class="block" id="regnskap"><div class="block-h"><div><h2 class="h2">Tallene år for år</h2><p>Klikk på et år for å bla tilbake i tid. Trykk på <span class="info info-inline">i</span> for å se hva en post betyr. <span data-rtekst>${typeTekst()}</span></p></div>${typeBryter()}</div>
      ${ys.length ? `        <div class="nt-rad" role="tablist" aria-label="Velg nøkkeltall">${METRICS.map(([k, t]) => `<button type="button" role="tab" data-m="${k}" class="${k === metric ? 'on' : ''}" aria-selected="${k === metric}">${t}</button>`).join('')}</div>
        <div class="chart-card glass" id="chartbox" style="margin-bottom:28px"></div>
        <div class="tbl-card glass"><div class="tbl-bar"><span id="unit" class="muted"></span><button class="switch" type="button" role="switch" aria-checked="${cmp}" data-cmp><span class="tr" aria-hidden="true"></span>Sammenlign med året før</button></div><div id="tbl"></div><div class="tbl-foot"><span>Kilde: Regnskapsregisteret${rs?.lagret ? ' (lagret kopi: registeret svarer ikke akkurat nå)' : ''}${ys.some(x => x.fx) ? ` · omregnet fra ${esc(ys.find(x => x.fx).cur)} til kroner` : ''}</span><span class="hide-m">Klikk på et år for å velge det</span><span class="show-m">Bytt år med pilene i menyen øverst</span></div></div>`
        : `<div class="glass card empty">${rs?.mangler ? 'Vi får ikke hentet regnskapet fra Regnskapsregisteret akkurat nå. Prøv igjen om litt.' : 'Ingen regnskap funnet i Regnskapsregisteret.'}</div>`}
      <div id="pdfaar"></div>
      </section>` : ''}
    <section class="block" id="eiere">${eiereSkjelett(name)}</section>
    ${!demo ? `<section class="block" id="roller">${rollerSkjelett()}</section>` : ''}
    ${!demo ? `<section class="block" id="hendelser"><div class="block-h"><div><h2 class="h2">Kunngjøringer og endringer</h2><p>Henter endringene fra Brønnøysundregistrene …</p></div></div></section>` : ''}
    ${!demo ? utfyllendeKD(id, name, ys, ent) : ''}`;
  if (!demo) pdfAar(id);

  const draw = () => {
    if (!ys.length) return;
    const L = ys[si], Pv = ys[si - 1];
    $('#yr').textContent = L.y;
    $('[data-y="-1"]').disabled = si === 0; $('[data-y="1"]').disabled = si === ys.length - 1;
    if ($('#kpis')) {
      $('#ov-h').textContent = `Nøkkeltall ${L.y}`;
      $('#ov-p').textContent = `${Pv ? `Sammenlignet med ${Pv.y}. Bla mellom årene øverst til høyre.` : ys.length === 1 ? 'Første regnskapsår vi har tall for.' : 'Det eldste året vi har tall for.'} ${typeTekst()}`.trim();
      const K = [['rev', 'Driftsinntekter'], ['op', 'Driftsresultat'], ['net', 'Årsresultat'], ['eq', 'Sum egenkapital'], ['r_margin', 'Driftsmargin'], ['r_ek', 'Egenkapitalandel'], ansNå && type === 'selskap' ? ['ope', 'Omsetning per ansatt'] : ['r_ekr', 'Egenkapitalrentabilitet']];
      const endr = (k, v, p) => {
        if (v == null || p == null) return '';
        const pct = k.startsWith('r_'), d = pct ? v - p : chg(v, p);
        if (d == null || !Number.isFinite(d)) return '';
        return `<span class="delta ${d >= 0 ? 'opp' : 'ned'}">${trend(d >= 0)}${dec(Math.abs(d), 1)}${pct ? ' poeng' : ' %'}</span>`;
      };
      const spot = ([k, t]) => {
        const a = Math.max(0, Math.min(si - 2, ys.length - 5)), vin = ys.slice(a, a + 5);
        const mx = Math.max(...vin.map(y => Math.abs(y[k] ?? 0)), 1);
        // Linjen under tallet står der alltid, så radene ikke flytter seg når man velger år.
        // Én rad per år, nyeste øverst. Lengden på streken følger tallet, og et trykk på raden velger året.
        const rad = (y, i) => `<button type="button" data-si="${a + i}" class="${a + i === si ? 'on' : ''}" aria-pressed="${a + i === si}" aria-label="Vis ${y.y}: ${kr(y[k])}"><span>${y.y}</span><i style="--b:${(Math.abs(y[k] ?? 0) / mx).toFixed(3)}"></i><b class="num">${kr(y[k])}</b></button>`;
        return `<article class="spot"><span class="spot-k">${t} ${L.y}${info(k, t)}</span><p class="spot-v num">${kr(L[k])}</p>${ys.length > 1 ? `<p class="spot-d">${!Pv ? 'Eldste året vi har tall for' : endr(k, L[k], Pv[k]) ? `${endr(k, L[k], Pv[k])} fra ${Pv.y}` : ''}</p>` : ''}
          ${ys.length > 1 ? `<div class="spot-r">${vin.map(rad).reverse().join('')}</div>` : ''}</article>`;
      };
      const nk = ([k, t]) => `<div class="nk"><p class="nk-k">${t}${info(k === 'eq' ? 'eq' : k, t)}</p><p class="nk-v num">${k.startsWith('r_') ? pc(L[k], 0) : kr(L[k])}</p>${Pv ? endr(k, L[k], Pv[k]) : ''}</div>`;
      // Radene fylles alltid, så ingen kort blir stående alene nederst: sju kort blir fire og tre, seks blir tre og tre
      const box = $('#kpis');
      box.className = 'kpi';
      box.innerHTML = `${spot(K[0])}<div class="kpi-g">${K.slice(1).map(nk).join('')}</div>`;
      enLinje($$('.nk-v', box)); document.fonts?.ready?.then(() => enLinje($$('.nk-v', box)));
    }
    if ($('#chartbox')) {
      renderChart();
      const t = finTable(ys, si, cmp); $('#tbl').innerHTML = t.html; unit = t.unit; setUnit(); fitFin(); watchFin();
    }
  };
  // Grafen: nøkkeltall-meny til venstre og graf til høyre. På mobil er menyen en rad med knapper som kan dras sidelengs.
  // Under årsresultatet står resultatmarginen (årsresultat delt på driftsinntekter) med liten grå skrift.
  const valTxt = (k, y) => (k.startsWith('r_') ? pc(y?.[k]) : kr(y?.[k]));
  const chgTxt = k => {
    const v = ys[si][k], p = ys[si - 1]?.[k];
    if (v == null || p == null) return '';
    if (k.startsWith('r_')) { const d = v - p; return `<span class="${d >= 0 ? 'up' : 'dn'}">${trend(d >= 0)}${dec(Math.abs(d), 1)} pp</span>`; }
    return arrow(chg(v, p));
  };
  const ntSmal = matchMedia('(max-width:760px)');
  const renderChart = () => {
    const box = $('#chartbox'), L = ys[si], lab = METRICS.find(m => m[0] === metric)[1], mob = ntSmal.matches;
    box.className = 'chart-card glass cv-A';
    const note = ys.length === 1 ? '<p class="chart-note">Selskapet har levert ett regnskap så langt. Grafen fylles på år for år.</p>' : '';
    const margin = k => (k === 'net' && L?.rev > 0 && L.r_nm != null ? `Resultatmargin ${pc(L.r_nm)}` : '');
    const graf = '<div class="chart" id="chart" tabindex="0" aria-label="Graf. Bruk piltastene for å bytte år."></div>';
    // Mobil: knappene ligger i raden over kortet (.nt-rad), og det valgte tallet står stort over grafen
    box.innerHTML = mob
      ? `<div class="cv-plot"><div class="nt-topp"><div><span class="t">${lab} ${L.y}</span><b class="num">${valTxt(metric, L)}</b>${margin(metric) ? `<span class="m">${margin(metric)}</span>` : ''}</div><span class="c">${chgTxt(metric)}</span></div>${graf}${note}</div>`
      : `<div class="cv-menu" role="tablist" aria-label="Velg nøkkeltall">${METRICS.map(([k, t]) => `<button role="tab" data-m="${k}" class="${k === metric ? 'on' : ''}" aria-selected="${k === metric}"><span class="t">${t}</span><span class="c">${chgTxt(k)}</span><span class="v num">${valTxt(k, L)}</span>${margin(k) ? `<span class="m">${margin(k)}</span>` : ''}</button>`).join('')}</div>
        <div class="cv-plot"><div class="cv-head"><b>${lab}</b><span class="muted">${ys[0].y}${ys.length > 1 ? `–${ys.at(-1).y}` : ''}</span></div>${graf}${note}</div>`;
    $('#chart').innerHTML = chartSVG(ys, metric, si, $('#chart').clientWidth, mob ? 0 : Math.max(230, $('.cv-menu', box).offsetHeight - 64));
  };
  // Raden blir stående når man velger. Bare en knapp som er kuttet av skjermkanten, glir inn, med litt av neste synlig.
  const ntVis = b => {
    const rad = b.parentElement, x = rad.scrollLeft, h = b.offsetLeft + b.offsetWidth;
    const til = b.offsetLeft - x < 16 ? b.offsetLeft - 56 : h - x > rad.clientWidth - 16 ? h - rad.clientWidth + 56 : null;
    if (til != null) rad.scrollTo({ left: til, behavior: RM ? 'instant' : 'smooth' });
  };
  let unit = 1;
  const setUnit = () => { const el = $('#unit'); if (el) el.innerHTML = cmp ? `Endring fra året før: <span class="up">${trend(1)}økning</span> · <span class="dn">${trend(0)}nedgang</span>` :'Slå på for å se endringen fra året før'; };
  const setYear = i => { si = Math.max(0, Math.min(ys.length - 1, i)); tipHide(); draw(); };
  onV('click', e => {
    const y = e.target.closest('[data-y]'); if (y) setYear(si + +y.dataset.y);
    const b = e.target.closest('#chartbox [data-i]'); if (b) setYear(+b.dataset.i);
    const sb = e.target.closest('.spot-r [data-si]'); if (sb) setYear(+sb.dataset.si);
    const th = e.target.closest('th[data-yi]'); if (th) setYear(+th.dataset.yi);
    if (KMp && e.target.closest('[data-kons-apne]')) KMp.then(m => m && (m.kilde === 'eierkart' ? eierkartModal(m) : konsernModal(m)));
    const rt = e.target.closest('[data-rtype]');
    if (rt && rt.dataset.rtype !== type) {
      const aar = ys[si]?.y;
      type = rt.dataset.rtype; ys = type === 'konsern' ? ysK : ysS;
      const i = ys.findIndex(x => x.y === aar);
      si = i >= 0 ? i : ys.length - 1;
      $$('[data-rtype]').forEach(b => { b.classList.toggle('on', b.dataset.rtype === type); b.setAttribute('aria-pressed', b.dataset.rtype === type); });
      $$('[data-rtekst]').forEach(x => { x.textContent = typeTekst(); });
      const fx = $('.fx-note span'); if (fx) fx.textContent = fxNote(ys).replace(/<[^>]+>/g, '');
      tipHide(); draw();
    }
    const m = e.target.closest('[data-m]'); if (m) { metric = m.dataset.m; $$('[data-m]').forEach(x => { const on = x.dataset.m === metric; x.classList.toggle('on', on); x.setAttribute('aria-selected', on); }); if (m.closest('.nt-rad')) ntVis(m); draw(); }
    const go = e.target.closest('[data-go]'); if (go) $('#' + go.dataset.go)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const sn = $('.subnav');
    if (go && $('#sn-cur-t')) $('#sn-cur-t').textContent = go.textContent.trim();
    const cur = e.target.closest('[data-sncur]');
    if (cur) { const o = sn.classList.toggle('open'); cur.setAttribute('aria-expanded', o); }
    else if (sn?.classList.contains('open') && (go || !e.target.closest('.subnav'))) { sn.classList.remove('open'); $('[data-sncur]')?.setAttribute('aria-expanded', 'false'); }
    const tr = e.target.closest('tr[data-href]'); if (tr && !e.target.closest('a')) location.hash = tr.dataset.href;
    const sw = e.target.closest('[data-cmp]');
    if (sw) { cmp = !cmp; sw.setAttribute('aria-checked', cmp); try { localStorage.setItem('klover.cmp', cmp ? '1' : '0'); } catch (er) { /* */ } $('table.fin')?.classList.toggle('nocmp', !cmp); setUnit(); }
    const mr = e.target.closest('[data-more-roles]');
    if (mr) { const m = mr.parentElement.querySelector('.pp-more'); m.hidden = !m.hidden; mr.textContent = m.hidden ? `Vis alle ${mr.parentElement.querySelectorAll('.pp').length}` : 'Vis færre'; }
    // Eierkortet: raden nederst åpner de direkte aksjonærene, og pilene blar i listene
    const ev = e.target.closest('[data-eie-v]'); if (ev) eieVelg(ev);
    const bla = e.target.closest('[data-eie-steg]'); if (bla) eieBla(+bla.dataset.eieSteg);
    const mo = e.target.closest('[data-more]');
    if (mo) { const d = $('#desc'); d.classList.toggle('open'); mo.textContent = d.classList.contains('open') ? 'Vis mindre' : 'Vis mer'; }
    const cp = e.target.closest('[data-copy]');
    if (cp) kopier(cp.dataset.copy).then(() => { cp.innerHTML = ic('check'); cp.setAttribute('aria-label', 'Kopiert'); setTimeout(() => { cp.innerHTML = ic('copy'); cp.setAttribute('aria-label', cp.dataset.label || 'Kopier organisasjonsnummer'); }, 1500); }).catch(() => {});
  });
  onV('keydown', e => {
    if (e.target.matches('th[data-yi]') && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setYear(+e.target.dataset.yi); }
    if (e.target.id === 'chart' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); setYear(si + (e.key === 'ArrowLeft' ? -1 : 1)); }
  });
  // Scrollspy: marker den siste seksjonen som har passert under seksjonsmenyen
  const blocks = $$('.block'), tabsEl = $$('.subnav [data-go]');
  let spyRaf = 0;
  const spy = () => {
    spyRaf = 0;
    let cur = blocks[0]?.id;
    for (const b of blocks) if (b.getBoundingClientRect().top <= 170) cur = b.id;
    if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4) cur = blocks[blocks.length - 1]?.id;
    tabsEl.forEach(a => a.classList.toggle('on', a.dataset.go === cur));
    thumb($('#sn-tabs'));
    const ct = $('#sn-cur-t'), on = tabsEl.find(a => a.dataset.go === cur);
    if (ct && on) ct.textContent = on.textContent.trim();
  };
  addEventListener('scroll', () => { if (!spyRaf) spyRaf = requestAnimationFrame(spy); }, { passive: true, signal: pageAC.signal });
  spy();
  let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { draw(); enLinje($$('#kpis .nk-v')); }, 150); }, { signal: pageAC.signal });
  draw();
  pageAC.signal.addEventListener('abort', () => finRO?.disconnect());
  if (!demo) {
    hendelserSeksjon(id); ansatteSeksjon(id, ent, ysK.length > 0);
    tilpassUkdTittel();
    document.fonts?.ready.then(tilpassUkdTittel);
    let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(tilpassUkdTittel, 100); }, { signal: pageAC.signal });
  }

  // 3. Eiere, konsernkartet og roller
  const own = await ownP;
  if (sig.aborted) return;
  $('#eiere').innerHTML = ownershipBlock(own, name);
  eierkart($('#ek'), eierModell(own, name, { form: ent?.organisasjonsform?.beskrivelse, sted: nice(ent?.forretningsadresse?.kommune || '') }));
  thumb($('#eie-seg'));
  // Konsernkart når Brønnøysund har konsernstruktur for selskapet. Ellers eierkart når selskapet eier aksjer i andre
  // selskaper: det samme kartet over alt selskapet eier, fra Aksjonærregisteret, uten selskapene over.
  const KM = konsernModell(await ksP, id);
  if (sig.aborted) return;
  ekart = !KM && !demo && own.src === 'reg' && own.holds.length > 0;
  KMp = KM ? Promise.resolve(KM) : ekart ? eierkartFraAksjonaer(id, name).catch(() => null) : null;
  if (KMp) $('#oversikt .co-ctl')?.insertAdjacentHTML('afterbegin', `<button type="button" class="kons-knapp" data-kons-apne aria-haspopup="dialog">${ic('tree')}<span>${ekart ? 'Eierkart' : 'Konsernkart'}</span><span class="kons-ant"${KM?.antall || ekart ? '' : ' hidden'}>${KM?.antall ? nf.format(KM.antall) : ekart ? nf.format(own.holdsN || own.holds.length) : ''}</span></button>`);
  if (ekart) KMp.then(m => { if (!m?.antall) $('[data-kons-apne]')?.remove(); });
  if (demo) return;
  const [ro, roleLinks] = await Promise.all([roP, linkP, ownLast]);
  if (sig.aborted) return;
  $('#roller').innerHTML = `${rolesBlock(ro, roleLinks)}<div id="rendr"></div>`;
  endringerSeksjon(id);
}

// ---------- Person og eiertre ----------
// ---------- Eierkartet: alt en person eier, og samlet andel gjennom alle ledd ----------
// En person kan eie samme selskap gjennom flere holdingselskaper. Hver vei ganges ut (100 % × 60 % = 60 %),
// og veiene legges sammen (60 % + 15 % = 75 %). Streken blir tykkere jo mer av selskapet som havner hos personen.
const PATH_C = ['#EA750D', '#0F0D0B', '#F6C796', '#6F6963', '#C9C4BE'];
function ownTarget(agg, id) {
  const a = agg.get(id);
  if (!a) return null;
  const paths = [...a.paths].sort((x, y) => y.eff - x.eff).map((n, i) => ({ eff: n.eff, chain: n.chain, c: PATH_C[i % PATH_C.length] }));
  return { id, name: a.paths[0].name, total: Math.min(100, a.total), paths };
}
const viaTxt = p => (p.chain.length > 1 ? `gjennom ${p.chain.slice(0, -1).map(c => esc(c.name)).join(' og ')}` : 'direkte');
const mathTxt = p => (p.chain.length > 1 ? `${p.chain.map(c => pcp(c.andel)).join(' × ')} = <b>${pcp(p.eff)}</b>` : `direkte <b>${pcp(p.eff)}</b>`);
// Graf for alt personen eier: hver gren (direkte eierskap) får sin farge
function fullGraph(tree, agg, pname, max = 14) {
  const top = new Set([...agg.values()].sort((a, b) => b.total - a.total).slice(0, max).map(a => a.id));
  const all = []; (function walk(ns) { ns.forEach(n => { all.push(n); walk(n.kids); }); })(tree);
  const keep = all.filter(n => top.has(n.id));
  const branch = new Map(tree.map((n, i) => [n.id, PATH_C[i % (PATH_C.length - 1)]]));
  const col = new Map();
  keep.forEach(n => n.chain.forEach((c, k) => col.set(c.selskap, Math.max(col.get(c.selskap) || 0, k + 1))));
  const cols = Math.max(1, ...col.values()) + 1;
  const nodes = new Map([['P', { id: 'P', name: pname, col: 0, pe: 1, pi: new Set(keep.map((_, j) => j)), sub: `${agg.size} selskaper` }]]);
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
  const ns = [...nodes.values()].sort((a, b) => a.col - b.col || PATH_C.indexOf(a.br) - PATH_C.indexOf(b.br) || (b.total || 0) - (a.total || 0));
  ns.forEach(n => { if (!n.pe) n.sub = `Reell andel <b class="num">${pcp(n.total)}</b>`; });
  return { cols, nodes: ns, links: [...links.values()], keep };
}
// Flytdiagrammet: noder i kolonner (på mobil i rader) og streker tegnet i SVG når boksene har fått plass
// Store kart (klassen «lv»): ett ledd per rad, med en etikett som sier hvor langt fra personen leddet er
const lvLab = i => (i === 1 ? 'Eier direkte' : i === 2 ? 'Gjennom ett selskap' : `Gjennom ${i - 1} selskaper`);
// Ikonet i boksen: kløveren for selskapet kartet starter fra, initialene for en person, ellers et bygg
const flytIkon = n => (n.ikon ? ic(n.ikon) : n.blek ? ic('pluss') : n.rot || n.midt ? `<span class="fn-fl">${KLOVER_SVG}</span>` : n.pe ? `<span class="fn-fl">${esc(ini(n.name))}</span>` : ic('bygg'));
function flowBox(G, cls = '') {
  // G.labs: egne etiketter for radene, ellers hvor langt fra personen leddet er
  const lv = /\blv\b/.test(cls), lab = i => (G.labs ? G.labs[i] : i ? lvLab(i) : '');
  const colsHtml = Array.from({ length: G.cols }, (_, i) => `<div class="fcol${lv && G.nodes.filter(n => n.col === i).length > 6 ? ' many' : ''}">${lv && lab(i) ? `<span class="fl-lab">${lab(i)}</span>` : ''}${G.nodes.filter(n => n.col === i).map(n => `<button type="button" class="fn${n.pe ? ' pe' : ''}${n.rot ? ' rot' : ''}${n.midt ? ' midt' : ''}${n.blek ? ' blek' : ''}" data-n="${esc(n.id)}" data-pi="${[...n.pi].join(',')}">
      <span class="fn-hd">${flytIkon(n)}<span class="fn-n">${esc(n.name)}</span></span>${n.sub ? `<span class="fn-s">${n.sub}</span>` : ''}</button>`).join('')}</div>`).join('');
  const L = G.links.map(({ key, f, t, w, c, lb, pi, tip }) => ({ key, f, t, w, c, lb, pi, tip }));
  return `<div class="flow ${cls}" style="--cols:${G.cols}" data-links='${esc(JSON.stringify(L))}'><svg class="flow-l"></svg>${colsHtml}<div class="ftip" hidden></div></div>`;
}
let flytPil = 0;
function drawFlow(fl) {
  const svg = fl && $('.flow-l', fl);
  if (!svg) return;
  const R = fl.getBoundingClientRect(), vert = getComputedStyle(fl).display !== 'grid';
  const pos = new Map($$('.fn', fl).map(el => { const r = el.getBoundingClientRect(); return [el.dataset.n, { x: r.left - R.left, y: r.top - R.top, w: r.width, h: r.height }]; }));
  const links = JSON.parse(fl.dataset.links), outs = new Map(), ins = new Map();
  const push = (m, k, l) => (m.get(k) || m.set(k, []).get(k)).push(l);
  links.forEach(l => { if (pos.has(l.f) && pos.has(l.t)) { push(outs, l.f, l); push(ins, l.t, l); } });
  const mid = id => (vert ? pos.get(id).x + pos.get(id).w / 2 : pos.get(id).y + pos.get(id).h / 2);
  outs.forEach(a => a.sort((x, y) => mid(x.t) - mid(y.t)));
  ins.forEach(a => a.sort((x, y) => mid(x.f) - mid(y.f)));
  // Strekene fra samme boks fordeles jevnt langs kanten, som i eierkartet på selskapssiden
  const spre = (arr, l, size) => (arr.length < 2 ? 0 : size * .72 * ((arr.indexOf(l) + 1) / (arr.length + 1) - .5));
  const pil = fl.dataset.pil || (fl.dataset.pil = `fl-pil-${++flytPil}`);
  // De små kartene på forsiden har kort vei mellom radene. Der går strekene rett ned og til siden, som i et
  // organisasjonskart, fra midten av boksen over, og pila peker alltid rett ned.
  const mini = vert && fl.classList.contains('mini');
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
    } else if (mini) {
      x1 = a.x + a.w / 2; y1 = a.y + a.h; x2 = b.x + b.w / 2 + spre(ins.get(l.t), l, b.w); y2 = b.y - 3;
      const dx = x2 - x1, my = y2 - (y2 - y1 > 40 ? 16 : (y2 - y1) * .52), r = Math.min(8, Math.abs(dx) / 2, my - y1, y2 - my), v = Math.sign(dx), n = q => q.toFixed(1);
      d = Math.abs(dx) < 2 ? `M${n(x2)} ${n(y1)}V${n(y2)}` : `M${n(x1)} ${n(y1)}V${n(my - r)}Q${n(x1)} ${n(my)} ${n(x1 + v * r)} ${n(my)}H${n(x2 - v * r)}Q${n(x2)} ${n(my)} ${n(x2)} ${n(my + r)}V${n(y2)}`;
      d += `M${n(x2 - 3.5)} ${n(y2 - 3.5)}L${n(x2)} ${n(y2)}L${n(x2 + 3.5)} ${n(y2 - 3.5)}`;
      cp = [x1, my, x2, my];
    } else {
      x1 = a.x + a.w / 2 + spre(outs.get(l.f), l, a.w); y1 = a.y + a.h; x2 = b.x + b.w / 2 + spre(ins.get(l.t), l, b.w); y2 = b.y;
      const k = (y2 - y1) * .55; d = `M${x1.toFixed(1)} ${y1.toFixed(1)}C${x1.toFixed(1)} ${(y1 + k).toFixed(1)} ${x2.toFixed(1)} ${(y2 - k).toFixed(1)} ${x2.toFixed(1)} ${(y2 - 3).toFixed(1)}`;
      cp = [x1, y1 + k, x2, y2 - k];
    }
    const pi = l.pi.join(',');
    s += `<g class="lk" data-pi="${pi}"><path class="lk-b" d="${d}"${mini ? '' : ` marker-end="url(#${pil})"`}/><path class="lk-h" d="${d}" stroke-width="18" data-ftip="${esc(l.tip)}" data-pi="${pi}"/></g>`;
    if (!l.lb) return;
    // Pillen står midt på streken. Går streken bak en boks der (rader som er brutt i to), flyttes den nærmere boksen
    // den peker på, til et sted uten bokser.
    const lw = l.lb.length * 7.2 + 24, bz = (t, p0, p1, p2, p3) => { const u = 1 - t; return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3; };
    const iBoks = (x, y) => [...pos.values()].some(r => x + lw / 2 > r.x - 4 && x - lw / 2 < r.x + r.w + 4 && y + 14 > r.y - 4 && y - 14 < r.y + r.h + 4);
    let lx, ly;
    for (const t of [.5, .6, .7, .8, .88, .94]) { lx = bz(t, x1, cp[0], cp[2], x2); ly = bz(t, y1, cp[1], cp[3], y2); if (!iBoks(lx, ly)) break; }
    labs.push({ x: lx, y: ly, w: lw, pi, lb: l.lb });
  });
  // Piller som overlapper, skyves fra hverandre på tvers av strekene
  const ax = vert ? 'x' : 'y', size = q => (vert ? q.w : 28);
  labs.sort((p, q) => p[ax] - q[ax]);
  for (let i = 0; i < labs.length; i++) for (let j = 0; j < i; j++) {
    const a = labs[j], b = labs[i];
    if (Math.abs(a.x - b.x) < (a.w + b.w) / 2 + 2 && Math.abs(a.y - b.y) < 30) b[ax] = a[ax] + (size(a) + size(b)) / 2 + 4;
  }
  const lab = labs.map(q => `<g class="lb" data-pi="${q.pi}" transform="translate(${q.x.toFixed(1)} ${q.y.toFixed(1)})"><rect x="${-q.w / 2}" y="-14" width="${q.w}" height="28" rx="14"/><text text-anchor="middle" dy="4.5">${esc(q.lb)}</text></g>`).join('');
  svg.innerHTML = `<defs><marker id="${pil}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M1 1.5 8 5 1 8.5"/></marker></defs>${s}${lab}`;
}
// Fremhev veiene med disse nummerne (null = alle)
function hlFlow(box, pis) {
  if (!box) return;
  $$('[data-pi]', box).forEach(el => {
    const on = !pis || el.dataset.pi.split(',').some(i => pis.includes(+i));
    el.classList.toggle('dim', !on); el.classList.toggle('hl', !!pis && on);
  });
}
// Felles for kartene på person- og selskapssidene. bredde: bredden endrer seg (telefonen snus), så det første selskapet
// velges igjen, eller ingen på smal skjerm. borte: man har rullet bort fra kartet, og kortet lukkes på mobil. paint:
// strekene tegnes på nytt når kartet endrer størrelse. restore: fremhevingen når musa ikke peker på noe.
function kartFolg(boks, { paint, restore, bredde, borte }) {
  const signal = pageAC.signal;
  kartSmal.addEventListener('change', bredde, { signal });
  if (window.IntersectionObserver) { const io = new IntersectionObserver(([x]) => { if (!x.isIntersecting) borte(); }, { rootMargin: '-90px 0px 0px' }); io.observe(boks); signal.addEventListener('abort', () => io.disconnect()); }
  // Pek (mus): fremhev veiene du peker på, og vis hva streken betyr
  const hover = matchMedia('(hover: hover)').matches;
  boks.addEventListener('pointermove', e => {
    if (!hover) return;
    const fl = e.target.closest('.flow'), tp = fl && $('.ftip', fl), h = e.target.closest('[data-ftip]');
    if (tp) { if (h) { const R = fl.getBoundingClientRect(); tp.textContent = h.dataset.ftip; tp.hidden = false; tp.style.left = `${e.clientX - R.left}px`; tp.style.top = `${e.clientY - R.top}px`; } else tp.hidden = true; }
    const el = fl && e.target.closest('[data-pi]');
    if (el && fl.contains(el)) hlFlow(fl, el.dataset.pi.split(',').map(Number)); else restore();
  });
  boks.addEventListener('pointerleave', () => { restore(); $$('.ftip', boks).forEach(x => { x.hidden = true; }); });
  let raf = 0;
  const tegn = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(paint); };
  if (window.ResizeObserver) { const ro = new ResizeObserver(tegn); ro.observe(boks); signal.addEventListener('abort', () => ro.disconnect()); }
  document.fonts?.ready.then(tegn);
}
// Hele eierkartet: alt personen eier i ett diagram – trykk på et selskap for å se regnestykket
// Små aksjeposter: selskaper personen eier direkte, under 1 %, uten noe under seg i kartet og uten større eierskap
// gjennom andre selskaper (som regel aksjer i børsnoterte selskaper). Fra to slike samles de i én boks i kartet.
const smaaPoster = (tree, agg) => {
  const s = tree.filter(n => n.eff < TREE_MIN && !n.kids.length && (agg.get(n.id)?.total ?? 0) < TREE_MIN);
  return s.length >= 2 ? s : [];
};
// På mobil og nettbrett ligger kartet i full bredde. Da ligger kortet for det valgte selskapet fast nederst på skjermen
// (.map-card i styles.css), i stedet for under hele kartet. Ingenting er valgt før man trykker på et selskap, og kortet
// lukkes med krysset, ved å dra det helt ned, eller med et trykk i kartet utenfor boksene. ny: kortet glir inn når det
// åpnes, men ikke når man bytter selskap.
const kartSmal = matchMedia('(max-width:900px)');
const kartLigg = matchMedia('(max-width:900px) and (max-height:480px) and (orientation:landscape)');
const kortTopp = () => `<button type="button" class="kort-dra" aria-expanded="${kortOpp}" aria-label="Vis mer i kortet"></button>`;
// kortOpp: kortet er dratt opp og viser alt (.opp). Det er lavt når man åpner det, og når man velger noe annet i kartet.
let kortOpp = false;
const kortKl = ny => `map-card${ny ? ' ny' : ''}${kortOpp ? ' opp' : ''}`;
// I modalene er det allerede et kryss som lukker hele kartet, så der er knappen en pil ned
const kortLukk = modal => `<button type="button" class="kort-lukk" data-kort-lukk aria-label="${modal ? 'Skjul' : 'Lukk'} kortet">${ic(modal ? 'down' : 'x')}</button>`;
// I modalene fyller kartet hele skjermen på mobil. Kortet flyttes ut av delen som ruller og blir den nederste delen av
// modalen, så det ikke er et kort oppå et kort.
function kortDokk(d) {
  $$(':scope>.map-card', d).forEach(x => x.remove());
  const kort = kartSmal.matches && $('.map-card', d);
  if (kort) d.append(kort);
}
// Radene i kortet: selskaper og eiere man kan gå til. Uten adresse er raden bare tekst.
const kortRad = (href, navn, tekst) => { const t = href ? 'a' : 'div';
  return `<${t} class="mp${href ? ' kons-mp' : ''}"${href ? ` href="${href}"` : ''}><div><span>${esc(navn)}</span><span class="num">${tekst}</span></div></${t}>`; };
const kortOrg = nr => (/^\d{9}$/.test(nr) ? `<div class="mp fakta"><div><span>Organisasjonsnummer</span><span class="num">${fmtOrg(nr)}</span></div></div>` : '');
// Listen i kortet: de n første radene, og «Vis flere» som viser 20 om gangen, med piler når det er flere enn 20.
// side -1 er den korte listen. attr er data-attributtet på knappene. Gir listen og knappene under.
function kortListe(rader, side, n, attr) {
  const SIDE = 20;
  if (side < 0) return [rader.slice(0, n).join(''), rader.length > n ? `<button type="button" class="btn ghost sm map-mer" data-${attr}="mer">Vis flere (${nf.format(rader.length - n)})</button>` : ''];
  const sider = Math.ceil(rader.length / SIDE), si = Math.min(side, sider - 1);
  return [rader.slice(si * SIDE, si * SIDE + SIDE).join(''), `${sider > 1 ? `<div class="map-sider"><button type="button" class="rbtn" data-${attr}="-1" aria-label="Forrige side"${si === 0 ? ' disabled' : ''}>${ic('left')}</button>
        <span class="num">${nf.format(si * SIDE + 1)}–${nf.format(Math.min(rader.length, (si + 1) * SIDE))} av ${nf.format(rader.length)}</span>
        <button type="button" class="rbtn" data-${attr}="1" aria-label="Neste side"${si >= sider - 1 ? ' disabled' : ''}>${ic('right')}</button></div>` : ''}
      <button type="button" class="lnk map-faerre" data-${attr}="faerre">Vis færre</button>`];
}
const kortBla = (side, v) => (v === 'mer' ? 0 : v === 'faerre' ? -1 : Math.max(0, side + +v));
// Kortet skal ikke dekke selskapet man trykket på: rull det opp hvis det ligger bak
function kortSynlig(rot, id, rull) {
  if (!kartSmal.matches) return;
  const kort = $('.map-card', rot), boks = $$('.fn', rot).find(f => f.dataset.n === id);
  if (!kort || !boks) return;
  const b = boks.getBoundingClientRect();
  if (kartLigg.matches) {
    // Telefonen på siden: kortet står ved siden av kartet, på motsatt side av boksen. Det rulles bare hvis boksen ikke vises.
    kort.classList.toggle('venstre', b.left + b.width / 2 > innerWidth / 2);
    const topp = rull === window ? Math.max(76, $('.subnav')?.getBoundingClientRect().bottom || 0) + 12 : 12;
    if (b.top < topp || b.bottom > innerHeight - 10) rull.scrollBy({ top: b.top - topp, behavior: RM ? 'instant' : 'smooth' });
    return;
  }
  // Avstanden regnes fra høyden, siden kortet kan være på vei inn
  const over = Math.min(b.bottom - (innerHeight - kort.offsetHeight - 26), b.top - 76);
  if (over > 0) rull.scrollBy({ top: over, behavior: RM ? 'instant' : 'smooth' });
}
// Kortet kan dras opp for å se mer, ned igjen, og helt ned for å lukkes. Et trykk på håndtaket veksler også. Man kan dra
// i hele kortet, bortsett fra knapper, lenker og listen som ruller.
const kortHoyde = (kort, opp) => {
  const oppe = kort.classList.contains('opp'), h0 = kort.style.height;
  kort.style.height = ''; kort.classList.toggle('opp', opp);
  const h = kort.offsetHeight;
  kort.classList.toggle('opp', oppe); kort.style.height = h0;
  return h;
};
function kortSett(kort, opp) {
  const fra = kort.offsetHeight, til = kortHoyde(kort, opp);
  kortOpp = opp;
  $('.kort-dra', kort)?.setAttribute('aria-expanded', opp);
  // Boksen man valgte, skal ikke havne bak kortet når det blir høyere
  const boks = opp && !kort.closest('.kmodal') && $('.fn.is-sel', kort.parentElement)?.getBoundingClientRect();
  if (boks) { const over = Math.min(boks.bottom - (innerHeight - til - 26), boks.top - 150); if (over > 0) scrollBy({ top: over, behavior: RM ? 'instant' : 'smooth' }); }
  const ferdig = () => { kort.classList.toggle('opp', opp); kort.classList.remove('drar'); kort.style.height = kort.style.transition = kort.style.transform = ''; };
  if (RM) { ferdig(); return; }
  kort.classList.add('opp', 'drar'); // innholdet er med mens høyden endrer seg, også på vei ned
  kort.style.transition = 'none'; kort.style.height = `${fra}px`; void kort.offsetHeight;
  kort.style.transition = 'height .34s var(--spring),transform .34s var(--spring)';
  kort.style.height = `${til}px`; kort.style.transform = '';
  clearTimeout(kort.tid); kort.tid = setTimeout(ferdig, 350);
}
let kortDratt = 0;
document.addEventListener('pointerdown', e => {
  const kort = e.target.closest?.('.map-card');
  if (!kort || !kartSmal.matches || e.button || (!e.target.closest('.kort-dra') && e.target.closest('a,button,.map-paths:not(.fakta)'))) return;
  clearTimeout(kort.tid);
  const y0 = e.clientY, ac = new AbortController(), oppe = kort.classList.contains('opp') && !kort.classList.contains('drar');
  let lav = 0, hoy = 0, start = 0, h = 0, sist = [y0, e.timeStamp], fart = 0;
  addEventListener('pointermove', ev => {
    if (ev.pointerId !== e.pointerId) return;
    if (!start) {
      if (Math.abs(ev.clientY - y0) < 5) return;
      lav = kortHoyde(kort, false); hoy = Math.max(lav, kortHoyde(kort, true)); start = oppe ? hoy : lav;
      kort.style.transition = 'none'; kort.classList.add('opp', 'drar');
    }
    if (ev.timeStamp > sist[1]) { fart = (ev.clientY - sist[0]) / (ev.timeStamp - sist[1]); sist = [ev.clientY, ev.timeStamp]; }
    h = start + y0 - ev.clientY;
    kort.style.height = `${Math.max(lav, Math.min(hoy, h))}px`;
    // Over toppen gir kortet litt etter, og under den lave høyden følger det fingeren ned
    kort.style.transform = h > hoy ? `translateY(${-Math.min(12, (h - hoy) * .15)}px)` : h < lav ? `translateY(${lav - h}px)` : '';
  }, { signal: ac.signal });
  const slipp = ev => {
    if (ev.pointerId !== e.pointerId) return;
    ac.abort();
    if (!start) return;
    kortDratt = performance.now();
    if (ev.type === 'pointerup' && (lav - h > 60 || (lav - h > 12 && fart > .5))) { kortOpp = false; $('[data-kort-lukk]', kort)?.click(); return; }
    kortSett(kort, ev.type === 'pointerup' && hoy > lav ? (Math.abs(fart) > .35 ? fart < 0 : h > (lav + hoy) / 2) : oppe);
  };
  addEventListener('pointerup', slipp, { signal: ac.signal });
  addEventListener('pointercancel', slipp, { signal: ac.signal });
});
// Før kartet tegnes på nytt: et nytt valg gir det lave kortet, og «Vis flere» det høye
document.addEventListener('click', e => {
  if (e.target.closest('.fn,[data-kort-lukk]')) kortOpp = false;
  else if (e.target.closest('.map-card .map-mer')) kortOpp = kartSmal.matches;
  else { const dra = e.target.closest('.kort-dra'); if (dra && performance.now() - kortDratt > 400) kortSett(dra.closest('.map-card'), !dra.closest('.opp')); }
}, true);
// sv: visningen av kortet for småpostene. side -1 er kortet i samme høyde som kortet for et selskap (hoyde, målt),
// med så mange rader som får plass. «Vis flere» viser 20 om gangen, med sider når det er flere enn 20.
function ovMap(tree, agg, pname, tid, sv = {}) {
  // sv.navn: et selskap som eier (hele navnet, ikke fornavnet). sv.modal: uten egen ramme og overskrift.
  const fn = sv.navn || first(pname), smaa = smaaPoster(tree, agg), ut = new Set(smaa.map(n => n.id));
  const G = ut.size ? fullGraph(tree.filter(n => !ut.has(n.id)), new Map([...agg].filter(([k]) => !ut.has(k))), pname) : fullGraph(tree, agg, pname);
  if (ut.size) {
    // Boksen for småpostene, med en tynn strek fra personen. Egen sti-nummer, så fremhevingen ikke treffer andre streker.
    const pi = G.keep.length;
    G.nodes.find(n => n.id === 'P').sub = `${agg.size} selskaper`;
    G.nodes.push({ id: 'smaa', name: `${smaa.length} aksjeposter under 1 %`, col: 1, pi: new Set([pi]), br: '#cfcfcf', blek: 1, sub: `${smaa.slice(0, 2).map(n => n.name.replace(/ ASA$/i, '')).join(', ')}${smaa.length > 2 ? ` og ${smaa.length - 2} til` : ''}` });
    G.links.push({ key: 'P>smaa', f: 'P', t: 'smaa', w: 2, c: '#cfcfcf', lb: '< 1 %', pi: [pi], tip: `${smaa.length} selskaper der ${fn} eier under 1 %` });
  }
  if (sv.navn) G.nodes.find(n => n.id === 'P').rot = 1;
  const T = tid === 'smaa' ? null : ownTarget(agg, tid);
  const pis = G.keep.map((n, j) => (n.id === tid ? j : -1)).filter(j => j >= 0);
  const side = sv.side ?? -1;
  // Den korte listen har like mange rader som får plass i samme høyde som kortet for et selskap (rundt 46 px per rad)
  const [smaaListe, smaaFot] = kortListe([...smaa].sort((a, b) => b.eff - a.eff).map(n => kortRad(`#/selskap/${esc(n.id)}`, n.name, `${pcp(n.eff)} · direkte`)),
    side, sv.hoyde ? Math.max(2, Math.floor((sv.hoyde - 205) / 46)) : 5, 'smaa');
  const smaaKort = tid === 'smaa' ? `<aside class="${kortKl(sv.ny)} map-smaa-kort${side < 0 ? ' kompakt' : ''}" aria-live="polite"${side < 0 && sv.hoyde ? ` style="height:${sv.hoyde}px"` : ''}>${kortTopp()}${kortLukk(sv.modal)}<span class="ov-k">Samlet i kartet</span><h4>${smaa.length} aksjeposter under 1 %</h4>
      <p class="map-smaa">Små eierandeler ${esc(fn)} har direkte, som regel aksjer i børsnoterte selskaper.</p>
      <div class="map-paths">${smaaListe}</div>${smaaFot}</aside>` : '';
  const card = smaaKort || (T ? `<aside class="${kortKl(sv.ny)}" aria-live="polite">${kortTopp()}${kortLukk(sv.modal)}<span class="ov-k">Valgt selskap</span><h4>${esc(T.name)}</h4>
      <div class="map-tot"><div><b class="num">${pcp(T.total)}</b><span>Eies av ${esc(fn)}${T.paths.length > 1 ? `, gjennom ${T.paths.length} veier` : ''}</span></div></div>
      <span class="map-b"><i style="width:${Math.min(100, Math.max(0, T.total))}%"></i></span>
      <div class="map-paths${T.paths.length > 1 || T.paths[0]?.chain.length > 1 ? '' : ' fakta'}">${T.paths.map(p => `<div class="mp" style="--c:${p.c}"><span class="dot"></span><div><span>${p.chain.length > 1 ? viaTxt(p).replace(/^gjennom/, 'Via') : 'Direkte'}</span><span class="num">${mathTxt(p).replace(/^direkte /, '')}</span></div></div>`).join('')}
      ${T.paths.length > 1 ? `<div class="mp sum"><div><span>Til sammen</span><span class="num">${T.paths.map(p => pcp(p.eff)).join(' + ')} = <b>${pcp(T.total)}</b></span></div></div>` : ''}${kortOrg(T.id)}</div>
      <a class="btn ghost sm" href="#/selskap/${esc(T.id)}">Åpne selskapet ${ic('arrow')}</a></aside>` : '');
  const vist = G.nodes.length - 1 - (ut.size ? 1 : 0) + ut.size;
  const more = agg.size > vist ? `<p class="ov-n">Viser de ${vist} største av ${agg.size} selskaper.</p>` : '';
  // Mange ledd eller selskaper: kolonnene blir for smale, så kartet tegnes med ett ledd per rad
  // Kartet tegnes alltid ovenfra og ned, med ett ledd per rad, som eierkartet på selskapssiden
  const lv = true;
  return `<div class="ov${sv.modal ? '' : ' glass'} ov-m" data-selpi="${pis.join(',')}">
    ${sv.modal ? '' : `<div class="ov-h"><div><span class="ov-k">Eierkart</span><h3>Alt ${esc(fn)} eier</h3><p class="ov-trykk">Trykk på et selskap for å se hvordan andelen er regnet ut.</p></div></div>`}
    <div class="map-grid${lv ? ' lv' : ''}">${flowBox(G, lv ? 'map lv' : 'map')}${card}</div>
    <p class="ov-n">Tallet på hver pil er eierandelen i det leddet. Reell andel er det som til slutt havner hos ${esc(fn)}.</p>${more}</div>`;
}

// Finnes ikke eieren (eller lenken er gammel), vises en melding med søket, så man kan finne personen igjen
function personIkkeFunnet(tekst) {
  document.title = 'Fant ikke eieren – Kløver';
  V.innerHTML = `<section class="ph"><div class="wrap"><div class="crumb"><a href="#/?til=eiersok">Eiersøk</a></div><h1 class="h2">Fant ikke eieren</h1><p class="lead" style="margin-top:16px">${esc(tekst)}</p><div id="pf-sok" style="max-width:620px;margin-top:28px"></div></div></section>`;
  $('#pf-sok').append(makeSearch({ mode: 'hero', placeholder: 'Søk etter person eller selskap' }).el);
}

// Eiersiden tegnes i to trinn: navnet, fødselsåret og stedet så snart eieren er funnet, og eierkartet og treet når
// eierskapet er regnet ut. Til da står skjelettet bare der tallene og selskapene kommer.
const personSkjelett = () => `
  <section class="ph"><canvas class="field" aria-hidden="true"></canvas><div class="wrap">
    <div class="crumb"><a href="#/?til=eiersok">Eiersøk</a><span>/</span><span>Person</span></div>
    <h1 class="h1" style="font-size:clamp(30.6px,3.96vw,54px)" id="p-navn">${skI('min(480px,80%)')}</h1>
    <div id="p-ingress"><p class="lead" style="margin-top:20px">${skI('min(520px,90%)', '.7em')}</p></div>
    <div class="chips" style="margin-top:18px" id="p-chips">${skI('86px', '30px')} ${skI('104px', '30px')}</div>
  </div></section>
  <div class="wrap" style="padding-bottom:110px" id="p-kropp"><div class="glass card sk-graf"><span class="skel"></span></div><div class="glass card" style="margin-top:24px">${skelRows(5)}</div></div>`;
async function person(id) {
  const sig = pageAC.signal;
  V.innerHTML = personSkjelett();
  starField($('.ph .field'), { mode: 'breathe', sp: 11 });
  let p, treeP, src;
  if (isRegKey(id) && !(await regMeta())) { if (!sig.aborted) personIkkeFunnet('Klarte ikke å hente aksjonærregisteret akkurat nå. Prøv igjen om litt.'); return; }
  if (sig.aborted) return;
  if (isRegKey(id)) {
    // Treet hentes mens navnet tegnes
    treeP = regTree(id); treeP.catch(() => {});
    const h = await regHold(id);
    if (sig.aborted) return;
    if (!h) { personIkkeFunnet(`Denne eieren finnes ikke i aksjonærregisteret for ${REG.meta.år}. Søk etter personen eller selskapet her.`); return; }
    const [type, navn, yr, place] = h.i || [];
    p = { navn: nice(navn || 'Ukjent eier'), sted: type === 'f' ? place : nice(place || ''), yr };
    src = 'reg';
  } else {
    await loadOwn();
    const e = E(id);
    if (!e || e.type !== 'person') {
      personIkkeFunnet(/^[pf][0-9a-f]{10}$/.test(id) ? 'Lenken er gammel. Personene i Kløver fikk nye adresser 1. desember 2026. Søk etter personen her.' : 'Fant ingen eier med denne adressen. Søk etter personen eller selskapet her.');
      return;
    }
    p = { navn: e.navn, sted: e.sted }; treeP = Promise.resolve(buildTree(id)); src = 'demo';
  }
  document.title = `${p.navn} – Kløver`;
  recent.add({ href: `#/person/${id}`, title: p.navn, sub: src === 'reg' ? [p.yr && `Født ${p.yr}`, p.sted].filter(Boolean).join(' · ') : 'Eiertre · eksempeldata', kind: 'pe' });
  $('#p-navn').textContent = p.navn;
  $('#p-chips').innerHTML = `${p.yr ? `<span class="chip">Født ${esc(p.yr)}</span>` : ''}${p.sted ? `<span class="chip">${esc(p.sted)}</span>` : ''}${src === 'reg' ? `<span class="src-tag">Aksjonærregisteret ${REG.meta.år}</span>` : '<span class="demo">Eksempeldata</span>'}`;
  // Eierskapet: kartet, treet og ingressen med antall selskaper
  const tree = await treeP;
  if (sig.aborted) return;
  const agg = aggregate(tree);
  const direct = tree.length, fn = first(p.navn);
  let skjultN = 0, skjultAsa = 0; (function tell(ns) { ns.forEach(n => { skjultN += n.hidden || 0; if (n.why === 'asa') skjultAsa += n.hidden || 0; tell(n.kids); }); })(tree);
  const open = new Set(), keyOf = n => n.chain.map(e => e.selskap).join('>');
  let selected = null, mode = 'tree';
  // Valgt selskap i eierkartet: først det personen eier gjennom flest veier
  let tid = [...agg.values()].sort((a, b) => b.paths.length - a.paths.length || b.total - a.total)[0]?.id || null;
  const smaa = smaaPoster(tree, agg);
  if (smaa.some(n => n.id === tid)) tid = smaa.length < agg.size ? [...agg.values()].filter(a => !smaa.some(n => n.id === a.id)).sort((a, b) => b.total - a.total)[0].id : 'smaa';
  const stdTid = tid; if (kartSmal.matches) tid = null;
  const find = (nodes, k) => { for (const n of nodes) { if (keyOf(n) === k) return n; const f = find(n.kids, k); if (f) return f; } };
  const all = (nodes, f) => nodes.forEach(n => { f(n); all(n.kids, f); });
  $('#p-ingress').innerHTML = `<p class="lead" style="margin-top:20px">Eier noe i <b>${agg.size} selskaper</b>, ${direct} direkte og ${agg.size - direct} gjennom andre selskaper.</p>
    ${agg.size || skjultN ? `<p class="muted" style="margin-top:8px;font-size:12.32px;max-width:680px">${[
      agg.size && `Prosentene er ${esc(first(p.navn))}s reelle andel, ganget gjennom alle ledd og lagt sammen når det finnes flere veier.`,
      smaa.length && 'Små aksjeposter under 1 % er samlet i én boks i kartet.',
      skjultN && (() => {
        const asa = skjultAsa && `${nf.format(skjultAsa)} ${skjultAsa === 1 ? 'datterselskap' : 'datterselskaper'} til børsselskaper (ASA)`;
        const lite = skjultN - skjultAsa && `${nf.format(skjultN - skjultAsa)} ${skjultN - skjultAsa === 1 ? 'selskap' : 'selskaper'} under selskaper der ${esc(first(p.navn))} eier under 1 %`;
        return `${asa && lite ? `${nf.format(skjultN)} selskaper lenger ned i kjeden er ikke tatt med: ${asa} og ${lite}` : `${asa || lite} er ikke tatt med`}, fordi det er selskapenes egen virksomhet, ikke ${esc(first(p.navn))}s eierskap.`;
      })(),
    ].filter(Boolean).join(' ')}</p>` : ''}`;
  $('#p-kropp').innerHTML = `
    <div id="pbox"></div>
    <div class="tv-bar"><div class="seg" id="pmode" data-thumb role="tablist" aria-label="Visning"><button type="button" role="tab" data-m="tree" class="on" aria-selected="true">Eiertre</button><button type="button" role="tab" data-m="list" aria-selected="false">Samlet oversikt</button></div><button class="btn ghost" data-x>Utvid alle</button></div>
    <div id="tv"></div>
    <div id="pverv"></div>`;
  const nodeHtml = (n, parent) => {
    const e = { navn: n.name }, k = keyOf(n), has = n.kids.length, isOpen = open.has(k), tot = agg.get(n.id).total;
    return `<div class="node"><div class="nrow glass ${selected === k ? 'picked' : ''}" data-key="${k}" role="treeitem" tabindex="0" aria-expanded="${has ? isOpen : ''}" aria-selected="${selected === k}">
      <span class="tg ${has ? (isOpen ? 'open' : '') : 'leaf'}">${ic('right')}</span><span class="av">${esc(ini(e.navn))}</span>
      <div class="nm"><b>${esc(e.navn)}</b><span>${esc(parent)} eier ${pcp(n.andel)}${has ? ` · eier selv ${n.kids.length} selskap${n.kids.length > 1 ? 'er' : ''}` : ''}${n.hidden ? ` · eier selv ${n.hidden} selskap${n.hidden > 1 ? 'er' : ''}, ikke vist (${n.why === 'asa' ? 'ASA' : 'under 1 %'})` : ''}</span></div>
      <div class="eff"><b class="num">${pcp(n.eff)}</b><span>${n.chain.length > 1 ? 'Indirekte' : 'Direkte'}${Math.abs(tot - n.eff) > .01 ? ` · totalt ${pcp(tot)}` : ''}</span></div>
      <a class="open-l" href="#/selskap/${n.id}" data-open aria-label="Åpne ${esc(e.navn)}">${ic('arrow')}</a></div>
      ${has && isOpen ? `<div class="kids" role="group">${n.kids.map(c => nodeHtml(c, e.navn)).join('')}</div>` : ''}</div>`;
  };
  // Eierkartet over treet: tegn strekene når boksene har fått plass, og fremhev veiene til valgt selskap
  const selPis = () => { const m = $('#pbox .ov-m'); return m?.dataset.selpi ? m.dataset.selpi.split(',').map(Number) : null; };
  const paint = () => {
    const m = $('#pbox .ov-m'); if (!m) return;
    if (tid !== 'smaa') kortH = $('.map-card', m)?.offsetHeight || kortH;
    drawFlow($('.flow', m)); hlFlow($('.flow', m), selPis());
    $$('.fn', m).forEach(f => f.classList.toggle('is-sel', f.dataset.n === tid));
  };
  // Høyden på kortet for et selskap huskes, så kortet for småpostene kan få samme høyde
  let kortH = 0, smaaSide = -1;
  const renderMap = ny => { $('#pbox').innerHTML = agg.size ? ovMap(tree, agg, p.navn, tid, { side: smaaSide, hoyde: kartSmal.matches ? 0 : kortH, ny }) : ''; requestAnimationFrame(paint); };
  const lukkKort = () => { const n = tid; tid = null; renderMap(); $$('#pbox .fn').find(f => f.dataset.n === n)?.focus({ preventScroll: true }); };
  const listHtml = () => `<div class="glass card"><table class="mini"><tbody>${[...agg.values()].sort((a, b) => b.total - a.total).map(a => {
    const e = { navn: a.paths[0].name }, dir = a.paths.some(x => x.chain.length === 1), ind = a.paths.some(x => x.chain.length > 1);
    const kind = dir && ind ? 'Direkte + indirekte' : dir ? 'Direkte' : 'Indirekte';
    return `<tr data-href="#/selskap/${a.id}"><td><span style="display:flex;align-items:center;gap:12px"><span class="av">${esc(ini(e.navn))}</span><span><b style="font-weight:500">${esc(e.navn)}</b><br><span class="muted" style="font-size:11.44px">${a.paths.map(x => (x.chain.length > 1 ? `${pcp(x.eff)} via ${x.chain.slice(0, -1).map(c => esc(c.name)).join(' → ')}` : `${pcp(x.eff)} direkte`)).join(' · ')}</span></span></span></td>
      <td class="muted" style="font-weight:400;text-align:right;white-space:nowrap">${kind}</td><td style="font-size:17.6px;white-space:nowrap;padding-left:16px">${pcp(a.total)}</td></tr>`;
  }).join('')}</tbody></table></div>`;
  // Kartet blir stående når du bytter mellom eiertre og samlet oversikt – bare listen under byttes
  const render = () => { renderMap(); renderList(); };
  const renderList = () => {
    $('#tv').innerHTML = mode === 'tree' ? `<div class="tree" role="tree" aria-label="Eiertre for ${esc(p.navn)}"><div class="nrow glass" style="cursor:default;transform:none"><span class="av pe">${esc(ini(p.navn))}</span><div class="nm"><b>${esc(p.navn)}</b><span>${agg.size} selskaper totalt</span></div><div class="eff"><b>100 %</b><span>Utgangspunkt</span></div></div><div class="node"><div class="kids" role="group">${tree.map(n => nodeHtml(n, fn)).join('')}</div></div></div>` : listHtml();
    $('[data-x]').style.visibility = mode === 'tree' ? '' : 'hidden'; // beholder plassen, så bryteren ikke endrer størrelse
    thumb($('#pmode'));
  };
  // Trykk i treet: åpne/lukk, og vis selskapet i eierkartet. Raden blir stående der den var på skjermen.
  const toggle = k => {
    const y0 = $(`.nrow[data-key="${k}"]`)?.getBoundingClientRect().top;
    if (open.has(k) && selected === k) open.delete(k); else open.add(k);
    selected = k; const n = find(tree, k); if (n && !kartSmal.matches) tid = n.id;
    render();
    const el = $(`.nrow[data-key="${k}"]`);
    if (el && y0 != null) scrollBy(0, el.getBoundingClientRect().top - y0);
    el?.focus({ preventScroll: true });
  };
  $('#tv').addEventListener('click', e => {
    if (e.target.closest('[data-open]')) return;
    const tr = e.target.closest('tr[data-href]'); if (tr) { location.hash = tr.dataset.href; return; }
    const r = e.target.closest('.nrow[data-key]'); if (r) toggle(r.dataset.key);
  });
  const pb = $('#pbox');
  // Trykk på et selskap i kartet: vis regnestykket for det
  pb.addEventListener('click', e => {
    if (e.target.closest('a')) return;
    const sm = e.target.closest('[data-smaa]');
    if (sm) { smaaSide = kortBla(smaaSide, sm.dataset.smaa); renderMap(); return; }
    if (e.target.closest('[data-kort-lukk]')) { lukkKort(); return; }
    const f = e.target.closest('.fn');
    if (f && f.dataset.n !== 'P' && f.dataset.n !== tid) { const ny = !tid; tid = f.dataset.n; smaaSide = -1; renderMap(ny); kortSynlig(pb, tid, window); }
    else if (!f && tid && kartSmal.matches && e.target.closest('.flow')) lukkKort();
  });
  kartFolg(pb, { paint, restore: () => hlFlow($('.flow', pb), selPis()),
    bredde: () => { tid = kartSmal.matches ? null : stdTid; renderMap(); },
    borte: () => { if (tid && kartSmal.matches) { tid = null; renderMap(); } } });
  $('#tv').addEventListener('keydown', e => { const r = e.target.closest('.nrow[data-key]'); if (r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggle(r.dataset.key); } });
  // Eiertre / Samlet oversikt: knyttet til akkurat denne bryteren, ikke den første .seg på siden
  $('#pmode').addEventListener('click', e => { const b = e.target.closest('[data-m]'); if (!b || b.dataset.m === mode) return; mode = b.dataset.m; $$('#pmode button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', x === b); }); renderList(); });
  $('[data-x]').addEventListener('click', e => { const any = open.size; open.clear(); if (!any) all(tree, n => n.kids.length && open.add(keyOf(n))); e.target.textContent = any ? 'Utvid alle' : 'Lukk alle'; renderList(); });
  render();
  if (src === 'reg') vervSeksjon(id, p);
}

// Lenker med ?til= går til en del av en side: «Eiersøk» til eiersøket på forsiden, og Claude-menyen til delene av
// Claude-siden. Står du allerede på siden, rulles det dit uten å tegne siden på nytt. «start» er toppen av siden.
function rullTil(id, glatt = true) {
  // Uten glatt rulling hoppes det rett dit ('instant'). «auto» ville fulgt scroll-behavior:smooth på html og gli forbi
  // innholdet over.
  const g = () => {
    const behavior = glatt && !RM ? 'smooth' : 'instant';
    if (id === 'start') scrollTo({ top: 0, behavior });
    else $('#' + id)?.scrollIntoView({ behavior, block: 'start' });
  };
  requestAnimationFrame(g);
  if (glatt) return;
  // Innhold over målet laster etter at siden er tegnet (ansatte, rolleendringer, hendelser). Målet holdes på plass
  // mens siden bygger seg opp: hver gang høyden endres, hoppes det dit igjen før neste bilde tegnes, så man ikke ser
  // innholdet over et øyeblikk. Det stopper når man ruller selv, etter fire sekunder, eller når man går videre.
  let ferdig = false;
  const ro = new ResizeObserver(() => { if (!ferdig) g(); });
  const stopp = () => { if (!ferdig) { ferdig = true; ro.disconnect(); } };
  ro.observe(V);
  for (const t of ['wheel', 'touchmove', 'keydown', 'pointerdown']) addEventListener(t, stopp, { once: true, passive: true, signal: pageAC.signal });
  pageAC.signal.addEventListener('abort', stopp);
  setTimeout(stopp, 4000);
}
document.addEventListener('click', e => {
  const a = e.target.closest('a[href*="?til="]');
  if (!a) return;
  lukkNedtrekk();
  const [sti, qs] = a.getAttribute('href').slice(1).split('?');
  const til = new URLSearchParams(qs).get('til');
  if (parseHash().path !== (sti || '/') || (til !== 'start' && !$('#' + til))) return; // annen side: vanlig navigering
  e.preventDefault(); closeMenu(); rullTil(til);
});

// Verv og nærmeste forbindelser fra Enhetsregisteret, nederst på personsiden (proxy/vervdata.js).
// Vises bare når navn og fødselsår gir én person i rollene.
const VERV_VIS = 8;
async function vervSeksjon(id, p) {
  const el = $('#pverv');
  const d = await getJSON(`${REG_API}/verv/${id}`);
  if (!el?.isConnected) return;
  const fn = esc(first(p.navn));
  if (d?.flere_med_samme_navn) {
    el.innerHTML = `<p class="pv-cl">Det finnes flere personer med samme navn og fødselsår i Enhetsregisteret, så vervene til ${fn} vises ikke her.</p>`;
    return;
  }
  if (!d?.verv?.length) return;
  // Flere roller i samme selskap (for eksempel daglig leder og styreleder) står på én linje
  const per = new Map();
  for (const v of d.verv) { const r = { rolle: v.rolle, ny: v.ny }; const x = per.get(v.orgnr); if (x) x.roller.push(r); else per.set(v.orgnr, { ...v, roller: [r] }); }
  const sel = [...per.values()];
  const selskapCelle = v => `<td><span class="pv-r"><span class="av">${esc(ini(v.navn || v.orgnr))}</span><span><b>${esc(nice(v.navn || v.orgnr))}</b><br><span class="muted">${esc([nice(v.kommune || ''), v.status].filter(Boolean).join(' · ') || v.orgnr)}</span></span></span></td>`;
  // Verv som har kommet til etter at Kløver begynte å logge endringer, får datoen under rollen
  const vervRad = v => `<tr data-href="#/selskap/${v.orgnr}">${selskapCelle(v)}<td class="pv-rolle">${v.roller.map(r => `${esc(r.rolle)}${r.ny ? `<small class="pv-ny">Ny ${datoKort(r.ny)}</small>` : ''}`).join('<br>')}</td></tr>`;
  const tidRad = v => `<tr data-href="#/selskap/${v.orgnr}">${selskapCelle(v)}<td class="pv-rolle">${esc(v.rolle)}<small>Til ${datoKort(v.til)}</small></td></tr>`;
  const nettRad = n => `<tr${n.id ? ` data-href="#/person/${n.id}"` : ' class="pv-ingen"'}><td><span class="pv-r"><span class="av pe">${esc(ini(n.navn))}</span><span><b>${esc(n.navn)}</b><br><span class="muted">${n.aar ? `Født ${esc(n.aar)}` : ''}</span></span></span></td><td class="pv-rolle">${n.felles} felles selskap${n.felles > 1 ? 'er' : ''}</td></tr>`;
  const flere = sel.length > VERV_VIS, tid = d.tidligere || [];
  el.innerHTML = `<div class="pv-verv${d.nettverk?.length ? '' : ' en'}">
    <div>
      <div class="block-h"><div><h2 class="h2">Verv</h2><p>${fn} har ${d.antall === 1 ? 'én rolle' : `${d.antall} roller`} i ${(d.selskaper || sel.length) === 1 ? 'ett selskap' : `${d.selskaper || sel.length} selskaper`}, ifølge Enhetsregisteret.</p></div></div>
      <div class="glass card"><table class="mini"><tbody>${sel.slice(0, VERV_VIS).map(vervRad).join('')}</tbody></table></div>
      <div class="pv-under">
        ${flere ? `<button class="btn ghost sm pv-flere" type="button">Vis alle ${sel.length} selskaper</button>` : ''}
        ${tid.length ? `<details class="pv-tid"><summary>Tidligere verv <span class="num">${tid.length}</span></summary>
          <p class="muted">Verv ${fn} har gått ut av siden ${datoKort(d.historikk_fra)}, da Kløver begynte å logge endringer.</p>
          <div class="glass card"><table class="mini"><tbody>${tid.map(tidRad).join('')}</tbody></table></div></details>` : ''}
      </div>
    </div>
    ${d.nettverk?.length ? `<div>
      <div class="block-h"><div><h2 class="h2">Forbindelser</h2><p>Personene ${fn} sitter i flest selskaper sammen med.</p></div></div>
      <div class="glass card"><table class="mini"><tbody>${d.nettverk.map(nettRad).join('')}</tbody></table></div>
    </div>` : ''}
  </div>
  <p class="pv-cl">${CLAUDE_LOGO}<span>Hele nettverket, endringer i verv over tid og kundene til regnskapsførere finner du i <a class="pv-lenke" href="#/claude">Kløver MCP for Claude</a>.</span></p>`;
  el.addEventListener('click', e => {
    if (e.target.closest('.pv-flere')) {
      $('tbody', el).innerHTML = sel.map(vervRad).join('');
      e.target.closest('.pv-flere').remove();
      return;
    }
    const tr = e.target.closest('tr[data-href]');
    if (tr) location.hash = tr.dataset.href;
  });
}
const datoKort = d => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('nb-NO', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

// ---------- Kunngjøringer og endringer (selskapssiden) ----------
// Fra Brønnøysundregistrenes endringslogg (åpent API, fra 2018 for selskapet og fra mars 2022 for rollene) og Kløvers
// egen logg over hvem som kom inn i og gikk ut av roller. Selve kunngjøringstekstene lenker vi til hos Brreg
// (sidene der kan ikke hentes automatisk).
const HN_KAT = ['Roller', 'Adresse og navn', 'Kapital og vedtekter', 'Regnskap', 'Status'];
const hnJaNei = (ja, nei) => v => (v === true || v === 'true' ? ja : v === false || v === 'false' ? nei : null);
const HN_FELT = [
  [/^\/navn$/, 'Adresse og navn', v => `Nytt navn: ${nice(v)}`],
  [/^\/konkurs$/, 'Status', hnJaNei('Konkurs', 'Ikke lenger konkurs')],
  [/^\/underAvvikling$/, 'Status', hnJaNei('Under avvikling', 'Ikke lenger under avvikling')],
  [/^\/underTvangsavviklingEllerTvangsopplosning$/, 'Status', hnJaNei('Under tvangsavvikling eller tvangsoppløsning', 'Ikke lenger under tvangsavvikling')],
  [/^\/registrertIMvaregisteret$/, 'Status', hnJaNei('Registrert i Merverdiavgiftsregisteret', 'Slettet fra Merverdiavgiftsregisteret')],
  [/^\/registrertIForetaksregisteret$/, 'Status', hnJaNei('Registrert i Foretaksregisteret', 'Slettet fra Foretaksregisteret')],
  [/^\/organisasjonsform/, 'Status', v => (v?.beskrivelse ? `Ny organisasjonsform: ${v.beskrivelse}` : null)],
  [/^\/erIKonsern$/, 'Status', hnJaNei('Ble en del av et konsern', 'Er ikke lenger en del av et konsern')],
  [/^\/sisteInnsendteAarsregnskap$/, 'Regnskap', v => `Årsregnskapet for ${v} er sendt inn`],
  [/^\/fravalgRevisjonDato$/, 'Regnskap', () => 'Har valgt bort revisjon'],
  [/^\/vedtektsdato$/, 'Kapital og vedtekter', () => 'Nye vedtekter'],
  [/^\/kapital/, 'Kapital og vedtekter', v => (v?.belop != null ? `Ny aksjekapital: ${nf.format(Math.round(v.belop))} kr` : typeof v === 'number' ? `Ny aksjekapital: ${nf.format(Math.round(v))} kr` : null)],
  [/^\/(vedtektsfestetFormaal|aktivitet)/, 'Kapital og vedtekter', () => 'Nytt formål'],
  [/^\/naeringskode1/, 'Status', v => (v?.beskrivelse ? `Ny bransje: ${v.beskrivelse}` : null)],
];
const hnAdresse = v => [...[].concat(v.adresse || []), [v.postnummer, nice(v.poststed || '')].filter(Boolean).join(' ')].filter(Boolean).join(', ');
function hnTolk(e) {
  if (e.endringstype === 'Ny') return [['Status', 'Registrert i Enhetsregisteret']];
  if (e.endringstype === 'Sletting' || e.endringstype === 'Fjernet') return [['Status', 'Slettet fra Enhetsregisteret']];
  const ut = [], adr = {};
  for (const op of e.endringer || []) {
    if (op.op === 'remove') continue;
    const m = op.path.match(/^\/(forretningsadresse|postadresse)(\/(.*))?$/);
    if (m) {
      const a = adr[m[1]] || (adr[m[1]] = {});
      if (!m[3]) Object.assign(a, op.value || {});
      else { const k = m[3].split('/')[0]; if (k === 'adresse') a.adresse = [...[].concat(a.adresse || []), ...[].concat(op.value)]; else a[k] = op.value; }
      continue;
    }
    const f = HN_FELT.find(([re]) => re.test(op.path));
    const t = f ? f[2](op.value) : null;
    if (t && !ut.some(x => x[1] === t)) ut.push([f[1], t]);
  }
  if (adr.forretningsadresse) ut.push(['Adresse og navn', `Ny forretningsadresse: ${hnAdresse(adr.forretningsadresse)}`]);
  else if (adr.postadresse) ut.push(['Adresse og navn', `Ny postadresse: ${hnAdresse(adr.postadresse)}`]);
  return ut;
}
// Endringsloggen til Enhetsregisteret for ett selskap. Hendelsene og ansattegrafen bruker samme svar, så det hentes én gang.
const ENH_OPP = new Map();
const enhOppdateringer = org => {
  if (!ENH_OPP.has(org)) ENH_OPP.set(org, api(`enhetsregisteret/api/oppdateringer/enheter?dato=2015-01-01T00:00:00.000Z&organisasjonsnummer=${org}&includeChanges=true&size=1000`));
  return ENH_OPP.get(org);
};

// ---------- Ansatte måned for måned (selskapssiden) ----------
// Enhetsregisteret oppdaterer antall ansatte én gang i måneden, fra Aa-registeret i NAV. Endringsloggen har hver endring
// med ny verdi fra 13. september 2025, så grafen starter ved første endring etter det. Eldre historikk finnes ikke i de
// åpne dataene. Måneder uten endring har samme tall som måneden før.
const mndNavn = (k, lang) => new Date(+k.slice(0, 4), +k.slice(5, 7) - 1, 15).toLocaleDateString('nb-NO', { month: lang ? 'long' : 'short', year: 'numeric' });
async function ansatteHistorikk(org, naa) {
  let d = await enhOppdateringer(org);
  // Over 1000 endringer siden 2015: de nyeste mangler i svaret over, så tiden med historikk hentes for seg
  if ((d?.page?.totalElements || 0) > (d?._embedded?.oppdaterteEnheter?.length || 0))
    d = await api(`enhetsregisteret/api/oppdateringer/enheter?dato=2025-09-01T00:00:00.000Z&organisasjonsnummer=${org}&includeChanges=true&size=1000`);
  const per = new Map();
  const hendelser = [...(d?._embedded?.oppdaterteEnheter || [])].sort((a, b) => (a.dato < b.dato ? -1 : 1));
  for (const e of hendelser) for (const op of e.endringer || []) {
    if (op.path !== '/antallAnsatte') continue;
    const v = op.op === 'remove' ? 0 : op.value;
    if (Number.isFinite(v) && e.dato) per.set(e.dato.slice(0, 7), v);
  }
  const mnd = [...per.keys()].sort();
  if (!mnd.length) return null;
  const naaMnd = new Date().toISOString().slice(0, 7), ut = [];
  let [y, m] = mnd[0].split('-').map(Number), v = null;
  for (;;) {
    const k = `${y}-${String(m).padStart(2, '0')}`;
    if (per.has(k)) v = per.get(k);
    ut.push({ mnd: k, v });
    if (k >= naaMnd || ut.length > 240) break;
    if (++m > 12) { m = 1; y++; }
  }
  // Siste punkt er tallet som står i Enhetsregisteret nå
  if (naa != null) ut.at(-1).v = naa;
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
// Grafen i ansattkortet: én linje fra kant til kant. Høyden viser bare utviklingen (laveste til
// høyeste tall), så tallene står i etiketten: hold over med musen, dra eller trykk med fingeren, eller bla med piltastene.
// Returnerer en funksjon som tegner grafen i bredden til boksen.
function ansatteGraf(boks, s) {
  const H = 112, topp = 26, bunn = 14, hoyre = 26, n = s.length;
  const vals = s.map(p => p.v), lo = Math.min(...vals), hi = Math.max(...vals);
  let pts = [], W = 0, valgt = null;
  const vis = i => {
    const [x, y] = pts[i], pkt = $('.ans-pkt', boks), et = $('.ans-et', boks);
    pkt.style.transform = `translate(${x}px,${y}px)`; pkt.style.setProperty('--h', `${Math.max(0, y - 30)}px`);
    et.innerHTML = `<b>${nf.format(s[i].v)}</b> ${mndNavn(s[i].mnd).replace('.', '')}`;
    et.style.transform = `translate(${Math.max(0, Math.min(W - et.offsetWidth - 12, x - et.offsetWidth / 2))}px,-4px)`;
  };
  const velg = i => { valgt = i; boks.classList.add('vis'); vis(i); };
  const skjul = () => { valgt = null; boks.classList.remove('vis'); if (pts.length) vis(n - 1); };
  const fra = e => {
    if (!pts.length) return;
    const x = e.clientX - boks.getBoundingClientRect().left;
    velg(pts.reduce((b, p, i) => (Math.abs(p[0] - x) < Math.abs(pts[b][0] - x) ? i : b), 0));
  };
  boks.addEventListener('pointerdown', fra);
  boks.addEventListener('pointermove', fra);
  boks.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') skjul(); });
  boks.addEventListener('pointercancel', skjul); // siden rulles i stedet
  // Etter et trykk blir etiketten stående til man trykker et annet sted
  document.addEventListener('pointerdown', e => { if (valgt != null && !boks.contains(e.target)) skjul(); }, { signal: pageAC.signal });
  boks.addEventListener('keydown', e => {
    if (e.key === 'Escape') { skjul(); return; }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    velg(Math.max(0, Math.min(n - 1, (valgt ?? n - 1) + (e.key === 'ArrowRight' ? 1 : valgt == null ? 0 : -1))));
  });
  return () => {
    W = boks.clientWidth;
    if (!boks.isConnected || !W) return;
    pts = s.map((p, i) => [i / (n - 1) * (W - hoyre), hi === lo ? topp + (H - topp - bunn) * .35 : topp + (hi - p.v) / (hi - lo) * (H - topp - bunn) * .82]);
    const linje = glattLinje(pts), slutt = pts.at(-1)[0];
    boks.innerHTML = `<div class="ans-fyll" style="height:${H}px;clip-path:path('${linje} L${slutt} ${H} L0 ${H} Z')"></div>
      <svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true"><path class="ans-linje" pathLength="1" d="${linje}"/></svg>
      <i class="ans-pkt"></i><span class="ans-et num" aria-live="polite"></span>`;
    vis(valgt ?? n - 1);
  };
}
// ---------- Konsernkartet ----------
// Konsernstrukturen i Enhetsregisteret: alle norske selskaper i konsernet, med eierandel og nivå. Strukturen starter på
// toppen. Kartet viser selskapet, morselskapet over det og de direkte datterselskapene, som eierkartet på personsidene.
// Trykk på et selskap for å se hva det eier i kortet til høyre. Åpnes i en modal fra knappen ved siden av bryteren.
const konsTall = g => { const v = parseFloat(String(g || '').replace(',', '.')); return isFinite(v) ? v : null; };
const konsPst = g => (konsTall(g) != null ? pcp(konsTall(g)) : String(g || ''));
const konsNavn = n => nice(n.navn);
const konsUnder = (KM, n) => KM.storrelse.get(n.organisasjonsnummer) || 0;
function konsernModell(d, org) {
  if (!d?.organisasjonsnummer) return null;
  const kjede = [];
  let node = null;
  const finn = (n, over) => {
    if (n.organisasjonsnummer === org) { node = n; kjede.push(...over); return true; }
    return (n.children || []).some(c => finn(c, [...over, n]));
  };
  finn(d, []);
  if (!node) return null;
  const alle = [], storrelse = new Map();
  const tell = n => { const t = (n.children || []).reduce((a, c) => a + 1 + tell(c), 0); storrelse.set(n.organisasjonsnummer, t); return t; };
  tell(node);
  const flat = (n, nivaa, forelder) => (n.children || []).forEach(c => { alle.push({ c, nivaa, forelder }); flat(c, nivaa + 1, n); });
  flat(node, 1, node);
  if (!alle.length && !kjede.length) return null;
  // Datterselskapene med flest selskaper under seg først
  const sorter = n => { (n.children || []).sort((a, b) => (storrelse.get(b.organisasjonsnummer) - storrelse.get(a.organisasjonsnummer)) || a.navn.localeCompare(b.navn, 'nb')); (n.children || []).forEach(sorter); };
  sorter(node);
  return { node, kjede, alle, storrelse, antall: alle.length, nivaer: alle.length ? Math.max(...alle.map(x => x.nivaa)) : 0, valgt: node.organisasjonsnummer };
}
// Eierkartet for et selskap: alt det eier aksjer i, fra Aksjonærregisteret, bygget akkurat som eierkartet på
// personsidene (regTree): videre ned der selskapets samlede andel er minst 1 % og selskapet ikke er et ASA. Bare
// nedover, uten selskapene som eier det. Ett oppslag gir hele kjeden (regGet husker resten).
async function eierkartFraAksjonaer(org, navn) {
  if (!(await regMeta())) return null;
  const tree = await regTree(org);
  if (!tree.length) return null;
  const agg = aggregate(tree);
  return { kilde: 'eierkart', tree, agg, navn, aar: REG.meta?.år, antall: agg.size };
}
// Eierkartet i en modal, med de samme kartene og kortene som på personsidene: trykk på et selskap for å se hele veien
// dit og hvordan andelen er regnet ut. Pek på en strek for å se hva den betyr.
function eierkartModal(EK) {
  const { tree, agg, navn } = EK, direkte = tree.length;
  let skjultN = 0, skjultAsa = 0; (function tell(ns) { ns.forEach(n => { skjultN += n.hidden || 0; if (n.why === 'asa') skjultAsa += n.hidden || 0; tell(n.kids); }); })(tree);
  const smaa = smaaPoster(tree, agg);
  // Valgt selskap: først det selskapet eier gjennom flest veier, men ikke en av småpostene
  let tid = [...agg.values()].sort((a, b) => b.paths.length - a.paths.length || b.total - a.total)[0]?.id || null;
  if (smaa.some(n => n.id === tid)) tid = smaa.length < agg.size ? [...agg.values()].filter(a => !smaa.some(n => n.id === a.id)).sort((a, b) => b.total - a.total)[0].id : 'smaa';
  const stdTid = tid; if (kartSmal.matches) tid = null;
  const skjult = skjultN && (() => {
    const asa = skjultAsa && `${nf.format(skjultAsa)} ${skjultAsa === 1 ? 'datterselskap' : 'datterselskaper'} til børsselskaper (ASA)`;
    const lite = skjultN - skjultAsa && `${nf.format(skjultN - skjultAsa)} ${skjultN - skjultAsa === 1 ? 'selskap' : 'selskaper'} under selskaper der ${esc(navn)} eier under 1 %`;
    return `${asa && lite ? `${nf.format(skjultN)} selskaper lenger ned i kjeden er ikke tatt med: ${asa} og ${lite}` : `${asa || lite} er ikke tatt med`}, fordi det er selskapenes egen virksomhet.`;
  })();
  // Første setning vises alltid. Resten (hvordan prosentene er regnet, småpostene og det som ikke er med) bak «Les mer».
  const [tekst, ...resten] = [
    agg.size > direkte
      ? `${esc(navn)} eier noe i ${nf.format(agg.size)} selskaper, ${nf.format(direkte)} direkte og ${nf.format(agg.size - direkte)} gjennom andre selskaper, ifølge Aksjonærregisteret.`
      : `${esc(navn)} eier aksjer i ${nf.format(direkte)} ${direkte === 1 ? 'selskap' : 'selskaper'}, ifølge Aksjonærregisteret.`,
    agg.size > direkte && 'Prosentene er den reelle andelen, ganget gjennom alle ledd og lagt sammen når det finnes flere veier.',
    smaa.length && 'Små aksjeposter under 1 % er samlet i én boks.',
    skjult,
  ].filter(Boolean);
  const d = document.createElement('dialog');
  d.className = 'kmodal';
  d.setAttribute('aria-labelledby', 'kmodal-t');
  d.innerHTML = `<button type="button" class="kmodal-x" data-lukk aria-label="Lukk">${ic('x')}</button><div class="kmodal-inn">
    <div class="kmodal-hd"><span class="ov-k">Eierkart · Aksjonærregisteret${EK.aar ? ` ${EK.aar}` : ''}</span><h2 id="kmodal-t">${esc(navn)}</h2><p>${tekst}${resten.length ? `<span class="kmodal-resten" id="kmodal-resten" hidden> ${resten.join(' ')}</span> <button type="button" class="lnk" data-les-mer aria-expanded="false" aria-controls="kmodal-resten">Les mer</button>` : ''}</p><p class="kmodal-trykk">Trykk på et selskap for å se hele veien dit og hvordan andelen er regnet ut.</p></div>
    <div class="kmodal-kart"></div></div>`;
  const boks = $('.kmodal-kart', d);
  // Som på personsidene: tegn strekene når boksene har fått plass, og fremhev veiene til valgt selskap. Høyden på kortet
  // for et selskap huskes, så kortet for småpostene kan få samme høyde.
  let kortH = 0, side = -1;
  const selPis = () => { const m = $('.ov-m', boks); return m?.dataset.selpi ? m.dataset.selpi.split(',').map(Number) : null; };
  const paint = () => {
    const m = $('.ov-m', boks); if (!m) return;
    if (tid !== 'smaa') kortH = $('.map-card', m)?.offsetHeight || kortH;
    drawFlow($('.flow', m)); hlFlow($('.flow', m), selPis());
    $$('.fn', m).forEach(f => f.classList.toggle('is-sel', f.dataset.n === tid));
  };
  const tegn = ny => { boks.innerHTML = ovMap(tree, agg, navn, tid, { side, hoyde: kartSmal.matches ? 0 : kortH, navn, modal: true, ny }); kortDokk(d); requestAnimationFrame(paint); };
  const lukkKort = () => { const n = tid; tid = null; tegn(); $$('.fn', boks).find(f => f.dataset.n === n)?.focus({ preventScroll: true }); };
  // Lukk med knappen, Esc, et klikk utenfor eller når man går til et selskap
  d.addEventListener('click', e => {
    if (e.target === d || e.target.closest('[data-lukk]') || e.target.closest('a[href^="#/"]')) { d.close(); return; }
    const lm = e.target.closest('[data-les-mer]');
    if (lm) { const r = $('.kmodal-resten', d), apen = r.hidden; r.hidden = !apen; lm.textContent = apen ? 'Vis mindre' : 'Les mer'; lm.setAttribute('aria-expanded', apen); return; }
    const sm = e.target.closest('[data-smaa]');
    if (sm) { side = kortBla(side, sm.dataset.smaa); tegn(); return; }
    if (e.target.closest('[data-kort-lukk]')) { lukkKort(); return; }
    const f = e.target.closest('.fn');
    if (f && f.dataset.n !== 'P' && f.dataset.n !== tid) { const ny = !tid; tid = f.dataset.n; side = -1; tegn(ny); kortSynlig(d, tid, $('.kmodal-inn', d)); }
    else if (!f && tid && kartSmal.matches && e.target.closest('.flow')) lukkKort();
  });
  // Pek (mus): fremhev veiene du peker på, og vis hva streken betyr
  const hover = matchMedia('(hover: hover)').matches;
  const restore = () => hlFlow($('.ov-m .flow', boks), selPis());
  boks.addEventListener('pointermove', e => {
    if (!hover) return;
    const fl = e.target.closest('.flow'), tp = fl && $('.ftip', fl), h = e.target.closest('[data-ftip]');
    if (tp) { if (h) { const R = fl.getBoundingClientRect(); tp.textContent = h.dataset.ftip; tp.hidden = false; tp.style.left = `${e.clientX - R.left}px`; tp.style.top = `${e.clientY - R.top}px`; } else tp.hidden = true; }
    const area = $('.ov-m .flow', boks), el = e.target.closest('[data-pi]');
    if (area && el && area.contains(el)) hlFlow(area, el.dataset.pi.split(',').map(Number)); else restore();
  });
  boks.addEventListener('pointerleave', () => { restore(); $$('.ftip', boks).forEach(x => { x.hidden = true; }); });
  const ac = new AbortController();
  let raf = 0;
  const ro = window.ResizeObserver ? new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(paint); }) : null;
  ro?.observe(boks);
  kartSmal.addEventListener('change', () => { tid = kartSmal.matches ? null : stdTid; tegn(); }, { signal: ac.signal });
  addEventListener('resize', () => requestAnimationFrame(paint), { signal: ac.signal });
  addEventListener('hashchange', () => d.close(), { signal: ac.signal });
  d.addEventListener('close', () => { ac.abort(); ro?.disconnect(); d.remove(); $('[data-kons-apne]')?.focus({ preventScroll: true }); });
  document.body.append(d);
  tegn();
  d.showModal();
}
function konsKart(KM) {
  const n = KM.node, mor = KM.kjede.at(-1), MAKS = 12;
  const barn = n.children || [], vis = barn.slice(0, MAKS), rest = barn.length - vis.length;
  const id = x => x.organisasjonsnummer, nodes = [], links = [];
  const cols = (mor ? 1 : 0) + 1 + (barn.length ? 1 : 0), c0 = mor ? 1 : 0;
  if (mor) nodes.push({ id: id(mor), name: konsNavn(mor), col: 0, pi: new Set([0]), sub: 'Morselskap' });
  nodes.push({ id: id(n), name: konsNavn(n), col: c0, pi: new Set([0]), br: '#EA750D', midt: 1, sub: KM.antall ? `<b class="num">${nf.format(KM.antall)}</b> ${KM.antall === 1 ? 'selskap' : 'selskaper'} i konsernet` : 'Ingen datterselskaper' });
  if (mor) links.push({ key: 'm', f: id(mor), t: id(n), w: 25, c: '#6b6f76', lb: konsTall(n.grunnlag) === 100 ? '' : konsPst(n.grunnlag), pi: [0], tip: `${konsNavn(mor)} eier ${konsPst(n.grunnlag)} av ${konsNavn(n)}` });
  vis.forEach((b, i) => {
    const c = PATH_C[i % (PATH_C.length - 1)], u = konsUnder(KM, b);
    nodes.push({ id: id(b), name: konsNavn(b), col: c0 + 1, pi: new Set([i + 1]), br: c, sub: u ? `<b class="num">${nf.format(u)}</b> under` : 'Ingen under' });
    links.push({ key: `l${i}`, f: id(n), t: id(b), w: 25, c, lb: konsTall(b.grunnlag) === 100 ? '' : konsPst(b.grunnlag), pi: [i + 1], tip: `${konsNavn(n)} eier ${konsPst(b.grunnlag)} av ${konsNavn(b)}` });
  });
  if (rest > 0) nodes.push({ id: 'mer', name: `${nf.format(rest)} til`, col: c0 + 1, pi: new Set(), pe: 1, blek: 1, sub: 'Se dem i kortet' });
  let html = flowBox({ cols, nodes, links, labs: ['', ...(mor ? ['Selskapet'] : []), 'Eier direkte'] }, 'map lv');
  // Kortet: det valgte selskapet og hva det eier
  const finn = o => (o === id(n) ? n : mor && o === id(mor) ? mor : KM.alle.find(a => id(a.c) === o)?.c);
  const v = finn(KM.valgt) || n, vb = v.children || [], erRot = v === n, erMor = v === mor;
  if (KM.valgt) html = html.replace(`class="fn" data-n="${esc(id(v))}"`, `class="fn is-sel" aria-pressed="true" data-n="${esc(id(v))}"`);
  const forelder = KM.alle.find(a => a.c === v)?.forelder || n;
  const [kortRader, kortFot] = kortListe(vb.map(c => kortRad(`#/selskap/${esc(id(c))}`, konsNavn(c), `${esc(konsPst(c.grunnlag))}${konsUnder(KM, c) ? ` · ${nf.format(konsUnder(KM, c))} under` : ''}`)), KM.side ?? -1, 8, 'kside');
  const antUnder = erMor ? KM.antall + 1 : konsUnder(KM, v);
  const kort = !KM.valgt ? '' : `<aside class="${kortKl(KM.ny)}" aria-live="polite">${kortTopp()}${kortLukk(true)}<span class="ov-k">${erRot ? 'Selskapet' : erMor ? 'Morselskapet' : 'Valgt selskap'}</span><h4>${esc(konsNavn(v))}</h4>
    <div class="map-tot"><div><b class="num">${nf.format(antUnder)}</b><span>${antUnder === 1 ? 'selskap' : 'selskaper'} under, i alle ledd</span></div></div>
    ${erMor ? `<div class="map-paths fakta">${kortOrg(id(v))}</div>` : `<div class="map-paths">${!erRot ? `<div class="mp" style="--c:${PATH_C[0]}"><span class="dot"></span><div><span>Eies ${esc(konsPst(v.grunnlag))} av ${esc(konsNavn(forelder))}</span></div></div>` : ''}
      ${kortOrg(id(v))}${kortRader}</div>${kortFot}`}
    <a class="btn ghost sm" href="#/selskap/${esc(id(v))}">Åpne selskapet ${ic('arrow')}</a></aside>`;
  return `<div class="map-grid lv">${html}${kort}</div>
    <p class="ov-n">Strekene uten tall er heleide selskaper (100 %).${rest > 0 ? ` Kartet viser de ${MAKS} datterselskapene med flest selskaper under seg.` : ''} Bare norske selskaper er med.</p>`;
}
function konsernModal(KM) {
  const n = KM.node, mor = KM.kjede.at(-1), topp = KM.kjede[0];
  const tekst = KM.antall
    ? `${nf.format(KM.antall)} ${KM.antall === 1 ? 'norsk selskap' : 'norske selskaper'}${KM.nivaer > 1 ? ` i ${KM.nivaer} nivåer` : ''} under ${esc(konsNavn(n))}.${mor ? ` ${esc(konsNavn(n))} eies selv ${esc(konsPst(n.grunnlag))} av ${esc(konsNavn(mor))}.` : ''}`
    : `${esc(konsNavn(n))} eies ${esc(konsPst(n.grunnlag))} av ${esc(konsNavn(mor))}${topp !== mor ? `, i konsernet til ${esc(konsNavn(topp))}` : ''}.`;
  const d = document.createElement('dialog');
  d.className = 'kmodal';
  d.setAttribute('aria-labelledby', 'kmodal-t');
  d.innerHTML = `<button type="button" class="kmodal-x" data-lukk aria-label="Lukk">${ic('x')}</button><div class="kmodal-inn">
    <div class="kmodal-hd"><span class="ov-k">Konsernkart · Enhetsregisteret</span><h2 id="kmodal-t">${esc(konsNavn(n))}</h2><p>${tekst} Trykk på et selskap for å se hva det eier.</p></div>
    <div class="kmodal-kart"></div></div>`;
  const boks = $('.kmodal-kart', d), rull = $('.kmodal-inn', d);
  const tegn = () => { boks.innerHTML = konsKart(KM); kortDokk(d); requestAnimationFrame(() => drawFlow($('.flow', d))); };
  const velg = o => { KM.ny = !KM.valgt; KM.valgt = o; KM.side = -1; tegn(); KM.ny = false; };
  // Lukk med knappen, Esc, et klikk utenfor eller når man går til et annet selskap
  d.addEventListener('click', e => {
    if (e.target === d || e.target.closest('[data-lukk]') || e.target.closest('a[href^="#/"]')) { d.close(); return; }
    const ks = e.target.closest('[data-kside]');
    if (ks) { KM.side = kortBla(KM.side ?? 0, ks.dataset.kside); tegn(); return; }
    if (e.target.closest('[data-kort-lukk]')) { velg(null); return; }
    const fn = e.target.closest('.fn[data-n]'), smal = kartSmal.matches;
    // «N til – se dem i kortet» åpner kortet for selskapet selv på mobil, der kortet ikke står fremme fra før
    if (fn && (fn.dataset.n !== 'mer' || smal)) { velg(fn.dataset.n === 'mer' ? n.organisasjonsnummer : fn.dataset.n); kortSynlig(d, fn.dataset.n, rull); }
    else if (!fn && smal && KM.valgt && e.target.closest('.flow')) velg(null);
  });
  const ac = new AbortController();
  addEventListener('resize', () => drawFlow($('.flow', d)), { signal: ac.signal });
  kartSmal.addEventListener('change', () => velg(kartSmal.matches ? null : n.organisasjonsnummer), { signal: ac.signal });
  addEventListener('hashchange', () => d.close(), { signal: ac.signal });
  d.addEventListener('close', () => { ac.abort(); d.remove(); $('[data-kons-apne]')?.focus({ preventScroll: true }); });
  document.body.append(d);
  KM.valgt = kartSmal.matches ? null : n.organisasjonsnummer;
  KM.side = -1;
  tegn();
  d.showModal();
}

async function ansatteSeksjon(org, ent, konsern) {
  const naa = ent?.harRegistrertAntallAnsatte && ent.antallAnsatte >= 0 ? ent.antallAnsatte : null;
  if (naa == null) return;
  const s = await ansatteHistorikk(org, naa).catch(() => null);
  const el = $('#ansatte');
  if (!el?.isConnected || !s || s.length < 3) return;
  const diff = naa - s[0].v;
  el.className = 'ans-kort';
  el.innerHTML = `<div class="ans-tall"><span class="ans-k">Ansatte</span><div class="ans-r"><b class="num">${nf.format(naa)}</b><span class="delta${diff ? diff > 0 ? ' opp' : ' ned' : ''}">${diff ? `${trend(diff > 0)}${nf.format(Math.abs(diff))}` : 'Uendret'}</span><span>siden ${mndNavn(s[0].mnd, true)}</span></div></div>
    <p class="ans-kilde">Enhetsregisteret, oppdatert hver måned.${konsern ? ' Gjelder selskapet, ikke konsernet.' : ''}</p>
    <div class="ans-graf" id="ans-graf" tabindex="0" role="group" aria-label="Antall ansatte hver måned fra ${mndNavn(s[0].mnd, true)} til ${mndNavn(s.at(-1).mnd, true)}. Trykk på en måned, eller bruk piltastene."></div>`;
  const g = $('#ans-graf'), tegn = ansatteGraf(g, s);
  tegn();
  let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(tegn, 150); }, { signal: pageAC.signal });
  // Linjen tegnes første gang kortet er på skjermen
  const io = new IntersectionObserver(([x]) => { if (x.isIntersecting) { el.classList.add('inn'); io.disconnect(); } }, { threshold: .3 });
  io.observe(el);
  // Selskap uten regnskap har ingen nøkkeltall, så overskriften blir «Ansatte»
  const h = $('#ov-h'); if (h && !h.textContent) h.textContent = 'Ansatte';
}

const HN = new Map();
function hentHendelser(org) {
  if (!HN.has(org)) HN.set(org, (async () => {
    const [enh, rol, egne] = await Promise.all([
      enhOppdateringer(org),
      api(`enhetsregisteret/api/oppdateringer/roller?afterTime=2015-01-01T00:00:00.000Z&organisasjonsnummer=${org}&size=1000`),
      getJSON(`${REG_API}/endringer/${org}`),
    ]);
    const fra = egne?.historikk_fra || null, ut = [], sett = new Set();
    const legg = (dato, kat, tekst, lenke) => { const k = `${dato}|${tekst}`; if (dato && !sett.has(k)) { sett.add(k); ut.push({ dato, kat, tekst, lenke }); } };
    for (const e of enh?._embedded?.oppdaterteEnheter || []) for (const [kat, t] of hnTolk(e)) legg(e.dato?.slice(0, 10), kat, t);
    // Hvem som kom inn og gikk ut, fra Kløvers logg. Før loggen startet: bare at rollene ble endret
    for (const r of Array.isArray(rol) ? rol : []) { const d = r.time?.slice(0, 10); if (!fra || d < fra) legg(d, 'Roller', 'Endring i roller'); }
    for (const x of egne?.endringer || []) {
      const navn = x.orgnr ? nice(x.navn || x.orgnr) : x.navn;
      legg(x.dato, 'Roller', `${endringTekst(x)}: ${navn}`, x.id ? `#/person/${x.id}` : x.orgnr ? `#/selskap/${x.orgnr}` : null);
    }
    return ut.sort((a, b) => (a.dato < b.dato ? 1 : a.dato > b.dato ? -1 : 0));
  })().catch(() => null));
  return HN.get(org);
}
const hnKatKlasse = k => 'k' + (HN_KAT.indexOf(k) + 1);
const hnUrl = org => `https://w2.brreg.no/kunngjoring/hent_nr.jsp?orgnr=${org}`;
const hnBrreg = org => `<a class="pv-lenke" href="${hnUrl(org)}" target="_blank" rel="noopener">Se de offisielle kunngjøringene hos Brønnøysundregistrene</a>`;
// Tidslinjen: filter på type, år som mellomoverskrifter, og «Vis flere»
function hnTidslinje(el, liste, org, start = 12) {
  let kat = 'Alle', vis = start;
  const tegn = () => {
    const l = kat === 'Alle' ? liste : liste.filter(x => x.kat === kat);
    let aar = '';
    const rader = l.slice(0, vis).map(x => {
      const y = x.dato.slice(0, 4), ny = y !== aar; aar = y;
      return `${ny ? `<div class="hn-aar">${y}</div>` : ''}<a href="${hnUrl(org)}" target="_blank" rel="noopener" class="hn-rad" title="Åpne kunngjøringene hos Brønnøysundregistrene"><span class="hn-dato">${datoKort(x.dato).replace(/ \d{4}$/, '')}</span><span class="hn-prikk ${hnKatKlasse(x.kat)}" aria-hidden="true"></span><span class="hn-t"><b>${esc(x.tekst)}</b><span>${esc(x.kat)}</span></span><span class="hn-pil" aria-hidden="true">${ic('ext')}</span></a>`;
    }).join('');
    const antall = k => (k === 'Alle' ? liste.length : liste.filter(x => x.kat === k).length);
    el.innerHTML = `<div class="hn-chips" role="tablist" aria-label="Type endring">${['Alle', ...HN_KAT].filter(k => antall(k)).map(k => `<button type="button" class="chip${k === kat ? ' on' : ''}" role="tab" aria-selected="${k === kat}" data-hk="${k}">${k}<span class="num">${antall(k)}</span></button>`).join('')}</div>
      <div class="hn-liste glass">${rader || '<p class="muted" style="padding:16px 0">Ingen endringer av denne typen.</p>'}</div>
      ${l.length > vis ? `<button class="btn ghost sm hn-mer" type="button">Vis flere (${l.length - vis} til)</button>` : ''}`;
  };
  el.addEventListener('click', e => {
    const k = e.target.closest('[data-hk]');
    if (k) { kat = k.dataset.hk; vis = start; tegn(); }
    if (e.target.closest('.hn-mer')) { vis += 30; tegn(); }
  });
  tegn();
}
async function hendelserSeksjon(org) {
  const liste = await hentHendelser(org);
  const sek = $('#hendelser');
  if (!sek?.isConnected) return;
  if (!liste) { sek.querySelector('p').textContent = 'Klarte ikke å hente endringene akkurat nå.'; return; }
  sek.innerHTML = `<div class="block-h"><div><h2 class="h2">Kunngjøringer og endringer</h2><p>Det som er endret i Enhetsregisteret siden 2018, og når rollene ble endret. Trykk på en rad for å se kunngjøringene hos Brønnøysundregistrene.</p></div><span class="muted" style="font-size:10.56px">Kilde: Brønnøysundregistrene</span></div><div id="hn-tl"></div>`;
  if (liste.length) hnTidslinje($('#hn-tl'), liste, org); else $('#hn-tl').innerHTML = `<p class="muted">Ingen endringer registrert siden 2018. ${hnBrreg(org)}.</p>`;
}

// Endringer i ledelse, styre, regnskapsfører og revisor, under rollene på selskapssiden (proxy/vervdata.js).
// Vises bare når Kløver har logget noe for selskapet.
const NOYTRUM = new Set(['Styremedlem', 'Varamedlem']);
function endringTekst(x) {
  const r = x.rolle.toLowerCase();
  if (x.endring === 'inn') return `${NOYTRUM.has(x.rolle) ? 'Nytt' : 'Ny'} ${r}`;
  return x.orgnr ? `Ikke lenger ${r}` : `Gikk ut som ${r}`;
}
async function endringerSeksjon(org) {
  const el = $('#rendr');
  const d = await getJSON(`${REG_API}/endringer/${org}`);
  if (!el?.isConnected || !d?.endringer?.length) return;
  const rad = x => {
    const lenke = x.id ? `#/person/${x.id}` : x.orgnr ? `#/selskap/${x.orgnr}` : '';
    const navn = x.orgnr ? nice(x.navn || x.orgnr) : x.navn;
    return `<tr${lenke ? ` data-href="${lenke}"` : ' class="pv-ingen"'}><td><span class="pv-r"><span class="av ${x.orgnr ? '' : 'pe'}">${esc(ini(navn))}</span><span><b>${esc(navn)}</b><br><span class="muted">${esc(endringTekst(x))}${x.aar ? ` · født ${esc(x.aar)}` : ''}</span></span></span></td><td class="pv-rolle">${datoKort(x.dato)}</td></tr>`;
  };
  el.innerHTML = `<div class="re-blokk">
    <div class="block-h"><div><h3 class="re-h">Endringer</h3><p>Hvem som har kommet inn i og gått ut av ledelsen, styret og rollene som regnskapsfører og revisor siden ${datoKort(d.historikk_fra)}.</p></div><span class="muted" style="font-size:10.56px">Kilde: Enhetsregisteret</span></div>
    <div class="glass card"><table class="mini"><tbody>${d.endringer.map(rad).join('')}</tbody></table></div>
  </div>`;
  el.addEventListener('click', e => { const tr = e.target.closest('tr[data-href]'); if (tr) location.hash = tr.dataset.href; });
}

// ---------- Kløver MCP for Claude ----------
// Salgssiden for MCP-en (mcp/). Kjøpsknappene går til kassen gjennom Kløver Dashboard (/api/kjop, mcp/src/dashboard.js):
// først innlogging med e-post, så betalingen. Første gang er de første PROEVE_DAGER dagene gratis.
// pakke: tom for Basis, ellers 'pro'. Kassen (/api/kjop) må kjenne pakken før Pro-knappen går live.
const kjopUrl = (valg = aboValg, pakke = '') => `https://dashboard.kloverdata.no/api/kjop?valg=${valg === 'aar' ? 'aar' : 'maaned'}${pakke ? `&pakke=${pakke}` : ''}`;
const PROEVE_DAGER = 7;
// Abonnementet: månedlig eller årlig. Prisene må stemme med prisene i betalingsløsningen (oppslagsnøklene klover_maaned
// og klover_aar). Prisene er uten mva., og 25 % mva. legges på i kassen (medMva). AAR_KLAR: årsvalget vises bare når årsprisen finnes.
const AAR_KLAR = true;
const ABO = {
  maaned: { tall: '159', kr: '159 kr', medMva: '198,75 kr', per: 'i måneden eks. mva.', enhet: 'kr / mnd', sub: 'Eks. mva.', binding: 'Ingen binding. Si opp når du vil' },
  aar: { tall: '1 499', kr: '1 499 kr', medMva: '1 873,75 kr', per: 'i året eks. mva.', enhet: 'kr / år', sub: 'Eks. mva.', binding: 'Betales for ett år om gangen. Si opp når du vil' },
};
// 12 × 159 kr = 1 908 kr, så årsprisen er 21 % lavere. Vi skriver 20 %, som kunden i alle fall sparer.
const ABO_SPAR = 20;
let aboValg = 'maaned';
// Pakkene Basis, Pro og Max (se priserPage). Basis er abonnementet over. Pro selges fra 2026-12-08; Max finnes ikke i
// betalingsløsningen ennå.
// PRO_KLAR: Pro har «Prøv gratis» (true) eller «Kommer snart» med e-post til ventelisten (false).
// NB: Sett den til true først når kassen i Kløver Dashboard kjenner pakke=pro, ellers starter kunden Basis.
const PRO_KLAR = true;
// Årsprisene er rundt 21 % lavere enn 12 måneder, så «Spar 20 %» stemmer for alle pakkene
const PAKKE_PRIS = { maaned: { pro: '349', max: '990' }, aar: { pro: '3 290', max: '9 490' } };
const pkTekst = felt => `<span data-pk-t="${felt}">${PAKKE_PRIS[aboValg][felt]}</span>`;
// Det som er lovet i en pakke, men ikke er klart, merkes «Kommer».
// Et punkt er enten en tekst (med i dag) eller KOMMER(tekst). pkPunkt tegner punktet i listene, pkCelle i sammenligningen.
const KOMMER = t => ({ t, kommer: true });
const KOMMER_MERKE = '<span class="pk-kommer">Kommer</span>';
const pkPunkt = x => (typeof x === 'string'
  ? `<li>${ic('check')}<span>${x}</span></li>`
  : x.apne ? `<li class="pk-fold${x.med ? ' pk-ramme' : ''}"><details><summary>${ic('check')}<span>${x.t}</span>${ic('down')}</summary><div class="pk-fold-in">${x.apne}</div></details>${x.med ? `<ul class="pk-med">${x.med.map(t => `<li>${ic('check')}<span>${t}</span></li>`).join('')}</ul>` : ''}${x.under ? x.under() : ''}</li>`
  : `<li class="pk-snart">${ic('clock')}<span>${x.t} ${KOMMER_MERKE}</span></li>`);
const PK_IK_PRO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z"/><path d="M8.5 12l2.5 2.5 4.5-5"/></svg>';
// Max: tre lag, alt i Pro og mer til
const PK_IK_MAX = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 3 7.5 12 12l9-4.5L12 3z"/><path d="m3 12 9 4.5 9-4.5"/><path d="m3 16.5 9 4.5 9-4.5"/></svg>';
// Bryteren «Månedlig / Årlig». Alle brytere og priser på siden følger samme valg.
const aboBryter = () => (!AAR_KLAR ? '' : `<div class="seg abo-seg" data-thumb role="group" aria-label="Betaling">${[['maaned', 'Månedlig'], ['aar', `Årlig <span class="abo-spar">Spar ${ABO_SPAR} %</span>`]].map(([k, t]) => `<button type="button" data-abo="${k}" class="${aboValg === k ? 'on' : ''}" aria-pressed="${aboValg === k}">${t}</button>`).join('')}</div>`);
const aboTekst = felt => `<span data-abo-t="${felt}">${ABO[aboValg][felt]}</span>`;
function settAbo(valg) {
  aboValg = valg;
  $$('[data-abo]').forEach(b => { b.classList.toggle('on', b.dataset.abo === valg); b.setAttribute('aria-pressed', b.dataset.abo === valg); });
  $$('[data-abo-t]').forEach(el => { el.textContent = ABO[valg][el.dataset.aboT]; });
  $$('[data-pk-t]').forEach(el => { el.textContent = PAKKE_PRIS[valg][el.dataset.pkT]; });
  $$('.abo-seg[data-thumb]').forEach(thumb);
  $$('a[data-kjop]').forEach(a => { a.href = kjopUrl(valg, a.dataset.pakke); });
  maxOppdater(false);
}
document.addEventListener('click', e => { const b = e.target.closest('[data-abo]'); if (b) { e.preventDefault(); settAbo(b.dataset.abo); } });
const CLAUDE_MCP = 'https://klover-mcp.klover.workers.dev/mcp';
// Kontosiden i Kløver Dashboard, der abonnementet sies opp og kvitteringene ligger
const CLAUDE_KONTO = 'https://dashboard.kloverdata.no/#/konto';
// Claude-merket: en stjerne i Claudes farge
const CLAUDE_LOGO = `<svg class="cl-logo" viewBox="0 0 24 24" aria-hidden="true">${Array.from({ length: 12 }, (_, i) =>
  `<rect x="11.1" y="${i % 2 ? 3.4 : 1.6}" width="1.8" height="${i % 2 ? 8 : 9.6}" rx=".9" transform="rotate(${i * 30 + (i % 3) * 3} 12 12)"/>`).join('')}</svg>`;
// Spørsmålet nederst i hvert kort står på én linje, så hold det kort
const CL_EVNER = [
  ['search', 'Selskap og roller', 'Grunndata, kontaktinfo, daglig leder, styre, revisor, signatur, prokura og konsern.', 'Hvem er i styret i Norwegian?'],
  ['chart', 'Regnskap og årsregnskap', 'Tre år med tall og nøkkeltall, og selve årsregnskapet med noter, ofte 15 år tilbake.', 'Hva ga Fiken i utbytte?'],
  ['tree', 'Eiere og endelige eiere', 'Aksjonærer, alt en person eier og den reelle andelen gjennom holdingselskaper.', 'Hvem står bak Strawberry?'],
  ['check', 'Kundekontroll og sanksjoner', 'Grunnlag for KYC og AML, med sjekk mot sanksjonslistene til EU, Storbritannia og USA. EU-listen har også FNs sanksjoner.', 'Lag kundekontroll av Fiken AS.'],
  ['users', 'Stat og kommune', 'Hvor mye staten og kommunene eier, direkte og gjennom andre selskaper.', 'Hva eier staten i Telenor?'],
  ['grid', 'Topplister og segmentering', 'Ranger selskaper etter regnskapstall, og finn alle virksomheter etter bransje, område, størrelse og om de har telefon eller e-post.', 'Finn restauranter i Bergen.'],
  ['spark', 'Anbud og offentlig støtte', 'Kontrakter et selskap har vunnet, og støtte det har fått fra det offentlige.', 'Hvilke anbud vant DNV i år?'],
  ['clock', 'Nyetableringer og konkurser', 'Nye selskaper, konkurser og avviklinger i en periode, per kommune eller bransje.', 'Hvem gikk konkurs i går?'],
  ['user', 'Verv og nettverk', 'Alle verv en person har, og hvem hen sitter i flest styrer sammen med.', 'Hvilke verv har Stordalen?'],
  ['copy', 'Regnskapsførere og revisorer', 'Kundene til et regnskapsselskap eller en revisor, og hvem som har flest kunder i en kommune eller bransje.', 'Hvem har flest kunder i Bodø?'],
  ['right', 'Endringer i roller', 'Hvem som har kommet inn i og gått ut av ledelse, styre, regnskapsfører og revisor.', 'Hvem fikk ny daglig leder?'],
  ['filter', 'Overvåking', 'Følg en liste med selskaper og se hva som har endret seg: adresse, konkurs, årsregnskap, roller og mer.', 'Hva er nytt i selskapene?'],
];
const CL_FAQ = [
  ['Kan jeg lage egne dashboards med tallene?', 'Ja. Be Claude lage et dashboard, en graf, en tabell eller en rapport med tallene fra Kløver, så lager Claude det som en artefakt du kan bruke videre. Hvordan du kan lagre og dele artefakter, avhenger av Claude-planen din.'],
  ['Hva er en kobling i Claude?', 'En kobling (connector) gir Claude tilgang til et verktøy. Med Kløver-koblingen slår Claude opp i de offentlige registrene mens dere snakker, og oppgir kilden for hvert tall.'],
  ['Hvilke Claude-planer virker det med?', 'Alle. På gratisplanen kan du ha én egen kobling, og Pro og Max tillater flere. I Team og Enterprise kan bare en eier i organisasjonen legge til egne koblinger, så be eieren legge til Kløver for dere.'],
  ['Hvordan sier jeg opp?', `Logg inn i <a class="lnk" href="https://dashboard.kloverdata.no/#/konto" target="_blank" rel="noopener">Kløver Dashboard</a> med e-posten du kjøpte med, åpne «Konto og abonnement» og trykk «Si opp». Du kan si opp når du vil, og har tilgang ut perioden du har betalt for, enten du betaler månedlig eller årlig.`],
  ['Kan jeg prøve gratis?', `Ja. Første gang kan du prøve gratis i ${PROEVE_DAGER} dager. Du legger inn kort når du starter, men ingenting trekkes før prøveperioden er over. Sier du opp i prøveperioden, betaler du ingenting.`],
  ['Hvor finner jeg kvitteringene?', 'I Kløver Dashboard, under «Konto og abonnement». Der kan du også bytte kort og plan. Vi sender ikke e-post hver gang abonnementet fornyes.'],
  ['Hvor kommer dataene fra?', 'Enhetsregisteret, Regnskapsregisteret og Støtteregisteret (Brønnøysundregistrene), Aksjonærregisteret (Skatteetaten), SSB, Doffin, TED og de offisielle sanksjonslistene. Claude får bare tall som står i registrene.'],
  ['Kan jeg følge med på selskaper?', 'Ja. Be Claude legge selskapene i overvåkingslisten din, og spør for eksempel hver mandag hva som har endret seg. Du får endringer i adresse, navn, ansatte, konkurs, avvikling og årsregnskap, hvem som har kommet inn i og gått ut av ledelse og styre, og ny offentlig støtte. Listen lagres på kontoen din, og er den samme i Kløver Dashboard.'],
  ['Er dette en fullstendig kundekontroll?', 'Nei. Det er et datagrunnlag fra offentlige registre. Endelige eiere er beregnet fra Aksjonærregisteret og er ikke det samme som Registeret over reelle rettighetshavere, og et navnetreff på en sanksjonsliste er ikke en bekreftet identitet.'],
  ['Virker det med ChatGPT?', 'Ikke ennå. Foreløpig er Kløver laget for Claude.'],
];
// Eksemplene i samtalen veksler hvert 7. sekund, som kortene i heroen. Alle tallene er hentet med MCP-en:
// anbud og regnskap (DNV), aarsregnskap_pdf (Fiken), offentlig_eierskap (Telenor) og kundekontroll (Norwegian).
const CL_EKS = [
  { q: 'Hvilke offentlige kontrakter har DNV vunnet i år, og hvor stor er omsetningen?', v: 'anbud, regnskap',
    a: `<p>DNV AS har vunnet <b>tre kontrakter</b> i 2026:</p><ul>
      <li><b>Forsvarsmateriell</b>: prosjektledelse, 40,2 mill. kr (én av 15 leverandører)</li>
      <li><b>Avinor</b>: system for hendelsesrapportering, 20 mill. kr (én av 5)</li>
      <li><b>Digitaliseringsdirektoratet</b>: seniorressurs for KI Norge, 4,5 mill. kr</li></ul>
      <p>Omsetningen var <b>13,3 mrd. kr</b> i 2025.</p>`,
    k: 'Kilder: TED og Regnskapsregisteret. Beløpene er samlet kontraktsverdi i kunngjøringene.' },
  { q: 'Hvor mye utbytte avsatte Fiken for 2024 ifølge årsregnskapet?', v: 'aarsregnskap_pdf',
    a: `<p>Fiken AS avsatte <b>172,5 mill. kr</b> i ordinært utbytte for 2024.</p><ul>
      <li>Det står under disponering av årsresultatet i årsregnskapet.</li>
      <li>Årsresultatet var <b>172,2 mill. kr</b>, så nesten hele overskuddet ble delt ut.</li></ul>`,
    k: 'Kilde: Årsregnskapet for 2024, Regnskapsregisteret.' },
  { q: 'Hvor mye eier staten i Telenor, direkte og indirekte?', v: 'offentlig_eierskap',
    a: `<p>Staten eier <b>58,89 %</b> av Telenor ASA:</p><ul>
      <li><b>53,97 %</b> direkte gjennom Nærings- og fiskeridepartementet</li>
      <li><b>4,92 %</b> gjennom Folketrygdfondet</li></ul>`,
    k: 'Kilder: Aksjonærregisteret per 31.12.2025 og Enhetsregisteret.' },
  { q: 'Gjør en kundekontroll av Norwegian Air Shuttle.', v: 'kundekontroll',
    a: `<p>Grunnlag for kundekontroll av Norwegian Air Shuttle ASA:</p><ul>
      <li>Aktiv siden 1993, med revidert regnskap for 2025 (PwC)</li>
      <li>Ingen endelige eiere over 25 %. Størst er Geveran Trading Company Ltd med <b>13,27 %</b></li>
      <li><b>Ingen treff</b> på sanksjonslistene til EU, Storbritannia og USA (15 navn sjekket)</li></ul>`,
    k: 'Kilder: Enhetsregisteret, Regnskapsregisteret, Aksjonærregisteret og sanksjonslistene.' },
];
const clChat = (eks = CL_EKS, faner) => `<div class="pn pn-lys cl-ramme" role="region" aria-roledescription="karusell" aria-label="Eksempler på spørsmål til Claude med Kløver">
  <div class="cl-chat">${eks.map((e, i) => `<div class="cl-eks${i ? '' : ' on'}"${i ? ' aria-hidden="true"' : ''}>
    <div class="cl-q">${e.q}</div>
    <div class="cl-a"><div class="cl-av">${CLAUDE_LOGO}</div><div>
      <div class="cl-tool">${ic('check')}Brukte Kløver: ${e.v}</div>
      ${e.a}
      <p class="cl-src">${e.k}</p>
    </div></div></div>`).join('')}</div>${faner ? `<div class="seg seg-d ag-seg" role="group" aria-label="Velg eksempel">${faner.map((t, i) => `<button type="button" class="${i ? '' : 'on'}" aria-pressed="${!i}">${t}</button>`).join('')}</div>` : ''}</div>`;
// ---------- Rav-meshen som flyter ----------
// De samme sju fargeflekkene som --mesh-f i CSS (speil = --mesh-f2), men hver flekk går sin egen vei, og flaten bøyes
// sakte, så fargene renner inn i hverandre. Én WebGL-tegner lager bildene til alle flatene på siden, og hver flate får
// dem på et lite lerret som strekkes opp: meshen er uskarp fra før, så det koster lite. Bare flater på skjermen tegnes.
// Uten WebGL, og for dem som har slått av bevegelse, blir meshen i CSS stående.
// Flatene er de store bakgrunnene. De små kortene, boksene og ikonene har den faste meshen fra CSS.
// skygge: [høyde fra 0 til 1, styrke]. Mørkere der det står hvit tekst, så den kan leses uansett hvor det lyse er.
const MESH_DIM = [[0, .54], [1, .62]];
const MESH_FLATER = Object.entries({
  '.ag-demo .cl-ramme': { speil: 1, demp: .9, skygge: [[.6, 0], [1, .46]] },
  '.sit-stor': { demp: .7, skygge: [[0, .36], [.38, .3], [.6, .08], [.9, .34]] },
  '.arkiv-scene': { speil: 1 },
  '.tl-stor': { speil: 1, skygge: [[0, .3], [1, .4]] },
  '.es3-p': { skygge: MESH_DIM },
  '.rk-p': { skygge: MESH_DIM },
  '.ukd-p': { skygge: MESH_DIM },
  '.hsp': { speil: 1, skygge: MESH_DIM },
  '.dm': { speil: 1 },
  '.pd-stor': { skygge: [[0, .48], [.3, .46], [.6, 0]] },
  '.pd-ramme': {},
  '.rk-scene': { speil: 1 },
  '.rk-ak-s': { speil: 1, skygge: [[0, .42], [1, .36]] },
  '.pk.pn-mork': { speil: 1, skygge: [[0, .4], [1, .3]] },
});
// MESH_FART er farten: 1 er den rolige fra starten, høyere tall går raskere.
const MESH_FART = 1.9;
const MESH_FS = `precision highp float;
varying vec2 u; uniform float t; uniform float speil; uniform vec2 m1, m2, m3; uniform float kraft, forhold, rad;
void flekk(inout vec3 f, vec2 p, vec2 c, vec2 r, float slutt, vec3 farge) {
  float a = 1. - clamp(length((p - c) / r) / slutt, 0., 1.);
  f = mix(f, farge, mix(a, a * a * (3. - 2. * a), .6));
}
float naer(vec2 p, vec2 m, float r) { vec2 d = (p - m) * vec2(forhold, 1.) / r; return exp(-dot(d, d)); }
void main() {
  vec2 v = vec2(mix(u.x, 1. - u.x, speil), u.y);
  vec2 p = (v + .22) / 1.44 - kraft * ((m1 - m3) * .8 * naer(v, m2, rad * 1.8) + (m1 - .5) * .1);
  vec2 q = p;
  for (float i = 1.; i < 4.; i++) {
    p += .05 / i * vec2(sin(p.y * 5.2 * i + t * .31 + i * 1.7), cos(p.x * 4.6 * i - t * .27 + i * 2.3));
  }
  vec3 f = vec3(.133, .075, .043);
  flekk(f, p, vec2(.46 + .16 * sin(t * .17), 1.04 + .07 * cos(t * .21)), vec2(.64, .46), .76, vec3(.290, .165, .110));
  flekk(f, p, vec2(.66 + .15 * sin(t * .23 + 1.), .40 + .17 * cos(t * .19)), vec2(.30, .34), .70, vec3(.831, .361, .063));
  flekk(f, p, vec2(.94 + .09 * cos(t * .20), .60 + .20 * sin(t * .16 + .6)), vec2(.34, .44), .70, vec3(.831, .361, .063));
  flekk(f, p, vec2(.80 + .10 * sin(t * .15 + 2.), .16 + .09 * cos(t * .22 + .4)), vec2(.42, .46), .72, vec3(.275, .267, .227));
  flekk(f, p, vec2(.44 + .12 * cos(t * .18 + 1.4), .56 + .10 * sin(t * .24)), vec2(.50, .50), .70, vec3(.925, .502, .043));
  flekk(f, p, vec2(.20 + .08 * sin(t * .19 + .8), .36 + .10 * cos(t * .15)), vec2(.46, .52), .72, vec3(.953, .651, .169));
  flekk(f, p, vec2(.12 + .06 * cos(t * .22), .08 + .06 * sin(t * .18 + 1.)), vec2(.34, .40), .70, vec3(1., .796, .420));
  v += (p - q) * 1.5;
  float lys = naer(v, m1, rad), hale = lys * .5 + naer(v, m2, rad * 1.1) * .4 + naer(v, m3, rad * 1.25) * .3;
  hale = min(hale, 1.);
  f = mix(f, vec3(.190, .080, .028), kraft * (1. - hale) * .5);
  f = mix(f, mix(vec3(.831, .361, .063), vec3(.925, .502, .043), hale), kraft * hale * .78);
  f = mix(f, vec3(1., .745, .330), kraft * lys * lys * .5);
  gl_FragColor = vec4(f, 1.);
}`;
const meshBokser = new Map(); // flaten → { c: lerretet, x, speil, skygge, tid, synlig, kraft, spor, forhold, rad }
let meshGL = null, meshRamme = 0, meshSist = 0, meshVent = 0;
// Tegneren: gir et lerret med meshen slik den ser ut for flaten m akkurat nå, eller null uten WebGL
function meshTegner() {
  const c = document.createElement('canvas'); c.width = 288; c.height = 180;
  const gl = c.getContext('webgl', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const pr = gl.createProgram();
  [[gl.VERTEX_SHADER, 'attribute vec2 a; varying vec2 u; void main() { u = vec2(a.x, -a.y) * .5 + .5; gl_Position = vec4(a, 0., 1.); }'], [gl.FRAGMENT_SHADER, MESH_FS]].forEach(([type, kode]) => {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, kode); gl.compileShader(sh); gl.attachShader(pr, sh);
  });
  gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
  gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const a = gl.getAttribLocation(pr, 'a'), sted = Object.fromEntries(['t', 'speil', 'm1', 'm2', 'm3', 'kraft', 'forhold', 'rad'].map(n => [n, gl.getUniformLocation(pr, n)]));
  gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  // Mister nettleseren WebGL, tar den faste meshen over
  c.addEventListener('webglcontextlost', () => { meshGL = false; [...meshBokser.keys()].forEach(meshAv); });
  return m => {
    gl.uniform1f(sted.t, m.tid); gl.uniform1f(sted.speil, m.speil ? 1 : 0);
    gl.uniform1f(sted.kraft, m.kraft); gl.uniform1f(sted.forhold, m.forhold); gl.uniform1f(sted.rad, m.rad);
    m.spor.forEach(([x, y], i) => gl.uniform2f(sted[`m${i + 1}`], x, y));
    gl.drawArrays(gl.TRIANGLES, 0, 3); return c;
  };
}
function meshTegn(m) {
  m.x.drawImage(meshGL(m), 0, 0);
  if (!m.skygge) return;
  m.x.fillStyle = m.skygge; m.x.fillRect(0, 0, 288, 180);
  // Liten tekst rett på meshen: skyggen blir sterkere mens musen lyser opp flaten
  if (m.demp && m.kraft) { m.x.globalAlpha = m.kraft * m.demp; m.x.fillRect(0, 0, 288, 180); m.x.globalAlpha = 1; }
}
function meshAv(boks) { meshIO.unobserve(boks); meshBokser.get(boks)?.c.remove(); boks.classList.remove('flyt'); meshBokser.delete(boks); }
// Musen drar fargene med seg. Tre punkter følger etter hverandre, hvert litt tregere enn det forrige, så lyset får en
// hale og glir på plass når musen stopper. Går musen ut av flaten, dør lyset rolig ut der den var. Gjelder ikke berøring.
const MESH_MUS = { x: null, y: 0 }, MESH_TREGHET = [8, 5.5, 3.6];
if (!RM) {
  document.addEventListener('pointermove', e => { if (e.pointerType !== 'touch') { MESH_MUS.x = e.clientX; MESH_MUS.y = e.clientY; } }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { MESH_MUS.x = null; });
}
function meshFolg(m, boks, sek) {
  const { x, y } = MESH_MUS, mot = fart => 1 - Math.exp(-sek * fart);
  const r = boks.getBoundingClientRect(), inne = x !== null && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  if (!inne && !m.kraft) return; // ingenting å følge, heller ikke når musen er et annet sted på siden
  if (inne) {
    // Der meshen beskjæres (object-fit: cover), ligger lerretet utenfor kantene på flaten
    const fyll = getComputedStyle(m.c).objectFit === 'cover', s = Math.max(r.width / 288, r.height / 180);
    const b = fyll ? 288 * s : r.width, h = fyll ? 180 * s : r.height;
    const px = (x - r.left - (r.width - b) * .3) / b, py = (y - r.top - (r.height - h) * .5) / h;
    m.mal = [m.speil ? 1 - px : px, py];
    m.forhold = b / h; m.rad = Math.min(230, Math.max(100, Math.min(r.width, r.height) * .42)) / h;
    if (!m.kraft) m.spor = m.spor.map(() => [...m.mal]);
  }
  m.kraft += (inne - m.kraft) * mot(inne ? 4 : 2);
  if (!inne && m.kraft < .004) m.kraft = 0;
  m.spor.forEach((p, i) => { const til = i ? m.spor[i - 1] : m.mal, d = mot(MESH_TREGHET[i]); p[0] += (til[0] - p[0]) * d; p[1] += (til[1] - p[1]) * d; });
}
// 30 bilder i sekundet er nok til en så langsom bevegelse, men lyset som følger musen, trenger 60. Står stille når ingen
// av flatene er på skjermen.
function meshLoop(na) {
  const synlige = [...meshBokser].filter(([, m]) => m.synlig);
  meshRamme = synlige.length ? requestAnimationFrame(meshLoop) : 0;
  if (na - meshSist < (synlige.some(([, m]) => m.kraft) ? 15 : 32)) return;
  const sek = Math.min(na - meshSist, 100) / 1000; meshSist = na;
  synlige.forEach(([b, m]) => { m.tid += sek * MESH_FART; meshFolg(m, b, sek); meshTegn(m); });
}
const meshIO = new IntersectionObserver(xs => {
  xs.forEach(x => { const m = meshBokser.get(x.target); if (m) m.synlig = x.isIntersecting; });
  if (!meshRamme) meshRamme = requestAnimationFrame(meshLoop);
});
// Finner flatene på siden: nye får meshen, og de som er borte, slippes
function meshFinn() {
  meshVent = 0;
  meshBokser.forEach((m, b) => { if (!b.isConnected) meshAv(b); else if (m.c.parentNode !== b) { b.append(m.c); b.classList.add('flyt'); } });
  $$(MESH_FLATER.map(([v]) => v).join()).forEach(b => {
    if (meshBokser.has(b)) return;
    meshGL ??= meshTegner() || false;
    if (!meshGL) return;
    const { speil, skygge, demp } = MESH_FLATER.find(([v]) => b.matches(v))[1], c = document.createElement('canvas');
    c.className = 'mesh-fl'; c.width = 288; c.height = 180; c.setAttribute('aria-hidden', 'true');
    const x = c.getContext('2d', { alpha: false }), m = { c, x, speil, demp, tid: 0, synlig: false, kraft: 0, spor: [[.5, .5], [.5, .5], [.5, .5]], forhold: 1.6, rad: .4 };
    if (skygge) { m.skygge = x.createLinearGradient(0, 0, 0, 180); skygge.forEach(([h, s]) => m.skygge.addColorStop(h, `rgba(22,9,2,${s})`)); }
    meshBokser.set(b, m); meshTegn(m);
    b.append(c); b.classList.add('flyt'); meshIO.observe(b);
  });
}
if (!RM) new MutationObserver(() => { meshVent ||= requestAnimationFrame(meshFinn); }).observe(document.body, { subtree: true, childList: true });

// Bytter eksempel hvert 7. sekund (PN_TID, som heroen). Alle eksemplene ligger i samme rute, så høyden står stille.
function clVeksle() {
  $$('.cl-chat').forEach(chat => {
    const eks = $$('.cl-eks', chat);
    let cur = Math.max(0, eks.findIndex(e => e.classList.contains('on')));
    // Kortet følger høyden på eksemplet som vises, så korte svar ikke får tomt rom under seg.
    // Ved siden av teksten (PC) holdes plass til det høyeste eksemplet, så innholdet under ikke flytter seg.
    const ramme = chat.closest('.cl-ramme'), hg = chat.closest('.cl-hg');
    const kantAv = el => { const cs = getComputedStyle(el); return parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth); };
    const tilpass = () => {
      if (!chat.isConnected || !eks[cur]) return;
      const kant = kantAv(chat);
      chat.style.height = `${eks[cur].offsetHeight + kant}px`;
      // Fanene under kortet tar også plass i rammen
      const fane = seg ? seg.offsetHeight + (parseFloat(getComputedStyle(ramme).rowGap) || 0) : 0;
      if (hg && ramme) hg.style.setProperty('--cl-maks', `${Math.max(...eks.map(e => e.offsetHeight)) + kant + kantAv(ramme) + fane}px`);
    };
    const seg = ramme && $('.ag-seg', ramme), knapper = seg ? $$('button', seg) : [];
    let valgt = 0;
    const vis = n => {
      eks[cur].classList.remove('on'); eks[cur].setAttribute('aria-hidden', 'true');
      cur = n;
      eks[cur].classList.add('on'); eks[cur].removeAttribute('aria-hidden');
      knapper.forEach((b, i) => { b.classList.toggle('on', i === cur); b.setAttribute('aria-pressed', i === cur); });
      tilpass();
    };
    knapper.forEach((b, i) => b.addEventListener('click', () => { valgt = Date.now(); if (i !== cur) vis(i); }, { signal: pageAC.signal }));
    tilpass();
    document.fonts?.ready.then(tilpass);
    if (window.ResizeObserver) {
      let w = chat.clientWidth;
      const ro = new ResizeObserver(() => { if (chat.clientWidth !== w) { w = chat.clientWidth; tilpass(); } });
      ro.observe(chat);
      pageAC.signal.addEventListener('abort', () => ro.disconnect());
    }
    if (eks.length < 2) return;
    every(() => {
      if (!chat.isConnected || Date.now() - valgt < PN_TID * 2) return;
      vis((cur + 1) % eks.length);
    }, PN_TID);
  });
}

function lukkNedtrekk() {
  $$('[data-dd]').forEach(dd => { dd.classList.remove('open'); $('.dd-b', dd)?.setAttribute('aria-expanded', 'false'); });
}
// Med mus: åpnes når du peker, og et klikk på knappen går til siden (data-href). Med berøring: trykk for å åpne.
// Nedtrekk med skjema (data-skjema) lukkes ikke når musen forlater dem, bare ved klikk utenfor eller Esc.
function oppsettNedtrekk(dd) {
  const knapp = $('.dd-b', dd), panel = $('.dd-p', dd), mus = matchMedia('(hover: hover)');
  const sett = o => { if (o) lukkNedtrekk(); dd.classList.toggle('open', o); knapp.setAttribute('aria-expanded', o); };
  let t;
  dd.addEventListener('mouseenter', () => { if (mus.matches) { clearTimeout(t); sett(true); } });
  dd.addEventListener('mouseleave', () => { if (mus.matches && !(dd.dataset.skjema && dd.contains(document.activeElement))) t = setTimeout(() => sett(false), 220); });
  knapp.addEventListener('click', () => {
    // Uten egen side (data-href), som Produkter, åpner og lukker et klikk menyen
    if (!mus.matches || !dd.dataset.href) { sett(!dd.classList.contains('open')); return; }
    sett(false);
    const mal = dd.dataset.href || '#/';
    if (location.hash.split('?')[0] === mal) rullTil('start'); else location.hash = mal;
  });
  knapp.addEventListener('keydown', e => { if (e.key === 'ArrowDown') { e.preventDefault(); sett(true); $('a, button, select', panel)?.focus(); } });
  document.addEventListener('click', e => { if (!dd.contains(e.target)) sett(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && dd.classList.contains('open')) { sett(false); knapp.focus(); } });
  dd.addEventListener('focusout', e => { if (e.relatedTarget && !dd.contains(e.relatedTarget)) sett(false); });
}
// Produkter i headeren: Kløver MCP for Claude, Kløver Dashboard og abonnementet som gir begge
const DASHBOARD = 'https://dashboard.kloverdata.no';
// Logget inn i dashboardet? Klassen kl-inne settes i index.html fra merket klover_inne, som dashboardet setter på hele
// kloverdata.no. Da peker lenkene til dashboardet i stedet for å be om innlogging. Merket gir ingen tilgang.
const INNE = document.documentElement.classList.contains('kl-inne');
const innTekst = (ute, inne) => (INNE ? inne : ute);
const KD_IKON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>';
// Mobilmenyen: lenkene, Produkter som trekkspill (de to produktene) og «Logg inn» nederst.
// Returnerer en funksjon som lukker Produkter igjen.
function mobilMeny(nav) {
  const lenke = (t, h) => `<a class="mv-l" href="${h}">${t}</a>`;
  // Produktene står i ett samlet kort: ikon, navn og en setning om hva man får
  const kort = (h, ikon, mork, t, tekst) => `<a class="mv-rad" href="${h}"><span class="pm-ikon${mork ? ` ${mork === true ? 'mork' : mork}` : ''}">${ikon}</span><span class="mv-tk"><b>${t}</b><small>${tekst}</small></span>${ic('right')}</a>`;
  nav.innerHTML = `${[['Forside', '#/'], ['Topplister', '#/topplister'], ['Segmenter', '#/segmenter'], ['Eiersøk', '#/?til=eiersok']].map(([t, h]) => lenke(t, h)).join('')}
    <button type="button" class="mv-l mv-pr" aria-expanded="false" aria-controls="mv-pr">Produkter${ic('down')}</button>
    <div class="mv-fold" id="mv-pr" inert><div><div class="mv-fold-inn">
      ${kort('#/claude', CLAUDE_LOGO, false, 'Kløver MCP for Claude', 'Spør Claude om alle norske selskaper og få kilde på hvert tall.')}
      ${kort('#/dashboard', KD_IKON, true, 'Kløver Dashboard', 'Regnskap, roller, eiere og kunder, samlet i nettleseren.')}
      ${kort('#/regnskap', RK_IKON, 'rk', 'Kløver Regnskap', 'Eget regnskapsprogram i Claude. Kommer i 2027.')}
    </div></div></div>
    ${lenke('Priser', '#/priser')}
    ${lenke('Om dataene', '#/om')}
    <div class="mv-fot"><span>${innTekst('Har du abonnement?', 'Du er logget inn')}</span><a class="mv-inn" href="${DASHBOARD}/">${innTekst('Logg inn', 'Dashboard')}</a></div>`;
  // Radene glir inn etter hverandre når menyen åpnes (forsinkelsen regnes ut fra --i i CSS)
  [...nav.children].forEach((el, i) => el.style.setProperty('--i', i));
  const knapp = $('.mv-pr', nav), fold = $('#mv-pr', nav);
  const brett = apen => { knapp.setAttribute('aria-expanded', apen); fold.classList.toggle('open', apen); fold.inert = !apen; };
  knapp.addEventListener('click', () => brett(knapp.getAttribute('aria-expanded') !== 'true'));
  return () => brett(false);
}

// Produkter i headeren: se produktMeny nederst i filen.
$$('[data-dd]').forEach(oppsettNedtrekk);

// Alt som er med, gruppert som hos Proff Premium, men bare det MCP-en faktisk kan i dag
const CL_FUNK = [
  ['Selskapsdata', ['Firmasøk og segmentering', 'Firmainformasjon og kontaktdata', 'Regnskap, nøkkeltall og regnskapshistorikk', 'Årsregnskap med noter, opptil 15 år tilbake', 'Roller: daglig leder, styre og revisor', 'Signatur og prokura', 'Verv og nettverk for personer', 'Endringer i roller', 'Konsernstruktur og datterselskaper']],
  ['Eierskap', ['Aksjonærer og eierinteresser', 'Endelige eiere gjennom holdingselskaper', 'Alt en person eier, direkte og indirekte', 'Statlig og kommunalt eierskap']],
  ['Kundekontroll', ['KYC (kjenn din kunde)', 'AML (antihvitvasking)', 'Sanksjoner: EU (med FNs sanksjoner), Storbritannia og USA (OFAC)', 'Norske statseide foretak', 'Overvåking av endringer i selskaper']],
  ['Marked og offentlig sektor', ['Bransjetall fra SSB', 'Topplister', 'Kundene til regnskapsførere og revisorer', 'Nyetableringer og avviklinger', 'Offentlige anbud', 'Offentlig støtte til selskaper']],
];
// Ikonene over kolonnene: mørke tegn på en blank flis, delt opp så delene kan bevege seg hver for seg (.cl-ik i styles.css).
// --n er rekkefølgen, og pathLength gjør at streken kan tegnes opp uten å kjenne lengden.
const CL_IK = [
  // Bygget: vinduene tennes ett for ett
  '<path class="hus" d="M5 20.5V7.1a1.6 1.6 0 0 1 1-1.5l5.4-2.2a1.6 1.6 0 0 1 1.2 0L18 5.6a1.6 1.6 0 0 1 1 1.5v13.4M3 20.5h18"/><g class="vindu"><path style="--n:0" d="M9.5 9.1v.5"/><path style="--n:1" d="M14.5 9.1v.5"/><path style="--n:3" d="M9.5 13.3v.5"/><path style="--n:2" d="M14.5 13.3v.5"/></g><path d="M12 20.5v-2.4"/>',
  // Eiertreet: eieren øverst, strekene ned, og de to selskapene
  '<rect class="node" style="--n:0" x="8.8" y="2.8" width="6.4" height="5.6" rx="1.8"/><path class="strek" pathLength="1" d="M12 8.4v3.5"/><path class="strek to" pathLength="1" d="M12 11.9H8.4a2.4 2.4 0 0 0-2.4 2.4v1.3"/><path class="strek to" pathLength="1" d="M12 11.9h3.6a2.4 2.4 0 0 1 2.4 2.4v1.3"/><rect class="node" style="--n:3" x="2.8" y="15.6" width="6.4" height="5.6" rx="1.8"/><rect class="node" style="--n:4" x="14.8" y="15.6" width="6.4" height="5.6" rx="1.8"/>',
  // Skjoldet: haken tegnes
  '<g class="skjold"><path d="M12 2.9l6.7 2.5a1.3 1.3 0 0 1 .8 1.2v4.7c0 4.6-3 8-7.5 9.8-4.5-1.8-7.5-5.2-7.5-9.8V6.6a1.3 1.3 0 0 1 .8-1.2z"/><path class="hake" pathLength="1" d="m8.7 11.9 2.4 2.4 4.4-4.8"/></g>',
  // Søylene: en bølge fra venstre
  '<g class="soyler"><path style="--n:0" d="M4.4 20v-4.2"/><path style="--n:1" d="M9.5 20v-8.2"/><path style="--n:2" d="M14.5 20v-6"/><path style="--n:3" d="M19.6 20V4.2"/></g>',
];
const clIkon = i => `<svg class="cl-ik" viewBox="0 0 24 24" aria-hidden="true">${CL_IK[i]}</svg>`;
// Bevegelsen spilles hver gang musen kommer inn i kolonnen eller på selve ikonet (på mobil ved trykk), og alltid ferdig
document.addEventListener('pointerover', e => {
  const inn = v => { const el = e.target.closest?.(v); return el && !el.contains(e.relatedTarget) ? el : null; };
  const k = (inn('.cl-fu-ik') || inn('.cl-fu-k'))?.closest('.cl-fu-k');
  if (!k || k.classList.contains('spill')) return;
  k.classList.add('spill');
  setTimeout(() => k.classList.remove('spill'), 1050);
});
const clFunksjoner = () => `<div class="cl-fu">
  <div class="sec-h split"><h2 class="h2 rv">Alt som er med</h2><p class="lead rv">Hvert svar har kilde og år. Sanksjonslistene, Støtteregisteret, rollene og kundelistene oppdateres hver natt.</p></div>
  <div class="cl-fu-g">${CL_FUNK.map(([t, l], i) => `<div class="cl-fu-k rv"><span class="cl-fu-ik">${clIkon(i)}</span><h3>${t}</h3><ul>${l.map(x => `<li><span class="hk">${ic('check')}</span><span>${x}</span></li>`).join('')}</ul></div>`).join('')}</div>
</div>`;

// Eksempel på et dashboard Claude kan lage, med ekte tall fra Enhetsregisteret (verktøyet storste_regnskapsforere,
// data oppdatert 30.11.2026). Bare et bilde: ingenting her er klikkbart.
const CL_AR = [['Aider AS', 17383], ['Sparebank 1 Regnskapshuset SMN AS', 10351], ['Enora AS', 10113], ['Azets Insight AS', 9689], ['Admento AS', 7480]];
const clArtefakt = () => `<div class="cl-ar-w rv" aria-hidden="true">
  <div class="cl-ar-top"><i></i><i></i><i></i><span>Artefakt</span></div>
  <div class="cl-ar-b">
    <div class="cl-ar-t"><b>Regnskapsselskapene med flest kunder</b><span>Hele landet · kunder registrert i Enhetsregisteret</span></div>
    <div class="cl-ar-k"><div><span>Selskaper</span><b class="num">2 628</b></div><div><span>Kundeforhold</span><b class="num">436 725</b></div><div><span>Størst</span><b>Aider AS</b></div></div>
    <ol class="cl-ar-r">${CL_AR.map(([n, v]) => `<li><span class="n">${esc(n)}</span><span class="s"><i style="--w:${(v / CL_AR[0][1] * 100).toFixed(1)}%"></i></span><span class="v num">${nf.format(v)}</span></li>`).join('')}</ol>
    <p class="cl-ar-f">Kilde: Enhetsregisteret, Brønnøysundregistrene. Oppdatert 30.11.2026.</p>
  </div>
</div>`;
// Toppen av Claude-siden, også brukt som seksjon på forsiden.
// Overskriften har alltid to linjer: hver linje brytes aldri, og skriften følger bredden på kolonnen (se .cl-h).
function clTopp(side) {
  const H = side ? 'h1' : 'h2';
  return `<div class="cl-hg">
    <div class="cl-hl">
      <div class="lab nl cl-lab">${CLAUDE_LOGO}Kløver MCP for Claude</div>
      <${H} class="h1 cl-h"><span>Spør Claude om alle</span><br><span>norske selskaper.</span></${H}>
      <p class="lead" style="margin:22px 0 0">Koble Kløver til Claude og få svar fra Brønnøysundregistrene, Aksjonærregisteret, SSB og sanksjonslistene rett i samtalen. Med kilde på hvert tall.</p>
      <ul class="cl-ok"><li>Prøv gratis i ${PROEVE_DAGER} dager</li><li>Ingen binding</li><li>Alle Claude-planer</li></ul>
      <div class="cl-cta">${proevKnapp()}${side
        ? '<button class="btn ghost lg" type="button" data-til="oppsett">Slik kommer du i gang</button>'
        : `<a class="btn ghost lg" href="#/claude">Les mer ${ic('arrow')}</a>`}</div>
      <p class="cl-fine cl-samtykke">Tilgangen starter med en gang du har kjøpt. Se <a class="pv-lenke" href="#/angrerett">angrerett</a> og <a class="pv-lenke" href="#/vilkar">vilkår</a>.</p>
    </div>
    ${clChat()}
  </div>`;
}
// Siste ord i overskriften øverst på forsiden bytter hvert tredje sekund. Skjermlesere får hele lista på én gang.
const AG_ORD = ['kundekontroll', 'due diligence', 'regnskap', 'eierstruktur', 'anbud', 'overvåking', 'PEP-sjekk'];
// Toppen av forsiden: agenten i Claude først, med kundekontrollen som første eksempel i samtalen.
const AG_EKS = [3, 2, 0, 1].map(i => CL_EKS[i]);
// Midtstilt: teksten øverst og samtalen under. Samtalen ligger i en .cl-hg, så clVeksle holder av plass til det
// høyeste eksemplet og innholdet under ikke flytter seg når eksemplene bytter.
const agTopp = () => `<div class="ag-top">
    <h1 class="h1 ag-h" id="h-hero"><span>Din agent for</span><br><span class="ag-ord" aria-hidden="true"><span class="ag-ordi">${AG_ORD[0]}.</span></span><span class="sr">${AG_ORD.slice(0, -1).join(', ')} og ${AG_ORD.at(-1)}.</span></h1>
    <p class="lead ag-lead">Kløver henter roller, endelige eiere, regnskap, PEP og sanksjoner fra registrene, og Claude setter det sammen for deg.</p>
    <div class="cl-cta ag-cta">${proevKnapp()}<button class="btn ghost lg" type="button" data-scroll="#jobber">Se hva agenten gjør</button></div>
  </div>
  <div class="cl-hg ag-demo">${clChat(AG_EKS, ['Kundekontroll', 'Eierskap', 'Anbud', 'Utbytte'])}</div>`;
// De tre jobbene agenten gjør, med et eksempel på hva du kan be om. Spørsmålet står alltid på én linje (.ag-ev q), så hold det kort.
const AG_JOBB = [
  ['skjold', 'Kundekontroll', 'Roller, signatur, endelige eiere gjennom holdingselskapene og sjekk mot sanksjonslistene, samlet til ett grunnlag. Med Pro får du også PEP-sjekk, og rapporten lagres i fem år.', 'Gjør en kundekontroll av Fiken AS.'],
  ['graf', 'Due diligence', 'Regnskapet år for år, årsregnskapet med noter, konsern, eiere, styre og verv. Klart før møtet, kjøpet eller lånet.', 'Vis regnskapet til Norwegian.'],
  ['bjelle', 'Overvåking', 'Følg kundene dine, så ser Kløver hva som har endret seg i registrene: roller, adresse, konkurs og nytt årsregnskap. Med Pro får du endringene på e-post.', 'Hva er nytt hos kundene mine?'],
];
// Firkløveret som hvitt symbol på mesh-flisene (rapportkortet på forsiden)
const KLOVER_SVG = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M8.5 2a6.5 6.5 0 0 1 6.5 6.5V15H8.5a6.5 6.5 0 1 1 0-13zM23.5 2a6.5 6.5 0 1 1 0 13H17V8.5A6.5 6.5 0 0 1 23.5 2zM8.5 17H15v6.5A6.5 6.5 0 1 1 8.5 17zM17 17h6.5a6.5 6.5 0 1 1-6.5 6.5z"/></svg>';
const AG_RAPPORT = ['Roller og signatur', 'Endelige eiere', 'PEP og sanksjoner', 'Din vurdering og risikonivå', 'Hvem som lagret, og når', 'Lagret i fem år'];
// Karusellen under de tre jobbene: fire spørsmål en regnskapsfører kan stille om små kunder, med svar fra registrene.
// Tallene er hentet fra Brønnøysundregistrene (regnskapsåret 2025 og endringene i 2026) og Aksjonærregisteret 2025,
// sjekket 14. desember 2026. Personnavn er utelatt med vilje: svarene sier hvor mye, ikke hvem.
const AG_KAR = [
  { k: 'kk', f: 'kundekontroll', t: 'Kundekontroll', i: 'skjold', l: 'Se selskapet', h: '#/selskap/916636946',
    q: 'Gjør en kundekontroll av Tandbergs Elektriske AS.',
    a: 'Selskapet er aktivt og registrert i Merverdiavgiftsregisteret, uten konkurs eller avvikling. Én person eier 60 % og er den eneste over 25 %. Revisor er Unic Revisjon AS, og årsregnskapet for 2025 er levert.' },
  { k: 'eie', f: 'eierskap', t: 'Eierskap', i: 'users', l: 'Se eierkartet', h: '#/selskap/970990437',
    q: 'Hvem står egentlig bak Romsøe Produksjon AS?',
    a: 'Én person eier 62,5 %: 50 % direkte og 12,5 % gjennom et holdingselskap. Tre andre eier 12,5 % hver gjennom det samme holdingselskapet.' },
  { k: 'rs', f: 'regnskap', t: 'Regnskap', i: 'graf', l: 'Se regnskapet', h: '#/selskap/976115279',
    q: 'Hvordan gikk det for Solabakeren AS i 2025?',
    a: 'Driftsinntektene økte 11,4 % til 5,8 mill. kr, og resultatet snudde fra et underskudd på 167 411 kr til et overskudd på 114 373 kr. Egenkapitalandelen er 45,1 %.' },
  { k: 'fm', f: 'folg', t: 'Følg med', i: 'bjelle', l: 'Om overvåking', h: '#/dashboard',
    q: 'Har det skjedd noe i Sørumsand Rør AS i år?',
    a: 'Ja. Daglig leder og styret ble endret 28. oktober. Årsregnskapet for 2025 kom 16. juni, og resultatet snudde fra −1,7 til 1,2 mill. kr.' },
];
const KAR_PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="5" width="3.6" height="14" rx="1.2"/><rect x="13.9" y="5" width="3.6" height="14" rx="1.2"/></svg>';
const KAR_SPILL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.2v13.6a1 1 0 0 0 1.5.9l10.4-6.8a1 1 0 0 0 0-1.7L9.5 4.3A1 1 0 0 0 8 5.2z"/></svg>';
// Ett kort er stort og viser spørsmålet og svaret. De andre er smale, og blir smalere jo lenger unna de er.
const agKar = () => `<div class="kar-w rv" data-kar>
  <div class="kar" role="region" aria-roledescription="karusell" aria-label="Eksempler på spørsmål til Claude">${AG_KAR.map((x, i) => `
    <article class="kar-k kp-${x.k}" data-d="${Math.min(3, i)}" aria-roledescription="lysbilde" aria-label="${i + 1} av ${AG_KAR.length}: ${x.t}">
      <img src="assets/foto/${x.f}.jpg" alt="" decoding="async"${i ? ' loading="lazy"' : ''}>
      <button class="kar-vis" type="button" aria-label="Vis eksempelet om ${x.t.toLowerCase()}"></button>
      <div class="kar-inn"${i ? ' inert' : ''}>
        <a class="kar-tag" href="${x.h}">${ic(x.i)}<span><b>${x.t}</b><small>${x.l}${ic('ext')}</small></span></a>
        <div class="kar-chat">
          <p class="kb kb-du">${x.q}</p>
          <p class="kb-skriv" aria-hidden="true"><i></i><i></i><i></i></p>
          <p class="kb kb-cl"><span class="kb-n">${CLAUDE_LOGO}Claude</span>${x.a}</p>
        </div>
      </div>
    </article>`).join('')}
  </div>
  <div class="kar-nav">
    <div class="kar-pg" role="group" aria-label="Velg eksempel">${AG_KAR.map((x, i) => `<button type="button" aria-label="${x.t}"${i ? '' : ' class="on" aria-current="true"'}><span class="tr"><i></i></span></button>`).join('')}</div>
    <button class="kar-p" type="button" data-kar-pause aria-label="Sett på pause">${KAR_PAUSE}</button>
  </div>
  <p class="kar-src">Svarene bygger på Brønnøysundregistrene og Aksjonærregisteret 2025. Personnavnene er utelatt her.</p>
</div>`;
// Bytter kort når fremdriften i pillen er fylt (åtte sekunder). Står stille når musa er over, når fokus er inni, når
// karusellen er ute av syne og når brukeren trykker pause. Piltaster og sveip på mobil.
// Sitatene på forsiden, bygget som tallseksjonen: ett stort kort på Rav-meshen og to lyse kort ved siden av.
// Spørsmålene er bare eksempler på hva man kan spørre om. De sier ingenting om selskapene.
const SIT_SP = ['Hvem eier Kiwi?', 'Gjør en kundekontroll av Tine SA.', 'Hvem er revisor for Mowi ASA?', 'Har Fiken levert årsregnskapet for 2025?'];
const SIT_MENY = ['Oversikt', 'Overvåking', 'Kundekontroll', 'Sanksjonssjekk', 'Segmentering', 'Regnskapsførere', 'Holdingselskaper'];
const SIT_JOBB = ['Roller og signatur', 'Endelige eiere over 25 %', 'Sjekk mot sanksjonslistene', 'Rapporten lagret i Kløver Dashboard'];
const sitSeksjon = () => `<section class="sec sec-sit" id="sitater"><div class="wrap">
    <h2 class="h2 rv">Du trenger ikke enda et verktøy.<br><span class="mut2">Du trenger svaret.</span></h2>
    <div class="sit">
      <figure class="sit-k sit-stor rv">
        <blockquote><p>La oss være ærlige. Det er ingen som bryr seg om ditt elegante software.</p></blockquote>
        <div class="sit-spor" aria-hidden="true"><span class="sit-sp"><span id="sit-sp"></span><i class="tl-mark"></i></span><span class="sit-send">${ic('arrow')}</span></div>
        <figcaption>Du vil ha svaret og jobben gjort. Ikke enda et verktøy som skal gjøre det enklere for deg. Med Kløver spør du Claude med vanlige ord og får tallene rett fra registrene.</figcaption>
      </figure>
      <figure class="sit-k rv">
        <blockquote><p>AI er 100x bedre til å finne frem i et dashboard enn deg. La den gjøre jobben.</p></blockquote>
        <div class="sit-meny" aria-hidden="true"><i class="sit-merk"></i>${SIT_MENY.map(t => `<span>${t}</span>`).join('')}<span class="sit-funnet">${CLAUDE_LOGO}Funnet</span></div>
      </figure>
      <figure class="sit-k rv">
        <blockquote><p>Ingen ønsker egentlig å lære seg et nytt verktøy. De vil bare ha jobben gjort.</p></blockquote>
        <ul class="sit-jobb" aria-hidden="true">${SIT_JOBB.map(t => `<li><span class="hk">${ic('check')}</span>${t}</li>`).join('')}</ul>
      </figure>
    </div>
  </div></section>`;
// Liv i sitatkortene: spørsmålet skrives i feltet, merket i menyen leter seg fram til riktig sted, og punktene i jobben
// krysses av ett etter ett. Alt står stille utenfor skjermen og for dem som har slått av bevegelse.
function sitStart() {
  const sit = $('.sit'); if (!sit) return;
  const sig = pageAC.signal, spEl = $('#sit-sp'), meny = $('.sit-meny', sit), merk = $('.sit-merk', meny), punkt = $$('.sit-meny>span:not(.sit-funnet)', meny), jobb = $$('.sit-jobb li', sit);
  const flytt = i => { const el = punkt[i]; merk.style.transform = `translateY(${el.offsetTop}px)`; merk.style.height = `${el.offsetHeight}px`; punkt.forEach((x, j) => x.classList.toggle('on', j === i)); };
  if (RM) { spEl.textContent = SIT_SP[0]; flytt(2); meny.classList.add('ferdig'); jobb.forEach(li => li.classList.add('ok')); return; }
  let synlig = false, venter = [];
  const vent = ms => sleep(ms).then(() => (synlig ? 0 : new Promise(res => venter.push(res))));
  if (window.IntersectionObserver) {
    const io = new IntersectionObserver(([x]) => {
      synlig = x.isIntersecting; sit.classList.toggle('stopp', !synlig);
      if (synlig) { venter.forEach(f => f()); venter = []; }
    }, { threshold: .2 });
    io.observe(sit);
    sig.addEventListener('abort', () => io.disconnect());
  } else synlig = true;
  (async () => {
    for (let i = 0; ; i = (i + 1) % SIT_SP.length) {
      const t = SIT_SP[i];
      for (let k = 1; k <= t.length; k++) { if (sig.aborted) return; spEl.textContent = t.slice(0, k); await vent(45 + Math.random() * 60); }
      await vent(2400);
      for (let k = t.length - 1; k >= 0; k--) { if (sig.aborted) return; spEl.textContent = t.slice(0, k); await vent(20); }
      await vent(400);
    }
  })();
  (async () => {
    const mål = [2, 5, 3, 6, 1, 4];
    let her = 0;
    flytt(0);
    for (let m = 0; ; m = (m + 1) % mål.length) {
      if (sig.aborted) return;
      meny.classList.remove('ferdig');
      await vent(700);
      // Merket hopper raskt gjennom menyen før det stopper på riktig sted
      const rute = []; let j = her;
      do { j = (j + 1) % punkt.length; rute.push(j); } while (j !== mål[m] || rute.length < 5);
      for (const j of rute) { if (sig.aborted) return; flytt(j); await vent(70); }
      her = mål[m]; flytt(her); meny.classList.add('ferdig');
      $('.sit-funnet', meny).style.transform = `translateY(${punkt[her].offsetTop}px)`;
      await vent(2600);
    }
  })();
  (async () => {
    for (;;) {
      for (const li of jobb) { if (sig.aborted) return; await vent(900); li.classList.add('ok'); }
      await vent(2800);
      jobb.forEach(li => li.classList.remove('ok'));
      await vent(600);
    }
  })();
}

// Siste ord i overskriften: det gamle glir opp og ut, det nye kommer nedenfra. Står stille for dem som har slått av bevegelse.
function ordStart() {
  const ord = $('.ag-ord'); if (!ord || RM) return;
  const sig = pageAC.signal;
  let i = 0;
  const bytt = () => {
    if (sig.aborted || !ord.isConnected) return;
    if (!document.hidden) {
      i = (i + 1) % AG_ORD.length;
      const gml = $('.ag-ordi:not(.ut)', ord), fjern = () => gml.remove();
      gml.classList.remove('inn'); gml.classList.add('ut');
      gml.addEventListener('animationend', fjern, { once: true });
      setTimeout(fjern, 800);
      const ny = document.createElement('span');
      ny.className = 'ag-ordi inn';
      ny.textContent = AG_ORD[i] + '.';
      ord.append(ny);
    }
    setTimeout(bytt, 3000);
  };
  setTimeout(bytt, 3000);
}

// Tallene på forsiden. Søkefeltet i det store kortet skriver ekte selskaper ett etter ett, og kommunekortet viser
// antallet virksomheter i Oslo, Bergen og Trondheim rett fra Enhetsregisteret. Alt står stille når seksjonen er utenfor skjermen.
function tallStart() {
  const tl = $('.tl'), sok = $('.tl-sok');
  if (!tl || !sok) return;
  const sig = pageAC.signal;
  const kom = $('#tl-kom'), rader = $$('.tl-r', kom);
  Promise.all(TL_KOMMUNER.map(([nr]) => api(`enhetsregisteret/api/enheter?size=1&kommunenummer=${nr}`).then(d => d?.page?.totalElements || 0))).then(ns => {
    if (sig.aborted) return;
    const max = Math.max(...ns);
    if (!max) { kom.hidden = true; return; }
    rader.forEach((r, i) => {
      if (!ns[i]) { r.hidden = true; return; }
      $('.tl-v', r).textContent = nf.format(ns[i]);
      $('.tl-b i', r).style.setProperty('--w', (ns[i] / max).toFixed(3));
      r.classList.add('ok');
    });
  });
  const eks = TL_EKS.map(([org, navn]) => ({ org, navn, sted: '', form: '' }));
  const hent = eks.map(e => api(`enhetsregisteret/api/enheter/${e.org}`).then(d => {
    if (!d?.navn) return;
    e.navn = nice(d.navn); e.sted = nice(d.forretningsadresse?.kommune || ''); e.form = d.organisasjonsform?.beskrivelse || '';
  }));
  const navnEl = $('#tl-navn'), stedEl = $('#tl-sted'), orgEl = $('#tl-org'), chip = stedEl.parentNode;
  const vis = e => {
    stedEl.textContent = e.sted || 'Enhetsregisteret';
    chip.classList.remove('ny'); void chip.offsetWidth; chip.classList.add('ny');
  };
  const orgTekst = e => `Org.nr ${fmtOrg(e.org)}${e.form ? ` · ${e.form}` : ''}`;
  if (RM) {
    const e = eks[0], fyll = () => { vis(e); navnEl.textContent = e.navn; orgEl.textContent = orgTekst(e); };
    fyll(); sok.classList.add('ferdig');
    hent[0].then(() => { if (!sig.aborted) fyll(); });
    return;
  }
  let synlig = false, venter = [];
  const vent = ms => sleep(ms).then(() => (synlig ? 0 : new Promise(res => venter.push(res))));
  if (window.IntersectionObserver) {
    const io = new IntersectionObserver(([x]) => {
      synlig = x.isIntersecting;
      tl.classList.toggle('stopp', !synlig);
      if (synlig) { venter.forEach(f => f()); venter = []; }
    }, { threshold: .15 });
    io.observe(tl);
    sig.addEventListener('abort', () => io.disconnect());
  } else synlig = true;
  (async () => {
    for (let i = 0; ; i = (i + 1) % eks.length) {
      const e = eks[i];
      await Promise.race([hent[i], sleep(1500)]);
      vis(e);
      await vent(650);
      for (let k = 1; k <= e.navn.length; k++) {
        if (sig.aborted) return;
        navnEl.textContent = e.navn.slice(0, k);
        await vent(55 + Math.random() * 70);
      }
      orgEl.textContent = orgTekst(e); sok.classList.add('ferdig');
      await vent(2800);
      sok.classList.remove('ferdig');
      for (let k = e.navn.length - 1; k >= 0; k--) {
        if (sig.aborted) return;
        navnEl.textContent = e.navn.slice(0, k);
        await vent(24);
      }
      await vent(250);
    }
  })();
  (async () => {
    for (let r = 0; ; r = (r + 1) % rader.length) {
      if (sig.aborted) return;
      rader.forEach((x, j) => x.classList.toggle('on', j === r));
      await vent(2600);
    }
  })();
}

function karStart() {
  const w = $('[data-kar]');
  if (!w) return;
  const kar = $('.kar', w), kort = $$('.kar-k', w), pg = $$('.kar-pg button', w), p = $('[data-kar-pause]', w);
  let aktiv = 0;
  const velg = n => {
    aktiv = (n + kort.length) % kort.length;
    kort.forEach((k, i) => { k.dataset.d = Math.min(3, Math.abs(i - aktiv)); $('.kar-inn', k).inert = i !== aktiv; });
    pg.forEach((b, i) => { b.classList.toggle('on', i === aktiv); if (i === aktiv) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
  };
  kort.forEach((k, i) => $('.kar-vis', k).addEventListener('click', () => velg(i)));
  pg.forEach((b, i) => b.addEventListener('click', () => velg(i)));
  $('.kar-pg', w).addEventListener('animationend', e => { if (e.animationName === 'kar-fyll' && !RM) velg(aktiv + 1); });
  const grunner = new Set();
  const hold = (g, paa) => { if (paa) grunner.add(g); else grunner.delete(g); w.classList.toggle('hold', grunner.size > 0); };
  kar.addEventListener('mouseenter', () => hold('mus', true));
  kar.addEventListener('mouseleave', () => hold('mus', false));
  w.addEventListener('focusin', () => hold('fokus', true));
  w.addEventListener('focusout', e => { if (!w.contains(e.relatedTarget)) hold('fokus', false); });
  if (window.IntersectionObserver) {
    // isIntersecting er sann så snart én piksel er synlig. Da løp tiden mens karusellen ennå lå nederst på skjermen.
    const io = new IntersectionObserver(([e]) => {
      const synlig = e.intersectionRect.height / Math.max(1, Math.min(e.boundingClientRect.height, innerHeight));
      hold('ute', !e.isIntersecting || synlig < .6);
    }, { threshold: [0, .1, .2, .3, .4, .5, .6, .7, .8, .9, 1] });
    io.observe(kar);
    pageAC.signal.addEventListener('abort', () => io.disconnect());
  }
  if (RM) { w.classList.add('stopp'); p.hidden = true; }
  p.addEventListener('click', () => {
    const stopp = w.classList.toggle('stopp');
    p.innerHTML = stopp ? KAR_SPILL : KAR_PAUSE;
    p.setAttribute('aria-label', stopp ? 'Spill av' : 'Sett på pause');
  });
  w.addEventListener('keydown', e => {
    if (e.target.closest('.kar-pg, .kar-vis, .kar-p') && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      velg(aktiv + (e.key === 'ArrowRight' ? 1 : -1));
      e.preventDefault();
    }
  });
  let x0 = null, y0 = 0;
  kar.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') { x0 = e.clientX; y0 = e.clientY; } });
  kar.addEventListener('pointerup', e => {
    if (x0 === null) return;
    const dx = e.clientX - x0, dy = e.clientY - y0;
    x0 = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.3) velg(aktiv + (dx < 0 ? 1 : -1));
  });
  kar.addEventListener('pointercancel', () => { x0 = null; });
  velg(0);
}
// Kjøpsknappene: til kassen med planen som er valgt (månedlig eller årlig). Lenken følges som vanlig.
function kjopKlikk(e) {
  const k = e.target.closest('a[data-kjop]');
  if (!k) return false;
  k.href = kjopUrl(aboValg, k.dataset.pakke);
  return true;
}
// Pakkevalget: «Kom i gang» på forsiden og produktsidene (knapper med data-velg-pakke) åpner et vindu der man velger
// Basis eller Pro før kassen. Prissiden har egne knapper per pakke og trenger det ikke. Vinduet ligger i body, utenfor V,
// så det lages én gang og lukkes når man bytter side.
// Knappen har et kort og rolig navn. Prøveperioden og vilkårene står ved pakkene (pkKortene), ikke rundt hver knapp.
const proevKnapp = () => '<button class="btn solid lg" type="button" data-velg-pakke>Kom i gang</button>';
const KJOP_VILKAR = 'Tilgangen starter med en gang du har kjøpt. Se <a class="pv-lenke" href="#/angrerett">angrerett</a> og <a class="pv-lenke" href="#/vilkar">vilkår</a>.';
// Avslutningen nederst på forsiden og produktsidene: siste linje i overskriften er et søkefelt, så man kan prøve med en gang.
// kigSok legger inn søket når siden er tegnet.
const kigSlutt = () => `<section class="sec kig" aria-labelledby="h-kig"><div class="wrap">
    <h2 id="h-kig">Prøv Kløver på<span class="sr"> dine egne kunder</span></h2>
    <div class="kig-sok"></div>
    <div class="kig-f"><p>Skriv navnet på en kunde, så får du roller, eiere og regnskap.</p><div class="kig-k"><a class="btn lg" href="#/priser">Se prisene</a>${proevKnapp()}</div></div>
  </div></section>`;
function kigSok() {
  const { el, input } = makeSearch({ placeholder: 'dine egne kunder.' }), go = $('.go', el);
  input.setAttribute('aria-label', 'Skriv navnet på en kunde');
  go.innerHTML = ic('arrow'); go.setAttribute('aria-label', 'Søk');
  $('.kig-sok', V).append(el);
  // Forslagene åpnes under feltet. Er det ikke plass, rulles siden til overskriften står øverst. På mobil venter vi på tastaturet.
  input.addEventListener('focus', () => setTimeout(() => {
    if (document.activeElement !== input) return;
    const opp = $('#h-kig').getBoundingClientRect().top - (innerWidth > 820 ? 120 : 90);
    if (opp > 0 && el.getBoundingClientRect().bottom + Math.min(460, innerHeight * .6) > (window.visualViewport?.height || innerHeight)) scrollBy({ top: opp, behavior: RM ? 'instant' : 'smooth' });
  }, matchMedia('(pointer:coarse)').matches ? 350 : 0));
}
// Prisdelen på produktsidene: de tre pakkene i kortform, og en lenke til sammenligningen på prissiden
const pkOversikt = ({ alt, under, lead }) => `
  <section class="sec${alt ? ' alt' : ''}" id="pris"><div class="wrap">
    <div class="po-top">
      <div class="po-txt"><div class="lab">Pris</div>
        <h2 class="h2 rv">Tre pakker.<br><span class="mut2">${under}</span></h2>
        <p class="lead rv" style="margin-top:20px">${lead}</p></div>
      ${aboBryter()}
    </div>
    <div class="pk-g po-pk">${Object.values(pkKortene()).join('')}</div>
    <p class="po-fot"><span>Prisene er uten mva. De første ${PROEVE_DAGER} dagene er gratis.<br>${KJOP_VILKAR}</span>
      <a class="lnk" href="#/priser?til=sammenlign">Sammenlign pakkene ${ic('arrow')}</a></p>
  </div></section>`;
function velgPakke() {
  let dlg = $('#vp');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.className = 'vl vp'; dlg.id = 'vp'; dlg.setAttribute('aria-labelledby', 'vp-t');
    document.body.append(dlg);
    dlg.addEventListener('click', e => {
      if (kjopKlikk(e)) return;
      // Lukk med krysset, en lenke videre eller et trykk utenfor vinduet (selve dialog-elementet er bare kanten rundt innholdet)
      if (e.target.closest('[data-vp-lukk]') || e.target === dlg) dlg.close();
    });
    addEventListener('hashchange', () => { if (dlg.open) dlg.close(); });
  }
  dlg.innerHTML = `<div class="vp-f">
    <button class="vl-x" type="button" data-vp-lukk aria-label="Lukk">${ic('x')}</button>
    <div class="vp-top">
      <h2 id="vp-t" tabindex="-1">Velg pakke</h2>
      <p>Begge pakkene gir deg Kløver Dashboard og Kløver MCP for Claude. ${PRO_KLAR
        ? `De første ${PROEVE_DAGER} dagene er gratis, og du kan bytte pakke når du vil.`
        : `Basis kan du prøve gratis i ${PROEVE_DAGER} dager nå. Pro kommer snart.`}</p>
      ${aboBryter()}
    </div>
    <div class="vp-g">${(k => k.basis + k.pro)(pkKortene())}</div>
    <p class="vp-fot">Prisene er uten mva. Max, med regnskap i Claude, kreditt og pant, kommer i 2027. <a class="pv-lenke" href="#/priser?til=sammenlign" data-vp-lukk>Sammenlign pakkene</a><br>${KJOP_VILKAR}</p>
  </div>`;
  $$('.rv', dlg).forEach(el => el.classList.add('in'));
  dlg.showModal();
  thumb($('.abo-seg', dlg));
  $('#vp-t', dlg).focus();
}
document.addEventListener('click', e => { if (e.target.closest('[data-velg-pakke]')) { e.preventDefault(); velgPakke(); } });

// ---------- Kom i gang: oppsettet som lysbildeserie ----------
// Åtte steg i fire faser, ett steg om gangen med et bilde ved siden av. Bildene er fire skjermbilder fra Claude og enkle
// tegnede utsnitt av resten, og den oransje prikken viser hvor man trykker. Norske navn først, så de engelske slik de står
// i Claude. Privat konto og Team/Enterprise har ulike steg 2–3 (og ulik tekst i steg 4–6). Vinduet for egendefinert
// tilkobling har to sider i Claude: først adressen, så navnet og innloggingen (steg 4 og 5).
const KS_FASER = [['Kjøp', 'kort'], ['Legg til i Claude', 'plugg'], ['Logg inn', 'las'], ['Spør', 'prat']];
const KS_LOGO = '<svg class="ks-kl" viewBox="0 0 32 32" aria-hidden="true"><path d="M8.5 2a6.5 6.5 0 0 1 6.5 6.5V15H8.5a6.5 6.5 0 1 1 0-13zM23.5 2a6.5 6.5 0 1 1 0 13H17V8.5A6.5 6.5 0 0 1 23.5 2zM8.5 17H15v6.5A6.5 6.5 0 1 1 8.5 17zM17 17h6.5a6.5 6.5 0 1 1-6.5 6.5z"/></svg>';
const ksSteg = team => [
  { fase: 0, t: 'Kjøp Kløver', p: 'Velg månedlig eller årlig. Bruk e-posten du vil logge inn med, for den kobler abonnementet til Claude.', v: 'kjop' },
  ...(team ? [
    { fase: 1, t: 'Åpne Tilkoblinger', p: 'En eier i organisasjonen (Owner eller Primary Owner) går til «Organisasjonsinnstillinger / Organization settings» og velger «Tilkoblinger / Connectors».', v: 'org', x: 'claude' },
    { fase: 1, t: 'Velg egendefinert', p: 'Eieren trykker «Legg til / Add», velger «Egendefinert / Custom» og deretter «Web» hvis Claude spør.', v: 'orgleggtil' },
    { fase: 1, t: 'Lim inn adressen', p: 'Eieren limer inn adressen under og trykker «Fortsett / Continue».', v: 'adresse', x: 'url' },
    { fase: 1, t: 'Gi den navnet Kløver', p: 'Eieren skriver Kløver som navn. La innloggingsmetoden stå på «OAuth» og OAuth-klienten på «Claudes OAuth-klient (CIMD)», slik Claude foreslår. Trykk så «Legg til / Add».', v: 'navn' },
  ] : [
    { fase: 1, t: 'Åpne Programtillegg', p: 'Gå til claude.ai og velg «Programtillegg / Customize» i menyen til venstre.', v: 'programtillegg', x: 'claude' },
    { fase: 1, t: 'Velg egendefinert tilkobling', p: 'Trykk «Legg til / Add» øverst til høyre, og velg «Legg til egendefinert tilkobling / Add custom connector».', v: 'leggtil' },
    { fase: 1, t: 'Lim inn adressen', p: 'Lim inn adressen under og trykk «Fortsett / Continue».', v: 'adresse', x: 'url' },
    { fase: 1, t: 'Gi den navnet Kløver', p: 'Skriv Kløver som navn. La innloggingsmetoden stå på «OAuth» og OAuth-klienten på «Claudes OAuth-klient (CIMD)», slik Claude foreslår. Trykk så «Legg til / Add».', v: 'navn' },
  ]),
  { fase: 2, t: 'Koble til og logg inn', p: `${team ? 'Hver bruker går til «Programtillegg / Customize», finner Kløver under «Tilkoblinger / Connectors» og trykker «Koble til / Connect».' : 'Trykk «Koble til / Connect» på Kløver.'} Logg inn med e-posten fra kjøpet og koden du får på e-post.`, v: 'koble' },
  { fase: 2, t: 'Tillat alltid', p: 'Åpne «Tillatelser / Permissions» for Kløver og velg «Tillat alltid / Always allow» på alle verktøyene, både de skrivebeskyttede og de som lagrer noe. Da slipper du å godkjenne hvert oppslag. Det gjør du bare én gang.', v: 'tillat' },
  { fase: 3, t: 'Spør Claude', p: 'Spør om et selskap, en person eller en bransje. Claude henter svaret fra Kløver og oppgir kilden.', v: 'chat', x: 'sporsmal' },
];
function ksEkstra(x) {
  if (x === 'claude') return `<div class="ks-x"><a class="btn ghost sm" href="https://claude.ai/" target="_blank" rel="noopener">Åpne claude.ai${ic('ext')}</a></div>`;
  if (x === 'url') return `<div class="ks-x cl-url"><code>${CLAUDE_MCP}</code><button class="btn sm" type="button" data-kopier="${CLAUDE_MCP}" aria-label="Kopier adressen">${ic('copy')}<span data-t="Kopier">Kopier</span></button></div>`;
  if (x === 'sporsmal') return `<div class="ks-x ks-chips">${['Hvem sitter i styret i Kiwi Norge?', 'Hva eier Petter Stordalen?', 'Hvilke regnskapsførere i Tromsø har flest kunder?'].map(q => `<span class="chip">${q}</span>`).join('')}</div>`;
  return '';
}
// Bildet til hvert steg. Teksten ved siden av forklarer det samme, så bildet er skjult for skjermlesere.
const ksRamme = (adr, inn) => `<div class="ks-vis" aria-hidden="true"><div class="ks-bar"><i></i><i></i><i></i><span>${adr}</span></div><div class="ks-inn">${inn}</div></div>`;
const ksBilde = (fil, b, h, x, y) => `<div class="ks-bilde"><img src="assets/claude/${fil}" alt="" width="${b}" height="${h}" loading="lazy"><span class="ks-peker" style="left:${x}%;top:${y}%"></span></div>`;
const ksOk = ic('check');
function ksVis(v) {
  switch (v) {
    case 'kjop': return ksRamme('kloverdata.no', `<div class="ks-m">
      <div class="ks-rad"><span class="ks-merke">${KS_LOGO}Kløver</span><span class="ks-seg"><span class="on">Månedlig</span><span>Årlig</span></span></div>
      <div class="ks-pris">${ABO.maaned.tall} kr <small>/ mnd eks. mva.</small></div>
      <div class="ks-felt ks-hl"><span>E-post</span><b>deg@firma.no</b></div>
      <div class="ks-hint">${ksOk}Med denne logger du inn i Claude</div>
      <span class="ks-knapp ks-bred ks-trykk">Gå til betaling</span></div>`);
    case 'programtillegg': return ksRamme('claude.ai', ksBilde('programtillegg.webp', 372, 340, 86, 89.5));
    case 'leggtil': return ksRamme('claude.ai', ksBilde('legg-til.webp', 470, 288, 97.5, 48));
    case 'adresse': return ksRamme('claude.ai', ksBilde('dialog-adresse.webp', 712, 326, 92.1, 89.2));
    case 'navn': return ksRamme('claude.ai', ksBilde('dialog-navn.webp', 712, 363, 92.4, 90.4));
    case 'koble': return ksRamme('claude.ai', `<div class="ks-stabel">
      <div class="ks-m ks-con"><span class="ks-app">${KS_LOGO}</span><span class="ks-con-t"><b>Kløver</b><small>Egendefinert</small></span><span class="ks-knapp ks-trykk">Koble til</span></div>
      <span class="ks-ned">${ic('down')}</span>
      <div class="ks-m"><span class="ks-merke">${KS_LOGO}Kløver</span><h4>Logg inn</h4>
        <div class="ks-felt"><span>E-post</span><b>deg@firma.no</b></div>
        <div class="ks-kode"><i>4</i><i>8</i><i>1</i><i>9</i><i></i><i></i></div></div></div>`);
    case 'tillat': return ksRamme('claude.ai', `<div class="ks-m"><div class="ks-rad"><h4>Kløver</h4><small>Tillatelser</small></div>
      <div class="ks-perm ks-hl"><span>Skrivebeskyttede verktøy</span><span class="ks-velg">Tillat alltid${ic('down')}</span></div>
      <div class="ks-perm ks-hl"><span>Andre verktøy</span><span class="ks-velg ks-trykk">Tillat alltid${ic('down')}</span></div>
      <ul class="ks-verk">${['Selskap', 'Regnskap', 'Roller', 'Eiere', 'Overvåking', 'og flere'].map(n => `<li>${ksOk}${n}</li>`).join('')}</ul></div>`);
    case 'chat': return ksRamme('claude.ai', `<div class="ks-m">
      <div class="ks-meg">Hvem eier NorgesGruppen, og hvordan gikk konsernet i fjor?</div>
      <span class="ks-brukte">${CLAUDE_LOGO}Brukte Kløver: eiere, konsern</span>
      <div class="ks-svar"><i style="width:96%"></i><i style="width:88%"></i><i style="width:92%"></i><i style="width:54%"></i></div>
      <div class="ks-kilde">Kilde: Brønnøysundregistrene, hentet via Kløver</div></div>`);
    case 'org': return ksRamme('claude.ai', `<div class="ks-m ks-org">
      <div class="ks-side"><small>Organisasjon</small><span>Generelt</span><span>Medlemmer</span><span class="ks-hl ks-trykk">Tilkoblinger</span><span>Fakturering</span></div>
      <div class="ks-hoved"><b>Tilkoblinger</b><i style="width:90%"></i><i style="width:70%"></i><i style="width:80%"></i></div></div>`);
    case 'orgleggtil': return ksRamme('claude.ai', `<div class="ks-m"><div class="ks-rad"><h4>Tilkoblinger</h4><span class="ks-knapp">Legg til${ic('down')}</span></div>
      <div class="ks-menyer"><div class="ks-meny"><span class="ks-hl">Egendefinert${ic('right')}</span></div><div class="ks-meny"><span class="ks-hl ks-trykk">Web</span></div></div></div>`);
  }
  return '';
}
const ksNr = k => String(k + 1).padStart(2, '0');
const ksOppsett = () => `<div class="ks rv">
  <div class="ks-hd"><div class="seg cl-plan" data-thumb role="tablist" aria-label="Hvilken Claude-plan har du?">
    <button type="button" role="tab" class="on" aria-selected="true" data-plan="privat">Privat (Free, Pro, Max)</button>
    <button type="button" role="tab" aria-selected="false" data-plan="team">Team og Enterprise</button>
  </div><span class="ks-teller" aria-live="polite"></span></div>
  <div class="ks-prog"></div>
  <div class="ks-scene" tabindex="0" role="region" aria-roledescription="lysbildeserie" aria-label="Oppsettet steg for steg. Bla med piltastene."><div class="ks-spor"></div></div>
  <div class="ks-nav"><button type="button" class="btn ghost" data-ks-gaa="-1">${ic('left')}Forrige</button><button type="button" class="btn solid" data-ks-gaa="1"><span>Neste</span>${ic('right')}</button></div>
</div>`;
// Styrer lysbildeserien: streken øverst, pilene, sveip på mobil, piltastene og valget av plan
function ksSerie(rot, start = 0) {
  if (!rot) return;
  let team = false, i = start, S = ksSteg(team);
  const spor = $('.ks-spor', rot), plan = $('.cl-plan', rot);
  const vis = hopp => {
    if (hopp) { spor.style.transition = 'none'; requestAnimationFrame(() => { spor.style.transition = ''; }); }
    spor.style.transform = `translateX(${-i * 100}%)`;
    $$('.ks-lysbilde', rot).forEach((el, k) => { el.classList.toggle('na', k === i); el.inert = k !== i; });
    $$('[data-ks]', rot).forEach(b => b.classList.toggle('pa', +b.dataset.ks <= i));
    $$('.ks-fase', rot).forEach(f => f.classList.toggle('na', +f.dataset.fase === S[i].fase));
    $('.ks-teller', rot).innerHTML = `Steg <b>${i + 1}</b> av ${S.length}`;
    $('[data-ks-gaa="-1"]', rot).disabled = i === 0;
    $('[data-ks-gaa="1"] span', rot).textContent = i === S.length - 1 ? 'Begynn på nytt' : 'Neste';
  };
  const tegn = () => {
    S = ksSteg(team);
    i = Math.min(i, S.length - 1);
    $('.ks-prog', rot).innerHTML = KS_FASER.map(([navn, ikon], f) => {
      const ks = S.map((s, k) => (s.fase === f ? k : -1)).filter(k => k >= 0);
      return `<div class="ks-fase" data-fase="${f}" style="flex:${ks.length}"><div class="ks-strek">${ks.map(k => `<button type="button" data-ks="${k}" aria-label="Gå til steg ${k + 1}: ${S[k].t}"></button>`).join('')}</div><span>${ic(ikon)}${navn}</span></div>`;
    }).join('');
    spor.innerHTML = S.map((s, k) => `<div class="ks-lysbilde" role="group" aria-roledescription="lysbilde" aria-label="Steg ${k + 1} av ${S.length}: ${s.t}">
      <div class="ks-t"><div class="ks-nr">${ksNr(k)}<small> / ${ksNr(S.length - 1)}</small></div><span class="ks-fasenavn">${ic(KS_FASER[s.fase][1])}${KS_FASER[s.fase][0]}</span><h3>${s.t}</h3><p>${s.p}</p>${ksEkstra(s.x)}</div>
      <div class="ks-v">${ksVis(s.v)}</div></div>`).join('');
    vis(true);
  };
  const gaa = d => { i = d > 0 && i === S.length - 1 ? 0 : Math.max(0, Math.min(S.length - 1, i + d)); vis(); };
  rot.addEventListener('click', e => {
    const b = e.target.closest('[data-ks]');
    if (b) { i = +b.dataset.ks; vis(); return; }
    const g = e.target.closest('[data-ks-gaa]');
    if (g) { gaa(+g.dataset.ksGaa); return; }
    const p = e.target.closest('[data-plan]');
    if (p && (p.dataset.plan === 'team') !== team) {
      team = p.dataset.plan === 'team';
      $$('[data-plan]', plan).forEach(x => { const on = x === p; x.classList.toggle('on', on); x.setAttribute('aria-selected', on); });
      thumb(plan);
      tegn();
    }
  });
  // Sveip med fingeren (ikke med musen, så man fortsatt kan merke tekst)
  const scene = $('.ks-scene', rot);
  let x0 = null;
  scene.addEventListener('pointerdown', e => { x0 = e.pointerType === 'mouse' ? null : e.clientX; });
  scene.addEventListener('pointercancel', () => { x0 = null; });
  scene.addEventListener('pointerup', e => { if (x0 == null) return; const dx = e.clientX - x0; x0 = null; if (Math.abs(dx) > 50) gaa(dx < 0 ? 1 : -1); });
  scene.addEventListener('keydown', e => { if (e.key === 'ArrowRight') gaa(1); else if (e.key === 'ArrowLeft') gaa(-1); });
  tegn();
  requestAnimationFrame(() => thumb(plan));
}

function claudePage(q) {
  document.title = 'Kløver MCP for Claude';
  // Etter kjøpet (?steg=oppsett): takk og rett til stegene
  const etterKjop = q?.get('steg') === 'oppsett';
  V.innerHTML = `
  ${pdTopp({
    merke: `${CLAUDE_LOGO}Kløver MCP for Claude`,
    h1: '<span>Spør Claude om alle</span><br><span>norske selskaper.</span>',
    lead: 'Koble Kløver til Claude og få svar fra Brønnøysundregistrene, Aksjonærregisteret, SSB og sanksjonslistene rett i samtalen. Med kilde på hvert tall.',
    cta: `${proevKnapp()}<button class="btn ghost lg" type="button" data-til="oppsett">Se oppsettet</button>`,
    bilde: `<div class="cl-hg ag-demo">${clChat()}</div>`,
  })}

  <section class="sec" id="med"><div class="wrap">${clFunksjoner()}</div></section>

  <section class="sec" id="eksempler"><div class="wrap">
    <h2 class="h2 rv">Alt Kløver vet,<br><span class="mut2">i samtalen din.</span></h2>
    <div class="cl-ev ag-ev pd-ev">${CL_EVNER.map(([i, t, d, q]) => `<div class="cl-e rv">${ic(i)}<h3>${t}</h3><p>${d}</p><q>${q}</q></div>`).join('')}</div>
  </div></section>

  <section class="sec" id="artefakter"><div class="wrap cl-pg cl-ar">
    <div>
      <h2 class="h2 rv">Lag dine egne dashboards.<br><span class="mut2">Med tallene fra Kløver.</span></h2>
      <p class="lead rv" style="margin-top:20px">Claude kan gjøre svarene om til artefakter: dashboards, grafer, tabeller og rapporter. Be Claude hente tallene fra Kløver og bygge det for deg, og bruk det videre i arbeidet.</p>
      <ul class="cl-ar-l rv">${['Dashboards og grafer du kan klikke i', 'Tabeller og lister du kan laste ned', 'Rapporter, notater og presentasjoner', 'Samme tall som i svarene, fra registrene']
        .map(t => `<li><span class="hk">${ic('check')}</span>${t}</li>`).join('')}</ul>
      <div class="cl-ar-q rv"><span>Prøv for eksempel</span><q>Lag et dashboard over regnskapsselskapene med flest kunder.</q><q>Lag en graf over omsetningen til Equinor, Aker BP og Vår Energi de siste tre årene.</q></div>
    </div>
    <div class="pd-ramme">${clArtefakt()}</div>
  </div></section>

  ${pkOversikt({ under: 'Claude er med i alle.', lead: 'Alle pakkene gir deg Kløver MCP for Claude og Kløver Dashboard. Nettsiden kloverdata.no er fortsatt gratis for alle.' })}

  <section class="sec" id="oppsett"><div class="wrap">
    ${etterKjop ? `<div class="cl-takk">${ic('check')}<div><b>Takk for kjøpet!</b> Nå kobler du Kløver til Claude. Abonnementet er klart, så vi starter på steg 2.</div></div>` : ''}
    <h2 class="h2 rv" style="margin-bottom:40px">Fire steg,<br><span class="mut2">så er du i gang med Claude.</span></h2>
    ${ksOppsett()}
  </div></section>

  <section class="sec" id="faq"><div class="wrap cl-fg">
    <div><h2 class="h2 rv">Lurer du<br><span class="mut2">på noe?</span></h2></div>
    <div class="cl-faq">${CL_FAQ.map(([q, a]) => `<details class="rv"><summary>${q}${ic('down')}</summary><p>${a}</p></details>`).join('')}</div>
  </div></section>

  ${kigSlutt()}`;
  kigSok();
  clVeksle();
  requestAnimationFrame(() => $$('.abo-seg', V).forEach(thumb));
  ksSerie($('#oppsett .ks'), etterKjop ? 1 : 0);
  if (etterKjop) requestAnimationFrame(() => $('#oppsett')?.scrollIntoView({ block: 'start' }));
  else if (q?.get('til')) rullTil(q.get('til'), false);
  onV('click', e => {
    if (kjopKlikk(e)) return;
    const til = e.target.closest('[data-til]');
    if (til) $(`#${til.dataset.til}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

// ---------- Kløver Dashboard (#/dashboard) ----------
// Infosiden om Dashboardet, bygget som forsiden. Bildet øverst er en tegnet kopi av Dashboardet med ekte tall (se dmBilde).
// Tekstene om verktøyene er de samme som i Dashboardet selv.
const KDP_IK = {
  oversikt: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.6"/>',
  overvaking: '<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  kundekontroll: '<path d="M12 3l7.5 3v5.5c0 4.5-3.2 8-7.5 9.5-4.3-1.5-7.5-5-7.5-9.5V6z"/><path d="m8.8 12 2.2 2.2 4.2-4.4"/>',
  sanksjonssjekk: '<path d="M5.5 21V4"/><path d="M5.5 4.5h12l-2.2 4 2.2 4h-12"/>',
  segmentering: '<path d="M3.5 5h17l-6.5 7.8V19l-4 1.5v-7.7z"/>',
  regnskapsforere: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8.5 7V5.5A1.5 1.5 0 0 1 10 4h4a1.5 1.5 0 0 1 1.5 1.5V7"/><path d="M3 12.5h18"/>',
  holding: '<rect x="9" y="3" width="6" height="5" rx="1.2"/><rect x="3" y="16" width="6" height="5" rx="1.2"/><rect x="15" y="16" width="6" height="5" rx="1.2"/><path d="M12 8v4M6 16v-4h12v4"/>',
  nyetableringer: '<path d="M3 12h4l3-7 4 14 3-7h4"/>',
  bransjetall: '<path d="M4 20h16"/><path d="M7 16v-5"/><path d="M12 16V6"/><path d="M17 16V9"/>',
};
const kdpIk = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${KDP_IK[n]}</svg>`;
const KDP_MENY = [['oversikt', 'Oversikt'], 'Oppfølging', ['overvaking', 'Overvåking'], 'Kontroll', ['kundekontroll', 'Kundekontroll'], ['sanksjonssjekk', 'Sanksjonssjekk'],
  'Analyse', ['segmentering', 'Segmentering'], ['regnskapsforere', 'Regnskapsførere'], ['holding', 'Holdingselskaper'], ['nyetableringer', 'Nyetableringer'], ['bransjetall', 'Bransjetall']];
const KDP_FANER = ['Oversikt', 'Regnskap', 'Årsregnskap og noter', 'Roller og signatur', 'Eiere og konsern', 'Kundekontroll', 'Sanksjoner', 'Anbud og støtte', 'Endringer', 'Kunder, for regnskapsførere og revisorer'];
const KDP_VERKTOY = [
  ['overvaking', 'Overvåking', 'Følg selskapene du jobber med, og se hva som har skjedd: roller, adresse, regnskap, konkurs og mer.'],
  ['kundekontroll', 'Kundekontroll', 'Grunnlaget for KYC og hvitvasking i ett oppslag: ledelse, eiere over 5 og 25 %, konsern, siste regnskap og sanksjoner.'],
  ['sanksjonssjekk', 'Sanksjonssjekk', 'Sjekk et navn mot sanksjonslistene til EU (med FNs sanksjoner), Storbritannia og USA.'],
  ['segmentering', 'Segmentering', 'Finn alle virksomheter etter bransje, sted, størrelse og resultat. Lagre filtrene du bruker ofte.'],
  ['regnskapsforere', 'Regnskapsførere', 'Regnskapsselskapene og revisorene med flest kunder, og hvem kundene er. Avgrens til en kommune eller en bransje.'],
  ['holding', 'Holdingselskaper', 'Holdingselskaper der én person eier minst halvparten, rangert etter tallene i regnskapet.'],
  ['nyetableringer', 'Nyetableringer', 'Nye selskaper, konkurser, avviklinger og slettede enheter i en periode.'],
  ['bransjetall', 'Bransjetall', 'Offisiell statistikk fra SSB for en hel bransje, også for ett fylke.'],
];
const KDP_FOR = [
  ['regnskapsforere', 'Regnskapsførere og revisorer', ['Se hvem som er kunder hos regnskapsselskapene i kommunen din', 'Finn nye selskaper i området og bransjen du jobber i', 'Følg kundene dine og se endringer i roller og regnskap']],
  ['kundekontroll', 'Banker, advokater og meglere', ['Kundekontroll av et selskap i ett oppslag', 'Eiere over 5 og 25 %, konsern og offentlig eierskap', 'Sanksjonssjekk mot EU, Storbritannia og USA']],
  ['segmentering', 'Salg og markedsføring', ['Lag lister over virksomheter etter bransje, sted og størrelse', 'Lagre segmentene og bruk dem igjen', 'Se nye selskaper i bransjen din hver uke']],
  ['bransjetall', 'Investorer, analytikere og journalister', ['Regnskap og årsregnskap med noter, flere år tilbake', 'Eiere, konsern og personlige holdingselskaper', 'Bransjetall fra SSB å sammenligne med']],
];
// Spørsmålet om databehandleravtale, på prissiden og siden om Kløver Dashboard
const DBA_FAQ = ['Har dere databehandleravtale?', 'Ja. Når du lagrer kundekontrollrapporter, er du behandlingsansvarlig for personopplysningene i dem, og Kløver er databehandler. <a class="lnk" href="#/databehandleravtale">Databehandleravtalen</a> er en del av vilkårene og gjelder uten at den må signeres. Du kan skrive den ut eller lagre den som PDF.'];
const KDP_FAQ = [
  ['Trenger jeg Claude for å bruke Dashboardet?', 'Nei. Kløver Dashboard virker i nettleseren, uten Claude. Abonnementet gir deg begge, så du kan bruke det ene, det andre eller begge.'],
  ['Hvordan logger jeg inn?', `Gå til <a class="lnk" href="${DASHBOARD}/">dashboard.kloverdata.no</a> og logg inn med e-posten du kjøpte abonnementet med. Du får en kode på e-post.`],
  ['Virker det på mobil?', 'Ja. Dashboardet virker i nettleseren på PC, nettbrett og mobil.'],
  ['Kan flere bruke samme abonnement?', 'Med Basis gjelder abonnementet for én bruker. Med Pro kan du invitere to kolleger, så dere er tre. Dere deler overvåkingslisten og kundekontrollrapportene, og hver logger inn med sin egen e-post. Hver bruker kan være innlogget på høyst tre nettlesere samtidig.'],
  ['Hvor kommer tallene fra?', 'Enhetsregisteret, Regnskapsregisteret og Støtteregisteret (Brønnøysundregistrene), Aksjonærregisteret (Skatteetaten), SSB, Doffin, TED og de offisielle sanksjonslistene. Kilden står ved tallene.'],
  CL_FAQ.find(([q]) => q.startsWith('Er dette en fullstendig')),
  CL_FAQ.find(([q]) => q.startsWith('Hvordan sier jeg opp')),
  DBA_FAQ,
];
// ---------- Produktsidene: felles byggeklosser i den nye drakten ----------
// Toppen er bygget som toppen av forsiden: midtstilt tekst og et bilde i Rav-rammen under.
const pdTopp = ({ merke, h1, lead, cta, bilde }) => `<section class="ph ag-hero pd-hero" id="start" aria-labelledby="h-pd"><div class="ag-felt" aria-hidden="true"></div><div class="wrap">
  <div class="ag-top">
    <div class="pd-merke">${merke}</div>
    <h1 class="h1 ag-h pd-h" id="h-pd">${h1}</h1>
    <p class="lead ag-lead">${lead}</p>
    <div class="cl-cta ag-cta">${cta}</div>
  </div>
  ${bilde}
</div></section>`;
// Ventefunksjon for animasjonene på produktsidene: står stille når boksen er utenfor skjermen, og slutter når man går videre.
function pdVent(boks, terskel = .15) {
  const sig = pageAC.signal;
  let synlig = !window.IntersectionObserver, venter = [];
  if (!synlig) {
    const io = new IntersectionObserver(([x]) => {
      synlig = x.isIntersecting; boks.classList.toggle('stopp', !synlig);
      if (synlig) { venter.forEach(f => f()); venter = []; }
    }, { threshold: terskel });
    io.observe(boks);
    sig.addEventListener('abort', () => io.disconnect());
  }
  return ms => sleep(ms).then(() => (sig.aborted ? new Promise(() => {}) : synlig ? 0 : new Promise(res => venter.push(res))));
}
const pdIk = n => `<span class="pd-ik">${kdpIk(n)}</span>`;
const pdHaker = l => `<ul class="sit-jobb pd-haker">${l.map(t => `<li><span class="hk">${ic('check')}</span>${t}</li>`).join('')}</ul>`;
// Punktene krysses av ett etter ett, og så begynner det på nytt
async function pdHakeLoop(ul, vent) {
  const li = $$('li', ul);
  if (RM) { li.forEach(x => x.classList.add('ok')); return; }
  for (;;) {
    for (const x of li) { await vent(850); x.classList.add('ok'); }
    await vent(3000);
    li.forEach(x => x.classList.remove('ok'));
    await vent(500);
  }
}

// Tegnet kopi av det nye Dashboardet, øverst på siden om Kløver Dashboard. Pekeren søker opp NorgesGruppen, åpner
// selskapssiden og går videre til regnskapsførerne. Tallene er ekte: konsernregnskapet til NorgesGruppen ASA
// (Regnskapsregisteret, 2023–2025), roller og opplysninger fra Enhetsregisteret (hentet 15.12.2026) og regnskapsførerne
// fra CL_AR. Bare et bilde: ingenting er klikkbart, og skjermlesere hopper over det.
const DM_NG = {
  ar: [['2023', 111984382000], ['2024', 117776556000], ['2025', 125080897000]],
  kpi: [['Driftsinntekter', 125080897000, 117776556000], ['Driftsresultat', 5085338000, 5144822000], ['Årsresultat', 3667650000, 3673955000], ['Egenkapital', 34378623000, 32370343000]],
  info: [['Org.nr', '819 731 322'], ['Selskapsform', 'Allmennaksjeselskap'], ['Kommune', 'Oslo'], ['Ansatte', '157'], ['Stiftet', '16.10.1963']],
  roller: [['Daglig leder', 'Runar Hollevik'], ['Styrets leder', 'Johan Johannson'], ['Revisor', 'Ernst & Young AS'], ['Regnskapsfører', 'NorgesGruppen Regnskap AS']],
};
const DM_FORSLAG = [['NorgesGruppen ASA', '819 731 322 · Oslo'], ['NorgesGruppen Agder AS', '926 994 387 · Kristiansand'], ['NorgesGruppen Avregning AS', '920 454 143 · Oslo']];
const DM_FOLGER = [['NorgesGruppen ASA', '819 731 322 · Oslo'], ['Joh Johannson Handel AS', '921 979 819 · Oslo'], ['Kiwi Norge AS', '975 959 171 · Lier'], ['Asko Norge AS', '929 228 723 · Oslo']];
const DM_VERKTOY = [['segmentering', 'Segmentering', 'Finn alle virksomheter etter bransje, sted og størrelse'], ['kundekontroll', 'Kundekontroll', 'Grunnlaget for KYC og hvitvasking i ett oppslag'],
  ['sanksjonssjekk', 'Sanksjonssjekk', 'Sjekk navn mot EU, Storbritannia og USA'], ['regnskapsforere', 'Regnskapsførere', 'Selskapene med flest kunder, og hvem kundene er'],
  ['nyetableringer', 'Nyetableringer', 'Nye selskaper, konkurser og avviklinger'], ['bransjetall', 'Bransjetall', 'Offisiell statistikk fra SSB for en hel bransje']];
const dmIni = n => n.split(' ').slice(0, 2).map(w => w[0]).join('').toUpperCase();
const DM_PEKER = '<svg viewBox="0 0 24 24"><path d="M5 2.5v17.2l4.6-4.4 3 6.6 2.7-1.2-3-6.5h6.3z"/></svg>';
const dmLogo = () => `<div class="dm-logo"><span class="dm-lm">${KS_LOGO}</span><b>Kløver</b> Dashboard</div>`;
const dmBilde = () => `<div class="dm" aria-hidden="true"><div class="dm-vindu">
  <div class="dm-bar"><i></i><i></i><i></i><span>dashboard.kloverdata.no</span></div>
  <div class="dm-skala"><div class="dm-app">
    <aside class="dm-meny">
      ${dmLogo()}
      <div class="dm-msok">${ic('search')}<span>Søk</span><kbd>⌘K</kbd></div>
      ${KDP_MENY.map(x => (typeof x === 'string' ? `<div class="dm-mh">${x}</div>` : `<div class="dm-mp${x[0] === 'oversikt' ? ' on' : ''}" data-dm="${x[0]}">${kdpIk(x[0])}<span>${x[1]}</span></div>`)).join('')}
      <div class="dm-mfot"><span class="dm-av">TT</span><span><b>Test Testesen</b><small>Testrevisjon AS</small></span></div>
    </aside>
    <div class="dm-mtopp">${dmLogo()}<span>${ic('search')}<i class="dm-burger"></i></span></div>
    <div class="dm-inn">
      <section class="dm-skj on" data-skj="oversikt">
        <div class="dm-banner"><small>God dag</small><b>Hva vil du finne ut i dag?</b>
          <div class="dm-felt">${ic('search')}<span class="dm-plass">Søk etter selskap, person eller organisasjonsnummer</span><span class="dm-skrevet"></span><i class="tl-mark"></i></div>
          <div class="dm-forslag">${DM_FORSLAG.map(([n, u]) => `<div class="dm-fo"><span class="dm-av">${dmIni(n)}</span><span><b>${n}</b><small>${u}</small></span></div>`).join('')}</div>
        </div>
        <div class="dm-h4">Verktøy</div>
        <div class="dm-vg">${DM_VERKTOY.map(([k, t, d]) => `<div class="dm-v" data-dmv="${k}"><span class="dm-vi">${kdpIk(k)}</span><span><b>${t}</b><small>${d}</small></span></div>`).join('')}</div>
        <div class="dm-kort dm-folg"><div class="dm-h4">Selskapene du følger</div>${DM_FOLGER.map(([n, u]) => `<div class="dm-fr"><span class="dm-av">${dmIni(n)}</span><span><b>${n}</b><small>${u}</small></span></div>`).join('')}</div>
      </section>
      <section class="dm-skj" data-skj="selskap">
        <div class="dm-sti"><span class="dm-tilbake">Oversikt</span> / NorgesGruppen ASA</div>
        <div class="dm-sh">
          <div class="dm-sht"><span class="dm-aktiv">Aktiv</span><h3>NorgesGruppen ASA</h3><p>47.110 Detaljhandel med bredt vareutvalg med hovedvekt på nærings- og nytelsesmidler</p>
            <div class="dm-kn"><span>${ic('dok')}Firmarapport</span><span>Åpne på kloverdata.no${ic('ext')}</span></div></div>
          <div class="dm-kort dm-info">${DM_NG.info.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>
        </div>
        <div class="dm-faner">${['Oversikt', 'Regnskap', 'Årsregnskap og noter', 'Roller og signatur', 'Eiere og konsern', 'Kundekontroll', 'Sanksjoner', 'Anbud og støtte'].map((t, i) => `<span${i ? '' : ' class="on"'}>${t}</span>`).join('')}</div>
        <div class="dm-nh"><b>Nøkkeltall 2025</b><span>Konsernregnskap</span></div>
        <div class="dm-kpi">${DM_NG.kpi.map(([t, v, f]) => { const e = (v - f) / Math.abs(f) * 100; return `<div><span>${t}</span><b>${kr(v)}</b><em class="${e < 0 ? 'ned' : 'opp'}">${sgn(e)} fra 2024</em></div>`; }).join('')}</div>
        <div class="dm-rad">
          <div class="dm-kort dm-graf"><div class="dm-gh"><b>Driftsinntekter</b><span>2023–2025</span></div>
            <div class="dm-soy">${DM_NG.ar.map(([y, v]) => `<div style="--k:${(v / 1.3e11).toFixed(3)}"><em>${krShort(v)}</em><i></i><span>${y}</span></div>`).join('')}</div></div>
          <div class="dm-kort dm-roller"><div class="dm-h4">Roller</div>${DM_NG.roller.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>
        </div>
      </section>
      <section class="dm-skj" data-skj="regnskap">
        <div class="dm-sti"><span class="dm-tilbake">Oversikt</span> / Regnskapsførere</div>
        <h3>Regnskapsførere og revisorer</h3><p class="dm-ing">Regnskapsselskapene med flest kunder i Enhetsregisteret</p>
        <div class="dm-filt"><span>Hele landet${ic('down')}</span><span>Alle bransjer${ic('down')}</span><span>Alle selskapsformer${ic('down')}</span></div>
        <div class="dm-kort dm-ar">
          <div class="cl-ar-k"><div><span>Selskaper</span><b class="num">2 628</b></div><div><span>Kundeforhold</span><b class="num">436 725</b></div><div><span>Størst</span><b>Aider AS</b></div></div>
          <ol class="dm-liste">${CL_AR.map(([n, v]) => `<li><span class="n">${esc(n)}</span><span class="s"><i style="--w:${(v / CL_AR[0][1] * 100).toFixed(1)}%"></i></span><span class="v num">${nf.format(v)}</span></li>`).join('')}</ol>
          <p class="cl-ar-f">Kilde: Enhetsregisteret, Brønnøysundregistrene. Oppdatert 30.11.2026.</p>
        </div>
      </section>
    </div>
    <i class="dm-peker">${DM_PEKER}</i>
  </div></div>
</div></div>`;
// Tegningen skaleres til bredden: hele utgaven med menyen på brede skjermer, mobilutgaven på smale.
// Så går pekeren runden: søk, åpne selskapet, videre til regnskapsførerne og tilbake til oversikten.
function dmStart() {
  const dm = $('.dm'); if (!dm) return;
  const sig = pageAC.signal, app = $('.dm-app', dm), skala = $('.dm-skala', dm), peker = $('.dm-peker', dm);
  let s = 1;
  const tilpass = () => {
    const b = skala.clientWidth; if (!b) return;
    const smal = b < 700, W = smal ? Math.max(390, Math.round(b / 1.15)) : 1200, H = smal ? 680 : 750;
    dm.classList.toggle('smal', smal);
    s = b / W;
    app.style.width = `${W}px`; app.style.height = `${H}px`; app.style.transform = `scale(${s})`;
    skala.style.height = `${Math.round(H * s)}px`;
  };
  tilpass();
  if (window.ResizeObserver) { const ro = new ResizeObserver(tilpass); ro.observe(skala); sig.addEventListener('abort', () => ro.disconnect()); }
  const MENY = { oversikt: 'oversikt', regnskap: 'regnskapsforere' };
  const vis = navn => {
    $$('.dm-skj', dm).forEach(x => x.classList.toggle('on', x.dataset.skj === navn));
    $$('.dm-mp', dm).forEach(x => x.classList.toggle('on', x.dataset.dm === MENY[navn]));
  };
  if (RM) { vis('selskap'); return; }
  const vent = pdVent(dm);
  const felt = $('.dm-felt', dm), skrevet = $('.dm-skrevet', dm), banner = $('.dm-banner', dm);
  const til = (el, fx = .5, fy = .5) => {
    const a = app.getBoundingClientRect(), r = el.getBoundingClientRect();
    peker.style.transform = `translate(${(r.left - a.left + r.width * fx) / s}px,${(r.top - a.top + r.height * fy) / s}px)`;
  };
  const klikk = async () => { peker.classList.remove('klikk'); void peker.offsetWidth; peker.classList.add('klikk'); await vent(240); };
  const nullstill = () => { banner.classList.remove('skriver', 'apen'); skrevet.textContent = ''; };
  (async () => {
    await vent(400);
    peker.classList.add('ut'); til(felt, .62, 2.4);
    for (;;) {
      vis('oversikt'); nullstill();
      await vent(900);
      peker.classList.remove('ut'); til(felt, .34, .56); await vent(900); await klikk();
      banner.classList.add('skriver');
      for (const ch of 'NorgesGruppen') {
        skrevet.textContent += ch;
        if (skrevet.textContent.length === 5) banner.classList.add('apen');
        await vent(65 + Math.random() * 75);
      }
      await vent(550);
      const fo = $('.dm-fo', dm);
      til(fo, .3, .55); await vent(750); fo.classList.add('hov'); await klikk(); fo.classList.remove('hov');
      vis('selskap'); await vent(4200);
      const smal = dm.classList.contains('smal');
      if (smal) {
        til($('[data-skj=selskap] .dm-tilbake', dm)); await vent(850); await klikk();
        vis('oversikt'); nullstill(); await vent(700);
        til($('[data-dmv=regnskapsforere]', dm), .35, .5); await vent(850); await klikk();
      } else { til($('.dm-mp[data-dm=regnskapsforere]', dm), .32); await vent(950); await klikk(); }
      vis('regnskap'); await vent(4200);
      til(smal ? $('[data-skj=regnskap] .dm-tilbake', dm) : $('.dm-mp[data-dm=oversikt]', dm), .32); await vent(900); await klikk();
    }
  })();
}
// Segmenteringskortet: filtrene fylles ut, man trykker Søk, og antallet hentes rett fra registrene (som på forsiden)
const PD_SEG_FELT = [['Bransje', 'Fylke', 'Sorter'], ['Bransje', 'Ansatte', 'Sorter'], ['Fylke', 'Selskapsform', 'Stiftet']];
const pdSeg = () => `<div class="pd-seg" aria-hidden="true">
  <div class="pd-sg">${[0, 1, 2].map(i => `<div class="pd-sf"><span class="pd-sl">${PD_SEG_FELT[0][i]}</span><span class="pd-sv"><span></span>${ic('down')}</span></div>`).join('')}</div>
  <div class="pd-sres"><span class="pd-sk">Søk</span><span class="pd-st"><b class="num" id="pd-sn">–</b> virksomheter passer</span></div>
  <div class="pd-srader"></div>
</div>`;
async function pdSegStart() {
  const boks = $('.pd-seg'); if (!boks) return;
  const D = SEG_DEMO(), felt = $$('.pd-sf', boks), tall = $('#pd-sn', boks), knapp = $('.pd-sk', boks), vent = pdVent(boks);
  const cache = {};
  const hent = d => (cache[d.q] ??= getJSON(`${TOPP_API}/segment?${d.q}&sort=${d.sort}&n=3`));
  const rader = $('.pd-srader', boks);
  // De tre første treffene, med omsetning eller stiftelsesdato som i Segmenter
  const visRader = (d, r) => {
    const max = Math.max(...(r?.rader || []).map(x => x.rev || 0), 1);
    rader.innerHTML = (r?.rader || []).slice(0, 3).map(x => {
      const sted = x.knr ? kommuneNavn(x.knr) : x.fylke || '';
      const verdi = d.sort === 'rev' ? (x.rev != null ? krShort(x.rev) + ' kr' : '–') : `Stiftet ${fmtDate(x.stiftet)}`;
      return `<div class="pd-sr"><span class="dm-av">${esc(nice(x.navn).slice(0, 1))}</span><span class="pd-srn"><b>${esc(nice(x.navn))}</b><small>${esc(sted)}</small></span>
        <span class="pd-srv">${esc(verdi)}${d.sort === 'rev' && x.rev ? `<i style="--w:${Math.max(4, x.rev / max * 100).toFixed(1)}%"></i>` : ''}</span></div>`;
    }).join('');
  };
  let vist = 0;
  const tell = (til, over) => new Promise(res => {
    const fra = vist, t0 = performance.now();
    const steg = now => {
      const k = Math.min(1, (now - t0) / 800), v = Math.round(fra + (til - fra) * (1 - Math.pow(1 - k, 3)));
      if (!tall.isConnected) return res();
      tall.textContent = nf.format(v) + (k === 1 && over ? '+' : '');
      if (k < 1) requestAnimationFrame(steg); else { vist = til; res(); }
    };
    requestAnimationFrame(steg);
  });
  const fyll = (d, i) => { $('.pd-sl', felt[i]).textContent = PD_SEG_FELT[D.indexOf(d)][i]; $('.pd-sv>span', felt[i]).textContent = d.f[i]; };
  await loadMeta().catch(() => null);
  if (RM) { const d = D[0]; [0, 1, 2].forEach(i => fyll(d, i)); const r = await hent(d); if (r?.total != null) { tall.textContent = nf.format(r.total) + (r.over ? '+' : ''); visRader(d, r); } return; }
  for (let n = 0; ; n = (n + 1) % D.length) {
    const d = D[n], svar = hent(d);
    for (let i = 0; i < 3; i++) {
      felt[i].classList.add('aktiv'); await vent(380);
      fyll(d, i); felt[i].classList.add('ny'); await vent(420);
      felt[i].classList.remove('aktiv', 'ny');
    }
    knapp.classList.add('trykk'); rader.classList.add('laster'); await vent(260); knapp.classList.remove('trykk');
    const r = await svar;
    rader.classList.remove('laster');
    if (r && r.total != null) { visRader(d, r); await tell(r.total, r.over); } else { tall.textContent = '–'; rader.innerHTML = ''; }
    await vent(3200);
  }
}
// Overvåkingskortet: «Følg selskapet» blir til «Følger», og e-posten med endringene dukker opp
async function pdFolgStart() {
  const boks = $('.pd-folg'); if (!boks) return;
  if (RM) { boks.classList.add('folger'); return; }
  const vent = pdVent(boks);
  for (;;) {
    await vent(1400); boks.classList.add('trykk'); await vent(200); boks.classList.remove('trykk');
    boks.classList.add('folger'); await vent(4200);
    boks.classList.remove('folger'); await vent(900);
  }
}
function dashboardPage(q) {
  document.title = 'Kløver Dashboard';
  V.innerHTML = `
  ${pdTopp({
    merke: `<span class="dm-lm">${KS_LOGO}</span>Kløver Dashboard`,
    h1: '<span>Hele næringslivet,</span><br><span>i ett dashboard.</span>',
    lead: 'Regnskap, roller, eiere, kunder og kundekontroll for alle norske selskaper, i nettleseren. Søk, lag lister og følg selskapene du jobber med.',
    cta: `${proevKnapp()}<a class="btn ghost lg" href="${DASHBOARD}/">${innTekst('Logg inn', 'Åpne dashboardet')}</a>`,
    bilde: dmBilde(),
  })}

  <section class="sec" id="innhold"><div class="wrap">
    <h2 class="h2 rv">Alt om alle selskaper.<br><span class="mut2">Uten å lete.</span></h2>
    <div class="pd-b">
      <div class="pd-k pd-stor rv">
        <div class="pd-kt">${pdIk('segmentering')}<h3>Segmentering</h3><p>Finn alle virksomheter etter bransje, sted, størrelse og resultat, og lagre filtrene du bruker ofte.</p></div>
        ${pdSeg()}
      </div>
      <div class="pd-k rv">
        <div class="pd-kt">${pdIk('kundekontroll')}<h3>Kundekontroll</h3><p>Grunnlaget for KYC og hvitvasking i ett oppslag.</p></div>
        ${pdHaker(['Roller og signatur', 'Endelige eiere over 25 %', 'Sjekk mot sanksjonslistene', 'Rapporten lagret i fem år'])}
      </div>
      <div class="pd-k rv">
        <div class="pd-kt">${pdIk('overvaking')}<h3>Overvåking</h3><p>Følg selskapene du jobber med, og få vite hva som har endret seg.</p></div>
        <div class="pd-folg" aria-hidden="true">
          <span class="pd-fk"><span class="pd-fa">${ic('pluss')}Følg selskapet</span><span class="pd-fb">${ic('check')}Følger</span></span>
          <span class="pd-epost">${ic('mail')}<span><b>Endringer i selskapene du følger</b><small>Roller, adresse, regnskap og konkurs</small></span></span>
        </div>
      </div>
    </div>
    <div class="pd-vg">${KDP_VERKTOY.map(([k, t, d]) => `<div class="pd-v rv">${pdIk(k)}<h3>${t}</h3><p>${d}</p></div>`).join('')}</div>
  </div></section>

  <section class="sec" id="for"><div class="wrap">
    <h2 class="h2 rv">For deg som jobber<br><span class="mut2">med norske selskaper.</span></h2>
    <div class="pd-fg">${KDP_FOR.map(([k, t, l]) => `<div class="pd-f rv">${pdIk(k)}<h3>${t}</h3><ul>${l.map(x => `<li><span class="hk">${ic('check')}</span><span>${x}</span></li>`).join('')}</ul></div>`).join('')}</div>
  </div></section>

  <section class="sec" id="claude"><div class="wrap">
    <h2 class="h2 rv">Dashboardet og Claude.<br><span class="mut2">Samme tall, to måter.</span></h2>
    <p class="lead rv pd-ingress">Abonnementet gir deg både Kløver Dashboard og Kløver MCP for Claude. Selskapene du følger, er de samme begge steder.</p>
    <div class="pd-to">
      <div class="pd-tk rv"><span class="dm-lm pd-tl">${KS_LOGO}</span><h3>Kløver Dashboard</h3><p>Når du vil se, bla og følge med. Alt er klikkbart, og du trenger ikke vite hva du skal spørre om.</p></div>
      <a class="pd-tk pd-tk-m rv" href="#/claude"><span class="pd-tl">${CLAUDE_LOGO}</span><h3>Kløver MCP for Claude</h3><p>Når du vil spørre med vanlige ord, sammenligne selskaper og lage rapporter med tallene.</p><span class="lnk">Les mer ${ic('arrow')}</span></a>
    </div>
  </div></section>

  ${pkOversikt({ under: 'Begge produktene i alle.', lead: 'Alle pakkene gir deg Kløver Dashboard og Kløver MCP for Claude. Nettsiden kloverdata.no er fortsatt gratis for alle.' })}

  <section class="sec" id="faq"><div class="wrap cl-fg">
    <div><h2 class="h2 rv">Lurer du<br><span class="mut2">på noe?</span></h2></div>
    <div class="cl-faq">${KDP_FAQ.map(([sp, sv]) => `<details class="rv"><summary>${sp}${ic('down')}</summary><p>${sv}</p></details>`).join('')}</div>
  </div></section>

  ${kigSlutt()}`;
  kigSok();
  dmStart();
  pdSegStart();
  pdFolgStart();
  pdHakeLoop($('.pd-haker'), pdVent($('.pd-haker')));
  requestAnimationFrame(() => $$('.abo-seg', V).forEach(thumb));
  if (q?.get('til')) rullTil(q.get('til'), false);
  onV('click', kjopKlikk);
}

// ---------- Priser: tre pakker ----------
// Basis er det Kløver har i dag, til dagens pris. Pro er det vi bygger nå (PEP, kundekontrollrapport, alle kundene til
// regnskapsselskaper og revisorer, eksport). Max er kreditt, pant og Norden, som krever avtaler, og har venteliste til avtalene er på plass.
// Pakkekonstantene (PRO_KLAR, PAKKE_PRIS, pkTekst, KOMMER, ikonene) står ved abonnementet lenger opp, fordi pakkevalget (velgPakke) bruker dem.
// VENTELISTE_API: adressen ventelisten sender { epost, pakke, behov, annet } til (mcp/src/venteliste.js). Påmeldingen lagres i
// klover-mcp, og Kløver får en e-post til kontakt@kloverdata.no. Lokalt: klover-mcp med «npm run dev» i mcp/ (port 8788).
const VENTELISTE_API = LOCAL ? 'http://localhost:8788/venteliste' : 'https://klover-mcp.klover.workers.dev/venteliste';
// Tilbudet til Pro-kundene, i kortene for Pro og Max, i spørsmål og svar og etter påmeldingen til ventelisten for Max
const MAX_GAVE_TEKST = 'Har du hatt Pro i minst én måned når Max kommer, får du de tre første månedene av Max gratis.';
const PK_IK_BASIS = KD_IKON;
const PK_BASIS = ['Kløver Dashboard og Kløver MCP for Claude', 'Regnskap, roller, eiere og konsern for alle norske selskaper', 'Segmentering og topplister', 'Sanksjonssjekk og grunnlag for kundekontroll', 'Kundelistene til alle regnskapsførere', 'Følg opptil 200 selskaper', '1 bruker'];
const PK_PRO = ['Kundekontrollrapport som lagres i 5 år, også fra Claude', 'Sjekk av politisk eksponerte personer (PEP)', 'Følg alle kundene til regnskapsselskaper og revisorer automatisk', 'Følg opptil 2 000 selskaper', 'E-post hver dag eller uke med det som har endret seg', 'Eksport til Excel og CSV', 'Firmarapport som PDF', 'Alle norske anbud fra Doffin', '3 brukere'];
// Regnskap i Claude (Max): Kløver Regnskap, et eget regnskapsprogram som Claude jobber i. Punktet kan foldes ut, så
// Max ikke blir høyere enn de andre kortene. At Kløver virker sammen med Tripletex, PowerOffice og Visma sine egne
// koblinger til Claude, gjelder alle pakkene og står i spørsmål og svar.
const RK_MODULER = [
  ['Kjøp og kvitteringer', 'ta bilde, så fyller Claude ut leverandør, beløp, mva. og konto'],
  ['Faktura og tilbud', 'EHF og e-post med KID og purring, og tilbud kunden kan godta'],
  ['Bank', 'avstemming mot kontoutskriften'],
  ['Mva. og skattemelding', 'ferdig utfylt og sendt rett til Skatteetaten'],
  ['Årsoppgjør', 'årsregnskap og skattemelding med en sjekkliste'],
  ['Lønn og a-melding', 'skattetrekk, feriepenger og arbeidsgiveravgift regnet ut'],
  ['Kjørebok', 'kilometerne regnet ut fra kartet'],
  ['Timeføring', 'stoppeklokke og timelister som blir faktura'],
  ['Prosjekter', 'inntekter, kostnader og timer per oppdrag'],
  ['Varelager', 'varer og lagerverdi'],
  ['Avskrivninger', 'driftsmidler avskrevet riktig hvert år'],
  ['Verdipapirer', 'aksjer og fond med fritaksmetoden'],
  ['Rapporter', 'resultat, saldobalanse og hovedbok'],
];
const RK_EGEN = { t: 'Kløver Regnskap: eget regnskapsprogram i Claude', apne: `<p>Alt kundene trenger i ett program, for enkeltpersonforetak og AS. Claude gjør jobben, og dere godkjenner før noe blir bokført.</p>
  <ul class="rk-l">${RK_MODULER.map(([n, t]) => `<li><b>${n}</b>: ${t}</li>`).join('')}</ul>`,
  // med: det andre som hører til regnskapet, i samme ramme på kortet
  med: ['Alle kundene i én innlogging, med ett prosjekt per kunde i Claude'], under: () => pkKunder() };
// Grensen for antall kunder i Kløver Regnskap: snittet for de godkjente regnskapsforetakene er 168 kunder, medianen 64
// (rollene i Enhetsregisteret, desember 2026). 100 er med i Max, og hver påbegynte 100 over det koster RK_PER_100 i måneden.
const RK_KUNDER = '100', RK_PER_100 = '490';
// Velgeren for antall kunder, under Kløver Regnskap i listen på Max-kortet: 10 opp eller ned med knappene (hold inne for å telle videre), piltastene i
// feltet, eller skriv tallet. Prisen er Max med 100 kunder pluss RK_PER_100 for hver påbegynte 100 over det. Med årlig
// betaling er hver 100 til 12 × 490 kr med samme rabatt som Max (rundt 20 %), så «Spar 20 %» stemmer også med flere kunder.
const RK_PER_100_AAR = '4 690';
const KUNDER_MIN = 10, KUNDER_MAKS = 5000;
let maxKunder = Number(RK_KUNDER);
const tallAv = t => Number(String(t).replace(/\D/g, ''));
const maxEkstra = (k = maxKunder) => Math.max(0, Math.ceil((k - Number(RK_KUNDER)) / Number(RK_KUNDER)));
const maxPer100 = () => (aboValg === 'aar' ? RK_PER_100_AAR : RK_PER_100);
const maxPris = (k = maxKunder) => nf.format(tallAv(PAKKE_PRIS[aboValg].max) + maxEkstra(k) * tallAv(maxPer100()));
const maxKunderTekst = (k = maxKunder) => {
  const n = maxEkstra(k);
  const t = n ? `Plass til ${nf.format(Number(RK_KUNDER) * (n + 1))} kunder: ${PAKKE_PRIS[aboValg].max} kr + ${n} × ${maxPer100()} kr.` : `${RK_KUNDER} kunder er med i prisen. ${maxPer100()} kr i ${aboValg === 'aar' ? 'året' : 'måneden'} per ${RK_KUNDER} til.`;
  return k >= KUNDER_MAKS ? `${t} Har dere flere, skriv til ${epost()}.` : t;
};
const pkKunder = () => `<div class="pk-ku">
  <div class="pk-ku-r">
    <span class="pk-ku-l">Antall kunder</span>
    <div class="pk-ku-s" role="group" aria-label="Antall kunder i Kløver Regnskap">
      <button type="button" data-kunder="-10" aria-label="10 færre kunder"${maxKunder <= KUNDER_MIN ? ' disabled' : ''}>${ic('minus')}</button>
      <input type="text" inputmode="numeric" autocomplete="off" value="${nf.format(maxKunder)}" data-kunder-inn aria-label="Antall kunder">
      <button type="button" data-kunder="10" aria-label="10 flere kunder"${maxKunder >= KUNDER_MAKS ? ' disabled' : ''}>${ic('pluss')}</button>
    </div>
  </div>
  <p class="pk-ku-f" data-kunder-f aria-live="polite">${maxKunderTekst()}</p>
</div>`;
// felt: skriv tallet tilbake i feltet (ikke mens kunden skriver i det)
function maxOppdater(felt = true) {
  if (felt) $$('[data-kunder-inn]').forEach(i => { i.value = nf.format(maxKunder); });
  $$('[data-max-pris]').forEach(el => { el.textContent = maxPris(); });
  $$('[data-kunder-f]').forEach(el => { el.innerHTML = maxKunderTekst(); });
  $$('[data-kunder]').forEach(b => { b.disabled = Number(b.dataset.kunder) < 0 ? maxKunder <= KUNDER_MIN : maxKunder >= KUNDER_MAKS; });
}
function settKunder(k, felt = true) {
  maxKunder = Math.min(KUNDER_MAKS, Math.max(KUNDER_MIN, Math.round(k) || KUNDER_MIN));
  maxOppdater(felt);
}
// Et steg går til neste tall som kan deles på 10, så 135 blir 140 eller 130
const kunderSteg = d => settKunder(d > 0 ? Math.floor(maxKunder / 10) * 10 + 10 : Math.ceil(maxKunder / 10) * 10 - 10);
let kunderHold = null;
const kunderStopp = () => { clearTimeout(kunderHold); clearInterval(kunderHold); kunderHold = null; };
// Mus og berøring: ett steg med en gang, og flere så lenge knappen holdes inne. Tastaturet gir et klikk uten detail.
document.addEventListener('pointerdown', e => {
  const b = e.target.closest?.('[data-kunder]');
  if (!b || b.disabled || e.button !== 0) return;
  const d = Number(b.dataset.kunder);
  kunderStopp(); kunderSteg(d);
  kunderHold = setTimeout(() => { kunderHold = setInterval(() => { kunderSteg(d); if (b.disabled) kunderStopp(); }, 70); }, 450);
});
['pointerup', 'pointercancel'].forEach(t => document.addEventListener(t, kunderStopp));
window.addEventListener('blur', kunderStopp);
document.addEventListener('click', e => { const b = e.target.closest?.('[data-kunder]'); if (b && e.detail === 0) kunderSteg(Number(b.dataset.kunder)); });
document.addEventListener('input', e => { if (e.target.matches?.('[data-kunder-inn]') && tallAv(e.target.value)) settKunder(tallAv(e.target.value), false); });
document.addEventListener('change', e => { if (e.target.matches?.('[data-kunder-inn]')) settKunder(tallAv(e.target.value) || maxKunder); });
document.addEventListener('keydown', e => {
  if (!e.target.matches?.('[data-kunder-inn]')) return;
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); kunderSteg(e.key === 'ArrowUp' ? 10 : -10); }
  else if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); }
});
const PK_MAX = [RK_EGEN, 'Kredittvurdering og anbefalt kredittramme', 'Betalingsanmerkninger, også for enkeltpersonforetak', 'Pant og heftelser fra Løsøreregisteret', 'Varsel når kredittverdigheten til en kunde endres', 'Selskaper i Sverige, Danmark og Finland', 'Følg opptil 10 000 selskaper', '10 brukere og fast kontaktperson'];
// Sammenligningen: 1 = med, 0 = ikke med, tekst = hvor mye
const PK_SAML = [
  ['Oppslag og data', [['Regnskap, roller, eiere og konsern', 1, 1, 1], ['Segmentering og topplister', 1, 1, 1], ['Kundelistene til alle regnskapsførere', 1, 1, 1], ['Kløver MCP for Claude', 1, 1, 1]]],
  ['Kundekontroll', [['Sanksjonssjekk (EU, FN, Storbritannia, USA)', 1, 1, 1], ['Sjekk av politisk eksponerte personer (PEP)', 0, 1, 1], ['Kundekontrollrapport som lagres i 5 år', 0, 1, 1]]],
  ['Følge med', [['Selskaper du kan følge', '200', '2 000', '10 000'], ['Alle kundene til regnskapsselskaper og revisorer følges automatisk', 0, 1, 1], ['E-post med endringer', 0, 'Hver uke', 'Hver dag']]],
  ['Salg og rapporter', [['Eksport til Excel og CSV', 0, 1, 1], ['Offentlige anbud over EØS-terskelverdiene', 1, 1, 1], ['Alle norske anbud fra Doffin', 0, 1, 1], ['Firmarapport og sammenligning som PDF', 0, 1, 1]]],
  ['Regnskap i Claude', [['Kløver Regnskap: eget regnskapsprogram i Claude', 0, 0, 1], ['Kvitteringer, faktura, bank, mva., årsoppgjør og lønn', 0, 0, 1],
    ['Dere godkjenner før noe blir bokført', 0, 0, 1], ['Alle kundene i én innlogging', 0, 0, 1], ['Kunder med i pakken', 0, 0, RK_KUNDER],
    [`Per ${RK_KUNDER} kunder til`, 0, 0, `${RK_PER_100} kr/mnd.`]]],
  ['Kreditt', [['Kredittvurdering og anbefalt kredittramme', 0, 0, 1], ['Betalingsanmerkninger', 0, 0, 1], ['Pant og heftelser fra Løsøreregisteret', 0, 0, 1]]],
  ['Norden', [['Selskaper i Sverige, Danmark og Finland', 0, 0, 1]]],
  ['Konto', [['Brukere', '1', '3', '10'], ['Fast kontaktperson', 0, 0, 1]]],
];
const RK_FAQ_ANTALL = ['Hvor mange kunder kan vi føre regnskap for med Max?', `${RK_KUNDER} kunder er med i Max. Har dere flere, koster det ${RK_PER_100} kr i måneden for hver påbegynte ${RK_KUNDER}. Med 150 kunder betaler dere altså 990 + ${RK_PER_100} = 1 480 kr i måneden. Bare kundene dere fører regnskap for i Kløver Regnskap, teller, og alle de 10 brukerne kan jobbe med alle kundene.`];
const RK_FAQ_INNLOGGING = ['Må vi logge inn og ut for hver kunde?', 'Nei. Alle kundene ligger i én innlogging. Gi hver kunde sitt eget prosjekt i Claude, så står kundene i sidefeltet, og Claude vet hvilken kunde du fører for. Du kan også spørre om alle kundene på en gang, for eksempel hvem som har bilag som venter før mva-fristen.'];
const PK_FAQ = [
  ['Kan jeg bytte pakke senere?', 'Ja. Du kan bytte pakke når du vil på kontosiden i Kløver Dashboard.'],
  ['Hva skjer når prøveperioden er over?', `Da starter abonnementet, og du betaler for pakken du valgte. Sier du opp før de ${PROEVE_DAGER} dagene er over, trekkes ingenting.`],
  ['Hvorfor er ikke Max klar?', 'Regnskap i Claude krever avtaler med regnskapsprogrammene, og kredittvurdering, betalingsanmerkninger og pant krever avtaler med dem som eier dataene. Vi jobber med avtalene nå, og ventelisten viser oss hva som er viktigst for deg.'],
  RK_FAQ_ANTALL,
  ['Får jeg Max gratis hvis jeg har Pro?', `Ja, i tre måneder. ${MAX_GAVE_TEKST} Etter det kan du fortsette med Max eller bytte tilbake til Pro.`],
  ['Virker Kløver sammen med regnskapsprogrammet vårt?', 'Ja, i alle pakkene. Tripletex, PowerOffice Go og Visma Business NXT har egne koblinger til Claude, og Fiken lager sin. Kobler dere til både regnskapsprogrammet og Kløver i Claude, gjør Claude jobben i regnskapsprogrammet, og Kløver legger til eiere, roller, regnskap for alle selskaper og kundekontroll. Vil dere ha alt i ett program, har Max sitt eget: Kløver Regnskap.'],
  ['Hvem har ansvaret når Claude fører regnskapet?', 'Det har dere, som i dag. Claude foreslår føringer, avstemminger og fakturaer, og ingenting blir bokført før dere har godkjent det. Den som fører regnskapet, har det samme ansvaret etter regnskapsførerloven og bokføringsloven som før.'],
  ['Hva koster det med mva.?', 'Prisene er uten mva. Mva. på 25 % kommer i tillegg, og du ser hele beløpet før du betaler.'],
  ['Skal flere i selskapet bruke Kløver?', 'Pro har tre brukere: du og to kolleger. Du inviterer dem med e-postadressen under Konto og abonnement i Kløver Dashboard. Dere deler overvåkingslisten, kundekontrollrapportene og de lagrede segmentene. Trenger dere flere, skriv til kontakt@kloverdata.no.'],
  DBA_FAQ,
];
// Ventelisten: samme vindu for Max og (til den er klar) Pro
const VL = {
  max: { navn: 'Max', ik: PK_IK_MAX, t: 'Max kommer i 2027', p: 'Vi jobber med avtalene om regnskapsprogram, kredittdata og pant. Står du på ventelisten, sier vi fra før alle andre, og du får 30 dager gratis.', behov: ['Regnskap i Claude', 'Kredittvurdering', 'Betalingsanmerkninger', 'Pant og heftelser', 'Selskaper i Norden'] },
  pro: { navn: 'Pro', ik: PK_IK_PRO, t: 'Pro kommer snart', p: 'Vi bygger PEP-sjekk, kundekontrollrapport og overvåking av alle kundene til regnskapsselskaper og revisorer. Står du på ventelisten, sier vi fra når Pro er klar, og du får 30 dager gratis.', behov: ['PEP-sjekk', 'Kundekontrollrapport', 'Overvåking av alle kundene', 'Eksport'] },
};
// ---------- Kløver Regnskap: eget regnskapsprogram i Claude, kommer i 2027 og blir med i Max ----------
// Ikonet: en kvittering, hvit strek på Rav-meshen
const RK_IKON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.5h12v17l-2.4-1.5-2.4 1.5-2.4-1.5-2.4 1.5L6 20.5z"/><path d="M9.5 8.5h5M9.5 12h5M9.5 15.5h3"/></svg>';
const rkLogo = () => `<span class="rk-lm">${RK_IKON}</span>`;
// Eksempelet: en kvittering blir et forslag til bilag, og knappen går fra «Godkjenn» til «Bokført».
// Kontoene er fra norsk standard kontoplan (NS 4102). Beløpet er bare et eksempel. Bare et bilde: skjermlesere hopper over det.
const RK_BILAG = [['6800', 'Kontorrekvisita', '1 000,00'], ['2710', 'Inngående mva. 25 %', '250,00'], ['1920', 'Bankinnskudd', '−1 250,00']];
const rkDemo = () => `<div class="rk-demo" aria-hidden="true">
  <div class="kb kb-du rk-du"><span class="rk-fil"><span class="rk-kv"><i></i><i></i><i></i></span><span><b>kvittering.jpg</b><small>Bilde</small></span></span>Bokfør denne.</div>
  <p class="kb kb-cl"><span class="kb-n">${CLAUDE_LOGO}Claude</span>Kontorrekvisita for 1 250 kr, med 25 % mva. Her er forslaget mitt.</p>
  <div class="rk-bilag">
    <div class="rk-bh">${rkLogo()}<span><small>Forslag til bilag</small><b>Kontorrekvisita</b></span></div>
    <div class="rk-rader">${RK_BILAG.map(([k, n, v]) => `<div class="rk-r"><span class="rk-konto num">${k}</span><span>${n}</span><span class="num">${v}</span></div>`).join('')}</div>
    <div class="rk-bk"><span class="rk-ok"><span class="a">Godkjenn</span><span class="b">${ic('check')}Bokført</span></span><span class="rk-endre">Endre</span></div>
  </div>
</div>`;
// «Godkjenn» trykkes, blir til «Bokført», og så begynner det på nytt. Står stille utenfor skjermen og for dem som har slått av bevegelse.
async function rkLoop(demo) {
  if (!demo) return;
  if (RM) { demo.classList.add('ok'); return; }
  const vent = pdVent(demo);
  for (;;) {
    await vent(2600); demo.classList.add('trykk');
    await vent(180); demo.classList.remove('trykk'); demo.classList.add('ok');
    await vent(3400); demo.classList.remove('ok');
  }
}
// Seksjonen på forsiden, på Rav-meshen. Uten eyebrow over overskriften: navnet og året står i teksten.
const RK_PUNKT = ['Kvitteringer og faktura', 'Bank og avstemming', 'Mva. og skattemelding', 'Lønn og a-melding', 'Årsoppgjør', 'Timer, prosjekter og kjørebok'];
const rkSeksjon = () => `<section class="sec rk-sec" id="regnskap"><div class="wrap"><div class="rk-p rv">
  <div class="rk-t">
    <h2 class="h2">Claude fører regnskapet.<br><span class="l2">Du godkjenner.</span></h2>
    <p>Kløver Regnskap kommer i 2027: et helt regnskapsprogram for enkeltpersonforetak og AS, laget for Claude. Ta bilde av kvitteringen, så fyller Claude ut leverandør, beløp, mva. og konto. Ingenting blir bokført før du har godkjent det.</p>
    <ul>${RK_PUNKT.map(t => `<li>${ic('check')}<span>${t}</span></li>`).join('')}</ul>
    <div class="rk-k"><button class="rk-btn" type="button" data-vl="max">Få beskjed</button><a class="rk-inn" href="#/regnskap">Les mer om Kløver Regnskap</a></div>
    <p class="rk-f">Med i Max. Står du på ventelisten, får du 30 dager gratis.</p>
  </div>
  <div class="rk-h">${rkDemo()}</div>
</div></div></section>`;
// Siden om Kløver Regnskap (#/regnskap)
const RK_STEG = [
  ['Send bilaget', 'Ta bilde av kvitteringen, eller send fakturaen på e‑post.'],
  ['Claude fører det', 'Claude fyller ut leverandør, beløp, mva. og konto, og avstemmer mot kontoutskriften.'],
  ['Du godkjenner', 'Du ser forslaget, endrer det du vil og godkjenner. Først da blir det bokført.'],
];
// Modulene i RK_MODULER, i tre grupper
const RK_GRUPPER = [
  ['dok', 'Bilag og bank', ['Kjøp og kvitteringer', 'Faktura og tilbud', 'Bank', 'Timeføring', 'Kjørebok']],
  ['kort', 'Lønn, mva. og skatt', ['Lønn og a-melding', 'Mva. og skattemelding', 'Avskrivninger', 'Verdipapirer']],
  ['graf', 'Oversikt og årsoppgjør', ['Prosjekter', 'Varelager', 'Rapporter', 'Årsoppgjør']],
];
// Alle kundene i én innlogging: Claude med ett prosjekt per kunde i sidefeltet. Prosjektet bytter av seg selv, og hver
// kunde får en ny oppgave: lønn, bilag, mva-melding, faktura og purring. Claude lager forslaget, og knappen går fra
// godkjenn til ferdig. Kundene, navnene og beløpene er bare et eksempel; kontoene er fra NS 4102. Bare et bilde: skjermlesere hopper over det.
// t = overskriften på kortet, a = knappen, b = knappen etter trykket.
const RK_PROSJEKTER = [
  { n: 'Snekkeren', f: 'AS', sp: 'Kjør ut 10 000 kr i lønn til Bjarne Andreassen.', sv: 'Bjarne får 7 000 kr utbetalt etter 30 % skattetrekk. Her er lønnskjøringen.',
    t: 'Lønnskjøring', a: 'Godkjenn', b: 'Utbetalt', r: [['5000', 'Lønn', '10 000,00'], ['2600', 'Forskuddstrekk', '−3 000,00'], ['1920', 'Bankinnskudd', '−7 000,00']] },
  { n: 'Frisøren', f: 'ENK', sp: 'Bokfør fakturaen fra grossisten.', sv: 'Hårprodukter for 2 400 kr. Her er forslaget.',
    t: 'Forslag til bilag', a: 'Godkjenn', b: 'Bokført', r: [['4300', 'Hårprodukter', '1 920,00'], ['2710', 'Inngående mva.', '480,00'], ['2400', 'Leverandørgjeld', '−2 400,00']] },
  { n: 'Kafeen', f: 'AS', sp: 'Lever mva-meldingen.', sv: '18 400 kr å betale for september og oktober. Her er meldingen.',
    t: 'Mva-melding', a: 'Send inn', b: 'Levert', r: [['2700', 'Utgående mva.', '24 960,00'], ['2710', 'Inngående mva.', '−6 560,00'], ['2740', 'Å betale', '18 400,00']] },
  { n: 'Rørleggeren', f: 'AS', sp: 'Send faktura til Hansen for badet, 15 000 kr pluss mva.', sv: '18 750 kr med mva., og forfall om 14 dager. Her er fakturaen.',
    t: 'Faktura', a: 'Send', b: 'Sendt', r: [['1500', 'Kundefordringer', '18 750,00'], ['3000', 'Salg', '−15 000,00'], ['2700', 'Utgående mva.', '−3 750,00']] },
  { n: 'Blomsterbutikken', f: 'ENK', sp: 'Send purring på fakturaene som ikke er betalt.', sv: 'To fakturaer har forfalt, til sammen 3 350 kr. Her er purringene.',
    t: 'Purringer', a: 'Send', b: 'Sendt', r: [['1018', 'Hotellet', '2 400,00'], ['1021', 'Restauranten', '950,00'], ['', 'Til sammen', '3 350,00']] },
];
// Harde mellomrom i tall, så «3 350 kr» ikke brytes over to linjer
const rkHel = t => t.replace(/(\d) (?=\d{3}\b)/g, '$1\u00a0').replace(/(\d) (kr|%)/g, '$1\u00a0$2');
const rkSamtale = k => `<p class="kb kb-du">${rkHel(k.sp)}</p>
  <p class="kb kb-cl"><span class="kb-n">${CLAUDE_LOGO}Claude</span>${rkHel(k.sv)}</p>
  <div class="rk-bilag rk-mini">
    <div class="rk-bh">${rkLogo()}<span><small>${k.t}</small><b>${k.n} ${k.f}</b></span></div>
    <div class="rk-rader">${k.r.map(([a, b, c]) => `<div class="rk-r"><span class="rk-konto num">${a}</span><span>${b}</span><span class="num">${rkHel(c)}</span></div>`).join('')}</div>
    <div class="rk-bk"><span class="rk-ok"><span class="a">${k.a}</span><span class="b">${ic('check')}${k.b}</span></span><span class="rk-endre">Endre</span></div>
  </div>`;
const rkVindu = () => `<div class="rk-vindu" aria-hidden="true">
  <div class="rk-side">
    <span class="rk-side-h">${CLAUDE_LOGO}Prosjekter</span>
    <ul>${RK_PROSJEKTER.map(({ n, f }, i) => `<li class="${i ? '' : 'on'}"><span class="rk-pi">${n[0]}</span><span class="rk-pn">${n}</span><small>${f}</small></li>`).join('')}</ul>
    <span class="rk-side-f">+ ${Number(RK_KUNDER) - RK_PROSJEKTER.length} kunder til</span>
  </div>
  <div class="rk-demo rk-chat ok">${rkSamtale(RK_PROSJEKTER[0])}</div>
</div>`;
// På mobil ligger kundene på én rad som tones ut til høyre. Raden glir slik at den aktive kunden står helt synlig.
function rkVisKunde(aktiv) {
  const ul = aktiv.parentElement, side = ul.parentElement;
  if (getComputedStyle(side).flexDirection !== 'row') { ul.style.transform = ''; return; }
  const fra = aktiv.getBoundingClientRect().left - ul.getBoundingClientRect().left;
  const x = Math.max(0, fra + aktiv.offsetWidth - (side.clientWidth * .8 - 10));
  ul.style.transform = x ? `translateX(${-Math.round(x)}px)` : '';
}
// Godkjenn, ferdig, og så neste kunde i sidefeltet. Står stille utenfor skjermen og for dem som har slått av bevegelse.
async function rkVinduLoop(v) {
  if (!v || RM) return;
  const chat = $('.rk-chat', v), li = $$('.rk-side li', v), vent = pdVent(v);
  chat.classList.remove('ok');
  for (let i = 0; ; ) {
    await vent(2400); chat.classList.add('trykk');
    await vent(180); chat.classList.remove('trykk'); chat.classList.add('ok');
    await vent(2200); chat.classList.add('bytt');
    await vent(320);
    i = (i + 1) % RK_PROSJEKTER.length;
    li.forEach((x, j) => x.classList.toggle('on', j === i));
    rkVisKunde(li[i]);
    chat.innerHTML = rkSamtale(RK_PROSJEKTER[i]); chat.classList.remove('ok', 'bytt');
  }
}
const RK_ALLE = [
  ['Ett prosjekt per kunde', 'Kundens navn og org.nr. står i prosjektet, så Claude fører alltid i riktig selskap.'],
  ['Kunden står på hvert forslag', 'Du ser hvilken kunde bilaget gjelder før du godkjenner.'],
  ['Spør om alle kundene', '«Hvem har bilag som venter før mva-fristen?» i en vanlig samtale.'],
  [`${RK_KUNDER} kunder er med i Max`, `Har dere flere, koster det ${RK_PER_100} kr i måneden per ${RK_KUNDER} til. Alle de 10 brukerne jobber med de samme kundene.`],
];
const RK_FAQ = [
  ['Når kommer Kløver Regnskap?', 'I 2027. Står du på ventelisten, sier vi fra før alle andre, og du får 30 dager gratis.'],
  ['Må jeg ha Max?', 'Ja. Kløver Regnskap er med i Max, sammen med alt i Pro, kredittvurdering, pant og selskaper i Norden.'],
  RK_FAQ_INNLOGGING,
  RK_FAQ_ANTALL,
  ['Kan vi fortsette med regnskapsprogrammet vi har?', 'Ja. Kløver virker sammen med regnskapsprogrammet dere har i dag, i alle pakkene. Kløver Regnskap er for dem som vil ha alt i ett program.'],
  PK_FAQ.find(x => x[0].startsWith('Hvem har ansvaret')),
];
function regnskapPage(q) {
  document.title = 'Kløver Regnskap – kommer i 2027';
  V.innerHTML = `
  <section class="ph ag-hero pd-hero rk-hero" id="start" aria-labelledby="h-pd"><div class="ag-felt" aria-hidden="true"></div><div class="wrap">
    <div class="ag-top">
      <div class="pd-merke">${rkLogo()}Kløver Regnskap<span class="rk-kommer">Kommer i 2027</span></div>
      <h1 class="h1 ag-h pd-h" id="h-pd"><span>Claude fører regnskapet.</span><br><span>Du godkjenner.</span></h1>
      <p class="lead ag-lead">Et helt regnskapsprogram for enkeltpersonforetak og AS, laget for Claude. Kvitteringer, faktura, bank, mva., lønn og årsoppgjør i ett program, og ingenting blir bokført før du har godkjent det.</p>
      <ul class="cl-ok ag-ok"><li>Med i Max</li><li>ENK og AS</li><li>Du godkjenner alt</li></ul>
      <div class="cl-cta ag-cta"><button class="btn solid lg" type="button" data-vl="max">Få beskjed</button><a class="btn ghost lg" href="#/priser">Se hva Max koster</a></div>
      <p class="cl-fine cl-samtykke">Står du på ventelisten, får du 30 dager gratis.</p>
    </div>
    <div class="rk-scene">${rkDemo()}</div>
  </div></section>

  <section class="sec" id="slik"><div class="wrap">
    <h2 class="h2 rv">Fra kvittering til bilag.<br><span class="mut2">I tre steg.</span></h2>
    <div class="rk-steg">${RK_STEG.map(([t, d], i) => `<div class="pd-v rv"><span class="rk-nr num">${i + 1}</span><h3>${t}</h3><p>${d}</p></div>`).join('')}</div>
  </div></section>

  <section class="sec" id="kunder"><div class="wrap rk-ak">
    <div class="rk-ak-t">
      <h2 class="h2 rv">Alle kundene.<br><span class="mut2">Én innlogging.</span></h2>
      <p class="rv">Gi hver kunde sitt eget prosjekt i Claude. Da står kundene i sidefeltet, og du bytter kunde med ett klikk, uten å logge inn og ut.</p>
      <ul class="rk-ak-l rv">${RK_ALLE.map(([t, d]) => `<li><span class="hk">${ic('check')}</span><span><b>${t}</b><small>${d}</small></span></li>`).join('')}</ul>
    </div>
    <div class="rk-ak-s rv">${rkVindu()}</div>
  </div></section>

  <section class="sec" id="moduler"><div class="wrap">
    <h2 class="h2 rv">Alt kundene trenger.<br><span class="mut2">I ett program.</span></h2>
    <div class="pd-fg rk-fg">${RK_GRUPPER.map(([i, t, l]) => `<div class="pd-f rv"><span class="pd-ik">${ic(i)}</span><h3>${t}</h3><ul>${l.map(n => { const d = RK_MODULER.find(x => x[0] === n)[1]; return `<li><span class="hk">${ic('check')}</span><span><b>${n}</b><small>${d[0].toUpperCase()}${d.slice(1)}.</small></span></li>`; }).join('')}</ul></div>`).join('')}</div>
  </div></section>

  <section class="sec" id="max"><div class="wrap"><div class="rk-p rk-max rv">
    <div class="rk-t">
      <div class="rk-merke"><span class="rk-max-ik">${PK_IK_MAX}</span>Max</div>
      <h2 class="h2">Med i Max.<br><span class="l2">Sammen med alt i Pro.</span></h2>
      <p>Max gir deg Kløver Regnskap, kredittvurdering, betalingsanmerkninger, pant og selskaper i Norden, i tillegg til alt i Pro. ${RK_KUNDER} kunder er med, og har dere flere, koster det ${RK_PER_100} kr i måneden per ${RK_KUNDER} til.</p>
      <div class="rk-k"><button class="rk-btn" type="button" data-vl="max">Få beskjed</button><a class="rk-inn" href="#/priser?til=sammenlign">Sammenlign pakkene</a></div>
    </div>
    <div class="rk-pris"><span>Planlagt pris</span><div><span class="num">${pkTekst('max')}</span> ${aboTekst('enhet')}</div><small>Eks. mva. ${RK_KUNDER} kunder er med.</small></div>
  </div></div></section>

  <section class="sec" id="faq"><div class="wrap cl-fg">
    <div><h2 class="h2 rv">Lurer du<br><span class="mut2">på noe?</span></h2></div>
    <div class="cl-faq">${RK_FAQ.map(([sp, sv]) => `<details class="rv"><summary>${sp}${ic('down')}</summary><p>${sv}</p></details>`).join('')}</div>
  </div></section>`;
  vlKoble();
  rkLoop($('.rk-scene .rk-demo', V));
  rkVinduLoop($('.rk-vindu', V));
  if (q?.get('til')) rullTil(q.get('til'), false);
}
// Rammen rundt kortet er den samme som på panelene øverst på forsiden (pn-lys, pn-mork og pn-krem)
const pkGave = g => `<div class="pk-gave"><span class="pk-gave-ik">${ic('gave')}</span><p><b>${g.t}</b>${g.p}</p></div>`;
const pkKort = ({ k, ramme, navn, ik, merke, tekst, over, pris, knapp, gave, lab, liste, fot }) => `<article class="pk pk-${k} ${ramme} rv"><div class="pk-in">
  <div class="pk-h"><span class="pk-ik">${ik}</span><h2>${navn}</h2>${merke ? `<span class="pk-merke">${merke}</span>` : ''}</div>
  <p class="pk-t">${tekst}</p>
  <div class="pk-pris"><span class="pk-over">${over}</span><div><span class="num">${pris}</span>${aboTekst('enhet')}</div><span class="pk-mva">Eks. mva.</span></div>
  ${knapp}
  ${gave ? pkGave(gave) : ''}
  <div class="pk-lab">${lab}</div>
  <ul>${liste.map(pkPunkt).join('')}</ul>
  <p class="pk-fot">${fot}</p>
</div></article>`;
// Pakkekortene på prissiden. De samme kortene står i pakkevalget (Basis og Pro) og i prisdelen på produktsidene.
const pkKortene = () => ({
  basis: pkKort({ k: 'basis', ramme: 'pn-lys', navn: 'Basis', ik: PK_IK_BASIS, tekst: 'For deg som vil slå opp selskaper, følge med og finne nye kunder.', over: '', pris: aboTekst('tall'),
      knapp: `<a class="btn solid lg" href="${kjopUrl()}" data-kjop>Prøv gratis i ${PROEVE_DAGER} dager ${ic('arrow')}</a>`, lab: 'Dette får du:', liste: PK_BASIS, fot: `${aboTekst('binding')}.` }),
  pro: pkKort({ k: 'pro', ramme: 'pn-mork', navn: 'Pro', ik: PK_IK_PRO, merke: 'For regnskapsførere', tekst: 'For deg som må kjenne kundene dine etter hvitvaskingsloven.', over: PRO_KLAR ? '' : 'Kommer snart', pris: pkTekst('pro'),
      knapp: PRO_KLAR ? `<a class="btn solid lg" href="${kjopUrl(aboValg, 'pro')}" data-kjop data-pakke="pro">Prøv gratis i ${PROEVE_DAGER} dager ${ic('arrow')}</a>` : '<button class="btn lg" type="button" data-vl="pro">Få beskjed når Pro er klar</button>',
      gave: { t: 'Max gratis i 3 måneder', p: MAX_GAVE_TEKST }, lab: 'Alt i Basis, og:', liste: PK_PRO, fot: 'Ingen binding. Bytt pakke når du vil.' }),
  max: pkKort({ k: 'max', ramme: 'pn-krem', navn: 'Max', ik: PK_IK_MAX, merke: 'Kommer i 2027', tekst: 'For regnskapsselskaper og revisorer som gjør jobben i Claude.', over: 'Planlagt pris', pris: `<span data-max-pris>${maxPris()}</span>`,
      knapp: '<button class="btn lg" type="button" data-vl="max">Sett meg på ventelisten</button>', gave: { t: '3 måneder gratis med Pro', p: 'Har du hatt Pro i minst én måned når Max kommer, får du de tre første månedene gratis.' }, lab: 'Alt i Pro, og:', liste: PK_MAX, fot: 'Du får beskjed først, og 30 dager gratis når den er klar.' }),
});
const pkCelle = v => (v === 1 ? `${ic('check')}<span class="sr">Med</span>` : v === 0 ? '<span class="pk-nei" aria-hidden="true">–</span><span class="sr">Ikke med</span>'
  : v?.kommer ? `${v.t ? `${v.t} ` : ''}${KOMMER_MERKE}` : v);
// Pakkene på mobil og nettbrett (.pk-g og .po-g, se route): kortene ligger ved siden av hverandre og blas sidelengs, som
// panelene øverst på forsiden (.pn-row). Over kortene står samme kontroll som faktakortene på selskapssiden (.ins-ctl):
// en strek som viser hvor du er, «1 / 3» og piler. Første gang kortene vises, dytter de seg litt til siden, så det er
// tydelig at det er flere. På pc står kortene i rad, og kontrollen er skjult (CSS).
function karusell(g) {
  const kort = [...g.children], n = kort.length;
  if (n < 2) return;
  const ctl = document.createElement('div');
  ctl.className = 'ins-ctl kar-ctl';
  ctl.innerHTML = `<div class="trk" aria-hidden="true"><i></i></div><span class="muted num kar-n"></span>
    <button class="rbtn" type="button" data-kar="-1" aria-label="Forrige pakke">${ic('left')}</button><button class="rbtn" type="button" data-kar="1" aria-label="Neste pakke">${ic('right')}</button>`;
  g.before(ctl);
  const bar = $('.trk i', ctl), tall = $('.kar-n', ctl), [forrige, neste] = $$('.rbtn', ctl);
  const steg = () => kort[1].offsetLeft - kort[0].offsetLeft || 1;
  const blas = () => g.scrollWidth > g.clientWidth + 4;
  const upd = () => {
    const s = steg(), slutt = g.scrollLeft + g.clientWidth >= g.scrollWidth - 4;
    const i = slutt ? n - 1 : Math.min(n - 1, Math.round(g.scrollLeft / s)), b = Math.min(n, Math.max(1, Math.round(g.clientWidth / s))) / n * 100;
    tall.textContent = `${i + 1} / ${n}`;
    bar.style.width = `${b}%`; bar.style.left = `${slutt ? 100 - b : Math.min(100 - b, i / n * 100)}%`;
    forrige.disabled = g.scrollLeft < 4; neste.disabled = slutt;
  };
  g.addEventListener('scroll', () => requestAnimationFrame(upd), { passive: true });
  ctl.addEventListener('click', e => { const b = e.target.closest('[data-kar]'); if (b) g.scrollBy({ left: +b.dataset.kar * steg(), behavior: RM ? 'auto' : 'smooth' }); });
  addEventListener('resize', upd, { signal: pageAC.signal });
  upd();
  // Kortene som ligger utenfor til høyre, kommer fram sammen med det første (ellers står de tomme til man blar dit)
  const o = new IntersectionObserver(es => {
    if (!es[0].isIntersecting) return;
    o.disconnect();
    if (!blas()) return;
    kort.forEach(k => k.classList.add('in'));
    if (!RM && g.scrollLeft < 4) g.classList.add('kar-dytt');
  }, { threshold: .3 });
  o.observe(g);
  pageAC.signal.addEventListener('abort', () => o.disconnect());
}
function vlSkjema(pk) {
  const v = VL[pk];
  return `<form class="vl-f" novalidate data-pakke="${pk}">
    <button class="vl-x" type="button" data-vl-lukk aria-label="Lukk">${ic('x')}</button>
    <span class="pk-ik">${v.ik}</span>
    <div><h2 id="vl-t">${v.t}</h2><p>${v.p}</p></div>
    <div class="vl-felt"><label for="vl-epost">E-post</label><input id="vl-epost" name="epost" type="email" autocomplete="email" placeholder="navn@firma.no" aria-describedby="vl-feil"><p class="vl-feil" id="vl-feil" role="alert"></p></div>
    <fieldset><legend>Hva trenger du mest? <span>Valgfritt</span></legend><div class="vl-chips">${[...v.behov, 'Annet'].map(b => `<label class="vl-chip"><input type="checkbox" name="behov" value="${b}"${b === 'Annet' ? ' data-annet aria-controls="vl-annet-f" aria-expanded="false"' : ''}><span>${b}</span></label>`).join('')}</div>
      <div class="vl-felt vl-annet" id="vl-annet-f" hidden><label for="vl-annet">Hva annet trenger du?</label><textarea id="vl-annet" name="annet" rows="3" maxlength="500" placeholder="Skriv kort hva du ønsker deg"></textarea></div></fieldset>
    <button class="btn solid lg" type="submit">Sett meg på listen</button>
    <p class="vl-fine">Vi bruker e-posten bare til å si fra om ${v.navn}, og du kan melde deg av når du vil. <a class="pv-lenke" href="#/personvern">Les om personvern</a></p>
  </form>`;
}
function vlTakk(pk, adr) {
  const mellom = PRO_KLAR && pk === 'max' ? 'Pro' : 'Basis';
  const pakke = mellom === 'Pro' ? 'pro' : '';
  return `<div class="vl-f">
    <button class="vl-x" type="button" data-vl-lukk aria-label="Lukk">${ic('x')}</button>
    <span class="vl-ok">${ic('check')}</span>
    <div><h2 id="vl-t" tabindex="-1">Du står på listen</h2><p>Vi sender en e-post til <b>${esc(adr)}</b> når ${VL[pk].navn} er klar.</p></div>
    <p>I mellomtiden kan du prøve ${mellom} gratis i ${PROEVE_DAGER} dager.${mellom === 'Pro' ? ` ${MAX_GAVE_TEKST}` : ''}</p>
    <div class="vl-knapper"><a class="btn solid lg" href="${kjopUrl(aboValg, pakke)}" data-kjop data-pakke="${pakke}">Prøv ${mellom} gratis</a><button class="btn lg" type="button" data-vl-lukk>Lukk</button></div>
  </div>`;
}
function priserPage(q) {
  document.title = 'Priser – Kløver';
  const kort = Object.values(pkKortene());
  V.innerHTML = `
  <section class="ph pk-hero" id="start"><div class="wrap">
    <div class="lab nl">Priser</div>
    <h1 class="h1 pk-h1">Velg pakken<br>som passer deg.</h1>
    <p class="lead">Alle pakkene gir deg Kløver Dashboard og Kløver&nbsp;MCP for Claude. De første ${PROEVE_DAGER} dagene er gratis.</p>
    <div class="pk-bryter">${aboBryter()}</div>
  </div></section>

  <section class="sec pk-sec"><div class="wrap">
    <div class="pk-g">${kort.join('')}</div>
    <p class="pk-note">Prisene er uten mva. Mva. på 25 % kommer i tillegg.<br>${KJOP_VILKAR}</p>
  </div></section>

  <section class="sec alt" id="sammenlign"><div class="wrap">
    <div class="lab">Sammenlign pakkene</div>
    <h2 class="h2 rv">Hva som er med<br><span class="mut2">i hver pakke.</span></h2>
    <div class="pk-tab-w rv"><table class="pk-tab">
      <thead><tr><th scope="col"><span class="sr">Funksjon</span></th>
        <th scope="col">Basis<small>${aboTekst('tall')} ${aboTekst('enhet')}</small></th>
        <th scope="col">Pro<small>${pkTekst('pro')} ${aboTekst('enhet')}</small></th>
        <th scope="col">Max<small>Kommer i 2027</small></th></tr></thead>
      ${PK_SAML.map(([g, rader]) => `<tbody><tr class="pk-gr"><th scope="colgroup" colspan="4">${g}</th></tr>${rader.map(([t, ...c]) => `<tr><th scope="row">${t}</th>${c.map(v => `<td>${pkCelle(v)}</td>`).join('')}</tr>`).join('')}</tbody>`).join('')}
    </table></div>
  </div></section>

  <section class="sec" id="faq"><div class="wrap cl-fg">
    <div><div class="lab">Spørsmål og svar</div><h2 class="h2 rv">Lurer du<br><span class="mut2">på noe?</span></h2></div>
    <div class="cl-faq">${PK_FAQ.map(([sp, sv]) => `<details class="rv"><summary>${sp}${ic('down')}</summary><p>${sv}</p></details>`).join('')}</div>
  </div></section>
  <dialog class="vl" id="vl" aria-labelledby="vl-t"></dialog>`;
  requestAnimationFrame(() => $$('.abo-seg', V).forEach(thumb));
  if (q?.get('til')) rullTil(q.get('til'), false);
  vlKoble();
}

// Ventelisten: vinduet som knappene med data-vl åpner. Det samme vinduet brukes på prissiden, forsiden og siden om
// Kløver Regnskap. Ligger det ikke et <dialog id="vl"> på siden fra før, legges det til nederst.
function vlKoble() {
  if (!$('#vl', V)) V.insertAdjacentHTML('beforeend', '<dialog class="vl" id="vl" aria-labelledby="vl-t"></dialog>');
  const dlg = $('#vl', V);
  onV('click', e => {
    if (kjopKlikk(e)) return;
    const b = e.target.closest('[data-vl]');
    if (b) {
      dlg.innerHTML = vlSkjema(b.dataset.vl);
      dlg.showModal();
      if (matchMedia('(pointer: fine)').matches) $('#vl-epost', dlg).focus();
      return;
    }
    // Lukk med krysset, «Lukk» eller et trykk utenfor vinduet (selve dialog-elementet er bare kanten rundt innholdet)
    if (e.target.closest('[data-vl-lukk]') || e.target === dlg) dlg.close();
  });
  // «Annet» viser fritekstfeltet
  onV('change', e => {
    const a = e.target.closest('[data-annet]');
    if (!a) return;
    const felt = $('#vl-annet-f', dlg);
    felt.hidden = !a.checked;
    a.setAttribute('aria-expanded', a.checked);
    if (a.checked) $('#vl-annet', dlg).focus();
  });
  // Feilmeldingen forsvinner så snart man retter adressen
  onV('input', e => { if (e.target.id !== 'vl-epost') return; e.target.removeAttribute('aria-invalid'); $('#vl-feil', dlg).textContent = ''; });
  onV('submit', async e => {
    const f = e.target.closest('.vl-f');
    if (!f) return;
    e.preventDefault();
    const inn = f.elements.epost, feil = $('#vl-feil', f), adr = inn.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adr)) { feil.textContent = 'Skriv inn en gyldig e-postadresse.'; inn.setAttribute('aria-invalid', 'true'); inn.focus(); return; }
    inn.removeAttribute('aria-invalid'); feil.textContent = '';
    const behov = [...f.querySelectorAll('[name=behov]:checked')].map(x => x.value);
    const annet = behov.includes('Annet') ? f.elements.annet.value.trim().slice(0, 500) : '';
    const knapp = f.querySelector('[type=submit]');
    if (knapp.disabled) return;
    knapp.disabled = true; knapp.textContent = 'Sender …';
    // Feilmeldingen fra ventelisten (på norsk) vises som den er; ellers (nettet er nede) en generell melding
    let melding = '';
    try {
      const r = await fetch(VENTELISTE_API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ epost: adr, pakke: f.dataset.pakke, behov, annet }) });
      if (!r.ok) { melding = (await r.json().catch(() => null))?.feil || ''; throw new Error(r.status); }
    } catch {
      feil.textContent = melding || `Noe gikk galt. Prøv igjen om litt, eller skriv til ${PERSONVERN_EPOST}.`;
      knapp.disabled = false; knapp.textContent = 'Sett meg på listen';
      return;
    }
    dlg.innerHTML = vlTakk(f.dataset.pakke, adr);
    $('#vl-t', dlg).focus();
  });
}

// ---------- Juridiske sider: personvern, vilkår for bruk og angrerett ----------
// Se dokumenter/interesseavveining.md (lokalt) for vurderingen bak personvernteksten. Tekstene bør gjennomgås av en jurist.
const PERSONVERN_EPOST = 'kontakt@kloverdata.no', PERSONVERN_MAILTO = 'mailto:kontakt@kloverdata.no';
const JUR_OPPDATERT = '21. desember 2026';
const KLOVER_SELSKAP = 'Pesom Holding AS (org.nr 923 729 674)';
const KLOVER_ADRESSE = 'Agathe Grøndahls gate 46, 0478 Oslo';
const epost = () => `<a class="lnk" href="${PERSONVERN_MAILTO}">${esc(PERSONVERN_EPOST)}</a>`;
const jSec = (h, body) => `<section class="pv-s"><h2>${h}</h2>${body}</section>`;
function juridiskSide({ tittel, lab, h1, lead, deler, dato = JUR_OPPDATERT }) {
  document.title = `${tittel} – Kløver`;
  V.innerHTML = `
  <section class="ph"><canvas class="field" aria-hidden="true"></canvas><div class="wrap"><div class="lab nl">${lab}</div>
    <h1 class="h1" style="font-size:clamp(36px,5.22vw,79.2px)">${h1}</h1>
    <p class="lead" style="margin-top:22px">${lead}</p></div></section>
  <section class="sec" style="padding-top:30px"><div class="wrap pv">
    ${deler.join('')}
    <p class="pv-dato">Sist oppdatert ${dato}.</p>
  </div></section>`;
  starField($('.ph .field'), { mode: 'breathe', sp: 11 });
}

function privacy() {
  juridiskSide({
    tittel: 'Personvern', lab: 'Personvern', h1: 'Personvern&shy;erklæring',
    lead: 'Slik behandler Kløver personopplysninger: om personer som eier aksjer eller har roller i norske selskaper, og om deg som kjøper abonnementet Kløver.',
    deler: [
      jSec('Hvem er ansvarlig', `<p>${KLOVER_SELSKAP}, ${KLOVER_ADRESSE}, er behandlingsansvarlig for personopplysningene på Kløver. Spørsmål om personvern sender du til ${epost()} eller i brev til adressen over.</p>
        <p>Unntaket er kundekontrollrapportene kundene lagrer i Kløver Dashboard eller fra Claude. For opplysningene i dem er kunden behandlingsansvarlig, og Kløver er databehandler etter <a class="lnk" href="#/databehandleravtale">databehandleravtalen</a>.</p>`),
      jSec('Opplysninger om personer i registrene', `<p>For personer som eier aksjer i norske aksjeselskaper viser vi navn, fødselsår, poststed, antall aksjer, eierandel og endringen fra året før. Eierandeler gjennom holdingselskaper regnes ut fra de samme opplysningene.</p>
        <p>Topplisten over personlige holdingselskaper viser holdingselskaper der én person eier minst halvparten, med eierens navn, fødselsår og eierandel og holdingselskapets egne tall fra regnskapet. Den viser ikke hva personen eier til sammen.</p>
        <p>For personer med roller i selskaper, som styremedlem eller daglig leder, viser vi navn, fødselsår og rolle.</p>
        <p>Vi viser ikke adresse, postnummer, fødselsdato eller fødselsnummer. Det samme gjelder i Kløver MCP for Claude og Kløver Dashboard.</p>`),
      jSec('Hvor opplysningene kommer fra', `<p>Eieropplysningene kommer fra aksjonærregisteret hos Skatteetaten, og gjelder eierskap per 31. desember hvert år. Aksjeeierboken er offentlig, og Skatteetaten gjør opplysningene tilgjengelige for alle.</p>
        <p>Roller, selskapsopplysninger, kontaktinformasjon og regnskap kommer fra Brønnøysundregistrene (åpne data, NLOD). Selskapssiden viser e-post og telefon slik virksomheten har registrert dem i Enhetsregisteret, også for enkeltpersonforetak. Segmenteringen viser bare om en virksomhet har registrert telefon eller e-post, ikke selve opplysningene. Kløver MCP for Claude og Kløver Dashboard bruker i tillegg sanksjonslistene til EU, Storbritannia og USA, som kan inneholde navn og fødselsår på personer som er oppført der. EU-listen har også personene på FNs sanksjonsliste.</p>
        <p>Med Pro bruker Kløver MCP for Claude og Kløver Dashboard også en liste over personer i stillinger som gir status som politisk eksponert person (PEP), etter forskriften fra Finansdepartementet: blant andre regjeringen, statssekretærene, stortingsrepresentantene, sentralstyrene i partiene på Stortinget og ledere og styremedlemmer i statlige organer forskriften nevner. Listen bygges fra Stortinget, regjeringen.no og Enhetsregisteret, og har navn, fødselsår, stilling og parti. Den oppdateres hver natt. Personer som har gått av, blir liggende i to år og vises som tidligere i stillingen, fordi hvitvaskingsloven krever forsterkede tiltak i minst ett år etter at en person har gått av.</p>
        <p>Kløver samler også vervene en person har på tvers av selskaper. Personsidene viser vervene og de fem personene hen sitter i flest selskaper sammen med. Kløver MCP for Claude og Kløver Dashboard kan i tillegg vise hele nettverket, og hvem som har kommet inn i og gått ut av roller fra 1. desember 2026, fordi rollene i Enhetsregisteret sammenlignes hver natt. Endringene vises også på person- og selskapssidene. Bare navn og fødselsår lagres, ikke fødselsdatoen. Endringene tas vare på i fem år, og eldre endringer slettes automatisk.</p>`),
      jSec('Hvorfor, og med hvilket grunnlag', `<p>Formålet er å gjøre det enkelt å se hvem som eier og styrer norske selskaper. Det er nyttig for næringslivet, for pressen og for alle som vil forstå hvem som står bak et selskap. Abonnementet Kløver gir de samme opplysningene til kunder som trenger dem i arbeidet, for eksempel til kundekontroll etter hvitvaskingsloven. PEP-listen gjør det mulig for kunder med plikter etter hvitvaskingsloven å finne ut om en kunde, en i ledelsen eller en eier er en politisk eksponert person.</p>
        <p>Grunnlaget er berettiget interesse etter personvernforordningen artikkel 6 nr. 1 bokstav f. Vi har vurdert at interessen i åpenhet om eierskap veier tyngre enn ulempen for den enkelte, fordi opplysningene allerede er offentlige og vi bare viser det som trengs. Du kan be om å få vurderingen.</p>`),
      jSec('Slik begrenser vi bruken', `<ul><li>Du kan slå opp ett selskap eller én person om gangen. Topplisten over personlige holdingselskaper viser høyst 100 om gangen. Det går ikke an å laste ned hele registeret fra Kløver.</li><li>Personsøket krever minst tre tegn og viser et begrenset antall treff.</li><li>Antall oppslag er begrenset, både per besøkende på nettsiden og per kunde med abonnement, for å gjøre det vanskelig å hente ut registeret automatisk. En kunde kan slå opp høyst 300 personer i døgnet, i Claude og Kløver Dashboard til sammen.</li><li>Personer som har bedt om det, er skjult både på nettsiden, i Kløver MCP for Claude og i Kløver Dashboard.</li><li>Søket på nettsiden teller hvor mange ganger et selskap eller en person er åpnet fra søket. Vi lagrer bare hvilket selskap eller hvilken person det gjelder, antallet og datoen for siste gang, ikke hvem som søkte eller hva som ble skrevet. De som er åpnet minst 500 ganger, vises under «Mest søkt på» i søket. Skjulte personer telles ikke og vises ikke.</li><li>Persondataene ligger adskilt fra de andre dataene og kan slettes samlet.</li></ul>`),
      jSec('Når du kjøper abonnementet Kløver', `<p><b>Kjøp og betaling.</b> Abonnementet betales med kort gjennom Stripe. Stripe behandler navn, e-post, faktureringsadresse, eventuelt organisasjonsnummer og betalingsopplysninger. Kortnummeret lagres hos Stripe, ikke hos Kløver. Vi bruker opplysningene til å levere abonnementet, vise kvitteringene dine og oppfylle regnskapsplikten.</p>
        <p><b>Innlogging.</b> Du logger inn i Kløver Dashboard og kobler Claude til Kløver med e-posten din og en engangskode vi sender på e-post. Innloggingen leveres av Clerk, som lagrer e-posten din og opplysninger om innloggingene, som tidspunkt, nettleser og IP-adresse, for å sikre kontoen. I Kløver lagrer vi kundenummeret ditt, e-posten din, kundenummeret hos Stripe og status for abonnementet, slik at vi kan gi deg tilgang og vise kvitteringene.</p>
        <p><b>Overvåkingslisten.</b> Legger du selskaper i overvåkingslisten, lagrer vi organisasjonsnumrene sammen med kundenummeret ditt, så Claude kan hente listen igjen. Listen slettes når du tømmer den, og automatisk 90 dager etter at du sist brukte den.</p>
        <p><b>Profilen.</b> I Kløver Dashboard kan du fylle ut firmanavn, navnet ditt og rollen din, og laste opp logoen til firmaet ditt. Vi lagrer det sammen med kundenummeret ditt i en database i EU. Navnet og firmanavnet vises i dashboardet, og firmanavnet, navnet og logoen kan stå på firmarapportene du laster ned. Rollen hjelper oss å forstå hvem som bruker Kløver. Firmarapportene lages i nettleseren din og lagres ikke hos Kløver. Du kan endre eller tømme profilen og fjerne logoen når du vil, under Konto og abonnement.</p>
        <p><b>Flere brukere.</b> Med Pro kan den som eier abonnementet, invitere to kolleger. Vi lagrer e-postadressen som er invitert, og når invitasjonen ble sendt og tatt imot, sammen med kundenummeret til eieren i en database i EU, og sender en e-post med invitasjonen. Den sier hvem som inviterer, med navn og firmanavn fra profilen. Brukerne på en konto deler overvåkingslisten, kundekontrollrapportene, de lagrede segmentene, firmanavnet og logoen. Eieren ser navnet, rollen og e-postadressen til de andre brukerne, og når de sist logget inn. Hver bruker har sine egne innlogginger og sin egen e-post med endringer. Eieren kan fjerne en bruker, og brukeren kan selv gå ut av kontoen. Da slettes raden om brukeren i kontoen, og brukeren logges ut.</p>
        <p><b>E-post med endringer.</b> Med Pro sender vi deg en e-post med det som har skjedd med selskapene du følger, når noe har endret seg. Du velger om den skal komme hver dag eller hver uke, og hvilken dag. Den går til e-postadressen du logger inn med, og inneholder selskapene og endringene, men ikke navn på personer. Du kan endre det eller melde deg av under Overvåking i Kløver Dashboard, eller melde deg av med lenken i e-posten. Mens du får e-posten, regnes overvåkingslisten som brukt.</p>
        <p><b>Kundekontrollrapporter.</b> Med Pro kan du lagre en kundekontroll som en rapport, i Kløver Dashboard eller fra Claude. Rapporten inneholder kundekontrollen slik den var da du lagret den, med navn og fødselsår på personer med roller i selskapet og på eiere med minst 5 %, og eventuelle navnetreff på sanksjonslistene og PEP-listen. Den inneholder også risikonivået og vurderingen du skriver, e-posten din og tidspunktet. Rapporten lagres sammen med kundenummeret ditt i en database i EU, og bare du og de andre brukerne på kontoen din kan se den, i Kløver Dashboard eller i Claude. Ber du Claude hente en rapport, sendes den til Claude som andre svar fra Kløver (se under). Den slettes automatisk fem år etter at den ble lagret, og du kan slette den selv før det. Du kan lese, skrive ut og slette rapportene også etter at abonnementet er avsluttet.</p>
        <p>For opplysningene i rapportene er du behandlingsansvarlig, og Kløver er databehandler som lagrer dem for deg, slik det står i <a class="lnk" href="#/databehandleravtale">databehandleravtalen</a>. Personer som står i en rapport og vil bruke rettighetene sine, må derfor henvende seg til deg. Ber en person om å bli skjult på Kløver, gjelder det nye oppslag. Rapporter som allerede er lagret, endres ikke, fordi de dokumenterer hva registrene viste da kundekontrollen ble gjort.</p>
        <p><b>Bruk og logger.</b> For å drive tjenesten, hindre misbruk og rette feil registrerer vi tekniske opplysninger om oppslagene, som tidspunkt, IP-adresse, hvilket verktøy som ble brukt og eventuelle feilmeldinger. Loggene slettes automatisk etter kort tid, og senest etter 30 dager.</p>
        <p><b>Grunnlag.</b> Behandlingen er nødvendig for å oppfylle avtalen med deg (artikkel 6 nr. 1 bokstav b) og for å oppfylle regnskapsplikten (bokstav c). Sikkerhetslogger behandles på grunnlag av berettiget interesse (bokstav f).</p>
        <p><b>Claude.</b> Når du bruker Kløver i Claude, sender Claude spørsmål til Kløver og får svarene tilbake. Anthropic, som leverer Claude, behandler samtalene dine etter sine egne vilkår og sin egen personvernerklæring. Kløver ser bare oppslagene Claude gjør hos oss, ikke resten av samtalen.</p>
        <p><b>Opplysninger i svarene.</b> Svarene kan inneholde opplysninger om personer fra offentlige registre. Du er selv ansvarlig for at din videre bruk av dem er lovlig.</p>`),
      jSec('Når du melder deg på ventelisten', `<p>På prissiden kan du melde deg på ventelisten for en pakke som ikke er klar ennå. Vi lagrer e-postadressen din, hvilken pakke det gjelder, det du har krysset av for at du trenger mest, det du eventuelt skriver selv, og når du meldte deg på, i en database i EU. Vi får en e-post med påmeldingen.</p>
        <p>Vi bruker opplysningene bare til å si fra når pakken er klar, og til å forstå hva du og andre trenger mest. Grunnlaget er samtykket ditt (artikkel 6 nr. 1 bokstav a). Du kan trekke det når du vil ved å skrive til ${epost()}, så sletter vi deg fra listen.</p>`),
      jSec('Hvem som behandler opplysningene for oss', `<p><b>Cloudflare</b> drifter Kløver og lagrer eieropplysningene, sanksjonslistene, PEP-listen, innloggingene og kundekontrollrapportene for oss, etter Cloudflares databehandleravtale. Databasene ligger i EU. Når opplysningene leveres, kan Cloudflare behandle dem utenfor EØS, og bruker da EU-US Data Privacy Framework og EUs standardavtaler.</p>
        <p><b>Stripe</b> (Stripe Payments Europe, Irland) behandler betalingen og kvitteringene for abonnementet. Stripe er selv ansvarlig for noe av behandlingen, som kontroll mot svindel og hvitvasking, etter Stripes egen personvernerklæring. Opplysningene kan overføres til USA, med grunnlag i EU-US Data Privacy Framework og EUs standardavtaler.</p>
        <p><b>Clerk</b> leverer innloggingen og lagrer e-posten din og opplysninger om innloggingene i USA, med grunnlag i EU-US Data Privacy Framework og EUs standardavtaler.</p>
        <p><b>Resend</b> sender e-posten med endringer, invitasjonene til flere brukere og påmeldingene til ventelisten for oss. Den sendes fra Irland, men Resend lagrer e-postadressen din og innholdet i e-posten i USA, med grunnlag i EU-US Data Privacy Framework og EUs standardavtaler.</p>
        <p><b>GitHub</b> driver selve nettsiden, men har ikke eieropplysningene eller kundeopplysningene. Vi selger ikke opplysninger.</p>`),
      jSec('Hvor lenge', `<p>Vi viser de tre siste årene fra aksjonærregisteret. Når et nytt år blir tilgjengelig, i mai, erstatter det det eldste, og opplysninger som ikke lenger er med, slettes.</p>
        <p>Innloggingen til Kløver MCP for Claude og Kløver Dashboard slettes når den ikke er brukt på 30 dager, og stopper når abonnementet ikke lenger er aktivt. Kundekontrollrapporter slettes automatisk fem år etter at de ble lagret, også om abonnementet er avsluttet før det. E-postene med endringer slettes hos Resend etter 30 dager. Påmeldingene til ventelisten slettes senest tre måneder etter at vi har sagt fra at pakken er klar. Kjøpsopplysningene oppbevares så lenge bokføringsloven krever, som hovedregel i fem år etter regnskapsåret.</p>`),
      jSec('Dine rettigheter', `<p>Du kan be om innsyn i hva vi har registrert om deg, og om retting hvis noe er feil. Du kan be om sletting, og du kan protestere mot behandling som bygger på berettiget interesse. Har du særlige grunner, for eksempel beskyttet adresse eller trusler, fjerner vi deg fra eieropplysningene. Vi svarer innen 30 dager. Send henvendelsen til ${epost()}.</p>
        <p>Du kan klage til <a class="lnk" href="https://www.datatilsynet.no/" target="_blank" rel="noopener">Datatilsynet</a> hvis du mener vi behandler opplysningene dine i strid med reglene.</p>`),
      jSec('Informasjonskapsler', `<p>Kløver bruker ikke informasjonskapsler til sporing eller annonser. Nettleseren din husker noen valg lokalt, som fylket du valgte i topplistene. Innloggingen til Kløver MCP for Claude og Kløver Dashboard bruker nødvendige informasjonskapsler som bare gjelder selve innloggingen, også fra Clerk, som leverer innloggingen. En av dem forteller kloverdata.no at du er logget inn, så det står «Dashboard» i stedet for «Logg inn». Den inneholder ingen opplysninger om deg. Kassen hos Stripe bruker Stripes egne informasjonskapsler, blant annet for å hindre svindel.</p>`),
    ],
  });
}

function vilkar() {
  juridiskSide({
    tittel: 'Vilkår for bruk', lab: 'Vilkår', h1: 'Vilkår for bruk',
    lead: 'Vilkårene gjelder for bruk av kloverdata.no og abonnementet Kløver, som gir tilgang til Kløver MCP for Claude og Kløver Dashboard.',
    deler: [
      jSec('1. Om vilkårene', `<p>Vilkårene er en avtale mellom deg og ${KLOVER_SELSKAP}, ${KLOVER_ADRESSE} («Kløver», «vi»). Når du kjøper eller bruker abonnementet, godtar du vilkårene. Er du forbruker, har du i tillegg rettighetene i forbrukerlovgivningen, og de går foran vilkårene.</p>`),
      jSec('2. Tjenestene', `<p><b>Nettsiden kloverdata.no</b> er gratis og viser opplysninger fra offentlige registre om norske selskaper.</p>
        <p><b>Abonnementet Kløver</b> gir tilgang til to tjenester med samme e-post: <b>Kløver MCP for Claude</b>, som er Kløvers verktøy i Claude gjennom en kobling (MCP), og <b>Kløver Dashboard</b>, som gir de samme opplysningene i nettleseren. For Kløver MCP for Claude trenger du en egen konto hos Claude. Claude leveres av Anthropic etter Anthropics vilkår, og Kløver er ikke ansvarlig for Claude, for hvordan Claude tolker opplysningene, eller for svarene Claude skriver.</p>`),
      jSec('3. Kjøp, pris og betaling', `<p>Abonnementet kjøpes på kloverdata.no og betales med kort gjennom betalingsløsningen vår. Du velger månedlig eller årlig betaling:</p>
        <ul><li><b>Månedlig:</b> ${ABO.maaned.kr} i måneden uten mva., ${ABO.maaned.medMva} med mva.</li><li><b>Årlig:</b> ${ABO.aar.kr} i året uten mva., ${ABO.aar.medMva} med mva. Det er lavere enn tolv måneder med månedlig betaling.</li></ul>
        <p>Prisene er i norske kroner og oppgis uten merverdiavgift (mva.). Mva. på 25 % kommer i tillegg, og i kassen ser du hele beløpet med mva. før du betaler. Betalingen skjer forskuddsvis for en måned eller et år om gangen, og fornyes automatisk med samme intervall og samme betalingsmiddel. Rabattkoder gjelder slik det står i koden.</p>
        <p><b>Prøveperiode.</b> Første gang du kjøper abonnementet, er de første ${PROEVE_DAGER} dagene gratis. Du legger inn kort når prøveperioden starter, men ingenting trekkes før den er over. Sier du ikke opp før prøveperioden er over, går abonnementet over til betalt, og første betaling trekkes da. Prøveperioden gjelder én gang per person og e-postadresse.</p>
        <p><b>Kvitteringer.</b> Kvitteringene ligger under «Konto og abonnement» i Kløver Dashboard. Vi sender ikke kvittering på e-post hver gang abonnementet fornyes.</p>
        <p>Endrer vi prisen, varsler vi deg på e-post minst 30 dager før den nye prisen gjelder. Du kan si opp før endringen trer i kraft.</p>`),
      jSec('4. Varighet og oppsigelse', `<p>Abonnementet løper fra periode til periode, en måned eller et år etter hva du har valgt. Det er ingen binding utover perioden du har betalt for. Du sier opp under <a class="lnk" href="${CLAUDE_KONTO}" target="_blank" rel="noopener">«Konto og abonnement» i Kløver Dashboard</a>. Etter oppsigelsen har du tilgang ut perioden du har betalt for. Sier du opp i prøveperioden, har du tilgang ut prøveperioden, og ingenting blir trukket. Vi refunderer ikke påbegynte perioder, med mindre du bruker angreretten eller loven gir deg rett til det.</p>`),
      jSec('5. Hvem som kan bruke abonnementet', `<p>Abonnementet knyttes til e-postadressen det er kjøpt med. Med Basis gjelder det for én bruker. Med Pro kan du invitere to personer til i samme virksomhet, så dere er tre brukere. Hver bruker logger inn med sin egen e-postadresse, og dere deler overvåkingslisten, kundekontrollrapportene og de lagrede segmentene. Du er kunden og har ansvaret for hvem du inviterer, og kan fjerne dem når du vil. Bare du kan endre eller si opp abonnementet. Bytter du fra Pro til Basis, har de andre brukerne ikke tilgang før du bytter tilbake.</p>
        <p>Ingen må dele innloggingen sin med andre. Skal flere enn tre i en virksomhet bruke Kløver, trenger de et eget abonnement. Hver bruker kan være innlogget i Kløver Dashboard på høyst tre nettlesere samtidig, og ha Kløver koblet til høyst tre Claude-kontoer. Logger du inn på en ny, blir den eldste logget ut.</p>`),
      jSec('6. Tillatt bruk', `<p>Du kan bruke Kløver til lovlige formål i egen virksomhet eller privat. Du kan ikke:</p>
        <ul><li>selge videre, leie ut eller på annen måte gjøre tjenesten eller opplysningene tilgjengelige for andre som en egen tjeneste</li><li>laste ned, kopiere eller bygge opp egne registre eller databaser fra Kløver, automatisk eller i stort omfang</li><li>omgå grensene for antall oppslag eller andre tekniske begrensninger</li><li>bruke opplysninger om personer på en måte som bryter personvernregelverket, for eksempel til uønsket markedsføring eller kartlegging av enkeltpersoner</li></ul>
        <p>Du er selv behandlingsansvarlig for personopplysninger du henter fra Kløver og bruker videre.</p>`),
      jSec('7. Opplysningene og ansvaret for dem', `<p>Opplysningene kommer fra offentlige registre, blant annet Brønnøysundregistrene, Skatteetaten, SSB, TED og de offisielle sanksjonslistene, og leveres slik de foreligger der. De kan inneholde feil, mangler eller være forsinket.</p>
        <p>Beregninger, som endelige eiere og nøkkeltall, er regnet ut av registertallene. Anslag, som anslått utbytte, er alltid merket som anslag. Kundekontrollen er et datagrunnlag og ikke en vurdering, og et navnetreff på en sanksjonsliste er ikke en bekreftet identitet. Kløver gir ikke juridisk, økonomisk eller annen rådgivning, og du må selv vurdere opplysningene før du bruker dem i viktige beslutninger.</p>`),
      jSec('8. Kundekontrollrapporter', `<p>Med pakken Pro kan du lagre kundekontrollen av et selskap som en rapport, i Kløver Dashboard eller fra Claude, med risikonivå og en vurdering du skriver eller godkjenner selv. Rapporten viser opplysningene slik de var i registrene da den ble lagret, og endres ikke etterpå. Hver rapport har en kontrollsum som viser at innholdet ikke er endret.</p>
        <p><b>Lagring.</b> Vi tar vare på hver rapport i fem år fra den ble lagret, og sletter den automatisk etterpå. Du kan slette en rapport selv før det, og en slettet rapport kan ikke hentes tilbake. Avslutter du abonnementet eller går over til Basis, kan du fortsatt lese, skrive ut og slette rapportene du har lagret, men ikke lagre nye.</p>
        <p><b>Ditt ansvar.</b> Du er selv ansvarlig for kundetiltakene og vurderingene, og for å oppbevare dokumentasjonen så lenge hvitvaskingsloven krever. Loven krever at den oppbevares i fem år etter at kundeforholdet er avsluttet. Varer kundeforholdet lenger enn fem år fra du lagret rapporten, må du derfor lagre en ny rapport underveis eller ta vare på en kopi selv, for eksempel som PDF. Lagrer du rapporten fra Claude, er risikonivået og vurderingen dine, også når Claude har skrevet et utkast. Les gjennom før du lagrer.</p>
        <p><b>Databehandleravtale.</b> For personopplysningene i rapportene er du behandlingsansvarlig, og Kløver er databehandler. Behandlingen følger <a class="lnk" href="#/databehandleravtale">databehandleravtalen</a>, som er en del av vilkårene.</p>`),
      jSec('9. Tilgjengelighet og endringer i tjenesten', `<p>Vi arbeider for at tjenesten skal være stabil, men kan ikke garantere at den alltid er tilgjengelig eller uten feil. Tjenesten er avhengig av Claude, betalingsløsningen, Cloudflare og registrene vi henter opplysninger fra. Vi kan endre, legge til eller fjerne verktøy. Vesentlige endringer til ugunst for deg varsler vi i forkant.</p>`),
      jSec('10. Ansvarsbegrensning', `<p>Vi er ikke ansvarlige for indirekte tap, som tapt fortjeneste, tapte data eller tap som følge av beslutninger tatt på grunnlag av opplysningene. Vårt samlede ansvar er begrenset til det du har betalt for abonnementet de siste tolv månedene. Begrensningene gjelder ikke ved grov uaktsomhet eller forsett, eller der loven ikke tillater dem.</p>`),
      jSec('11. Rettigheter', `<p>Kløvers tjenester, design, programkode og sammenstillinger av opplysninger tilhører ${KLOVER_SELSKAP}. Opplysningene fra de offentlige registrene er underlagt kildenes egne lisenser, som Norsk lisens for offentlige data (NLOD), CC BY 4.0 og Open Government Licence.</p>`),
      jSec('12. Mislighold og stenging', `<p>Bryter du vilkårene, kan vi stenge tilgangen. Ved vesentlige brudd, som videresalg eller systematisk nedlasting, kan vi stenge tilgangen med en gang og uten refusjon.</p>`),
      jSec('13. Personvern', `<p>Slik behandler vi personopplysninger, står i <a class="lnk" href="#/personvern">personvernerklæringen</a>.</p>`),
      jSec('14. Endringer i vilkårene', `<p>Vi kan endre vilkårene. Vesentlige endringer varsler vi abonnenter på e-post minst 30 dager før de gjelder. Fortsetter du å bruke abonnementet etter det, gjelder de nye vilkårene. Du kan alltid si opp før endringen trer i kraft.</p>`),
      jSec('15. Lovvalg og tvister', `<p>Avtalen følger norsk rett. Vi forsøker å løse uenigheter i minnelighet. Er du forbruker, kan du klage til <a class="lnk" href="https://www.forbrukertilsynet.no/" target="_blank" rel="noopener">Forbrukertilsynet</a> eller få hjelp av <a class="lnk" href="https://www.forbrukerradet.no/" target="_blank" rel="noopener">Forbrukerrådet</a>, og du kan bruke EUs klageportal for nettkjøp. For næringsdrivende er Oslo tingrett avtalt verneting.</p>`),
      jSec('16. Kontakt', `<p>${KLOVER_SELSKAP}, ${KLOVER_ADRESSE}. E-post: ${epost()}.</p>`),
    ],
  });
}

// Databehandleravtalen for kundekontrollrapportene (personvernforordningen artikkel 28). Kunden er behandlingsansvarlig
// for opplysningene i rapportene, og Kløver er databehandler. Avtalen er en del av vilkårene (punkt 8). Rapportene ligger i
// D1-databasen klover-mcp i EU (mcp/src/rapporter.js), og Cloudflare er eneste underleverandør for dem.
function databehandleravtale() {
  const dba = '<a class="lnk" href="#/databehandleravtale">databehandleravtalen</a>';
  juridiskSide({
    tittel: 'Databehandleravtale', lab: 'Databehandleravtale', h1: 'Databehandleravtale',
    lead: 'Avtalen gjelder når du lagrer kundekontrollrapporter i Kløver. For personopplysningene i rapportene er du behandlingsansvarlig, og Kløver er databehandler. Avtalen er en del av <a class="lnk" href="#/vilkar">vilkårene</a> og gjelder uten at den må signeres.',
    deler: [
      `<p class="pv-knapper"><button class="btn ghost" type="button" onclick="print()">Skriv ut eller lagre som PDF</button></p>`,
      jSec('1. Partene og hva avtalen gjelder', `<p>Avtalen er mellom deg som kunde («du», behandlingsansvarlig) og ${KLOVER_SELSKAP}, ${KLOVER_ADRESSE} («Kløver», «vi», databehandler). Den oppfyller kravene til databehandleravtale i personvernforordningen artikkel 28.</p>
        <p>Avtalen gjelder personopplysningene i kundekontrollrapportene du og brukerne dine lagrer i Kløver Dashboard eller fra Kløver MCP for Claude. For opplysningene om deg som kunde, som e-post, innlogging og betaling, er Kløver behandlingsansvarlig, slik det står i <a class="lnk" href="#/personvern">personvernerklæringen</a>. Går avtalen og vilkårene mot hverandre, gjelder avtalen for opplysningene i rapportene.</p>`),
      jSec('2. Hva vi gjør med opplysningene', `<p>Vi lagrer rapportene, viser dem til deg og brukerne du har invitert, lar deg skrive dem ut, og sletter dem. Ber du Claude hente en rapport, leverer vi den til Claude-kontoen din.</p>
        <p>Vi bruker ikke opplysningene i rapportene til noe annet, som analyse, markedsføring, salg eller trening av KI-modeller.</p>`),
      jSec('3. Hvilke opplysninger og personer', `<p>En rapport er et øyeblikksbilde av kundekontrollen av et selskap. Den kan inneholde opplysninger om:</p>
        <ul><li>personer med roller i selskapet, som daglig leder, styremedlemmer og de som kan signere: navn, fødselsår og rolle</li><li>eiere og endelige eiere: navn, fødselsår og eierandel</li><li>personer med treff i PEP-listen eller sanksjonslistene: navn, stilling og hvilken liste treffet er på</li><li>deg og brukerne dine: hvem som lagret rapporten, og når</li><li>det du skriver selv: risikonivået og vurderingen din</li></ul>
        <p>Rapportene skal ikke inneholde særlige kategorier av personopplysninger, som helseopplysninger. Hva du skriver i vurderingen, bestemmer du.</p>`),
      jSec('4. Hvor lenge, og sletting', `<p>Hver rapport lagres i fem år fra den ble lagret, og slettes automatisk etterpå. Avtalen gjelder så lenge vi lagrer rapporter for deg, også etter at abonnementet er sagt opp. I hele perioden kan du lese, skrive ut og slette rapportene i Kløver Dashboard.</p>
        <p>Vil du ha alle rapportene slettet med en gang, kan du slette dem selv eller be oss om det på ${epost()}. Cloudflare tar vare på historikken til databasen i inntil 30 dager, så en slettet rapport er helt borte senest 30 dager etter at den ble slettet.</p>`),
      jSec('5. Instruksene dine', `<p>Vi behandler opplysningene bare etter instruksene dine. Instruksene er denne avtalen og valgene du gjør i Kløver Dashboard og i Claude, som å lagre, lese og slette rapporter.</p>
        <p>Mener vi at en instruks er i strid med personvernregelverket, sier vi fra til deg. Krever loven at vi behandler opplysningene på en annen måte, for eksempel etter pålegg fra en myndighet, varsler vi deg først, så sant loven tillater det.</p>`),
      jSec('6. Taushetsplikt og tilgang', `<p>Ellers enn deg og brukerne du har invitert, har bare de som drifter Kløver tilgang til rapportene, og bare når det trengs for å drifte tjenesten eller hjelpe deg. De har taushetsplikt.</p>`),
      jSec('7. Sikkerhet', `<p>Vi sikrer opplysningene med tiltak som passer til risikoen, blant annet:</p>
        <ul><li>kryptert overføring mellom nettleseren, Claude og Kløver</li><li>egen innlogging for hver bruker, og tilgangskontroll så hver kunde bare ser sine egne rapporter</li><li>en kontrollsum i hver rapport, som viser om innholdet er endret</li><li>drift hos Cloudflare, som har sikkerhetssertifiseringer som ISO 27001 og SOC 2</li></ul>`),
      jSec('8. Underleverandører', `<p>Rapportene lagres i en database i EU hos Cloudflare, Inc., som er vår eneste underleverandør for rapportene. Vi har en databehandleravtale med Cloudflare som gir opplysningene samme vern som denne avtalen. Når opplysningene leveres til deg, kan de gå gjennom Cloudflares nettverk utenfor EØS, med grunnlag i EU-US Data Privacy Framework og EUs standardavtaler.</p>
        <p>Du godkjenner Cloudflare som underleverandør når du lagrer rapporter. Vi varsler deg på e-post minst 30 dager før vi tar i bruk en ny underleverandør for rapportene. Har du innvendinger, kan du si opp og slette rapportene før endringen.</p>
        <p>Ber du Claude hente rapporter, behandler Anthropic dem i Claude etter din egen avtale med Anthropic. Anthropic er ikke vår underleverandør.</p>`),
      jSec('9. Hjelp til deg', `<p>Vi hjelper deg, så langt det er rimelig, med å:</p>
        <ul><li>svare på henvendelser fra personene i rapportene, som krav om innsyn, retting eller sletting</li><li>oppfylle kravene til sikkerhet, og melde fra til Datatilsynet og de berørte ved et sikkerhetsbrudd</li><li>vurdere personvernkonsekvenser og drøfte med Datatilsynet, hvis du trenger det</li></ul>
        <p>Kommer en henvendelse om rapportene dine til oss, sender vi den videre til deg.</p>`),
      jSec('10. Sikkerhetsbrudd', `<p>Skjer det et sikkerhetsbrudd som gjelder rapportene dine, varsler vi deg uten ugrunnet opphold, så du kan melde fra til Datatilsynet innen 72 timer når det kreves. Varselet sier hva som har skjedd, hvilke opplysninger og omtrent hvor mange personer det gjelder, hva det kan føre til, og hva vi gjør med det. Vet vi ikke alt med en gang, sender vi det vi vet, og resten etter hvert.</p>`),
      jSec('11. Dokumentasjon og revisjon', `<p>Vi gir deg opplysningene du trenger for å vise at kravene i personvernforordningen er oppfylt. Ofte holder det at vi svarer skriftlig og viser til Cloudflares sertifiseringer.</p>
        <p>Trenger du mer, kan du be om en revisjon av hvordan vi behandler opplysningene i rapportene, gjort av deg eller en uavhengig revisor med taushetsplikt. Gi oss beskjed minst 30 dager i forveien. Revisjon kan kreves høyst én gang i året, med mindre det har vært et sikkerhetsbrudd eller Datatilsynet krever det. Du dekker kostnadene, med mindre revisjonen viser at vi har brutt avtalen.</p>`),
      jSec('12. Ansvar', `<p>Partene er ansvarlige etter personvernforordningen artikkel 82. Ansvarsbegrensningen i vilkårene gjelder også for denne avtalen, så langt loven tillater det.</p>`),
      jSec('13. Endringer', `<p>Vesentlige endringer i avtalen varsler vi på e-post minst 30 dager før de gjelder, slik det står i vilkårene. Endringer som loven krever, kan gjelde fra loven krever det.</p>`),
      jSec('14. Kontakt', `<p>Spørsmål om avtalen sender du til ${epost()}. ${KLOVER_SELSKAP}, ${KLOVER_ADRESSE}.</p>`),
    ],
  });
}

function angrerett() {
  juridiskSide({
    tittel: 'Angrerett', lab: 'Angrerett', h1: 'Angrerett', dato: '10. desember 2026',
    lead: 'Kjøper du abonnementet Kløver som forbruker, har du 14 dagers angrerett etter angrerettloven.',
    deler: [
      jSec('Hvem som har angrerett', `<p>Angreretten gjelder når du kjøper som privatperson (forbruker). Kjøper du på vegne av en virksomhet, gjelder ikke angrerettloven, men du kan fortsatt si opp abonnementet når du vil, se <a class="lnk" href="#/vilkar">vilkår for bruk</a>.</p>`),
      jSec('Angrefristen', `<p>Angrefristen er 14 dager fra dagen avtalen ble inngått, altså dagen du kjøpte abonnementet, også når abonnementet startet med en gratis prøveperiode. Det er nok at du sender meldingen før fristen går ut.</p>`),
      jSec('Slik bruker du angreretten', `<p>Gi oss beskjed innen fristen, med e-post til ${epost()}, i brev til ${KLOVER_SELSKAP}, ${KLOVER_ADRESSE}, eller med skjemaet under. Skriv at du vil gå fra avtalen, og ta med e-posten du kjøpte med, og kvitteringsnummeret hvis du har det. Vi bekrefter at vi har fått meldingen.</p>`),
      jSec('Tilbakebetaling', `<p>Vi betaler tilbake det du har betalt senest 14 dager etter at vi fikk beskjeden, med samme betalingsmiddel som du brukte da du kjøpte. Tilgangen til Kløver MCP for Claude og Kløver Dashboard stopper når avtalen er avsluttet.</p>`),
      jSec('Hvis du har begynt å bruke tjenesten', `<p>Abonnementet er en tjeneste som starter med en gang du har kjøpt, og som du tar i bruk når du logger inn i Kløver Dashboard eller kobler Kløver til Claude. Når du kjøper, ber du om at tjenesten starter i angrefristen. Ber du om at tjenesten starter i angrefristen, og deretter angrer, må du betale for den delen av tjenesten som er levert fram til du ga beskjed. Beløpet regnes forholdsmessig av prisen for perioden du har betalt for (måned eller år), etter angrerettloven § 25. Resten betaler vi tilbake.</p>`),
      jSec('Etter angrefristen', `<p>Etter 14 dager kan du si opp abonnementet når du vil under <a class="lnk" href="${CLAUDE_KONTO}" target="_blank" rel="noopener">«Konto og abonnement» i Kløver Dashboard</a>, og du har tilgang ut perioden du har betalt for.</p>`),
      jSec('Angreskjema', `<p>Fyll ut og send skjemaet bare hvis du vil gå fra avtalen. Du kan kopiere teksten inn i en e-post.</p>
        <div class="pv-skjema"><p><b>Til:</b> ${KLOVER_SELSKAP}, ${KLOVER_ADRESSE}, ${esc(PERSONVERN_EPOST)}</p>
        <p>Jeg underretter herved om at jeg ønsker å gå fra min avtale om kjøp av følgende tjeneste: Kløver (abonnement).</p>
        <p>Avtalen ble inngått den (dato): ………………</p>
        <p>Kvitteringsnummer (hvis du har det): ………………</p>
        <p>Forbrukerens navn: ………………</p>
        <p>E-post brukt ved kjøpet: ………………</p>
        <p>Dato: ………………</p>
        <p>Forbrukerens underskrift (bare hvis skjemaet sendes på papir): ………………</p></div>`),
      jSec('Klage', `<p>Er du ikke fornøyd med hvordan vi har behandlet saken, kan du kontakte <a class="lnk" href="https://www.forbrukertilsynet.no/" target="_blank" rel="noopener">Forbrukertilsynet</a> eller <a class="lnk" href="https://www.forbrukerradet.no/" target="_blank" rel="noopener">Forbrukerrådet</a>.</p>`),
    ],
  });
}


async function about() {
  await Promise.all([regMeta(), loadMeta()]);
  document.title = 'Om dataene – Kløver';
  V.innerHTML = `
  <section class="ph"><canvas class="field" aria-hidden="true"></canvas><div class="wrap"><div class="lab nl">Om dataene</div>
    <h1 class="h1" style="font-size:clamp(36px,5.22vw,79.2px)">Hvor tallene<br>kommer fra.</h1>
    <p class="lead" style="margin-top:22px">Kløver er bygget på åpne data fra Brønnøysundregistrene, lisensiert under Norsk lisens for offentlige data (NLOD).</p></div></section>
  <section class="sec" style="padding-top:30px"><div class="wrap"><div class="sv">
    <div class="rv"><span>01</span><h3>Enhetsregisteret</h3><p>Navn, adresse, bransje, ansatte, stiftelsesdato, navnehistorikk og roller. Hentes direkte og er alltid oppdatert.</p></div>
    <div class="rv"><span>02</span><h3>Regnskapsregisteret</h3><p>Resultat og balanse for de tre siste årene. ${LOCAL || PROXY ? 'Hentes direkte.' : 'Den publiserte siden viser et lagret utdrag for selskapene i topplistene, fordi registeret ikke kan kalles direkte fra nettleseren.'}</p></div>
    <div class="rv"><span>03</span><h3>Topplister</h3><p>Alle ${TMETA ? nf.format(TMETA.selskaper) + ' ' : ''}norske selskaper med regnskap i Regnskapsregisteret${TMETA ? `, hentet ${fmtDate(TMETA.generert)}` : ''}, lagret i en egen database. Regnskap i utenlandsk valuta er regnet om til kroner med Norges Banks årssnitt, og åpenbare feil i registeret (som beløp oppgitt i feil enhet) er rettet eller tatt ut.</p></div>
    <div class="rv"><span>04</span><h3>Eierskap</h3><p>${REG.meta ? `Aksjonærregisteret fra Skatteetaten for ${[...REG.meta.tidligere].reverse().join(', ')} og ${REG.meta.år}: ${nf.format(REG.meta.selskaper)} selskaper og ${nf.format(REG.meta.personer)} personer. For personer vises navn, fødselsår og bosted, ikke postnummer.` : 'Aksjonærregisteret fra Skatteetaten. Eierdataene kunne ikke hentes akkurat nå.'}</p></div>
  </div></div></section>`;
  starField($('.ph .field'), { mode: 'breathe', sp: 11 });
}

// ---------- Produkter i headeren (nedtrekket på desktop) ----------
// De to produktene med ikon, navn, én setning og tre punkter, og «Logg inn» under. Pakker og priser står bare på prissiden.
// Mobilmenyen har en egen utgave (mobilMeny). Kjøres sist i filen, som før.
function produktMeny() {
  const panel = $('#dd-produkter');
  if (!panel) return;
  const prod = (h, ikon, mork, t, tekst, punkter) => `<a class="pm-rad" href="${h}"><span class="pm-ikon${mork ? ` ${mork === true ? 'mork' : mork}` : ''}">${ikon}</span><span class="pm-n"><b>${t}</b><span>${tekst}</span>
      <span class="pm-l">${punkter.map(x => `<span>${ic('check')}${x}</span>`).join('')}</span><span class="pm-mer">Les mer ${ic('arrow')}</span></span></a>`;
  panel.innerHTML = `${prod('#/claude', CLAUDE_LOGO, false, 'Kløver MCP for Claude', 'Spør Claude om alle norske selskaper, og få svar med kilde på hvert tall.',
      ['Regnskap, roller og eiere', 'Kundekontroll og sanksjoner', 'Virker på alle Claude-planer'])}
    ${prod('#/dashboard', KD_IKON, true, 'Kløver Dashboard', 'Slå opp, følg med og finn nye kunder, rett i nettleseren.',
      ['Alt om hvert selskap', 'Følg med på endringer', 'Segmentering og kundelister'])}
    ${prod('#/regnskap', RK_IKON, 'rk', 'Kløver Regnskap<span class="pm-kommer">2027</span>', 'Eget regnskapsprogram der Claude gjør jobben, og du godkjenner.',
      ['Kvitteringer, faktura og bank', 'Mva., lønn og årsoppgjør', 'Med i Max'])}
    <a class="pm-inn" href="${DASHBOARD}/">${innTekst('Har du abonnement? Logg inn', 'Åpne dashboardet')}</a>`;
  panel.classList.add('tre');
  const mob = $('#mnav');
  if (mob) lukkProdukter = mobilMeny(mob);
  panel.addEventListener('keydown', e => {
    const l = $$('a', panel), i = l.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); l[(i + 1) % l.length].focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); l[(i - 1 + l.length) % l.length].focus(); }
  });
}
produktMeny();

route();
