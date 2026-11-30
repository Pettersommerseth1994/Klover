// Vervene til personer, nettverket deres og endringer i roller. Bygges hver natt med scripts/bygg_verv.py
// (og scripts/bygg_regnskapskunder.py for regnskapsførere og revisorer) og ligger i D1 (binding MCP_DB).
import { Kildefeil, hentJson, rensk, nice } from './felles.js';
import { personsok, normTok } from '../../proxy/eierdata.js';

const ER = 'https://data.brreg.no/enhetsregisteret/api';
const KILDE = 'Enhetsregisteret (roller), Brønnøysundregistrene';
export const ROLLENAVN = {
  DAGL: 'Daglig leder', LEDE: 'Styreleder', NEST: 'Nestleder', MEDL: 'Styremedlem', VARA: 'Varamedlem', OBS: 'Observatør',
  INNH: 'Innehaver', KONT: 'Kontaktperson', DTPR: 'Deltaker med delt ansvar', DTSO: 'Deltaker med fullt ansvar',
  FFØR: 'Forretningsfører', REPR: 'Norsk representant for utenlandsk enhet', REVI: 'Revisor', REGN: 'Regnskapsfører',
  BEST: 'Bestyrende reder', KTRF: 'Kontaktperson i forretningsførerforetak', KOMP: 'Komplementar', BOBE: 'Bostyrer',
};
const ORDEN = ['DAGL', 'LEDE', 'INNH', 'NEST', 'MEDL', 'DTSO', 'DTPR', 'KOMP', 'VARA', 'OBS', 'FFØR', 'BEST', 'KONT', 'KTRF', 'REPR', 'REVI', 'BOBE'];
const rollenavn = k => ROLLENAVN[k] || k;
const MAKS_VERV = 100;

// Samme utregning som verv_id() i scripts/bygg_verv.py: hash av navnet (små bokstaver) og fødselsdatoen
const norm = s => String(s || '').toLowerCase().split(/\s+/).filter(Boolean).join(' ');
export async function vervId(fulltNavn, fodselsdato) {
  const d = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`${norm(fulltNavn)}|${fodselsdato || ''}`));
  return 'v' + [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 10);
}

function db(env) {
  if (!env.MCP_DB) throw new Kildefeil('Vervene er ikke tilgjengelige akkurat nå.');
  return env.MCP_DB;
}

// Personer som har bedt om å ikke vises (tabellen skjult i klover-eiere), som navn og fødselsår
let SKJULT = { s: new Set(), t: 0 };
const skjultNokkel = (navn, aar) => `${normTok(navn).sort().join(' ')}|${aar || ''}`;
async function skjulte(env) {
  if (Date.now() - SKJULT.t > 60_000) {
    try {
      const { results } = await env.EIERE.prepare('SELECT navn, yr FROM skjult').all();
      SKJULT = { s: new Set(results.map(r => skjultNokkel(r.navn, r.yr))), t: Date.now() };
    } catch {
      SKJULT = { s: SKJULT.s, t: Date.now() };
    }
  }
  return SKJULT.s;
}

// Navn, form, kommune og status for selskapene (Enhetsregisteret, inntil 100 per oppslag)
async function selskaper(orgnr) {
  const ut = new Map();
  for (let i = 0; i < orgnr.length; i += 100) {
    const del = orgnr.slice(i, i + 100);
    const d = await hentJson(`${ER}/enheter?organisasjonsnummer=${del.join(',')}&size=100`, 86400, 'Enhetsregisteret').catch(() => null);
    for (const e of d?._embedded?.enheter || []) {
      ut.set(e.organisasjonsnummer, {
        navn: nice(e.navn), form: e.organisasjonsform?.kode, kommune: nice(e.forretningsadresse?.kommune || e.postadresse?.kommune),
        status: e.konkurs ? 'Konkurs' : e.underTvangsavviklingEllerTvangsopplosning ? 'Under tvangsavvikling' : e.underAvvikling ? 'Under avvikling' : null,
      });
    }
  }
  return ut;
}

async function historikkFra(d) {
  return (await d.prepare("SELECT v FROM verv_meta WHERE k = 'historikk_fra'").first())?.v;
}

