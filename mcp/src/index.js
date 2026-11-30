// klover-mcp: Kløvers MCP-server for Claude.
//   /mcp        MCP-endepunktet. Krever innlogging (token fra /oauth/token).
//   /authorize  Innloggingen og samtykket (innlogging.js).
//   /oauth/*    Tokener og registrering av klienter, håndteres av OAuth-pakken.
// Verktøyene ligger i verktoy.js. Lokalt: «npm run dev» i mcp/, se wrangler.dev.toml.
import { OAuthProvider } from '@cloudflare/workers-oauth-provider';
import { createMcpHandler } from 'agents/mcp/server';
import { env } from 'cloudflare:workers';
import { lagServer } from './verktoy.js';
import { innlogging } from './innlogging.js';

// Én ny MCP-server per forespørsel (ingen tilstand mellom kallene)
const mcp = createMcpHandler(lagServer);

export default new OAuthProvider({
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
});
