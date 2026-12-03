// Kløver Dashboard (dashboard.kloverdata.no): innlogging med Shopify-kontoen, økter og API-et.
// Pages-prosjektet i dashboard/ sender alt under /api/ hit gjennom en service-binding til klassen Dashboard i index.js.
// Den kan ikke nås direkte fra nettet. Ett abonnement gir både Claude Kløver Connector og dashboardet, med samme kunde,
// samme overvåkingsliste og de samme grensene (verktoy.js).
//
//   GET  /api/inn           innloggingen hos Shopify (lokalt med TESTINNLOGGING=1: testinnlogging)
//   GET  /api/tilbake       Shopify sender kunden hit; lager økten og sender kunden til dashboardet
//   GET  /api/meg           hvem som er logget inn, eller 401
//   POST /api/ut            logger ut, og gir adressen som logger ut hos Shopify også
//   GET  /api/kjop?valg=…   rett til kassen hos Shopify (maaned eller aar), uten innlogging
//   POST /api/f/<funksjon>  kjører en funksjon (de samme som verktøyene i MCP-en), argumentene som JSON
//   GET/POST /api/segmenter lagrede segmenter (filtrene i segmenteringen)
//   GET  /api/konto         abonnementet (fra Shopify), bruken i dag og adressen til Claude-koblingen
//   POST /api/konto/si-opp  sier opp et abonnement {id}
//   POST /api/konto/enhet   logger ut en innlogget nettleser {id}; /api/konto/andre-ut logger ut alle andre
//   POST /api/konto/kobling kobler fra en Claude-konto {id}. Høyst tre av hver per kunde (enheter.js).
//
// Økten: en tilfeldig nøkkel i en HttpOnly-kake. I KV ligger bare en hash av nøkkelen, og innholdet (kunde-ID, e-post og
// Shopify-tokenene) er kryptert med nøkkelen selv. Den som ser KV, kan derfor verken lese øktene eller bruke dem.
// Grenser: 300 /api/-kall i minuttet per IP (DASH_GRENSE, før økten sjekkes), 30 innlogginger og kjøp i minuttet per IP
// og 120 til sammen (INNLOGGING_GRENSE, INNLOGGING_ALLE), og 120 kall i minuttet per kunde (KUNDE_GRENSE), i tillegg
// til døgngrensene i verktøyene. Dashboardet slipper bare til verktøyene det bruker (DASHBOARD_VERKTOY).
// Abonnementet sjekkes hos Shopify ved innlogging og deretter hver time, som i MCP-en. Innloggingen varer 30 dager etter
// siste bruk: hver vellykkede sjekk gir økten og kaken 30 nye dager.
import { env } from 'cloudflare:workers';
import { shopifyKlar, innloggingsUrl, utloggingsUrl, byttKode, fornyToken, abonnement, tilfeldig, kassen, kontrakter, siOpp } from './shopify.js';
import { dashboardFunksjon, brukIDag } from './verktoy.js';
import { MAKS_ENHETER, enhetAv, nyOkt, merkBrukt, listOkter, slettOkt as slettEnhet, slettEgen, listKoblinger, fjernKobling } from './enheter.js';
import { ipNokkel, innenfor } from '../../proxy/grenser.js';

const OKT_DAGER = 30, SJEKK_MS = 3600_000;
const tekst = s => new TextEncoder().encode(s);
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const fraB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

// Kakene: med https «__Host-», Secure og bare for dette domenet; lokalt (http) uten
const kakenavn = (url, navn) => (url.protocol === 'https:' ? `__Host-${navn}` : navn);
function kake(url, navn, verdi, maksAlder) {
  const sikker = url.protocol === 'https:' ? '; Secure' : '';
  return `${kakenavn(url, navn)}=${verdi}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maksAlder}${sikker}`;
}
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

// E-posten står i id-tokenet fra Shopify (kommer rett fra token-endepunktet over TLS, så det trengs ingen signatursjekk her)
function epostFra(idToken) {
  try {
    const del = idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(new TextDecoder().decode(fraB64(del + '='.repeat((4 - (del.length % 4)) % 4)))).email || null;
  } catch {
    return null;
  }
}

