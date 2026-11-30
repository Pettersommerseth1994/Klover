// Oppslag i Brønnøysundregistrenes åpne API-er: Enhetsregisteret (selskaper, roller, konsern) og Regnskapsregisteret.
// Alt er åpne data (NLOD). Signatur og prokura finnes ikke i de åpne dataene og er ikke med.
import { hentJson, nice, rensk, runde, lenke, Kildefeil, kommunenummer } from './felles.js';
import { personsok, normTok } from '../../proxy/eierdata.js';

const ER = 'https://data.brreg.no/enhetsregisteret/api';
const KILDE_ER = 'Enhetsregisteret, Brønnøysundregistrene';

export const orgnr = s => {
  const o = String(s || '').replace(/\D/g, '');
  if (!/^\d{9}$/.test(o)) throw new Kildefeil('Organisasjonsnummeret må ha ni siffer.');
  return o;
};

const adresse = a => (a ? [...(a.adresse || []), [a.postnummer, nice(a.poststed)].filter(Boolean).join(' '), a.landkode && a.landkode !== 'NO' ? a.land : null].filter(Boolean).join(', ') : null);
const status = e => (e.slettet ? 'Slettet' : e.konkurs ? 'Konkurs' : e.underTvangsavviklingEllerTvangsopplosning ? 'Under tvangsavvikling eller tvangsoppløsning' : e.underAvvikling ? 'Under avvikling' : 'Aktiv');
const naering = e => [e.naeringskode1, e.naeringskode2, e.naeringskode3].filter(Boolean).map(n => `${n.kode} ${n.beskrivelse}`);

// ---------- Søk ----------
const SORT = { flest_ansatte: 'antallAnsatte,DESC', nyeste: 'stiftelsesdato,DESC', eldste: 'stiftelsesdato,ASC', navn: 'navn,ASC' };
export async function sokSelskap(a) {
  const p = new URLSearchParams();
  const navn = String(a.navn || '').trim();
  if (/^\d[\d\s]{8,10}$/.test(navn) && navn.replace(/\s/g, '').length === 9) p.set('organisasjonsnummer', navn.replace(/\s/g, ''));
  else if (navn) p.set('navn', navn);
  if (a.kommune) p.set('kommunenummer', await kommunenummer(a.kommune));
  if (a.naeringskode) p.set('naeringskode', a.naeringskode);
  if (a.organisasjonsform) p.set('organisasjonsform', a.organisasjonsform.toUpperCase());
  if (a.min_ansatte != null) p.set('fraAntallAnsatte', a.min_ansatte);
  if (a.maks_ansatte != null) p.set('tilAntallAnsatte', a.maks_ansatte);
  if (a.stiftet_fra) p.set('fraStiftelsesdato', a.stiftet_fra);
  if (a.stiftet_til) p.set('tilStiftelsesdato', a.stiftet_til);
  if (a.konkurs != null) p.set('konkurs', a.konkurs);
  if (a.under_avvikling != null) p.set('underAvvikling', a.under_avvikling);
  if (a.mva_registrert != null) p.set('registrertIMvaregisteret', a.mva_registrert);
  if (![...p.keys()].length) throw new Kildefeil('Oppgi minst ett søkekriterium, for eksempel navn, kommune eller næringskode.');
  if (SORT[a.sortering]) p.set('sort', SORT[a.sortering]);
  const antall = a.antall ?? 20, side = a.side ?? 0;
  if ((side + 1) * antall > 10000) throw new Kildefeil('Enhetsregisteret viser bare de første 10 000 treffene. Snevre inn søket.');
  p.set('size', antall);
  p.set('page', side);
  const d = await hentJson(`${ER}/enheter?${p}`, 3600, 'Enhetsregisteret');
  const liste = d?._embedded?.enheter || [];
  return rensk({
    treff_totalt: d?.page?.totalElements ?? 0, side, viser: liste.length,
    selskaper: liste.map(e => ({
      orgnr: e.organisasjonsnummer, navn: nice(e.navn), form: e.organisasjonsform?.kode,
      kommune: nice(e.forretningsadresse?.kommune || e.postadresse?.kommune),
      naering: e.naeringskode1 ? `${e.naeringskode1.kode} ${e.naeringskode1.beskrivelse}` : null,
      ansatte: e.harRegistrertAntallAnsatte ? e.antallAnsatte : null, stiftet: e.stiftelsesdato,
      status: status(e) === 'Aktiv' ? null : status(e),
    })),
    merknad: a.kommune ? 'Kommunefilteret treffer selskaper som i dag har forretningsadresse eller postadresse i kommunen, ikke nødvendigvis der de ble stiftet.' : null,
    kilde: KILDE_ER,
  });
}

