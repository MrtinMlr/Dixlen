-- Dixlen backend v4.1: message kind gif.
--
-- Built-in GIFs travel as kind gif with media_url dixlen-gif:<id>
-- (saved_gifs accepts the same form alongside https URLs, no
-- schema change needed there). SQLite cannot widen the kind
-- CHECK constraint in place, so messages is rebuilt exactly as
-- in 0006, preserving replies, reactions and the v4 columns
-- (enc, iv, post_id, duration_ms). Safe with foreign keys
-- enforced and statement-by-statement application, and the
-- pre-0007 Worker keeps working against this schema, so apply
-- the migration first, then deploy.

CREATE TABLE messages_new (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  sender_id TEXT NOT NULL REFERENCES users(id),
  body TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'sticker', 'image', 'file', 'post_share', 'voice', 'gif')),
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

INSERT INTO messages_new (id, conversation_id, sender_id, body, kind, reply_to_id, forwarded_from_id, sticker_id, media_key, media_url, media_name, media_mime, media_size, client_id, edited_at, deleted_at, created_at, expires_at, enc, iv, post_id, duration_ms)
  SELECT id, conversation_id, sender_id, body, kind, NULL, forwarded_from_id, sticker_id, media_key, media_url, media_name, media_mime, media_size, client_id, edited_at, deleted_at, created_at, expires_at, enc, iv, post_id, duration_ms FROM messages;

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
