// Servizi finti per provare gli ordini senza account: D1, R2, Stripe e posta.
// Vivono in memoria: chiuso il programma, non resta niente.

import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { Archivio } from "../archivio.mjs";
import { firma } from "../stripe-firma.mjs";

// La parte dell'interfaccia di D1 che usa Archivio, sopra SQLite.
export class FintoD1 {
  constructor() {
    this.sql = new DatabaseSync(":memory:");
    this.sql.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  }
  prepare(testo) {
    const q = this.sql.prepare(testo);
    const con = (valori) => ({
      bind: (...v) => con(v),
      first: async () => q.get(...valori) ?? null,
      all: async () => ({ results: q.all(...valori) }),
      run: async () => { q.run(...valori); return { success: true }; },
    });
    return con([]);
  }
}

export class FintoR2 {
  constructor() { this.oggetti = new Map(); }
  async put(chiave, byte) { this.oggetti.set(chiave, byte); }
  async get(chiave) { const b = this.oggetti.get(chiave); return b ? { body: new Blob([b]).stream() } : null; }
  async delete(chiave) { this.oggetti.delete(chiave); }
}

export class FintaPosta {
  constructor() { this.inviate = []; this.guasta = false; }
  async invia(m) { if (this.guasta) throw new Error("posta ferma"); this.inviate.push(m); }
}

// Imita Stripe Checkout: crea la pagina di pagamento e manda la conferma firmata.
export class FintaCassa {
  constructor(sito, segreto, adesso) { Object.assign(this, { sito, segreto, adesso, sessioni: new Map(), contatore: 0 }); }
  async creaSessione(o) {
    const id = `cs_finta_${++this.contatore}`;
    this.sessioni.set(id, { ...o, id });
    return { id, url: `${this.sito}/finta/cassa/${id}` };
  }
  async evento(id, tipo = "checkout.session.completed", cambi = {}) {
    const o = this.sessioni.get(id);
    const corpo = JSON.stringify({
      id: `evt_finto_${++this.contatore}`, type: tipo,
      data: { object: { id, client_reference_id: String(o.numero), payment_status: "paid", payment_intent: `pi_finto_${id}`, amount_total: o.totale_centesimi, currency: "eur", ...cambi } },
    });
    return new Request(`${this.sito}/api/stripe-hook`, {
      method: "POST", body: corpo,
      headers: { "Stripe-Signature": await firma(corpo, this.segreto, Math.floor(this.adesso().getTime() / 1000)) },
    });
  }
}

export function serviziFinti({ sito = "http://localhost:8790", dati }) {
  const orologio = { spostamento: 0 };
  const adesso = () => new Date(Date.now() + orologio.spostamento);
  const segretoHook = "segreto-di-prova";
  return {
    dati, sito, segretoHook, adesso, orologio,
    archivio: new Archivio(new FintoD1()), file: new FintoR2(), posta: new FintaPosta(),
    pagamenti: new FintaCassa(sito, segretoHook, adesso),
    laboratorio: async (r) => r.headers.get("X-Laboratorio") === "prova",
  };
}
