CREATE TABLE IF NOT EXISTS family_hc_catalog (
  hc_number_hash TEXT PRIMARY KEY,
  encrypted_hc_number TEXT NOT NULL,
  first_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS family_hc_catalog_sources (
  id TEXT PRIMARY KEY,
  hc_number_hash TEXT NOT NULL REFERENCES family_hc_catalog(hc_number_hash) ON DELETE CASCADE,
  source_type TEXT NOT NULL CHECK (source_type IN ('appointment','archive_summary')),
  source_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(hc_number_hash, source_type, source_id)
);

CREATE INDEX IF NOT EXISTS idx_family_hc_catalog_sources_created
  ON family_hc_catalog_sources(created_at);
