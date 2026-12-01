-- Dixlen — reconcile the draft 0002 tables to the contract schema.
-- Background: migration 0002 was applied at 2026-12-01 12:51 UTC from a
-- concurrent draft (friend_requests / group_invites, messages.sender_id,
-- notifications type+ref_type+preview) and already holds live test data
-- (users alice/bob/carol, group posts, a DM thread, 11 notifications).
-- This migration reshapes those tables to the contract WITHOUT losing rows:
--   messages.sender_id -> author_id, + read_at (backfilled from the
--     participants' last_read_at, then that column is dropped)
--   conversation_participants: surrogate id PK + joined_at
--   notifications: type/preview/ref_* -> kind/body/post_id/group_id
--     ('friend' maps to 'follow'; 'group_invite' maps to 'group')
-- friend_requests / group_invites are intentionally KEPT (not in the
-- contract, but they hold the other agent's test data; the API never
-- reads them). The version-2 checksum row in _sqlx_migrations must be
-- re-pointed at 0002_social.sql (see task report) — 0002 itself was
-- replaced before any dependent migration existed.
--
-- RECOVERY NOTE (2026-12-01 ~17:35, third environment wipe): the draft
-- 0002 only ever existed on the pre-wipe live DB. A database restored
-- from the 12:49 backup — or built fresh — gets the contract 0002
-- instead (messages.author_id, notifications kind/body, participants
-- with a surrogate id PK), so there is nothing to reconcile. The whole
-- reconciliation below is therefore guarded on messages.sender_id
-- existing: on a contract-shaped database this migration is a no-op
-- instead of failing on the missing draft columns.
-- ============================================================

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'messages'
      AND column_name = 'sender_id'
  ) THEN

    -- ------------------------------------------------------------------
    -- messages: author_id + read_at.
    -- ------------------------------------------------------------------
    ALTER TABLE messages RENAME COLUMN sender_id TO author_id;
    ALTER TABLE messages ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ;
    ALTER TABLE messages DROP COLUMN IF EXISTS deleted_at;

    -- Backfill read state from the old per-participant last_read_at, BEFORE
    -- that column is dropped below: a message counts as read by a
    -- participant when it predates their last read of the thread.
    UPDATE messages m
    SET read_at = cp.last_read_at
    FROM conversation_participants cp
    WHERE cp.conversation_id = m.conversation_id
      AND cp.user_id <> m.author_id
      AND cp.last_read_at IS NOT NULL
      AND m.created_at <= cp.last_read_at
      AND m.read_at IS NULL;

    DROP INDEX IF EXISTS idx_messages_sender;
    CREATE INDEX IF NOT EXISTS idx_messages_author ON messages (author_id);

    -- ------------------------------------------------------------------
    -- conversation_participants: surrogate id PK + joined_at.
    -- ------------------------------------------------------------------
    ALTER TABLE conversation_participants
        ADD COLUMN IF NOT EXISTS id UUID NOT NULL DEFAULT gen_random_uuid(),
        ADD COLUMN IF NOT EXISTS joined_at TIMESTAMPTZ NOT NULL DEFAULT now();
    ALTER TABLE conversation_participants
        DROP CONSTRAINT conversation_participants_pkey;
    ALTER TABLE conversation_participants ADD PRIMARY KEY (id);
    ALTER TABLE conversation_participants
        ADD CONSTRAINT conversation_participants_conversation_user_unique
        UNIQUE (conversation_id, user_id);
    ALTER TABLE conversation_participants DROP COLUMN IF EXISTS last_read_at;
    CREATE INDEX IF NOT EXISTS idx_conv_participants_conversation
        ON conversation_participants (conversation_id);

    -- ------------------------------------------------------------------
    -- notifications: kind / body / post_id / group_id.
    -- ------------------------------------------------------------------
    ALTER TABLE notifications
        ADD COLUMN IF NOT EXISTS kind TEXT,
        ADD COLUMN IF NOT EXISTS post_id UUID REFERENCES posts (id) ON DELETE CASCADE,
        ADD COLUMN IF NOT EXISTS group_id UUID REFERENCES groups (id) ON DELETE CASCADE,
        ADD COLUMN IF NOT EXISTS body TEXT;

    UPDATE notifications SET
        kind = CASE type
            WHEN 'reaction' THEN 'reaction'
            WHEN 'comment' THEN 'comment'
            WHEN 'follow' THEN 'follow'
            WHEN 'message' THEN 'message'
            WHEN 'group_invite' THEN 'group'
            WHEN 'friend' THEN 'follow'
            ELSE 'message' END,
        post_id = CASE WHEN ref_type = 'post' THEN ref_id END,
        group_id = CASE WHEN ref_type = 'group' THEN ref_id END,
        body = COALESCE(preview, '');

    ALTER TABLE notifications DROP COLUMN IF EXISTS type;
    ALTER TABLE notifications DROP COLUMN IF EXISTS ref_type;
    ALTER TABLE notifications DROP COLUMN IF EXISTS ref_id;
    ALTER TABLE notifications DROP COLUMN IF EXISTS preview;
    ALTER TABLE notifications ALTER COLUMN kind SET NOT NULL;
    ALTER TABLE notifications ALTER COLUMN body SET NOT NULL;
    ALTER TABLE notifications
        ADD CONSTRAINT notifications_kind_check
        CHECK (kind IN ('reaction', 'comment', 'follow', 'message', 'group'));

    CREATE INDEX IF NOT EXISTS idx_notifications_post ON notifications (post_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_unread_created
        ON notifications (is_read, created_at);

  END IF;
END $$;

-- groups.tag (also added by 0002; harmless if already present).
ALTER TABLE groups ADD COLUMN IF NOT EXISTS tag TEXT;
