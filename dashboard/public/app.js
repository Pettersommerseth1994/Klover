// Kløver Dashboard. Henter alt fra /api/ (mcp/src/dashboard.js), de samme funksjonene som i Claude Kløver Connector.
// Adresser: #/ oversikt, #/overvaking, #/selskap/<orgnr>/<fane>, #/person/<id>.
// Sikkerhetsreglene (_headers) tillater ingen innebygde stiler, så stolper tegnes med SVG og <progress>, ikke style="…".
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const nf = new Intl.NumberFormat('nb-NO');
const nf1 = new Intl.NumberFormat('nb-NO', { maximumFractionDigits: 1 });
const app = $('#app');
// Abonnementet: månedlig eller årlig, som på kløver.com. /api/kjop (mcp/src/dashboard.js) finner planen i Shopify og
// sender kunden rett til kassen. AAR_KLAR: årsvalget vises bare når årsplanen finnes på produktet i Shopify.
const AAR_KLAR = false;
const ABO = {
  maaned: { url: '/api/kjop?valg=maaned', kr: '159 kr', per: 'i måneden', binding: 'Ingen binding. Si opp når du vil' },
  aar: { url: '/api/kjop?valg=aar', kr: '1 499 kr', per: 'i året', binding: 'Betales for ett år om gangen. Si opp når du vil' },
};
const ABO_SPAR = 20; // 12 × 159 kr = 1 908 kr, så årsprisen er 21 % lavere. Vi skriver 20 %.
const NETTSIDE = 'https://xn--klver-wua.com';
const PDF = 'https://data.brreg.no/regnskapsregisteret/regnskap/aarsregnskap/kopi';
const LOGO = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M8.5 2a6.5 6.5 0 0 1 6.5 6.5V15H8.5a6.5 6.5 0 1 1 0-13zM23.5 2a6.5 6.5 0 1 1 0 13H17V8.5A6.5 6.5 0 0 1 23.5 2zM8.5 17H15v6.5A6.5 6.5 0 1 1 8.5 17zM17 17h6.5a6.5 6.5 0 1 1-6.5 6.5z"/></svg>';
const HAKE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>';
const SOK = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
// Ikonene i menyen (strek, farge fra teksten)
const ikon = d => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const IKON = {
  oversikt: ikon('<rect x="3.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.6"/>'),
  overvaking: ikon('<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>'),
  kundekontroll: ikon('<path d="M12 3l7.5 3v5.5c0 4.5-3.2 8-7.5 9.5-4.3-1.5-7.5-5-7.5-9.5V6z"/><path d="m8.8 12 2.2 2.2 4.2-4.4"/>'),
  sanksjonssjekk: ikon('<path d="M5.5 21V4"/><path d="M5.5 4.5h12l-2.2 4 2.2 4h-12"/>'),
  segmentering: ikon('<path d="M3.5 5h17l-6.5 7.8V19l-4 1.5v-7.7z"/>'),
  regnskapsforere: ikon('<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8.5 7V5.5A1.5 1.5 0 0 1 10 4h4a1.5 1.5 0 0 1 1.5 1.5V7"/><path d="M3 12.5h18"/>'),
  nyetableringer: ikon('<path d="M3 12h4l3-7 4 14 3-7h4"/>'),
  bransjetall: ikon('<path d="M4 20h16"/><path d="M7 16v-5"/><path d="M12 16V6"/><path d="M17 16V9"/>'),
  nettside: ikon('<path d="M14 4h6v6"/><path d="M20 4l-9.5 9.5"/><path d="M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>'),
  ut: ikon('<path d="M15 4h3.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H15"/><path d="M10 16.5 14.5 12 10 7.5"/><path d="M14.5 12H4"/>'),
};
const PLUSS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';

// ---------- Formatering ----------
const initialer = navn => String(navn || '').split(/\s+/).filter(w => /^[A-Za-zÆØÅæøå]/.test(w)).slice(0, 2).map(w => w[0]).join('').toUpperCase();
const orgnrTekst = o => String(o || '').replace(/^(\d{3})(\d{3})(\d{3})$/, '$1 $2 $3');
const dato = v => (/^\d{4}-\d{2}-\d{2}/.test(v || '') ? v.slice(0, 10).split('-').reverse().join('.') : v);
const pst = p => (p == null || p === '' ? '' : `${nf1.format(+p)} %`);
// Beløp kort: 1,61 mrd. kr, 21,6 mill. kr, 412 000 kr
function kr(n) {
  if (n == null || n === '') return '';
  const a = Math.abs(n);
  if (a >= 1e9) return `${nf1.format(n / 1e9)} mrd. kr`;
  if (a >= 1e6) return `${nf1.format(n / 1e6)} mill. kr`;
  return `${nf.format(Math.round(n))} kr`;
}
const endring = (na, for_) => (na == null || !for_ ? null : ((na - for_) / Math.abs(for_)) * 100);
const endringTekst = (e, aar) => (e == null ? '' : `<span class="${e >= 0 ? 'opp' : 'ned'}">${e >= 0 ? '+' : '−'}${nf1.format(Math.abs(e))} % fra ${esc(aar)}</span>`);
const lenkeSelskap = (orgnr, navn) => (orgnr ? `<a href="#/selskap/${esc(orgnr)}">${esc(navn || orgnrTekst(orgnr))}</a>` : esc(navn));
const lenkePerson = (id, navn) => (id ? `<a href="#/person/${esc(id)}">${esc(navn)}</a>` : esc(navn));
const laster = (tekst = 'Henter …') => `<div class="kort"><p class="tom">${esc(tekst)}</p></div>`;
const feilKort = e => `<div class="kort"><p class="varsel" role="alert">${esc(e?.message || e)}</p></div>`;
const kilde = t => (t ? `<p class="kilde">Kilde: ${esc(t)}</p>` : '');

// ---------- Visning av vilkårlige data (kundekontroll, sanksjoner og lignende) ----------
const ETIKETT = {
  orgnr: 'Organisasjonsnummer', navn: 'Navn', aar: 'År', dato: 'Dato', rolle: 'Rolle', type: 'Type', sted: 'Sted', land: 'Land',
  fodselsaar: 'Født', organisasjonsform: 'Organisasjonsform', form: 'Form', naering: 'Næring', sektor: 'Sektor', ansatte: 'Ansatte',
  stiftet: 'Stiftet', status: 'Status', kommune: 'Kommune', bransje: 'Bransje', omsetning: 'Omsetning', omsetning_aar: 'Omsetning for',
  forretningsadresse: 'Forretningsadresse', postadresse: 'Postadresse', mva_registrert: 'MVA-registrert', kapital: 'Kapital',
  registrert_i_foretaksregisteret: 'Registrert i Foretaksregisteret', tidligere_navn: 'Tidligere navn', andel_prosent: 'Andel',
  andel_aaret_foer: 'Andel året før', aksjer: 'Aksjer', eier_gjennom: 'Eier gjennom', belop: 'Beløp', giver: 'Giver', formaal: 'Formål',
  instrument: 'Støtteinstrument', kategori: 'Kategori', valuta: 'Valuta', antall: 'Antall', sum: 'Sum', sum_oppgitte_belop: 'Sum',
  resultat: 'Resultat', antall_navn_sjekket: 'Navn sjekket', lister: 'Listene', hentet: 'Hentet', antall_oppforinger: 'Oppføringer',
  driftsinntekter: 'Driftsinntekter', aarsresultat: 'Årsresultat', egenkapital: 'Egenkapital', sum_eiendeler: 'Sum eiendeler',
  egenkapitalandel_prosent: 'Egenkapitalandel', revisjon: 'Revisjon', statens_andel_prosent: 'Statens andel', kommunenes_andel_prosent: 'Kommunenes andel',
  i_konsern: 'I konsern', registrert: 'Registrert', hva: 'Hva', fra: 'Fra', til: 'Til', treff: 'Treff', liste: 'Liste', person_id: 'Person',
  plass: 'Plass', kunder: 'Kunder', godkjenning: 'Godkjenning', sjekket_navn: 'Sjekket navn', styrke: 'Treff', navn_paa_listen: 'Navn på listen',
  fodt: 'Født', program: 'Program', oppfort: 'Oppført', referanse: 'Referanse', foretak: 'Foretak', sysselsatte: 'Sysselsatte',
  netto_omsetning_mill_kr: 'Netto omsetning', standard: 'Standard', kode: 'Kode', naeringskode: 'Næringskode',
  har_registrert: 'Har registrert', driftsresultat: 'Driftsresultat', aarsverk: 'Årsverk', bedrifter: 'Bedrifter',
  omsetning_mill_kr: 'Omsetning', produksjonsverdi_mill_kr: 'Produksjonsverdi', bearbeidingsverdi_mill_kr: 'Bearbeidingsverdi',
  brutto_driftsresultat_mill_kr: 'Brutto driftsresultat', lonnskostnader_mill_kr: 'Lønnskostnader', bruttoinvesteringer_mill_kr: 'Bruttoinvesteringer', lonn_mill_kr: 'Lønn',
};
const SKJUL = new Set(['lenke', 'kilde', 'person_id', 'verv_id', 'id', 'giver_orgnr', 'forbehold', 'merknad']);
const etikett = k => ETIKETT[k] || (k.charAt(0).toUpperCase() + k.slice(1)).replace(/_prosent$/, '').replace(/_/g, ' ');
const BELOP = /(belop|^sum|omsetning$|driftsinntekter|driftsresultat|aarsresultat|egenkapital$|eiendeler|kapital$)/;
function verdi(k, v, rad = {}) {
  if (v == null || v === '') return '';
  if (typeof v === 'boolean') return v ? 'Ja' : 'Nei';
  if (typeof v === 'number') return /^(aar|fodselsaar)$/.test(k) ? String(v) : /_mill_kr$/.test(k) ? nf.format(v) : /prosent|^andel/.test(k) ? pst(v) : BELOP.test(k) ? kr(v) : nf.format(v);
  if (Array.isArray(v)) return v.every(x => typeof x !== 'object') ? v.map(esc).join(', ') : tabell(v);
  if (typeof v === 'object') return k === 'kapital' && v.belop != null ? `${kr(v.belop)}${v.antall_aksjer ? `, ${nf.format(v.antall_aksjer)} aksjer` : ''}` : liste(v);
  if (k === 'navn' && rad.orgnr) return lenkeSelskap(rad.orgnr, v);
  if (k === 'navn' && rad.person_id) return lenkePerson(rad.person_id, v);
  if (k === 'orgnr') return lenkeSelskap(v);
  return esc(/^\d{4}-\d{2}-\d{2}$/.test(v) ? dato(v) : v);
}
function liste(o) {
  const rader = Object.entries(o).filter(([k, v]) => !SKJUL.has(k) && v != null && v !== '' && !(Array.isArray(v) && !v.length));
  return `<dl class="felt">${rader.map(([k, v]) => `<div${typeof v === 'object' && !Array.isArray(v) ? ' class="hel"' : Array.isArray(v) && typeof v[0] === 'object' ? ' class="hel"' : ''}><dt>${esc(etikett(k))}</dt><dd>${verdi(k, v, o)}</dd></div>`).join('')}</dl>`;
}
function tabell(rader, kolonner) {
  if (!rader?.length) return '<p class="tom">Ingen.</p>';
  const k = kolonner || [...new Set(rader.flatMap(r => Object.keys(r)))].filter(x => !SKJUL.has(x)).slice(0, 7);
  return `<div class="tabellboks"><table><thead><tr>${k.map(x => `<th scope="col">${esc(etikett(x))}</th>`).join('')}</tr></thead>
    <tbody>${rader.map(r => `<tr>${k.map(x => `<td>${verdi(x, r[x], r)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
// Et kort med overskrift, og forbehold og merknad fra svaret under
const kort = (tittel, innhold, d = {}) => `<section class="kort">${tittel ? `<h2>${esc(tittel)}</h2>` : ''}${innhold}
  ${d.forbehold ? `<p class="merk">${esc(d.forbehold)}</p>` : ''}${d.merknad ? `<p class="kilde">${esc(d.merknad)}</p>` : ''}${kilde(d.kilde)}</section>`;
// Stolper med <progress>, siden innebygde stiler ikke er tillatt
const stolpe = (tekst, verdiTekst, p) => `<div class="stolpe"><div><span>${tekst}</span><b>${verdiTekst}</b></div><progress max="100" value="${Math.max(0, Math.min(100, +p || 0))}">${esc(verdiTekst)}</progress></div>`;

// ---------- API ----------
const FEIL = {
  abonnement: 'Fant ikke et aktivt abonnement på e-posten du logget inn med. Logg inn med e-posten du kjøpte med, eller kjøp et abonnement.',
  avbrutt: 'Innloggingen ble avbrutt.',
  utlopt: 'Innloggingen tok for lang tid, eller ble startet i en annen nettleser. Prøv igjen.',
  shopify: 'Vi fikk ikke kontakt med Shopify. Prøv igjen om litt.',
  grense: 'For mange forsøk. Vent et minutt og prøv igjen.',
  'ikke-klar': 'Innloggingen er ikke klar ennå.',
};
// Svarene huskes i økten, så det å bytte fane ikke henter det samme på nytt (og ikke teller mot døgngrensen)
const minne = new Map();
async function api(navn, args, { husk = true } = {}) {
  const nokkel = navn + JSON.stringify(args || {});
  if (husk && minne.has(nokkel)) return minne.get(nokkel);
  const kall = (async () => {
    const r = await fetch(`/api/f/${navn}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args || {}) });
    if (r.status === 401) { visInnlogging((await r.json().catch(() => ({}))).feil); throw new Error('Du er logget ut.'); }
    const d = await r.json().catch(() => ({ feil: 'Uventet svar fra Kløver.' }));
    if (!r.ok) throw new Error(d.feil || 'Noe gikk galt.');
    return d;
  })();
  if (husk) { minne.set(nokkel, kall); kall.catch(() => minne.delete(nokkel)); }
  return kall;
}
const glem = navn => { for (const k of minne.keys()) if (k.startsWith(navn + '{')) minne.delete(k); };

