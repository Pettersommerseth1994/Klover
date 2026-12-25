'use strict';
// ---------- Firmarapporten som PDF (Pro) ----------
// Lastes først når en Pro-kunde trykker «Firmarapport» på selskapssiden (lastFirmarapport i app.js), så resten av dashboardet
// slipper å hente den. PDF-en skrives her uten bibliotek, som Excel-filen i app.js: A4, standardskriftene Helvetica og
// Helvetica-Bold med WinAnsi-tegnsettet (som har æ, ø og å), tekst, streker og flater, og kundens egen logo som bilde når
// den er valgt i profilen. Ingenting sendes noe sted: tallene er de samme som selskapssiden viser, og filen lages i nettleseren.
// Logoen øverst følger profilen (rapportlogo): Kløvers, kundens egen eller ingen.
// Bruker api, nf, nf1, orgnrTekst, filnavn og lagreFil fra app.js.
(() => {
  // ---------- Tegn og bredder ----------
  // Bredden på hvert tegn i tusendeler av skriftstørrelsen, fra Adobes målfiler for Helvetica og Helvetica-Bold (tegn 32–126)
  const ASCII = [
    '278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,'
    + '667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,'
    + '556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584',
    '278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,'
    + '722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,'
    + '556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584',
  ].map(t => t.split(',').map(Number));
  // Tegnene over 127 som har egne bredder. Bokstaver med aksent (é, ü, Å) er like brede som bokstaven uten.
  const HOY = { 0x80: [556, 556], 0x82: [222, 278], 0x84: [333, 500], 0x85: [1000, 1000], 0x91: [222, 278], 0x92: [222, 278], 0x93: [333, 500], 0x94: [333, 500],
    0x95: [350, 350], 0x96: [556, 556], 0x97: [1000, 1000], 0x99: [1000, 1000], 0xA0: [278, 278], 0xA7: [556, 556], 0xA9: [737, 737], 0xAB: [556, 556], 0xAD: [333, 333],
    0xAE: [737, 737], 0xB0: [400, 400], 0xB2: [333, 333], 0xB3: [333, 333], 0xB5: [556, 611], 0xB7: [278, 278], 0xB9: [333, 333], 0xBB: [556, 556], 0xBD: [834, 834],
    0xC6: [1000, 1000], 0xD7: [584, 584], 0xD8: [778, 778], 0xDF: [611, 611], 0xE6: [889, 889], 0xF7: [584, 584], 0xF8: [611, 611] };
  // WinAnsi har noen tegn på plass 128–159 som ikke er Latin-1
  const WIN = { '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '™': 0x99,
    'Š': 0x8A, 'Œ': 0x8C, 'Ž': 0x8E, 'š': 0x9A, 'œ': 0x9C, 'ž': 0x9E, 'Ÿ': 0x9F };
  // Tegn som ikke finnes i WinAnsi, men har en god erstatning. Tallformatet i nb-NO bruker minus (U+2212) og hardt mellomrom.
  const BYTT = { '−': '-', '‐': '-', '‑': '-', ' ': ' ', ' ': ' ', '​': '', '→': '->', '←': '<-', '′': '\'', ' ': ' ' };
  const kodeFor = ch => {
    const c = ch.codePointAt(0);
    if ((c >= 32 && c < 127) || (c >= 0xA0 && c <= 0xFF)) return c;
    if (WIN[ch]) return WIN[ch];
    const grunn = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
    if (grunn && grunn !== ch && grunn.length === 1) return kodeFor(grunn);
    return 63; // ?
  };
  const koder = t => [...String(t ?? '')].flatMap(ch => [...(BYTT[ch] ?? ch)].map(kodeFor));
  const tegnBredde = (k, fet) => {
    if (k >= 32 && k <= 126) return ASCII[fet][k - 32];
    if (HOY[k]) return HOY[k][fet];
    if (k >= 0xC0) { const g = String.fromCharCode(k).normalize('NFD')[0].charCodeAt(0); if (g >= 32 && g <= 126) return ASCII[fet][g - 32]; }
    return 556;
  };
  const bredde = (t, str, fet = false) => koder(t).reduce((s, k) => s + tegnBredde(k, +fet), 0) * str / 1000;
  const hex = t => koder(t).map(k => k.toString(16).padStart(2, '0')).join('').toUpperCase();
  // Tekst delt i linjer som får plass i bredden. Ord som er for lange alene, deles der de må.
  function linjer(t, b, str, fet) {
    const ut = [];
    for (const avsnitt of String(t ?? '').split('\n')) {
      let l = '';
      for (const ord of avsnitt.split(/ +/)) {
        const prov = l ? `${l} ${ord}` : ord;
        if (bredde(prov, str, fet) <= b) { l = prov; continue; }
        if (l) ut.push(l);
        l = ord;
        while (bredde(l, str, fet) > b && l.length > 1) {
          let n = l.length - 1;
          while (n > 1 && bredde(l.slice(0, n), str, fet) > b) n--;
          ut.push(l.slice(0, n)); l = l.slice(n);
        }
      }
      ut.push(l);
    }
    return ut;
  }
  // Høyst maks linjer. Den siste får … når teksten er kuttet.
  function linjerMaks(t, b, str, fet, maks) {
    const l = linjer(t, b, str, fet);
    if (l.length <= maks) return l;
    let s = l[maks - 1];
    while (s && bredde(`${s}…`, str, fet) > b) s = s.slice(0, -1).trimEnd();
    return [...l.slice(0, maks - 1), `${s}…`];
  }

  // ---------- Siden ----------
  const W = 595.28, H = 841.89, V = 48, CW = W - 2 * V, TOPP = 56, BUNN = 62;
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  const C = { ink: rgb('#111111'), mut: rgb('#6b6f76'), ln: rgb('#e3e3e3'), bg: rgb('#f7f6f1'), ac: rgb('#EA750D'), opp: rgb('#1e8e4e'), ned: rgb('#d23f31'), hvit: [1, 1, 1] };
  const n = v => (Math.round(v * 100) / 100).toString();
  const farge = f => f.map(x => n(x)).join(' ');

  function lerret() {
    const sider = [];
    let ops = null;
    const L = {
      y: 0,
      side: () => sider.length,
      ny() { ops = []; sider.push(ops); L.y = H - TOPP; L.paaNySide?.(); },
      // Sideskift når det ikke er plass til h punkter til
      plass(h) { if (L.y - h < BUNN) { L.ny(); return true; } return false; },
      tekst(x, y, t, { str = 9, fet = false, f = C.ink, just = 'v' } = {}) {
        if (t == null || t === '') return;
        const b = bredde(t, str, fet), xx = just === 'h' ? x - b : just === 'm' ? x - b / 2 : x;
        ops.push(`BT /${fet ? 'F2' : 'F1'} ${n(str)} Tf ${farge(f)} rg ${n(xx)} ${n(y)} Td <${hex(t)}> Tj ET`);
      },
      flate(x, y, w, h, f) { ops.push(`${farge(f)} rg ${n(x)} ${n(y)} ${n(w)} ${n(h)} re f`); },
      strek(x1, y1, x2, y2, f = C.ln, b = 0.6) { ops.push(`${farge(f)} RG ${n(b)} w ${n(x1)} ${n(y1)} m ${n(x2)} ${n(y2)} l S`); },
      // Rektangel med runde hjørner. r: [øverst til venstre, øverst til høyre, nederst til høyre, nederst til venstre]
      rund(x, y, w, h, r, f) {
        const [tv, th, nh, nv] = typeof r === 'number' ? [r, r, r, r] : r, k = 0.5523;
        const p = [`${n(x + nv)} ${n(y)} m`, `${n(x + w - nh)} ${n(y)} l`];
        if (nh) p.push(`${n(x + w - nh + k * nh)} ${n(y)} ${n(x + w)} ${n(y + nh - k * nh)} ${n(x + w)} ${n(y + nh)} c`);
        p.push(`${n(x + w)} ${n(y + h - th)} l`);
        if (th) p.push(`${n(x + w)} ${n(y + h - th + k * th)} ${n(x + w - th + k * th)} ${n(y + h)} ${n(x + w - th)} ${n(y + h)} c`);
        p.push(`${n(x + tv)} ${n(y + h)} l`);
        if (tv) p.push(`${n(x + tv - k * tv)} ${n(y + h)} ${n(x)} ${n(y + h - tv + k * tv)} ${n(x)} ${n(y + h - tv)} c`);
        p.push(`${n(x)} ${n(y + nv)} l`);
        if (nv) p.push(`${n(x)} ${n(y + nv - k * nv)} ${n(x + nv - k * nv)} ${n(y)} ${n(x + nv)} ${n(y)} c`);
        ops.push(`${farge(f)} rg ${p.join(' ')} h f`);
      },
      // Kløverbladet fra logoen: fire blader med det rette hjørnet inn mot midten. x, y er nederst til venstre.
      klover(x, y, s, f = C.ink) {
        const b = s * 13 / 28, g = s * 2 / 28, r = b / 2;
        L.rund(x, y + b + g, b, b, [r, r, 0, r], f);
        L.rund(x + b + g, y + b + g, b, b, [r, r, r, 0], f);
        L.rund(x, y, b, b, [r, 0, r, r], f);
        L.rund(x + b + g, y, b, b, [0, r, r, r], f);
      },
      // Logoen (bildet /Im1 i ressursene), med nederste venstre hjørne i x, y
      bilde(x, y, w, h) { ops.push(`q ${n(w)} 0 0 ${n(h)} ${n(x)} ${n(y)} cm /Im1 Do Q`); },
      sider,
    };
    return L;
  }

  // ---------- PDF-filen ----------
  // Objektene: katalog, sidetre, de to skriftene, informasjon, og så side og innhold for hver side. Innholdet pakkes med
  // deflate når nettleseren kan (CompressionStream), ellers står det upakket.
  async function pakk(t) {
    if (typeof CompressionStream === 'undefined') return null;
    try {
      const s = new Blob([t]).stream().pipeThrough(new CompressionStream('deflate')); // tekst eller bytes
      return new Uint8Array(await new Response(s).arrayBuffer());
    } catch { return null; }
  }
  const pdfTekst = t => `<FEFF${[...String(t)].map(ch => { const c = ch.codePointAt(0); return c > 0xFFFF ? '003F' : c.toString(16).padStart(4, '0'); }).join('').toUpperCase()}>`;
  // Logoen fra profilen (PNG eller JPEG som data-adresse) som punkter: farger (RGB) og gjennomsiktighet hver for seg
  async function lesBilde(url) {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, c.width, c.height).data, ant = c.width * c.height;
    const rgb = new Uint8Array(ant * 3), alfa = new Uint8Array(ant);
    let gjennom = false;
    for (let i = 0; i < ant; i++) {
      rgb[i * 3] = px[i * 4]; rgb[i * 3 + 1] = px[i * 4 + 1]; rgb[i * 3 + 2] = px[i * 4 + 2];
      alfa[i] = px[i * 4 + 3];
      if (alfa[i] < 255) gjennom = true;
    }
    return { w: c.width, h: c.height, rgb, alfa: gjennom ? alfa : null };
  }
  async function pdf(sider, tittel, { bilde = null, forfatter = 'Kløver' } = {}) {
    const enc = new TextEncoder(), deler = [], pos = [];
    let lengde = 0;
    const legg = d => { const b = typeof d === 'string' ? enc.encode(d) : d; deler.push(b); lengde += b.length; };
    const obj = (nr, innhold) => { pos[nr] = lengde; legg(`${nr} 0 obj\n`); innhold.forEach(legg); legg('\nendobj\n'); };
    // Logoen er objekt 6, og gjennomsiktigheten (SMask) objekt 7. Sidene kommer etter.
    const forste = 6 + (bilde ? (bilde.alfa ? 2 : 1) : 0), kids = sider.map((_, i) => `${forste + i * 2} 0 R`).join(' ');
    const naa = new Date(), to = v => String(v).padStart(2, '0');
    const d = `D:${naa.getFullYear()}${to(naa.getMonth() + 1)}${to(naa.getDate())}${to(naa.getHours())}${to(naa.getMinutes())}${to(naa.getSeconds())}`;
    // Fire tegn over 127 i en kommentar øverst, så programmer ser at filen har binært innhold
    legg('%PDF-1.4\n%');
    legg(new Uint8Array([0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));
    obj(1, ['<< /Type /Catalog /Pages 2 0 R >>']);
    obj(2, [`<< /Type /Pages /Kids [${kids}] /Count ${sider.length} >>`]);
    obj(3, ['<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>']);
    obj(4, ['<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>']);
    obj(5, [`<< /Title ${pdfTekst(tittel)} /Author ${pdfTekst(forfatter)} /Producer ${pdfTekst('Kløver Dashboard')} /CreationDate (${d}) >>`]);
    const strom = async (nr, felt, data) => {
      const pakket = await pakk(data);
      obj(nr, [`<< ${felt} /Length ${(pakket || data).length}${pakket ? ' /Filter /FlateDecode' : ''} >>\nstream\n`, pakket || data, '\nendstream']);
    };
    if (bilde) {
      const felles = `/Type /XObject /Subtype /Image /Width ${bilde.w} /Height ${bilde.h} /BitsPerComponent 8`;
      await strom(6, `${felles} /ColorSpace /DeviceRGB${bilde.alfa ? ' /SMask 7 0 R' : ''}`, bilde.rgb);
      if (bilde.alfa) await strom(7, `${felles} /ColorSpace /DeviceGray`, bilde.alfa);
    }
    const ressurser = `/Font << /F1 3 0 R /F2 4 0 R >>${bilde ? ' /XObject << /Im1 6 0 R >>' : ''}`;
    for (let i = 0; i < sider.length; i++) {
      const s = forste + i * 2, innhold = sider[i].join('\n'), pakket = await pakk(innhold);
      obj(s, [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(W)} ${n(H)}] /Resources << ${ressurser} >> /Contents ${s + 1} 0 R >>`]);
      obj(s + 1, pakket
        ? [`<< /Length ${pakket.length} /Filter /FlateDecode >>\nstream\n`, pakket, '\nendstream']
        : [`<< /Length ${enc.encode(innhold).length} >>\nstream\n`, innhold, '\nendstream']);
    }
    const antall = forste + sider.length * 2, xref = lengde;
    legg(`xref\n0 ${antall}\n0000000000 65535 f \n${pos.slice(1).map(p => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}`);
    legg(`trailer\n<< /Size ${antall} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(deler, { type: 'application/pdf' });
  }

  // ---------- Formater ----------
  const tusen = v => (v == null || v === '' || !Number.isFinite(+v) ? '' : nf.format(Math.round(+v / 1000)));
  const prosent = (v, des = 1) => {
    if (v == null || v === '' || !Number.isFinite(+v)) return '';
    const minst = 10 ** -des;
    if (+v > 0 && +v < minst / 2) return `under ${new Intl.NumberFormat('nb-NO', { minimumFractionDigits: des }).format(minst)} %`;
    return `${new Intl.NumberFormat('nb-NO', { minimumFractionDigits: des, maximumFractionDigits: des }).format(+v)} %`;
  };
  const belop = (v, valuta) => {
    if (v == null || v === '' || !Number.isFinite(+v)) return '';
    const a = Math.abs(v), enhet = valuta && valuta !== 'NOK' ? valuta : 'kr';
    if (a >= 1e9) return `${nf1.format(v / 1e9)} mrd. ${enhet}`;
    if (a >= 1e6) return `${nf1.format(v / 1e6)} mill. ${enhet}`;
    return `${nf.format(Math.round(v))} ${enhet}`;
  };
  const datoTekst = v => (/^\d{4}-\d{2}-\d{2}/.test(v || '') ? new Date(`${v.slice(0, 10)}T12:00:00`).toLocaleDateString('nb-NO', { day: 'numeric', month: 'long', year: 'numeric' }) : v || '');
  const jaNei = v => (v === true ? 'Ja' : v === false ? 'Nei' : '');

  // ---------- Rapporten ----------
  async function lag(orgnr, s, profil = null) {
    const hent = (navn, args) => api(navn, args).catch(e => ({ feilet: e?.message || 'Kunne ikke hentes.' }));
    const [r, ro, ei, ko] = await Promise.all([hent('regnskap', { orgnr }), hent('roller', { orgnr }), hent('eiere', { orgnr, antall: 50 }), hent('konsern', { orgnr })]);
    const ikkeHentet = hva => `${hva} kunne ikke hentes da rapporten ble laget. Prøv å lage rapporten på nytt om litt.`;
    const naa = new Date();
    const hentet = `${naa.toLocaleDateString('nb-NO', { day: 'numeric', month: 'long', year: 'numeric' })} kl. ${naa.toLocaleTimeString('nb-NO', { hour: '2-digit', minute: '2-digit' })}`;
    const L = lerret();
    // Logoen øverst: Kløvers, kundens egen (bildet fra profilen) eller ingen. Kan ikke bildet leses, blir det ingen logo.
    const valgt = ['egen', 'uten'].includes(profil?.rapportlogo) ? profil.rapportlogo : 'klover';
    const bilde = valgt === 'egen' && profil.logo ? await lesBilde(profil.logo).catch(() => null) : null;
    const merke = valgt === 'egen' && !bilde ? 'uten' : valgt;
    const firma = profil?.firma || '';
    // Logoen så stor som mulig innenfor b × h, med samme form
    const pass = (b, h) => { const k = Math.min(b / bilde.w, h / bilde.h); return [bilde.w * k, bilde.h * k]; };

    // Toppen på side 2 og videre: merket og selskapet
    L.paaNySide = () => {
      if (L.side() === 1) return;
      if (merke === 'klover') {
        L.klover(V, H - 40, 11);
        L.tekst(V + 16, H - 38.5, 'Kløver', { str: 9, fet: true });
      } else if (merke === 'egen') {
        const [b, h] = pass(90, 14);
        L.bilde(V, H - 35 - h / 2, b, h);
      } else L.tekst(V, H - 38.5, 'Firmarapport', { str: 9, fet: true });
      L.tekst(W - V, H - 38.5, merke === 'uten' ? s.navn : `Firmarapport · ${s.navn}`, { str: 8, f: C.mut, just: 'h' });
      L.strek(V, H - 47, W - V, H - 47);
      L.y = H - 70;
    };
    L.ny();

    // Side 1: merket, tittelen og selskapet
    if (merke === 'klover') {
      L.rund(V, H - 52, 24, 24, 6, C.ac);
      L.klover(V + 5.5, H - 46.5, 13, C.hvit);
      L.tekst(V + 32, H - 44.5, 'Kløver', { str: 14, fet: true });
    } else if (merke === 'egen') {
      const [b, h] = pass(180, 30);
      L.bilde(V, H - 43 - h / 2, b, h);
    } else L.tekst(V, H - 44.5, 'Firmarapport', { str: 14, fet: true });
    // Til høyre: tittelen (eller firmanavnet når tittelen står til venstre) og når rapporten ble laget
    const oppe = merke === 'uten' ? firma : 'Firmarapport';
    if (oppe) L.tekst(W - V, H - 39, oppe, { str: 9.5, fet: true, just: 'h' });
    L.tekst(W - V, oppe ? H - 51 : H - 44.5, hentet, { str: 8, f: C.mut, just: 'h' });
    L.strek(V, H - 64, W - V, H - 64);
    L.y = H - 100;
    const statusB = s.status ? bredde(s.status, 8, true) + 22 : 0;
    const navn = linjerMaks(s.navn, CW - statusB - 12, 22, true, 2);
    navn.forEach((l, i) => L.tekst(V, L.y - i * 25, l, { str: 22, fet: true }));
    if (s.status) {
      const aktiv = s.status === 'Aktiv', f = aktiv ? C.opp : C.ned;
      L.rund(W - V - statusB, L.y - 4, statusB, 17, 8.5, aktiv ? [0.89, 0.95, 0.91] : [0.98, 0.9, 0.89]);
      L.rund(W - V - statusB + 9, L.y + 2.5, 4, 4, 2, f);
      L.tekst(W - V - statusB + 16, L.y + 1.5, s.status, { str: 8, fet: true, f });
    }
    L.y -= (navn.length - 1) * 25 + 20;
    const form = s.organisasjonsform?.replace(/ \(.*\)$/, ''), kommune = s.kommune?.replace(/ \(\d+\)$/, '');
    L.tekst(V, L.y, [`Org.nr ${orgnrTekst(orgnr)}`, form, kommune].filter(Boolean).join('  ·  '), { str: 10, f: C.mut });
    L.y -= 14;
    const naering = [].concat(s.naering || [])[0];
    if (naering) { L.tekst(V, L.y, naering, { str: 10, f: C.mut }); L.y -= 14; }
    L.y -= 18;

    // Overskrift for en del av rapporten. hoyde: omtrent hvor høy delen blir. En kort del flyttes heller til neste side
    // enn å deles, og en lang del deles ikke før det er plass til en god bit av den.
    const del = (tittel, under, hoyde = 70) => {
      L.plass(Math.min(Math.max(hoyde, 70), 240));
      L.tekst(V, L.y, tittel, { str: 12.5, fet: true });
      if (under) L.tekst(W - V, L.y, under, { str: 8, f: C.mut, just: 'h' });
      L.strek(V, L.y - 7, W - V, L.y - 7, C.ink, 0.8);
      L.y -= 22;
    };
    const kildeLinje = (tekst, merknad) => {
      for (const t of [merknad, tekst && `Kilde: ${tekst}`].filter(Boolean)) {
        const l = linjer(t, CW, 7.5);
        L.plass(l.length * 10 + 4);
        l.forEach(x => { L.tekst(V, L.y, x, { str: 7.5, f: C.mut }); L.y -= 10; });
      }
      L.y -= 18;
    };
    // Felt i to kolonner: etiketten over verdien
    const felt = par => {
      const p = par.filter(([, v]) => v != null && v !== ''), kb = (CW - 24) / 2;
      for (let i = 0; i < p.length; i += 2) {
        const rad = p.slice(i, i + 2).map(([k, v]) => [k, linjerMaks(String(v), kb, 9.5, false, 4)]);
        const h = 13 + (Math.max(...rad.map(([, l]) => l.length)) - 1) * 12.5 + 12;
        L.plass(h);
        rad.forEach(([k, l], j) => {
          const x = V + j * (kb + 24);
          L.tekst(x, L.y, k, { str: 7.5, f: C.mut });
          l.forEach((t, m) => L.tekst(x, L.y - 13 - m * 12.5, t, { str: 9.5 }));
        });
        L.y -= h;
        L.strek(V, L.y + 3, W - V, L.y + 3);
        L.y -= 9;
      }
      L.y -= 6;
    };
    // Tabell. kol: [{ t: overskrift, b: andel av bredden, h: høyrejustert }]. Rader: liste med tekster, eller
    // { celler, fet, gruppe }. Overskriften gjentas når tabellen fortsetter på neste side.
    const radH = 17, tabellH = rader => 18 + rader.length * radH;
    const tabell = (kol, rader, { str = 8.5 } = {}) => {
      const celler0 = r => (Array.isArray(r) ? r : r.celler);
      const tom = kol.map((_, i) => i > 0 && rader.every(r => { const c = celler0(r); return !c || c[i] == null || c[i] === ''; }));
      if (tom.some(Boolean)) {
        const ekstra = kol.reduce((a, k, i) => a + (tom[i] ? k.b : 0), 0);
        kol = kol.filter((_, i) => !tom[i]).map((k, i) => (i ? k : { ...k, b: k.b + ekstra }));
        rader = rader.map(r => { const c = celler0(r); if (!c) return r; const ny = c.filter((_, i) => !tom[i]); return Array.isArray(r) ? ny : { ...r, celler: ny }; });
      }
      const bx = kol.map(k => k.b * CW), x0 = bx.map((_, i) => V + bx.slice(0, i).reduce((a, b) => a + b, 0)), pad = 6;
      const hode = () => {
        kol.forEach((k, i) => L.tekst(k.h ? x0[i] + bx[i] : x0[i] + (i ? pad : 0), L.y, k.t, { str: 7.5, fet: true, f: C.mut, just: k.h ? 'h' : 'v' }));
        L.y -= 6; L.strek(V, L.y, W - V, L.y, C.ink, 0.6); L.y -= 12;
      };
      L.plass(40); hode();
      rader.forEach((r, nr) => {
        const rad = Array.isArray(r) ? { celler: r } : r;
        if (rad.gruppe) {
          if (L.plass(40)) hode();
          L.flate(V, L.y - 5, CW, 16, C.bg);
          L.tekst(V + 4, L.y, rad.gruppe, { str: 8, fet: true });
          L.y -= 17;
          return;
        }
        const celler = rad.celler.map((c, i) => linjerMaks(c ?? '', bx[i] - pad - (i ? pad : 0), str, !!rad.fet, kol[i].h ? 1 : 2));
        const h = Math.max(...celler.map(l => l.length)) * (str + 2.5) + 6;
        // De tre siste radene og kildelinjen under står sammen, så ingen rad blir alene på en ny side
        const igjen = rader.length - nr;
        if (L.plass(igjen <= 3 && nr >= 3 ? Math.max(h + 4, igjen * radH + 26) : h + 4 + (igjen === 1 ? 26 : 0))) hode();
        celler.forEach((l, i) => l.forEach((t, m) => L.tekst(kol[i].h ? x0[i] + bx[i] : x0[i] + (i ? pad : 0), L.y - m * (str + 2.5), t, { str, fet: !!rad.fet, just: kol[i].h ? 'h' : 'v' })));
        L.y -= h;
        L.strek(V, L.y + 10.6, W - V, L.y + 10.6);
      });
      L.y -= 4;
    };
    const avsnitt = (t, { str = 9.5, f = C.ink } = {}) => {
      for (const l of linjer(t, CW, str)) { L.plass(14); L.tekst(V, L.y, l, { str, f }); L.y -= str + 4; }
      L.y -= 6;
    };

    // Nøkkeltallene for siste år, i fire bokser
    const aar = [...(r?.aar || [])].sort((a, b) => b.aar - a.aar).slice(0, 3);
    const [siste, forrige] = aar, valuta = siste?.valuta && siste.valuta !== 'NOK' ? siste.valuta : null;
    if (siste) {
      del(`Nøkkeltall ${siste.aar}`, [r.type === 'konsern' ? 'Konsernregnskap' : 'Selskapsregnskap', siste.revisjon?.toLowerCase()].filter(Boolean).join(', '));
      const bokser = [['Driftsinntekter', a => a?.resultat?.sum_driftsinntekter], ['Driftsresultat', a => a?.resultat?.driftsresultat],
        ['Årsresultat', a => a?.resultat?.aarsresultat], ['Egenkapital', a => a?.balanse?.egenkapital]];
      const bb = (CW - 3 * 8) / 4, bh = 58;
      L.plass(bh + 10);
      bokser.forEach(([t, fn], i) => {
        const x = V + i * (bb + 8), v = fn(siste), f = fn(forrige);
        L.rund(x, L.y - bh + 8, bb, bh, 6, C.bg);
        L.tekst(x + 10, L.y - 6, t, { str: 7.5, f: C.mut });
        L.tekst(x + 10, L.y - 25, belop(v, valuta) || '–', { str: 13, fet: true });
        if (v != null && f) {
          const e = ((v - f) / Math.abs(f)) * 100;
          L.tekst(x + 10, L.y - 39, `${e >= 0 ? '+' : '-'}${nf1.format(Math.abs(e))} % fra ${forrige.aar}`, { str: 7.5, f: e >= 0 ? C.opp : C.ned });
        }
      });
      L.y -= bh + 12;
      kildeLinje(r.kilde);
    }

    // Grunndata fra Enhetsregisteret
    const k = s.kontakt || {}, kap = s.kapital;
    del('Grunndata');
    felt([
      ['Organisasjonsnummer', orgnrTekst(orgnr)], ['Organisasjonsform', s.organisasjonsform],
      ['Næring', [].concat(s.naering || []).join('\n')], ['Sektor', s.sektor],
      ['Forretningsadresse', s.forretningsadresse], ['Postadresse', s.postadresse],
      ['Stiftet', datoTekst(s.stiftet)], ['Registrert i Foretaksregisteret', datoTekst(s.registrert_i_foretaksregisteret)],
      ['Ansatte', typeof s.ansatte === 'number' ? nf.format(s.ansatte) : ''], ['MVA-registrert', jaNei(s.mva_registrert)],
      ['Aksjekapital', kap?.belop != null ? `${belop(kap.belop, kap.valuta)}${kap.antall_aksjer ? `, ${nf.format(kap.antall_aksjer)} aksjer` : ''}` : ''],
      ['Del av konsern', jaNei(s.i_konsern)],
      ['Nettside', k.nettside], ['Telefon', k.telefon || k.mobil], ['E-post', k.epost], ['Siste årsregnskap', s.siste_aarsregnskap],
    ]);
    if (s.formaal || s.aktivitet) {
      L.plass(30);
      L.tekst(V, L.y, s.formaal ? 'Formål' : 'Aktivitet', { str: 7.5, f: C.mut });
      L.y -= 13;
      avsnitt(s.formaal || s.aktivitet);
    }
    kildeLinje(s.kilde);

    // Regnskapet for de siste årene, i 1 000 kr
    if (aar.length) {
      const har = fn => aar.some(a => fn(a) != null && fn(a) !== '');
      const rad = (t, fn, fet, fmt = tusen) => (har(fn) ? { celler: [t, ...aar.map(a => fmt(fn(a)))], fet } : null);
      const R = a => a.resultat || {}, B = a => a.balanse || {}, N = a => a.noekkeltall || {};
      const rader = [
        { gruppe: 'Resultat' },
        rad('Salgsinntekter', a => R(a).salgsinntekter), rad('Sum driftsinntekter', a => R(a).sum_driftsinntekter, true),
        rad('Lønnskostnad', a => R(a).loennskostnad), rad('Sum driftskostnader', a => R(a).sum_driftskostnader),
        rad('Driftsresultat', a => R(a).driftsresultat, true), rad('Finansinntekter', a => R(a).finansinntekter),
        rad('Finanskostnader', a => R(a).finanskostnader), rad('Netto finans', a => R(a).netto_finans),
        rad('Resultat før skatt', a => R(a).resultat_foer_skatt), rad('Skattekostnad', a => R(a).skattekostnad),
        rad('Årsresultat', a => R(a).aarsresultat, true),
        { gruppe: 'Balanse' },
        rad('Anleggsmidler', a => B(a).anleggsmidler), rad('Omløpsmidler', a => B(a).omloepsmidler),
        rad('Bankinnskudd og kontanter', a => B(a).bank_og_kontanter), rad('Sum eiendeler', a => B(a).sum_eiendeler, true),
        rad('Innskutt egenkapital', a => B(a).innskutt_egenkapital), rad('Opptjent egenkapital', a => B(a).opptjent_egenkapital),
        rad('Sum egenkapital', a => B(a).egenkapital, true), rad('Langsiktig gjeld', a => B(a).langsiktig_gjeld),
        rad('Kortsiktig gjeld', a => B(a).kortsiktig_gjeld), rad('Sum gjeld', a => B(a).sum_gjeld, true),
        { gruppe: 'Nøkkeltall' },
        rad('Driftsmargin', a => N(a).driftsmargin_prosent, false, prosent), rad('Egenkapitalandel', a => N(a).egenkapitalandel_prosent, false, prosent),
        rad('Endring i driftsinntekter', a => N(a).endring_driftsinntekter_prosent, false, prosent),
        rad('Ansatte', a => a.ansatte, false, v => (v == null ? '' : nf.format(v))), rad('Revisjon', a => a.revisjon, false, v => v || ''),
      ].filter(Boolean);
      const kb = (1 - 0.4) / aar.length, vis = rader.filter((x, i) => !x.gruppe || (rader[i + 1] && !rader[i + 1].gruppe));
      del('Regnskap', `Beløp i 1 000 ${valuta || 'kr'}`, 22 + tabellH(vis) + 30);
      tabell([{ t: '', b: 0.4 }, ...aar.map(a => ({ t: String(a.aar), b: kb, h: true }))], vis);
      kildeLinje(r.kilde, r.type === 'konsern' ? 'Konsernregnskapet, med datterselskapene.' : null);
    } else if (r?.feilet || r?.merknad) {
      del('Regnskap');
      avsnitt(r.feilet ? ikkeHentet('Regnskapet') : r.merknad, { f: C.mut });
      kildeLinje(r.kilde || 'Regnskapsregisteret, Brønnøysundregistrene');
    }

    // Roller, signatur og prokura
    const grupper = ro?.grupper || [];
    if (grupper.length) {
      const roller = grupper.flatMap(g => g.roller);
      del('Roller', '', 22 + tabellH(roller) + 90);
      tabell([{ t: 'Rolle', b: 0.3 }, { t: 'Navn', b: 0.5 }, { t: 'Født / org.nr', b: 0.2, h: true }],
        roller.map(x => [x.rolle, `${x.navn}${x.avdod ? ' (død)' : ''}`, x.fodselsaar ? `f. ${x.fodselsaar}` : x.orgnr ? orgnrTekst(x.orgnr) : '']));
      const regel = f => f?.regel || (f?.kan_alene?.length ? `Kan signere alene: ${f.kan_alene.join(', ')}` : '');
      if (regel(ro.signatur) || regel(ro.prokura)) {
        L.y -= 6;
        felt([['Signatur', regel(ro.signatur) || 'Ingen registrert'], ['Prokura', regel(ro.prokura) || 'Ingen registrert']]);
      }
      kildeLinje(ro.kilde, ro.merknad);
    } else if (ro?.feilet) {
      del('Roller');
      avsnitt(ikkeHentet('Rollene'), { f: C.mut });
      kildeLinje('Enhetsregisteret, Brønnøysundregistrene');
    }

    // Eiere: aksjonærene og de endelige eierne. Merknad når aksjeselskapet ikke er i registeret, eller eierne ikke kunne hentes.
    const aksjeselskap = /aksjeselskap/i.test(s.organisasjonsform || '');
    if (ei?.feilet || (!ei?.aksjonaerer?.length && aksjeselskap && ei?.merknad)) {
      del('Aksjonærer');
      avsnitt(ei.feilet ? ikkeHentet('Eierne') : ei.merknad, { f: C.mut });
      kildeLinje(ei.kilde || 'Aksjonærregisteret, Skatteetaten');
    }
    if (ei?.aksjonaerer?.length) {
      const vis = ei.aksjonaerer.slice(0, 25);
      del(`Aksjonærer ${ei.aar || ''}`.trim(), [ei.antall_aksjonaerer && `${nf.format(ei.antall_aksjonaerer)} aksjonærer`, ei.totalt_aksjer && `${nf.format(ei.totalt_aksjer)} aksjer`].filter(Boolean).join(', '), 22 + tabellH(vis) + 30);
      tabell([{ t: 'Navn', b: 0.33 }, { t: 'Type', b: 0.12 }, { t: 'Sted', b: 0.16 }, { t: 'Aksjer', b: 0.15, h: true }, { t: 'Andel', b: 0.12, h: true }, { t: 'Året før', b: 0.12, h: true }],
        vis.map(a => [a.navn, a.type, a.sted || a.land, a.aksjer != null ? nf.format(a.aksjer) : '', prosent(a.andel_prosent, 2), prosent(a.andel_aaret_foer, 2)]));
      const flere = (ei.antall_aksjonaerer || ei.aksjonaerer.length) - vis.length;
      kildeLinje(ei.kilde, flere > 0 ? `Viser de ${nf.format(vis.length)} største av ${nf.format(vis.length + flere)} aksjonærer.` : null);
    }
    if (ei?.endelige_eiere?.length) {
      const erAndre = x => x.type === 'Andre aksjonærer', ee = ei.endelige_eiere.filter(x => !erAndre(x)).slice(0, 25);
      // Alle som ikke får plass, samlet i én rad til slutt
      const rest = ee.length < ei.endelige_eiere.length ? 100 - ee.reduce((a, x) => a + (x.andel_prosent || 0), 0) : 0;
      if (rest >= 0.01) ee.push({ navn: 'Andre eiere', type: '', andre: true, andel_prosent: rest });
      const gjennom = x => { const v = x.eier_gjennom || x.veier?.[0]?.via || [], n = (x.antall_veier || x.veier?.length || 1) - 1;
        return x.andre || x.type === 'Egne aksjer' ? '' : `${v.join(' -> ') || 'Direkte'}${n > 0 ? ` og ${n === 1 ? 'én vei' : `${n} veier`} til` : ''}`; };
      del('Endelige eiere', '', 22 + tabellH(ee) + 40);
      tabell([{ t: 'Navn', b: 0.31 }, { t: 'Type', b: 0.12 }, { t: 'Født / land', b: 0.12 }, { t: 'Eier gjennom', b: 0.33 }, { t: 'Andel', b: 0.12, h: true }],
        ee.map(x => [x.navn, x.type === 'Selskap' ? 'Ingen eiere i registeret' : x.type, x.fodselsaar ? `f. ${x.fodselsaar}` : x.land || '', gjennom(x), prosent(x.andel_prosent, 2)]));
      kildeLinje(ei.kilde, ei.om_endelige_eiere);
    }

    // Konsernet fra Enhetsregisteret
    if (ko?.feilet) {
      del('Konsern');
      avsnitt(ikkeHentet('Konsernet'), { f: C.mut });
      kildeLinje('Enhetsregisteret, Brønnøysundregistrene');
    }
    if (ko?.morselskap_paa_toppen) {
      const m = ko.morselskap_paa_toppen, dat = (ko.selskaper || []).filter(x => x.nivaa === 1);
      del('Konsern', '', 22 + 80 + (dat.length ? tabellH(dat.slice(0, 25)) : 0) + 30);
      felt([['Morselskap på toppen', `${m.navn} (${orgnrTekst(m.orgnr)})`], ['Dette selskapet', ko.valgt_selskap],
        ['Datterselskaper i konsernet', ko.antall_datterselskaper != null ? nf.format(ko.antall_datterselskaper) : '']]);
      if (dat.length) {
        tabell([{ t: 'Datterselskap', b: 0.44 }, { t: 'Org.nr', b: 0.16 }, { t: 'Eies av', b: 0.28 }, { t: 'Andel', b: 0.12, h: true }],
          dat.slice(0, 25).map(x => [x.navn, orgnrTekst(x.orgnr), (x.eies_av || '').replace(/ \(\d{9}\)$/, ''), (x.grunnlag || '').replace(/(\d)\s*%/g, '$1 %')]));
      }
      kildeLinje(ko.kilde, dat.length > 25 ? `Viser 25 av ${nf.format(dat.length)} datterselskaper på første nivå.` : null);
    }

    // Om rapporten
    del('Om rapporten');
    avsnitt('Rapporten viser opplysningene slik de stod i de offentlige registrene da den ble laget. Kløver gjengir tallene og opplysningene uten å endre dem, men kan ikke svare for feil i registrene. Endelige eiere er regnet ut av Kløver ved å følge eierkjeden gjennom selskaper, og er ikke Registeret over reelle rettighetshavere.', { str: 8.5, f: C.mut });
    const av = [profil?.navn, firma].filter(Boolean).join(', ');
    avsnitt(`Kilder: Enhetsregisteret og Regnskapsregisteret (Brønnøysundregistrene) og Aksjonærregisteret (Skatteetaten). Laget ${hentet}${av ? ` av ${av}` : ''} med Kløver Dashboard, kloverdata.no.`, { str: 8.5, f: C.mut });

    // Bunnen på hver side, når vi vet hvor mange sider det ble
    const N = L.sider.length;
    L.sider.forEach((ops, i) => {
      ops.push(`${farge(C.ln)} RG 0.6 w ${n(V)} 44 m ${n(W - V)} 44 l S`);
      const t = (x, tekst, just) => { const b = bredde(tekst, 7.5), xx = just === 'h' ? x - b : x; ops.push(`BT /F1 7.5 Tf ${farge(C.mut)} rg ${n(xx)} 32 Td <${hex(tekst)}> Tj ET`); };
      t(V, linjerMaks(`Firmarapport for ${s.navn} (${orgnrTekst(orgnr)})${merke === 'klover' ? ' · Kløver · kloverdata.no' : firma ? ` · ${firma}` : ''}`, CW - 60, 7.5, false, 1)[0], 'v');
      t(W - V, `Side ${i + 1} av ${N}`, 'h');
    });
    return pdf(L.sider, `Firmarapport – ${s.navn}`, { bilde: merke === 'egen' ? bilde : null, forfatter: merke === 'klover' ? 'Kløver' : firma || 'Firmarapport' });
  }

  window.firmarapport = async (orgnr, s, profil) => {
    const fil = await lag(orgnr, s, profil);
    lagreFil(fil, `${filnavn(`firmarapport ${s.navn}`)}.pdf`);
  };
  // Til testing: lager filen uten å lagre den
  window.firmarapportFil = lag;
})();
