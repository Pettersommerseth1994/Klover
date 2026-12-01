"""Personnøklene i Kløver: «p» (person i Aksjonærregisteret), «f» (utenlandsk eier) og «v» (person med verv), og 12 tegn.

Nøkkelen er en HMAC (SHA-256) av opplysningene som skiller personene fra hverandre: navn, fødselsår og sted i
Aksjonærregisteret, og navn og fødselsdato i Enhetsregisteret. Med en vanlig hash kunne hvem som helst prøve alle
postnumre eller fødselsdatoer til de fant en nøkkel som passet. Med den hemmelige nøkkelen går ikke det.

Den hemmelige nøkkelen ligger tre steder, og må være den samme alle steder:
  - i nøkkelringen på Mac-en (tjenesten «klover-id-nokkel»), for byggene som kjøres lokalt
  - som hemmeligheten KLOVER_ID_NOKKEL i GitHub, for nattjobben (bygg_verv.py)
  - som hemmeligheten ID_NOKKEL i klover-mcp, som regner ut verv_id for rollene den henter (mcp/src/verv.js)
Byttes nøkkelen, får alle personer nye nøkler, og eierdatabasen og vervene må bygges på nytt.
"""
import functools, hashlib, hmac, os, subprocess

LENGDE = 12


@functools.cache
def _hemmelig():
    v = os.environ.get("KLOVER_ID_NOKKEL", "")
    if not v:
        try:
            v = subprocess.run(["security", "find-generic-password", "-s", "klover-id-nokkel", "-w"],
                               capture_output=True, text=True, check=True).stdout.strip()
        except (OSError, subprocess.CalledProcessError):
            v = ""
    if len(v) < 32:
        raise SystemExit("Fant ikke den hemmelige nøkkelen for personnøklene (KLOVER_ID_NOKKEL, eller «klover-id-nokkel» i nøkkelringen).")
    return v.encode()


def nokkel(prefiks, *deler):
    """For eksempel nokkel("p", navn, fødselsår, sted). Prefikset er med i utregningen, så typene aldri kan blandes."""
    melding = "|".join([prefiks, *("" if d is None else str(d) for d in deler)])
    return prefiks + hmac.new(_hemmelig(), melding.encode(), hashlib.sha256).hexdigest()[:LENGDE]
