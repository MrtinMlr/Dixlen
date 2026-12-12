-- Real notifications (2026-12-12): one row per event that should
-- show in the recipient's Notifications list. Types are the events
-- that exist on this backend today: a post like, a new follower, a
-- repost, and a DM message. There is no comment system yet, so
-- there is no 'comment' type; add it with the comments migration.
--
-- post_id is set for like/repost, conversation_id for message,
-- neither for follow. read_at NULL = unread. Message rows are
-- throttled in code to at most one unread row per recipient +
-- conversation (further messages bump its created_at), and
-- like/follow/repost rows dedupe against an existing unread row
-- for the same actor, so toggle spam cannot flood the list.
-- Additive only; safe to apply before deploying the Worker that
-- uses it (old code ignores the table).

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  actor_id TEXT NOT NULL REFERENCES users(id),
  type TEXT NOT NULL CHECK (type IN ('like', 'follow', 'repost', 'message')),
  post_id TEXT REFERENCES posts(id),
  conversation_id TEXT REFERENCES conversations(id),
  created_at INTEGER NOT NULL,
  read_at INTEGER
);

-- The list query: my notifications, newest first.
CREATE INDEX IF NOT EXISTS idx_notifications_user_created
  ON notifications (user_id, created_at DESC, id DESC);

-- Unread badge count + mark-all-read.
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON notifications (user_id) WHERE read_at IS NULL;

-- Dedupe / retract lookups (same actor + type + post) and the
-- per-conversation message throttle.
CREATE INDEX IF NOT EXISTS idx_notifications_dedupe
  ON notifications (user_id, actor_id, type, post_id);
CREATE INDEX IF NOT EXISTS idx_notifications_conversation
  ON notifications (user_id, conversation_id, type);

-- Post deletion removes its notifications first (see the DELETE
-- /posts/:id handler and purgeExpiredStories).
CREATE INDEX IF NOT EXISTS idx_notifications_post
  ON notifications (post_id);
