"""Sezioni e campi liberi scritti dal pannello. File uguale in vlc-nr2 e in rt-nr2.

Una sezione: {"id", "sito", "pagina": "index.html", "prima": testo dell'h2 davanti a cui va (vuoto: in fondo),
"titolo", "testo": righe vuote = paragrafi, "foto": [{"file": nome in assets/foto/, "testo"}], "campi": [{"nome", "valore"}],
"scritta" e "vai": pulsante verso una pagina interna, "visibile"}. Tutto è testo semplice: l'HTML si scrive come testo.
"""
import re
from html import escape, unescape


def campi_pieni(campi) -> list[dict]:
    """Solo i campi con un nome e un valore: gli altri non si mostrano."""
    return [c for c in campi or [] if str(c.get("nome") or "").strip() and str(c.get("valore") or "").strip()]


def campi_html(campi) -> str:
    righe = "".join(f"<dt>{escape(str(c['nome']).strip())}</dt><dd>{escape(str(c['valore']).strip())}</dd>" for c in campi_pieni(campi))
    return f'<dl class="dati">{righe}</dl>' if righe else ""


def interno(percorso) -> str:
    """Un percorso dentro il sito, oppure niente: né altri siti, né cartelle di sopra, né javascript."""
    p = str(percorso or "").strip()
    return p if re.fullmatch(r"[A-Za-z0-9][\w./-]*(#[\w-]+)?", p, re.ASCII) and ".." not in p and "//" not in p else ""


def _sezione(s: dict, su: str, classe: str) -> str:
    pezzi = [f"<h2>{escape(s['titolo'].strip())}</h2>"] if (s.get("titolo") or "").strip() else []
    pezzi += [f"<p>{escape(p.strip()).replace(chr(10), '<br>')}</p>" for p in re.split(r"\n\s*\n", s.get("testo") or "") if p.strip()]
    foto = [(interno(f.get("file")), escape((f.get("testo") or "").strip())) for f in s.get("foto") or []]
    foto = "".join(f'<figure><img src="{su}assets/foto/{f}" alt="{t}" loading="lazy">{f"<figcaption>{t}</figcaption>" if t else ""}</figure>' for f, t in foto if f)
    pezzi += [f'<div class="libera__foto">{foto}</div>'] if foto else []
    pezzi += [campi_html(s.get("campi"))]
    vai = interno(s.get("vai"))
    if vai and (s.get("scritta") or "").strip():
        pezzi.append(f'<p><a class="bottone" href="{su}{vai}">{escape(s["scritta"].strip())}</a></p>')
    corpo = "".join(pezzi)
    return f'<section class="{classe}">{corpo}</section>\n' if corpo else ""


def _testo(h: str) -> str:
    return " ".join(unescape(re.sub(r"<[^>]+>", "", h)).split()).casefold()


def inserisci(html: str, sezioni: list[dict], pagina: str, su: str = "", sito: str | None = None) -> str:
    """Mette nell'HTML già pronto le sezioni visibili di questa pagina, nell'ordine del file."""
    for s in sezioni or []:
        if s.get("pagina") != pagina or s.get("visibile") is False or (sito and s.get("sito") != sito):
            continue
        inizio, fine = html.find("<main"), html.rfind("</main>")
        if inizio < 0 or fine < 0:
            continue
        dove, cerca = fine, _testo(s.get("prima") or "")
        for h2 in re.finditer(r"<h2\b[^>]*>(.*?)</h2>", html[inizio:fine], re.S) if cerca else ():
            if _testo(h2[1]) == cerca:
                dove = inizio + h2.start()
                apre, chiude = html.rfind("<section", inizio, dove), html.rfind("</section>", inizio, dove)
                sciolto = apre <= chiude
                dove = dove if sciolto else apre
                break
        else:
            sciolto = False
        html = html[:dove] + _sezione(s, su, "libera" if sciolto else "sezione libera") + html[dove:]
    return html
