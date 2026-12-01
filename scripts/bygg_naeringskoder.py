"""Lager data/naeringskoder.json: alle næringskoder som brukes i Enhetsregisteret, med navn og antall aktive virksomheter.
Nettsiden bruker lista til søket etter næringskode i segmenteringen (#/segmenter).

Kjør:  python3 scripts/bygg_naeringskoder.py
Bruker samme nedlasting av Enhetsregisteret som scripts/bygg_segment.py (gjenbrukes hvis den er fra i dag).
Næringskodene endres sjelden, så fila trenger bare å lages på nytt når SSB endrer standarden.
"""
import collections, json, os, sys

sys.path.insert(0, os.path.dirname(__file__))
from enheter_kompakt import stream
from d1_endringer import hent

ROOT = os.path.join(os.path.dirname(__file__), "..")
RAW = os.path.join(ROOT, "data", "roller", "raw")
UT = os.path.join(ROOT, "data", "naeringskoder.json")
ENHETER_URL = "https://data.brreg.no/enhetsregisteret/api/enheter/lastned"
ENHETER_ACCEPT = "application/vnd.brreg.enhetsregisteret.enhet.v2+gzip;charset=UTF-8"


def main():
    navn, antall = {}, collections.Counter()
    for e in stream(hent(ENHETER_URL, os.path.join(RAW, "enheter.json.gz"), ENHETER_ACCEPT)):
        for felt in ("naeringskode1", "naeringskode2", "naeringskode3"):
            n = e.get(felt) or {}
            if n.get("kode") and n.get("beskrivelse"):
                navn.setdefault(n["kode"], n["beskrivelse"])
        kode = (e.get("naeringskode1") or {}).get("kode")
        aktiv = not (e.get("konkurs") or e.get("underAvvikling") or e.get("underTvangsavviklingEllerTvangsopplosning"))
        if kode and aktiv:
            antall[kode] += 1
    # Bare ekte koder (to siffer, punktum, tre siffer). Hjelpekoder som 00.000 og 99.999 er ikke med.
    koder = sorted(k for k in navn if len(k) == 6 and k[2] == "." and k[:2] not in ("00",) and k != "99.999")
    ut = [[k, navn[k], antall.get(k, 0)] for k in koder]
    with open(UT, "w", encoding="utf-8") as f:
        json.dump(ut, f, ensure_ascii=False, separators=(",", ":"))
    print(f"Skrev {len(ut)} næringskoder til {os.path.relpath(UT, ROOT)} ({os.path.getsize(UT) // 1024} kB)")


if __name__ == "__main__":
    main()
