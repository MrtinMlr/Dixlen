-- Adaptive video variants (client-transcoded on upload) + saved
-- reel audios. Variant keys reference media_objects rows owned by
-- the post author (validated in POST /posts, like media_key);
-- media_duration_ms is the client-probed source duration.
ALTER TABLE posts ADD COLUMN media_360_key TEXT;
ALTER TABLE posts ADD COLUMN media_720_key TEXT;
ALTER TABLE posts ADD COLUMN media_duration_ms INTEGER;

CREATE TABLE IF NOT EXISTS saved_audios (
  user_id TEXT NOT NULL REFERENCES users(id),
  audio_id TEXT NOT NULL REFERENCES reel_audios(id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, audio_id)
);
CREATE INDEX IF NOT EXISTS idx_saved_audios_user
  ON saved_audios(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_saved_audios_audio
  ON saved_audios(audio_id);
