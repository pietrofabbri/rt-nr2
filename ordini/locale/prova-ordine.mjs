// L'ordine di prova della guida al lancio (docs/guida-lancio.md, passo 6), fatto da simulatori.
// Programma vero nel motore di Cloudflare, Stripe e Resend finti, Chromium che imita iPhone, Android e computer.
//
//   NODE_PATH=$(npm root -g) node ordini/locale/prova-ordine.mjs [cartella per le schermate]
//
// Servono wrangler (o WRANGLER=/percorso) e Playwright. SOLO=testo fa solo gli scenari con quel testo nel nome.
// LEGGERA=1 usa una tesi da 40 MB al posto di quella vicina al limite.

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PEZZO } from "../index.mjs";
import { contaFacciate } from "../pdf.mjs";
import { motore, radice } from "./motore.mjs";
import { A3, A4, A5, creaPdf, tesiPesante } from "./pdf-di-prova.mjs";

const { chromium, devices } = createRequire(import.meta.url)("playwright");
const MAX_PDF = JSON.parse(readFileSync(join(radice, "src/data/catalogo.json"), "utf8")).ordini.peso_massimo_pdf_mb * 1048576;
const schermate = process.argv[2], GIORNO = 86400000;
if (schermate) mkdirSync(schermate, { recursive: true });
const m = await motore({ freno: 2000 }), { stripe, posta, chiama, sito } = m;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
// Il ritorno con la freccia indietro ritrova la pagina com'era, come su Safari e Chrome veri. Playwright di suo lo spegne.
const conMemoria = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, channel: process.env.CHROMIUM ? undefined : "chromium", ignoreDefaultArgs: ["--disable-back-forward-cache"] });
const { defaultBrowserType: _1, ...iPhone } = devices["iPhone 13"], { defaultBrowserType: _2, ...android } = devices["Pixel 7"], computer = { viewport: { width: 1280, height: 800 } };

const esiti = [];
async function scenario(nome, fai) {
  if (process.env.SOLO && !nome.includes(process.env.SOLO)) return;
  Object.assign(stripe, { conferme: "subito", guasto: false }); posta.guasto = null;
  const da = Date.now();
  let male = null;
  try { await fai(); } catch (e) { male = e; }
  esiti.push([nome, male]);
  console.log(`${male ? "NO" : "ok"}  ${nome} (${((Date.now() - da) / 1000).toFixed(1)} s)`);
  if (male) console.log(String(male.stack).split("\n").filter((r) => !/node:internal/.test(r)).slice(0, 12).join("\n"));
}
const PDF = (nome, byte) => { const via = join(m.t, nome); writeFileSync(via, byte); return via; };
const normale = PDF("tesi.pdf", creaPdf(Array.from({ length: 34 }, (_, i) => ({ testo: i ? `Pagina ${i + 1}` : "Titolo di prova", colore: i % 5 === 1 ? [0.8, 0.1, 0.1] : null }))));

