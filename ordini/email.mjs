// Testi delle email al cliente. Nessuna promessa oltre a quelle già scritte sul sito.

export function email(tipo, ordine, link) {
  const saluto = `Ciao ${ordine.cliente.nome},\n\n`;
  const coda = `\n\nPuoi seguire l'ordine qui:\n${link}\nIl link è personale: chi lo ha può vedere lo stato dell'ordine.\n\nrilegaretesi, Volta la carta\nVia Voltapaletto 25, Ferrara\n0532 208932`;
  const n = ordine.numero;
  const euro = (ordine.totale_centesimi / 100).toFixed(2).replace(".", ",") + " €";
  const c = ordine.configurazione;
  const testi = {
    pagato: [`Ordine ${n}: pagamento ricevuto`,
      `abbiamo ricevuto il pagamento di ${euro} e il PDF della tesi.\n\n${c.copie} ${c.copie === 1 ? "copia" : "copie"}, copertina ${c.copertina.nome}, ${c.facciate} facciate.\n\nControlliamo il file prima di stampare. Se qualcosa non va, ti scriviamo.\nSe hai caricato il file sbagliato chiamaci subito: se non è ancora stampato, lo fermiamo.`],
    spedito: [`Ordine ${n}: la tesi è partita`,
      `la tesi è stata affidata al corriere.` + (ordine.tracking ? `\nCodice per seguire il pacco: ${ordine.tracking}` : "")],
    pronto: [`Ordine ${n}: la tesi è pronta`,
      `la tesi è pronta. Ti aspettiamo in via Voltapaletto 25 a Ferrara, orari 9-12,30 e 15-18,30.`],
    annullato: [`Ordine ${n}: annullato`,
      `l'ordine è stato annullato. Se non lo hai chiesto tu, o se hai già pagato e hai dubbi sul rimborso, chiamaci.`],
  };
  if (!testi[tipo]) return null;
  const [oggetto, corpo] = testi[tipo];
  return { a: ordine.cliente.email, oggetto, testo: saluto + corpo + coda };
}
