// Bransjetall fra Statistisk sentralbyrå (SSB), statistikkbanken (PxWebApi v2). Lisens CC BY 4.0, kilde: Statistisk sentralbyrå.
//   14966  Foreløpige tall per næring (SN2025, ned til tre siffer): foretak, sysselsatte, netto omsetning. Siste år.
//   12910  Hovedtall per næring (SN2007, ned til fem siffer): omsetning, driftsresultat, lønn, investeringer. Til og med 2024.
//   12937  Hovedtall per fylke og næring (SN2007, to og tre siffer): bedrifter, sysselsatte, omsetning, lønn.
// Enhetsregisteret bruker SN2025, mens de fulle hovedtallene bare finnes etter SN2007. Begge vises med SSBs egne navn.
// SSB tillater 40 kall i minuttet per IP-adresse, så alt caches i en uke (tallene endres omtrent én gang i året).
import { hentJson, Kildefeil, rensk } from './felles.js';

const API = 'https://data.ssb.no/api/pxwebapi/v2/tables';
const UKE = 604800;

const meta = id => hentJson(`${API}/${id}/metadata?lang=no`, UKE, 'SSB');
async function koder(id, dim) {
  const m = await meta(id);
  return m?.dimension?.[dim]?.category || { index: {}, label: {} };
}

// Henter en tabell og gjør JSON-stat2 om til rader: én rad per kombinasjon av de andre dimensjonene, med målene som felt
async function tabell(id, valg) {
  const q = Object.entries(valg).map(([k, v]) => `valueCodes%5B${k}%5D=${encodeURIComponent(v)}`).join('&');
  const d = await hentJson(`${API}/${id}/data?lang=no&${q}`, UKE, 'SSB');
  const dims = d.id, size = d.size, cats = dims.map(k => {
    const c = d.dimension[k].category;
    return Object.entries(c.index).sort((a, b) => a[1] - b[1]).map(([kode]) => ({ kode, label: c.label?.[kode] ?? kode }));
  });
  const rader = new Map();
  for (let i = 0; i < d.value.length; i++) {
    let rest = i;
    const pos = new Array(dims.length);
    for (let j = dims.length - 1; j >= 0; j--) { pos[j] = rest % size[j]; rest = Math.floor(rest / size[j]); }
    const key = dims.map((k, j) => (k === 'ContentsCode' ? '' : cats[j][pos[j]].kode)).join('|');
    const rad = rader.get(key) || Object.fromEntries(dims.filter(k => k !== 'ContentsCode').map(k => [k, cats[dims.indexOf(k)][pos[dims.indexOf(k)]]]));
    rad[cats[dims.indexOf('ContentsCode')][pos[dims.indexOf('ContentsCode')]].kode] = d.value[i];
    rader.set(key, rad);
  }
  return { rader: [...rader.values()], oppdatert: d.updated?.slice(0, 10) };
}

// Nærmeste kode som finnes i tabellen: «62.100» → «62.10» → «62.1» → «62»
function naermeste(kode, index) {
  let k = kode;
  while (k) {
    if (k in index) return k;
    k = k.includes('.') ? k.slice(0, -1).replace(/\.$/, '') : '';
  }
  return null;
}

const MAAL_2007 = {
  Enheter: 'foretak', Sysselsatte: 'sysselsatte', Arsverk: 'aarsverk', Oms: 'omsetning_mill_kr', Produksjonsverdi: 'produksjonsverdi_mill_kr',
  BearbVerdi: 'bearbeidingsverdi_mill_kr', BruttoDriftsres: 'brutto_driftsresultat_mill_kr', Lonnskost: 'lonnskostnader_mill_kr', BruttoInvesteringer: 'bruttoinvesteringer_mill_kr',
};

