// Il programma vero nel motore di Cloudflare, sul computer, con uno Stripe e un Resend finti che si possono guastare.
// Lo usano prova-worker.mjs e prova-ordine.mjs. Nessun account: nulla esce dal computer.
// Serve wrangler: npm i --no-save wrangler@4.177.0, oppure WRANGLER=/percorso.

import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { firma } from "../stripe-firma.mjs";

export const radice = fileURLToPath(new URL("../../", import.meta.url));
export const wrangler = process.env.WRANGLER || join(radice, "node_modules/.bin/wrangler");
export const ambiente = { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1", NO_PROXY: "localhost,127.0.0.1" };
const SEGRETO = "whsec_prova";
const aspetta = (ms) => new Promise((ok) => setTimeout(ok, ms));
const portaLibera = () => new Promise((ok) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const scappa = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// Stripe finto. Le carte sono quelle di prova di Stripe: 4242… paga, …0002 è rifiutata, …3155 chiede il 3D Secure.
// «conferme» dice come arriva l'avviso di pagamento: subito, tardi (si manda con consegna()), mai.
class StripeFinto {
  sessioni = new Map(); conferme = "subito"; guasto = false; esiti = []; inSospeso = [];
  constructor(sito) { this.sito = sito; }
  async evento(tipo, oggetto, { segreto = SEGRETO, secondi = Math.floor(Date.now() / 1000), id = `evt_${Math.random().toString(36).slice(2)}` } = {}) {
    const corpo = JSON.stringify({ id, object: "event", type: tipo, livemode: false, data: { object: oggetto } });
    const r = await fetch(this.sito + "/api/stripe-hook", { method: "POST", headers: { "Content-Type": "application/json", "Stripe-Signature": await firma(corpo, segreto, secondi) }, body: corpo });
    this.esiti.push(r.status);
    return r.status;
  }
  conferma(id, cambi = {}, opzioni) { return this.evento("checkout.session.completed", { ...this.sessioni.get(id), ...cambi }, opzioni); }
  async paga(id) {
    const s = this.sessioni.get(id);
    if (s.status !== "open") return false;
    Object.assign(s, { status: "complete", payment_status: "paid", payment_intent: `pi_${id}` });
    // Stripe manda anche altri avvisi, e non in ordine
    const manda = async () => { await this.evento("payment_intent.succeeded", { id: `pi_${id}`, object: "payment_intent" }); await this.conferma(id); await this.evento("charge.succeeded", { object: "charge" }); };
    if (this.conferme === "subito") await manda();
    if (this.conferme === "tardi") this.inSospeso.push(manda);
    return true;
  }
  async consegna() { for (const f of this.inSospeso.splice(0)) await f(); }
  rispondi(via, metodo, corpo, auth) { // → [stato, dati]
    if (this.guasto) return [500, { error: { type: "api_error" } }];
    if (via === "/v1/checkout/sessions" && metodo === "POST") {
      const c = Object.fromEntries(new URLSearchParams(corpo)), id = `cs_test_${this.sessioni.size + 1}`;
      this.sessioni.set(id, { campi: c, auth, id, object: "checkout.session", status: "open", payment_status: "unpaid", url: `${this.base}/cassa/${id}`, expires_at: Number(c.expires_at), client_reference_id: c.client_reference_id, amount_total: Number(c["line_items[0][price_data][unit_amount]"]), currency: "eur", metadata: { origine: c["metadata[origine]"] }, payment_intent: null });
      return [200, this.sessioni.get(id)];
    }
    const m = via.match(/^\/v1\/checkout\/sessions\/([^/]+)(\/expire)?$/), s = m && this.sessioni.get(m[1]);
    if (!s) return [404, { error: { type: "invalid_request_error" } }];
    if (m[2]) { if (s.status !== "open") return [400, { error: { type: "invalid_request_error" } }]; s.status = "expired"; }
    return [200, s];
  }
  async cassa(id, metodo, corpo) { // la pagina che vede il cliente → { vai } o { html }
    const s = this.sessioni.get(id);
    if (!s) return { stato: 404, html: "<h1>Pagina inesistente</h1>" };
    if (s.status !== "open") return { html: `<h1>${s.status === "complete" ? "Pagamento già fatto" : "Pagina scaduta"}</h1>` };
    let avviso = "", d = new URLSearchParams(corpo);
    const carta = (d.get("carta") || "").replace(/\s/g, "");
    if (metodo === "POST") {
      if (d.get("sfida") === "si") { await this.paga(id); return { vai: s.campi.success_url }; }
      if (d.get("sfida") === "no") avviso = "Non è stato possibile verificare la carta. Usa un altro metodo.";
      else if (carta === "4000000000000002") avviso = "La carta è stata rifiutata.";
      else if (carta === "4000002500003155") return { html: `<h1>3D Secure</h1><form method="post"><button name="sfida" value="si">Completa</button> <button name="sfida" value="no">Annulla la verifica</button></form>` };
      else if (carta === "4242424242424242") { await this.paga(id); return { vai: s.campi.success_url }; }
      else avviso = "Numero di carta non valido.";
      if (avviso) await this.evento("payment_intent.payment_failed", { id: `pi_${id}`, object: "payment_intent" });
    }
    return { html: `<h1>Cassa finta</h1><p id="importo">${(s.amount_total / 100).toFixed(2).replace(".", ",")} €</p><p id="avviso" role="alert">${avviso}</p><form method="post"><label>Carta <input name="carta" value="${scappa(d.get("carta") || "")}"></label> <button>Paga</button></form><p><a href="${scappa(s.campi.cancel_url)}">Torna indietro</a></p>` };
  }
}

export async function motore({ freno = 20 } = {}) {
  const t = mkdtempSync(join(tmpdir(), "negozio-")), porta = await portaLibera(), sito = `http://localhost:${porta}`;
  const stripe = new StripeFinto(sito), posta = { email: [], guasto: null, chiavi: new Set() };
  const finti = createServer(async (req, res) => {
    const pezzi = []; for await (const p of req) pezzi.push(p);
    const corpo = Buffer.concat(pezzi).toString(), via = req.url;
    const rispondi = (stato, d) => { res.writeHead(stato, { "Content-Type": "application/json" }); res.end(JSON.stringify(d)); };
    if (via === "/emails") {
      if (posta.guasto) return rispondi(posta.guasto, { message: "guasto finto" });
      const chiave = req.headers["idempotency-key"];
      if (!posta.chiavi.has(chiave)) { posta.chiavi.add(chiave); posta.email.push({ ...JSON.parse(corpo), chiave, auth: req.headers.authorization }); }
      return rispondi(200, { id: "x" });
    }
    if (via.startsWith("/cassa/")) {
      const r = await stripe.cassa(via.slice(7), req.method, corpo);
      if (r.vai) return res.writeHead(303, { Location: r.vai }).end();
      return res.writeHead(r.stato || 200, { "Content-Type": "text/html; charset=utf-8" }).end(`<!doctype html><html lang="it"><meta name="viewport" content="width=device-width"><title>Cassa finta</title>${r.html}`);
    }
    rispondi(...stripe.rispondi(via, req.method, corpo, req.headers.authorization));
  });
  await new Promise((ok) => finti.listen(0, "127.0.0.1", ok));
  stripe.base = `http://localhost:${finti.address().port}`;

  execFileSync("python3", [join(radice, "strumenti/build.py"), "--produzione", "--uscita", join(t, "dist"), "--api-ordini", "/api"]);
  mkdirSync(join(t, "ordini"));
  const config = join(t, "ordini/wrangler.toml");
  writeFileSync(config, readFileSync(join(radice, "ordini/wrangler.toml"), "utf8")
    .replace('main = "worker.mjs"', `main = "${join(radice, "ordini/worker.mjs")}"`)
    .replaceAll('migrations_dir = "migrazioni"', `migrations_dir = "${join(radice, "ordini/migrazioni")}"`)
    .replaceAll("limit = 20", `limit = ${freno}`)
    .replaceAll("__D1_prova__", "00000000-0000-0000-0000-000000000001").replaceAll("__D1_produzione__", "00000000-0000-0000-0000-000000000002")
    .replaceAll("https://rilegaretesi-prova.__SOTTODOMINIO__.workers.dev", sito).replaceAll("__SITO__", "https://rilegaretesi.it"));
  const stato = join(t, "stato"), comune = ["--config", config, "--env", "prova", "--persist-to", stato];
  const comando = (...a) => execFileSync(wrangler, a, { env: ambiente, stdio: "pipe" }).toString();
  comando("d1", "migrations", "apply", "rilegaretesi-prova", "--local", ...comune);

  let programma;
  process.once("exit", () => { if (programma) try { process.kill(-programma.pid, "SIGKILL"); } catch { /* già finito */ } }); // anche se la prova si rompe
  const m = {
    t, sito, stripe, posta, config, comando, registro: "",
    async accendi({ chiave = "sk_test_finta", altri = {} } = {}) {
      const segreti = { STRIPE_SECRET_KEY: chiave, STRIPE_WEBHOOK_SECRET: SEGRETO, RESEND_API_KEY: "re_prova", STRIPE_INDIRIZZO: stripe.base, RESEND_INDIRIZZO: stripe.base, ...altri };
      writeFileSync(join(t, "segreti"), Object.entries(segreti).map(([k, v]) => `${k}=${v}\n`).join(""));
      programma = spawn(wrangler, ["dev", ...comune, "--port", String(porta), "--inspector-port", String(await portaLibera()), "--test-scheduled", "--env-file", join(t, "segreti"), "--show-interactive-dev-session=false"], { env: ambiente, detached: true });
      for (const f of [programma.stdout, programma.stderr]) f.on("data", (d) => { m.registro += d; });
      for (let i = 0; i < 120; i++) {
        try { await fetch(sito + "/robots.txt"); return; } catch { await aspetta(500); }
      }
      throw new Error("il programma non parte:\n" + m.registro.slice(-1500));
    },
    async ferma() {
      if (!programma) return;
      const p = programma, finito = new Promise((ok) => p.once("exit", ok));
      programma = null;
      try { process.kill(-p.pid, "SIGTERM"); } catch { return; } // solo il gruppo avviato da qui
      await finito;
    },
    async chiama(metodo, via, corpo, testa = {}) {
      const r = await fetch(sito + via, { method: metodo, redirect: "manual", headers: testa, body: corpo instanceof Uint8Array ? corpo : corpo && JSON.stringify(corpo) });
      const testo = await r.text();
      let dati = null; try { dati = JSON.parse(testo); } catch { /* non è JSON */ }
      return { stato: r.status, dati, testo, testa: r.headers };
    },
    giroOrario: async () => (await fetch(sito + "/cdn-cgi/handler/scheduled?cron=17+*+*+*+*")).status,
    // Solo a programma fermo: l'archivio locale è un file.
    sql(testo) { const r = comando("d1", "execute", "rilegaretesi-prova", "--local", ...comune, "--json", "--command", testo); return JSON.parse(r.slice(r.indexOf("[")))[0].results; },
    async scarica(chiave, dove) { // se il file non c'è wrangler può lasciare acceso il suo motore: si chiude tutto il gruppo
      const p = spawn(wrangler, ["r2", "object", "get", `rilegaretesi-prova/${chiave}`, "--local", "--persist-to", stato, "--jurisdiction", "eu", "--file", dove], { env: ambiente, stdio: "ignore", detached: true });
      const esce = await new Promise((ok) => p.once("exit", ok));
      try { process.kill(-p.pid, "SIGKILL"); } catch { /* già finito */ }
      if (esce) throw new Error("non scaricato: " + chiave);
      return readFileSync(dove);
    },
    async chiudi() { await m.ferma(); finti.closeAllConnections(); finti.close(); rmSync(t, { recursive: true, force: true }); },
  };
  return m;
}