// ---------- Selskap ----------
export async function selskap(o) {
  let e = await hentJson(`${ER}/enheter/${o}`, 21600, 'Enhetsregisteret'), under = false;
  if (!e) { e = await hentJson(`${ER}/underenheter/${o}`, 21600, 'Enhetsregisteret'); under = !!e; }
  if (!e) return { orgnr: o, funnet: false, merknad: 'Finnes ikke i Enhetsregisteret.' };
  if (e.slettet) return rensk({ orgnr: o, navn: nice(e.navn), status: 'Slettet', slettedato: e.slettedato, kilde: KILDE_ER });
  return rensk({
    orgnr: o, navn: nice(e.navn),
    type: under ? 'Underenhet (avdeling eller bedrift som hører til en hovedenhet)' : null,
    hovedenhet: under ? e.overordnetEnhet : null,
    organisasjonsform: e.organisasjonsform ? `${e.organisasjonsform.beskrivelse} (${e.organisasjonsform.kode})` : null,
    status: status(e),
    stiftet: e.stiftelsesdato, oppstart: e.oppstartsdato,
    registrert_i_enhetsregisteret: e.registreringsdatoEnhetsregisteret,
    registrert_i_foretaksregisteret: e.registrertIForetaksregisteret ? e.registreringsdatoForetaksregisteret || true : false,
    forretningsadresse: adresse(e.forretningsadresse || e.beliggenhetsadresse),
    postadresse: adresse(e.postadresse),
    kommune: (e.forretningsadresse || e.beliggenhetsadresse) ? `${nice((e.forretningsadresse || e.beliggenhetsadresse).kommune)} (${(e.forretningsadresse || e.beliggenhetsadresse).kommunenummer})` : null,
    kontakt: { epost: e.epostadresse, telefon: e.telefon, mobil: e.mobil, nettside: e.hjemmeside },
    naering: naering(e),
    sektor: e.institusjonellSektorkode ? `${e.institusjonellSektorkode.kode} ${e.institusjonellSektorkode.beskrivelse}` : null,
    ansatte: e.harRegistrertAntallAnsatte ? e.antallAnsatte : 'Ikke registrert',
    ansatte_oppdatert: e.registreringsdatoAntallAnsatteNAVAaregisteret,
    kapital: e.kapital ? { type: e.kapital.type, belop: e.kapital.belop, valuta: e.kapital.valuta, antall_aksjer: e.kapital.antallAksjer } : null,
    mva_registrert: e.registrertIMvaregisteret,
    i_konsern: e.erIKonsern,
    overordnet_enhet: !under ? e.overordnetEnhet : null,
    formaal: e.vedtektsfestetFormaal?.join(' '),
    aktivitet: e.aktivitet?.join(' '),
    tidligere_navn: (e.historiskeNavn || []).map(h => ({ navn: nice(h.navn), fra: h.fraDato?.slice(0, 10), til: h.tilDato?.slice(0, 10) })),
    siste_aarsregnskap: e.sisteInnsendteAarsregnskap,
    lenke: under ? null : lenke(o),
    kilde: KILDE_ER,
  });
}

