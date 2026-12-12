-- Evita que dos solicitudes simultáneas ocupen el mismo horario fijo.
CREATE UNIQUE INDEX IF NOT EXISTS idx_appointments_fixed_slot
  ON appointment_requests(service_id, appointment_date, slot_start)
  WHERE slot_start IS NOT NULL AND status='confirmed';
