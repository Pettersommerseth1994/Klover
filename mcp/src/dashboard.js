// Kløver Dashboard (dashboard.kloverdata.no): innloggingen, øktene, kjøpet og API-et.
// Pages-prosjektet i dashboard/ sender alt under /api/ og /logg-inn hit gjennom en service-binding til klassen Dashboard
// i index.js. Den kan ikke nås direkte fra nettet. Ett abonnement gir både Kløver MCP for Claude og dashboardet, med
// samme kunde, samme overvåkingsliste og de samme grensene (verktoy.js).
//
//   GET  /logg-inn          innloggingssiden (innloggingsside.js og dashboard/public/logg-inn.js, med Clerk bak)
//   POST /api/inn           innloggingsbeviset fra siden {bevis, mcp?, kjop?, til?}: lager økten i dashboardet, eller
//                           engangskoden som sender kunden tilbake til Claude-koblingen (innlogging.js)
//   GET  /api/inn           gamle lenker: videre til /logg-inn
//   GET  /api/meg           hvem som er logget inn, og om abonnementet gir tilgang, eller 401
//   POST /api/ut            logger ut. Siden logger ut hos Clerk også (/logg-inn?ut=1).
//   GET  /api/kjop?valg=…   kassen hos Stripe (maaned eller aar, og pakke=pro for Pro). Uten innlogging går det via innloggingssiden.
//   GET  /api/kjop/ferdig   Stripe sender kunden hit etter kjøpet
//   POST /api/f/<funksjon>  kjører en funksjon (de samme som verktøyene i MCP-en), argumentene som JSON. Krever abonnement.
//   GET/POST /api/segmenter lagrede segmenter (filtrene i segmenteringen). Krever abonnement.
//   GET/POST /api/rapporter lagrede kundekontrollrapporter (rapporter.js). Å lese og slette krever bare innlogging,
//                           også etter en oppsigelse. Å lagre nye krever Pro.
//   GET/POST /api/epost     e-posten med endringer (epostvarsel.js): på eller av, hver dag eller hver uke og hvilken dag
//                           {pa, frekvens, dag}. Pro-kunder får den hver mandag uten å slå den på.
//                           GET/POST /api/epost/avmeld?t=… er avmeldingen fra e-posten, uten innlogging.
//   GET  /api/kilde?…       sender videre til siden hos Brønnøysundregistrene som viser én endring (kildelenke.js).
//                           Krever abonnement.
//   GET  /api/konto         abonnementene, kvitteringene, bruken i dag og adressen til Claude-koblingen
//   POST /api/konto/si-opp  sier opp et abonnement ved periodens slutt {id}; /api/konto/fortsett angrer oppsigelsen {id}
//   POST /api/konto/portal  adressen til kundeportalen hos Stripe {hva: kort | plan | oversikt, id?}. Dashboardet bruker den
//                           bare til kortet og betalingene. Pakken byttes på siden «Bytt pakke» (/api/konto/bytt).
//   GET  /api/konto/pakker  pakkene og planene kunden kan bytte til, med prisene, og abonnementet som byttes
//   POST /api/konto/bytt    bytt pakke eller plan i abonnementet {id, pakke, plan, utfor}. Uten utfor: bare hva det koster nå.
//   GET/POST /api/profil    firmanavn, navn, rolle og logoen på firmarapporten (profil.js). Krever bare innlogging.
//   POST /api/konto/enhet   logger ut en innlogget nettleser {id}; /api/konto/andre-ut logger ut alle andre
//   POST /api/konto/kobling kobler fra en Claude-konto {id}. Høyst tre av hver per bruker (enheter.js).
//   GET/POST /api/konto/brukere  flere brukere på kontoen (Pro): inviter, fjern eller forlat (brukere.js)
//
// Økten har kontoen (kunde) og den som er logget inn (bruker). De er like, unntatt for de andre brukerne i en Pro-konto
// (brukere.js): da er kunde eierens kunde-ID. Data hører til kontoen; innlogginger, koblinger og døgngrenser til brukeren.
// Bare eieren kan endre abonnementet. Økter fra før brukerne kom, har ikke bruker, og bruker er da kunde.
//
// Økten: en tilfeldig nøkkel i en HttpOnly-kake. I KV ligger bare en hash av nøkkelen, og innholdet (kunde-ID og e-post)
// er kryptert med nøkkelen selv. Den som ser KV, kan derfor verken lese øktene eller bruke dem.
// Grenser: 300 /api/-kall i minuttet per IP (DASH_GRENSE, før økten sjekkes), 30 innlogginger og kjøp i minuttet per IP
// og 120 til sammen (INNLOGGING_GRENSE, INNLOGGING_ALLE), og 120 kall i minuttet per kunde (KUNDE_GRENSE), i tillegg
// til døgngrensene i verktøyene. Dashboardet slipper bare til verktøyene det bruker (DASHBOARD_VERKTOY).
// Abonnementet sjekkes i Kløvers egen tabell (betaling.js, oppdatert av varslene fra Stripe) ved hvert kall som krever det.
// Én gang i timen sjekkes det at kontoen fortsatt finnes hos Clerk. Innloggingen varer 30 dager etter siste bruk.
import { env } from 'cloudflare:workers';
import { dashboardFunksjon, brukIDag } from './verktoy.js';
import { MAKS_ENHETER, enhetAv, nyOkt, merkBrukt, listOkter, slettOkt as slettEnhet, slettEgen, listKoblinger, fjernKobling } from './enheter.js';
import { clerkKlar, innloggingFra, brukerGyldig } from './clerk.js';
import { stripeKlar, lagKunde, lagKasse, hentKasse, endreOppsigelse, kvitteringer, portal, byttPris, priser, OPPSLAG, PROEVE_DAGER } from './stripe.js';
import { lagreInnlogging, hentKunde, settStripeKunde, proeveLov, abonnementer, harLopende, lagreAbonnement, lagreFraStripe } from './betaling.js';
import { fraStripe, harTilgang, pakkeNaa } from './abonnementsregel.js';
import { kildeLenke } from './kildelenke.js';
import { KODE_SEKUNDER } from './innlogging.js';
import { loggInnSide } from './innloggingsside.js';
import { rapporter } from './rapporter.js';
import { profil } from './profil.js';
import { epostInnstilling, forhandsvis, avmeld } from './epostvarsel.js';
import { kontoFor, tilgangI, brukereRute } from './brukere.js';
import { ipNokkel, innenfor } from '../../proxy/grenser.js';

