// Vervene til personer fra D1-databasen «klover-mcp» (scripts/bygg_verv.py). Brukes av klover-proxy (personsiden på
// nettsiden) og klover-mcp, så reglene er de samme begge steder: personer som har bedt om å ikke vises, holdes utenfor.
import { skjulte } from './eierdata.js';

export const ROLLENAVN = {
  DAGL: 'Daglig leder', LEDE: 'Styreleder', NEST: 'Nestleder', MEDL: 'Styremedlem', VARA: 'Varamedlem', OBS: 'Observatør',
  INNH: 'Innehaver', KONT: 'Kontaktperson', DTPR: 'Deltaker med delt ansvar', DTSO: 'Deltaker med fullt ansvar',
  FFØR: 'Forretningsfører', REPR: 'Norsk representant for utenlandsk enhet', REVI: 'Revisor', REGN: 'Regnskapsfører',
  BEST: 'Bestyrende reder', KTRF: 'Kontaktperson i forretningsførerforetak', KOMP: 'Komplementar', BOBE: 'Bostyrer',
};
export const ORDEN = ['DAGL', 'LEDE', 'INNH', 'NEST', 'MEDL', 'DTSO', 'DTPR', 'KOMP', 'VARA', 'OBS', 'FFØR', 'BEST', 'KONT', 'KTRF', 'REPR', 'REVI', 'BOBE'];
export const rangering = r => ORDEN.indexOf(r) + 1 || 99;
export const norm = s => String(s || '').toLowerCase().split(/\s+/).filter(Boolean).join(' ');
const tok = s => String(s || '').toLowerCase().replace(/[^a-zæøåäöü0-9 ]/g, ' ').split(/\s+/).filter(Boolean);

// Personer som har bedt om å ikke vises (tabellen skjult i klover-eiere), som navn og fødselsår. Lastes på nytt hvert minutt.
let SKJULT = { s: new Set(), t: 0 };
export const skjultNokkel = (navn, aar) => `${tok(navn).sort().join(' ')}|${aar || ''}`;
export async function skjulteNavn(env) {
  if (Date.now() - SKJULT.t > 60_000) {
    try {
      const { results } = await env.EIERE.prepare('SELECT navn, yr FROM skjult').all();
      SKJULT = { s: new Set(results.map(r => skjultNokkel(r.navn, r.yr))), t: Date.now() };
    } catch {
      SKJULT = { s: SKJULT.s, t: Date.now() };
    }
  }
  return SKJULT.s;
}

// Navn, form, kommune og status for selskapene (Enhetsregisteret, inntil 100 per oppslag)
async function selskaper(orgnr) {
  const ut = new Map();
  for (let i = 0; i < orgnr.length; i += 100) {
    const del = orgnr.slice(i, i + 100);
    try {
      const r = await fetch(`https://data.brreg.no/enhetsregisteret/api/enheter?organisasjonsnummer=${del.join(',')}&size=100`, { headers: { Accept: 'application/json' } });
      const d = r.ok ? await r.json() : null;
      for (const e of d?._embedded?.enheter || []) {
        ut.set(e.organisasjonsnummer, {
          navn: e.navn, form: e.organisasjonsform?.kode, kommune: e.forretningsadresse?.kommune || e.postadresse?.kommune,
          status: e.konkurs ? 'Konkurs' : e.underTvangsavviklingEllerTvangsopplosning ? 'Under tvangsavvikling' : e.underAvvikling ? 'Under avvikling' : null,
        });
      }
    } catch (e) {
      console.error('selskaper', e?.message || e);
    }
  }
  return ut;
}

// Vervene til en person i Aksjonærregisteret (personsiden), koblet på helt likt navn og samme fødselsår.
// Finnes det flere personer med samme navn og fødselsår, vises ingen verv, siden vi ikke kan vite hvem som er hvem.
export async function vervForEier(env, id, maks = 200) {
  if (!env.MCP_DB) return null;
  if ((await skjulte(env)).has(id)) return { verv: [] };
  const rec = await env.EIERE.prepare('SELECT d FROM eierskap WHERE id = ?').bind(id).first();
  const [, navn, aar] = rec ? JSON.parse(rec.d).i || [] : [];
  if (!navn || !aar) return { verv: [] };
  const t = norm(navn).split(' ');
  const rader = (await env.MCP_DB.prepare('SELECT pid, orgnr, rolle, navn, aar FROM verv WHERE en IN (?, ?) AND fn >= ? AND fn < ?')
    .bind(t.at(-1), t.slice(-2).join(' '), t[0], t[0] + '￿').all()).results
    .filter(r => r.aar === String(aar) && norm(r.navn) === norm(navn));
  const pids = [...new Set(rader.map(r => r.pid))];
  if (pids.length !== 1) return { verv: [], flere_med_samme_navn: pids.length > 1 || null };
  const pid = pids[0], hid = await skjulteNavn(env);
  const nett = (await env.MCP_DB.prepare(`SELECT v2.pid, max(v2.navn) AS navn, max(v2.aar) AS aar, count(DISTINCT v2.orgnr) AS n
    FROM verv v1 JOIN verv v2 ON v2.orgnr = v1.orgnr WHERE v1.pid = ? AND v2.pid != v1.pid GROUP BY v2.pid ORDER BY n DESC, navn LIMIT 15`).bind(pid).all()).results
    .filter(p => !hid.has(skjultNokkel(p.navn, p.aar))).slice(0, 5);
  // De nærmeste får lenke til personsiden sin når de finnes i Aksjonærregisteret (samme navn og fødselsår, og ikke skjult)
  const ider = await Promise.all(nett.map(async p => {
    const { results } = await env.EIERE.prepare('SELECT DISTINCT id FROM navn WHERE tok = ? AND navn = ? AND yr = ?').bind(tok(p.navn).at(-1), p.navn.toUpperCase(), p.aar).all();
    const treff = results;
    return treff.length === 1 ? treff[0].id : null;
  }));
  const hidIds = await skjulte(env);
  const liste = rader.sort((x, y) => rangering(x.rolle) - rangering(y.rolle));
  const sel = await selskaper([...new Set(liste.slice(0, maks).map(r => r.orgnr))]);
  return {
    antall: liste.length,
    selskaper: new Set(liste.map(r => r.orgnr)).size,
    verv: liste.slice(0, maks).map(r => ({ orgnr: r.orgnr, rolle: ROLLENAVN[r.rolle] || r.rolle, ...(sel.get(r.orgnr) || {}) })),
    nettverk: nett.map((p, i) => ({ navn: p.navn, aar: p.aar, felles: p.n, id: ider[i] && !hidIds.has(ider[i]) ? ider[i] : null })),
  };
}
