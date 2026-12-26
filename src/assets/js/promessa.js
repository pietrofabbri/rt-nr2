// La riga in alto: entro quando ordinare e quando la tesi è pronta, con il calendario del mese.
// I giorni seguono l'ora limite, i festivi e le chiusure del catalogo.
(function () {
  var riga = document.getElementById("promessa");
  if (!riga) return;
  var testata = riga.closest(".testata"), dati = JSON.parse(riga.dataset.giorni), adesso = new Date();
  var ordine = DateRT.spedizione(dati, adesso), pronta = DateRT.aggiungiLavorativi(dati, ordine, dati.ordini.giorni_massimi_lavorazione);

  function nome(d) {
    var tra = Math.round((d - DateRT.giorno(adesso)) / 86400000);
    return tra === 0 ? "oggi" : tra === 1 ? "domani" : d.toLocaleDateString("it-IT", { weekday: "long", day: "numeric" });
  }
  riga.querySelector("[data-quando=ordine]").textContent = " di " + nome(ordine);
  riga.querySelector("[data-quando=pronta]").textContent = nome(pronta);
  riga.querySelector("[data-foglietto=mese]").textContent = pronta.toLocaleDateString("it-IT", { month: "short" });
  riga.querySelector("[data-foglietto=giorno]").textContent = pronta.getDate();
  riga.querySelector(".foglietto").hidden = false;

  function el(tag, testo, classe) {
    var e = document.createElement(tag);
    if (testo) e.textContent = testo;
    if (classe) e.className = classe;
    return e;
  }
  // Quattro settimane dal lunedì di quella dell'ordine: si vedono sempre tutti e due i giorni, anche a cavallo del mese.
  function calendario() {
    var box = document.getElementById("calendario"), tabella = el("table"), testa = el("tr"), corpo = el("tbody");
    var d = DateRT.giorno(ordine);
    d.setDate(d.getDate() - (d.getDay() + 6) % 7);
    ["lun", "mar", "mer", "gio", "ven", "sab", "dom"].forEach(function (g) { var th = el("th", g); th.scope = "col"; testa.appendChild(th); });
    var th = el("thead");
    th.appendChild(testa);
    tabella.appendChild(th);
    var a = ordine.toLocaleDateString("it-IT", { month: "long" }), b = pronta.toLocaleDateString("it-IT", { month: "long", year: "numeric" });
    for (var s = 0; s < 4; s++) {
      var tr = el("tr");
      for (var g = 0; g < 7; g++) {
        var iso = DateRT.iso(d), si = iso === DateRT.iso(ordine) ? "ordine" : iso === DateRT.iso(pronta) ? "pronta" : DateRT.lavorativo(dati, d) ? "" : "chiuso";
        var td = el("td", String(d.getDate()), si);
        if (si) td.setAttribute("aria-label", d.getDate() + ", " + { ordine: "ordini entro le " + dati.ordini.ora_limite, pronta: "la tesi è pronta", chiuso: "chiuso" }[si]);
        tr.appendChild(td);
        d.setDate(d.getDate() + 1);
      }
      corpo.appendChild(tr);
    }
    tabella.appendChild(corpo);
    box.textContent = "";
    box.appendChild(el("p", b.indexOf(a) === 0 ? b : a + " e " + b));
    box.appendChild(tabella);
    var legenda = el("ul");
    legenda.appendChild(el("li", "ordini entro le " + dati.ordini.ora_limite + ":00"));
    legenda.appendChild(el("li", "è pronta, o parte"));
    box.appendChild(legenda);
  }
  calendario();
  document.addEventListener("click", function (e) { if (riga.open && !riga.contains(e.target)) riga.open = false; });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && riga.open) { riga.open = false; riga.querySelector("summary").focus(); } });

  // Le parti che restano ferme sotto la testata sanno quanto è alta
  function misura() { document.documentElement.style.setProperty("--testata", testata.offsetHeight + "px"); }
  misura();
  new ResizeObserver(misura).observe(testata);
})();
