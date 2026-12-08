// Overvåking: en liste over selskaper per kunde, og endringene i dem i en periode.
// Endringene kommer fra Brønnøysundregistrenes endringslogg (felt i Enhetsregisteret, og når rollene ble endret),
// fra Kløvers egen logg over hvem som kom inn i og gikk ut av roller (vervlogg), og fra Støtteregisteret.
// Listen lagres i D1 (binding MCP_DB) med kundenummeret, og slettes 90 dager etter at kunden sist brukte den.
import { Kildefeil, FRA_DASHBOARD, hentJson, rensk, nice, runde, kommunenavn } from './felles.js';
import { selskaper } from './verv.js';
import { ROLLENAVN, skjultNokkel, skjulteNavn } from '../../proxy/vervdata.js';

const ER = 'https://data.brreg.no/enhetsregisteret/api';
// Hvor mange selskaper listen har plass til, etter pakken (betaling.js, pakkeFor). Verktøyene sender inn tallet.
export const MAKS_LISTE = { basis: 200, pro: 2000 };
const SLETT_ETTER = 90 * 864e5;
const NOYTRUM = new Set(['Styremedlem', 'Varamedlem']);
const kr = v => `${Math.round(Number(v)).toLocaleString('nb-NO')} kr`;

function db(env) {
  if (!env.MCP_DB) throw new Kildefeil('Overvåkingen er ikke tilgjengelig akkurat nå.');
  return env.MCP_DB;
}

let TABELL = false;
async function sikreTabeller(d) {
  if (TABELL) return;
  await d.batch([
    d.prepare('CREATE TABLE IF NOT EXISTS overvaking (kunde TEXT NOT NULL, orgnr TEXT NOT NULL, lagt_til TEXT NOT NULL, PRIMARY KEY (kunde, orgnr)) WITHOUT ROWID'),
    d.prepare('CREATE TABLE IF NOT EXISTS overvaking_kunde (kunde TEXT PRIMARY KEY, sist_brukt TEXT NOT NULL) WITHOUT ROWID'),
    d.prepare('CREATE INDEX IF NOT EXISTS overvaking_kunde_brukt ON overvaking_kunde (sist_brukt)'),
    d.prepare('CREATE TABLE IF NOT EXISTS overvaking_byraa (kunde TEXT PRIMARY KEY, byraa TEXT NOT NULL, valgt TEXT NOT NULL) WITHOUT ROWID'),
  ]);
  TABELL = true;
}

// Husker når kunden sist brukte listen, og sletter listene til kunder som ikke har brukt den på 90 dager
async function brukt(d, kunde) {
  const naa = new Date().toISOString(), grense = new Date(Date.now() - SLETT_ETTER).toISOString();
  await d.batch([
    d.prepare('INSERT INTO overvaking_kunde VALUES (?, ?) ON CONFLICT (kunde) DO UPDATE SET sist_brukt = excluded.sist_brukt').bind(kunde, naa),
    d.prepare('DELETE FROM overvaking WHERE kunde IN (SELECT kunde FROM overvaking_kunde WHERE sist_brukt < ?)').bind(grense),
    d.prepare('DELETE FROM overvaking_byraa WHERE kunde IN (SELECT kunde FROM overvaking_kunde WHERE sist_brukt < ?)').bind(grense),
    d.prepare('DELETE FROM overvaking_kunde WHERE sist_brukt < ?').bind(grense),
  ]);
}

async function liste(d, kunde) {
  return (await d.prepare('SELECT orgnr, lagt_til FROM overvaking WHERE kunde = ? ORDER BY lagt_til').bind(kunde).all()).results;
}

