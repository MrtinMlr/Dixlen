-- Group/channel avatar (2026-12-12): media key of the conversation
-- picture, set via PATCH /conversations/:id/avatar (owner/admin,
-- group/channel only). NULL for DMs and unset groups/channels.
-- Bytes live in the same media storage as user avatars
-- (avatars/conversations/<conversation_id>/<uuid>.<ext>).

ALTER TABLE conversations ADD COLUMN avatar_key TEXT;
