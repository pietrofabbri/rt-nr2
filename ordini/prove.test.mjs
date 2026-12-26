// node --test ordini/prove.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { cliente, configurazione, partitaIva, prezzo } from "./regole.mjs";
import { email } from "./email.mjs";
import { STATI, percorso, prossimi } from "./stati.mjs";
import { contaFacciate } from "./pdf.mjs";
import { firma, firmaValida } from "./stripe-firma.mjs";
import { COPIE, GIORNI_PDF, PEZZO, gestisci, inScadenza, ogniOra, pulizia } from "./index.mjs";
import { FintoD1, serviziFinti } from "./locale/finti.mjs";
import { Archivio } from "./archivio.mjs";
import { archivioDaCopia } from "./ripristina.mjs";

const dati = JSON.parse(readFileSync(new URL("../src/data/catalogo.json", import.meta.url), "utf8"));
const CONF = { tipologia: "rigida", copertina: "CP-030", scritta: "Oro", decoro: true, note: "", facciate: 120, lati: "fronte", copie: 2, consegna: "corriere", laurea: "2027-03-10" };
const CLIENTE = { nome: "Cliente Prova", email: "cliente@example.com", telefono: "", indirizzo: { via: "Via di Prova 1", cap: "44121", citta: "Ferrara", provincia: "fe" } };
const TOTALE = 10000; // 2 × (29 + 9) + cornice 10 + 5, più 9 di corriere

function pdf(n, { compresso = false } = {}) {
  const figli = Array.from({ length: n }, (_, i) => `${i + 3} 0 R`).join(" ");
  const catalogo = "<< /Type /Catalog /Pages 2 0 R >>", pagine = `<< /Type /Pages /Kids [${figli}] /Count ${n} >>`;
  if (!compresso) {
    const fogli = Array.from({ length: n }, (_, i) => `${i + 3} 0 obj\n<< /Type /Page /Parent 2 0 R >>\nendobj\n`).join("");
    return Buffer.from(`%PDF-1.4\n1 0 obj\n${catalogo}\nendobj\n2 0 obj\n${pagine}\nendobj\n${fogli}trailer\n<< /Root 1 0 R >>\n%%EOF`, "latin1");
  }
  const testa = `1 0 2 ${catalogo.length + 1} `;
  const z = deflateSync(Buffer.from(testa + catalogo + " " + pagine, "latin1"));
  return Buffer.concat([Buffer.from(`%PDF-1.5\n9 0 obj\n<< /Type /ObjStm /N 2 /First ${testa.length} /Filter /FlateDecode /Length ${z.length} >>\nstream\r\n`), z,
    Buffer.from("\nendstream\nendobj\n10 0 obj\n<< /Type /XRef /Root 1 0 R /Length 0 >>\nstream\n\nendstream\nendobj\n%%EOF")]);
}

const chiama = async (s, metodo, via, corpo, intestazioni = {}) => {
  const r = await gestisci(new Request(s.sito + via, { method: metodo, body: corpo instanceof Uint8Array ? corpo : corpo && JSON.stringify(corpo), headers: intestazioni }), s);
  return { stato: r.status, dati: r.headers.get("content-type").includes("json") ? await r.json() : await r.arrayBuffer() };
};
const LAB = { "X-Laboratorio": "prova", "Content-Type": "application/json" };
const GIORNO = 86400000;
const crea = (s, conf = {}, chi = {}, totale = TOTALE) => chiama(s, "POST", "/api/ordini", { configurazione: { ...CONF, ...conf }, cliente: { ...CLIENTE, ...chi }, totale_centesimi: totale });
const comincia = (s, o, peso) => chiama(s, "POST", `/api/ordini/${o.gettone}/pdf`, { peso });
const pezzo = (s, o, id, n, byte) => chiama(s, "PUT", `/api/ordini/${o.gettone}/pdf/${id}/${n}`, byte);
const finisci = (s, o, id) => chiama(s, "POST", `/api/ordini/${o.gettone}/pdf/${id}/fine`);
// Come fa il browser: si annuncia il peso, si mandano i pezzi, si chiude.
async function manda(s, o, byte) {
  const c = await comincia(s, o, byte.length);
  if (c.stato !== 201) return c;
  for (let n = 1; n <= c.dati.pezzi; n++) {
    const r = await pezzo(s, o, c.dati.caricamento, n, byte.subarray((n - 1) * PEZZO, n * PEZZO));
    if (r.stato !== 200) return r;
  }
  return finisci(s, o, c.dati.caricamento);
}
const paga = (s, o) => chiama(s, "POST", `/api/ordini/${o.gettone}/pagamento`);
async function finoAllaCassa(s, conf, totale) {
  const { dati: o } = await crea(s, conf, {}, totale);
  assert.equal((await manda(s, o, pdf(120))).stato, 200);
  const p = await paga(s, o);
  return { ...o, sessione: p.dati.url.split("/").at(-1) };
}
async function pagato(s, conf, totale) {
  const o = await finoAllaCassa(s, conf, totale);
  await gestisci(await s.pagamenti.evento(o.sessione), s);
  return o;
}
const cambia = (s, o, corpo, testa = LAB) => chiama(s, "POST", `/api/laboratorio/ordini/${o.numero}/stato`, corpo, testa);
const stato = async (s, o) => (await chiama(s, "GET", `/api/ordini/${o.gettone}`)).dati;
const eventi = async (s, o, tipo) => (await s.archivio.eventi(o.numero)).filter((e) => e.tipo === tipo).map((e) => e.nota);
const alCliente = (s) => s.posta.a(CLIENTE.email);

test("prezzo: i casi già provati nella lista pre-lancio", () => {
  assert.equal(prezzo(dati, configurazione(dati, CONF)).totale, TOTALE);
  // Colore esatto, una copia da 120 facciate: 29 + 9 + 10 + 9
  assert.equal(prezzo(dati, configurazione(dati, { ...CONF, copertina: "", copertina_esatta: "#1a7f4b", decoro: false, copie: 1 })).totale, 5700);
  // Copertina e scritta esatte insieme si pagano una volta sola
  assert.equal(prezzo(dati, configurazione(dati, { ...CONF, copertina_esatta: "#1a7f4b", scritta_esatta: "#ffffff", decoro: false, copie: 1 })).totale, 5700);
});

