PRAGMA foreign_keys = ON;

-- Datos identificativos y de contacto cifrados a nivel de aplicación.
-- No almacenar nombres, fechas de nacimiento, direcciones, teléfonos ni correos en claro.
CREATE TABLE IF NOT EXISTS appointment_private_data (
  appointment_id TEXT PRIMARY KEY REFERENCES appointment_requests(id) ON DELETE CASCADE,
  encrypted_payload TEXT NOT NULL,
  encryption_version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Solicitudes de resumen de historia clínica: no son turnos automáticos.
-- El plazo de 15 días hábiles comienza solo al aprobar Archivo.
CREATE TABLE IF NOT EXISTS archive_requests (
  id TEXT PRIMARY KEY,
  request_type TEXT NOT NULL CHECK (request_type IN ('summary_hc','new_hc')),
  status TEXT NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review','approved','rejected','in_progress','ready_for_pickup','completed','cancelled')),
  tracking_code_hash TEXT NOT NULL UNIQUE,
  idempotency_key TEXT NOT NULL UNIQUE,
  encrypted_payload TEXT NOT NULL,
  requested_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_at TEXT,
  approved_at TEXT,
  due_date TEXT,
  decision_note_public TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_archive_requests_status
  ON archive_requests(request_type, status, requested_at);

-- Cola transaccional de comunicaciones. Los destinatarios se recuperan del bloque cifrado.
CREATE TABLE IF NOT EXISTS notification_outbox (
  id TEXT PRIMARY KEY,
  appointment_id TEXT REFERENCES appointment_requests(id) ON DELETE CASCADE,
  archive_request_id TEXT REFERENCES archive_requests(id) ON DELETE CASCADE,
  notification_type TEXT NOT NULL CHECK (notification_type IN ('confirmation','reminder','rescheduled','cancelled')),
  channel TEXT NOT NULL CHECK (channel IN ('email','telegram')),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sending','sent','failed','cancelled')),
  scheduled_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  sent_at TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  last_error_code TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ((appointment_id IS NOT NULL AND archive_request_id IS NULL) OR (appointment_id IS NULL AND archive_request_id IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_outbox_appointment_type ON notification_outbox(appointment_id,notification_type) WHERE appointment_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_outbox_archive_type ON notification_outbox(archive_request_id,notification_type) WHERE archive_request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_notification_outbox_due ON notification_outbox(status,scheduled_at);

-- Vinculación Telegram por código temporal de un solo uso.
CREATE TABLE IF NOT EXISTS telegram_link_tokens (
  token_hash TEXT PRIMARY KEY,
  chat_id TEXT,
  expires_at TEXT NOT NULL,
  linked_at TEXT,
  consumed_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_telegram_link_expiry
  ON telegram_link_tokens(expires_at);

-- Solicitudes de resumen de historia clínica: no son turnos automáticos.
-- El plazo de 15 días hábiles comienza solo al aprobar Archivo.
CREATE TABLE IF NOT EXISTS archive_requests (
  id TEXT PRIMARY KEY,
  request_type TEXT NOT NULL CHECK (request_type IN ('summary_hc','new_hc')),
  status TEXT NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review','approved','rejected','in_progress','ready_for_pickup','completed','cancelled')),
  tracking_code_hash TEXT NOT NULL UNIQUE,
  idempotency_key TEXT NOT NULL UNIQUE,
  encrypted_payload TEXT NOT NULL,
  requested_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_at TEXT,
  approved_at TEXT,
  due_date TEXT,
  decision_note_public TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_archive_requests_status
  ON archive_requests(request_type, status, requested_at);

-- Auditoría sin copiar datos personales ni contenido clínico.
CREATE TABLE IF NOT EXISTS access_audit (
  id TEXT PRIMARY KEY,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('system','staff','family')),
  actor_ref_hash TEXT,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('success','denied','failure')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_access_audit_resource
  ON access_audit(resource_type, resource_id, created_at);
