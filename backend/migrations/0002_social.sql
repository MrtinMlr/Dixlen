-- Dixlen — social features (groups, follows, DMs, notifications, search).
-- Contract version: conversations/messages/notifications exactly as the
-- backend task specifies (author_id, read_at, kind/body/post_id/group_id).
-- Replaces the unapplied 2026-12-01 draft (friend_requests / group_invites
-- / type+preview notifications) which was never migrated or wired.
-- Applied via sqlx::migrate! at startup.
-- ============================================================

-- ------------------------------------------------------------------
-- conversations: a DM thread (2-party for now).
-- ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS conversations (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS conversation_participants (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id UUID NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
    user_id         UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    joined_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (conversation_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_conv_participants_conversation
    ON conversation_participants (conversation_id);
CREATE INDEX IF NOT EXISTS idx_conv_participants_user
    ON conversation_participants (user_id);

CREATE TABLE IF NOT EXISTS messages (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id UUID NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
    author_id       UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    body            TEXT NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    read_at         TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_messages_conversation_created
    ON messages (conversation_id, created_at);
CREATE INDEX IF NOT EXISTS idx_messages_author
    ON messages (author_id);

-- ------------------------------------------------------------------
-- notifications: activity directed at a user (never to the actor).
-- kind: reaction | comment | follow | message | group.
-- ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notifications (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    kind       TEXT NOT NULL
               CHECK (kind IN ('reaction', 'comment', 'follow', 'message', 'group')),
    actor_id   UUID REFERENCES users (id) ON DELETE SET NULL,
    post_id    UUID REFERENCES posts (id) ON DELETE CASCADE,
    group_id   UUID REFERENCES groups (id) ON DELETE CASCADE,
    body       TEXT NOT NULL,
    is_read    BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_notifications_user_created
    ON notifications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_post
    ON notifications (post_id);
CREATE INDEX IF NOT EXISTS idx_notifications_unread_created
    ON notifications (is_read, created_at);

-- ------------------------------------------------------------------
-- groups.tag: short topic label shown on the group card.
-- ------------------------------------------------------------------
ALTER TABLE groups ADD COLUMN IF NOT EXISTS tag TEXT;
