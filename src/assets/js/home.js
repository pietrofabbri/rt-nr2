// Pagina iniziale: colori da provare, prezzo rapido, data del ritiro, ultima copertina guardata.
(function () {
  var libro = document.getElementById("libro-home");
  var vai = document.getElementById("vai-configura");
  var campioni = document.querySelectorAll(".campione");
  campioni.forEach(function (b) {
    b.addEventListener("click", function () {
      campioni.forEach(function (x) { x.setAttribute("aria-checked", x === b ? "true" : "false"); });
      Libro.copertina(libro, { colore: b.dataset.colore, finitura: b.dataset.finitura, nome: b.dataset.nome, prezzo: b.dataset.prezzo });
      vai.href = vai.href.split("?")[0] + "?copertina=" + b.dataset.codice;
    });
  });

  var calcolo = document.getElementById("calcolo");
  calcolo.addEventListener("submit", function () { calcolo.elements.fascia.disabled = calcolo.elements.consegna.disabled = true; }); // al configuratore servono solo facciate e copie
  window.addEventListener("pageshow", function () { calcolo.elements.fascia.disabled = calcolo.elements.consegna.disabled = false; });

  fetch("assets/catalogo.json").then(function (r) { return r.json(); }).then(function (dati) {
    function conta() {
      var c = calcolo.elements, facciate = Number(c.facciate.value), copie = Math.floor(Number(c.copie.value));
      var fascia = dati.stampa.filter(function (s) { return facciate >= s.da && facciate <= s.a; })[0];
      document.getElementById("calcolo-totale").textContent = fascia && copie >= 1 && copie <= 50
        ? Libro.euro((Number(c.fascia.value) + fascia.prezzo) * copie + Number(c.consegna.value)) : "—";
    }
    calcolo.addEventListener("input", conta);
    calcolo.addEventListener("change", conta);
    conta();

    // La data sicura per chi ordina adesso, con festivi e chiusure
    var primo = DateRT.spedizione(dati, new Date()), ultimo = DateRT.aggiungiLavorativi(dati, primo, dati.ordini.giorni_massimi_lavorazione);
    document.getElementById("data-ritiro").textContent = "Se ordini adesso, la ritiri " + DateRT.fmt(ultimo) + " dalle " + dati.ordini.ritiro_dalle + ":00.";

    var codice = null;
    try { codice = localStorage.getItem("vlc-ultima-copertina"); } catch (e) { /* memoria del browser spenta */ }
    var c = dati.copertine.filter(function (x) { return x.codice === codice && x.disponibile; })[0];
    if (!c) return;
    var a = document.getElementById("ultima-link");
    a.textContent = c.nome;
    a.href = a.getAttribute("href") + "?copertina=" + c.codice;
    document.getElementById("ultima").hidden = false;
  }).catch(function () { /* senza catalogo restano i testi già scritti nella pagina */ });
})();
