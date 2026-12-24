// Collegamenti ai servizi veri: Stripe e Resend, con chiamate dirette e senza librerie.
// Le chiavi arrivano dai segreti di Cloudflare e non si scrivono mai nei messaggi di errore.

import { ORIGINE } from "./index.mjs";

const ATTESA = 15000;

export class Stripe {
  constructor(chiave, { base = "https://api.stripe.com", fetcher = fetch } = {}) { Object.assign(this, { chiave, base, fetcher: (...a) => fetcher(...a) }); }

  async chiama(metodo, via, campi) {
    const r = await this.fetcher(this.base + via, {
      method: metodo, signal: AbortSignal.timeout(ATTESA),
      headers: { Authorization: `Bearer ${this.chiave}`, ...(campi ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
      body: campi ? new URLSearchParams(campi).toString() : undefined,
    });
    const d = await r.json().catch(() => ({}));
    return { ok: r.ok, stato: r.status, dati: d };
  }

  async crea(o) {
    const r = await this.chiama("POST", "/v1/checkout/sessions", {
      mode: "payment", locale: "it", client_reference_id: String(o.numero), customer_email: o.email,
      success_url: o.successo, cancel_url: o.annulla, expires_at: String(Math.floor(new Date(o.scade) / 1000)),
      "line_items[0][quantity]": "1", "line_items[0][price_data][currency]": "eur",
      "line_items[0][price_data][unit_amount]": String(o.totale_centesimi),
      "line_items[0][price_data][product_data][name]": `Tesi rilegata, ordine ${o.numero}`,
      "metadata[origine]": ORIGINE, "payment_intent_data[metadata][ordine]": String(o.numero),
      "adaptive_pricing[enabled]": "false", // sempre in euro: un importo in un'altra valuta fermerebbe l'ordine
    });
    if (!r.ok || !r.dati.url) throw new Error(`Stripe ha risposto ${r.stato} ${r.dati.error?.code || r.dati.error?.type || ""}`);
    return { id: r.dati.id, url: r.dati.url, scade: new Date(r.dati.expires_at * 1000).toISOString() };
  }

  async leggi(id) {
    const r = await this.chiama("GET", `/v1/checkout/sessions/${encodeURIComponent(id)}`);
    if (!r.ok) throw new Error(`Stripe ha risposto ${r.stato}`);
    return r.dati;
  }

  // «scaduta» se nessuno può più pagarla; «completa» se il pagamento c'è già stato.
  async chiudi(id) {
    const r = await this.chiama("POST", `/v1/checkout/sessions/${encodeURIComponent(id)}/expire`, {});
    const s = r.ok ? r.dati : await this.leggi(id); // rifiuta se non è più aperta: si guarda com'è finita
    if (s.status === "open") throw new Error("la pagina di pagamento è ancora aperta");
    return s.status === "expired" ? "scaduta" : "completa";
  }
}

const base64 = (testo) => { let b = ""; for (const x of new TextEncoder().encode(testo)) b += String.fromCharCode(x); return btoa(b); };

export class Resend {
  constructor(chiave, mittente, rispondi, { base = "https://api.resend.com", fetcher = fetch } = {}) { Object.assign(this, { chiave, mittente, rispondi, base, fetcher: (...a) => fetcher(...a) }); }

  async invia(m) {
    const r = await this.fetcher(this.base + "/emails", {
      method: "POST", signal: AbortSignal.timeout(ATTESA),
      headers: { Authorization: `Bearer ${this.chiave}`, "Content-Type": "application/json", ...(m.chiave ? { "Idempotency-Key": m.chiave } : {}) },
      body: JSON.stringify({ from: this.mittente, to: [m.a], reply_to: this.rispondi, subject: m.oggetto, text: m.testo,
        ...(m.allegati ? { attachments: m.allegati.map((a) => ({ filename: a.nome, content: base64(a.testo), content_type: "text/plain; charset=utf-8" })) } : {}) }),
    });
    if (!r.ok) throw new Error(`Resend ha risposto ${r.status}`);
  }
}
