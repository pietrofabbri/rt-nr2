---
titolo: "Guida al lancio, passo per passo"
stato: proposto
creato: 2026-12-24
aggiornato: 2026-12-25
tag: [lancio, guida, cloudflare, stripe, dominio]
sintesi: "Per Pietro: aprire i conti, mettere le chiavi, pubblicare la prova, fare un ordine finto, passare il dominio e tornare al sito vecchio."
---

# Guida al lancio, passo per passo

Il codice è pronto. Qui c'è quello che può fare solo una persona, nell'ordine giusto. Servono un computer, il telefono e chi firma per Volta la carta.

**Come leggerla.** I nomi dei comandi, dei file e dei pulsanti di GitHub di questo progetto sono stati controllati sul codice. I siti di Cloudflare, Stripe e Resend non si potevano aprire: dove leggi *(da verificare)*, il nome del menu o la regola può essere diverso.

## Tre regole

1. **Una chiave si copia in un posto solo**: quello scritto nella tabella del passo 3. Mai in chat, in un'email, in un file del progetto o in un commento. Questa repo è pubblica.
2. Se una chiave finisce nel posto sbagliato, va **annullata e rifatta** dal sito che l'ha data. Cancellare il messaggio non basta.
3. Prima si fa tutto con l'ambiente **prova**. Il sito vecchio continua a vendere fino al passo 8.

## 1. Aprire i conti

Tutti intestati a Volta la carta, con un'email della bottega e la verifica in due passaggi. Salva i codici di recupero in un posto sicuro.

| Conto | A che cosa serve | Che cosa preparare |
| --- | --- | --- |
| Cloudflare | Sito, ordini, PDF, accesso al laboratorio | Email. Per R2, lo spazio dei PDF, può chiedere una carta anche se resti nella parte gratuita *(da verificare)* |
| Stripe | Pagamenti | Partita IVA, documento del titolare, IBAN. La verifica può durare giorni: è il primo da aprire |
| Resend | Email degli ordini | Email, e l'accesso ai DNS del dominio |

In Cloudflare apri una volta queste tre pagine, così si attivano:

- **Workers**: scegli il nome dell'indirizzo gratuito, che finisce con `workers.dev`.
- **R2**: accetta le condizioni.
- **Zero Trust**: scegli un nome di squadra. L'indirizzo sarà `nome.cloudflareaccess.com`.

In Resend aggiungi il dominio `rilegaretesi.it` in una regione europea *(da verificare)*. Resend mostra alcune righe da aggiungere ai DNS. Aggiungile dove il dominio è gestito oggi, **senza toccare quelle che ci sono**: la posta di `info@rilegaretesi.it` deve continuare a funzionare. Aspetta che il dominio risulti verificato.

## 2. Collegare GitHub a Cloudflare

Serve a pubblicare con un pulsante.

1. In Cloudflare crea un **API Token** personalizzato, limitato al conto di Volta la carta. Permessi *(nomi da verificare)*: *Workers Scripts: Edit*, *D1: Edit*, *Workers R2 Storage: Edit*, *Account Settings: Read*.
2. Su GitHub apri la repo, poi *Settings › Environments*. Crea due ambienti: `prova` e `produzione`.
3. In ognuno aggiungi due *Environment secrets*: `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID`. Il codice del conto si legge nel pannello di Cloudflare.
4. In `produzione`, alla voce sui rami ammessi, lascia solo `main`.

Metti i segreti **negli ambienti**, non tra i segreti generali della repo. Con quelli generali partirebbero anche le pubblicazioni vecchie del sito di prova e della funzione colore, che chiedono altri permessi.

## 3. Prima pubblicazione di prova

Il lavoro deve essere già su `main`: il pulsante compare solo allora.

1. Su GitHub: *Actions › Pubblica il negozio › Run workflow*. Scegli `prova` e avvia.
2. L'Action fa le prove, crea l'archivio degli ordini e lo spazio dei PDF nell'Unione europea, poi pubblica.
3. Apri `https://rilegaretesi-prova.NOME.workers.dev`, con il nome scelto al passo 1. In alto c'è la striscia «Versione di prova: pagamenti finti».

Gli ordini sono ancora chiusi, perché mancano le chiavi. Mettile in Cloudflare: *Workers › rilegaretesi-prova › Settings › Variables and Secrets*, **sempre di tipo Secret** *(nomi da verificare)*. Quelle di altro tipo si cancellano alla pubblicazione successiva.

