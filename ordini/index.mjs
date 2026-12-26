// Funzione degli ordini: riceve la configurazione, il PDF e la conferma di pagamento, e tiene gli stati.
// Non è pubblicata da nessuna Action automatica. In locale gira con servizi finti: vedi docs/flusso-ordine.md.
//
//   GET  /api/ordini                          200 se si possono fare ordini, 503 se sono sospesi
//   POST /api/ordini                          crea l'ordine e ricalcola il prezzo
//   GET  /api/ordini/<gettone>                stato per il cliente, senza dati personali
//   POST /api/ordini/<gettone>/pdf            comincia l'invio del PDF: { peso }
//   PUT  /api/ordini/<gettone>/pdf/<id>/<n>   riceve un pezzo del PDF
//   POST /api/ordini/<gettone>/pdf/<id>/fine  unisce i pezzi e controlla il file
//   POST /api/ordini/<gettone>/pagamento      apre (o ritrova) la pagina di pagamento
//   POST /api/stripe-hook                     conferma firmata del pagamento
//   GET  /api/laboratorio/ordini[?numero=]    elenco per il laboratorio
//   GET  /api/laboratorio/ordini.csv?mese=    ordini pagati in un mese, per la contabilità
//   GET  /api/laboratorio/ordini/<n>/pdf      scarica il PDF
//   POST /api/laboratorio/ordini/<n>/stato    cambia stato
//   GET  /api/salute                          risponde 200 se l'archivio funziona
//
// «servizi» contiene: dati (catalogo), archivio, file (R2), pagamenti, posta, sito, segretoHook, adesso(),
// laboratorio(richiesta) che dice se chi chiama è autorizzato, contaFinoA (peso massimo dei PDF di cui
// il server conta le facciate) e, se c'è, freno(richiesta) che dice se le richieste sono troppe.

import { Errore, cliente, configurazione, prezzo } from "./regole.mjs";
import { STATI, percorso, prossimi } from "./stati.mjs";
import { contaFacciate, ePdf } from "./pdf.mjs";
import { firmaValida } from "./stripe-firma.mjs";
import { email, emailLaboratorio } from "./email.mjs";

export const GIORNI_PDF = 30;
export const ORIGINE = "rilegaretesi"; // segna i pagamenti di questo sito, se il conto Stripe ne serve altri
const GIORNO = 86400000, MINUTO = 60000;
const MAX_JSON = 20000, MAX_EVENTO = 1000000, MAX_INVII = 8;
export const PEZZO = 8 * 1024 * 1024; // R2 vuole pezzi uguali e di almeno 5 MB, tranne l'ultimo

const NIENTE_MEMORIA = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" };
const json = (corpo, stato = 200) => new Response(JSON.stringify(corpo), { status: stato, headers: { "Content-Type": "application/json; charset=utf-8", ...NIENTE_MEMORIA } });
const linkOrdine = (s, o, segno = "") => `${s.sito}/ordine${segno}#${o.gettone}`;
const casuale = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");
const fra = (s, millisecondi) => new Date(+s.adesso() + millisecondi).toISOString();
const adesso = (s) => fra(s, 0);

async function leggiTesto(r, max) {
  const troppo = () => new Errore(413, "Richiesta troppo grande.");
  if (Number(r.headers.get("content-length") || 0) > max) throw troppo();
  const t = await r.text();
  if (t.length > max) throw troppo();
  return t;
}
async function leggiJson(r) {
  let d = null;
  const t = await leggiTesto(r, MAX_JSON);
  try { d = JSON.parse(t); } catch { /* sotto */ }
  if (!d || typeof d !== "object" || Array.isArray(d)) throw new Errore(400, "Richiesta non valida.");
  return d;
}
async function frena(r, s) {
  if (s.freno && !(await s.freno(r))) throw new Errore(429, "Troppe richieste in poco tempo. Aspetta un minuto e riprova.");
}

