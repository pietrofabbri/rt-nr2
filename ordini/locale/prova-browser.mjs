// Percorso d'ordine in un browser vero, su telefono e computer, con servizi finti.
//
//   NODE_PATH=$(npm root -g) node ordini/locale/prova-browser.mjs [cartella per le schermate]
//
// Serve Playwright con Chromium. Con CHROMIUM=/percorso si sceglie il browser.

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { avvia } from "./server.mjs";
import { contaFacciate } from "../pdf.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const schermate = process.argv[2];
if (schermate) mkdirSync(schermate, { recursive: true });
const p = await avvia(Number(process.env.PORTA) || 8791);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const cartella = mkdtempSync(join(tmpdir(), "prova-pdf-"));

async function creaPdf(nome, facciate) {
  const g = await browser.newPage();
  await g.setContent(Array.from({ length: facciate }, (_, i) => `<div style="break-after:${i + 1 < facciate ? "page" : "auto"}"><h1>${i ? "Pagina " + (i + 1) : "Titolo di prova della tesi"}</h1></div>`).join(""));
  const byte = await g.pdf({ format: "A4" });
  await g.close();
  assert.equal(await contaFacciate(byte), facciate, "conto del server sul PDF vero");
  const via = join(cartella, nome);
  writeFileSync(via, byte);
  return via;
}

