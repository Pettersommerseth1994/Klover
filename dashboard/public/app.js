// Kløver Dashboard. Henter alt fra /api/ (mcp/src/dashboard.js), de samme funksjonene som i Claude Kløver Connector.
// Fase 1: innlogging, søk etter selskaper og personer, et enkelt selskapskort og utlogging.
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const nf = new Intl.NumberFormat('nb-NO');
const app = $('#app');
const KJOP = 'https://xn--klver-wua.com/#/claude';
const LOGO = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M8.5 2a6.5 6.5 0 0 1 6.5 6.5V15H8.5a6.5 6.5 0 1 1 0-13zM23.5 2a6.5 6.5 0 1 1 0 13H17V8.5A6.5 6.5 0 0 1 23.5 2zM8.5 17H15v6.5A6.5 6.5 0 1 1 8.5 17zM17 17h6.5a6.5 6.5 0 1 1-6.5 6.5z"/></svg>';
const HAKE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>';
const SOK = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
const initialer = navn => String(navn || '').split(/\s+/).filter(w => /^[A-Za-zÆØÅæøå]/.test(w)).slice(0, 2).map(w => w[0]).join('').toUpperCase();
const orgnrTekst = o => String(o || '').replace(/^(\d{3})(\d{3})(\d{3})$/, '$1 $2 $3');

// Meldinger når innloggingen ikke gikk (/api/tilbake sender ?feil=)
const FEIL = {
  abonnement: 'Fant ikke et aktivt abonnement på e-posten du logget inn med. Logg inn med e-posten du kjøpte med, eller kjøp et abonnement.',
  avbrutt: 'Innloggingen ble avbrutt.',
  utlopt: 'Innloggingen tok for lang tid, eller ble startet i en annen nettleser. Prøv igjen.',
  shopify: 'Vi fikk ikke kontakt med Shopify. Prøv igjen om litt.',
  grense: 'For mange forsøk. Vent et minutt og prøv igjen.',
  'ikke-klar': 'Innloggingen er ikke klar ennå.',
};