| Nome, da copiare così | Da dove viene |
| --- | --- |
| `STRIPE_SECRET_KEY` | Stripe, **modalità test**: chiave che comincia con `sk_test_`. Meglio una chiave limitata, `rk_test_`, con il solo permesso di scrivere le *Checkout Sessions* *(da verificare)* |
| `STRIPE_WEBHOOK_SECRET` | Stripe, passo 4: comincia con `whsec_` |
| `RESEND_API_KEY` | Resend: chiave con il solo permesso di inviare |
| `ACCESS_SQUADRA` | `nome.cloudflareaccess.com`, senza `https://` |
| `ACCESS_APPLICAZIONE` | Cloudflare, passo 5: il codice AUD |

Una chiave Stripe vera messa nella prova non funziona: il programma la rifiuta. Lo stesso vale per una chiave di prova in produzione.

## 4. Dire a Stripe dove mandare le conferme

In Stripe, modalità test, crea un *webhook* *(nome del menu da verificare)*:

- Indirizzo: `https://rilegaretesi-prova.NOME.workers.dev/api/stripe-hook`
- Eventi, questi quattro: `checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`

Copia il codice `whsec_…` in `STRIPE_WEBHOOK_SECRET`.

Poi apri `…/api/salute`. Se risponde `{"bene":true}` le chiavi ci sono tutte. Se risponde altro, i registri del programma in Cloudflare dicono **quale nome** manca, mai il valore.

## 5. Chiudere il laboratorio

La pagina `/laboratorio` mostra nomi, indirizzi e PDF dei clienti. Finché non fai questo passo non entra nessuno, nemmeno tu.

1. In *Zero Trust › Access › Applications* crea un'applicazione *Self-hosted* *(da verificare)*.
2. Aggiungi **due** indirizzi alla stessa applicazione: `rilegaretesi-prova.NOME.workers.dev/laboratorio` e `rilegaretesi-prova.NOME.workers.dev/api/laboratorio`.
3. Regola: *Allow*, solo le email delle persone della bottega. Accesso con un codice via email.
4. Copia il codice AUD in `ACCESS_APPLICAZIONE`.

**Controllo:** apri `/laboratorio` in una finestra anonima. Deve chiedere l'email. Con un'email fuori elenco non deve arrivare nessun codice valido.

## 6. L'ordine di prova

Stripe ha carte finte per la modalità test. Le più usate *(da verificare sulla pagina «Testing» di Stripe)*: `4242 4242 4242 4242` paga, `4000 0000 0000 0002` viene rifiutata. Data futura e codice a piacere. **Mai una carta vera.**

Usa la tua email. L'avviso per il laboratorio arriva davvero a `info@rilegaretesi.it`: avvisa chi la legge.

**Già provato con simulatori** (24 e 25 dicembre): tutte le righe della tabella, tranne il rimborso e il CSV aperto in Excel, più i guasti. Il programma era quello vero, nel motore di Cloudflare sul computer. Stripe, email e telefoni erano finti. Resta quello che un simulatore non vede, in cinque prove brevi:

1. **Da un iPhone vero**, con rete mobile e una tesi vera di almeno 100 MB: scegli il file, paga con `4000 0025 0000 3155` *(da verificare: è la carta che chiede il 3D Secure)*, annulla la verifica, poi completala. Guarda che la pagina non si chiuda da sola mentre legge il file.
2. **Da un Android vero**: a metà caricamento attiva la modalità aereo, poi toglila e ripremi.
3. **In Stripe**, alla pagina del webhook: gli avvisi di questi ordini hanno tutti risposta 200. Poi rimborsa un ordine di prova.
4. **Nella posta**: le due email sono arrivate, e non nello spam. In laboratorio apri il PDF e stampane una pagina.
5. **Il giorno dopo**, in Cloudflare: nello spazio `rilegaretesi-prova`, cartella `copie/`, c'è il file con la data. Poi prova il ripristino del passo 10.

La tabella resta come elenco completo, se una di queste va storta.

| Prova | Che cosa deve succedere |
| --- | --- |
| Ordine con corriere, dal telefono, con una tesi pesante | Il PDF si carica con la percentuale, poi si apre Stripe con l'importo giusto |
| Carta rifiutata, poi carta buona | Stripe fa riprovare. Un solo pagamento |
| Freccia indietro dalla pagina di Stripe | L'ordine resta «da pagare» e si può riprendere |
| Rete spenta a metà caricamento | Il sito lo dice. Ripremendo, riparte da dove era |
| Dopo il pagamento | Pagina «pagato», email al cliente ed email al laboratorio, non nello spam |
| Laboratorio | L'ordine compare, il PDF si scarica e si stampa. «In lavorazione», poi «Spedito» con il codice: arriva l'email |
| Annullamento e rimborso | Dal pannello si annulla. **Il rimborso si fa a mano in Stripe**: il pannello lo ricorda. Se Stripe dice che la pagina era già pagata, compare un avviso |
| Elenco del mese | Il file CSV si apre in Excel |

