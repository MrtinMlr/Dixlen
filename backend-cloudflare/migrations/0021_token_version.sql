-- Token revocation (2026-12-13 mega-fix): JWTs carry a tv claim;
-- bumping users.token_version (password change / recovery reset /
-- logout-all) invalidates every previously issued token. Tokens
-- issued before this migration have no tv claim and read as 0, so
-- existing sessions survive until the first bump.
ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0;
