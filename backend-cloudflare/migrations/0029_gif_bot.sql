-- Gif tool bot: send a video, get a GIF (converted on device).
INSERT OR IGNORE INTO users (id, username, display_name, bio, avatar_key, is_bot, password_hash, password_salt, password_iterations, created_at) VALUES
  ('bot_gif', 'gif', 'Gif', 'Send a video, get a GIF.', NULL, 1, NULL, NULL, NULL, 1765584000000);
