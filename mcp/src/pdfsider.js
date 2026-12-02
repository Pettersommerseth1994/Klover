// Gjør sidene i et årsregnskap fra Regnskapsregisteret om til PNG-bilder, så Claude kan lese dem.
// Kopiene fra Brønnøysund er skannede sider uten tekst: ett svart-hvitt bilde per side (FlateDecode, 1 bit, DeviceGray).
// Et slikt bilde har nesten samme byteformat som en PNG, så vi trenger bare å pakke det om, ikke tegne siden.
// Andre bildetyper (JPEG, farger) støttes også der det er enkelt; ellers gir vi lenken.

const latin = buf => {
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return s;
};

// Alle bildene i PDF-en, i rekkefølgen de står i filen (én per side i Brønnøysunds kopier)
export function finnBilder(buf) {
  const txt = latin(buf), ut = [];
  const re = /obj\s*<<([\s\S]*?)>>\s*stream(\r\n|\n)/g;
  let m;
  while ((m = re.exec(txt))) {
    const d = m[1];
    if (!/\/Subtype\s*\/Image/.test(d)) continue;
    const num = k => +(d.match(new RegExp(`/${k}\\s+(\\d+)(?!\\s+\\d+\\s+R)`))?.[1] ?? NaN);
    const start = m.index + m[0].length, len = num('Length');
    if (!(len > 0)) continue;
    ut.push({
      w: num('Width'), h: num('Height'), bpc: num('BitsPerComponent'),
      filter: d.match(/\/Filter\s*\/(\w+)/)?.[1], farge: d.match(/\/ColorSpace\s*\/(\w+)/)?.[1],
      invert: /\/Decode\s*\[\s*1\s+0\s*\]/.test(d),
      data: buf.subarray(start, start + len),
    });
    re.lastIndex = start + len;
  }
  return ut;
}

const strom = (data, s) => new Response(new Blob([data]).stream().pipeThrough(s)).arrayBuffer().then(b => new Uint8Array(b));

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
const crc32 = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const out = new Uint8Array(12 + data.length), v = new DataView(out.buffer);
  v.setUint32(0, data.length);
  out.set([...type].map(c => c.charCodeAt(0)), 4);
  out.set(data, 8);
  v.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

// Ett bilde fra PDF-en som { data (base64), mimeType }, eller null når typen ikke støttes
export async function tilBilde(b) {
  if (b.filter === 'DCTDecode') return { data: base64(b.data), mimeType: 'image/jpeg' };
  if (b.filter !== 'FlateDecode' || !(b.w > 0) || !(b.h > 0)) return null;
  const kanaler = b.farge === 'DeviceGray' ? 1 : b.farge === 'DeviceRGB' ? 3 : 0;
  if (!kanaler || ![1, 8].includes(b.bpc) || (b.bpc === 1 && kanaler !== 1)) return null;
  const raw = await strom(b.data, new DecompressionStream('deflate'));
  const rad = Math.ceil(b.w * b.bpc * kanaler / 8);
  if (raw.length < rad * b.h) return null;
  // PNG: hver rad starter med en filterbyte (0 = ingen filter)
  const fil = new Uint8Array((rad + 1) * b.h);
  for (let y = 0; y < b.h; y++) {
    const r = raw.subarray(y * rad, (y + 1) * rad);
    fil.set(b.invert ? r.map(x => ~x & 0xff) : r, y * (rad + 1) + 1);
  }
  const ihdr = new Uint8Array(13), v = new DataView(ihdr.buffer);
  v.setUint32(0, b.w); v.setUint32(4, b.h);
  ihdr.set([b.bpc, kanaler === 1 ? 0 : 2, 0, 0, 0], 8);
  const idat = await strom(fil, new CompressionStream('deflate'));
  const deler = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', new Uint8Array())];
  const png = new Uint8Array(deler.reduce((s, d) => s + d.length, 0));
  let o = 0;
  for (const d of deler) { png.set(d, o); o += d.length; }
  return { data: base64(png), mimeType: 'image/png' };
}

export function base64(buf) {
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return btoa(s);
}

// «3», «1-6» eller «2,4,7-9» blir sidetall (1-basert), høyst maks sider
export function sidevalg(s, totalt, maks) {
  const ut = new Set();
  for (const del of String(s || '1-6').split(',')) {
    const [a, b] = del.trim().split('-').map(x => parseInt(x, 10));
    if (!(a >= 1)) continue;
    for (let i = a; i <= Math.min(b >= a ? b : a, totalt); i++) ut.add(i);
  }
  return [...ut].sort((x, y) => x - y).slice(0, maks);
}

