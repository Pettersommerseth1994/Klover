// Alt under /api/ sendes til klover-mcp (klassen Dashboard, se mcp/src/dashboard.js) gjennom service-bindingen MCP.
// Innloggingen, øktene og dataene ligger der, så denne filen gjør ikke noe annet.
export const onRequest = ({ request, env }) => env.MCP.fetch(request);
