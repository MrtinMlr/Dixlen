-- Highlights (2026-12-12): saved own stories, Instagram model.
-- A highlight is a titled collection on the owner's profile;
-- highlight_items point at the story posts inside it.
--
-- Expiry interaction (the important part): stories are normally
-- hard-deleted 24h after creation by purgeExpiredStories. A story
-- saved into a highlight BEFORE that deadline is exempt from the
-- purge for as long as any highlight_items row references it, so
-- the highlight keeps working after the story itself expires. The
-- expired story still disappears from the story tray, profile ring,
-- feed, search and GET /posts/:id -- it is reachable only through
-- the highlight. Removing the last highlight reference (delete
-- item / delete highlight) makes an already-expired story purgeable
-- again, and those handlers purge immediately. A story that was
-- never saved before expiry is gone for good: there is no archive
-- to rescue it from, and saving an already-expired story is
-- rejected (410 story_expired) while its row still exists.
--
-- cover_post_id is the story shown as the circle cover; it is one
-- of the items (or NULL for an empty highlight, whose cover falls
-- back to its first item once it has one). Additive only; safe to
-- apply before deploying the Worker that uses it.

CREATE TABLE IF NOT EXISTS highlights (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  cover_post_id TEXT REFERENCES posts(id),
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS highlight_items (
  highlight_id TEXT NOT NULL REFERENCES highlights(id),
  post_id TEXT NOT NULL REFERENCES posts(id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (highlight_id, post_id)
);

-- Profile row: one user's highlights, oldest first.
CREATE INDEX IF NOT EXISTS idx_highlights_user_created
  ON highlights (user_id, created_at ASC, id ASC);

-- Viewer order inside a highlight (added order), and the purge
-- exemption lookup by post.
CREATE INDEX IF NOT EXISTS idx_highlight_items_highlight_created
  ON highlight_items (highlight_id, created_at ASC, post_id ASC);
CREATE INDEX IF NOT EXISTS idx_highlight_items_post
  ON highlight_items (post_id);
