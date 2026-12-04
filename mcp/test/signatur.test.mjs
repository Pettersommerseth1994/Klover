// Tester sjekken av varslene fra Stripe og innloggingsbeviset (JWT) fra Clerk. Kjør: node --test mcp/test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sjekkStripeSignatur, sjekkJwt } from '../src/signatur.js';

const tekst = s => new TextEncoder().encode(s);
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const b64url = b => Buffer.from(b).toString('base64url');

// ---------- Stripe ----------
const HEMMELIG = 'whsec_test_hemmelig';
async function signer(innhold, t, hemmelighet = HEMMELIG) {
  const k = await crypto.subtle.importKey('raw', tekst(hemmelighet), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, tekst(`${t}.${innhold}`)));
}
const innhold = JSON.stringify({ id: 'evt_1', type: 'customer.subscription.updated' });
const naa = Date.parse('2026-12-15T12:00:00Z'), t = naa / 1000;

test('riktig signatur godtas', async () => {
  assert.equal(await sjekkStripeSignatur(innhold, `t=${t},v1=${await signer(innhold, t)}`, HEMMELIG, naa), true);
});
test('én riktig av flere signaturer holder (når hemmeligheten byttes)', async () => {
  assert.equal(await sjekkStripeSignatur(innhold, `t=${t},v1=${'00'.repeat(32)},v1=${await signer(innhold, t)}`, HEMMELIG, naa), true);
});
test('endret innhold, feil hemmelighet og manglende signatur avvises', async () => {
  const sig = await signer(innhold, t);
  assert.equal(await sjekkStripeSignatur(innhold + ' ', `t=${t},v1=${sig}`, HEMMELIG, naa), false);
  assert.equal(await sjekkStripeSignatur(innhold, `t=${t},v1=${await signer(innhold, t, 'annen')}`, HEMMELIG, naa), false);
  assert.equal(await sjekkStripeSignatur(innhold, `t=${t}`, HEMMELIG, naa), false);
  assert.equal(await sjekkStripeSignatur(innhold, null, HEMMELIG, naa), false);
  assert.equal(await sjekkStripeSignatur(innhold, `t=${t},v1=${sig}`, '', naa), false);
  assert.equal(await sjekkStripeSignatur(innhold, `t=${t},v1=ikke-hex`, HEMMELIG, naa), false);
});
test('gamle varsler avvises (mer enn fem minutter)', async () => {
  const gammel = t - 301;
  assert.equal(await sjekkStripeSignatur(innhold, `t=${gammel},v1=${await signer(innhold, gammel)}`, HEMMELIG, naa), false);
});

// ---------- Clerk (JWT) ----------
const par = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const offentlig = { ...(await crypto.subtle.exportKey('jwk', par.publicKey)), kid: 'ins_1' };
const UTSTEDER = 'https://clerk.kloverdata.no';
async function jwt(innhold, { kid = 'ins_1', alg = 'RS256', nokkel = par.privateKey } = {}) {
  const hode = b64url(tekst(JSON.stringify({ alg, kid, typ: 'JWT' })));
  const kropp = b64url(tekst(JSON.stringify(innhold)));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', nokkel, tekst(`${hode}.${kropp}`));
  return `${hode}.${kropp}.${b64url(sig)}`;
}
const gyldig = { sub: 'user_1', sid: 'sess_1', iss: UTSTEDER, azp: 'https://dashboard.kloverdata.no', iat: t - 10, nbf: t - 10, exp: t + 50 };
const valg = { nokler: [offentlig], utsteder: UTSTEDER, tillatteOpphav: ['https://dashboard.kloverdata.no'], naa };

test('gyldig innloggingsbevis godtas', async () => {
  assert.equal((await sjekkJwt(await jwt(gyldig), valg))?.sub, 'user_1');
});
test('utløpt, fremtidig, feil utsteder og feil opphav avvises', async () => {
  assert.equal(await sjekkJwt(await jwt({ ...gyldig, exp: t - 60 }), valg), null);
  assert.equal(await sjekkJwt(await jwt({ ...gyldig, nbf: t + 60 }), valg), null);
  assert.equal(await sjekkJwt(await jwt({ ...gyldig, iss: 'https://annen.clerk.accounts.dev' }), valg), null);
  assert.equal(await sjekkJwt(await jwt({ ...gyldig, azp: 'https://ond.example' }), valg), null);
  assert.equal(await sjekkJwt(await jwt({ ...gyldig, sub: '' }), valg), null);
});
test('økter som ikke er ferdige (sts = pending) avvises', async () => {
  assert.equal(await sjekkJwt(await jwt({ ...gyldig, v: 2, sts: 'pending' }), valg), null);
  assert.equal((await sjekkJwt(await jwt({ ...gyldig, v: 2, sts: 'active' }), valg))?.sub, 'user_1');
});
test('feil nøkkel, ukjent nøkkel-ID og annen algoritme avvises', async () => {
  const annen = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  assert.equal(await sjekkJwt(await jwt(gyldig, { nokkel: annen.privateKey }), valg), null);
  assert.equal(await sjekkJwt(await jwt(gyldig, { kid: 'ukjent' }), valg), null);
  assert.equal(await sjekkJwt(await jwt(gyldig, { alg: 'none' }), valg), null);
  assert.equal(await sjekkJwt('ikke.en.jwt', valg), null);
  assert.equal(await sjekkJwt(null, valg), null);
});
test('endret innhold avvises', async () => {
  const [h, , sig] = (await jwt(gyldig)).split('.');
  const falsk = b64url(tekst(JSON.stringify({ ...gyldig, sub: 'user_2' })));
  assert.equal(await sjekkJwt(`${h}.${falsk}.${sig}`, valg), null);
});
