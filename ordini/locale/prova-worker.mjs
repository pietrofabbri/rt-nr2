// Il programma vero, dentro il motore di Cloudflare che gira sul computer, con Stripe e Resend finti.
// Prova ciò che i servizi finti in memoria non vedono: D1, R2, indirizzi del sito, intestazioni, accesso.
//
//   npm i --no-save wrangler@4.177.0
//   node ordini/locale/prova-worker.mjs
//
// Non serve nessun account: nulla esce dal computer. Con WRANGLER=/percorso si sceglie il programma.

import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { firma } from "../stripe-firma.mjs";
import { PEZZO } from "../index.mjs";

const radice = fileURLToPath(new URL("../../", import.meta.url));
const wrangler = process.env.WRANGLER || join(radice, "node_modules/.bin/wrangler");
const t = mkdtempSync(join(tmpdir(), "negozio-"));
const PORTA = 8797, FINTI = 8798, sito = `http://localhost:${PORTA}`, SEGRETO = "whsec_prova";
const ambiente = { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1", NO_PROXY: "localhost,127.0.0.1" };

// Stripe e Resend finti: ricordano che cosa hanno ricevuto
const sessioni = new Map(), email = [];
const finti = createServer(async (req, res) => {
  const pezzi = []; for await (const p of req) pezzi.push(p);
  const corpo = Buffer.concat(pezzi).toString(), via = req.url;
  const rispondi = (stato, d) => { res.writeHead(stato, { "Content-Type": "application/json" }); res.end(JSON.stringify(d)); };
  if (via === "/emails") { email.push({ ...JSON.parse(corpo), chiave: req.headers["idempotency-key"], auth: req.headers.authorization }); return rispondi(200, { id: "x" }); }
  if (via === "/v1/checkout/sessions") {
    const c = Object.fromEntries(new URLSearchParams(corpo)), id = `cs_test_${sessioni.size + 1}`;
    sessioni.set(id, { campi: c, auth: req.headers.authorization, id, status: "open", payment_status: "unpaid", url: `https://checkout.stripe.com/c/pay/${id}`, expires_at: Number(c.expires_at), client_reference_id: c.client_reference_id, amount_total: Number(c["line_items[0][price_data][unit_amount]"]), currency: "eur", metadata: { origine: c["metadata[origine]"] }, payment_intent: null });
    return rispondi(200, sessioni.get(id));
  }
  const m = via.match(/^\/v1\/checkout\/sessions\/([^/]+)(\/expire)?$/), s = m && sessioni.get(m[1]);
  if (!s) return rispondi(404, { error: { type: "invalid_request_error" } });
  if (m[2]) { if (s.status !== "open") return rispondi(400, { error: { type: "invalid_request_error" } }); s.status = "expired"; }
  rispondi(200, s);
});
await new Promise((ok) => finti.listen(FINTI, "127.0.0.1", ok));

execFileSync("python3", [join(radice, "strumenti/build.py"), "--produzione", "--uscita", join(t, "dist"), "--api-ordini", "/api"]);
mkdirSync(join(t, "ordini"));
const config = join(t, "ordini/wrangler.toml");
writeFileSync(config, readFileSync(join(radice, "ordini/wrangler.toml"), "utf8")
  .replace('main = "worker.mjs"', `main = "${join(radice, "ordini/worker.mjs")}"`)
  .replaceAll('migrations_dir = "migrazioni"', `migrations_dir = "${join(radice, "ordini/migrazioni")}"`)
  .replaceAll("__D1_prova__", "00000000-0000-0000-0000-000000000001").replaceAll("__D1_produzione__", "00000000-0000-0000-0000-000000000002")
  .replaceAll("https://rilegaretesi-prova.__SOTTODOMINIO__.workers.dev", sito).replaceAll("__SITO__", "https://rilegaretesi.it"));
const comune = ["--config", config, "--env", "prova", "--persist-to", join(t, "stato")];
execFileSync(wrangler, ["d1", "migrations", "apply", "rilegaretesi-prova", "--local", ...comune], { env: ambiente, stdio: "pipe" });

// Quello che si pubblicherebbe, per i due ambienti: si costruisce, non contiene chiavi e il pannello sta in piedi da solo
for (const a of ["prova", "produzione"]) {
  execFileSync(wrangler, ["deploy", "--dry-run", "--config", config, "--env", a, "--outdir", join(t, a)], { env: ambiente, stdio: "pipe" });
  const programma = readFileSync(join(t, a, "worker.js"), "utf8");
  assert.ok(!/__name\(/.test(programma), "keep_names rompe il pannello");
  assert.ok(!/(sk|rk)_(live|test)_\w|whsec_\w|re_\w{8}/.test(programma), "chiave nel programma");
}

const segreti = (stripe) => writeFileSync(join(t, "segreti"), `STRIPE_SECRET_KEY=${stripe}\nSTRIPE_WEBHOOK_SECRET=${SEGRETO}\nRESEND_API_KEY=re_prova\nSTRIPE_INDIRIZZO=http://localhost:${FINTI}\nRESEND_INDIRIZZO=http://localhost:${FINTI}\n`);
let registro = "", programma;
async function accendi(stripe) {
  segreti(stripe);
  programma = spawn(wrangler, ["dev", ...comune, "--port", String(PORTA), "--test-scheduled", "--env-file", join(t, "segreti"), "--show-interactive-dev-session=false"], { env: ambiente, detached: true });
  for (const f of [programma.stdout, programma.stderr]) f.on("data", (d) => { registro += d; });
  for (let i = 0; i < 120; i++) {
    try { await fetch(sito + "/robots.txt"); return; } catch { await new Promise((ok) => setTimeout(ok, 500)); }
  }
  throw new Error("il programma non parte");
}
async function spegni() {
  if (!programma) return;
  const finito = new Promise((ok) => programma.once("exit", ok));
  try { process.kill(-programma.pid, "SIGTERM"); } catch { return; } // solo il gruppo avviato da qui
  await finito;
}
const chiama = async (metodo, via, corpo, testa = {}) => {
  const r = await fetch(sito + via, { method: metodo, redirect: "manual", headers: testa, body: corpo instanceof Uint8Array ? corpo : corpo && JSON.stringify(corpo) });
  const testo = await r.text();
  let dati = null; try { dati = JSON.parse(testo); } catch { /* non è JSON */ }
  return { stato: r.status, dati, testo, testa: r.headers };
};
async function conferma(id, cambi = {}) {
  const corpo = JSON.stringify({ type: "checkout.session.completed", data: { object: { ...sessioni.get(id), ...cambi } } });
  return chiama("POST", "/api/stripe-hook", Buffer.from(corpo), { "Stripe-Signature": await firma(corpo, SEGRETO, Math.floor(Date.now() / 1000)) });
}

try {
  // Una chiave vera nell'ambiente di prova: gli ordini restano chiusi, il sito si vede
  await accendi("sk_live_finta");
  assert.equal((await chiama("GET", "/api/salute")).stato, 503);
  assert.equal((await chiama("GET", "/configura")).stato, 200);
  await spegni();
  await accendi("sk_test_finta");

  // Sito: indirizzi, reindirizzamenti, pagina di errore, intestazioni
  assert.deepEqual((await chiama("GET", "/api/salute")).dati, { bene: true });
  const casa = await chiama("GET", "/");
  assert.equal(casa.stato, 200);
  assert.match(casa.testa.get("content-security-policy") || "", /frame-ancestors 'none'/);
  for (const via of ["/configura", "/ordine", "/guide/", "/copertine/"]) assert.equal((await chiama("GET", via)).stato, 200, via);
  for (const [da, a] of [["/acquisto-tesi/", "/configura"], ["/faq", "/domande"], ["/spedizioni/", "/spedizioni"]]) {
    const r = await chiama("GET", da);
    assert.deepEqual([r.stato, new URL(r.testa.get("location"), sito).pathname], [301, a], da);
  }
  for (const navigazione of [{}, { "Sec-Fetch-Mode": "navigate" }]) {
    const perso = await chiama("GET", "/non-esiste", undefined, navigazione);
    assert.equal(perso.stato, 404);
    assert.match(perso.testo, /<h1/);
  }

  // Laboratorio chiuso, anche a chi si inventa un lasciapassare
  for (const via of ["/laboratorio", "/laboratorio/pannello.js", "/api/laboratorio/ordini", "/api/laboratorio/ordini/1/pdf"]) {
    for (const testa of [{}, { "Sec-Fetch-Mode": "navigate" }, { "Cf-Access-Jwt-Assertion": "a.b.c" }, { "X-Laboratorio": "prova" }]) assert.equal((await chiama("GET", via, undefined, testa)).stato, 403, via);
  }

  // Ordine con un PDF in due pezzi
  const byte = Buffer.concat([Buffer.from("%PDF-1.4\n%"), Buffer.alloc(PEZZO, 65), Buffer.from("\n%%EOF")]);
  const ordine = { configurazione: { tipologia: "rigida", copertina: "CP-030", scritta: "Oro", decoro: true, note: "", facciate: 120, lati: "fronte", copie: 2, consegna: "ritiro", laurea: null }, cliente: { nome: "Cliente Prova", email: "cliente@example.com", telefono: "" }, totale_centesimi: 8200 };
  assert.equal((await chiama("POST", "/api/ordini", { ...ordine, totale_centesimi: 1 })).stato, 409);
  async function finoAllaCassa() {
    const { dati: o, stato } = await chiama("POST", "/api/ordini", ordine);
    assert.equal(stato, 201);
    const { dati: c } = await chiama("POST", `/api/ordini/${o.gettone}/pdf`, { peso: byte.length });
    assert.equal(c.pezzi, 2);
    for (const n of [2, 1]) assert.equal((await chiama("PUT", `/api/ordini/${o.gettone}/pdf/${c.caricamento}/${n}`, byte.subarray((n - 1) * PEZZO, n * PEZZO))).stato, 200);
    for (let i = 0; i < 2; i++) assert.deepEqual((await chiama("POST", `/api/ordini/${o.gettone}/pdf/${c.caricamento}/fine`)).dati, { facciate: null });
    const p = await chiama("POST", `/api/ordini/${o.gettone}/pagamento`);
    assert.equal(p.stato, 200, p.testo);
    return { ...o, sessione: p.dati.url.split("/").at(-1) };
  }
  const o = await finoAllaCassa(), s = sessioni.get(o.sessione);
  assert.equal(s.auth, "Bearer sk_test_finta");
  assert.deepEqual([s.amount_total, s.campi.mode, s.campi["adaptive_pricing[enabled]"], s.campi.success_url], [8200, "payment", "false", `${sito}/ordine#${o.gettone}`]);
  const ore = (s.expires_at - Date.now() / 1000) / 3600;
  assert.ok(ore > 0.5 && ore < 24, "Stripe accetta scadenze tra 30 minuti e 24 ore");
  assert.equal((await chiama("POST", "/api/stripe-hook", { type: "x" }, { "Stripe-Signature": "t=1,v1=0" })).stato, 400);
  Object.assign(s, { status: "complete", payment_status: "paid", payment_intent: "pi_1" });
  const esiti = await Promise.all([1, 2, 3].map(() => conferma(o.sessione)));
  assert.deepEqual(esiti.map((e) => e.stato), [200, 200, 200]);
  assert.equal((await chiama("GET", `/api/ordini/${o.gettone}`)).dati.stato, "pagato");
  assert.deepEqual(email.map((e) => [e.to[0], e.chiave]).sort(), [["cliente@example.com", `ordine-${o.numero}-pagato`], ["info@rilegaretesi.it", `ordine-${o.numero}-laboratorio`]]);
  assert.equal(email[0].auth, "Bearer re_prova");

  // Conferma persa: la recupera il giro di ogni ora, che fa anche la copia dell'archivio
  const p = await finoAllaCassa();
  Object.assign(sessioni.get(p.sessione), { status: "complete", payment_status: "paid", payment_intent: "pi_2" });
  assert.equal((await chiama("GET", "/cdn-cgi/handler/scheduled?cron=17+*+*+*+*")).stato, 200);
  assert.equal((await chiama("GET", `/api/ordini/${p.gettone}`)).dati.stato, "pagato");

  // Se si perde l'archivio: la copia dell'ultima notte si rimette in uno nuovo, con i comandi della guida
  if (new Date().getUTCHours() >= 3) { // prima delle 3, ora universale, la copia non è ancora stata fatta
    await spegni();
    const giorno = new Date().toISOString().slice(0, 10), copia = join(t, "copia.json");
    execFileSync(wrangler, ["r2", "object", "get", `rilegaretesi-prova/copie/${giorno}.json`, "--local", "--persist-to", join(t, "stato"), "--jurisdiction", "eu", "--file", copia], { env: ambiente, stdio: "pipe" });
    writeFileSync(join(t, "ripristino.sql"), execFileSync(process.execPath, [join(radice, "ordini/ripristina.mjs"), copia]));
    const nuovo = ["--config", config, "--env", "prova", "--local", "--persist-to", join(t, "nuovo")];
    execFileSync(wrangler, ["d1", "migrations", "apply", "DB", ...nuovo], { env: ambiente, stdio: "pipe" });
    execFileSync(wrangler, ["d1", "execute", "rilegaretesi-prova", ...nuovo, "--file", join(t, "ripristino.sql")], { env: ambiente, stdio: "pipe" });
    const righe = execFileSync(wrangler, ["d1", "execute", "rilegaretesi-prova", ...nuovo, "--json", "--command", "SELECT numero, stato, json_extract(cliente, '$.email') AS email FROM ordini ORDER BY numero"], { env: ambiente }).toString();
    assert.deepEqual(JSON.parse(righe.slice(righe.indexOf("[")))[0].results, [o, p].map((x) => ({ numero: x.numero, stato: "pagato", email: "cliente@example.com" })));
    await accendi("sk_test_finta");
  }

  // Troppi ordini di fila: il freno di Cloudflare
  let fermato = false;
  for (let i = 0; i < 40 && !fermato; i++) fermato = (await chiama("POST", "/api/ordini", ordine)).stato === 429;
  assert.ok(fermato, "il freno non scatta");
  console.log("Programma vero, in locale: tutto bene.");
} catch (e) {
  console.error(registro.slice(-3000));
  throw e;
} finally {
  await spegni();
  finti.close();
  rmSync(t, { recursive: true, force: true });
}
