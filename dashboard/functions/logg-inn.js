// Innloggingssiden lages i klover-mcp (mcp/src/innloggingsside.js), med egne sikkerhetsregler for Clerk, og sendes
// videre herfra gjennom service-bindingen MCP. Skriptet til siden er en vanlig fil: public/logg-inn.js.
export const onRequest = ({ request, env }) => env.MCP.fetch(request);
