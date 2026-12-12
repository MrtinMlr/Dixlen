-- Dixlen backend v2: rich messages, reactions, pins, prefs,
-- groups/channels, profiles, media, posts, AI bot contacts.
--
-- Table rebuilds (users, conversations, participants, messages) are
-- required because SQLite cannot alter CHECK constraints or column
-- nullability in place:
--   * conversations.kind gains 'channel' (+ title, owner_id,
--     pinned_message_id)
--   * users.password_* become nullable so bot accounts can exist
--     with no password at all (+ bio, avatar_key, is_bot)
--   * participants gains role; messages gains reply/edit/delete/
--     kind/media/sticker/forward columns.
-- Children are rebuilt against the *_new parents first, old tables
-- dropped child-first, then renamed (renames rewrite FK references).
-- The pre-v2 Worker keeps working against this schema (all old
-- columns still exist, new ones have defaults), so apply the
-- migration first, then deploy the new Worker.

CREATE TABLE users_new (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  avatar_key TEXT,
  is_bot INTEGER NOT NULL DEFAULT 0,
  password_hash TEXT,
  password_salt TEXT,
  password_iterations INTEGER,
  created_at INTEGER NOT NULL
);
INSERT INTO users_new (id, username, display_name, bio, avatar_key, is_bot, password_hash, password_salt, password_iterations, created_at)
  SELECT id, username, display_name, '', NULL, 0, password_hash, password_salt, password_iterations, created_at FROM users;

CREATE TABLE conversations_new (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('dm', 'group', 'channel')),
  title TEXT,
  owner_id TEXT REFERENCES users_new(id),
  pinned_message_id TEXT,
  created_at INTEGER NOT NULL
);
INSERT INTO conversations_new (id, kind, title, owner_id, pinned_message_id, created_at)
  SELECT id, kind, NULL, NULL, NULL, created_at FROM conversations;

CREATE TABLE participants_new (
  conversation_id TEXT NOT NULL REFERENCES conversations_new(id),
  user_id TEXT NOT NULL REFERENCES users_new(id),
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
  last_read_at INTEGER,
  PRIMARY KEY (conversation_id, user_id)
);
INSERT INTO participants_new (conversation_id, user_id, role, last_read_at)
  SELECT conversation_id, user_id, 'member', last_read_at FROM participants;

CREATE TABLE messages_new (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations_new(id),
  sender_id TEXT NOT NULL REFERENCES users_new(id),
  body TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'sticker', 'image', 'file')),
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
  UNIQUE (sender_id, client_id)
);
INSERT INTO messages_new (id, conversation_id, sender_id, body, kind, client_id, created_at)
  SELECT id, conversation_id, sender_id, body, 'text', client_id, created_at FROM messages;

DROP TABLE messages;
DROP TABLE participants;
DROP TABLE conversations;
DROP TABLE users;

ALTER TABLE users_new RENAME TO users;
ALTER TABLE conversations_new RENAME TO conversations;
ALTER TABLE participants_new RENAME TO participants;
ALTER TABLE messages_new RENAME TO messages;

CREATE INDEX idx_participants_user ON participants(user_id);
CREATE INDEX idx_messages_history ON messages(conversation_id, created_at DESC, id DESC);
CREATE INDEX idx_messages_sender ON messages(sender_id, created_at DESC);

CREATE TABLE message_reactions (
  message_id TEXT NOT NULL REFERENCES messages(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  emoji TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (message_id, user_id, emoji)
);
CREATE INDEX idx_reactions_message ON message_reactions(message_id);

CREATE TABLE conversation_prefs (
  user_id TEXT NOT NULL REFERENCES users(id),
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  muted INTEGER NOT NULL DEFAULT 0,
  cleared_before_at INTEGER,
  deleted_at INTEGER,
  PRIMARY KEY (user_id, conversation_id)
);

CREATE TABLE posts (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL DEFAULT 'post' CHECK (kind IN ('post', 'reel', 'story')),
  caption TEXT NOT NULL DEFAULT '',
  media_key TEXT,
  media_type TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_posts_feed ON posts(kind, created_at DESC, id DESC);
CREATE INDEX idx_posts_author ON posts(author_id, created_at DESC, id DESC);

-- Media object registry. storage='r2' once the R2 bucket is enabled
-- and bound as MEDIA; until then bytes live in media_chunks (D1 blob
-- fallback, 512 KiB chunks under D1's per-value size limit) so the
-- upload/serve API works identically either way.
CREATE TABLE media_objects (
  key TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id),
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  name TEXT,
  storage TEXT NOT NULL DEFAULT 'd1' CHECK (storage IN ('d1', 'r2')),
  created_at INTEGER NOT NULL
);
CREATE TABLE media_chunks (
  key TEXT NOT NULL REFERENCES media_objects(key),
  idx INTEGER NOT NULL,
  data BLOB NOT NULL,
  PRIMARY KEY (key, idx)
);

-- Reserved AI bot contacts. No password hash: login always rejects
-- bots. Real replies slot in later via provider API keys (README).
INSERT OR IGNORE INTO users (id, username, display_name, bio, avatar_key, is_bot, password_hash, password_salt, password_iterations, created_at) VALUES
  ('bot_claude', 'claude', 'Claude', 'AI assistant by Anthropic. Not connected yet.', NULL, 1, NULL, NULL, NULL, 1765584000000),
  ('bot_chatgpt', 'chatgpt', 'ChatGPT', 'AI assistant by OpenAI. Not connected yet.', NULL, 1, NULL, NULL, NULL, 1765584000000),
  ('bot_deepseek', 'deepseek', 'DeepSeek', 'AI assistant by DeepSeek. Not connected yet.', NULL, 1, NULL, NULL, NULL, 1765584000000),
  ('bot_gemini', 'gemini', 'Gemini', 'AI assistant by Google. Not connected yet.', NULL, 1, NULL, NULL, NULL, 1765584000000),
  ('bot_grok', 'grok', 'Grok', 'AI assistant by xAI. Not connected yet.', NULL, 1, NULL, NULL, NULL, 1765584000000);
