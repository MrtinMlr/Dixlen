-- Dixlen — friend requests (0004).
-- The friends router (backend/src/routes/friends.rs) queries this table,
-- but no earlier migration created it: 0002_social.sql deliberately
-- replaced the unapplied draft and left friend_requests / group_invites
-- out. This migration adds friend_requests to match friends.rs exactly.
-- A friend is a mutual follow: accepting a request creates follows in
-- both directions (see friends.rs). Notifications for acceptance reuse
-- the 'follow' kind (notifications.kind has no 'friend' kind).
-- ============================================================

CREATE TABLE IF NOT EXISTS friend_requests (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    from_user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    to_user_id   UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    status       TEXT NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending', 'accepted', 'declined')),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (from_user_id, to_user_id),
    CHECK (from_user_id <> to_user_id)
);
CREATE INDEX IF NOT EXISTS idx_friend_requests_from
    ON friend_requests (from_user_id);
CREATE INDEX IF NOT EXISTS idx_friend_requests_to
    ON friend_requests (to_user_id);
CREATE INDEX IF NOT EXISTS idx_friend_requests_to_status
    ON friend_requests (to_user_id, status);