// ---------- Byrået (Pro) ----------
// Med Pro kan kunden følge alle kundene til et regnskapsbyrå eller revisjonsselskap. Kundene hentes fra kundetabellen
// (regnkunde, se regnskapskunder.js), som bygges hver natt fra rollene i Enhetsregisteret. Derfor følger listen med av
// seg selv: nye kunder kommer med, og kunder som slutter, faller ut. Bare valget av byrå lagres (overvaking_byraa).
// Byråets kunder teller med i plassen i listen. Uten Pro er valget lagret, men kundene er ikke med i listen.
const ORGNR = /^\d{9}$/;
const tall = n => Number(n).toLocaleString('nb-NO');
async function byraaNavn(d, byraa) {
  const b = await d.prepare('SELECT max(navn) AS navn FROM regnbyraa WHERE orgnr = ?').bind(byraa).first().catch(() => null);
  return b?.navn ? nice(b.navn) : null;
}
async function byraaKunder(d, byraa) {
  try {
    return (await d.prepare('SELECT klient AS orgnr, max(navn) AS navn, max(knr) AS knr, max(status) AS status FROM regnkunde WHERE byraa = ? GROUP BY klient ORDER BY max(navn)')
      .bind(byraa).all()).results;
  } catch (e) {
    console.error('byraaKunder', e?.message || e);
    throw new Kildefeil('Kundelistene til byråene er ikke tilgjengelige akkurat nå. Prøv igjen om litt.');
  }
}

// Hele listen: selskapene kunden har lagt til selv, og kundene til byrået når kunden har Pro
async function samlet(d, kunde, pro) {
  const [manuelle, valg] = await Promise.all([
    liste(d, kunde),
    d.prepare('SELECT byraa, valgt FROM overvaking_byraa WHERE kunde = ?').bind(kunde).first(),
  ]);
  const [navn, auto] = valg ? await Promise.all([byraaNavn(d, valg.byraa), pro ? byraaKunder(d, valg.byraa) : []]) : [null, []];
  const alle = [...new Set([...manuelle.map(r => r.orgnr), ...auto.map(r => r.orgnr)])];
  return { manuelle, valg, navn, auto, alle };
}

// Claude får høyst så mange selskaper i svaret. Dashboardet får hele listen.
const VIS_I_CLAUDE = 300;

