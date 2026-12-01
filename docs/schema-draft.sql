-- ============================================================
-- Dixlen — DRAFT PostgreSQL schema (month-1 MVP)
-- Status: PROPOSAL, not final. No migrations run yet.
-- See docs/db-choice.md for the reasoning and the MongoDB
-- mapping if MongoDB is chosen instead.
--
-- Conventions
--   * UUID primary keys, gen_random_uuid()
--   * timestamptz everywhere
--   * soft delete for posts/comments (deleted_at)
--   * points are a ledger, not a counter (auditability)
-- ============================================================

CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ------------------------------------------------------------------
-- users: auth identity only. Everything public lives in profiles.
-- ------------------------------------------------------------------
CREATE TABLE users (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    username      CITEXT NOT NULL UNIQUE,
    email         CITEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,            -- Argon2id (auth is built later)
    is_active     BOOLEAN NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at  TIMESTAMPTZ
);

-- ------------------------------------------------------------------
-- profiles: public face of a user (1:1 with users).
-- ------------------------------------------------------------------
CREATE TABLE profiles (
    user_id      UUID PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    display_name TEXT,
    bio          TEXT,
    avatar_url   TEXT,
    cover_url    TEXT,
    location     TEXT,
    website      TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ------------------------------------------------------------------
-- groups: public or private communities.
-- ------------------------------------------------------------------
CREATE TABLE groups (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug        CITEXT NOT NULL UNIQUE,
    name        TEXT NOT NULL,
    description TEXT,
    cover_url   TEXT,
    visibility  TEXT NOT NULL DEFAULT 'public'
                CHECK (visibility IN ('public', 'private')),
    owner_id    UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ------------------------------------------------------------------
-- group_memberships: who is in which group, and with what role.
-- ------------------------------------------------------------------
CREATE TABLE group_memberships (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id   UUID NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
    user_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    role       TEXT NOT NULL DEFAULT 'member'
               CHECK (role IN ('member', 'moderator', 'admin')),
    joined_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (group_id, user_id)
);
CREATE INDEX idx_group_memberships_group ON group_memberships (group_id);
CREATE INDEX idx_group_memberships_user  ON group_memberships (user_id);

-- ------------------------------------------------------------------
-- posts: feed items. group_id NULL = personal/public post.
-- ------------------------------------------------------------------
CREATE TABLE posts (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    author_id   UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    group_id    UUID REFERENCES groups (id) ON DELETE CASCADE,
    body        TEXT NOT NULL,
    media_urls  JSONB NOT NULL DEFAULT '[]'::jsonb,  -- [{url, kind, width, height}]
    visibility  TEXT NOT NULL DEFAULT 'public'
                CHECK (visibility IN ('public', 'friends', 'group', 'private')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at  TIMESTAMPTZ
);
CREATE INDEX idx_posts_author_created ON posts (author_id, created_at DESC);
CREATE INDEX idx_posts_group_created  ON posts (group_id, created_at DESC);
CREATE INDEX idx_posts_created        ON posts (created_at DESC);

-- ------------------------------------------------------------------
-- post_reactions: one reaction per user per post (changeable).
-- Vikinger-style: like, love, haha, wow, sad, angry.
-- ------------------------------------------------------------------
CREATE TABLE post_reactions (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    post_id     UUID NOT NULL REFERENCES posts (id) ON DELETE CASCADE,
    user_id     UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    reaction    TEXT NOT NULL
                CHECK (reaction IN ('like', 'love', 'haha', 'wow', 'sad', 'angry')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (post_id, user_id)
);
CREATE INDEX idx_post_reactions_post ON post_reactions (post_id);
CREATE INDEX idx_post_reactions_user ON post_reactions (user_id);

-- ------------------------------------------------------------------
-- comments: one-level replies only (parent_id NULL = top-level).
-- ------------------------------------------------------------------
CREATE TABLE comments (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    post_id     UUID NOT NULL REFERENCES posts (id) ON DELETE CASCADE,
    author_id   UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    parent_id   UUID REFERENCES comments (id) ON DELETE CASCADE,
    body        TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at  TIMESTAMPTZ
);
CREATE INDEX idx_comments_post_created ON comments (post_id, created_at);
CREATE INDEX idx_comments_parent       ON comments (parent_id);

-- ------------------------------------------------------------------
-- follows: directed graph (A follows B). No self-follows.
-- ------------------------------------------------------------------
CREATE TABLE follows (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    follower_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    followee_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (follower_id, followee_id),
    CHECK (follower_id <> followee_id)
);
CREATE INDEX idx_follows_follower ON follows (follower_id);
CREATE INDEX idx_follows_followee ON follows (followee_id);

-- ------------------------------------------------------------------
-- points_ledger: every point movement is a row (auditable).
-- Award points for posting, commenting, receiving reactions, etc.
-- ------------------------------------------------------------------
CREATE TABLE points_ledger (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    delta      INTEGER NOT NULL,              -- +10 post, +2 comment, ...
    reason     TEXT NOT NULL,                 -- 'post_created', 'comment_received', ...
    ref_type   TEXT,                          -- 'post' | 'comment' | ...
    ref_id     UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_points_user_created ON points_ledger (user_id, created_at DESC);

-- Current totals (read model; recompute from the ledger, never hand-edit).
CREATE VIEW user_points AS
SELECT user_id, COALESCE(SUM(delta), 0)::BIGINT AS total
FROM points_ledger
GROUP BY user_id;

-- ------------------------------------------------------------------
-- badges: achievements (GamiPress-lite). Criteria can be a point
-- threshold or a JSON rule evaluated by the app.
-- ------------------------------------------------------------------
CREATE TABLE badges (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug            CITEXT NOT NULL UNIQUE,
    name            TEXT NOT NULL,
    description     TEXT,
    icon_url        TEXT,
    points_required INTEGER NOT NULL DEFAULT 0,
    criteria        JSONB,                    -- e.g. {"posts": 10} — app-side rule
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE user_badges (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    badge_id   UUID NOT NULL REFERENCES badges (id) ON DELETE CASCADE,
    awarded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, badge_id)
);
CREATE INDEX idx_user_badges_user ON user_badges (user_id);
