// Pagina iniziale: colori da provare e ultima copertina guardata.
(function () {
  var libro = document.getElementById("libro-home");
  var vai = document.getElementById("vai-configura");
  var campioni = document.querySelectorAll(".campione");
  campioni.forEach(function (b) {
    b.addEventListener("click", function () {
      campioni.forEach(function (x) { x.setAttribute("aria-checked", x === b ? "true" : "false"); });
      Libro.copertina(libro, { colore: b.dataset.colore, foto: Libro.foto(b.dataset.codice), nome: b.dataset.nome, prezzo: b.dataset.prezzo });
      vai.href = vai.href.split("?")[0] + "?copertina=" + b.dataset.codice;
    });
  });

  fetch("assets/catalogo.json").then(function (r) { return r.json(); }).then(function (dati) {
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