export async function overvaking(env, kunde, a, maks = MAKS_LISTE.basis, pro = false) {
  if (!kunde || kunde === 'ukjent') throw new Kildefeil('Overvåkingslisten krever innlogging.');
  const d = db(env);
  await sikreTabeller(d);
  await brukt(d, kunde);
  const orgnr = [...new Set(a.orgnr || [])], idag = new Date().toISOString().slice(0, 10);
  let melding = null, s = await samlet(d, kunde, pro);
  if (a.handling === 'legg_til') {
    if (!orgnr.length) throw new Kildefeil('Oppgi organisasjonsnumrene som skal legges til.');
    const har = new Set(s.alle), mine = new Set(s.manuelle.map(r => r.orgnr));
    const nye = orgnr.filter(o => !har.has(o)), plass = Math.max(maks - s.alle.length, 0);
    if (nye.length && !plass) throw new Kildefeil(`Listen er full (${tall(maks)} selskaper). Fjern noen før du legger til flere.`);
    // Kunder av byrået kan også legges til for seg. Da blir de i listen selv om kunden slutter å følge byrået.
    const legg = [...orgnr.filter(o => har.has(o) && !mine.has(o)), ...nye.slice(0, plass)];
    if (legg.length) await d.batch(legg.map(o => d.prepare('INSERT OR IGNORE INTO overvaking VALUES (?, ?, ?)').bind(kunde, o, idag)));
    melding = nye.length > plass ? `La til ${tall(plass)}. Listen har plass til ${tall(maks)} selskaper.` : `La til ${tall(orgnr.length)}.`;
  } else if (a.handling === 'fjern') {
    if (!orgnr.length) throw new Kildefeil('Oppgi organisasjonsnumrene som skal fjernes.');
    await d.batch(orgnr.map(o => d.prepare('DELETE FROM overvaking WHERE kunde = ? AND orgnr = ?').bind(kunde, o)));
    const viaByraa = new Set(s.auto.map(r => r.orgnr)), igjen = orgnr.filter(o => viaByraa.has(o)).length;
    melding = [
      orgnr.length > igjen ? `Fjernet ${tall(orgnr.length - igjen)}.` : null,
      igjen ? `${igjen === 1 ? (orgnr.length === 1 ? 'Selskapet er kunde' : 'Ett av selskapene er kunde') : `${tall(igjen)} av selskapene er kunder`} av ${s.navn || 'byrået'} og følges så lenge du følger byrået.` : null,
    ].filter(Boolean).join(' ');
  } else if (a.handling === 'tom') {
    await d.batch([
      d.prepare('DELETE FROM overvaking WHERE kunde = ?').bind(kunde),
      d.prepare('DELETE FROM overvaking_byraa WHERE kunde = ?').bind(kunde),
    ]);
    melding = s.valg ? 'Listen er tømt, og du følger ikke lenger kundene til byrået.' : 'Listen er tømt.';
  } else if (a.handling === 'folg_byraa') {
    if (!pro) throw new Kildefeil('Å følge alle kundene til et byrå automatisk krever Pro.');
    const byraa = String(a.byraa || '').replace(/\s/g, '');
    if (!ORGNR.test(byraa)) throw new Kildefeil('Oppgi organisasjonsnummeret til byrået (ni siffer).');
    const [navn, kunder] = await Promise.all([byraaNavn(d, byraa), byraaKunder(d, byraa)]);
    if (!kunder.length) throw new Kildefeil(`Fant ingen kunder for ${byraa}. Byrået må være registrert som regnskapsfører eller revisor for selskapene i Enhetsregisteret.`);
    const totalt = new Set([...s.manuelle.map(r => r.orgnr), ...kunder.map(r => r.orgnr)]).size;
    if (totalt > maks) {
      throw new Kildefeil(kunder.length > maks
        ? `${navn || 'Byrået'} har ${tall(kunder.length)} kunder, og listen har plass til ${tall(maks)}. Skriv til kontakt@kloverdata.no, så finner vi en løsning.`
        : `${navn || 'Byrået'} har ${tall(kunder.length)} kunder. Sammen med selskapene du følger fra før blir det ${tall(totalt)}, og listen har plass til ${tall(maks)}. Fjern noen av dem først.`);
    }
    await d.prepare('INSERT INTO overvaking_byraa VALUES (?, ?, ?) ON CONFLICT (kunde) DO UPDATE SET byraa = excluded.byraa, valgt = excluded.valgt').bind(kunde, byraa, idag).run();
    melding = `Følger nå alle de ${tall(kunder.length)} kundene til ${navn || byraa} automatisk. Nye kunder kommer med hver natt, og kunder som slutter, faller ut.`;
  } else if (a.handling === 'slutt_byraa') {
    if (!s.valg) melding = 'Du følger ikke kundene til noe byrå.';
    else {
      await d.prepare('DELETE FROM overvaking_byraa WHERE kunde = ?').bind(kunde).run();
      melding = `Følger ikke lenger kundene til ${s.navn || s.valg.byraa} automatisk. Selskapene du har lagt til selv, er fortsatt i listen.`;
    }
  }
  if (a.handling && a.handling !== 'vis') s = await samlet(d, kunde, pro);

  // Navn, kommune og status: fra kundetabellen for byråets kunder, ellers fra Enhetsregisteret
  const mine = new Map(s.manuelle.map(r => [r.orgnr, r.lagt_til])), viaByraa = new Map(s.auto.map(r => [r.orgnr, r]));
  const [sel, knavn] = await Promise.all([selskaper([...mine.keys()].filter(o => !viaByraa.has(o))), viaByraa.size ? kommunenavn() : new Map()]);
  const rader = [...mine.keys(), ...s.auto.map(r => r.orgnr).filter(o => !mine.has(o))].map(o => {
    const b = viaByraa.get(o), e = sel.get(o);
    return {
      orgnr: o, navn: b ? nice(b.navn) : e?.navn, kommune: b ? knavn.get(b.knr) : e?.kommune, status: b ? b.status : e?.status,
      lagt_til: mine.get(o), kunde_av_byraaet: b ? true : null,
    };
  });
  const kort = !a[FRA_DASHBOARD] && rader.length > VIS_I_CLAUDE;
  return rensk({
    handling: a.handling || 'vis', resultat: melding,
    antall: rader.length, plass_til: maks,
    lagt_til_selv: s.valg ? s.manuelle.length : null,
    byraa: s.valg ? {
      orgnr: s.valg.byraa, navn: s.navn, fulgt_fra: s.valg.valgt, aktiv: pro, kunder: pro ? s.auto.length : null,
      merknad: pro
        ? 'Alle kundene til byrået følges automatisk. Kundene hentes hver natt fra rollene i Enhetsregisteret, så nye kunder kommer med og kunder som slutter, faller ut. Kundene til byrået kan ikke fjernes én og én, men du kan slutte å følge byrået.'
        : 'Byrået er valgt, men kundene følges bare automatisk med Pro.',
    } : null,
    selskaper: kort ? rader.slice(0, VIS_I_CLAUDE) : rader,
    flere: kort ? `Viser ${VIS_I_CLAUDE} av ${tall(rader.length)} selskaper. Hele listen er i Kløver Dashboard. Bruk endringer for å se hva som har skjedd med alle.` : null,
    merknad: 'Listen er lagret på kontoen din i Kløver, er den samme i Kløver Dashboard, og slettes hvis du ikke bruker den på 90 dager. Bruk verktøyet endringer for å se hva som har skjedd med selskapene.',
  });
}