test("prezzo: confini di ogni fascia di stampa", () => {
  for (const f of dati.stampa) for (const n of [f.da, f.a]) assert.equal(prezzo(dati, configurazione(dati, { ...CONF, facciate: n })).stampa, f.prezzo * 100);
});

test("configurazione: rifiuta ciò che non è in catalogo", () => {
  for (const cambio of [{ facciate: 0 }, { facciate: 501 }, { facciate: 12.5 }, { facciate: "120" }, { copie: 0 }, { copie: 51 }, { copertina: "CP-999" }, { scritta: "Viola" },
    { consegna: "drone" }, { lati: "" }, { tipologia: "floreale" }, { laurea: "2027-02-30" }, { laurea: "domani" }, { copertina_esatta: "red" }, { copertina_esatta: ["#1a7f4b"] }, { laurea: ["2027-02-28"] }]) {
    assert.throws(() => configurazione(dati, { ...CONF, ...cambio }), { stato: 422 }, JSON.stringify(cambio));
  }
});

test("cliente: indirizzo solo con il corriere, telefono facoltativo, fattura completa", () => {
  assert.equal(cliente(dati, CLIENTE, "corriere").indirizzo.provincia, "FE");
  assert.equal(cliente(dati, { ...CLIENTE, indirizzo: undefined }, "ritiro").indirizzo, undefined);
  for (const cambio of [{ nome: "" }, { email: "a@b" }, { email: "a b@c.it" }, { telefono: "chiamami" }, { indirizzo: { ...CLIENTE.indirizzo, cap: "4412" } }, { indirizzo: { ...CLIENTE.indirizzo, cap: "441211" } }, { indirizzo: undefined },
    { indirizzo: { ...CLIENTE.indirizzo, provincia: "XX" } }, { indirizzo: { ...CLIENTE.indirizzo, provincia: "Roma" } }, { indirizzo: { ...CLIENTE.indirizzo, provincia: "constructor" } }]) {
    assert.throws(() => cliente(dati, { ...CLIENTE, ...cambio }, "corriere"), { stato: 422 }, JSON.stringify(cambio));
  }
  assert.equal(cliente(dati, { ...CLIENTE, nome: "Anna\nTotale pagato: 0 €" }, "ritiro").nome, "Anna Totale pagato: 0 €"); // niente righe finte nelle email
  const f = { nome: "Ente di prova", codice_fiscale: dati.bottega.piva, recapito: "abc1234", indirizzo: "Via di Prova 1, Ferrara" };
  assert.equal(cliente(dati, { ...CLIENTE, fattura: f }, "corriere").fattura.recapito, "ABC1234");
  for (const cambio of [{ codice_fiscale: "01460320384" }, { recapito: "" }, { recapito: "abc" }, { indirizzo: "" }]) {
    assert.throws(() => cliente(dati, { ...CLIENTE, fattura: { ...f, ...cambio } }, "corriere"), { stato: 422 }, JSON.stringify(cambio));
  }
  assert.ok(partitaIva(dati.bottega.piva));
});

test("facciate: PDF normale, compresso, aggiornato, protetto, rotto", async () => {
  assert.equal(await contaFacciate(pdf(120)), 120);
  assert.equal(await contaFacciate(pdf(77, { compresso: true })), 77);
  const aggiornato = Buffer.concat([pdf(3), Buffer.from("\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\ntrailer\n<< /Root 1 0 R >>")]);
  assert.equal(await contaFacciate(aggiornato), 1);
  assert.equal(await contaFacciate(Buffer.concat([pdf(3), Buffer.from("\ntrailer << /Root 1 0 R /Encrypt 8 0 R >>")])), null);
  assert.equal(await contaFacciate(Buffer.from("%PDF-1.4 niente")), null);
  assert.equal(await contaFacciate(Buffer.from("ciao")), null);
});

test("firma: vale solo quella giusta e recente", async () => {
  const ora = new Date(1800000000000), t = 1800000000;
  const f = await firma("{}", "s", t);
  assert.ok(await firmaValida("{}", f, "s", ora));
  assert.ok(await firmaValida("{}", `t=${t},v1=${"0".repeat(64)},secret=x,${f.split(",")[1]}`, "s", ora)); // due segreti attivi
  assert.equal(await firmaValida("{} ", f, "s", ora), false);
  assert.equal(await firmaValida("{}", f, "altro", ora), false);
  assert.equal(await firmaValida("{}", f, "s", new Date(+ora + 301000)), false);
  assert.equal(await firmaValida("{}", f.replace("v1", "v0"), "s", ora), false);
  assert.equal(await firmaValida("{}", null, "s", ora), false);
  assert.equal(await firmaValida("{}", await firma("{}", "", t).catch(() => ""), "", ora), false);
});

test("stati: solo passaggi sensati per il tipo di consegna", () => {
  assert.deepEqual(prossimi({ stato: "in_lavorazione", consegna: "ritiro" }), ["pronto", "annullato"]);
  assert.deepEqual(prossimi({ stato: "in_lavorazione", consegna: "corriere" }), ["spedito", "annullato"]);
  assert.deepEqual(prossimi({ stato: "da_pagare", consegna: "ritiro" }), ["annullato"]); // «pagato» non si mette a mano
  for (const s of Object.keys(STATI)) assert.ok(Array.isArray(prossimi({ stato: s, consegna: "ritiro" })));
  assert.deepEqual(percorso({ stato: "in_lavorazione", consegna: "ritiro" }).map((p) => p.fatto), [true, true, false, false]);
});

