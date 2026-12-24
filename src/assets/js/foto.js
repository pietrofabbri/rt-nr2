// Una foto che manca non lascia un riquadro rotto: resta il colore della copertina che ha sotto.
document.querySelectorAll(".tessera__campione img").forEach(function (img) {
  img.addEventListener("error", function () { img.remove(); });
});
