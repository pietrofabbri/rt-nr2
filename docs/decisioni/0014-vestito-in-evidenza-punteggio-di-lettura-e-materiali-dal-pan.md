---
titolo: Vestito in evidenza, punteggio di lettura e materiali dal pannello
stato: accettato
creato: 2026-12-26
aggiornato: 2026-12-26
tag: [decisioni, sito, configuratore]
sintesi: Il configuratore parte dal vestito, dà un punteggio di lettura da 1 a 4 e accetta materiali aggiunti o tolti dal pannello.
---

# 0014 · Vestito in evidenza, punteggio di lettura e materiali dal pannello

## Contesto

Nel configuratore l'abbinamento con il vestito era chiuso in una tendina e non si notava. Mancava un'indicazione chiara di quanto si legge la scritta sulla copertina. I materiali erano fissi, mentre il titolare vuole aggiungerne e toglierne dal pannello.

## Decisione

- «Parti dal tuo vestito» è aperto all'inizio del configuratore e presentato nella pagina iniziale. Senza foto si tocca un vestito di esempio.
- Sotto il libro c'è sempre la lettura da 1 a 4, calcolata dal contrasto tra copertina e scritta: sotto 2 vale 1, da 2 vale 2, da 3 vale 3, da 4,5 vale 4. Il punteggio compare anche accanto a ogni metallizzato e nelle proposte.
- Il metallizzato consigliato è quello con il punteggio più alto.
- Un materiale in `catalogo.json` può avere `nascosta`, `tipo` (`rigida` o `leggera`) e `testo`. Quelli nascosti, senza prezzo o senza colori non compaiono e non si ordinano.
- La foto di un colore è quella caricata dal pannello (`foto` che comincia per `assets/`), altrimenti quella con il nome del codice; senza foto resta la tinta.

## Alternative considerate

| Alternativa | Perché scartata |
| --- | --- |
| Avviso solo quando la scritta si legge poco | Non aiuta a confrontare le scelte |
| Leggera e floreale come tipologie a parte | Sono materiali: si gestiscono come gli altri dal pannello |

## Conseguenze

- ✅ Il titolare cambia i materiali senza interventi sul codice.
- ⚠️ Il punteggio è una stima dai colori: la resa della stampa a caldo va confermata in bottega.
