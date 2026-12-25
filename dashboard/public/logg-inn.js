// Innloggingssiden (/logg-inn, HTML-en lages i mcp/src/innloggingsside.js). Kunden skriver e-posten, får en kode og
// er logget inn. Clerk står for kodene og innloggingen bak, men alt kunden ser, er vårt eget og på norsk.
// Når Clerk har logget kunden inn, sendes innloggingsbeviset til /api/inn (mcp/src/dashboard.js), som lager økten i
// dashboardet eller sender kunden tilbake til Claude.
//   ?mcp=<state>   fra Claude-koblingen (mcp/src/innlogging.js)
//   ?kjop=maaned|aar  fra en kjøpsknapp: videre til kassen etterpå (med ?pakke=pro for Pro)
//   ?til=#/…       siden i dashboardet kunden ville til
//   ?ut=1          logget ut i dashboardet: logg ut hos Clerk også
//   ?feil=…        en feil fra dashboardet
//   ?sso=1         tilbake fra Google
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const app = $('#app'), boks = $('#boks');
const q = new URLSearchParams(location.search);
const mcp = /^[A-Za-z0-9_-]{16,200}$/.test(q.get('mcp') || '') ? q.get('mcp') : null;
const kjop = ['maaned', 'aar'].includes(q.get('kjop')) ? q.get('kjop') : null;
const pakke = kjop && q.get('pakke') === 'pro' ? 'pro' : null;
const til = /^#\/[\w/-]{0,120}$/.test(q.get('til') || '') ? q.get('til') : null;
const FEIL = {
  utlopt: 'Innloggingen tok for lang tid. Prøv igjen.',
  grense: 'For mange forsøk. Vent et minutt og prøv igjen.',
  'ikke-klar': 'Innloggingen er ikke klar ennå.',
};
// Parameterne som skal følge med gjennom innloggingen (også via Google)
const videreParam = () => {
  const p = new URLSearchParams();
  if (mcp) p.set('mcp', mcp);
  if (kjop) p.set('kjop', kjop);
  if (pakke) p.set('pakke', pakke);
  if (til) p.set('til', til);
  return p;
};

const TITTEL = mcp ? 'Logg inn for å koble til Claude' : kjop ? 'Lag konto eller logg inn' : 'Logg inn';
const INGRESS = mcp ? 'Bruk e-posten du har abonnementet på. Du får en kode på e-post, og trenger ikke passord.'
  : kjop ? 'Først e-posten din, så betalingen. Du får en kode på e-post, og trenger ikke passord.'
  : 'Du får en kode på e-post, og trenger ikke passord. Er du ny hos Kløver, lager vi kontoen når du logger inn.';
const topp = (h = TITTEL, p = INGRESS) => `<div class="inn-tekst"><h2>${esc(h)}</h2><p class="mut ingress">${esc(p)}</p></div>`;
const varsel = m => (m ? `<p class="varsel" role="alert">${esc(m)}</p>` : '');
const tegn = html => { boks.innerHTML = html; };
const vent = (knapp, tekst) => { knapp.disabled = true; knapp.setAttribute('aria-busy', 'true'); knapp.dataset.tekst = knapp.textContent; knapp.textContent = tekst; };
const ferdig = knapp => { knapp.disabled = false; knapp.removeAttribute('aria-busy'); if (knapp.dataset.tekst) knapp.textContent = knapp.dataset.tekst; };

// Feilene fra Clerk, på norsk. Ukjente feil logges i konsollen (uten e-post eller kode).
const kodeAv = e => e?.errors?.[0]?.code || e?.kode || null;
function norsk(e) {
  if (e?.melding) return e.melding;
  const k = kodeAv(e);
  if (k === 'form_code_incorrect') return 'Koden stemmer ikke. Sjekk e-posten og prøv igjen.';
  if (k === 'verification_expired') return 'Koden er utløpt. Be om en ny kode.';
  if (k === 'verification_failed' || k === 'too_many_requests' || k === 'rate_limit_exceeded') return 'For mange forsøk. Vent litt og prøv igjen.';
  if (k === 'form_param_format_invalid' || k === 'form_identifier_invalid') return 'Skriv inn en gyldig e-postadresse.';
  if (k === 'not_allowed_access' || k === 'identifier_not_allowed') return 'Denne e-postadressen kan ikke brukes. Prøv en annen.';
  console.error('Innloggingen:', k || e?.message || e);
  return 'Noe gikk galt med innloggingen. Prøv igjen om litt.';
}

// Meshen som flyter på siden ved innloggingen (samme fil som i dashboardet)
document.head.append(Object.assign(document.createElement('script'), { src: '/mesh.js' }));