// ---- Posta ----
// Le email da mandare sono già scritte in archivio con il cambio di stato. Se una non parte, l'ordine va
// avanti, il laboratorio vede un avviso e ogni ora si riprova.
export async function spedisciPosta(s, numero, tipo) {
  const ora = adesso(s), avviso = `email «${tipo}» non partita`;
  if (!(await s.archivio.prendiPosta(numero, tipo, ora, fra(s, -10 * MINUTO)))) return;
  const o = await s.archivio.perNumero(numero);
  try {
    const messaggio = tipo === "laboratorio" ? emailLaboratorio(o, s) : email(tipo, o, linkOrdine(s, o), s);
    if (messaggio) await s.posta.invia({ ...messaggio, chiave: `ordine-${numero}-${tipo}` }); // la chiave evita doppioni se si riprova
  } catch (e) {
    console.error(avviso, numero, e?.message);
    await s.archivio.segnaPosta(numero, tipo, "da_inviare", ora);
    await s.archivio.avviso(numero, ora, avviso);
    return;
  }
  await s.archivio.segnaPosta(numero, tipo, "inviata", ora);
  await s.archivio.togliAvviso(numero, avviso);
  await s.archivio.annota(numero, ora, "email", tipo);
}

// ---- Ordine ----
async function crea(r, s) {
  await frena(r, s);
  const c = await leggiJson(r);
  const conf = configurazione(s.dati, c.configurazione);
  const chi = cliente(s.dati, c.cliente, conf.consegna);
  const conto = prezzo(s.dati, conf);
  if (c.totale_centesimi !== conto.totale) {
    throw new Errore(409, "Il prezzo è cambiato da quando hai aperto la pagina. Ricaricala e controlla il totale.");
  }
  const o = await s.archivio.crea({ gettone: casuale(24), quando: adesso(s), configurazione: conf, cliente: chi, totale: conto.totale });
  return json({ numero: o.numero, gettone: o.gettone, totale_centesimi: conto.totale }, 201);
}

// ---- PDF ----
// Arriva a pezzi: se la rete cade si rimanda solo il pezzo perso, e la funzione non tiene mai in memoria tutta la tesi.
async function cominciaPdf(r, s, o) {
  if (o.stato !== "da_caricare") throw new Errore(409, "Il file di questo ordine non si può più cambiare. Chiamaci.");
  await frena(r, s);
  const { peso } = await leggiJson(r);
  if (!Number.isInteger(peso) || peso < 6) throw new Errore(415, "Questo file non è un PDF.", "pdf");
  const massimo = s.dati.ordini.peso_massimo_pdf_mb; // lo stesso che il configuratore dice alla scelta del file; se manca non passa niente
  if (!(peso <= massimo * 1048576)) throw new Errore(413, `Il PDF pesa più di ${massimo} MB. Scrivici.`, "pdf");
  if ((await s.archivio.quantiCaricamenti(o.numero)) >= MAX_INVII) throw new Errore(429, "Troppi invii per questo ordine. Chiamaci allo 0532 208932.");
  // Il nome lo sceglie il server: quello del cliente può contenere dati personali.
  const id = casuale(16), chiave = `tesi/${o.numero}-${id}.pdf`;
  const invio = await s.file.createMultipartUpload(chiave, { httpMetadata: { contentType: "application/pdf" } });
  await s.archivio.apriCaricamento({ id, numero: o.numero, chiave, invio: invio.uploadId, peso, creato: adesso(s) });
  return json({ caricamento: id, pezzo: PEZZO, pezzi: Math.ceil(peso / PEZZO) }, 201);
}

async function trovaCaricamento(s, o, id) {
  const c = /^[0-9a-f]{32}$/.test(id) && (await s.archivio.caricamento(id, o.numero));
  if (!c || c.stato === "scartato") throw new Errore(404, "Questo invio non è più valido: scegli di nuovo il PDF.", "pdf");
  return c;
}

