// Felles for grensene på antall oppslag, i nettsidens Worker (worker.js) og i klover-mcp (innloggingen).

// Nøkkelen for grensene per besøkende. IPv6-adresser grupperes per /64-nett: en vanlig bruker eller server får som
// regel et helt /64-nett, og kunne ellers bytte adresse for hvert oppslag og slippe unna grensene.
export function ipNokkel(req) {
  const ip = req.headers.get('CF-Connecting-IP') || 'ukjent';
  if (!ip.includes(':') || ip.includes('.')) return ip;
  const [v, h] = ip.split('::');
  const venstre = v ? v.split(':') : [], hoyre = h ? h.split(':') : [];
  const grupper = h === undefined ? venstre : [...venstre, ...Array(Math.max(8 - venstre.length - hoyre.length, 0)).fill('0'), ...hoyre];
  return grupper.slice(0, 4).map(x => (parseInt(x, 16) || 0).toString(16)).join(':') + '::/64';
}

// Sjekker en grense (Cloudflare Rate Limiting). Uten bindingen (for eksempel i tester) er det ingen grense.
export async function innenfor(binding, key) {
  if (!binding) return true;
  const { success } = await binding.limit({ key });
  return success;
}
