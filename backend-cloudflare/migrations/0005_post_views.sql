-- Real post view counts (additive). Author's own views are not
-- counted (see POST /posts/:id/view). ALTER TABLE ADD COLUMN is
-- not idempotent — check PRAGMA table_info(posts) before
-- re-applying by hand.
ALTER TABLE posts ADD COLUMN views INTEGER NOT NULL DEFAULT 0;