Se qualcosa non va, il numero dell'ordine e l'ora bastano per cercare il guasto.

## 7. Prima di aprire davvero

Queste cose bloccano la produzione o fanno danni se si saltano.

- **Pagine legali.** Le bozze sono in `src/legali/`. Per leggerle: `python3 strumenti/build.py --bozze-legali`, poi apri `dist/condizioni-di-vendita.html`, `dist/garanzia-e-recesso.html` e `dist/privacy.html`. Le legge un professionista, poi si riempiono le parti `[DA COMPLETARE …]`.
- **Avviso europeo sulla garanzia.** Si scarica dal [sito del Ministero](https://www.mimit.gov.it/it/normativa/notifiche-e-avvisi/avviso-armonizzato-ed-etichetta-di-durabilita-armonizzata) e si salva, a colori e senza modifiche, come `src/assets/img/avviso-garanzia-legale.png`.
- **Dati da scrivere in `src/data/catalogo.json`:** `legali.rea`, `legali.pec`, `ordini.giorni_dati_non_pagati` (almeno 30) e, per ultima, `legali.approvate` con la data, per esempio `"2027-01-10"`. Se manca qualcosa il sito non si costruisce e dice che cosa. Solo dopo compaiono le pagine, i link e la riga sul prodotto su misura. Le condizioni si allegano da sole all'email di conferma.
- **Foto.** `python3 strumenti/scarica_foto.py` copia le 88 foto dal sito vecchio nel progetto. Va fatto finché WordPress è acceso.
- **Prezzi e chiusure.** Confronta il catalogo con il Registro VLC. Scrivi le ferie in `ordini.chiusure`.
- **Copie del sito vecchio.** File e database di WordPress, scaricati e riaperti altrove per prova. Ordini e fatture esportati.

Poi si prepara la produzione, ancora senza toccare il dominio:

1. In GitHub, ambiente `produzione`, aggiungi la *variabile* (non segreto) `SITO_PRODUZIONE` con `https://rilegaretesi.NOME.workers.dev`, senza barra finale.
2. *Run workflow*, scegli `produzione` e scrivi `PUBBLICA`.
3. Ripeti i passi 3, 4 e 5 sul programma `rilegaretesi`, con le chiavi **vere** di Stripe, un webhook nuovo e un'applicazione di Access nuova.
4. **Ordine vero:** una tesi vera, pagata, stampata, poi rimborsata. È l'ultima prova.

L'indirizzo `workers.dev` di produzione accetta pagamenti veri: non darlo in giro.

## 8. Il passaggio del dominio

### Qualche giorno prima: i DNS passano a Cloudflare, il sito resta quello vecchio

Il dominio si collega al programma solo se i suoi DNS sono su Cloudflare *(da verificare)*. Si fa prima, con calma, perché così il giorno del lancio cambia una riga sola.

1. **Esporta e salva tutti i DNS attuali**, con la data. È la chiave del ritorno.
2. In Cloudflare aggiungi `rilegaretesi.it`. Confronta riga per riga con l'elenco salvato: Cloudflare può non trovarle tutte. **Attenzione alla posta**: `MX`, `SPF`, `DKIM`, `DMARC` e le righe di Resend.
3. Lascia le righe del sito e della posta su «solo DNS», senza la nuvola arancione.
4. Se il dominio usa DNSSEC, spegnilo prima dal registrar e aspetta: cambiare i server con DNSSEC attivo rende il dominio irraggiungibile.
5. Dal registrar cambia i *nameserver* con quelli di Cloudflare. Può volerci fino a un giorno o due.
6. Controlla: il sito vecchio si apre, `info@rilegaretesi.it` riceve e invia.

### Il giorno del lancio

1. Nel sito vecchio chiudi gli ordini nuovi e finisci quelli aperti.
2. Fai una foto dello schermo alle righe DNS di `rilegaretesi.it` e `www`.
3. In Cloudflare: *Workers › rilegaretesi › Settings › Domains & Routes*, aggiungi il dominio `rilegaretesi.it` *(da verificare)*. Se dice che esiste già una riga, cancella quella del vecchio sito: è nella foto.
4. Per `www`, crea una *Redirect Rule* permanente (301) verso `https://rilegaretesi.it`, mantenendo il resto dell'indirizzo.
5. In GitHub cambia `SITO_PRODUZIONE` in `https://rilegaretesi.it` e ripubblica in produzione.
6. In Stripe cambia l'indirizzo del webhook in `https://rilegaretesi.it/api/stripe-hook`. Modifica quello che c'è, così il codice `whsec_` resta lo stesso *(da verificare)*.
7. In Access aggiungi `rilegaretesi.it/laboratorio` e `rilegaretesi.it/api/laboratorio` **alla stessa applicazione**, così il codice AUD non cambia.
8. Controlla `https://rilegaretesi.it/api/salute`, un vecchio indirizzo come `/acquisto-tesi/`, `/laboratorio` da finestra anonima, la posta, un ordine vero.
9. Crea la variabile generale della repo `SITO_ATTIVO` con `https://rilegaretesi.it`: *Settings › Secrets and variables › Actions › Variables*. Da lì GitHub controlla il sito ogni ora e avvisa per email se non risponde. Va provata una volta a mano: *Actions › Il sito risponde? › Run workflow*.
10. Search Console: invia `https://rilegaretesi.it/sitemap.xml`. Aggiorna il link nella scheda Google.

## 9. Tornare indietro

| Che cosa succede | Che cosa fare |
| --- | --- |
| L'ultima modifica ha rotto qualcosa | In Cloudflare: *Workers › rilegaretesi › Deployments*, scegli la versione prima e *Rollback*. Da terminale: `npx wrangler@4.177.0 rollback --name rilegaretesi`. L'archivio degli ordini non torna indietro, ed è giusto così |
| Vanno fermati gli ordini, ma non il sito | In Cloudflare, dove stanno le chiavi, aggiungi il segreto `ORDINI_CHIUSI` con valore `si`. Il sito resta aperto e dice di telefonare. Conferme di pagamento, stato degli ordini, laboratorio e cancellazione dei PDF continuano. Per riaprire, cancellalo |
| Va rimesso il sito vecchio | In Cloudflare togli il dominio `rilegaretesi.it` dal programma e la regola di `www`. Rimetti le righe DNS della foto. Riapri gli ordini in WordPress. Di solito bastano pochi minuti |
| Dati di un cliente visibili ad altri | Prima chiudi gli ordini, poi chiama chi segue la privacy: se va avvisato il Garante, ci sono 72 ore |

Dopo un ritorno al sito vecchio **il programma nuovo resta acceso** su `workers.dev`: i clienti che hanno già pagato vanno serviti dal laboratorio. Mettigli `ORDINI_CHIUSI`. Access deve avere ancora i due indirizzi `workers.dev`. Il link nelle email già partite non si aprirà: avvisa quei clienti per telefono o email.

Tieni il sito vecchio pronto per 30 giorni, con gli ordini chiusi.

## 10. Se si perde l'archivio degli ordini

Ogni notte il programma salva una copia in R2, nella cartella `copie/`, e tiene le ultime due settimane. I PDF non ci sono. Prima guarda se basta la funzione *Time Travel* di D1, che riporta l'archivio a un'ora passata *(da verificare)*.

Per usare la copia, da terminale e con l'aiuto di Claude per i comandi, **mai incollando il contenuto in chat**:

1. Chiudi gli ordini, come nella tabella del passo 9.
2. In `ordini/wrangler.toml`, parte `env.produzione`, cambia `database_name` in `rilegaretesi-2`. Ripubblica: l'Action crea il nuovo archivio, vuoto.
3. Scarica la copia e rimettila dentro, con la data giusta al posto di quella d'esempio:

   ```bash
   npx wrangler@4.177.0 r2 object get rilegaretesi/copie/2027-01-20.json --remote --jurisdiction eu --file copia.json
   node ordini/ripristina.mjs copia.json > ripristino.sql
   npx wrangler@4.177.0 d1 execute rilegaretesi-2 --remote --file ripristino.sql
   rm copia.json ripristino.sql
   ```

4. Guarda il laboratorio, poi riapri gli ordini.

Il terminale chiede di entrare in Cloudflare con il browser. In locale il ripristino è provato a ogni modifica. Su Cloudflare va provato una volta con l'ambiente `prova`, prima del lancio: lì lo spazio si chiama `rilegaretesi-prova`.

## Che cosa tenere d'occhio

- Ogni giorno, all'inizio: il pannello mostra gli ordini con avvisi. Un avviso significa pagamento strano, email non partita o PDF da controllare a mano.
- **Facciate.** Con le impostazioni attuali, pensate per il piano gratuito, il server non ricontrolla il numero di facciate: lo dice il pannello, e il laboratorio lo confronta con il PDF. Con il piano Workers a pagamento si mette `CONTA_FACCIATE_FINO_A_MB = "20"` in `ordini/wrangler.toml`.
- Le spese di Cloudflare: attiva un avviso di spesa *(da verificare)*.