async function riceviPezzo(r, s, o, id, numero) {
  const c = await trovaCaricamento(s, o, id);
  if (o.stato !== "da_caricare" || c.stato !== "aperto") throw new Errore(409, "Il file di questo ordine è già stato ricevuto.");
  const n = Number(numero), quanti = Math.ceil(c.peso / PEZZO);
  if (!/^\d{1,4}$/.test(numero) || n < 1 || n > quanti) throw new Errore(422, "Pezzo inesistente.");
  const atteso = n < quanti ? PEZZO : c.peso - PEZZO * (quanti - 1);
  if (Number(r.headers.get("content-length") ?? atteso) !== atteso) throw new Errore(422, "Il pezzo non è completo.");
  const byte = new Uint8Array(await r.arrayBuffer());
  if (byte.length !== atteso) throw new Errore(422, "Il pezzo non è completo.");
  if (n === 1 && !ePdf(byte)) throw new Errore(415, "Questo file non è un PDF.", "pdf");
  const parte = await s.file.resumeMultipartUpload(c.chiave, c.invio).uploadPart(n, byte);
  await s.archivio.segnaPezzo(id, n, parte.etag);
  return json({ ricevuto: n });
}

async function finisciPdf(s, o, id) {
  const c = await trovaCaricamento(s, o, id);
  // La risposta di prima può essersi persa: se il file è già quello di questo invio, va tutto bene.
  const giaFatto = (x) => x.pdf_chiave === c.chiave && json({ facciate: x.pdf_facciate });
  if (giaFatto(o)) return giaFatto(o);
  if (o.stato !== "da_caricare") throw new Errore(409, "Il file di questo ordine è già stato ricevuto.");
  let intero = await s.file.head(c.chiave);
  if (!intero) {
    const pezzi = await s.archivio.pezzi(id);
    if (pezzi.length !== Math.ceil(c.peso / PEZZO)) throw new Errore(409, "Il PDF non è arrivato tutto. Riprova.");
    try {
      intero = await s.file.resumeMultipartUpload(c.chiave, c.invio).complete(pezzi.map((p) => ({ partNumber: p.n, etag: p.etag })));
    } catch (e) {
      intero = await s.file.head(c.chiave); // l'ha unito un'altra richiesta uguale, nello stesso istante
      if (!intero) throw e;
    }
  }
  const scarta = async () => { await s.file.delete(c.chiave); await s.archivio.chiudiCaricamento(id, "scartato"); };
  if (intero.size !== c.peso) { await scarta(); throw new Errore(409, "Il PDF non è arrivato tutto. Sceglilo di nuovo e riprova.", "pdf"); }

  let contate = null;
  if (c.peso <= s.contaFinoA) contate = await contaFacciate(new Uint8Array(await (await s.file.get(c.chiave)).arrayBuffer()));
  if (contate !== null && contate !== o.configurazione.facciate) {
    await scarta();
    throw new Errore(422, `Il PDF ha ${contate} facciate, ma nell'ordine ce ne sono ${o.configurazione.facciate}.`, "facciate");
  }
  const quando = adesso(s);
  if (!(await s.archivio.passa(o.numero, "da_caricare", "da_pagare", quando, { pdf_chiave: c.chiave, pdf_caricato: quando, pdf_facciate: contate }))) {
    const ora = await s.archivio.perNumero(o.numero);
    if (giaFatto(ora)) return giaFatto(ora);
    await scarta(); // è arrivato prima un altro file: questo non deve restare in giro
    throw new Errore(409, "Il file di questo ordine è già stato ricevuto.");
  }
  await s.archivio.chiudiCaricamento(id, "usato");
  if (contate === null) await s.archivio.avviso(o.numero, quando, "facciate non contate dal server: controllarle a mano");
  return json({ facciate: contate });
}

