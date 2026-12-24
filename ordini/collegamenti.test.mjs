// node --test ordini/collegamenti.test.mjs
// Accesso al laboratorio, chiamate a Stripe e Resend, controlli di avvio, preparazione di Cloudflare. Nessuna rete.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { entrato } from "./accesso.mjs";
import { Resend, Stripe } from "./servizi.mjs";
import { mancanze } from "./worker.mjs";
import { pagina, programma } from "./pannello.mjs";

const SQUADRA = "prova.cloudflareaccess.com", AUD = "a".repeat(64), ORA = 1800000000;
const b64 = (x) => Buffer.from(typeof x === "string" ? x : JSON.stringify(x)).toString("base64url");
const coppia = () => crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);

test("laboratorio: entra solo chi ha un lasciapassare di Access valido per questa applicazione", async () => {
  const buona = await coppia(), altra = await coppia();
  const pubblica = { ...(await crypto.subtle.exportKey("jwk", buona.publicKey)), kid: "k1" };
  let richieste = 0;
  const fetcher = async (u) => { richieste++; assert.equal(u, `https://${SQUADRA}/cdn-cgi/access/certs`); return Response.json({ keys: [pubblica] }); };
  const lascia = async ({ testa = {}, corpo = {}, chiave = buona.privateKey } = {}) => {
    const t = `${b64({ alg: "RS256", kid: "k1", ...testa })}.${b64({ iss: `https://${SQUADRA}`, aud: [AUD], exp: ORA + 60, nbf: ORA - 60, email: "x@example.com", ...corpo })}`;
    return `${t}.${Buffer.from(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", chiave, new TextEncoder().encode(t))).toString("base64url")}`;
  };
  const prova = (gettone, cambi = {}) => entrato(new Request("https://x.it/laboratorio", { headers: gettone ? { "Cf-Access-Jwt-Assertion": gettone } : {} }), { squadra: SQUADRA, applicazione: AUD, adesso: () => new Date(ORA * 1000), fetcher, ...cambi });
  const valido = await lascia();
  assert.equal(await prova(valido), true);
  assert.equal(await prova(valido), true);
  assert.equal(richieste, 1, "le chiavi si chiedono una volta");
  const no = {
    "niente": null, "rumore": "a.b.c", "firma di un altro": await lascia({ chiave: altra.privateKey }),
    "senza firma": (await lascia({ testa: { alg: "none" } })).replace(/[^.]+$/, ""), "alg none": await lascia({ testa: { alg: "none" } }), "HS256": await lascia({ testa: { alg: "HS256" } }),
    "scaduto": await lascia({ corpo: { exp: ORA - 1 } }), "senza scadenza": await lascia({ corpo: { exp: undefined } }),
    "altra applicazione": await lascia({ corpo: { aud: ["b".repeat(64)] } }), "altra squadra": await lascia({ corpo: { iss: "https://altro.cloudflareaccess.com" } }),
    "chiave ignota": await lascia({ testa: { kid: "k9" } }), "futuro": await lascia({ corpo: { nbf: ORA + 3600 } }),
  };
  for (const [nome, g] of Object.entries(no)) assert.equal(await prova(g), false, nome);
  for (const cambi of [{ squadra: "" }, { squadra: undefined }, { applicazione: "" }, { squadra: "cattivo.example/?x=.cloudflareaccess.com" }]) assert.equal(await prova(valido, cambi), false, JSON.stringify(cambi));
  assert.equal(await prova(valido, { squadra: "guasta.cloudflareaccess.com", fetcher: async () => { throw new Error("rete"); } }), false);
});

test("Stripe: errori senza segreti, chiusura della pagina", async () => {
  const risposte = [];
  const s = new Stripe("sk_test_segreta", { fetcher: async (u, o) => { const [stato, d] = risposte.shift(); assert.ok(o.signal); return Response.json(d, { status: stato }); } });
  const o = { numero: 7, email: "c@example.com", totale_centesimi: 100, successo: "https://x.it/ordine#a", annulla: "https://x.it/ordine#a", scade: "2027-01-15T10:00:00.000Z" };
  risposte.push([401, { error: { type: "invalid_request_error", message: "Invalid API Key provided: sk_test_segreta" } }]);
  await assert.rejects(s.crea(o), (e) => /401/.test(e.message) && !/segreta/.test(e.message));
  risposte.push([200, { id: "cs_1", url: "https://checkout.stripe.com/x", expires_at: 1800007200 }]);
  assert.deepEqual(await s.crea(o), { id: "cs_1", url: "https://checkout.stripe.com/x", scade: "2027-01-15T10:00:00.000Z" });
  risposte.push([200, { status: "expired" }]);
  assert.equal(await s.chiudi("cs_1"), "scaduta");
  risposte.push([400, {}], [200, { status: "complete" }]);
  assert.equal(await s.chiudi("cs_1"), "completa");
  risposte.push([400, {}], [200, { status: "expired" }]);
  assert.equal(await s.chiudi("cs_1"), "scaduta");
  risposte.push([500, {}], [200, { status: "open" }]);
  await assert.rejects(s.chiudi("cs_1"), /ancora aperta/);
});

