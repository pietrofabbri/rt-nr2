// Gli stati di un ordine e i passaggi ammessi. Chi passa: "sistema" (pagamento) o "laboratorio".

export const STATI = {
  da_caricare: "In attesa del PDF",
  da_pagare: "In attesa del pagamento",
  pagato: "Pagato, in coda",
  in_lavorazione: "In lavorazione",
  spedito: "Spedito",
  pronto: "Pronto per il ritiro",
  consegnato: "Consegnato",
  annullato: "Annullato",
};

const PASSAGGI = {
  da_caricare: ["da_pagare", "annullato"],
  da_pagare: ["pagato", "annullato"],
  pagato: ["in_lavorazione", "annullato"],
  in_lavorazione: ["spedito", "pronto", "annullato"],
  spedito: ["consegnato"],
  pronto: ["consegnato"],
  consegnato: [],
  annullato: [],
};

// Passaggi che il laboratorio può chiedere per questo ordine.
export function prossimi(ordine) {
  return PASSAGGI[ordine.stato].filter((s) =>
    !(s === "spedito" && ordine.consegna !== "corriere") &&
    !(s === "pronto" && ordine.consegna !== "ritiro") &&
    !["pagato", "da_pagare"].includes(s)); // questi due li decide solo il sistema
}

// I passi che vede il cliente, con quelli già fatti.
export function percorso(ordine) {
  const passi = ["da_caricare", "da_pagare", "pagato", "in_lavorazione", ordine.consegna === "ritiro" ? "pronto" : "spedito", "consegnato"];
  const ora = passi.indexOf(ordine.stato);
  return passi.slice(2).map((s, i) => ({ stato: s, nome: s === "pagato" ? "Pagato" : STATI[s], fatto: ora >= i + 2 }));
}