// Økten til den som spør, med abonnementet sjekket hos Shopify hvis det er over en time siden sist.
// Gir { okt } eller { svar } (et ferdig svar når kunden ikke er logget inn eller abonnementet er slutt).
// Når sjekken går bra, forlenges innloggingen: { forny } er en ny kake med 30 nye dager, og lagreOkt gir KV det samme.
// Den som bruker dashboardet, forblir dermed innlogget, og innloggingen går ut 30 dager etter siste bruk.
async function hentOkt(req, url) {
  const id = lesKake(req, url, 'kd');
  const okt = await lesOkt(id);
  if (!okt) return { svar: json({ innlogget: false }, 401) };
  if (okt.shopify && Date.now() - (okt.sjekket || 0) > SJEKK_MS) {
    const t = await fornyToken(okt.shopify).catch(() => null);
    if (t?.ok && t.access_token) {
      const ab = await abonnement(t.access_token).catch(() => null);
      if (ab && !ab.aktiv) {
        await slettOkt(id);
        return { svar: json({ innlogget: false, feil: 'Abonnementet er ikke aktivt lenger.' }, 401, { 'Set-Cookie': kake(url, 'kd', '', 0) }) };
      }
      if (ab) {
        okt.shopify = t.refresh_token || okt.shopify;
        okt.idToken = t.id_token || okt.idToken;
        okt.tilgang = t.access_token; okt.tilgangTil = Date.now() + ((t.expires_in || 3600) - 120) * 1000;
        okt.sjekket = Date.now();
        await lagreOkt(id, okt);
        await merkBrukt(okt.kunde, await oktHash(id), enhetAv(req.headers.get('User-Agent') || '')).catch(e => console.error('enheter', e?.message || e));
        return { okt, forny: kake(url, 'kd', id, OKT_DAGER * 86400) };
      }
    } else if (t && !t.ok && t.status < 500) {
      // Innloggingen hos Shopify er utløpt eller trukket tilbake
      await slettOkt(id);
      return { svar: json({ innlogget: false, feil: 'Innloggingen er utløpt. Logg inn på nytt.' }, 401, { 'Set-Cookie': kake(url, 'kd', '', 0) }) };
    }
    // Svarer ikke Shopify, får kunden fortsette, og sjekken prøves igjen ved neste kall
  }
  return { okt };
}

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers } });
const videre = (url, sti, headers = {}) => new Response(null, { status: 302, headers: { Location: new URL(sti, url.origin).href, 'Cache-Control': 'no-store', ...headers } });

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

// ---------- Rutene ----------
// Kjøpsknappen: lager handlekurven med riktig plan og sender kunden til kassen. Finnes ikke planen, eller svarer ikke
// Shopify, går den til produktsiden i butikken.
async function kjop(req, url) {
  const valg = url.searchParams.get('valg') === 'aar' ? 'aar' : 'maaned';
  const butikk = `https://${env.SHOPIFY_BUTIKK}/products/${valg === 'aar' ? 'klover' : 'klover-for-claude'}`;
  if (!(await innenfor(env.INNLOGGING_GRENSE, `kd-kjop ${ipNokkel(req)}`)) || !(await innenfor(env.INNLOGGING_ALLE, 'kd-kjop'))) return videre(url, butikk);
  const til = await kassen(valg).catch(e => { console.error('dashboard kassen', e?.message || e); return null; });
  return new Response(null, { status: 302, headers: { Location: til || butikk, 'Cache-Control': 'no-store' } });
}

async function inn(req, url) {
  if (!(await innenfor(env.INNLOGGING_GRENSE, `kd-inn ${ipNokkel(req)}`)) || !(await innenfor(env.INNLOGGING_ALLE, 'kd-inn'))) return videre(url, '/?feil=grense');
  if (env.TESTINNLOGGING === '1') {
    const id = tilfeldig();
    await lagreOkt(id, { kunde: 'test', epost: 'test@kløver.lokal', sjekket: Date.now() });
    await registrer(req, 'test', id);
    return videre(url, '/', { 'Set-Cookie': kake(url, 'kd', id, OKT_DAGER * 86400) });
  }
  if (!shopifyKlar()) return videre(url, '/?feil=ikke-klar');
  const state = tilfeldig(), verifier = tilfeldig();
  await env.OAUTH_KV.put(`kd-inn:${state}`, JSON.stringify({ verifier }), { expirationTtl: 600 });
  const location = await innloggingsUrl({ state, verifier, callback: `${url.origin}/api/tilbake` });
  // Kaken binder innloggingen til denne nettleseren, så ingen kan logge deg inn på en annen konto
  return new Response(null, { status: 302, headers: { Location: location, 'Cache-Control': 'no-store', 'Set-Cookie': kake(url, 'kd_inn', state, 600) } });
}

