-- D1 quota crisis (2026-12-13): free-plan daily row-read limit
-- (API error 7500) exhausted. Audit found the row-read waste was
-- not the obvious tables (users.username is UNIQUE, participants /
-- likes / follows / reposts / comments / notifications /
-- media_chunks(key,idx) were already indexed) but:
--
-- 1. shareCountSql() counted post_share messages by post_id with
--    NO index on messages(post_id): a full messages-table scan for
--    EVERY post row serialized (feed/profile/search/insights).
--    With ~30 posts per page that alone is 30 x |messages| reads
--    per page load.
-- 2. Feed/profile ordering is COALESCE(publish_at, created_at)
--    DESC, which no existing index can serve, so every page
--    scanned + sorted all candidate posts (and SQLite evaluates
--    the correlated count subqueries for sorter rows, not just
--    the LIMITed page -- the Worker now pages ids first, see
--    fetchPosts, and these expression indexes let it walk in
--    order and stop at the limit).
-- 3. Conversation-list nicknames filter by setter_id, but the
--    nicknames PK leads with conversation_id: full scan per poll.
-- 4. Account deletion (live-check cleanup deletes every account
--    it registers) full-scanned notifications by actor, ws_tickets
--    by user/conversation, messages by reply/forward/media/context,
--    media_objects by owner, conversations by owner/pinned/avatar,
--    users/posts by avatar/media key, close_friends by friend,
--    reports by reporter, conversation_prefs by conversation.
--
-- Additive only (indexes), IF NOT EXISTS throughout, so this is
-- safe to apply before OR after the Worker deploy, and safe to
-- re-run statement by statement. The few DROP INDEX statements at
-- the end remove indexes made redundant by a covering replacement
-- (or by a PK prefix); dropping them only saves write rows.
-- NOTE: creating an index reads the table once; apply after the
-- daily quota resets if the API rejects it with error 7500.

-- (1) Share counts + post-delete/purge share cleanup.
CREATE INDEX IF NOT EXISTS idx_messages_post
  ON messages (post_id, kind, deleted_at) WHERE post_id IS NOT NULL;

-- Message reference cleanup (purge / delete / account delete).
CREATE INDEX IF NOT EXISTS idx_messages_reply_to
  ON messages (reply_to_id) WHERE reply_to_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_messages_forwarded_from
  ON messages (forwarded_from_id) WHERE forwarded_from_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_messages_media_key
  ON messages (media_key) WHERE media_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_messages_context_username
  ON messages (context_username) WHERE context_username IS NOT NULL;

-- Covering history index: conversation list last-message + unread
-- count and history ordering without table lookups per row.
CREATE INDEX IF NOT EXISTS idx_messages_history_cover
  ON messages (conversation_id, created_at DESC, id DESC,
               sender_id, deleted_at, kind, enc, post_id, duration_ms);

-- (2) Published-order expression indexes (feed / kind feed /
-- author profile grid + search walk).
CREATE INDEX IF NOT EXISTS idx_posts_published_expr
  ON posts ((COALESCE(publish_at, created_at)) DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_posts_kind_published
  ON posts (kind, (COALESCE(publish_at, created_at)) DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_posts_author_published
  ON posts (author_id, (COALESCE(publish_at, created_at)) DESC, id DESC);

-- Media-key reference checks (avatar removal, account delete).
CREATE INDEX IF NOT EXISTS idx_posts_media_key
  ON posts (media_key) WHERE media_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_users_avatar_key
  ON users (avatar_key) WHERE avatar_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_conversations_avatar_key
  ON conversations (avatar_key) WHERE avatar_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_highlights_cover_post
  ON highlights (cover_post_id) WHERE cover_post_id IS NOT NULL;

-- Conversation ownership / pin cleanup.
CREATE INDEX IF NOT EXISTS idx_conversations_owner
  ON conversations (owner_id) WHERE owner_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_conversations_pinned
  ON conversations (pinned_message_id) WHERE pinned_message_id IS NOT NULL;

-- Export + account-delete media listing.
CREATE INDEX IF NOT EXISTS idx_media_objects_owner
  ON media_objects (owner_id, created_at DESC);

-- (3) Nicknames by setter (conversation list) and by target
-- (account delete).
CREATE INDEX IF NOT EXISTS idx_nicknames_setter
  ON conversation_nicknames (setter_id, conversation_id, target_id, nickname);
CREATE INDEX IF NOT EXISTS idx_nicknames_target
  ON conversation_nicknames (target_id);

-- Covering participants-by-user (conversation list, contacts,
-- DM-contact note check): role/last_read_at without table reads.
CREATE INDEX IF NOT EXISTS idx_participants_user_cover
  ON participants (user_id, conversation_id, role, last_read_at);

-- (4) Account-delete / conversation-reap scans.
CREATE INDEX IF NOT EXISTS idx_notifications_actor
  ON notifications (actor_id);
CREATE INDEX IF NOT EXISTS idx_notifications_conversation_id
  ON notifications (conversation_id);
CREATE INDEX IF NOT EXISTS idx_ws_tickets_user
  ON ws_tickets (user_id);
CREATE INDEX IF NOT EXISTS idx_ws_tickets_conversation
  ON ws_tickets (conversation_id);
CREATE INDEX IF NOT EXISTS idx_close_friends_friend
  ON close_friends (friend_id, user_id);
CREATE INDEX IF NOT EXISTS idx_reports_reporter
  ON reports (reporter_id);
CREATE INDEX IF NOT EXISTS idx_conversation_prefs_conversation
  ON conversation_prefs (conversation_id);
CREATE INDEX IF NOT EXISTS idx_message_reactions_user
  ON message_reactions (user_id);

-- Covering count/exists indexes for postSelect: COUNT(*) and
-- EXISTS(... user_id = ?) answered from the index alone.
CREATE INDEX IF NOT EXISTS idx_post_likes_post_cover
  ON post_likes (post_id, user_id);
CREATE INDEX IF NOT EXISTS idx_post_likes_user_created
  ON post_likes (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reposts_post_cover
  ON reposts (post_id, user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_post_saves_post_cover
  ON post_saves (post_id, user_id);
-- Followers/following lists (GET /users/:username/followers|
-- following): newest first, paginated, index-ordered.
CREATE INDEX IF NOT EXISTS idx_follows_followee_created
  ON follows (followee_id, created_at DESC, follower_id);
CREATE INDEX IF NOT EXISTS idx_follows_follower_created
  ON follows (follower_id, created_at DESC, followee_id);
CREATE INDEX IF NOT EXISTS idx_post_comments_author_created
  ON post_comments (author_id, created_at DESC, id DESC);

-- Redundant after the covering replacements above (or already a
-- PK prefix: message_reactions PK is (message_id, user_id, emoji)).
DROP INDEX IF EXISTS idx_messages_history;
DROP INDEX IF EXISTS idx_participants_user;
DROP INDEX IF EXISTS idx_post_likes_post;
DROP INDEX IF EXISTS idx_reposts_post;
DROP INDEX IF EXISTS idx_post_saves_post;
DROP INDEX IF EXISTS idx_follows_followee;
DROP INDEX IF EXISTS idx_post_comments_author;
DROP INDEX IF EXISTS idx_reactions_message;
