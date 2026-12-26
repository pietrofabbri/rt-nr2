# Indice compatto

<!-- Generato da strumenti/indici.py: le modifiche qui dentro vengono sovrascritte. -->

25 documenti. Una riga per file: `percorso · titolo · stato · sintesi`.
Per cercare: `grep -i "parola" INDICE.md`, poi apri solo i file trovati.

## (radice)

- README.md · rilegaretesi.it (nuovo sito) · attivo · Nuovo sito di vendita online delle tesi rilegate di Volta la carta.

## docs

- docs/README.md · Documentazione del progetto · attivo · Tutti i documenti del progetto. La tabella si aggiorna da sola.
- docs/abbinamento-vestito.md · Colori del vestito e colore esatto · attivo · Come lo strumento trova i colori del vestito, come si usano per copertina e scritta, e come funziona il colore esatto a pagamento.
- docs/architettura-produzione.md · Architettura di produzione proposta (Cloudflare + Stripe) · proposto · Proposta: pagine statiche Astro su Cloudflare Workers, PDF su R2, ordini su D1, Stripe Checkout, Resend; costo fisso 0–55 €/anno.
- docs/concorrenza.md · Concorrenza nella stampa e rilegatura delle tesi · attivo · Cosa offrono i servizi online italiani e le copisterie di Ferrara, dove siamo più forti e più deboli, e cosa ne deriva per il sito.
- docs/decisioni/0001-nuovo-sito-separato-staging-su-github-pages.md · Nuovo sito separato, staging su GitHub Pages · accettato · Il sito attuale non si tocca; il nuovo si costruisce a parte e si pubblica in staging su GitHub Pages.
- docs/decisioni/0002-sito-statico-con-astro-e-catalogo-dal-registro-vlc.md · Sito statico con Astro e catalogo dal Registro VLC · superato · Proposta: sito statico Astro, catalogo letto dal Registro VLC, pagamenti e caricamento PDF in una fase successiva.
- docs/decisioni/0003-sito-statico-in-html-generato-con-python.md · Sito statico in HTML generato con Python · proposto · Pagine HTML generate da un piccolo script Python (Jinja), catalogo in JSON copiato dal Registro VLC; pubblicazione automatica su GitHub Pages.
- docs/decisioni/0004-abbinamento-della-copertina-al-vestito-a-10-euro-a-copia.md · Abbinamento della copertina al vestito a 10 euro a copia · superato · Servizio a pagamento: foto o link del vestito, colore rilevato, copertine più vicine; 10 euro in più per ogni copia.
- docs/decisioni/0005-repository-spostata-in-pietrofabbri-rt-nr2.md · Repository spostata in pietrofabbri/rt-nr2 · accettato · Il codice del sito passa da voltalacarta/rt2 a pietrofabbri/rt-nr2; lo staging va su pietrofabbri.github.io/rt-nr2.
- docs/decisioni/0006-colori-del-vestito-gratis-colore-esatto-a-10-euro-a-copia.md · Colori del vestito gratis, colore esatto a 10 euro a copia · accettato · Lo strumento dei colori del vestito è gratis; si paga 10 euro in più a copia solo per la copertina stampata nel colore esatto.
- docs/decisioni/0007-regole-del-colore-esatto-confermate-dal-titolare.md · Regole del colore esatto confermate dal titolare · accettato · Copertina stampata e plastificata; scritta stampata solo se leggibile; 10 euro anche per la sola scritta; base Opaco per ora.
- docs/decisioni/0008-stile-grafico-legatoria-e-sito-pensato-per-ferrara-senza-pub.md · Stile grafico Legatoria e sito pensato per Ferrara senza pubblicità · accettato · Si adotta lo stile Legatoria; il sito punta sulla clientela di Ferrara e dintorni, senza pubblicità, con un'esperienza migliore dei concorrenti nazion
- docs/decisioni/0009-aspetto-contemporaneo-del-sito.md · Aspetto contemporaneo del sito · proposto · Il sito passa a un aspetto attuale: Bricolage Grotesque per i titoli, angoli arrotondati, palco della copertina che prende il colore scelto; il caratt
- docs/decisioni/0010-dominio-temporaneo-su-cloudflare-pages.md · Dominio temporaneo su Cloudflare Pages · accettato · Il sito delle tesi si prova anche su voltalacarta-tesi.pages.dev, pubblicato dall'Action insieme a GitHub Pages.
- docs/decisioni/0011-sito-delle-tesi-secondo-le-scelte-di-vittoria.md · Sito delle tesi secondo le scelte di Vittoria · accettato · Nome Volta la carta, ordine in una pagina sola, inchiostro e oro, legatoria e pagine Unife; cornice a 10 euro la prima copia e 5 le altre.
- docs/decisioni/0012-configuratore-con-il-libro-vero-ordine-senza-pdf-aspetto-cal.md · Configuratore con il libro vero, ordine senza PDF, aspetto caldo · proposto · Libro dal vivo con le foto dei materiali e il frontespizio del PDF; senza PDF la stampa costa 20 euro; pronta due giorni lavorativi dopo; bianco, pagl
- docs/decisioni/0013-foto-grande-in-apertura-e-aspetto-da-bottega.md · Foto grande in apertura e aspetto da bottega · proposto · Foto grande stabile in apertura, configuratore solo nella sua pagina; carta strappata, filo da cucire, disegni a mano e stampe al posto di riquadri e
- docs/decisioni/0014-vestito-in-evidenza-punteggio-di-lettura-e-materiali-dal-pan.md · Vestito in evidenza, punteggio di lettura e materiali dal pannello · accettato · Il configuratore parte dal vestito, dà un punteggio di lettura da 1 a 4 e accetta materiali aggiunti o tolti dal pannello.
- docs/decisioni/0015-stesso-stile-in-tutte-le-pagine-delle-tesi.md · Stesso stile in tutte le pagine delle tesi · accettato · Ogni pagina ha la stessa apertura, gli stessi margini e gli stessi bordi di carta; disegni e titoli sono più precisi.
- docs/decisioni/README.md · Decisioni del progetto · attivo · Una decisione = un file numerato, creato con python3 strumenti/nuova-decisione.py "Titolo".
- docs/flusso-ordine.md · Flusso d'ordine: come funziona · proposto · Il percorso dall'invio del PDF alla consegna: stati, regole, guasti previsti, prove. Pronto e provato in locale; mancano i conti e le scelte in fondo.
- docs/guida-lancio.md · Guida al lancio, passo per passo · proposto · Per Pietro: aprire i conti, mettere le chiavi, pubblicare la prova, fare un ordine finto, passare il dominio e tornare al sito vecchio.
- docs/lista-pre-lancio.md · Lista di controllo pre-lancio · proposto · Cosa controllare prima del lancio previsto il 15/01/2027: blocchi veri in testa, esiti delle prove del 24/12, reindirizzamenti e piano di ritorno.
- docs/migliorie.md · Migliorie per il nuovo sito (solo traffico organico) · proposto · Elenco prioritizzato: SEO tecnica, contenuti, conversione, fiducia, recensioni, gestione, conformità 2026, integrazione con Registro VLC e Konga.
