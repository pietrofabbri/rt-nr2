---
titolo: Dominio temporaneo su Cloudflare Pages
stato: accettato
creato: 2026-12-20
aggiornato: 2026-12-20
tag: [decisioni, hosting, cloudflare, staging]
sintesi: Il sito delle tesi si prova anche su voltalacarta-tesi.pages.dev, pubblicato dall'Action insieme a GitHub Pages.
---

# 0010 · Dominio temporaneo su Cloudflare Pages

## Contesto

Il 20 dicembre 2026 si è deciso di sviluppare tre siti separati (tesi e legatoria qui; casa editrice ed enti nella repo vlc-nr2), ognuno con un indirizzo temporaneo prima dei domini definitivi. La decisione comune è la 0005 di vlc-nr2.

## Decisione

- Il sito si pubblica anche su **Cloudflare Pages**, progetto `voltalacarta-tesi`, indirizzo `https://voltalacarta-tesi.pages.dev/`.
- Lo carica l'Action «Pubblica lo staging» a ogni push su `main`, con la stessa build di GitHub Pages. Servono i segreti `CLOUDFLARE_API_TOKEN` (permesso *Cloudflare Pages: Edit*) e `CLOUDFLARE_ACCOUNT_ID`, gli stessi della funzione colore; senza, il passo viene saltato con un avviso.
- Resta in prova: avviso di staging e `robots.txt` che esclude i motori di ricerca.

## Alternative considerate

| Alternativa | Perché scartata |
| --- | --- |
| Solo GitHub Pages | Indirizzo diverso da quello degli altri due siti e senza le funzioni di Cloudflare. |

## Conseguenze

- ✅ Le parti dinamiche (funzione colore, poi ordini e pagamenti) si provano sullo stesso fornitore della produzione (vedi `docs/architettura-produzione.md`).
- ⚠️ Se il nome `pages.dev` è occupato, Cloudflare aggiunge un suffisso: l'indirizzo va corretto qui e in `siti.json` di vlc-nr2.
