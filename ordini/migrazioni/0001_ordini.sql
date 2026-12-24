-- Schema degli ordini per D1 (SQLite). I dati personali stanno solo qui, mai nel Registro.
-- Non si modifica dopo la prima pubblicazione: i cambi vanno in un file nuovo, 0002_….sql.
CREATE TABLE ordini (
  numero INTEGER PRIMARY KEY AUTOINCREMENT,
  gettone TEXT NOT NULL UNIQUE,          -- segreto nel link che riceve il cliente
  stato TEXT NOT NULL,
  creato TEXT NOT NULL,                  -- date ISO, ora universale
  aggiornato TEXT NOT NULL,
  colpo TEXT,                            -- segno dell'ultimo cambio di stato, vedi Archivio.passa
  configurazione TEXT NOT NULL,          -- JSON già controllato: copertina, facciate, copie, consegna…
  cliente TEXT NOT NULL,                 -- JSON: nome, email, telefono, indirizzo, fattura
  totale_centesimi INTEGER NOT NULL,     -- calcolato dal server, mai preso dal browser
  consegna TEXT NOT NULL,                -- corriere | ritiro
  laurea TEXT,
  pdf_chiave TEXT,
  pdf_caricato TEXT,
  pdf_facciate INTEGER,                  -- contate dal server; NULL se il conto non è riuscito
  pdf_cancellato TEXT,
  sessione_id TEXT,                      -- pagina di pagamento aperta
  sessione_url TEXT,
  sessione_scade TEXT,
  pagamento_id TEXT,
  pagamento_fermo TEXT,                  -- attesa: metodo lento; controllo: importo strano. Non si paga di nuovo
  pagato TEXT,
  tracking TEXT
);
CREATE INDEX ordini_stato ON ordini (stato, laurea);
CREATE INDEX ordini_pdf ON ordini (pdf_caricato) WHERE pdf_cancellato IS NULL;
CREATE INDEX ordini_pagato ON ordini (pagato);

CREATE TABLE eventi (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  numero INTEGER NOT NULL REFERENCES ordini (numero),
  quando TEXT NOT NULL,
  tipo TEXT NOT NULL,                    -- per esempio: stato, email, pdf, attenzione
  nota TEXT NOT NULL
);
CREATE INDEX eventi_numero ON eventi (numero, id);

-- Invii di PDF, a pezzi. Ogni invio ha il suo file: due invii insieme non si sovrascrivono.
CREATE TABLE caricamenti (
  id TEXT PRIMARY KEY,
  numero INTEGER NOT NULL REFERENCES ordini (numero),
  chiave TEXT NOT NULL,
  invio TEXT NOT NULL,                   -- identificativo dell'invio a pezzi in R2
  peso INTEGER NOT NULL,
  creato TEXT NOT NULL,
  stato TEXT NOT NULL DEFAULT 'aperto'   -- aperto | usato | scartato
);
CREATE INDEX caricamenti_aperti ON caricamenti (stato, creato);
CREATE TABLE pezzi (
  caricamento TEXT NOT NULL REFERENCES caricamenti (id),
  n INTEGER NOT NULL,
  etag TEXT NOT NULL,
  PRIMARY KEY (caricamento, n)
);

-- Email da mandare: entrano qui insieme al cambio di stato, così non se ne perde nessuna.
CREATE TABLE posta (
  numero INTEGER NOT NULL REFERENCES ordini (numero),
  tipo TEXT NOT NULL,
  stato TEXT NOT NULL DEFAULT 'da_inviare', -- da_inviare | in_invio | inviata
  tentativi INTEGER NOT NULL DEFAULT 0,
  quando TEXT NOT NULL,
  PRIMARY KEY (numero, tipo)
);

-- Ultimo giro dei lavori giornalieri.
CREATE TABLE manutenzione (lavoro TEXT PRIMARY KEY, giorno TEXT NOT NULL);
