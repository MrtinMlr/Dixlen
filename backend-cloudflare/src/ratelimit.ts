// D1-backed fixed-window rate limiting.
//
// Why D1 and not in-memory: Worker isolates are per-datacenter and
// ephemeral, so an in-memory counter is trivially bypassed by
// spreading requests across isolates. A D1 upsert is global and
// atomic (INSERT ... ON CONFLICT ... RETURNING), so the limit holds
// across every isolate. Cost: one small D1 write per limited
// request (login/register/message-send), well inside free quotas.
//
// Honest approximation: fixed windows allow a burst of up to 2x the
// limit across a window boundary (e.g. 10 logins at :59 and 10 more
// at :00). That is acceptable for credential-stuffing/spam friction;
// it is not a hard quota. Bucket keys are SHA-256 hashes of the raw
// identifier (IP, username, user id) so raw IPs are never stored.
//
// Fail-open: if D1 errors, the request is allowed and the error is
// logged. A limiter bug must not lock every user out of login; the
// tradeoff is that limits silently stop applying while D1 is down
// (in which case login itself is down anyway, since it reads D1).

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
  resetAtSeconds: number;
}

export function windowStart(nowMs: number, windowMs: number): number {
  return Math.floor(nowMs / windowMs) * windowMs;
}

async function bucketKey(bucket: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256", new TextEncoder().encode(bucket),
  );
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Write-cost reduction (quota audit): a D1 upsert per limited
// request turns every like/view/poll into a row write against the
// 100K/day free write quota. Buckets split in two:
// - Sensitive (credential guessing, account creation, money-costing
//   bot wakes, destructive/export actions): D1-backed as before,
//   the limit is global across isolates.
// - Everything else (spam friction on likes/views/search/polls):
//   counted in an in-isolate fixed-window memory map, zero D1
//   writes. Honest approximation: the limit is per isolate, so a
//   client spread across datacenters gets a multiple of it; that
//   is acceptable for friction, and it protects the write quota
//   that login itself depends on.
const D1_BACKED_PREFIXES = [
  "register:", "login:", "login_ip:", "login_totp", "reset:",
  "reset_ip:", "guest:", "refresh:", "change_password:",
  "recovery_rotate:", "logout_all:", "totp_", "account_delete:",
  "export:", "key_backup:", "public_key:", "bot_wake", "report:",
];
const memoryWindows = new Map<string, { count: number; start: number }>();
function checkMemoryRateLimit(
  bucket: string, limit: number, windowMs: number, nowMs: number,
): RateLimitResult {
  const start = windowStart(nowMs, windowMs);
  const key = `${bucket}|${windowMs}`;
  let entry = memoryWindows.get(key);
  if (!entry || entry.start !== start) {
    entry = { count: 0, start };
    if (memoryWindows.size > 10000) memoryWindows.clear();
    memoryWindows.set(key, entry);
  }
  entry.count += 1;
  return {
    allowed: entry.count <= limit,
    limit,
    remaining: Math.max(0, limit - entry.count),
    retryAfterSeconds: Math.max(1, Math.ceil((start + windowMs - nowMs) / 1000)),
    resetAtSeconds: Math.ceil((start + windowMs) / 1000),
  };
}

export async function checkRateLimit(
  db: D1Database,
  bucket: string,
  limit: number,
  windowMs = 60_000,
  nowMs = Date.now(),
): Promise<RateLimitResult> {
  if (!D1_BACKED_PREFIXES.some((prefix) => bucket.startsWith(prefix))) {
    return checkMemoryRateLimit(bucket, limit, windowMs, nowMs);
  }
  const start = windowStart(nowMs, windowMs);
  const resetAtSeconds = Math.ceil((start + windowMs) / 1000);
  const retryAfterSeconds = Math.max(1, Math.ceil((start + windowMs - nowMs) / 1000));
  try {
    const key = await bucketKey(bucket);
    const row = await db.prepare(
      `INSERT INTO rate_limits (bucket_key, window_start, count)
       VALUES (?, ?, 1)
       ON CONFLICT(bucket_key, window_start)
       DO UPDATE SET count = count + 1
       RETURNING count`,
    ).bind(key, start).first<{ count: number }>();
    const count = row?.count ?? 1;
    if (count === 1) {
      // Opportunistic cleanup: drop this bucket's expired windows
      // (one extra write per bucket per window, bounded).
      await db.prepare(
        "DELETE FROM rate_limits WHERE bucket_key = ? AND window_start < ?",
      ).bind(key, start).run().catch(() => {});
    }
    return {
      allowed: count <= limit,
      limit,
      remaining: Math.max(0, limit - count),
      retryAfterSeconds,
      resetAtSeconds,
    };
  } catch (err) {
    console.error("rate_limit_error", err instanceof Error ? err.message : String(err));
    return {
      allowed: true, limit, remaining: limit,
      retryAfterSeconds, resetAtSeconds,
    };
  }
}

// Client IP for rate-limit buckets. CF-Connecting-IP is set by
// Cloudflare's edge and cannot be spoofed by the client on
// workers.dev / proxied zones. X-Forwarded-For is deliberately NOT
// trusted (client-spoofable when the edge header is absent); local
// dev without the header shares one "unknown" bucket.
export function clientIp(request: Request): string {
  return request.headers.get("CF-Connecting-IP") ?? "unknown";
}
