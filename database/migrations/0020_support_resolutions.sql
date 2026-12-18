ALTER TABLE support_requests ADD COLUMN due_at TEXT;

CREATE TABLE IF NOT EXISTS support_resolutions (
  id TEXT PRIMARY KEY,
  support_request_id TEXT NOT NULL UNIQUE REFERENCES support_requests(id) ON DELETE CASCADE,
  decision TEXT NOT NULL CHECK (decision IN ('family_right','not_family_right')),
  response_text TEXT NOT NULL,
  due_at TEXT NOT NULL,
  responded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  response_email_status TEXT NOT NULL DEFAULT 'pending' CHECK (response_email_status IN ('pending','sent','failed','uncertain')),
  responded_by TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_support_resolutions_email
  ON support_resolutions(response_email_status, responded_at);
