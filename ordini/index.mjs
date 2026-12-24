// Funzione degli ordini: riceve la configurazione, il PDF e la conferma di pagamento, e tiene gli stati.
// Non è pubblicata da nessuna Action. Si prova in locale con servizi finti: vedi docs/flusso-ordine.md.
//
//   POST /api/ordini                      crea l'ordine e ricalcola il prezzo
//   PUT  /api/ordini/<gettone>/pdf        riceve il PDF e conta le facciate
//   POST /api/ordini/<gettone>/pagamento  apre (o ritrova) la pagina di pagamento
//   GET  /api/ordini/<gettone>            stato per il cliente, senza dati personali
//   POST /api/stripe-hook                 conferma firmata del pagamento
//   GET  /api/laboratorio/ordini          elenco per il laboratorio
//   GET  /api/laboratorio/ordini/<n>/pdf  scarica il PDF
//   POST /api/laboratorio/ordini/<n>/stato  cambia stato
//
// «servizi» contiene: dati (catalogo), archivio, file (R2), pagamenti, posta, sito, segretoHook,
// adesso(), laboratorio(richiesta) che dice se chi chiama è autorizzato.

import { Errore, cliente, configurazione, prezzo } from "./regole.mjs";
import { STATI, percorso, prossimi } from "./stati.mjs";
import { contaFacciate, ePdf } from "./pdf.mjs";
import { firmaValida } from "./stripe-firma.mjs";
import { email } from "./email.mjs";

export const GIORNI_PDF = 30;
const GIORNO = 86400000;
const MAX_JSON = 20000;
export const MAX_PDF = 200 * 1024 * 1024; // proposta: da confermare

