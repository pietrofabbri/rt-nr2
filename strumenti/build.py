#!/usr/bin/env python3
"""Genera il sito statico in dist/.

    python3 strumenti/build.py            # staging (noindex)
    python3 strumenti/build.py --produzione
    python3 strumenti/build.py --produzione --uscita /tmp/sito --api-ordini /api   # prova locale

Pagine in src/pages/**/*.html (template Jinja che estendono src/templates/base.html),
dati in src/data/catalogo.json, file statici in src/assets/.
Una pagina per finitura nasce da src/templates/finitura.html, una per dipartimento e sede di Unife
da luogo.html (dati in src/data/unife.json), una per lavoro della legatoria da lavoro.html (legatoria.json).

In produzione gli indirizzi sono senza «.html», perché Cloudflare Pages li serve così
(https://developers.cloudflare.com/pages/configuration/serving-pages/), e si aggiungono
canonical e sitemap.xml. Lo staging resta chiuso ai motori di ricerca.
"""

from __future__ import annotations

import argparse
import base64
import datetime as dt
import json
import os
import re
import shutil
from html import unescape
from pathlib import Path

from jinja2 import Environment, FileSystemLoader, select_autoescape
from markupsafe import Markup, escape

from sezioni import campi_pieni, inserisci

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


def offusca(testo: str) -> str:
    """Rovescia e codifica in base64: chi legge l'HTML senza eseguire il codice non vede il recapito."""
    return base64.b64encode(testo[::-1].encode("utf-8")).decode("ascii")


def rivela(tipo: str, valore: str, etichetta: str | None = None) -> Markup:
    """Pulsante che mostra telefono o email al clic (assets/js/contatti.js): nell'HTML non sono mai in chiaro."""
    testo = etichetta or ("Mostra il telefono" if tipo == "tel" else "Mostra l'email")
    return Markup(f'<button type="button" class="rivela" data-tipo="{tipo}" data-v="{offusca(valore)}">{escape(testo)}</button>')


def slug(nome: str) -> str:
    return nome.lower().replace(" ", "-")