// ---------- Clerk ----------
let C = null;
function lastClerk() {
  return new Promise((ok, feil) => {
    const s = document.createElement('script');
    s.src = `${app.dataset.clerk}/npm/@clerk/clerk-js@${app.dataset.versjon}/dist/clerk.browser.js`;
    s.async = true;
    s.crossOrigin = 'anonymous';
    s.dataset.clerkPublishableKey = app.dataset.nokkel;
    s.onload = () => ok();
    s.onerror = () => feil(new Error('Fikk ikke lastet innloggingen.'));
    document.head.append(s);
  }).then(async () => {
    // Skriptet lager selv en Clerk-instans med nøkkelen. Gjør det det ikke, lager vi den.
    let c = window.Clerk;
    if (typeof c === 'function') c = window.Clerk = new c(app.dataset.nokkel);
    if (!c?.load) throw new Error('Innloggingen mangler.');
    await c.load();
    return c;
  });
}
const epostTil = c => c?.user?.primaryEmailAddress?.emailAddress || '';

// ---------- Visningene ----------
function visEpost(melding, forslag = '') {
  const google = app.dataset.google === '1' && C;
  tegn(`${topp()}${varsel(melding)}
    ${google ? `<button type="button" class="knapp stor google" id="google">${GOOGLE}Fortsett med Google</button><p class="eller"><span>eller</span></p>` : ''}
    <form class="inn-skjema" id="epost-skjema" novalidate>
      <label class="inn-felt"><span>E-post</span><input id="epost" type="email" name="email" autocomplete="email" inputmode="email" required value="${esc(forslag)}" placeholder="navn@firma.no"></label>
      <button type="submit" class="knapp gul stor">Send kode</button>
    </form>`);
  const felt = $('#epost');
  felt.focus();
  $('#epost-skjema').addEventListener('submit', async e => {
    e.preventDefault();
    const epost = felt.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(epost)) { visEpost('Skriv inn en gyldig e-postadresse.', epost); return; }
    const knapp = e.target.querySelector('button');
    vent(knapp, 'Sender kode …');
    try {
      await sendKode(epost);
      visKode(epost);
    } catch (x) {
      visEpost(norsk(x), epost);
    }
  });
  $('#google')?.addEventListener('click', async e => {
    vent(e.currentTarget, 'Åpner Google …');
    const p = videreParam();
    const tilbake = new URL('/logg-inn', location.origin);
    tilbake.search = new URLSearchParams([...p, ['sso', '1']]).toString();
    const ferdigUrl = new URL('/logg-inn', location.origin);
    ferdigUrl.search = new URLSearchParams([...p, ['google', '1']]).toString();
    try {
      await C.client.signIn.authenticateWithRedirect({ strategy: 'oauth_google', redirectUrl: tilbake.href, redirectUrlComplete: ferdigUrl.href });
    } catch (x) {
      visEpost(norsk(x));
    }
  });
}

// Koden sendes til e-posten. Finnes ingen konto med e-posten, lages en (samme kode-flyt).
let flyt = null;
async function sendKode(epost) {
  try {
    const si = await C.client.signIn.create({ identifier: epost });
    const f = si.supportedFirstFactors?.find(x => x.strategy === 'email_code');
    if (!f) throw { melding: 'Denne kontoen kan ikke logge inn med kode på e-post.' };
    await si.prepareFirstFactor({ strategy: 'email_code', emailAddressId: f.emailAddressId });
    flyt = { type: 'inn', epost };
  } catch (e) {
    if (kodeAv(e) !== 'form_identifier_not_found') throw e;
    const su = await C.client.signUp.create({ emailAddress: epost });
    await su.prepareEmailAddressVerification({ strategy: 'email_code' });
    flyt = { type: 'ny', epost };
  }
}

function visKode(epost, melding) {
  tegn(`${topp('Sjekk e-posten', '')}
    <p class="inn-sendt">Vi har sendt en kode til <b>${esc(epost)}</b>. Den kan ha havnet i søppelpost.</p>${varsel(melding)}
    <form class="inn-skjema" id="kode-skjema" novalidate>
      <label class="inn-felt kode-felt"><span>Kode</span><input id="kode" type="text" name="code" autocomplete="one-time-code" inputmode="numeric" pattern="[0-9]*" maxlength="6" required></label>
      <button type="submit" class="knapp gul stor">Logg inn</button>
    </form>
    <p class="inn-valg"><button type="button" class="lenkeknapp" id="ny-kode">Send ny kode</button><button type="button" class="lenkeknapp" id="annen">Bruk en annen e-post</button></p>`);
  const felt = $('#kode');
  felt.focus();
  // Når hele koden er limt inn eller skrevet, logges kunden inn med en gang
  felt.addEventListener('input', () => {
    felt.value = felt.value.replace(/\D/g, '').slice(0, 6);
    if (felt.value.length === 6) $('#kode-skjema').requestSubmit();
  });
  $('#kode-skjema').addEventListener('submit', async e => {
    e.preventDefault();
    const kode = felt.value.trim();
    if (!/^\d{6}$/.test(kode)) { felt.focus(); return; }
    const knapp = e.target.querySelector('button');
    vent(knapp, 'Logger inn …');
    try {
      const r = flyt.type === 'inn'
        ? await C.client.signIn.attemptFirstFactor({ strategy: 'email_code', code: kode })
        : await C.client.signUp.attemptEmailAddressVerification({ code: kode });
      if (r.status !== 'complete') {
        // For eksempel robotsjekken eller andre krav i Clerk som siden ikke kan oppfylle
        console.error('Innloggingen er ikke ferdig:', r.status, r.missingFields || r.unverifiedFields || '');
        throw { melding: 'Kontoen kunne ikke lages akkurat nå. Prøv igjen om litt, eller kontakt oss.' };
      }
      await C.setActive({ session: r.createdSessionId });
      await fullfor(knapp);
    } catch (x) {
      visKode(epost, norsk(x));
    }
  });
  $('#ny-kode').addEventListener('click', async e => {
    vent(e.currentTarget, 'Sender …');
    try {
      await sendKode(epost);
      visKode(epost);
      $('#kode').insertAdjacentHTML('afterend', '<span class="mut liten">Ny kode er sendt.</span>');
    } catch (x) {
      visKode(epost, norsk(x));
    }
  });
  $('#annen').addEventListener('click', () => { flyt = null; visEpost(null, epost); });
}