const OKT_DAGER = 30, SJEKK_MS = 3600_000;
const tekst = s => new TextEncoder().encode(s);
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const fraB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const b64url = buf => b64(buf).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const tilfeldig = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
const TEST = () => env.TESTINNLOGGING === '1';
// Den som er logget inn, og om det er eieren av kontoen
const person = okt => String(okt.bruker || okt.kunde);
const erEier = okt => person(okt) === String(okt.kunde);

// Kakene: med https «__Host-», Secure og bare for dette domenet; lokalt (http) uten
const kakenavn = (url, navn) => (url.protocol === 'https:' ? `__Host-${navn}` : navn);
function kake(url, navn, verdi, maksAlder) {
  const sikker = url.protocol === 'https:' ? '; Secure' : '';
  return `${kakenavn(url, navn)}=${verdi}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maksAlder}${sikker}`;
}
// Merket for nettsiden: «klover_inne=1» på hele kloverdata.no, uten HttpOnly, så kloverdata.no kan vise «Dashboard»
// i stedet for «Logg inn». Det sier bare at nettleseren er logget inn, og gir ingen tilgang: innloggingen er kd-kaka.
// Det settes og fjernes sammen med kd-kaka. Lokalt (localhost) gjelder det bare dette domenet.
function merke(url, inne) {
  const domene = /(^|\.)kloverdata\.no$/.test(url.hostname) ? '; Domain=kloverdata.no' : '';
  const sikker = url.protocol === 'https:' ? '; Secure' : '';
  return `klover_inne=${inne ? '1' : ''}; Path=/; SameSite=Lax; Max-Age=${inne ? OKT_DAGER * 86400 : 0}${domene}${sikker}`;
}
const medMerke = (res, url, inne) => { res.headers.append('Set-Cookie', merke(url, inne)); return res; };
function lesKake(req, url, navn) {
  const n = kakenavn(url, navn) + '=';
  return (req.headers.get('Cookie') || '').split(/;\s*/).find(c => c.startsWith(n))?.slice(n.length) || null;
}

// ---------- Øktene ----------
const kvNokkel = async id => 'kd:' + hex(await crypto.subtle.digest('SHA-256', tekst(id)));
const aesNokkel = async id => crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', tekst(`klover-dashboard|${id}`)), 'AES-GCM', false, ['encrypt', 'decrypt']);

async function lagreOkt(id, data) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const kryptert = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesNokkel(id), tekst(JSON.stringify(data)));
  await env.OAUTH_KV.put(await kvNokkel(id), JSON.stringify({ iv: b64(iv), d: b64(kryptert) }), { expirationTtl: OKT_DAGER * 86400 });
}
async function lesOkt(id) {
  if (!id || !/^[A-Za-z0-9_-]{40,}$/.test(id)) return null;
  const lagret = await env.OAUTH_KV.get(await kvNokkel(id));
  if (!lagret) return null;
  try {
    const { iv, d } = JSON.parse(lagret);
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fraB64(iv) }, await aesNokkel(id), fraB64(d))));
  } catch {
    return null;
  }
}
const slettOkt = async id => { if (id) await env.OAUTH_KV.delete(await kvNokkel(id)); };
// Hashen av økt-ID-en, som i KV-nøkkelen. Den identifiserer innloggingen i listen over enheter (enheter.js).
const oktHash = async id => (id ? (await kvNokkel(id)).slice(3) : null);
// Innloggingen registreres i listen over enheter (høyst tre per kunde). En feil her skal ikke stoppe innloggingen.
const registrer = async (req, kunde, id) => nyOkt(kunde, await oktHash(id), enhetAv(req.headers.get('User-Agent') || '')).catch(e => console.error('enheter', e?.message || e));

