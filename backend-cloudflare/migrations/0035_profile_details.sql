-- Edit-profile details (Martin, 2026-12-19): pronouns, gender,
-- AI-generated profile label and professional account flag.
-- Bio links and cover already exist (0027 / cover_key).
ALTER TABLE users ADD COLUMN pronouns TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN gender TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN ai_generated_label INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN is_professional INTEGER NOT NULL DEFAULT 0;
