// Overvåking: en liste over selskaper per kunde, og endringene i dem i en periode.
// Endringene kommer fra Brønnøysundregistrenes endringslogg (felt i Enhetsregisteret, og når rollene ble endret),
// fra Kløvers egen logg over hvem som kom inn i og gikk ut av roller (vervlogg), og fra Støtteregisteret.
// Listen lagres i D1 (binding MCP_DB) med kundenummeret, og slettes 90 dager etter at kunden sist brukte den.
import { Kildefeil, hentJson, rensk, nice, runde } from './felles.js';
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
  ]);
  TABELL = true;
}

// Husker når kunden sist brukte listen, og sletter listene til kunder som ikke har brukt den på 90 dager
async function brukt(d, kunde) {
  const naa = new Date().toISOString(), grense = new Date(Date.now() - SLETT_ETTER).toISOString();
  await d.batch([
    d.prepare('INSERT INTO overvaking_kunde VALUES (?, ?) ON CONFLICT (kunde) DO UPDATE SET sist_brukt = excluded.sist_brukt').bind(kunde, naa),
    d.prepare('DELETE FROM overvaking WHERE kunde IN (SELECT kunde FROM overvaking_kunde WHERE sist_brukt < ?)').bind(grense),
    d.prepare('DELETE FROM overvaking_kunde WHERE sist_brukt < ?').bind(grense),
  ]);
}

async function liste(d, kunde) {
  return (await d.prepare('SELECT orgnr, lagt_til FROM overvaking WHERE kunde = ? ORDER BY lagt_til').bind(kunde).all()).results;
}

export async function overvaking(env, kunde, a, maks = MAKS_LISTE.basis) {
  if (!kunde || kunde === 'ukjent') throw new Kildefeil('Overvåkingslisten krever innlogging.');
  const d = db(env);
  await sikreTabeller(d);
  await brukt(d, kunde);
  const orgnr = [...new Set(a.orgnr || [])];
  let melding = null;
  if (a.handling === 'legg_til') {
    if (!orgnr.length) throw new Kildefeil('Oppgi organisasjonsnumrene som skal legges til.');
    const har = (await liste(d, kunde)).length;
    const plass = maks - har;
    if (plass <= 0) throw new Kildefeil(`Listen er full (${maks.toLocaleString('nb-NO')} selskaper). Fjern noen før du legger til flere.`);
    const nye = orgnr.slice(0, plass), idag = new Date().toISOString().slice(0, 10);
    await d.batch(nye.map(o => d.prepare('INSERT OR IGNORE INTO overvaking VALUES (?, ?, ?)').bind(kunde, o, idag)));
    melding = orgnr.length > plass ? `La til ${plass}. Listen har plass til ${maks.toLocaleString('nb-NO')} selskaper.` : `La til ${nye.length}.`;
  } else if (a.handling === 'fjern') {
    if (!orgnr.length) throw new Kildefeil('Oppgi organisasjonsnumrene som skal fjernes.');
    await d.batch(orgnr.map(o => d.prepare('DELETE FROM overvaking WHERE kunde = ? AND orgnr = ?').bind(kunde, o)));
    melding = `Fjernet ${orgnr.length}.`;
  } else if (a.handling === 'tom') {
    await d.prepare('DELETE FROM overvaking WHERE kunde = ?').bind(kunde).run();
    melding = 'Listen er tømt.';
  }
  const rader = await liste(d, kunde);
  const sel = await selskaper(rader.map(r => r.orgnr));
  return rensk({
    handling: a.handling || 'vis', resultat: melding,
    antall: rader.length, plass_til: maks,
    selskaper: rader.map(r => ({ orgnr: r.orgnr, navn: sel.get(r.orgnr)?.navn, kommune: sel.get(r.orgnr)?.kommune, status: sel.get(r.orgnr)?.status, lagt_til: r.lagt_til })),
    merknad: 'Listen er lagret på kontoen din i Kløver, er den samme i Kløver Dashboard, og slettes hvis du ikke bruker den på 90 dager. Bruk verktøyet endringer for å se hva som har skjedd med selskapene.',
  });
}

