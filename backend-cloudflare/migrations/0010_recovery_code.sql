-- Password recovery codes (2026-12-12): Dixlen has no email
-- field or mail service, so account recovery is a one-time-shown
-- code (XXXX-XXXX-XXXX) issued at register, rotatable while
-- logged in (POST /auth/recovery-code), and consumed + rotated
-- by POST /auth/reset-password.
--
-- Only the SHA-256 hash of the normalized code salted with the
-- username is stored (see hashRecoveryCode in src/auth.ts); the
-- plaintext code exists only in the register/rotate/reset
-- response that issued it. Nullable: accounts created before
-- this migration have NULL until they generate a code while
-- logged in. Additive only; safe to apply before deploying the
-- Worker that uses it (old code ignores the column).

ALTER TABLE users ADD COLUMN recovery_code_hash TEXT;