async function apri(opzioni, { motoreBrowser = browser } = {}) {
  const c = await motoreBrowser.newContext({ ...opzioni, reducedMotion: "reduce" });
  await c.route((u) => u.hostname !== "localhost", (r) => r.abort());
  const g = await c.newPage();
  g.errori = [];
  g.on("pageerror", (e) => g.errori.push(e.message));
  g.chiudi = async () => { const e = g.errori; await c.close(); assert.deepEqual(e, [], "errori degli script"); };
  return g;
}
async function indietro(g) { // con la pagina ricordata Playwright non vede finire la navigazione: si guarda l'indirizzo
  const via = g.url();
  await g.evaluate(() => { setTimeout(() => history.back()); });
  for (let i = 0; i < 50 && g.url() === via; i++) await new Promise((ok) => setTimeout(ok, 100));
  await g.waitForTimeout(400);
}
const foto = async (g, nome) => { if (schermate) await g.screenshot({ path: join(schermate, nome + ".png"), fullPage: true }); };
const esito = (g) => g.locator("#esito-controlli").innerText();
async function scegliPdf(g, via, tempo = 60000) {
  await g.setInputFiles("#pdf", via);
  await g.waitForFunction(() => document.querySelector("#esito-controlli li"), null, { timeout: tempo });
}
// Riempie i sei passi e si ferma sul riepilogo, prima di pagare
async function finoAlRiepilogo(g, { pdf = normale, corriere = true, copie = 1, email = "cliente@example.com" } = {}) {
  await g.goto(sito + "/configura");
  await scegliPdf(g, pdf);
  await g.locator('[data-vai="4"]').click();
  for (let i = 1; i < copie; i++) await g.locator('[data-copie="1"]').click();
  await g.locator('[data-vai="5"]').click();
  if (!corriere) await g.locator('label:has(input[value="ritiro"])').click();
  await g.fill("#c-nome", "Cliente di Prova"); await g.fill("#c-email", email);
  if (corriere) { await g.fill("#c-via", "Via di Prova 1"); await g.fill("#c-cap", "44121"); await g.fill("#c-citta", "Ferrara"); await g.selectOption("#c-provincia", "FE"); }
  await g.locator('[data-vai="6"]').click();
  await g.locator("#ordina").waitFor();
}
const allaCassa = (g, tempo = 60000) => g.waitForURL("**/cassa/**", { timeout: tempo });
async function carta(g, numero) { await g.fill('[name="carta"]', numero); await g.getByRole("button", { name: "Paga" }).click(); }
const suOrdine = async (g) => { await g.waitForURL(/\/ordine(\?pagato)?#/); await g.locator("#ordine-dettagli:not([hidden])").waitFor(); return new URL(g.url()).hash.slice(1); };
const ordine = async (gettone) => (await chiama("GET", `/api/ordini/${gettone}`)).dati;
const lettere = (numero) => posta.email.filter((e) => e.chiave.startsWith(`ordine-${numero}-`)).map((e) => e.chiave.split("-").pop()).sort();
const sessioneDi = (numero) => [...stripe.sessioni.values()].filter((s) => s.client_reference_id === String(numero));

// Un ordine senza browser, per i guasti di Stripe
const richiesta = (cambi = {}) => ({ configurazione: { tipologia: "rigida", copertina: "CP-030", scritta: "Oro", decoro: false, note: "", facciate: 34, lati: "fronte", copie: 1, consegna: "ritiro", laurea: null }, cliente: { nome: "Cliente Prova", email: "diretto@example.com", telefono: "" }, totale_centesimi: 3600, ...cambi });
async function ordineDiretto({ finoA = "pagamento", byte = readFileSync(normale) } = {}) {
  const { dati: o, stato, testo } = await chiama("POST", "/api/ordini", richiesta());
  assert.equal(stato, 201, testo);
  const { dati: c } = await chiama("POST", `/api/ordini/${o.gettone}/pdf`, { peso: byte.length });
  for (let n = 1; n <= c.pezzi; n++) assert.equal((await chiama("PUT", `/api/ordini/${o.gettone}/pdf/${c.caricamento}/${n}`, byte.subarray((n - 1) * PEZZO, n * PEZZO))).stato, 200);
  assert.equal((await chiama("POST", `/api/ordini/${o.gettone}/pdf/${c.caricamento}/fine`)).stato, 200);
  if (finoA === "pdf") return o;
  const p = await chiama("POST", `/api/ordini/${o.gettone}/pagamento`);
  assert.equal(p.stato, 200, p.testo);
  return { ...o, sessione: p.dati.url.split("/").at(-1) };
}

const pesante = { via: null, byte: null };
const FACCIATE = 400;
async function preparaPesante() {
  // Foto di rumore: non si comprimono, come le scansioni. Una su due in bianco e nero.
  const g = await browser.newPage();
  const quale = process.env.LEGGERA ? 0.05 : 0.4;
  const jpeg = [];
  for (let k = 0; k < 6; k++) jpeg.push({ w: 1240, h: 1500, byte: Buffer.from(await g.evaluate(([k, q]) => {
    const c = document.createElement("canvas"); c.width = 1240; c.height = 1500;
    const x = c.getContext("2d"), d = x.createImageData(1240, 1500); let s = k + 1;
    for (let i = 0; i < d.data.length; i += 4) { s = (s * 1103515245 + 12345) & 0x7fffffff; const v = 100 + ((s >> 8) & 63) + 60 * Math.sin(i / 9000); d.data[i] = v; d.data[i + 1] = k % 2 ? v : (s >> 14) & 255; d.data[i + 2] = k % 2 ? v : 80; d.data[i + 3] = 255; }
    x.putImageData(d, 0, 0);
    return c.toDataURL("image/jpeg", q).split(",")[1];
  }, [k, quale]), "base64") });
  await g.close();
  pesante.byte = tesiPesante(FACCIATE, process.env.LEGGERA ? 80 * 1048576 : MAX_PDF - 1000, jpeg);
  assert.equal(await contaFacciate(pesante.byte), FACCIATE);
  pesante.via = PDF("pesante.pdf", pesante.byte);
}

try {
  await m.accendi();

  await scenario("iPhone: tesi pesante, 400 facciate miste, corriere, carta rifiutata, 3D Secure annullato, poi pagata", async () => {
    await preparaPesante();
    const g = await apri(iPhone);
    await finoAlRiepilogo(g, { pdf: pesante.via, email: "iphone@example.com" });
    const atteso = (await g.locator("#conto-totale").textContent()).replace(/\s/g, " ");
    assert.equal(await g.inputValue("#facciate"), String(FACCIATE));
    const percentuali = new Set();
    await g.exposeFunction("segna", (x) => percentuali.add(x));
    await g.evaluate(() => new MutationObserver(() => window.segna(document.getElementById("invio-testo").textContent)).observe(document.getElementById("invio-testo"), { childList: true, characterData: true, subtree: true }));
    await g.locator("#barra-avanti").tap(); // il pulsante che resta in basso sul telefono
    await allaCassa(g, 240000);
    assert.ok([...percentuali].filter((x) => /\d+%/.test(x)).length > 5, "la percentuale si muove");
    assert.equal(await g.locator("#importo").textContent(), atteso.replace(" €", ",00 €"));
    await carta(g, "4000 0000 0000 0002");
    assert.match(await g.locator("#avviso").textContent(), /rifiutata/);
    await carta(g, "4000 0025 0000 3155");
    await g.getByRole("button", { name: "Annulla la verifica" }).click();
    assert.match(await g.locator("#avviso").textContent(), /verificare/);
    await carta(g, "4000 0025 0000 3155");
    await g.getByRole("button", { name: "Completa" }).click();
    const gettone = await suOrdine(g), o = await ordine(gettone);
    assert.equal(o.stato, "pagato");
    await g.getByText("Pagamento ricevuto").waitFor();
    await foto(g, "iphone-pagato");
    assert.equal(sessioneDi(o.numero).length, 1, "una sola pagina di pagamento");
    assert.deepEqual(lettere(o.numero), ["laboratorio", "pagato"]);
    assert.ok(!stripe.esiti.some((x) => x !== 200), "agli avvisi di Stripe si risponde sempre bene");
    pesante.numero = o.numero;
    await g.chiudi();
  });

  await scenario("Telefono non recente: il PDF si legge anche senza le novità dei browser degli ultimi anni", async () => {
    // Come un iPhone fermo a iOS 16 o 17.3: mancano queste funzioni, nella pagina e nel lavoratore di pdf.js
    const togli = "delete Promise.withResolvers; delete Promise.try; delete Uint8Array.fromBase64; delete Uint8Array.prototype.toBase64; delete Uint8Array.prototype.toHex; delete Array.fromAsync; delete URL.parse; delete AbortSignal.any;";
    const g = await apri(iPhone);
    await g.addInitScript(togli);
    await g.context().route(/pdf\.worker\.mjs/, async (r) => { const x = await r.fetch(); await r.fulfill({ response: x, body: togli + (await x.text()) }); });
    await g.goto(sito + "/configura");
    assert.equal(await g.evaluate(() => typeof Promise.withResolvers), "undefined");
    await scegliPdf(g, normale);
    assert.match(await esito(g), /34 facciate/);
    await g.getByText("pagine a colori").first().waitFor({ timeout: 30000 });
    await g.chiudi();
  });

  await scenario("Android: rete che cade durante il caricamento, si riparte dal punto giusto", async () => {
    const g = await apri(android);
    const byte = Buffer.concat([readFileSync(normale), Buffer.from("\n%"), Buffer.alloc(PEZZO * 3, 65)]);
    await finoAlRiepilogo(g, { pdf: PDF("tre-pezzi.pdf", byte), email: "android@example.com" });
    const arrivati = [];
    g.on("response", (r) => { const x = r.url().match(/\/pdf\/[0-9a-f]+\/(\d+)$/); if (x && r.ok()) arrivati.push(Number(x[1])); });
    await g.route("**/api/ordini/*/pdf/*/3", async (r) => { await g.context().setOffline(true); await r.abort(); }, { times: 1 });
    await g.locator("#ordina").tap();
    await g.locator("#invio-errore:not([hidden])").waitFor({ timeout: 30000 });
    assert.match(await g.locator("#invio-errore").innerText(), /connessione.*Non hai pagato nulla/i);
    await foto(g, "android-rete-caduta");
    await g.context().setOffline(false);
    await g.locator("#ordina").tap();
    await allaCassa(g);
    assert.deepEqual(arrivati, [1, 2, 3, 4], "nessun pezzo rimandato");
    await carta(g, "4242424242424242");
    const o = await ordine(await suOrdine(g));
    assert.equal(o.stato, "pagato");
    await g.chiudi();
  });

  await scenario("Computer: due copie e ritiro, doppio clic su paga, un solo ordine e una sola pagina di pagamento", async () => {
    const g = await apri(computer), nuovi = [];
    g.on("request", (r) => { if (r.method() === "POST" && r.url().endsWith("/api/ordini")) nuovi.push(r.url()); });
    await finoAlRiepilogo(g, { corriere: false, copie: 2, email: "computer@example.com" });
    assert.match(await g.locator("#riepilogo-ordine").innerText(), /Ritiro in bottega/);
    await g.locator("#ordina").dblclick();
    await allaCassa(g);
    assert.equal(nuovi.length, 1);
    assert.equal(await g.locator("#importo").textContent(), "72,00 €"); // 2 × (29 + 7), ritiro gratis
    await g.getByRole("button", { name: "Paga" }).waitFor();
    await g.fill('[name="carta"]', "4242424242424242");
    await g.getByRole("button", { name: "Paga" }).dblclick();
    const o = await ordine(await suOrdine(g));
    assert.deepEqual([o.stato, o.consegna, o.tesi.copie], ["pagato", "ritiro", 2]);
    assert.equal(sessioneDi(o.numero).length, 1);
    assert.deepEqual(lettere(o.numero), ["laboratorio", "pagato"]);
    await g.chiudi();
  });

  for (const [come, motoreBrowser] of [["pagina ricaricata", browser], ["pagina ricordata dal browser", conMemoria]]) {
    await scenario(`Freccia indietro dalla cassa (${come}): si ritrova l'ordine e si riprende`, async () => {
      const g = await apri(iPhone, { motoreBrowser });
      await finoAlRiepilogo(g, { email: "indietro@example.com" });
      await g.evaluate(() => { window.ancoraQui = true; });
      await g.locator("#ordina").tap();
      await allaCassa(g);
      const primo = g.url();
      await indietro(g);
      assert.match(g.url(), /\/configura/);
      assert.equal(await g.evaluate(() => Boolean(window.ancoraQui)), motoreBrowser === conMemoria, "tipo di ritorno provato");
      if (motoreBrowser === browser) {
        await g.locator("#riprendi:not([hidden])").waitFor({ timeout: 5000 });
        await foto(g, "iphone-riprendi");
        await g.locator("#riprendi a").tap();
        await g.locator("#ordine-paga").tap();
      } else {
        await g.waitForFunction(() => !document.getElementById("ordina").disabled, null, { timeout: 5000 });
        await g.locator("#ordina").tap();
      }
      await allaCassa(g);
      assert.equal(g.url(), primo, "la stessa pagina di pagamento, non una seconda");
      await carta(g, "4242424242424242");
      assert.equal((await ordine(await suOrdine(g))).stato, "pagato");
      await g.goto(sito + "/configura"); // pagato: non si propone più di riprendere
      await g.waitForTimeout(800);
      assert.equal(await g.locator("#riprendi").isVisible(), false);
      await g.chiudi();
    });
  }

  await scenario("Pagina dell'ordine: indietro dalla cassa, il pulsante per pagare funziona ancora", async () => {
    const g = await apri(iPhone, { motoreBrowser: conMemoria }), o = await ordineDiretto();
    await g.goto(`${sito}/ordine#${o.gettone}`);
    await g.locator("#ordine-paga").tap();
    await allaCassa(g);
    await indietro(g);
    await g.locator("#ordine-paga").tap({ timeout: 5000 });
    await allaCassa(g);
    await carta(g, "4242424242424242");
    assert.equal((await ordine(await suOrdine(g))).stato, "pagato");
    await g.chiudi();
  });

  await scenario("Ricarica a metà configurazione: i campi tornano e la pagina è coerente", async () => {
    const g = await apri(computer);
    await finoAlRiepilogo(g, { copie: 3 });
    await g.check("#vuole-fattura"); await g.fill("#f-nome", "Ditta di Prova");
    await g.reload();
    await g.waitForTimeout(500);
    assert.equal(await g.locator("#esito").isVisible(), false);
    // Quello che si vede scritto e quello che si paga devono essere la stessa cosa
    assert.equal(await g.locator("#conto-copie").textContent(), await g.inputValue("#copie"));
    await g.locator('[data-vai="6"]').click();
    if (await g.locator('[data-tappa="6"]').isVisible()) assert.equal(await g.locator("#campi-fattura").isVisible(), await g.isChecked("#vuole-fattura"), "campi della fattura e spunta d'accordo");
    await g.chiudi();
  });

  await scenario("Ricarica durante il caricamento: il browser chiede conferma, e poi si può rifare", async () => {
    const g = await apri(computer);
    await finoAlRiepilogo(g, { email: "ricarica@example.com" });
    let libera; const fermo = new Promise((ok) => { libera = ok; });
    await g.route("**/api/ordini/*/pdf/*/1", async (r) => { await fermo; await r.abort().catch(() => {}); }, { times: 1 });
    await Promise.all([g.waitForRequest(/\/pdf\/[0-9a-f]+\/1$/), g.click("#ordina")]);
    let chiesto = 0;
    g.on("dialog", (d) => { chiesto++; d.accept().catch(() => {}); });
    await g.reload(); libera();
    assert.equal(chiesto, 1);
    await finoAlRiepilogo(g, { email: "ricarica@example.com" });
    await g.click("#ordina");
    await allaCassa(g);
    await g.chiudi();
  });

  await scenario("Prezzo manomesso dal browser: l'ordine si ferma e non nasce niente", async () => {
    const prima = stripe.sessioni.size;
    for (const cambia of [(c) => { c.totale_centesimi = 100; }, (c) => { c.configurazione.copie = 10; }, (c) => { c.configurazione.facciate = 20.5; }, (c) => { c.configurazione.consegna = "ritiro"; }]) {
      const g = await apri(computer);
      await g.route("**/api/ordini", async (r) => { if (r.request().method() !== "POST") return r.continue(); const c = r.request().postDataJSON(); cambia(c); await r.continue({ postData: JSON.stringify(c) }); });
      await finoAlRiepilogo(g);
      await g.click("#ordina");
      await g.locator("#invio-errore:not([hidden])").waitFor();
      await g.chiudi();
    }
    const g = await apri(computer); // prezzo cambiato nella pagina
    await finoAlRiepilogo(g);
    await g.evaluate(() => { document.querySelector('[name="consegna"]:checked').dataset.prezzo = "0"; document.getElementById("configuratore").dispatchEvent(new Event("change")); });
    await g.click("#ordina");
    await g.locator("#invio-errore:not([hidden])").waitFor();
    assert.match(await g.locator("#invio-errore").innerText(), /prezzo è cambiato/i);
    assert.equal(stripe.sessioni.size, prima);
    await g.chiudi();
  });

  await scenario("Due schede, memoria del browser spenta, rete lentissima, doppio tocco di chi ha fretta", async () => {
    // Memoria spenta (navigazione privata di alcuni browser): l'ordine funziona lo stesso
    const g = await apri(iPhone);
    await g.addInitScript(() => Object.defineProperty(window, "sessionStorage", { get() { throw new DOMException("spenta", "SecurityError"); } }));
    await finoAlRiepilogo(g, { email: "schede@example.com" });
    const cdp = await g.context().newCDPSession(g);
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 400, downloadThroughput: 60000, uploadThroughput: 30000 });
    await g.evaluate(() => { const b = document.getElementById("barra-avanti"); b.click(); b.click(); document.getElementById("ordina").click(); document.getElementById("configuratore").requestSubmit(); });
    await allaCassa(g);
    // La stessa cassa aperta in due schede: si paga una volta sola
    const h = await g.context().newPage(), cassa = g.url();
    await h.goto(cassa); await h.fill('[name="carta"]', "4242424242424242"); await g.fill('[name="carta"]', "4242424242424242");
    await h.getByRole("button", { name: "Paga" }).click();
    const gettone = await suOrdine(h);
    await g.getByRole("button", { name: "Paga" }).click();
    await g.getByText("Pagamento già fatto").waitFor();
    const o = await ordine(gettone);
    assert.equal(o.stato, "pagato"); assert.equal(sessioneDi(o.numero).length, 1); assert.deepEqual(lettere(o.numero), ["laboratorio", "pagato"]);
    await g.chiudi();
  });

  await scenario("Cambio di file e di scelte dopo essere tornati dalla cassa: vale l'ultimo ordine", async () => {
    const g = await apri(computer, { motoreBrowser: conMemoria });
    await finoAlRiepilogo(g, { corriere: false, email: "ripensa@example.com" });
    await g.click("#ordina"); await allaCassa(g); await indietro(g);
    await g.locator('[data-vai="4"]').click(); await g.locator('[data-copie="1"]').click();
    await g.locator('[data-vai="1"]').click();
    await scegliPdf(g, PDF("nome-" + "molto_lungo_senza_spazi_".repeat(8) + ".pdf", creaPdf(Array.from({ length: 90 }, () => ({})))));
    await g.waitForFunction(() => document.getElementById("facciate").value === "90");
    await g.setViewportSize({ width: 320, height: 700 });
    assert.ok(await g.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "nome lungo del file, passo 1");
    await g.locator('[data-vai="6"]').click();
    assert.ok(await g.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "nome lungo del file, riepilogo");
    await foto(g, "nome-lungo");
    await g.click("#ordina"); await allaCassa(g);
    assert.equal(await g.locator("#importo").textContent(), "76,00 €"); // 2 × (29 + 9)
    await carta(g, "4242424242424242");
    const o = await ordine(await suOrdine(g));
    assert.deepEqual([o.stato, o.tesi.facciate, o.tesi.copie], ["pagato", 90, 2]);
    await g.chiudi();
  });

  await scenario("PDF difettosi: ogni caso ha il suo messaggio e non si arriva alla cassa", async () => {
    const buono = creaPdf(Array.from({ length: 40 }, () => ({})));
    const grande = Buffer.alloc(MAX_PDF + 1024 * 1024, 65); buono.copy(grande);
    const casi = [
      ["vuoto.pdf", Buffer.alloc(0), /vuoto/i],
      ["word.pdf", Buffer.from("PK\u0003\u0004 documento di Word rinominato"), /non è un PDF/],
      ["protetto.pdf", creaPdf([{}, {}], { password: "segreta" }), /password/],
      ["troncato.pdf", Buffer.from("%PDF-1.4\n%troncato subito"), /danneggiato/],
      ["troppo-pesante.pdf", grande, /200 MB/],
    ];
    const g = await apri(iPhone);
    await g.goto(sito + "/configura");
    for (const [nome, byte, messaggio] of casi) {
      await scegliPdf(g, PDF(nome, byte));
      assert.match(await esito(g), messaggio, nome);
      assert.equal(await g.locator("#sfoglia-box").isVisible(), false, `${nome}: niente miniature del file di prima`);
      await foto(g, "pdf-" + nome.replace(".pdf", ""));
      await g.fill("#facciate", "40");
      await g.locator('[data-vai="5"]').click();
      await g.locator('label:has(input[value="ritiro"])').click();
      await g.fill("#c-nome", "Prova"); await g.fill("#c-email", "prova@example.com");
      await g.locator('[data-vai="6"]').click();
      await g.click("#ordina");
      assert.ok(await g.locator('[data-tappa="1"]').isVisible(), `${nome}: si torna al passo del PDF`);
      assert.match(await g.locator('[data-tappa="1"] .tappa__errore').innerText(), /PDF/);
    }
    // Rovinato a metà: si legge lo stesso, oppure lo si dice. Mai fermo su «controllo in corso»
    await scegliPdf(g, PDF("a-meta.pdf", buono.subarray(0, buono.length * 0.6)));
    // Protetto solo da modifiche: si apre e si può stampare
    await scegliPdf(g, PDF("bloccato.pdf", creaPdf(Array.from({ length: 12 }, () => ({})), { password: "" })));
    assert.match(await esito(g), /12 facciate/);
    // Formato misto e pagine girate
    await scegliPdf(g, PDF("misto.pdf", creaPdf([{ formato: A4 }, { formato: A3 }, { formato: A5 }, { formato: [842, 595] }, { formato: A4, ruota: 90 }, { testo: "" }])));
    const misto = await esito(g);
    assert.match(misto, /6 facciate/); assert.match(misto, /pagine 2, 3 non sono in formato A4/); assert.match(misto, /orizzontali: 4, 5/); assert.match(misto, /Una pagina bianca: 6/);
    await foto(g, "pdf-misto");
    await g.chiudi();
  });

  await scenario("Il server rifiuta da solo file finti, pezzi sbagliati e invii di altri", async () => {
    const { dati: o } = await chiama("POST", "/api/ordini", richiesta()), via = `/api/ordini/${o.gettone}/pdf`;
    assert.equal((await chiama("POST", via, { peso: 0 })).stato, 415);
    assert.equal((await chiama("POST", via, { peso: MAX_PDF + 1 })).stato, 413);
    const { dati: c } = await chiama("POST", via, { peso: 1000 });
    assert.equal((await chiama("PUT", `${via}/${c.caricamento}/1`, Buffer.alloc(1000, 65))).stato, 415);
    assert.equal((await chiama("PUT", `${via}/${c.caricamento}/1`, Buffer.alloc(999, 65))).stato, 422);
    assert.equal((await chiama("PUT", `${via}/${c.caricamento}/2`, Buffer.alloc(1000, 65))).stato, 422);
    assert.equal((await chiama("POST", `${via}/${c.caricamento}/fine`)).stato, 409);
    assert.equal((await chiama("POST", `/api/ordini/${o.gettone}/pagamento`)).stato, 409);
    const { dati: altro } = await chiama("POST", "/api/ordini", richiesta());
    assert.equal((await chiama("PUT", `/api/ordini/${altro.gettone}/pdf/${c.caricamento}/1`, Buffer.alloc(1000, 65))).stato, 404);
  });

  await scenario("Conferma di Stripe in ritardo: la pagina non invita a pagare di nuovo, poi si aggiorna da sola", async () => {
    stripe.conferme = "tardi";
    const g = await apri(android);
    await finoAlRiepilogo(g, { corriere: false, email: "ritardo@example.com" });
    await g.locator("#ordina").tap(); await allaCassa(g);
    await carta(g, "4242424242424242");
    const gettone = await suOrdine(g);
    assert.equal((await ordine(gettone)).stato, "da_pagare");
    assert.equal(await g.locator("#ordine-paga").isVisible(), false, "chi ha appena pagato non deve vedere «Vai al pagamento»");
    await foto(g, "android-attesa-conferma");
    await g.context().setOffline(true); await g.waitForTimeout(4000); await g.context().setOffline(false); // la rete va e viene mentre si aspetta
    await stripe.consegna();
    await g.getByText("Pagamento ricevuto").waitFor({ timeout: 20000 });
    await g.chiudi();
  });

  await scenario("Conferme di Stripe doppie, fuori ordine, vecchie, false", async () => {
    const o = await ordineDiretto(), s = stripe.sessioni.get(o.sessione);
    Object.assign(s, { status: "complete", payment_status: "paid", payment_intent: "pi_doppia" });
    assert.equal(await stripe.conferma(o.sessione, {}, { segreto: "whsec_falso" }), 400, "firma falsa");
    assert.equal(await stripe.conferma(o.sessione, {}, { secondi: Math.floor(Date.now() / 1000) - 600 }), 400, "firma vecchia di dieci minuti");
    assert.equal((await ordine(o.gettone)).stato, "da_pagare");
    assert.deepEqual(await Promise.all([1, 2, 3, 4].map(() => stripe.conferma(o.sessione, {}, { id: "evt_uguale" }))), [200, 200, 200, 200]);
    assert.equal(await stripe.evento("checkout.session.expired", { ...s, status: "expired", payment_status: "unpaid" }), 200); // arriva dopo, e non conta
    assert.equal(await stripe.evento("checkout.session.async_payment_failed", s), 200);
    assert.equal((await ordine(o.gettone)).stato, "pagato");
    assert.deepEqual(lettere(o.numero), ["laboratorio", "pagato"]);
    // Prima scade e poi risulta pagata: il pagamento vale lo stesso
    const p = await ordineDiretto(), z = stripe.sessioni.get(p.sessione);
    assert.equal(await stripe.evento("checkout.session.expired", { ...z, status: "expired" }), 200);
    Object.assign(z, { status: "complete", payment_status: "paid", payment_intent: "pi_dopo" });
    assert.equal(await stripe.conferma(p.sessione), 200);
    assert.equal((await ordine(p.gettone)).stato, "pagato");
    // Importo diverso: si ferma, non si paga due volte
    const q = await ordineDiretto();
    Object.assign(stripe.sessioni.get(q.sessione), { status: "complete", payment_status: "paid", payment_intent: "pi_meno" });
    assert.equal(await stripe.conferma(q.sessione, { amount_total: 1 }), 200);
    assert.deepEqual([(await ordine(q.gettone)).stato, (await ordine(q.gettone)).pagamento_fermo], ["da_pagare", "controllo"]);
    assert.equal((await chiama("POST", `/api/ordini/${q.gettone}/pagamento`)).stato, 409);
  });

  await scenario("Conferma di Stripe persa: la recupera il giro di ogni ora", async () => {
    stripe.conferme = "mai";
    const o = await ordineDiretto();
    await stripe.paga(o.sessione);
    assert.equal((await ordine(o.gettone)).stato, "da_pagare");
    for (let i = 0; i < 12 && (await ordine(o.gettone)).stato === "da_pagare"; i++) assert.equal(await m.giroOrario(), 200);
    assert.equal((await ordine(o.gettone)).stato, "pagato");
  });

  await scenario("Stripe fermo: messaggio chiaro, il PDF non si rimanda", async () => {
    const g = await apri(iPhone);
    await finoAlRiepilogo(g, { corriere: false, email: "fermo@example.com" });
    let invii = 0; g.on("request", (r) => { if (r.method() === "PUT") invii++; });
    stripe.guasto = true;
    await g.locator("#ordina").tap();
    await g.locator("#invio-errore:not([hidden])").waitFor();
    assert.match(await g.locator("#invio-errore").innerText(), /Non hai pagato nulla/);
    stripe.guasto = false;
    await g.locator("#ordina").tap(); await allaCassa(g);
    assert.equal(invii, 1);
    await g.chiudi();
  });

  await scenario("Email che non partono: l'ordine resta pagato e le email arrivano dopo, una volta sola", async () => {
    for (const guasto of [500, 429, 422]) {
      posta.guasto = guasto;
      const o = await ordineDiretto();
      await stripe.paga(o.sessione);
      assert.equal((await ordine(o.gettone)).stato, "pagato");
      assert.deepEqual(lettere(o.numero), []);
      posta.guasto = null;
      for (let i = 0; i < 4 && lettere(o.numero).length < 2; i++) await m.giroOrario();
      assert.deepEqual(lettere(o.numero), ["laboratorio", "pagato"]);
      await m.giroOrario();
      assert.equal(posta.email.filter((e) => e.chiave.startsWith(`ordine-${o.numero}-`)).length, 2);
    }
  });

  await scenario("Pagina dell'ordine con indirizzo indovinato", async () => {
    const o = await ordineDiretto(), vicino = (parseInt(o.gettone[0], 16) ^ 1).toString(16) + o.gettone.slice(1);
    const finte = ["1", String(o.numero), "0".repeat(48), "f".repeat(48), vicino, o.gettone.toUpperCase(), o.gettone.slice(0, 47), o.gettone + "0", "%27%20OR%201%3D1", "../laboratorio/ordini"];
    const risposte = new Set();
    for (const f of finte) if (f !== o.gettone) { const r = await chiama("GET", `/api/ordini/${f}`); assert.ok([403, 404].includes(r.stato), f); assert.ok(!/example\.com|Cliente/.test(r.testo)); if (r.stato === 404) risposte.add(r.dati.errore); }
    const vera = JSON.stringify(await ordine(o.gettone));
    assert.ok(!/example\.com|Cliente|Via di/.test(vera), "anche con il link giusto, niente dati personali");
    const g = await apri(iPhone);
    for (const f of [vicino, "123", ""]) {
      await g.goto("about:blank"); await g.goto(`${sito}/ordine#${f}`);
      await g.waitForFunction(() => !/Cerchiamo/.test(document.getElementById("ordine-stato").textContent));
      assert.match(await g.locator("#ordine-stato").innerText(), /Non troviamo|apri il link/);
      assert.equal(await g.locator("#ordine-dettagli").isVisible(), false);
    }
    await foto(g, "ordine-indovinato");
    await g.chiudi();
  });

  // Da qui si spegne e si riaccende il programma, per guardare dentro l'archivio
  let vecchio, giovane, nonPagato, sospeso;
  await scenario("Trenta giorni dopo: il PDF sparisce davvero, non un'ora prima; copia notturna fatta", async () => {
    vecchio = await ordineDiretto(); await stripe.paga(vecchio.sessione);
    giovane = await ordineDiretto(); await stripe.paga(giovane.sessione);
    nonPagato = await ordineDiretto();
    await m.ferma();
    const chiave = (o) => m.sql(`SELECT pdf_chiave FROM ordini WHERE numero = ${o.numero}`)[0].pdf_chiave, chiavi = [vecchio, giovane, nonPagato].map(chiave);
    if (pesante.numero) assert.ok((await m.scarica(chiave(pesante), join(m.t, "riletto.pdf"))).equals(pesante.byte), "la tesi pesante è arrivata identica");
    // L'orologio: invece di spostare quello del computer, si invecchiano gli ordini
    const fa = (ms) => new Date(Date.now() - ms).toISOString();
    m.sql(`UPDATE ordini SET pdf_caricato = '${fa(30 * GIORNO + 60000)}' WHERE numero IN (${vecchio.numero}, ${nonPagato.numero}); UPDATE ordini SET pdf_caricato = '${fa(30 * GIORNO - 3600000)}' WHERE numero = ${giovane.numero}`);
    m.sql("DELETE FROM manutenzione");
    await m.accendi();
    assert.equal(await m.giroOrario(), 200);
    assert.deepEqual([(await ordine(vecchio.gettone)).pdf, (await ordine(vecchio.gettone)).stato], ["cancellato", "pagato"]);
    assert.equal((await ordine(giovane.gettone)).pdf, "ricevuto");
    assert.deepEqual([(await ordine(nonPagato.gettone)).pdf, (await ordine(nonPagato.gettone)).stato], ["cancellato", "annullato"]);
    assert.equal(stripe.sessioni.get(nonPagato.sessione).status, "expired", "la pagina di pagamento è chiusa");
    const g = await apri(iPhone);
    await g.goto(`${sito}/ordine#${nonPagato.gettone}`);
    await g.getByText("il PDF è stato cancellato").first().waitFor();
    assert.equal(await g.locator("#ordine-paga").isVisible(), false);
    await foto(g, "ordine-dopo-30-giorni");
    await g.chiudi();
    await m.ferma();
    await assert.rejects(m.scarica(chiavi[0], join(m.t, "x.pdf")), "il file non c'è più in R2");
    await assert.rejects(m.scarica(chiavi[2], join(m.t, "x.pdf")));
    assert.ok((await m.scarica(chiavi[1], join(m.t, "x.pdf"))).length > 0);
    if (new Date().getUTCHours() >= 3) {
      const copia = JSON.parse(await m.scarica(`copie/${new Date().toISOString().slice(0, 10)}.json`, join(m.t, "copia.json")));
      assert.ok(copia.ordini.some((o) => o.numero === giovane.numero && o.stato === "pagato"));
    }
    await m.accendi();
  });

  await scenario("Ordini sospesi con l'interruttore: niente ordini nuovi, chi ha già pagato va avanti", async () => {
    sospeso = await ordineDiretto();
    await m.ferma(); await m.accendi({ altri: { ORDINI_CHIUSI: "si" } });
    const g = await apri(iPhone);
    await g.goto(sito + "/configura");
    await g.locator("#chiusi:not([hidden])").waitFor({ timeout: 5000 }); // lo si sa subito, non dopo aver compilato tutto
    assert.match(await g.locator("#chiusi").innerText(), /0532 208932/);
    await foto(g, "iphone-ordini-sospesi");
    await finoAlRiepilogo(g, { corriere: false });
    await g.locator("#ordina").tap();
    await g.locator("#invio-errore:not([hidden])").waitFor();
    assert.match(await g.locator("#invio-errore").innerText(), /non prendiamo ordini/);
    assert.equal((await chiama("GET", "/api/salute")).stato, 200, "il sito resta sano per il controllo di ogni ora");
    assert.equal((await chiama("POST", `/api/ordini/${sospeso.gettone}/pagamento`)).stato, 503);
    assert.equal(await stripe.paga(sospeso.sessione), true);
    assert.equal((await ordine(sospeso.gettone)).stato, "pagato");
    assert.deepEqual(lettere(sospeso.numero), ["laboratorio", "pagato"]);
    await g.chiudi();
    await m.ferma(); await m.accendi();
    assert.equal((await chiama("POST", "/api/ordini", richiesta())).stato, 201, "riaperto");
  });
} finally {
  await browser.close(); await conMemoria.close();
  await m.chiudi();
}
const falliti = esiti.filter(([, e]) => e);
console.log(`\n${esiti.length - falliti.length} scenari a posto su ${esiti.length}.`);
if (falliti.length) { if (process.env.REGISTRO) console.log(m.registro.slice(-4000)); process.exitCode = 1; }
