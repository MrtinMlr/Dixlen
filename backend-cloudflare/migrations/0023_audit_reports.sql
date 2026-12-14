-- Audit batch A (2026-12-14): user-visible audit log + richer reports.
--
-- audit_log: one row per sensitive account action (password
-- change/reset, logout-all, data export, failed account-deletion
-- attempt, recovery-code rotation), readable by the account owner
-- via GET /me/audit-log. ip/user_agent are stored so the owner can
-- recognise an action they did not take; both are deleted with the
-- account (DELETE /me removes audit_log rows first, FK-safe).
-- Additive only; apply BEFORE deploying the Worker that writes it
-- (the Worker also treats audit writes as best-effort, so a deploy
-- that lands first degrades to "no rows yet", never a failed
-- password change).
CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  ip TEXT,
  user_agent TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_log_user_created
  ON audit_log (user_id, created_at DESC, id DESC);

-- reports gains context columns so a report can name WHAT was
-- reported, not only WHO: kind user|message|post|conversation plus
-- the ids and a server-derived metadata snapshot (context). For an
-- end-to-end encrypted DM the context is metadata only (enc flag,
-- kind, timestamps) -- never plaintext, which the server does not
-- have, and never ciphertext either. Existing rows read as
-- kind='user' with empty context, exactly what they were.
-- NOTE: ALTER TABLE ADD COLUMN is not idempotent in SQLite; apply
-- this file once (check PRAGMA table_info(reports) before
-- re-applying by hand).
ALTER TABLE reports ADD COLUMN kind TEXT NOT NULL DEFAULT 'user';
ALTER TABLE reports ADD COLUMN conversation_id TEXT;
ALTER TABLE reports ADD COLUMN message_id TEXT;
ALTER TABLE reports ADD COLUMN post_id TEXT;
ALTER TABLE reports ADD COLUMN context TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_reports_kind_created
  ON reports (kind, created_at DESC);
