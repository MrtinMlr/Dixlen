-- Dixlen backend v4: E2E key directory, encrypted DM text,
-- post shares, voice messages, saved GIFs.
--
-- users.public_key holds the client public key as JWK JSON text
-- (EC P-256). The server only stores and serves it, private keys
-- never leave the client.
-- messages.enc/iv mark client-encrypted text: body is base64
-- ciphertext and iv is the base64 or base64url IV, both opaque
-- to the server. messages.post_id points at a shared post or
-- reel with deliberately no foreign key, so deleting a post can
-- never be blocked by shares of it (the summary then reads null).
-- messages.duration_ms is the voice-note length.
--
-- The messages table is rebuilt because SQLite cannot widen the
-- kind CHECK constraint in place (post_share and voice are new
-- kinds). Replies and reactions are preserved: rows are copied
-- with reply_to_id nulled first and restored after every parent
-- exists, reactions are copied to a replacement table, and the
-- old tables are dropped child-first only once nothing inbound
-- references them, so this is safe with foreign keys enforced
-- and statement-by-statement application. The pre-v4 Worker keeps
-- working against this schema (all old columns still exist and
-- new ones default), so apply the migration first, then deploy.

ALTER TABLE users ADD COLUMN public_key TEXT;

CREATE TABLE saved_gifs (
  user_id TEXT NOT NULL REFERENCES users(id),
  gif_url TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, gif_url)
);
CREATE INDEX idx_saved_gifs_user ON saved_gifs(user_id, created_at DESC);

CREATE TABLE messages_new (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  sender_id TEXT NOT NULL REFERENCES users(id),
  body TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'sticker', 'image', 'file', 'post_share', 'voice')),
  reply_to_id TEXT REFERENCES messages_new(id),
  forwarded_from_id TEXT,
  sticker_id TEXT,
  media_key TEXT,
  media_url TEXT,
  media_name TEXT,
  media_mime TEXT,
  media_size INTEGER,
  client_id TEXT NOT NULL,
  edited_at INTEGER,
  deleted_at INTEGER,
  created_at INTEGER NOT NULL,
  expires_at INTEGER,
  enc INTEGER NOT NULL DEFAULT 0,
  iv TEXT,
  post_id TEXT,
  duration_ms INTEGER,
  UNIQUE (sender_id, client_id)
);

INSERT INTO messages_new (id, conversation_id, sender_id, body, kind, reply_to_id, forwarded_from_id, sticker_id, media_key, media_url, media_name, media_mime, media_size, client_id, edited_at, deleted_at, created_at, expires_at)
  SELECT id, conversation_id, sender_id, body, kind, NULL, forwarded_from_id, sticker_id, media_key, media_url, media_name, media_mime, media_size, client_id, edited_at, deleted_at, created_at, expires_at FROM messages;

UPDATE messages_new SET reply_to_id = (SELECT m.reply_to_id FROM messages m WHERE m.id = messages_new.id);

CREATE TABLE message_reactions_new (
  message_id TEXT NOT NULL REFERENCES messages_new(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  emoji TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (message_id, user_id, emoji)
);

INSERT INTO message_reactions_new (message_id, user_id, emoji, created_at)
  SELECT message_id, user_id, emoji, created_at FROM message_reactions;

DROP TABLE message_reactions;

UPDATE messages SET reply_to_id = NULL;

DROP TABLE messages;

ALTER TABLE messages_new RENAME TO messages;

ALTER TABLE message_reactions_new RENAME TO message_reactions;

CREATE INDEX idx_messages_history ON messages(conversation_id, created_at DESC, id DESC);

CREATE INDEX idx_messages_sender ON messages(sender_id, created_at DESC);

CREATE INDEX idx_messages_expires ON messages(expires_at) WHERE expires_at IS NOT NULL;

CREATE INDEX idx_reactions_message ON message_reactions(message_id);