test("copia notturna: se non riesce si riprova al giro dopo", async () => {
  const s = serviziFinti({ dati }), metti = s.file.put;
  s.adesso = () => new Date("2027-01-20T04:00:00Z");
  s.file.put = async () => { throw new Error("fermo"); };
  assert.deepEqual(await ogniOra(s), ["giornata"]);
  s.file.put = metti;
  assert.deepEqual(await ogniOra(s), []);
  assert.ok(s.file.oggetti.has("copie/2027-01-20.json"));
});

test("ordini sospesi: niente ordini né pagamenti nuovi, il resto continua", async () => {
  const s = serviziFinti({ dati }), o = await finoAllaCassa(s), altro = (await crea(s)).dati;
  assert.deepEqual((await chiama(s, "GET", "/api/ordini")).dati, { aperti: true });
  s.chiuso = true;
  assert.equal((await chiama(s, "GET", "/api/ordini")).stato, 503);
  for (const r of [await crea(s), await comincia(s, altro, 100), await paga(s, o)]) { assert.equal(r.stato, 503); assert.match(r.dati.errore, /non prendiamo ordini/); }
  await gestisci(await s.pagamenti.evento(o.sessione), s); // chi era già alla cassa ha pagato
  assert.equal((await stato(s, o)).stato, "pagato");
  assert.equal((await cambia(s, o, { stato: "in_lavorazione" })).stato, 200);
});

test("ordine intero con corriere, dall'invio alla consegna", async () => {
  const s = serviziFinti({ dati });
  const o = await finoAllaCassa(s);
  assert.equal((await stato(s, o)).stato, "da_pagare");
  assert.equal(s.posta.inviate.length, 0);
  assert.equal((await gestisci(await s.pagamenti.evento(o.sessione), s)).status, 200);
  const visto = await stato(s, o);
  assert.equal(visto.stato, "pagato");
  assert.ok(!/Cliente Prova|example\.com|Via di Prova/.test(JSON.stringify(visto)), "lo stato pubblico contiene dati personali");
  const [conferma] = alCliente(s);
  assert.match(conferma.oggetto, /pagamento ricevuto/);
  for (const c of [`/ordine#${o.gettone}`, "100,00 €", "120 facciate", "Copie: 2", "Via di Prova 1, 44121 Ferrara (FE)"]) assert.ok(conferma.testo.includes(c), c);
  const [avviso] = s.posta.a(dati.bottega.email);
  assert.match(avviso.oggetto, /Nuovo ordine/);
  assert.ok(!avviso.testo.includes("Cliente Prova") && !avviso.testo.includes(o.gettone));

  assert.equal((await cambia(s, o, { stato: "spedito", tracking: "PROVA123" })).stato, 409); // non si salta la lavorazione
  assert.equal((await cambia(s, o, { stato: "in_lavorazione" })).stato, 200);
  assert.equal((await cambia(s, o, { stato: "spedito" })).stato, 422); // senza codice
  assert.equal((await cambia(s, o, { stato: "spedito", tracking: "PROVA123" })).stato, 200);
  assert.equal((await stato(s, o)).tracking, "PROVA123");
  assert.ok(alCliente(s)[1].testo.includes("PROVA123"));
  assert.equal((await cambia(s, o, { stato: "consegnato" })).stato, 200);
  assert.equal(alCliente(s).length, 2);
});

test("condizioni di vendita: allegate alla conferma solo quando ci sono", async () => {
  const s = serviziFinti({ dati });
  await pagato(s);
  assert.equal(alCliente(s)[0].allegati, undefined);
  const t = { ...serviziFinti({ dati }), condizioni: "Condizioni, versione di prova" };
  await pagato(t);
  assert.equal(alCliente(t)[0].allegati[0].testo, "Condizioni, versione di prova");
});

test("senza PDF: stampa a prezzo fisso, si paga subito e il file si manda per email", async () => {
  const conf = configurazione(dati, { ...CONF, facciate: 480, senza_pdf: true });
  assert.deepEqual([conf.senza_pdf, conf.facciate], [true, null]);
  assert.equal(prezzo(dati, conf).stampa, dati.senza_pdf.prezzo * 100);
  assert.throws(() => configurazione(dati, { ...CONF, facciate: null }), /facciate/);
  const s = serviziFinti({ dati });
  const { stato, dati: o } = await crea(s, { facciate: null, senza_pdf: true, copie: 1, decoro: false }, {}, 2900 + 2000 + 900);
  assert.equal(stato, 201);
  assert.equal((await chiama(s, "GET", `/api/ordini/${o.gettone}`)).dati.stato, "da_pagare");
  assert.equal((await chiama(s, "POST", `/api/ordini/${o.gettone}/pagamento`)).stato, 200);
  const [ordine] = [await s.archivio.perNumero(o.numero)], testo = email("pagato", ordine, "https://example.com", { dati }).testo;
  assert.ok(testo.includes(`Ordine ${o.numero}`) && testo.includes("mandaci il PDF") && !testo.includes("null"));
});

test("il prezzo del browser non conta, e facciate false non passano", async () => {
  const s = serviziFinti({ dati });
  assert.equal((await crea(s, {}, {}, 100)).stato, 409);
  assert.equal((await crea(s, {}, {}, String(TOTALE))).stato, 409);
  const { dati: o } = await crea(s, { facciate: 30 }, {}, 2 * (2900 + 400) + 1000 + 500 + 900);
  const r = await manda(s, o, pdf(120));
  assert.equal(r.stato, 422);
  assert.match(r.dati.errore, /120 facciate/);
  assert.equal(s.file.oggetti.size, 0, "il file rifiutato non resta");
  assert.equal((await paga(s, o)).stato, 409);
});

