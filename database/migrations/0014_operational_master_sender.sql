-- Cuenta maestra autorizada para el piloto de gestión operativa.
-- La identidad técnica del mensaje se vuelve a comprobar en cada recepción
-- mediante SPF, DKIM y DMARC validados por mx.google.com.
INSERT OR IGNORE INTO operational_authorized_senders
  (sender_email, display_name, role, service_scope_json, permissions_json,
   verification_status, verified_at, active)
VALUES
  ('rodneyjauregui@gmail.com', 'Administrador principal HPJRM', 'master',
   '[]', '["read","close_service","reopen_service","set_capacity","specialist_absence","reschedule_appointments","national_calendar_update"]',
   'verified', CURRENT_TIMESTAMP, 1);
