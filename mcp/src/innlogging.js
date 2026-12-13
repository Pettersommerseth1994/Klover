// Innloggingen og samtykket når en kunde kobler Claude til Kløver.
// I drift: kunden godtar koblingen her, logger inn på innloggingssiden i dashboardet (dashboard.kloverdata.no/logg-inn,
// med Clerk bak, se clerk.js), og kommer tilbake til /klover/tilbake med en engangskode. Vi sjekker at abonnementet er
// aktivt (betaling.js) og fullfører koblingen.
// Lokalt (TESTINNLOGGING=1 i wrangler.dev.toml): en testinnlogging uten innlogging og betaling.
import { AuthorizationError, CimdFetchError } from '@cloudflare/workers-oauth-provider';
import { env as miljo } from 'cloudflare:workers';
import { clerkKlar } from './clerk.js';
import { abonnementer } from './betaling.js';
import { tilgangI } from './brukere.js';
import { ikon } from './ikon.js';
import { brukerId, begrensKoblinger } from './enheter.js';

// Innloggingssiden i dashboardet. Den lager engangskoden (dashboard.js, POST /api/inn) og sender kunden tilbake hit.
export const innloggingsside = () => `${miljo.DASHBOARD_URL || 'https://dashboard.kloverdata.no'}/logg-inn`;
// Engangskoden fra innloggingssiden: i KV i to minutter, knyttet til state fra OAuth-pakken
export const KODE_SEKUNDER = 120;

// Alt som kommer fra klienten (navn, adresser) velges av den som registrerer klienten, og må escapes
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

// Bekreftelsen for Google Search Console (GOOGLE_BEKREFTELSE i wrangler.toml, flere skilles med komma). Står bare på
// forsiden. Da kan Google lese adressen og hente favikonet, som Claude viser ved koblingen (Claude henter det fra Google).
const googleBekreftelse = env => String(env.GOOGLE_BEKREFTELSE || '').split(',').map(k => k.trim())
  .filter(k => /^[\w-]{20,100}$/.test(k)).map(k => `<meta name="google-site-verification" content="${k}">`).join('');

// Kløver-logoen, samme som på kløver.com
const LOGO = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M8.5 2a6.5 6.5 0 0 1 6.5 6.5V15H8.5a6.5 6.5 0 1 1 0-13z"/><path d="M23.5 2a6.5 6.5 0 1 1 0 13H17V8.5A6.5 6.5 0 0 1 23.5 2z"/><path d="M17 17h6.5a6.5 6.5 0 1 1-6.5 6.5z"/><path d="M8.5 17H15v6.5A6.5 6.5 0 1 1 8.5 17z"/></svg>';

const STIL = `
:root{--ac:#EBECA0;--ink:#111;--mut:#6b6f76;--ln:#e3e3e3;--bg:#FEFDFA;--bg2:#F7F6F1;--warn:#8a5a00}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:'Inter Tight',system-ui,-apple-system,sans-serif;font-size:16px;line-height:1.5;color:var(--ink);background:var(--bg);min-height:100vh;display:grid;place-items:center;padding:24px 16px;-webkit-font-smoothing:antialiased}
main{width:100%;max-width:460px;background:#fff;border:1px solid var(--ln);border-radius:16px;padding:32px 28px;box-shadow:0 8px 30px rgba(10,20,30,.08)}
.logo{font-weight:700;letter-spacing:-.03em;font-size:21px;margin-bottom:24px;display:flex;align-items:center;gap:8px;color:var(--ink)}
.logo svg{width:22px;height:22px;fill:currentColor}
/* Logoen folder seg ut når siden lastes: bladene kommer fram fra midten, ett og ett med klokka */
.logo svg path{transform-box:view-box}
.logo svg path:nth-child(1){transform-origin:15px 15px}.logo svg path:nth-child(2){transform-origin:17px 15px}
.logo svg path:nth-child(3){transform-origin:17px 17px}.logo svg path:nth-child(4){transform-origin:15px 17px}
@media (prefers-reduced-motion:no-preference){
  .kl-ut .logo svg path{animation:kl-ut .62s cubic-bezier(.2,.9,.25,1.25) .1s both}
  .kl-ut .logo svg path:nth-child(2){animation-delay:.19s}.kl-ut .logo svg path:nth-child(3){animation-delay:.28s}.kl-ut .logo svg path:nth-child(4){animation-delay:.37s}
}
@keyframes kl-ut{from{transform:scale(0) rotate(-40deg);opacity:0}}
h1{font-size:24px;line-height:1.2;letter-spacing:-.02em;margin-bottom:12px}
p{color:var(--mut);margin-bottom:12px}
p b{color:var(--ink);font-weight:600}
p a{color:var(--ink);text-underline-offset:3px}
.merk{background:var(--bg2);border-radius:10px;padding:12px 14px;font-size:14px}
.varsel{background:#fff6e0;color:var(--warn);border-radius:10px;padding:12px 14px;font-size:14px}
form{display:flex;gap:10px;margin-top:20px}
button{flex:1;font:inherit;font-weight:600;padding:12px 16px;border-radius:999px;border:1px solid var(--ink);cursor:pointer;background:#fff;color:var(--ink)}
button.ja{background:var(--ink);color:#fff}
button:focus-visible{outline:2px solid var(--ac);outline-offset:2px}
`;

