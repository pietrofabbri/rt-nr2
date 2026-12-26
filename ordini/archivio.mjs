// Accesso agli ordini in D1. Usa solo prepare/bind/first/all/run/batch, quindi in locale
// basta un finto D1 sopra SQLite (locale/finti.mjs).

const leggi = (r) => r && { ...r, configurazione: JSON.parse(r.configurazione), cliente: JSON.parse(r.cliente) };
export const PAGATI = ["pagato", "in_lavorazione", "spedito", "pronto"];
const TENTATIVI_POSTA = 24; // uno all'ora: dopo un giorno se ne occupa una persona

export class Archivio {
  constructor(db) { this.db = db; }
  q(testo, ...valori) { return this.db.prepare(testo).bind(...valori); }
  async righe(testo, ...valori) { return (await this.q(testo, ...valori).all()).results; }

  async crea(o) {
    return leggi(await this.q(
      `INSERT INTO ordini (gettone, stato, creato, aggiornato, configurazione, cliente, totale_centesimi, consegna, laurea)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      o.gettone, o.configurazione.senza_pdf ? "da_pagare" : "da_caricare", o.quando, o.quando, JSON.stringify(o.configurazione), JSON.stringify(o.cliente), o.totale, o.configurazione.consegna, o.configurazione.laurea).first());
  }

  async perGettone(g) { return leggi(await this.q("SELECT * FROM ordini WHERE gettone = ?", g).first()); }
  async perNumero(n) { return leggi(await this.q("SELECT * FROM ordini WHERE numero = ?", n).first()); }

  // Cambia stato solo se l'ordine è ancora in quello atteso: due richieste insieme non lo cambiano due volte.
  // Cambio, nota ed email da mandare entrano insieme o per niente: «colpo» dice agli altri comandi
  // che il cambio l'ha fatto proprio questa richiesta.
  async passa(numero, da, a, quando, campi = {}, posta = []) {
    const nomi = Object.keys(campi), colpo = crypto.randomUUID();
    const mio = "WHERE EXISTS (SELECT 1 FROM ordini WHERE numero = ? AND colpo = ?)";
    const [r] = await this.db.batch([
      this.q(`UPDATE ordini SET stato = ?, aggiornato = ?, colpo = ?${nomi.map((n) => `, ${n} = ?`).join("")} WHERE numero = ? AND stato = ? RETURNING numero`,
        a, quando, colpo, ...nomi.map((n) => campi[n]), numero, da),
      this.q(`INSERT INTO eventi (numero, quando, tipo, nota) SELECT ?, ?, 'stato', ? ${mio}`, numero, quando, `${da} > ${a}`, numero, colpo),
      ...posta.map((tipo) => this.q(`INSERT OR IGNORE INTO posta (numero, tipo, quando) SELECT ?, ?, ? ${mio}`, numero, tipo, quando, numero, colpo)),
    ]);
    return r.results.length > 0;
  }

  // ---- Pagina di pagamento ----
  // Mette quella nuova solo se nel frattempo non è cambiata. Restituisce quella valida, o null se l'ordine non è più da pagare.
  async fissaSessione(numero, vecchia, s) {
    await this.q("UPDATE ordini SET sessione_id = ?, sessione_url = ?, sessione_scade = ? WHERE numero = ? AND stato = 'da_pagare' AND sessione_id IS ?",
      s.id, s.url, s.scade, numero, vecchia).run();
    return (await this.q("SELECT sessione_url FROM ordini WHERE numero = ? AND stato = 'da_pagare'", numero).first())?.sessione_url || null;
  }
  async togliSessione(numero, id) {
    await this.q("UPDATE ordini SET sessione_id = NULL, sessione_url = NULL, sessione_scade = NULL, pagamento_fermo = NULL WHERE numero = ? AND stato = 'da_pagare' AND sessione_id = ?", numero, id).run();
  }
  async fermaPagamento(numero, motivo) {
    await this.q("UPDATE ordini SET pagamento_fermo = ? WHERE numero = ? AND stato = 'da_pagare'", motivo, numero).run();
  }
  // Ordini con una pagina di pagamento aperta: si chiede a Stripe com'è andata. A caso, perché con pochi posti
  // per giro quelli fermi da giorni (un bonifico, una pagina sparita) non tengano sempre fuori gli altri.
  async daRiconciliare(limite) {
    return this.righe("SELECT numero, sessione_id FROM ordini WHERE stato = 'da_pagare' AND sessione_id IS NOT NULL AND pagamento_fermo IS NOT 'controllo' ORDER BY RANDOM() LIMIT ?", limite);
  }

  // ---- Note ----
  async annota(numero, quando, tipo, nota) {
    await this.q("INSERT INTO eventi (numero, quando, tipo, nota) VALUES (?, ?, ?, ?)", numero, quando, tipo, nota).run();
  }
  async avviso(numero, quando, nota) { // lo stesso avviso si scrive una volta sola
    await this.q(`INSERT INTO eventi (numero, quando, tipo, nota) SELECT ?, ?, 'attenzione', ?
      WHERE NOT EXISTS (SELECT 1 FROM eventi WHERE numero = ? AND tipo = 'attenzione' AND nota = ?)`, numero, quando, nota, numero, nota).run();
  }
  async togliAvviso(numero, nota) { await this.q("DELETE FROM eventi WHERE numero = ? AND tipo = 'attenzione' AND nota = ?", numero, nota).run(); }
  async eventi(numero) { return this.righe("SELECT quando, tipo, nota FROM eventi WHERE numero = ? ORDER BY id", numero); }

  // ---- Invio del PDF ----
  async apriCaricamento(c) {
    await this.q("INSERT INTO caricamenti (id, numero, chiave, invio, peso, creato) VALUES (?, ?, ?, ?, ?, ?)", c.id, c.numero, c.chiave, c.invio, c.peso, c.creato).run();
  }
  async caricamento(id, numero) { return this.q("SELECT * FROM caricamenti WHERE id = ? AND numero = ?", id, numero).first(); }
  async quantiCaricamenti(numero) { return (await this.q("SELECT COUNT(*) AS n FROM caricamenti WHERE numero = ?", numero).first()).n; }
  async segnaPezzo(id, n, etag) { await this.q("INSERT OR REPLACE INTO pezzi (caricamento, n, etag) VALUES (?, ?, ?)", id, n, etag).run(); }
  async pezzi(id) { return this.righe("SELECT n, etag FROM pezzi WHERE caricamento = ? ORDER BY n", id); }
  async chiudiCaricamento(id, stato) {
    await this.db.batch([this.q("UPDATE caricamenti SET stato = ? WHERE id = ?", stato, id), this.q("DELETE FROM pezzi WHERE caricamento = ?", id)]);
  }
  // Invii mai arrivati in fondo, o finiti dopo che l'ordine aveva già un altro file.
  async caricamentiPersi(limite, quanti) {
    return this.righe(`SELECT c.*, o.pdf_chiave FROM caricamenti c JOIN ordini o ON o.numero = c.numero WHERE c.stato = 'aperto' AND c.creato <= ? ORDER BY c.creato LIMIT ?`, limite, quanti);
  }

  // ---- Laboratorio ----
  async conEventi(righe) {
    if (!righe.length) return [];
    const numeri = JSON.stringify(righe.map((r) => r.numero)); // un solo giro in archivio, quanti che siano
    const eventi = await this.righe("SELECT numero, quando, tipo, nota FROM eventi WHERE numero IN (SELECT value FROM json_each(?)) ORDER BY id", numeri);
    return righe.map((r) => ({ ...leggi(r), eventi: eventi.filter((e) => e.numero === r.numero).map(({ numero, ...e }) => e) }));
  }
  // Il lavoro da fare, in ordine di data di laurea; chi non l'ha scritta viene dopo.
  async inCorso() {
    return this.conEventi(await this.righe(`SELECT * FROM ordini WHERE stato IN (${PAGATI.map((s) => `'${s}'`)}) ORDER BY laurea IS NULL, laurea, numero LIMIT 500`));
  }
  // Tutto il resto, dal più recente: non pagati, consegnati, annullati.
  async altri(limite = 100) {
    return this.conEventi(await this.righe(`SELECT * FROM ordini WHERE stato NOT IN (${PAGATI.map((s) => `'${s}'`)}) ORDER BY numero DESC LIMIT ?`, limite));
  }
  async cerca(numero) { return this.conEventi(await this.righe("SELECT * FROM ordini WHERE numero = ?", numero)); }
  async pagatiTra(da, a) { return (await this.righe("SELECT * FROM ordini WHERE pagato >= ? AND pagato < ? ORDER BY pagato, numero", da, a)).map(leggi); }

  // ---- Pulizia ----
  async pdfCaricatiEntro(limite, quanti = 1000) {
    return (await this.righe("SELECT * FROM ordini WHERE pdf_chiave IS NOT NULL AND pdf_cancellato IS NULL AND pdf_caricato <= ? ORDER BY pdf_caricato LIMIT ?", limite, quanti)).map(leggi);
  }
  async segnaPdfCancellato(numero, quando) { await this.q("UPDATE ordini SET pdf_cancellato = ? WHERE numero = ?", quando, numero).run(); }
  async maiCaricatiEntro(limite, quanti) { return this.righe("SELECT numero FROM ordini WHERE stato = 'da_caricare' AND creato <= ? ORDER BY numero LIMIT ?", limite, quanti); }
  // Ordini mai pagati e chiusi: restano numero, copertina e prezzo, spariscono la persona e le sue note.
  async dimentica(limite) {
    return (await this.righe(`UPDATE ordini SET cliente = '{}', laurea = NULL, configurazione = json_set(configurazione, '$.note', '', '$.laurea', NULL)
      WHERE stato = 'annullato' AND pagato IS NULL AND pagamento_id IS NULL AND cliente <> '{}' AND creato <= ?
        AND NOT EXISTS (SELECT 1 FROM eventi e WHERE e.numero = ordini.numero AND e.tipo = 'attenzione' AND e.nota LIKE 'pagamento %') RETURNING numero`, limite)).length;
  }

  // ---- Posta ----
  async postaDaInviare(quando, limite) {
    return this.righe("SELECT numero, tipo FROM posta WHERE stato <> 'inviata' AND tentativi < ? AND (stato = 'da_inviare' OR quando <= ?) ORDER BY quando LIMIT ?", TENTATIVI_POSTA, quando, limite);
  }
  // Chi la prende la manda: due giri insieme non mandano la stessa email. Se il programma si ferma a metà, dopo un po' torna libera.
  async prendiPosta(numero, tipo, ora, primaDi) {
    return Boolean(await this.q(`UPDATE posta SET stato = 'in_invio', tentativi = tentativi + 1, quando = ?
      WHERE numero = ? AND tipo = ? AND (stato = 'da_inviare' OR (stato = 'in_invio' AND quando <= ?)) RETURNING numero`, ora, numero, tipo, primaDi).first());
  }
  async segnaPosta(numero, tipo, stato, ora) { await this.q("UPDATE posta SET stato = ?, quando = ? WHERE numero = ? AND tipo = ?", stato, ora, numero, tipo).run(); }

  // ---- Lavori giornalieri e copie ----
  async primaVoltaOggi(lavoro, giorno) {
    return Boolean(await this.q("INSERT INTO manutenzione (lavoro, giorno) VALUES (?, ?) ON CONFLICT (lavoro) DO UPDATE SET giorno = excluded.giorno WHERE giorno <> excluded.giorno RETURNING lavoro", lavoro, giorno).first());
  }
  dimenticaOggi(lavoro) { // non è riuscito: il giro dopo riprova
    return this.q("DELETE FROM manutenzione WHERE lavoro = ?", lavoro).run();
  }
  async avvisiDal(quando) {
    return this.righe("SELECT numero, nota FROM eventi WHERE tipo = 'attenzione' AND quando >= ? ORDER BY id LIMIT 100", quando);
  }
  async tutto() {
    const copia = {};
    for (const t of ["ordini", "eventi", "caricamenti", "pezzi", "posta"]) copia[t] = await this.righe(`SELECT * FROM ${t}`);
    return copia;
  }
  async salute() { return (await this.q("SELECT 1 AS bene").first())?.bene === 1; }
}