// ---- Pagamento ----
async function apriPagamento(r, s, o) {
  if (o.pdf_cancellato) throw new Errore(410, `Il PDF è stato cancellato dopo ${GIORNI_PDF} giorni: fai un ordine nuovo.`);
  if (o.stato !== "da_pagare") throw new Errore(409, o.stato === "da_caricare" ? "Prima serve il PDF." : "Questo ordine non è in attesa di pagamento.");
  if (o.pagamento_fermo) throw new Errore(409, o.pagamento_fermo === "attesa" ? "Il pagamento è in corso: aspetta la conferma, non pagare di nuovo." : "C'è già un pagamento da controllare: non pagare di nuovo. Chiamaci allo 0532 208932.");
  // Una sola pagina di pagamento per volta, così non si paga due volte.
  if (o.sessione_id) {
    if (o.sessione_scade > fra(s, 2 * MINUTO)) return json({ url: o.sessione_url });
    // Sta scadendo, o è scaduta e l'avviso non è arrivato: prima di aprirne un'altra si chiude questa.
    if ((await s.pagamenti.chiudi(o.sessione_id)) !== "scaduta") throw new Errore(409, "Il pagamento è in corso: aspetta la conferma, non pagare di nuovo.");
  }
  await frena(r, s);
  const link = linkOrdine(s, o);
  let sessione;
  try {
    sessione = await s.pagamenti.crea({ numero: o.numero, totale_centesimi: o.totale_centesimi, email: o.cliente.email, successo: linkOrdine(s, o, "?pagato"), annulla: link, scade: fra(s, GIORNO - 5 * MINUTO) });
  } catch (e) {
    console.error("pagina di pagamento non aperta", o.numero, e?.message);
    throw new Errore(502, "La pagina di pagamento non risponde. Non hai pagato nulla: riprova tra poco.");
  }
  const url = await s.archivio.fissaSessione(o.numero, o.sessione_id, sessione);
  if (!url) throw new Errore(409, "L'ordine è cambiato nel frattempo. Ricarica la pagina.");
  return json({ url });
}

// Riceve una sessione di Stripe, dal webhook firmato o dal controllo di ogni ora. Si può ripetere quante volte si vuole.
export async function registraPagamento(s, sessione, fallito = false) {
  if (sessione?.metadata?.origine !== ORIGINE || !/^\d{1,15}$/.test(sessione.client_reference_id || "")) return; // pagamento di altro
  const o = await s.archivio.perNumero(Number(sessione.client_reference_id));
  if (!o) return;
  if (sessione.status === "expired" || fallito) return s.archivio.togliSessione(o.numero, sessione.id);
  if (sessione.status !== "complete") return;
  if (sessione.payment_status !== "paid") { // metodo lento, come il bonifico: arriverà un altro avviso
    if (o.sessione_id === sessione.id) await s.archivio.fermaPagamento(o.numero, "attesa");
    return;
  }
  const pagamento = String(sessione.payment_intent || sessione.id), quando = adesso(s);
  if (o.pagamento_id !== pagamento) {
    if (sessione.amount_total !== o.totale_centesimi || sessione.currency !== "eur") {
      await s.archivio.fermaPagamento(o.numero, "controllo");
      return s.archivio.avviso(o.numero, quando, `pagamento ${pagamento} con importo diverso: ${sessione.amount_total} ${sessione.currency}`);
    }
    const passato = await s.archivio.passa(o.numero, "da_pagare", "pagato", quando, { pagamento_id: pagamento, pagato: quando, pagamento_fermo: null }, ["pagato", "laboratorio"]);
    if (!passato) {
      // Due conferme nello stesso istante: se l'altra ha registrato questo pagamento, non c'è niente da segnalare.
      const ora = await s.archivio.perNumero(o.numero);
      if (ora.pagamento_id !== pagamento) await s.archivio.togliAvviso(o.numero, GIA_PAGATO); // al suo posto quello con il codice del pagamento
      if (ora.pagamento_id !== pagamento) return s.archivio.avviso(o.numero, quando, `pagamento ${pagamento} arrivato con l'ordine «${STATI[ora.stato]}»: valutare il rimborso`);
    }
  }
  for (const tipo of ["pagato", "laboratorio"]) await spedisciPosta(s, o.numero, tipo);
}

