// Anbud-verktøyet i Claude og dashboardet. Pro søker i Doffin (doffin.js): alle norske kunngjøringer fra 2017, også de
// under EØS-terskelverdiene. Basis søker i TED (ted.js): kunngjøringene over terskelverdiene. Svarer ikke Doffin
// (for eksempel når grensen på 30 søk i minuttet er nådd), svarer TED i stedet, med en merknad om det.
import { Kildefeil } from './felles.js';
import { doffinAnbud, doffinKlar } from './doffin.js';
import { anbud as tedAnbud } from './ted.js';

export async function anbud(a, { pro = false } = {}) {
  if (pro && doffinKlar()) {
    try {
      return await doffinAnbud(a);
    } catch (e) {
      // Feil i søket (organisasjonsnummer, ingen søkeord, ukjent selskap) gjelder TED også
      if (!(e instanceof Kildefeil) || /organisasjonsnummer|Oppgi|Fant ikke/.test(e.message)) throw e;
      const r = await tedAnbud(a);
      return { ...r, merknad: `${e.message} Svaret er derfor fra TED. ${r.merknad}` };
    }
  }
  const r = await tedAnbud(a);
  return pro ? r : { ...r, merknad: `${r.merknad} Med Pro søker Kløver i Doffin, som har alle norske kunngjøringer fra 2017, også de mindre anskaffelsene.` };
}
