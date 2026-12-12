-- Real post comments (2026-12-12): one row per comment on a post,
-- reel or (live) story. The comment author can delete their own
-- comment and the post author can delete any comment on their post
-- (enforced in the Worker). Deleting a post deletes its comments
-- first (see DELETE /posts/:id and purgeExpiredStories).
--
-- Notifications gain the 'comment' type promised in 0011: the
-- notifications table is rebuilt with the wider CHECK plus a
-- comment_id column so a comment notification can carry (and be
-- retracted with) the exact comment. Existing rows are copied
-- across with comment_id NULL. Additive for readers; apply before
-- deploying the Worker that writes comment notifications (the old
-- CHECK would reject them).

CREATE TABLE IF NOT EXISTS post_comments (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES posts(id),
  author_id TEXT NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- The list query: one post's comments in conversation order.
CREATE INDEX IF NOT EXISTS idx_post_comments_post_created
  ON post_comments (post_id, created_at ASC, id ASC);
CREATE INDEX IF NOT EXISTS idx_post_comments_author
  ON post_comments (author_id);

CREATE TABLE IF NOT EXISTS notifications_new (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  actor_id TEXT NOT NULL REFERENCES users(id),
  type TEXT NOT NULL CHECK (type IN ('like', 'follow', 'repost', 'message', 'comment')),
  post_id TEXT REFERENCES posts(id),
  conversation_id TEXT REFERENCES conversations(id),
  comment_id TEXT REFERENCES post_comments(id),
  created_at INTEGER NOT NULL,
  read_at INTEGER
);

INSERT OR IGNORE INTO notifications_new
  (id, user_id, actor_id, type, post_id, conversation_id, comment_id, created_at, read_at)
SELECT id, user_id, actor_id, type, post_id, conversation_id, NULL, created_at, read_at
FROM notifications;

DROP TABLE notifications;
ALTER TABLE notifications_new RENAME TO notifications;

CREATE INDEX IF NOT EXISTS idx_notifications_user_created
  ON notifications (user_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON notifications (user_id) WHERE read_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_notifications_dedupe
  ON notifications (user_id, actor_id, type, post_id);
CREATE INDEX IF NOT EXISTS idx_notifications_conversation
  ON notifications (user_id, conversation_id, type);
CREATE INDEX IF NOT EXISTS idx_notifications_post
  ON notifications (post_id);
CREATE INDEX IF NOT EXISTS idx_notifications_comment
  ON notifications (comment_id);
