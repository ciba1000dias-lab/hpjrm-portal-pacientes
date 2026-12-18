-- Verificación independiente de control del buzón.
-- La migración solo define estructura; no activa remitentes ni verifica identidades.
CREATE TABLE IF NOT EXISTS operational_sender_challenges (
  id TEXT PRIMARY KEY,
  sender_email TEXT NOT NULL COLLATE NOCASE,
  challenge_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','verified','expired','revoked','locked')),
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  verified_at TEXT,
  verified_message_id TEXT,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_sender_challenges_pending
  ON operational_sender_challenges(sender_email, status, expires_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_sender_challenge_message
  ON operational_sender_challenges(verified_message_id)
  WHERE verified_message_id IS NOT NULL;
