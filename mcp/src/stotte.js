// Offentlig støtte fra Støtteregisteret (Register for offentlig støtte, Brønnøysundregistrene).
// Bygges med scripts/bygg_stotte.py og ligger i D1 (binding MCP_DB). Bare tildelinger til virksomheter er med.
import { Kildefeil, rensk, runde, lenke } from './felles.js';

const KILDE = 'Støtteregisteret (Register for offentlig støtte), Brønnøysundregistrene';

export async function offentligStotte(env, o, rolle = 'mottaker') {
  if (!env.MCP_DB) throw new Kildefeil('Støtteregisteret er ikke tilgjengelig akkurat nå.');
  const giver = rolle === 'giver';
  const col = giver ? 'giver_orgnr' : 'orgnr';
  const db = env.MCP_DB;
  const [liste, aar, motparter, meta] = await db.batch([
    db.prepare(`SELECT * FROM stotte WHERE ${col} = ? ORDER BY dato DESC LIMIT 40`).bind(o),
    db.prepare(`SELECT substr(dato, 1, 4) AS aar, count(*) AS n, sum(belop) AS sum, sum(belop IS NULL) AS uten, max(valuta) AS valuta FROM stotte WHERE ${col} = ? GROUP BY aar ORDER BY aar DESC`).bind(o),
    db.prepare(`SELECT ${giver ? 'orgnr' : 'giver_orgnr'} AS orgnr, ${giver ? 'NULL' : 'max(giver)'} AS navn, count(*) AS n, sum(belop) AS sum
      FROM stotte WHERE ${col} = ? GROUP BY 1 ORDER BY sum DESC LIMIT 10`).bind(o),
    db.prepare("SELECT v FROM stotte_meta WHERE k = 'meta'"),
  ]);
  const m = meta.results[0] ? JSON.parse(meta.results[0].v) : {};
  const antall = aar.results.reduce((s, r) => s + r.n, 0);
  if (!antall) {
    return { orgnr: o, rolle, antall_tildelinger: 0, merknad: `Ingen tildelinger i Støtteregisteret der virksomheten er ${giver ? 'støttegiver' : 'mottaker'}. Registeret har ikke all offentlig støtte, se merknaden i svar med treff.`, kilde: KILDE };
  }
  return rensk({
    orgnr: o, rolle: giver ? 'Støttegiver' : 'Mottaker', antall_tildelinger: antall,
    per_aar: aar.results.map(r => ({ aar: r.aar, antall: r.n, sum_oppgitte_belop: runde(r.sum, 0), valuta: r.sum != null ? r.valuta || 'NOK' : null, bare_belopsintervall: r.uten || null })),
    [giver ? 'storste_mottakere' : 'storste_givere']: motparter.results.map(r => ({ orgnr: r.orgnr, navn: r.navn, antall: r.n, sum: runde(r.sum, 0) })),
    tildelinger: liste.results.map(r => ({
      dato: r.dato, belop: r.belop, valuta: r.valuta,
      belopsintervall: r.belop == null && (r.fra != null || r.til != null) ? `${r.fra ?? ''} til ${r.til ?? ''}` : null,
      [giver ? 'mottaker_orgnr' : 'giver']: giver ? r.orgnr : r.giver, giver_orgnr: giver ? null : r.giver_orgnr,
      formaal: r.formaal, instrument: r.instrument, kategori: r.kategori, type: r.type, status: r.status, id: r.id,
    })),
    flere: antall > 40 ? `Viser de 40 siste av ${antall} tildelinger.` : null,
    merknad: 'Støtteregisteret har tildelinger fra 2016. Større tildelinger etter EØS-reglene må registreres (for de fleste ordninger over 100 000 euro), og fra 2026 også bagatellmessig støtte. Brønnøysundregistrene kontrollerer ikke opplysningene; støttegiveren er ansvarlig for dem. Noen tildelinger har bare et beløpsintervall (for eksempel skattefradrag); de er talt med, men ikke tatt med i summen.',
    oppdatert: m.hentet,
    lenke: giver ? null : lenke(o),
    kilde: KILDE,
  });
}