async function confermaPagamento(r, s) {
  const corpo = await leggiTesto(r, MAX_EVENTO);
  if (!(await firmaValida(corpo, r.headers.get("Stripe-Signature"), s.segretoHook, s.adesso()))) throw new Errore(400, "Firma non valida.");
  let evento = null;
  try { evento = JSON.parse(corpo); } catch { throw new Errore(400, "Evento non valido."); }
  const tipi = { completed: false, async_payment_succeeded: false, expired: false, async_payment_failed: true };
  const tipo = String(evento?.type).replace("checkout.session.", "");
  // Agli eventi che non interessano si risponde comunque bene, altrimenti Stripe li rimanda per giorni.
  if (Object.hasOwn(tipi, tipo)) await registraPagamento(s, evento.data?.object, tipi[tipo]);
  return json({ ricevuto: true });
}

function perCliente(o) {
  const c = o.configurazione;
  return {
    numero: o.numero, stato: o.stato, nome_stato: STATI[o.stato], percorso: percorso(o), totale_centesimi: o.totale_centesimi,
    creato: o.creato, consegna: o.consegna, tracking: o.stato === "spedito" || o.stato === "consegnato" ? o.tracking : null,
    tesi: { copertina: c.copertina.nome, scritta: c.scritta.nome, facciate: c.facciate, senza_pdf: Boolean(c.senza_pdf), lati: c.lati, copie: c.copie, decoro: c.decoro },
    pagamento_fermo: o.stato === "da_pagare" ? o.pagamento_fermo : null,
    pdf: o.pdf_cancellato ? "cancellato" : o.pdf_caricato ? "ricevuto" : "manca",
    pdf_si_cancella: o.pdf_caricato && !o.pdf_cancellato ? new Date(+new Date(o.pdf_caricato) + GIORNI_PDF * GIORNO).toISOString() : null,
  };
}

// ---- Laboratorio ----
const GIA_PAGATO = "pagamento già fatto, o in corso, su un ordine che si chiude: guardare in Stripe e valutare il rimborso";
async function chiudiPagamento(s, o) { // chi ha ancora aperta la pagina di pagamento non deve poter pagare un ordine chiuso
  if (!o.sessione_id || o.pagato) return;
  try {
    // Se la conferma si è persa, da qui in poi nessuno la cercherebbe più: lo deve sapere una persona.
    if ((await s.pagamenti.chiudi(o.sessione_id)) === "completa") await s.archivio.avviso(o.numero, adesso(s), GIA_PAGATO);
  } catch (e) { console.error("pagina di pagamento non chiusa", o.numero, e?.message); }
}

async function cambiaStato(r, s, o) {
  // Il tipo JSON obbliga il browser a chiedere il permesso prima: un altro sito non può cambiare gli ordini a insaputa di chi è entrato.
  if (!/^application\/json\b/i.test(r.headers.get("content-type") || "")) throw new Errore(415, "Richiesta non valida.");
  const { stato, tracking } = await leggiJson(r);
  if (!prossimi(o).includes(stato)) throw new Errore(409, `Da «${STATI[o.stato]}» non si passa a «${STATI[stato] || "sconosciuto"}».`);
  const codice = typeof tracking === "string" ? tracking.trim().slice(0, 60) : "";
  if (stato === "spedito" && !/^[\w-]{4,}$/.test(codice)) throw new Errore(422, "Serve il codice per seguire il pacco.", "tracking");
  const quando = adesso(s), posta = ["spedito", "pronto", "annullato"].includes(stato) ? [stato] : [];
  if (!(await s.archivio.passa(o.numero, o.stato, stato, quando, stato === "spedito" ? { tracking: codice } : {}, posta))) throw new Errore(409, "L'ordine è già cambiato. Ricarica.");
  if (stato === "annullato" && o.pagato) await s.archivio.avviso(o.numero, quando, "ordine pagato e annullato: il rimborso si fa a mano da Stripe");
  if (stato === "annullato") await chiudiPagamento(s, o);
  for (const tipo of posta) await spedisciPosta(s, o.numero, tipo);
  return json({ stato });
}

