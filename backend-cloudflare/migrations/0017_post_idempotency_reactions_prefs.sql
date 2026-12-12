-- Idempotent post creation + real post reactions + server-side
-- notification preferences (2026-12-12).
--
-- posts.client_id: the client-generated idempotency key for
-- POST /posts. A retry / double-submit with the same client_id
-- returns the existing post instead of inserting a duplicate
-- (unique per author, only where set, so legacy rows and clients
-- that send no client_id are unaffected). This is the fix for
-- "Server error but the post was created": if the response is
-- lost after the INSERT commits, the retry is now safe.
--
-- post_reactions: one reaction per user per post (love / haha /
-- wow / sad / angry). The heart "like" stays separate in
-- post_likes. Setting a different reaction replaces the row;
-- sending null deletes it.
--
-- notification_prefs: per-user opt-outs for like (+reaction),
-- comment, follow and DM-message notifications. No row = all on
-- (the default), so existing users keep getting everything.
-- Repost notifications have no pref in this version and always
-- send.
--
-- Notifications gain the 'reaction' type (plus a reaction column
-- carrying which reaction it was), so the table is rebuilt with
-- the wider CHECK, same pattern as 0015. Existing rows are copied
-- across with reaction NULL.
--
-- Apply BEFORE deploying the Worker that uses these (the new
-- postSelect reads post_reactions on every post read). The ALTER
-- is not idempotent in SQLite; apply this file once (check
-- PRAGMA table_info(posts) first when re-running by hand).

ALTER TABLE posts ADD COLUMN client_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_posts_author_client
  ON posts (author_id, client_id) WHERE client_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS post_reactions (
  post_id TEXT NOT NULL REFERENCES posts(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  reaction TEXT NOT NULL CHECK (reaction IN ('love', 'haha', 'wow', 'sad', 'angry')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_post_reactions_post
  ON post_reactions (post_id, reaction);
CREATE INDEX IF NOT EXISTS idx_post_reactions_user
  ON post_reactions (user_id);

CREATE TABLE IF NOT EXISTS notification_prefs (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  likes INTEGER NOT NULL DEFAULT 1,
  comments INTEGER NOT NULL DEFAULT 1,
  follows INTEGER NOT NULL DEFAULT 1,
  messages INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications_new (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  actor_id TEXT NOT NULL REFERENCES users(id),
  type TEXT NOT NULL CHECK (type IN ('like', 'follow', 'repost', 'message', 'comment', 'reaction')),
  post_id TEXT REFERENCES posts(id),
  conversation_id TEXT REFERENCES conversations(id),
  comment_id TEXT REFERENCES post_comments(id),
  reaction TEXT,
  created_at INTEGER NOT NULL,
  read_at INTEGER
);

INSERT OR IGNORE INTO notifications_new
  (id, user_id, actor_id, type, post_id, conversation_id, comment_id, reaction, created_at, read_at)
SELECT id, user_id, actor_id, type, post_id, conversation_id, comment_id, NULL, created_at, read_at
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
