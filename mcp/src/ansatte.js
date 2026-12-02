// Antall ansatte måned for måned, fra endringsloggen til Enhetsregisteret. Tallet oppdateres én gang i måneden (fra
// Aa-registeret i NAV), og loggen har hver endring med ny verdi fra 13. september 2025. Eldre historikk finnes ikke i de
// åpne dataene. Måneder uten endring har samme tall som måneden før, og siste måned er tallet som står i registeret nå.
// Brukes av selskap (brreg.js), og dermed av Claude og Kløver Dashboard. Nettsiden regner det samme i nettleseren.
import { hentJson } from './felles.js';

const ER = 'https://data.brreg.no/enhetsregisteret/api';
const FRA = '2025-09-01';

export async function ansattePerMaaned(o) {
  const d = await hentJson(`${ER}/oppdateringer/enheter?dato=${FRA}T00:00:00.000Z&organisasjonsnummer=${o}&includeChanges=true&size=1000`, 21600, 'Enhetsregisteret');
  const per = new Map();
  const hendelser = [...(d?._embedded?.oppdaterteEnheter || [])].sort((a, b) => (a.dato < b.dato ? -1 : 1));
  for (const e of hendelser) for (const op of e.endringer || []) {
    if (op.path !== '/antallAnsatte') continue;
    const v = op.op === 'remove' ? 0 : op.value;
    if (Number.isFinite(v) && e.dato) per.set(e.dato.slice(0, 7), v);
  }
  const mnd = [...per.keys()].sort();
  if (!mnd.length) return null;
  const naa = new Date().toISOString().slice(0, 7), ut = [];
  let [y, m] = mnd[0].split('-').map(Number), v = null;
  for (;;) {
    const k = `${y}-${String(m).padStart(2, '0')}`;
    if (per.has(k)) v = per.get(k);
    ut.push({ maaned: k, ansatte: v });
    if (k >= naa || ut.length > 240) break;
    if (++m > 12) { m = 1; y++; }
  }
  return ut;
}
