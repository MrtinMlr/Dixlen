-- Sticker tool bot + user sticker packs (Telegram pattern).
INSERT OR IGNORE INTO users (id, username, display_name, bio, avatar_key, is_bot, password_hash, password_salt, password_iterations, created_at) VALUES
  ('bot_sticker', 'sticker', 'Sticker', 'Send a photo, get a sticker. Make your own packs.', NULL, 1, NULL, NULL, NULL, 1765584000000);
CREATE TABLE IF NOT EXISTS sticker_packs (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, title TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS pack_stickers (
  pack_id TEXT NOT NULL, media_key TEXT NOT NULL, emoji TEXT,
  created_at INTEGER NOT NULL, PRIMARY KEY (pack_id, media_key));
CREATE TABLE IF NOT EXISTS user_sticker_packs (
  user_id TEXT NOT NULL, pack_id TEXT NOT NULL, added_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, pack_id));
CREATE TABLE IF NOT EXISTS saved_stickers (
  user_id TEXT NOT NULL, media_key TEXT NOT NULL, created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, media_key));
CREATE INDEX IF NOT EXISTS idx_sticker_packs_owner ON sticker_packs(owner_id);
CREATE INDEX IF NOT EXISTS idx_user_packs_user ON user_sticker_packs(user_id);