// ---------- Regnskap ----------
const pst = (a, b) => (a != null && b ? runde(a / b * 100, 1) : null);
function regnskapsaar(r, forrige) {
  const res = r.resultatregnskapResultat || {}, dr = res.driftsresultat || {}, fin = res.finansresultat || {};
  const eid = r.eiendeler || {}, eg = r.egenkapitalGjeld || {}, ek = eg.egenkapital || {}, gj = eg.gjeldOversikt || {};
  const inntekt = dr.driftsinntekter?.sumDriftsinntekter, fInntekt = forrige?.resultatregnskapResultat?.driftsresultat?.driftsinntekter?.sumDriftsinntekter;
  return {
    aar: +r.regnskapsperiode?.tilDato?.slice(0, 4),
    periode: `${r.regnskapsperiode?.fraDato} til ${r.regnskapsperiode?.tilDato}`,
    valuta: r.valuta,
    regnskapsregler: r.regnkapsprinsipper?.regnskapsregler,
    smaa_foretak: r.regnkapsprinsipper?.smaaForetak,
    revisjon: r.revisjon?.fravalgRevisjon ? 'Fravalgt' : r.revisjon?.ikkeRevidertAarsregnskap ? 'Ikke revidert' : 'Revidert',
    avviklingsregnskap: r.avviklingsregnskap || null,
    resultat: {
      salgsinntekter: dr.driftsinntekter?.salgsinntekter, sum_driftsinntekter: inntekt,
      loennskostnad: dr.driftskostnad?.loennskostnad, sum_driftskostnader: dr.driftskostnad?.sumDriftskostnad,
      driftsresultat: dr.driftsresultat,
      finansinntekter: fin.finansinntekt?.sumFinansinntekter, finanskostnader: fin.finanskostnad?.sumFinanskostnad,
      rentekostnader: fin.finanskostnad?.annenRentekostnad, netto_finans: fin.nettoFinans,
      resultat_foer_skatt: res.ordinaertResultatFoerSkattekostnad, skattekostnad: res.ordinaertResultatSkattekostnad,
      aarsresultat: res.aarsresultat, totalresultat: res.totalresultat,
    },
    balanse: {
      goodwill: eid.goodwill, varer: eid.sumVarer, fordringer: eid.sumFordringer, investeringer: eid.sumInvesteringer,
      bank_og_kontanter: eid.sumBankinnskuddOgKontanter, anleggsmidler: eid.anleggsmidler?.sumAnleggsmidler,
      omloepsmidler: eid.omloepsmidler?.sumOmloepsmidler, sum_eiendeler: eid.sumEiendeler,
      innskutt_egenkapital: ek.innskuttEgenkapital?.sumInnskuttEgenkaptial, opptjent_egenkapital: ek.opptjentEgenkapital?.sumOpptjentEgenkapital,
      egenkapital: ek.sumEgenkapital, langsiktig_gjeld: gj.langsiktigGjeld?.sumLangsiktigGjeld,
      kortsiktig_gjeld: gj.kortsiktigGjeld?.sumKortsiktigGjeld, sum_gjeld: gj.sumGjeld,
    },
    // Regnet ut av tallene over
    noekkeltall: {
      driftsmargin_prosent: inntekt > 0 ? pst(dr.driftsresultat, inntekt) : null,
      egenkapitalandel_prosent: eid.sumEiendeler > 0 ? pst(ek.sumEgenkapital, eid.sumEiendeler) : null,
      endring_driftsinntekter_prosent: fInntekt > 0 && inntekt != null ? runde((inntekt / fInntekt - 1) * 100, 1) : null,
    },
  };
}
// Forbeholdet som alltid følger det anslåtte utbyttet
export const UTBYTTE_FORBEHOLD = 'ANSLAG, ikke et tall fra registeret. Regnet ut som årsresultatet minus økningen i opptjent egenkapital fra året før. Regnskapsregisterets åpne data har ikke utdelt utbytte, så det faktiske utbyttet kan avvike, for eksempel ved tilbakekjøp av egne aksjer, konsernbidrag eller andre bevegelser i egenkapitalen. Tatt ut når tallene tyder på fusjon eller fisjon.';
// Anslått utbytte: årsresultatet minus økningen i opptjent egenkapital fra året før, med de samme
// unntakene som scripts/bygg_database.py. Regnes av registertallene i svaret, så valutaen er den samme.
function anslattUtbytte(r, p) {
  if (!p || r.valuta !== p.valuta) return null;
  if (+r.regnskapsperiode?.tilDato?.slice(0, 4) - +p.regnskapsperiode?.tilDato?.slice(0, 4) !== 1) return null;
  const ek = x => x.egenkapitalGjeld?.egenkapital;
  const net = r.resultatregnskapResultat?.aarsresultat, oek = ek(r)?.opptjentEgenkapital?.sumOpptjentEgenkapital, poek = ek(p)?.opptjentEgenkapital?.sumOpptjentEgenkapital;
  if (net == null || oek == null || poek == null) return null;
  const div = Math.max(0, Math.round(net - (oek - poek)));
  const eq = ek(r)?.sumEgenkapital, peq = ek(p)?.sumEgenkapital;
  if (peq > 1e6 && eq != null && eq < peq * 0.1) return null; // nesten hele egenkapitalen borte: fusjon eller fisjon, ikke utbytte
  if (div > Math.max(0, (peq || 0) + net) * 1.05 + 1e6) return null; // mer enn selskapet hadde å dele ut: feil i tallene
  return div || null;
}
export async function regnskap(env, o, type = 'selskap') {
  const alle = await hentJson(`https://data.brreg.no/regnskapsregisteret/regnskap/${o}`, 86400, 'Regnskapsregisteret');
  if (!alle?.length) return { orgnr: o, funnet: false, merknad: 'Regnskapsregisteret har ingen regnskap for dette organisasjonsnummeret. Enkeltpersonforetak og mange foreninger leverer ikke regnskap dit.' };
  const T = type.toUpperCase();
  const valgt = alle.filter(r => r.regnskapstype === T).sort((a, b) => a.regnskapsperiode.tilDato.localeCompare(b.regnskapsperiode.tilDato));
  const typer = [...new Set(alle.map(r => r.regnskapstype.toLowerCase()))];
  if (!valgt.length) return { orgnr: o, funnet: false, merknad: `Det finnes ikke ${type}regnskap. Tilgjengelig: ${typer.join(', ')}.` };
  const aar = valgt.map((r, i) => {
    const y = regnskapsaar(r, valgt[i - 1]);
    const div = type === 'selskap' ? anslattUtbytte(r, valgt[i - 1]) : null;
    if (div) y.anslatt_utbytte = { belop: div, valuta: r.valuta, forbehold: UTBYTTE_FORBEHOLD };
    return y;
  }).reverse();
  // Antall ansatte per år fra regnskapsdatabasen bak topplistene (der selskapet er med)
  try {
    const { results } = await env.DB.prepare('SELECT ar, ans FROM aar WHERE org = ?').bind(o).all();
    for (const r of results) { const y = aar.find(x => x.aar === r.ar); if (y && r.ans) y.ansatte = r.ans; }
  } catch (e) { console.error('ansatte', e?.message || e); }
  return rensk({
    orgnr: o, type, andre_typer: typer.filter(t => t !== type), aar,
    merknad: aar.some(y => y.valuta && y.valuta !== 'NOK') ? 'Tallene er i valutaen selskapet rapporterer i.' : null,
    lenke: lenke(o), kilde: 'Regnskapsregisteret, Brønnøysundregistrene',
  });
}

