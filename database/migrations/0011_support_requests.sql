CREATE TABLE IF NOT EXISTS support_requests (
  id TEXT PRIMARY KEY,
  request_type TEXT NOT NULL CHECK (request_type IN ('information','complaint','suggestion','recognition','incident','contact','satisfaction')),
  status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received','under_review','answered','closed')),
  tracking_code_hash TEXT NOT NULL UNIQUE,
  idempotency_key TEXT NOT NULL UNIQUE,
  encrypted_payload TEXT NOT NULL,
  email_status TEXT NOT NULL DEFAULT 'pending' CHECK (email_status IN ('pending','sent','failed')),
  requested_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_support_requests_status ON support_requests(status, requested_at);
