-- Public booking switch managed in D1 so production activation does not require replacing Worker secret bindings.
CREATE TABLE IF NOT EXISTS portal_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT OR IGNORE INTO portal_settings (key, value)
VALUES ('public_booking_enabled', 'false');
