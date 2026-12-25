// Tutte le pagine del sito a 320, 390 e 1280 punti: larghezza, testo ingrandito, errori, link, tastiera.
//
//   NODE_PATH=$(npm root -g) node ordini/locale/prova-pagine.mjs [cartella per le schermate]
//
// Serve Playwright. Con AXE=/percorso/axe.min.js controlla anche l'accessibilità.

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { avvia } from "./server.mjs";
import { creaPdf } from "./pdf-di-prova.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const schermate = process.argv[2];
if (schermate) mkdirSync(schermate, { recursive: true });
const axe = process.env.AXE && readFileSync(process.env.AXE, "utf8");
const p = await avvia(Number(process.env.PORTA) || 0);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const difetti = new Set(), male = (t) => difetti.add(t);

const testa = await (await fetch(p.base + "/sitemap.xml")).text();
const pagine = [...[...testa.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname), "/ordine", "/pagina-che-non-esiste"];
assert.ok(pagine.length > 20);

try {
  const daAprire = new Map(); // indirizzo → pagina che lo cita
  for (const larghezza of [320, 390, 1280]) {
    const c = await browser.newContext({ viewport: { width: larghezza, height: larghezza < 500 ? 700 : 800 }, isMobile: larghezza < 500, hasTouch: larghezza < 500, reducedMotion: "reduce" });
    await c.route((u) => u.hostname !== "localhost", (r) => r.abort());
    const g = await c.newPage();
    let via;
    g.on("pageerror", (e) => male(`${via}: errore di script, ${e.message}`));
    g.on("console", (m) => { if (/Content Security Policy/.test(m.text())) male(`${via}: ${m.text()}`); });
    g.on("response", (r) => { if (r.status() >= 400 && !/\/assets\/fonts\//.test(r.url()) && new URL(r.url()).pathname !== "/pagina-che-non-esiste") male(`${via}: ${r.status()} per ${r.url()}`); });
    for (via of pagine) {
      await g.goto(p.base + via);
      await g.evaluate(() => document.fonts.ready); // con il carattere di riserva, più largo, la testata andrebbe a capo
      const dove = `${via} a ${larghezza}`;
      // Con la larghezza chiesta, non con innerWidth: su un telefono si allarga insieme alla pagina e nasconderebbe il difetto
      const largo = () => g.evaluate((L) => {
        if (document.documentElement.scrollWidth <= L) return null;
        const e = [...document.querySelectorAll("body *")].find((x) => x.getBoundingClientRect().right > L + 1 && !(() => { for (let y = x.parentElement; y && y !== document.body; y = y.parentElement) if (getComputedStyle(y).overflowX !== "visible") return true; })());
        return `${document.documentElement.scrollWidth}, per <${e?.tagName.toLowerCase()} class="${e?.className}">`;
      }, larghezza);
      if (await largo()) male(`${dove}: più larga dello schermo, ${await largo()}`);
      if ((await g.locator("h1:visible").count()) !== 1) male(`${dove}: serve un solo titolo principale`);
      const righe = await g.evaluate(() => { const y = [...document.querySelector(".testata__in").children].filter((x) => x.offsetParent).map((x) => { const b = x.getBoundingClientRect(); return b.top + b.height / 2; }); return Math.max(...y) - Math.min(...y); });
      if (righe > 12) male(`${dove}: la testata va a capo`);
      const spezzate = await g.evaluate(() => [...document.querySelectorAll("thead th")].filter((x) => { const r = document.createRange(); const n = x.firstChild; return [...x.textContent.matchAll(/\S+/g)].some((m) => { if (n?.nodeType !== 3 || m.index + m[0].length > n.length) return false; r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); return r.getClientRects().length > 1; }); }).map((x) => x.textContent));
      for (const x of spezzate) male(`${dove}: parola spezzata nella tabella, «${x}»`);
      const piccoli = await g.evaluate((tel) => !tel ? [] : [...document.querySelectorAll("button, .bottone, summary, input:not([type=hidden]):not([type=radio]):not([type=checkbox]):not([type=file]), select")].filter((x) => x.offsetParent && !x.closest("p, label")).filter((x) => { const b = x.getBoundingClientRect(); return b.width && (b.height < 24 || b.width < 24); }).map((x) => x.outerHTML.slice(0, 80)), larghezza < 500);
      for (const x of piccoli) male(`${dove}: pulsante troppo piccolo per un dito, ${x}`);
      if (axe) {
        await g.evaluate(axe);
        const v = await g.evaluate(async () => (await window.axe.run(document, { resultTypes: ["violations"] })).violations.map((x) => `${x.id}: ${x.nodes[0].html.slice(0, 120)}`));
        for (const x of v) male(`${dove}: accessibilità, ${x}`);
      }
      if (schermate) await g.screenshot({ path: join(schermate, `${larghezza}${via.replace(/\W+/g, "_")}.png`), fullPage: true });
      // Se il carattere del sito non arriva ne vale un altro, anche più largo
      const altro = await g.addStyleTag({ content: '*{font-family:"DejaVu Sans",Verdana,sans-serif!important}' });
      if (await largo()) male(`${dove}: con un carattere più largo esce dallo schermo, ${await largo()}`);
      await altro.evaluate((x) => x.remove());
      // Chi usa il testo al doppio della grandezza
      await g.addStyleTag({ content: "html{font-size:200%!important}" }).catch(() => {});
      if (await largo()) male(`${dove}: con il testo al 200% esce dallo schermo, ${await largo()}`);
      for (const h of await g.evaluate(() => [...document.querySelectorAll("a[href], link[href], script[src], img[src]")].map((x) => x.href || x.src))) if (!daAprire.has(h)) daAprire.set(h, via);
    }
    await c.close();
  }

  // Link: ognuno si apre davvero, senza salti, e l'ancora esiste
  const lette = new Map();
  for (const [h, da] of daAprire) {
    const u = new URL(h);
    if (u.protocol === "tel:") { if (!/^\+39\d{9,10}$/.test(u.pathname)) male(`${da}: telefono scritto male, ${h}`); continue; }
    if (u.protocol === "mailto:") { if (!/^[^@\s]+@rilegaretesi\.it$/.test(u.pathname)) male(`${da}: email inattesa, ${h}`); continue; }
    if (u.origin !== p.base || u.pathname === "/pagina-che-non-esiste") continue; // i siti esterni non si aprono da qui
    const via = u.pathname + u.search;
    if (!lette.has(via)) { const r = await fetch(p.base + via, { redirect: "manual" }); lette.set(via, [r.status, /html/.test(r.headers.get("content-type") || "") ? await r.text() : ""]); }
    const [stato, testo] = lette.get(via);
    if (stato !== 200 && !/\/assets\/fonts\//.test(via)) male(`${da}: il link ${via} risponde ${stato}`);
    if (u.hash.length > 1 && !testo.includes(`id="${u.hash.slice(1)}"`) && u.pathname !== "/ordine") male(`${da}: l'ancora ${h} non esiste`);
  }

  // Tutto l'ordine con la sola tastiera, dalla home alla cassa. Il punto attivo si deve sempre vedere
  for (const larghezza of [390, 1280]) {
    const g = await browser.newPage({ viewport: { width: larghezza, height: 800 }, reducedMotion: "reduce" });
    await g.route((u) => u.hostname !== "localhost", (r) => r.abort());
    const visto = async () => {
      const x = await g.evaluate(() => {
        let e = document.activeElement;
        if (!e || e === document.body || !e.matches(":focus")) return null; // nel campo data il punto attivo può stare sull'icona del calendario, che ha il suo bordo
        const nome = e.outerHTML.slice(0, 90);
        // I campi nascosti dentro un'etichetta mostrano il punto attivo sull'etichetta
        const mostra = [e, e.closest("label"), e.nextElementSibling].filter(Boolean);
        const segno = mostra.some((y) => { const s = getComputedStyle(y); return (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== "none"; });
        const b = (e.closest("label.caricamento, label.scelta, label.tessera, label.abbina__casella") || e).getBoundingClientRect();
        const punti = [[b.left + b.width / 2, b.top + b.height / 2], [b.left + 3, b.top + 3], [b.right - 3, b.bottom - 3]];
        const coperto = b.width && !punti.some(([a, c]) => { const y = document.elementFromPoint(a, c); return y && (e.contains(y) || y.contains(e) || y.closest("label")?.contains(e)); });
        return { nome, segno, coperto };
      });
      if (!x) return;
      if (!x.segno) male(`tastiera a ${larghezza}: il punto attivo non si vede su ${x.nome}`);
      if (x.coperto) male(`tastiera a ${larghezza}: il punto attivo è coperto, ${x.nome}`);
    };
    const finoA = async (quale) => { // Tab finché non si arriva all'elemento voluto
      for (let i = 0; i < 160; i++) {
        await g.keyboard.press("Tab"); await visto();
        if (await g.evaluate((q) => document.activeElement?.matches(q), quale)) return;
      }
      throw new Error(`con Tab non si arriva a ${quale}`);
    };
    await g.goto(p.base + "/");
    await g.keyboard.press("Tab");
    assert.equal(await g.evaluate(() => document.activeElement.className), "salta");
    await g.keyboard.press("Enter");
    await finoA('main a[href*="configura"]'); await g.keyboard.press("Enter");
    await g.waitForURL("**/configura*");
    await finoA("#pdf");
    const via = join(tmpdir(), `tastiera-${process.pid}.pdf`);
    writeFileSync(via, creaPdf(Array.from({ length: 34 }, () => ({}))));
    await g.setInputFiles("#pdf", via); // la finestra dei file è del sistema
    await g.waitForFunction(() => document.getElementById("facciate").value === "34");
    await finoA('[data-tappa="1"] [data-avanti]'); await g.keyboard.press("Enter");
    await finoA('[name="copertina"]'); await g.keyboard.press("ArrowRight");
    await finoA('[data-tappa="2"] [data-avanti]'); await g.keyboard.press("Space");
    await finoA("#decoro"); await g.keyboard.press("Space");
    await finoA('[data-tappa="3"] [data-avanti]'); await g.keyboard.press("Enter");
    await finoA('[data-copie="1"]'); await g.keyboard.press("Enter");
    await finoA('[data-tappa="4"] [data-avanti]'); await g.keyboard.press("Enter");
    await finoA('[name="consegna"]'); await g.keyboard.press("ArrowDown");
    await finoA("#c-nome"); await g.keyboard.type("Cliente Tastiera");
    await finoA("#c-email"); await g.keyboard.type("tastiera@example.com"); await g.keyboard.press("Enter"); // Invio dentro un campo
    assert.ok(await g.locator('[data-tappa="6"]').isVisible(), "Invio porta al riepilogo, non al pagamento");
    await finoA("#ordina"); await g.keyboard.press("Enter");
    await g.waitForURL("**/finta/cassa/**");
    const [o] = await p.servizi.archivio.altri();
    assert.deepEqual([o.cliente.nome, o.configurazione.copie, o.consegna, o.configurazione.decoro], ["Cliente Tastiera", 2, "ritiro", true]);
    await g.close();
  }
} finally {
  await browser.close();
  p.chiudi();
}
if (difetti.size) { console.log([...difetti].join("\n")); console.log(`\n${difetti.size} difetti.`); process.exitCode = 1; } else console.log(`${pagine.length} pagine a tre larghezze, link e tastiera: tutto bene.`);
