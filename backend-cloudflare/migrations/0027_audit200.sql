ALTER TABLE users ADD COLUMN bio_links TEXT NOT NULL DEFAULT '[]';
ALTER TABLE users ADD COLUMN cover_key TEXT;
ALTER TABLE posts ADD COLUMN quoted_post_id TEXT;
CREATE TABLE IF NOT EXISTS polls (id TEXT PRIMARY KEY, post_id TEXT NOT NULL UNIQUE, question TEXT NOT NULL, ends_at INTEGER, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS poll_options (id TEXT PRIMARY KEY, poll_id TEXT NOT NULL, label TEXT NOT NULL, position INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS poll_votes (poll_id TEXT NOT NULL, user_id TEXT NOT NULL, option_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(poll_id,user_id));
CREATE TABLE IF NOT EXISTS save_collections (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS save_collection_items (collection_id TEXT NOT NULL, post_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(collection_id,post_id));