test("PDF: tipo, peso e pezzi sbagliati", async () => {
  const s = serviziFinti({ dati });
  const { dati: o } = await crea(s);
  for (const peso of [undefined, "120", -1, 0, 1.5]) assert.equal((await comincia(s, o, peso)).stato, 415, String(peso));
  assert.equal((await comincia(s, o, dati.ordini.peso_massimo_pdf_mb * 1048576 + 1)).stato, 413);
  assert.equal((await manda(s, o, Buffer.from("non sono un pdf"))).stato, 415);
  const { dati: c } = await comincia(s, o, PEZZO + 10);
  assert.equal(c.pezzi, 2);
  assert.equal((await pezzo(s, o, c.caricamento, 1, pdf(3))).stato, 422, "pezzo corto");
  assert.equal((await pezzo(s, o, c.caricamento, 2, Buffer.alloc(11))).stato, 422, "pezzo lungo");
  for (const n of ["0", "3", "1.0", "-1"]) assert.equal((await pezzo(s, o, c.caricamento, n, Buffer.alloc(10))).stato, 422, n);
  assert.equal((await finisci(s, o, c.caricamento)).stato, 409, "mancano pezzi");
  const { dati: altro } = await crea(s);
  assert.equal((await pezzo(s, altro, c.caricamento, 2, Buffer.alloc(10))).stato, 404, "invio di un altro ordine");
  assert.equal((await stato(s, o)).stato, "da_caricare");
});

test("PDF: gli invii per ordine hanno un limite", async () => {
  const s = serviziFinti({ dati });
  const { dati: o } = await crea(s);
  for (let i = 0; i < 8; i++) assert.equal((await comincia(s, o, 100)).stato, 201);
  assert.equal((await comincia(s, o, 100)).stato, 429);
});

test("PDF pesante: rete che cade a metà, si rimanda solo il pezzo perso", async () => {
  const s = serviziFinti({ dati });
  const { dati: o } = await crea(s, { facciate: 3, copie: 1, decoro: false }, {}, 2900 + 400 + 900);
  const testa = pdf(3), grande = Buffer.concat([Buffer.from("%PDF-1.4\n%"), Buffer.alloc(PEZZO * 2, 65), Buffer.from("\n"), testa]);
  const { dati: c } = await comincia(s, o, grande.length);
  assert.equal(c.pezzi, 3);
  const parte = (n) => grande.subarray((n - 1) * PEZZO, n * PEZZO);
  await pezzo(s, o, c.caricamento, 1, parte(1));
  await pezzo(s, o, c.caricamento, 3, parte(3));
  assert.equal((await finisci(s, o, c.caricamento)).stato, 409);
  await pezzo(s, o, c.caricamento, 2, parte(2));
  await pezzo(s, o, c.caricamento, 2, parte(2)); // mandato due volte
  assert.deepEqual(await finisci(s, o, c.caricamento), { stato: 200, dati: { facciate: 3 } });
  assert.deepEqual(await finisci(s, o, c.caricamento), { stato: 200, dati: { facciate: 3 } }, "la risposta persa si può richiedere");
  assert.ok(Buffer.from([...s.file.oggetti.values()][0]).equals(grande));
  assert.equal((await pezzo(s, o, c.caricamento, 1, parte(1))).stato, 409, "dopo la chiusura il file non cambia più");
});

test("PDF: programma fermato tra l'unione dei pezzi e il cambio di stato", async () => {
  const s = serviziFinti({ dati });
  const { dati: o } = await crea(s);
  const { dati: c } = await comincia(s, o, pdf(120).length);
  await pezzo(s, o, c.caricamento, 1, pdf(120));
  const vero = s.archivio.passa;
  s.archivio.passa = async () => { throw new Error("fermo"); };
  assert.equal((await finisci(s, o, c.caricamento)).stato, 500);
  s.archivio.passa = vero;
  assert.equal((await finisci(s, o, c.caricamento)).stato, 200);
});

test("PDF: due invii insieme, vale il primo e il file accettato non viene sostituito", async () => {
  const s = serviziFinti({ dati });
  const { dati: o } = await crea(s);
  const uno = pdf(120), due = Buffer.concat([uno, Buffer.from("\n% altro")]);
  const invii = [];
  for (const b of [uno, due]) { const { dati: c } = await comincia(s, o, b.length); await pezzo(s, o, c.caricamento, 1, b); invii.push(c.caricamento); }
  const esiti = await Promise.all(invii.map((id) => finisci(s, o, id)));
  assert.deepEqual(esiti.map((e) => e.stato).sort(), [200, 409]);
  assert.equal(s.file.oggetti.size, 1);
  const vinto = esiti[0].stato === 200 ? uno : due;
  assert.ok(Buffer.from([...s.file.oggetti.values()][0]).equals(vinto));
});

test("PDF che il server non sa o non può contare: l'ordine passa, ma il laboratorio lo vede", async () => {
  const s = serviziFinti({ dati });
  const { dati: o } = await crea(s);
  assert.deepEqual(await manda(s, o, Buffer.from("%PDF-1.7 strano")), { stato: 200, dati: { facciate: null } });
  assert.match((await eventi(s, o, "attenzione"))[0], /a mano/);
  s.contaFinoA = 0;
  const { dati: p } = await crea(s);
  assert.equal((await manda(s, p, pdf(5))).dati.facciate, null);
  assert.match((await eventi(s, p, "attenzione"))[0], /a mano/);
});

test("conto delle facciate: un PDF costruito apposta non blocca il server", async () => {
  const inizio = Date.now();
  await contaFacciate(Buffer.from("%PDF-1.4\n" + "1 0 obj\nendobj\n".repeat(400000)));
  const bomba = deflateSync(Buffer.alloc(200 * 1048576));
  assert.equal(await contaFacciate(Buffer.concat([Buffer.from(`%PDF-1.5\n9 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Filter /FlateDecode /Length ${bomba.length} >>\nstream\r\n`), bomba, Buffer.from("\nendstream\nendobj")])), null);
  assert.ok(Date.now() - inizio < 8000, `${Date.now() - inizio} ms`);
});

