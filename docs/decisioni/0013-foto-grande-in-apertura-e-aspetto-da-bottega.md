---
titolo: Foto grande in apertura e aspetto da bottega
stato: proposto
creato: 2026-12-26
aggiornato: 2026-12-26
tag: [decisioni, tesi, grafica]
sintesi: Foto grande stabile in apertura, configuratore solo nella sua pagina; carta strappata, filo da cucire, disegni a mano e stampe al posto di riquadri e testo.
---

# 0013 · Foto grande in apertura e aspetto da bottega

## Contesto

Vista la grafica della 0012, Vittoria l'ha trovata ancora squadrata e fredda, con il libro da provare in apertura al posto della foto grande che aveva chiesto e con troppo testo.

## Decisione

- **Apertura:** una foto grande e stabile, con il titolo e un solo pulsante. Il configuratore sta solo in `configura.html`.
- **Forme:** bordi di carta strappata (`strappo.svg`), pulsanti come etichette cucite, foto come stampe appoggiate sul tavolo, angoli irregolari.
- **Schemi:** disegni a mano in `src/templates/disegni.html`, uniti da un filo da cucire. Sotto ognuno una riga, non un paragrafo.
- **Caratteri:** titoli in Averia Serif Libre, testo in Alegreya Sans, didascalie in Caveat.
- **Colori:** amaranto, giallo miele, verde bottiglia, presi dalle carte decorate della bottega. Sostituisce l'aspetto della 0012, non il resto.

## Alternative considerate

| Alternativa | Perché scartata |
| --- | --- |
| Cambiare solo i colori | Già fatto con la 0012, non è bastato |
| Libro da provare in apertura | Vittoria vuole la foto grande |

## Conseguenze

- La foto in apertura è provvisoria: viene da Pexels (cottonbro studio, licenza gratuita, foto 6653226) e in prova lo dice. Va sostituita con una foto della bottega: `src/assets/img/apertura-2200.webp`, `apertura-1200.webp`, `apertura-tel.webp`.
- I disegni si aggiungono in `disegni.html` e si richiamano con `disegno("nome")`.