test("Resend: allegato, chiave contro i doppioni, errori senza segreti", async () => {
  let visto, stato = 200;
  const r = new Resend("re_segreta", "rilegaretesi <ordini@example.com>", "info@example.com", { fetcher: async (u, o) => { visto = { u, ...o, corpo: JSON.parse(o.body) }; return Response.json({}, { status: stato }); } });
  await r.invia({ a: "c@example.com", oggetto: "Prova", testo: "Ciao", chiave: "ordine-1-pagato", allegati: [{ nome: "c.txt", testo: "è così" }] });
  assert.equal(visto.u, "https://api.resend.com/emails");
  assert.equal(visto.headers["Idempotency-Key"], "ordine-1-pagato");
  assert.equal(Buffer.from(visto.corpo.attachments[0].content, "base64").toString(), "è così");
  assert.deepEqual([visto.corpo.to, visto.corpo.reply_to], [["c@example.com"], "info@example.com"]);
  stato = 403;
  await assert.rejects(r.invia({ a: "c@example.com", oggetto: "x", testo: "x" }), (e) => /403/.test(e.message) && !/segreta/.test(e.message));
});

test("avvio: senza chiavi, o con le chiavi dell'ambiente sbagliato, gli ordini restano chiusi", () => {
  const pieno = { AMBIENTE: "prova", DB: {}, FILE: {}, SITO: "x", MITTENTE: "x", STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "x", RESEND_API_KEY: "x" };
  assert.deepEqual(mancanze(pieno), []);
  assert.deepEqual(mancanze({ ...pieno, STRIPE_WEBHOOK_SECRET: "" }), ["STRIPE_WEBHOOK_SECRET"]);
  assert.equal(mancanze({ ...pieno, STRIPE_SECRET_KEY: "rk_live_x" }).length, 1);
  assert.equal(mancanze({ ...pieno, AMBIENTE: "produzione" }).length, 1);
  assert.deepEqual(mancanze({ ...pieno, AMBIENTE: "produzione", STRIPE_SECRET_KEY: "rk_live_x" }), []);
});

test("pannello: niente HTML costruito con i dati dei clienti", () => {
  assert.ok(!/innerHTML|insertAdjacentHTML|document\.write/.test(programma));
  assert.ok(!/<script>(?!<)/.test(pagina));
  new Function(programma); // si legge senza errori
});

test("preparazione di Cloudflare: crea quello che manca, una volta sola", () => {
  const t = mkdtempSync(join(tmpdir(), "cf-")), radice = fileURLToPath(new URL("../", import.meta.url));
  try {
    for (const f of ["strumenti/prepara_cloudflare.py", "ordini/wrangler.toml"]) { mkdirSync(join(t, f, ".."), { recursive: true }); cpSync(join(radice, f), join(t, f)); }
    // Un wrangler finto che ricorda in un file che cosa esiste
    const finto = join(t, "wrangler");
    writeFileSync(finto, `#!${process.execPath}
const fs = require("fs"), a = process.argv.slice(2), f = ${JSON.stringify(join(t, "stato.json"))};
const s = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f)) : { d1: [], r2: [], regole: [], chiamate: [] };
s.chiamate.push(a.join(" "));
const via = a.slice(0, 2).join(" ") === "d1 list" ? () => console.log("avviso\\n" + JSON.stringify(s.d1)) : a[1] === "create" ? () => s.d1.push({ name: a[2], uuid: "11111111-2222-3333-4444-555555555555" })
  : a[2] === "info" ? () => { if (!s.r2.includes(a[3])) process.exitCode = 1; } : a[2] === "create" ? () => s.r2.push(a[3]) : a[3] === "list" ? () => console.log(s.regole.join("\\n")) : () => s.regole.push(a[5]);
via(); fs.writeFileSync(f, JSON.stringify(s));`);
    chmodSync(finto, 0o755);
    const api = join(t, "api/accounts/conto/workers"); mkdirSync(api, { recursive: true });
    writeFileSync(join(api, "subdomain"), JSON.stringify({ result: { subdomain: "bottega" } }));
    const lancia = (ambiente, altro = {}) => spawnSync("python3", [join(t, "strumenti/prepara_cloudflare.py"), ambiente], { encoding: "utf8", env: { ...process.env, WRANGLER: finto, CLOUDFLARE_INDIRIZZO: "file://" + join(t, "api"), CLOUDFLARE_ACCOUNT_ID: "conto", CLOUDFLARE_API_TOKEN: "x", ...altro } });
    for (let i = 0; i < 2; i++) { const r = lancia("prova"); assert.equal(r.status, 0, r.stderr); }
    const { chiamate } = JSON.parse(readFileSync(join(t, "stato.json"), "utf8")), fatte = (inizio) => chiamate.filter((c) => c.startsWith(inizio));
    assert.deepEqual(fatte("d1 create"), ["d1 create rilegaretesi-prova --jurisdiction eu"]);
    assert.equal(fatte("r2 bucket create").length, 1);
    assert.deepEqual(fatte("r2 bucket lifecycle add"), ["r2 bucket lifecycle add rilegaretesi-prova scadenza-tesi tesi/ --expire-days 31 --force --jurisdiction eu", "r2 bucket lifecycle add rilegaretesi-prova scadenza-copie copie/ --expire-days 16 --force --jurisdiction eu"]);
    assert.equal(lancia("altro").status, 1);
    assert.equal(lancia("produzione", { RT_SITO: "https://x.it/" }).status, 1);
    assert.equal(lancia("produzione").status, 0);
    const toml = readFileSync(join(t, "ordini/wrangler.toml"), "utf8");
    assert.match(toml, /https:\/\/rilegaretesi-prova\.bottega\.workers\.dev/);
    assert.match(toml, /SITO = "https:\/\/rilegaretesi\.it"/);
    assert.ok(!/__[A-Z][A-Za-z0-9_]*__/.test(toml.replace("(__COSI__)", "")), "restano segni da riempire");
  } finally { rmSync(t, { recursive: true, force: true }); }
});