const json = (corpo, stato = 200) => new Response(JSON.stringify(corpo), {
  status: stato, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
});
const linkOrdine = (s, o) => `${s.sito}/ordine#${o.gettone}`;
const nuovoGettone = () => [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join("");

async function leggiJson(r) {
  const t = await r.text();
  if (t.length > MAX_JSON) throw new Errore(413, "Richiesta troppo grande.");
  try { return JSON.parse(t); } catch { throw new Errore(400, "Richiesta non valida."); }
}

// L'email che non parte non deve bloccare l'ordine: resta scritto che va rimandata.
async function avvisa(s, tipo, numero) {
  const o = await s.archivio.perNumero(numero);
  const messaggio = email(tipo, o, linkOrdine(s, o));
  if (!messaggio) return;
  try {
    await s.posta.invia(messaggio);
    await s.archivio.annota(numero, s.adesso().toISOString(), "email", tipo);
  } catch {
    await s.archivio.annota(numero, s.adesso().toISOString(), "attenzione", `email «${tipo}» non partita`);
  }
}

async function crea(r, s) {
  const c = await leggiJson(r);
  const conf = configurazione(s.dati, c.configurazione);
  const chi = cliente(s.dati, c.cliente, conf.consegna);
  const conto = prezzo(s.dati, conf);
  if (c.totale_centesimi !== conto.totale) {
    throw new Errore(409, "Il prezzo è cambiato da quando hai aperto la pagina. Ricaricala e controlla il totale.");
  }
  const o = await s.archivio.crea({ gettone: nuovoGettone(), quando: s.adesso().toISOString(), configurazione: conf, cliente: chi, totale: conto.totale });
  return json({ numero: o.numero, gettone: o.gettone, totale_centesimi: conto.totale }, 201);
}

async function caricaPdf(r, s, o) {
  if (o.stato !== "da_caricare") throw new Errore(409, "Il file di questo ordine non si può più cambiare. Chiamaci.");
  if (Number(r.headers.get("content-length") || 0) > MAX_PDF) throw new Errore(413, "Il PDF è troppo grande. Scrivici.");
  const byte = new Uint8Array(await r.arrayBuffer());
  if (byte.length > MAX_PDF) throw new Errore(413, "Il PDF è troppo grande. Scrivici.");
  if (!ePdf(byte)) throw new Errore(415, "Questo file non è un PDF.", "pdf");
  const contate = await contaFacciate(byte);
  if (contate !== null && contate !== o.configurazione.facciate) {
    throw new Errore(422, `Il PDF ha ${contate} facciate, ma nell'ordine ce ne sono ${o.configurazione.facciate}.`, "facciate");
  }
  // Il nome lo sceglie il server: quello del cliente può contenere dati personali.
  const chiave = `tesi/${o.gettone}.pdf`;
  const quando = s.adesso().toISOString();
  await s.file.put(chiave, byte, { httpMetadata: { contentType: "application/pdf" } });
  const passato = await s.archivio.passa(o.numero, "da_caricare", "da_pagare", quando, { pdf_chiave: chiave, pdf_caricato: quando, pdf_facciate: contate });
  if (!passato) throw new Errore(409, "Il file di questo ordine è già stato caricato.");
  if (contate === null) await s.archivio.annota(o.numero, quando, "attenzione", "facciate non contate dal server: controllarle a mano");
  return json({ facciate: contate });
}

async function apriPagamento(s, o) {
  if (o.stato !== "da_pagare") throw new Errore(409, o.stato === "da_caricare" ? "Prima serve il PDF." : "Questo ordine non è in attesa di pagamento.");
  if (o.pdf_cancellato) throw new Errore(410, "Il PDF è stato cancellato dopo 30 giorni: fai un ordine nuovo.");
  // Una sola pagina di pagamento per volta, così non si paga due volte.
  if (o.sessione_url) return json({ url: o.sessione_url });
  const link = linkOrdine(s, o);
  const sessione = await s.pagamenti.creaSessione({ numero: o.numero, totale_centesimi: o.totale_centesimi, email: o.cliente.email, successo: link, annulla: link });
  const url = await s.archivio.fissaSessione(o.numero, sessione);
  if (!url) throw new Errore(409, "L'ordine è cambiato nel frattempo. Ricarica la pagina.");
  return json({ url });
}

async function confermaPagamento(r, s) {
  const corpo = await r.text();
  if (!(await firmaValida(corpo, r.headers.get("Stripe-Signature"), s.segretoHook, s.adesso()))) throw new Errore(400, "Firma non valida.");
  const evento = JSON.parse(corpo);
  const sessione = evento.data?.object || {};
  const quando = s.adesso().toISOString();
  const o = await s.archivio.perNumero(Number(sessione.client_reference_id));
  if (!o) return json({ ricevuto: true }); // evento di altro: a Stripe si risponde comunque bene

  if (evento.type === "checkout.session.expired") {
    if (o.stato === "da_pagare" && o.sessione_id === sessione.id) await s.archivio.aggiorna(o.numero, { sessione_id: null, sessione_url: null });
    return json({ ricevuto: true });
  }
  if (!["checkout.session.completed", "checkout.session.async_payment_succeeded"].includes(evento.type)) return json({ ricevuto: true });
  if (sessione.payment_status !== "paid") return json({ ricevuto: true }); // pagamento lento: arriverà un altro evento
  if (o.pagamento_id === sessione.payment_intent) return json({ ricevuto: true }); // stesso evento mandato due volte

  if (sessione.amount_total !== o.totale_centesimi || sessione.currency !== "eur") {
    await s.archivio.annota(o.numero, quando, "attenzione", `pagamento ${sessione.payment_intent} con importo diverso: ${sessione.amount_total} ${sessione.currency}`);
    return json({ ricevuto: true });
  }
  if (await s.archivio.passa(o.numero, "da_pagare", "pagato", quando, { pagamento_id: sessione.payment_intent })) {
    await avvisa(s, "pagato", o.numero);
  } else {
    // Due consegne nello stesso istante: se l'altra ha registrato questo pagamento, non c'è niente da segnalare.
    const ora = await s.archivio.perNumero(o.numero);
    if (ora.pagamento_id !== sessione.payment_intent) {
      await s.archivio.annota(o.numero, quando, "attenzione", `pagamento ${sessione.payment_intent} arrivato con l'ordine «${ora.stato}»: valutare il rimborso`);
    }
  }
  return json({ ricevuto: true });
}

function perCliente(s, o) {
  const c = o.configurazione;
  return {
    numero: o.numero, stato: o.stato, nome_stato: STATI[o.stato], percorso: percorso(o), totale_centesimi: o.totale_centesimi,
    creato: o.creato, consegna: o.consegna, tracking: o.stato === "spedito" || o.stato === "consegnato" ? o.tracking : null,
    tesi: { copertina: c.copertina.nome, scritta: c.scritta.nome, facciate: c.facciate, lati: c.lati, copie: c.copie, decoro: c.decoro },
    pdf: o.pdf_cancellato ? "cancellato" : o.pdf_caricato ? "ricevuto" : "manca",
    pdf_si_cancella: o.pdf_caricato && !o.pdf_cancellato ? new Date(+new Date(o.pdf_caricato) + GIORNI_PDF * GIORNO).toISOString() : null,
  };
}

async function cambiaStato(r, s, o) {
  const { stato, tracking } = await leggiJson(r);
  if (!prossimi(o).includes(stato)) throw new Errore(409, `Da «${STATI[o.stato]}» non si passa a «${STATI[stato] || stato}».`);
  const codice = typeof tracking === "string" ? tracking.trim().slice(0, 60) : "";
  if (stato === "spedito" && !/^[\w-]{4,}$/.test(codice)) throw new Errore(422, "Serve il codice per seguire il pacco.", "tracking");
  const pagato = !["da_caricare", "da_pagare"].includes(o.stato);
  const quando = s.adesso().toISOString();
  if (!(await s.archivio.passa(o.numero, o.stato, stato, quando, stato === "spedito" ? { tracking: codice } : {}))) throw new Errore(409, "L'ordine è già cambiato. Ricarica.");
  if (stato === "annullato" && pagato) await s.archivio.annota(o.numero, quando, "attenzione", "ordine pagato e annullato: il rimborso si fa a mano da Stripe");
  await avvisa(s, stato, o.numero);
  return json({ stato });
}

async function laboratorio(r, s, pezzi) {
  if (!(await s.laboratorio(r))) throw new Errore(403, "Accesso riservato al laboratorio.");
  if (pezzi.length === 1 && r.method === "GET") {
    const ordini = await s.archivio.elenco();
    return json({ ordini: await Promise.all(ordini.map(async ({ gettone, sessione_url, ...o }) => ({ ...o, nome_stato: STATI[o.stato], prossimi: prossimi(o), eventi: await s.archivio.eventi(o.numero) }))) });
  }
  const o = /^\d+$/.test(pezzi[1]) && (await s.archivio.perNumero(Number(pezzi[1])));
  if (!o) throw new Errore(404, "Ordine inesistente.");
  if (pezzi[2] === "stato" && r.method === "POST") return cambiaStato(r, s, o);
  if (pezzi[2] === "pdf" && r.method === "GET") {
    const f = o.pdf_chiave && !o.pdf_cancellato && (await s.file.get(o.pdf_chiave));
    if (!f) throw new Errore(404, "Il PDF non c'è più.");
    return new Response(f.body, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="ordine-${o.numero}.pdf"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
  }
  throw new Errore(404, "Indirizzo inesistente.");
}

export async function gestisci(r, s) {
  const pezzi = new URL(r.url).pathname.split("/").filter(Boolean).slice(1); // senza «api»
  try {
    if (pezzi[0] === "ordini" && pezzi.length === 1 && r.method === "POST") return await crea(r, s);
    if (pezzi[0] === "stripe-hook" && pezzi.length === 1 && r.method === "POST") return await confermaPagamento(r, s);
    if (pezzi[0] === "laboratorio" && pezzi[1] === "ordini") return await laboratorio(r, s, pezzi.slice(1));
    if (pezzi[0] === "ordini" && /^[0-9a-f]{48}$/.test(pezzi[1] || "")) {
      const o = await s.archivio.perGettone(pezzi[1]);
      if (!o) throw new Errore(404, "Ordine inesistente.");
      if (pezzi.length === 2 && r.method === "GET") return json(perCliente(s, o));
      if (pezzi[2] === "pdf" && r.method === "PUT") return await caricaPdf(r, s, o);
      if (pezzi[2] === "pagamento" && r.method === "POST") return await apriPagamento(s, o);
    }
    throw new Errore(404, "Indirizzo inesistente.");
  } catch (e) {
    if (e instanceof Errore) return json({ errore: e.message, campo: e.campo }, e.stato);
    console.error(e);
    return json({ errore: "Qualcosa non ha funzionato. Riprova, oppure chiamaci allo 0532 208932." }, 500);
  }
}

// Da far girare ogni notte. Cancella i PDF caricati da 30 giorni, qualunque sia lo stato dell'ordine,
// e segnala al laboratorio quelli che scadono entro 5 giorni e non sono ancora stati consegnati.
export async function pulizia(s) {
  const ora = s.adesso();
  const entro = (giorni) => new Date(+ora - giorni * GIORNO).toISOString();
  const cancellati = [];
  for (const o of await s.archivio.pdfCaricatiEntro(entro(GIORNI_PDF))) {
    await s.file.delete(o.pdf_chiave);
    await s.archivio.aggiorna(o.numero, { pdf_cancellato: ora.toISOString() });
    await s.archivio.annota(o.numero, ora.toISOString(), "pdf", `cancellato dopo ${GIORNI_PDF} giorni`);
    cancellati.push(o.numero);
  }
  const in_scadenza = (await s.archivio.pdfCaricatiEntro(entro(GIORNI_PDF - 5)))
    .filter((o) => ["pagato", "in_lavorazione"].includes(o.stato)).map((o) => o.numero);
  return { cancellati, in_scadenza };
}
