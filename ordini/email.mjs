// Testi delle email. Nessuna promessa oltre a quelle già scritte sul sito.

const tesi = (c) => (c.senza_pdf ? "PDF da ricevere per email" : `${c.facciate} facciate`);

export function email(tipo, ordine, link, { dati, condizioni = null } = {}) {
  const c = ordine.configurazione, chi = ordine.cliente, n = ordine.numero, b = dati.bottega;
  if (!chi.email) return null; // dati già cancellati
  const saluto = `Ciao ${chi.nome},\n\n`;
  const coda = `\n\nPuoi seguire l'ordine qui:\n${link}\nIl link è personale: chi lo ha può vedere lo stato dell'ordine.\n\nrilegaretesi, ${b.ragione_sociale}\n${b.indirizzo}\n${b.telefono}, ${b.email}`;
  const euro = (ordine.totale_centesimi / 100).toFixed(2).replace(".", ",") + " €";
  const i = chi.indirizzo;
  const riepilogo = () => [
    `Copie: ${c.copie}`, `Copertina: ${c.copertina.nome}, scritta ${c.scritta.nome.toLowerCase()}${c.decoro ? ", con cornice" : ""}`,
    `Tesi: ${tesi(c)}, ${c.lati === "fronte" ? "solo fronte" : "fronte e retro"}`, ...(c.note ? [`Richieste: ${c.note}`] : []),
    i ? `Consegna: corriere, ${i.via}, ${i.cap} ${i.citta} (${i.provincia})` : "Consegna: ritiro in bottega", `Totale pagato: ${euro}`,
  ].join("\n");
  const testi = {
    pagato: () => [`Ordine ${n}: pagamento ricevuto`,
      (c.senza_pdf
        ? `abbiamo ricevuto il pagamento. Adesso mandaci il PDF della tesi a ${b.email}, con «Ordine ${n}» nell'oggetto.\nCominciamo quando arriva il file: se arriva entro le ${dati.ordini.ora_limite}:00 la tesi è pronta due giorni lavorativi dopo, altrimenti tre.\n\n${riepilogo()}`
        : `abbiamo ricevuto il pagamento e il PDF della tesi.\n\n${riepilogo()}\n\nControlliamo il file prima di stampare. Se qualcosa non va, ti scriviamo.\nSe hai caricato il file sbagliato chiamaci subito: se non è ancora stampato, lo fermiamo.`) + (condizioni ? "\n\nIn allegato trovi le condizioni di vendita." : "")],
    spedito: () => [`Ordine ${n}: la tesi è partita`,
      `la tesi è stata affidata al corriere.` + (ordine.tracking ? `\nCodice per seguire il pacco: ${ordine.tracking}` : "")],
    pronto: () => [`Ordine ${n}: la tesi è pronta`, `la tesi è pronta. Ti aspettiamo in ${b.indirizzo}, orari ${b.orari}.\n\nMandi un'altra persona? Inoltrale questa email: basta mostrarla in bottega.`],
    annullato: () => [`Ordine ${n}: annullato`,
      `l'ordine è stato annullato. Se non lo hai chiesto tu, o se hai già pagato e hai dubbi sul rimborso, chiamaci.`],
  };
  if (!testi[tipo]) return null;
  const [oggetto, corpo] = testi[tipo]();
  return { a: chi.email, oggetto, testo: saluto + corpo + coda, ...(tipo === "pagato" && condizioni ? { allegati: [{ nome: "condizioni-di-vendita.txt", testo: condizioni }] } : {}) };
}

// Avviso di un ordine nuovo. Senza dati del cliente: quelli stanno nel pannello protetto.
export function emailLaboratorio(ordine, { dati, sito }) {
  const c = ordine.configurazione;
  return { a: dati.bottega.email, oggetto: `Nuovo ordine ${ordine.numero}`,
    testo: `${c.copie} × ${c.copertina.nome}, ${tesi(c)}, ${ordine.consegna}.\nLaurea: ${ordine.laurea || "non indicata"}.\n\n${sito}/laboratorio` };
}