function side(tittel, innhold, status = 200, headers = new Headers(), hode = '') {
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  return new Response(`<!doctype html><html lang="nb" class="kl-ut"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(tittel)}</title><link rel="icon" type="image/svg+xml" href="/ikon.svg"><link rel="icon" type="image/png" sizes="192x192" href="/ikon.png"><link rel="apple-touch-icon" href="/apple-touch-icon.png">${hode}
<style>${STIL}</style></head><body><main><div class="logo">${LOGO}Kløver</div>${innhold}</main></body></html>`, { status, headers });
}

const feilside = (melding, status = 400) => side('Kunne ikke koble til', `<h1>Kunne ikke koble til</h1><p>${esc(melding)}</p><p>Start tilkoblingen på nytt fra Claude.</p>`, status);

function samtykke(d, handle, test) {
  const navn = esc(d.clientName || 'En app');
  const opphav = d.clientDomain
    ? `Utgitt av <b>${esc(d.clientDomain)}</b>.`
    : 'Navnet er oppgitt av appen selv og er ikke bekreftet.';
  return `<h1>Koble ${navn} til Kløver?</h1>
<p>${navn} får slå opp selskaper, regnskap, roller og eierskap i Kløver for deg.</p>
<p>${opphav} Tilgangen sendes til <b>${esc(d.redirectHost)}</b>.</p>
${d.redirectIsLoopback ? '<p class="varsel">Tilgangen sendes til et program på denne maskinen. Fortsett bare hvis du nettopp startet tilkoblingen selv.</p>' : ''}
${test ? '<p class="merk">Testinnlogging: virker bare på din egen maskin.</p>' : '<p class="merk">Du logger inn med e-posten du har abonnementet på, og får en kode på e-post.</p>'}
<form method="post"><input type="hidden" name="handle" value="${esc(handle)}">
<button type="submit" name="valg" value="avbryt">Avbryt</button>
<button type="submit" name="valg" value="godta" class="ja">${test ? 'Godta' : 'Logg inn'}</button></form>`;
}

async function authorize(req, env) {
  const oauth = env.OAUTH_PROVIDER, test = env.TESTINNLOGGING === '1';
  if (!test && !clerkKlar()) {
    return side('Ikke klar ennå', '<h1>Innloggingen er ikke klar ennå</h1><p>Kløver åpner snart.</p>', 503);
  }
  if (req.method === 'GET') {
    const request = await oauth.parseAuthRequest(req);
    const d = await oauth.describeConsent(request); // først: et mislykket oppslag lar ingenting ligge igjen i KV
    const consent = await oauth.beginConsent(request);
    return side('Koble til Kløver', samtykke(d, consent.handle, test), 200, consent.headers);
  }
  if (req.method === 'POST') {
    const form = await req.formData();
    const handle = String(form.get('handle') || '');
    if (form.get('valg') !== 'godta') {
      const denied = await oauth.denyConsent(req, handle);
      return new Response(null, { status: 302, headers: denied.headers });
    }
    const approved = await oauth.approveConsent(req, handle);
    if (!test) {
      // Videre til innloggingssiden. state binder innloggingen til denne nettleseren (en kake fra OAuth-pakken).
      const { state, headers } = await oauth.beginUpstream(approved.request, { headers: approved.headers });
      headers.set('Location', `${innloggingsside()}?mcp=${encodeURIComponent(state)}`);
      return new Response(null, { status: 302, headers });
    }
    const { redirectTo } = await oauth.completeAuthorization({
      request: approved.request, // fra lageret, ikke fra skjemaet
      userId: 'test',
      metadata: { klient: await klientnavn(oauth, approved.request.clientId) },
      scope: approved.request.scope,
      props: { kunde: 'test' },
    });
    await begrensKoblinger(oauth, 'test').catch(e => console.error('koblinger', e?.message || e));
    approved.headers.set('Location', redirectTo);
    return new Response(null, { status: 302, headers: approved.headers });
  }
  return new Response('Metoden er ikke støttet', { status: 405 });
}