// ---------- Endringer ----------
const SKJUL = /^\/(slettedato|registreringsdato|harRegistrertAntallAnsatte|historiskeNavn|underAvviklingDato|fravalgRevisjonBeslutningsDato|_links|links|respons|underenhet)/i;
const JANEI = (sann, usann) => v => (v === true || v === 'true' ? sann : v === false || v === 'false' ? usann : null);
const FELT = [
  [/^\/navn$/, v => `Nytt navn: ${nice(v)}`],
  [/^\/organisasjonsform/, v => (typeof v === 'object' ? `Ny organisasjonsform: ${v.beskrivelse || v.kode}` : null)],
  [/^\/antallAnsatte$/, v => `Antall ansatte: ${v}`],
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
  const ut = [];
  for (let i = 0; i < orgnr.length; i += 100) {
    const del = orgnr.slice(i, i + 100).join(',');
    const [e, r] = await Promise.all([
      hentJson(`${ER}/oppdateringer/enheter?dato=${fra}T00:00:00.000Z&organisasjonsnummer=${del}&includeChanges=true&size=1000`, 600, 'Enhetsregisteret'),
      hentJson(`${ER}/oppdateringer/roller?afterTime=${fra}T00:00:00.000Z&organisasjonsnummer=${del}&size=1000`, 600, 'Enhetsregisteret'),
    ]);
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

const endringstekst = (r, navn) => {
  const rolle = ROLLENAVN[r.rolle] || r.rolle;
  if (r.endring === 'inn') return `${NOYTRUM.has(rolle) ? 'Nytt' : 'Ny'} ${rolle.toLowerCase()}: ${navn}`;
  return r.pid.startsWith('o') ? `Ikke lenger ${rolle.toLowerCase()}: ${navn}` : `Gikk ut som ${rolle.toLowerCase()}: ${navn}`;
};

export async function endringer(env, kunde, a, maks = MAKS_LISTE.basis) {
  const d = db(env);
  const idag = new Date().toISOString().slice(0, 10);
  const fra = a.fra_dato || new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
  const til = a.til_dato || idag;
  if (Date.parse(fra) < Date.now() - 366 * 864e5) throw new Kildefeil('Endringer kan hentes for opptil ett år tilbake.');
  let orgnr = [...new Set(a.orgnr || [])];
  let fraListe = false;
  if (!orgnr.length) {
    if (!kunde || kunde === 'ukjent') throw new Kildefeil('Oppgi organisasjonsnumre, eller logg inn for å bruke overvåkingslisten.');
    await sikreTabeller(d);
    await brukt(d, kunde);
    orgnr = (await liste(d, kunde)).map(r => r.orgnr);
    fraListe = true;
    if (!orgnr.length) return { fra_dato: fra, til_dato: til, antall_selskaper: 0, merknad: 'Overvåkingslisten er tom. Legg til selskaper med verktøyet overvaking, eller oppgi organisasjonsnumre.' };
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
  const alle = brreg.filter(x => !x._rolle || !start || x.dato < start);
  for (const r of logg) {
    const byraa = r.pid.startsWith('o');
    if (!byraa && hid.has(skjultNokkel(r.navn, r.aar))) continue;
    alle.push({ orgnr: r.orgnr, dato: r.dato, kilde: 'Roller', hva: endringstekst(r, byraa ? nice(r.navn) : `${r.navn}${r.aar ? ` (f. ${r.aar})` : ''}`) });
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
  const sel = await selskaper(orgnr);
  const med = orgnr.filter(o => per.has(o)).map(o => ({
    orgnr: o, navn: sel.get(o)?.navn, kommune: sel.get(o)?.kommune,
    status: per.get(o).some(e => e.hva === 'Slettet fra Enhetsregisteret') ? 'Slettet' : sel.get(o)?.status,
    endringer: per.get(o).sort((x, y) => (x.dato < y.dato ? 1 : x.dato > y.dato ? -1 : 0)),
  })).sort((x, y) => (x.endringer[0].dato < y.endringer[0].dato ? 1 : -1));
  return rensk({
    fra_dato: fra, til_dato: til,
    kilde_for_listen: fraListe ? 'Overvåkingslisten' : null,
    antall_selskaper: orgnr.length,
    selskaper_med_endringer: med.length,
    uten_endringer: orgnr.length - med.length || null,
    selskaper: med,
    merknad: `Endringer i Enhetsregisteret (navn, adresse, ansatte, status, årsregnskap, MVA og mer) fra Brønnøysundregistrenes endringslogg, som viser den nye verdien, ikke den gamle. Hvem som kom inn i og gikk ut av roller, har Kløver logget hver natt fra ${start || '1. desember 2026'}; før det vises bare at rollene ble endret. Offentlig støtte er fra Støtteregisteret, med tildelingsdato.`,
    kilde: 'Enhetsregisteret og Støtteregisteret (Brønnøysundregistrene), og Kløvers logg over rolleendringer',
  });
}
