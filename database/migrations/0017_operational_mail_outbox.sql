-- Respuestas operacionales con plantillas cerradas e idempotencia.
-- Solo se encolan respuestas a remitentes autenticados, verificados y activos.
CREATE TABLE IF NOT EXISTS operational_mail_outbox (
  id TEXT PRIMARY KEY,
  source_message_id TEXT NOT NULL UNIQUE REFERENCES operational_inbox_messages(message_id),
  recipient_email TEXT NOT NULL,
  template_key TEXT NOT NULL CHECK (template_key IN ('received','clarification')),
  subject TEXT NOT NULL,
  text_body TEXT NOT NULL,
  html_body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued','sending','sent','failed','cancelled','uncertain')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 4),
  scheduled_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  sent_at TEXT,
  last_error_code TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_operational_mail_outbox_due
  ON operational_mail_outbox(status, scheduled_at);
