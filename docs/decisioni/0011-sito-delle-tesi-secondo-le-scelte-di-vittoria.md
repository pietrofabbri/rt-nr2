---
titolo: Sito delle tesi secondo le scelte di Vittoria
stato: accettato
creato: 2026-12-26
aggiornato: 2026-12-26
tag: [decisioni, tesi, grafica, ordini, legatoria]
sintesi: Nome Volta la carta, ordine in una pagina sola, inchiostro e oro, legatoria e pagine Unife; cornice a 10 euro la prima copia e 5 le altre.
---

# 0011 · Sito delle tesi secondo le scelte di Vittoria

## Contesto

Vittoria ha compilato la pagina delle scelte per il sito delle tesi (file del 26 dicembre 2026) e ha chiesto di aggiornare il sito sul dominio Cloudflare. Questa decisione raccoglie che cosa è stato applicato e che cosa aspetta una risposta o un servizio esterno. Sostituisce la grafica della 0009.

## Decisione

- **Nome:** «Volta la carta», con sotto «tesi e legatoria». I siti fratelli si collegano solo dal piè di pagina.
- **Aspetto:** inchiostro e oro su fondo chiaro, niente ombre, pillole o angoli tondi. Senza grazie nelle pagine delle tesi, con le grazie nei titoli della legatoria. Sempre chiaro.
- **Collegamenti:** si sottolineano al passaggio del mouse e con la tastiera.
- **Recapiti:** telefono ed email si vedono solo al clic (`rivela()` in `build.py`), anche nei dati strutturati non ci sono. I moduli preparano un'email.
- **Ordine:** una pagina sola, dalla copertina al pagamento, con il riepilogo sempre in vista. Invio dentro un campo non paga. Fronte e retro è una casella; senza spunta si stampa solo fronte.
- **Cornice decorativa:** 10 € sulla prima copia, 5 € su ognuna delle altre (`decoro` nel catalogo). Il server ricalcola allo stesso modo (`ordini/regole.mjs`).
- **Capacità:** 30 tesi al giorno, scritta nel catalogo ma non ancora usata per bloccare le date.
- **Pagine nuove:** legatoria con cinque lavori, tesi Unife (13 dipartimenti, Rovigo e Adria), quattro guide, impaginazione anche senza stampa, pagina in inglese, ricerca nella pagina «non trovata».
- **Motori di ricerca:** in produzione si escludono i programmi che addestrano le intelligenze artificiali e si ammettono quelli di ricerca; c'è `llms.txt`.
- **Anteprima:** ogni richiesta di modifica si vede su `anteprima.voltalacarta-tesi.pages.dev`.
- **Dati fissi (26 dicembre):** REA e PEC nel catalogo (la PEC solo al clic, mai nel catalogo pubblico); posta su SiteGround; una tesi normale è pronta al più tardi in 3 giorni lavorativi, prima erano 2; carta pavone tolta dai testi; aggiunti i lavori insoliti.

## Alternative considerate

| Alternativa | Perché scartata |
| --- | --- |
| Tutti i vecchi indirizzi verso la pagina iniziale | Restano quelli precisi (per esempio `/faq` verso le domande): chi arriva da Google trova subito la pagina giusta. |
| Una pagina per ogni sede citata nei bandi | «Pieve» e Bolzano non sono confermate: si aggiungono quando lo sono. |

## Conseguenze

- ✅ Si ordina senza cambiare pagina e il prezzo è sempre visibile.
- ⚠️ Mancano dati: prezzo della tesi leggera, della revisione (10 € oppure 10 centesimi a facciata), dell'impaginazione e degli articoli di legatoria; casella email definitiva.
- ⚠️ Aspettano i conti esterni o il server: pagamento, PDF inviato dopo l'ordine, date piene e urgenza, email automatiche, Google Analytics con il suo avviso, Merchant Center.
- ⚠️ Il ritiro con delega (basta l'email inoltrata) è una proposta da confermare con il titolare.
