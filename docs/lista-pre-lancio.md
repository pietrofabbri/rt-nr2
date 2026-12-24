---
titolo: "Lista di controllo pre-lancio"
stato: proposto
creato: 2026-12-24
aggiornato: 2026-12-24
tag: [lancio, controlli, seo, normativa, backup]
sintesi: "Cosa controllare prima di mettere online il nuovo sito il 15/01/2027: blocchi veri in testa, esiti delle prove del 24/12, reindirizzamenti e piano di ritorno."
---

# Lista di controllo pre-lancio

Lancio previsto: **15 gennaio 2027**. Prove fatte il 24 dicembre 2026 sul codice di `main` (commit `5e33007`), con la versione di produzione generata in locale.

## In breve

> Aggiornamento del 24 dicembre, branch `cantiere/flusso-e-contenuti`: le righe cambiate dicono **corretto** o **a metà**. Che cosa manca per ordinare davvero è in [flusso-ordine](flusso-ordine.md).

**Oggi il sito non può sostituire quello attuale: non riceve ordini.** Le pagine funzionano bene, sono veloci e leggibili anche dal telefono. Manca invece tutto ciò che viene dopo il pulsante «Paga e invia il PDF».

### I blocchi veri, in ordine

1. **Non si può ordinare davvero.** Il percorso funziona in locale con servizi finti. Mancano i conti Cloudflare, Stripe e Resend, i collegamenti ai servizi veri e il pannello del laboratorio protetto.
2. ~~**Il sito non chiede chi è il cliente.**~~ Fatto: i campi ci sono.
3. **Mancano le pagine legali.** Non ci sono condizioni di vendita, informativa privacy e pagina su recesso e garanzia. Nel piè di pagina manca il numero REA.
4. **Le foto delle 88 copertine stanno sul sito vecchio.** Quando WordPress si spegne o il dominio cambia, spariscono tutte. Vanno copiate prima.
5. **Manca il modo di pubblicare in produzione.** L'Action genera solo la versione di prova, chiusa a Google. GitHub Pages non ammette siti di vendita: serve la pubblicazione su Cloudflare, con dominio e DNS.
6. **I reindirizzamenti sono scritti** in `src/_redirects`. Mancano le due pagine legali e l'elenco completo da Search Console.
7. **Manca la prova di ritorno al sito vecchio.** Il piano è scritto più sotto, ma nessuno l'ha provato.

### Che cosa decidere

| Scelta | Che cosa comporta |
| --- | --- |
| **A. Tenere il 15 gennaio solo se l'8 gennaio i blocchi 1-5 sono chiusi** (consigliata) | Il sito vecchio continua a vendere. Se l'8 manca qualcosa, la data si sposta e non si perde nessun ordine. Il 15 è un venerdì: meglio passare **lunedì 18**, quando bottega e fornitori rispondono subito |
| B. Spostare subito la data | Si lavora senza fretta, ma senza un termine vicino |
| C. Uscire il 15 come vetrina, con gli ordini ancora sul sito vecchio | Serve un secondo indirizzo per uno dei due siti, e il pulsante finale va cambiato. Doppio lavoro |

L'8 gennaio è una proposta: lascia una settimana per l'ordine di prova vero e per il passaggio del dominio.

## Come leggere le tabelle

- **ok**: provato oggi, funziona.
- **difetto**: provato oggi, non va o manca.
- **corretto**: era un difetto, sistemato su questo branch.
- **da provare**: da qui non si può provare. Lo fa Pietro, o un'altra persona se indicata.

«Claude» in ultima colonna vuol dire che il lavoro si può affidare a una sessione di Claude. «Titolare» è chi firma per Volta la carta.

## 1. Flusso d'ordine