// ---------- Roller ----------
const fulltNavn = n => [n?.fornavn, n?.mellomnavn, n?.etternavn].filter(Boolean).join(' ');
export async function roller(env, o) {
  const d = await hentJson(`${ER}/enheter/${o}/roller`, 21600, 'Enhetsregisteret');
  if (!d) return { orgnr: o, funnet: false, merknad: 'Finnes ikke i Enhetsregisteret, eller har ingen registrerte roller.' };
  const grupper = (d.rollegrupper || []).map(g => ({
    gruppe: g.type?.beskrivelse,
    roller: g.roller.filter(r => !r.avregistrert && !r.fratraadt).map(r => ({
      rolle: r.type?.beskrivelse,
      navn: r.person ? fulltNavn(r.person.navn) : r.enhet ? nice(r.enhet.navn?.join(' ')) : null,
      fodselsaar: r.person?.fodselsdato?.slice(0, 4),
      orgnr: r.enhet?.organisasjonsnummer,
      avdod: r.person?.erDoed || null,
      valgt_av: r.valgtAv?.beskrivelse,
      _person: r.person,
    })),
  })).filter(g => g.roller.length);
  // Kobler personene til Aksjonærregisteret (navn og fødselsår), så eierskapet deres kan slås opp med verktøyet eierskap
  if (env.EIERE) {
    const pers = grupper.flatMap(g => g.roller).filter(r => r._person && !r.avdod).slice(0, 25);
    await Promise.all(pers.map(async r => {
      const want = normTok(r.navn);
      const hit = (await personsok(env, r.navn, 40)).find(x => x[2] === r.fodselsaar && want.every(t => normTok(x[1]).includes(t)));
      if (hit) r.person_id = hit[0];
    }));
  }
  for (const g of grupper) for (const r of g.roller) delete r._person;
  return rensk({
    orgnr: o, grupper,
    merknad: 'Bare nåværende roller. Signatur og prokura er ikke med (finnes ikke i de åpne dataene fra Brønnøysundregistrene).',
    lenke: lenke(o), kilde: KILDE_ER,
  });
}

// ---------- Konsern ----------
export async function konsern(o) {
  const d = await hentJson(`${ER}/konsernstruktur/${o}`, 86400, 'Enhetsregisteret');
  if (!d) return { orgnr: o, i_konsern: false, merknad: 'Enhetsregisteret har ingen konsernstruktur for dette selskapet.', kilde: KILDE_ER };
  const flat = [];
  const gaa = (n, nivaa) => { for (const c of n.children || []) { flat.push({ c, nivaa }); gaa(c, nivaa + 1); } };
  gaa(d, 1);
  const MAKS = 300, valgt = flat.find(x => x.c.organisasjonsnummer === o);
  return rensk({
    orgnr: o,
    morselskap_paa_toppen: { orgnr: d.organisasjonsnummer, navn: nice(d.navn), form: d.organisasjonsform?.kode },
    valgt_selskap: d.organisasjonsnummer === o ? 'Er morselskapet på toppen' : valgt ? `Ligger på nivå ${valgt.nivaa} under toppen` : null,
    antall_datterselskaper: flat.length,
    selskaper: flat.slice(0, MAKS).map(({ c, nivaa }) => ({
      nivaa, orgnr: c.organisasjonsnummer, navn: nice(c.navn), form: c.organisasjonsform?.kode,
      eies_av: `${nice(c.parentNavn)} (${c.parentOrganisasjonsnummer})`, grunnlag: c.grunnlag, knytning: c.knytningsform?.beskrivelse, dato: c.dato,
    })),
    flere: flat.length > MAKS ? `${flat.length - MAKS} selskaper til er ikke vist.` : null,
    kilde: `${KILDE_ER} (konsernstruktur)`,
  });
}
