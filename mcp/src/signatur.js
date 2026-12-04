// Sjekk av signaturer: varslene fra betalingsløsningen (Stripe) og innloggingsbeviset fra innloggingen (Clerk).
// Egen fil uten avhengigheter (bare WebCrypto), så den kan testes direkte (node --test mcp/test/).

const tekst = s => new TextEncoder().encode(s);
const fraHex = h => (/^[0-9a-f]+$/i.test(h) && h.length % 2 === 0 ? Uint8Array.from(h.match(/../g), b => parseInt(b, 16)) : null);
const fraB64url = s => {
  const b = s.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(b + '='.repeat((4 - (b.length % 4)) % 4)), c => c.charCodeAt(0));
};

// Varsel fra Stripe: overskriften Stripe-Signature er «t=<tid>,v1=<hmac>[,v1=…]». HMAC-SHA256 av «<tid>.<innhold>»
// med hemmeligheten for varslene. Varsler eldre enn fem minutter avvises, så et gammelt varsel ikke kan sendes på nytt.
export async function sjekkStripeSignatur(innhold, overskrift, hemmelighet, naa = Date.now(), slingring = 300) {
  if (!overskrift || !hemmelighet) return false;
  const deler = overskrift.split(',').map(d => d.trim().split('='));
  const t = Number(deler.find(([k]) => k === 't')?.[1]);
  const signaturer = deler.filter(([k]) => k === 'v1').map(([, v]) => fraHex(v || '')).filter(Boolean);
  if (!Number.isFinite(t) || !signaturer.length || Math.abs(naa / 1000 - t) > slingring) return false;
  const nokkel = await crypto.subtle.importKey('raw', tekst(hemmelighet), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  for (const s of signaturer) if (await crypto.subtle.verify('HMAC', nokkel, s, tekst(`${t}.${innhold}`))) return true;
  return false;
}

// Innloggingsbeviset fra Clerk (en JWT, RS256), sjekket mot de offentlige nøklene (JWKS) og forventet utsteder.
// Gir innholdet (claims) eller null. tillatteOpphav: sidene beviset kan komme fra (azp), når Clerk har satt det.
export async function sjekkJwt(jwt, { nokler, utsteder, tillatteOpphav = [], naa = Date.now(), slingring = 5 }) {
  const deler = String(jwt || '').split('.');
  if (deler.length !== 3) return null;
  let hode, innhold;
  try {
    hode = JSON.parse(new TextDecoder().decode(fraB64url(deler[0])));
    innhold = JSON.parse(new TextDecoder().decode(fraB64url(deler[1])));
  } catch {
    return null;
  }
  if (hode.alg !== 'RS256') return null;
  const jwk = (nokler || []).find(k => k.kid === hode.kid && k.kty === 'RSA');
  if (!jwk) return null;
  const nokkel = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', nokkel, fraB64url(deler[2]), tekst(`${deler[0]}.${deler[1]}`));
  if (!ok) return null;
  const s = naa / 1000;
  if (typeof innhold.exp !== 'number' || innhold.exp < s - slingring) return null;
  if (typeof innhold.nbf === 'number' && innhold.nbf > s + slingring) return null;
  if (innhold.iss !== utsteder) return null;
  if (innhold.azp && !tillatteOpphav.includes(innhold.azp)) return null;
  if (typeof innhold.sub !== 'string' || !innhold.sub) return null;
  // Økter som ikke er ferdige hos Clerk (sts = pending), godtas ikke
  if (innhold.sts && innhold.sts !== 'active') return null;
  return innhold;
}