// Finner personer på navn: siste ord er etternavnet, første ord starten på fornavnet
async function finnPersoner(d, navn, aar) {
  const t = norm(navn).split(' ');
  const sok = async (en, fn) => (await (fn
    ? d.prepare('SELECT pid, navn, aar, doed, fn FROM verv WHERE en = ? AND fn >= ? AND fn < ? LIMIT 3000').bind(en, fn, fn + '￿')
    : d.prepare('SELECT pid, navn, aar, doed, fn FROM verv WHERE en = ? LIMIT 3000').bind(en)).all()).results;
  let rader = t.length === 1 ? await sok(t[0]) : await sok(t.at(-1), t[0]);
  if (!rader.length && t.length >= 3) rader = await sok(t.slice(-2).join(' '), t[0]);
  // Alle ordene utenom etternavnet må være starten på et av fornavnene
  const fornavn = t.length > 1 ? t.slice(0, -1) : [];
  rader = rader.filter(r => (!aar || r.aar === String(aar)) && fornavn.every(f => r.fn.split(' ').some(x => x.startsWith(f)) || norm(r.navn).includes(f)));
  // Finnes det personer med akkurat de fornavnene («Ola», ikke «Olav»), vises bare de
  const eksakte = rader.filter(r => fornavn.every(f => r.fn.split(' ').includes(f)));
  if (eksakte.length) rader = eksakte;
  const per = new Map();
  for (const r of rader) {
    const p = per.get(r.pid) || { verv_id: r.pid, navn: r.navn, fodselsaar: r.aar, avdod: r.doed ? true : null, antall_verv: 0 };
    p.antall_verv++;
    per.set(r.pid, p);
  }
  return [...per.values()].sort((a, b) => b.antall_verv - a.antall_verv);
}

export async function verv(env, a) {
  const d = db(env), hid = await skjulte(env);
  let pid = a.verv_id;
  if (!pid) {
    if (!a.navn) throw new Kildefeil('Oppgi navnet på personen eller verv_id.');
    const treff = (await finnPersoner(d, a.navn, a.fodselsaar)).filter(p => !hid.has(skjultNokkel(p.navn, p.fodselsaar)));
    if (!treff.length) {
      return { sokt: a.navn, fodselsaar: a.fodselsaar, funnet: false, merknad: 'Fant ingen person med verv i Enhetsregisteret med dette navnet. Prøv fullt navn (fornavn og etternavn), uten fødselsår, eller sjekk stavingen.', kilde: KILDE };
    }
    if (treff.length > 1) {
      return rensk({
        sokt: a.navn, antall_personer: treff.length, personer: treff.slice(0, 25),
        merknad: 'Flere personer passer. Spør igjen med verv_id, eller med fødselsår hvis du vet det.', kilde: KILDE,
      });
    }
    pid = treff[0].verv_id;
  }
  const [rader, nett, logg, fra] = await Promise.all([
    d.prepare('SELECT orgnr, rolle, navn, aar, doed, dato FROM verv WHERE pid = ?').bind(pid).all(),
    d.prepare(`SELECT v2.pid, max(v2.navn) AS navn, max(v2.aar) AS aar, count(DISTINCT v2.orgnr) AS n, group_concat(DISTINCT v2.orgnr) AS org
      FROM verv v1 JOIN verv v2 ON v2.orgnr = v1.orgnr WHERE v1.pid = ? AND v2.pid != v1.pid GROUP BY v2.pid ORDER BY n DESC LIMIT 40`).bind(pid).all(),
    d.prepare('SELECT orgnr, rolle, endring, dato, registrert FROM vervlogg WHERE pid = ? ORDER BY dato DESC LIMIT 40').bind(pid).all(),
    historikkFra(d),
  ]);
  const r0 = rader.results[0];
  if (!r0 || hid.has(skjultNokkel(r0.navn, r0.aar))) {
    return { verv_id: pid, funnet: false, merknad: 'Fant ingen verv for denne personen. Personen kan ha gått av fra alle verv.', kilde: KILDE };
  }
  const liste = rader.results.sort((x, y) => (ORDEN.indexOf(x.rolle) + 1 || 99) - (ORDEN.indexOf(y.rolle) + 1 || 99));
  const nettverk = nett.results.filter(p => !hid.has(skjultNokkel(p.navn, p.aar))).slice(0, 20);
  const orgnr = [...new Set([...liste.slice(0, MAKS_VERV).map(x => x.orgnr), ...logg.results.map(x => x.orgnr)])];
  const [sel, eier] = await Promise.all([
    selskaper(orgnr),
    // Koblingen til Aksjonærregisteret (samme navn og fødselsår), så eierskapet kan slås opp med verktøyet eierskap
    env.EIERE ? personsok(env, r0.navn, 40).then(h => h.find(x => x[2] === r0.aar && normTok(r0.navn).every(t => normTok(x[1]).includes(t)))).catch(() => null) : null,
  ]);
  const roller = {};
  for (const x of liste) roller[x.rolle] = (roller[x.rolle] || 0) + 1;
  return rensk({
    person: { verv_id: pid, navn: r0.navn, fodselsaar: r0.aar, avdod: r0.doed ? true : null, person_id: eier?.[0] },
    antall_verv: liste.length,
    antall_selskaper: new Set(liste.map(x => x.orgnr)).size,
    roller: Object.entries(roller).map(([k, n]) => `${rollenavn(k)}: ${n}`),
    verv: liste.slice(0, MAKS_VERV).map(x => ({ orgnr: x.orgnr, selskap: sel.get(x.orgnr)?.navn, form: sel.get(x.orgnr)?.form, kommune: sel.get(x.orgnr)?.kommune, status: sel.get(x.orgnr)?.status, rolle: rollenavn(x.rolle), rollegruppen_sist_endret: x.dato })),
    flere_verv: liste.length > MAKS_VERV ? `${liste.length - MAKS_VERV} verv til er ikke vist.` : null,
    nettverk: nettverk.map(p => {
      const felles = p.org.split(',');
      return { verv_id: p.pid, navn: p.navn, fodselsaar: p.aar, felles_selskaper: p.n, eksempler: felles.slice(0, 3).map(o => sel.get(o)?.navn || o) };
    }),
    endringer: logg.results.map(x => ({ dato: x.dato, endring: x.endring === 'inn' ? 'Ny i rollen' : 'Gått ut av rollen', rolle: rollenavn(x.rolle), orgnr: x.orgnr, selskap: sel.get(x.orgnr)?.navn, registrert: x.registrert })),
    merknad: `Nåværende verv fra rollene i Enhetsregisteret. «nettverk» er personene som sitter i flest av de samme selskapene. «rollegruppen_sist_endret» er når for eksempel styret sist ble endret i registeret, ikke når personen kom inn i vervet. Enhetsregisteret har ikke startdato for verv. Endringer i verv er logget fra ${fra || 'starten av historikken'}; eldre endringer finnes ikke. person_id kobler til Aksjonærregisteret (verktøyet eierskap) når navn og fødselsår stemmer.`,
    kilde: KILDE,
  });
}

