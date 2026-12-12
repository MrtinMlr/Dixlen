-- Security hardening (2026-12-12): D1 rate limiting + single-use
-- WebSocket tickets. Additive only; safe to apply before deploying
-- the Worker that uses them (old code ignores both tables).

-- Fixed-window counters. bucket_key is a SHA-256 hash of the raw
-- identifier (IP / username / user id); raw IPs are never stored.
CREATE TABLE IF NOT EXISTS rate_limits (
  bucket_key TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (bucket_key, window_start)
);
CREATE INDEX IF NOT EXISTS idx_rate_limits_window
  ON rate_limits (window_start);

-- Short-lived (60s), single-use WS tickets. Only the SHA-256 hash
-- of the ticket is stored, so a DB leak does not leak live tickets.
CREATE TABLE IF NOT EXISTS ws_tickets (
  ticket_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ws_tickets_expires
  ON ws_tickets (expires_at);
