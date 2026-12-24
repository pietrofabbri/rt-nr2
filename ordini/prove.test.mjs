// node --test ordini/prove.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { cliente, configurazione, partitaIva, prezzo } from "./regole.mjs";
import { STATI, percorso, prossimi } from "./stati.mjs";
import { contaFacciate } from "./pdf.mjs";
import { firma, firmaValida } from "./stripe-firma.mjs";
import { gestisci, pulizia } from "./index.mjs";
import { serviziFinti } from "./locale/finti.mjs";

const dati = JSON.parse(readFileSync(new URL("../src/data/catalogo.json", import.meta.url), "utf8"));
const CONF = { tipologia: "rigida", copertina: "CP-030", scritta: "Oro", decoro: true, note: "", facciate: 120, lati: "fronte", copie: 2, consegna: "corriere", laurea: "2027-03-10" };
const CLIENTE = { nome: "Cliente Prova", email: "cliente@example.com", telefono: "", indirizzo: { via: "Via di Prova 1", cap: "44121", citta: "Ferrara", provincia: "fe" } };
const TOTALE = 9100; // 2 × (29 + 9 + 3) + 9, il caso della lista pre-lancio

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
const LAB = { "X-Laboratorio": "prova" };
const crea = (s, conf = {}, chi = {}, totale = TOTALE) => chiama(s, "POST", "/api/ordini", { configurazione: { ...CONF, ...conf }, cliente: { ...CLIENTE, ...chi }, totale_centesimi: totale });
async function finoAllaCassa(s, conf, totale) {
  const { dati: o } = await crea(s, conf, {}, totale);
  assert.equal((await chiama(s, "PUT", `/api/ordini/${o.gettone}/pdf`, pdf(120))).stato, 200);
  const p = await chiama(s, "POST", `/api/ordini/${o.gettone}/pagamento`);
  return { ...o, sessione: p.dati.url.split("/").at(-1) };
}
const stato = async (s, o) => (await chiama(s, "GET", `/api/ordini/${o.gettone}`)).dati;
const eventi = async (s, o, tipo) => (await s.archivio.eventi(o.numero)).filter((e) => e.tipo === tipo).map((e) => e.nota);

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
    { consegna: "drone" }, { lati: "" }, { tipologia: "floreale" }, { laurea: "2027-02-30" }, { laurea: "domani" }, { copertina_esatta: "red" }]) {
    assert.throws(() => configurazione(dati, { ...CONF, ...cambio }), { stato: 422 }, JSON.stringify(cambio));
  }
});

