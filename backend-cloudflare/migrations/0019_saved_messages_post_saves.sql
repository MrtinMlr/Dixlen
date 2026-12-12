-- Saved Messages + saved posts (migration 0019, 2026-12-13).
--
-- Saved Messages (Telegram model): every non-bot account owns
-- exactly one conversation of kind 'saved', id 'saved:<user_id>',
-- title 'Saved Messages', with the owner as its only participant
-- (role 'owner'). It is permanent: the Worker rejects delete-chat,
-- clear-history, leave and DELETE on it with
-- 403 saved_messages_permanent, and no second participant can ever
-- be added. Messages inside it behave like a DM with yourself
-- (text incl. enc=1 ciphertext stored as sent, sticker, image,
-- file, voice, gif, post_share, forward in/out, edit/delete own,
-- pin, reactions, WS). The backfill below creates it for every
-- existing account; the Worker also ensures it lazily and
-- idempotently on register, login and GET /conversations, so an
-- account that somehow misses the backfill self-heals. Bots get
-- none: they cannot log in, so a saved chat for them would be
-- unreachable junk.
--
-- SQLite cannot widen the conversations.kind CHECK in place, so
-- conversations is rebuilt with 'saved' added to the CHECK. Every
-- table holding a foreign key to conversations (participants,
-- messages, conversation_prefs, conversation_nicknames,
-- notifications) is rebuilt against conversations_new first, plus
-- message_reactions against messages_new -- the same child-first
-- pattern as 0002/0006/0013. All rows and columns are preserved
-- (verified by row counts before/after on production). Apply this
-- migration BEFORE deploying the Worker that writes kind='saved'
-- (the pre-0019 Worker keeps working against this schema: it never
-- writes 'saved', and the backfilled rows only surface in its
-- conversation list as an extra row until the new Worker, which
-- pins it first, is deployed -- deploy promptly after applying).
-- Not idempotent: check the conversations CHECK for 'saved'
-- before re-applying by hand.
--
-- post_saves: Instagram-style saved/bookmarked posts.
-- POST /posts/:id/save toggles; post objects carry authoritative
-- save_count + saved_by_me from this table (see postSelect).
-- Deleting a post/story, purging an expired story, or deleting an
-- account removes the matching rows in the Worker.

CREATE TABLE conversations_new (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('dm', 'group', 'channel', 'saved')),
  title TEXT,
  owner_id TEXT REFERENCES users(id),
  pinned_message_id TEXT,
  created_at INTEGER NOT NULL,
  disappearing_seconds INTEGER NOT NULL DEFAULT 0,
  avatar_key TEXT
);
INSERT INTO conversations_new (id, kind, title, owner_id, pinned_message_id, created_at, disappearing_seconds, avatar_key)
  SELECT id, kind, title, owner_id, pinned_message_id, created_at, disappearing_seconds, avatar_key FROM conversations;

