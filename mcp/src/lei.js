// LEI fra GLEIF (Global Legal Entity Identifier Foundation, api.gleif.org, CC0): LEI-koden og om den er gyldig,
// morselskapet og det øverste morselskapet, også i utlandet, datterselskapene med land, og ISIN-kodene til
// verdipapirene selskapet har utstedt. Konsernforholdene er regnskapsmessig konsolidering slik selskapene selv har
// rapportert dem til GLEIF. Bare selskaper med LEI står der: typisk børsnoterte selskaper, banker og forsikring, og
// selskaper som handler verdipapirer eller derivater. Organisasjonsnummeret står både med og uten mellomrom hos GLEIF.
import { hentJson, rensk, nice } from './felles.js';

const G = 'https://api.gleif.org/api/v1';
const KILDE = 'GLEIF (Global Legal Entity Identifier Foundation)';
const dato = s => (s ? String(s).slice(0, 10) : null);
let landnavn = null;
try { landnavn = new Intl.DisplayNames(['nb'], { type: 'region' }); } catch { /* landkoden brukes da */ }
const land = k => (k ? (landnavn?.of(k) || k) : null);
// GLEIF har mange navn og steder med store bokstaver, de skrives som ellers i Kløver
const pen = t => (t && t === t.toUpperCase() ? nice(t) : t);

const STATUS = {
  ISSUED: 'Gyldig', LAPSED: 'Utløpt (ikke fornyet)', PENDING_TRANSFER: 'Gyldig, under overføring', PENDING_ARCHIVAL: 'Under avslutning',
  RETIRED: 'Avsluttet', MERGED: 'Avsluttet (fusjonert)', DUPLICATE: 'Avsluttet (duplikat)', ANNULLED: 'Annullert',
};
// Når et selskap ikke oppgir morselskap, sier det hvorfor
const UNNTAK = {
  NATURAL_PERSONS: 'Ingen: kontrolleres ikke gjennom et annet selskap',
  NON_CONSOLIDATING: 'Ingen som konsoliderer selskapet i regnskapet sitt',
  NO_KNOWN_PERSON: 'Ingen kjent eier',
  NO_LEI: 'Morselskapet har ikke LEI',
  NON_PUBLIC: 'Selskapet oppgir ikke morselskapet (ikke offentlig)',
  BINDING_LEGAL_COMMITMENTS: 'Kan ikke oppgis av juridiske grunner', LEGAL_OBSTACLES: 'Kan ikke oppgis av juridiske grunner',
  DISCLOSURE_DETRIMENTAL: 'Kan skade selskapet å oppgi', DETRIMENT_NOT_EXCLUDED: 'Kan skade selskapet å oppgi',
  CONSENT_NOT_OBTAINED: 'Morselskapet har ikke samtykket',
};

// Et selskap i GLEIF, kort: navn, LEI, land og by, organisasjonsnummer for norske selskaper og LEI-status
const kortSelskap = r => {
  const e = r.attributes.entity, norsk = e.jurisdiction === 'NO' || e.legalAddress?.country === 'NO';
  return rensk({
    navn: pen(e.legalName?.name), lei: r.id, land: land(e.legalAddress?.country), sted: pen(e.legalAddress?.city),
    orgnr: norsk && /^\d{3} ?\d{3} ?\d{3}$/.test(e.registeredAs || '') ? e.registeredAs.replace(/ /g, '') : null,
    lei_status: STATUS[r.attributes.registration?.status] || r.attributes.registration?.status,
  });
};
const hent = (sti, ttl = 86400) => hentJson(`${G}/${sti}`, ttl, 'GLEIF');

// Morselskapet (direkte eller øverste), eller grunnen til at det ikke er oppgitt
async function mor(lei, hvilken) {
  const p = await hent(`lei-records/${lei}/${hvilken}-parent`);
  if (p?.data) return kortSelskap(p.data);
  const u = await hent(`lei-records/${lei}/${hvilken}-parent-reporting-exception`).catch(() => null);
  const grunn = u?.data?.attributes?.reason;
  return grunn ? { ikke_oppgitt: UNNTAK[grunn] || grunn } : null;
}

// Hele oppslaget for ett organisasjonsnummer
export async function lei(o) {
  const medMellomrom = `${o.slice(0, 3)} ${o.slice(3, 6)} ${o.slice(6)}`;
  const sok = await Promise.all([medMellomrom, o].map(v => hent(`lei-records?filter%5Bentity.registeredAs%5D=${encodeURIComponent(v)}&page%5Bsize%5D=10`)));
  const r = sok.flatMap(s => s?.data || []).find(x => x.attributes.entity.jurisdiction === 'NO' || x.attributes.entity.legalAddress?.country === 'NO');
  if (!r) return { orgnr: o, har_lei: false, merknad: 'Selskapet har ingen LEI-kode hos GLEIF. LEI brukes mest av børsnoterte selskaper, banker og forsikring, og selskaper som handler verdipapirer eller derivater.', kilde: KILDE };

  const id = r.id, reg = r.attributes.registration;
  const [direkte, overste, barn, alleBarn, isin] = await Promise.all([
    mor(id, 'direct').catch(() => null),
    mor(id, 'ultimate').catch(() => null),
    hent(`lei-records/${id}/direct-children?page%5Bsize%5D=100`).catch(() => null),
    hent(`lei-records/${id}/ultimate-children?page%5Bsize%5D=1`).catch(() => null),
    hent(`lei-records/${id}/isins?page%5Bsize%5D=50`).catch(() => null),
  ]);
  const datter = (barn?.data || []).map(kortSelskap);
  const iUtlandet = datter.filter(d => d.land && d.land !== land('NO')).length;
  const overstUtland = overste?.land && overste.land !== land('NO');
  return rensk({
    orgnr: o,
    har_lei: true,
    lei: id,
    navn: pen(r.attributes.entity.legalName?.name),
    lei_status: STATUS[reg?.status] || reg?.status,
    neste_fornyelse: dato(reg?.nextRenewalDate),
    forst_registrert: dato(reg?.initialRegistrationDate),
    morselskap: direkte,
    oeverste_morselskap: overste,
    oeverste_morselskap_i_utlandet: overstUtland ? true : null,
    datterselskaper_direkte: datter,
    antall_datterselskaper_direkte: barn?.meta?.pagination?.total ?? datter.length,
    antall_datterselskaper_i_utlandet: datter.length ? iUtlandet : null,
    antall_datterselskaper_alle_ledd: alleBarn?.meta?.pagination?.total ?? null,
    isin: (isin?.data || []).map(x => x.attributes?.isin).filter(Boolean),
    antall_isin: isin?.meta?.pagination?.total ?? null,
    merknad: 'Morselskap og datterselskaper er regnskapsmessig konsolidering slik selskapene selv har rapportert det til GLEIF. Bare selskaper med LEI er med, så listen over datterselskaper er sjelden komplett. Norske datterselskaper uten LEI finnes i konsern.',
    lenke: `https://search.gleif.org/#/record/${id}`,
    kilde: KILDE,
  });
}
