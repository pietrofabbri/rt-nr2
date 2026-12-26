#!/usr/bin/env python3
"""Prove sul sito generato: python3 strumenti/prova_sito.py

Costruisce staging e produzione in una cartella temporanea e controlla link e ancore, titoli,
canonical, sitemap, reindirizzamenti, dati strutturati, prezzi e blocco dei motori di ricerca.
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
import tempfile
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit

from build import materiali_in_vendita

RADICE = Path(__file__).resolve().parent.parent
DOMINIO = "https://rilegaretesi.it"
errori: list[str] = []


def verifica(condizione: object, messaggio: str) -> None:
    if not condizione:
        errori.append(messaggio)


class Pagina(HTMLParser):
    def __init__(self, testo: str) -> None:
        super().__init__()
        self.link: list[str] = []
        self.id: list[str] = []
        self.meta: dict[str, str] = {}
        self.canonical: list[str] = []
        self.jsonld: list[dict] = []
        self.titolo = ""
        self.h1 = 0
        self._in = ""
        self.feed(testo)

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if a.get("id"):
            self.id.append(a["id"])
        if tag == "h1":
            self.h1 += 1
        if tag == "meta":
            self.meta[a.get("name") or a.get("property") or ""] = a.get("content", "")
        if tag == "link" and a.get("rel") == "canonical":
            self.canonical.append(a["href"])
        elif a.get("href"):
            self.link.append(a["href"])
        if a.get("src"):
            self.link.append(a["src"])
        self._in = "json" if a.get("type") == "application/ld+json" else tag if tag == "title" else ""

    def handle_data(self, dati):
        if self._in == "title":
            self.titolo += dati
        elif self._in == "json":
            self.jsonld.append(json.loads(dati))
        self._in = ""


def pubblico(rel: str) -> str:
    return "/" + (rel[:-10] if rel.endswith("index.html") else rel.removesuffix(".html"))


def costruisci(cartella: Path, *opzioni: str) -> dict[str, Pagina]:
    subprocess.run([sys.executable, str(RADICE / "strumenti/build.py"), "--uscita", str(cartella), *opzioni], check=True, stdout=subprocess.DEVNULL)
    return {p.relative_to(cartella).as_posix(): Pagina(p.read_text(encoding="utf-8")) for p in cartella.rglob("*.html")}


def controlla_link(nome: str, cartella: Path, pagine: dict[str, Pagina], produzione: bool) -> None:
    per_indirizzo = {(pubblico(r) if produzione else "/" + r): p for r, p in pagine.items()}
    for rel, p in pagine.items():
        doppi = {i for i in p.id if p.id.count(i) > 1}
        verifica(not doppi, f"{nome} {rel}: id ripetuti {doppi}")
        base = DOMINIO + (pubblico(rel) if produzione else "/" + rel)
        for link in p.link:
            u = urlsplit(urljoin(base, link))
            if u.scheme not in ("http", "https") or u.netloc != "rilegaretesi.it" or u.path.startswith("/wp-content/"):
                continue
            if u.path in per_indirizzo:
                verifica(not u.fragment or u.fragment in per_indirizzo[u.path].id, f"{nome} {rel}: ancora inesistente {link}")
            elif not u.path.endswith(".woff2"):  # i caratteri li scarica l'Action
                verifica((cartella / u.path.lstrip("/")).is_file(), f"{nome} {rel}: link rotto {link}")


def prova_legali(t: Path) -> None:
    """Le pagine legali: mai pubblicate come bozze, complete quando sono approvate. Su una copia del progetto."""
    copia = t / "copia"
    shutil.copytree(RADICE, copia, ignore=shutil.ignore_patterns(".git", "node_modules", "dist"))
    catalogo = copia / "src/data/catalogo.json"
    originale = json.loads(catalogo.read_text(encoding="utf-8"))
    nomi = {"condizioni-di-vendita.html", "garanzia-e-recesso.html", "privacy.html"}

    def lancia(*opzioni: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run([sys.executable, str(copia / "strumenti/build.py"), "--uscita", str(t / "legali"), *opzioni], capture_output=True, text=True)

    def scrivi(approvate: str | None, rea: str | None, giorni: int | None) -> None:
        dati = json.loads(json.dumps(originale))
        dati["legali"] = {"approvate": approvate, "rea": rea, "pec": rea and "prova@pec.example"}
        dati["ordini"]["giorni_dati_non_pagati"] = giorni
        catalogo.write_text(json.dumps(dati), encoding="utf-8")

    scrivi(None, None, None)
    verifica(lancia("--produzione").returncode == 0 and not any((t / "legali" / n).exists() for n in nomi), "legali: pubblicate senza approvazione")
    verifica(lancia("--produzione", "--bozze-legali").returncode != 0, "legali: bozze ammesse in produzione")
    verifica(lancia("--bozze-legali").returncode == 0 and all("Bozza da far leggere" in (t / "legali" / n).read_text() for n in nomi), "legali: bozza senza avviso")
    (copia / "src/assets/img/avviso-garanzia-legale.png").write_bytes(b"prova")
    for caso in [("2027-01-10", None, 60), ("2027-01-10", "FE-1", None), ("2027-01-10", "FE-1", 60)]:
        scrivi(*caso)
        verifica(lancia("--produzione").returncode != 0, f"legali: approvate anche se incomplete {caso}")
    for p in (copia / "src/legali").glob("*.html"):  # come se qualcuno le avesse completate
        p.write_text(re.sub(r"\[DA COMPLETARE[^\]]*\]", "testo", p.read_text(encoding="utf-8")), encoding="utf-8")
    r = lancia("--produzione", "--api-ordini", "/api")
    verifica(r.returncode == 0, f"legali: complete ma non si costruiscono {r.stderr[-300:]}")
    if r.returncode == 0:
        pagine = {p.relative_to(t / "legali").as_posix(): Pagina(p.read_text(encoding="utf-8")) for p in (t / "legali").rglob("*.html")}
        controlla_link("legali", t / "legali", pagine, True)
        verifica(all("/privacy" in p.link or "privacy" in p.link or "../privacy" in p.link for p in pagine.values()), "legali: manca il link in una pagina")
        verifica("condizioni-di-vendita" in pagine["configura.html"].link, "legali: manca il richiamo prima del pagamento")
        testo = (t / "legali/condizioni-di-vendita.txt").read_text(encoding="utf-8")
        verifica(testo.startswith("Condizioni di vendita\n") and "<" not in testo and "su misura" in testo and "Bozza" not in testo, "legali: testo da allegare")
        verifica("Mostra l'email" not in testo and "Mostra il telefono" not in testo, "legali: nel testo da allegare mancano i recapiti")


def main() -> int:
    dati = json.loads((RADICE / "src/data/catalogo.json").read_text(encoding="utf-8"))
    with tempfile.TemporaryDirectory() as t:
        staging, prod = Path(t) / "staging", Path(t) / "prod"
        pagine_s = costruisci(staging)
        pagine = costruisci(prod, "--produzione")
        controlla_link("staging", staging, pagine_s, False)
        controlla_link("produzione", prod, pagine, True)

        # Lo staging resta chiuso
        verifica("Disallow: /" in (staging / "robots.txt").read_text(), "staging: robots.txt aperto")
        verifica(not (staging / "sitemap.xml").exists(), "staging: c'è una sitemap")
        for rel, p in pagine_s.items():
            verifica("noindex" in p.meta.get("robots", ""), f"staging {rel}: manca noindex")
            verifica(not p.canonical, f"staging {rel}: canonical verso il sito vero")

        # Produzione
        nascoste = {"404.html", "ordine.html"}
        visibili = {r: p for r, p in pagine.items() if r not in nascoste}
        sitemap = set(re.findall(r"<loc>(.*?)</loc>", (prod / "sitemap.xml").read_text()))
        verifica(sitemap == {DOMINIO + pubblico(r) for r in visibili}, "sitemap diversa dalle pagine pubblicate")
        verifica(f"Sitemap: {DOMINIO}/sitemap.xml" in (prod / "robots.txt").read_text(), "robots.txt non cita la sitemap")
        for campo in ("titolo", "descrizione"):
            valori = [p.titolo if campo == "titolo" else p.meta["description"] for p in visibili.values()]
            verifica(len(valori) == len(set(valori)), f"{campo}: valori ripetuti")
        verifica("@pec.it" not in (prod / "assets/catalogo.json").read_text(encoding="utf-8"), "catalogo pubblico: PEC in chiaro")
        for rel, p in pagine.items():
            nota = "da confermare prima del lancio|foto provvisorie|versione di prova"
            verifica(not re.search(nota, (prod / rel).read_text(encoding="utf-8"), re.I), f"{rel}: nota interna visibile in produzione")
            verifica(p.h1 == 1, f"{rel}: {p.h1} h1")
            verifica(not re.search(r"0532 ?208932|info@rilegaretesi|@pec\.it", (prod / rel).read_text(encoding="utf-8")), f"{rel}: recapito in chiaro")
            if rel in nascoste:
                verifica("noindex" in p.meta.get("robots", "") and not p.canonical, f"{rel}: va nascosta")
                continue
            verifica("robots" not in p.meta, f"{rel}: chiusa ai motori")
            verifica(p.canonical == [DOMINIO + pubblico(rel)], f"{rel}: canonical {p.canonical}")
            verifica(len(p.meta["description"]) <= 165, f"{rel}: descrizione di {len(p.meta['description'])} caratteri")
            verifica(p.meta["og:title"] == p.titolo, f"{rel}: og:title diverso dal titolo")
            verifica(p.jsonld[0]["@type"] == "LocalBusiness", f"{rel}: manca LocalBusiness")

        # Dati strutturati dei prodotti: i prezzi sono quelli del listino
        stampa = [s["prezzo"] for s in dati["stampa"]]
        in_vendita = materiali_in_vendita(dati)
        for f in in_vendita:
            rel = f"copertine/{f['nome'].lower().replace(' ', '-')}.html"
            prodotti = [j for j in pagine[rel].jsonld if j["@type"] == "Product"] if rel in pagine else []
            verifica(len(prodotti) == 1, f"{rel}: manca Product")
            if prodotti:
                o = prodotti[0]["offers"]
                verifica((o["lowPrice"], o["highPrice"]) == (f["prezzo"] + min(stampa), f["prezzo"] + max(stampa)), f"{rel}: prezzi {o}")
        citate = {c for c in re.findall(r"copertina=(CP-\d+)", "".join((prod / r).read_text() for r in pagine if r.startswith("copertine/")))}
        verifica(citate == {c["codice"] for c in dati["copertine"] if c["disponibile"] and c["finitura"] in {f["nome"] for f in in_vendita}}, "galleria: mancano copertine")

        # Pagina prezzi: ogni somma copertina più stampa del listino (o prezzo fisso senza PDF), e nessun altro prezzo in tabella
        tabella = re.search(r'<table class="tabella tabella--listino">.*?</table>', (prod / "prezzi.html").read_text(), re.S).group(0)
        attesi = sorted([p + s for s in [*stampa, dati["senza_pdf"]["prezzo"]] for p in {f["prezzo"] for f in in_vendita}])
        verifica(sorted(map(int, re.findall(r"<strong>(\d+)\s€</strong>", tabella))) == attesi, "prezzi: tabella diversa dal listino")

        # Reindirizzamenti: sintassi, destinazione esistente, un salto solo, nessun giro
        regole = [r.split() for r in (prod / "_redirects").read_text().splitlines() if r and not r.startswith("#")]
        sorgenti = {r[0] for r in regole}
        esistenti = {pubblico(r) for r in pagine}
        verifica(len(sorgenti) == len(regole), "_redirects: righe ripetute")
        for r in regole:
            verifica(len(r) == 3 and r[2] == "301", f"_redirects: {r}")
            verifica(r[1] in esistenti, f"_redirects: {r[1]} non esiste")
            verifica(r[1] not in sorgenti, f"_redirects: {r[0]} fa più di un salto")
            verifica(r[0] not in esistenti, f"_redirects: {r[0]} copre una pagina vera")

        prova_legali(Path(t))

    for e in errori:
        print("ERRORE:", e)
    print(f"{len(pagine)} pagine, {len(regole)} reindirizzamenti · {len(errori)} errori")
    return 1 if errori else 0


if __name__ == "__main__":
    sys.exit(main())