async function percorso(nome, opzioni, corriere) {
  const contesto = await browser.newContext({ ...opzioni, reducedMotion: "reduce" });
  await contesto.route((u) => u.hostname !== "localhost", (r) => r.abort());
  const g = await contesto.newPage();
  const errori = [];
  g.on("pageerror", (e) => errori.push(e.message));
  const foto = (passo) => schermate && g.screenshot({ path: join(schermate, `${nome}-${passo}.png`), fullPage: true });
  const largo = async (dove) => assert.ok(await g.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${nome}: ${dove} più larga dello schermo`);
  const avanti = () => g.locator(".tappa:not([hidden]) [data-avanti]").click();

  await g.goto(p.base + "/acquisto-tesi/"); // vecchio indirizzo del sito WordPress
  assert.equal(new URL(g.url()).pathname, "/configura");
  // Senza PDF si può vedere il prezzo, ma non ordinare
  await g.fill("#facciate", "120");
  await avanti(); await avanti(); await avanti();
  await g.locator('.tappa:not([hidden]) [data-copie="1"]').click();
  await avanti();
  if (!corriere) await g.locator('label:has(input[value="ritiro"])').click(); // il clic di una persona, a pagina ferma
  assert.equal(await g.locator("#indirizzo-consegna").isVisible(), corriere);
  await avanti();
  assert.match(await g.locator('[data-tappa="5"] .tappa__errore').innerText(), /nome e cognome/);
  assert.equal(await g.evaluate(() => document.activeElement.id), "c-nome");
  await foto("5-errore");
  await g.fill("#c-nome", "Cliente di Prova");
  await g.fill("#c-email", "cliente@example.com");
  if (corriere) {
    await avanti();
    assert.match(await g.locator('[data-tappa="5"] .tappa__errore').innerText(), /via e numero/);
    await g.fill("#c-via", "Via di Prova 1"); await g.fill("#c-cap", "44121"); await g.fill("#c-citta", "Ferrara"); await g.fill("#c-provincia", "fe");
  }
  assert.equal(await g.locator('[data-tappa="5"] [aria-invalid="true"]').count(), 0, "il campo corretto non resta rosso");
  await largo("consegna"); await foto("5-consegna");
  await avanti();
  await g.click("#ordina");
  assert.match(await g.locator('[data-tappa="1"] .tappa__errore').innerText(), /serve il PDF/);
  // Con il PDF: facciate contate da sole; se si ritoccano a mano, non si passa
  await g.setInputFiles("#pdf", await creaPdf(`${nome}.pdf`, 34));
  await g.waitForFunction(() => document.getElementById("facciate").value === "34");
  await g.fill("#facciate", "20");
  await g.locator('[data-vai="6"]').click();
  await g.click("#ordina");
  assert.match(await g.locator('[data-tappa="1"] .tappa__errore').innerText(), /34 facciate, ma qui ce ne sono 20/);
  await g.fill("#facciate", "34");
  await g.locator('[data-vai="6"]').click();
  await largo("riepilogo"); await foto("6-riepilogo");
  // Fattura incompleta
  await g.check("#vuole-fattura");
  await g.click("#ordina");
  assert.match(await g.locator("#invio-errore").innerText(), /ragione sociale/);
  await g.uncheck("#vuole-fattura");
  const atteso = (await g.locator("#conto-totale").textContent()).replace("\u00a0", " ");
  assert.equal(atteso, corriere ? "81 €" : "72 €"); // 2 × (29 + 7), più 9 di corriere
  // La connessione cade mentre si invia il file: si riprova senza un secondo ordine
  await g.route("**/api/ordini/*/pdf", (r) => r.abort(), { times: 1 });
  await g.click("#ordina");
  await g.locator("#invio-errore:not([hidden])").waitFor();
  assert.match(await g.locator("#invio-errore").innerText(), /connessione/);
  await g.click("#ordina");
  await g.waitForURL("**/finta/cassa/**");
  assert.match(await g.locator("article").innerText(), new RegExp(atteso.replace(" €", ",00 €")));
  // Ripensamento, poi pagamento
  await g.click("text=Torna senza pagare");
  await g.locator("#ordine-paga").waitFor();
  await foto("7-non-pagato");
  await g.click("#ordine-paga");
  await g.waitForURL("**/finta/cassa/**");
  await g.click("text=Paga per finta");
  await g.waitForURL("**/ordine#*");
  await g.waitForFunction(() => document.getElementById("ordine-stato").textContent.startsWith("Pagamento ricevuto"));
  await largo("ordine"); await foto("8-pagato");
  const link = g.url();
  assert.deepEqual(errori, [], `${nome}: errori degli script`);
  await contesto.close();
  return link;
}

try {
  const telefono = { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
  const computer = { viewport: { width: 1366, height: 768 } };
  const link = await percorso("telefono", telefono, true);
  await percorso("computer", computer, false);
  const ordini = await p.servizi.archivio.elenco();
  assert.equal(ordini.length, 2, "un ordine per percorso, anche dopo l'invio interrotto");
  assert.equal(p.servizi.posta.inviate.length, 2);

  // Laboratorio: lavorazione, spedizione, e 31 giorni dopo il PDF non c'è più
  const lab = await browser.newPage(computer);
  lab.on("dialog", (d) => (d.type() === "prompt" ? d.accept("PROVA123") : d.accept()));
  await lab.goto(p.base + "/finta/laboratorio");
  const riga = lab.locator("tbody tr", { hasText: "corriere" });
  await riga.getByText("in lavorazione", { exact: true }).click();
  await riga.getByText("spedito", { exact: true }).click();
  await riga.getByText("consegnato", { exact: true }).waitFor();
  if (schermate) await lab.screenshot({ path: join(schermate, "laboratorio.png"), fullPage: true });
  const cliente = await browser.newPage(telefono);
  await cliente.goto(link);
  await cliente.getByText("Codice per seguire il pacco: PROVA123").waitFor();
  if (schermate) await cliente.screenshot({ path: join(schermate, "telefono-9-spedito.png"), fullPage: true });
  assert.equal(p.servizi.file.oggetti.size, 2);
  await lab.click("#avanza");
  await cliente.reload();
  await cliente.getByText("è stato cancellato dai nostri archivi").waitFor();
  assert.equal(p.servizi.file.oggetti.size, 0);
  console.log("Percorso d'ordine: tutto bene su telefono e computer.");
} finally {
  await browser.close();
  p.chiudi();
  rmSync(cartella, { recursive: true, force: true });
}