// Allerede logget inn hos Clerk i denne nettleseren: fortsett, eller bytt e-post
function visFortsett(melding) {
  const epost = epostTil(C);
  tegn(`${topp(TITTEL, '')}${varsel(melding)}
    <p class="inn-sendt">Du er logget inn som <b>${esc(epost)}</b>.</p>
    <button type="button" class="knapp gul stor" id="fortsett">Fortsett</button>
    <p class="inn-valg"><button type="button" class="lenkeknapp" id="annen">Bruk en annen e-post</button></p>`);
  $('#fortsett').focus();
  $('#fortsett').addEventListener('click', e => fullfor(e.currentTarget).catch(x => visFortsett(norsk(x))));
  $('#annen').addEventListener('click', async e => {
    vent(e.currentTarget, 'Logger ut …');
    await C.signOut().catch(() => {});
    visEpost();
  });
}

function visUtlogget() {
  tegn(`${topp('Du er logget ut', 'Takk for nå. Du kan logge inn igjen når du vil.')}
    <button type="button" class="knapp gul stor" id="igjen">Logg inn igjen</button>`);
  $('#igjen').addEventListener('click', () => visEpost());
}

// Lokalt uten Clerk (TESTINNLOGGING=1)
function visTest() {
  tegn(`${topp()}<p class="merk">Testinnlogging: virker bare på din egen maskin.</p>
    <button type="button" class="knapp gul stor" id="test">Logg inn som test</button>`);
  $('#test').addEventListener('click', e => fullfor(e.currentTarget, { test: true }).catch(x => { tegn(topp() + varsel(norsk(x))); }));
}

// Innloggingsbeviset til Kløver, og videre dit kunden skulle
async function fullfor(knapp, ekstra = {}) {
  if (knapp) vent(knapp, 'Logger inn …');
  try {
    const bevis = ekstra.test ? null : await C.session?.getToken();
    if (!ekstra.test && !bevis) throw { melding: 'Innloggingen er utløpt. Prøv igjen.' };
    const r = await fetch('/api/inn', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bevis, mcp, kjop, pakke, til, ...ekstra }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || typeof d.videre !== 'string') throw { melding: d.feil || 'Innloggingen gikk ikke gjennom. Prøv igjen.' };
    location.href = d.videre;
  } catch (x) {
    if (knapp) ferdig(knapp);
    throw x;
  }
}

const GOOGLE = '<svg class="g" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.2-2.1 3.5-5.1 3.5-8.8z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24z"/><path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9z"/></svg>';

// ---------- Start ----------
(async function start() {
  const feil = FEIL[q.get('feil')] || null;
  if (app.dataset.test) { visTest(); return; }
  if (!app.dataset.nokkel) { tegn(topp('Innloggingen er ikke klar ennå', 'Kløver åpner snart. Prøv igjen litt senere.')); return; }
  try {
    C = await lastClerk();
  } catch (e) {
    console.error('Innloggingen:', e?.message || e);
    tegn(`${topp()}${varsel('Fikk ikke kontakt med innloggingen. Sjekk nettet og prøv igjen.')}<button type="button" class="knapp stor" id="igjen">Prøv igjen</button>`);
    $('#igjen').addEventListener('click', () => location.reload());
    return;
  }
  // Logget ut i dashboardet: logg ut hos Clerk også
  if (q.get('ut') === '1') {
    if (C.user) await C.signOut().catch(() => {});
    history.replaceState(null, '', location.pathname);
    visUtlogget();
    return;
  }
  // Tilbake fra Google: Clerk fullfører innloggingen og sender til ?google=1
  if (q.get('sso') === '1') {
    try {
      await C.handleRedirectCallback({});
    } catch (x) {
      visEpost(norsk(x));
    }
    return;
  }
  if (C.user && C.session) {
    // Kunden valgte nettopp Google: rett videre
    if (q.get('google') === '1') { fullfor().catch(x => visFortsett(norsk(x))); return; }
    visFortsett(feil);
    return;
  }
  visEpost(feil);
})();
