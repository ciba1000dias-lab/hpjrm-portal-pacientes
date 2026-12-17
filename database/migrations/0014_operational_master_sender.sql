-- La cuenta maestra queda preinscrita, pero NO activada.
-- La verificación de titularidad se completará mediante un procedimiento
-- independiente antes de conceder autoridad operativa.
INSERT OR IGNORE INTO operational_authorized_senders
  (sender_email, display_name, role, service_scope_json, permissions_json,
   verification_status, verified_at, active)
VALUES
  ('rodneyjauregui@gmail.com', 'Administrador principal HPJRM', 'master',
   '[]', '["read","close_service","reopen_service","set_capacity","specialist_absence","reschedule_appointments","national_calendar_update"]',
   'pending', NULL, 0);
