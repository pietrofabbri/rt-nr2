#!/usr/bin/env python3
"""Copia nel progetto le foto delle copertine, che oggi stanno sul sito vecchio.

    python3 strumenti/scarica_foto.py            # scarica quelle che mancano
    python3 strumenti/scarica_foto.py --verifica # dice solo quali mancano, senza rete

Da lanciare prima di spegnere WordPress. Prova la foto intera (senza -150x150) e, se non c'è, prende quella piccola.
Le salva in src/assets/img/copertine/<codice>.jpg: da quel momento il sito usa quelle.
"""

from __future__ import annotations

import json
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

RADICE = Path(__file__).resolve().parent.parent
CARTELLA = RADICE / "src" / "assets" / "img" / "copertine"
TROPPO = 1_500_000  # una foto più pesante rallenta la pagina: resta quella piccola


def tipo(dati: bytes) -> str | None:
    if dati[:3] == b"\xff\xd8\xff":
        return "jpg"
    if dati[:8] == b"\x89PNG\r\n\x1a\n":
        return "png"
    if dati[:4] == b"RIFF" and dati[8:12] == b"WEBP":
        return "webp"
    return None


def scarica(indirizzo: str) -> tuple[bytes, str] | None:
    try:
        with urllib.request.urlopen(urllib.request.Request(indirizzo, headers={"User-Agent": "copia-foto"}), timeout=30) as r:
            dati = r.read(TROPPO + 1)
    except (urllib.error.URLError, TimeoutError, OSError):
        return None
    ext = tipo(dati)
    return (dati, ext) if ext and len(dati) <= TROPPO else None


def main() -> int:
    copertine = json.loads((RADICE / "src/data/catalogo.json").read_text(encoding="utf-8"))["copertine"]
    mancano = [c for c in copertine if not any((CARTELLA / f"{c['codice']}.{e}").is_file() for e in ("webp", "jpg", "png"))]
    if "--verifica" in sys.argv:
        print(f"{len(copertine) - len(mancano)} foto su {len(copertine)} nel progetto." + (" Mancano: " + ", ".join(c["codice"] for c in mancano) if mancano else ""))
        return 1 if mancano else 0
    CARTELLA.mkdir(parents=True, exist_ok=True)
    fallite = []
    for c in mancano:
        intera = re.sub(r"-\d+x\d+(\.\w+)$", r"\1", c["foto"])
        trovata = scarica(intera) or scarica(c["foto"])
        if trovata:
            (CARTELLA / f"{c['codice']}.{trovata[1]}").write_bytes(trovata[0])
        else:
            fallite.append(c["codice"])
        time.sleep(0.3)
    print(f"Scaricate {len(mancano) - len(fallite)} foto." + (" Non riuscite: " + ", ".join(fallite) if fallite else ""))
    return 1 if fallite else 0


if __name__ == "__main__":
    raise SystemExit(main())