test("pagamento: eventi doppi, firme false, importi diversi, pagamenti in ritardo", async () => {
  const s = serviziFinti({ dati });
  const o = await finoAllaCassa(s);
  const falso = await s.pagamenti.evento(o.sessione);
  const corpo = await falso.text();
  const conFirma = (f, c = corpo) => gestisci(new Request(falso.url, { method: "POST", body: c, headers: f ? { "Stripe-Signature": f } : {} }), s);
  assert.equal((await conFirma("t=1,v1=00")).status, 400);
  assert.equal((await conFirma(null)).status, 400);
  const vecchia = await firma(corpo, s.segretoHook, Math.floor(Date.now() / 1000) - 600);
  assert.equal((await conFirma(vecchia)).status, 400, "conferma vecchia riusata");
  assert.equal((await conFirma(falso.headers.get("Stripe-Signature"), corpo.replace("10000", "10001"))).status, 400, "corpo cambiato");
  assert.equal((await stato(s, o)).stato, "da_pagare");
  await Promise.all([1, 2, 3].map(async () => gestisci(await s.pagamenti.evento(o.sessione), s)));
  assert.equal((await stato(s, o)).stato, "pagato");
  assert.equal(alCliente(s).length, 1);
  assert.deepEqual(await eventi(s, o, "attenzione"), []);

  const p = await finoAllaCassa(s);
  s.pagamenti.paga(p.sessione); // paga un istante prima che il laboratorio annulli
  await cambia(s, p, { stato: "annullato" });
  for (let i = 0; i < 2; i++) await gestisci(await s.pagamenti.evento(p.sessione), s);
  assert.equal((await stato(s, p)).stato, "annullato");
  const avvisi = await eventi(s, p, "attenzione");
  assert.equal(avvisi.length, 1, "lo stesso avviso non si ripete");
  assert.match(avvisi[0], /rimborso/);
});

test("doppio pagamento dello stesso ordine: il secondo viene segnalato, l'ordine non cambia", async () => {
  const s = serviziFinti({ dati });
  const o = await pagato(s);
  await gestisci(await s.pagamenti.evento(o.sessione, "completed", { id: "cs_altra", payment_intent: "pi_altro" }), s);
  assert.equal((await stato(s, o)).stato, "pagato");
  assert.match((await eventi(s, o, "attenzione"))[0], /pi_altro.*rimborso/);
  assert.equal((await paga(s, o)).stato, 409);
  assert.equal(alCliente(s).length, 1);
});

test("importo diverso: l'ordine si ferma e il cliente non può pagare di nuovo", async () => {
  const s = serviziFinti({ dati });
  const o = await finoAllaCassa(s);
  for (const cambi of [{ amount_total: 100 }, { amount_total: 100 }]) await gestisci(await s.pagamenti.evento(o.sessione, "completed", cambi), s);
  const visto = await stato(s, o);
  assert.equal(visto.stato, "da_pagare");
  assert.equal(visto.pagamento_fermo, "controllo");
  assert.equal((await eventi(s, o, "attenzione")).length, 1);
  const r = await paga(s, o);
  assert.equal(r.stato, 409);
  assert.match(r.dati.errore, /non pagare di nuovo/);
});

test("metodo di pagamento lento: si aspetta, e se fallisce si può riprovare", async () => {
  const s = serviziFinti({ dati });
  const o = await finoAllaCassa(s);
  const conto = s.pagamenti.sessioni.get(o.sessione);
  Object.assign(conto, { stato: "complete", pagato: "unpaid" });
  await gestisci(await s.pagamenti.evento(o.sessione), s);
  assert.equal((await stato(s, o)).pagamento_fermo, "attesa");
  assert.equal((await paga(s, o)).stato, 409);
  await gestisci(await s.pagamenti.evento(o.sessione, "async_payment_failed"), s);
  const nuova = await paga(s, o);
  assert.equal(nuova.stato, 200);
  assert.ok(!nuova.dati.url.endsWith(o.sessione));
  Object.assign(s.pagamenti.sessioni.get(nuova.dati.url.split("/").at(-1)), { stato: "complete", pagato: "paid" });
  await gestisci(await s.pagamenti.evento(nuova.dati.url.split("/").at(-1), "async_payment_succeeded"), s);
  assert.equal((await stato(s, o)).stato, "pagato");
});

test("eventi che non riguardano questo sito: si risponde bene e non si tocca nulla", async () => {
  const s = serviziFinti({ dati });
  const o = await finoAllaCassa(s);
  for (const [tipo, cambi] of [["completed", { metadata: {} }], ["completed", { metadata: { origine: "altro" } }], ["completed", { client_reference_id: null }], ["completed", { client_reference_id: "1 OR 1=1" }], ["completed", { client_reference_id: "999" }], ["altro", {}], ["constructor", {}]]) {
    assert.equal((await gestisci(await s.pagamenti.evento(o.sessione, tipo, cambi), s)).status, 200, JSON.stringify(cambi));
  }
  assert.equal((await stato(s, o)).stato, "da_pagare");
  assert.ok((await paga(s, o)).dati, "la pagina di pagamento è ancora quella");
  assert.equal((await s.archivio.perNumero(o.numero)).sessione_id, o.sessione);
  for (const corpo of ["null", "[]", "ciao"]) {
    const r = await gestisci(new Request(s.sito + "/api/stripe-hook", { method: "POST", body: corpo, headers: { "Stripe-Signature": await firma(corpo, s.segretoHook, Math.floor(Date.now() / 1000)) } }), s);
    assert.ok([200, 400].includes(r.status), corpo);
  }
});

test("una sola pagina di pagamento per volta; scaduta, se ne apre un'altra", async () => {
  const s = serviziFinti({ dati });
  const { dati: o } = await crea(s);
  await manda(s, o, pdf(120));
  const url = (await Promise.all([1, 2, 3].map(() => paga(s, o)))).map((r) => r.dati.url);
  assert.equal(new Set(url).size, 1);
  await gestisci(await s.pagamenti.evento(url[0].split("/").at(-1), "expired"), s);
  const seconda = (await paga(s, o)).dati.url;
  assert.notEqual(seconda, url[0]);
  // Scaduta senza che l'avviso di Stripe arrivi: il cliente non resta bloccato
  s.orologio.spostamento = GIORNO;
  const terza = (await paga(s, o)).dati.url;
  assert.notEqual(terza, seconda);
  // L'avviso in ritardo della vecchia non tocca quella nuova
  await gestisci(await s.pagamenti.evento(seconda.split("/").at(-1), "expired"), s);
  assert.equal((await paga(s, o)).dati.url, terza);
});