// Innloggingssiden sender kunden hit med engangskoden: /klover/tilbake?state=…&kode=…
async function tilbake(req, env) {
  const oauth = env.OAUTH_PROVIDER;
  const url = new URL(req.url);
  const { request: original, headers } = await oauth.finishUpstream(req);
  const kode = url.searchParams.get('kode') || '';
  const lagret = /^[A-Za-z0-9_-]{30,80}$/.test(kode) ? await env.OAUTH_KV.get(`mcp-kode:${kode}`, 'json') : null;
  if (lagret) await env.OAUTH_KV.delete(`mcp-kode:${kode}`);
  if (!lagret || lagret.state !== url.searchParams.get('state')) return feilside('Innloggingen er utløpt eller allerede brukt. Prøv igjen.');
  // lagret.kunde er kontoen, lagret.bruker den som logget inn (brukere.js). De andre brukerne i en konto har tilgang med Pro.
  const person = String(lagret.bruker || lagret.kunde), medlem = person !== String(lagret.kunde);
  let aktiv;
  try {
    aktiv = tilgangI(await abonnementer(lagret.kunde), lagret.kunde, person);
  } catch (e) {
    console.error('abonnementssjekk', e?.message || e);
    return feilside('Vi fikk ikke sjekket abonnementet ditt. Prøv å koble til på nytt om litt.', 502);
  }
  if (!aktiv && medlem) {
    return side('Kontoen har ikke Pro', `<h1>Kontoen har ikke Pro</h1>
<p>Du er logget inn som <b>${esc(lagret.epost)}</b> og er med i en annen Kløver-konto. Flere brukere er med i Pro, og kontoen har ikke Pro nå.</p>
<p>Be den som eier kontoen, om å bytte til Pro i Kløver Dashboard, og koble til fra Claude på nytt etterpå.</p>`, 403);
  }
  if (!aktiv) {
    const kjop = `${env.DASHBOARD_URL || 'https://dashboard.kloverdata.no'}/api/kjop?valg=maaned`;
    return side('Ingen aktivt abonnement', `<h1>Fant ikke et aktivt abonnement</h1>
<p>Du er logget inn som <b>${esc(lagret.epost)}</b>, men har ikke et aktivt abonnement på Kløver.</p>
<p>Start abonnementet, og koble til fra Claude på nytt etterpå.</p>
<form method="get" action="${esc(kjop)}"><input type="hidden" name="valg" value="maaned"><button type="submit" class="ja">Velg abonnement</button></form>`, 403);
  }
  const { redirectTo } = await oauth.completeAuthorization({
    request: original,
    userId: brukerId(person),
    metadata: { klient: await klientnavn(oauth, original.clientId) },
    scope: original.scope,
    // Abonnementet sjekkes på nytt ved hver fornyelse (index.js). props er kryptert hos OAuth-pakken.
    props: { kunde: lagret.kunde, bruker: person, sjekket: Date.now() },
  });
  // Høyst tre Claude-kontoer per bruker: de eldste koblingene fjernes (enheter.js)
  await begrensKoblinger(oauth, person).catch(e => console.error('koblinger', e?.message || e));
  headers.set('Location', redirectTo);
  return new Response(null, { status: 302, headers });
}
// Navnet på appen som kobler til (for eksempel «Claude»), til listen over koblinger på kontosiden
const klientnavn = async (oauth, id) => (await oauth.lookupClient(id).catch(() => null))?.clientName || 'Claude';

export async function innlogging(req, env) {
  const url = new URL(req.url);
  const bilde = ikon(url.pathname);
  if (bilde) return bilde;
  if (url.pathname === '/authorize' || url.pathname === '/klover/tilbake') {
    try {
      return await (url.pathname === '/authorize' ? authorize(req, env) : tilbake(req, env));
    } catch (e) {
      // Feil der klienten og adressen er godkjent sendes tilbake til klienten, alt annet vises her
      if (e instanceof AuthorizationError && e.redirectTo) return Response.redirect(e.redirectTo, 302);
      if (e instanceof AuthorizationError) return feilside('Siden er utløpt, allerede brukt eller åpnet i en annen nettleser.');
      if (e instanceof CimdFetchError) return feilside('Appen som prøver å koble til, kunne ikke bekreftes.');
      throw e;
    }
  }
  // Nettkart og robots.txt med bare forsiden, så Google finner den og henter favikonet (se googleBekreftelse)
  const forside = new URL('/', env.MCP_RESOURCE).href;
  if (url.pathname === '/sitemap.xml') {
    return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${esc(forside)}</loc></url></urlset>\n`,
      { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=86400' } });
  }
  if (url.pathname === '/robots.txt') {
    return new Response(`User-agent: *\nAllow: /\n\nSitemap: ${new URL('/sitemap.xml', forside).href}\n`,
      { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=86400' } });
  }
  if (url.pathname === '/') {
    const mcp = esc(env.MCP_RESOURCE);
    return side('Kløver MCP for Claude', `<h1>Kløver MCP for Claude</h1><p>Spør Claude om norske selskaper, regnskap, roller og eierskap.</p>
<p class="merk">Legg til <b>${mcp}</b> som egen kobling i Claude.</p>
<p><a href="https://kloverdata.no/#/claude">Les mer om Kløver MCP for Claude på kloverdata.no</a></p>`, 200, undefined,
      `<meta name="description" content="Kløver MCP for Claude: spør Claude om norske selskaper, regnskap, roller og eierskap.">${googleBekreftelse(env)}`);
  }
  return new Response('Ikke funnet', { status: 404 });
}
