---
titolo: Stesso stile in tutte le pagine delle tesi
stato: accettato
creato: 2026-12-26
aggiornato: 2026-12-26
tag: [decisioni, sito, grafica]
sintesi: Ogni pagina ha la stessa apertura, gli stessi margini e gli stessi bordi di carta; disegni e titoli sono più precisi.
---

# 0015 · Stesso stile in tutte le pagine delle tesi

## Contesto

La direzione della decisione 0013 piace, ma i disegni erano un po' approssimativi e le pagine interne, a partire da Prezzi, avevano margini e riquadri diversi dalla pagina iniziale.

## Decisione

- Ogni pagina interna si apre con la stessa fascia color miele (`.cima`): titolo, una frase e un disegno, una foto o il libro. Il configuratore resta com'è, con il libro sempre in vista.
- Un solo margine per tutto il sito, allineato al marchio; i testi restano larghi al massimo 46rem.
- Le sezioni da mettere in risalto usano la fascia con il bordo strappato (`.fascia.banda`), non riquadri colorati.
- Titoli in Alegreya al posto di Averia Serif Libre; Caveat non si usa più.
- Disegni con un tratto più fermo, foto quasi dritte, angoli regolari.
- Prezzi: schema con i disegni, listino a righe su carta bianca, esempi come scontrini.

## Alternative considerate

| Alternativa | Perché scartata |
| --- | --- |
| Rifare solo la pagina Prezzi | Le altre pagine interne avevano lo stesso problema |
| Foto in apertura su ogni pagina | Mancano foto nostre adatte |

## Conseguenze

- ✅ Le pagine nuove prendono lo stile usando `.cima` e `.banda`.
- ⚠️ Quando arrivano le foto della bottega, alcune aperture possono sostituire il disegno.
