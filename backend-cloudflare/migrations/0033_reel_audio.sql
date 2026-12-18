-- Reusable Reels audio: every reel's original sound is an entity
-- other reels can attach (replace/mix), with attribution to owner.
CREATE TABLE IF NOT EXISTS reel_audios (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id),
  source_post_id TEXT NOT NULL UNIQUE REFERENCES posts(id),
  title TEXT NOT NULL,
  media_key TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
ALTER TABLE posts ADD COLUMN audio_id TEXT REFERENCES reel_audios(id);
ALTER TABLE posts ADD COLUMN audio_mode TEXT NOT NULL DEFAULT 'original'
  CHECK (audio_mode IN ('original','replace','mix'));
ALTER TABLE posts ADD COLUMN audio_volume INTEGER NOT NULL DEFAULT 100;
CREATE INDEX IF NOT EXISTS idx_posts_audio ON posts(audio_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reel_audios_owner ON reel_audios(owner_id);
-- Backfill existing reels as original-audio entities.
INSERT OR IGNORE INTO reel_audios (id, owner_id, source_post_id, title, media_key, created_at)
  SELECT 'aud_' || id, author_id, id, 'Original audio', media_key, created_at
  FROM posts WHERE kind='reel' AND media_key IS NOT NULL;
UPDATE posts SET audio_id='aud_' || id
  WHERE kind='reel' AND media_key IS NOT NULL AND audio_id IS NULL;
