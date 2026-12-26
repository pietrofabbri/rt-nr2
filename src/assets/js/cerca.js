// Ricerca nella pagina «non trovata»: mostra solo i collegamenti che contengono tutte le parole scritte.
(function () {
  var voci = document.querySelectorAll("#cerca-elenco li");
  document.getElementById("cerca").addEventListener("input", function () {
    var parole = this.value.toLowerCase().split(/\s+/), viste = 0;
    voci.forEach(function (li) {
      li.hidden = !parole.every(function (p) { return li.dataset.parole.indexOf(p) !== -1; });
      if (!li.hidden) viste++;
    });
    document.getElementById("cerca-niente").hidden = viste > 0;
  });
})();
