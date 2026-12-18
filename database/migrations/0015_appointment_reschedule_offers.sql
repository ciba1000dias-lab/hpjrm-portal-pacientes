PRAGMA foreign_keys = ON;

-- Ofertas de reprogramación a las familias.
-- Solo conserva referencias técnicas y fechas/horas; no almacena PII.
-- La aceptación y el movimiento del turno se coordinan desde el Worker en
-- un lote D1 transaccional, con historial, auditoría y cola de notificación.

CREATE TABLE IF NOT EXISTS appointment_reschedule_offers (
  id TEXT PRIMARY KEY,
  operation_id TEXT NOT NULL REFERENCES operational_actions(id),
  appointment_id TEXT NOT NULL REFERENCES appointment_requests(id),
  token_hash TEXT NOT NULL UNIQUE,
  idempotency_key TEXT NOT NULL UNIQUE,
  previous_date TEXT NOT NULL,
  previous_time TEXT,
  proposed_date TEXT NOT NULL,
  proposed_time TEXT,
  expires_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'offered'
    CHECK (status IN ('offered','accepted','rejected','cancelled','expired')),
  accepted_at TEXT,
  decided_at TEXT,
  decision_source TEXT
    CHECK (decision_source IS NULL OR decision_source IN ('family','system','staff')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (length(token_hash) = 64),
  CHECK (length(idempotency_key) BETWEEN 16 AND 128),
  CHECK (previous_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  CHECK (proposed_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  CHECK (expires_at GLOB '????-??-??T??:??:??*'),
  CHECK (
    (status = 'offered' AND accepted_at IS NULL AND decided_at IS NULL AND decision_source IS NULL)
    OR
    (status = 'accepted' AND accepted_at IS NOT NULL AND decided_at IS NOT NULL AND decision_source IS NOT NULL)
    OR
    (status IN ('rejected','cancelled','expired') AND accepted_at IS NULL AND decided_at IS NOT NULL AND decision_source IS NOT NULL)
  )
);

-- Una sola oferta pendiente por turno. Las ofertas terminales quedan en historial.
CREATE UNIQUE INDEX IF NOT EXISTS idx_reschedule_offer_one_pending
  ON appointment_reschedule_offers(appointment_id)
  WHERE status = 'offered';

CREATE INDEX IF NOT EXISTS idx_reschedule_offer_expiry
  ON appointment_reschedule_offers(status, expires_at);

CREATE INDEX IF NOT EXISTS idx_reschedule_offer_operation
  ON appointment_reschedule_offers(operation_id, created_at);

CREATE INDEX IF NOT EXISTS idx_reschedule_offer_appointment
  ON appointment_reschedule_offers(appointment_id, created_at);

-- Impide que una oferta pendiente se acepte si el turno ya no conserva
-- la fecha/hora de origen o dejó de estar confirmado.
-- La validación definitiva se repite en la operación de decisión.
