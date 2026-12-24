// Stato dell'ordine. Il codice segreto sta dopo il cancelletto: non finisce nella cronologia dei siti visitati dopo,
// né nelle richieste delle pagine. Lo riceve solo la funzione degli ordini.
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var api = $("ordine").dataset.api;
  var gettone = location.hash.slice(1);
  var tentativi = 0;
  var FRASI = {
    da_caricare: "Manca ancora il PDF: ricomincia dal configuratore.",
    da_pagare: "Il pagamento non risulta ancora. Se hai appena pagato, aspetta qualche secondo.",
    pagato: "Pagamento ricevuto. Controlliamo il file e poi stampiamo.",
    in_lavorazione: "Stiamo lavorando alla tua tesi.",
    spedito: "La tesi è partita.",
    pronto: "La tesi è pronta: ti aspettiamo in via Voltapaletto 25.",
    consegnato: "Consegnata. In bocca al lupo!",
    annullato: "Questo ordine è stato annullato."
  };
  function data(iso) { return new Date(iso).toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" }); }
  function riga(nome, valore) {
    var div = document.createElement("div"), dt = document.createElement("dt"), dd = document.createElement("dd");
    dt.textContent = nome; dd.textContent = valore;
    div.appendChild(dt); div.appendChild(dd);
    $("ordine-riepilogo").appendChild(div);
  }
  var FERMO = {
    attesa: "Il pagamento è in corso: con alcuni metodi la conferma arriva dopo qualche giorno. Non pagare di nuovo, ti scriviamo noi.",
    controllo: "Abbiamo ricevuto un pagamento che dobbiamo controllare. Non pagare di nuovo: chiamaci allo 0532 208932."
  };
  function mostra(o) {
    var cancellato = o.pdf === "cancellato";
    $("ordine-titolo").textContent = "Ordine " + o.numero;
    $("ordine-stato").textContent = FERMO[o.pagamento_fermo] ||
      (o.stato === "annullato" && cancellato ? "Questo ordine è chiuso e il PDF è stato cancellato. Per ordinare, ricomincia dal configuratore." : FRASI[o.stato]);
    $("ordine-dettagli").hidden = false;
    $("ordine-paga").hidden = o.stato !== "da_pagare" || cancellato || !!o.pagamento_fermo;
    var ol = $("ordine-percorso");
    ol.textContent = "";
    ol.hidden = o.stato === "annullato";
    o.percorso.forEach(function (p) {
      var li = document.createElement("li");
      li.textContent = p.nome;
      if (p.fatto) li.className = "percorso__fatto";
      if (p.stato === o.stato) li.setAttribute("aria-current", "step");
      ol.appendChild(li);
    });
    $("ordine-tracking").hidden = !o.tracking;
    $("ordine-tracking").textContent = o.tracking ? "Codice per seguire il pacco: " + o.tracking : "";
    $("ordine-riepilogo").textContent = "";
    riga("Copertina", o.tesi.copertina + ", scritta " + o.tesi.scritta.toLowerCase() + (o.tesi.decoro ? ", con cornice" : ""));
    riga("Tesi", o.tesi.facciate + " facciate, " + (o.tesi.lati === "fronte" ? "solo fronte" : "fronte e retro"));
    riga("Copie", o.tesi.copie);
    riga("Consegna", o.consegna === "ritiro" ? "Ritiro in bottega" : "Corriere");
    riga("Ordinata il", data(o.creato));
    riga("Totale", (o.totale_centesimi / 100).toLocaleString("it-IT", { minimumFractionDigits: o.totale_centesimi % 100 ? 2 : 0 }) + " €");
    $("ordine-pdf").textContent = cancellato ? "Il tuo PDF è stato cancellato dai nostri archivi."
      : o.pdf_si_cancella ? "Il tuo PDF si cancella da solo il " + data(o.pdf_si_cancella) + "." : "";
    // La conferma del pagamento può arrivare dopo il ritorno su questa pagina: si guarda per circa due minuti, sempre più di rado.
    if (o.stato === "da_pagare" && !o.pagamento_fermo && tentativi++ < 12) setTimeout(leggi, 1500 + tentativi * 1000);
  }
  function male(testo) { $("ordine-stato").textContent = testo; }
  function chiedi(metodo, via) {
    return fetch(api + "/ordini/" + gettone + via, { method: metodo }).then(function (r) {
      return r.json().catch(function () { return { errore: "Non riusciamo a leggere l'ordine. Riprova tra poco." }; }).then(function (d) { if (!r.ok) throw new Error(d.errore); return d; });
    });
  }
  function leggi() { chiedi("GET", "").then(mostra).catch(function (e) { male(e.message === "Ordine inesistente." ? "Non troviamo questo ordine. Controlla di aver aperto il link completo." : "Non riusciamo a leggere l'ordine. Riprova tra poco."); }); }

  if (!api) return male("Gli ordini dal sito non sono ancora attivi.");
  if (!/^[0-9a-f]{48}$/.test(gettone)) return male("Per vedere un ordine apri il link che hai ricevuto per email.");
  $("ordine-paga").addEventListener("click", function () {
    var b = this;
    b.disabled = true;
    chiedi("POST", "/pagamento").then(function (r) { location.href = r.url; }).catch(function (e) { b.disabled = false; male(e.message); });
  });
  window.addEventListener("hashchange", function () { location.reload(); });
  leggi();
})();
