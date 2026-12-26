// Aggiorna l'anteprima della copertina: colore, finitura, colore della scritta, decoro, testi.
window.Libro = {
  copertina: function (libro, c) {
    libro.style.setProperty("--cop", c.colore);
    libro.dataset.finitura = c.finitura;
    var nome = libro.querySelector('[data-campo="copertina"]');
    var prezzo = libro.querySelector('[data-campo="prezzo"]');
    if (nome) nome.textContent = c.nome;
    if (prezzo) prezzo.textContent = c.prezzo;
  },
  scritta: function (libro, colore) {
    libro.style.setProperty("--foil", colore);
  },
  decoro: function (libro, attivo) {
    libro.querySelector(".libro__decoro").toggleAttribute("hidden", !attivo);
  },
  testo: function (libro, campo, valore, predefinito) {
    var el = libro.querySelector('[data-campo="' + campo + '"]');
    if (el) el.textContent = valore.trim() || predefinito;
  },
  // Rapporto di contrasto tra due colori (WCAG): da 3 in su una scritta grande si legge bene.
  contrasto: function (a, b) {
    function luce(hex) {
      var c = [1, 3, 5].map(function (i) { var v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); });
      return .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
    }
    var x = luce(a), y = luce(b);
    return (Math.max(x, y) + .05) / (Math.min(x, y) + .05);
  },
  euro: function (n) {
    return (Number.isInteger(n) ? n : n.toFixed(2).replace(".", ",")) + "\u00a0€"; // lo spazio non si spezza
  },
  classeFinitura: function (nome) {
    return nome.toLowerCase().replace(/ /g, "-");
  }
};
