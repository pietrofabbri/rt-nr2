// Moduli che preparano un'email: contatti, impaginazione, legatoria. Il sito non spedisce nulla:
// compone il testo e chi scrive lo manda dalla sua posta. L'indirizzo si ricava da data-v, come in contatti.js.
(function () {
  function decodifica(v) {
    var s = atob(v), b = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    return new TextDecoder().decode(b).split("").reverse().join("");
  }
  document.querySelectorAll("form[data-richiesta]").forEach(function (form) {
    var pronta = form.querySelector(".modulo__pronta");
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var righe = [form.dataset.intro, ""];
      form.querySelectorAll("[data-etichetta]").forEach(function (c) {
        if (c.value.trim()) righe.push(c.dataset.etichetta + ": " + c.value.trim());
      });
      righe.push("", "Grazie");
      var email = decodifica(form.dataset.v), oggetto = encodeURIComponent(form.dataset.oggetto), testo = righe.join("\n"), corpo = encodeURIComponent(testo);
      pronta.hidden = false;
      pronta.querySelector("[data-testo]").textContent = "A: " + email + "\n\n" + testo;
      pronta.querySelector("[data-posta]").href = "mailto:" + email + "?subject=" + oggetto + "&body=" + corpo;
      pronta.querySelector("[data-gmail]").href = "https://mail.google.com/mail/?view=cm&fs=1&to=" + encodeURIComponent(email) + "&su=" + oggetto + "&body=" + corpo;
      pronta.querySelector("[data-posta]").focus();
    });
    pronta.querySelector("[data-copia]").addEventListener("click", function () {
      var b = this;
      (navigator.clipboard ? navigator.clipboard.writeText(pronta.querySelector("[data-testo]").textContent) : Promise.reject())
        .then(function () { b.textContent = "Copiato"; }, function () { b.textContent = "Seleziona il testo qui sotto e copialo"; });
    });
  });
})();
