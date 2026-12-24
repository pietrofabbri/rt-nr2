#!/usr/bin/env python3
"""Genera il sito statico in dist/.

    python3 strumenti/build.py            # staging (noindex)
    python3 strumenti/build.py --produzione
    python3 strumenti/build.py --produzione --uscita /tmp/sito --api-ordini /api   # prova locale

Pagine in src/pages/**/*.html (template Jinja che estendono src/templates/base.html),
dati in src/data/catalogo.json, file statici in src/assets/.
Una pagina per finitura nasce da src/templates/finitura.html.

In produzione gli indirizzi sono senza «.html», perché Cloudflare Pages li serve così
(https://developers.cloudflare.com/pages/configuration/serving-pages/), e si aggiungono
canonical e sitemap.xml. Lo staging resta chiuso ai motori di ricerca.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
from pathlib import Path

from jinja2 import Environment, FileSystemLoader, select_autoescape

RADICE = Path(__file__).resolve().parent.parent
SRC = RADICE / "src"
DIST = RADICE / "dist"
# Indirizzo definitivo, senza www: da confermare prima del lancio (docs/lista-pre-lancio.md).
DOMINIO = os.environ.get("RT_DOMINIO", "https://rilegaretesi.it").rstrip("/")
# Pagine che non vanno trovate con una ricerca.
NASCOSTE = {"404.html", "ordine.html"}


def euro(valore: float) -> str:
    """29 -> '29 €', 4.5 -> '4,50 €'. Lo spazio non si spezza a fine riga."""
    if float(valore).is_integer():
        return f"{int(valore)}\u00a0€"
    return f"{valore:.2f}".replace(".", ",") + "\u00a0€"


def slug(nome: str) -> str:
    return nome.lower().replace(" ", "-")


def al_femminile(nome: str) -> str:
    """«Opaco» -> «opaca», per dire «copertina opaca». «Effetto pelle» e «Brillante» restano così."""
    n = nome.lower()
    return n[:-1] + "a" if n.endswith("o") and " " not in n else n


def percorso_pubblico(rel: str) -> str:
    """'configura.html' -> '/configura', 'guide/index.html' -> '/guide/', 'index.html' -> '/'."""
    if rel == "index.html" or rel.endswith("/index.html"):
        return "/" + rel[: -len("index.html")]
    return "/" + rel.removesuffix(".html")


def senza_estensione(html: str) -> str:
    """Toglie «.html» dai link interni, così in produzione nessun clic passa da un reindirizzamento."""
    def cambia(m: re.Match[str]) -> str:
        indirizzo, coda = m.group(1), m.group(2) or ""
        if re.match(r"[a-z]+:", indirizzo):
            return m.group(0)
        if indirizzo == "index.html" or indirizzo.endswith("/index.html"):
            indirizzo = indirizzo[: -len("index.html")] or "./"
        else:
            indirizzo = indirizzo.removesuffix(".html")
        return f'href="{indirizzo}{coda}"'

    return re.sub(r'href="([^"#?]+\.html)([#?][^"]*)?"', cambia, html)


def attivita(dati: dict) -> dict:
    """Scheda della bottega per i motori di ricerca. Solo dati presenti nel catalogo.

    Mancano CAP, giorni di apertura e foto: li deve dare Pietro. Le recensioni non si
    dichiarano qui, perché Google le ammette solo per chi recensisce attività altrui.
    """
    b = dati["bottega"]
    return {
        "@context": "https://schema.org",
        "@type": "LocalBusiness",
        "@id": DOMINIO + "/#bottega",
        "name": "rilegaretesi, Volta la carta",
        "legalName": b["ragione_sociale"],
        "description": "Stampa e rilegatura artigianale di tesi di laurea a Ferrara, con ritiro in bottega e spedizione in tutta Italia.",
        "url": DOMINIO + "/",
        "telephone": "+39 " + b["telefono"],
        "email": b["email"],
        "vatID": "IT" + b["piva"],
        "foundingDate": str(b["dal"]),
        "priceRange": "€€",
        "address": {"@type": "PostalAddress", "streetAddress": "Via Voltapaletto 25", "addressLocality": "Ferrara", "addressRegion": "FE", "addressCountry": "IT"},
        "areaServed": ["Ferrara", "Italia"],
    }


def prodotto(dati: dict, nome: str, descrizione: str, percorso: str, prezzi: list[float]) -> dict:
    """Tesi rilegata con il prezzo di una copia, copertina più stampa: dal più basso al più alto del listino.

    Senza foto, perché quelle attuali stanno sul sito vecchio: Google le chiede solo per le schede
    dei negozi, non per lo snippet di prodotto.
    """
    stampa = [s["prezzo"] for s in dati["stampa"]]
    return {
        "@context": "https://schema.org",
        "@type": "Product",
        "name": nome,
        "description": descrizione,
        "url": DOMINIO + percorso,
        "brand": {"@type": "Brand", "name": "rilegaretesi"},
        "offers": {
            "@type": "AggregateOffer",
            "priceCurrency": "EUR",
            "lowPrice": min(prezzi) + min(stampa),
            "highPrice": max(prezzi) + max(stampa),
            "url": DOMINIO + "/configura",
            "seller": {"@id": DOMINIO + "/#bottega"},
        },
    }


def briciole(passi: list[tuple[str, str]]) -> dict:
    return {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
            {"@type": "ListItem", "position": i, "name": nome, "item": DOMINIO + percorso}
            for i, (nome, percorso) in enumerate(passi, 1)
        ],
    }


def reindirizzamenti() -> str:
    """Il file _redirects di Cloudflare: ogni riga attiva deve arrivare in un salto solo."""
    return (SRC / "_redirects").read_text(encoding="utf-8")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--produzione", action="store_true")
    ap.add_argument("--uscita", type=Path, default=DIST, help="cartella di destinazione (viene svuotata)")
    ap.add_argument("--api-ordini", default=os.environ.get("RT_API_ORDINI"), help="indirizzo della funzione ordini, per esempio /api")
    a = ap.parse_args()
    dist: Path = a.uscita

    dati = json.loads((SRC / "data" / "catalogo.json").read_text(encoding="utf-8"))
    # Indirizzo della funzione server dell'abbinamento: variabile API_COLORE del repository.
    if os.environ.get("RT_API_COLORE"):
        dati["abbinamento"]["api_link"] = os.environ["RT_API_COLORE"].rstrip("/") + "/"
    # Senza questo indirizzo il configuratore non invia nulla.
    dati["ordini"]["api"] = a.api_ordini.rstrip("/") if a.api_ordini else None
    prezzi_finiture = {f["nome"]: f["prezzo"] for f in dati["finiture"]}
    for c in dati["copertine"]:
        c["prezzo"] = prezzi_finiture[c["finitura"]]
    attive = [c for c in dati["copertine"] if c["disponibile"]]
    dati["prezzo_min"] = min(c["prezzo"] for c in attive)
    dati["prezzo_max"] = max(c["prezzo"] for c in attive)
    for f in dati["finiture"]:
        f["slug"] = slug(f["nome"])
        f["copertine"] = [c["codice"] for c in attive if c["finitura"] == f["nome"]]

    if dist.exists():
        # --uscita svuota la cartella: si accetta solo una cartella già generata da qui, o vuota.
        if any(dist.iterdir()) and not (dist / "robots.txt").exists():
            raise SystemExit(f"{dist} non sembra un sito generato: scegli una cartella vuota.")
        shutil.rmtree(dist)
    shutil.copytree(SRC / "assets", dist / "assets")

    env = Environment(
        loader=FileSystemLoader([SRC / "templates", SRC / "pages"]),
        autoescape=select_autoescape(["html"]),
        trim_blocks=True,
        lstrip_blocks=True,
    )
    env.filters["euro"] = euro
    env.filters["al_femminile"] = al_femminile
    env.globals.update(
        attivita=lambda: attivita(dati),
        prodotto=lambda *x: prodotto(dati, *x),
        briciole=briciole,
    )
    # Il catalogo per il browser resta quello di prima, senza i campi aggiunti per le pagine.
    pubblico = {**dati, "finiture": [{"nome": f["nome"], "prezzo": f["prezzo"]} for f in dati["finiture"]]}
    (dist / "assets" / "catalogo.json").write_text(json.dumps(pubblico, ensure_ascii=False), encoding="utf-8")

    pagine: list[tuple[str, str, dict]] = [
        (p.relative_to(SRC / "pages").as_posix(), p.relative_to(SRC / "pages").as_posix(), {})
        for p in sorted((SRC / "pages").rglob("*.html"))
    ]
    pagine += [(f"copertine/{f['slug']}.html", "finitura.html", {"finitura": f}) for f in dati["finiture"] if f["copertine"]]

    indirizzi = []
    for rel, modello, extra in pagine:
        nascosta = rel in NASCOSTE
        percorso = percorso_pubblico(rel)
        # La pagina 404 si vede a qualsiasi profondità: in produzione usa indirizzi dalla radice.
        su = "/" if rel == "404.html" and a.produzione else "../" * rel.count("/")
        html = env.get_template(modello).render(
            pagina=rel.removesuffix(".html"),
            dati=dati,
            staging=not a.produzione,
            su=su,
            percorso=percorso,
            canonica=None if nascosta or not a.produzione else DOMINIO + percorso,
            nascosta=nascosta,
            **extra,
        )
        if a.produzione:
            html = senza_estensione(html)
        (dist / rel).parent.mkdir(parents=True, exist_ok=True)
        (dist / rel).write_text(html, encoding="utf-8")
        if not nascosta:
            indirizzi.append(DOMINIO + percorso)

    if a.produzione:
        robots = f"User-agent: *\nAllow: /\n\nSitemap: {DOMINIO}/sitemap.xml\n"
        voci = "".join(f"  <url><loc>{u}</loc></url>\n" for u in sorted(indirizzi))
        (dist / "sitemap.xml").write_text(
            '<?xml version="1.0" encoding="UTF-8"?>\n'
            f'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n{voci}</urlset>\n',
            encoding="utf-8",
        )
    else:
        robots = "User-agent: *\nDisallow: /\n"
    (dist / "robots.txt").write_text(robots, encoding="utf-8")
    (dist / "_redirects").write_text(reindirizzamenti(), encoding="utf-8")
    shutil.copy(SRC / "_headers", dist / "_headers")
    (dist / ".nojekyll").write_text("", encoding="utf-8")
    print(f"Sito generato in {dist} ({len(pagine)} pagine)")


if __name__ == "__main__":
    main()
