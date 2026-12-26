// Prima la rete, poi la copia salvata: chi ha connessione vede sempre la versione nuova.
// Ordini, pannello e pagina dell'ordine non si salvano mai.
const COPIE = "vlc-tesi-1";
const MAI = /\/(api|laboratorio|ordine|finta)(\/|\.|$)/;

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((nomi) => Promise.all(nomi.filter((n) => n.startsWith("vlc-tesi-") && n !== COPIE).map((n) => caches.delete(n)))));
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || MAI.test(url.pathname)) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok && r.type === "basic" && !r.redirected) {
      const copia = r.clone();
      e.waitUntil(caches.open(COPIE).then((c) => c.put(url.origin + url.pathname, copia)));
    }
    return r;
  }, async (errore) => {
    const salvata = await caches.match(url.origin + url.pathname);
    if (salvata) return salvata;
    throw errore;
  }));
});