// Kaller en funksjon i API-et. Er økten borte, vises innloggingen.
async function api(navn, args) {
  const r = await fetch(`/api/f/${navn}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args || {}) });
  if (r.status === 401) { visInnlogging((await r.json().catch(() => ({}))).feil); throw new Error('ikke innlogget'); }
  const d = await r.json().catch(() => ({ feil: 'Uventet svar fra Kløver.' }));
  if (!r.ok) throw new Error(d.feil || 'Noe gikk galt.');
  return d;
}

// ---------- Innlogging ----------
function visInnlogging(melding) {
  document.title = 'Logg inn – Kløver Dashboard';
  app.innerHTML = `<div class="inn">
    <aside class="inn-side">
      <a class="logo" href="https://xn--klver-wua.com/">${LOGO}Kløver</a>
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
        <a class="logo inn-logo" href="https://xn--klver-wua.com/">${LOGO}Kløver <span class="merke">Dashboard</span></a>
        <div><h2>Logg inn i dashboardet</h2><p class="mut" style="margin-top:6px">Bruk e-posten du kjøpte abonnementet med, den samme som i Claude Kløver Connector.</p></div>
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
        <p class="mut liten">Ved å logge inn godtar du <a href="https://xn--klver-wua.com/#/vilkar" style="text-decoration:underline;text-underline-offset:3px">vilkår for bruk</a> og <a href="https://xn--klver-wua.com/#/personvern" style="text-decoration:underline;text-underline-offset:3px">personvernerklæringen</a>.</p>
      </div>
    </main>
  </div>`;
}

// ---------- Dashboardet ----------
function visDashboard(meg) {
  document.title = 'Kløver Dashboard';
  app.innerHTML = `<div class="ramme">
    <aside class="meny">
      <a class="logo" href="/">${LOGO}Kløver <span class="merke">Dashboard</span></a>
      <nav aria-label="Dashboard">
        <a href="/" aria-current="page">Oversikt</a>
        <span>Segmentering <small>Kommer</small></span>
        <span>Overvåking <small>Kommer</small></span>
        <span>Kundekontroll <small>Kommer</small></span>
        <span>Sanksjonssjekk <small>Kommer</small></span>
        <span>Regnskapsførere <small>Kommer</small></span>
      </nav>
      <div class="meny-bunn">
        ${meg.epost ? `<span class="epost">${esc(meg.epost)}</span>` : ''}
        <button type="button" id="ut">Logg ut</button>
      </div>
    </aside>
    <main class="innhold" id="innhold">
      <label class="sok">${SOK}<span class="sr">Søk</span><input id="sok" type="search" autocomplete="off" placeholder="Søk etter selskap, person eller organisasjonsnummer"></label>
      <div id="vis"></div>
    </main>
  </div>`;
  $('#ut').addEventListener('click', async () => {
    await fetch('/api/ut', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => {});
    visInnlogging();
  });
  let t, nr = 0;
  $('#sok').addEventListener('input', e => {
    clearTimeout(t);
    const q = e.target.value.trim();
    t = setTimeout(() => sok(q, ++nr), 250);
  });
  visOversikt();
  async function sok(q, mitt) {
    if (q.length < 2) { visOversikt(); return; }
    const vis = $('#vis');
    vis.innerHTML = '<div class="kort"><p class="tom">Søker …</p></div>';
    const erOrgnr = /^\d[\d\s]{8,10}$/.test(q);
    const [s, p] = await Promise.all([
      api('sok_selskap', { navn: q.replace(/\s/g, erOrgnr ? '' : ' '), antall: 8 }).catch(err => ({ feil: err.message })),
      !erOrgnr && q.split(/\s+/).some(w => w.length >= 3) ? api('sok_person', { navn: q, antall: 5 }).catch(() => ({ treff: [] })) : { treff: [] },
    ]);
    if (mitt !== nr) return;
    const pers = (p.treff || []).map(x => `<button type="button" data-person="${esc(x.person_id)}"><span class="av pe">${esc(initialer(x.navn))}</span><span class="t"><b>${esc(x.navn)}</b><span class="s">${[x.fodselsaar && `Født ${x.fodselsaar}`, x.sted, `Eier i ${x.antall_selskaper} selskap${x.antall_selskaper === 1 ? '' : 'er'}`].filter(Boolean).map(esc).join(' · ')}</span></span></button>`).join('');
    const sel = (s.selskaper || []).map(x => `<button type="button" data-orgnr="${esc(x.orgnr)}"><span class="av">${esc(initialer(x.navn))}</span><span class="t"><b>${esc(x.navn)}</b><span class="s">${[orgnrTekst(x.orgnr), x.form, x.kommune, x.status].filter(Boolean).map(esc).join(' · ')}</span></span></button>`).join('');
    vis.innerHTML = `<div class="kort">${s.feil ? `<p class="varsel">${esc(s.feil)}</p>` : ''}
      ${pers ? `<div class="sek">Personer</div><div class="treff">${pers}</div>` : ''}
      ${sel ? `<div class="sek">Selskaper${s.treff_totalt > 8 ? ` (${nf.format(s.treff_totalt)} treff)` : ''}</div><div class="treff">${sel}</div>` : ''}
      ${!pers && !sel && !s.feil ? `<p class="tom">Ingen treff på «${esc(q)}».</p>` : ''}</div>`;
  }
  $('#innhold').addEventListener('click', e => {
    const b = e.target.closest('[data-orgnr],[data-person],[data-oversikt]');
    if (!b) return;
    if (b.dataset.orgnr) visSelskap(b.dataset.orgnr);
    else if (b.dataset.person) visPerson(b.dataset.person);
    else visOversikt();
  });
}

function visOversikt() {
  $('#vis').innerHTML = `<div style="display:flex;flex-direction:column;gap:16px">
    <h1>God dag</h1>
    <div class="kort"><h2>Velkommen til Kløver Dashboard</h2>
      <p>Søk etter et selskap eller en person over. Selskapssiden med regnskap, roller, eiere, kunder og kundekontroll kommer i neste versjon, sammen med overvåking og de andre verktøyene i menyen.</p></div>
  </div>`;
}

async function visSelskap(orgnr) {
  const vis = $('#vis');
  vis.innerHTML = '<div class="kort"><p class="tom">Henter selskapet …</p></div>';
  let s;
  try { s = await api('selskap', { orgnr }); } catch (e) { vis.innerHTML = `<div class="kort"><p class="varsel">${esc(e.message)}</p></div>`; return; }
  document.title = `${s.navn} – Kløver Dashboard`;
  const k = s.kontakt || {};
  const dato = v => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v.split('-').reverse().join('.') : v);
  const felt = [['Organisasjonsform', s.organisasjonsform], ['Næring', [].concat(s.naering || []).join(', ')], ['Forretningsadresse', s.forretningsadresse],
    ['Ansatte', typeof s.ansatte === 'number' ? nf.format(s.ansatte) : s.ansatte], ['Stiftet', dato(s.stiftet)],
    ['E-post', k.epost], ['Telefon', k.telefon || k.mobil], ['Nettside', k.nettside], ['Siste årsregnskap', s.siste_aarsregnskap]].filter(([, v]) => v != null && v !== '');
  vis.innerHTML = `<div style="display:flex;flex-direction:column;gap:16px">
    <button type="button" class="tilbake" data-oversikt>← Tilbake til oversikten</button>
    <h1>${esc(s.navn)}</h1>
    <div class="chips"><span>${esc(orgnrTekst(s.orgnr))}</span><span class="${s.status === 'Aktiv' ? 'aktiv' : 'stopp'}">${esc(s.status || '')}</span>${s.kommune ? `<span>${esc(s.kommune)}</span>` : ''}</div>
    <div class="kort"><h2>Grunndata</h2><dl class="felt">${felt.map(([n, v]) => `<div><dt>${esc(n)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      <p class="kilde">${esc(s.kilde || '')}</p></div>
  </div>`;
}

async function visPerson(id) {
  const vis = $('#vis');
  vis.innerHTML = '<div class="kort"><p class="tom">Henter personen …</p></div>';
  let d;
  try { d = await api('eierskap', { id }); } catch (e) { vis.innerHTML = `<div class="kort"><p class="varsel">${esc(e.message)}</p></div>`; return; }
  const p = d.eier || {};
  document.title = `${p.navn} – Kløver Dashboard`;
  vis.innerHTML = `<div style="display:flex;flex-direction:column;gap:16px">
    <button type="button" class="tilbake" data-oversikt>← Tilbake til oversikten</button>
    <h1>${esc(p.navn)}</h1>
    <div class="chips">${p.fodselsaar ? `<span>Født ${esc(p.fodselsaar)}</span>` : ''}${p.sted ? `<span>${esc(p.sted)}</span>` : ''}<span>Eier i ${nf.format(d.antall_selskaper_totalt || 0)} selskaper</span></div>
    <div class="kort"><h2>Eierskap ${esc(d.aar || '')}</h2><div class="treff">${(d.selskaper || []).slice(0, 15).map(x => `<button type="button" data-orgnr="${esc(x.orgnr)}"><span class="av">${esc(initialer(x.navn))}</span><span class="t"><b>${esc(x.navn)}</b><span class="s">${esc(x.eierform)}</span></span><b>${esc(String(x.reell_andel_prosent).replace('.', ','))} %</b></button>`).join('')}</div>
      <p class="kilde">${esc(d.regel || '')} ${esc(d.kilde || '')}</p></div>
  </div>`;
}

// ---------- Start ----------
(async function start() {
  const q = new URLSearchParams(location.search);
  const feil = q.get('feil');
  if (feil) history.replaceState(null, '', '/');
  const r = await fetch('/api/meg').catch(() => null);
  if (!r) { app.innerHTML = '<p class="laster">Fikk ikke kontakt med Kløver. Prøv igjen om litt.</p>'; return; }
  if (r.status === 401) { const d = await r.json().catch(() => ({})); visInnlogging(FEIL[feil] || d.feil); return; }
  visDashboard(await r.json());
})();
