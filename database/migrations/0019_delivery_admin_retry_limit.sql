-- Un único reintento manual por entrega incierta, con límite persistente.
-- La migración se aplica solo en un entorno aislado tras autorización.
ALTER TABLE operational_mail_outbox
  ADD COLUMN admin_retry_count INTEGER NOT NULL DEFAULT 0 CHECK (admin_retry_count BETWEEN 0 AND 1);
ALTER TABLE reschedule_offer_outbox
  ADD COLUMN admin_retry_count INTEGER NOT NULL DEFAULT 0 CHECK (admin_retry_count BETWEEN 0 AND 1);
ALTER TABLE operational_digest_outbox
  ADD COLUMN admin_retry_count INTEGER NOT NULL DEFAULT 0 CHECK (admin_retry_count BETWEEN 0 AND 1);
ALTER TABLE operational_alert_outbox
  ADD COLUMN admin_retry_count INTEGER NOT NULL DEFAULT 0 CHECK (admin_retry_count BETWEEN 0 AND 1);
