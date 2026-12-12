-- Dixlen backend v3: reposts, nicknames, disappearing messages,
-- blocks, reports, bot bio seeds.
--
-- Additive only (new tables + nullable/defaulted columns), so the
-- pre-v3 Worker keeps working against this schema: apply the
-- migration first, then deploy the new Worker. ALTER TABLE ADD
-- COLUMN is not idempotent — check PRAGMA table_info before
-- re-applying by hand.

CREATE TABLE reposts (
  user_id TEXT NOT NULL REFERENCES users(id),
  post_id TEXT NOT NULL REFERENCES posts(id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, post_id)
);
CREATE INDEX idx_reposts_post ON reposts(post_id);
CREATE INDEX idx_reposts_user ON reposts(user_id, created_at DESC);

-- Nickname is private to the setter: one row per
-- (conversation, setter, target). Empty nickname deletes the row.
CREATE TABLE conversation_nicknames (
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  setter_id TEXT NOT NULL REFERENCES users(id),
  target_id TEXT NOT NULL REFERENCES users(id),
  nickname TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (conversation_id, setter_id, target_id)
);

ALTER TABLE conversations ADD COLUMN disappearing_seconds INTEGER NOT NULL DEFAULT 0;
ALTER TABLE messages ADD COLUMN expires_at INTEGER;
CREATE INDEX idx_messages_expires ON messages(expires_at) WHERE expires_at IS NOT NULL;

CREATE TABLE blocks (
  blocker_id TEXT NOT NULL REFERENCES users(id),
  blocked_id TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id)
);
CREATE INDEX idx_blocks_blocked ON blocks(blocked_id);

CREATE TABLE reports (
  id TEXT PRIMARY KEY,
  reporter_id TEXT NOT NULL REFERENCES users(id),
  reported_id TEXT NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_reports_reported ON reports(reported_id, created_at DESC);

-- Bot bios, only where missing (never overwrite an edited bio).
UPDATE users SET bio = 'AI assistant by Anthropic. Not connected yet.' WHERE username = 'claude' AND (bio IS NULL OR bio = '');
UPDATE users SET bio = 'AI assistant by OpenAI. Not connected yet.' WHERE username = 'chatgpt' AND (bio IS NULL OR bio = '');
UPDATE users SET bio = 'AI assistant by DeepSeek. Not connected yet.' WHERE username = 'deepseek' AND (bio IS NULL OR bio = '');
UPDATE users SET bio = 'AI assistant by Google. Not connected yet.' WHERE username = 'gemini' AND (bio IS NULL OR bio = '');
UPDATE users SET bio = 'AI assistant by xAI. Not connected yet.' WHERE username = 'grok' AND (bio IS NULL OR bio = '');
