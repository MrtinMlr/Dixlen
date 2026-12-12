-- Notes + story/note replies (2026-12-12).
--
-- notes: one short thought per user (<=60 chars, enforced in code),
-- living 24h from when it was set (expires_at = created_at + 24h).
-- Setting a new note replaces the old one and restarts the clock.
-- Reads filter expires_at > now, so an expired note is invisible
-- even before the opportunistic delete in the notes handlers runs.
-- Visibility (code): yourself, people you follow, and your DM
-- contacts -- never anonymous, never someone blocking/blocked.
--
-- messages: two new kinds.
--   story_reply -- a DM reply to a story post. post_id points at
--     the story (no FK, as with post_share), body is the reply
--     text, and media_key/media_mime/context_text/context_username
--     snapshot the story's media, caption and author at send time,
--     so the card still renders with an "expired" label after the
--     story post itself is purged at 24h (purge/delete no longer
--     null post_id for story_reply rows; see index.ts).
--   note_reply -- a DM reply to a note. body is the reply text,
--     context_text/context_username snapshot the note and its
--     author, so the context survives the note expiring.
-- Both snapshots are derived server-side from the story/note rows,
-- never trusted from the client.
--
-- SQLite cannot widen the kind CHECK constraint in place, so
-- messages is rebuilt exactly as in 0006/0007, preserving replies,
-- reactions and every existing column. Safe with foreign keys
-- enforced and statement-by-statement application, and the
-- pre-0013 Worker keeps working against this schema (all old
-- columns still exist, new ones default NULL), so apply the
-- migration first, then deploy.

CREATE TABLE IF NOT EXISTS notes (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notes_expires ON notes(expires_at);

CREATE TABLE messages_new (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  sender_id TEXT NOT NULL REFERENCES users(id),
  body TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'sticker', 'image', 'file', 'post_share', 'voice', 'gif', 'story_reply', 'note_reply')),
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
  context_text TEXT,
  context_username TEXT,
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