async function tilbake(req, url) {
  const state = url.searchParams.get('state') || '';
  const ryddInn = { 'Set-Cookie': kake(url, 'kd_inn', '', 0) };
  if (!state || state !== lesKake(req, url, 'kd_inn')) return videre(url, '/?feil=utlopt', ryddInn);
  const lagret = await env.OAUTH_KV.get(`kd-inn:${state}`);
  await env.OAUTH_KV.delete(`kd-inn:${state}`);
  if (!lagret) return videre(url, '/?feil=utlopt', ryddInn);
  if (url.searchParams.get('error') || !url.searchParams.get('code')) return videre(url, '/?feil=avbrutt', ryddInn);
  const { verifier } = JSON.parse(lagret);
  const t = await byttKode({ code: url.searchParams.get('code'), verifier, callback: `${url.origin}/api/tilbake` });
  if (!t.ok || !t.access_token) {
    console.error('dashboard shopify token', t.status, t.error);
    return videre(url, '/?feil=shopify', ryddInn);
  }
  let ab;
  try {
    ab = await abonnement(t.access_token);
  } catch (e) {
    console.error('dashboard abonnement', e?.message || e);
    return videre(url, '/?feil=shopify', ryddInn);
  }
  if (!ab.aktiv) return videre(url, '/?feil=abonnement', ryddInn);
  const id = tilfeldig();
  // id-tokenet trengs for å logge ut hos Shopify (/api/ut)
  await lagreOkt(id, { kunde: ab.kunde, epost: epostFra(t.id_token), shopify: t.refresh_token, idToken: t.id_token || null,
    tilgang: t.access_token, tilgangTil: Date.now() + ((t.expires_in || 3600) - 120) * 1000, sjekket: Date.now() });
  await registrer(req, ab.kunde, id);
  const h = new Headers({ Location: new URL('/', url.origin).href, 'Cache-Control': 'no-store' });
  h.append('Set-Cookie', kake(url, 'kd', id, OKT_DAGER * 86400));
  h.append('Set-Cookie', kake(url, 'kd_inn', '', 0));
  return new Response(null, { status: 302, headers: h });
}

