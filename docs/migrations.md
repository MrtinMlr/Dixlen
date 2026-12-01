# Migrations

Schema changes live in `backend/migrations/` as numbered SQL files
(`0001_init.sql`, `0002_....sql`, ...). They are embedded into the
binary and applied automatically at server startup via
`sqlx::migrate!("./migrations")` in `backend/src/main.rs` — no CLI and
no manual step needed. Applied migrations are recorded in the
`_sqlx_migrations` table, so re-running the server is a no-op.

## History

- `0001_init.sql` — initial schema (users, profiles, groups,
  group_memberships, posts, post_reactions, comments, follows,
  points_ledger + `user_points` view, badges, user_badges). Taken
  verbatim from `docs/schema-draft.sql` on 2026-11-30; **no changes**
  were needed — the draft ran cleanly against PostgreSQL 16 as-is.

## Adding a migration

1. Create `backend/migrations/NNNN_description.sql` (next number,
   short snake_case description).
2. Restart the API server — it applies pending migrations on startup.
3. Never edit an already-applied migration; add a new one instead.

## Resetting the dev database

```bash
su postgres -c "psql -c 'DROP DATABASE dixlen_dev;' -c 'CREATE DATABASE dixlen_dev OWNER dixlen;'"
# Restart the API server; 0001_init.sql re-applies from scratch.
```

## Production note

Startup migrations are fine for a single-instance dev/small deploy.
If Dixlen ever runs multiple API replicas, move migration to a
one-time deploy step (e.g. `sqlx migrate run`) instead of startup.