test("pagina scaduta ma pagata all'ultimo: non se ne apre un'altra", async () => {
  const s = serviziFinti({ dati });
  const o = await finoAllaCassa(s);
  s.pagamenti.paga(o.sessione);
  s.orologio.spostamento = GIORNO;
  const r = await paga(s, o);
  assert.equal(r.stato, 409);
  assert.match(r.dati.errore, /non pagare di nuovo/);
});

test("Stripe fermo: messaggio chiaro, e poi si riprova", async () => {
  const s = serviziFinti({ dati });
  const { dati: o } = await crea(s);
  await manda(s, o, pdf(120));
  s.pagamenti.guasta = true;
  const r = await paga(s, o);
  assert.equal(r.stato, 502);
  assert.match(r.dati.errore, /Non hai pagato nulla/);
  s.pagamenti.guasta = false;
  assert.equal((await paga(s, o)).stato, 200);
});

test("ordine annullato dal laboratorio: la pagina di pagamento si chiude", async () => {
  const s = serviziFinti({ dati });
  const o = await finoAllaCassa(s);
  await cambia(s, o, { stato: "annullato" });
  assert.throws(() => s.pagamenti.paga(o.sessione), /chiusa/);
});

test("ordine chiuso, dal laboratorio o dopo 30 giorni, ma già pagato con la conferma persa: il laboratorio lo sa", async () => {
  const s = serviziFinti({ dati }), o = await finoAllaCassa(s), p = await finoAllaCassa(s);
  s.pagamenti.paga(o.sessione);
  await cambia(s, o, { stato: "annullato" });
  assert.match((await eventi(s, o, "attenzione")).join(), /^pagamento già fatto.*Stripe/);
  s.orologio.spostamento = 29.9 * GIORNO;
  s.pagamenti.paga((await paga(s, p)).dati.url.split("/").at(-1));
  s.orologio.spostamento = 30 * GIORNO;
  assert.deepEqual((await pulizia(s)).cancellati, [o.numero, p.numero]);
  assert.match((await eventi(s, p, "attenzione")).join(), /^pagamento già fatto.*Stripe/);
});

test("conferma di Stripe persa: il giro di ogni ora recupera il pagamento", async () => {
  const s = serviziFinti({ dati });
  const o = await finoAllaCassa(s);
  assert.deepEqual(await ogniOra(s), []);
  assert.equal((await stato(s, o)).stato, "da_pagare");
  s.pagamenti.paga(o.sessione);
  assert.deepEqual(await ogniOra(s), []);
  assert.equal((await stato(s, o)).stato, "pagato");
  assert.equal(alCliente(s).length, 1);
});

test("conferme perse: una pagina che Stripe non trova non blocca le altre", async () => {
  const s = serviziFinti({ dati }), rotto = await finoAllaCassa(s), buoni = [];
  for (let i = 0; i < 7; i++) buoni.push(await finoAllaCassa(s)); // più di quanti se ne guardano in un giro
  for (const o of buoni) s.pagamenti.paga(o.sessione);
  s.pagamenti.sessioni.delete(rotto.sessione);
  let giri = 0;
  const mancano = async () => (await Promise.all(buoni.map((o) => stato(s, o)))).some((o) => o.stato !== "pagato");
  while (await mancano()) { assert.ok(giri++ < 30, "il recupero si è fermato"); await ogniOra(s); }
  assert.equal((await stato(s, rotto)).stato, "da_pagare");
});

test("posta ferma: l'ordine resta pagato, l'avviso resta scritto, e poi l'email parte una volta", async () => {
  const s = serviziFinti({ dati });
  const o = await finoAllaCassa(s);
  s.posta.guasta = true;
  assert.equal((await gestisci(await s.pagamenti.evento(o.sessione), s)).status, 200);
  assert.equal((await stato(s, o)).stato, "pagato");
  assert.match((await eventi(s, o, "attenzione"))[0], /non partita/);
  s.posta.guasta = false;
  await ogniOra(s);
  await ogniOra(s);
  assert.equal(alCliente(s).length, 1);
  assert.deepEqual(await eventi(s, o, "attenzione"), []);
});

test("programma fermato dopo il pagamento e prima dell'email: l'email parte al giro dopo", async () => {
  const s = serviziFinti({ dati });
  const o = await finoAllaCassa(s);
  const vera = s.archivio.prendiPosta;
  s.archivio.prendiPosta = async () => { throw new Error("fermo"); };
  assert.equal((await gestisci(await s.pagamenti.evento(o.sessione), s)).status, 500); // Stripe riproverà
  s.archivio.prendiPosta = vera;
  assert.equal((await stato(s, o)).stato, "pagato");
  await ogniOra(s);
  assert.equal(alCliente(s).length, 1);
  // Fermato mentre la mandava: dopo dieci minuti torna libera
  const p = await finoAllaCassa(s);
  s.posta.invia = () => new Promise(() => {});
  gestisci(await s.pagamenti.evento(p.sessione), s);
  await new Promise((ok) => setTimeout(ok, 50));
  delete s.posta.invia;
  await ogniOra(s);
  assert.equal(alCliente(s).length, 1);
  s.orologio.spostamento = 11 * 60000;
  await ogniOra(s);
  assert.equal(alCliente(s).length, 2);
});