// ---------- Kontoen ----------
// Tilgangstoken hos Shopify for kontosiden: det i økten hvis det fortsatt gjelder, ellers et nytt (og et nytt
// fornyelsestoken, som lagres i økten).
async function shopifyTilgang(req, okt) {
  if (!okt.shopify) return null;
  if (okt.tilgang && okt.tilgangTil > Date.now()) return okt.tilgang;
  const t = await fornyToken(okt.shopify).catch(() => null);
  if (!t?.ok || !t.access_token) return null;
  Object.assign(okt, { shopify: t.refresh_token || okt.shopify, idToken: t.id_token || okt.idToken, tilgang: t.access_token, tilgangTil: Date.now() + ((t.expires_in || 3600) - 120) * 1000 });
  await lagreOkt(lesKake(req, new URL(req.url), 'kd'), okt);
  return t.access_token;
}
// Testinnloggingen lokalt (TESTINNLOGGING=1) får et eksempelabonnement, så kontosiden og oppsigelsen kan prøves uten Shopify
function testAbonnement(okt) {
  const om = new Date(); om.setUTCMonth(om.getUTCMonth() + 1);
  const aktiv = okt.testStatus !== 'CANCELLED';
  return [{ id: 'gid://shopify/SubscriptionContract/0', status: aktiv ? 'ACTIVE' : 'CANCELLED', plan: 'maaned', pris: 159, valuta: 'NOK',
    neste_trekk: aktiv ? om.toISOString() : null, betalt_til: om.toISOString() }];
}
async function konto(req, okt) {
  const denne = await oktHash(lesKake(req, new URL(req.url), 'kd'));
  // Denne innloggingen skal alltid stå i listen, også om den er fra før grensen kom
  await merkBrukt(okt.kunde, denne, enhetAv(req.headers.get('User-Agent') || '')).catch(() => {});
  const [bruk, abonnementer, enheter, koblinger] = await Promise.all([
    brukIDag(String(okt.kunde)),
    !okt.shopify ? (env.TESTINNLOGGING === '1' ? testAbonnement(okt) : [])
      : shopifyTilgang(req, okt).then(tok => (tok ? kontrakter(tok) : null)).catch(e => { console.error('dashboard konto', e?.message || e); return null; }),
    listOkter(okt.kunde).catch(e => { console.error('enheter', e?.message || e); return []; }),
    listKoblinger(okt.kunde).catch(e => { console.error('koblinger', e?.message || e); return []; }),
  ]);
  return json({ epost: okt.epost || null, abonnementer, bruk, claude: env.MCP_RESOURCE || null,
    kundekonto: env.SHOPIFY_BUTIKK ? `https://${env.SHOPIFY_BUTIKK}/account` : null, maks_enheter: MAKS_ENHETER,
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
    await slettEnhet(okt.kunde, id);
    return json({ innlogget: false }, 200, { 'Set-Cookie': kake(url, 'kd', '', 0) });
  }
  await slettEgen(okt.kunde, id);
  return konto(req, okt);
}
async function kontoAndreUt(req, okt) {
  const denne = await oktHash(lesKake(req, new URL(req.url), 'kd'));
  await Promise.all((await listOkter(okt.kunde)).filter(r => r.id !== denne).map(r => slettEnhet(okt.kunde, r.id)));
  return konto(req, okt);
}
async function kontoKobling(req, okt) {
  const id = await lesId(req);
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(id)) return json({ feil: 'Ugyldig kobling.' }, 400);
  await fjernKobling(okt.kunde, id);
  return konto(req, okt);
}
async function kontoSiOpp(req, okt) {
  if (!(req.headers.get('Content-Type') || '').startsWith('application/json')) return json({ feil: 'Bare JSON' }, 415);
  const id = String((await req.json().catch(() => null))?.id || '');
  if (!/^gid:\/\/shopify\/SubscriptionContract\/\d+$/.test(id)) return json({ feil: 'Ugyldig abonnement.' }, 400);
  if (!okt.shopify && env.TESTINNLOGGING === '1') {
    okt.testStatus = 'CANCELLED';
    await lagreOkt(lesKake(req, new URL(req.url), 'kd'), okt);
    return konto(req, okt);
  }
  const tok = await shopifyTilgang(req, okt);
  if (!tok) return json({ feil: 'Fikk ikke kontakt med betalingsløsningen. Prøv igjen, eller si opp under kvitteringer og betalinger.' }, 502);
  const r = await siOpp(tok, id);
  if (r.feil) return json({ feil: r.feil }, 400);
  return konto(req, okt);
}

// Verktøyene dashboardet bruker. De andre (som topplister) er bare i Claude. Årsregnskapet slippes bare til uten år:
// dashboardet viser listen over år og lenker til PDF-ene, mens sidene som bilder bruker mye regnetid i Workeren.
const DASHBOARD_VERKTOY = new Set(['aarsregnskap_pdf', 'anbud', 'bransjetall_ssb', 'eiere', 'eierkart', 'eierskap', 'endringer', 'forskningsmidler', 'godkjenninger', 'holdingselskaper', 'konsern', 'kundekontroll', 'lei',
  'nyetableringer_og_avviklinger', 'offentlig_eierskap', 'offentlig_stotte', 'overvaking', 'regnskap', 'regnskapsforer_kunder', 'rolleendringer',
  'roller', 'sanksjonssjekk', 'segmentering', 'selskap', 'smilefjes', 'sok_person', 'sok_selskap', 'storste_regnskapsforere', 'verv']);
const FOR_MANGE = () => json({ feil: 'For mange forespørsler på kort tid. Vent et minutt og prøv igjen.' }, 429);