def materiali_in_vendita(dati: dict) -> list[dict]:
    """Le finiture che si possono ordinare: non nascoste, con un prezzo e almeno un colore disponibile."""
    con_colori = {c["finitura"] for c in dati["copertine"] if c["disponibile"]}
    return [f for f in dati["finiture"] if not f.get("nascosta") and f["prezzo"] is not None and f["nome"] in con_colori]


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
    Telefono ed email non ci sono: sul sito si mostrano solo al clic.

    Mancano CAP, giorni di apertura e foto: li deve dare Pietro. Le recensioni non si
    dichiarano qui, perché Google le ammette solo per chi recensisce attività altrui.
    """
    b = dati["bottega"]
    return {
        "@context": "https://schema.org",
        "@type": "LocalBusiness",
        "@id": DOMINIO + "/#bottega",
        "name": "Volta la carta",
        "description": "Legatoria a Ferrara: stampa e rilegatura a mano di tesi di laurea, album, quaderni e libri, con ritiro in bottega e spedizione in tutta Italia.",
        "url": DOMINIO + "/",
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
        "brand": {"@type": "Brand", "name": "Volta la carta"},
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


def domande_strutturate(voci: list[dict]) -> dict:
    """Le domande frequenti per i motori di ricerca: lo stesso testo che si legge nella pagina."""
    return {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
            {"@type": "Question", "name": d["domanda"], "acceptedAnswer": {"@type": "Answer", "text": unescape(re.sub(r"<[^>]+>", "", str(d["risposta"])))}}
            for gruppo in voci for d in gruppo["domande"]
        ],
    }


# Programmi che leggono i siti per addestrare le intelligenze artificiali: si escludono.
# Quelli che rispondono alle ricerche (per esempio OAI-SearchBot, PerplexityBot) restano ammessi.
ADDESTRAMENTO = ("GPTBot", "ClaudeBot", "Google-Extended", "Applebot-Extended", "CCBot", "meta-externalagent", "Bytespider")


def reindirizzamenti(legali: bool) -> str:
    """Il file _redirects di Cloudflare: ogni riga attiva deve arrivare in un salto solo."""
    testo = (SRC / "_redirects").read_text(encoding="utf-8")
    if legali:
        testo += "\n/termini-e-condizioni /condizioni-di-vendita 301\n/termini-e-condizioni/ /condizioni-di-vendita 301\n/privacy/ /privacy 301\n"
    return testo


SEGNAPOSTO = "[DA COMPLETARE"
AVVISO = "assets/img/avviso-garanzia-legale.png"


def solo_testo(html: str) -> str:
    """Le condizioni in testo semplice, da allegare all'email di conferma: restano al cliente anche se la pagina cambia."""
    corpo = re.search(r"<h1[^>]*>.*?</h1>", html, re.S).group(0) + re.search(r"<article[^>]*>(.*?)</article>", html, re.S).group(1)
    corpo = re.sub(r"\s+", " ", corpo)
    corpo = re.sub(r"<li>", "\n- ", re.sub(r"</?(?:h[1-6]|p|ol|ul)[^>]*>", "\n", corpo))
    corpo = unescape(re.sub(r"<[^>]+>", "", corpo))
    return re.sub(r"\n\s*\n+", "\n\n", re.sub(r" *\n *", "\n", corpo)).strip() + "\n"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--produzione", action="store_true")
    ap.add_argument("--uscita", type=Path, default=DIST, help="cartella di destinazione (viene svuotata)")
    ap.add_argument("--api-ordini", default=os.environ.get("RT_API_ORDINI"), help="indirizzo della funzione ordini, per esempio /api")
    ap.add_argument("--bozze-legali", action="store_true", help="mostra le bozze delle pagine legali: solo per leggerle in locale")
    a = ap.parse_args()
    if a.produzione and a.bozze_legali:
        raise SystemExit("Le bozze legali non si pubblicano: in produzione vanno approvate (docs/guida-lancio.md).")
    dist: Path = a.uscita

    dati = json.loads((SRC / "data" / "catalogo.json").read_text(encoding="utf-8"))
    # Indirizzo della funzione server dell'abbinamento: variabile API_COLORE del repository.
    if os.environ.get("RT_API_COLORE"):
        dati["abbinamento"]["api_link"] = os.environ["RT_API_COLORE"].rstrip("/") + "/"
    # Senza questo indirizzo il configuratore non invia nulla.
    dati["ordini"]["api"] = a.api_ordini.rstrip("/") if a.api_ordini else None
    # Le pagine legali nascono solo quando qualcuno le ha approvate, con la data nel catalogo.
    approvate = dati["legali"]["approvate"]
    if approvate:
        dt.date.fromisoformat(approvate)
        for campo in ("rea", "pec"):
            if not dati["legali"][campo]:
                raise SystemExit(f"Pagine legali approvate ma manca legali.{campo} nel catalogo.")
        if not (SRC / AVVISO).is_file():
            raise SystemExit(f"Pagine legali approvate ma manca l'avviso ufficiale sulla garanzia: src/{AVVISO}")
        if not dati["ordini"]["giorni_dati_non_pagati"]:
            raise SystemExit("Pagine legali approvate ma manca ordini.giorni_dati_non_pagati nel catalogo: è una promessa dell'informativa.")
    legali = bool(approvate) or a.bozze_legali
    # Il pannello aggiunge e toglie materiali: quelli nascosti, senza prezzo o senza colori non entrano in nessuna pagina.
    dati["finiture"] = materiali_in_vendita(dati)
    prezzi_finiture = {f["nome"]: f["prezzo"] for f in dati["finiture"]}
    dati["copertine"] = [c for c in dati["copertine"] if c["finitura"] in prezzi_finiture]
    rigide = [f for f in dati["finiture"] if f.get("tipo", "rigida") == "rigida"] or dati["finiture"]
    dati["prezzo_rigida"] = min(f["prezzo"] for f in rigide)
    if dati["abbinamento"]["finitura_base_hex"] not in prezzi_finiture:  # come in ordini/regole.mjs
        dati["abbinamento"]["finitura_base_hex"] = rigide[0]["nome"]
    for c in dati["copertine"]:
        # Prima la foto caricata dal pannello, poi quella con il nome del codice; senza foto resta la tinta.
        caricata = [c["foto"]] if c.get("foto", "").startswith("assets/") else []
        nostra = next((f for f in (*caricata, *(f"assets/img/copertine/{c['codice']}.{e}" for e in ("webp", "jpg", "png"))) if (SRC / f).is_file()), None)
        c["foto_locale"] = nostra
        if caricata and not nostra:
            c["foto"] = ""
        c["prezzo"] = prezzi_finiture[c["finitura"]]
        c["campi"] = campi_pieni(c.get("campi"))
    attive = [c for c in dati["copertine"] if c["disponibile"]]
    dati["prezzo_min"] = min(c["prezzo"] for c in attive)
    dati["prezzo_max"] = max(c["prezzo"] for c in attive)
    for f in dati["finiture"]:
        f["slug"] = slug(f["nome"])
        f["campi"] = campi_pieni(f.get("campi"))
        f["copertine"] = [c["codice"] for c in attive if c["finitura"] == f["nome"]]
        f["campione"] = next(c for c in attive if c["codice"] == f["copertine"][len(f["copertine"]) // 2])

    unife = json.loads((SRC / "data" / "unife.json").read_text(encoding="utf-8"))
    legatoria = json.loads((SRC / "data" / "legatoria.json").read_text(encoding="utf-8"))
    siti = json.loads((SRC / "data" / "siti.json").read_text(encoding="utf-8"))

    if dist.exists():
        # --uscita svuota la cartella: si accetta solo una cartella già generata da qui, o vuota.
        if any(dist.iterdir()) and not (dist / "robots.txt").exists():
            raise SystemExit(f"{dist} non sembra un sito generato: scegli una cartella vuota.")
        shutil.rmtree(dist)
    shutil.copytree(SRC / "assets", dist / "assets")
    (dist / "robots.txt").write_text("User-agent: *\nDisallow: /\n", encoding="utf-8")  # se la costruzione si ferma a metà resta questo

    env = Environment(
        loader=FileSystemLoader([SRC / "templates", SRC / "pages", SRC / "legali"]),
        autoescape=select_autoescape(["html"]),
        trim_blocks=True,
        lstrip_blocks=True,
    )
    env.filters["euro"] = euro
    env.filters["al_femminile"] = al_femminile
    env.filters["conta"] = lambda n, uno, tanti: f"{n} {uno if n == 1 else tanti}"
    env.globals.update(
        attivita=lambda: attivita(dati),
        prodotto=lambda *x: prodotto(dati, *x),
        briciole=briciole,
        domande_strutturate=domande_strutturate,
        rivela=rivela,
        offusca=offusca,
        unife=unife,
        legatoria=legatoria,
        siti=siti["siti"],
        legali=legali,
        bozza=not approvate,
    )
    # Il catalogo per il browser resta quello di prima, senza i campi aggiunti per le pagine e senza i recapiti.
    pubblico = {**{k: v for k, v in dati.items() if k not in ("bottega", "legali", "sezioni")}, "finiture": [{"nome": f["nome"], "prezzo": f["prezzo"], "tipo": f.get("tipo", "rigida")} for f in dati["finiture"]]}
    (dist / "assets" / "catalogo.json").write_text(json.dumps(pubblico, ensure_ascii=False), encoding="utf-8")

    # Le risposte alle domande frequenti usano i dati del catalogo: si compilano come le pagine.
    domande = json.loads((SRC / "data" / "domande.json").read_text(encoding="utf-8"))["gruppi"]
    for gruppo in domande:
        for d in gruppo["domande"]:
            d["risposta"] = Markup(env.from_string(d["risposta"]).render(dati=dati))
    env.globals["domande"] = domande

    pagine: list[tuple[str, str, dict]] = [
        (p.relative_to(SRC / "pages").as_posix(), p.relative_to(SRC / "pages").as_posix(), {})
        for p in sorted((SRC / "pages").rglob("*.html"))
    ]
    pagine += [(f"copertine/{f['slug']}.html", "finitura.html", {"finitura": f}) for f in dati["finiture"] if f["copertine"]]

    pagine += [(f"tesi-unife/{x['slug']}.html", "luogo.html", {"luogo": x}) for x in unife["dipartimenti"] + unife["sedi"]]
    pagine += [(f"legatoria/{x['slug']}.html", "lavoro.html", {"lavoro": x}) for x in legatoria["lavori"]]

    if legali:
        avviso = AVVISO if (SRC / AVVISO).is_file() else None
        pagine += [(p.name, p.name, {"avviso": avviso}) for p in sorted((SRC / "legali").glob("*.html"))]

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
        if approvate and SEGNAPOSTO in html:
            raise SystemExit(f"{rel}: restano parti «{SEGNAPOSTO}…]»: le pagine approvate devono essere complete.")
        if approvate and modello == "condizioni-di-vendita.html":
            # Nell'allegato non c'è un pulsante da premere: telefono ed email si leggono per intero.
            leggibile = env.get_template(modello).render(pagina=rel, dati=dati, staging=False, su=su, percorso=percorso, rivela=lambda tipo, valore, etichetta=None: valore, **extra)
            (dist / "condizioni-di-vendita.txt").write_text(solo_testo(leggibile), encoding="utf-8")
        if a.produzione:
            html = senza_estensione(html)
        (dist / rel).parent.mkdir(parents=True, exist_ok=True)
        html = inserisci(html, dati.get("sezioni"), rel, su)
        (dist / rel).write_text(html, encoding="utf-8")
        if not nascosta:
            indirizzi.append(DOMINIO + percorso)

    if a.produzione:
        esclusi = "".join(f"User-agent: {nome}\n" for nome in ADDESTRAMENTO)
        robots = f"{esclusi}Disallow: /\n\nUser-agent: *\nAllow: /\n\nSitemap: {DOMINIO}/sitemap.xml\n"
        voci = "".join(f"  <url><loc>{u}</loc></url>\n" for u in sorted(indirizzi))
        (dist / "sitemap.xml").write_text(
            '<?xml version="1.0" encoding="UTF-8"?>\n'
            f'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n{voci}</urlset>\n',
            encoding="utf-8",
        )
    else:
        robots = "User-agent: *\nDisallow: /\n"
    (dist / "robots.txt").write_text(robots, encoding="utf-8")
    (dist / "_redirects").write_text(reindirizzamenti(legali), encoding="utf-8")
    intestazioni = (SRC / "_headers").read_text(encoding="utf-8")
    if all(c["foto_locale"] or not c.get("foto") for c in attive):  # foto tutte nostre: il sito vecchio non serve più
        intestazioni = intestazioni.replace(" https://rilegaretesi.it;", ";")
    (dist / "_headers").write_text(intestazioni, encoding="utf-8")
    shutil.copyfile(SRC / "sw.js", dist / "sw.js")
    (dist / "llms.txt").write_text(env.get_template("llms.txt").render(dati=dati, dominio=DOMINIO), encoding="utf-8")
    (dist / ".nojekyll").write_text("", encoding="utf-8")
    print(f"Sito generato in {dist} ({len(pagine)} pagine)")


if __name__ == "__main__":
    main()