// ---------- Endringer ----------
const SKJUL = /^\/(slettedato|registreringsdato|harRegistrertAntallAnsatte|historiskeNavn|underAvviklingDato|fravalgRevisjonBeslutningsDato|_links|links|respons|underenhet)/i;
const JANEI = (sann, usann) => v => (v === true || v === 'true' ? sann : v === false || v === 'false' ? usann : null);
const FELT = [
  [/^\/navn$/, v => `Nytt navn: ${nice(v)}`],
  [/^\/organisasjonsform/, v => (typeof v === 'object' ? `Ny organisasjonsform: ${v.beskrivelse || v.kode}` : null)],
  [/^\/antallAnsatte$/, v => `Antall ansatte: ${v !== '' && Number.isFinite(+v) ? (+v).toLocaleString('nb-NO') : v}`],
  [/^\/konkurs$/, JANEI('Konkurs', 'Ikke lenger konkurs')],
  [/^\/konkursdato$/, v => `Konkursdato: ${v}`],
  [/^\/underAvvikling$/, JANEI('Under avvikling', 'Ikke lenger under avvikling')],
  [/^\/underTvangsavviklingEllerTvangsopplosning$/, JANEI('Under tvangsavvikling eller tvangsoppløsning', 'Ikke lenger under tvangsavvikling')],
  [/^\/sisteInnsendteAarsregnskap$/, v => `Nytt årsregnskap sendt inn (regnskapsåret ${v})`],
  [/^\/registrertIMvaregisteret$/, JANEI('Registrert i Merverdiavgiftsregisteret', 'Slettet fra Merverdiavgiftsregisteret')],
  [/^\/registrertIForetaksregisteret$/, JANEI('Registrert i Foretaksregisteret', 'Slettet fra Foretaksregisteret')],
  [/^\/registrertIFrivillighetsregisteret$/, JANEI('Registrert i Frivillighetsregisteret', 'Slettet fra Frivillighetsregisteret')],
  [/^\/registrertIStiftelsesregisteret$/, JANEI('Registrert i Stiftelsesregisteret', 'Slettet fra Stiftelsesregisteret')],
  [/^\/fravalgRevisjonDato$/, v => `Har valgt bort revisjon (${v})`],
  [/^\/erIKonsern$/, JANEI('Er blitt del av et konsern', 'Er ikke lenger del av et konsern')],
  [/^\/paategninger/, () => 'Ny påtegning i registeret'],
  [/^\/vedtektsdato$/, v => `Nye vedtekter (${v})`],
  [/^\/kapital/, v => (typeof v === 'object' && v?.belop != null ? `Ny aksjekapital: ${kr(v.belop)}` : typeof v === 'number' ? `Ny aksjekapital: ${kr(v)}` : null)],
  [/^\/naeringskode1/, v => (typeof v === 'object' ? `Ny næringskode: ${v.kode} ${v.beskrivelse || ''}`.trim() : null)],
  [/^\/hjemmeside$/, v => `Ny nettside: ${v}`],
  [/^\/epostadresse$/, () => 'Ny e-postadresse'],
  [/^\/(telefon|mobil)$/, () => 'Nytt telefonnummer'],
  [/^\/(vedtektsfestetFormaal|aktivitet)/, () => 'Nytt formål'],
  [/^\/overordnetEnhet$/, v => `Ny overordnet enhet: ${v}`],
  [/^\/institusjonellSektorkode/, v => (typeof v === 'object' ? `Ny sektorkode: ${v.beskrivelse || v.kode}` : null)],
];
const adresse = v => (typeof v === 'object' && v ? [...[].concat(v.adresse || []), [v.postnummer, nice(v.poststed)].filter(Boolean).join(' ')].filter(Boolean).join(', ') : null);

