---
titolo: "Flusso d'ordine: come funziona"
stato: proposto
creato: 2026-12-24
aggiornato: 2026-12-24
tag: [ordini, pagamenti, pdf, lancio]
sintesi: "Il percorso dall'invio del PDF alla consegna: stati, regole, guasti previsti, prove. Pronto e provato in locale; mancano i conti e le scelte in fondo."
---

# Flusso d'ordine

**In breve.** Il codice è completo: sito, ordini, pagamenti, email e laboratorio stanno in un solo programma per Cloudflare. È provato in locale, anche dentro il motore di Cloudflare, con Stripe e Resend finti. Non è pubblicato: servono i conti, le pagine legali e le scelte in fondo. I passi sono nella [guida al lancio](guida-lancio.md).

## Provarlo

```bash
node ordini/locale/server.mjs
```

Serve Node 22.13 o più recente e Python con Jinja. Poi apri `http://localhost:8790`: il sito è quello di produzione, il pagamento è una pagina finta. Il laboratorio è su `/laboratorio`, le email su `/finta/posta`. Un pulsante sposta l'orologio avanti di 31 giorni. Tutto sta in memoria: chiuso il programma, non resta niente.

| Prova | Comando |
| --- | --- |
| Regole, prezzi, stati, firme, 30 giorni, guasti | `node --test ordini/prove.test.mjs` |
| Accesso al laboratorio, Stripe, Resend, preparazione di Cloudflare | `node --test ordini/collegamenti.test.mjs` |
| Programma vero nel motore di Cloudflare, senza conti | `node ordini/locale/prova-worker.mjs` (serve `wrangler`) |
| Percorso nel browser, telefono e computer | `NODE_PATH=$(npm root -g) node ordini/locale/prova-browser.mjs` |
| L'ordine di prova della guida, con i guasti: tesi pesante, carte, rete, email, 30 giorni | `NODE_PATH=$(npm root -g) node ordini/locale/prova-ordine.mjs` (serve anche `wrangler`) |
| Tutte le pagine a 320, 390 e 1280 punti, link, sola tastiera (prima, una volta: `bash strumenti/scarica-font.sh`) | `NODE_PATH=$(npm root -g) node ordini/locale/prova-pagine.mjs` |
| Percorso in WebKit, il motore più vicino a Safari | `xvfb-run -a node ordini/locale/prova-webkit.mjs` (serve `webkit2gtk-driver`; non gira nell'Action) |
| Pagine, link, dati per Google, reindirizzamenti, pagine legali | `python3 strumenti/prova_sito.py` |

L'Action «Prove del sito e degli ordini» le ripete a ogni push, tranne WebKit. Lì la tesi pesante è da 80 MB; in locale è da 200.

## I pezzi

| File in `ordini/` | Che cosa fa |
| --- | --- |
| `worker.mjs`, `wrangler.toml` | Il programma e la sua configurazione, per `prova` e `produzione` |
| `index.mjs` | Tutte le regole: ordine, PDF, pagamento, laboratorio, lavori automatici |
| `archivio.mjs`, `migrazioni/` | Gli ordini su D1 |
| `servizi.mjs` | Stripe e Resend |
| `accesso.mjs`, `pannello.mjs` | Chi entra in laboratorio, e la pagina che vede |
| `ripristina.mjs` | Rimette in piedi una copia notturna |
| `locale/` | Servizi finti e prove |

Degli otto passi di [architettura-produzione](architettura-produzione.md) ne manca uno: la richiesta di recensione tre giorni dopo la consegna.

## Gli stati

```text
da_caricare > da_pagare > pagato > in_lavorazione > spedito (corriere) > consegnato
                                                  > pronto  (ritiro)   > consegnato
```

Fino alla lavorazione un ordine si può annullare. «Pagato» lo decide solo la conferma firmata del pagamento: dal pannello non si può mettere. Il rimborso si fa a mano da Stripe, e il pannello lo ricorda.

## Le regole

- **Prezzo:** lo calcola il server dal catalogo. Se il totale del browser è diverso, l'ordine si ferma e chiede di ricaricare la pagina.
- **PDF:** viaggia a pezzi da 8 MB. Il server controlla peso, inizio e fine del file. Vale solo l'ultimo invio completo.
- **Facciate:** se il server le conta e sono diverse da quelle ordinate, rifiuta il file. Se non può contarle, l'ordine passa e il laboratorio vede un avviso. Con le impostazioni attuali non le conta mai: costa tempo di calcolo che il piano gratuito non dà.
- **Una sola pagina di pagamento** aperta per ordine. Quando l'ordine si annulla o il PDF si cancella, la pagina si chiude.
- **Importo diverso, secondo pagamento o pagamento su un ordine annullato:** l'ordine non avanza e il laboratorio trova un avviso, per rimborsare a mano.
- **Link del cliente:** contiene un codice segreto e mostra stato e riepilogo, senza nome, email o indirizzo.
- **30 giorni:** si contano dal caricamento, per ogni ordine, anche mai pagato. Cinque giorni prima il laboratorio viene avvisato se la tesi non è ancora spedita o pronta.
- **Interruttore:** con `ORDINI_CHIUSI` non si aprono ordini nuovi. Il configuratore lo dice in cima, prima di far compilare. Tutto il resto continua.

## Se qualcosa si interrompe

| Guasto | Che cosa succede |
| --- | --- |
| Rete persa durante l'invio | Tre tentativi per pezzo, poi un messaggio. Ripremendo riparte dai pezzi mancanti |
| Risposta persa dopo l'invio | Ripremendo, il server riconosce il file già arrivato |
| Freccia indietro dalla cassa | Se la pagina è rimasta in memoria si ripreme il pulsante. Se si è ricaricata, in cima c'è «Riprendi l'ordine»: il codice resta in quella scheda del browser finché non si chiude |
| Conferma di Stripe in ritardo | La pagina dice di aspettare e di non pagare di nuovo, e si aggiorna da sola |
| Conferma di Stripe ripetuta | Vale una volta, anche se arrivano insieme |
| Conferma di Stripe mai arrivata | Il giro di ogni ora chiede a Stripe e la recupera |
| Email non partita | Resta in coda e riparte. Il cliente non la riceve due volte |
| Pagina di pagamento scaduta | Il cliente ne apre un'altra dallo stesso ordine |
| Un PDF non si cancella | Avviso, nuovo tentativo dopo un'ora, e la regola di R2 al giorno 31 |
| Archivio perso | Copia di ogni notte su R2, tenute 14 |

## Da decidere

| Domanda | Come si comporta ora |
| --- | --- |
| I 30 giorni partono dal caricamento o dalla consegna? | Dal caricamento. Chi ordina più di 30 giorni prima della laurea può perdere il file se la tesi non è stampata prima |
| Il telefono è obbligatorio con il corriere? | Facoltativo |
| Peso massimo del PDF | 200 MB, numero provvisorio: `ordini.peso_massimo_pdf_mb` del catalogo |
| Per quanto si tengono i dati degli ordini mai pagati? | Non si cancellano. La regola è pronta: si accende scrivendo i giorni in `ordini.giorni_dati_non_pagati` del catalogo |
| E quelli degli ordini pagati? | Non si cancellano: dipende da fisco e privacy |
| Piano di Cloudflare gratuito o a pagamento? | Gratuito, quindi facciate non ricontrollate dal server |
| Zone servite con raccomandata | Il configuratore le tratta ancora come le altre |
