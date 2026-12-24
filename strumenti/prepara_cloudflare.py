#!/usr/bin/env python3
"""Prepara Cloudflare per il negozio: python3 strumenti/prepara_cloudflare.py prova|produzione

Lo lancia l'Action «Pubblica il negozio». Crea, se mancano, l'archivio (D1) e lo spazio dei file (R2), mette la
scadenza di sicurezza sui PDF e scrive in ordini/wrangler.toml i valori che cambiano da un conto all'altro.
Si può rilanciare quante volte si vuole. Servono CLOUDFLARE_API_TOKEN e CLOUDFLARE_ACCOUNT_ID nell'ambiente.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import urllib.request
from pathlib import Path

RADICE = Path(__file__).resolve().parent.parent
CONFIG = RADICE / "ordini" / "wrangler.toml"
WRANGLER = os.environ.get("WRANGLER", "npx --yes wrangler@4.177.0").split()
API = os.environ.get("CLOUDFLARE_INDIRIZZO", "https://api.cloudflare.com/client/v4")
# Un giorno più della promessa: di solito cancella il programma, questa regola è la seconda rete.
GIORNI_PDF, GIORNI_COPIE = 31, 16


def wrangler(*argomenti: str, deve: bool = True) -> subprocess.CompletedProcess[str]:
    r = subprocess.run([*WRANGLER, *argomenti], capture_output=True, text=True)
    if deve and r.returncode:
        raise SystemExit(f"Non riuscito: wrangler {' '.join(argomenti[:3])}\n{r.stdout[-1500:]}\n{r.stderr[-1500:]}")
    return r


def archivio(nome: str) -> str:
    def trova() -> str | None:
        testo = wrangler("d1", "list", "--json").stdout
        return next((d["uuid"] for d in json.loads(testo[testo.index("["):]) if d["name"] == nome), None)

    codice = trova()
    if not codice:
        wrangler("d1", "create", nome, "--jurisdiction", "eu")
        codice = trova()
    if not codice or not re.fullmatch(r"[0-9a-f-]{36}", codice):
        raise SystemExit(f"L'archivio {nome} non risulta creato.")
    return codice


def spazio(nome: str) -> None:
    eu = ("--jurisdiction", "eu")
    if wrangler("r2", "bucket", "info", nome, *eu, deve=False).returncode:
        wrangler("r2", "bucket", "create", nome, *eu)
    regole = wrangler("r2", "bucket", "lifecycle", "list", nome, *eu).stdout
    for regola, prefisso, giorni in (("scadenza-tesi", "tesi/", GIORNI_PDF), ("scadenza-copie", "copie/", GIORNI_COPIE)):
        if regola not in regole:
            wrangler("r2", "bucket", "lifecycle", "add", nome, regola, prefisso, "--expire-days", str(giorni), "--force", *eu)


def sottodominio() -> str:
    r = urllib.request.Request(f"{API}/accounts/{os.environ['CLOUDFLARE_ACCOUNT_ID']}/workers/subdomain",
                               headers={"Authorization": f"Bearer {os.environ['CLOUDFLARE_API_TOKEN']}"})
    with urllib.request.urlopen(r, timeout=30) as risposta:
        nome = json.load(risposta)["result"]["subdomain"]
    if not re.fullmatch(r"[a-z0-9-]+", nome or ""):
        raise SystemExit("Manca l'indirizzo workers.dev: aprire una volta «Workers» nel pannello di Cloudflare.")
    return nome


def main() -> None:
    ambiente = sys.argv[1] if len(sys.argv) == 2 else ""
    if ambiente not in ("prova", "produzione"):
        raise SystemExit("Uso: prepara_cloudflare.py prova|produzione")
    nome = "rilegaretesi-prova" if ambiente == "prova" else "rilegaretesi"
    sito = os.environ.get("RT_SITO") or "https://rilegaretesi.it"
    if not re.fullmatch(r"https://[a-z0-9.-]+", sito):
        raise SystemExit("RT_SITO deve essere come https://rilegaretesi.it, senza barra finale.")
    testo = CONFIG.read_text(encoding="utf-8")
    base = re.search(rf'database_name = "([\w-]+)", database_id = "[^"]+"', testo.split(f"[env.{ambiente}]")[1]).group(1)  # si cambia lì, se si ripristina una copia
    valori = {f"__D1_{ambiente}__": archivio(base), "__SOTTODOMINIO__": sottodominio(), "__SITO__": sito}
    spazio(nome)
    for segno, valore in valori.items():
        testo = testo.replace(segno, valore)
    CONFIG.write_text(testo, encoding="utf-8")
    print(f"Pronto: {nome}, archivio e file nell'Unione europea.")


if __name__ == "__main__":
    main()
