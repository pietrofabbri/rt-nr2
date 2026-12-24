// Accesso agli ordini in D1. Usa solo prepare/bind/first/all/run/batch, quindi in locale
// basta un finto D1 sopra SQLite (locale/finti.mjs).

const leggi = (r) => r && { ...r, configurazione: JSON.parse(r.configurazione), cliente: JSON.parse(r.cliente) };

export class Archivio {
  constructor(db) { this.db = db; }

  async crea(o) {
    const r = await this.db.prepare(
      `INSERT INTO ordini (gettone, stato, creato, aggiornato, configurazione, cliente, totale_centesimi, consegna, laurea)
       VALUES (?, 'da_caricare', ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
    ).bind(o.gettone, o.quando, o.quando, JSON.stringify(o.configurazione), JSON.stringify(o.cliente), o.totale, o.configurazione.consegna, o.configurazione.laurea).first();
    return leggi(r);
  }

  async perGettone(g) { return leggi(await this.db.prepare("SELECT * FROM ordini WHERE gettone = ?").bind(g).first()); }
  async perNumero(n) { return leggi(await this.db.prepare("SELECT * FROM ordini WHERE numero = ?").bind(n).first()); }

  // Cambia stato solo se l'ordine è ancora in quello atteso: due richieste insieme non lo cambiano due volte.
  async passa(numero, da, a, quando, campi = {}) {
    const nomi = Object.keys(campi);
    const r = await this.db.prepare(
      `UPDATE ordini SET stato = ?, aggiornato = ?${nomi.map((n) => `, ${n} = ?`).join("")} WHERE numero = ? AND stato = ? RETURNING numero`,
    ).bind(a, quando, ...nomi.map((n) => campi[n]), numero, da).first();
    if (!r) return false;
    await this.annota(numero, quando, "stato", `${da} > ${a}`);
    return true;
  }

  // Tiene la prima pagina di pagamento aperta. Restituisce quella valida, o null se l'ordine non è più da pagare.
  async fissaSessione(numero, sessione) {
    await this.db.prepare("UPDATE ordini SET sessione_id = ?, sessione_url = ? WHERE numero = ? AND stato = 'da_pagare' AND sessione_id IS NULL")
      .bind(sessione.id, sessione.url, numero).run();
    return (await this.db.prepare("SELECT sessione_url FROM ordini WHERE numero = ? AND stato = 'da_pagare'").bind(numero).first())?.sessione_url || null;
  }

  async aggiorna(numero, campi) {
    const nomi = Object.keys(campi);
    await this.db.prepare(`UPDATE ordini SET ${nomi.map((n) => `${n} = ?`).join(", ")} WHERE numero = ?`).bind(...nomi.map((n) => campi[n]), numero).run();
  }

  async annota(numero, quando, tipo, nota) {
    await this.db.prepare("INSERT INTO eventi (numero, quando, tipo, nota) VALUES (?, ?, ?, ?)").bind(numero, quando, tipo, nota).run();
  }

  async eventi(numero) {
    return (await this.db.prepare("SELECT quando, tipo, nota FROM eventi WHERE numero = ? ORDER BY id").bind(numero).all()).results;
  }

  // Il laboratorio lavora in ordine di data di laurea; chi non l'ha scritta viene dopo.
  async elenco() {
    return (await this.db.prepare("SELECT * FROM ordini ORDER BY laurea IS NULL, laurea, numero LIMIT 500").all()).results.map(leggi);
  }

  async pdfCaricatiEntro(limite) {
    return (await this.db.prepare("SELECT * FROM ordini WHERE pdf_chiave IS NOT NULL AND pdf_cancellato IS NULL AND pdf_caricato <= ? ORDER BY numero").bind(limite).all()).results.map(leggi);
  }
}