// Rutene som krever innlogging
async function innlogget(req, sti, okt) {
  if (sti === '/api/meg' && req.method === 'GET') return json({ innlogget: true, epost: okt.epost || null });
  // Segmentene og kontoen har samme grense per kunde som verktøyene (de skriver til D1 og spør Shopify)
  if ((sti === '/api/segmenter' || sti.startsWith('/api/konto')) && !(await innenfor(env.KUNDE_GRENSE, String(okt.kunde)))) return FOR_MANGE();
  if (sti === '/api/konto' && req.method === 'GET') return await konto(req, okt);
  if (sti === '/api/konto/si-opp' && req.method === 'POST') return await kontoSiOpp(req, okt);
  if (sti === '/api/konto/enhet' && req.method === 'POST') return await kontoEnhet(req, okt);
  if (sti === '/api/konto/andre-ut' && req.method === 'POST') return await kontoAndreUt(req, okt);
  if (sti === '/api/konto/kobling' && req.method === 'POST') return await kontoKobling(req, okt);
  if (sti === '/api/segmenter') return await segmenter(req, String(okt.kunde));
  const m = sti.match(/^\/api\/f\/([a-z_]{2,40})$/);
  if (m && req.method === 'POST') {
    if (!(req.headers.get('Content-Type') || '').startsWith('application/json')) return json({ feil: 'Bare JSON' }, 415);
    const args = await req.json().catch(() => null);
    if (args === null || typeof args !== 'object' || Array.isArray(args)) return json({ feil: 'Argumentene må være et JSON-objekt' }, 400);
    if (!DASHBOARD_VERKTOY.has(m[1])) return json({ feil: `Funksjonen «${m[1]}» finnes ikke i dashboardet.` }, 404);
    if (m[1] === 'aarsregnskap_pdf' && args.aar != null) return json({ feil: 'Årsregnskapet åpnes som PDF i dashboardet.' }, 400);
    const r = await dashboardFunksjon(m[1], args, String(okt.kunde));
    return r.feil ? json({ feil: r.feil }, r.status || 400) : json(r.data);
  }
  return json({ feil: 'Ikke funnet' }, 404);
}

export async function dashboard(req) {
  const url = new URL(req.url);
  const sti = url.pathname;
  try {
    // Grense per IP-adresse før noe annet, også før økten leses fra KV
    if (!(await innenfor(env.DASH_GRENSE, `kd ${ipNokkel(req)}`))) return FOR_MANGE();
    if (sti === '/api/inn' && req.method === 'GET') return await inn(req, url);
    if (sti === '/api/tilbake' && req.method === 'GET') return await tilbake(req, url);
    if (sti === '/api/kjop' && req.method === 'GET') return await kjop(req, url);
    // Alt annet er kall fra dashboardet selv. Kall som endrer noe, må ha dashboardet som avsender (Origin), så andre
    // sider ikke kan sende dem på vegne av en innlogget bruker. Nettlesere sender alltid Origin på slike kall.
    if (req.method !== 'GET' && req.headers.get('Origin') !== url.origin) return json({ feil: 'Ikke tillatt' }, 403);
    if (sti === '/api/ut' && req.method === 'POST') {
      const id = lesKake(req, url, 'kd');
      const okt = await lesOkt(id);
      await slettOkt(id);
      if (okt) await slettEnhet(okt.kunde, await oktHash(id)).catch(() => {});
      // Logg ut hos Shopify også, så neste innlogging i samme nettleser ber om e-post og kode igjen
      const videre = url.protocol === 'https:' ? utloggingsUrl(okt?.idToken, `${url.origin}/`) : null;
      return json({ innlogget: false, videre }, 200, { 'Set-Cookie': kake(url, 'kd', '', 0) });
    }
    const { okt, svar, forny } = await hentOkt(req, url);
    if (svar) return svar;
    const res = await innlogget(req, sti, okt);
    if (forny) res.headers.append('Set-Cookie', forny);
    return res;
  } catch (e) {
    console.error('dashboard', sti, e?.stack || e);
    return json({ feil: 'Noe gikk galt i Kløver. Prøv igjen om litt.' }, 500);
  }
}
