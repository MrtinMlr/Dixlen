-- Settings made real (2026-12-12): private accounts + Close Friends.
--
-- users.is_private: 1 = only the owner and their followers can see
-- their posts/reels/stories/reposts/highlights (enforced in
-- fetchPosts + profilePayload + the public profile sub-endpoints).
-- Following a private account is still instant in this version --
-- there is no follow-request/approval flow yet, and the Settings UI
-- says so plainly. Default 0 keeps every existing account public.
--
-- close_friends: the owner's saved list (Settings picker). It does
-- not yet gate story audience -- posts have no audience column --
-- so the UI labels it as a saved list only. Additive only; safe to
-- apply before deploying the Worker that uses it. NOTE: the ALTER
-- is not idempotent in SQLite; apply this file once (check
-- PRAGMA table_info(users) first when re-running by hand).

ALTER TABLE users ADD COLUMN is_private INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS close_friends (
  user_id TEXT NOT NULL REFERENCES users(id),
  friend_id TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, friend_id)
);

CREATE INDEX IF NOT EXISTS idx_close_friends_user_created
  ON close_friends (user_id, created_at ASC, friend_id ASC);
