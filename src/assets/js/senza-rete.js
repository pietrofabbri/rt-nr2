// Le pagine già viste restano leggibili anche senza connessione (sw.js). Non serve nelle prove in locale.
if ("serviceWorker" in navigator && location.hostname !== "localhost") {
  navigator.serviceWorker.register(document.currentScript.dataset.sw).catch(function () { /* il sito funziona lo stesso */ });
}