const perLaboratorio = ({ gettone, sessione_url, colpo, pdf_chiave, ...o }) => ({ ...o, nome_stato: STATI[o.stato], prossimi: prossimi(o) });

// Una riga per ordine pagato. Le celle che un foglio di calcolo leggerebbe come formule vengono disinnescate.
async function contabilita(s, mese) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mese || "")) throw new Errore(422, "Scrivi il mese così: 2027-01.");
  const [a, m] = mese.split("-").map(Number);
  // Mese italiano: l'inizio in ora universale cade una o due ore prima.
  const inizio = (anno, m0) => { for (const h of [22, 23]) { const d = new Date(Date.UTC(anno, m0, 0, h)); if (new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", hourCycle: "h23" }).format(d) === "00") return d.toISOString(); } };
  const righe = await s.archivio.pagatiTra(inizio(a, m - 1), inizio(a, m));
  const cella = (v) => { const t = String(v ?? ""); return `"${(/^[=+\-@\t\r]/.test(t) ? "'" + t : t).replace(/"/g, '""')}"`; };
  const euro = (c) => (c / 100).toFixed(2).replace(".", ",");
  const giorno = (iso) => new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso));
  const testa = ["Ordine", "Pagato il", "Totale €", "di cui consegna €", "Consegna", "Stato", "Pagamento Stripe", "Cliente", "Fattura a", "P.IVA o CF", "SDI o PEC", "Indirizzo fattura"];
  const corpo = righe.map((o) => {
    const f = o.cliente.fattura || {};
    return [o.numero, giorno(o.pagato), euro(o.totale_centesimi), euro(prezzo(s.dati, o.configurazione).consegna), o.consegna, STATI[o.stato], o.pagamento_id, o.cliente.nome, f.nome, f.codice_fiscale, f.recapito, f.indirizzo];
  });
  return new Response("\uFEFF" + [testa, ...corpo].map((r) => r.map(cella).join(";")).join("\r\n") + "\r\n",
    { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="ordini-${mese}.csv"`, ...NIENTE_MEMORIA } });
}

async function laboratorio(r, s, pezzi, q) {
  if (!(await s.laboratorio(r))) throw new Errore(403, "Accesso riservato al laboratorio.");
  if (pezzi[0] === "ordini.csv" && r.method === "GET") return contabilita(s, q.get("mese"));
  if (pezzi.length === 1 && pezzi[0] === "ordini" && r.method === "GET") {
    if (q.get("numero")) return json({ ordini: /^\d{1,15}$/.test(q.get("numero")) ? (await s.archivio.cerca(Number(q.get("numero")))).map(perLaboratorio) : [] });
    return json({ ordini: (await s.archivio.inCorso()).map(perLaboratorio), altri: (await s.archivio.altri()).map(perLaboratorio) });
  }
  const o = pezzi[0] === "ordini" && /^\d{1,15}$/.test(pezzi[1]) && (await s.archivio.perNumero(Number(pezzi[1])));
  if (!o) throw new Errore(404, "Ordine inesistente.");
  if (pezzi[2] === "stato" && r.method === "POST") return cambiaStato(r, s, o);
  if (pezzi[2] === "pdf" && r.method === "GET") {
    const f = o.pdf_chiave && !o.pdf_cancellato && (await s.file.get(o.pdf_chiave));
    if (!f) throw new Errore(404, "Il PDF non c'è più.");
    return new Response(f.body, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="ordine-${o.numero}.pdf"`, ...NIENTE_MEMORIA } });
  }
  throw new Errore(404, "Indirizzo inesistente.");
}

const chiusi = () => json({ errore: "In questo momento non prendiamo ordini dal sito. Chiamaci allo 0532 208932." }, 503);