// Én hendelse fra Brreg (JSON Patch) blir en kort liste med det som er endret
function tolk(e) {
  if (e.endringstype === 'Ny') return ['Registrert i Enhetsregisteret'];
  if (e.endringstype === 'Sletting' || e.endringstype === 'Fjernet') return ['Slettet fra Enhetsregisteret'];
  const ut = [], adr = {};
  for (const op of e.endringer || []) {
    if (op.op === 'remove' || SKJUL.test(op.path)) continue;
    const m = op.path.match(/^\/(forretningsadresse|postadresse)(\/(.*))?$/);
    if (m) {
      const a = adr[m[1]] || (adr[m[1]] = {});
      if (!m[3]) Object.assign(a, op.value || {});
      else {
        const k = m[3].split('/')[0];
        if (k === 'adresse') a.adresse = [...[].concat(a.adresse || []), ...[].concat(op.value)];
        else a[k] = op.value;
      }
      continue;
    }
    const f = FELT.find(([re]) => re.test(op.path));
    const t = f ? f[1](op.value) : null;
    if (t && !ut.includes(t)) ut.push(t);
  }
  for (const [k, v] of Object.entries(adr)) {
    const a = adresse(v);
    ut.push(`${k === 'forretningsadresse' ? 'Ny forretningsadresse' : 'Ny postadresse'}${a ? `: ${a}` : ''}`);
  }
  return ut;
}

async function brregEndringer(orgnr, fra, til) {
  const deler = [];
  for (let i = 0; i < orgnr.length; i += 100) deler.push(orgnr.slice(i, i + 100).join(','));
  // Alle delene på én gang: med Pro kan listen ha 2 000 selskaper (20 deler), og én og én del tar for lang tid
  const svar = await Promise.all(deler.map(del => Promise.all([
    hentJson(`${ER}/oppdateringer/enheter?dato=${fra}T00:00:00.000Z&organisasjonsnummer=${del}&includeChanges=true&size=1000`, 600, 'Enhetsregisteret'),
    hentJson(`${ER}/oppdateringer/roller?afterTime=${fra}T00:00:00.000Z&organisasjonsnummer=${del}&size=1000`, 600, 'Enhetsregisteret'),
  ])));
  const ut = [];
  for (const [e, r] of svar) {
    for (const x of e?._embedded?.oppdaterteEnheter || []) {
      const dato = x.dato?.slice(0, 10);
      if (dato > til) continue;
      for (const hva of tolk(x)) ut.push({ orgnr: x.organisasjonsnummer, dato, kilde: 'Enhetsregisteret', hva });
    }
    for (const x of Array.isArray(r) ? r : []) {
      const dato = x.time?.slice(0, 10);
      if (dato <= til) ut.push({ orgnr: x.data?.organisasjonsnummer, dato, kilde: 'Roller', hva: 'Rollene ble endret', _rolle: true });
    }
  }
  return ut;
}

