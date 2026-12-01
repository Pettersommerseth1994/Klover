// klover-mcp: Kløvers MCP-server for Claude.
//   /mcp               MCP-endepunktet. Krever innlogging (token fra /oauth/token).
//   /authorize         Innloggingen og samtykket (innlogging.js).
//   /shopify/callback  Shopify sender kunden hit etter innloggingen (innlogging.js).
//   /oauth/*           Tokener og registrering av klienter, håndteres av OAuth-pakken.
// Klassen Dashboard er API-et til Kløver Dashboard (dashboard.js). Den nås bare gjennom service-bindingen fra
// Pages-prosjektet klover-dashboard, ikke fra nettet.
// Verktøyene ligger i verktoy.js. Lokalt: «npm run dev» i mcp/, se wrangler.dev.toml. Drift: wrangler.toml.
import { OAuthProvider, OAuthError } from '@cloudflare/workers-oauth-provider';
import { createMcpHandler } from 'agents/mcp/server';
import { env, WorkerEntrypoint } from 'cloudflare:workers';
import { lagServer } from './verktoy.js';
import { innlogging } from './innlogging.js';
import { dashboard } from './dashboard.js';
import { fornyToken, abonnement } from './shopify.js';
import { ipNokkel, innenfor } from '../../proxy/grenser.js';

// Én ny MCP-server per forespørsel (ingen tilstand mellom kallene)
const mcp = createMcpHandler(lagServer);

// Ved hver fornyelse (omtrent hver time) sjekkes abonnementet hos Shopify på nytt. Er det sagt opp og perioden
// er over, stoppes innloggingen, og Claude ber kunden logge inn igjen.
async function sjekkAbonnement({ grantType, props }) {
  if (grantType !== 'refresh_token' || !props?.shopify) return;
  const t = await fornyToken(props.shopify).catch(() => null);
  if (!t) throw new OAuthError('temporarily_unavailable', { description: 'Shopify svarte ikke. Prøv igjen om litt.', statusCode: 503 });
  if (!t.ok || !t.access_token) {
    if (t.status >= 500) throw new OAuthError('temporarily_unavailable', { description: 'Shopify svarte ikke. Prøv igjen om litt.', statusCode: 503 });
    throw new OAuthError('invalid_grant', { description: 'Innloggingen hos Shopify er utløpt. Koble til Kløver på nytt.' });
  }
  const ab = await abonnement(t.access_token).catch(() => null);
  if (!ab) throw new OAuthError('temporarily_unavailable', { description: 'Shopify svarte ikke. Prøv igjen om litt.', statusCode: 503 });
  if (!ab.aktiv) throw new OAuthError('invalid_grant', { description: 'Abonnementet på Kløver for Claude er ikke aktivt.' });
  return { newProps: { ...props, shopify: t.refresh_token || props.shopify, sjekket: Date.now() } };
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
const BEGRENSET = new Set(['/oauth/register', '/authorize', '/shopify/callback']);

export default {
  async fetch(req, env, ctx) {
    const sti = new URL(req.url).pathname;
    if (BEGRENSET.has(sti) && !(await innenfor(env.INNLOGGING_GRENSE, `${sti} ${ipNokkel(req)}`)))
      return new Response(JSON.stringify({ error: 'rate_limited', error_description: 'For mange forsøk. Vent et minutt og prøv igjen.' }),
        { status: 429, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Retry-After': '60' } });
    return oauth.fetch(req, env, ctx);
  },
};

// Kløver Dashboard: Pages-prosjektet sender /api/ hit gjennom service-bindingen (entrypoint «Dashboard»)
export class Dashboard extends WorkerEntrypoint {
  fetch(req) {
    return dashboard(req);
  }
}
