-- Security batch (2026-12-14): TOTP two-factor auth + rotating
-- refresh tokens. Apply AFTER 0023 and BEFORE deploying the Worker
-- that uses it: login/register select the totp_* columns and every
-- session issuance inserts into refresh_tokens, so a Worker-first
-- deploy breaks sign-in instead of degrading. ALTER TABLE ADD
-- COLUMN is not idempotent in SQLite; check
-- PRAGMA table_info(users) before re-applying by hand.
--
-- TOTP columns on users:
--   totp_secret_enc        AES-GCM ciphertext of the base32 secret,
--                          key derived from the Worker signing
--                          secret (see src/totp.ts). A D1 dump alone
--                          does not reveal secrets; rotating the
--                          signing secret invalidates them and users
--                          re-enroll. NULL = 2FA off.
--   totp_enabled_at        when enrollment was confirmed.
--   totp_last_counter      highest TOTP counter already accepted;
--                          a code at or below it is a replay and is
--                          rejected even inside its validity window.
--   totp_pending_secret_enc / totp_pending_expires_at
--                          enrollment in progress (10 minutes). The
--                          pending secret never authenticates a
--                          login; only the verify step promotes it.
ALTER TABLE users ADD COLUMN totp_secret_enc TEXT;
ALTER TABLE users ADD COLUMN totp_enabled_at INTEGER;
ALTER TABLE users ADD COLUMN totp_last_counter INTEGER NOT NULL DEFAULT -1;
ALTER TABLE users ADD COLUMN totp_pending_secret_enc TEXT;
ALTER TABLE users ADD COLUMN totp_pending_expires_at INTEGER;

-- Refresh tokens: opaque dxr_... strings, only the SHA-256 hash is
-- stored. One row per issued token; rotation marks the old row
-- rotated_at + replaced_by_id and inserts a successor in the same
-- family_id. Presenting an already-rotated token after a short
-- grace window is treated as theft and revokes the whole family.
-- token_version snapshots users.token_version at issuance so a
-- password change / logout-all (which also revokes these rows)
-- cannot be bypassed by a row that escaped revocation.
-- Expired/revoked rows are deleted opportunistically on refresh;
-- they carry no content, only ids and timestamps.
CREATE TABLE IF NOT EXISTS refresh_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  family_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  token_version INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  rotated_at INTEGER,
  replaced_by_id TEXT,
  revoked_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user
  ON refresh_tokens (user_id, revoked_at, expires_at);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_family
  ON refresh_tokens (family_id, revoked_at);