// Uten navn (null): bare rollen, som i e-posten med endringer (epostvarsel.js), som ikke har navn på personer
const endringstekst = (r, navn) => {
  const rolle = ROLLENAVN[r.rolle] || r.rolle, hvem = navn ? `: ${navn}` : '';
  if (r.endring === 'inn') return `${NOYTRUM.has(rolle) ? 'Nytt' : 'Ny'} ${rolle.toLowerCase()}${hvem}`;
  return r.pid.startsWith('o') ? `Ikke lenger ${rolle.toLowerCase()}${hvem}` : `Gikk ut som ${rolle.toLowerCase()}${hvem}`;
};

export async function endringer(env, kunde, a, maks = MAKS_LISTE.basis, pro = false) {
  const d = db(env);
  const idag = new Date().toISOString().slice(0, 10);
  const fra = a.fra_dato || new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
  const til = a.til_dato || idag;
  if (Date.parse(fra) < Date.now() - 366 * 864e5) throw new Kildefeil('Endringer kan hentes for opptil ett år tilbake.');
  let orgnr = [...new Set(a.orgnr || [])];
  let fraListe = false, avkortet = null, viaByraa = new Map();
  if (!orgnr.length) {
    if (!kunde || kunde === 'ukjent') throw new Kildefeil('Oppgi organisasjonsnumre, eller logg inn for å bruke overvåkingslisten.');
    await sikreTabeller(d);
    await brukt(d, kunde);
    const s = await samlet(d, kunde, pro);
    orgnr = s.alle;
    viaByraa = new Map(s.auto.map(r => [r.orgnr, r]));
    fraListe = true;
    if (!orgnr.length) return { fra_dato: fra, til_dato: til, antall_selskaper: 0, merknad: 'Overvåkingslisten er tom. Legg til selskaper med verktøyet overvaking, eller oppgi organisasjonsnumre.' };
    // Byrået kan ha fått flere kunder etter at det ble valgt. Da tas de første med, og resten nevnes i svaret.
    if (orgnr.length > maks) {
      avkortet = `Listen har ${tall(orgnr.length)} selskaper fordi byrået har fått flere kunder, men endringene hentes for høyst ${tall(maks)}. Fjern noen selskaper du har lagt til selv for å få med alle.`;
      orgnr = orgnr.slice(0, maks);
    }
  }
  if (orgnr.length > maks) throw new Kildefeil(`Høyst ${maks.toLocaleString('nb-NO')} selskaper om gangen.`);

  const [brreg, logg, start, stotte, hid] = await Promise.all([
    brregEndringer(orgnr, fra, til),
    d.prepare(`SELECT pid, orgnr, rolle, endring, dato, navn, aar FROM vervlogg WHERE orgnr IN (SELECT value FROM json_each(?)) AND dato >= ? AND dato <= ? ORDER BY dato DESC LIMIT 2000`)
      .bind(JSON.stringify(orgnr), fra, til).all().then(r => r.results).catch(() => []),
    d.prepare("SELECT v FROM verv_meta WHERE k = 'historikk_fra'").first().then(r => r?.v).catch(() => null),
    d.prepare(`SELECT orgnr, dato, belop, valuta, giver, formaal FROM stotte WHERE orgnr IN (SELECT value FROM json_each(?)) AND dato >= ? AND dato <= ? ORDER BY dato DESC LIMIT 500`)
      .bind(JSON.stringify(orgnr), fra, til).all().then(r => r.results).catch(() => []),
    skjulteNavn(env),
  ]);

  // Rolleendringer med navn fra Kløvers logg. Brregs «rollene ble endret» brukes bare før loggen startet.
  // a.uten_personnavn (bare fra epostvarsel.js, ikke et argument i verktøyet): rollen uten navnet når det er en person.
  const alle = brreg.filter(x => !x._rolle || !start || x.dato < start);
  for (const r of logg) {
    const byraa = r.pid.startsWith('o');
    if (!byraa && hid.has(skjultNokkel(r.navn, r.aar))) continue;
    const navn = byraa ? nice(r.navn) : a.uten_personnavn ? null : `${r.navn}${r.aar ? ` (f. ${r.aar})` : ''}`;
    alle.push({ orgnr: r.orgnr, dato: r.dato, kilde: 'Roller', hva: endringstekst(r, navn) });
  }
  for (const s of stotte) {
    alle.push({ orgnr: s.orgnr, dato: s.dato, kilde: 'Støtteregisteret', hva: `Offentlig støtte${s.belop != null ? `: ${runde(s.belop, 0)} ${s.valuta || 'NOK'}` : ''}${s.giver ? ` fra ${s.giver}` : ''}${s.formaal ? ` (${s.formaal})` : ''}` });
  }

  const per = new Map(), sett = new Set();
  for (const x of alle) {
    const k = `${x.orgnr}|${x.dato}|${x.hva}`;
    if (!x.orgnr || sett.has(k)) continue;
    sett.add(k);
    if (!per.has(x.orgnr)) per.set(x.orgnr, []);
    per.get(x.orgnr).push({ dato: x.dato, kilde: x.kilde, hva: x.hva });
  }
  // Navn bare for selskapene med endringer: fra kundetabellen for byråets kunder, ellers fra Enhetsregisteret
  const [sel, knavn] = await Promise.all([
    selskaper(orgnr.filter(o => per.has(o) && !viaByraa.has(o))),
    viaByraa.size ? kommunenavn() : new Map(),
  ]);
  const info = o => {
    const b = viaByraa.get(o);
    return b ? { navn: nice(b.navn), kommune: knavn.get(b.knr), status: b.status, kunde_av_byraaet: true } : sel.get(o);
  };
  const med = orgnr.filter(o => per.has(o)).map(o => ({
    orgnr: o, navn: info(o)?.navn, kommune: info(o)?.kommune,
    status: per.get(o).some(e => e.hva === 'Slettet fra Enhetsregisteret') ? 'Slettet' : info(o)?.status,
    kunde_av_byraaet: info(o)?.kunde_av_byraaet,
    endringer: per.get(o).sort((x, y) => (x.dato < y.dato ? 1 : x.dato > y.dato ? -1 : 0)),
  })).sort((x, y) => (x.endringer[0].dato < y.endringer[0].dato ? 1 : -1));
  return rensk({
    fra_dato: fra, til_dato: til,
    kilde_for_listen: fraListe ? 'Overvåkingslisten' : null,
    avkortet,
    antall_selskaper: orgnr.length,
    selskaper_med_endringer: med.length,
    uten_endringer: orgnr.length - med.length || null,
    selskaper: med,
    merknad: `Endringer i Enhetsregisteret (navn, adresse, ansatte, status, årsregnskap, MVA og mer) fra Brønnøysundregistrenes endringslogg, som viser den nye verdien, ikke den gamle. Hvem som kom inn i og gikk ut av roller, har Kløver logget hver natt fra ${start || '1. desember 2026'}; før det vises bare at rollene ble endret. Offentlig støtte er fra Støtteregisteret, med tildelingsdato.`,
    kilde: 'Enhetsregisteret og Støtteregisteret (Brønnøysundregistrene), og Kløvers logg over rolleendringer',
  });
}
