-- Dixlen test backend schema (D1 / SQLite).
-- Portable by design: same tables map to Postgres on the Rust VPS path
-- (TEXT ids, epoch-ms timestamps, no SQLite-only types).

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  password_iterations INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE conversations (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('dm', 'group')),
  created_at INTEGER NOT NULL
);

CREATE TABLE participants (
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  last_read_at INTEGER,
  PRIMARY KEY (conversation_id, user_id)
);
CREATE INDEX idx_participants_user ON participants(user_id);

CREATE TABLE messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  sender_id TEXT NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  client_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (sender_id, client_id)
);
CREATE INDEX idx_messages_history ON messages(conversation_id, created_at DESC, id DESC);
