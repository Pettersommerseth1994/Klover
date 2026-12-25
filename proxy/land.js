// Landkoder på to bokstaver som norske landnavn. Brukes av klover-proxy (nettsiden) og klover-mcp (dashboardet og Claude).
let navn = null;
try { navn = new Intl.DisplayNames(['nb'], { type: 'region', style: 'short', fallback: 'none' }); } catch { /* landkoden brukes da */ }
// «IM» heter bare «Man» på norsk her, og «AN» (oppløst i 2010) blir ellers til Curaçao
const EGNE = { IM: 'Isle of Man', AN: 'De nederlandske Antillene' };
const erKode = k => /^[A-Z]{2}$/.test(k || '');
export const landNavn = k => (erKode(k) ? EGNE[k] || navn?.of(k) || k : k || null);
// Landet til en utenlandsk eier i Aksjonærregisteret. Noen er ført med Norge eller en kode som ikke finnes (YY): da
// er landet ukjent, og feltet står tomt.
export const eierLand = k => (k === 'NO' || (erKode(k) && landNavn(k) === k) ? '' : landNavn(k) || '');