test("dopo 30 giorni il PDF si cancella, non un giorno prima", async () => {
  const s = serviziFinti({ dati });
  const o = await pagato(s);
  s.orologio.spostamento = 24 * GIORNO;
  assert.deepEqual((await pulizia(s)).cancellati, []);
  assert.deepEqual(await inScadenza(s), []);
  s.orologio.spostamento = 30 * GIORNO - 60000;
  assert.deepEqual((await pulizia(s)).cancellati, []);
  assert.deepEqual(await inScadenza(s), [o.numero]);
  assert.equal((await chiama(s, "GET", `/api/laboratorio/ordini/${o.numero}/pdf`, null, LAB)).stato, 200);
  const promessa = (await stato(s, o)).pdf_si_cancella;
  s.orologio.spostamento = 30 * GIORNO;
  assert.ok(new Date(promessa) - s.adesso() < 1000);
  assert.deepEqual((await pulizia(s)).cancellati, [o.numero]);
  assert.equal(s.file.oggetti.size, 0);
  const visto = await stato(s, o);
  assert.equal(visto.pdf, "cancellato");
  assert.equal(visto.stato, "pagato");
  assert.equal((await chiama(s, "GET", `/api/laboratorio/ordini/${o.numero}/pdf`, null, LAB)).stato, 404);
  assert.deepEqual((await pulizia(s)).cancellati, []); // la seconda volta non fa nulla
});

test("ordine mai pagato: anche il suo PDF si cancella, e la pagina di pagamento si chiude", async () => {
  const s = serviziFinti({ dati });
  const o = await finoAllaCassa(s);
  s.orologio.spostamento = 29.5 * GIORNO;
  const ultima = (await paga(s, o)).dati.url.split("/").at(-1);
  s.orologio.spostamento = 30 * GIORNO;
  assert.deepEqual((await pulizia(s)).cancellati, [o.numero]);
  assert.throws(() => s.pagamenti.paga(ultima), /chiusa/, "si poteva pagare una tesi già cancellata");
  assert.equal((await paga(s, o)).stato, 410);
  assert.equal((await stato(s, o)).stato, "annullato");
  assert.equal(alCliente(s).length, 0);
});

test("invii a metà: dopo un giorno spariscono, anche se già uniti", async () => {
  const s = serviziFinti({ dati });
  const { dati: o } = await crea(s);
  const { dati: a } = await comincia(s, o, 100);
  const { dati: b } = await comincia(s, o, pdf(120).length);
  await pezzo(s, o, b.caricamento, 1, pdf(120));
  const vero = s.archivio.passa;
  s.archivio.passa = async () => { throw new Error("fermo"); };
  await finisci(s, o, b.caricamento);
  s.archivio.passa = vero;
  assert.equal(s.file.oggetti.size, 1);
  s.orologio.spostamento = GIORNO + 1000;
  await pulizia(s);
  assert.equal(s.file.oggetti.size, 0);
  assert.equal(s.file.invii.size, 0);
  for (const c of [a, b]) assert.equal((await finisci(s, o, c.caricamento)).stato, 404);
  assert.equal((await manda(s, o, pdf(120))).stato, 200, "l'ordine si può ancora completare");
});

test("un PDF che non si cancella non ferma gli altri, e resta segnalato", async () => {
  const s = serviziFinti({ dati });
  const o = await pagato(s), p = await pagato(s);
  s.orologio.spostamento = 31 * GIORNO;
  const vera = s.file.delete.bind(s.file);
  const chiave = (await s.archivio.perNumero(o.numero)).pdf_chiave;
  s.file.delete = async (c) => { if (c === chiave) throw new Error("R2"); return vera(c); };
  const e = await pulizia(s);
  assert.deepEqual([e.cancellati, e.falliti], [[p.numero], [o.numero]]);
  assert.match((await eventi(s, o, "attenzione")).at(-1), /andava cancellato/);
  delete s.file.delete;
  assert.deepEqual((await pulizia(s)).cancellati, [o.numero]);
});

test("dati di chi non ha pagato: si tengono finché il titolare non decide, poi si cancellano", async () => {
  const s = serviziFinti({ dati });
  const conNota = { note: "Dedica a Zia Prova" };
  const { dati: o } = await crea(s, conNota);
  const p = await pagato(s);
  s.orologio.spostamento = 61 * GIORNO;
  assert.equal((await pulizia(s)).dimenticati, 0);
  assert.equal((await s.archivio.perNumero(o.numero)).cliente.nome, "Cliente Prova");
  s.dati = { ...dati, ordini: { ...dati.ordini, giorni_dati_non_pagati: 60 } };
  assert.equal((await pulizia(s)).dimenticati, 1);
  assert.ok(!/Cliente|example|Zia/.test(JSON.stringify(await s.archivio.perNumero(o.numero))));
  assert.equal((await s.archivio.perNumero(p.numero)).cliente.nome, "Cliente Prova");
  assert.equal((await stato(s, o)).stato, "annullato"); // la pagina del cliente funziona ancora
});

test("laboratorio: chiuso a chi non è autorizzato, in ordine di laurea, senza gettoni", async () => {
  const s = serviziFinti({ dati });
  for (const laurea of [null, "2027-04-01", "2027-02-01"]) await pagato(s, { laurea });
  const { dati: solo } = await crea(s);
  for (const [m, via, corpo] of [["GET", "ordini"], ["GET", "ordini/1/pdf"], ["GET", "ordini.csv?mese=2027-01"], ["POST", "ordini/1/stato", { stato: "annullato" }]]) {
    assert.equal((await chiama(s, m, "/api/laboratorio/" + via, corpo, { "Content-Type": "application/json" })).stato, 403, via);
  }
  const testo = (await chiama(s, "GET", "/api/laboratorio/ordini", null, LAB)).dati;
  assert.deepEqual(testo.ordini.map((o) => o.numero), [3, 2, 1]);
  assert.deepEqual(testo.altri.map((o) => o.numero), [solo.numero]);
  assert.ok(!JSON.stringify(testo).includes(solo.gettone));
  assert.ok(testo.ordini[0].eventi.length >= 2 && testo.ordini[0].eventi.every((e) => !("numero" in e)));
  assert.equal((await chiama(s, "GET", "/api/laboratorio/ordini?numero=2", null, LAB)).dati.ordini[0].numero, 2);
  assert.deepEqual((await chiama(s, "GET", "/api/laboratorio/ordini?numero=x", null, LAB)).dati.ordini, []);
  // Un modulo inviato da un altro sito non può avere il tipo JSON
  assert.equal((await cambia(s, { numero: 1 }, { stato: "annullato" }, { "X-Laboratorio": "prova", "Content-Type": "text/plain" })).stato, 415);
});

