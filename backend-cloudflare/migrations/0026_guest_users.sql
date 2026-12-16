-- Guest login (POST /auth/guest): per-session ephemeral accounts.
-- Apply AFTER 0025 and BEFORE deploying the Worker that uses it:
-- authenticate() selects is_guest / guest_expires_at for every
-- authenticated request and the feed/search author filters read
-- is_guest, so a Worker-first deploy breaks all auth, not just
-- guest login. ALTER TABLE ADD COLUMN is not idempotent in
-- SQLite; check PRAGMA table_info(users) before re-applying by
-- hand.
--
-- A guest is an ordinary users row with:
--   is_guest          1 (0 for every registered/bot account)
--   guest_expires_at  creation + 30 days (the refresh-token TTL);
--                     auth and refresh reject the session after
--                     this instant. NULL for non-guests.
--   password_* / recovery_code_hash / totp_* all NULL: the
--                     refresh token minted at creation is the
--                     only credential, and password login, reset,
--                     change-password, recovery rotation, 2FA and
--                     account deletion are all closed to guests
--                     (403 guest_restricted where authenticated).
-- Expired guest rows (and their content) are not deleted by this
-- migration or the Worker; a periodic purge of is_guest = 1 AND
-- guest_expires_at <= now is future work. The index below serves
-- that purge and any guest-count reporting.
ALTER TABLE users ADD COLUMN is_guest INTEGER NOT NULL DEFAULT 0
  CHECK (is_guest IN (0, 1));
ALTER TABLE users ADD COLUMN guest_expires_at INTEGER;
CREATE INDEX IF NOT EXISTS idx_users_guest_expiry
  ON users (is_guest, guest_expires_at);
