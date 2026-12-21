-- Schema v1 (specifica, § Schema database D1).
-- Prezzi in centesimi di euro, date in ISO 8601 (UTC).

CREATE TABLE cards (
  id TEXT PRIMARY KEY,                        -- LC-000123
  name_fr TEXT, name_en TEXT, name_original TEXT,
  game TEXT NOT NULL DEFAULT 'pokemon',       -- pokemon | yugioh | altro
  set_name TEXT, set_code TEXT, number TEXT,
  language TEXT NOT NULL,                     -- fr | en | ja | zh-hans | ...
  rarity TEXT, finish TEXT,                   -- holo | reverse | full_art | ...
  illustrator TEXT,
  grading_company TEXT, grade TEXT, cert_number TEXT,
  condition TEXT NOT NULL,                    -- mint | near_mint | excellent | good | played
  defects TEXT,                               -- testo libero, finisce nella descrizione
  min_price_cents INTEGER,                    -- sotto questo prezzo non si vende
  status TEXT NOT NULL DEFAULT 'draft',       -- draft | available | reserved | sold | shipped
  notes TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);

CREATE TABLE photos (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  r2_key TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE listings (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,                     -- vinted | cardmarket | delcampe
  language TEXT NOT NULL,                     -- lingua del testo
  title TEXT NOT NULL, description TEXT NOT NULL, hashtags TEXT,
  price_cents INTEGER NOT NULL,
  url TEXT,                                   -- incollato dall'utente dopo la pubblicazione
  status TEXT NOT NULL DEFAULT 'draft',       -- draft | live | to_remove | removed
  published_at TEXT, removed_at TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  UNIQUE (card_id, platform)
);

CREATE TABLE sales (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL UNIQUE REFERENCES cards(id),
  platform TEXT NOT NULL,
  price_cents INTEGER NOT NULL,
  fees_cents INTEGER, shipping_cents INTEGER,
  sold_at TEXT NOT NULL,
  shipping_status TEXT NOT NULL DEFAULT 'to_ship',  -- to_ship | shipped | delivered
  tracking TEXT
);

CREATE TABLE agent_runs (
  id TEXT PRIMARY KEY,
  agent TEXT NOT NULL,                        -- annunci | catalogo | prezzi | report
  card_id TEXT,
  input_json TEXT NOT NULL, output_json TEXT,
  capability TEXT, provider TEXT, model TEXT,
  ok INTEGER NOT NULL, error TEXT, ms INTEGER,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_cards_status ON cards(status);
CREATE INDEX idx_listings_status ON listings(status);
-- Non nella specifica: evita di leggere tutta la tabella foto per ogni carta.
CREATE INDEX idx_photos_card ON photos(card_id, position);
