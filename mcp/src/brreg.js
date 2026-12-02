// Oppslag i Brønnøysundregistrenes åpne API-er: Enhetsregisteret (selskaper, roller, konsern) og Regnskapsregisteret.
// Alt er åpne data (NLOD). Signatur og prokura kommer fra Fullmakttjenesten, den åpne varianten uten fødselsnummer.
import { hentJson, nice, rensk, runde, lenke, Kildefeil, kommunenummer } from './felles.js';
import { personsok, normTok } from '../../proxy/eierdata.js';
import { finnBilder, tilBilde, sidevalg, beretningssider } from './pdfsider.js';
import { vervId } from './verv.js';
import { ansattePerMaaned } from './ansatte.js';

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
  // Historikken for antall ansatte hentes samtidig. Den brukes bare for hovedenheter med registrerte ansatte.
  const historikk = ansattePerMaaned(o).catch(() => null);
  let e = await hentJson(`${ER}/enheter/${o}`, 21600, 'Enhetsregisteret'), under = false;
  if (!e) { e = await hentJson(`${ER}/underenheter/${o}`, 21600, 'Enhetsregisteret'); under = !!e; }
  if (!e) return { orgnr: o, funnet: false, merknad: 'Finnes ikke i Enhetsregisteret.' };
  if (e.slettet) return rensk({ orgnr: o, navn: nice(e.navn), status: 'Slettet', slettedato: e.slettedato, kilde: KILDE_ER });
  let ansatteMnd = !under && e.harRegistrertAntallAnsatte ? await historikk : null;
  if (ansatteMnd?.length) ansatteMnd.at(-1).ansatte = e.antallAnsatte;
  if (ansatteMnd?.length < 3) ansatteMnd = null;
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
    ansatte_per_maaned: ansatteMnd,
    om_ansatte_per_maaned: ansatteMnd ? 'Fra endringsloggen til Enhetsregisteret, som oppdaterer tallet én gang i måneden. Historikken finnes fra september 2025. Siste måned er tallet som står i registeret nå.' : null,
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

// Signatur og prokura fra Fullmakttjenesten (https://data.brreg.no/fullmakt/docs/index.html). Den åpne varianten gir
// fødselsdato; vi viser bare fødselsåret, som ellers i rollene.
const FULLMAKT = 'https://data.brreg.no/fullmakt/enheter';
const MAKS_KOMB = 12;
const pr = p => `${p.navn}${p.fodselsdato ? ` (${p.rolle?.tekstforklaring}, f. ${p.fodselsdato.slice(-4)})` : ` (${p.rolle?.tekstforklaring})`}`;
async function fullmakt(o, type) {
  const navn = type === 'signatur' ? 'Signatur' : 'Prokura';
  let d;
  try {
    d = await hentJson(`${FULLMAKT}/${o}/${type}`, 21600, 'Fullmakttjenesten');
  } catch {
    return { merknad: `${navn} kunne ikke hentes akkurat nå. Prøv igjen senere.` };
  }
  // «Ingen treff» kommer som en liste med en melding, eller som 404
  if (!d || Array.isArray(d)) return { registrert: false, merknad: `Ingen ${navn.toLowerCase()} er registrert.` };
  const st = d.status || {}, g = d.signeringsGrunnlag;
  if (st.rutineStatus?.kode && st.rutineStatus.kode !== 'OK' || !g) {
    return { merknad: `Brønnøysundregistrene kan ikke slå opp ${navn.toLowerCase()} maskinelt for denne virksomheten (${st.rutineStatus?.tekstforklaring || 'ukjent grunn'}). Se virksomheten på brreg.no.` };
  }
  const komb = d.signeringsKombinasjon?.kombinasjon || [];
  const egne = g.signaturProkuraRoller?.personRolleGrunnlag || [];
  const alene = [...new Set(komb.filter(k => k.personRolleKombinasjon?.length === 1).map(k => pr(k.personRolleKombinasjon[0])))];
  return {
    regel: g.signaturProkuraRoller?.signaturProkuraFritekst,
    personer_med_egen_fullmakt: egne.map(pr),
    kan_alene: alene,
    kombinasjoner: komb.slice(0, MAKS_KOMB).map(k => ({ forklaring: k.tekstforklaring, personer: (k.personRolleKombinasjon || []).map(pr) })),
    flere_kombinasjoner: komb.length > MAKS_KOMB ? `${komb.length - MAKS_KOMB} kombinasjoner til er ikke vist.` : null,
    merknad: st.regelStatus?.kode !== 'RI' ? null
      : g.signaturProkuraRoller?.signaturProkuraFritekst
        ? 'Regelen er ikke standardisert i registeret, så kombinasjonene er ufullstendige. Det er teksten i «regel» som gjelder.'
        : `Ingen egen regel for ${navn.toLowerCase()} er registrert. Kombinasjonene er de Brønnøysundregistrene leder ut av rollene.`,
  };
}