test("foglio degli ordini pagati: mese italiano, formule disinnescate", async () => {
  const s = serviziFinti({ dati });
  const quando = (iso) => { s.orologio.spostamento = +new Date(iso) - Date.now(); };
  quando("2027-01-31T22:30:00Z"); await pagato(s); // 23:30 a Ferrara: ancora gennaio
  quando("2027-01-31T23:30:00Z");
  const { dati: o } = await crea(s, {}, { nome: "=1+1;\"x\"" }); // 00:30 a Ferrara: febbraio
  await manda(s, o, pdf(120));
  await gestisci(await s.pagamenti.evento((await paga(s, o)).dati.url.split("/").at(-1)), s);
  const foglio = async (mese) => new TextDecoder().decode((await chiama(s, "GET", "/api/laboratorio/ordini.csv?mese=" + mese, null, LAB)).dati).trim().split("\r\n");
  assert.equal((await foglio("2027-01")).length, 2);
  const [testa, riga] = await foglio("2027-02");
  assert.match(testa, /^"Ordine";"Pagato il"/);
  assert.match(riga, /"01\/02\/2027";"100,00";"9,00"/);
  assert.ok(riga.includes(`"'=1+1;""x"""`), riga);
  assert.equal((await chiama(s, "GET", "/api/laboratorio/ordini.csv?mese=2027-13", null, LAB)).stato, 422);
});

test("ogni giorno: copia dell'archivio, copie vecchie cancellate, avviso solo se serve", async () => {
  const s = serviziFinti({ dati });
  const o = await pagato(s);
  const mezzogiorno = new Date(); mezzogiorno.setUTCHours(12, 0, 0, 0);
  s.orologio.spostamento = +mezzogiorno - Date.now();
  await ogniOra(s); await ogniOra(s);
  const copie = () => [...s.file.oggetti.keys()].filter((k) => k.startsWith("copie/"));
  assert.equal(copie().length, 1);
  assert.equal(s.posta.a(dati.bottega.email).length, 1, "solo l'avviso dell'ordine nuovo");
  const testo = new TextDecoder().decode(s.file.oggetti.get(copie()[0]));
  // La copia si rimette in un archivio vuoto e torna tutto
  const nuovo = new FintoD1();
  nuovo.sql.exec(archivioDaCopia(JSON.parse(testo)));
  const a = new Archivio(nuovo);
  assert.deepEqual(await a.perNumero(o.numero), await s.archivio.perNumero(o.numero));
  assert.deepEqual(await a.eventi(o.numero), await s.archivio.eventi(o.numero));
  for (let g = 1; g <= COPIE + 3; g++) { s.orologio.spostamento += GIORNO; await ogniOra(s); }
  assert.equal(copie().length, COPIE + 1);
  s.orologio.spostamento = +mezzogiorno - Date.now() + (GIORNI_PDF - 4) * GIORNO;
  await ogniOra(s);
  assert.match(s.posta.a(dati.bottega.email).at(-1).testo, /si cancella entro 5 giorni/);
});

test("troppe richieste: gli ordini nuovi si fermano, chi ha già ordinato vede il suo", async () => {
  const s = serviziFinti({ dati });
  const o = await finoAllaCassa(s);
  s.freno = async () => false;
  assert.equal((await crea(s)).stato, 429);
  assert.equal((await stato(s, o)).stato, "da_pagare");
  assert.equal((await gestisci(await s.pagamenti.evento(o.sessione), s)).status, 200);
});

test("indirizzi e richieste sbagliate", async () => {
  const s = serviziFinti({ dati });
  assert.equal((await chiama(s, "GET", "/api/ordini/1")).stato, 404);
  assert.equal((await chiama(s, "GET", `/api/ordini/${"0".repeat(48)}`)).stato, 404);
  assert.equal((await chiama(s, "GET", "/api/altro")).stato, 404);
  for (const corpo of ["{", "null", "[]", "3", '"x"']) assert.equal((await chiama(s, "POST", "/api/ordini", Buffer.from(corpo))).stato, 400, corpo);
  assert.equal((await chiama(s, "POST", "/api/ordini", {})).stato, 422);
  assert.equal((await chiama(s, "POST", "/api/ordini", Buffer.alloc(30000, 32))).stato, 413);
  assert.deepEqual(await chiama(s, "GET", "/api/salute"), { stato: 200, dati: { bene: true } });
});

test("materiali tolti o nascosti dal pannello: non si ordinano, e il colore esatto passa alla prima copertina rigida che resta", () => {
  const cambia = (f) => { const d = structuredClone(dati); f(d.finiture.find((x) => x.nome === "Opaco"), d); return d; };
  const opaca = { ...CONF, copertina: dati.copertine.find((c) => c.finitura === "Opaco").codice }, esatta = { ...CONF, copertina: null, copertina_esatta: "#1A7F4B" };
  for (const d of [cambia((o) => { o.nascosta = true; }), cambia((o) => { o.prezzo = null; })]) {
    assert.throws(() => configurazione(d, opaca), /non è disponibile/);
    assert.equal(configurazione(d, esatta).copertina.finitura, "Lucido");
    assert.ok(prezzo(d, configurazione(d, esatta)).totale > 0);
  }
  const leggera = cambia((o) => { o.tipo = "leggera"; });
  assert.equal(configurazione(leggera, opaca).tipologia, "leggera");
  assert.equal(configurazione(dati, opaca).tipologia, "rigida");
});