export async function gestisci(r, s) {
  try {
    const url = new URL(r.url), pezzi = url.pathname.split("/").filter(Boolean).slice(1); // senza «api»
    const [cosa, gettone, parte, invio, n] = pezzi, quanti = pezzi.length;
    if (cosa === "salute" && quanti === 1) return json({ bene: await s.archivio.salute() });
    // Ordini sospesi: non se ne aprono e non se ne pagano di nuovi, ma conferme, stato, laboratorio e pulizia vanno avanti
    if (s.chiuso && cosa === "ordini" && r.method !== "GET") return chiusi();
    if (cosa === "ordini" && quanti === 1 && r.method === "GET") return s.chiuso ? chiusi() : json({ aperti: true }); // lo chiede il configuratore, per dirlo subito
    if (cosa === "ordini" && quanti === 1 && r.method === "POST") return await crea(r, s);
    if (cosa === "stripe-hook" && quanti === 1 && r.method === "POST") return await confermaPagamento(r, s);
    if (cosa === "laboratorio") return await laboratorio(r, s, pezzi.slice(1), url.searchParams);
    if (cosa === "ordini" && /^[0-9a-f]{48}$/.test(gettone || "")) {
      const o = await s.archivio.perGettone(gettone);
      if (!o) throw new Errore(404, "Ordine inesistente.");
      if (quanti === 2 && r.method === "GET") return json(perCliente(o));
      if (parte === "pdf" && quanti === 3 && r.method === "POST") return await cominciaPdf(r, s, o);
      if (parte === "pdf" && quanti === 5 && n === "fine" && r.method === "POST") return await finisciPdf(s, o, invio);
      if (parte === "pdf" && quanti === 5 && r.method === "PUT") return await riceviPezzo(r, s, o, invio, n);
      if (parte === "pagamento" && quanti === 3 && r.method === "POST") return await apriPagamento(r, s, o);
    }
    throw new Errore(404, "Indirizzo inesistente.");
  } catch (e) {
    if (e instanceof Errore) return json({ errore: e.message, campo: e.campo }, e.stato);
    console.error(e);
    return json({ errore: "Qualcosa non ha funzionato. Riprova, oppure chiamaci allo 0532 208932." }, 500);
  }
}

// ---- Lavori automatici ----
// Cancella i PDF caricati da 30 giorni, qualunque sia lo stato dell'ordine, e gli invii rimasti a metà.
// Va fatta girare ogni ora: così la data mostrata al cliente è rispettata. Un errore su un file non ferma gli altri.
export async function pulizia(s, quanti = 1000) {
  const ora = adesso(s), entro = (giorni) => fra(s, -giorni * GIORNO);
  const cancellati = [], falliti = [];
  for (const o of await s.archivio.pdfCaricatiEntro(entro(GIORNI_PDF), quanti)) {
    try {
      await s.file.delete(o.pdf_chiave);
      if (o.stato === "da_pagare") { // senza file non si può più pagare
        await chiudiPagamento(s, o);
        await s.archivio.passa(o.numero, "da_pagare", "annullato", ora);
      }
      await s.archivio.segnaPdfCancellato(o.numero, ora);
      await s.archivio.annota(o.numero, ora, "pdf", `cancellato dopo ${GIORNI_PDF} giorni`);
      cancellati.push(o.numero);
    } catch (e) {
      console.error("PDF non cancellato", o.numero, e?.message);
      await s.archivio.avviso(o.numero, ora, "il PDF andava cancellato e non ci siamo riusciti");
      falliti.push(o.numero);
    }
  }
  for (const c of await s.archivio.caricamentiPersi(entro(1), quanti)) {
    try {
      if (c.pdf_chiave === c.chiave) { await s.archivio.chiudiCaricamento(c.id, "usato"); continue; }
      try { await s.file.resumeMultipartUpload(c.chiave, c.invio).abort(); } catch { /* già unito o già scaduto */ }
      await s.file.delete(c.chiave);
      await s.archivio.chiudiCaricamento(c.id, "scartato");
    } catch (e) { console.error("invio non cancellato", c.numero, e?.message); falliti.push(c.numero); }
  }
  for (const o of await s.archivio.maiCaricatiEntro(entro(GIORNI_PDF), quanti)) await s.archivio.passa(o.numero, "da_caricare", "annullato", ora);
  // Quanto tenere i dati di chi non ha mai pagato lo decide il titolare: senza numero non si tocca nulla.
  const giorni = s.dati.ordini.giorni_dati_non_pagati;
  const dimenticati = Number.isInteger(giorni) && giorni >= GIORNI_PDF ? await s.archivio.dimentica(entro(giorni)) : 0;
  return { cancellati, falliti, dimenticati };
}