// Økten til den som spør. Én gang i timen sjekkes det at kontoen fortsatt finnes og ikke er sperret hos Clerk.
// Gir { okt } eller { svar } (et ferdig svar når kunden ikke er logget inn). Når sjekken går bra, forlenges innloggingen:
// { forny } er en ny kake med 30 nye dager, og lagreOkt gir KV det samme. Økter fra før byttet av innlogging
// (med Shopify-tokener) slettes, så kunden logger inn på nytt.
async function hentOkt(req, url) {
  const id = lesKake(req, url, 'kd');
  const okt = await lesOkt(id);
  const ute = feil => ({ svar: medMerke(json({ innlogget: false, feil }, 401, { 'Set-Cookie': kake(url, 'kd', '', 0) }), url, false) });
  if (!okt) return { svar: medMerke(json({ innlogget: false }, 401), url, false) };
  if (okt.shopify || String(okt.kunde).startsWith('gid://')) {
    await slettOkt(id);
    return ute('Innloggingen er byttet. Logg inn på nytt.');
  }
  const p = person(okt);
  if (p !== 'test' && Date.now() - (okt.sjekket || 0) > SJEKK_MS) {
    const gyldig = TEST() && /^test\d$/.test(p) ? true : await brukerGyldig(p);
    if (gyldig === false) {
      await slettOkt(id);
      await slettEnhet(p, await oktHash(id)).catch(() => {});
      return ute('Innloggingen er utløpt. Logg inn på nytt.');
    }
    if (gyldig) {
      // Kontoen kan ha endret seg siden innloggingen (brukeren er tatt med i en konto eller har gått ut av den)
      okt.bruker = p;
      okt.kunde = await kontoFor(p, okt.epost).catch(() => okt.kunde);
      okt.sjekket = Date.now();
      await lagreOkt(id, okt);
      await merkBrukt(p, await oktHash(id), enhetAv(req.headers.get('User-Agent') || '')).catch(e => console.error('enheter', e?.message || e));
      return { okt, forny: kake(url, 'kd', id, OKT_DAGER * 86400) };
    }
    // Svarer ikke Clerk, får kunden fortsette, og sjekken prøves igjen ved neste kall
  }
  return { okt };
}

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers } });
const videre = (url, sti, headers = {}) => new Response(null, { status: 302, headers: { Location: new URL(sti, url.origin).href, 'Cache-Control': 'no-store', ...headers } });
const FOR_MANGE = () => json({ feil: 'For mange forespørsler på kort tid. Vent et minutt og prøv igjen.' }, 429);
const erJson = req => (req.headers.get('Content-Type') || '').startsWith('application/json');

// ---------- Lagrede segmenter ----------
// Filtrene kunden har lagret i segmenteringen, per kunde i klover-mcp (som overvåkingslisten). Høyst 50 per kunde.
//   GET  /api/segmenter                          listen
//   POST /api/segmenter {navn, filter}           lagre et nytt
//   POST /api/segmenter {slett: id}              slette et
const MAKS_SEGMENTER = 50;
let segmentTabell = null;
async function segmenter(req, kunde) {
  const db = env.MCP_DB;
  segmentTabell ??= db.prepare('CREATE TABLE IF NOT EXISTS segmenter (kunde TEXT NOT NULL, id TEXT NOT NULL, navn TEXT NOT NULL, filter TEXT NOT NULL, lagret TEXT NOT NULL, PRIMARY KEY (kunde, id)) WITHOUT ROWID').run()
    .catch(e => { segmentTabell = null; throw e; });
  await segmentTabell;
  const liste = async () => (await db.prepare('SELECT id, navn, filter, lagret FROM segmenter WHERE kunde = ? ORDER BY lagret DESC').bind(kunde).all()).results
    .map(r => ({ id: r.id, navn: r.navn, filter: JSON.parse(r.filter), lagret: r.lagret }));
  if (req.method === 'GET') return json({ segmenter: await liste() });
  if (req.method !== 'POST') return json({ feil: 'Ikke tillatt' }, 405);
  if (!(req.headers.get('Content-Type') || '').startsWith('application/json')) return json({ feil: 'Bare JSON' }, 415);
  const b = await req.json().catch(() => null);
  if (!b || typeof b !== 'object') return json({ feil: 'Ugyldig forespørsel' }, 400);
  if (b.slett) {
    await db.prepare('DELETE FROM segmenter WHERE kunde = ? AND id = ?').bind(kunde, String(b.slett)).run();
    return json({ segmenter: await liste() });
  }
  const navn = String(b.navn || '').trim().slice(0, 80);
  const filter = JSON.stringify(b.filter ?? null);
  if (!navn) return json({ feil: 'Gi segmentet et navn.' }, 400);
  if (!b.filter || typeof b.filter !== 'object' || Array.isArray(b.filter) || filter.length > 4000) return json({ feil: 'Ugyldige filtre.' }, 400);
  const antall = (await db.prepare('SELECT count(*) AS n FROM segmenter WHERE kunde = ?').bind(kunde).first())?.n || 0;
  if (antall >= MAKS_SEGMENTER) return json({ feil: `Du kan lagre høyst ${MAKS_SEGMENTER} segmenter. Slett et gammelt først.` }, 400);
  await db.prepare('INSERT INTO segmenter VALUES (?, ?, ?, ?, ?)').bind(kunde, tilfeldig().slice(0, 12), navn, filter, new Date().toISOString()).run();
  return json({ segmenter: await liste() });
}