// Revisjonsberetningen (brreg.js): hvert vedlegg i kopien har sin egen sidestørrelse, se revisjonsberetning der.
const MAKS_BERETNING = 7;
// Sammenhengende sider med lik størrelse: [{ fra, til, w, h }], sidetall fra 1
export function bolker(bilder) {
  const ut = [];
  bilder.forEach((b, i) => {
    const s = ut[ut.length - 1];
    if (s && s.w === b.w && s.h === b.h) s.til = i + 1;
    else ut.push({ fra: i + 1, til: i + 1, w: b.w, h: b.h });
  });
  return ut;
}
// Sidene som mest sannsynlig er revisjonsberetningen, og andre mulige steder. Forsiden er alltid Brønnøysunds, og
// bolker med samme størrelse som den er deres standardoppstillinger. Den største av de andre er selskapets eget regnskap.
// Prøvd på 13 reviderte regnskap for 2024 i ulike størrelser: beretningen var med i de valgte sidene for 12 av dem.
export function beretningssider(bilder) {
  const n = bilder.length, lengde = b => b.til - b.fra + 1, alle = bolker(bilder), forside = alle[0];
  const brreg = b => b.w === forside.w && b.h === forside.h;
  const erBrreg = side => alle.some(b => brreg(b) && side >= b.fra && side <= b.til);
  const egne = alle.filter(b => !brreg(b));
  if (!egne.length) return { sider: [], andre: [], eget_vedlegg: false };
  const storst = egne.reduce((m, b) => (lengde(b) > lengde(m) ? b : m));
  const sisteBrreg = Math.max(...alle.filter(brreg).map(b => b.til));
  const omraade = (fra, til) => (fra === til ? `${fra}` : `${fra}-${til}`);
  const rekke = (fra, til) => Array.from({ length: til - fra + 1 }, (_, i) => fra + i);
  // Andre steder å lete: starten og slutten av selskapets eget regnskap
  const ellers = [omraade(storst.fra, Math.min(storst.fra + 1, storst.til)), omraade(Math.max(storst.til - 2, storst.fra), storst.til)];
  // Beretningen er som regel 2 til 6 sider og står rett etter Brønnøysunds sider eller helt til slutt
  const poeng = b => (lengde(b) >= 2 ? 2 : 0) + (b.fra === sisteBrreg + 1 ? 1 : 0) + (b.til === n ? 1 : 0);
  const kandidater = egne.filter(b => b !== storst && lengde(b) <= MAKS_BERETNING).sort((a, b) => poeng(b) - poeng(a) || a.fra - b.fra);
  if (!kandidater.length) {
    // Ikke noe eget vedlegg: de første sidene etter Brønnøysunds og de siste sidene i dokumentet, der beretningen pleier å stå
    const valgt = [...new Set([storst.fra, storst.fra + 1, n - 1, n].filter(x => x >= storst.fra && x <= n))];
    return { sider: valgt, andre: [omraade(storst.fra, n)], eget_vedlegg: false };
  }
  // Et vedlegg på én side er ofte bare en del av beretningen (resten har samme størrelse som regnskapet): ta med sidene rundt
  const utvid = b => (lengde(b) > 1 ? rekke(b.fra, b.til) : [b.fra - 2, b.fra - 1, b.fra, b.fra + 1].filter(x => x >= 1 && x <= n && !erBrreg(x)));
  const valgt = utvid(kandidater[0]);
  const brukt = [kandidater[0]];
  // Like gode kandidater (for eksempel et brev rett etter Brønnøysunds sider og et vedlegg til slutt) sendes sammen
  for (const k of kandidater.slice(1)) {
    if (poeng(k) !== poeng(kandidater[0])) break;
    const sider = utvid(k);
    if (valgt.length + sider.length > MAKS_BERETNING) break;
    valgt.push(...sider);
    brukt.push(k);
  }
  const andre = [...kandidater.filter(k => !brukt.includes(k)).map(k => omraade(k.fra, k.til)), ...ellers];
  return { sider: [...new Set(valgt)].sort((x, y) => x - y), andre: [...new Set(andre)], eget_vedlegg: true };
}
