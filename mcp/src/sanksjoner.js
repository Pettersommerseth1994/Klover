// Sanksjonssjekk mot EUs, FNs, Storbritannias og USAs (OFAC) sanksjonslister.
// Listene bygges med scripts/bygg_sanksjoner.py og ligger i D1 (binding MCP_DB). Normaliseringen her må være
// lik normer() og STOPP i skriptet.
import { rensk } from './felles.js';

const FOLD = { æ: 'ae', ø: 'o', å: 'a', ß: 'ss', œ: 'oe', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i' };
const STOPP = new Set(('as asa ab oy ltd llc llp lp plc inc co corp company limited gmbh ag sa sarl srl spa bv nv ooo oao zao pao jsc pjsc cjsc ojsc fze fzco the of and for og ' +
  'joint stock liability public open closed obshchestvo ogranichennoy ogranichennoi otvetstvennostyu otvetstvennostiu aktsionernoe publichnoe zakrytoe otkrytoe kompaniya').split(' '));
export const normer = s => String(s || '').toLowerCase().replace(/[æøåßœłđðþı]/g, c => FOLD[c]).normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const ordI = s => [...new Set(normer(s).split(' ').filter(t => t.length >= 2 && !STOPP.has(t)))];

const FORBEHOLD = 'Et navnetreff er ikke en bekreftet identitet. Sammenlign fødselsdato, nasjonalitet og andre opplysninger med den offisielle listen før du konkluderer. Norge følger i hovedsak EUs sanksjoner, men de norske forskriftene på Lovdata gjelder og kan avvike i tid og innhold.';

let META = null;
async function listeMeta(env) {
  if (!META) {
    const r = await env.MCP_DB.prepare("SELECT v FROM sanksjon_meta WHERE k = 'meta'").first().catch(() => null);
    META = r ? JSON.parse(r.v) : {};
  }
  return META;
}

// Hvor godt et søkt navn passer et navn på listen
function styrke(q, n) {
  const inter = q.filter(t => n.includes(t)).length;
  if (!inter) return null;
  if (inter === q.length && inter === n.length) return 'Sterkt navnetreff';
  // Ett ekstra mellomnavn på den ene siden er greit
  if (inter >= 2 && ((inter === n.length && q.length - inter <= 1) || (inter === q.length && n.length - inter <= 1))) return 'Sterkt navnetreff';
  if (inter >= 2 && inter / Math.max(q.length, n.length) >= 0.6) return 'Mulig navnetreff';
  return null;
}

// navn: [{ navn, fodselsaar?, type?: 'Person' | 'Selskap' | ..., rolle? }]
export async function sjekk(env, navn) {
  if (!env.MCP_DB) return { merknad: 'Sanksjonslistene er ikke tilgjengelige akkurat nå.' };
  const meta = await listeMeta(env);
  const sok = navn.map(x => ({ ...x, ord: ordI(x.navn).slice(0, 8) })).filter(x => x.ord.length);
  const alleOrd = [...new Set(sok.flatMap(x => x.ord))];
  const stmt = env.MCP_DB.prepare('SELECT id FROM sanksjon_tok WHERE tok = ? LIMIT 3000');
  const svar = alleOrd.length ? await env.MCP_DB.batch(alleOrd.map(t => stmt.bind(t))) : [];
  const ider = new Map(alleOrd.map((t, i) => [t, svar[i].results.map(r => r.id)]));

  // Kandidater: oppføringer som deler minst to ord med navnet (ett ord for navn med bare ett ord)
  const kand = new Map();
  for (const x of sok) {
    const teller = new Map();
    for (const t of x.ord) for (const id of ider.get(t) || []) teller.set(id, (teller.get(id) || 0) + 1);
    const trengs = x.ord.length >= 2 ? 2 : 1;
    x.kandidater = [...teller].filter(([, n]) => n >= trengs).sort((a, b) => b[1] - a[1]).slice(0, 40).map(([id]) => id);
    for (const id of x.kandidater) kand.set(id, null);
  }
  const idListe = [...kand.keys()];
  for (let i = 0; i < idListe.length; i += 90) {
    const del = idListe.slice(i, i + 90);
    const { results } = await env.MCP_DB.prepare(`SELECT * FROM sanksjon WHERE id IN (${del.map(() => '?').join(',')})`).bind(...del).all();
    for (const r of results) kand.set(r.id, r);
  }

  const treff = [];
  let utelatt = 0;
  for (const x of sok) {
    const sett = new Set();
    for (const id of x.kandidater) {
      const r = kand.get(id);
      if (!r) continue;
      const erPerson = r.type === 'Person';
      if (x.type === 'Person' && !erPerson) continue;
      if (x.type && x.type !== 'Person' && erPerson) continue;
      let best = null, bestNavn = null;
      for (const n of [r.navn, ...(r.alias ? JSON.parse(r.alias) : [])]) {
        const s = styrke(x.ord, ordI(n));
        if (s && (!best || (s === 'Sterkt navnetreff' && best !== s))) { best = s; bestNavn = n; }
        if (best === 'Sterkt navnetreff') break;
      }
      if (!best) continue;
      const fodt = r.fodt ? JSON.parse(r.fodt) : [];
      let aarStemmer = null;
      if (x.fodselsaar && fodt.length) {
        aarStemmer = fodt.some(y => Math.abs(y - +x.fodselsaar) <= 1);
        if (!aarStemmer) { utelatt++; continue; }
      }
      const k = `${r.liste}|${normer(r.navn)}`;
      if (sett.has(k)) continue;
      sett.add(k);
      treff.push({
        sjekket_navn: x.navn, rolle: x.rolle, styrke: best, liste: r.liste,
        navn_paa_listen: r.navn, treffet_navn: bestNavn !== r.navn ? bestNavn : null, type: r.type,
        fodt: fodt.length ? fodt.join(', ') : null,
        fodselsaar_stemmer: aarStemmer === true ? 'Ja' : x.fodselsaar && !fodt.length ? 'Listen har ikke fødselsår' : null,
        land: r.land, program: r.program, oppfort: r.oppfort, referanse: r.ref,
      });
    }
  }
  treff.sort((a, b) => (a.styrke === b.styrke ? 0 : a.styrke === 'Sterkt navnetreff' ? -1 : 1));
  return rensk({
    resultat: treff.length ? `${treff.length} navnetreff som må kontrolleres` : 'Ingen treff på sanksjonslistene',
    antall_navn_sjekket: sok.length,
    treff: treff.slice(0, 30),
    utelatt_fordi_fodselsaaret_ikke_stemmer: utelatt || null,
    lister: { hentet: meta.hentet, antall_oppforinger: meta.antall },
    forbehold: FORBEHOLD,
    kilde: 'EUs konsoliderte liste over finansielle sanksjoner (© Den europeiske union, CC BY 4.0), som også har FNs sanksjoner, UK Sanctions List (FCDO, Open Government Licence v3.0) og OFAC (US Treasury)',
  });
}
