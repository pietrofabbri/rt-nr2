-- Schema degli ordini per D1 (SQLite). I dati personali stanno solo qui, mai nel Registro.
CREATE TABLE IF NOT EXISTS ordini (
  numero INTEGER PRIMARY KEY AUTOINCREMENT,
  gettone TEXT NOT NULL UNIQUE,          -- segreto nel link che riceve il cliente
  stato TEXT NOT NULL,
  creato TEXT NOT NULL,                  -- date ISO, ora universale
  aggiornato TEXT NOT NULL,
  configurazione TEXT NOT NULL,          -- JSON già controllato: copertina, facciate, copie, consegna…
  cliente TEXT NOT NULL,                 -- JSON: nome, email, telefono, indirizzo, fattura
  totale_centesimi INTEGER NOT NULL,     -- calcolato dal server, mai preso dal browser
  consegna TEXT NOT NULL,                -- corriere | ritiro
  laurea TEXT,
  pdf_chiave TEXT,
  pdf_caricato TEXT,
  pdf_facciate INTEGER,                  -- contate dal server; NULL se il conto non è riuscito
  pdf_cancellato TEXT,
  sessione_id TEXT,
  sessione_url TEXT,
  pagamento_id TEXT,
  tracking TEXT
);
CREATE INDEX IF NOT EXISTS ordini_stato ON ordini (stato, laurea);
CREATE INDEX IF NOT EXISTS ordini_pdf ON ordini (pdf_caricato) WHERE pdf_cancellato IS NULL;

CREATE TABLE IF NOT EXISTS eventi (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  numero INTEGER NOT NULL REFERENCES ordini (numero),
  quando TEXT NOT NULL,
  tipo TEXT NOT NULL,                    -- per esempio: stato, email, pdf, attenzione
  nota TEXT NOT NULL
);
