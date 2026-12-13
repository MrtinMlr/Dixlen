-- Mega-fix 2026-12-13:
-- 1) Per-message hide-for-me (server-side, follows the account).
CREATE TABLE IF NOT EXISTS message_hides (
  user_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, message_id)
);
CREATE INDEX IF NOT EXISTS idx_message_hides_message
  ON message_hides (message_id);
-- 2) E2E private-key backup: an opaque client-encrypted blob
-- (passphrase-derived AES-GCM on the device). The server only
-- stores ciphertext; it can never decrypt it.
CREATE TABLE IF NOT EXISTS key_backups (
  user_id TEXT PRIMARY KEY,
  blob TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
-- 3) Reel/post poster frame (client-captured, uploaded as image).
ALTER TABLE posts ADD COLUMN poster_key TEXT;

-- 4) Favorite authors (feed Favorites tab; was localStorage-only).
CREATE TABLE IF NOT EXISTS favorite_users (
  user_id TEXT NOT NULL,
  favorite_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, favorite_id)
);
CREATE INDEX IF NOT EXISTS idx_favorite_users_favorite
  ON favorite_users (favorite_id);
