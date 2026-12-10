-- HPJRM en línea · esquema inicial de referencia (SQLite)
-- No contiene datos reales. No desplegar con datos de pacientes sin autorización institucional.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS service_catalog (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('consulta','examen','archivo','soporte')),
  active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0,1)),
  reference_time TEXT NOT NULL DEFAULT '08:00',
  capacity_per_day INTEGER,
  schedule_mode TEXT NOT NULL DEFAULT 'date_only'
    CHECK (schedule_mode IN ('date_only','fixed_slots')),
  public_description TEXT NOT NULL DEFAULT '',
  family_instructions TEXT NOT NULL DEFAULT '',
  preparation_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (preparation_status IN ('pending','validated','not_required')),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS service_schedule_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  service_id TEXT NOT NULL REFERENCES service_catalog(id),
  weekday INTEGER NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  capacity INTEGER NOT NULL CHECK (capacity > 0),
  starts_on TEXT NOT NULL,
  ends_on TEXT,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  CHECK (ends_on IS NULL OR ends_on >= starts_on)
);

CREATE TABLE IF NOT EXISTS service_closures (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  service_id TEXT NOT NULL REFERENCES service_catalog(id),
  closed_date TEXT NOT NULL,
  reason_public TEXT NOT NULL DEFAULT '',
  UNIQUE(service_id, closed_date)
);

-- Solo se guardan los datos mínimos necesarios para tramitar el turno.
-- No incluir número de CI, historia clínica, diagnóstico ni resultados de exámenes.
CREATE TABLE IF NOT EXISTS appointment_requests (
  id TEXT PRIMARY KEY,
  service_id TEXT NOT NULL REFERENCES service_catalog(id),
  child_full_name TEXT NOT NULL,
  child_birth_date TEXT NOT NULL,
  guardian_full_name TEXT NOT NULL,
  appointment_date TEXT NOT NULL,
  reference_time TEXT NOT NULL DEFAULT '08:00',
  slot_start TEXT,
  status TEXT NOT NULL DEFAULT 'confirmed'
    CHECK (status IN ('confirmed','cancelled','completed','no_show','pending_review')),
  tracking_code_hash TEXT NOT NULL UNIQUE,
  idempotency_key TEXT NOT NULL UNIQUE,
  service_name_snapshot TEXT NOT NULL,
  instructions_snapshot TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_appointments_service_date
  ON appointment_requests(service_id, appointment_date, status);

CREATE TABLE IF NOT EXISTS support_requests (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL CHECK (category IN (
    'information','complaint','suggestion','recognition',
    'service_problem','contact_request','satisfaction'
  )),
  message TEXT NOT NULL,
  tracking_code_hash TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'received'
    CHECK (status IN ('received','in_review','answered','closed')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- No insertar datos identificables en este repositorio.