| Che cosa | Come si controlla | Esito al 24/12 | Chi |
| --- | --- | --- | --- |
| Configuratore, sei passi | Percorso completo con un PDF di 120 facciate, da telefono e computer | **ok** | Claude |
| Calcolo del prezzo | 2 copie Lucido Bordeaux, 120 facciate, cornice, corriere: 2 × (29 + 9 + 3) + 9 | **ok**: 91 € | Claude |
| Prezzo del colore esatto | Foto di un abito verde di prova, una copia da 120 facciate | **ok**: 57 €, cioè 29 + 9 + 10 + 9 | Claude |
| Prezzi e copertine aggiornati | Confrontare `src/data/catalogo.json` (copia del 24/10/2026) con il Registro VLC | **da provare** | Pietro |
| PDF finto, protetto o danneggiato | Un file di testo rinominato e un PDF con password | **ok**: messaggi chiari | Claude |
| Pagine bianche, orizzontali, non A4 | PDF con una pagina per ogni caso | **ok**: segnalate tutte | Claude |
| Tesi vera e pesante | Un PDF da 100 MB o più, da un telefono non recente | **da provare** | Pietro |
| Oltre 500 facciate | PDF da 501 facciate | **corretto**: diceva «le abbiamo inserite nel prezzo» e lasciava proseguire senza totale | Claude |
| Salto diretto al riepilogo | Clic su «6 Riepilogo» senza facciate | **corretto**: mostrava un totale vuoto | Claude |
| Dati del cliente | Cercare nome, email, telefono, indirizzo | **corretto**: nome, email, telefono facoltativo e indirizzo al passo «Consegna» | Claude |
| Pulsante «Paga e invia il PDF» | Clic nella versione di produzione | **a metà**: con servizi finti l'ordine arriva in fondo. Senza conti veri il sito dice che gli ordini non sono attivi | Claude |
| Dati della fattura | Lasciarli vuoti e pagare | **corretto**: tutti i campi sono richiesti e controllati | Claude |
| Caricamento del PDF, ordine, email, stato dell'ordine, pannello | Seguire gli otto passi di [architettura-produzione](architettura-produzione.md) | **a metà**: provati in locale con servizi finti ([flusso-ordine](flusso-ordine.md)). Mancano i collegamenti veri | Claude |
| Prezzo ricalcolato dal server | Ordine di prova con prezzo cambiato nel browser: deve valere quello del server | **ok** in locale | Claude |
| Conti Cloudflare, Stripe e Resend | Aprirli a nome di Volta la carta, con verifica in due passaggi | **da provare** | Titolare |
| Pagamento di prova | Stripe in modalità test: riuscito, rifiutato, annullato, doppio clic, rimborso | **da provare** quando esiste | Claude, poi Pietro |
| Ordine vero, dall'inizio alla fine | Pagare una tesi vera, stamparla, spedirla o ritirarla, poi rimborsarla | **da provare**: ultimo controllo prima del via | Pietro |
| Cancellazione dei PDF dopo 30 giorni | Regola attiva su R2 e prova con una scadenza breve | **ok** in locale, con l'orologio spostato avanti. Da ripetere su R2 | Claude |

### Tempi e consegna