// PDF che spariranno entro 5 giorni con la tesi non ancora pronta.
export async function inScadenza(s) {
  return (await s.archivio.pdfCaricatiEntro(fra(s, -(GIORNI_PDF - 5) * GIORNO))).filter((o) => ["pagato", "in_lavorazione"].includes(o.stato)).map((o) => o.numero);
}

// Ogni ora. Pochi alla volta: il piano gratuito di Cloudflare limita le operazioni di ogni giro.
export async function ogniOra(s) {
  const passi = {
    pulizia: () => pulizia(s, 5),
    posta: async () => { for (const p of await s.archivio.postaDaInviare(fra(s, -10 * MINUTO), 4)) await spedisciPosta(s, p.numero, p.tipo); },
    // Se la conferma di Stripe si è persa, il pagamento si recupera da qui.
    pagamenti: async () => {
      let male = null; // una pagina che Stripe non trova non deve fermare le altre
      for (const p of await s.archivio.daRiconciliare(5)) {
        try { await registraPagamento(s, await s.pagamenti.leggi(p.sessione_id)); } catch (e) { console.error("pagamento non controllato", p.numero, e?.message); male = e; }
      }
      if (male) throw male;
    },
    giornata: async () => {
      const d = s.adesso();
      if (d.getUTCHours() < 3 || !(await s.archivio.primaVoltaOggi("giornata", d.toISOString().slice(0, 10)))) return;
      try { await ogniGiorno(s); } catch (e) { await s.archivio.dimenticaOggi("giornata"); throw e; }
    },
  };
  const errori = [];
  for (const [nome, fai] of Object.entries(passi)) {
    try { await fai(); } catch (e) { console.error("lavoro non riuscito:", nome, e?.message); errori.push(nome); }
  }
  return errori;
}

export const COPIE = 14; // giorni di copie dell'archivio

export async function ogniGiorno(s) {
  // Copia dell'archivio nello stesso spazio privato dei PDF. Come rimetterla: ordini/ripristina.mjs.
  const oggi = adesso(s).slice(0, 10), vecchio = fra(s, -COPIE * GIORNO).slice(0, 10);
  await s.file.put(`copie/${oggi}.json`, JSON.stringify(await s.archivio.tutto()), { httpMetadata: { contentType: "application/json" } });
  const copie = (await s.file.list({ prefix: "copie/" })).objects.map((x) => x.key).filter((k) => k < `copie/${vecchio}.json`);
  if (copie.length) await s.file.delete(copie);
  const scadono = await inScadenza(s), avvisi = await s.archivio.avvisiDal(fra(s, -25 * 60 * MINUTO));
  if (!scadono.length && !avvisi.length) return;
  await s.posta.invia({
    a: s.dati.bottega.email, oggetto: "Ordini da controllare", chiave: `giornata-${oggi}`,
    testo: [...scadono.map((n) => `Ordine ${n}: il PDF si cancella entro 5 giorni e la tesi non è ancora pronta.`), ...avvisi.map((a) => `Ordine ${a.numero}: ${a.nota}.`), "", `Pannello: ${s.sito}/laboratorio`].join("\n"),
  });
}
