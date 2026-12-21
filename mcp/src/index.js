// klover-mcp: Kløvers MCP-server for Claude.
//   /mcp               MCP-endepunktet. Krever innlogging (token fra /oauth/token).
//   /authorize         Samtykket, og videre til innloggingssiden i dashboardet (innlogging.js).
//   /klover/tilbake    Innloggingssiden sender kunden hit med en engangskode (innlogging.js).
//   /stripe/webhook    Varsler fra betalingsløsningen om abonnementene (betaling.js).
//   /venteliste        Ventelisten på prissiden på kloverdata.no (venteliste.js).
//   /oauth/*           Tokener og registrering av klienter, håndteres av OAuth-pakken.
// Cron (scheduled): e-posten med endringer til Pro-kundene, hver dag eller hver uke (epostvarsel.js).
// Klassen Dashboard er API-et til Kløver Dashboard (dashboard.js). Den nås bare gjennom service-bindingen fra
// Pages-prosjektet klover-dashboard, ikke fra nettet.
// Verktøyene ligger i verktoy.js. Lokalt: «npm run dev» i mcp/, se wrangler.dev.toml. Drift: wrangler.toml.
import { OAuthProvider, OAuthError } from '@cloudflare/workers-oauth-provider';
import { createMcpHandler } from 'agents/mcp/server';
import { env, WorkerEntrypoint } from 'cloudflare:workers';
import { lagServer } from './verktoy.js';
import { innlogging } from './innlogging.js';
import { dashboard } from './dashboard.js';
import { abonnementer, stripeVarsel } from './betaling.js';
import { brukerGyldig } from './clerk.js';
import { kontoFor, tilgangI } from './brukere.js';
import { sendEpostvarsel } from './epostvarsel.js';
import { venteliste } from './venteliste.js';
import { ipNokkel, innenfor } from '../../proxy/grenser.js';

// Én ny MCP-server per forespørsel (ingen tilstand mellom kallene)
const mcp = createMcpHandler(lagServer);

// Ved hver fornyelse (omtrent hver time) sjekkes abonnementet på nytt (betaling.js, oppdatert av varslene fra Stripe),
// og at kontoen ikke er slettet eller sperret i innloggingen. Er abonnementet over, stoppes innloggingen, og Claude ber
// kunden logge inn igjen. Koblinger fra før byttet av betalingsløsning (props.shopify) må kobles til på nytt.
// props.kunde er kontoen, props.bruker den som koblet til (brukere.js). Er brukeren ikke lenger med i kontoen, eller har
// kontoen ikke lenger Pro, stoppes koblingen.
const UTE = () => new OAuthError('temporarily_unavailable', { description: 'Innloggingen svarte ikke. Prøv igjen om litt.', statusCode: 503 });
async function sjekkAbonnement({ grantType, props }) {
  if (grantType !== 'refresh_token' || !props?.kunde || props.kunde === 'test') return;
  if (props.shopify) throw new OAuthError('invalid_grant', { description: 'Innloggingen er byttet. Koble til Kløver på nytt.' });
  const person = String(props.bruker || props.kunde), medlem = person !== String(props.kunde);
  const [abo, gyldig, konto] = await Promise.all([abonnementer(props.kunde).catch(() => null), brukerGyldig(person),
    medlem ? kontoFor(person).catch(() => null) : props.kunde]);
  if (abo === null || konto === null) throw UTE();
  if (gyldig === false) throw new OAuthError('invalid_grant', { description: 'Kontoen finnes ikke lenger. Koble til Kløver på nytt.' });
  if (String(konto) !== String(props.kunde)) throw new OAuthError('invalid_grant', { description: 'Du er ikke lenger med i Kløver-kontoen. Koble til Kløver på nytt.' });
  if (!tilgangI(abo, props.kunde, person)) throw new OAuthError('invalid_grant', { description: medlem ? 'Kløver-kontoen du er med i, har ikke lenger Pro.' : 'Abonnementet på Kløver er ikke aktivt.' });
  return { newProps: { ...props, sjekket: Date.now() } };
}

const oauth = new OAuthProvider({
  apiRoute: '/mcp',
  // OAuth-pakken trenger et objekt med fetch, ikke funksjonen direkte
  apiHandler: { fetch: (req, env, ctx) => mcp(req, env, ctx) },
  defaultHandler: { fetch: innlogging },
  authorizeEndpoint: '/authorize',
  tokenEndpoint: '/oauth/token',
  clientRegistrationEndpoint: '/oauth/register',
  // Claude kan oppgi seg både med registrering (DCR) og med en metadata-URL (CIMD)
  clientIdMetadataDocumentEnabled: true,
  resourceMetadata: { resource: env.MCP_RESOURCE },
  // Tilgangen fornyes hver time (og abonnementet sjekkes da). Innloggingen varer så lenge den brukes minst hver 30. dag.
  accessTokenTTL: 3600,
  refreshTokenTTL: 30 * 86400,
  refreshTokenIdleTTL: 30 * 86400,
  tokenExchangeCallback: sjekkAbonnement,
});

// Registrering av klienter og innloggingssidene skriver til KV for hvert kall, så de har en grense per IP-adresse
// (INNLOGGING_GRENSE, 30 i minuttet per side). /mcp og /oauth/token har ingen slik grense: de kalles fra Anthropics
// servere for alle kundene samlet, og kundegrensene ligger i verktøyene (verktoy.js).
const BEGRENSET = new Set(['/oauth/register', '/authorize', '/klover/tilbake']);

export default {
  async fetch(req, env, ctx) {
    const sti = new URL(req.url).pathname;
    // Varslene fra Stripe har sin egen sjekk (signaturen) og skal aldri stoppes av grensene
    if (sti === '/stripe/webhook') return stripeVarsel(req);
    if (sti === '/venteliste') return venteliste(req, ctx);
    if (BEGRENSET.has(sti) && !(await innenfor(env.INNLOGGING_GRENSE, `${sti} ${ipNokkel(req)}`)))
      return new Response(JSON.stringify({ error: 'rate_limited', error_description: 'For mange forsøk. Vent et minutt og prøv igjen.' }),
        { status: 429, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Retry-After': '60' } });
    return oauth.fetch(req, env, ctx);
  },
  // Cron i wrangler.toml: e-posten med endringene i selskapene Pro-kundene følger (epostvarsel.js)
  // Dagen er tidspunktet kjøringen var planlagt til, i norsk tid. Lokalt kan en annen dag prøves med
  // /cdn-cgi/handler/scheduled?cron=…&time=<millisekunder>.
  async scheduled(controller) {
    await sendEpostvarsel(new Date(controller.scheduledTime).toLocaleDateString('sv-SE', { timeZone: 'Europe/Oslo' }));
  },
};

// Kløver Dashboard: Pages-prosjektet sender /api/ hit gjennom service-bindingen (entrypoint «Dashboard»)
export class Dashboard extends WorkerEntrypoint {
  fetch(req) {
    return dashboard(req);
  }
}
