PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS service_catalog (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('consulta','examen','archivo','soporte')),
  active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0,1)),
  reference_time TEXT NOT NULL DEFAULT '08:00',
  schedule_mode TEXT NOT NULL DEFAULT 'date_only' CHECK (schedule_mode IN ('date_only','fixed_slots')),
  capacity_per_day INTEGER,
  public_description TEXT NOT NULL DEFAULT '',
  family_instructions TEXT NOT NULL DEFAULT '',
  preparation_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (preparation_status IN ('pending','validated','not_required')),
  sort_order INTEGER NOT NULL DEFAULT 100,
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

-- Sin nombres, fecha de nacimiento, CI, número de HC ni diagnósticos.
-- La familia conserva el código de seguimiento y acredita identidad en el hospital.
CREATE TABLE IF NOT EXISTS appointment_requests (
  id TEXT PRIMARY KEY,
  service_id TEXT NOT NULL REFERENCES service_catalog(id),
  appointment_date TEXT NOT NULL,
  reference_time TEXT NOT NULL DEFAULT '08:00',
  slot_start TEXT,
  status TEXT NOT NULL DEFAULT 'confirmed'
    CHECK (status IN ('confirmed','cancelled','completed','no_show','pending_review')),
  tracking_code_hash TEXT NOT NULL UNIQUE,
  idempotency_key TEXT NOT NULL UNIQUE,
  service_name_snapshot TEXT NOT NULL,
  instructions_snapshot TEXT NOT NULL DEFAULT '',
  preparation_status_snapshot TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_appointments_service_date
  ON appointment_requests(service_id, appointment_date, status);

-- Un único turno confirmado por horario fijo de Archivo.
CREATE UNIQUE INDEX IF NOT EXISTS idx_appointments_fixed_slot
  ON appointment_requests(service_id, appointment_date, slot_start)
  WHERE slot_start IS NOT NULL AND status='confirmed';

-- Las reglas se insertan solo cuando el hospital autorice la publicación.

 
-- Catálogo protegido de números de historia clínica conocidos por las familias.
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
