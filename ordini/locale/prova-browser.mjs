// Percorso d'ordine in un browser vero, su telefono e computer, con servizi finti.
//
//   NODE_PATH=$(npm root -g) node ordini/locale/prova-browser.mjs [cartella per le schermate]
//
// Serve Playwright con Chromium. Con CHROMIUM=/percorso si sceglie il browser.
// Con AXE=/percorso/axe.min.js (pacchetto axe-core) controlla anche l'accessibilità di ogni schermata.

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { avvia } from "./server.mjs";
import { contaFacciate } from "../pdf.mjs";
import { PEZZO } from "../index.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const schermate = process.argv[2];
const axe = process.env.AXE && readFileSync(process.env.AXE, "utf8");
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
  g.on("console", (m) => { if (/Content Security Policy/.test(m.text())) errori.push(m.text()); });
  const foto = (passo) => schermate && g.screenshot({ path: join(schermate, `${nome}-${passo}.png`), fullPage: true });
  const largo = async (dove) => {
    assert.ok(await g.evaluate((L) => document.documentElement.scrollWidth <= L, opzioni.viewport.width), `${nome}: ${dove} più larga dello schermo`); // non innerWidth: su un telefono si allarga con la pagina
    if (!axe) return;
    await g.evaluate(axe);
    const { violations } = await g.evaluate(() => window.axe.run(document, { resultTypes: ["violations"] }));
    assert.deepEqual(violations.map((v) => `${v.id}: ${v.nodes[0].html}`), [], `${nome}: accessibilità, ${dove}`);
  };
  const parte = (n) => `[data-tappa="${n}"] .tappa__errore`; // 3 tesi e copie, 4 consegna

  await g.goto(p.base + "/acquisto-tesi/"); // vecchio indirizzo del sito WordPress
  assert.equal(new URL(g.url()).pathname, "/configura");
  // Prima del PDF si vede il prezzo di partenza; le facciate non si scrivono a mano
  assert.match(await g.locator("#conto-totale").textContent(), /^da 42/);
  assert.equal(await g.locator("#facciate").isVisible(), false);
  await g.click("#ordina");
  assert.match(await g.locator(parte(3)).innerText(), /serve il PDF/);
  // Senza PDF la stampa ha un prezzo fisso e non si promettono date
  await g.locator('label:has(input[value="dopo"])').click();
  assert.match(await g.locator("#conto-totale").textContent(), /^58/); // 29 + 20 + 9
  assert.match(await g.locator("#conto-data").textContent(), /dopo il PDF/);
  assert.equal(await g.locator(parte(3)).isVisible(), false);
  await largo("senza PDF"); await foto("4-senza-pdf");
  await g.locator('[data-copie="1"]').click();
  if (!corriere) await g.locator('label:has(input[value="ritiro"])').click(); // il clic di una persona, a pagina ferma
  assert.equal(await g.locator("#indirizzo-consegna").isVisible(), corriere);
  await g.click("#ordina");
  assert.match(await g.locator(parte(4)).innerText(), /nome e cognome/);
  assert.equal(await g.evaluate(() => document.activeElement.id), "c-nome");
  await foto("5-errore");
  await g.fill("#c-nome", "Cliente di Prova");
  await g.fill("#c-email", "cliente@example.com");
  if (corriere) {
    await g.click("#ordina");
    assert.match(await g.locator(parte(4)).innerText(), /via e numero/);
    await g.fill("#c-via", "Via di Prova 1"); await g.fill("#c-cap", "44121"); await g.fill("#c-citta", "Ferrara"); await g.selectOption("#c-provincia", "FE");
  }
  assert.equal(await g.locator('[data-tappa="4"] [aria-invalid="true"]').count(), 0, "il campo corretto non resta rosso");
  assert.equal(await g.locator(parte(4)).isVisible(), false, "il messaggio sparisce con l'errore");
  await largo("consegna"); await foto("5-consegna");
  // Con il PDF: facciate contate da sole e frontespizio sul libro
  await g.setInputFiles("#pdf", await creaPdf(`${nome}.pdf`, 34));
  await g.waitForFunction(() => document.getElementById("facciate").value === "34");
  assert.equal(await g.locator('input[name="file"][value="pdf"]').isChecked(), true, "scelto un file, si torna alla strada con il PDF");
  assert.equal(await g.locator("#libro-conf .libro__frontespizio").evaluate((e) => !e.hidden && /^url\("data:/.test(e.style.maskImage)), true, "frontespizio sul libro");
  await g.locator('[data-vai="5"]').click();
  await largo("riepilogo"); await foto("6-riepilogo");
  // Fattura incompleta
  await g.check("#vuole-fattura");
  await g.click("#ordina");
  assert.match(await g.locator("#invio-errore").innerText(), /ragione sociale/);
  await g.uncheck("#vuole-fattura");
  const atteso = (await g.locator("#conto-totale").textContent()).replace("\u00a0", " ");
  assert.equal(atteso, corriere ? "81 €" : "72 €"); // 2 × (29 + 7), più 9 di corriere
  // Il server non risponde per un po' mentre si invia il file: tre tentativi, poi un messaggio. Riprovando non nasce un secondo ordine
  let tentativi = 0, spento = true;
  await g.route("**/api/ordini/*/pdf/*/1", (r) => { tentativi++; return spento ? r.abort() : r.continue(); });
  await g.click("#ordina");
  await g.locator("#invio-errore:not([hidden])").waitFor();
  assert.equal(tentativi, 3);
  assert.match(await g.locator("#invio-errore").innerText(), /connessione/);
  assert.equal(await g.evaluate(() => document.activeElement.id), "invio-errore");
  await largo("errore di invio"); await foto("6-errore-invio");
  spento = false;
  // La risposta finale si perde: il file è arrivato, si va avanti lo stesso
  await g.route("**/api/ordini/*/pdf/*/fine", async (r) => { await r.fetch(); await r.abort(); }, { times: 1 });
  await g.click("#ordina");
  await g.locator("#invio-errore:not([hidden])").waitFor();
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
  await g.waitForURL(/\/ordine\?pagato#/);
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
  const ordini = [...(await p.servizi.archivio.inCorso()), ...(await p.servizi.archivio.altri())];
  assert.equal(ordini.length, 2, "un ordine per percorso, anche dopo l'invio interrotto");
  assert.equal(p.servizi.posta.a("cliente@example.com").length, 2);

  // Un PDF pesante passa in più pezzi e arriva identico
  {
    const g = await browser.newPage(telefono);
    await g.goto(p.base + "/configura");
    const via = await creaPdf("pesante.pdf", 31);
    const byte = Buffer.concat([readFileSync(via), Buffer.from("\n%"), Buffer.alloc(PEZZO * 2, 65)]);
    writeFileSync(via, byte);
    await g.setInputFiles("#pdf", via);
    await g.waitForFunction(() => document.getElementById("facciate").value === "31");
    await g.locator('[data-vai="3"]').click();
    await g.fill("#copie", "80"); await g.press("#copie", "Tab"); // oltre il massimo: si corregge a vista, non di nascosto
    assert.equal(await g.inputValue("#copie"), "50");
    await g.fill("#copie", "1"); await g.press("#copie", "Tab");
    await g.locator('[data-vai="4"]').click();
    await g.locator('label:has(input[value="ritiro"])').click();
    await g.fill("#c-nome", "Cliente Pesante"); await g.fill("#c-email", "pesante@example.com");
    await g.locator('[data-vai="5"]').click();
    // Il percorso si finisce anche con la sola tastiera
    await g.focus("#ordina"); await g.keyboard.press("Enter");
    await g.waitForURL("**/finta/cassa/**");
    const o = (await p.servizi.archivio.altri())[0];
    assert.ok(Buffer.from(p.servizi.file.oggetti.get(o.pdf_chiave)).equals(byte), "il file ricomposto è uguale");
    p.servizi.file.oggetti.delete(o.pdf_chiave);
    await p.servizi.archivio.passa(o.numero, "da_pagare", "annullato", new Date().toISOString());
    await g.close();
  }

  // Laboratorio: lavorazione, spedizione, e 31 giorni dopo il PDF non c'è più
  const lab = await browser.newPage(computer);
  lab.on("dialog", (d) => (d.type() === "prompt" ? d.accept("PROVA123") : d.accept()));
  await lab.goto(p.base + "/laboratorio");
  const riga = lab.locator("article", { hasText: "Corriere: Via di Prova" });
  await riga.getByRole("button", { name: "Inizia la lavorazione" }).click();
  await riga.getByRole("button", { name: "Segna spedito" }).click();
  await riga.getByRole("button", { name: "Consegnato" }).waitFor();
  if (schermate) await lab.screenshot({ path: join(schermate, "laboratorio.png"), fullPage: true });
  const cliente = await browser.newPage(telefono);
  await cliente.goto(link);
  await cliente.getByText("Codice per seguire il pacco: PROVA123").waitFor();
  if (schermate) await cliente.screenshot({ path: join(schermate, "telefono-9-spedito.png"), fullPage: true });
  const tesi = () => [...p.servizi.file.oggetti.keys()].filter((k) => k.startsWith("tesi/")).length;
  assert.equal(tesi(), 2);
  await lab.evaluate(() => fetch("/finta/avanza?giorni=31", { method: "POST" }));
  await cliente.reload();
  await cliente.getByText("è stato cancellato dai nostri archivi").waitFor();
  assert.equal(tesi(), 0);
  console.log("Percorso d'ordine: tutto bene su telefono e computer.");
} finally {
  await browser.close();
  p.chiudi();
  rmSync(cartella, { recursive: true, force: true });
}
