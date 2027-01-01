-- Visite aggregate e anonime: solo totali giornalieri per pagina e provenienza.
-- Nessun IP, nessun identificativo, nessun cookie.
CREATE TABLE pageviews_daily (
  day     TEXT NOT NULL,              -- YYYY-MM-DD (UTC)
  path    TEXT NOT NULL,              -- rotta normalizzata (es. /play/klondike)
  source  TEXT NOT NULL CHECK (source IN ('search', 'social', 'direct', 'internal', 'other')),
  views   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, path, source)
);
