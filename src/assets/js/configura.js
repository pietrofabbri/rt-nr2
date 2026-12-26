// Configuratore, tutto in una pagina: copertina, scritta, PDF e copie, consegna, pagamento.
// Intanto aggiorna l'anteprima, il prezzo e la data.
(function () {
  var form = document.getElementById("configuratore");
  var libri = [document.getElementById("libro-conf"), document.getElementById("libro-mini")]; // quello grande e quello nella barra del telefono
  var $ = function (id) { return document.getElementById(id); };
  var dati = null;
  var perCodice = {};
  var esitoPdf = null;
  var fileTesi = null; // anche quando il file è trascinato, e non scelto dal campo
  var totaleCentesimi = null;
  var tappe = [].slice.call(form.querySelectorAll(".tappa"));
  var COPERTINA = 1, SCRITTA = 2, TESI = 3, CONSEGNA = 4;

  fetch("assets/catalogo.json")
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(function (d) {
      dati = d;
      d.copertine.forEach(function (c) { perCodice[c.codice] = c; });
      preseleziona();
      ritrovaCampi();
      aggiorna();
      ordiniAperti();
      riprendi();
    })
    .catch(function () { erroreTappa(TESI, "Non riusciamo a caricare i prezzi. Controlla la connessione e ricarica la pagina, oppure chiamaci allo 0532 208932."); });

  function preseleziona() {
    var chiesto = new URLSearchParams(location.search), codice = chiesto.get("copertina");
    if (/^\d{1,2}$/.test(chiesto.get("copie") || "")) $("copie").value = chiesto.get("copie");
    var input = codice && form.querySelector('input[name="copertina"][value="' + CSS.escape(codice) + '"]');
    if (input) {
      input.checked = true;
      mostraScelta();
    }
  }

  // Ricaricando la pagina, o tornando indietro, il browser rimette le scelte nei campi: la fattura le segue. Il PDF invece va scelto di nuovo.
  function ritrovaCampi() {
    $("facciate").value = "";
    $("campi-fattura").hidden = !$("vuole-fattura").checked;
  }

  // Ordini sospesi o non ancora attivi: si dice in cima, prima di far scrivere tutto.
  function ordiniAperti() {
    if (!dati.ordini.api) return;
    chiedi("GET", "/ordini").catch(function (e) {
      if (e.stato !== 503) return;
      $("chiusi").textContent = e.message;
      $("chiusi").hidden = false;
    });
  }

  // Chi torna dalla cassa senza pagare può trovare la pagina ricaricata, senza più il file: il codice dell'ordine
  // resta in questa scheda del browser finché non la si chiude, e da lì si riprende.
  var RICORDO = "rilegaretesi-ordine";
  function ricorda(gettone) { try { if (gettone) sessionStorage.setItem(RICORDO, gettone); else sessionStorage.removeItem(RICORDO); } catch (e) { /* memoria del browser spenta: si fa senza */ } }
  function riprendi() {
    var gettone = null;
    try { gettone = sessionStorage.getItem(RICORDO); } catch (e) { /* come sopra */ }
    if (!gettone || !dati.ordini.api) return;
    chiedi("GET", "/ordini/" + gettone).then(function (o) {
      if (o.stato !== "da_pagare" || o.pagamento_fermo) { ricorda(null); return; }
      $("riprendi-numero").textContent = o.numero;
      $("riprendi-totale").textContent = Libro.euro(o.totale_centesimi / 100);
      $("riprendi-link").href = "ordine#" + gettone;
      $("riprendi").hidden = false;
    }).catch(function (e) { if (e.stato === 404) ricorda(null); });
  }

  function scelto(nome) {
    var el = form.querySelector('input[name="' + nome + '"]:checked');
    return el || null;
  }
  function senzaPdf() { return scelto("file").value === "dopo"; }
  function lati() { return $("fronte-retro").checked ? "fronte-retro" : "fronte"; }

  // Punteggio di lettura da 1 a 4 della scritta sulla copertina, per la scelta fatta e per ogni metallo.
  var LETTURA = ["", "si legge male", "si legge poco", "si legge bene", "si legge benissimo"];
  function lettura(fondo, scritta) {
    var punti = Libro.lettura(fondo, scritta);
    $("lettura").dataset.punti = punti;
    $("lettura-punti").textContent = punti + " su 4";
    $("lettura-testo").textContent = LETTURA[punti];
    form.querySelectorAll('input[name="testo"]').forEach(function (r) {
      r.closest(".scelta").querySelector("[data-lettura]").textContent = "lettura " + Libro.lettura(fondo, r.dataset.colore) + " su 4";
    });
    var migliore = dati.colori_testo.slice().sort(function (x, y) { return Libro.contrasto(fondo, y.colore) - Libro.contrasto(fondo, x.colore); })[0];
    var meglio = Libro.lettura(fondo, migliore.colore), b = $("lettura-meglio");
    b.hidden = punti >= 3 || meglio <= punti;
    b.dataset.metallo = migliore.nome;
    b.textContent = "Meglio " + migliore.nome.toLowerCase() + ": " + meglio + " su 4";
  }
  $("lettura-meglio").addEventListener("click", function () {
    $("hex-scritta").value = "";
    var r = form.querySelector('input[name="testo"][value="' + this.dataset.metallo + '"]');
    r.checked = true;
    r.dispatchEvent(new Event("change", { bubbles: true }));
  });

  function prezzoStampa(facciate) {
    for (var i = 0; i < dati.stampa.length; i++) {
      var s = dati.stampa[i];
      if (facciate >= s.da && facciate <= s.a) return s.prezzo;
    }
    return null;
  }

  // Data di spedizione o di ritiro: chi ordina entro l'ora limite la trova pronta due giorni lavorativi dopo.
  function aggiornaDate(consegna) {
    var primo = DateRT.spedizione(dati, new Date());
    var ultimo = DateRT.aggiungiLavorativi(dati, primo, dati.ordini.giorni_massimi_lavorazione);
    var testo, breve, avviso = "";
    if (senzaPdf()) { // i giorni partono dal file, che non c'è ancora: nessuna data
      testo = "I giorni partono quando ci arriva il PDF: entro le " + dati.ordini.ora_limite + ":00 " + (consegna === "ritiro" ? "la ritiri" : "la spediamo") + " 2 giorni lavorativi dopo, altrimenti 3.";
      breve = (consegna === "ritiro" ? "Ritiro" : "Parte") + " 2 o 3 giorni lavorativi dopo il PDF";
    } else if (consegna === "ritiro") {
      testo = "La ritiri " + DateRT.fmt(ultimo) + " dalle " + dati.ordini.ritiro_dalle + ":00, in via Voltapaletto 25.";
      breve = "Ritiro " + DateRT.fmt(ultimo);
    } else {
      testo = "Parte " + DateRT.fmt(ultimo) + ". Poi il corriere impiega di solito 24-48 ore lavorative, ma l'arrivo dipende da lui.";
      breve = "Parte " + DateRT.fmt(ultimo);
    }
    var laurea = $("laurea").value;
    if (laurea && !senzaPdf()) {
      var dl = DateRT.iso(new Date(laurea + "T12:00:00"));
      if (dl < DateRT.iso(ultimo) || (consegna === "ritiro" && dl === DateRT.iso(ultimo))) {
        avviso = "La laurea è molto vicina e non possiamo garantire di arrivare in tempo: chiamaci allo 0532 208932 prima di ordinare.";
      } else if (consegna !== "ritiro" && dl <= DateRT.iso(DateRT.aggiungiLavorativi(dati, ultimo, 2))) {
        avviso = "Con il corriere potrebbe non arrivare in tempo per la laurea. Se puoi, scegli il ritiro in bottega a Ferrara, oppure chiamaci.";
      }
    }
    var p = $("data-consegna");
    p.textContent = testo;
    p.classList.toggle("data-consegna--avviso", !!avviso);
    if (avviso) {
      var a = document.createElement("strong");
      a.textContent = " " + avviso;
      p.appendChild(a);
    }
    $("conto-data").textContent = breve;
  }

  // Copertina scelta: un materiale del catalogo, oppure il colore esatto del vestito (stampato, +10 € a copia).
  function copertinaScelta() {
    var hexC = $("hex-copertina").value;
    if (hexC) {
      var base = dati.finiture.filter(function (f) { return f.nome === dati.abbinamento.finitura_base_hex; })[0];
      var nomeC = $("hex-copertina-nome").value || "colore del vestito";
      return { nome: nomeC.charAt(0).toUpperCase() + nomeC.slice(1) + " su misura", prezzo: base.prezzo, colore: hexC, finitura: "Stampata", hex: hexC };
    }
    var r = scelto("copertina");
    if (!r) { r = form.querySelector('input[name="copertina"][value="' + PRIMA + '"]'); r.checked = true; }
    return perCodice[r.value];
  }

  function statoHex(c, hexS, foilRadio) {
    var box = $("hex-stato");
    box.hidden = !(c.hex || hexS);
    if (box.hidden) return;
    $("hex-stato-cop").style.background = c.colore;
    $("hex-stato-scr").style.background = hexS || (foilRadio ? foilRadio.dataset.colore : "");
    $("hex-stato-testo").textContent = "Colore esatto del vestito: copertina " + (c.hex ? c.nome.charAt(0).toLowerCase() + c.nome.slice(1) : c.nome) + ", scritta " +
      (hexS ? "stampata " + $("hex-scritta-nome").value : "in " + (foilRadio ? foilRadio.value.toLowerCase() : "oro") + " a caldo") + ". " +
      Libro.euro(dati.abbinamento.prezzo_hex) + " in più a copia.";
  }

  var PRIMA = form.querySelector('input[name="copertina"][checked]').value; // quella già scelta all'apertura
  var ultimoMateriale = PRIMA;
  function togliHex() {
    $("hex-copertina").value = "";
    $("hex-scritta").value = "";
    if (!scelto("copertina")) form.querySelector('input[name="copertina"][value="' + ultimoMateriale + '"]').checked = true;
  }

  function aggiorna() {
    if (!dati) return;
    var c = copertinaScelta();
    var hexS = $("hex-scritta").value;
    var foilRadio = scelto("testo");
    var decoro = $("decoro").checked;
    lettura(c.colore, hexS || (foilRadio ? foilRadio.dataset.colore : "#C9A24A"));
    var facciate = parseInt($("facciate").value, 10);
    var copie = Math.min(50, Math.max(1, parseInt($("copie").value, 10) || 1));
    var max = dati.stampa[dati.stampa.length - 1].a;
    var cons = scelto("consegna");
    var prezzoConsegna = Number(cons.dataset.prezzo);

    libri.forEach(function (l) {
      Libro.copertina(l, { colore: c.colore, foto: c.hex ? null : c.foto_locale || c.foto, nome: c.nome, prezzo: Libro.euro(c.prezzo) });
      Libro.scritta(l, hexS || (foilRadio ? foilRadio.dataset.colore : "#C9A24A"), hexS || !foilRadio ? null : foilRadio.dataset.lamina);
      Libro.decoro(l, decoro);
    });
    $("riga-decoro").hidden = !decoro;
    var prezzoDecoro = decoro ? dati.decoro.prezzo + dati.decoro.prezzo_altre * (copie - 1) : 0;
    $("conto-decoro").textContent = Libro.euro(prezzoDecoro);
    $("riga-abbinamento").hidden = !(c.hex || hexS);
    statoHex(c, hexS, foilRadio);
    $("conto-copertina").textContent = Libro.euro(c.prezzo);
    $("conto-copie").textContent = "× " + copie;
    $("riga-copie").hidden = copie === 1;
    $("conto-consegna-nome").textContent = cons.value === "ritiro" ? "Ritiro in bottega" : "Spedizione";
    $("conto-consegna").textContent = prezzoConsegna ? Libro.euro(prezzoConsegna) : "gratis";
    $("indirizzo-consegna").hidden = cons.value !== "corriere";
    aggiornaDate(cons.value);
    mostraEsito();

    if (senzaPdf() || (facciate > 0 && facciate <= max)) erroreTappa(TESI, "");
    var senza = senzaPdf();
    $("senza-pdf").hidden = !senza;
    $("con-pdf").hidden = senza;
    form.querySelectorAll(".tariffe tr").forEach(function (tr) { tr.classList.toggle("tariffe__tua", facciate > 0 && prezzoStampa(facciate) !== null && prezzoStampa(facciate) === prezzoStampa(Number(tr.dataset.da))); });
    var stampa = senza ? dati.senza_pdf.prezzo : facciate > 0 ? prezzoStampa(facciate) : null;
    var riepilogo = $("riepilogo");
    var pronto = stampa !== null;
    $("barra-avanti").textContent = pronto ? "Paga" : "Carica il PDF";
    $("barra-etichetta").textContent = pronto ? "Totale" : "Da";
    $("conto-facciate").textContent = !senza && facciate > 0 ? ", " + facciate + (facciate === 1 ? " facciata" : " facciate") : "";
    if (!pronto) { // senza PDF si conosce solo il prezzo di partenza
      var daQui = Libro.euro((c.prezzo + (c.hex || hexS ? dati.abbinamento.prezzo_hex : 0) + dati.stampa[0].prezzo) * copie + prezzoDecoro + prezzoConsegna);
      $("conto-stampa").textContent = facciate > max ? "preventivo" : "da " + Libro.euro(dati.stampa[0].prezzo);
      $("conto-totale").textContent = facciate > max ? "preventivo" : "da " + daQui;
      $("barra-totale").textContent = facciate > max ? "—" : daQui;
      totaleCentesimi = null;
      riepilogoOrdine();
      riepilogo.textContent = facciate > max
        ? "Oltre " + max + " facciate facciamo un preventivo su misura: scrivici dalla pagina Contatti."
        : "Carica il PDF per vedere il totale.";
      return;
    }
    var copia = c.prezzo + (c.hex || hexS ? dati.abbinamento.prezzo_hex : 0) + stampa;
    var totale = copia * copie + prezzoDecoro + prezzoConsegna;
    totaleCentesimi = Math.round(totale * 100);
    $("conto-stampa").textContent = Libro.euro(stampa);
    $("conto-totale").textContent = Libro.euro(totale);
    $("barra-totale").textContent = Libro.euro(totale);
    riepilogoOrdine();
    riepilogo.textContent = copie + (copie === 1 ? " copia" : " copie") + " in " + c.nome + (hexS ? " con scritta " + $("hex-scritta-nome").value + " stampata" : "") + ", " + (senza ? "PDF da mandare per email" : facciate + " facciate") + ", " +
      (cons.value === "ritiro" ? "ritiro in bottega" : "spedizione compresa") + ": " + Libro.euro(totale) + ".";
  }

  // Esito del controllo del PDF
  function elencoPagine(pagine) {
    var primi = pagine.slice(0, 8).join(", ");
    return pagine.length > 8 ? primi + " e altre " + (pagine.length - 8) : primi;
  }
  function riga(lista, testo, tipo) {
    var li = document.createElement("li");
    li.className = "esito--" + tipo;
    li.textContent = testo;
    lista.appendChild(li);
  }
  function mostraEsito() {
    if (!esitoPdf || esitoPdf.errore) return;
    var lista = $("esito-controlli");
    lista.textContent = "";
    var e = esitoPdf;
    var max = dati.stampa[dati.stampa.length - 1].a;
    if (e.facciate > max) riga(lista, e.facciate + " facciate: oltre " + max + " facciamo un preventivo su misura.", "attenzione");
    else riga(lista, (e.facciate === 1 ? "Una facciata: l'abbiamo inserita nel prezzo." : e.facciate + " facciate: le abbiamo inserite nel prezzo."), "ok");
    if (e.nonA4.length) riga(lista, (e.nonA4.length === e.facciate ? "Le pagine non sono" : "Le pagine " + elencoPagine(e.nonA4) + " non sono") + " in formato A4: le stampiamo in A4, controlla che il risultato ti vada bene.", "attenzione");
    if (e.orizzontali.length) riga(lista, "Pagine orizzontali: " + elencoPagine(e.orizzontali) + ". Le stampiamo ruotate, come succede nei libri.", "info");
    if (!e.bianchiControllati) {
      riga(lista, "Con più di 600 facciate le pagine bianche le controlliamo noi in bottega.", "info");
    } else if (e.bianche.length) {
      var fr = lati() === "fronte-retro";
      riga(lista, (e.bianche.length === 1 ? "Una pagina bianca: " : e.bianche.length + " pagine bianche: ") + elencoPagine(e.bianche) + ". " +
        (fr ? "Con il fronte e retro servono a far iniziare i capitoli sulla pagina dispari: se le hai messe tu, va bene così."
            : "Con la stampa solo fronte diventano fogli bianchi nella tesi. Sono volute?"), fr ? "info" : "attenzione");
    }
    if (!e.nonA4.length && !e.bianche.length && e.bianchiControllati) riga(lista, "Formato A4 e nessuna pagina bianca.", "ok");
    if (typeof e.colori === "number") {
      riga(lista, e.colori
        ? (e.colori === 1 ? "Una pagina a colori" : e.colori + " pagine a colori") + ": le stampiamo allo stesso prezzo del bianco e nero."
        : "Nessuna pagina a colori: se ne aggiungi, il prezzo non cambia.", "ok");
      lista.lastChild.classList.add("esito--risalto");
    } else {
      riga(lista, "Contiamo le pagine colorate…", "info"); // tiene il posto: quando arriva il conto la pagina non si sposta
    }
  }

  var ERRORI_PDF = {
    "vuoto": "Questo file è vuoto. Se la tesi sta su un servizio online, scaricala prima sul dispositivo e scegli di nuovo il file.",
    "non-pdf": "Questo file non è un PDF. Se hai la tesi in Word, salvala come PDF (File › Salva con nome › PDF) e caricala di nuovo.",
    "protetto": "Questo PDF è protetto da password e non possiamo stamparlo. Esportalo di nuovo senza password, oppure scrivici.",
    "danneggiato": "Questo PDF è danneggiato o incompleto. Prova a esportarlo di nuovo, oppure scrivici.",
    "lettore": "Non riusciamo a caricare il programma che legge i PDF. Controlla la connessione, ricarica la pagina e scegli di nuovo il file.",
    "illeggibile": "Non riusciamo a leggere questo PDF. Prova a esportarlo di nuovo, oppure scrivici."
  };
  function pdfNonBuono(file, errore) {
    esitoPdf = { errore: errore };
    $("esito-file").textContent = file.name;
    $("frontespizio").hidden = true;
    riga($("esito-controlli"), ERRORI_PDF[errore] || ERRORI_PDF.illeggibile, "errore");
  }

  function scegliFile(file) {
    if (!file) return;
    form.querySelector('input[name="file"][value="pdf"]').checked = true;
    var box = $("esito");
    box.hidden = false;
    $("esito-file").textContent = file.name + ": controllo in corso…";
    $("esito-controlli").textContent = "";
    $("sfoglia-box").hidden = true;
    $("frontespizio").hidden = false;
    esitoPdf = null;
    fileTesi = file;
    $("facciate").value = "";
    libri.forEach(function (l) { Libro.frontespizio(l, null); });
    if (dati) aggiorna();
    var maxMB = dati && dati.ordini.peso_massimo_pdf_mb;
    if (maxMB && file.size > maxMB * 1048576) { // meglio saperlo subito che dopo aver scritto tutto
      ERRORI_PDF.pesante = "Il PDF pesa più di " + maxMB + " MB e dal sito non si può inviare. Prova a esportarlo con le immagini più leggere, oppure scrivici.";
      pdfNonBuono(file, "pesante");
      return;
    }
    var avvia = function () {
      ControlloPDF.analizza(file, function (i, n) {
        $("esito-file").textContent = file.name + ": pagina " + i + " di " + n + "…";
      }).then(function (e) {
        if (file !== fileTesi) return; // nel frattempo ne è stato scelto un altro
        esitoPdf = e;
        if (e.errore) { pdfNonBuono(file, e.errore); return; }
        var peso = file.size >= 1048576 ? (file.size / 1048576).toFixed(1).replace(".", ",") + " MB" : Math.max(1, Math.round(file.size / 1024)) + " KB";
        $("esito-file").textContent = file.name + ", " + peso;
        $("facciate").value = e.facciate;
        sfogliaTesi(e);
        libri.forEach(function (l) { Libro.frontespizio(l, e.frontespizio); });
        $("carica-qui").textContent = "Cambia il PDF";
        aggiorna();
      }).catch(function () {
        if (file === fileTesi) pdfNonBuono(file, "illeggibile");
      });
    };
    if (window.ControlloPDF) avvia();
    else window.addEventListener("controllo-pdf-pronto", avvia, { once: true });
  }

  // Miniature delle pagine e conteggio delle pagine a colori (che non costano di più)
  function sfogliaTesi(e) {
    var box = $("sfoglia-box"), strip = $("sfoglia"), stato = $("sfoglia-stato");
    strip.textContent = "";
    box.hidden = false;
    stato.textContent = "";
    ControlloPDF.sfoglia(strip, e.bianche, function (i, n, colori) {
      stato.textContent = i < n ? "pagina " + i + " di " + n + "…" : "";
      if (i === n && esitoPdf === e) { e.colori = colori; mostraEsito(); }
    });
  }

  $("pdf").addEventListener("change", function () { scegliFile(this.files[0]); });
  $("carica-qui").addEventListener("click", function () { $("pdf").click(); });
  var zona = $("caricamento");
  ["dragenter", "dragover"].forEach(function (t) {
    zona.addEventListener(t, function (e) { e.preventDefault(); zona.classList.add("caricamento--sopra"); });
  });
  ["dragleave", "drop"].forEach(function (t) {
    zona.addEventListener(t, function () { zona.classList.remove("caricamento--sopra"); });
  });
  zona.addEventListener("drop", function (e) {
    e.preventDefault();
    if (e.dataTransfer.files.length) scegliFile(e.dataTransfer.files[0]);
  });

  // Filtri della griglia
  function attivo(tipo) { return $("filtri").querySelector("[data-" + tipo + '][aria-pressed="true"]').dataset[tipo]; }
  function filtra(finitura, famiglia) {
    var visibili = 0;
    $("filtri").querySelectorAll("button").forEach(function (b) {
      b.setAttribute("aria-pressed", "finitura" in b.dataset ? b.dataset.finitura === finitura : b.dataset.famiglia === famiglia);
    });
    form.querySelectorAll(".tessera").forEach(function (t) {
      var okF = !finitura || (finitura === "__scelti" ? t.hasAttribute("data-scelto") : t.dataset.finitura === finitura);
      var ok = okF && (!famiglia || t.dataset.famiglia === famiglia);
      t.hidden = !ok;
      if (ok) visibili++;
    });
    $("griglia-vuota").hidden = visibili > 0;
  }
  $("filtri").addEventListener("click", function (e) {
    var b = e.target.closest("button");
    if (!b) return;
    if ("finitura" in b.dataset) filtra(b.dataset.finitura, attivo("famiglia"));
    else filtra(b.dataset.famiglia && attivo("finitura") === "__scelti" ? "" : attivo("finitura"), b.dataset.famiglia); // un colore si cerca in tutti i materiali
  });
  $("azzera-filtri").addEventListener("click", function () { filtra("", ""); });
  // La copertina scelta altrove (un link, i colori del vestito) deve vedersi anche nella griglia
  function mostraScelta() {
    var r = scelto("copertina"), t = r && r.closest(".tessera"), griglia = $("griglia");
    if (!t) return;
    if (t.hidden) filtra("", "");
    griglia.scrollTop = t.offsetTop - griglia.offsetTop - 8;
  }

  form.querySelectorAll('input[name="testo"]').forEach(function (r) {
    r.addEventListener("change", function () { $("hex-scritta").value = ""; });
  });

  // Copie
  form.querySelectorAll("[data-copie]").forEach(function (b) {
    b.addEventListener("click", function () {
      var n = (parseInt($("copie").value, 10) || 1) + parseInt(b.dataset.copie, 10);
      $("copie").value = Math.min(50, Math.max(1, n));
      aggiorna();
    });
  });

  // Il numero scritto e quello pagato devono essere lo stesso: 60 copie non diventano 50 di nascosto
  $("copie").addEventListener("change", function () {
    this.value = Math.min(50, Math.max(1, parseInt(this.value, 10) || 1));
  });

  // Fattura
  $("vuole-fattura").addEventListener("change", function () { $("campi-fattura").hidden = !this.checked; });

  form.querySelectorAll('input[name="copertina"]').forEach(function (r) {
    r.addEventListener("change", function () {
      ultimoMateriale = r.value;
      togliHex();
      if (r.closest(".tessera").hidden) mostraScelta();
      try { localStorage.setItem("vlc-ultima-copertina", r.value); } catch (e) { /* memoria del browser spenta: si fa senza */ } // la rivede chi torna in home
    });
  });
  $("hex-togli").addEventListener("click", function () { togliHex(); aggiorna(); });
  form.addEventListener("hex-cambiato", aggiorna);
  form.addEventListener("change", aggiorna);
  form.addEventListener("input", function (e) { if (e.target.id !== "pdf" && e.target.id.indexOf("abbina") !== 0) aggiorna(); });

  // ---- Contatti, fattura e invio dell'ordine ---------------------------------------
  var EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;.]{2,}$/;
  function valore(id) { return $(id).value.trim(); }

  // Segna il primo campo sbagliato e restituisce il messaggio, o "" se va tutto bene.
  function primoErrore(controlli) {
    var trovato = "";
    controlli.forEach(function (c) {
      var male = !trovato && !c[1];
      if (male) { trovato = c[2]; $(c[0]).setAttribute("aria-invalid", "true"); primoErrore.campo = c[0]; }
      else $(c[0]).removeAttribute("aria-invalid");
    });
    return trovato;
  }
  function erroreContatti() {
    var controlli = [
      ["c-nome", valore("c-nome").length >= 2, "Scrivi nome e cognome."],
      ["c-email", EMAIL.test(valore("c-email")), "Controlla l'indirizzo email: ti serve per seguire l'ordine."],
      ["c-telefono", !valore("c-telefono") || (/^\+?[\d\s./()-]+$/.test(valore("c-telefono")) && valore("c-telefono").replace(/\D/g, "").length >= 6), "Controlla il numero di telefono, oppure lascialo vuoto."]
    ];
    if (scelto("consegna").value === "corriere") {
      controlli.push(
        ["c-via", valore("c-via").length >= 4, "Scrivi via e numero civico."],
        ["c-cap", /^\d{5}$/.test(valore("c-cap")), "Il CAP ha 5 cifre."],
        ["c-citta", valore("c-citta").length >= 2, "Scrivi la città."],
        ["c-provincia", valore("c-provincia") !== "", "Scegli la provincia."]);
    }
    return primoErrore(controlli);
  }
  function erroreFattura() {
    if (!$("vuole-fattura").checked) return "";
    return primoErrore([
      ["f-nome", valore("f-nome").length >= 2, "Per la fattura serve la ragione sociale o il nome."],
      ["f-piva", /^(\d{11}|[a-z0-9]{16})$/i.test(valore("f-piva").replace(/\s/g, "")), "La partita IVA ha 11 cifre, il codice fiscale 16 caratteri."],
      ["f-sdi", EMAIL.test(valore("f-sdi")) || /^[a-z0-9]{6,7}$/i.test(valore("f-sdi")), "Scrivi il codice destinatario o la PEC."],
      ["f-indirizzo", valore("f-indirizzo").length >= 6, "Per la fattura serve l'indirizzo completo."]
    ]);
  }

  form.addEventListener("input", function (e) {
    if (e.target.getAttribute("aria-invalid") === "true") { erroreTappa(CONSEGNA, ""); errore(""); } // corretto il campo, il messaggio non serve più
    e.target.removeAttribute("aria-invalid");
  });

  function ordine() {
    var r = scelto("copertina"), foil = scelto("testo");
    var o = {
      configurazione: {
        tipologia: form.elements.tipologia.value,
        copertina: r ? r.value : null, copertina_esatta: $("hex-copertina").value || null,
        scritta: foil ? foil.value : null, scritta_esatta: $("hex-scritta").value || null,
        decoro: $("decoro").checked, note: valore("note"),
        facciate: senzaPdf() ? null : parseInt($("facciate").value, 10), senza_pdf: senzaPdf(), lati: lati(),
        copie: parseInt($("copie").value, 10) || 1, consegna: scelto("consegna").value, laurea: $("laurea").value || null
      },
      cliente: { nome: valore("c-nome"), email: valore("c-email"), telefono: valore("c-telefono") },
      totale_centesimi: totaleCentesimi
    };
    if (o.configurazione.consegna === "corriere") {
      o.cliente.indirizzo = { via: valore("c-via"), cap: valore("c-cap"), citta: valore("c-citta"), provincia: valore("c-provincia") };
    }
    if ($("vuole-fattura").checked) {
      o.cliente.fattura = { nome: valore("f-nome"), codice_fiscale: valore("f-piva"), recapito: valore("f-sdi"), indirizzo: valore("f-indirizzo") };
    }
    return o;
  }

  function errore(testo) {
    $("invio-errore").textContent = testo || "";
    $("invio-errore").hidden = !testo;
  }
  function avanzamento(testo, quota) {
    $("invio").hidden = !testo;
    $("invio-testo").textContent = testo || "";
    $("invio-barra").hidden = quota === undefined;
    if (quota !== undefined) $("invio-barra").value = quota;
  }
  // XMLHttpRequest e non fetch: serve la barra di avanzamento dell'invio.
  function chiedi(metodo, via, corpo, suInvio) {
    return new Promise(function (bene, male) {
      var x = new XMLHttpRequest();
      x.open(metodo, dati.ordini.api + via);
      x.timeout = suInvio ? 300000 : 60000;
      if (suInvio) x.upload.onprogress = function (e) { suInvio(e.loaded); };
      x.onload = function () {
        var r = {};
        try { r = JSON.parse(x.responseText); } catch (e) { /* risposta non leggibile: vale il messaggio generico */ }
        if (x.status >= 200 && x.status < 300) { bene(r); return; }
        var e = new Error(r.errore || "Qualcosa non ha funzionato. Non hai pagato nulla: riprova, oppure chiamaci allo 0532 208932.");
        e.stato = x.status; e.campo = r.campo;
        male(e);
      };
      x.onerror = x.ontimeout = function () { male(new Error("La connessione si è interrotta. Non hai pagato nulla: riprova.")); };
      x.send(corpo);
    });
  }
  function aspetta(ms) { return new Promise(function (bene) { setTimeout(bene, ms); }); }

  // Il PDF parte a pezzi: se la rete cade si riprova da solo tre volte, e poi si riparte dal pezzo perso.
  function inviaPdf(file) {
    var via = "/ordini/" + inCorso.gettone + "/pdf";
    var inizio = inCorso.invio ? Promise.resolve() : chiedi("POST", via, JSON.stringify({ peso: file.size })).then(function (r) {
      inCorso.invio = { id: r.caricamento, pezzo: r.pezzo, pezzi: r.pezzi, fatti: 0 };
    });
    function uno(tentativo) {
      var i = inCorso.invio, da = i.fatti * i.pezzo;
      return chiedi("PUT", via + "/" + i.id + "/" + (i.fatti + 1), file.slice(da, da + i.pezzo), function (q) {
        var quota = Math.min(99, Math.floor((da + q) / file.size * 100));
        avanzamento("Inviamo il PDF: " + quota + "%. Lascia aperta questa pagina.", quota);
      }).then(function () { i.fatti++; }, function (e) {
        if (tentativo >= 3 || (e.stato && e.stato < 500)) throw e;
        avanzamento("La connessione è debole: riproviamo…", Math.floor(da / file.size * 100));
        return aspetta(tentativo * 2000).then(function () { return uno(tentativo + 1); });
      });
    }
    function tutti() { return inCorso.invio.fatti < inCorso.invio.pezzi ? uno(1).then(tutti) : undefined; }
    return inizio.then(tutti).then(function () {
      avanzamento("Controlliamo il PDF…");
      return chiedi("POST", via + "/" + inCorso.invio.id + "/fine");
    }).then(function () { inCorso.caricato = true; }, function (e) {
      if (e.stato === 404 || e.stato === 415 || e.campo === "pdf") inCorso.invio = null; // questo invio non vale più: il prossimo comincia da capo
      throw e;
    });
  }

  // Se un passaggio fallisce si riparte da lì, senza creare un secondo ordine.
  var inCorso = null, inviando = false;
  function invia(file) {
    var corpo = JSON.stringify(ordine());
    if (!inCorso || inCorso.corpo !== corpo || inCorso.file !== file) inCorso = null;
    $("ordina").disabled = $("barra-avanti").disabled = inviando = true;
    errore("");
    avanzamento("Prepariamo l'ordine…");
    var creato = inCorso ? Promise.resolve() : chiedi("POST", "/ordini", corpo).then(function (r) { inCorso = { corpo: corpo, file: file, gettone: r.gettone }; });
    creato.then(function () {
      if (file && !inCorso.caricato) return inviaPdf(file);
    }).then(function () {
      avanzamento("Apriamo la pagina di pagamento…");
      ricorda(inCorso.gettone);
      return chiedi("POST", "/ordini/" + inCorso.gettone + "/pagamento");
    }).then(function (r) { inviando = false; location.href = r.url; })
      .catch(function (e) {
        fine();
        if (e.stato === 404 || e.stato === 410 || e.campo === "facciate") inCorso = null; // quell'ordine non serve più
        errore(e.message);
        $("invio-errore").focus();
      });
  }
  function fine() { inviando = false; avanzamento(""); $("ordina").disabled = $("barra-avanti").disabled = false; }
  // Chi torna indietro dalla pagina di pagamento ritrova il pulsante attivo.
  window.addEventListener("pageshow", function (e) { if (e.persisted) fine(); });
  window.addEventListener("beforeunload", function (e) { if (inviando) { e.preventDefault(); e.returnValue = ""; } });

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    if ($("ordina").disabled) return;
    if (!dati) { errore("I prezzi non sono ancora arrivati. Ricarica la pagina."); return; }
    errore("");
    if (!facciateValide()) { vai(TESI); return; }
    var maleContatti = erroreContatti();
    erroreTappa(CONSEGNA, maleContatti);
    if (maleContatti) { var campo = primoErrore.campo; vai(CONSEGNA, true); $(campo).focus(); return; }
    var male = erroreFattura();
    if (male) { errore(male); $(primoErrore.campo).focus(); return; }
    if (!dati.ordini.api) {
      var avviso = $("avviso-staging");
      if (avviso) avviso.hidden = false;
      else errore("Gli ordini dal sito non sono ancora attivi: scrivici dalla pagina Contatti o chiamaci allo 0532 208932.");
      return;
    }
    invia(senzaPdf() ? null : fileTesi);
  });

  // ---- Le parti della pagina ------------------------------------------------------
  function erroreTappa(n, testo) {
    var sez = tappe[n - 1];
    var p = sez.querySelector(".tappa__errore");
    if (!p) {
      p = document.createElement("p");
      p.className = "tappa__errore";
      p.setAttribute("role", "alert");
      sez.insertBefore(p, sez.querySelector(".tappa__titolo").nextSibling);
    }
    p.textContent = testo || "";
    p.hidden = !testo;
  }

  // Il numero di facciate viene solo dal PDF: senza un PDF letto fino in fondo non si va avanti.
  function facciateValide() {
    if (senzaPdf()) { erroreTappa(TESI, ""); return true; }
    var max = dati.stampa[dati.stampa.length - 1].a;
    var male = !fileTesi || (esitoPdf && esitoPdf.errore) ? "Per ordinare serve il PDF della tesi: sceglilo qui sotto."
      : !esitoPdf ? "Stiamo ancora leggendo il PDF: aspetta che il controllo finisca, oppure sceglilo di nuovo."
      : esitoPdf.facciate > max ? "Oltre " + max + " facciate facciamo un preventivo su misura: scrivici dalla pagina Contatti." : "";
    erroreTappa(TESI, male);
    return !male;
  }

  function vai(n, senzaFocus) {
    var titolo = tappe[n - 1].querySelector(".tappa__titolo");
    tappe[n - 1].scrollIntoView({ block: "start" });
    if (senzaFocus) return;
    titolo.setAttribute("tabindex", "-1");
    titolo.focus({ preventScroll: true });
  }

  // L'elenco in alto segue la parte che si sta guardando
  function segna(n) {
    form.querySelectorAll(".tappe button").forEach(function (b) {
      if (Number(b.dataset.vai) === n) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current");
    });
  }
  var guarda = new IntersectionObserver(function (viste) {
    viste.forEach(function (v) { if (v.isIntersecting) segna(Number(v.target.dataset.tappa)); });
  }, { rootMargin: "-30% 0px -65% 0px" });
  tappe.forEach(function (t) { guarda.observe(t); });
  form.querySelectorAll(".tappe button").forEach(function (b) { b.addEventListener("click", function () { vai(Number(b.dataset.vai)); }); });
  $("barra-avanti").addEventListener("click", function () { $(totaleCentesimi === null ? "pdf" : "ordina").click(); });

  // Invio dentro un campo passa al campo dopo: si paga solo premendo il pulsante.
  form.addEventListener("keydown", function (e) {
    if (e.key !== "Enter" || !e.target.matches("input:not([type=file]):not([type=color]), select")) return;
    e.preventDefault();
    var campi = [].filter.call(form.querySelectorAll("input, select, textarea, button"), function (x) { return x.offsetParent && !x.disabled; });
    var dopo = campi[campi.indexOf(e.target) + 1];
    if (dopo) dopo.focus();
  });

  function rigaRiepilogo(dl, etichetta, valore, n) {
    var div = document.createElement("div");
    var dt = document.createElement("dt");
    dt.textContent = etichetta;
    var dd = document.createElement("dd");
    var testo = document.createElement("span");
    testo.textContent = valore;
    dd.appendChild(testo);
    div.appendChild(dt);
    div.appendChild(dd);
    if (n) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "collegamento collegamento--piccolo";
      b.textContent = "Modifica";
      b.setAttribute("aria-label", "Modifica: " + etichetta.toLowerCase());
      b.addEventListener("click", function () { vai(n); });
      dd.appendChild(b);
    }
    dl.appendChild(div);
  }

  function riepilogoOrdine() {
    var box = $("riepilogo-ordine");
    box.textContent = "";
    var dl = document.createElement("dl");
    var file = fileTesi;
    rigaRiepilogo(dl, "La tesi", (senzaPdf() ? "PDF da mandare per email, " : (file ? file.name + ", " : "") + ($("facciate").value ? $("facciate").value + " facciate, " : "da caricare, ")) +
      (lati() === "fronte-retro" ? "fronte e retro" : "solo fronte"), TESI);
    var c = copertinaScelta();
    rigaRiepilogo(dl, "Copertina", c.nome + (c.hex ? ", stampata nel colore del vestito" : ""), COPERTINA);
    var hexS = $("hex-scritta").value, foilR = scelto("testo");
    rigaRiepilogo(dl, "Scritta", (hexS ? "stampata " + $("hex-scritta-nome").value : (foilR ? foilR.value.toLowerCase() : "oro") + " a caldo") +
      ($("decoro").checked ? ", con cornice decorativa" : ""), SCRITTA);
    rigaRiepilogo(dl, "In copertina", "Il frontespizio del tuo PDF", TESI);
    var copie = $("copie").value;
    rigaRiepilogo(dl, "Copie", copie, TESI);
    var cons = scelto("consegna");
    var laurea = $("laurea").value;
    rigaRiepilogo(dl, "Consegna", cons.dataset.nome + ", " + $("conto-data").textContent.toLowerCase() +
      (laurea ? "; laurea " + new Date(laurea + "T12:00:00").toLocaleDateString("it-IT", { day: "numeric", month: "long" }) : ""), CONSEGNA);
    rigaRiepilogo(dl, "Contatti", [valore("c-nome"), valore("c-email"), valore("c-telefono")].filter(Boolean).join(", ") || "da scrivere", CONSEGNA);
    if (cons.value === "corriere") {
      rigaRiepilogo(dl, "Indirizzo", valore("c-via") ? valore("c-via") + ", " + valore("c-cap") + " " + valore("c-citta") + (valore("c-provincia") ? " (" + valore("c-provincia") + ")" : "") : "da scrivere", CONSEGNA);
    }
    rigaRiepilogo(dl, "Totale", $("conto-totale").textContent, null);
    box.appendChild(dl);
  }

  if (location.hash === "#abbina") { $("abbina").open = true; $("abbina").scrollIntoView(); }
})();
