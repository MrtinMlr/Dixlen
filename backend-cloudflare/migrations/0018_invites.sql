-- Dixlen backend: invite attribution (migration 0018).
--
-- users.invited_by records who invited a new account, set at
-- registration from the ?ref=<username> invite link (the register
-- handler accepts ref / invited_by / invite_ref). It is attribution
-- only: no rewards, no invite-only gate, registration stays open
-- with or without a ref, and an unknown ref is ignored rather than
-- failing signup.
--
-- Account deletion (DELETE /me) nulls invited_by on accounts the
-- deleted user invited before removing the user row, so invitees
-- keep their accounts and only lose the attribution.
--
-- ALTER TABLE ADD COLUMN is not idempotent — check
-- PRAGMA table_info(users) before applying by hand. Apply this
-- migration BEFORE deploying a Worker that reads/writes the column
-- (register inserts it, GET /me/invites counts it).

ALTER TABLE users ADD COLUMN invited_by TEXT REFERENCES users(id);
CREATE INDEX IF NOT EXISTS idx_users_invited_by ON users(invited_by);
