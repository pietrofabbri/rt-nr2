---
titolo: "Flusso d'ordine: che cosa c'è e che cosa manca"
stato: proposto
creato: 2026-12-24
aggiornato: 2026-12-24
tag: [ordini, pagamenti, pdf, lancio]
sintesi: "Il percorso dall'invio del PDF alla consegna funziona in locale con servizi finti; elenco di stati, regole, collegamenti mancanti e scelte aperte."
---

# Flusso d'ordine

**In breve.** Il percorso va dall'inizio alla fine, ma solo in locale e con servizi finti. Per ordini veri servono i conti Cloudflare, Stripe e Resend, le pagine legali e le scelte in fondo a questa pagina. Il codice sta in `ordini/` e nessuna Action lo pubblica.

## Provarlo

```bash
node ordini/locale/server.mjs
```

Serve Node 22.13 o più recente e Python con Jinja. Poi apri `http://localhost:8790`: il sito è quello di produzione, il pagamento è una pagina finta. Il laboratorio è su `/finta/laboratorio`, le email su `/finta/posta`. Un pulsante sposta l'orologio avanti di 31 giorni. Tutto sta in memoria: chiuso il programma, non resta niente.

| Prova | Comando |
| --- | --- |
| Regole, prezzi, stati, firme, 30 giorni | `node --test ordini/prove.test.mjs` |
| Percorso nel browser, telefono e computer | `NODE_PATH=$(npm root -g) node ordini/locale/prova-browser.mjs` |
| Pagine, link, dati per Google, reindirizzamenti | `python3 strumenti/prova_sito.py` |

## Gli otto passi dell'architettura

I passi sono quelli di [architettura-produzione](architettura-produzione.md).

| Passo | Stato |
| --- | --- |
| 1. Configurare, caricare il PDF, contare le facciate | fatto. Conta il browser, il server ricontrolla |
| 2. Corriere o ritiro, con i dati del cliente | fatto |
| 3. Pagamento | finto. Manca il collegamento a Stripe |
| 4. Conferma, ordine registrato, email | fatto con D1 e posta finti. La verifica della firma segue la [documentazione di Stripe](https://docs.stripe.com/webhooks) |
| 5. Pannello del laboratorio | le funzioni ci sono, la pagina è solo di prova. Manca l'accesso protetto |
| 6. Spedito o pronto, con email | fatto con posta finta |
| 7. Richiesta di recensione dopo 3 giorni | non cominciato |
| 8. PDF cancellato dopo 30 giorni | fatto con R2 finto |

## Gli stati

```text
da_caricare > da_pagare > pagato > in_lavorazione > spedito (corriere) > consegnato
                                                  > pronto  (ritiro)   > consegnato
```

Fino alla lavorazione un ordine si può annullare. «Pagato» lo decide solo la conferma firmata del pagamento: dal pannello non si può mettere. Il rimborso si fa a mano da Stripe, e il pannello lo ricorda.

## Le regole

- **Prezzo:** lo calcola il server dal catalogo. Se il totale del browser è diverso, l'ordine si ferma e chiede di ricaricare la pagina.
- **Facciate:** se il PDF ne ha un numero diverso da quello ordinato, il server lo rifiuta. Se non riesce a contarle, l'ordine passa e il laboratorio vede un avviso.
- **Una sola pagina di pagamento** per ordine alla volta. La conferma ricevuta due volte vale una.
- **Importo diverso o pagamento su un ordine annullato:** l'ordine non avanza e resta un avviso.
- **Email non partita:** l'ordine va avanti, l'avviso resta scritto.
- **Link del cliente:** contiene un codice segreto e mostra stato e riepilogo, senza nome, email o indirizzo.
- **30 giorni:** si contano dal caricamento, per ogni ordine, anche mai pagato. Cinque giorni prima il laboratorio viene avvisato se la tesi non è ancora consegnata al corriere o pronta.

La pulizia va lanciata ogni notte. Come seconda rete, R2 ha [regole di scadenza](https://developers.cloudflare.com/r2/buckets/object-lifecycles/) proprie: la documentazione dice che gli oggetti scaduti spariscono di solito entro 24 ore.

## Che cosa manca per gli ordini veri

1. Conti intestati a Volta la carta, poi i collegamenti a Stripe (modalità test), D1, R2 e Resend.
2. Un Worker che unisce `ordini/index.mjs` a quei servizi, con la pulizia notturna.
3. Invio del PDF diretto a R2. Ora il file passa dalla funzione, che lo tiene tutto in memoria: va bene in locale, non per tesi pesanti su un Worker.
4. Accesso protetto al laboratorio, freno alle richieste ripetute, copia notturna degli ordini.
5. Pagine di condizioni e privacy, con il richiamo prima del pagamento.

## Da decidere

| Domanda | Come si comporta ora |
| --- | --- |
| I 30 giorni partono dal caricamento o dalla consegna? | Dal caricamento. Chi ordina più di 30 giorni prima della laurea può perdere il file se la tesi non è stampata prima |
| Il telefono è obbligatorio con il corriere? | Facoltativo |
| Peso massimo del PDF | 200 MB, numero provvisorio |
| Per quanto si tengono i dati degli ordini, e quelli degli ordini mai pagati? | Non si cancellano: manca la regola |
| Zone servite con raccomandata | Il configuratore le tratta ancora come le altre |