export async function roller(env, o) {
  const fm = Promise.all([fullmakt(o, 'signatur'), fullmakt(o, 'prokura')]);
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
  // verv_id kobler personen til verktøyene verv og rolleendringer
  await Promise.all(grupper.flatMap(g => g.roller).filter(r => r._person).map(async r => { r.verv_id = await vervId(fulltNavn(r._person.navn), r._person.fodselsdato); }));
  for (const g of grupper) for (const r of g.roller) delete r._person;
  const [signatur, prokura] = await fm;
  return rensk({
    orgnr: o, grupper, signatur, prokura,
    merknad: 'Bare nåværende roller. Signatur og prokura er slik de er registrert i Foretaksregisteret. I aksjeselskaper kan styret i fellesskap alltid signere.',
    lenke: lenke(o), kilde: `${KILDE_ER} (roller og Fullmakttjenesten)`,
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

// ---------- Nyetableringer og avviklinger ----------
// Nye: søk på registreringsdato. Konkurs, avvikling og tvangsavvikling: søket kan ikke filtrere på datoen,
// så vi henter alle med statusen (med de andre filtrene) og filtrerer på datoen her. Slettede: endringsloggen.
const STATUS = {
  konkurser: { flagg: 'konkurs', dato: e => e.konkursdato, tekst: 'Konkurs' },
  avvikling: { flagg: 'underAvvikling', dato: e => e.underAvviklingDato, tekst: 'Under avvikling' },
  tvangsavvikling: {
    flagg: 'underTvangsavviklingEllerTvangsopplosning', tekst: 'Under tvangsavvikling eller tvangsoppløsning',
    dato: e => Object.entries(e).filter(([k, v]) => /^tvangs.*Dato$/.test(k) && v).map(([, v]) => v).sort()[0],
  },
};
const iso = d => d.toISOString().slice(0, 10);
const rad = (e, dato) => ({
  orgnr: e.organisasjonsnummer, navn: nice(e.navn), form: e.organisasjonsform?.kode,
  kommune: nice(e.forretningsadresse?.kommune || e.postadresse?.kommune),
  naering: e.naeringskode1 ? `${e.naeringskode1.kode} ${e.naeringskode1.beskrivelse}` : null,
  dato, stiftet: e.stiftelsesdato, ansatte: e.harRegistrertAntallAnsatte ? e.antallAnsatte : null,
});

export async function nyeOgAvviklinger(a) {
  const til = a.til_dato || iso(new Date());
  const fra = a.fra_dato || iso(new Date(Date.parse(til) - 30 * 864e5));
  if (fra > til) throw new Kildefeil('Fra-datoen må være før til-datoen.');
  const antall = a.antall ?? 25, side = a.side ?? 0;
  const p = new URLSearchParams();
  if (a.kommune) p.set('kommunenummer', await kommunenummer(a.kommune));
  if (a.naeringskode) p.set('naeringskode', a.naeringskode);
  if (a.organisasjonsform) p.set('organisasjonsform', a.organisasjonsform.toUpperCase());
  const ut = { type: a.type, periode: { fra, til } };

  if (a.type === 'nye') {
    p.set('fraRegistreringsdatoEnhetsregisteret', fra);
    p.set('tilRegistreringsdatoEnhetsregisteret', til);
    p.set('sort', 'registreringsdatoEnhetsregisteret,DESC');
    p.set('size', antall);
    p.set('page', side);
    const d = await hentJson(`${ER}/enheter?${p}`, 3600, 'Enhetsregisteret');
    const liste = d?._embedded?.enheter || [];
    return rensk({ ...ut, treff_totalt: d?.page?.totalElements ?? 0, side, viser: liste.length,
      selskaper: liste.map(e => rad(e, e.registreringsdatoEnhetsregisteret)),
      merknad: 'Nye registreringer i Enhetsregisteret i perioden (datoen er registreringsdatoen). Kommunefilteret treffer dagens forretnings- eller postadresse.',
      kilde: KILDE_ER });
  }

  if (STATUS[a.type]) {
    const s = STATUS[a.type];
    p.set(s.flagg, 'true');
    p.set('size', 10000);
    const d = await hentJson(`${ER}/enheter?${p}`, 21600, 'Enhetsregisteret');
    const alle = (d?._embedded?.enheter || []).map(e => ({ e, dato: s.dato(e) })).filter(x => x.dato && x.dato >= fra && x.dato <= til)
      .sort((x, y) => y.dato.localeCompare(x.dato));
    const del = alle.slice(side * antall, (side + 1) * antall);
    return rensk({ ...ut, treff_totalt: alle.length, side, viser: del.length,
      selskaper: del.map(x => rad(x.e, x.dato)),
      merknad: `${s.tekst}: datoen er når det ble registrert. Gjelder selskaper som fortsatt står med denne statusen; selskaper som er ferdig avviklet og slettet, finnes under typen slettet.${(d?.page?.totalElements || 0) > 10000 ? ' Mer enn 10 000 selskaper har statusen, så snevre inn med kommune eller næring for et sikkert tall.' : ''}`,
      kilde: KILDE_ER });
  }

  // Slettede: endringsloggen (oppdateringer) har slettedatoen, men kan ikke filtreres på kommune eller næring
  if (a.kommune || a.naeringskode || a.organisasjonsform) throw new Kildefeil('Slettede selskaper kan ikke filtreres på kommune, næring eller organisasjonsform.');
  if (Date.parse(til) - Date.parse(fra) > 31 * 864e5) throw new Kildefeil('For slettede selskaper kan perioden være høyst 31 dager.');
  const slettet = [];
  let id = null;
  for (let i = 0; i < 12; i++) {
    const q = id ? `oppdateringsid=${id + 1}` : `dato=${fra}T00:00:00.000Z`;
    const d = await hentJson(`${ER}/oppdateringer/enheter?${q}&size=10000`, 3600, 'Enhetsregisteret');
    const rader = d?._embedded?.oppdaterteEnheter || [];
    if (!rader.length) break;
    let ferdig = false;
    for (const r of rader) {
      if (r.dato.slice(0, 10) > til) { ferdig = true; break; }
      if (r.endringstype === 'Sletting') slettet.push({ orgnr: r.organisasjonsnummer, dato: r.dato.slice(0, 10) });
    }
    id = rader[rader.length - 1].oppdateringsid;
    if (ferdig || rader.length < 10000) break;
  }
  slettet.sort((x, y) => y.dato.localeCompare(x.dato));
  const del = slettet.slice(side * antall, (side + 1) * antall);
  const navn = await Promise.all(del.map(x => hentJson(`${ER}/enheter/${x.orgnr}`, 86400, 'Enhetsregisteret').catch(() => null)));
  return rensk({ ...ut, treff_totalt: slettet.length, side, viser: del.length,
    selskaper: del.map((x, i) => ({ orgnr: x.orgnr, navn: nice(navn[i]?.navn), form: navn[i]?.organisasjonsform?.kode, dato: navn[i]?.slettedato || x.dato })),
    merknad: 'Enheter slettet fra Enhetsregisteret i perioden (alle organisasjonsformer, også foreninger og enkeltpersonforetak).',
    kilde: `${KILDE_ER} (endringsloggen)` });
}

// ---------- Årsregnskap som PDF ----------
// Kopiene er skannede sider. De valgte sidene sendes som bilder (pdfsider.js), så Claude kan lese dem i alle klienter.
const RR = 'https://data.brreg.no/regnskapsregisteret/regnskap/aarsregnskap/kopi';
const MAKS_SIDER = 8;
// Kopien som PDF, mellomlagret en uke (dokumentet endres ikke)
async function hentKopi(url) {
  const cache = caches.default, key = new Request(url);
  let res = await cache.match(key);
  if (!res) {
    const up = await fetch(url).catch(() => null);
    if (!up?.ok) throw new Kildefeil('Regnskapsregisteret svarte ikke med dokumentet. Prøv igjen om litt.');
    res = new Response(up.body, { headers: { 'Content-Type': 'application/pdf', 'Cache-Control': 'public, max-age=604800' } });
    await cache.put(key, res.clone());
  }
  return new Uint8Array(await res.arrayBuffer());
}
export async function aarsregnskapPdf(o, aar, sider) {
  const aarene = (await hentJson(`${RR}/${o}/aar`, 86400, 'Regnskapsregisteret')) || [];
  if (!aarene.length) return { orgnr: o, funnet: false, merknad: 'Regnskapsregisteret har ingen kopier av årsregnskap for dette organisasjonsnummeret.' };
  const liste = [...aarene].sort().reverse();
  const ut = { orgnr: o, aar_med_kopi: liste, kilde: 'Regnskapsregisteret, Brønnøysundregistrene' };
  if (!aar) return { ...ut, merknad: 'Be om et bestemt år for å lese selve dokumentet: resultatregnskap med disponering av årsresultatet (der avsatt utbytte står), balanse, noter, årsberetning og revisjonsberetning.' };
  if (!aarene.includes(String(aar))) throw new Kildefeil(`Det finnes ingen kopi for ${aar}. Tilgjengelige år: ${liste.join(', ')}.`);
  const url = `${RR}/${o}/${aar}`;
  const bilder = finnBilder(await hentKopi(url));
  if (!bilder.length) return { ...ut, aar, pdf: url, merknad: 'Fant ikke sidene i dokumentet. Åpne lenken for å lese det.' };
  const valgt = sidevalg(sider || '1-6', bilder.length, MAKS_SIDER);
  if (!valgt.length) throw new Kildefeil(`Dokumentet har ${bilder.length} sider. Velg sider innenfor det, for eksempel «1-6».`);
  const png = await Promise.all(valgt.map(n => tilBilde(bilder[n - 1]).catch(() => null)));
  return {
    _bilder: png.filter(Boolean),
    ...ut, aar, antall_sider: bilder.length, viser_sider: valgt.filter((n, i) => png[i]),
    sider_som_ikke_kunne_vises: valgt.filter((n, i) => !png[i]),
    pdf: url,
    merknad: `Sidene er skannede bilder av dokumentet, i rekkefølge. Resultatregnskapet med disponering av årsresultatet ligger som regel på de første sidene, deretter balanse, noter, årsberetning og revisjonsberetning. Be om andre sider med sider, for eksempel «7-12», høyst ${MAKS_SIDER} om gangen.`,
  };
}

// ---------- Revisjonsberetningen ----------
// Revisjonsberetningen ligger i kopien av årsregnskapet som et eget vedlegg. Sidene er skannede bilder uten tekst, men hvert
// vedlegg har sin egen sidestørrelse: Brønnøysunds egne sider (forsiden og standardoppstillingene) har én, selskapets
// regnskap en annen og revisjonsberetningen som regel en tredje. Vi deler dokumentet i bolker med lik sidestørrelse og
// sender bolken som mest sannsynlig er beretningen. Claude leser sidene selv og ber om andre sider hvis det ikke var den.
const LESEHJELP = 'Les revisjonsberetningen og gjengi: 1) Konklusjonen. Overskriften «Konklusjon» alene betyr en beretning uten forbehold. «Konklusjon med forbehold», «Negativ konklusjon» og «Konklusjon kan ikke gis» er avvik. 2) Avsnittet «Vesentlig usikkerhet knyttet til fortsatt drift», hvis det finnes. 3) «Presisering av forhold» og «Andre forhold». 4) Under «Uttalelse om andre lovmessige krav»: merknader om registrering og dokumentasjon av regnskapsopplysninger, skattetrekk, merverdiavgift, lån eller sikkerhet til aksjonærer, tapt egenkapital eller andre brudd på lover og regler. Er beretningen på engelsk, heter delene «Opinion», «Qualified opinion», «Adverse opinion», «Disclaimer of opinion», «Material uncertainty related to going concern», «Emphasis of matter», «Other matter» og «Report on other legal and regulatory requirements». Siter revisors egne ord for hvert avvik og hver merknad, og oppgi siden. Si tydelig hvis beretningen ikke har forbehold eller merknader. Ikke tolk ut over det som står. Ligger bare en del av beretningen her, eller er sidene ikke beretningen, les sidene i andre_mulige_sider med aarsregnskap_pdf.';
export async function revisjonsberetning(o, aar) {
  const aarene = (await hentJson(`${RR}/${o}/aar`, 86400, 'Regnskapsregisteret')) || [];
  if (!aarene.length) return { orgnr: o, funnet: false, merknad: 'Regnskapsregisteret har ingen kopier av årsregnskap for dette organisasjonsnummeret, så det finnes ingen revisjonsberetning å lese.' };
  const liste = [...aarene].sort().reverse();
  const valgtAar = aar ? String(aar) : liste[0];
  if (!aarene.includes(valgtAar)) throw new Kildefeil(`Det finnes ingen kopi for ${aar}. Tilgjengelige år: ${liste.join(', ')}.`);
  const ut = { orgnr: o, aar: +valgtAar, aar_med_kopi: liste, kilde: 'Revisjonsberetningen i kopien av årsregnskapet, Regnskapsregisteret (Brønnøysundregistrene)' };
  // Har selskapet valgt bort revisjon dette året, finnes det ingen beretning (regnskapsdataene har bare det siste året)
  const regnskapene = await hentJson(`https://data.brreg.no/regnskapsregisteret/regnskap/${o}`, 86400, 'Regnskapsregisteret').catch(() => null);
  const r = (regnskapene || []).find(x => x.regnskapstype === 'SELSKAP' && x.regnskapsperiode?.tilDato?.startsWith(valgtAar));
  if (r?.revisjon?.fravalgRevisjon || r?.revisjon?.ikkeRevidertAarsregnskap)
    return { ...ut, revidert: false, merknad: `Regnskapet for ${valgtAar} er ${r.revisjon.fravalgRevisjon ? 'ikke revidert, fordi selskapet har valgt bort revisjon' : 'ikke revidert'}. Da finnes det ingen revisjonsberetning.` };
  const url = `${RR}/${o}/${valgtAar}`;
  const bilder = finnBilder(await hentKopi(url));
  if (!bilder.length) return { ...ut, pdf: url, merknad: 'Fant ikke sidene i dokumentet. Åpne lenken for å lese revisjonsberetningen.' };
  const { sider, andre, eget_vedlegg } = beretningssider(bilder);
  const png = await Promise.all(sider.map(n => tilBilde(bilder[n - 1]).catch(() => null)));
  return {
    _bilder: png.filter(Boolean),
    ...ut, antall_sider: bilder.length, viser_sider: sider.filter((n, i) => png[i]), andre_mulige_sider: andre,
    pdf: url,
    slik_leser_du_den: LESEHJELP,
    merknad: eget_vedlegg
      ? 'Sidene er det vedlegget i kopien som mest sannsynlig er revisjonsberetningen. De er skannede bilder, og noen sider kan ligge på tvers.'
      : 'Fant ikke revisjonsberetningen som et eget vedlegg. Viser de første sidene etter Brønnøysunds sider og de siste sidene i dokumentet, der den pleier å stå. Les resten med aarsregnskap_pdf hvis den ikke er her.',
  };
}
