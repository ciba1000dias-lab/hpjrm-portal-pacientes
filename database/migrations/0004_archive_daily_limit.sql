ALTER TABLE archive_requests ADD COLUMN requested_local_date TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_archive_summary_daily
  ON archive_requests(requested_local_date)
  WHERE request_type='summary_hc' AND requested_local_date IS NOT NULL;