| Che cosa | Come si controlla | Esito al 24/12 | Chi |
| --- | --- | --- | --- |
| Date di spedizione | Orologio simulato: 15 gennaio prima e dopo le 12, sabato, vigilia dell'Epifania | **ok** | Claude |
| Festivi 2027 | Elenco confrontato con le feste nazionali e con il patrono di Ferrara | **corretto**: mancava il 4 ottobre, festa nazionale dal 2026 ([legge 151/2025](https://www.normattiva.it/eli/stato/LEGGE/2025/10/08/151/CONSOLIDATED)) | Claude |
| Chiusure e ferie della bottega | Il campo `chiusure` del catalogo | **da provare**: è vuoto. Se ci sono chiusure, il sito promette date sbagliate | Titolare |
| Zone servite con raccomandata | Confrontare la pagina Spedizioni con il configuratore | **difetto**: per 20 province e varie altre zone la pagina parla di raccomandata, il configuratore promette a tutti GLS in 24-48 ore | Titolare decide, Claude scrive |
| Limite di 25 tesi al giorno | Cercare dove si usa `capacita_giorno` | **difetto**: è nei dati ma il sito non lo usa | Titolare decide |

## 2. Contenuti e link

| Che cosa | Come si controlla | Esito al 24/12 | Chi |
| --- | --- | --- | --- |
| Link interni | Tutti i link delle 7 pagine, ancore comprese | **ok**: nessuno rotto | Claude |
| Link esterni | Google Maps e voltalacarta.it | **da provare**: non aperti da qui | Pietro |
| Foto delle copertine | Da dove le carica il configuratore | **difetto**: tutte e 88 da `rilegaretesi.it/wp-content`, a 150 × 150 punti. Copiarle nel progetto, meglio se più grandi | Pietro dà gli originali, Claude le inserisce |
| Foto del laboratorio | Home nella versione di produzione | **difetto**: resta un riquadro vuoto | Pietro |
| Anno accademico di esempio | Anteprima della copertina | **da provare**: dice 2025/2026. Va bene per le lauree di inizio 2027? | Pietro |
| Colori della scritta | Confronto tra le pagine | **corretto** | Claude |
| Testi su Papa Francesco e Presidente Mattarella | Avere una prova e il consenso a citarli | **da provare** | Titolare |
| «4,8 su Google» | Guardare la scheda Google il giorno del lancio | **da provare**: il numero è scritto a mano e può invecchiare | Pietro |
| Telefono, email e orari | Chiamare, scrivere, confrontare con la bottega. Mancano i giorni di apertura | **da provare** | Pietro |
| Pagina di errore 404 | Aprire un indirizzo inventato | **corretto**. Senza, Cloudflare Pages mostra la home per ogni indirizzo sbagliato, come se esistesse ([documentazione](https://developers.cloudflare.com/pages/configuration/serving-pages/)) | Claude |

## 3. Telefono, computer e accessibilità

Prove con Chromium a 320, 375 e 1366 punti di larghezza.

| Che cosa | Come si controlla | Esito al 24/12 | Chi |
| --- | --- | --- | --- |
| Pagine larghe quanto lo schermo | Le 7 pagine alle tre larghezze, più i sei passi a 375 e 1366 | **corretto**: su computer quattro passi risultavano 538 punti più larghi dello schermo | Claude |
| Errori degli script | Console del browser su tutte le pagine | **ok** nell'uso normale. Se si cambia PDF mentre il primo è in lettura resta un errore interno, senza effetti visibili | Claude |
| Menu da telefono | Aprire la home a 375 punti | **difetto** piccolo: il menu sparisce. I link sono nel piè di pagina, ma «Prezzi» e «Come funziona» no | Claude |
| Accessibilità automatica | axe-core su tutte le pagine e su tutti i passi | **ok** sulle pagine. **difetto** piccolo nel riepilogo: i pulsanti «Modifica» stanno in un punto dell'elenco non ammesso | Claude |
| Contrasto | axe-core | **ok** dove è misurabile. **da provare** a occhio 13 testi della home su sfumature, soprattutto la copertina finta | Pietro |
| Uso da tastiera | Passo «Consegna» con il solo tasto Tab | **ok**: il punto attivo si vede. Da ripetere su tutto l'ordine quando è completo | Claude |
| Lettore di schermo | VoiceOver o NVDA, dalla home al pagamento | **da provare** | Pietro |
| iPhone e Android veri | Percorso completo su Safari e Chrome, con rete mobile | **da provare** | Pietro |

L'accessibilità per legge non è obbligatoria per le microimprese che vendono servizi. Resta consigliata ([migliorie](migliorie.md), G8).

## 4. Velocità

Misure in laboratorio, sito in locale, telefono simulato: rete a 1,6 Mbit/s, processore rallentato di 4 volte. Sul server vero possono cambiare.

| Che cosa | Obiettivo | Esito al 24/12 | Chi |
| --- | --- | --- | --- |
| Comparsa del contenuto principale (LCP) | sotto 1,5 s | **ok**: tra 0,8 e 1,1 s | Claude |
| Spostamenti della pagina (CLS) | sotto 0,1 | **ok**: al massimo 0,03 | Claude |
| Peso alla prima apertura | il meno possibile | **ok**: 215-251 KB, 415 KB il configuratore, senza compressione | Claude |
| Lettore dei PDF | si carica solo quando serve | **ok**: circa 620 KB compressi, solo dopo la scelta del file | Claude |
| Misura sul sito pubblicato | PageSpeed Insights su home e configuratore | **da provare** dopo la pubblicazione | Claude |

## 5. Farsi trovare e reindirizzamenti

| Che cosa | Come si controlla | Esito al 24/12 | Chi |
| --- | --- | --- | --- |
| Titoli e descrizioni | Unici e veri su ogni pagina | **ok**: 24 pagine, descrizioni sotto i 165 caratteri | Claude |
| Un solo titolo principale per pagina | Conteggio degli `h1` | **ok** | Claude |
| Blocco dei motori di ricerca | Costruire con `--produzione` | **ok**: il blocco sparisce. **difetto**: l'Action non usa mai `--produzione` | Claude |
| `sitemap.xml` | File nella cartella generata | **corretto**: si genera con `--produzione` | Claude |
| Indirizzo ufficiale delle pagine (canonical) | Codice delle pagine | **corretto**, senza `www` e senza `.html` (Cloudflare Pages lo toglie da solo). Confermare la scelta del `www` | Claude |
| Anteprima quando si condivide un link | Etichette `og:` | **corretto** per titolo e testo. Manca l'immagine: serve una foto | Claude |
| Dati della bottega per Google | Blocco `LocalBusiness` | **ok** nome, indirizzo, telefono. **difetto** piccolo: mancano CAP, giorni e orari, foto | Pietro dà i dati |
| Dati del prodotto per Google | Blocco `Product` con prezzo | **corretto**: configuratore e una pagina per finitura, con i prezzi del listino. Mancano le foto | Claude |
| Pagine tolte dalla ricerca di prova | GitHub Pages e `pages.dev` restano chiusi a Google | **ok** nel codice | Claude |
| Search Console e Bing | Verificare la proprietà, inviare la sitemap il giorno del lancio | **da provare** | Pietro |
| Scheda Google della bottega | Il link deve portare al nuovo sito | **da provare** | Pietro |

### Tabella dei reindirizzamenti (301)

Gli indirizzi vecchi vengono da una ricerca web del 24/12 e da [migliorie](migliorie.md) (A3). Il sito attuale non è stato aperto. **L'elenco completo va preso da Search Console o dalla sitemap di WordPress prima di spegnerlo.**

| Indirizzo vecchio | Indirizzo nuovo | Stato |
| --- | --- | --- |
| `/acquisto-tesi/` | `/configura` | pronto |
| `/prodotto/tesi/` | `/configura` | pronto |
| `/materiali-copertine/` | `/copertine/` | pronto |
| `/faq/` | `/domande` | pronto |
| `/spedizioni/` | `/spedizioni` | pronto |
| `/contattaci/` | `/contatti` | pronto |
| `/termini-e-condizioni/` | pagina delle condizioni di vendita | **la pagina nuova manca** |
| `/privacy/` | pagina privacy | **la pagina nuova manca** |
| carrello, cassa e area personale di WooCommerce | `/configura` | indirizzi da verificare |
| `/wp-content/uploads/…` | nessuno: prima copiare le foto | da fare |

Su Cloudflare si scrivono in un file `_redirects`: qui è `src/_redirects`, e `strumenti/prova_sito.py` controlla che ogni destinazione esista. Controllo: ogni indirizzo vecchio deve rispondere 301 e arrivare in un solo salto a una pagina che risponde 200.

Anche `voltalacarta.it` ha vecchie pagine sulle tesi (`/tesi-di-laurea/` e sottopagine). Riguardano l'altro sito: decidere se mandarle qui.

## 6. Obblighi di legge

Verificati sui moduli normativi interni di Volta la carta, aggiornati tra ottobre e dicembre 2026. È informazione, non consulenza: i testi finali li conferma un professionista.

| Che cosa | Come si controlla | Esito al 24/12 | Chi |
| --- | --- | --- | --- |
| Dati dell'impresa in ogni pagina | Ragione sociale, sede, partita IVA, REA, contatti, PEC | **difetto**: ci sono tutti tranne REA e PEC | Titolare dà i dati, Claude li inserisce |
| Condizioni di vendita | Pagina datata, collegata dal piè di pagina e prima del pagamento | **difetto**: manca | Claude scrive la bozza, avvocato |
| Recesso | Dire prima dell'acquisto che le tesi sono su misura e quindi escluse (art. 59 Codice del consumo) | **difetto**: c'è solo una riga nelle Domande | Claude, avvocato |
| Pulsante di recesso online | Obbligatorio dal 19/06/2026 dove il recesso spetta | **da provare**: chiedere se serve per un sito che vende solo prodotti su misura | Avvocato |
| Garanzia legale di 2 anni | Va citata nelle condizioni | **difetto**: manca. La frase «scrivici entro poche ore» può sembrare un limite: scriverla come consiglio | Claude, avvocato |
| Pulsante finale | Deve dire con chiarezza che si paga | **ok** «Paga e invia il PDF». Da telefono la barra dice «Paga» | Avvocato conferma |
| Prezzi con IVA | Scritta visibile vicino ai prezzi | **difetto**: non si legge mai «IVA inclusa» | Titolare conferma, Claude scrive |
| Spese di spedizione prima del pagamento | Conto del configuratore | **ok** su computer, dal primo passo. **difetto** piccolo da telefono: in alto c'è solo il totale, i 9 € si leggono al passo «Consegna» | Claude |
| Informativa privacy | Ordine, PDF della tesi, fornitori, tempi di conservazione | **difetto**: manca | Claude scrive la bozza, consulente |
| Accordi con i fornitori che trattano dati | Cloudflare, Stripe, Resend, corriere | **da provare** | Titolare |
| Cookie e tracciamento | Cookie e richieste esterne delle 7 pagine | **ok**: nessun cookie. L'unica chiamata esterna sono le foto del sito vecchio. Senza tracciamento il banner non serve; ricontrollare con Stripe | Claude |
| Recensioni | Dire da dove viene il voto e se è verificato | **difetto**: c'è il voto, manca la spiegazione | Claude |
| Dati di chi fabbrica il prodotto | Nome, indirizzo ed email vicino al prodotto | **ok** in parte: sono nel piè di pagina. Meglio anche nel configuratore | Claude |
| Frasi sull'ambiente | Cercare «sostenibile», «eco», «green», «plastic free» | **ok**: nessuna | Claude |
| Link alla piattaforma europea ODR, oggi chiusa | Cercarlo in tutte le pagine | **ok**: non c'è. Non rimetterlo copiando i vecchi Termini | Claude |
| Conferma d'ordine | Email con riepilogo e condizioni allegate o collegate | **difetto**: non esiste ancora | Claude |
| Reclami | Un indirizzo e un tempo di risposta dichiarato | **difetto** piccolo: manca | Titolare |
| Incassi online, corrispettivi, fatture | Come si registrano gli ordini del sito | **da provare** | Commercialista |
| Imballaggi | Quali obblighi valgono per le spedizioni | **da provare** | Commercialista |

## 7. Dominio, sicurezza e controllo

| Che cosa | Come si controlla | Esito al 24/12 | Chi |
| --- | --- | --- | --- |
| Pubblicazione in produzione | Un'Action separata, con `--produzione`, che parte solo a mano | **difetto**: manca | Claude |
| Accesso al dominio | Entrare dal registrar, verifica in due passaggi, scadenza del rinnovo | **da provare** | Pietro |
| Posta di `info@rilegaretesi.it` | Prima di spostare i DNS copiare tutti i record della posta. Dopo, inviare e ricevere una prova | **da provare**: se si salta, la posta si ferma | Pietro |
| Email degli ordini | SPF, DKIM e DMARC del mittente. Prova su Gmail, Outlook e Libero | **da provare** | Claude, Pietro |
| HTTPS | Certificato valido con e senza `www`, un solo indirizzo finale | **da provare** al passaggio | Claude |
| Intestazioni di sicurezza | File `_headers` su Cloudflare e controllo dopo la pubblicazione | **difetto**: manca | Claude |
| Controllo di sicurezza prima del lancio | Lista pre-lancio della documentazione di sicurezza | **da provare** quando esiste la parte ordini | Claude |
| Funzione colore (`worker/`) | Prove automatiche e uso nel sito | **ok** le 6 prove. Nessuna pagina la usa: decidere se toglierla | Pietro |
| Avviso se il sito cade | Un controllo automatico che manda un'email | **difetto**: manca | Claude |
| Statistiche senza cookie | Cloudflare Web Analytics, citato nella privacy | **da provare** | Claude |

## 8. Backup e piano di ritorno

### Prima del passaggio

| Che cosa | Come si controlla | Esito al 24/12 | Chi |
| --- | --- | --- | --- |
| Copia completa di WordPress | File e database, scaricati fuori dal server | **da provare** | Pietro |
| La copia si riapre davvero | Ripristino di prova su un altro spazio | **da provare** | Pietro |
| Ordini e fatture del sito vecchio | Esportarli e conservarli in un posto riservato | **da provare** | Titolare |
| Valori attuali dei DNS | Esportarli tutti e salvarli con la data | **da provare** | Pietro |
| Tempo di aggiornamento dei DNS | Abbassarlo a 300 secondi almeno due giorni prima | **da provare** | Pietro |
| Copia notturna degli ordini nuovi | Backup di D1 e un ripristino di prova | **difetto**: non esiste ancora | Claude |
| Codice del sito | Sta tutto su GitHub. Etichettare la versione del lancio | **da provare** il giorno del lancio | Claude |

### Se qualcosa va storto

**Quando si torna indietro:** ordini o pagamenti fermi da più di 30 minuti, ordini pagati che non arrivano, posta ferma, dati di un cliente visibili ad altri. Sono soglie proposte: le conferma Pietro.

1. **Fermare gli ordini nuovi.** Se possibile mettere un avviso con il telefono della bottega.
2. **Se il guasto viene dall'ultima modifica**, ripubblicare da Cloudflare la versione precedente. È la strada più corta.
3. **Se il guasto è serio**, rimettere i DNS salvati: torna il sito vecchio. Con il tempo a 300 secondi bastano di solito pochi minuti, per qualcuno di più.
4. **Se ci sono dati esposti**, non tornare indietro e basta: seguire la procedura per le violazioni. La notifica al Garante, quando dovuta, va fatta entro 72 ore.
5. **Recuperare gli ordini a metà:** confrontare i pagamenti di Stripe con gli ordini registrati e chiamare i clienti.
6. **Scrivere** che cosa è successo prima di riprovare.

**Il sito vecchio resta pronto per 30 giorni**: hosting pagato, WordPress aggiornato, ordini chiusi. Se restasse aperto ai clienti, gli ordini arriverebbero in due posti.

## 9. Il calendario

| Quando | Che cosa |
| --- | --- |
| Entro il 31 dicembre | Decisione sulla data. Conti Cloudflare, Stripe e Resend. Foto delle copertine. REA e PEC |
| Entro l'8 gennaio | Blocchi 1-5 chiusi e provati con pagamenti finti. Testi legali rivisti. **Si decide: si va o si rinvia** |
| 11-12 gennaio | Copie di sicurezza provate, DNS salvati e tempo a 300 secondi, prova del ritorno |
| 13-14 gennaio | Ordine vero dall'inizio alla fine, su telefono. Prove con iPhone e Android |
| 15 gennaio, mattina | Passaggio del dominio, controllo di posta, HTTPS, reindirizzamenti, un ordine vero |
| Prime 2 settimane | Ogni giorno: ordini, pagamenti, pagine non trovate. Search Console una volta a settimana |

Se il passaggio si fa lunedì 18, le ultime tre righe slittano di un giorno lavorativo.

## Corretto su questo branch

- Festivo del 4 ottobre 2027 aggiunto al calendario.
- Titoli nascosti che allargavano la pagina su computer.
- Oltre 500 facciate, o senza facciate, non si arriva più al pagamento.

## Che cosa non è stato controllato

Il sito attuale, i servizi reali (Stripe, Cloudflare, Resend, posta) e i DNS non sono stati toccati né aperti. Le prove sono solo su Chromium: Safari e Firefox mancano. I caratteri usati nelle prove sono gli stessi che scarica l'Action.
