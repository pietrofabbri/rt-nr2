// Servizi finti per provare gli ordini senza account: D1, R2, Stripe e posta.
// Vivono in memoria: chiuso il programma, non resta niente.

import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { Archivio } from "../archivio.mjs";
import { ORIGINE } from "../index.mjs";
import { firma } from "../stripe-firma.mjs";

// La parte dell'interfaccia di D1 che usa Archivio, sopra SQLite.
export class FintoD1 {
  constructor() {
    this.sql = new DatabaseSync(":memory:");
    const cartella = new URL("../migrazioni/", import.meta.url);
    for (const f of readdirSync(cartella).sort()) this.sql.exec(readFileSync(new URL(f, cartella), "utf8"));
  }
  prepare(testo) {
    const q = this.sql.prepare(testo);
    const con = (valori) => ({
      bind: (...v) => { if (v.some((x) => x === undefined)) throw new Error("D1 non accetta undefined"); return con(v); },
      first: async () => q.get(...valori) ?? null,
      all: async () => ({ results: q.all(...valori) }),
      run: async () => { q.run(...valori); return { success: true }; },
      esegui: () => ({ results: q.all(...valori) }),
    });
    return con([]);
  }
  async batch(comandi) {
    this.sql.exec("BEGIN");
    try { const r = comandi.map((c) => c.esegui()); this.sql.exec("COMMIT"); return r; } catch (e) { this.sql.exec("ROLLBACK"); throw e; }
  }
}

const inByte = (v) => (typeof v === "string" ? new TextEncoder().encode(v) : new Uint8Array(v));

export class FintoR2 {
  constructor() { this.oggetti = new Map(); this.invii = new Map(); this.contatore = 0; this.guasto = null; }
  controlla(cosa) { if (this.guasto === cosa) throw new Error("R2 fermo: " + cosa); }
  async put(chiave, v) { this.oggetti.set(chiave, inByte(v)); }
  async head(chiave) { const b = this.oggetti.get(chiave); return b ? { key: chiave, size: b.length } : null; }
  async get(chiave) { const b = this.oggetti.get(chiave); return b ? { size: b.length, body: new Blob([b]).stream(), arrayBuffer: async () => b.slice().buffer } : null; }
  async delete(chiavi) { this.controlla("delete"); for (const c of [].concat(chiavi)) this.oggetti.delete(c); }
  async list({ prefix }) { return { objects: [...this.oggetti.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; }
  async createMultipartUpload(chiave) {
    const uploadId = `invio${++this.contatore}`;
    this.invii.set(uploadId, new Map());
    return this.resumeMultipartUpload(chiave, uploadId);
  }
  resumeMultipartUpload(chiave, uploadId) {
    const pezzi = () => { const p = this.invii.get(uploadId); if (!p) throw new Error("NoSuchUpload"); return p; };
    return {
      uploadId,
      uploadPart: async (n, v) => { const b = inByte(v), etag = `${uploadId}-${n}-${b.length}`; pezzi().set(n, { etag, b }); return { partNumber: n, etag }; },
      complete: async (parti) => {
        const p = pezzi(), byte = parti.map(({ partNumber, etag }) => { if (p.get(partNumber)?.etag !== etag) throw new Error("InvalidPart"); return p.get(partNumber).b; });
        this.oggetti.set(chiave, new Uint8Array(Buffer.concat(byte)));
        this.invii.delete(uploadId);
        return this.head(chiave);
      },
      abort: async () => { pezzi(); this.invii.delete(uploadId); },
    };
  }
}

export class FintaPosta {
  constructor() { this.inviate = []; this.guasta = false; }
  async invia(m) { if (this.guasta) throw new Error("posta ferma"); if (!this.inviate.some((x) => x.chiave === m.chiave)) this.inviate.push(m); }
  a(indirizzo) { return this.inviate.filter((m) => m.a === indirizzo); }
}

// Imita Stripe Checkout: crea la pagina di pagamento e manda la conferma firmata.
export class FintaCassa {
  constructor(sito, segreto, adesso) { Object.assign(this, { sito, segreto, adesso, sessioni: new Map(), contatore: 0, guasta: false }); }
  async crea(o) {
    if (this.guasta) throw new Error("cassa ferma");
    const id = `cs_finta_${++this.contatore}`;
    this.sessioni.set(id, { ...o, id, stato: "open", pagato: "unpaid" });
    return { id, url: `${this.sito}/finta/cassa/${id}`, scade: o.scade };
  }
  aggiorna(id) { const o = this.sessioni.get(id); if (o.stato === "open" && +new Date(o.scade) <= +this.adesso()) o.stato = "expired"; return o; }
  paga(id) { const o = this.aggiorna(id); if (o.stato !== "open") throw new Error("pagina di pagamento chiusa"); o.stato = "complete"; o.pagato = "paid"; }
  async leggi(id) {
    const o = this.aggiorna(id);
    return { id, client_reference_id: String(o.numero), metadata: { origine: ORIGINE }, status: o.stato, payment_status: o.pagato, payment_intent: o.stato === "complete" ? `pi_finto_${id}` : null, amount_total: o.totale_centesimi, currency: "eur" };
  }
  async chiudi(id) { const o = this.aggiorna(id); if (o.stato === "open") o.stato = "expired"; return o.stato === "expired" ? "scaduta" : "completa"; }
  // La conferma firmata, come la manda Stripe. Di suo racconta un pagamento riuscito.
  async evento(id, tipo = "completed", cambi = {}) {
    if (tipo === "completed" && this.aggiorna(id).stato === "open") this.paga(id);
    if (tipo === "expired") this.sessioni.get(id).stato = "expired";
    const corpo = JSON.stringify({ id: `evt_finto_${++this.contatore}`, type: "checkout.session." + tipo, data: { object: { ...(await this.leggi(id)), ...cambi } } });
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
    dati, sito, segretoHook, adesso, orologio, condizioni: null, contaFinoA: 50 * 1048576, freno: null,
    archivio: new Archivio(new FintoD1()), file: new FintoR2(), posta: new FintaPosta(),
    pagamenti: new FintaCassa(sito, segretoHook, adesso),
    laboratorio: async (r) => r.headers.get("X-Laboratorio") === "prova",
  };
}
