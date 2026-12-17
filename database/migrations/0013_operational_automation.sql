PRAGMA foreign_keys = ON;

-- Preparación del agente operativo. Esta migración crea estructura, no activa
-- procesamiento ni modifica agendas existentes.

CREATE TABLE IF NOT EXISTS operational_authorized_senders (
  sender_email TEXT PRIMARY KEY COLLATE NOCASE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('master','service_responsible')),
  service_scope_json TEXT NOT NULL DEFAULT '[]',
  permissions_json TEXT NOT NULL DEFAULT '[]',
  verification_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (verification_status IN ('pending','verified','rejected')),
  verified_at TEXT,
  active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at TEXT
);

CREATE TABLE IF NOT EXISTS operational_inbox_messages (
  message_id TEXT PRIMARY KEY,
  thread_id TEXT,
  sender_email TEXT NOT NULL COLLATE NOCASE,
  sender_authentication TEXT NOT NULL DEFAULT 'unknown'
    CHECK (sender_authentication IN ('verified','rejected','unknown')),
  received_at TEXT NOT NULL,
  message_hash TEXT NOT NULL,
  processing_status TEXT NOT NULL DEFAULT 'received'
    CHECK (processing_status IN (
      'received','duplicate','unauthorized','needs_clarification',
      'simulated','executed','failed','ignored'
    )),
  intent TEXT,
  service_id TEXT,
  date_from TEXT,
  date_to TEXT,
  confidence INTEGER CHECK (confidence BETWEEN 0 AND 100),
  interpretation_json TEXT,
  error_code TEXT,
  processed_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_operational_inbox_status
  ON operational_inbox_messages(processing_status, received_at);
CREATE INDEX IF NOT EXISTS idx_operational_inbox_sender
  ON operational_inbox_messages(sender_email, received_at);

CREATE TABLE IF NOT EXISTS operational_actions (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL REFERENCES operational_inbox_messages(message_id),
  action_type TEXT NOT NULL CHECK (action_type IN (
    'close_service','reopen_service','set_capacity','specialist_absence',
    'reschedule_appointments','national_calendar_update'
  )),
  service_id TEXT,
  parameters_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'simulated'
    CHECK (status IN (
      'simulated','ready','needs_clarification','executed','failed','rejected'
    )),
  idempotency_key TEXT NOT NULL UNIQUE,
  result_summary TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  executed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_operational_actions_status
  ON operational_actions(status, created_at);
CREATE INDEX IF NOT EXISTS idx_operational_actions_service
  ON operational_actions(service_id, created_at);

CREATE TABLE IF NOT EXISTS operational_audit (
  id TEXT PRIMARY KEY,
  message_id TEXT REFERENCES operational_inbox_messages(message_id),
  action_id TEXT REFERENCES operational_actions(id),
  actor_type TEXT NOT NULL CHECK (actor_type IN ('system','master','authorized_sender')),
  actor_ref TEXT,
  event_type TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_operational_audit_message
  ON operational_audit(message_id, created_at);
CREATE INDEX IF NOT EXISTS idx_operational_audit_action
  ON operational_audit(action_id, created_at);

-- Calendario nacional: una efeméride no cierra agendas salvo que
-- blocks_all_services=1. Los cierres específicos siguen en service_closures.
CREATE TABLE IF NOT EXISTS institutional_calendar (
  calendar_date TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  calendar_type TEXT NOT NULL
    CHECK (calendar_type IN ('public_holiday','commemorative','institutional')),
  blocks_all_services INTEGER NOT NULL DEFAULT 0
    CHECK (blocks_all_services IN (0,1)),
  source_note TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Historial de movimientos de turnos. El turno conserva su identidad y
-- código de seguimiento; la fecha/hora vigente permanece en appointment_requests.
CREATE TABLE IF NOT EXISTS appointment_reschedule_history (
  id TEXT PRIMARY KEY,
  operation_id TEXT NOT NULL REFERENCES operational_actions(id),
  appointment_id TEXT NOT NULL REFERENCES appointment_requests(id),
  previous_date TEXT NOT NULL,
  previous_time TEXT,
  new_date TEXT NOT NULL,
  new_time TEXT,
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(operation_id, appointment_id)
);
CREATE INDEX IF NOT EXISTS idx_reschedule_history_appointment
  ON appointment_reschedule_history(appointment_id, created_at);

-- Permitir más de una reprogramación durante la vida de un turno sin
-- duplicar eventos de confirmación, recordatorio o cancelación.
ALTER TABLE notification_outbox ADD COLUMN event_key TEXT;
ALTER TABLE notification_outbox ADD COLUMN previous_appointment_date TEXT;
ALTER TABLE notification_outbox ADD COLUMN previous_reference_time TEXT;

DROP INDEX IF EXISTS idx_outbox_appointment_type;
CREATE UNIQUE INDEX IF NOT EXISTS idx_outbox_appointment_non_reschedule
  ON notification_outbox(appointment_id, notification_type)
  WHERE appointment_id IS NOT NULL AND notification_type <> 'rescheduled';
CREATE UNIQUE INDEX IF NOT EXISTS idx_outbox_event_key
  ON notification_outbox(event_key) WHERE event_key IS NOT NULL;
