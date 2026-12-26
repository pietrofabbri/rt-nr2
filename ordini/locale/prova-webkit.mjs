// Percorso d'ordine in WebKitGTK, il motore più vicino a Safari che gira su Linux. Non è un iPhone: quello va provato a mano.
//
//   xvfb-run -a node ordini/locale/prova-webkit.mjs [cartella per le schermate]
//
// Serve il pacchetto webkit2gtk-driver (WebKitWebDriver). Parla il protocollo WebDriver, senza librerie.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { avvia } from "./server.mjs";
import { creaPdf } from "./pdf-di-prova.mjs";

const schermate = process.argv[2];
if (schermate) mkdirSync(schermate, { recursive: true });
const aspetta = (ms) => new Promise((ok) => setTimeout(ok, ms));
const p = await avvia(0), porta = 20000 + Math.floor(Math.random() * 20000), t = mkdtempSync(join(tmpdir(), "webkit-"));
const guida = spawn(process.env.WEBKITWEBDRIVER || "WebKitWebDriver", [`--port=${porta}`], { stdio: "ignore", env: { ...process.env, no_proxy: "localhost,127.0.0.1", WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS: "1" } });
let sessione;
async function comando(metodo, via, corpo) {
  const r = await fetch(`http://127.0.0.1:${porta}${via}`, { method: metodo, headers: { "Content-Type": "application/json" }, body: metodo === "POST" ? JSON.stringify(corpo || {}) : undefined });
  const { value } = await r.json();
  if (value?.error) throw new Error(`${value.error}: ${value.message}`);
  return value;
}
const s = (metodo, via, corpo) => comando(metodo, `/session/${sessione}${via}`, corpo);
const js = (testo, ...args) => s("POST", "/execute/sync", { script: testo, args });
const trova = async (css) => Object.values(await s("POST", "/element", { using: "css selector", value: css }))[0];
const scrivi = async (css, testo) => s("POST", `/element/${await trova(css)}/value`, { text: testo });
const clicca = async (css) => { const e = await trova(css); await js("arguments[0].scrollIntoView({block:'center'})", { "element-6066-11e4-a52e-4f735466cecf": e }); await aspetta(400); await s("POST", `/element/${e}/click`); };
async function finche(che, testo, ms = 20000) { const fine = Date.now() + ms; while (Date.now() < fine) { if (await js(testo).catch(() => false)) return; await aspetta(150); } throw new Error("non succede: " + che); }
const foto = async (nome) => { if (schermate) writeFileSync(join(schermate, `webkit-${nome}.png`), Buffer.from(await s("GET", "/screenshot"), "base64")); };
const via = () => s("GET", "/url");

try {
  for (let i = 0; i < 300; i++) { try { await comando("GET", "/status"); break; } catch { await aspetta(100); } }
  sessione = (await comando("POST", "/session", { capabilities: { alwaysMatch: { "webkitgtk:browserOptions": { args: ["--automation"] } } } })).sessionId;
  await s("POST", "/window/rect", { width: 390, height: 844 });
  const tesi = join(t, "tesi.pdf"), protetto = join(t, "protetto.pdf");
  writeFileSync(tesi, creaPdf(Array.from({ length: 34 }, (_, i) => ({ colore: i % 4 === 1 ? [0.8, 0.1, 0.1] : null }))));
  writeFileSync(protetto, creaPdf([{}, {}], { password: "segreta" }));

  await s("POST", "/url", { url: p.base + "/configura" });
  await finche("prezzi caricati", "return !!document.getElementById('conto-data').textContent");
  console.log("Motore:", await js("return navigator.userAgent"), "| larghezza", await js("return innerWidth"));
  await scrivi("#pdf", protetto);
  await finche("messaggio del PDF protetto", "return /password/.test(document.getElementById('esito-controlli').textContent)");
  await scrivi("#pdf", tesi);
  await finche("facciate contate", "return document.getElementById('facciate').value === '34'");
  await finche("pagine a colori contate", "return /9 pagine a colori/.test(document.getElementById('esito-controlli').textContent)");
  await foto("1-pdf");
  await clicca('.tappe [data-vai="3"]'); await clicca('[data-copie="1"]');
  await clicca('.tappe [data-vai="4"]');
  await scrivi("#c-nome", "Cliente WebKit"); await scrivi("#c-email", "webkit@example.com");
  await scrivi("#c-via", "Via di Prova 1"); await scrivi("#c-cap", "44121"); await scrivi("#c-citta", "Ferrara");
  await js("const e=document.getElementById('c-provincia');e.value='FE';e.dispatchEvent(new Event('change',{bubbles:true}))");
  await foto("2-consegna");
  await clicca('.tappe [data-vai="5"]');
  await finche("riepilogo", "return document.getElementById('riepilogo-ordine').textContent.includes('Cliente WebKit')");
  assert.ok(await js("return document.documentElement.scrollWidth <= innerWidth"), "più larga dello schermo");
  await foto("3-riepilogo");
  await clicca("#ordina");
  await finche("cassa", "return /finta\\/cassa/.test(location.pathname)");
  assert.match(await js("return document.body.textContent"), /81,00/); // 2 × (29 + 7) + 9

  // Freccia indietro: WebKit di solito ricorda la pagina com'era. In ogni caso si deve poter riprendere
  await s("POST", "/back");
  await finche("ritorno", "return location.pathname === '/configura' && document.readyState === 'complete'");
  await aspetta(1500);
  await foto("4-indietro");
  const ricordata = await js("return document.getElementById('riepilogo-ordine').textContent.includes('Cliente WebKit')");
  console.log("Tornando indietro la pagina è", ricordata ? "ricordata" : "ricaricata");
  if (ricordata) await clicca("#ordina"); else { await finche("invito a riprendere", "return !document.getElementById('riprendi').hidden"); await clicca("#riprendi-link"); await finche("pulsante per pagare", "const b=document.getElementById('ordine-paga');return b && b.offsetParent && !b.disabled"); await clicca("#ordine-paga"); }
  await finche("di nuovo alla cassa", "return /finta\\/cassa/.test(location.pathname)");
  // E dalla pagina dell'ordine
  const [o] = await p.servizi.archivio.altri();
  await s("POST", "/url", { url: `${p.base}/ordine#${o.gettone}` });
  for (let i = 0; i < 2; i++) {
    await finche("pulsante per pagare", "const b=document.getElementById('ordine-paga');return b && b.offsetParent && !b.disabled");
    await clicca("#ordine-paga");
    await finche("cassa", "return /finta\\/cassa/.test(location.pathname)");
    if (!i) await s("POST", "/back");
  }
  await clicca("button");
  await finche("pagamento ricevuto", "return /Pagamento ricevuto/.test(document.body.textContent)");
  await foto("5-pagato");
  assert.match(await via(), /\/ordine\?pagato#/);
  assert.equal(p.servizi.pagamenti.sessioni.size, 1, "una sola pagina di pagamento");
  assert.equal(p.servizi.posta.a("webkit@example.com").length, 1);
  console.log("Percorso d'ordine in WebKitGTK: tutto bene.");
} finally {
  if (sessione) await s("DELETE", "").catch(() => {});
  guida.kill();
  p.chiudi();
  rmSync(t, { recursive: true, force: true });
}
