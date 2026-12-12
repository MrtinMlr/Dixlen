-- Scheduled posts + insights (additive).
-- publish_at: epoch ms when the post becomes visible. NULL = legacy
-- rows, published at created_at. A future publish_at hides the post
-- from every public surface (feed/explore/reels/profile/search/
-- single-post for non-authors/shares) until the time passes; reads
-- filter on publish_at <= now, so no cron is needed.
-- external_share_count: copy-link / native shares reported through
-- POST /posts/:id/share. In-app shares are counted from post_share
-- messages at read time; insights share_count is the sum of both.
-- ALTER TABLE ADD COLUMN is not idempotent — check
-- PRAGMA table_info(posts) before re-applying by hand.
ALTER TABLE posts ADD COLUMN publish_at INTEGER;
ALTER TABLE posts ADD COLUMN external_share_count INTEGER NOT NULL DEFAULT 0;
CREATE INDEX idx_posts_publish ON posts(publish_at) WHERE publish_at IS NOT NULL;
CREATE INDEX idx_posts_author_publish ON posts(author_id, publish_at);
