ALTER TABLE post_comments ADD COLUMN parent_id TEXT REFERENCES post_comments(id);
CREATE INDEX IF NOT EXISTS idx_post_comments_parent ON post_comments(parent_id);
