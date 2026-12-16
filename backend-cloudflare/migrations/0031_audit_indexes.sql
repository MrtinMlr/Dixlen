-- Audit fix indexes (2026-12-16): additive only, IF NOT EXISTS
-- throughout, safe to apply before or after the Worker deploy and
-- safe to re-run.
--
-- Poll reads/votes: options by poll in display order, vote counts
-- by option (poll_options/poll_votes had no indexes at all).
CREATE INDEX IF NOT EXISTS idx_poll_options_poll
  ON poll_options (poll_id, position);
CREATE INDEX IF NOT EXISTS idx_poll_votes_option
  ON poll_votes (option_id);
-- Collections: my collections newest-first, items by post
-- (post-delete / account-delete cleanup).
CREATE INDEX IF NOT EXISTS idx_save_collections_user
  ON save_collections (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_save_collection_items_post
  ON save_collection_items (post_id);
-- Media reference checks in deleteUnreferencedMedia (cover and
-- wallpaper keys were the two unindexed reference columns).
CREATE INDEX IF NOT EXISTS idx_users_cover_key
  ON users (cover_key) WHERE cover_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_conversations_wallpaper_key
  ON conversations (wallpaper_key) WHERE wallpaper_key IS NOT NULL;
-- Quoted-post cleanup on post delete.
CREATE INDEX IF NOT EXISTS idx_posts_quoted
  ON posts (quoted_post_id) WHERE quoted_post_id IS NOT NULL;