// Endringer i roller: i ett selskap (også kunder inn og ut for regnskapsførere og revisorer), for én person, eller alle
// endringer i en rolle i en periode (for eksempel nye daglige ledere siste uke)
export async function rolleendringer(env, a) {
  const d = db(env), hid = await skjulte(env);
  const fra = a.fra_dato || '0000', til = a.til_dato || '9999';
  const antall = Math.min(a.antall || 50, 100);
  let rader;
  if (a.orgnr) {
    rader = (await d.prepare(`SELECT * FROM vervlogg WHERE (orgnr = ? OR pid = ?) AND dato >= ? AND dato <= ? ORDER BY dato DESC LIMIT ?`)
      .bind(a.orgnr, 'o' + a.orgnr, fra, til, antall).all()).results;
  } else if (a.verv_id) {
    rader = (await d.prepare('SELECT * FROM vervlogg WHERE pid = ? AND dato >= ? AND dato <= ? ORDER BY dato DESC LIMIT ?').bind(a.verv_id, fra, til, antall).all()).results;
  } else {
    if (!a.rolle) throw new Kildefeil('Oppgi et organisasjonsnummer, en verv_id, eller en rolle (for eksempel DAGL for daglig leder).');
    const fraDato = a.fra_dato || new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
    rader = (await d.prepare(`SELECT * FROM vervlogg WHERE dato >= ? AND dato <= ? AND rolle = ? ${a.endring ? 'AND endring = ?' : ''} ORDER BY dato DESC LIMIT ?`)
      .bind(...[fraDato, til, a.rolle, a.endring, antall].filter(x => x !== undefined)).all()).results;
  }
  rader = rader.filter(r => r.pid.startsWith('o') || !hid.has(skjultNokkel(r.navn, r.aar)));
  const [sel, start] = await Promise.all([selskaper([...new Set(rader.flatMap(r => [r.orgnr, r.pid.startsWith('o') ? r.pid.slice(1) : null]).filter(Boolean))]), historikkFra(d)]);
  return rensk({
    filter: rensk({ orgnr: a.orgnr, verv_id: a.verv_id, rolle: a.rolle, endring: a.endring, fra_dato: a.fra_dato, til_dato: a.til_dato }),
    historikk_fra: start,
    antall: rader.length,
    endringer: rader.map(r => {
      const byraa = r.pid.startsWith('o');
      return {
        dato: r.dato, endring: r.endring === 'inn' ? 'Inn' : 'Ut', rolle: rollenavn(r.rolle),
        orgnr: r.orgnr, selskap: sel.get(r.orgnr)?.navn,
        person: byraa ? null : r.navn, fodselsaar: byraa ? null : r.aar, verv_id: byraa ? null : r.pid,
        byraa: byraa ? sel.get(r.pid.slice(1))?.navn || nice(r.navn) : null, byraa_orgnr: byraa ? r.pid.slice(1) : null,
        registrert: r.registrert,
      };
    }),
    merknad: `Kløver sammenligner rollene i Enhetsregisteret hver natt og logger det som kommer til («Inn») og forsvinner («Ut»). Historikken starter ${start || 'når loggingen er i gang'}; eldre endringer finnes ikke. «dato» er natten endringen ble oppdaget, «registrert» er når rollegruppen sist ble endret i registeret. Et byttet verv (for eksempel fra styremedlem til styreleder) vises som ut av den ene rollen og inn i den andre.${rader.length ? '' : ' Ingen endringer er logget for dette ennå.'}`,
    kilde: KILDE,
  });
}