// ---------- Innlogging ----------
function visInnlogging(melding) {
  document.title = 'Logg inn – Kløver Dashboard';
  app.innerHTML = `<div class="inn">
    <aside class="inn-side">
      <a class="logo" href="${NETTSIDE}/">${LOGO}Kløver</a>
      <h1>Alt om norske selskaper.<br><span>Enkelt forklart.</span></h1>
      <p>De samme dataene som i Claude Kløver Connector, i nettleseren. Søk, filtrer og følg selskapene du jobber med.</p>
      <ul>
        <li>${HAKE}Regnskap, roller, eiere og konsern for alle selskaper</li>
        <li>${HAKE}Kundekontroll og sanksjonssjekk</li>
        <li>${HAKE}Samme tall som i Claude, med kilde på hvert tall</li>
      </ul>
    </aside>
    <main class="inn-hoved">
      <div class="inn-boks">
        <a class="logo inn-logo" href="${NETTSIDE}/">${LOGO}Kløver <span class="merke">Dashboard</span></a>
        <div><h2>Logg inn i dashboardet</h2><p class="mut ingress">Bruk e-posten du kjøpte abonnementet med, den samme som i Claude Kløver Connector.</p></div>
        ${melding ? `<p class="varsel" role="alert">${esc(melding)}</p>` : ''}
        <a class="knapp gul stor" href="/api/inn">Logg inn med e-post</a>
        <p class="mut liten">Du logger inn hos Shopify, og får en kode på e-post. Du trenger ikke passord.</p>
        <div class="kjop">
          <span class="kjop-lab">Har du ikke abonnement?</span>
          <div class="bryter periode" role="group" aria-label="Betaling"${AAR_KLAR ? '' : ' hidden'}><button type="button" data-abo="maaned" aria-pressed="true">Månedlig</button><button type="button" data-abo="aar" aria-pressed="false">Årlig <span class="spar">Spar ${ABO_SPAR} %</span></button></div>
          <div class="kjop-pris"><b data-abo-t="kr">${ABO.maaned.kr}</b><span data-abo-t="per">${ABO.maaned.per}</span></div>
          <p>Ett abonnement gir deg både dashboardet og Claude Kløver Connector.</p>
          <ul>
            <li>${HAKE}<span data-abo-t="binding">${ABO.maaned.binding}</span></li>
            <li>${HAKE}Samme e-post begge steder</li>
          </ul>
          <a class="knapp stor" id="kjop" href="${ABO.maaned.url}">Kjøp abonnement →</a>
          <p class="mut liten">Tilgangen starter med en gang du har kjøpt. Er du forbruker, ber du med kjøpet om at tjenesten starter i angrefristen. Se <a href="${NETTSIDE}/#/angrerett">angrerett</a>.</p>
        </div>
        <p class="mut liten">Ved å logge inn godtar du <a href="${NETTSIDE}/#/vilkar">vilkår for bruk</a> og <a href="${NETTSIDE}/#/personvern">personvernerklæringen</a>.</p>
      </div>
    </main>
  </div>`;
  // Månedlig eller årlig: pris, tekst og kjøpslenke følger valget
  $('.periode', app).addEventListener('click', e => {
    const b = e.target.closest('[data-abo]');
    if (!b) return;
    const v = ABO[b.dataset.abo];
    $$('.periode [data-abo]', app).forEach(x => x.setAttribute('aria-pressed', x === b));
    $$('[data-abo-t]', app).forEach(el => { el.textContent = v[el.dataset.aboT]; });
    $('#kjop', app).href = v.url;
  });
  // Siden man ville til (for eksempel et selskap fra kløver.com) huskes gjennom innloggingen hos Shopify
  $('.knapp.gul', app).addEventListener('click', () => {
    try { if (/^#\/(selskap|person|overvaking)/.test(location.hash)) sessionStorage.setItem('kd-til', location.hash); } catch { /* privat modus */ }
  });
}

// ---------- Rammen: meny og søk ----------
const menyPunkt = (sti, navn, tekst, ekstra = '') => `<a href="#/${sti}" data-meny="${navn}">${IKON[navn]}<span>${esc(tekst)}</span>${ekstra}</a>`;
// «petter.sommerseth@…» blir «PS»
function epostInitialer(epost) {
  const deler = String(epost).split('@')[0].split(/[._+-]+/).filter(Boolean);
  return (deler.length > 1 ? deler[0][0] + deler[1][0] : (deler[0] || '?').slice(0, 2)).toUpperCase();
}
// Antall selskaper man følger, ved Overvåking i menyen
function oppdaterTeller() {
  api('overvaking', {}).then(ov => {
    const t = $('#teller');
    if (!t) return;
    t.textContent = ov.antall ? nf.format(ov.antall) : '';
    t.hidden = !ov.antall;
    t.setAttribute('aria-label', `Du følger ${ov.antall || 0} selskaper`);
  }).catch(() => {});
}
function visRamme(meg) {
  app.innerHTML = `<div class="ramme">
    <aside class="meny">
      <a class="logo" href="#/">${LOGO}Kløver <span class="merke">Dashboard</span></a>
      <nav aria-label="Dashboard">
        ${menyPunkt('', 'oversikt', 'Oversikt')}
        <p class="meny-h">Oppfølging</p>
        ${menyPunkt('overvaking', 'overvaking', 'Overvåking', '<b class="teller" id="teller" hidden></b>')}
        <p class="meny-h">Kontroll</p>
        ${menyPunkt('kundekontroll', 'kundekontroll', 'Kundekontroll')}
        ${menyPunkt('sanksjonssjekk', 'sanksjonssjekk', 'Sanksjonssjekk')}
        <p class="meny-h">Analyse</p>
        ${menyPunkt('segmentering', 'segmentering', 'Segmentering')}
        ${menyPunkt('regnskapsforere', 'regnskapsforere', 'Regnskapsførere')}
        ${menyPunkt('nyetableringer', 'nyetableringer', 'Nyetableringer')}
        ${menyPunkt('bransjetall', 'bransjetall', 'Bransjetall')}
      </nav>
      <div class="meny-bunn">
        <a class="meny-lenke ekstern" href="${NETTSIDE}/">${IKON.nettside}<span>Til kløver.com</span></a>
        <button type="button" class="meny-lenke" id="ut">${IKON.ut}<span>Logg ut</span></button>
        ${meg.epost ? `<div class="bruker"><span class="av">${esc(epostInitialer(meg.epost))}</span><span class="t"><b title="${esc(meg.epost)}">${esc(meg.epost)}</b><span>Aktivt abonnement</span></span></div>` : ''}
      </div>
    </aside>
    <main class="innhold">
      <div class="sokvegg">
        <label class="sok">${SOK}<span class="sr">Søk</span><input id="sok" type="search" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="sokliste" placeholder="Søk etter selskap, person eller organisasjonsnummer"></label>
        <div id="sokliste" class="sokliste" role="listbox" hidden></div>
      </div>
      <div id="vis"></div>
    </main>
  </div>`;
  oppdaterTeller();
  $('#ut').addEventListener('click', async () => {
    const d = await fetch('/api/ut', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then(r => r.json()).catch(() => ({}));
    minne.clear();
    // Logger ut hos Shopify også, som sender tilbake til forsiden av dashboardet
    if (typeof d.videre === 'string' && d.videre.startsWith('https://shopify.com/')) { location.href = d.videre; return; }
    history.replaceState(null, '', '/');
    visInnlogging();
  });
  const inp = $('#sok'), boks = $('#sokliste');
  let t, nr = 0;
  const lukk = () => { boks.hidden = true; inp.setAttribute('aria-expanded', 'false'); };
  inp.addEventListener('input', () => { clearTimeout(t); const q = inp.value.trim(); t = setTimeout(() => sok(q, ++nr), 250); });
  inp.addEventListener('keydown', e => { if (e.key === 'Escape') { lukk(); inp.blur(); } });
  document.addEventListener('click', e => { if (!e.target.closest('.sokvegg')) lukk(); });
  boks.addEventListener('click', e => { if (e.target.closest('a')) { lukk(); inp.value = ''; } });
  async function sok(q, mitt) {
    if (q.length < 2) { lukk(); return; }
    boks.hidden = false; inp.setAttribute('aria-expanded', 'true');
    boks.innerHTML = '<p class="tom">Søker …</p>';
    const erOrgnr = /^\d[\d\s]{8,10}$/.test(q);
    const [s, p] = await Promise.all([
      api('sok_selskap', { navn: erOrgnr ? q.replace(/\s/g, '') : q, antall: 8 }).catch(e => ({ feil: e.message })),
      !erOrgnr && q.split(/\s+/).some(w => w.length >= 3) ? api('sok_person', { navn: q, antall: 5 }).catch(() => ({ treff: [] })) : { treff: [] },
    ]);
    if (mitt !== nr) return;
    const pers = (p.treff || []).map(x => `<a role="option" href="#/person/${esc(x.person_id)}"><span class="av pe">${esc(initialer(x.navn))}</span><span class="t"><b>${esc(x.navn)}</b><span class="s">${[x.fodselsaar && `Født ${x.fodselsaar}`, x.sted, `Eier i ${x.antall_selskaper} selskap${x.antall_selskaper === 1 ? '' : 'er'}`].filter(Boolean).map(esc).join(' · ')}</span></span></a>`).join('');
    const sel = (s.selskaper || []).map(x => `<a role="option" href="#/selskap/${esc(x.orgnr)}"><span class="av">${esc(initialer(x.navn))}</span><span class="t"><b>${esc(x.navn)}</b><span class="s">${[orgnrTekst(x.orgnr), x.form, x.kommune, x.status].filter(Boolean).map(esc).join(' · ')}</span></span></a>`).join('');
    boks.innerHTML = `${s.feil ? `<p class="varsel">${esc(s.feil)}</p>` : ''}
      ${pers ? `<div class="sek">Personer</div>${pers}` : ''}
      ${sel ? `<div class="sek">Selskaper${s.treff_totalt > 8 ? ` (${nf.format(s.treff_totalt)} treff)` : ''}</div>${sel}` : ''}
      ${!pers && !sel && !s.feil ? `<p class="tom">Ingen treff på «${esc(q)}».</p>` : ''}`;
  }
}

// ---------- Adressene ----------
let ruteNr = 0;
async function rute() {
  const deler = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const mitt = ++ruteNr;
  const meny = !deler.length ? 'oversikt' : VERKTOY[deler[0]] || deler[0] === 'overvaking' ? deler[0] : '';
  document.querySelectorAll('[data-meny]').forEach(a => (a.dataset.meny === meny ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  // På mobil er menyen en vannrett rad: vis punktet man står på
  const nav = $('.meny nav'), valgt = nav?.querySelector('[aria-current]');
  if (valgt && nav.scrollWidth > nav.clientWidth) nav.scrollLeft += valgt.getBoundingClientRect().left - nav.getBoundingClientRect().left - 16;
  window.scrollTo(0, 0);
  if (deler[0] === 'selskap' && /^\d{9}$/.test(deler[1] || '')) await visSelskap(deler[1], deler[2] || 'oversikt', mitt);
  else if (deler[0] === 'person' && deler[1]) await visPerson(deler[1], mitt);
  else if (deler[0] === 'overvaking') await visOvervaking(mitt);
  else if (VERKTOY[deler[0]]) await VERKTOY[deler[0]](mitt, deler[1]);
  else await visOversikt(mitt);
}
const gjeldende = mitt => mitt === ruteNr;

// ---------- Oversikt ----------
async function visOversikt(mitt) {
  document.title = 'Kløver Dashboard';
  const vis = $('#vis');
  vis.innerHTML = `<div class="stabel"><h1>God dag</h1><div class="rutenett to"><div id="ov-folger">${laster()}</div><div id="ov-endr">${laster()}</div></div></div>`;
  const ov = await api('overvaking', {}).catch(e => ({ feil: e.message }));
  if (!gjeldende(mitt)) return;
  $('#ov-folger').innerHTML = folgerKort(ov);
  if (!ov.selskaper?.length) { $('#ov-endr').innerHTML = kort('Endringer siste 7 dager', '<p class="tom">Når du følger selskaper, ser du her hva som har skjedd med dem.</p>'); return; }
  const e = await api('endringer', {}).catch(x => ({ feil: x.message }));
  if (!gjeldende(mitt)) return;
  $('#ov-endr').innerHTML = endringKort('Endringer siste 7 dager', e);
}
function folgerKort(ov) {
  if (ov.feil) return feilKort(ov.feil);
  const rader = (ov.selskaper || []).map(s => `<a class="rad" href="#/selskap/${esc(s.orgnr)}"><span class="av">${esc(initialer(s.navn))}</span><span class="t"><b>${esc(s.navn)}</b><span class="s">${[orgnrTekst(s.orgnr), s.kommune].filter(Boolean).map(esc).join(' · ')}</span></span></a>`).join('');
  return kort('Selskapene du følger', rader ? `<div class="rader">${rader}</div><a class="mer" href="#/overvaking">Se alle og endringene →</a>`
    : '<p class="tom">Du følger ingen selskaper ennå. Søk etter et selskap og trykk «Følg selskapet». Listen er den samme som i Claude.</p>');
}
function endringKort(tittel, e) {
  if (e.feil) return feilKort(e.feil);
  const sel = (e.selskaper || []).filter(s => s.endringer?.length);
  const innhold = sel.length ? sel.map(s => `<div class="endr"><b>${lenkeSelskap(s.orgnr, s.navn)}</b>${s.status ? ` <span class="merke rod">${esc(s.status)}</span>` : ''}
      <ul>${s.endringer.slice(0, 8).map(x => `<li><span class="mut">${esc(dato(x.dato))}</span> ${esc(x.hva)}</li>`).join('')}</ul></div>`).join('')
    : '<p class="tom">Ingen endringer i perioden.</p>';
  return kort(tittel, innhold, { kilde: e.kilde });
}

// ---------- Overvåking ----------
async function visOvervaking(mitt) {
  document.title = 'Overvåking – Kløver Dashboard';
  const vis = $('#vis');
  vis.innerHTML = `<div class="stabel"><h1>Overvåking</h1><p class="mut">Selskapene du følger, og hva som har skjedd med dem. Listen er den samme som i Claude Kløver Connector.</p>
    <div class="rutenett to"><div id="ovv-liste">${laster()}</div><div id="ovv-endr">${laster()}</div></div></div>`;
  const ov = await api('overvaking', {}).catch(e => ({ feil: e.message }));
  if (!gjeldende(mitt)) return;
  if (ov.feil) { $('#ovv-liste').innerHTML = feilKort(ov.feil); return; }
  const rader = (ov.selskaper || []).map(s => `<div class="rad"><span class="av">${esc(initialer(s.navn))}</span><span class="t"><a href="#/selskap/${esc(s.orgnr)}"><b>${esc(s.navn)}</b></a><span class="s">${[orgnrTekst(s.orgnr), s.kommune, s.lagt_til && `Fulgt fra ${dato(s.lagt_til)}`].filter(Boolean).map(esc).join(' · ')}</span></span><button type="button" class="knapp liten" data-fjern="${esc(s.orgnr)}">Fjern</button></div>`).join('');
  $('#ovv-liste').innerHTML = kort(`Du følger ${nf.format(ov.antall || 0)} selskaper`, rader ? `<div class="rader">${rader}</div><p class="kilde">Plass til ${nf.format(ov.plass_til || 200)} selskaper.</p>`
    : '<p class="tom">Du følger ingen selskaper ennå. Søk etter et selskap og trykk «Følg selskapet».</p>');
  $('#ovv-liste').onclick = async e => {
    const b = e.target.closest('[data-fjern]');
    if (!b) return;
    b.disabled = true;
    await api('overvaking', { handling: 'fjern', orgnr: [b.dataset.fjern] }, { husk: false }).catch(() => {});
    glem('overvaking'); glem('endringer');
    oppdaterTeller();
    visOvervaking(++ruteNr);
  };
  const velg = `<label class="velg">Periode <select id="periode"><option value="7">Siste 7 dager</option><option value="30">Siste 30 dager</option><option value="90">Siste 90 dager</option><option value="365">Siste år</option></select></label>`;
  const visEndr = async dager => {
    $('#ovv-endr').innerHTML = laster();
    const fra = new Date(Date.now() - dager * 86400000).toISOString().slice(0, 10);
    const e = ov.selskaper?.length ? await api('endringer', { fra_dato: fra }).catch(x => ({ feil: x.message })) : { selskaper: [] };
    if (!gjeldende(mitt)) return;
    $('#ovv-endr').innerHTML = endringKort('Endringer', e).replace('<h2>Endringer</h2>', `<div class="kort-topp"><h2>Endringer</h2>${velg}</div>`);
    $('#periode').value = String(dager);
    $('#periode').onchange = ev => visEndr(+ev.target.value);
  };
  visEndr(7);
}

// ---------- Selskapet ----------
const FANER = [['oversikt', 'Oversikt'], ['regnskap', 'Regnskap'], ['aarsregnskap', 'Årsregnskap og noter'], ['roller', 'Roller og signatur'],
  ['eiere', 'Eiere og konsern'], ['kunder', 'Kunder'], ['kundekontroll', 'Kundekontroll'], ['sanksjoner', 'Sanksjoner'], ['stotte', 'Anbud og støtte'], ['endringer', 'Endringer']];
// Regnskapsførere og revisorer (næringskode 69.2) har kundelister
const erByraa = s => [].concat(s.naering || []).some(n => /^69\.2/.test(n));

async function visSelskap(orgnr, fane, mitt) {
  const vis = $('#vis');
  if (!vis.querySelector(`[data-selskap="${orgnr}"]`)) vis.innerHTML = laster('Henter selskapet …');
  let s;
  try { s = await api('selskap', { orgnr }); } catch (e) { if (gjeldende(mitt)) vis.innerHTML = feilKort(e); return; }
  if (!gjeldende(mitt)) return;
  if (s.funnet === false) { vis.innerHTML = feilKort(s.merknad || 'Fant ikke selskapet.'); return; }
  const faner = FANER.filter(([k]) => k !== 'kunder' || erByraa(s));
  if (!faner.some(([k]) => k === fane)) fane = 'oversikt';
  document.title = `${s.navn} – Kløver Dashboard`;
  if (!vis.querySelector(`[data-selskap="${orgnr}"]`)) {
    const n = [].concat(s.naering || [])[0];
    vis.innerHTML = `<div class="stabel" data-selskap="${esc(orgnr)}">
      <nav class="sti" aria-label="Brødsmuler"><a href="#/">Oversikt</a> / <span>${esc(s.navn)}</span></nav>
      <div class="selskap-topp">
        <div class="stabel liten-gap"><h1>${esc(s.navn)}</h1>
          <div class="chips"><span>${esc(orgnrTekst(orgnr))}</span><span class="${s.status === 'Aktiv' ? 'aktiv' : 'stopp'}">${esc(s.status || '')}</span>
            ${s.organisasjonsform ? `<span>${esc(s.organisasjonsform.replace(/ \(.*\)$/, ''))}</span>` : ''}${s.kommune ? `<span>${esc(s.kommune.replace(/ \(\d+\)$/, ''))}</span>` : ''}
            ${n ? `<span>${esc(n)}</span>` : ''}${typeof s.ansatte === 'number' ? `<span>${nf.format(s.ansatte)} ansatte</span>` : ''}${s.stiftet ? `<span>Stiftet ${esc(s.stiftet.slice(0, 4))}</span>` : ''}</div></div>
        <div class="knapper"><button type="button" class="knapp gul" id="folg" disabled>${PLUSS}Følg selskapet</button>
          <a class="knapp" href="${NETTSIDE}/#/selskap/${esc(orgnr)}" target="_blank" rel="noopener">Åpne på kløver.com</a></div>
      </div>
      <nav class="faner" aria-label="Om selskapet">${faner.map(([k, t]) => `<a href="#/selskap/${esc(orgnr)}/${k}" data-fane="${k}">${esc(t)}</a>`).join('')}</nav>
      <div id="fane"></div>
    </div>`;
    oppdaterFolg(orgnr);
  }
  vis.querySelectorAll('[data-fane]').forEach(a => (a.dataset.fane === fane ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  const boks = $('#fane');
  boks.innerHTML = laster();
  try {
    const html = await FANE[fane](orgnr, s);
    if (gjeldende(mitt)) boks.innerHTML = html;
    if (gjeldende(mitt) && FANE_ETTER[fane]) FANE_ETTER[fane](orgnr, s, boks);
  } catch (e) {
    if (gjeldende(mitt)) boks.innerHTML = feilKort(e);
  }
}

async function oppdaterFolg(orgnr) {
  const b = $('#folg');
  const ov = await api('overvaking', {}).catch(() => null);
  if (!b || !ov) return;
  const settKnapp = folger => { b.disabled = false; b.classList.toggle('gul', !folger); b.innerHTML = folger ? `${HAKE}Følger` : `${PLUSS}Følg selskapet`; b.dataset.folger = folger ? '1' : ''; };
  settKnapp((ov.selskaper || []).some(x => x.orgnr === orgnr));
  b.onclick = async () => {
    b.disabled = true;
    const folger = !!b.dataset.folger;
    try {
      await api('overvaking', { handling: folger ? 'fjern' : 'legg_til', orgnr: [orgnr] }, { husk: false });
      glem('overvaking'); glem('endringer');
      oppdaterTeller();
      settKnapp(!folger);
    } catch (e) { b.disabled = false; alert(e.message); }
  };
}

// Linjene i regnskapet, i rekkefølgen de vises
const REGNSKAP = [
  ['Resultat', 'resultat', [['sum_driftsinntekter', 'Driftsinntekter'], ['salgsinntekter', 'Salgsinntekter'], ['loennskostnad', 'Lønnskostnad'], ['sum_driftskostnader', 'Driftskostnader'],
    ['driftsresultat', 'Driftsresultat', 1], ['finansinntekter', 'Finansinntekter'], ['finanskostnader', 'Finanskostnader'], ['rentekostnader', 'Rentekostnader'], ['netto_finans', 'Netto finans'],
    ['resultat_foer_skatt', 'Resultat før skatt'], ['skattekostnad', 'Skattekostnad'], ['aarsresultat', 'Årsresultat', 1]]],
  ['Balanse', 'balanse', [['goodwill', 'Goodwill'], ['anleggsmidler', 'Anleggsmidler'], ['fordringer', 'Fordringer'], ['bank_og_kontanter', 'Bank og kontanter'], ['omloepsmidler', 'Omløpsmidler'],
    ['sum_eiendeler', 'Sum eiendeler', 1], ['innskutt_egenkapital', 'Innskutt egenkapital'], ['opptjent_egenkapital', 'Opptjent egenkapital'], ['egenkapital', 'Egenkapital', 1],
    ['langsiktig_gjeld', 'Langsiktig gjeld'], ['kortsiktig_gjeld', 'Kortsiktig gjeld'], ['sum_gjeld', 'Sum gjeld', 1]]],
  ['Nøkkeltall', 'noekkeltall', [['driftsmargin_prosent', 'Driftsmargin', 0, 1], ['egenkapitalandel_prosent', 'Egenkapitalandel', 0, 1], ['endring_driftsinntekter_prosent', 'Endring i driftsinntekter', 0, 1]]],
];
// Søylediagram som SVG: driftsinntekter per år, med verdien over
function soyler(aar) {
  const v = aar.map(a => a.resultat?.sum_driftsinntekter ?? 0), maks = Math.max(...v.map(Math.abs), 1);
  const B = 64, G = 48, H = 160, W = aar.length * (B + G);
  return `<svg class="soyler" viewBox="0 0 ${W} ${H + 44}" role="img" aria-label="Driftsinntekter ${aar.map(a => `${a.aar}: ${kr(a.resultat?.sum_driftsinntekter)}`).join(', ')}">
    ${aar.map((a, i) => { const h = Math.max(2, (Math.abs(v[i]) / maks) * H), x = i * (B + G) + G / 2;
      return `<text x="${x + B / 2}" y="${H - h + 12}" text-anchor="middle" class="sv">${esc(kr(v[i]).replace(' kr', ''))}</text><rect x="${x}" y="${H - h + 18}" width="${B}" height="${h}" rx="4"/><text x="${x + B / 2}" y="${H + 38}" text-anchor="middle" class="sa">${esc(a.aar)}</text>`; }).join('')}
  </svg>`;
}

const FANE = {
  async oversikt(orgnr, s) {
    const byraa = erByraa(s);
    const [r, ro, ei, ku] = await Promise.all([
      api('regnskap', { orgnr }).catch(() => null), api('roller', { orgnr }).catch(() => null), api('eiere', { orgnr }).catch(() => null),
      byraa ? api('regnskapsforer_kunder', { orgnr, antall: 1 }).catch(() => null) : null,
    ]);
    const aar = [...(r?.aar || [])].sort((a, b) => (a.aar > b.aar ? 1 : -1));
    const [siste, forrige] = [aar.at(-1), aar.at(-2)];
    const tall = (navn, fn) => `<div class="kort tall"><span class="mut">${navn}</span><b>${kr(fn(siste))}</b>${forrige ? endringTekst(endring(fn(siste), fn(forrige)), forrige.aar) : ''}</div>`;
    const nokkeltall = siste ? `<div class="kort-topp"><h2>Nøkkeltall ${esc(siste.aar)}</h2><span class="mut liten">${r.type === 'konsern' ? 'Konsernregnskap' : 'Selskapsregnskap'}${siste.valuta && siste.valuta !== 'NOK' ? `, ${esc(siste.valuta)}` : ''}</span></div>
      <div class="rutenett fire">${tall('Driftsinntekter', a => a.resultat?.sum_driftsinntekter)}${tall('Driftsresultat', a => a.resultat?.driftsresultat)}${tall('Årsresultat', a => a.resultat?.aarsresultat)}${tall('Egenkapital', a => a.balanse?.egenkapital)}</div>`
      : '<div class="kort"><p class="tom">Regnskapsregisteret har ingen regnskap for dette selskapet.</p></div>';
    const utvikling = aar.length > 1 ? kort('Driftsinntekter', `${soyler(aar)}<p class="mut liten">Driftsresultat: ${aar.map(a => `${esc(a.aar)} ${esc(kr(a.resultat?.driftsresultat))}`).join(' · ')}</p>`, { kilde: r.kilde }) : '';
    const finn = navn => (ro?.grupper || []).flatMap(g => g.roller).find(x => x.rolle === navn);
    const rolleRad = (navn, x) => (x ? `<div class="rad enkel"><span class="mut">${esc(navn)}</span>${x.person_id ? lenkePerson(x.person_id, x.navn) : x.orgnr ? lenkeSelskap(x.orgnr, x.navn) : esc(x.navn)}</div>` : '');
    const roller = ro ? kort('Roller', `<div class="rader">${rolleRad('Daglig leder', finn('Daglig leder'))}${rolleRad('Styrets leder', finn('Styrets leder'))}${rolleRad('Revisor', finn('Revisor'))}${rolleRad('Regnskapsfører', finn('Regnskapsfører'))}</div>
      <a class="mer" href="#/selskap/${esc(orgnr)}/roller">Signatur og prokura →</a>`) : '';
    const eiere = ei?.aksjonaerer?.length ? kort('Største aksjonærer', `${ei.aksjonaerer.slice(0, 5).map(a => stolpe(a.orgnr ? lenkeSelskap(a.orgnr, a.navn) : lenkePerson(a.person_id, a.navn), pst(a.andel_prosent), a.andel_prosent)).join('')}
      <a class="mer" href="#/selskap/${esc(orgnr)}/eiere">Endelige eiere og konsern →</a>`, { kilde: ei.kilde }) : '';
    const kunder = ku?.antall_kunder ? kort(`Kunder som ${ku.byraa?.rolle || 'regnskapsfører'}`, `<p class="stort">${nf.format(ku.antall_kunder)}</p>
      ${(ku.fordeling?.organisasjonsform || []).slice(0, 4).map(f => stolpe(esc(f.form), nf.format(f.antall), (f.antall / ku.antall_kunder) * 100)).join('')}
      <a class="mer" href="#/selskap/${esc(orgnr)}/kunder">Se kundelisten →</a>`, { kilde: ku.kilde }) : '';
    const k = s.kontakt || {};
    const grunn = kort('Grunndata', liste({ organisasjonsform: s.organisasjonsform, naering: [].concat(s.naering || []), forretningsadresse: s.forretningsadresse, postadresse: s.postadresse,
      epost: k.epost, telefon: k.telefon || k.mobil, nettside: k.nettside, mva_registrert: s.mva_registrert, kapital: s.kapital, stiftet: s.stiftet, sektor: s.sektor,
      i_konsern: s.i_konsern, siste_aarsregnskap: s.siste_aarsregnskap }), { kilde: s.kilde });
    return `<div class="stabel">${nokkeltall}<div class="rutenett tre">${utvikling ? `<div class="spenn2">${utvikling}</div>` : ''}${roller}${kunder ? `<div class="spenn2">${kunder}</div>` : ''}${eiere}</div>${grunn}</div>`;
  },

  async regnskap(orgnr) {
    return `<div id="rs-type" class="stabel"></div>`;
  },

  async aarsregnskap(orgnr) {
    const d = await api('aarsregnskap_pdf', { orgnr });
    if (d.funnet === false || !d.aar_med_kopi?.length) return kort('Årsregnskap og noter', `<p class="tom">${esc(d.merknad || 'Ingen kopier av årsregnskap.')}</p>`);
    return kort('Årsregnskap og noter', `<p class="mut">Det innsendte årsregnskapet med noter, disponering av årsresultatet og revisjonsberetning, som PDF fra Brønnøysundregistrene.</p>
      <div class="aarliste">${d.aar_med_kopi.map(a => `<a class="knapp" href="${PDF}/${esc(orgnr)}/${esc(a)}" target="_blank" rel="noopener">Årsregnskap ${esc(a)} (PDF)</a>`).join('')}</div>`, { kilde: d.kilde });
  },

  async roller(orgnr) {
    const d = await api('roller', { orgnr });
    const grupper = (d.grupper || []).map(g => kort(g.gruppe, `<div class="rader">${g.roller.map(x => `<div class="rad enkel"><span class="mut">${esc(x.rolle)}</span><span>${x.person_id ? lenkePerson(x.person_id, x.navn) : x.orgnr ? lenkeSelskap(x.orgnr, x.navn) : esc(x.navn)}${x.fodselsaar ? ` <span class="mut">f. ${esc(x.fodselsaar)}</span>` : ''}${x.avdod ? ' <span class="mut">(død)</span>' : ''}</span></div>`).join('')}</div>`)).join('');
    const fullmakt = (tittel, f) => (f ? kort(tittel, `${f.regel ? `<p><b>${esc(f.regel)}</b></p>` : ''}
      ${f.kan_alene?.length ? `<h3>Kan signere alene</h3><ul class="punkter">${f.kan_alene.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      ${f.personer_med_egen_fullmakt?.length ? `<h3>Har fullmakt</h3><ul class="punkter">${f.personer_med_egen_fullmakt.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      ${f.kombinasjoner?.length ? `<h3>Kan signere sammen</h3><ul class="punkter">${f.kombinasjoner.map(x => `<li>${esc(x.forklaring)}: ${x.personer.map(esc).join(' og ')}</li>`).join('')}</ul>` : ''}`, { merknad: f.merknad }) : '');
    return `<div class="stabel"><div class="rutenett to">${fullmakt('Signatur', d.signatur)}${fullmakt('Prokura', d.prokura)}</div><div class="rutenett to">${grupper}</div>${d.merknad ? `<p class="kilde">${esc(d.merknad)}</p>` : ''}${kilde(d.kilde)}</div>`;
  },

  async eiere(orgnr) {
    const [ei, ko, of] = await Promise.all([api('eiere', { orgnr, antall: 50 }).catch(e => ({ feil: e.message })), api('konsern', { orgnr }).catch(() => null), api('offentlig_eierskap', { orgnr }).catch(() => null)]);
    const aksj = ei.feil ? feilKort(ei.feil) : kort(`Aksjonærer ${ei.aar || ''}`, ei.aksjonaerer?.length ? tabell(ei.aksjonaerer, ['navn', 'type', 'sted', 'aksjer', 'andel_prosent', 'andel_aaret_foer']) : '<p class="tom">Ingen aksjonærer i Aksjonærregisteret.</p>', { kilde: ei.kilde });
    const endelige = ei.endelige_eiere?.length ? kort('Endelige eiere', tabell(ei.endelige_eiere.map(x => ({ ...x, eier_gjennom: (x.eier_gjennom || []).join(' → ') })), ['navn', 'type', 'land', 'andel_prosent', 'eier_gjennom']), { merknad: ei.om_endelige_eiere }) : '';
    const konsern = ko?.i_konsern ? kort('Konsern', liste(ko)) : ko ? kort('Konsern', `<p class="tom">${esc(ko.merknad || 'Ikke del av et konsern.')}</p>`) : '';
    const offentlig = of && (of.statens_andel_prosent || of.kommunenes_andel_prosent) ? kort('Offentlig eierskap', `${liste({ sektor: of.sektor, statens_andel_prosent: of.statens_andel_prosent, kommunenes_andel_prosent: of.kommunenes_andel_prosent })}${of.offentlige_eiere?.length ? tabell(of.offentlige_eiere, ['navn', 'eier', 'sektor', 'andel_prosent']) : ''}`, { merknad: of.om_beregningen, kilde: of.kilde }) : '';
    return `<div class="stabel">${aksj}${endelige}<div class="rutenett to">${konsern}${offentlig}</div></div>`;
  },

  async kunder() {
    return '<div id="ku" class="stabel"></div>';
  },

  async kundekontroll(orgnr) {
    const d = await api('kundekontroll', { orgnr });
    const { forbehold, orgnr: _, kilde: k, lenke, ...resten } = d;
    const deler = Object.entries(resten).map(([nokkel, v]) => (v && typeof v === 'object' ? kort(etikett(nokkel), Array.isArray(v) ? tabell(v) : liste(v)) : kort(etikett(nokkel), `<p>${verdi(nokkel, v)}</p>`))).join('');
    return `<div class="stabel">${forbehold ? `<p class="varsel">${esc(forbehold)}</p>` : ''}${deler}${kilde(k)}</div>`;
  },

  async sanksjoner(orgnr) {
    const d = await api('sanksjonssjekk', { orgnr });
    const { orgnr: _, navn, resultat, antall_navn_sjekket: n, lister, forbehold, kilde: k, ...resten } = d;
    const treff = Object.entries(resten).filter(([, v]) => v && typeof v === 'object').map(([nokkel, v]) => kort(etikett(nokkel), Array.isArray(v) ? tabell(v) : liste(v))).join('');
    return `<div class="stabel">${kort('Sanksjonssjekk', `<p class="stort">${esc(resultat || '')}</p><p class="mut">${nf.format(n || 0)} navn sjekket: selskapet, alle med roller og endelige eiere over 5 %.</p>
      ${lister ? `<p class="mut liten">Listene hentet ${esc(dato(lister.hentet))}: ${Object.entries(lister.antall_oppforinger || {}).map(([l, a]) => `${esc(l)} ${nf.format(a)}`).join(', ')} oppføringer.</p>` : ''}`, { forbehold, kilde: k })}${treff}</div>`;
  },

  async stotte(orgnr) {
    const [st, an] = await Promise.all([api('offentlig_stotte', { orgnr }).catch(e => ({ feil: e.message })), api('anbud', { orgnr, antall: 20 }).catch(e => ({ feil: e.message }))]);
    const stotte = st.feil ? feilKort(st.feil) : kort('Offentlig støtte', st.antall_tildelinger ? `<p class="stort">${nf.format(st.antall_tildelinger)} tildelinger</p>
      ${st.per_aar?.length ? `<h3>Per år</h3>${tabell(st.per_aar, ['aar', 'antall', 'sum_oppgitte_belop'])}` : ''}
      ${st.storste_givere?.length ? `<h3>Største givere</h3>${tabell(st.storste_givere, ['navn', 'antall', 'sum'])}` : ''}
      <h3>Tildelinger</h3>${tabell(st.tildelinger, ['dato', 'belop', 'giver', 'formaal', 'instrument'])}` : '<p class="tom">Ingen tildelinger i Støtteregisteret.</p>', { merknad: st.merknad, kilde: st.kilde });
    const liste_ = Object.entries(an).find(([k, v]) => Array.isArray(v) && typeof v[0] === 'object')?.[1];
    const anbud = an.feil ? feilKort(an.feil) : kort('Offentlige anbud vunnet', an.treff_totalt ? `<p class="stort">${nf.format(an.treff_totalt)} kunngjøringer</p>${tabell(liste_ || [])}` : '<p class="tom">Ingen kontrakter i TED.</p>', { merknad: an.merknad, kilde: an.kilde });
    return `<div class="stabel">${stotte}${anbud}</div>`;
  },

  async endringer(orgnr) {
    const fra = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
    const [e, re] = await Promise.all([api('endringer', { orgnr: [orgnr], fra_dato: fra }).catch(x => ({ feil: x.message })), api('rolleendringer', { orgnr }).catch(() => null)]);
    const sel = e.selskaper?.[0];
    const endr = e.feil ? feilKort(e.feil) : kort('Endringer siste år', sel?.endringer?.length ? `<ul class="tidslinje">${sel.endringer.map(x => `<li><span class="mut">${esc(dato(x.dato))}</span> <span class="merke">${esc(x.kilde)}</span> ${esc(x.hva)}</li>`).join('')}</ul>` : '<p class="tom">Ingen endringer i perioden.</p>', { merknad: e.merknad, kilde: e.kilde });
    const roll = re ? kort('Endringer i roller', re.antall ? tabell(Object.values(re).find(v => Array.isArray(v)) || []) : `<p class="tom">Ingen endringer i rollene siden ${esc(dato(re.historikk_fra))}.</p>`, { merknad: re.merknad, kilde: re.kilde }) : '';
    return `<div class="stabel">${endr}${roll}</div>`;
  },
};

// Fanene som kan endres etter at de er vist (bytte regnskapstype, sortere og bla i kundelisten)
const FANE_ETTER = {
  async regnskap(orgnr, s, boks) {
    const mal = $('#rs-type', boks);
    const vis = async type => {
      mal.innerHTML = laster();
      let d;
      try { d = await api('regnskap', { orgnr, type }); } catch (e) { mal.innerHTML = feilKort(e); return; }
      const aar = [...(d.aar || [])].sort((a, b) => (a.aar > b.aar ? -1 : 1));
      if (!aar.length) { mal.innerHTML = kort('Regnskap', '<p class="tom">Regnskapsregisteret har ingen regnskap her.</p>'); return; }
      const valg = `<div class="bryter" role="group" aria-label="Regnskapstype"><button type="button" data-type="selskap" aria-pressed="${type === 'selskap'}">Selskap</button><button type="button" data-type="konsern" aria-pressed="${type === 'konsern'}">Konsern</button></div>`;
      const tabeller = REGNSKAP.map(([tittel, del, linjer]) => {
        const finnes = linjer.filter(([k]) => aar.some(a => a[del]?.[k] != null));
        if (!finnes.length) return '';
        return kort(tittel, `<div class="tabellboks"><table class="tall"><thead><tr><th scope="col"></th>${aar.map(a => `<th scope="col">${esc(a.aar)}</th>`).join('')}</tr></thead>
          <tbody>${finnes.map(([k, t, sum, prosent]) => `<tr${sum ? ' class="sum"' : ''}><th scope="row">${esc(t)}</th>${aar.map(a => `<td>${a[del]?.[k] == null ? '' : prosent ? pst(a[del][k]) : nf.format(a[del][k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      }).join('');
      mal.innerHTML = `<div class="kort-topp"><span class="mut liten">Beløp i hele ${esc(aar[0].valuta === 'NOK' || !aar[0].valuta ? 'kroner' : aar[0].valuta)}. ${aar.map(a => `${esc(a.aar)}: ${esc(a.revisjon || '')}`).join(', ')}.</span>${valg}</div>${tabeller}${kilde(d.kilde)}`;
      mal.querySelectorAll('[data-type]').forEach(b => (b.onclick = () => vis(b.dataset.type)));
    };
    vis('selskap');
  },
  async kunder(orgnr, s, boks) {
    const mal = $('#ku', boks);
    let side = 0, sortering = 'storst_omsetning';
    const vis = async () => {
      mal.innerHTML = laster('Henter kundene …');
      let d;
      try { d = await api('regnskapsforer_kunder', { orgnr, sortering, antall: 25, side }); } catch (e) { mal.innerHTML = feilKort(e); return; }
      const fordeling = (tittel, rader, felt) => (rader?.length ? `<div><h3>${tittel}</h3>${rader.slice(0, 6).map(r => stolpe(esc(r[felt]), nf.format(r.antall), (r.antall / d.antall_kunder) * 100)).join('')}</div>` : '');
      const sider = d.flere ? `<div class="bla">${side > 0 ? '<button type="button" class="knapp liten" data-side="-1">← Forrige</button>' : ''}<span class="mut liten">${esc(d.flere)}</span>${/Bruk side/.test(d.flere) ? '<button type="button" class="knapp liten" data-side="1">Neste →</button>' : ''}</div>` : '';
      mal.innerHTML = `${kort(`Kunder som ${d.byraa?.rolle || 'regnskapsfører'}`, `<p class="stort">${nf.format(d.antall_kunder || 0)}</p>
        ${d.konkurs_eller_avvikling ? `<p class="mut">${nf.format(d.konkurs_eller_avvikling)} av kundene er konkurs eller under avvikling.</p>` : ''}
        <div class="rutenett tre">${fordeling('Selskapsform', d.fordeling?.organisasjonsform, 'form')}${fordeling('Bransje', d.fordeling?.bransje, 'bransje')}${fordeling('Kommune', d.fordeling?.kommune, 'kommune')}</div>`, { merknad: d.merknad, kilde: d.kilde })}
        <section class="kort"><div class="kort-topp"><h2>Kundelisten</h2><label class="velg">Sorter <select id="ku-sort">
          <option value="storst_omsetning">Størst omsetning</option><option value="flest_ansatte">Flest ansatte</option><option value="nyeste">Sist registrert</option><option value="navn">Navn</option></select></label></div>
          ${tabell(d.kunder, ['navn', 'form', 'kommune', 'bransje', 'ansatte', 'omsetning', 'omsetning_aar'])}${sider}${d.sortering ? `<p class="kilde">${esc(d.sortering)}</p>` : ''}</section>`;
      $('#ku-sort').value = sortering;
      $('#ku-sort').onchange = e => { sortering = e.target.value; side = 0; vis(); };
      mal.querySelectorAll('[data-side]').forEach(b => (b.onclick = () => { side = Math.max(0, side + +b.dataset.side); vis(); }));
    };
    vis();
  },
};

// ---------- Verktøysidene ----------
const BRANSJER = {
  A: 'Jordbruk, skogbruk og fiske', B: 'Bergverk og utvinning', C: 'Industri', D: 'Kraftforsyning', E: 'Vann, avløp og renovasjon',
  F: 'Bygg og anlegg', G: 'Varehandel', H: 'Transport og lagring', I: 'Overnatting og servering', J: 'Informasjon og kommunikasjon',
  K: 'Finans og forsikring', L: 'Eiendom', M: 'Faglig og teknisk tjenesteyting', N: 'Forretningsmessig tjenesteyting',
  O: 'Offentlig administrasjon', P: 'Undervisning', Q: 'Helse og sosial', R: 'Kultur og fritid', S: 'Annen tjenesteyting',
};
const FYLKER = ['Oslo', 'Akershus', 'Østfold', 'Buskerud', 'Vestfold', 'Telemark', 'Agder', 'Rogaland', 'Vestland', 'Møre og Romsdal', 'Trøndelag', 'Nordland', 'Troms', 'Finnmark', 'Innlandet'];
const FORMER = [['AS', 'Aksjeselskap'], ['ASA', 'Allmennaksjeselskap'], ['ENK', 'Enkeltpersonforetak'], ['NUF', 'Utenlandsk foretak'], ['ANS', 'Ansvarlig selskap'],
  ['DA', 'Delt ansvar'], ['SA', 'Samvirkeforetak'], ['STI', 'Stiftelse'], ['FLI', 'Forening, lag eller innretning'], ['BRL', 'Borettslag'], ['ESEK', 'Eierseksjonssameie']];
const valg = (navn, liste, tom = 'Alle') => `<select name="${navn}">${tom === null ? '' : `<option value="">${esc(tom)}</option>`}${liste.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('')}</select>`;
const felt = (etikett_, innhold) => `<label class="sfelt"><span>${esc(etikett_)}</span>${innhold}</label>`;
// Fødselsår: et vanlig tekstfelt med tall-tastatur, uten pilene i tallfelt
const aarfelt = (navn, ph = '') => `<input type="text" name="${navn}" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" placeholder="${esc(ph)}">`;
// Faste valg for beløp, ansatte og år, de samme som i segmenteringen på kløver.com
const KR_VALG = [[1e5, '100 000 kr'], [5e5, '500 000 kr'], [1e6, '1 mill.'], [5e6, '5 mill.'], [1e7, '10 mill.'], [5e7, '50 mill.'], [1e8, '100 mill.'], [5e8, '500 mill.'], [1e9, '1 mrd.'], [1e10, '10 mrd.']];
const RES_VALG = [[-1e8, 'Minus 100 mill.'], [-1e7, 'Minus 10 mill.'], [-1e6, 'Minus 1 mill.'], [0, '0 kr'], [1e6, '1 mill.'], [1e7, '10 mill.'], [1e8, '100 mill.'], [1e9, '1 mrd.']];
const ANS_VALG = [0, 1, 5, 10, 20, 50, 100, 250, 500, 1000].map(n => [n, nf.format(n)]);
const AAR_VALG = [...Array.from({ length: new Date().getFullYear() - 1999 }, (_, i) => String(new Date().getFullYear() - i)), '1990', '1980', '1970', '1960', '1950', '1900'].map(y => [y, y]);
const fraTil = (etikett_, navn, liste) => felt(`${etikett_} fra`, valg(`min_${navn}`, liste, 'Ingen grense')) + felt(`${etikett_} til`, valg(`maks_${navn}`, liste, 'Ingen grense'));
const tekstfelt = (navn, ph = '', krav = false) => `<input type="text" name="${navn}" placeholder="${esc(ph)}"${krav ? ' required' : ''}>`;
const datofelt = navn => `<input type="date" name="${navn}">`;
const sidehode = (tittel, ingress) => `<div class="stabel liten-gap"><h1>${esc(tittel)}</h1>${ingress ? `<p class="mut">${esc(ingress)}</p>` : ''}</div>`;
function lesSkjema(f) {
  const o = {};
  for (const el of f.elements) {
    if (!el.name) continue;
    if (el.type === 'checkbox') { if (el.checked) o[el.name] = true; } else if (el.value.trim() !== '') o[el.name] = el.value.trim();
  }
  return o;
}
function fyllSkjema(f, o) {
  for (const el of f.elements) {
    if (!el.name) continue;
    if (el.type === 'checkbox') el.checked = !!o[el.name]; else el.value = o[el.name] ?? '';
  }
}
const listeAv = v => String(v || '').split(',').map(x => x.trim()).filter(Boolean);
// Knapper for å bla mellom sidene i et resultat
const blaKnapper = (side, sider) => (sider > 1 ? `<div class="bla">${side > 0 ? '<button type="button" class="knapp liten" data-bla="-1">← Forrige</button>' : ''}<span class="mut liten">Side ${side + 1} av ${nf.format(sider)}</span>${side + 1 < sider ? '<button type="button" class="knapp liten" data-bla="1">Neste →</button>' : ''}</div>` : '');

// Lagrede segmenter (/api/segmenter i mcp/src/dashboard.js)
async function segApi(body) {
  const r = await fetch('/api/segmenter', body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  if (r.status === 401) { visInnlogging(); throw new Error('Du er logget ut.'); }
  const d = await r.json().catch(() => ({ feil: 'Uventet svar fra Kløver.' }));
  if (!r.ok) throw new Error(d.feil || 'Noe gikk galt.');
  return d.segmenter || [];
}
// Skjemaet om til argumentene til segmentering (samme som i Claude)
function segArgs(o) {
  const a = {};
  if (o.bransje) a.bransje = [o.bransje];
  if (o.naeringskode) a.naeringskode = listeAv(o.naeringskode);
  if (o.fylke) a.fylke = [o.fylke];
  if (o.kommune) a.kommune = listeAv(o.kommune);
  if (o.form) a.form = [o.form];
  for (const k of ['min_ansatte', 'maks_ansatte', 'min_omsetning', 'maks_omsetning', 'min_driftsresultat', 'maks_driftsresultat']) if (o[k] != null && isFinite(+o[k])) a[k] = Math.trunc(+o[k]);
  for (const k of ['stiftet_fra', 'stiftet_til']) if (/^\d{4}$/.test(o[k] || '')) a[k] = o[k];
  for (const k of ['har_telefon', 'har_epost', 'har_nettside', 'har_postadresse', 'bare_med_regnskap']) if (o[k]) a[k] = true;
  if (o.status) a.status = o.status;
  if (o.sorter) a.sorter = o.sorter;
  return a;
}

const VERKTOY = {
  async segmentering() {
    document.title = 'Segmentering – Kløver Dashboard';
    $('#vis').innerHTML = `<div class="stabel">${sidehode('Segmentering', 'Finn alle virksomheter som passer filtrene, blant alle hovedenhetene i Enhetsregisteret. Lagre filtrene du bruker ofte.')}
      <div class="rutenett seg">
        <form class="kort skjema" id="seg-f">
          <div class="skjema-rad">
            ${felt('Bransje', valg('bransje', Object.entries(BRANSJER).map(([k, v]) => [k, `${k} ${v}`])))}
            ${felt('Næringskode', tekstfelt('naeringskode', 'For eksempel 56.1 eller 62'))}
            ${felt('Fylke', valg('fylke', FYLKER.map(f => [f, f]), 'Hele landet'))}
            ${felt('Kommune', tekstfelt('kommune', 'For eksempel Bergen'))}
            ${felt('Selskapsform', valg('form', FORMER.map(([k, t]) => [k, `${k} ${t}`])))}
            ${felt('Status', valg('status', [['alle', 'Alle'], ['konkurs_eller_avvikling', 'Konkurs eller avvikling']], 'Aktive'))}
            ${fraTil('Ansatte', 'ansatte', ANS_VALG)}
            ${fraTil('Omsetning', 'omsetning', KR_VALG)}
            ${fraTil('Driftsresultat', 'driftsresultat', RES_VALG)}
            ${felt('Stiftet fra', valg('stiftet_fra', AAR_VALG, 'Ingen grense'))}${felt('Stiftet til', valg('stiftet_til', AAR_VALG, 'Ingen grense'))}
            ${felt('Sorter', valg('sorter', [['driftsresultat', 'Størst driftsresultat'], ['ansatte', 'Flest ansatte'], ['nyeste', 'Nyeste'], ['navn', 'Navn']], 'Størst omsetning'))}
          </div>
          <fieldset class="avkrysning"><legend>Bare de som har</legend>
            ${[['har_telefon', 'Telefon'], ['har_epost', 'E-post'], ['har_nettside', 'Nettside'], ['har_postadresse', 'Postadresse'], ['bare_med_regnskap', 'Regnskap']]
              .map(([n, t]) => `<label class="chip"><input type="checkbox" class="sr" name="${n}">${t}</label>`).join('')}
          </fieldset>
          <div class="knapper"><button type="submit" class="knapp svart">Søk</button><button type="button" class="knapp" id="seg-null">Nullstill</button></div>
        </form>
        <aside id="seg-lagret">${laster()}</aside>
      </div>
      <div id="seg-res"></div></div>`;
    const f = $('#seg-f'), res = $('#seg-res'), lagret = $('#seg-lagret');
    let side = 0, filter = {};
    const visLagret = liste => {
      lagret.innerHTML = kort('Lagrede segmenter', liste.length ? `<div class="rader">${liste.map(x => `<div class="rad enkel"><button type="button" class="lenke" data-bruk="${esc(x.id)}">${esc(x.navn)}</button><button type="button" class="knapp liten" data-slett="${esc(x.id)}" aria-label="Slett ${esc(x.navn)}">Slett</button></div>`).join('')}</div>`
        : '<p class="tom">Ingen ennå. Søk, og trykk «Lagre segmentet» over treffene.</p>');
      lagret.onclick = async e => {
        const bruk = e.target.closest('[data-bruk]'), slett = e.target.closest('[data-slett]');
        if (bruk) { const x = liste.find(y => y.id === bruk.dataset.bruk); if (x) { fyllSkjema(f, x.filter); filter = x.filter; side = 0; kjor(); } }
        if (slett) { slett.disabled = true; visLagret(await segApi({ slett: slett.dataset.slett }).catch(() => liste)); }
      };
    };
    segApi().then(visLagret).catch(e => { lagret.innerHTML = feilKort(e); });
    const kjor = async () => {
      res.innerHTML = laster('Søker …');
      let d;
      try { d = await api('segmentering', { ...segArgs(filter), antall: 25, side }); } catch (e) { res.innerHTML = feilKort(e); return; }
      const rader = (d.virksomheter || []).map(v => ({ navn: v.navn, orgnr: v.orgnr, form: v.form, kommune: v.kommune, naeringskode: v.naeringskode, ansatte: v.ansatte,
        omsetning: v.siste_regnskap?.omsetning, driftsresultat: v.siste_regnskap?.driftsresultat, har_registrert: (v.har_registrert || []).join(', '), status: v.status }));
      const antall = typeof d.treff_totalt === 'number' ? nf.format(d.treff_totalt) : String(d.treff_totalt || 0);
      res.innerHTML = `<section class="kort"><div class="kort-topp"><h2>${esc(antall)} treff</h2>
          <form class="lagre" id="seg-lagre"><label class="sr" for="seg-navn">Navn på segmentet</label><input id="seg-navn" type="text" maxlength="80" placeholder="Navn på segmentet" required><button type="submit" class="knapp liten">Lagre segmentet</button></form></div>
        ${tabell(rader, ['navn', 'form', 'kommune', 'naeringskode', 'ansatte', 'omsetning', 'driftsresultat', 'har_registrert', ...(filter.status ? ['status'] : [])])}
        ${blaKnapper(d.side || 0, d.sider || 0)}${d.merknad ? `<p class="kilde">${esc(d.merknad)}</p>` : ''}${kilde(d.kilde)}</section>`;
      res.querySelectorAll('[data-bla]').forEach(b => (b.onclick = () => { side += +b.dataset.bla; kjor(); window.scrollTo(0, res.offsetTop - 20); }));
      $('#seg-lagre').onsubmit = async e => {
        e.preventDefault();
        const navn = $('#seg-navn').value.trim();
        if (!navn) return;
        try { visLagret(await segApi({ navn, filter })); $('#seg-navn').value = ''; $('#seg-navn').placeholder = 'Lagret'; } catch (x) { alert(x.message); }
      };
    };
    f.onsubmit = e => { e.preventDefault(); filter = lesSkjema(f); side = 0; kjor(); };
    $('#seg-null').onclick = () => { f.reset(); filter = {}; res.innerHTML = ''; };
  },

  async kundekontroll(mitt, orgnr) {
    document.title = 'Kundekontroll – Kløver Dashboard';
    $('#vis').innerHTML = `<div class="stabel">${sidehode('Kundekontroll', 'Grunnlaget for kundekontroll (KYC og hvitvasking) av et selskap i ett oppslag: grunndata, ledelse, eiere over 5 og 25 %, konsern, offentlig eierskap, siste regnskap og sanksjonssjekk.')}
      <form class="kort skjema rad-skjema" id="kk-f">${felt('Selskap', tekstfelt('q', 'Navn eller organisasjonsnummer', true))}<button type="submit" class="knapp svart">Finn selskapet</button></form>
      <div id="kk-res"></div></div>`;
    const res = $('#kk-res');
    $('#kk-f').onsubmit = async e => {
      e.preventDefault();
      const q = lesSkjema(e.target).q || '';
      res.innerHTML = laster('Søker …');
      const d = await api('sok_selskap', { navn: /^\d[\d\s]{8,10}$/.test(q) ? q.replace(/\s/g, '') : q, antall: 10 }).catch(x => ({ feil: x.message }));
      if (d.feil) { res.innerHTML = feilKort(d.feil); return; }
      if (d.selskaper?.length === 1) { location.hash = `#/kundekontroll/${d.selskaper[0].orgnr}`; return; }
      res.innerHTML = kort('Velg selskapet', d.selskaper?.length ? `<div class="rader">${d.selskaper.map(x => `<a class="rad" href="#/kundekontroll/${esc(x.orgnr)}"><span class="av">${esc(initialer(x.navn))}</span><span class="t"><b>${esc(x.navn)}</b><span class="s">${[orgnrTekst(x.orgnr), x.form, x.kommune, x.status].filter(Boolean).map(esc).join(' · ')}</span></span></a>`).join('')}</div>` : `<p class="tom">Ingen treff på «${esc(q)}».</p>`);
    };
    if (/^\d{9}$/.test(orgnr || '')) {
      res.innerHTML = laster('Henter grunnlaget …');
      try {
        const [s, html] = await Promise.all([api('selskap', { orgnr }), FANE.kundekontroll(orgnr)]);
        if (gjeldende(mitt)) res.innerHTML = `<div class="stabel"><div class="kort-topp"><h2>${esc(s.navn)} <span class="mut">${esc(orgnrTekst(orgnr))}</span></h2><a class="knapp liten" href="#/selskap/${esc(orgnr)}">Åpne selskapet</a></div>${html}</div>`;
      } catch (x) { if (gjeldende(mitt)) res.innerHTML = feilKort(x); }
    }
  },

  async sanksjonssjekk() {
    document.title = 'Sanksjonssjekk – Kløver Dashboard';
    $('#vis').innerHTML = `<div class="stabel">${sidehode('Sanksjonssjekk', 'Sjekk et navn mot sanksjonslistene til EU (som også har FNs sanksjoner), Storbritannia og USA. For et selskap med alle roller og eiere: åpne selskapet og fanen Sanksjoner.')}
      <form class="kort skjema" id="sk-f"><div class="skjema-rad">${felt('Navn', tekstfelt('navn', 'Person eller selskap', true))}${felt('Fødselsår', aarfelt('fodselsaar', 'Gjør sjekken sikrere'))}
        ${felt('Type', valg('type', [['person', 'Person'], ['selskap', 'Selskap']], 'Begge'))}</div>
        <div class="knapper"><button type="submit" class="knapp svart">Sjekk navnet</button></div></form>
      <div id="sk-res"></div></div>`;
    $('#sk-f').onsubmit = async e => {
      e.preventDefault();
      const o = lesSkjema(e.target), res = $('#sk-res');
      res.innerHTML = laster('Sjekker …');
      let d;
      try { d = await api('sanksjonssjekk', { navn: o.navn, ...(o.fodselsaar ? { fodselsaar: +o.fodselsaar } : {}), ...(o.type ? { type: o.type } : {}) }); } catch (x) { res.innerHTML = feilKort(x); return; }
      res.innerHTML = kort(d.resultat || 'Resultat', `${d.treff?.length ? tabell(d.treff, ['navn_paa_listen', 'styrke', 'liste', 'type', 'fodt', 'program', 'oppfort']) : '<p class="tom">Ingen navnetreff.</p>'}
        ${d.lister ? `<p class="mut liten">Listene hentet ${esc(dato(d.lister.hentet))}: ${Object.entries(d.lister.antall_oppforinger || {}).map(([l, a]) => `${esc(l)} ${nf.format(a)}`).join(', ')} oppføringer.</p>` : ''}`, { forbehold: d.forbehold, kilde: d.kilde });
    };
  },

  async regnskapsforere() {
    document.title = 'Regnskapsførere – Kløver Dashboard';
    $('#vis').innerHTML = `<div class="stabel">${sidehode('Regnskapsførere og revisorer', 'Byråene med flest kunder i Enhetsregisteret. Avgrens til kunder i en kommune, en bransje eller en selskapsform, eller til byråer i en kommune.')}
      <form class="kort skjema" id="rf-f"><div class="skjema-rad">
        ${felt('Rolle', valg('rolle', [['regnskapsforer', 'Regnskapsfører'], ['revisor', 'Revisor']], null))}
        ${felt('Kundenes kommune', tekstfelt('kommune', 'For eksempel Bodø'))}${felt('Kundenes næringskode', tekstfelt('naeringskode', 'For eksempel 62'))}
        ${felt('Kundenes selskapsform', valg('organisasjonsform', FORMER.map(([k, t]) => [k, `${k} ${t}`])))}${felt('Byråets kommune', tekstfelt('byraa_kommune', 'For eksempel Oslo'))}
        ${felt('Antall', valg('antall', [['20', '20'], ['50', '50']], null))}</div>
        <div class="knapper"><button type="submit" class="knapp svart">Vis byråene</button></div></form>
      <div id="rf-res"></div></div>`;
    const kjor = async o => {
      const res = $('#rf-res');
      res.innerHTML = laster();
      let d;
      try { d = await api('storste_regnskapsforere', { ...o, antall: +(o.antall || 20) }); } catch (x) { res.innerHTML = feilKort(x); return; }
      const rader = d.byraaer || [];
      res.innerHTML = kort(`${nf.format(d.antall_byraaer || 0)} byråer, ${nf.format(d.kundeforhold_totalt || 0)} kundeforhold`, `<div class="tabellboks"><table><thead><tr><th scope="col">Plass</th><th scope="col">Byrå</th><th scope="col">Kommune</th><th scope="col">Godkjenning</th><th scope="col">Kunder</th></tr></thead>
        <tbody>${rader.map(b => `<tr><td>${nf.format(b.plass)}</td><td><a href="#/selskap/${esc(b.orgnr)}/kunder">${esc(b.navn)}</a></td><td>${esc(b.kommune || '')}</td><td>${esc(b.godkjenning || '')}</td><td>${nf.format(b.kunder || 0)}</td></tr>`).join('')}</tbody></table></div>`, { merknad: d.merknad, kilde: d.kilde });
    };
    $('#rf-f').onsubmit = e => { e.preventDefault(); kjor(lesSkjema(e.target)); };
    kjor({ rolle: 'regnskapsforer' });
  },

  async nyetableringer() {
    document.title = 'Nyetableringer og avviklinger – Kløver Dashboard';
    $('#vis').innerHTML = `<div class="stabel">${sidehode('Nyetableringer og avviklinger', 'Nye selskaper, konkurser, avviklinger og slettede enheter i en periode, fra Enhetsregisteret.')}
      <form class="kort skjema" id="ny-f"><div class="skjema-rad">
        ${felt('Hva', valg('type', [['nye', 'Nye selskaper'], ['konkurser', 'Konkurser'], ['avvikling', 'Frivillig avvikling'], ['tvangsavvikling', 'Tvangsavvikling'], ['slettet', 'Slettet']], null))}
        ${felt('Fra', datofelt('fra_dato'))}${felt('Til', datofelt('til_dato'))}
        ${felt('Kommune', tekstfelt('kommune', 'For eksempel Tromsø'))}${felt('Næringskode', tekstfelt('naeringskode', 'For eksempel 56'))}
        ${felt('Selskapsform', valg('organisasjonsform', FORMER.map(([k, t]) => [k, `${k} ${t}`])))}</div>
        <p class="mut liten">Uten datoer vises de siste 30 dagene.</p>
        <div class="knapper"><button type="submit" class="knapp svart">Vis</button></div></form>
      <div id="ny-res"></div></div>`;
    let o = { type: 'nye' }, side = 0;
    const kjor = async () => {
      const res = $('#ny-res');
      res.innerHTML = laster();
      let d;
      try { d = await api('nyetableringer_og_avviklinger', { ...o, antall: 50, side }); } catch (x) { res.innerHTML = feilKort(x); return; }
      const sider = Math.ceil((d.treff_totalt || 0) / 50);
      res.innerHTML = kort(`${nf.format(d.treff_totalt || 0)} treff${d.periode ? ` fra ${dato(d.periode.fra)} til ${dato(d.periode.til)}` : ''}`,
        `${tabell(d.selskaper, ['dato', 'navn', 'form', 'kommune', 'naering', 'ansatte', 'stiftet'])}${blaKnapper(side, sider)}`, { merknad: d.merknad, kilde: d.kilde });
      res.querySelectorAll('[data-bla]').forEach(b => (b.onclick = () => { side += +b.dataset.bla; kjor(); }));
    };
    $('#ny-f').onsubmit = e => { e.preventDefault(); o = lesSkjema(e.target); side = 0; kjor(); };
    kjor();
  },

  async bransjetall() {
    document.title = 'Bransjetall – Kløver Dashboard';
    $('#vis').innerHTML = `<div class="stabel">${sidehode('Bransjetall fra SSB', 'Offisiell statistikk for en hel bransje: antall foretak, sysselsatte og omsetning, og hovedtallene for de siste årene. Kan også gi tall for ett fylke.')}
      <form class="kort skjema" id="br-f"><div class="skjema-rad">${felt('Næringskode', tekstfelt('naeringskode', 'For eksempel 62, 56.101 eller bokstaven F', true))}
        ${felt('Fylke', valg('fylke', FYLKER.map(f => [f, f]), 'Hele landet'))}</div>
        <div class="knapper"><button type="submit" class="knapp svart">Vis bransjetall</button></div></form>
      <div id="br-res"></div></div>`;
    $('#br-f').onsubmit = async e => {
      e.preventDefault();
      const o = lesSkjema(e.target), res = $('#br-res');
      res.innerHTML = laster();
      let d;
      try { d = await api('bransjetall_ssb', o); } catch (x) { res.innerHTML = feilKort(x); return; }
      const h = d.hovedtall, fy = d.fylke, mill = '<p class="mut liten">Beløp i millioner kroner.</p>';
      const kol = rader => [...new Set((rader || []).flatMap(r => Object.keys(r)))];
      res.innerHTML = `<div class="stabel">
        ${d.siste_aar_foreloepig?.length ? kort('Siste år, foreløpige tall', `${tabell(d.siste_aar_foreloepig, ['aar', 'kode', 'bransje', 'foretak', 'sysselsatte', 'netto_omsetning_mill_kr'])}${mill}`) : ''}
        ${h?.aar?.length ? kort(`Hovedtall: ${h.bransje} (${h.standard} ${h.kode})`, `${tabell(h.aar, kol(h.aar))}<p class="mut liten">Beløp i millioner kroner.${h.oppdatert ? ` Oppdatert ${esc(dato(h.oppdatert))}.` : ''}</p>`) : ''}
        ${fy ? kort(`${fy.fylke}: ${fy.bransje} (${fy.standard} ${fy.kode})`, `${tabell([fy], ['aar', 'bedrifter', 'sysselsatte', 'omsetning_mill_kr', 'lonn_mill_kr'])}${mill}`) : ''}
        ${!d.siste_aar_foreloepig?.length && !h && !fy ? '<div class="kort"><p class="tom">Fant ingen tall for næringskoden.</p></div>' : ''}
        ${d.merknad ? `<p class="kilde">${esc(d.merknad)}</p>` : ''}${kilde(d.kilde)}</div>`;
    };
  },
};

// ---------- Personen ----------
async function visPerson(id, mitt) {
  const vis = $('#vis');
  vis.innerHTML = laster('Henter personen …');
  let d;
  try { d = await api('eierskap', { id }); } catch (e) { if (gjeldende(mitt)) vis.innerHTML = feilKort(e); return; }
  if (!gjeldende(mitt)) return;
  const p = d.eier || {};
  document.title = `${p.navn} – Kløver Dashboard`;
  const eierskap = (d.selskaper || []).slice(0, 50).map(x => `<a class="rad" href="#/selskap/${esc(x.orgnr)}"><span class="av">${esc(initialer(x.navn))}</span><span class="t"><b>${esc(x.navn)}</b><span class="s">${esc(x.eierform)}</span></span><b>${pst(x.reell_andel_prosent)}</b></a>`).join('');
  vis.innerHTML = `<div class="stabel">
    <nav class="sti" aria-label="Brødsmuler"><a href="#/">Oversikt</a> / <span>${esc(p.navn)}</span></nav>
    <h1>${esc(p.navn)}</h1>
    <div class="chips">${p.fodselsaar ? `<span>Født ${esc(p.fodselsaar)}</span>` : ''}${p.sted ? `<span>${esc(p.sted)}</span>` : ''}${p.land ? `<span>${esc(p.land)}</span>` : ''}<span>Eier i ${nf.format(d.antall_selskaper_totalt || 0)} selskaper</span></div>
    <div class="rutenett to">${kort(`Eierskap ${d.aar || ''}`, eierskap ? `<div class="rader">${eierskap}</div>${d.flere ? `<p class="kilde">${esc(d.flere)}</p>` : ''}` : '<p class="tom">Ingen eierskap.</p>', { merknad: d.regel, kilde: d.kilde })}
      <div id="verv">${p.fodselsaar ? laster('Henter vervene …') : ''}</div></div>
  </div>`;
  if (!p.fodselsaar) return;
  const v = await api('verv', { navn: p.navn, fodselsaar: +p.fodselsaar }).catch(() => null);
  if (!gjeldende(mitt) || !$('#verv')) return;
  const verv = v?.verv?.length ? v.verv.map(x => `<a class="rad" href="#/selskap/${esc(x.orgnr)}"><span class="av">${esc(initialer(x.selskap))}</span><span class="t"><b>${esc(x.selskap)}</b><span class="s">${[x.rolle, x.form, x.kommune, x.status].filter(Boolean).map(esc).join(' · ')}</span></span></a>`).join('') : '';
  const nettverk = v?.nettverk?.length ? `<h3>Sitter oftest sammen med</h3><ul class="punkter">${v.nettverk.slice(0, 8).map(x => `<li>${esc(x.navn)}${x.fodselsaar ? ` <span class="mut">f. ${esc(x.fodselsaar)}</span>` : ''}: ${nf.format(x.felles_selskaper)} selskaper</li>`).join('')}</ul>` : '';
  $('#verv').innerHTML = kort(`Verv${v?.antall_verv ? ` (${nf.format(v.antall_verv)})` : ''}`, verv ? `<div class="rader">${verv}</div>${nettverk}` : `<p class="tom">${esc(v?.merknad || 'Fant ingen verv.')}</p>`, { kilde: v?.kilde });
}

// ---------- Start ----------
(async function start() {
  const q = new URLSearchParams(location.search);
  const feil = q.get('feil');
  if (feil) history.replaceState(null, '', '/' + location.hash);
  const r = await fetch('/api/meg').catch(() => null);
  if (!r) { app.innerHTML = '<p class="laster">Fikk ikke kontakt med Kløver. Prøv igjen om litt.</p>'; return; }
  if (r.status === 401) { const d = await r.json().catch(() => ({})); visInnlogging(FEIL[feil] || d.feil); return; }
  visRamme(await r.json());
  try {
    const til = sessionStorage.getItem('kd-til');
    sessionStorage.removeItem('kd-til');
    if (til && /^#\/(selskap|person|overvaking)/.test(til) && !location.hash.replace(/^#\/?/, '')) history.replaceState(null, '', '/' + til);
  } catch { /* privat modus */ }
  window.addEventListener('hashchange', rute);
  rute();
})();