CREATE TABLE participants_new (
  conversation_id TEXT NOT NULL REFERENCES conversations_new(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
  last_read_at INTEGER,
  PRIMARY KEY (conversation_id, user_id)
);
INSERT INTO participants_new (conversation_id, user_id, role, last_read_at)
  SELECT conversation_id, user_id, role, last_read_at FROM participants;

CREATE TABLE messages_new (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations_new(id),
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
INSERT INTO messages_new (id, conversation_id, sender_id, body, kind, reply_to_id, forwarded_from_id, sticker_id, media_key, media_url, media_name, media_mime, media_size, client_id, edited_at, deleted_at, created_at, expires_at, enc, iv, post_id, duration_ms, context_text, context_username)
  SELECT id, conversation_id, sender_id, body, kind, NULL, forwarded_from_id, sticker_id, media_key, media_url, media_name, media_mime, media_size, client_id, edited_at, deleted_at, created_at, expires_at, enc, iv, post_id, duration_ms, context_text, context_username FROM messages;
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

CREATE TABLE conversation_prefs_new (
  user_id TEXT NOT NULL REFERENCES users(id),
  conversation_id TEXT NOT NULL REFERENCES conversations_new(id),
  muted INTEGER NOT NULL DEFAULT 0,
  cleared_before_at INTEGER,
  deleted_at INTEGER,
  PRIMARY KEY (user_id, conversation_id)
);
INSERT INTO conversation_prefs_new (user_id, conversation_id, muted, cleared_before_at, deleted_at)
  SELECT user_id, conversation_id, muted, cleared_before_at, deleted_at FROM conversation_prefs;

CREATE TABLE conversation_nicknames_new (
  conversation_id TEXT NOT NULL REFERENCES conversations_new(id),
  setter_id TEXT NOT NULL REFERENCES users(id),
  target_id TEXT NOT NULL REFERENCES users(id),
  nickname TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (conversation_id, setter_id, target_id)
);
INSERT INTO conversation_nicknames_new (conversation_id, setter_id, target_id, nickname, updated_at)
  SELECT conversation_id, setter_id, target_id, nickname, updated_at FROM conversation_nicknames;

CREATE TABLE notifications_new (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  actor_id TEXT NOT NULL REFERENCES users(id),
  type TEXT NOT NULL CHECK (type IN ('like', 'follow', 'repost', 'message', 'comment', 'reaction')),
  post_id TEXT REFERENCES posts(id),
  conversation_id TEXT REFERENCES conversations_new(id),
  comment_id TEXT REFERENCES post_comments(id),
  reaction TEXT,
  created_at INTEGER NOT NULL,
  read_at INTEGER
);
INSERT INTO notifications_new (id, user_id, actor_id, type, post_id, conversation_id, comment_id, reaction, created_at, read_at)
  SELECT id, user_id, actor_id, type, post_id, conversation_id, comment_id, reaction, created_at, read_at FROM notifications;

DROP TABLE message_reactions;
UPDATE messages SET reply_to_id = NULL;
DROP TABLE messages;
DROP TABLE participants;
DROP TABLE conversation_prefs;
DROP TABLE conversation_nicknames;
DROP TABLE notifications;
DROP TABLE conversations;

ALTER TABLE conversations_new RENAME TO conversations;
ALTER TABLE participants_new RENAME TO participants;
ALTER TABLE messages_new RENAME TO messages;
ALTER TABLE message_reactions_new RENAME TO message_reactions;
ALTER TABLE conversation_prefs_new RENAME TO conversation_prefs;
ALTER TABLE conversation_nicknames_new RENAME TO conversation_nicknames;
ALTER TABLE notifications_new RENAME TO notifications;

CREATE INDEX idx_participants_user ON participants(user_id);
CREATE INDEX idx_messages_history ON messages(conversation_id, created_at DESC, id DESC);
CREATE INDEX idx_messages_sender ON messages(sender_id, created_at DESC);
CREATE INDEX idx_messages_expires ON messages(expires_at) WHERE expires_at IS NOT NULL;
CREATE INDEX idx_reactions_message ON message_reactions(message_id);
CREATE INDEX idx_notifications_user_created ON notifications (user_id, created_at DESC, id DESC);
CREATE INDEX idx_notifications_user_unread ON notifications (user_id) WHERE read_at IS NULL;
CREATE INDEX idx_notifications_dedupe ON notifications (user_id, actor_id, type, post_id);
CREATE INDEX idx_notifications_conversation ON notifications (user_id, conversation_id, type);
CREATE INDEX idx_notifications_post ON notifications (post_id);
CREATE INDEX idx_notifications_comment ON notifications (comment_id);

-- Exactly one Saved Messages per owner, enforced by the database
-- as well as by the deterministic id 'saved:<user_id>'.
CREATE UNIQUE INDEX idx_conversations_saved_owner
  ON conversations(owner_id) WHERE kind = 'saved';

-- Saved/bookmarked posts.
CREATE TABLE IF NOT EXISTS post_saves (
  user_id TEXT NOT NULL REFERENCES users(id),
  post_id TEXT NOT NULL REFERENCES posts(id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, post_id)
);
CREATE INDEX IF NOT EXISTS idx_post_saves_post ON post_saves(post_id);
CREATE INDEX IF NOT EXISTS idx_post_saves_user ON post_saves(user_id, created_at DESC);

-- Backfill: one Saved Messages for every existing non-bot
-- account. Deterministic id + INSERT OR IGNORE makes this safe
-- to re-run on its own; created_at is the account's own
-- created_at so the row is identical whenever it is created.
INSERT OR IGNORE INTO conversations (id, kind, title, owner_id, pinned_message_id, created_at, disappearing_seconds, avatar_key)
  SELECT 'saved:' || id, 'saved', 'Saved Messages', id, NULL, created_at, 0, NULL
  FROM users WHERE is_bot = 0;
INSERT OR IGNORE INTO participants (conversation_id, user_id, role, last_read_at)
  SELECT 'saved:' || id, id, 'owner', NULL
  FROM users WHERE is_bot = 0;
