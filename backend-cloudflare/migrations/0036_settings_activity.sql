-- Settings/Activity expansion (2026-12-19): recoverable post
-- archive/delete, account-wide settings, restricted accounts,
-- recommendation feedback, creator reviews and support feedback.
ALTER TABLE posts ADD COLUMN archived_at INTEGER;
ALTER TABLE posts ADD COLUMN deleted_at INTEGER;
CREATE INDEX IF NOT EXISTS idx_posts_author_archived
  ON posts(author_id, archived_at DESC) WHERE archived_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_posts_author_deleted
  ON posts(author_id, deleted_at DESC) WHERE deleted_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS user_settings (
  user_id TEXT NOT NULL REFERENCES users(id),
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, key)
);

CREATE TABLE IF NOT EXISTS restricted_users (
  user_id TEXT NOT NULL REFERENCES users(id),
  restricted_id TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, restricted_id)
);
CREATE INDEX IF NOT EXISTS idx_restricted_restricted
  ON restricted_users(restricted_id);

CREATE TABLE IF NOT EXISTS content_feedback (
  user_id TEXT NOT NULL REFERENCES users(id),
  post_id TEXT NOT NULL REFERENCES posts(id),
  signal TEXT NOT NULL CHECK (signal IN ('interested', 'not_interested')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, post_id)
);
CREATE INDEX IF NOT EXISTS idx_content_feedback_user_signal
  ON content_feedback(user_id, signal, created_at DESC);

CREATE TABLE IF NOT EXISTS user_reviews (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL REFERENCES users(id),
  target_id TEXT NOT NULL REFERENCES users(id),
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (author_id, target_id)
);
CREATE INDEX IF NOT EXISTS idx_user_reviews_author
  ON user_reviews(author_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_reviews_target
  ON user_reviews(target_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS support_feedback (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('question', 'feedback', 'problem')),
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_support_feedback_user
  ON support_feedback(user_id, created_at DESC);
