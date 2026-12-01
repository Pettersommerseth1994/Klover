// Kløver Dashboard. Henter alt fra /api/ (mcp/src/dashboard.js), de samme funksjonene som i Claude Kløver Connector.
// Adresser: #/ oversikt, #/overvaking, #/selskap/<orgnr>/<fane>, #/person/<id>.
// Sikkerhetsreglene (_headers) tillater ingen innebygde stiler, så stolper tegnes med SVG og <progress>, ikke style="…".
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const nf = new Intl.NumberFormat('nb-NO');
const nf1 = new Intl.NumberFormat('nb-NO', { maximumFractionDigits: 1 });
const app = $('#app');
const KJOP = 'https://xn--klver-wua.com/#/claude';
const NETTSIDE = 'https://xn--klver-wua.com';
const PDF = 'https://data.brreg.no/regnskapsregisteret/regnskap/aarsregnskap/kopi';
const LOGO = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M8.5 2a6.5 6.5 0 0 1 6.5 6.5V15H8.5a6.5 6.5 0 1 1 0-13zM23.5 2a6.5 6.5 0 1 1 0 13H17V8.5A6.5 6.5 0 0 1 23.5 2zM8.5 17H15v6.5A6.5 6.5 0 1 1 8.5 17zM17 17h6.5a6.5 6.5 0 1 1-6.5 6.5z"/></svg>';
const HAKE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>';
const SOK = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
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
};
const SKJUL = new Set(['lenke', 'kilde', 'person_id', 'verv_id', 'id', 'giver_orgnr', 'forbehold', 'merknad']);
const etikett = k => ETIKETT[k] || (k.charAt(0).toUpperCase() + k.slice(1)).replace(/_prosent$/, '').replace(/_/g, ' ');
const BELOP = /(belop|^sum|omsetning$|driftsinntekter|aarsresultat|egenkapital$|eiendeler|kapital$)/;
function verdi(k, v, rad = {}) {
  if (v == null || v === '') return '';
  if (typeof v === 'boolean') return v ? 'Ja' : 'Nei';
  if (typeof v === 'number') return /prosent|^andel/.test(k) ? pst(v) : BELOP.test(k) ? kr(v) : nf.format(v);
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
          <div class="kjop-pris"><b>160 kr</b><span>i måneden</span></div>
          <p>Ett abonnement gir deg både dashboardet og Claude Kløver Connector.</p>
          <ul>
            <li>${HAKE}Ingen binding. Si opp når du vil</li>
            <li>${HAKE}Samme e-post begge steder</li>
          </ul>
          <a class="knapp stor" href="${KJOP}">Kjøp abonnement →</a>
        </div>
        <p class="mut liten">Ved å logge inn godtar du <a href="${NETTSIDE}/#/vilkar">vilkår for bruk</a> og <a href="${NETTSIDE}/#/personvern">personvernerklæringen</a>.</p>
      </div>
    </main>
  </div>`;
  // Siden man ville til (for eksempel et selskap fra kløver.com) huskes gjennom innloggingen hos Shopify
  $('.knapp.gul', app).addEventListener('click', () => {
    try { if (/^#\/(selskap|person|overvaking)/.test(location.hash)) sessionStorage.setItem('kd-til', location.hash); } catch { /* privat modus */ }
  });
}

// ---------- Rammen: meny og søk ----------
function visRamme(meg) {
  app.innerHTML = `<div class="ramme">
    <aside class="meny">
      <a class="logo" href="#/">${LOGO}Kløver <span class="merke">Dashboard</span></a>
      <nav aria-label="Dashboard">
        <a href="#/" data-meny="oversikt">Oversikt</a>
        <a href="#/overvaking" data-meny="overvaking">Overvåking</a>
        <span>Segmentering <small>Kommer</small></span>
        <span>Kundekontroll <small>Kommer</small></span>
        <span>Sanksjonssjekk <small>Kommer</small></span>
        <span>Regnskapsførere <small>Kommer</small></span>
      </nav>
      <div class="meny-bunn">
        ${meg.epost ? `<span class="epost">${esc(meg.epost)}</span>` : ''}
        <button type="button" id="ut">Logg ut</button>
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
  $('#ut').addEventListener('click', async () => {
    await fetch('/api/ut', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => {});
    minne.clear();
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
  const meny = deler[0] === 'overvaking' ? 'overvaking' : !deler.length ? 'oversikt' : '';
  document.querySelectorAll('[data-meny]').forEach(a => (a.dataset.meny === meny ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  window.scrollTo(0, 0);
  if (deler[0] === 'selskap' && /^\d{9}$/.test(deler[1] || '')) await visSelskap(deler[1], deler[2] || 'oversikt', mitt);
  else if (deler[0] === 'person' && deler[1]) await visPerson(deler[1], mitt);
  else if (deler[0] === 'overvaking') await visOvervaking(mitt);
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