export async function bransjetall({ naeringskode, sn2007_kode, fylke }) {
  const kode = String(naeringskode || '').trim().toUpperCase();
  if (!/^([A-U]|\d{2}(\.\d{1,3})?)$/.test(kode)) throw new Kildefeil('Oppgi en næringskode, for eksempel «62», «62.100» eller «56.101», eller en bokstav for et næringshovedområde.');
  const ut = { naeringskode: kode };

  // 1. Foreløpige tall for siste år, SN2025
  const k25 = await koder(14966, 'NACE2025');
  const valgt25 = naermeste(kode, k25.index);
  if (valgt25) {
    const foreldre = /^\d{2}\./.test(valgt25) ? [valgt25.slice(0, 2), valgt25] : [valgt25];
    const t = await tabell(14966, { NACE2025: foreldre.join(','), SyssGrp: '000', ContentsCode: 'Foretak,Sysselsetting,NettoOmsetning', Tid: 'top(1)' });
    ut.siste_aar_foreloepig = t.rader.map(r => ({
      aar: +r.Tid.kode, standard: 'SN2025', kode: r.NACE2025.kode, bransje: r.NACE2025.label,
      foretak: r.Foretak, sysselsatte: r.Sysselsetting, netto_omsetning_mill_kr: r.NettoOmsetning,
    }));
  }

  // 2. Fulle hovedtall de tre siste årene, SN2007
  if (/^\d/.test(kode) || sn2007_kode) {
    const k07 = await koder(12910, 'NACE2007');
    const valgt07 = sn2007_kode ? naermeste(String(sn2007_kode).trim(), k07.index) : naermeste(kode.slice(0, 2), k07.index);
    if (valgt07) {
      const t = await tabell(12910, { NACE2007: valgt07, Enhet: '1', ContentsCode: Object.keys(MAAL_2007).join(','), Tid: 'top(3)' });
      ut.hovedtall = {
        standard: 'SN2007', kode: valgt07, bransje: k07.label[valgt07],
        aar: t.rader.map(r => ({ aar: +r.Tid.kode, ...Object.fromEntries(Object.entries(MAAL_2007).map(([m, navn]) => [navn, r[m]])) })).sort((a, b) => b.aar - a.aar),
        oppdatert: t.oppdatert,
      };
    }
  }

  // 3. Per fylke, SN2007, to siffer
  if (fylke) {
    const reg = await koder(12937, 'Region');
    const rkode = Object.keys(reg.index).find(k => String(reg.label[k]).toLowerCase() === String(fylke).toLowerCase());
    if (!rkode) throw new Kildefeil(`SSB har ikke fylkestall for «${fylke}». Bruk fylkesnavnet slik det er i dag, for eksempel «Vestland».`);
    const k = await koder(12937, 'NACE2007');
    const valgt = naermeste(sn2007_kode ? String(sn2007_kode).slice(0, 4) : kode.slice(0, 2), k.index);
    if (valgt) {
      const t = await tabell(12937, { Region: rkode, NACE2007: valgt, ContentsCode: 'Bedrifter,Sysselsatte,Oms,Lonn', Tid: 'top(1)' });
      const r = t.rader[0];
      ut.fylke = r && { fylke: reg.label[rkode], aar: +r.Tid.kode, standard: 'SN2007', kode: valgt, bransje: k.label[valgt], bedrifter: r.Bedrifter, sysselsatte: r.Sysselsatte, omsetning_mill_kr: r.Oms, lonn_mill_kr: r.Lonn };
    }
  }

  if (!ut.siste_aar_foreloepig && !ut.hovedtall) throw new Kildefeil(`SSB har ikke tall for næringskoden ${kode}.`);
  return rensk({
    ...ut,
    merknad: 'SSB bruker to næringsstandarder. Enhetsregisteret bruker SN2025, og de foreløpige tallene for siste år finnes etter den (ned til tre siffer). De fulle hovedtallene (omsetning, driftsresultat, lønn) finnes bare etter den eldre SN2007, og vises for samme tosifrede næring. Sjekk bransjenavnene før du sammenligner. Beløp i millioner kroner. Tomme felt er tall SSB ikke publiserer.',
    kilde: 'Statistisk sentralbyrå (SSB), statistikkbanken tabell 14966, 12910 og 12937 (CC BY 4.0)',
  });
}
