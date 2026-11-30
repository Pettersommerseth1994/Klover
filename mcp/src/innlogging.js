// Innloggingen og samtykket når en kunde kobler Claude til Kløver.
// Fase 1: bare en testinnlogging, og bare når TESTINNLOGGING=1 (wrangler.dev.toml). Fase 3 bytter den ut med
// innlogging via Shopify, der det sjekkes at kunden har et aktivt abonnement.
import { AuthorizationError, CimdFetchError } from '@cloudflare/workers-oauth-provider';

// Alt som kommer fra klienten (navn, adresser) velges av den som registrerer klienten, og må escapes
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

const STIL = `
:root{--ac:#EBECA0;--ink:#111;--mut:#6b6f76;--ln:#e3e3e3;--bg:#FEFDFA;--bg2:#F7F6F1;--warn:#8a5a00}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:'Inter Tight',system-ui,-apple-system,sans-serif;font-size:16px;line-height:1.5;color:var(--ink);background:var(--bg);min-height:100vh;display:grid;place-items:center;padding:24px 16px;-webkit-font-smoothing:antialiased}
main{width:100%;max-width:460px;background:#fff;border:1px solid var(--ln);border-radius:16px;padding:32px 28px;box-shadow:0 8px 30px rgba(10,20,30,.08)}
.logo{font-weight:700;letter-spacing:-.02em;font-size:20px;margin-bottom:24px;display:flex;align-items:center;gap:8px}
.logo i{width:12px;height:12px;border-radius:50%;background:var(--ac);border:1px solid #c8c95e}
h1{font-size:24px;line-height:1.2;letter-spacing:-.02em;margin-bottom:12px}
p{color:var(--mut);margin-bottom:12px}
p b{color:var(--ink);font-weight:600}
.merk{background:var(--bg2);border-radius:10px;padding:12px 14px;font-size:14px}
.varsel{background:#fff6e0;color:var(--warn);border-radius:10px;padding:12px 14px;font-size:14px}
form{display:flex;gap:10px;margin-top:20px}
button{flex:1;font:inherit;font-weight:600;padding:12px 16px;border-radius:999px;border:1px solid var(--ink);cursor:pointer;background:#fff;color:var(--ink)}
button.ja{background:var(--ink);color:#fff}
button:focus-visible{outline:2px solid var(--ac);outline-offset:2px}
`;

function side(tittel, innhold, status = 200, headers = new Headers()) {
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  return new Response(`<!doctype html><html lang="nb"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(tittel)}</title><style>${STIL}</style></head><body><main><div class="logo"><i></i>Kløver</div>${innhold}</main></body></html>`, { status, headers });
}

const feilside = (melding, status = 400) => side('Kunne ikke koble til', `<h1>Kunne ikke koble til</h1><p>${esc(melding)}</p><p>Start tilkoblingen på nytt fra Claude.</p>`, status);

function samtykke(d, handle) {
  const navn = esc(d.clientName || 'En app');
  const opphav = d.clientDomain
    ? `Utgitt av <b>${esc(d.clientDomain)}</b>.`
    : 'Navnet er oppgitt av appen selv og er ikke bekreftet.';
  return `<h1>Koble ${navn} til Kløver?</h1>
<p>${navn} får slå opp selskaper, regnskap, roller og eierskap i Kløver for deg.</p>
<p>${opphav} Tilgangen sendes til <b>${esc(d.redirectHost)}</b>.</p>
${d.redirectIsLoopback ? '<p class="varsel">Tilgangen sendes til et program på denne maskinen. Fortsett bare hvis du nettopp startet tilkoblingen selv.</p>' : ''}
<p class="merk">Testinnlogging: virker bare på din egen maskin. Den ekte innloggingen med Shopify kommer senere.</p>
<form method="post"><input type="hidden" name="handle" value="${esc(handle)}">
<button type="submit" name="valg" value="avbryt">Avbryt</button>
<button type="submit" name="valg" value="godta" class="ja">Godta</button></form>`;
}

async function authorize(req, env) {
  const oauth = env.OAUTH_PROVIDER;
  if (env.TESTINNLOGGING !== '1') {
    return side('Ikke klar ennå', '<h1>Innloggingen er ikke klar ennå</h1><p>Kløver for Claude åpner snart.</p>', 503);
  }
  if (req.method === 'GET') {
    const request = await oauth.parseAuthRequest(req);
    const d = await oauth.describeConsent(request); // først: et mislykket oppslag lar ingenting ligge igjen i KV
    const consent = await oauth.beginConsent(request);
    return side('Koble til Kløver', samtykke(d, consent.handle), 200, consent.headers);
  }
  if (req.method === 'POST') {
    const form = await req.formData();
    const handle = String(form.get('handle') || '');
    if (form.get('valg') !== 'godta') {
      const denied = await oauth.denyConsent(req, handle);
      return new Response(null, { status: 302, headers: denied.headers });
    }
    const approved = await oauth.approveConsent(req, handle);
    const { redirectTo } = await oauth.completeAuthorization({
      request: approved.request, // fra lageret, ikke fra skjemaet
      userId: 'test',
      metadata: {},
      scope: approved.request.scope,
      props: { kunde: 'test' },
    });
    approved.headers.set('Location', redirectTo);
    return new Response(null, { status: 302, headers: approved.headers });
  }
  return new Response('Metoden er ikke støttet', { status: 405 });
}

export async function innlogging(req, env) {
  const url = new URL(req.url);
  if (url.pathname === '/authorize') {
    try {
      return await authorize(req, env);
    } catch (e) {
      // Feil der klienten og adressen er godkjent sendes tilbake til klienten, alt annet vises her
      if (e instanceof AuthorizationError && e.redirectTo) return Response.redirect(e.redirectTo, 302);
      if (e instanceof AuthorizationError) return feilside('Siden er utløpt, allerede brukt eller åpnet i en annen nettleser.');
      if (e instanceof CimdFetchError) return feilside('Appen som prøver å koble til, kunne ikke bekreftes.');
      throw e;
    }
  }
  if (url.pathname === '/') {
    const mcp = esc(env.MCP_RESOURCE);
    return side('Kløver for Claude', `<h1>Kløver for Claude</h1><p>Spør Claude om norske selskaper, regnskap, roller og eierskap.</p>
<p class="merk">Legg til <b>${mcp}</b> som egen kobling i Claude.</p>`);
  }
  return new Response('Ikke funnet', { status: 404 });
}