test("cliente: indirizzo solo con il corriere, telefono facoltativo, fattura completa", () => {
  assert.equal(cliente(dati, CLIENTE, "corriere").indirizzo.provincia, "FE");
  assert.equal(cliente(dati, { ...CLIENTE, indirizzo: undefined }, "ritiro").indirizzo, undefined);
  for (const cambio of [{ nome: "" }, { email: "a@b" }, { email: "a b@c.it" }, { telefono: "chiamami" }, { indirizzo: { ...CLIENTE.indirizzo, cap: "4412" } }, { indirizzo: undefined }]) {
    assert.throws(() => cliente(dati, { ...CLIENTE, ...cambio }, "corriere"), { stato: 422 }, JSON.stringify(cambio));
  }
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

test("ordine intero con corriere, dall'invio alla consegna", async () => {
  const s = serviziFinti({ dati });
  const o = await finoAllaCassa(s);
  assert.equal((await stato(s, o)).stato, "da_pagare");
  assert.equal(s.posta.inviate.length, 0);
  assert.equal((await gestisci(await s.pagamenti.evento(o.sessione), s)).status, 200);
  const visto = await stato(s, o);
  assert.equal(visto.stato, "pagato");
  assert.ok(!/Cliente Prova|example\.com|Via di Prova/.test(JSON.stringify(visto)), "lo stato pubblico contiene dati personali");
  assert.match(s.posta.inviate[0].oggetto, /pagamento ricevuto/);
  assert.ok(s.posta.inviate[0].testo.includes(`/ordine#${o.gettone}`) && s.posta.inviate[0].testo.includes("91,00 €"));

  const passa = (corpo) => chiama(s, "POST", `/api/laboratorio/ordini/${o.numero}/stato`, corpo, LAB);
  assert.equal((await passa({ stato: "spedito", tracking: "PROVA123" })).stato, 409); // non si salta la lavorazione
  assert.equal((await passa({ stato: "in_lavorazione" })).stato, 200);
  assert.equal((await passa({ stato: "spedito" })).stato, 422); // senza codice
  assert.equal((await passa({ stato: "spedito", tracking: "PROVA123" })).stato, 200);
  assert.equal((await stato(s, o)).tracking, "PROVA123");
  assert.ok(s.posta.inviate[1].testo.includes("PROVA123"));
  assert.equal((await passa({ stato: "consegnato" })).stato, 200);
  assert.equal(s.posta.inviate.length, 2);
});

test("il prezzo del browser non conta, e facciate false non passano", async () => {
  const s = serviziFinti({ dati });
  assert.equal((await crea(s, {}, {}, 100)).stato, 409);
  const { dati: o } = await crea(s, { facciate: 30 }, {}, 2 * (2900 + 400 + 300) + 900);
  const r = await chiama(s, "PUT", `/api/ordini/${o.gettone}/pdf`, pdf(120));
  assert.equal(r.stato, 422);
  assert.match(r.dati.errore, /120 facciate/);
  assert.equal(s.file.oggetti.size, 0);
  assert.equal((await chiama(s, "PUT", `/api/ordini/${o.gettone}/pdf`, Buffer.from("non sono un pdf"))).stato, 415);
  assert.equal((await chiama(s, "POST", `/api/ordini/${o.gettone}/pagamento`)).stato, 409);
});

test("PDF che il server non sa contare: l'ordine passa, ma il laboratorio lo vede", async () => {
  const s = serviziFinti({ dati });
  const { dati: o } = await crea(s);
  const r = await chiama(s, "PUT", `/api/ordini/${o.gettone}/pdf`, Buffer.from("%PDF-1.7 strano"));
  assert.deepEqual(r, { stato: 200, dati: { facciate: null } });
  assert.match((await eventi(s, o, "attenzione"))[0], /a mano/);
});

test("pagamento: eventi doppi, firme false, importi diversi, pagamenti in ritardo", async () => {
  const s = serviziFinti({ dati });
  const o = await finoAllaCassa(s);
  const falso = await s.pagamenti.evento(o.sessione);
  assert.equal((await gestisci(new Request(falso.url, { method: "POST", body: await falso.text(), headers: { "Stripe-Signature": "t=1,v1=00" } }), s)).status, 400);
  await gestisci(await s.pagamenti.evento(o.sessione, undefined, { payment_status: "unpaid" }), s);
  await gestisci(await s.pagamenti.evento(o.sessione, undefined, { amount_total: 100 }), s);
  assert.equal((await stato(s, o)).stato, "da_pagare");
  assert.match((await eventi(s, o, "attenzione"))[0], /importo diverso/);
  await Promise.all([1, 2, 3].map(async () => gestisci(await s.pagamenti.evento(o.sessione), s)));
  assert.equal((await stato(s, o)).stato, "pagato");
  assert.equal(s.posta.inviate.length, 1);
  assert.equal((await eventi(s, o, "attenzione")).length, 1);

  const p = await finoAllaCassa(s);
  await chiama(s, "POST", `/api/laboratorio/ordini/${p.numero}/stato`, { stato: "annullato" }, LAB);
  await gestisci(await s.pagamenti.evento(p.sessione), s);
  assert.equal((await stato(s, p)).stato, "annullato");
  assert.match((await eventi(s, p, "attenzione"))[0], /rimborso/);
});

test("una sola pagina di pagamento per volta; scaduta, se ne apre un'altra", async () => {
  const s = serviziFinti({ dati });
  const { dati: o } = await crea(s);
  await chiama(s, "PUT", `/api/ordini/${o.gettone}/pdf`, pdf(120));
  const paga = () => chiama(s, "POST", `/api/ordini/${o.gettone}/pagamento`);
  const url = (await Promise.all([paga(), paga(), paga()])).map((r) => r.dati.url);
  assert.equal(new Set(url).size, 1);
  await gestisci(await s.pagamenti.evento(url[0].split("/").at(-1), "checkout.session.expired"), s);
  assert.notEqual((await paga()).dati.url, url[0]);
});

test("posta ferma: l'ordine resta pagato e l'avviso resta scritto", async () => {
  const s = serviziFinti({ dati });
  const o = await finoAllaCassa(s);
  s.posta.guasta = true;
  assert.equal((await gestisci(await s.pagamenti.evento(o.sessione), s)).status, 200);
  assert.equal((await stato(s, o)).stato, "pagato");
  assert.match((await eventi(s, o, "attenzione"))[0], /non partita/);
});

test("dopo 30 giorni il PDF si cancella, non un giorno prima", async () => {
  const s = serviziFinti({ dati });
  const o = await finoAllaCassa(s);
  await gestisci(await s.pagamenti.evento(o.sessione), s);
  const giorno = 86400000;
  s.orologio.spostamento = 24 * giorno;
  assert.deepEqual(await pulizia(s), { cancellati: [], in_scadenza: [] });
  s.orologio.spostamento = 29 * giorno;
  assert.deepEqual(await pulizia(s), { cancellati: [], in_scadenza: [o.numero] });
  assert.equal((await chiama(s, "GET", `/api/laboratorio/ordini/${o.numero}/pdf`, null, LAB)).stato, 200);
  s.orologio.spostamento = 30 * giorno;
  assert.deepEqual(await pulizia(s), { cancellati: [o.numero], in_scadenza: [] });
  assert.equal(s.file.oggetti.size, 0);
  assert.equal((await stato(s, o)).pdf, "cancellato");
  assert.equal((await chiama(s, "GET", `/api/laboratorio/ordini/${o.numero}/pdf`, null, LAB)).stato, 404);
  assert.deepEqual(await pulizia(s), { cancellati: [], in_scadenza: [] }); // la seconda volta non fa nulla
});

test("ordine mai pagato: anche il suo PDF si cancella, e poi non si paga più", async () => {
  const s = serviziFinti({ dati });
  const o = await finoAllaCassa(s);
  s.orologio.spostamento = 31 * 86400000;
  assert.deepEqual((await pulizia(s)).cancellati, [o.numero]);
  assert.equal((await chiama(s, "POST", `/api/ordini/${o.gettone}/pagamento`)).stato, 410);
});

test("laboratorio: chiuso a chi non è autorizzato, in ordine di laurea, senza gettoni", async () => {
  const s = serviziFinti({ dati });
  await crea(s, { laurea: null });
  await crea(s, { laurea: "2027-04-01" });
  await crea(s, { laurea: "2027-02-01" });
  assert.equal((await chiama(s, "GET", "/api/laboratorio/ordini")).stato, 403);
  assert.equal((await chiama(s, "POST", "/api/laboratorio/ordini/1/stato", { stato: "annullato" })).stato, 403);
  const { ordini } = (await chiama(s, "GET", "/api/laboratorio/ordini", null, LAB)).dati;
  assert.deepEqual(ordini.map((o) => o.numero), [3, 2, 1]);
  assert.ok(ordini.every((o) => !("gettone" in o)));
});

test("indirizzi e richieste sbagliate", async () => {
  const s = serviziFinti({ dati });
  assert.equal((await chiama(s, "GET", "/api/ordini/1")).stato, 404);
  assert.equal((await chiama(s, "GET", `/api/ordini/${"0".repeat(48)}`)).stato, 404);
  assert.equal((await chiama(s, "GET", "/api/altro")).stato, 404);
  assert.equal((await chiama(s, "POST", "/api/ordini", Buffer.from("{"))).stato, 400);
  assert.equal((await chiama(s, "POST", "/api/ordini", {})).stato, 422);
  assert.equal((await chiama(s, "POST", "/api/ordini", Buffer.alloc(30000, 32))).stato, 413);
});
