// Aggiorna il libro dal vivo: materiale, scritta, cornice e frontespizio del PDF.
window.Libro = {
  copertina: function (libro, c) { // c.foto manca per il colore esatto: resta la tinta piena
    libro.style.setProperty("--cop", c.colore);
    libro.querySelectorAll("[data-trama]").forEach(function (e) { e.style.backgroundImage = c.foto ? "url('" + c.foto + "')" : "none"; });
    var nome = libro.querySelector('[data-campo="copertina"]');
    var prezzo = libro.querySelector('[data-campo="prezzo"]');
    if (nome) nome.textContent = c.nome;
    if (prezzo) prezzo.textContent = c.prezzo;
  },
  // «lamina» è la foto del metallo; senza, la scritta è stampata a colore pieno.
  scritta: function (libro, colore, lamina) {
    libro.style.setProperty("--foil", colore);
    libro.querySelectorAll("[data-lamina]").forEach(function (e) { e.style.backgroundImage = lamina ? "url('assets/img/libro/foil-" + lamina + ".webp')" : "none"; });
  },
  decoro: function (libro, attivo) {
    libro.querySelector(".libro__decoro").hidden = !attivo;
  },
  // La prima pagina del PDF, già ridotta alle sole lettere, al posto della scritta di esempio.
  frontespizio: function (libro, immagine) {
    var f = libro.querySelector(".libro__frontespizio");
    f.style.webkitMaskImage = f.style.maskImage = immagine ? "url('" + immagine + "')" : "";
    f.hidden = !immagine;
    libro.querySelector(".libro__testi").hidden = !!immagine;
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
  // Quanto si legge la scritta sulla copertina, da 1 a 4: 3 e 4 vanno bene, sotto conviene cambiare.
  lettura: function (fondo, scritta) {
    var c = Libro.contrasto(fondo, scritta);
    return c >= 4.5 ? 4 : c >= 3 ? 3 : c >= 2 ? 2 : 1;
  },
  euro: function (n) {
    return (Number.isInteger(n) ? n : n.toFixed(2).replace(".", ",")) + "\u00a0€"; // lo spazio non si spezza
  }
};
