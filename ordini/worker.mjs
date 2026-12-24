// Il programma che gira su Cloudflare: serve il sito, gli ordini e il pannello del laboratorio.
// Si pubblica solo a mano, dall'Action «Pubblica il negozio». Configurazione in wrangler.toml.

import dati from "../src/data/catalogo.json" with { type: "json" };
import { gestisci, ogniOra } from "./index.mjs";
import { Archivio } from "./archivio.mjs";
import { Resend, Stripe } from "./servizi.mjs";
import { entrato } from "./accesso.mjs";
import { CSP_PANNELLO, pagina, programma } from "./pannello.mjs";

const NECESSARI = ["DB", "FILE", "SITO", "MITTENTE", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "RESEND_API_KEY"];

// Che cosa manca perché gli ordini funzionino. Soldi veri solo in produzione, e in produzione mai pagamenti finti.
export function mancanze(env) {
  const m = NECESSARI.filter((n) => !env[n]);
  const vera = /^[a-z]+_live_/.test(env.STRIPE_SECRET_KEY || "");
  if (env.STRIPE_SECRET_KEY && vera !== (env.AMBIENTE === "produzione")) m.push(vera ? "chiave Stripe di prova (questa è vera)" : "chiave Stripe vera (questa è di prova)");
  return m;
}

function protetto(env) {
  return (r) => entrato(r, { squadra: env.ACCESS_SQUADRA, applicazione: env.ACCESS_APPLICAZIONE, adesso: () => new Date() });
}

async function condizioni(env) { // presenti solo quando le pagine legali sono approvate e pubblicate
  if (!dati.legali?.approvate) return null;
  const r = await env.ASSETS.fetch(new Request("https://sito/condizioni-di-vendita.txt"));
  if (!r.ok) throw new Error("condizioni di vendita non trovate");
  return r.text();
}

export async function servizi(env) {
  return {
    dati, sito: env.SITO, segretoHook: env.STRIPE_WEBHOOK_SECRET, adesso: () => new Date(),
    archivio: new Archivio(env.DB), file: env.FILE, condizioni: await condizioni(env),
    pagamenti: new Stripe(env.STRIPE_SECRET_KEY, { base: env.STRIPE_INDIRIZZO }),
    posta: new Resend(env.RESEND_API_KEY, env.MITTENTE, dati.bottega.email, { base: env.RESEND_INDIRIZZO }),
    laboratorio: protetto(env),
    chiuso: Boolean(env.ORDINI_CHIUSI), // interruttore: qualunque valore sospende gli ordini nuovi
    contaFinoA: (Number(env.CONTA_FACCIATE_FINO_A_MB) || 0) * 1048576,
    freno: env.FRENO && (async (r) => (await env.FRENO.limit({ key: r.headers.get("CF-Connecting-IP") || "ignoto" })).success),
  };
}

const testo = (corpo, stato, tipo = "text/plain") => new Response(corpo, { status: stato, headers: {
  "Content-Type": tipo + "; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex",
  "Referrer-Policy": "no-referrer", "Content-Security-Policy": CSP_PANNELLO } });

export default {
  async fetch(r, env) {
    const via = new URL(r.url).pathname;
    if (via === "/laboratorio" || via.startsWith("/laboratorio/")) {
      if (!(await protetto(env)(r))) return testo("Accesso riservato al laboratorio.", 403);
      if (via === "/laboratorio") return testo(pagina, 200, "text/html");
      if (via === "/laboratorio/pannello.js") return testo(programma, 200, "text/javascript");
      return testo("Indirizzo inesistente.", 404);
    }
    if (via.startsWith("/api/")) {
      const m = mancanze(env);
      if (m.length) {
        console.error("ordini non attivi, manca:", m.join(", "));
        return Response.json({ errore: "Gli ordini dal sito non sono ancora attivi. Chiamaci allo 0532 208932." }, { status: 503, headers: { "Cache-Control": "no-store" } });
      }
      return gestisci(r, await servizi(env));
    }
    return env.ASSETS.fetch(r);
  },
  async scheduled(evento, env) {
    const m = mancanze(env);
    if (m.length) return console.error("lavori di ogni ora fermi, manca:", m.join(", "));
    const errori = await ogniOra(await servizi(env));
    if (errori.length) throw new Error("lavori non riusciti: " + errori.join(", ")); // così Cloudflare segna il giro come fallito
  },
};