// ---------- Innloggingen ----------
// Siden sender innloggingsbeviset fra Clerk hit. Fra Claude (mcp = state fra OAuth-pakken): en engangskode i KV, og
// adressen tilbake til klover-mcp. Fra dashboardet: en ny økt, og videre til kjøpet eller siden kunden ville til.
async function inn(req, url) {
  if (!(await innenfor(env.INNLOGGING_GRENSE, `kd-inn ${ipNokkel(req)}`)) || !(await innenfor(env.INNLOGGING_ALLE, 'kd-inn'))) return json({ feil: 'For mange forsøk. Vent et minutt og prøv igjen.' }, 429);
  if (!erJson(req)) return json({ feil: 'Bare JSON' }, 415);
  const b = (await req.json().catch(() => null)) || {};
  let person;
  // Lokalt: testbruker 2–4 er andre personer, så flere brukere på én konto kan prøves
  if (TEST() && b.test === true) person = /^[2-4]$/.test(String(b.testbruker || '')) ? { kunde: `test${b.testbruker}`, epost: `test${b.testbruker}@kloverdata.test` } : { kunde: 'test', epost: 'test@kløver.lokal' };
  else {
    try {
      person = await innloggingFra(b.bevis, url.origin);
    } catch (e) {
      console.error('innlogging', e?.message || e);
      return json({ feil: 'Vi fikk ikke kontakt med innloggingen. Prøv igjen om litt.' }, 502);
    }
  }
  if (!person) return json({ feil: 'Innloggingen gikk ikke gjennom. Prøv igjen.' }, 401);
  await lagreInnlogging(person.kunde, person.epost);
  // Kontoen: eierens når personen er invitert til en Pro-konto (invitasjonen tas imot her), ellers personens egen
  const konto = await kontoFor(person.kunde, person.epost);
  if (b.mcp) {
    const state = String(b.mcp);
    if (!/^[A-Za-z0-9_-]{16,200}$/.test(state)) return json({ feil: 'Innloggingen fra Claude er ugyldig. Start tilkoblingen på nytt fra Claude.' }, 400);
    const kode = tilfeldig();
    await env.OAUTH_KV.put(`mcp-kode:${kode}`, JSON.stringify({ kunde: konto, bruker: person.kunde, epost: person.epost, state }), { expirationTtl: KODE_SEKUNDER });
    const tilbake = new URL('/klover/tilbake', env.MCP_RESOURCE);
    tilbake.searchParams.set('state', state);
    tilbake.searchParams.set('kode', kode);
    return json({ videre: tilbake.href });
  }
  const id = tilfeldig();
  await lagreOkt(id, { kunde: konto, bruker: person.kunde, epost: person.epost, sjekket: Date.now() });
  await registrer(req, person.kunde, id);
  const kjop = b.kjop === 'aar' || b.kjop === 'maaned' ? b.kjop : null;
  const pro = b.pakke === 'pro' ? '&pakke=pro' : '';
  const til = typeof b.til === 'string' && /^#\/[\w/-]{0,120}$/.test(b.til) ? b.til : '';
  return medMerke(json({ videre: kjop ? `/api/kjop?valg=${kjop}${pro}` : `/${til}` }, 200, { 'Set-Cookie': kake(url, 'kd', id, OKT_DAGER * 86400) }), url, true);
}

// ---------- Kjøpet ----------
// Lokalt uten Stripe (TESTINNLOGGING=1): et eksempelabonnement med prøveperiode, så kontosiden og oppsigelsen kan prøves
const TEST_PRIS = { basis: { maaned: 15900, aar: 149900 }, pro: { maaned: 34900, aar: 329000 } };
const testAbo = (plan, avsluttes, slutt = Date.now() / 1000 + PROEVE_DAGER * 86400, pakke = 'basis') => fraStripe({
  id: `sub_test${plan}`, customer: 'cus_test', metadata: { kunde: 'test' }, status: 'trialing', trial_end: Math.floor(slutt),
  current_period_start: Math.floor(Date.now() / 1000), current_period_end: Math.floor(slutt), cancel_at_period_end: avsluttes,
  items: { data: [{ price: { lookup_key: `klover_${pakke === 'pro' ? 'pro_' : ''}${plan === 'aar' ? 'aar' : 'maaned'}`, unit_amount: TEST_PRIS[pakke === 'pro' ? 'pro' : 'basis'][plan === 'aar' ? 'aar' : 'maaned'], currency: 'nok' } }] },
});
const TEST_KVITTERINGER = [{ id: 'in_test2', nummer: 'TEST-0002', dato: '2026-11-04T10:00:00.000Z', belop: 159, valuta: 'NOK', betalt: true, url: null, pdf: null },
  { id: 'in_test1', nummer: 'TEST-0001', dato: '2026-10-04T10:00:00.000Z', belop: 159, valuta: 'NOK', betalt: true, url: null, pdf: null }];

