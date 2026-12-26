// Prova completa in locale, senza account né chiavi:
//
//   node ordini/locale/server.mjs        poi apri http://localhost:8790
//
// Costruisce il sito di produzione in una cartella temporanea, lo serve come fa Cloudflare Pages
// (indirizzi senza .html, _redirects, 404.html) e ci attacca gli ordini con servizi finti.

import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { gestisci, inScadenza, ogniOra, pulizia } from "../index.mjs";
import { CSP_PANNELLO, pagina as pannello, programma } from "../pannello.mjs";
import { serviziFinti } from "./finti.mjs";

const TIPI = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".xml": "application/xml", ".txt": "text/plain; charset=utf-8" };
const scappa = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const pagina = (titolo, corpo) => new Response(`<!doctype html><html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${titolo}</title><link rel="stylesheet" href="/assets/css/site.css"><article class="testo"><h1>${titolo}</h1>${corpo}</article>`, { headers: { "Content-Type": TIPI[".html"] } });
const vaiA = (dove, stato = 303) => new Response(null, { status: stato, headers: { Location: dove } });

export function sito(cartella) {
  const regole = new Map(readFileSync(join(cartella, "_redirects"), "utf8").split("\n").filter((r) => r && !r.startsWith("#")).map((r) => { const [a, b, c] = r.split(/\s+/); return [a, [b, Number(c)]]; }));
  const intestazioni = leggiIntestazioni(join(cartella, "_headers"));
  const file = (p) => { const f = normalize(join(cartella, p)); return f.startsWith(cartella) && existsSync(f) && statSync(f).isFile() ? f : null; };
  return (url) => {
    const via = decodeURIComponent(url.pathname);
    if (regole.has(via)) { const [dove, stato] = regole.get(via); return vaiA(dove, stato); }
    if (via.endsWith(".html")) return vaiA((via.endsWith("/index.html") ? via.slice(0, -10) : via.slice(0, -5)) + url.search, 308);
    const trovato = file(via.endsWith("/") ? via + "index.html" : via) || file(via + ".html");
    const f = trovato || join(cartella, "404.html");
    return new Response(readFileSync(f), { status: trovato ? 200 : 404, headers: { "Content-Type": TIPI[extname(f)] || "application/octet-stream", ...intestazioni(via) } });
  };
}

// La parte del formato _headers di Cloudflare che usa il sito: indirizzi interi o con * in fondo.
function leggiIntestazioni(f) {
  const regole = [];
  for (const r of readFileSync(f, "utf8").split("\n")) {
    if (!r.trim() || r.startsWith("#")) continue;
    if (!/^\s/.test(r)) regole.push([r.trim(), {}]);
    else { const i = r.indexOf(":"); regole.at(-1)[1][r.slice(0, i).trim()] = r.slice(i + 1).trim(); }
  }
  return (via) => Object.assign({}, ...regole.filter(([p]) => (p.endsWith("*") ? via.startsWith(p.slice(0, -1)) : p === via)).map(([, h]) => h));
}

export async function avvia(porta = 8790) {
  const cartella = mkdtempSync(join(tmpdir(), "rilegaretesi-"));
  const build = fileURLToPath(new URL("../../strumenti/build.py", import.meta.url));
  execFileSync("python3", [build, "--produzione", "--uscita", cartella, "--api-ordini", "/api"]);
  if (!porta) porta = await new Promise((ok) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); }); }); // 0: la prima libera
  const base = `http://localhost:${porta}`;
  // Il catalogo pubblico non contiene i recapiti: le email li prendono dai dati del progetto, come il programma vero.
  const { bottega } = JSON.parse(readFileSync(new URL("../../src/data/catalogo.json", import.meta.url), "utf8"));
  const s = serviziFinti({ sito: base, dati: { ...JSON.parse(readFileSync(join(cartella, "assets/catalogo.json"), "utf8")), bottega } });
  const statico = sito(cartella);

  async function finte(r, url) {
    const [, , cosa, id] = url.pathname.split("/");
    if (cosa === "cassa" && s.pagamenti.sessioni.has(id)) {
      const o = s.pagamenti.sessioni.get(id);
      if (r.method === "POST") { await gestisci(await s.pagamenti.evento(id), s); return vaiA(o.successo); }
      if ((await s.pagamenti.leggi(id)).status !== "open") return pagina("Cassa finta", `<p>Questa pagina di pagamento è chiusa.</p><p><a href="${scappa(o.annulla)}">Torna all'ordine</a></p>`);
      return pagina("Cassa finta", `<p>Imita la pagina di pagamento. Nessun addebito.</p><p>Ordine ${o.numero}: <strong>${(o.totale_centesimi / 100).toFixed(2).replace(".", ",")} €</strong></p><form method="post"><button class="bottone">Paga per finta</button></form><p><a href="${scappa(o.annulla)}">Torna senza pagare</a></p>`);
    }
    if (cosa === "posta") return pagina("Email inviate", s.posta.inviate.map((m) => `<h2>${scappa(m.oggetto)}</h2><p>A: ${scappa(m.a)}</p><pre style="white-space:pre-wrap">${scappa(m.testo)}</pre>`).join("") || "<p>Nessuna.</p>");
    if (cosa === "laboratorio") return vaiA("/laboratorio");
    if (cosa === "avanza" && r.method === "POST") {
      s.orologio.spostamento += (Number(url.searchParams.get("giorni")) || 0) * 86400000;
      const e = await pulizia(s), scadono = await inScadenza(s);
      await ogniOra(s);
      return new Response(`PDF cancellati, ordini: ${e.cancellati.join(", ") || "nessuno"}. In scadenza: ${scadono.join(", ") || "nessuno"}.`);
    }
    return statico(url);
  }
  // In produzione qui c'è Cloudflare Access; in locale il laboratorio è sempre aperto.
  function laboratorio(via) {
    const [corpo, tipo] = via === "/laboratorio" ? [pannello, ".html"] : [programma, ".js"];
    return new Response(corpo, { headers: { "Content-Type": TIPI[tipo] + "; charset=utf-8", "Content-Security-Policy": CSP_PANNELLO } });
  }

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, base);
      const corpo = [];
      for await (const p of req) corpo.push(p);
      const r = new Request(url, { method: req.method, headers: req.headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(corpo) });
      if (url.pathname.startsWith("/api/laboratorio/")) r.headers.set("X-Laboratorio", "prova");
      const risposta = url.pathname.startsWith("/laboratorio") ? laboratorio(url.pathname) : url.pathname.startsWith("/api/") ? await gestisci(r, s) : url.pathname.startsWith("/finta/") ? await finte(r, url) : statico(url);
      res.writeHead(risposta.status, Object.fromEntries(risposta.headers));
      res.end(Buffer.from(await risposta.arrayBuffer()));
    } catch (e) { console.error(e); res.writeHead(500).end("errore"); }
  });
  await new Promise((ok) => server.listen(porta, "127.0.0.1", ok));
  return { base, servizi: s, chiudi: () => { server.closeAllConnections(); server.close(); rmSync(cartella, { recursive: true, force: true }); } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const p = await avvia(Number(process.env.PORTA) || 8790);
  console.log(`Sito: ${p.base}\nLaboratorio: ${p.base}/laboratorio\nEmail: ${p.base}/finta/posta\nCtrl+C per chiudere.`);
  process.on("SIGINT", () => { p.chiudi(); process.exit(); });
}
