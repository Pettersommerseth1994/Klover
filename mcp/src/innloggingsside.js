// Innloggingssiden (dashboard.kloverdata.no/logg-inn). HTML-en lages her, med egne sikkerhetsregler (CSP) som slipper
// til Clerk, og skriptet dashboard/public/logg-inn.js gjør selve innloggingen. Clerk lastes bare på denne siden, ikke i
// resten av dashboardet. Siden brukes fra dashboardet, fra kjøpsknappene og når Claude kobles til Kløver (?mcp=…).
import { env } from 'cloudflare:workers';
import { fapi } from './clerk.js';

// Hovedversjonen av Clerks nettleserskript (clerk-js). Skriptet hentes fra Clerks adresse på vårt domene.
const CLERK_VERSJON = '6';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const LOGO = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M8.5 2a6.5 6.5 0 0 1 6.5 6.5V15H8.5a6.5 6.5 0 1 1 0-13z"/><path d="M23.5 2a6.5 6.5 0 1 1 0 13H17V8.5A6.5 6.5 0 0 1 23.5 2z"/><path d="M17 17h6.5a6.5 6.5 0 1 1-6.5 6.5z"/><path d="M8.5 17H15v6.5A6.5 6.5 0 1 1 8.5 17z"/></svg>';
const HAKE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>';
const NETTSIDE = 'https://kloverdata.no';

export function loggInnSide(url, { test = false } = {}) {
  const vert = fapi();
  const clerk = vert ? `https://${vert}` : '';
  // Clerk trenger sin egen adresse, Cloudflare Turnstile (robotsjekk) og Clerks vern mot misbruk (protect.clerk.com)
  const csp = [
    "default-src 'self'",
    `script-src 'self' ${clerk} https://challenges.cloudflare.com https://*.protect.clerk.com`,
    `connect-src 'self' ${clerk} https://*.protect.clerk.com:*`,
    "style-src 'self' https://fonts.googleapis.com",
    'font-src https://fonts.gstatic.com',
    "img-src 'self' data: https://img.clerk.com",
    "worker-src 'self' blob:",
    'frame-src https://challenges.cloudflare.com https://*.protect.clerk.com',
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; ').replace(/ {2,}/g, ' ');
  const html = `<!doctype html>
<html lang="nb" class="kl-ut">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Logg inn – Kløver</title>
<meta name="robots" content="noindex">
<link rel="icon" type="image/svg+xml" href="/ikon.svg">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400;500;600;700&amp;display=swap">
<link rel="stylesheet" href="/stil.css">
</head>
<body>
<div id="app" data-nokkel="${esc(vert ? env.CLERK_PUBLISHABLE_KEY : '')}" data-clerk="${esc(clerk)}" data-versjon="${CLERK_VERSJON}"${test ? ' data-test="1"' : ''}${env.INNLOGGING_GOOGLE === '1' ? ' data-google="1"' : ''}>
<div class="inn">
  <aside class="inn-side">
    <a class="logo" href="${NETTSIDE}/">${LOGO}Kløver</a>
    <h1>Alt om norsk næringsliv.<br><span>Rett fra registrene.</span></h1>
    <p>Ett abonnement gir deg både Kløver Dashboard i nettleseren og Kløver MCP for Claude.</p>
    <ul>
      <li>${HAKE}Regnskap, roller, eiere og konsern for alle selskaper</li>
      <li>${HAKE}Kundekontroll og sanksjonssjekk</li>
      <li>${HAKE}Samme tall i dashboardet og i Claude, med kilde på hvert tall</li>
    </ul>
  </aside>
  <main class="inn-hoved">
    <div class="inn-boks">
      <a class="logo inn-logo" href="${NETTSIDE}/">${LOGO}Kløver</a>
      <div id="boks" aria-live="polite"><p class="laster">Laster …</p></div>
      <div id="clerk-captcha"></div>
      <p class="mut liten">Ved å logge inn godtar du <a href="${NETTSIDE}/#/vilkar">vilkår for bruk</a> og <a href="${NETTSIDE}/#/personvern">personvernerklæringen</a>.</p>
    </div>
  </main>
</div>
</div>
<script src="/logg-inn.js" defer></script>
</body>
</html>`;
  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': csp,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      'X-Robots-Tag': 'noindex',
      'Strict-Transport-Security': 'max-age=31536000',
    },
  });
}