// Kjøpsknappen: innlogging først, så kassen hos Stripe. Har kunden et abonnement som løper, går det til oversikten,
// som etter all annen innlogging (pakken byttes under «Konto og abonnement»). Ville en Basis-kunde ha Pro, åpner
// oversikten vinduet «Oppgrader til Pro» (?oppgrader=1), som går til kundeportalen.
async function kjop(req, url) {
  const valg = url.searchParams.get('valg') === 'aar' ? 'aar' : 'maaned';
  const pakke = url.searchParams.get('pakke') === 'pro' ? 'pro' : 'basis';
  if (!(await innenfor(env.INNLOGGING_GRENSE, `kd-kjop ${ipNokkel(req)}`)) || !(await innenfor(env.INNLOGGING_ALLE, 'kd-kjop'))) return videre(url, '/?feil=grense');
  const okt = await lesOkt(lesKake(req, url, 'kd'));
  if (!okt || okt.shopify) return videre(url, `/logg-inn?kjop=${valg}${pakke === 'pro' ? '&pakke=pro' : ''}`);
  // De andre brukerne i en konto kjøper ikke; abonnementet er eierens
  if (!erEier(okt)) return videre(url, '/');
  if (await harLopende(okt.kunde)) {
    const oppgrader = pakke === 'pro' && pakkeNaa(await abonnementer(okt.kunde)) !== 'pro';
    return videre(url, oppgrader ? '/?oppgrader=1' : '/');
  }
  if (!stripeKlar()) {
    if (!TEST()) return videre(url, '/?feil=ikke-klar');
    await lagreAbonnement(testAbo(valg, false, undefined, pakke), 'test');
    return videre(url, '/?kjopt=1#/konto');
  }
  try {
    let k = await hentKunde(okt.kunde);
    if (!k) { await lagreInnlogging(okt.kunde, okt.epost); k = await hentKunde(okt.kunde); }
    let stripeKunde = k.stripe;
    if (!stripeKunde) {
      stripeKunde = (await lagKunde(okt.kunde, k.epost)).id;
      await settStripeKunde(okt.kunde, stripeKunde);
    }
    const til = await lagKasse({ kunde: okt.kunde, stripeKunde, valg, pakke, proeve: await proeveLov(okt.kunde), origin: url.origin });
    return new Response(null, { status: 303, headers: { Location: til, 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error('kassen', e?.message || e);
    return videre(url, '/?feil=betaling');
  }
}

// Etter kjøpet: abonnementet hentes fra Stripe med en gang, så kunden har tilgang før varselet fra Stripe er kommet
async function kjopFerdig(req, url) {
  const okt = await lesOkt(lesKake(req, url, 'kd'));
  const id = url.searchParams.get('okt') || '';
  if (okt && stripeKlar() && /^cs_[A-Za-z0-9_]{10,200}$/.test(id)) {
    try {
      const s = await hentKasse(id);
      if (s.client_reference_id === okt.kunde && s.subscription && typeof s.subscription === 'object') await lagreFraStripe(s.subscription);
    } catch (e) {
      console.error('etter kjøpet', e?.message || e);
    }
  }
  return videre(url, '/?kjopt=1#/konto');
}

// ---------- Kontoen ----------
// Abonnementet slik kontosiden viser det
const visAbo = a => ({ id: a.id, status: a.status, plan: a.plan, pakke: a.pakke || 'basis', pris: a.pris, valuta: a.valuta || 'NOK', avsluttes: !!a.avsluttes,
  periode_slutt: a.periode_slutt, slutter: a.slutter, proeve_til: a.proeve_til, tilgang: harTilgang([a]) });

async function konto(req, okt) {
  const denne = await oktHash(lesKake(req, new URL(req.url), 'kd'));
  // Denne innloggingen skal alltid stå i listen, også om den er fra før grensen kom
  const p = person(okt), eier = erEier(okt);
  await merkBrukt(p, denne, enhetAv(req.headers.get('User-Agent') || '')).catch(() => {});
  // Kvitteringene og betalingsløsningen er bare for eieren av kontoen
  const k = eier ? await hentKunde(okt.kunde).catch(() => null) : null;
  const [bruk, abo, kvitt, proeve, enheter, koblinger] = await Promise.all([
    brukIDag(p),
    abonnementer(okt.kunde).catch(e => { console.error('dashboard abonnementer', e?.message || e); return null; }),
    !eier ? [] : okt.kunde === 'test' && TEST() ? TEST_KVITTERINGER
      : k?.stripe && stripeKlar() ? kvitteringer(k.stripe).catch(e => { console.error('kvitteringer', e?.message || e); return null; }) : [],
    eier ? proeveLov(okt.kunde).catch(() => false) : false,
    listOkter(p).catch(e => { console.error('enheter', e?.message || e); return []; }),
    listKoblinger(p).catch(e => { console.error('koblinger', e?.message || e); return []; }),
  ]);
  return json({ epost: okt.epost || null, eier, abonnementer: abo && abo.map(visAbo), pakke: abo && pakkeNaa(abo), kvitteringer: kvitt, proeve, proeve_dager: PROEVE_DAGER,
    portal: !!(k?.stripe && stripeKlar()), bruk, claude: env.MCP_RESOURCE || null, maks_enheter: MAKS_ENHETER,
    enheter: enheter.map(r => ({ id: r.id, enhet: r.enhet, brukt: r.brukt, opprettet: r.opprettet, denne: r.id === denne })),
    koblinger: koblinger.map(g => ({ id: g.id, navn: g.metadata?.klient || 'Claude', opprettet: new Date(g.createdAt * 1000).toISOString() })) });
}
// Logg ut én enhet (eller denne), alle andre enheter, eller koble fra en Claude-konto
const lesId = async req => String((await req.json().catch(() => null))?.id || '');
async function kontoEnhet(req, okt) {
  const id = await lesId(req);
  if (!/^[0-9a-f]{64}$/.test(id)) return json({ feil: 'Ugyldig enhet.' }, 400);
  const url = new URL(req.url);
  if (id === await oktHash(lesKake(req, url, 'kd'))) {
    await slettEnhet(person(okt), id);
    return medMerke(json({ innlogget: false }, 200, { 'Set-Cookie': kake(url, 'kd', '', 0) }), url, false);
  }
  await slettEgen(person(okt), id);
  return konto(req, okt);
}
async function kontoAndreUt(req, okt) {
  const denne = await oktHash(lesKake(req, new URL(req.url), 'kd'));
  await Promise.all((await listOkter(person(okt))).filter(r => r.id !== denne).map(r => slettEnhet(person(okt), r.id)));
  return konto(req, okt);
}
async function kontoKobling(req, okt) {
  const id = await lesId(req);
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(id)) return json({ feil: 'Ugyldig kobling.' }, 400);
  await fjernKobling(person(okt), id);
  return konto(req, okt);
}
// Abonnementet med denne ID-en, hvis det tilhører kunden
async function eget(okt, id) {
  if (!/^sub_[A-Za-z0-9]{1,100}$/.test(id)) return null;
  return (await abonnementer(okt.kunde)).find(a => a.id === id) || null;
}
// Si opp ved periodens slutt (avslutt = true), eller angre oppsigelsen
async function kontoOppsigelse(req, okt, avslutt) {
  if (!erJson(req)) return json({ feil: 'Bare JSON' }, 415);
  const a = await eget(okt, await lesId(req));
  if (!a) return json({ feil: 'Fant ikke abonnementet.' }, 400);
  if (okt.kunde === 'test' && !stripeKlar() && TEST()) {
    await lagreAbonnement(testAbo(a.plan, avslutt, Date.parse(a.periode_slutt) / 1000, a.pakke), 'test');
    return konto(req, okt);
  }
  try {
    await lagreFraStripe(await endreOppsigelse(a.id, avslutt));
  } catch (e) {
    console.error('oppsigelse', e?.message || e);
    return json({ feil: avslutt ? 'Oppsigelsen gikk ikke gjennom. Prøv igjen om litt.' : 'Fikk ikke angret oppsigelsen. Prøv igjen om litt.' }, 502);
  }
  return konto(req, okt);
}
// Kundeportalen hos Stripe: bytt kort, bytt plan eller se alt. Gir { url }.
async function kontoPortal(req, okt) {
  if (!erJson(req)) return json({ feil: 'Bare JSON' }, 415);
  const b = (await req.json().catch(() => null)) || {};
  const hva = ['kort', 'plan'].includes(b.hva) ? b.hva : 'oversikt';
  const k = await hentKunde(okt.kunde);
  if (!k?.stripe || !stripeKlar()) return json({ feil: 'Betalingsløsningen er ikke tilgjengelig her.' }, 400);
  const a = hva === 'plan' ? await eget(okt, String(b.id || '')) : null;
  if (hva === 'plan' && !a) return json({ feil: 'Fant ikke abonnementet.' }, 400);
  try {
    return json({ url: await portal(k.stripe, `${new URL(req.url).origin}/#/konto`, hva, a?.id) });
  } catch (e) {
    console.error('portal', e?.message || e);
    return json({ feil: 'Fikk ikke åpnet betalingsløsningen. Prøv igjen om litt.' }, 502);
  }
}

// Pakkebyttet i dashboardet (siden «Bytt pakke»), i stedet for kundeportalen hos Stripe. Pakkene med prisene fra Stripe,
// eller testprisene lokalt uten Stripe.
async function kontoPakker(req, okt) {
  const a = (await abonnementer(okt.kunde)).find(x => harTilgang([x]));
  if (!a) return json({ feil: 'Du har ikke et aktivt abonnement.' }, 400);
  let valg;
  if (stripeKlar()) {
    const p = await priser().catch(e => { console.error('priser', e?.message || e); return null; });
    if (!p) return json({ feil: 'Fikk ikke hentet prisene akkurat nå. Prøv igjen om litt.' }, 502);
    valg = Object.entries(OPPSLAG).flatMap(([pakke, planer]) => Object.entries(planer)
      .filter(([, nokkel]) => p[nokkel]).map(([plan, nokkel]) => ({ pakke, plan, pris: p[nokkel].unit_amount / 100, valuta: String(p[nokkel].currency || 'nok').toUpperCase() })));
  } else if (TEST()) {
    valg = Object.entries(TEST_PRIS).flatMap(([pakke, planer]) => Object.entries(planer).map(([plan, ore]) => ({ pakke, plan, pris: ore / 100, valuta: 'NOK' })));
  } else return json({ feil: 'Betalingsløsningen er ikke tilgjengelig her.' }, 400);
  return json({ abonnement: visAbo(a), valg });
}
// Bytt pakke eller plan. Uten utfor: hva det koster nå. Med utfor: byttet, som bare blir gjort når betalingen går gjennom.
async function kontoBytt(req, okt) {
  if (!erJson(req)) return json({ feil: 'Bare JSON' }, 415);
  const b = (await req.json().catch(() => null)) || {};
  const a = await eget(okt, String(b.id || ''));
  if (!a || !harTilgang([a])) return json({ feil: 'Fant ikke abonnementet.' }, 400);
  const pakke = b.pakke === 'pro' ? 'pro' : 'basis', plan = b.plan === 'aar' ? 'aar' : 'maaned';
  if (a.avsluttes) return json({ feil: 'Abonnementet er sagt opp. Fortsett abonnementet først, så kan du bytte pakke.' }, 400);
  if (a.status === 'past_due') return json({ feil: 'Siste betaling gikk ikke gjennom. Oppdater kortet først, så kan du bytte pakke.' }, 400);
  if ((a.pakke || 'basis') === pakke && a.plan === plan) return json({ feil: 'Du har allerede denne pakken.' }, 400);
  // Lokalt uten Stripe: det gamle testabonnementet avsluttes og et nytt lagres, med samme periode
  if (okt.kunde === 'test' && !stripeKlar() && TEST()) {
    if (!b.utfor) return json({ total: null, valuta: 'NOK', proeve: a.status === 'trialing' });
    const slutt = Date.parse(a.periode_slutt) / 1000;
    if (plan !== a.plan) await lagreAbonnement({ ...testAbo(a.plan, false, slutt, a.pakke), status: 'canceled', tilgang_til: null, proeve_til: null }, 'test');
    await lagreAbonnement(testAbo(plan, false, slutt, pakke), 'test');
    return json({ ok: true });
  }
  if (!stripeKlar()) return json({ feil: 'Betalingsløsningen er ikke tilgjengelig her.' }, 400);
  try {
    if (!b.utfor) return json(await byttPris(a.id, OPPSLAG[pakke][plan]));
    const r = await byttPris(a.id, OPPSLAG[pakke][plan], { utfor: true });
    await lagreFraStripe(r.abonnement);
    if (r.ventende) return json({ feil: 'Betalingen gikk ikke gjennom, så pakken er ikke byttet ennå.', betal: r.betal }, 409);
    return json({ ok: true });
  } catch (e) {
    console.error('bytt pakke', e?.message || e);
    return json({ feil: b.utfor ? 'Byttet gikk ikke gjennom. Ingenting er endret. Prøv igjen om litt.' : 'Fikk ikke regnet ut prisen akkurat nå.' }, 502);
  }
}

// Verktøyene dashboardet bruker. De andre (som topplister) er bare i Claude. Årsregnskapet slippes bare til uten år:
// dashboardet viser listen over år og lenker til PDF-ene, mens sidene som bilder bruker mye regnetid i Workeren.
const DASHBOARD_VERKTOY = new Set(['aarsregnskap_pdf', 'anbud', 'antall_kunder', 'bransjetall_ssb', 'eiere', 'eierkart', 'eierskap', 'endringer', 'forskningsmidler', 'godkjenninger', 'holdingselskaper', 'konsern', 'kundekontroll', 'lei',
  'nyetableringer_og_avviklinger', 'offentlig_eierskap', 'offentlig_stotte', 'overvaking', 'pep_sjekk', 'regnskap', 'regnskapsforer_kunder', 'rolleendringer',
  'roller', 'sanksjonssjekk', 'segmentering', 'selskap', 'smilefjes', 'sok_person', 'sok_selskap', 'storste_regnskapsforere', 'verv']);

// Rutene som krever innlogging. Funksjonene og segmentene krever i tillegg et abonnement som gir tilgang (402 ellers).
async function innlogget(req, sti, okt) {
  const eier = erEier(okt);
  if (sti === '/api/meg' && req.method === 'GET') {
    const [abo, proeve] = await Promise.all([abonnementer(okt.kunde), eier ? proeveLov(okt.kunde).catch(() => false) : false]);
    return json({ innlogget: true, epost: okt.epost || null, aktiv: tilgangI(abo, okt.kunde, person(okt)), pakke: pakkeNaa(abo), eier,
      proeve, proeve_dager: PROEVE_DAGER, har_hatt: abo.length > 0 });
  }
  // Segmentene, rapportene og kontoen har samme grense per bruker som verktøyene (de skriver til D1 og spør Stripe)
  const rap = sti === '/api/rapporter' || sti.startsWith('/api/rapporter/');
  if ((sti === '/api/segmenter' || rap || sti.startsWith('/api/konto') || sti.startsWith('/api/epost') || sti === '/api/profil') && !(await innenfor(env.KUNDE_GRENSE, person(okt)))) return FOR_MANGE();
  // Profilen (firmanavn, navn, rolle og logoen på firmarapporten) krever bare innlogging. Firmanavnet og logoen er felles
  // for brukerne i en konto, navnet og rollen er hver brukers egne (profil.js).
  if (sti === '/api/profil' && (req.method === 'GET' || req.method === 'POST')) return await profil(req, String(okt.kunde), person(okt));
  // Brukerne på kontoen (brukere.js). Eieren inviterer og fjerner, de andre kan gå ut.
  if (sti === '/api/konto/brukere' && (req.method === 'GET' || req.method === 'POST')) {
    const abo = await abonnementer(okt.kunde);
    return await brukereRute(req, okt, pakkeNaa(abo) === 'pro');
  }
  // Abonnementet kan bare endres av eieren av kontoen
  if (!eier && ['/api/konto/si-opp', '/api/konto/fortsett', '/api/konto/portal', '/api/konto/pakker', '/api/konto/bytt'].includes(sti))
    return json({ feil: 'Bare den som eier kontoen, kan endre abonnementet.' }, 403);
  // E-posten med endringer (epostvarsel.js): innstillingen kan endres uten abonnement (for å slå den av), og viser om kunden har Pro
  if (sti === '/api/epost' && (req.method === 'GET' || req.method === 'POST')) {
    if (req.method === 'POST' && !erJson(req)) return json({ feil: 'Bare JSON' }, 415);
    return await epostInnstilling(req, okt, pakkeNaa(await abonnementer(okt.kunde)) === 'pro');
  }
  if (sti === '/api/epost/forhandsvis' && req.method === 'GET' && TEST()) return await forhandsvis(okt, new URL(req.url));
  if (sti === '/api/konto' && req.method === 'GET') return await konto(req, okt);
  if (sti === '/api/konto/si-opp' && req.method === 'POST') return await kontoOppsigelse(req, okt, true);
  if (sti === '/api/konto/fortsett' && req.method === 'POST') return await kontoOppsigelse(req, okt, false);
  if (sti === '/api/konto/portal' && req.method === 'POST') return await kontoPortal(req, okt);
  if (sti === '/api/konto/pakker' && req.method === 'GET') return await kontoPakker(req, okt);
  if (sti === '/api/konto/bytt' && req.method === 'POST') return await kontoBytt(req, okt);
  if (sti === '/api/konto/enhet' && req.method === 'POST') return await kontoEnhet(req, okt);
  if (sti === '/api/konto/andre-ut' && req.method === 'POST') return await kontoAndreUt(req, okt);
  if (sti === '/api/konto/kobling' && req.method === 'POST') return await kontoKobling(req, okt);
  // «Åpne hos Brønnøysundregistrene» på en endring: videre til kunngjøringen, tildelingen eller selskapets side.
  // Lenken åpnes i en ny fane, så svaret er en omdirigering (ikke Response.redirect, som ikke tåler en ny kake).
  if (sti === '/api/kilde' && req.method === 'GET') {
    if (!(await innenfor(env.KUNDE_GRENSE, person(okt)))) return FOR_MANGE();
    if (!tilgangI(await abonnementer(okt.kunde), okt.kunde, person(okt))) return json({ feil: 'Du har ikke et aktivt abonnement.', abonnement: false }, 402);
    return new Response(null, { status: 302, headers: { Location: await kildeLenke(new URL(req.url).searchParams), 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
  }
  const m = sti.match(/^\/api\/f\/([a-z_]{2,40})$/);
  if (sti !== '/api/segmenter' && !rap && !(m && req.method === 'POST')) return json({ feil: 'Ikke funnet' }, 404);
  const abo = await abonnementer(okt.kunde);
  // Kundekontrollrapportene kan leses og slettes uten abonnement, så de er tilgjengelige i alle de 5 årene de lagres,
  // også etter en oppsigelse. Å lagre nye krever Pro (rapporter.js).
  // De andre brukerne i en konto ser rapportene bare så lenge de har tilgang (kontoen har Pro).
  const aktiv = tilgangI(abo, okt.kunde, person(okt));
  if (rap && (eier || aktiv)) return await rapporter(req, sti, okt, pakkeNaa(abo) === 'pro');
  if (!aktiv) return json({ feil: eier ? 'Du har ikke et aktivt abonnement.' : 'Kløver-kontoen du er med i, har ikke Pro nå.', abonnement: false }, 402);
  if (sti === '/api/segmenter') return await segmenter(req, String(okt.kunde));
  if (!erJson(req)) return json({ feil: 'Bare JSON' }, 415);
  const args = await req.json().catch(() => null);
  if (args === null || typeof args !== 'object' || Array.isArray(args)) return json({ feil: 'Argumentene må være et JSON-objekt' }, 400);
  if (!DASHBOARD_VERKTOY.has(m[1])) return json({ feil: `Funksjonen «${m[1]}» finnes ikke i dashboardet.` }, 404);
  if (m[1] === 'aarsregnskap_pdf' && args.aar != null) return json({ feil: 'Årsregnskapet åpnes som PDF i dashboardet.' }, 400);
  const r = await dashboardFunksjon(m[1], args, String(okt.kunde), person(okt));
  return r.feil ? json({ feil: r.feil }, r.status || 400) : json(r.data);
}

export async function dashboard(req) {
  const url = new URL(req.url);
  const sti = url.pathname;
  try {
    // Grense per IP-adresse før noe annet, også før økten leses fra KV
    if (!(await innenfor(env.DASH_GRENSE, `kd ${ipNokkel(req)}`))) return FOR_MANGE();
    if (sti === '/logg-inn' && req.method === 'GET') return loggInnSide(url, { test: TEST() && !clerkKlar() });
    // Gamle lenker til innloggingen (og Shopify-innloggingen) går til innloggingssiden
    if ((sti === '/api/inn' || sti === '/api/tilbake') && req.method === 'GET') return videre(url, '/logg-inn');
    if (sti === '/api/kjop' && req.method === 'GET') return await kjop(req, url);
    if (sti === '/api/kjop/ferdig' && req.method === 'GET') return await kjopFerdig(req, url);
    // Avmeldingen fra e-posten med endringer: nøkkelen i lenken er tilgangen, og e-postprogrammer sender POST uten Origin
    if (sti === '/api/epost/avmeld' && (req.method === 'GET' || req.method === 'POST')) return await avmeld(req, url);
    // Alt annet er kall fra dashboardet selv. Kall som endrer noe, må ha dashboardet som avsender (Origin), så andre
    // sider ikke kan sende dem på vegne av en innlogget bruker. Nettlesere sender alltid Origin på slike kall.
    if (req.method !== 'GET' && req.headers.get('Origin') !== url.origin) return json({ feil: 'Ikke tillatt' }, 403);
    if (sti === '/api/inn' && req.method === 'POST') return await inn(req, url);
    if (sti === '/api/ut' && req.method === 'POST') {
      const id = lesKake(req, url, 'kd');
      const okt = await lesOkt(id);
      await slettOkt(id);
      if (okt) await slettEnhet(person(okt), await oktHash(id)).catch(() => {});
      // Siden logger ut hos Clerk også, så neste innlogging i samme nettleser ber om e-post og kode igjen
      return medMerke(json({ innlogget: false, videre: clerkKlar() ? '/logg-inn?ut=1' : null }, 200, { 'Set-Cookie': kake(url, 'kd', '', 0) }), url, false);
    }
    const { okt, svar, forny } = await hentOkt(req, url);
    if (svar) return svar;
    const res = await innlogget(req, sti, okt);
    // Fornyes innloggingen, fornyes merket for nettsiden også (og innlogginger fra før merket fantes, får det her)
    if (forny) medMerke(res, url, true).headers.append('Set-Cookie', forny);
    return res;
  } catch (e) {
    console.error('dashboard', sti, e?.stack || e);
    return json({ feil: 'Noe gikk galt i Kløver. Prøv igjen om litt.' }, 500);
  }
}
