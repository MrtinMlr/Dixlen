// Dixlen API — Cloudflare Worker + D1 + Durable Objects (+ R2 media).
//
// One clean realtime path: messages are persisted via REST into D1,
// then broadcast through the conversation's Durable Object. The
// WebSocket carries server events (message:new, message:edited,
// message:deleted, reaction:update, pin:update, typing, presence,
// read, bot:offline, participants:update) plus lightweight client
// signals (typing, ping) — never message bodies as the source of
// truth; D1 is, and history pagination/idempotency live in one place.
//
// Media bytes go to R2 (binding MEDIA, bucket dixlen-media) once R2
// is enabled on the account and the binding is added at deploy time.
// Until then they are stored chunked in D1 (media_objects /
// media_chunks) behind the exact same API, and GET /media/<key>
// checks R2 first, then D1, so old keys keep working after the
// switch. See README "Media / R2".

import { DurableObject } from "cloudflare:workers";
import {
  ACCESS_TOKEN_TTL_SECONDS, REFRESH_TOKEN_TTL_SECONDS,
  TOTP_CHALLENGE_TTL_SECONDS,
  generateRecoveryCode, generateRefreshToken, hashPassword,
  hashRecoveryCode, hashRefreshToken, isRefreshTokenShape,
  normalizeRecoveryCode, randomToken, sha256Hex, signJwt,
  signTotpChallenge, timingSafeEqual, verifyJwt, verifyPassword,
  verifyTotpChallenge, type JwtPayload,
} from "./auth";
import {
  decryptTotpSecret, encryptTotpSecret, generateTotpSecret,
  totpAuthUrl, verifyTotpCode,
} from "./totp";
import { checkRateLimit, clientIp, type RateLimitResult } from "./ratelimit";
import {
  GUEST_CREATION_LIMIT, GUEST_CREATION_WINDOW_MS, GUEST_TTL_MS,
  generateGuestUsername, isGuestRestrictedRoute,
  isReservedGuestUsername,
} from "./guest";
import { callGemini, type BotHistoryTurn } from "./bot";
import { fetchLinkPreview } from "./linkpreview";
import {
  isReservedUsername, validBio, validCiphertext, validClientId,
  validDisplayName, validDurationMs, validEmoji, validGifRef, validGifUrl,
  validIv, validMessageBody, validPassword, validPublicKeyJwk,
  validSignupConsent, validTitle, validUsername,
} from "./validate";

export interface Env {
  DB: D1Database;
  CONVERSATION: DurableObjectNamespace<ConversationRoom>;
  MEDIA?: R2Bucket;
  JWT_SECRET: string;
  ALLOWED_ORIGINS: string;
  // Optional AI provider secret (bot wake-on-message). Absent =
  // bots honestly offline. Added via secure secret flow only.
  GEMINI_API_KEY?: string;
}

// Throwaway accounts created by live checks / wiring probes. They must
// never surface in people picking or search results (Martin's picker
// showed wsd_* rows), but they stay fully usable accounts otherwise:
// DM/group creation by exact username is unaffected.
function testUsernameSql(col: string): string {
  return `(${col} LIKE 'wsd\\_%' ESCAPE '\\' OR ${col} LIKE 't\\_%' ESCAPE '\\' ` +
    `OR ${col} LIKE 'wire\\_%' ESCAPE '\\' OR ${col} LIKE 'lk2\\_%' ESCAPE '\\' ` +
    `OR ${col} LIKE '%test%')`;
}

// Feed/explore/search author filter: test-pattern throwaways never
// surface, but AI bots stay (their usernames never match the test
// patterns; the is_bot arm makes that guarantee explicit). Guest
// accounts (0026) never surface either: an ephemeral anonymous
// identity must not be able to post into explore/search. Their
// own profile and direct post links still work, and the guest's
// own reading of feed/explore is unaffected.
function visibleAuthorSql(userAlias = "u"): string {
  return `(${userAlias}.is_guest = 0 AND (${userAlias}.is_bot = 1 OR NOT ${testUsernameSql(`${userAlias}.username`)}))`;
}

// Stories live 24h from creation, then they are gone everywhere.
const STORY_TTL_MS = 24 * 60 * 60 * 1000;
function storyCutoff(now = Date.now()): number {
  return now - STORY_TTL_MS;
}
function isExpiredStory(kind: string, createdAt: number, now = Date.now()): boolean {
  return kind === "story" && createdAt <= storyCutoff(now);
}

// Scheduled posts (migration 0012): publish_at in the future hides a
// post from every public surface until it is due. No cron: every
// read filters publish_at <= now, so a post simply starts matching
// when its time passes. NULL publish_at = legacy row, published at
// created_at. The literal is a server-generated integer, safe to
// inline (keeps bind positions in shared query builders unchanged).
const MAX_SCHEDULE_AHEAD_MS = 366 * 24 * 60 * 60 * 1000;
function publishedSql(alias = "p"): string {
  return `(${alias}.publish_at IS NULL OR ${alias}.publish_at <= ${Date.now()})`;
}
function isScheduledPost(publishAt: number | null | undefined, now = Date.now()): boolean {
  return publishAt !== null && publishAt !== undefined && publishAt > now;
}
// Total shares = in-app post_share messages (still present) +
// external copy-link/native shares counted via POST /posts/:id/share.
function shareCountSql(alias = "p"): string {
  return `(${alias}.external_share_count + (SELECT COUNT(*) FROM messages sm ` +
    `WHERE sm.kind = 'post_share' AND sm.post_id = ${alias}.id AND sm.deleted_at IS NULL))`;
}

// Post reactions (migration 0017). The heart "like" stays
// separate in post_likes; these are the extra reactions. The API
// speaks names (love/haha/wow/sad/angry) and also accepts the
// matching emoji, normalized to the name before storage.
const POST_REACTIONS = ["love", "haha", "wow", "sad", "angry"] as const;
type PostReaction = (typeof POST_REACTIONS)[number];
const REACTION_EMOJI: Record<string, PostReaction> = {
  "❤️": "love", "❤": "love", "😍": "love",
  "😂": "haha", "🤣": "haha",
  "😮": "wow", "😲": "wow", "😯": "wow",
  "😢": "sad", "😭": "sad",
  "😡": "angry", "😠": "angry",
};
function normalizeReaction(value: unknown): PostReaction | null {
  if (typeof value !== "string") return null;
  const name = value.trim().toLowerCase();
  if ((POST_REACTIONS as readonly string[]).includes(name)) {
    return name as PostReaction;
  }
  return REACTION_EMOJI[value.trim()] ?? null;
}

interface PostReactionSummary {
  reaction: PostReaction;
  count: number;
}

// Accepts the JSON text postSelect produces, or an already-parsed
// array (reaction endpoint). Always returns the fixed display
// order with only real reactions and positive counts.
function normalizeReactionSummary(
  raw: string | PostReactionSummary[] | null | undefined,
): PostReactionSummary[] {
  let parsed: unknown = raw;
  if (typeof raw === "string") {
    try { parsed = JSON.parse(raw); } catch { parsed = []; }
  }
  if (!Array.isArray(parsed)) return [];
  const counts = new Map<PostReaction, number>();
  for (const entry of parsed as Array<Record<string, unknown>>) {
    const reaction = normalizeReaction(entry?.reaction);
    const count = typeof entry?.count === "number" ? Math.trunc(entry.count) : 0;
    if (reaction && count > 0) counts.set(reaction, (counts.get(reaction) ?? 0) + count);
  }
  return POST_REACTIONS
    .filter((reaction) => counts.has(reaction))
    .map((reaction) => ({ reaction, count: counts.get(reaction)! }));
}

const MAX_MEDIA_BYTES = 25 * 1024 * 1024;
const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
const MEDIA_CHUNK_BYTES = 512 * 1024;

interface UserRow {
  id: string;
  username: string;
  display_name: string;
  bio: string;
  avatar_key: string | null;
  is_bot: number;
  // Guest account (migration 0026); optional, not every select
  // fetches it (publicUser only emits is_guest when present, so a
  // select that skipped the column never mislabels a guest).
  is_guest?: number;
  bio_links?: string;
  cover_key?: string | null;
  pronouns?: string;
  gender?: string;
  ai_generated_label?: number;
  is_professional?: number;
  guest_expires_at?: number | null;
  // Private account (migration 0016); optional, not every select fetches it.
  is_private?: number;
  // E2E public key as stored JWK JSON text (migration 0006);
  // optional because not every select fetches it.
  public_key?: string | null;
  created_at: number;
  username_changed_at?: number | null;
}

interface ConversationRow {
  id: string;
  kind: "dm" | "group" | "channel" | "saved";
  title: string | null;
  owner_id: string | null;
  pinned_message_id: string | null;
  // Group/channel avatar media key (migration 0009); null for DMs
  // and groups/channels that never set one.
  avatar_key: string | null;
  disappearing_seconds: number;
  theme_index?: number | null;
  wallpaper_key?: string | null;
  created_at: number;
}

interface MessageRow {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string;
  kind: string;
  reply_to_id: string | null;
  forwarded_from_id: string | null;
  sticker_id: string | null;
  media_key: string | null;
  media_url: string | null;
  media_name: string | null;
  media_mime: string | null;
  media_size: number | null;
  client_id: string;
  edited_at: number | null;
  deleted_at: number | null;
  expires_at: number | null;
  // v4: enc=1 means body is base64 ciphertext and iv its IV
  // (both opaque to the server); post_id for kind=post_share;
  // duration_ms for kind=voice.
  enc: number;
  iv: string | null;
  post_id: string | null;
  duration_ms: number | null;
  // v5 (migration 0013): story_reply / note_reply context snapshot,
  // derived server-side at send time (story caption or note text,
  // and the story/note author's username) so the card keeps its
  // context after the story or note expires.
  context_text?: string | null;
  context_username?: string | null;
  created_at: number;
  // Joined sender / reply-preview fields (see messageSelect()).
  sender_username?: string;
  sender_display_name?: string;
  sender_avatar_key?: string | null;
  sender_is_bot?: number;
  reply_sender_id?: string | null;
  reply_body?: string | null;
  reply_kind?: string | null;
  reply_deleted_at?: number | null;
  reply_created_at?: number | null;
  reply_sender_username?: string | null;
  reply_enc?: number | null;
  reply_iv?: string | null;
  // Joined shared-post summary fields (kind=post_share).
  shared_post_id?: string | null;
  shared_post_kind?: string | null;
  shared_post_caption?: string | null;
  shared_post_media_key?: string | null;
  shared_post_media_type?: string | null;
  shared_post_created_at?: number | null;
  shared_author_id?: string | null;
  shared_author_username?: string | null;
  shared_author_display_name?: string | null;
  shared_author_avatar_key?: string | null;
}

interface ReactionSummary {
  emoji: string;
  count: number;
  mine: boolean;
}

function allowedOrigins(env: Env): string[] {
  return env.ALLOWED_ORIGINS.split(",").map((o) => o.trim());
}

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get("Origin") ?? "";
  if (!allowedOrigins(env).includes(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers":
      request.headers.get("Access-Control-Request-Headers") ??
      "Authorization, Content-Type, X-Filename",
    // Let browser JS read rate-limit guidance on 429s.
    "Access-Control-Expose-Headers":
      "Retry-After, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

// Security headers on every API response. The API serves JSON (and
// media bytes) only, never HTML documents, so a maximally strict
// CSP is safe: nothing may load, frame or script from this origin.
// CORP is cross-origin on purpose: the frontend (github.io /
// dixlen.com) embeds media and fetches JSON cross-origin.
const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; sandbox",
  "Cross-Origin-Resource-Policy": "cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Strict-Transport-Security": "max-age=31536000",
};

function json(
  request: Request, env: Env, data: unknown, status = 200,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      // Auth responses carry tokens; API JSON is never cacheable.
      "Cache-Control": "no-store",
      ...SECURITY_HEADERS,
      ...corsHeaders(request, env),
      ...extraHeaders,
    },
  });
}

// 429 with the standard error shape + CORS (via json) and
// Retry-After / X-RateLimit-* so clients can back off honestly.
function rateLimited(request: Request, env: Env, result: RateLimitResult): Response {
  return json(request, env, {
    error: {
      code: "rate_limited",
      message: `Too many requests. Retry in ${result.retryAfterSeconds} seconds.`,
      retry_after: result.retryAfterSeconds,
    },
  }, 429, {
    "Retry-After": String(result.retryAfterSeconds),
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
    "X-RateLimit-Reset": String(result.resetAtSeconds),
  });
}

function error(request: Request, env: Env, status: number, code: string, message: string): Response {
  return json(request, env, { error: { code, message } }, status);
}

// D1 free-plan quota exhaustion (daily row-read/write limit, API
// error 7500) is an honest 503, not a 500 "internal": the request
// was fine, the database is refusing reads until the daily reset
// (midnight UTC). Detect it from the D1 error message wherever it
// surfaces -- top-level handler, plus the inner catches that would
// otherwise mask it as 409/502 -- so clients can back off and say
// "try again later" instead of "server error".
function isD1QuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /\b7500\b|daily limit|rows? (?:read|written) limit|quota.*(?:exceed|exhaust)|exceeded.*(?:daily|quota)/i.test(msg);
}
function quotaError(request: Request, env: Env): Response {
  return json(request, env, {
    error: {
      code: "d1_quota_exceeded",
      message: "Database daily quota exceeded. Please retry after midnight UTC.",
    },
  }, 503, { "Retry-After": "3600" });
}

// In-isolate short caches for hot, safe-to-be-briefly-stale reads
// (D1 row-read quota, 2026-12-13). Isolates are per-datacenter and
// ephemeral, so these only cut repeat reads inside one isolate;
// every entry is TTL-bounded and keyed by user id. Deliberately
// NOT cached: feed/profile/search payloads (like/follow state must
// read back immediately after the user acts) and unread counts.
const isolateCache = new Map<string, { value: unknown; expiresAt: number }>();
function cacheGet<T>(key: string): T | undefined {
  const hit = isolateCache.get(key);
  if (!hit) return undefined;
  if (hit.expiresAt <= Date.now()) { isolateCache.delete(key); return undefined; }
  return hit.value as T;
}
function cacheSet(key: string, value: unknown, ttlMs: number): void {
  if (isolateCache.size > 5000) isolateCache.clear();
  isolateCache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

// JSON body cap: the largest legitimate body is a 64 KB key-backup
// blob / ciphertext plus fields, so 256 KB is generous. Read as a
// stream and stop at the cap instead of buffering an unbounded
// body into isolate memory first.
const MAX_JSON_BYTES = 256 * 1024;
async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const declared = Number(request.headers.get("Content-Length") ?? NaN);
    if (Number.isFinite(declared) && declared > MAX_JSON_BYTES) return null;
    if (!request.body) return null;
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_JSON_BYTES) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
    if (total === 0) return null;
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    const data: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return typeof data === "object" && data !== null && !Array.isArray(data)
      ? (data as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function authenticate(request: Request, env: Env): Promise<JwtPayload | null> {
  const header = request.headers.get("Authorization") ?? "";
  if (!header.startsWith("Bearer ")) return null;
  const payload = await verifyJwt(header.slice(7), env.JWT_SECRET);
  if (!payload) return null;
  // Token revocation (migration 0021): the tv claim must still
  // equal users.token_version. Password change / recovery reset /
  // logout-all bump the version, killing every older token.
  // 15s in-isolate cache bounds the D1 read cost (one indexed row)
  // and the revocation delay in a warm isolate; a fresh isolate
  // rejects immediately. Pre-0021 tokens have no tv and read as 0.
  const row = await authUserRow(env, payload.sub);
  if (!row) return null;
  if ((payload.tv ?? 0) !== row.token_version) return null;
  return { ...payload, username: row.username };
}

interface AuthUserRow {
  id: string; username: string; token_version: number;
  is_guest: number; guest_expires_at: number | null;
}
async function authUserRow(env: Env, userId: string): Promise<AuthUserRow | null> {
  const cached = cacheGet<AuthUserRow>(`auth:${userId}`);
  const row = cached ?? await env.DB.prepare(
    `SELECT id, username, token_version, is_guest, guest_expires_at
     FROM users WHERE id = ? AND is_bot = 0`,
  ).bind(userId).first<AuthUserRow>().catch(() => null);
  if (row && !cached) cacheSet(`auth:${userId}`, row, 15_000);
  // Expired guest (0026): the session is over even if the access
  // JWT / refresh token would otherwise still verify. Checked
  // after the cache read too, so expiry lands within the 15s TTL.
  if (row?.is_guest === 1 && row.guest_expires_at !== null &&
      row.guest_expires_at <= Date.now()) {
    return null;
  }
  return row;
}
// After a token_version bump in this isolate, drop the cached row
// so the very next request here re-reads the new version.
function invalidateAuthCache(userId: string): void {
  isolateCache.delete(`auth:${userId}`);
}

// User-visible audit log (migration 0023): one row per sensitive
// account action, read back by the owner via GET /me/audit-log so
// an action they did not take is visible with its IP/user-agent.
// Best-effort by design: a failed audit insert (e.g. Worker
// deployed before the migration) must never fail the password
// change / export it describes; the error is logged, not hidden.
type AuditAction =
  | "password_changed" | "password_change_failed" | "password_reset"
  | "logout_all" | "data_export" | "account_deletion_failed"
  | "recovery_code_rotated" | "two_factor_enabled"
  | "two_factor_disabled" | "two_factor_failed"
  | "refresh_token_reuse" | "public_key_changed"
  | "key_backup_changed" | "key_backup_deleted";
async function auditLog(
  env: Env, request: Request, userId: string,
  action: AuditAction, detail = "",
): Promise<void> {
  try {
    await env.DB.prepare(
      `INSERT INTO audit_log (id, user_id, action, detail, ip, user_agent, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      crypto.randomUUID(), userId, action, detail.slice(0, 200),
      clientIp(request),
      (request.headers.get("User-Agent") ?? "").slice(0, 300) || null,
      Date.now(),
    ).run();
  } catch (err) {
    console.error("audit_log_failed", action,
      err instanceof Error ? err.message : String(err));
  }
}

// --- Sessions: short access JWT + rotating refresh token ----------
// Migration 0024. Every sign-in path (register, login, TOTP
// challenge, password change, logout-all, 2FA enable/disable)
// returns issueSession's shape: {token, refresh_token, token_type,
// expires_in, refresh_expires_in}. The access JWT lives 15 minutes;
// the refresh token (30 days, hash-only at rest) rotates on every
// use via POST /auth/refresh. Clients must single-flight refreshes
// and always keep the newest refresh_token: replaying a rotated
// one after the grace window revokes the whole family (theft
// signal), which signs that device out everywhere in the family.
interface SessionTokens {
  token: string;
  refresh_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_expires_in: number;
}
async function issueSession(
  env: Env, userId: string, username: string, tokenVersion: number,
  familyId: string = crypto.randomUUID(),
): Promise<SessionTokens> {
  const refreshToken = generateRefreshToken();
  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO refresh_tokens
       (id, user_id, family_id, token_hash, token_version,
        created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    crypto.randomUUID(), userId, familyId,
    await hashRefreshToken(refreshToken), tokenVersion,
    now, now + REFRESH_TOKEN_TTL_SECONDS * 1000,
  ).run();
  return {
    token: await signJwt(userId, username, env.JWT_SECRET, tokenVersion),
    refresh_token: refreshToken,
    token_type: "Bearer",
    expires_in: ACCESS_TOKEN_TTL_SECONDS,
    refresh_expires_in: REFRESH_TOKEN_TTL_SECONDS,
  };
}
// Revoke every refresh token the user holds (password change /
// reset / logout-all / 2FA enable+disable / account deletion also
// deletes the rows). Paired with a token_version bump at those call
// sites, so outstanding access JWTs die at the same moment.
async function revokeAllRefreshTokens(env: Env, userId: string): Promise<void> {
  await env.DB.prepare(
    `UPDATE refresh_tokens SET revoked_at = ?
     WHERE user_id = ? AND revoked_at IS NULL`,
  ).bind(Date.now(), userId).run();
}
// Password check for the logged-in sensitive actions (2FA enroll /
// disable). Same PBKDF2 cost whether or not a hash exists.
async function verifyOwnPassword(
  env: Env, userId: string, password: unknown,
): Promise<boolean> {
  const row = await env.DB.prepare(
    `SELECT password_hash, password_salt, password_iterations
     FROM users WHERE id = ?`,
  ).bind(userId).first<{
    password_hash: string | null; password_salt: string | null;
    password_iterations: number | null;
  }>();
  if (!validPassword(password)) return false;
  if (!row?.password_hash || !row.password_salt || !row.password_iterations) {
    await hashPassword(password, "AAAAAAAAAAAAAAAAAAAAAA");
    return false;
  }
  return verifyPassword(
    password, row.password_hash, row.password_salt, row.password_iterations);
}

// Re-authentication for E2E key material changes (public-key
// publish/clear, key-backup replace/delete): a bare access token
// must not silently swap the key future DMs encrypt to or destroy
// the backup. Password required, plus a fresh TOTP code when 2FA
// is on (counter claimed atomically, so it cannot replay).
// Accounts with no password (guests) cannot re-authenticate, so
// they cannot change key material at all: guest routes also 403
// earlier (isGuestRestrictedRoute), and any other passwordless
// account fails closed here instead of passing on a bare token.
async function verifySensitiveAuth(
  env: Env, userId: string, body: Record<string, unknown> | null,
): Promise<boolean> {
  const row = await env.DB.prepare(
    `SELECT password_hash, password_salt, password_iterations,
            totp_secret_enc, totp_last_counter
     FROM users WHERE id = ?`,
  ).bind(userId).first<{
    password_hash: string | null; password_salt: string | null;
    password_iterations: number | null;
    totp_secret_enc: string | null; totp_last_counter: number;
  }>();
  if (!row) return false;
  if (!row.password_hash || !row.password_salt || !row.password_iterations) {
    return false;
  }
  if (!validPassword(body?.password)) return false;
  const ok = await verifyPassword(
    body.password as string, row.password_hash,
    row.password_salt, row.password_iterations);
  if (!ok) return false;
  if (row.totp_secret_enc) {
    const secret = await decryptTotpSecret(row.totp_secret_enc, env.JWT_SECRET);
    const counter = secret
      ? await verifyTotpCode(secret, body?.totp_code ?? body?.code) : null;
    if (counter === null || counter <= row.totp_last_counter) return false;
    const claimed = await env.DB.prepare(
      `UPDATE users SET totp_last_counter = ?
       WHERE id = ? AND totp_last_counter < ? RETURNING id`,
    ).bind(counter, userId, counter).first<{ id: string }>();
    if (!claimed) return false;
  }
  return true;
}

function mediaUrl(origin: string, key: string | null): string | null {
  return key ? `${origin}/media/${key}` : null;
}

// Stored public_key is JWK JSON text; the API serves the parsed
// object (or null when the user has not published a key yet).
function parsePublicKey(text: string | null | undefined): unknown {
  if (!text) return null;
  try { return JSON.parse(text); } catch { return null; }
}

// Personal invite link (migration 0018): the public register page
// with ?ref=<username>; the register handler stores it as
// users.invited_by. Attribution only, no rewards.
function inviteLinkFor(username: string): string {
  return `https://mrtinmlr.github.io/Dixlen/register/?ref=${encodeURIComponent(username)}`;
}

// viewerId = the authenticated requester ("" / omitted = anyone
// else). guest_expires_at and username_changed_at are the owner's
// own account state, not public profile data: they are emitted
// only when the viewer IS the row's owner.
function publicUser(row: UserRow, origin: string, viewerId = "") {
  const isOwner = viewerId !== "" && viewerId === row.id;
  return {
    id: row.id,
    username: row.username,
    display_name: row.display_name,
    bio: row.bio ?? "",
    avatar_key: row.avatar_key ?? null,
    avatar_url: mediaUrl(origin, row.avatar_key ?? null),
    is_bot: row.is_bot === 1,
    // Only when the select fetched it (auth/me/profile/search);
    // absent elsewhere rather than a guessed false for a guest.
    ...(row.is_guest !== undefined
      ? { is_guest: row.is_guest === 1 } : {}),
    ...(isOwner && row.is_guest === 1
      ? { guest_expires_at: row.guest_expires_at ?? null } : {}),
    is_private: row.is_private === 1,
    bio_links: (()=>{try{return JSON.parse(row.bio_links||'[]')}catch{return[]}})(),
    cover_key: row.cover_key ?? null,
    cover_url: mediaUrl(origin, row.cover_key ?? null),
    pronouns: row.pronouns ?? "",
    gender: row.gender ?? "",
    ai_generated_label: row.ai_generated_label === 1,
    is_professional: row.is_professional === 1,
    is_founder: row.username === 'mart1n',
    ...(isOwner && row.username_changed_at !== undefined ? { username_changed_at: row.username_changed_at, next_username_change_at: row.username_changed_at ? row.username_changed_at + 15*24*60*60*1000 : null } : {}),
    public_key: parsePublicKey(row.public_key),
    created_at: row.created_at,
    joined_at: row.created_at,
  };
}

// --- Posts (with repost state relative to the requester; me="" = anon) ---

interface PostJoined extends PostRow {
  author_username: string;
  author_display_name: string;
  author_avatar_key: string | null;
  author_is_bot: number;
  author_is_private?: number;
  author_public_key: string | null;
  author_bio: string;
  author_created_at: number;
  repost_count: number;
  reposted_by_me: number;
  like_count: number;
  liked_by_me: number;
  // Saved/bookmarked posts (migration 0019 post_saves).
  save_count: number;
  saved_by_me: number;
  comment_count: number;
  share_count: number;
  // Post reactions (migration 0017): summary as JSON text from
  // postSelect, plus the requester's own reaction (null = none).
  reactions_json?: string;
  my_reaction?: string | null;
  reposted_at?: number | null;
  // Highlight join fields (fetchHighlights only).
  highlight_id?: string;
  highlight_added_at?: number;
  audio_title?: string | null;
  audio_owner_username?: string | null;
  audio_media_key?: string | null;
  audio_use_count?: number;
  archived_at?: number | null;
  deleted_at?: number | null;
}

function postSelect(extra = ""): string {
  return `SELECT p.*, u.username AS author_username,
                 u.display_name AS author_display_name,
                 u.avatar_key AS author_avatar_key, u.is_bot AS author_is_bot, u.is_private AS author_is_private, u.public_key AS author_public_key,
                 u.bio AS author_bio, u.created_at AS author_created_at,
                 (SELECT COUNT(*) FROM reposts r WHERE r.post_id = p.id) AS repost_count,
                 EXISTS(SELECT 1 FROM reposts r2 WHERE r2.post_id = p.id AND r2.user_id = ?) AS reposted_by_me,
                 (SELECT COUNT(*) FROM post_likes l WHERE l.post_id = p.id) AS like_count,
                 EXISTS(SELECT 1 FROM post_likes l2 WHERE l2.post_id = p.id AND l2.user_id = ?) AS liked_by_me,
                 (SELECT COUNT(*) FROM post_saves s WHERE s.post_id = p.id) AS save_count,
                 EXISTS(SELECT 1 FROM post_saves s2 WHERE s2.post_id = p.id AND s2.user_id = ?) AS saved_by_me,
                 (SELECT COUNT(*) FROM post_comments c WHERE c.post_id = p.id) AS comment_count,
                 ${shareCountSql("p")} AS share_count,
                 COALESCE((SELECT json_group_array(json_object('reaction', reaction, 'count', cnt))
                   FROM (SELECT reaction, COUNT(*) AS cnt FROM post_reactions
                         WHERE post_id = p.id GROUP BY reaction)), '[]') AS reactions_json,
                 (SELECT reaction FROM post_reactions
                   WHERE post_id = p.id AND user_id = ?) AS my_reaction,
                 ra.title AS audio_title, au.username AS audio_owner_username,
                 ra.media_key AS audio_media_key,
                 (SELECT COUNT(*) FROM posts ap WHERE ap.audio_id = p.audio_id) AS audio_use_count
                 ${extra}
          FROM posts p JOIN users u ON u.id = p.author_id LEFT JOIN reel_audios ra ON ra.id = p.audio_id LEFT JOIN users au ON au.id = ra.owner_id`;
}

function serializeJoinedPost(post: PostJoined, origin: string) {
  return serializePost(post, {
    id: post.author_id, username: post.author_username,
    display_name: post.author_display_name, bio: post.author_bio,
    avatar_key: post.author_avatar_key, is_bot: post.author_is_bot,
    is_private: post.author_is_private ?? 0,
    public_key: post.author_public_key,
    created_at: post.author_created_at,
  }, origin);
}

// Two-phase page fetch (D1 quota, 2026-12-13): phase 1 pages post
// ids (plus any extraSelect fields) with only the author join and
// the WHERE/ORDER/LIMIT, so the expression indexes in migration
// 0020 can walk in published order and stop at the limit. Phase 2
// runs postSelect's nine correlated count/exists subqueries ONLY
// for the page's ids. The old single query let SQLite evaluate
// those subqueries for every candidate row feeding the sorter --
// on the feed that was every post in the table, each paying a
// full messages scan for share_count (pre-0020) -- before LIMIT
// discarded all but a page.
async function fetchPostRowsByIds(
  env: Env, me: string, ids: string[],
): Promise<Map<string, PostJoined>> {
  const byId = new Map<string, PostJoined>();
  const unique = [...new Set(ids)];
  // D1 caps bound parameters at 100; postSelect binds me x4.
  for (let i = 0; i < unique.length; i += 90) {
    const chunk = unique.slice(i, i + 90);
    const placeholders = chunk.map(() => "?").join(",");
    const { results } = await env.DB.prepare(
      `${postSelect()} WHERE p.id IN (${placeholders})`,
    ).bind(me, me, me, me, ...chunk).all<PostJoined>();
    for (const row of results) byId.set(row.id, row);
  }
  return byId;
}

async function fetchPosts(
  env: Env, origin: string, me: string, where: string, binds: unknown[],
  limit: number,
  order = "COALESCE(p.publish_at, p.created_at) DESC, p.id DESC",
  extraSelect = "", extraFrom = "",
  // Only the author's own scheduled list and the single-post author
  // preview may see not-yet-due posts; everything else is filtered.
  includeScheduled = false,
  includeHidden = false,
) {
  // Private accounts (0016): a private author's posts are visible
  // only to the author and their followers, on every surface that
  // goes through here (profile, feed/explore, search, single post,
  // reposts). Anonymous me="" never matches either arm, so the
  // anonymous gate is a plain is_private check with no EXISTS seek
  // per candidate row.
  const clauses = [
    ...(where ? [`(${where})`] : []),
    ...(includeScheduled ? [] : [publishedSql("p")]),
    ...(includeHidden ? [] : ["p.archived_at IS NULL AND p.deleted_at IS NULL"]),
    ...(me
      ? [`(u.is_private = 0 OR p.author_id = ? OR EXISTS (
           SELECT 1 FROM follows pf
           WHERE pf.follower_id = ? AND pf.followee_id = p.author_id))`,
         // Block enforcement on every post surface (feed, explore,
         // search, profile tabs, single post): a block in either
         // direction hides the author's posts from the viewer.
         `(p.author_id = ? OR NOT EXISTS (
           SELECT 1 FROM blocks pb
           WHERE (pb.blocker_id = ? AND pb.blocked_id = p.author_id)
              OR (pb.blocker_id = p.author_id AND pb.blocked_id = ?)))`]
      : ["u.is_private = 0"]),
  ];
  const { results: page } = await env.DB.prepare(
    `SELECT p.id AS id ${extraSelect}
     FROM posts p JOIN users u ON u.id = p.author_id ${extraFrom}
     ${clauses.length ? `WHERE ${clauses.join(" AND ")}` : ""}
     ORDER BY ${order} LIMIT ?`,
  ).bind(...binds, ...(me ? [me, me, me, me, me] : []), limit)
    .all<PostJoined & { id: string }>();
  if (page.length === 0) return [];
  const rowsById = await fetchPostRowsByIds(env, me, page.map((r) => r.id));
  const posts: ReturnType<typeof serializeJoinedPost>[] = [];
  for (const entry of page) {
    const row = rowsById.get(entry.id);
    if (!row) continue;
    // extraSelect fields (reposted_at, highlight_id/added_at) come
    // from phase 1; a post can appear once per highlight, so copy.
    posts.push(serializeJoinedPost(
      { ...row, reposted_at: entry.reposted_at,
        highlight_id: entry.highlight_id,
        highlight_added_at: entry.highlight_added_at },
      origin,
    ));
  }
  return posts;
}

async function userCounts(env: Env, userId: string) {
  const row = await env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM posts WHERE author_id = ? AND kind = 'post' AND archived_at IS NULL AND deleted_at IS NULL AND ${publishedSql("posts")}) AS posts,
       (SELECT COUNT(*) FROM posts WHERE author_id = ? AND kind = 'reel' AND archived_at IS NULL AND deleted_at IS NULL AND ${publishedSql("posts")}) AS reels,
       (SELECT COUNT(*) FROM posts WHERE author_id = ? AND kind = 'story' AND created_at > ?) AS stories,
       (SELECT COUNT(*) FROM reposts r JOIN posts rp ON rp.id = r.post_id
         WHERE r.user_id = ? AND rp.archived_at IS NULL AND rp.deleted_at IS NULL AND ${publishedSql("rp")}) AS reposts,
       (SELECT COUNT(*) FROM follows WHERE followee_id = ?) AS followers,
       (SELECT COUNT(*) FROM follows WHERE follower_id = ?) AS following,
       (SELECT COUNT(*) FROM highlights WHERE user_id = ?) AS highlights,
       (SELECT COUNT(*) FROM post_reactions pr JOIN posts lp ON lp.id = pr.post_id
         WHERE lp.author_id = ? AND lp.kind IN ('post', 'reel') AND lp.archived_at IS NULL AND lp.deleted_at IS NULL) AS likes`,
  ).bind(userId, userId, userId, storyCutoff(), userId, userId, userId, userId, userId).first<{
    posts: number; reels: number; stories: number; reposts: number;
    followers: number; following: number; highlights: number; likes: number;
  }>();
  const posts = row?.posts ?? 0;
  const reels = row?.reels ?? 0;
  return {
    posts, reels, stories: row?.stories ?? 0, reposts: row?.reposts ?? 0,
    followers: row?.followers ?? 0, following: row?.following ?? 0,
    post_count: posts + reels, reel_count: reels,
    repost_count: row?.reposts ?? 0,
    follower_count: row?.followers ?? 0, following_count: row?.following ?? 0,
    highlights: row?.highlights ?? 0,
    likes_count: row?.likes ?? 0,
  };
}


// --- Highlights (migration 0014) -----------------------------------
// Saved own stories as titled profile collections. Items are full
// post objects in added order and deliberately include EXPIRED
// stories: saving a story before its 24h deadline exempts it from
// purgeExpiredStories (below), and the highlight is then the only
// place it remains reachable -- tray, ring, feed, search and
// GET /posts/:id keep filtering it out as expired. Empty highlights
// are the owner's business only; other viewers (and anonymous)
// never see a title with nothing in it.
interface HighlightRow {
  id: string;
  user_id: string;
  title: string;
  cover_post_id: string | null;
  created_at: number;
}

async function fetchHighlights(
  env: Env, origin: string, me: string, ownerId: string,
  onlyHighlightId?: string,
) {
  // SQL-side caps (quota audit): at most 50 highlights in a bundle
  // (1 when onlyHighlightId is set, for write responses), at most
  // 20 items per highlight in a bundle / 100 for a single one,
  // enforced by ROW_NUMBER in SQL -- never load 10,000 items and
  // cap in JS after paying postSelect's subqueries for all of them.
  const perHighlightCap = onlyHighlightId ? 100 : 20;
  const { results: rows } = await env.DB.prepare(
    `SELECT id, user_id, title, cover_post_id, created_at
     FROM highlights WHERE user_id = ?${onlyHighlightId ? " AND id = ?" : ""}
     ORDER BY created_at ASC, id ASC LIMIT ${onlyHighlightId ? 1 : 50}`,
  ).bind(...(onlyHighlightId ? [ownerId, onlyHighlightId] : [ownerId]))
    .all<HighlightRow>();
  if (rows.length === 0) return [];
  const { results: itemPage } = await env.DB.prepare(
    `SELECT id, highlight_id, highlight_added_at FROM (
       SELECT hi.post_id AS id, hi.highlight_id AS highlight_id,
              hi.created_at AS highlight_added_at,
              ROW_NUMBER() OVER (
                PARTITION BY hi.highlight_id
                ORDER BY hi.created_at ASC, p.created_at ASC, p.id ASC
              ) AS rn
       FROM highlight_items hi
       JOIN highlights h ON h.id = hi.highlight_id
       JOIN posts p ON p.id = hi.post_id
       WHERE h.user_id = ?${onlyHighlightId ? " AND hi.highlight_id = ?" : ""}
     ) WHERE rn <= ${perHighlightCap}
     ORDER BY highlight_added_at ASC, id ASC
     LIMIT ${onlyHighlightId ? 100 : 1000}`,
  ).bind(...(onlyHighlightId ? [ownerId, onlyHighlightId] : [ownerId]))
    .all<{ id: string; highlight_id: string; highlight_added_at: number }>();
  const itemRowsById = await fetchPostRowsByIds(env, me, itemPage.map((r) => r.id));
  const itemRows = itemPage.flatMap((entry) => {
    const row = itemRowsById.get(entry.id);
    return row ? [{ ...row, highlight_id: entry.highlight_id,
      highlight_added_at: entry.highlight_added_at }] : [];
  });
  const itemsByHighlight = new Map<string, ReturnType<typeof serializeJoinedPost>[]>();
  for (const item of itemRows) {
    const list = itemsByHighlight.get(item.highlight_id!) ?? [];
    if (list.length < perHighlightCap) list.push(serializeJoinedPost(item, origin));
    itemsByHighlight.set(item.highlight_id!, list);
  }
  return rows
    .map((row) => {
      const items = itemsByHighlight.get(row.id) ?? [];
      const cover = items.find((item) => item.id === row.cover_post_id) ?? items[0] ?? null;
      return {
        id: row.id,
        user_id: row.user_id,
        title: row.title,
        cover_post_id: cover?.id ?? row.cover_post_id,
        cover,
        cover_url: cover?.media_url ?? null,
        item_count: items.length,
        items,
        created_at: row.created_at,
      };
    })
    .filter((highlight) => me === ownerId || highlight.item_count > 0);
}

async function fetchOneHighlight(
  env: Env, origin: string, me: string, ownerId: string, highlightId: string,
) {
  const all = await fetchHighlights(env, origin, me, ownerId, highlightId);
  return all[0] ?? null;
}

// --- Notes (migration 0013) ----------------------------------------
// One <=60-char thought per user, 24h life. Visible to yourself,
// people who follow you, and your DM contacts; never anonymous and
// never across a block in either direction.
const NOTE_TTL_MS = 24 * 60 * 60 * 1000;
const NOTE_MAX_CHARS = 60;

interface NoteRow {
  user_id: string;
  username: string;
  display_name: string;
  avatar_key: string | null;
  is_bot: number;
  body: string;
  created_at: number;
  expires_at: number;
}

function serializeNote(row: NoteRow, origin: string, me: string) {
  return {
    user_id: row.user_id,
    username: row.username,
    display_name: row.display_name,
    avatar_url: mediaUrl(origin, row.avatar_key),
    is_bot: row.is_bot === 1,
    user: {
      id: row.user_id,
      username: row.username,
      display_name: row.display_name,
      avatar_url: mediaUrl(origin, row.avatar_key),
      is_bot: row.is_bot === 1,
    },
    body: row.body,
    text: row.body,
    note: row.body,
    created_at: row.created_at,
    expires_at: row.expires_at,
    is_own: row.user_id === me,
    mine: row.user_id === me,
  };
}

// The note on `ownerId`'s profile as seen by `viewerId` ("" = anon,
// who never sees notes), or null when there is none / it expired /
// the viewer is not a follower or DM contact / a block exists.
async function noteForViewer(
  env: Env, ownerId: string, viewerId: string, origin: string,
) {
  if (!viewerId) return null;
  const row = await env.DB.prepare(
    `SELECT n.user_id, u.username, u.display_name, u.avatar_key,
            u.is_bot, n.body, n.created_at, n.expires_at
     FROM notes n JOIN users u ON u.id = n.user_id
     WHERE n.user_id = ? AND n.expires_at > ?
       AND (
         ? = n.user_id
         OR (
           NOT EXISTS (
             SELECT 1 FROM blocks b
             WHERE (b.blocker_id = ? AND b.blocked_id = n.user_id)
                OR (b.blocker_id = n.user_id AND b.blocked_id = ?)
           )
           AND (
             EXISTS (
               SELECT 1 FROM follows f
               WHERE f.follower_id = ? AND f.followee_id = n.user_id
             )
             OR EXISTS (
               SELECT 1 FROM participants p1
               JOIN participants p2 ON p2.conversation_id = p1.conversation_id
               JOIN conversations c ON c.id = p1.conversation_id AND c.kind = 'dm'
               WHERE p1.user_id = ? AND p2.user_id = n.user_id
             )
           )
         )
       )`,
  ).bind(ownerId, Date.now(), viewerId, viewerId, viewerId, viewerId, viewerId)
    .first<NoteRow>().catch(() => null);
  return row ? serializeNote(row, origin, viewerId) : null;
}

// Can `me` ("" = anon) see this account's content? Public: yes.
// Private: only the owner and followers. Follow is instant in this
// version (no request/approval), which the Settings UI states.
async function canViewContent(
  env: Env, owner: { id: string; is_private?: number }, me: string,
): Promise<boolean> {
  if (owner.is_private !== 1 || me === owner.id) return true;
  if (!me) return false;
  const row = await env.DB.prepare(
    "SELECT 1 AS ok FROM follows WHERE follower_id = ? AND followee_id = ?",
  ).bind(me, owner.id).first();
  return !!row;
}

// Same check by author id, for post actions (like/repost/view/share
// on a private author's post 404 for non-followers, like the read).
async function canViewAuthor(env: Env, authorId: string, me: string): Promise<boolean> {
  if (authorId === me) return true;
  // One seek: privacy + block in either direction. A block makes
  // the author's content invisible/unactionable (like, repost,
  // save, reaction, view, share, comment, poll) exactly like a
  // private account the viewer does not follow.
  const row = await env.DB.prepare(
    `SELECT u.is_private AS is_private,
            EXISTS(SELECT 1 FROM blocks b
                   WHERE (b.blocker_id = ? AND b.blocked_id = u.id)
                      OR (b.blocker_id = u.id AND b.blocked_id = ?)) AS blocked
     FROM users u WHERE u.id = ?`,
  ).bind(me, me, authorId).first<{ is_private: number; blocked: number }>();
  if (!row) return true;
  if (me && row.blocked === 1) return false;
  if (row.is_private !== 1) return true;
  if (!me) return false;
  const follow = await env.DB.prepare(
    "SELECT 1 AS ok FROM follows WHERE follower_id = ? AND followee_id = ?",
  ).bind(me, authorId).first();
  return !!follow;
}

// Full public profile payload: user + counts + tabs. me="" = anon
// (reposted_by_me false, blocked_by_me false).
async function profilePayload(
  env: Env, row: UserRow, origin: string, me: string, limit = 30,
) {
  const counts = await userCounts(env, row.id);
  let blockedByMe = false;
  if (me && me !== row.id) {
    const block = await env.DB.prepare(
      "SELECT 1 AS ok FROM blocks WHERE blocker_id = ? AND blocked_id = ?",
    ).bind(me, row.id).first();
    blockedByMe = !!block;
  }
  const canView = await canViewContent(env, row, me);
  const isFollowing = !!me && me !== row.id && (await env.DB.prepare(
    "SELECT 1 AS ok FROM follows WHERE follower_id = ? AND followee_id = ?",
  ).bind(me, row.id).first()) !== null;
  const [posts, reels, stories, reposts, highlights] = !canView
    ? [[], [], [], [], []] as const
    : await Promise.all([
    // Cheaper bundle: the profile payload is the most expensive
    // anonymous read, so secondary tabs cap at 20 here; clients
    // page the dedicated /posts|/reposts endpoints for more.
    fetchPosts(env, origin, me, "p.author_id = ? AND p.kind = 'post'", [row.id], limit),
    fetchPosts(env, origin, me, "p.author_id = ? AND p.kind = 'reel'", [row.id], Math.min(limit, 20)),
    fetchPosts(
      env, origin, me,
      "p.author_id = ? AND p.kind = 'story' AND p.created_at > ?",
      [row.id, storyCutoff()], Math.min(limit, 20),
    ),
    fetchPosts(
      env, origin, me,
      "rp.user_id = ? AND NOT (p.kind = 'story' AND p.created_at <= ?)",
      [row.id, storyCutoff()], Math.min(limit, 20),
      "rp.created_at DESC, p.id DESC", ", rp.created_at AS reposted_at",
      "JOIN reposts rp ON rp.post_id = p.id",
    ),
    fetchHighlights(env, origin, me, row.id),
  ]);
  const note = canView ? await noteForViewer(env, row.id, me, origin) : null;
  return {
    user: {
      ...publicUser(row, origin, me),
      post_count: counts.post_count, reel_count: counts.reel_count,
      repost_count: counts.repost_count, follower_count: counts.follower_count, following_count: counts.following_count, likes_count: counts.likes_count,
      blocked_by_me: blockedByMe,
      is_following: isFollowing,
      can_view_content: canView,
      // Active note (null when none/expired/not visible to viewer).
      note,
    },
    note,
    counts, posts, reels, stories, reposts, highlights,
  };
}

// Nicknames I set in this conversation: {username: nickname}.
// Private to the setter; other participants never see them.
async function nicknamesFor(
  env: Env, conversationId: string, setterId: string,
): Promise<Record<string, string>> {
  const { results } = await env.DB.prepare(
    `SELECT u.username AS username, n.nickname AS nickname
     FROM conversation_nicknames n JOIN users u ON u.id = n.target_id
     WHERE n.conversation_id = ? AND n.setter_id = ?`,
  ).bind(conversationId, setterId).all<{ username: string; nickname: string }>();
  return Object.fromEntries(results.map((r) => [r.username, r.nickname]));
}

// Delete stored media bytes for keys nothing references any more.
// Story/disappearing purges used to delete only the post/message
// row: the bytes stayed fetchable forever at the public
// /media/<key> URL anyone who saw the story/message already had.
// Call AFTER the referencing rows are deleted; a key still used by
// another post (media or poster), message, avatar or conversation
// avatar is kept. Best-effort per key, like removeProfileAvatar.
// Origin this isolate last served the API on; media cache keys are
// full URLs, so purging the Cache API copy needs it. Set per
// request in handleFetch. The known production origins are always
// tried too. Honest limit: caches.default.delete only clears the
// current colo, and browsers holding the immutable response cannot
// be recalled at all -- this stops the API itself re-serving
// purged bytes from its own cache in this colo.
let lastApiOrigin = "";
async function purgeMediaCache(key: string): Promise<void> {
  const origins = new Set([
    lastApiOrigin,
    "https://dixlen-api.dixlen.workers.dev",
    "https://api.dixlen.com",
  ].filter(Boolean));
  for (const origin of origins) {
    await caches.default.delete(
      new Request(`${origin}/media/${key}`, { method: "GET" }),
    ).catch(() => false);
  }
}

async function deleteUnreferencedMedia(
  env: Env, keys: Array<string | null | undefined>, cap = 200,
): Promise<void> {
  const unique = [...new Set(keys.filter(
    (k): k is string => typeof k === "string" && k.length > 0))].slice(0, cap);
  // Chunked: ONE reference-check query + one delete batch per 10
  // keys (was 3 queries per key, which blew the 50-queries-per-
  // invocation cap on account/group deletion). A key still used
  // by any post (media/poster/360p/720p variant), reel audio,
  // message, avatar, cover or conversation avatar/wallpaper is kept.
  // 10 keys x 10 reference unions = 100 bound params (D1 cap).
  for (let i = 0; i < unique.length; i += 10) {
    const chunk = unique.slice(i, i + 10);
    const ph = chunk.map(() => "?").join(",");
    const { results: referenced } = await env.DB.prepare(
      `SELECT media_key AS k FROM posts WHERE media_key IN (${ph})
       UNION SELECT poster_key FROM posts WHERE poster_key IN (${ph})
       UNION SELECT media_360_key FROM posts WHERE media_360_key IN (${ph})
       UNION SELECT media_720_key FROM posts WHERE media_720_key IN (${ph})
       UNION SELECT media_key FROM reel_audios WHERE media_key IN (${ph})
       UNION SELECT media_key FROM messages WHERE media_key IN (${ph})
       UNION SELECT avatar_key FROM users WHERE avatar_key IN (${ph})
       UNION SELECT cover_key FROM users WHERE cover_key IN (${ph})
       UNION SELECT avatar_key FROM conversations WHERE avatar_key IN (${ph})
       UNION SELECT wallpaper_key FROM conversations WHERE wallpaper_key IN (${ph})`,
    ).bind(...chunk, ...chunk, ...chunk, ...chunk, ...chunk, ...chunk, ...chunk, ...chunk, ...chunk, ...chunk)
      .all<{ k: string }>().catch(() => ({ results: chunk.map((k) => ({ k })) }));
    const referencedSet = new Set(referenced.map((r) => r.k));
    const dead = chunk.filter((k) => !referencedSet.has(k));
    if (dead.length === 0) continue;
    const dph = dead.map(() => "?").join(",");
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM media_chunks WHERE key IN (${dph})`).bind(...dead),
      env.DB.prepare(`DELETE FROM media_objects WHERE key IN (${dph})`).bind(...dead),
    ]).catch(() => {});
    for (const key of dead) {
      if (env.MEDIA) await env.MEDIA.delete(key).catch(() => {});
      await purgeMediaCache(key);
    }
  }
}

// Hard-delete expired disappearing messages (reactions, pin and
// reply references first so FKs cannot block the delete).
let lastGlobalPurgeAt = 0;
async function purgeExpired(env: Env, conversationId?: string): Promise<void> {
  const now = Date.now();
  // Quota: this used to run a 4-DELETE batch on every conversation
  // list / contacts / conversation-route read, each DELETE
  // re-evaluating the expired subquery even when nothing had
  // expired. Now: the global sweep is throttled to once a minute
  // per isolate, and every sweep first probes the expires index
  // (one seek) and skips the batch when nothing is expired. The
  // conversation-scoped sweep is not throttled (disappearing
  // messages must vanish on read), but the probe still gates it.
  if (!conversationId) {
    if (now - lastGlobalPurgeAt < 60_000) return;
    lastGlobalPurgeAt = now;
  }
  const probe = await env.DB.prepare(
    `SELECT 1 AS ok FROM messages
     WHERE expires_at IS NOT NULL AND expires_at <= ?${
       conversationId ? " AND conversation_id = ?" : ""} LIMIT 1`,
  ).bind(...(conversationId ? [now, conversationId] : [now]))
    .first().catch(() => ({ ok: 1 }));
  if (!probe) return;
  const scope = conversationId ? " AND conversation_id = ?" : "";
  const binds: unknown[] = conversationId ? [now, conversationId] : [now];
  const expired = `SELECT id FROM messages WHERE expires_at IS NOT NULL AND expires_at <= ?${scope}`;
  // Capture media keys before the rows go: the bytes must be
  // deleted too, not just unlinked (see deleteUnreferencedMedia).
  const { results: mediaRows } = await env.DB.prepare(
    `SELECT media_key FROM messages
     WHERE expires_at IS NOT NULL AND expires_at <= ?${scope}
       AND media_key IS NOT NULL LIMIT 200`,
  ).bind(...binds).all<{ media_key: string }>().catch(
    () => ({ results: [] as Array<{ media_key: string }> }));
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM message_reactions WHERE message_id IN (${expired})`).bind(...binds),
    env.DB.prepare(`DELETE FROM message_hides WHERE message_id IN (${expired})`).bind(...binds),
    env.DB.prepare(`UPDATE conversations SET pinned_message_id = NULL WHERE pinned_message_id IN (${expired})`).bind(...binds),
    env.DB.prepare(`UPDATE messages SET reply_to_id = NULL WHERE reply_to_id IN (${expired})`).bind(...binds),
    env.DB.prepare(`DELETE FROM messages WHERE expires_at IS NOT NULL AND expires_at <= ?${scope}`).bind(...binds),
  ]);
  await deleteUnreferencedMedia(env, mediaRows.map((r) => r.media_key));
}

// Hard-delete stories past their 24h life (likes/reposts first,
// share messages keep their row with post_id nulled — same as a
// manual post delete). Called opportunistically from feed/search/
// profile/conversation reads; every read also filters by cutoff, so
// an expired story is invisible even before this runs.
//
// Highlight exemption (migration 0014): a story saved into a
// highlight before its deadline is NOT purged while any
// highlight_items row references it — the highlight keeps it
// viewable after expiry, everywhere else it stays expired/hidden.
// Deleting the last item/highlight reference makes it purgeable
// again; those handlers call this right after, so an orphaned
// expired story does not linger. A story never saved in time is
// hard-deleted here and cannot be rescued afterwards.
let lastStoryPurgeAt = 0;
async function purgeExpiredStories(env: Env, force = false): Promise<void> {
  // Quota: an 8-DELETE batch used to run on every feed / search /
  // profile / conversation read. Expired stories are already
  // filtered out of every read by the 24h cutoff, so the hard
  // delete is hygiene: throttle to once per 5 minutes per isolate
  // (highlight delete handlers pass force, preserving their
  // immediate-orphan-purge semantics) and probe first -- one index
  // seek instead of eight DELETEs when nothing has expired.
  const nowMs = Date.now();
  if (!force && nowMs - lastStoryPurgeAt < 300_000) return;
  lastStoryPurgeAt = nowMs;
  const cutoff = storyCutoff();
  const probe = await env.DB.prepare(
    `SELECT 1 AS ok FROM posts WHERE kind = 'story' AND created_at <= ?
       AND id NOT IN (SELECT post_id FROM highlight_items) LIMIT 1`,
  ).bind(cutoff).first().catch(() => ({ ok: 1 }));
  if (!probe) return;
  const expired = `SELECT id FROM posts WHERE kind = 'story' AND created_at <= ?
    AND id NOT IN (SELECT post_id FROM highlight_items)`;
  // Capture media/poster keys before the rows go: expired story
  // bytes must not stay fetchable at their public /media/<key> URL
  // (a story_reply snapshot referencing the same key keeps it).
  const { results: mediaRows } = await env.DB.prepare(
    `SELECT media_key, poster_key, media_360_key, media_720_key
       FROM posts WHERE id IN (${expired})
       AND (media_key IS NOT NULL OR poster_key IS NOT NULL
         OR media_360_key IS NOT NULL OR media_720_key IS NOT NULL)
       LIMIT 200`,
  ).bind(cutoff).all<{
    media_key: string | null; poster_key: string | null;
    media_360_key: string | null; media_720_key: string | null;
  }>().catch(() => ({
      results: [] as Array<{
        media_key: string | null; poster_key: string | null;
        media_360_key: string | null; media_720_key: string | null;
      }>,
    }));
  await env.DB.batch([
    // Notifications first: notifications.comment_id references
    // post_comments, so deleting comments first FK-fails when a
    // comment notification exists.
    env.DB.prepare(`DELETE FROM notifications WHERE post_id IN (${expired})`).bind(cutoff),
    env.DB.prepare(`DELETE FROM post_likes WHERE post_id IN (${expired})`).bind(cutoff),
    env.DB.prepare(`DELETE FROM reposts WHERE post_id IN (${expired})`).bind(cutoff),
    env.DB.prepare(`DELETE FROM post_comments WHERE post_id IN (${expired})`).bind(cutoff),
    env.DB.prepare(`DELETE FROM post_reactions WHERE post_id IN (${expired})`).bind(cutoff),
    env.DB.prepare(`DELETE FROM post_saves WHERE post_id IN (${expired})`).bind(cutoff),
    // Shares lose their summary; story_reply rows keep post_id +
    // their snapshot so the card can say the story expired.
    env.DB.prepare(`UPDATE messages SET post_id = NULL WHERE post_id IN (${expired}) AND kind != 'story_reply'`).bind(cutoff),
    env.DB.prepare(`DELETE FROM posts WHERE id IN (${expired})`).bind(cutoff),
  ]);
  await deleteUnreferencedMedia(env, mediaRows.flatMap((r) => [
    r.media_key, r.poster_key, r.media_360_key, r.media_720_key,
  ]));
}

// Targeted version of the story purge for highlight deletion: the
// global purgeExpiredStories caps its media capture at 200 rows
// across ALL expired stories, so one highlight's bytes could linger
// behind other people's backlog. Here the exact story ids that just
// lost a highlight reference are purged if (and only if) they are
// expired and no highlight references them any more. A still-live
// story is untouched: removing it from a highlight does not delete
// the story. Story-reply DM snapshots of a purged story lose their
// media reference too, so the bytes are actually deleted instead of
// staying fetchable through the snapshot (the reply text stays).
async function purgeOrphanedExpiredStories(
  env: Env, postIds: string[],
): Promise<void> {
  const ids = [...new Set(postIds.filter((id) => !!id))].slice(0, 100);
  if (ids.length === 0) return;
  const placeholders = ids.map(() => "?").join(",");
  const { results: doomed } = await env.DB.prepare(
    `SELECT id, media_key, poster_key, media_360_key, media_720_key
       FROM posts
     WHERE id IN (${placeholders}) AND kind = 'story'
       AND created_at <= ?
       AND id NOT IN (SELECT post_id FROM highlight_items)`,
  ).bind(...ids, storyCutoff()).all<{
    id: string; media_key: string | null; poster_key: string | null;
    media_360_key: string | null; media_720_key: string | null;
  }>().catch(() => ({
    results: [] as Array<{
      id: string; media_key: string | null; poster_key: string | null;
      media_360_key: string | null; media_720_key: string | null;
    }>,
  }));
  if (doomed.length === 0) return;
  const doomedIds = doomed.map((r) => r.id);
  const dp = doomedIds.map(() => "?").join(",");
  await env.DB.batch([
    env.DB.prepare(
      `DELETE FROM notifications WHERE post_id IN (${dp})`).bind(...doomedIds),
    env.DB.prepare(
      `DELETE FROM post_likes WHERE post_id IN (${dp})`).bind(...doomedIds),
    env.DB.prepare(
      `DELETE FROM reposts WHERE post_id IN (${dp})`).bind(...doomedIds),
    env.DB.prepare(
      `DELETE FROM post_comments WHERE post_id IN (${dp})`).bind(...doomedIds),
    env.DB.prepare(
      `DELETE FROM post_reactions WHERE post_id IN (${dp})`).bind(...doomedIds),
    env.DB.prepare(
      `DELETE FROM post_saves WHERE post_id IN (${dp})`).bind(...doomedIds),
    env.DB.prepare(
      `UPDATE messages SET post_id = NULL
       WHERE post_id IN (${dp}) AND kind != 'story_reply'`).bind(...doomedIds),
    // Snapshot media of story replies to the purged stories: scrub
    // the reference so deleteUnreferencedMedia can delete the bytes.
    env.DB.prepare(
      `UPDATE messages SET media_key = NULL, media_mime = NULL
       WHERE post_id IN (${dp}) AND kind = 'story_reply'`).bind(...doomedIds),
    env.DB.prepare(
      `DELETE FROM posts WHERE id IN (${dp})`).bind(...doomedIds),
  ]);
  await deleteUnreferencedMedia(env, doomed.flatMap((r) => [
    r.media_key, r.poster_key, r.media_360_key, r.media_720_key,
  ]));
}

// Expired-guest purge (migration 0026 left this as future work):
// throttled to once an hour per isolate, at most 10 guests per
// run, best-effort. Deleting the users row alone would FK-fail, so
// dependent rows go first in one batch keyed on the expired set;
// media bytes follow via deleteUnreferencedMedia (bounded).
let lastGuestPurgeAt = 0;
async function purgeExpiredGuests(env: Env): Promise<void> {
  const now = Date.now();
  if (now - lastGuestPurgeAt < 3_600_000) return;
  lastGuestPurgeAt = now;
  try {
    const { results: guests } = await env.DB.prepare(
      `SELECT id FROM users
       WHERE is_guest = 1 AND guest_expires_at IS NOT NULL
         AND guest_expires_at <= ?
       ORDER BY guest_expires_at ASC LIMIT 10`,
    ).bind(now).all<{ id: string }>();
    if (guests.length === 0) return;
    const ids = guests.map((g) => g.id);
    const ph = ids.map(() => "?").join(",");
    const guestPosts = `SELECT id FROM posts WHERE author_id IN (${ph})`;
    const guestMessages = `SELECT id FROM messages WHERE sender_id IN (${ph})`;
    const { results: mediaRows } = await env.DB.prepare(
      `SELECT key FROM media_objects WHERE owner_id IN (${ph})
       UNION SELECT media_key FROM posts
         WHERE author_id IN (${ph}) AND media_key IS NOT NULL
       UNION SELECT poster_key FROM posts
         WHERE author_id IN (${ph}) AND poster_key IS NOT NULL
       UNION SELECT media_360_key FROM posts
         WHERE author_id IN (${ph}) AND media_360_key IS NOT NULL
       UNION SELECT media_720_key FROM posts
         WHERE author_id IN (${ph}) AND media_720_key IS NOT NULL
       UNION SELECT media_key FROM messages
         WHERE sender_id IN (${ph}) AND media_key IS NOT NULL
       LIMIT 200`,
    ).bind(...ids, ...ids, ...ids, ...ids, ...ids, ...ids).all<{ key: string }>()
      .catch(() => ({ results: [] as Array<{ key: string }> }));
    const q = (sql: string, binds: unknown[] = ids) =>
      env.DB.prepare(sql).bind(...binds);
    await env.DB.batch([
      q(`DELETE FROM notifications WHERE user_id IN (${ph}) OR actor_id IN (${ph})`, [...ids, ...ids]),
      q(`DELETE FROM message_reactions WHERE user_id IN (${ph}) OR message_id IN (${guestMessages})`, [...ids, ...ids]),
      q(`DELETE FROM message_hides WHERE user_id IN (${ph}) OR message_id IN (${guestMessages})`, [...ids, ...ids]),
      q(`UPDATE messages SET reply_to_id = NULL WHERE reply_to_id IN (${guestMessages})`),
      q(`UPDATE messages SET forwarded_from_id = NULL WHERE forwarded_from_id IN (${guestMessages})`),
      q(`DELETE FROM messages WHERE sender_id IN (${ph})`),
      q(`DELETE FROM poll_votes WHERE user_id IN (${ph})`),
      q(`DELETE FROM poll_options WHERE poll_id IN (SELECT id FROM polls WHERE post_id IN (${guestPosts}))`),
      q(`DELETE FROM polls WHERE post_id IN (${guestPosts})`),
      q(`DELETE FROM save_collection_items WHERE post_id IN (${guestPosts})
           OR collection_id IN (SELECT id FROM save_collections WHERE user_id IN (${ph}))`, [...ids, ...ids]),
      q(`DELETE FROM save_collections WHERE user_id IN (${ph})`),
      q(`DELETE FROM highlight_items WHERE post_id IN (${guestPosts})
           OR highlight_id IN (SELECT id FROM highlights WHERE user_id IN (${ph}))`, [...ids, ...ids]),
      q(`UPDATE highlights SET cover_post_id = NULL WHERE cover_post_id IN (${guestPosts})`),
      q(`DELETE FROM highlights WHERE user_id IN (${ph})`),
      q(`DELETE FROM reposts WHERE user_id IN (${ph}) OR post_id IN (${guestPosts})`, [...ids, ...ids]),
      q(`DELETE FROM post_likes WHERE user_id IN (${ph}) OR post_id IN (${guestPosts})`, [...ids, ...ids]),
      q(`DELETE FROM post_reactions WHERE user_id IN (${ph}) OR post_id IN (${guestPosts})`, [...ids, ...ids]),
      q(`DELETE FROM post_saves WHERE user_id IN (${ph}) OR post_id IN (${guestPosts})`, [...ids, ...ids]),
      q(`DELETE FROM post_comments WHERE author_id IN (${ph}) OR post_id IN (${guestPosts})`, [...ids, ...ids]),
      q(`UPDATE messages SET post_id = NULL WHERE post_id IN (${guestPosts})`),
      q(`DELETE FROM saved_audios WHERE user_id IN (${ph})
           OR audio_id IN (SELECT id FROM reel_audios WHERE owner_id IN (${ph}))`, [...ids, ...ids]),
      q(`UPDATE posts SET audio_id = NULL, audio_mode = 'original'
           WHERE audio_id IN (SELECT id FROM reel_audios WHERE owner_id IN (${ph}))`),
      q(`DELETE FROM reel_audios WHERE owner_id IN (${ph})`),
      q(`DELETE FROM posts WHERE author_id IN (${ph})`),
      q(`DELETE FROM follows WHERE follower_id IN (${ph}) OR followee_id IN (${ph})`, [...ids, ...ids]),
      q(`DELETE FROM blocks WHERE blocker_id IN (${ph}) OR blocked_id IN (${ph})`, [...ids, ...ids]),
      q(`DELETE FROM close_friends WHERE user_id IN (${ph}) OR friend_id IN (${ph})`, [...ids, ...ids]),
      q(`DELETE FROM favorite_users WHERE user_id IN (${ph}) OR favorite_id IN (${ph})`, [...ids, ...ids]),
      q(`DELETE FROM reports WHERE reporter_id IN (${ph}) OR reported_id IN (${ph})`, [...ids, ...ids]),
      q(`DELETE FROM notes WHERE user_id IN (${ph})`),
      q(`DELETE FROM saved_gifs WHERE user_id IN (${ph})`),
      q(`DELETE FROM notification_prefs WHERE user_id IN (${ph})`),
      q(`DELETE FROM key_backups WHERE user_id IN (${ph})`),
      q(`DELETE FROM audit_log WHERE user_id IN (${ph})`),
      q(`DELETE FROM ws_tickets WHERE user_id IN (${ph})`),
      q(`DELETE FROM refresh_tokens WHERE user_id IN (${ph})`),
      q(`DELETE FROM conversation_nicknames WHERE setter_id IN (${ph}) OR target_id IN (${ph})`, [...ids, ...ids]),
      q(`DELETE FROM conversation_prefs WHERE user_id IN (${ph})`),
      q(`UPDATE conversations SET owner_id = NULL WHERE owner_id IN (${ph})`),
      q(`DELETE FROM participants WHERE user_id IN (${ph})`),
      q(`UPDATE users SET invited_by = NULL WHERE invited_by IN (${ph})`),
      q(`DELETE FROM users WHERE id IN (${ph}) AND is_guest = 1`),
    ]);
    await deleteUnreferencedMedia(env, mediaRows.map((r) => r.key), 200);
  } catch (err) {
    console.error("guest_purge_failed",
      err instanceof Error ? err.message : String(err));
  }
}

// --- Notifications (migration 0011) --------------------------------
// One row per event in the recipient's list: like / follow /
// repost / DM message / comment (migration 0015) / post reaction
// (migration 0017, respects the recipient's notification prefs).
// Rules that keep
// the list honest and unfloodable:
// - never notify yourself, and never notify a bot account (the AI
//   contacts cannot read a list; a row for them is pure junk);
// - like/follow/repost dedupe against an existing UNREAD row for
//   the same actor (+ post), and toggling the action off retracts
//   that unread row, so like-unlike-like cannot stack up;
// - DM messages throttle to one unread row per recipient +
//   conversation: further messages bump its created_at (and actor)
//   instead of adding rows. Reading the conversation marks it
//   read (see POST /conversations/:id/read). A muted conversation
//   creates no message notification at all.
// Notification writes are best-effort: the like/follow/message
// itself already succeeded, so a failed insert must not fail the
// action the user actually took. Errors are logged, not swallowed
// silently.

type NotificationType =
  "like" | "follow" | "repost" | "message" | "comment" | "reaction";

// Server-side notification preferences (migration 0017). No row =
// everything on. Reactions ride the "likes" pref (same engagement
// family); reposts have no pref yet and always send.
interface NotificationPrefs {
  likes: boolean;
  comments: boolean;
  follows: boolean;
  messages: boolean;
}
const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  likes: true, comments: true, follows: true, messages: true,
};

async function notificationPrefsFor(
  env: Env, userId: string,
): Promise<NotificationPrefs> {
  // Read on every notify() and GET /me; prefs change rarely.
  // 60s in-isolate cache, refreshed immediately by the PATCH
  // handler in the same isolate.
  const cached = cacheGet<NotificationPrefs>(`prefs:${userId}`);
  if (cached) return { ...cached };
  const row = await env.DB.prepare(
    "SELECT likes, comments, follows, messages FROM notification_prefs WHERE user_id = ?",
  ).bind(userId).first<{
    likes: number; comments: number; follows: number; messages: number;
  }>();
  const prefs = !row ? { ...DEFAULT_NOTIFICATION_PREFS } : {
    likes: row.likes === 1,
    comments: row.comments === 1,
    follows: row.follows === 1,
    messages: row.messages === 1,
  };
  cacheSet(`prefs:${userId}`, prefs, 60_000);
  return { ...prefs };
}

function prefAllows(prefs: NotificationPrefs, type: NotificationType): boolean {
  switch (type) {
    case "like":
    case "reaction":
      return prefs.likes;
    case "comment":
      return prefs.comments;
    case "follow":
      return prefs.follows;
    case "message":
      return prefs.messages;
    case "repost":
      return true;
  }
}

async function notify(env: Env, input: {
  userId: string;
  actorId: string;
  type: NotificationType;
  postId?: string | null;
  conversationId?: string | null;
  commentId?: string | null;
  reaction?: PostReaction | null;
}): Promise<void> {
  const { userId, actorId, type } = input;
  if (!userId || userId === actorId) return;
  const postId = input.postId ?? null;
  const conversationId = input.conversationId ?? null;
  const now = Date.now();
  try {
    // Block in either direction: never notify across it.
    const blocked = await env.DB.prepare(
      `SELECT 1 AS ok FROM blocks
       WHERE (blocker_id = ? AND blocked_id = ?)
          OR (blocker_id = ? AND blocked_id = ?)`,
    ).bind(userId, actorId, actorId, userId).first().catch(() => null);
    if (blocked) return;
    // Recipient opted out of this category: create nothing (and
    // for messages, do not bump an existing unread row either).
    // Rows already in their list stay; turning a pref off is not
    // a delete.
    if (!prefAllows(await notificationPrefsFor(env, userId), type)) return;
    if (type === "message") {
      // Bump the existing unread row for this conversation if
      // there is one; otherwise insert, unless the recipient
      // muted the chat or is a bot.
      const bumped = await env.DB.prepare(
        `UPDATE notifications SET created_at = ?, actor_id = ?
         WHERE user_id = ? AND conversation_id = ? AND type = 'message'
           AND read_at IS NULL`,
      ).bind(now, actorId, userId, conversationId).run();
      if (bumped.meta.changes > 0) return;
      await env.DB.prepare(
        `INSERT INTO notifications
           (id, user_id, actor_id, type, post_id, conversation_id, created_at, read_at)
         SELECT ?, ?, ?, 'message', NULL, ?, ?, NULL
         WHERE EXISTS (SELECT 1 FROM users WHERE id = ? AND is_bot = 0)
           AND NOT EXISTS (
             SELECT 1 FROM conversation_prefs
             WHERE user_id = ? AND conversation_id = ? AND muted = 1
           )`,
      ).bind(
        crypto.randomUUID(), userId, actorId, conversationId, now,
        userId, userId, conversationId,
      ).run();
      return;
    }
    if (type === "comment") {
      // Every comment is its own event (no unread dedupe like the
      // toggles): two comments are two things to read. The row
      // carries comment_id so deleting the comment retracts it.
      await env.DB.prepare(
        `INSERT INTO notifications
           (id, user_id, actor_id, type, post_id, conversation_id, comment_id, created_at, read_at)
         SELECT ?, ?, ?, 'comment', ?, NULL, ?, ?, NULL
         WHERE EXISTS (SELECT 1 FROM users WHERE id = ? AND is_bot = 0)`,
      ).bind(
        crypto.randomUUID(), userId, actorId, postId,
        input.commentId ?? null, now, userId,
      ).run();
      return;
    }
    if (type === "reaction") {
      // One unread row per actor + post, like the toggles; if the
      // actor changes their reaction while it is still unread,
      // the row follows (new reaction, bumped to the top) instead
      // of stacking a second row. Removing the reaction retracts
      // the unread row (retractNotification).
      const bumped = await env.DB.prepare(
        `UPDATE notifications SET reaction = ?, created_at = ?
         WHERE user_id = ? AND actor_id = ? AND type = 'reaction'
           AND post_id IS ? AND read_at IS NULL`,
      ).bind(input.reaction ?? null, now, userId, actorId, postId).run();
      if (bumped.meta.changes > 0) return;
      await env.DB.prepare(
        `INSERT INTO notifications
           (id, user_id, actor_id, type, post_id, conversation_id, reaction, created_at, read_at)
         SELECT ?, ?, ?, 'reaction', ?, NULL, ?, ?, NULL
         WHERE EXISTS (SELECT 1 FROM users WHERE id = ? AND is_bot = 0)`,
      ).bind(
        crypto.randomUUID(), userId, actorId, postId,
        input.reaction ?? null, now, userId,
      ).run();
      return;
    }
    await env.DB.prepare(
      `INSERT INTO notifications
         (id, user_id, actor_id, type, post_id, conversation_id, created_at, read_at)
       SELECT ?, ?, ?, ?, ?, NULL, ?, NULL
       WHERE EXISTS (SELECT 1 FROM users WHERE id = ? AND is_bot = 0)
         AND NOT EXISTS (
           SELECT 1 FROM notifications
           WHERE user_id = ? AND actor_id = ? AND type = ?
             AND post_id IS ? AND read_at IS NULL
         )`,
    ).bind(
      crypto.randomUUID(), userId, actorId, type, postId, now,
      userId, userId, actorId, type, postId,
    ).run();
  } catch (err) {
    console.error("notify_failed", type, err instanceof Error ? err.message : String(err));
  }
}

// Toggle off (unlike / unfollow / un-repost): retract the still-
// unread notification. A row the recipient already read stays —
// it was true when they saw it.
async function retractNotification(env: Env, input: {
  userId: string;
  actorId: string;
  type: NotificationType;
  postId?: string | null;
}): Promise<void> {
  if (!input.userId || input.userId === input.actorId) return;
  try {
    await env.DB.prepare(
      `DELETE FROM notifications
       WHERE user_id = ? AND actor_id = ? AND type = ?
         AND post_id IS ? AND read_at IS NULL`,
    ).bind(input.userId, input.actorId, input.type, input.postId ?? null).run();
  } catch (err) {
    console.error("notify_retract_failed", input.type, err instanceof Error ? err.message : String(err));
  }
}

// DM message (send or forward into a DM): notify the other
// participant. Groups/channels deliberately create no message
// notifications in this minimum version — the conversation list
// unread badge covers them, and per-group notification rules
// (mentions, mute levels) are their own design.
async function notifyDmMessage(
  env: Env, conversationId: string, actorId: string,
): Promise<void> {
  try {
    const other = await env.DB.prepare(
      `SELECT p.user_id AS user_id
       FROM participants p
       JOIN conversations c ON c.id = p.conversation_id
       WHERE p.conversation_id = ? AND p.user_id != ? AND c.kind = 'dm'`,
    ).bind(conversationId, actorId).first<{ user_id: string }>();
    if (other) {
      await notify(env, {
        userId: other.user_id, actorId, type: "message", conversationId,
      });
    }
  } catch (err) {
    console.error("notify_dm_failed", err instanceof Error ? err.message : String(err));
  }
}

async function unreadNotificationCount(env: Env, userId: string): Promise<number> {
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM notifications n
     WHERE n.user_id = ? AND n.read_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM blocks b
                        WHERE (b.blocker_id = n.user_id AND b.blocked_id = n.actor_id)
                           OR (b.blocker_id = n.actor_id AND b.blocked_id = n.user_id))`,
  ).bind(userId).first<{ n: number }>();
  return row?.n ?? 0;
}

function messageSelect(): string {
  return `
  SELECT m.*,
         u.username AS sender_username, u.display_name AS sender_display_name,
         u.avatar_key AS sender_avatar_key, u.is_bot AS sender_is_bot,
         r.sender_id AS reply_sender_id, r.body AS reply_body, r.kind AS reply_kind,
         r.deleted_at AS reply_deleted_at, r.created_at AS reply_created_at,
         r.enc AS reply_enc, r.iv AS reply_iv, ru.username AS reply_sender_username,
         sp.id AS shared_post_id, sp.kind AS shared_post_kind,
         sp.caption AS shared_post_caption, sp.media_key AS shared_post_media_key,
         sp.media_type AS shared_post_media_type, sp.created_at AS shared_post_created_at,
         spu.id AS shared_author_id, spu.username AS shared_author_username,
         spu.display_name AS shared_author_display_name,
         spu.avatar_key AS shared_author_avatar_key
  FROM messages m
  JOIN users u ON u.id = m.sender_id
  LEFT JOIN messages r ON r.id = m.reply_to_id
  LEFT JOIN users ru ON ru.id = r.sender_id
  LEFT JOIN posts sp ON sp.id = m.post_id AND ${publishedSql("sp")}
  LEFT JOIN users spu ON spu.id = sp.author_id`;
}

function excerpt(body: string | null | undefined): string {
  const text = body ?? "";
  return text.length > 120 ? `${text.slice(0, 120)}…` : text;
}

// One-line preview text for list/pin/reply surfaces. Encrypted
// bodies are ciphertext: never excerpt them, say so instead.
function previewBody(fields: {
  deleted_at?: number | null; enc?: number | null; kind?: string | null;
  body?: string | null; shared_kind?: string | null;
}, excerptPlain = false): string {
  if (fields.deleted_at) return "";
  if (fields.enc === 1) return "Message";
  if (fields.kind === "post_share") {
    return fields.shared_kind === "reel" ? "Shared a reel" : "Shared a post";
  }
  if (fields.kind === "voice") return "Voice message";
  if (fields.kind === "gif") return "GIF";
  if (fields.kind === "story_reply" || fields.kind === "note_reply") {
    const label = fields.kind === "story_reply" ? "Story reply" : "Note reply";
    const text = excerptPlain ? excerpt(fields.body) : (fields.body ?? "");
    return text ? `${label}: ${text}` : label;
  }
  // List/contacts last_body historically carries the full plain
  // body; pin/reply previews excerpt it. Keep both behaviours.
  return excerptPlain ? excerpt(fields.body) : (fields.body ?? "");
}

function serializeMessage(row: MessageRow, origin: string, reactions: ReactionSummary[] = []) {
  const {
    sender_username, sender_display_name, sender_avatar_key, sender_is_bot,
    reply_sender_id, reply_body, reply_kind, reply_deleted_at, reply_created_at,
    reply_sender_username, reply_enc, reply_iv,
    shared_post_id, shared_post_kind, shared_post_caption, shared_post_media_key,
    shared_post_media_type, shared_post_created_at, shared_author_id,
    shared_author_username, shared_author_display_name, shared_author_avatar_key,
    ...rest
  } = row;
  const postSummary = shared_post_id
    ? {
        id: shared_post_id,
        kind: shared_post_kind ?? null,
        caption: shared_post_caption ?? "",
        media_key: shared_post_media_key ?? null,
        media_url: mediaUrl(origin, shared_post_media_key ?? null),
        media_type: shared_post_media_type ?? null,
        created_at: shared_post_created_at ?? null,
        author_id: shared_author_id ?? null,
        author_username: shared_author_username ?? null,
        author_display_name: shared_author_display_name ?? null,
        author_avatar_url: mediaUrl(origin, shared_author_avatar_key ?? null),
        author: {
          id: shared_author_id ?? null,
          username: shared_author_username ?? null,
          display_name: shared_author_display_name ?? null,
          avatar_url: mediaUrl(origin, shared_author_avatar_key ?? null),
        },
      }
    : row.kind === "story_reply" && row.post_id
      ? {
          // Story purged/deleted: send-time snapshot.
          id: row.post_id,
          kind: "story",
          caption: row.context_text ?? "",
          media_key: row.media_key ?? null,
          media_url: mediaUrl(origin, row.media_key),
          media_type: row.media_mime ?? null,
          created_at: null,
          author_id: null,
          author_username: row.context_username ?? null,
          author_display_name: null,
          author_avatar_url: null,
          author: {
            id: null,
            username: row.context_username ?? null,
            display_name: null,
            avatar_url: null,
          },
        }
      : null;
  return {
    ...rest,
    enc: row.enc ?? 0,
    iv: row.iv ?? null,
    post_id: row.post_id ?? null,
    duration_ms: row.duration_ms ?? null,
    // Frontend contract name for the same value (milliseconds),
    // plus seconds for display code that thinks in seconds.
    duration: row.duration_ms ?? null,
    duration_seconds: row.duration_ms ? row.duration_ms / 1000 : null,
    context_text: row.context_text ?? null,
    context_username: row.context_username ?? null,
    // story_reply: true once the story is gone (purged at 24h or
    // deleted) or past its 24h life but not purged yet (e.g. kept
    // by a highlight). The snapshot fields below still render.
    story_expired: row.kind === "story_reply"
      ? (!shared_post_id ||
         isExpiredStory(shared_post_kind ?? "", shared_post_created_at ?? 0))
      : false,
    // Embedded summary for kind=post_share; null when the shared
    // post has since been deleted (post_id then reads null too).
    // For story_reply it is the live story summary, or the send-time
    // snapshot once the story is gone (story_expired then true).
    post: postSummary,
    story: row.kind === "story_reply" ? postSummary : null,
    media_url: row.media_url ?? mediaUrl(origin, row.media_key),
    sender_username: sender_username ?? null,
    sender: {
      id: row.sender_id,
      username: sender_username ?? null,
      display_name: sender_display_name ?? null,
      avatar_url: mediaUrl(origin, sender_avatar_key ?? null),
      is_bot: sender_is_bot === 1,
    },
    reply_to: row.reply_to_id
      ? {
          id: row.reply_to_id,
          sender_id: reply_sender_id ?? null,
          sender_username: reply_sender_username ?? null,
          body: previewBody({
            deleted_at: reply_deleted_at, enc: reply_enc,
            kind: reply_kind, body: reply_body,
          }, true),
          kind: reply_kind ?? null,
          enc: reply_enc ?? 0,
          // For an encrypted original, body above stays the safe
          // preview text and the client decrypts from these two.
          iv: reply_enc === 1 ? (reply_iv ?? null) : null,
          ciphertext: reply_enc === 1 && !reply_deleted_at ? (reply_body ?? null) : null,
          deleted_at: reply_deleted_at ?? null,
          created_at: reply_created_at ?? null,
        }
      : null,
    reactions,
  };
}

type SerializedMessage = ReturnType<typeof serializeMessage>;

function messagePreview(row: MessageRow) {
  return {
    id: row.id,
    sender_id: row.sender_id,
    sender_username: row.sender_username ?? null,
    body: previewBody({
      deleted_at: row.deleted_at, enc: row.enc, kind: row.kind,
      body: row.body, shared_kind: row.shared_post_kind,
    }, true),
    kind: row.kind,
    enc: row.enc ?? 0,
    post_id: row.post_id ?? null,
    duration_ms: row.duration_ms ?? null,
    // Frontend contract name for the same value (milliseconds),
    // plus seconds for display code that thinks in seconds.
    duration: row.duration_ms ?? null,
    duration_seconds: row.duration_ms ? row.duration_ms / 1000 : null,
    created_at: row.created_at,
    deleted_at: row.deleted_at,
  };
}

async function getMessage(env: Env, messageId: string): Promise<MessageRow | null> {
  return env.DB.prepare(`${messageSelect()} WHERE m.id = ?`).bind(messageId).first<MessageRow>();
}

async function reactionsFor(
  env: Env, messageIds: string[], me: string,
): Promise<Map<string, ReactionSummary[]>> {
  const byMessage = new Map<string, ReactionSummary[]>();
  const ids = [...new Set(messageIds)].slice(0, 100);
  if (ids.length === 0) return byMessage;
  const placeholders = ids.map(() => "?").join(",");
  // Aggregated in SQL; reactor user_ids are never exposed.
  const { results } = await env.DB.prepare(
    `SELECT message_id, emoji, COUNT(*) AS count,
            MAX(user_id = ?) AS mine
     FROM message_reactions WHERE message_id IN (${placeholders})
     GROUP BY message_id, emoji`,
  ).bind(me, ...ids).all<{
    message_id: string; emoji: string; count: number; mine: number;
  }>();
  for (const r of results) {
    const list = byMessage.get(r.message_id) ?? [];
    list.push({ emoji: r.emoji, count: r.count, mine: r.mine === 1 });
    byMessage.set(r.message_id, list);
  }
  for (const list of byMessage.values()) {
    list.sort((a, b) => b.count - a.count || a.emoji.localeCompare(b.emoji));
  }
  return byMessage;
}

async function serializeWithReactions(
  env: Env, row: MessageRow, origin: string, me: string,
): Promise<SerializedMessage> {
  const reactions = await reactionsFor(env, [row.id], me);
  return serializeMessage(row, origin, reactions.get(row.id) ?? []);
}

async function getConversation(env: Env, conversationId: string): Promise<ConversationRow | null> {
  return env.DB.prepare("SELECT * FROM conversations WHERE id = ?")
    .bind(conversationId).first<ConversationRow>();
}

async function getRole(env: Env, conversationId: string, userId: string): Promise<string | null> {
  const row = await env.DB.prepare(
    "SELECT role FROM participants WHERE conversation_id = ? AND user_id = ?",
  ).bind(conversationId, userId).first<{ role: string }>();
  return row?.role ?? null;
}

function canPost(conv: ConversationRow, role: string): boolean {
  if (conv.kind !== "channel") return true;
  return role === "owner" || role === "admin";
}

// --- Saved Messages (migration 0019) --------------------------------
// Exactly one permanent self-conversation per non-bot account:
// kind 'saved', deterministic id 'saved:<user_id>', title
// 'Saved Messages', owner as the only participant. Backfilled by
// the migration for existing accounts and ensured lazily here on
// register, login and GET /conversations, so a missing row
// self-heals. INSERT OR IGNORE + the partial unique index on
// (owner_id) WHERE kind='saved' make concurrent ensures safe.
// Messages behave like a DM with yourself, including enc=1 text
// stored exactly as sent (self-encryption is a client choice; the
// server neither requires nor can read it). Delete/clear/leave/
// add-participant/disappearing/avatar are rejected in the
// conversation routes with 403 saved_messages_permanent.
const SAVED_TITLE = "Saved Messages";
function savedConversationId(userId: string): string {
  return `saved:${userId}`;
}
async function ensureSavedConversation(
  env: Env, userId: string, createdAt = Date.now(),
): Promise<string> {
  const conversationId = savedConversationId(userId);
  // Quota: login and every GET /conversations poll ran this
  // 3-write batch even though the row exists after first ensure.
  // Cache per isolate for 10 minutes; a fresh isolate (or expiry)
  // re-runs the idempotent batch, so self-healing is preserved.
  if (cacheGet<boolean>(`saved:${userId}`)) return conversationId;
  await env.DB.batch([
    env.DB.prepare(
      `INSERT OR IGNORE INTO conversations
         (id, kind, title, owner_id, pinned_message_id, created_at,
          disappearing_seconds, avatar_key)
       VALUES (?, 'saved', ?, ?, NULL, ?, 0, NULL)`,
    ).bind(conversationId, SAVED_TITLE, userId, createdAt),
    // Heal a row that exists with drifted identity fields (the
    // title/kind/owner are contract, not user-editable). The
    // WHERE keeps this a no-op write when everything matches.
    env.DB.prepare(
      `UPDATE conversations
       SET kind = 'saved', title = ?, owner_id = ?,
           disappearing_seconds = 0
       WHERE id = ? AND (kind != 'saved' OR title IS NOT ?
         OR owner_id IS NOT ? OR disappearing_seconds != 0)`,
    ).bind(SAVED_TITLE, userId, conversationId, SAVED_TITLE, userId),
    env.DB.prepare(
      `INSERT OR IGNORE INTO participants
         (conversation_id, user_id, role, last_read_at)
       VALUES (?, ?, 'owner', NULL)`,
    ).bind(conversationId, userId),
  ]);
  cacheSet(`saved:${userId}`, true, 600_000);
  return conversationId;
}

// Remove my profile photo (DELETE /me/avatar, PATCH /me with
// avatar_key: null). Idempotent. The stored bytes are deleted
// too when nothing else references the key (a post/message/
// another avatar reusing the same key keeps it alive, same rule
// as account deletion's media transfer).
async function removeProfileAvatar(env: Env, userId: string): Promise<void> {
  const row = await env.DB.prepare(
    "SELECT avatar_key FROM users WHERE id = ?",
  ).bind(userId).first<{ avatar_key: string | null }>();
  const key = row?.avatar_key ?? null;
  await env.DB.prepare("UPDATE users SET avatar_key = NULL WHERE id = ?")
    .bind(userId).run();
  if (!key) return;
  const referenced = await env.DB.prepare(
    `SELECT 1 AS ok WHERE
       EXISTS (SELECT 1 FROM users WHERE avatar_key = ?)
       OR EXISTS (SELECT 1 FROM conversations WHERE avatar_key = ?)
       OR EXISTS (SELECT 1 FROM posts WHERE media_key = ?)
       OR EXISTS (SELECT 1 FROM messages WHERE media_key = ?)`,
  ).bind(key, key, key, key).first().catch(() => ({ ok: 1 }));
  if (referenced) return;
  await env.DB.batch([
    env.DB.prepare("DELETE FROM media_chunks WHERE key = ?").bind(key),
    env.DB.prepare("DELETE FROM media_objects WHERE key = ?").bind(key),
  ]).catch(() => {});
  if (env.MEDIA) await env.MEDIA.delete(key).catch(() => {});
}

function roomStub(env: Env, conversationId: string) {
  return env.CONVERSATION.get(env.CONVERSATION.idFromName(conversationId));
}

async function broadcast(env: Env, conversationId: string, event: unknown): Promise<void> {
  // Best-effort: state is already persisted; a failed broadcast only
  // delays realtime delivery until the next fetch.
  try {
    await roomStub(env, conversationId).fetch("https://room/broadcast", {
      method: "POST",
      body: JSON.stringify(event),
    });
  } catch {
    // ignore
  }
}

async function resolveUsernames(
  env: Env, usernames: unknown, excludeId: string,
): Promise<{ users: UserRow[]; missing: string[] } | null> {
  if (!Array.isArray(usernames) || usernames.length > 100) return null;
  const wanted = [...new Set(
    usernames.filter((u): u is string => typeof u === "string").map((u) => u.toLowerCase()),
  )];
  if (wanted.length === 0) return { users: [], missing: [] };
  const placeholders = wanted.map(() => "?").join(",");
  const { results } = await env.DB.prepare(
    `SELECT id, username, display_name, bio, avatar_key, is_bot, is_private, public_key, created_at FROM users WHERE username IN (${placeholders})`,
  ).bind(...wanted).all<UserRow>();
  const found = new Set(results.map((u) => u.username));
  return {
    users: results.filter((u) => u.id !== excludeId),
    missing: wanted.filter((u) => !found.has(u)),
  };
}

// People search, two-phase (quota audit): the LIKE '%q%' scan of
// users is unavoidable without FTS, but the post/follower count
// subqueries must only run for the 20 rows actually returned, not
// for every match feeding the sorter. Phase 1 pages ids, phase 2
// fetches those users with counts.
async function searchUsers(
  env: Env, like: string, me: string, orderBy: string, orderBinds: unknown[],
): Promise<Array<UserRow & { post_count: number; follower_count: number }>> {
  const { results: page } = await env.DB.prepare(
    `SELECT id FROM users
     WHERE (username LIKE ? ESCAPE '\\' OR LOWER(display_name) LIKE ? ESCAPE '\\')
       AND id != ?
       AND is_guest = 0
       AND (is_bot = 1 OR NOT ${testUsernameSql("username")})
       AND NOT EXISTS (SELECT 1 FROM blocks sb
         WHERE (sb.blocker_id = ? AND sb.blocked_id = users.id)
            OR (sb.blocker_id = users.id AND sb.blocked_id = ?))
     ORDER BY ${orderBy} LIMIT 20`,
  ).bind(like, like, me, me, me, ...orderBinds).all<{ id: string }>();
  if (page.length === 0) return [];
  const placeholders = page.map(() => "?").join(",");
  const { results } = await env.DB.prepare(
    `SELECT id, username, display_name, bio, avatar_key, is_bot, is_guest, is_private, public_key, created_at,
            (SELECT COUNT(*) FROM posts WHERE author_id = users.id AND kind IN ('post', 'reel') AND ${publishedSql("posts")}) AS post_count,
            (SELECT COUNT(*) FROM follows WHERE followee_id = users.id) AS follower_count
     FROM users WHERE id IN (${placeholders})`,
  ).bind(...page.map((r) => r.id)).all<UserRow & {
    post_count: number; follower_count: number;
  }>();
  const byId = new Map(results.map((r) => [r.id, r]));
  return page.flatMap((entry) => {
    const row = byId.get(entry.id);
    return row ? [row] : [];
  });
}

async function upsertPref(
  env: Env, userId: string, conversationId: string,
  fields: { muted?: number; cleared_before_at?: number; deleted_at?: number | null },
): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO conversation_prefs (user_id, conversation_id, muted, cleared_before_at, deleted_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, conversation_id) DO UPDATE SET
       muted = COALESCE(?, muted),
       cleared_before_at = COALESCE(?, cleared_before_at),
       deleted_at = CASE WHEN ? THEN ? ELSE deleted_at END`,
  ).bind(
    userId, conversationId,
    fields.muted ?? 0, fields.cleared_before_at ?? null, fields.deleted_at ?? null,
    fields.muted ?? null, fields.cleared_before_at ?? null,
    fields.deleted_at !== undefined ? 1 : 0, fields.deleted_at ?? null,
  ).run();
}

// --- Media storage ---------------------------------------------------

// Content types that must never be stored/served from the API
// origin: an uploaded HTML/JS file would otherwise be a stored-XSS
// page on dixlen-api.* (and later api.dixlen.com). SVG stays
// allowed (avatars/icons) but is served with CSP sandbox + nosniff,
// so its scripts cannot run when opened directly.
const BLOCKED_CONTENT_TYPES = new Set([
  "text/html", "application/xhtml+xml", "text/javascript",
  "application/javascript", "application/x-javascript",
  "text/x-html", "application/x-html",
]);

// Magic-byte sniffing: the stored/served type is what the bytes
// ARE, never what the client claims (a renamed HTML file declared
// as video/mp4 must not become a reel, and vice versa). Returns
// null for unrecognized bytes; callers then fall back to the
// declared type only for non-media kinds, and reject declared
// image/video/audio that does not sniff as that family.
function sniffContentType(bytes: Uint8Array): string | null {
  const b = bytes;
  const ascii = (off: number, len: number) =>
    String.fromCharCode(...b.subarray(off, off + len));
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && b[0] === 0x89 && ascii(1, 3) === "PNG") return "image/png";
  if (b.length >= 6 && (ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a")) return "image/gif";
  if (b.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") return "image/webp";
  if (b.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 4) === "WAVE") return "audio/wav";
  if (b.length >= 12 && ascii(4, 4) === "ftyp") {
    const brand = ascii(8, 4);
    if (brand.startsWith("M4A") || brand.startsWith("M4B")) return "audio/mp4";
    if (brand === "avif" || brand === "avis") return "image/avif";
    if (brand === "heic" || brand === "heix" || brand === "mif1") return "image/heic";
    return "video/mp4";
  }
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "video/webm";
  if (b.length >= 4 && ascii(0, 4) === "OggS") return "audio/ogg";
  if (b.length >= 3 && ascii(0, 3) === "ID3") return "audio/mpeg";
  if (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return "audio/mpeg";
  if (b.length >= 5 && ascii(0, 5) === "%PDF-") return "application/pdf";
  // SVG is text: sniff the first 512 bytes for an <svg root.
  const head = ascii(0, Math.min(512, b.length)).toLowerCase();
  if (head.includes("<svg")) return "image/svg+xml";
  if (head.includes("<!doctype html") || head.includes("<html")) return "text/html";
  return null;
}

function normalizeContentType(raw: string): string {
  const type = raw.split(";")[0].trim().toLowerCase();
  return /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(type)
    ? type : "application/octet-stream";
}

const BLOCKED_EXTENSIONS = new Set([
  "html", "htm", "xhtml", "shtml", "js", "mjs", "xml", "php",
  "asp", "aspx", "jsp", "exe", "dll", "sh", "bat", "cmd", "com",
]);

function extensionFor(filename: string | null, contentType: string): string {
  const fromName = filename?.match(/\.([A-Za-z0-9]{1,10})$/)?.[1]?.toLowerCase();
  if (fromName && !BLOCKED_EXTENSIONS.has(fromName) &&
      (fromName !== "svg" || contentType === "image/svg+xml")) {
    return fromName;
  }
  const byMime: Record<string, string> = {
    "image/jpeg": "jpg", "image/png": "png", "image/gif": "gif", "image/webp": "webp",
    "image/svg+xml": "svg", "video/mp4": "mp4", "video/webm": "webm",
    "audio/mpeg": "mp3", "audio/ogg": "ogg", "application/pdf": "pdf",
  };
  return byMime[contentType.split(";")[0].trim()] ?? "bin";
}

async function storeMedia(
  env: Env, ownerId: string, key: string, bytes: ArrayBuffer,
  contentType: string, name: string | null,
): Promise<"r2" | "d1"> {
  const now = Date.now();
  if (env.MEDIA) {
    await env.MEDIA.put(key, bytes, { httpMetadata: { contentType } });
    await env.DB.prepare(
      "INSERT INTO media_objects (key, owner_id, content_type, size, name, storage, created_at) VALUES (?, ?, ?, ?, ?, 'r2', ?)",
    ).bind(key, ownerId, contentType, bytes.byteLength, name, now).run();
    return "r2";
  }
  const view = new Uint8Array(bytes);
  const statements: D1PreparedStatement[] = [];
  for (let offset = 0, idx = 0; offset < view.length || idx === 0; offset += MEDIA_CHUNK_BYTES, idx++) {
    statements.push(env.DB.prepare(
      "INSERT INTO media_chunks (key, idx, data) VALUES (?, ?, ?)",
    ).bind(key, idx, view.slice(offset, offset + MEDIA_CHUNK_BYTES)));
    if (offset + MEDIA_CHUNK_BYTES >= view.length) break;
  }
  try {
    await env.DB.prepare(
      "INSERT INTO media_objects (key, owner_id, content_type, size, name, storage, created_at) VALUES (?, ?, ?, ?, ?, 'd1', ?)",
    ).bind(key, ownerId, contentType, bytes.byteLength, name, now).run();
    for (let i = 0; i < statements.length; i += 10) {
      await env.DB.batch(statements.slice(i, i + 10));
    }
  } catch (err) {
    // Remove the partial object so GET never serves a truncated file
    // and a retry starts clean. The caller turns this into a JSON
    // error with CORS headers (a bare 500 without CORS reads as
    // "could not reach server" in the browser).
    try {
      await env.DB.batch([
        env.DB.prepare("DELETE FROM media_chunks WHERE key = ?").bind(key),
        env.DB.prepare("DELETE FROM media_objects WHERE key = ?").bind(key),
      ]);
    } catch { /* best effort */ }
    throw err;
  }
  return "d1";
}

// Single-range parser for media playback. Browsers (Safari/iOS in
// particular) refuse or stall on <video> without 206 responses, and
// a moov-at-end MP4 (e.g. mart1n's "Test" reel) shows a black
// "Unable to play" tile until the whole file downloads. Returns
// "unsatisfiable" for a well-formed range outside the file, null
// for absent/malformed/multi-range headers (serve the full file).
function parseMediaRange(
  header: string | null, size: number,
): { start: number; end: number } | "unsatisfiable" | null {
  if (!header || size <= 0) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (match[1] === "" && match[2] === "")) return null;
  if (match[1] === "") {
    // Suffix range: last N bytes (where moov-at-end files keep it).
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return "unsatisfiable";
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = Number(match[1]);
  if (!Number.isSafeInteger(start) || start >= size) return "unsatisfiable";
  // Cap each 206 window at 1 MiB: an open-ended bytes=0- otherwise
  // drags the whole D1-stored video before first frame. Browsers
  // simply request the next window as playback advances.
  const end = Math.min(match[2] === "" ? size - 1 : Number(match[2]), size - 1, start + 1048575);
  if (!Number.isSafeInteger(end) || end < start) return "unsatisfiable";
  return { start, end };
}

async function serveMedia(request: Request, env: Env, key: string): Promise<Response> {
  if (!/^[A-Za-z0-9][A-Za-z0-9/_.\-]*$/.test(key) || key.includes("..")) {
    return error(request, env, 400, "bad_key", "Invalid media key.");
  }
  const isHead = request.method === "HEAD";
  const headers: Record<string, string> = {
    "Cache-Control": "public, max-age=31536000, immutable",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Expose-Headers": "Accept-Ranges, Content-Length, Content-Range",
    "Accept-Ranges": "bytes",
    ...SECURITY_HEADERS,
  };
  // CSP sandbox (in SECURITY_HEADERS) stops script execution if a
  // stored SVG/text file is opened as a document; embedded
  // <img>/<video> use is unaffected. PDF is the one exception:
  // sandbox can break the browser PDF viewer, and uploads of
  // active HTML/JS types are rejected at the door.
  const applyContentType = (contentType: string) => {
    headers["Content-Type"] = contentType;
    if (contentType === "application/pdf") {
      headers["Content-Security-Policy"] =
        "default-src 'none'; frame-ancestors 'none'";
    }
    // SVG is scriptable XML: served as an attachment so opening
    // the media URL directly downloads it instead of rendering a
    // document on the API origin (CSP sandbox stays as well).
    const inlineSafe = contentType !== "image/svg+xml" &&
      (contentType.startsWith("image/") ||
      contentType.startsWith("video/") || contentType.startsWith("audio/") ||
      contentType === "application/pdf" || contentType === "text/plain");
    if (!inlineSafe) {
      headers["Content-Disposition"] = "attachment";
    }
  };
  const range416 = (size: number) => json(request, env, {
    error: { code: "range_not_satisfiable", message: "That byte range is outside the file." },
  }, 416, { "Content-Range": `bytes */${size}`, "Accept-Ranges": "bytes" });
  // Cache API (D1 quota): media keys are unguessable UUIDs and
  // already served public/immutable for a year, so a colo cache
  // hit can answer with zero D1 reads (no media_objects seek, no
  // chunk rows). Range requests slice the cached full object.
  // Same staleness class as the existing immutable header: a
  // deleted key may keep answering from caches that already hold
  // it, exactly as browsers already could.
  const cacheKey = new Request(
    `${new URL(request.url).origin}/media/${key}`, { method: "GET" });
  const cached = await caches.default.match(cacheKey).catch(() => undefined);
  if (cached) {
    const total = Number(cached.headers.get("Content-Length") ?? NaN);
    if (isHead) {
      return new Response(null, { headers: cached.headers });
    }
    const range = Number.isFinite(total)
      ? parseMediaRange(request.headers.get("Range"), total) : null;
    if (range === "unsatisfiable") return range416(total);
    if (!range) return cached;
    const bytes = new Uint8Array(await cached.arrayBuffer());
    const slice = bytes.subarray(range.start, range.end + 1);
    const rangeHeaders = new Headers(cached.headers);
    rangeHeaders.set("Content-Range", `bytes ${range.start}-${range.end}/${total}`);
    rangeHeaders.set("Content-Length", String(slice.length));
    return new Response(slice, { status: 206, headers: rangeHeaders });
  }
  const storeInCache = async (response: Response): Promise<Response> => {
    if (!isHead && response.status === 200) {
      await caches.default.put(cacheKey, response.clone()).catch(() => {});
    }
    return response;
  };
  const object = await env.DB.prepare(
    "SELECT content_type, size, storage FROM media_objects WHERE key = ?",
  ).bind(key).first<{ content_type: string; size: number; storage: string }>();

  if (env.MEDIA && (!object || object.storage === "r2")) {
    if (isHead) {
      const head = await env.MEDIA.head(key);
      if (head) {
        const stored = normalizeContentType(
          object?.content_type ?? head.httpMetadata?.contentType ?? "application/octet-stream",
        );
        applyContentType(BLOCKED_CONTENT_TYPES.has(stored) ? "application/octet-stream" : stored);
        headers["Content-Length"] = String(head.size);
        return new Response(null, { headers });
      }
    } else {
      const total = object?.size;
      const range = total !== undefined
        ? parseMediaRange(request.headers.get("Range"), total)
        : null;
      if (range === "unsatisfiable") return range416(total!);
      const r2Object = await env.MEDIA.get(key, range
        ? { range: { offset: range.start, length: range.end - range.start + 1 } }
        : undefined);
      if (r2Object) {
        const stored = normalizeContentType(
          object?.content_type ?? r2Object.httpMetadata?.contentType ?? "application/octet-stream",
        );
        applyContentType(BLOCKED_CONTENT_TYPES.has(stored) ? "application/octet-stream" : stored);
        if (range && total !== undefined) {
          headers["Content-Range"] = `bytes ${range.start}-${range.end}/${total}`;
          headers["Content-Length"] = String(range.end - range.start + 1);
          return new Response(r2Object.body, { status: 206, headers });
        }
        headers["Content-Length"] = String(r2Object.size);
        return storeInCache(new Response(r2Object.body, { headers }));
      }
    }
  }
  if (!object) return error(request, env, 404, "not_found", "No such media.");
  const storedType = normalizeContentType(object.content_type);
  applyContentType(BLOCKED_CONTENT_TYPES.has(storedType) ? "application/octet-stream" : storedType);
  const range = parseMediaRange(request.headers.get("Range"), object.size);
  if (range === "unsatisfiable") return range416(object.size);
  const start = range ? range.start : 0;
  const end = range ? range.end : object.size - 1;
  const length = Math.max(0, end - start + 1);
  headers["Content-Length"] = String(length);
  if (range) headers["Content-Range"] = `bytes ${start}-${end}/${object.size}`;
  if (isHead || length === 0) {
    return new Response(null, { status: range ? 206 : 200, headers });
  }
  // Fetch only the D1 chunks overlapping the requested window, so a
  // poster-frame / moov probe never drags the whole video down.
  const firstChunk = Math.floor(start / MEDIA_CHUNK_BYTES);
  const lastChunk = Math.floor(end / MEDIA_CHUNK_BYTES);
  const bytes = new Uint8Array(length);
  let filled = 0;
  for (let idx = firstChunk; idx <= lastChunk; idx += 8) {
    const { results } = await env.DB.prepare(
      "SELECT idx, data FROM media_chunks WHERE key = ? AND idx >= ? AND idx <= ? ORDER BY idx",
    ).bind(key, idx, Math.min(idx + 7, lastChunk)).all<{ idx: number; data: ArrayBuffer }>();
    if (results.length === 0) break;
    for (const chunk of results) {
      const part = new Uint8Array(chunk.data);
      const chunkStart = chunk.idx * MEDIA_CHUNK_BYTES;
      const from = Math.max(start, chunkStart);
      const to = Math.min(end, chunkStart + part.length - 1);
      if (to < from) continue;
      bytes.set(part.subarray(from - chunkStart, to - chunkStart + 1), from - start);
      filled += to - from + 1;
    }
  }
  if (filled < length) {
    return error(request, env, 502, "media_incomplete", "Stored media is incomplete; please re-upload.");
  }
  return storeInCache(new Response(bytes, { status: range ? 206 : 200, headers }));
}

// --- AI bot reply hook -------------------------------------------------
// Bots (claude, chatgpt, deepseek, gemini, grok) are seeded contacts
// with no password; they never fake a reply. When provider API keys
// exist, this is the single slot where a real reply is produced:
//   1. add the key as a Worker secret (e.g. ANTHROPIC_API_KEY),
//   2. here, load recent history from D1, call the provider,
//   3. INSERT the bot's message (sender_id = bot id, client_id =
//      `bot-<uuid>`), then broadcast {type:"message:new", message}.
// Call it via ctx.waitUntil(...) so the sender's POST stays fast,
// and add per-user rate limits before enabling — every reply costs
// real API money. Until then the sender gets a bot:offline event.
async function maybeBotReply(
  env: Env, conversationId: string, bot: UserRow, origin: string,
  senderId: string,
): Promise<{ system_note: string; bot_offline: { username: string } } | { bot_replied: true } | null> {
  if (bot.username === "gif" || bot.username === "sticker") return null; // tool bots, client-side
  // No provider key configured: honest offline, never a fake reply.
  if (!env.GEMINI_API_KEY) {
    const note = `${bot.display_name} is not connected yet. Your message is saved; replies will start once the AI integration is live.`;
    await broadcast(env, conversationId, {
      type: "bot:offline", username: bot.username, display_name: bot.display_name, system_note: note,
    });
    return { system_note: note, bot_offline: { username: bot.username } };
  }
  // Cost guard: 10 wakes/min per sender, 30/min per bot.
  const perUser = await checkRateLimit(env.DB, `bot_wake:${senderId}`, 10);
  const perBot = await checkRateLimit(env.DB, `bot_wake_bot:${bot.id}`, 30);
  if (!perUser.allowed || !perBot.allowed) return null;
  // Recent plain-text history only. Encrypted rows are skipped:
  // the server cannot (and must not) read them.
  // History is ONLY the invoker's own messages plus the bot's
  // replies: in a group, other members never consented to their
  // messages being sent to a third-party AI provider.
  const { results } = await env.DB.prepare(
    `SELECT sender_id, body FROM messages
     WHERE conversation_id = ? AND deleted_at IS NULL AND enc = 0
       AND kind = 'text' AND body != ''
       AND sender_id IN (?, ?)
       AND (expires_at IS NULL OR expires_at > ?)
     ORDER BY created_at DESC, id DESC LIMIT 10`,
  ).bind(conversationId, senderId, bot.id, Date.now())
    .all<{ sender_id: string; body: string }>();
  const history: BotHistoryTurn[] = results.reverse().map((r) => ({
    role: r.sender_id === bot.id ? "model" as const : "user" as const,
    text: r.body.slice(0, 1000),
  }));
  if (history.length === 0) return null;
  const reply = await callGemini(env.GEMINI_API_KEY, bot.display_name, history)
    .catch(() => null);
  if (!reply) {
    const note = `${bot.display_name} could not reply just now. Please try again in a moment.`;
    await broadcast(env, conversationId, {
      type: "bot:offline", username: bot.username, display_name: bot.display_name, system_note: note,
    });
    return { system_note: note, bot_offline: { username: bot.username } };
  }
  const id = crypto.randomUUID();
  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO messages (id, conversation_id, sender_id, body, kind,
       client_id, created_at) VALUES (?, ?, ?, ?, 'text', ?, ?)`,
  ).bind(id, conversationId, bot.id, reply, `bot-${id}`, now).run();
  const stored = await getMessage(env, id);
  if (stored) {
    await broadcast(env, conversationId, {
      type: "message:new", message: serializeMessage(stored, origin, []),
    });
  }
  return { bot_replied: true };
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    try {
      return await handleFetch(request, env, ctx);
    } catch (err) {
      console.error("unhandled", err instanceof Error ? err.message : String(err));
      if (isD1QuotaError(err)) return quotaError(request, env);
      return error(request, env, 500, "internal", "Server error. Please retry.");
    }
  },
};

async function handleFetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const origin = url.origin;
    lastApiOrigin = origin;
    const method = request.method;

    // Fail closed on a missing JWT secret: no signing/verifying
    // with an empty key, ever. Health stays answerable so the
    // misconfiguration is visible to uptime checks.
    if (path !== "/health" &&
        (typeof env.JWT_SECRET !== "string" || env.JWT_SECRET.trim() === "")) {
      console.error("jwt_secret_not_configured");
      return error(request, env, 503, "server_misconfigured",
        "Server is not configured. Please retry later.");
    }
    if (method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: { ...SECURITY_HEADERS, ...corsHeaders(request, env) },
      });
    }
    if (path === "/health") {
      // Light DB touch, cached 60s per isolate so health polling
      // cannot burn the D1 daily quota; db:"error" (still 200, so
      // uptime checks see the Worker) when the probe fails.
      let db = cacheGet<string>("health:db");
      if (!db) {
        db = await env.DB.prepare("SELECT 1 AS ok").first()
          .then(() => "ok").catch(() => "error");
        cacheSet("health:db", db, 60_000);
      }
      // Minimal on purpose (audit batch A): unauthenticated, so it
      // must not advertise api_version, the media storage backend
      // or upload limits to anyone who asks. Clients that need
      // limits learn them from the upload error itself.
      return json(request, env, { ok: true, db });
    }

    // Media bytes are public by unguessable key (<img> tags cannot
    // send Authorization); upload below requires auth.
    if (path.startsWith("/media/") && (method === "GET" || method === "HEAD")) {
      return serveMedia(request, env, decodeURIComponent(path.slice("/media/".length)));
    }

    // --- Auth -------------------------------------------------------
    // Rate limits (D1 fixed window, see src/ratelimit.ts):
    // register 5/min per IP, login 10/min per IP+username,
    // reset-password 5/min per IP+username,
    // guest creation 10/hour per IP (src/guest.ts).
    // Turnstile is still worth adding before public launch.
    if (path === "/auth/register" && method === "POST") {
      const limit = await checkRateLimit(
        env.DB, `register:${clientIp(request)}`, 5,
      );
      if (!limit.allowed) return rateLimited(request, env, limit);
      const body = await readJson(request);
      if (!body) return error(request, env, 400, "bad_json", "Invalid JSON body.");
      const username = typeof body.username === "string" ? body.username.toLowerCase() : body.username;
      if (!validUsername(username)) {
        return error(request, env, 400, "bad_username", "Username must be 3-24 chars: a-z, 0-9, underscore.");
      }
      // guest_* is the guest-login namespace (0026); a registered
      // account must never squat or impersonate a guest identity.
      if (username.length < 5) {
        return error(request, env, 403, "username_premium",
          "Usernames under 5 characters are premium and will be available to buy later.");
      }
      if (isReservedGuestUsername(username) || isReservedUsername(username)) {
        return error(request, env, 400, "reserved_username",
          "That username is reserved.");
      }
      if (!validPassword(body.password)) {
        return error(request, env, 400, "bad_password", "Password must be 8-128 characters.");
      }
      // Explicit consent gate: no account is created unless the
      // signup checkbox sent age_confirmed:true (13+ and agree to
      // Terms and Privacy). Checked before any DB write / hashing.
      if (!validSignupConsent(body.age_confirmed)) {
        return error(request, env, 400, "consent_required",
          "Confirm you are 13 or older and agree to the Terms and Privacy policy to create an account.");
      }
      const displayName = validDisplayName(body.display_name) ? (body.display_name as string).trim() : username;
      // Invite attribution (migration 0018): the register page
      // passes ?ref=<username> through as ref (invited_by /
      // invite_ref accepted as aliases). Attribution only — no
      // rewards, no gate. An unknown, malformed, bot or self ref
      // is ignored, never a signup failure.
      const refRaw = body.ref ?? body.invited_by ?? body.invite_ref;
      const refUsername = typeof refRaw === "string"
        ? refRaw.trim().toLowerCase().replace(/^@/, "") : "";
      let invitedBy: { id: string; username: string } | null = null;
      if (validUsername(refUsername) && refUsername !== username) {
        invitedBy = await env.DB.prepare(
          "SELECT id, username FROM users WHERE username = ? AND is_bot = 0 AND is_guest = 0",
        ).bind(refUsername).first<{ id: string; username: string }>();
      }
      const hashed = await hashPassword(body.password);
      // Recovery code: shown once in this response, only its
      // hash is stored. There is no email on file, so this code
      // (or rotating it while logged in) is the only way back
      // into a locked-out account.
      const recoveryCode = generateRecoveryCode();
      const recoveryCodeHash = await hashRecoveryCode(
        username, normalizeRecoveryCode(recoveryCode)!,
      );
      const user: UserRow = {
        id: crypto.randomUUID(), username, display_name: displayName,
        bio: "", avatar_key: null, is_bot: 0, is_guest: 0,
        public_key: null,
        created_at: Date.now(),
      };
      try {
        await env.DB.prepare(
          "INSERT INTO users (id, username, display_name, password_hash, password_salt, password_iterations, recovery_code_hash, invited_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        ).bind(user.id, user.username, user.display_name, hashed.hash, hashed.salt, hashed.iterations, recoveryCodeHash, invitedBy?.id ?? null, user.created_at).run();
      } catch (err) {
        if (isD1QuotaError(err)) return quotaError(request, env);
        return error(request, env, 409, "username_taken", "That username is taken.");
      }
      // Saved Messages exists from the first moment of the
      // account (also ensured on login/list; idempotent).
      await ensureSavedConversation(env, user.id, user.created_at);
      const session = await issueSession(env, user.id, user.username, 0);
      return json(request, env, {
        ...session, user: publicUser(user, origin, user.id),
        recovery_code: recoveryCode,
        invited_by: invitedBy?.username ?? null,
      }, 201);
    }

    // Guest login: POST /auth/guest (no body needed; any body is
    // ignored) mints a fresh ephemeral account for this session
    // only -- never a shared guest identity, so one guest's
    // follows/likes/messages are never another's. The account has
    // no password and no recovery code; the normal session pair
    // below (15-min access JWT + rotating 30-day refresh token) is
    // the only credential, and guest_expires_at (= creation + 30
    // days, the refresh TTL) caps its life even across rotations.
    // Response is the login shape plus is_guest / guest_expires_at,
    // so the client stores it exactly like a login. Restricted
    // routes (change-password, recovery, 2FA, account deletion)
    // answer 403 guest_restricted; see isGuestRestrictedRoute.
    // Seeding: Saved Messages plus silent follows of every bot and
    // up to 20 most-recently-active public authors, so the
    // following feed and story tray are not empty on first open.
    // Direct follows inserts send no notifications (the guest did
    // not choose these people; spamming them would be wrong), and
    // explore (GET /posts scope=all) needs no seeding at all.
    if (path === "/auth/guest" && method === "POST") {
      const limit = await checkRateLimit(
        env.DB, `guest:${clientIp(request)}`,
        GUEST_CREATION_LIMIT, GUEST_CREATION_WINDOW_MS,
      );
      if (!limit.allowed) return rateLimited(request, env, limit);
      const now = Date.now();
      const guestExpiresAt = now + GUEST_TTL_MS;
      let user: UserRow | null = null;
      // Username collisions are expected to be rare (32-bit
      // suffix) and are retried with a fresh suffix; any other
      // insert failure is a real error, not a retry loop.
      for (let attempt = 0; attempt < 5 && !user; attempt++) {
        const candidate: UserRow = {
          id: crypto.randomUUID(),
          username: generateGuestUsername(),
          display_name: "Guest",
          bio: "Exploring Dixlen as a guest.",
          avatar_key: null, is_bot: 0, is_guest: 1,
          guest_expires_at: guestExpiresAt,
          is_private: 0, public_key: null, created_at: now,
        };
        try {
          await env.DB.prepare(
            `INSERT INTO users
               (id, username, display_name, bio, avatar_key, is_bot,
                is_guest, guest_expires_at, is_private,
                password_hash, password_salt, password_iterations,
                recovery_code_hash, created_at)
             VALUES (?, ?, ?, ?, NULL, 0, 1, ?, 0, NULL, NULL, NULL,
                     NULL, ?)`,
          ).bind(
            candidate.id, candidate.username, candidate.display_name,
            candidate.bio, guestExpiresAt, now,
          ).run();
          user = candidate;
        } catch (err) {
          if (isD1QuotaError(err)) return quotaError(request, env);
          const msg = err instanceof Error ? err.message : String(err);
          if (!/unique/i.test(msg)) throw err;
        }
      }
      if (!user) {
        return error(request, env, 503, "guest_create_failed",
          "Could not create a guest session. Please retry.");
      }
      // Seeding is best-effort: a failed follow insert must not
      // turn a created guest into a failed login (explore still
      // works with zero follows). Logged, not hidden.
      try {
        await ensureSavedConversation(env, user.id, now);
        // Opportunistic expired-guest purge (hourly per isolate,
        // bounded batch; never blocks guest creation on failure).
        ctx.waitUntil(purgeExpiredGuests(env));
        await env.DB.batch([
          env.DB.prepare(
            `INSERT OR IGNORE INTO follows
               (follower_id, followee_id, created_at)
             SELECT ?, id, ? FROM users WHERE is_bot = 1`,
          ).bind(user.id, now),
          // Cheap seed: recent authors from the newest 200 posts
          // (published-order index walk), NOT a correlated MAX()
          // over every user x posts.
          env.DB.prepare(
            `INSERT OR IGNORE INTO follows
               (follower_id, followee_id, created_at)
             SELECT ?, u.id, ? FROM (
               SELECT author_id, MAX(COALESCE(publish_at, created_at)) AS latest
               FROM (
                 SELECT author_id, publish_at, created_at FROM posts
                 WHERE kind != 'story' AND ${publishedSql("posts")}
                 ORDER BY COALESCE(publish_at, created_at) DESC, id DESC
                 LIMIT 200
               ) GROUP BY author_id
             ) recent
             JOIN users u ON u.id = recent.author_id
             WHERE u.is_bot = 0 AND u.is_guest = 0
               AND u.is_private = 0
               AND NOT ${testUsernameSql("u.username")}
             ORDER BY recent.latest DESC
             LIMIT 20`,
          ).bind(user.id, now),
        ]);
      } catch (err) {
        console.error("guest_seed_failed",
          err instanceof Error ? err.message : String(err));
      }
      const session = await issueSession(env, user.id, user.username, 0);
      return json(request, env, {
        requires_totp: false, ...session, user: publicUser(user, origin, user.id),
        is_guest: true, guest_expires_at: guestExpiresAt,
      });
    }

    if (path === "/auth/login" && method === "POST") {
      const body = await readJson(request);
      if (!body) return error(request, env, 400, "bad_json", "Invalid JSON body.");
      const username = typeof body.username === "string" ? body.username.toLowerCase() : "";
      // Per-IP ceiling in addition to per IP+username: rotating
      // usernames must not multiply the guessing budget.
      const ipLimit = await checkRateLimit(
        env.DB, `login_ip:${clientIp(request)}`, 30,
      );
      if (!ipLimit.allowed) return rateLimited(request, env, ipLimit);
      const limit = await checkRateLimit(
        env.DB, `login:${clientIp(request)}:${username.slice(0, 64)}`, 10,
      );
      if (!limit.allowed) return rateLimited(request, env, limit);
      const row = await env.DB.prepare(
        `SELECT id, username, display_name, bio, avatar_key, is_bot, is_guest, guest_expires_at, is_private, public_key, created_at,
                password_hash, password_salt, password_iterations, token_version,
                totp_secret_enc
         FROM users WHERE username = ?`,
      ).bind(username).first<UserRow & {
        password_hash: string | null; password_salt: string | null; password_iterations: number | null;
        token_version: number; totp_secret_enc: string | null;
      }>();
      // Same error AND same PBKDF2 cost for unknown user, bot
      // account and wrong password: without the dummy hash, the
      // fast 401 for unknown users is a username-enumeration
      // timing oracle.
      const passwordOk = validPassword(body.password);
      let verified = false;
      // Guests have no password (NULL hash) and are rejected here
      // even if a hash somehow existed: the refresh token from
      // guest creation is their only credential.
      if (row && row.is_bot !== 1 && row.is_guest !== 1 &&
          row.password_hash && row.password_salt &&
          row.password_iterations && passwordOk) {
        verified = await verifyPassword(
          body.password as string, row.password_hash, row.password_salt, row.password_iterations,
        );
      } else {
        await hashPassword(
          passwordOk ? (body.password as string) : "dummy-password-for-timing",
          "AAAAAAAAAAAAAAAAAAAAAA",
        );
      }
      if (!row || !verified) {
        return error(request, env, 401, "bad_credentials", "Wrong username or password.");
      }
      await ensureSavedConversation(env, row.id, row.created_at);
      // 2FA account: the password alone mints no session. The
      // client answers the challenge at POST /auth/login/totp with
      // a TOTP code (or the single-use recovery code) within 5
      // minutes. No user object yet: nothing is authenticated.
      if (row.totp_secret_enc) {
        return json(request, env, {
          requires_totp: true,
          challenge_token: await signTotpChallenge(
            row.id, row.username, env.JWT_SECRET, row.token_version),
          expires_in: TOTP_CHALLENGE_TTL_SECONDS,
        });
      }
      const session = await issueSession(
        env, row.id, row.username, row.token_version);
      return json(request, env, {
        requires_totp: false, ...session, user: publicUser(row, origin, row.id),
      });
    }

    // Second login step for 2FA accounts. {challenge_token, code}
    // with a 6-digit TOTP code, or {challenge_token, recovery_code}
    // to spend the recovery code as a one-time second factor (it
    // rotates in the response, shown once, like a reset). A TOTP
    // code is single-use: the accepted counter is persisted and
    // codes at or below it are replays. Rate-limited per IP and
    // per account; every failure is the same generic 401.
    if (path === "/auth/login/totp" && method === "POST") {
      const ipLimit = await checkRateLimit(
        env.DB, `login_totp_ip:${clientIp(request)}`, 20);
      if (!ipLimit.allowed) return rateLimited(request, env, ipLimit);
      const body = await readJson(request);
      if (!body) return error(request, env, 400, "bad_json", "Invalid JSON body.");
      const challenge = await verifyTotpChallenge(
        body.challenge_token, env.JWT_SECRET);
      if (!challenge) {
        return error(request, env, 401, "bad_challenge",
          "This sign-in step expired. Enter your password again.");
      }
      const limit = await checkRateLimit(
        env.DB, `login_totp:${challenge.sub}`, 10);
      if (!limit.allowed) return rateLimited(request, env, limit);
      const row = await env.DB.prepare(
        `SELECT id, username, display_name, bio, avatar_key, is_bot,
                is_guest, is_private, public_key, created_at, token_version,
                totp_secret_enc, totp_last_counter, recovery_code_hash
         FROM users WHERE id = ? AND is_bot = 0`,
      ).bind(challenge.sub).first<UserRow & {
        token_version: number; totp_secret_enc: string | null;
        totp_last_counter: number; recovery_code_hash: string | null;
      }>();
      const fail = async () => {
        if (row) {
          await auditLog(env, request, row.id, "two_factor_failed",
            "Wrong or replayed code at sign-in");
        }
        return error(request, env, 401, "bad_totp_code",
          "Wrong code. Check your authenticator app and try again.");
      };
      // tv mismatch: password changed / logout-all since step one.
      if (!row || !row.totp_secret_enc ||
          row.token_version !== challenge.tv) {
        return fail();
      }
      let rotatedRecoveryCode: string | null = null;
      if (body.recovery_code !== undefined) {
        const normalized = normalizeRecoveryCode(body.recovery_code);
        const candidateHash = await hashRecoveryCode(
          row.username, normalized ?? "000000000000");
        const storedHash = row.recovery_code_hash ??
          "0000000000000000000000000000000000000000000000000000000000000000";
        if (!normalized || !row.recovery_code_hash ||
            !timingSafeEqual(candidateHash, storedHash)) {
          return fail();
        }
        // Consume + rotate in one compare-and-swap, like reset.
        rotatedRecoveryCode = generateRecoveryCode();
        const updated = await env.DB.prepare(
          `UPDATE users SET recovery_code_hash = ?
           WHERE id = ? AND recovery_code_hash = ? RETURNING id`,
        ).bind(
          await hashRecoveryCode(
            row.username, normalizeRecoveryCode(rotatedRecoveryCode)!),
          row.id, row.recovery_code_hash,
        ).first<{ id: string }>();
        if (!updated) return fail();
      } else {
        const secret = await decryptTotpSecret(
          row.totp_secret_enc, env.JWT_SECRET);
        const counter = secret
          ? await verifyTotpCode(secret, body.code) : null;
        if (counter === null || counter <= row.totp_last_counter) {
          return fail();
        }
        // Claim the counter atomically: a concurrent replay of the
        // same code loses here even if both passed the check above.
        const claimed = await env.DB.prepare(
          `UPDATE users SET totp_last_counter = ?
           WHERE id = ? AND totp_last_counter < ? RETURNING id`,
        ).bind(counter, row.id, counter).first<{ id: string }>();
        if (!claimed) return fail();
      }
      await ensureSavedConversation(env, row.id, row.created_at);
      const session = await issueSession(
        env, row.id, row.username, row.token_version);
      return json(request, env, {
        requires_totp: false, ...session, user: publicUser(row, origin, row.id),
        ...(rotatedRecoveryCode
          ? { recovery_code: rotatedRecoveryCode } : {}),
      });
    }

    // Rotate a refresh token: {refresh_token} -> a fresh session
    // pair in the same family; the presented token is dead from
    // this moment. Replaying an already-rotated token within 30s
    // is a plain 401 (a second tab racing the same refresh);
    // replaying it later revokes the whole family and is audited,
    // because by then only a copied token explains it. Unknown,
    // expired and revoked tokens are the same generic 401.
    if (path === "/auth/refresh" && method === "POST") {
      const limit = await checkRateLimit(
        env.DB, `refresh:${clientIp(request)}`, 60);
      if (!limit.allowed) return rateLimited(request, env, limit);
      const body = await readJson(request);
      if (!body || !isRefreshTokenShape(body.refresh_token)) {
        return error(request, env, 401, "bad_refresh_token",
          "Session expired. Log in again.");
      }
      const now = Date.now();
      const row = await env.DB.prepare(
        `SELECT rt.id, rt.user_id, rt.family_id, rt.token_version,
                rt.expires_at, rt.rotated_at, rt.revoked_at,
                u.username, u.token_version AS user_token_version,
                u.is_bot, u.is_guest, u.guest_expires_at
         FROM refresh_tokens rt JOIN users u ON u.id = rt.user_id
         WHERE rt.token_hash = ?`,
      ).bind(await hashRefreshToken(body.refresh_token)).first<{
        id: string; user_id: string; family_id: string;
        token_version: number; expires_at: number;
        rotated_at: number | null; revoked_at: number | null;
        username: string; user_token_version: number; is_bot: number;
        is_guest: number; guest_expires_at: number | null;
      }>();
      const generic = () => error(request, env, 401, "bad_refresh_token",
        "Session expired. Log in again.");
      if (!row || row.is_bot === 1 || row.revoked_at !== null ||
          row.expires_at <= now ||
          // Guest cap (0026): rotation never extends a guest past
          // guest_expires_at, whatever the refresh row says.
          (row.is_guest === 1 && row.guest_expires_at !== null &&
            row.guest_expires_at <= now)) {
        return generic();
      }
      if (row.rotated_at !== null) {
        if (now - row.rotated_at > 30_000) {
          await env.DB.prepare(
            `UPDATE refresh_tokens SET revoked_at = ?
             WHERE family_id = ? AND revoked_at IS NULL`,
          ).bind(now, row.family_id).run();
          await auditLog(env, request, row.user_id,
            "refresh_token_reuse",
            "Rotated refresh token replayed; session family revoked");
        }
        return generic();
      }
      if (row.token_version !== row.user_token_version) {
        await env.DB.prepare(
          `UPDATE refresh_tokens SET revoked_at = ?
           WHERE family_id = ? AND revoked_at IS NULL`,
        ).bind(now, row.family_id).run();
        return generic();
      }
      // Claim the rotation atomically, then mint the successor in
      // the same family. A concurrent refresh of the same token
      // loses the claim and gets the generic 401 above on retry
      // (inside the grace window, so no family revocation).
      const successorId = crypto.randomUUID();
      const claimed = await env.DB.prepare(
        `UPDATE refresh_tokens
         SET rotated_at = ?, replaced_by_id = ?
         WHERE id = ? AND rotated_at IS NULL AND revoked_at IS NULL
         RETURNING id`,
      ).bind(now, successorId, row.id).first<{ id: string }>();
      if (!claimed) return generic();
      const refreshToken = generateRefreshToken();
      await env.DB.prepare(
        `INSERT INTO refresh_tokens
           (id, user_id, family_id, token_hash, token_version,
            created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        successorId, row.user_id, row.family_id,
        await hashRefreshToken(refreshToken), row.user_token_version,
        now, now + REFRESH_TOKEN_TTL_SECONDS * 1000,
      ).run();
      // Opportunistic hygiene: this user's dead rows do not pile up.
      await env.DB.prepare(
        `DELETE FROM refresh_tokens
         WHERE user_id = ? AND (expires_at <= ? OR
           (revoked_at IS NOT NULL AND revoked_at < ?))`,
      ).bind(row.user_id, now, now - 7 * 24 * 60 * 60 * 1000)
        .run().catch(() => {});
      return json(request, env, {
        token: await signJwt(row.user_id, row.username,
          env.JWT_SECRET, row.user_token_version),
        refresh_token: refreshToken,
        token_type: "Bearer",
        expires_in: ACCESS_TOKEN_TTL_SECONDS,
        refresh_expires_in: REFRESH_TOKEN_TTL_SECONDS,
      });
    }

    // Log out this device: revoke the presented refresh token's
    // family. Idempotent and oracle-free (unknown token = same ok);
    // the short-lived access JWT simply expires. For every device,
    // use POST /auth/logout-all (authenticated).
    if (path === "/auth/logout" && method === "POST") {
      const body = await readJson(request);
      if (body && isRefreshTokenShape(body.refresh_token)) {
        await env.DB.prepare(
          `UPDATE refresh_tokens SET revoked_at = ?
           WHERE family_id = (
             SELECT family_id FROM refresh_tokens WHERE token_hash = ?)
             AND revoked_at IS NULL`,
        ).bind(Date.now(), await hashRefreshToken(body.refresh_token))
          .run().catch(() => {});
      }
      return json(request, env, { ok: true });
    }

    // Password reset with the recovery code (no email exists).
    // Generic error for unknown user, bot, account with no code
    // set (pre-0010 accounts that never rotated one in), malformed
    // code and wrong code alike, and the hash compare runs either
    // way (dummy stored hash), so neither the response nor its
    // timing enumerates usernames. Rate limit 5/min per
    // IP+username. A successful reset consumes the code: the
    // password rehash and a fresh recovery code land in one
    // compare-and-swap UPDATE keyed on the old hash, so replaying
    // the same code (even concurrently) cannot reset twice.
    // The UPDATE also bumps token_version (migration 0021), so
    // every session issued before the reset is revoked — an
    // attacker holding an old token is kicked out.
    if (path === "/auth/reset-password" && method === "POST") {
      const body = await readJson(request);
      if (!body) return error(request, env, 400, "bad_json", "Invalid JSON body.");
      const username = typeof body.username === "string" ? body.username.toLowerCase() : "";
      const ipLimit = await checkRateLimit(
        env.DB, `reset_ip:${clientIp(request)}`, 15,
      );
      if (!ipLimit.allowed) return rateLimited(request, env, ipLimit);
      const limit = await checkRateLimit(
        env.DB, `reset:${clientIp(request)}:${username.slice(0, 64)}`, 5,
      );
      if (!limit.allowed) return rateLimited(request, env, limit);
      if (!validPassword(body.new_password)) {
        return error(request, env, 400, "bad_password", "Password must be 8-128 characters.");
      }
      const row = await env.DB.prepare(
        "SELECT id, username, is_bot, is_guest, recovery_code_hash FROM users WHERE username = ?",
      ).bind(username).first<{
        id: string; username: string; is_bot: number; is_guest: number;
        recovery_code_hash: string | null;
      }>();
      const normalized = normalizeRecoveryCode(body.recovery_code);
      const candidateHash = await hashRecoveryCode(
        username, normalized ?? "000000000000",
      );
      const storedHash = row?.recovery_code_hash ??
        "0000000000000000000000000000000000000000000000000000000000000000";
      const codeOk = timingSafeEqual(candidateHash, storedHash);
      // Guests have no recovery code and can never reset into a
      // password account; say so plainly (the guest_ prefix
      // already announces the account kind).
      if (row?.is_guest === 1) {
        return error(request, env, 403, "guest_restricted",
          "Guest accounts cannot use password recovery. Create an account to keep your session.");
      }
      if (!row || row.is_bot === 1 || !row.recovery_code_hash ||
          !normalized || !codeOk) {
        return error(request, env, 401, "bad_recovery", "Wrong username or recovery code.");
      }
      const hashed = await hashPassword(body.new_password);
      const recoveryCode = generateRecoveryCode();
      const recoveryCodeHash = await hashRecoveryCode(
        row.username, normalizeRecoveryCode(recoveryCode)!,
      );
      const updated = await env.DB.prepare(
        `UPDATE users
         SET password_hash = ?, password_salt = ?,
             password_iterations = ?, recovery_code_hash = ?,
             token_version = token_version + 1
         WHERE id = ? AND recovery_code_hash = ?
         RETURNING id`,
      ).bind(
        hashed.hash, hashed.salt, hashed.iterations,
        recoveryCodeHash, row.id, row.recovery_code_hash,
      ).first<{ id: string }>();
      if (!updated) {
        // Lost a race: the code was consumed by a concurrent reset.
        return error(request, env, 401, "bad_recovery", "Wrong username or recovery code.");
      }
      invalidateAuthCache(row.id);
      await revokeAllRefreshTokens(env, row.id);
      await auditLog(env, request, row.id, "password_reset",
        "Password reset with recovery code; all sessions revoked");
      return json(request, env, { ok: true, recovery_code: recoveryCode });
    }

    // --- Public profiles (anonymous allowed) -------------------------
    // GET /users/:username (+ /posts, /reposts) is public so profile
    // pages render logged-out; a valid token personalizes
    // reposted_by_me / blocked_by_me, an invalid one falls back to
    // anonymous. /users/search stays auth-only below.
    const publicUserMatch = path.match(/^\/users\/([^/]+)(\/posts|\/reposts|\/highlights|\/followers|\/following)?$/);
    if (publicUserMatch && method === "GET" &&
        decodeURIComponent(publicUserMatch[1]).toLowerCase() !== "search") {
      // Anonymous + expensive: rate-limit by IP before any DB work.
      const profileLimit = await checkRateLimit(
        env.DB, `public_profile:${clientIp(request)}`, 60);
      if (!profileLimit.allowed) return rateLimited(request, env, profileLimit);
      const username = decodeURIComponent(publicUserMatch[1]).toLowerCase();
      if (username.length > 64) {
        return error(request, env, 404, "not_found", "No such user.");
      }
      const maybeAuth = await authenticate(request, env);
      const meOpt = maybeAuth?.sub ?? "";
      const row = await env.DB.prepare(
        "SELECT id, username, display_name, bio, avatar_key, is_bot, is_guest, guest_expires_at, is_private, public_key, created_at, bio_links, cover_key, pronouns, gender, ai_generated_label, is_professional FROM users WHERE username = ?",
      ).bind(username).first<UserRow>();
      if (!row) return error(request, env, 404, "not_found", "No such user.");
      const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") ?? "30", 10) || 30, 1), 50);
      const sub = publicUserMatch[2] ?? "";
      // Private account + non-follower: every content tab is empty
      // (the profile payload itself still renders name/avatar/counts
      // with can_view_content=false). fetchPosts also gates by
      // author, this covers reposts-of-public-posts and highlights.
      if (sub && !(await canViewContent(env, row, meOpt))) {
        if (sub === "/posts") return json(request, env, { posts: [] });
        if (sub === "/reposts") return json(request, env, { reposts: [] });
        if (sub === "/highlights") return json(request, env, { highlights: [] });
        // Follow lists of a private account are follower-only;
        // an empty list would lie against the visible counts, so
        // answer an honest 403 the sheet can display.
        if (sub === "/followers" || sub === "/following") {
          return error(request, env, 403, "private_account",
            "This account is private. Follow it to see this list.");
        }
      }
      if (sub === "/followers" || sub === "/following") {
        // FollowList sheet: GET /users/:username/followers|following
        // ?limit=&offset= -> {users, followers|following, has_more,
        // limit, offset}. Minimal rows only (no counts/public_key),
        // newest follow first, served by the follows indexes in
        // migration 0020 (followee/follower + created_at). One
        // extra row decides has_more; no COUNT query.
        const kind = sub.slice(1) as "followers" | "following";
        const pageLimit = Math.min(Math.max(
          parseInt(url.searchParams.get("limit") ?? "50", 10) || 50, 1), 50);
        const offset = Math.min(Math.max(
          parseInt(url.searchParams.get("offset") ?? "0", 10) || 0, 0), 1000);
        const joinCol = kind === "followers" ? "f.follower_id" : "f.followee_id";
        const whereCol = kind === "followers" ? "f.followee_id" : "f.follower_id";
        const { results } = await env.DB.prepare(
          `SELECT u.id, u.username, u.display_name, u.bio,
                  u.avatar_key, u.is_bot, u.is_private,
                  f.created_at AS followed_at
           FROM follows f JOIN users u ON u.id = ${joinCol}
           WHERE ${whereCol} = ?
           ORDER BY f.created_at DESC, u.username ASC
           LIMIT ? OFFSET ?`,
        ).bind(row.id, pageLimit + 1, offset).all<{
          id: string; username: string; display_name: string;
          bio: string; avatar_key: string | null; is_bot: number;
          is_private: number; followed_at: number;
        }>();
        const users = results.slice(0, pageLimit).map((u) => ({
          id: u.id, username: u.username,
          display_name: u.display_name, bio: u.bio ?? "",
          avatar_key: u.avatar_key ?? null,
          avatar_url: mediaUrl(origin, u.avatar_key ?? null),
          is_bot: u.is_bot === 1, is_private: u.is_private === 1,
          followed_at: u.followed_at,
        }));
        return json(request, env, {
          users, [kind]: users,
          has_more: results.length > pageLimit,
          limit: pageLimit, offset,
        });
      }
      if (sub === "/posts") {
        const kind = url.searchParams.get("kind");
        if (kind !== null && kind !== "post" && kind !== "reel" && kind !== "story") {
          return error(request, env, 400, "bad_kind", "kind must be post, reel or story.");
        }
        await purgeExpiredStories(env);
        // No kind = profile grid: posts + reels, never stories.
        // kind=story explicitly asks for this user's live stories.
        const posts = kind === "story"
          ? await fetchPosts(
              env, origin, meOpt,
              "p.author_id = ? AND p.kind = 'story' AND p.created_at > ?",
              [row.id, storyCutoff()], limit)
          : kind
            ? await fetchPosts(env, origin, meOpt, "p.author_id = ? AND p.kind = ?", [row.id, kind], limit)
            : await fetchPosts(env, origin, meOpt, "p.author_id = ? AND p.kind != 'story'", [row.id], limit);
        return json(request, env, { posts });
      }
      if (sub === "/highlights") {
        // Public like the profile itself: other people's highlights
        // (expired stories included, that is the point) render
        // logged-out; empty ones stay owner-only inside
        // fetchHighlights.
        const highlights = await fetchHighlights(env, origin, meOpt, row.id);
        return json(request, env, { highlights });
      }
      if (sub === "/reposts") {
        const reposts = await fetchPosts(
          env, origin, meOpt,
          "rp.user_id = ? AND NOT (p.kind = 'story' AND p.created_at <= ?)",
          [row.id, storyCutoff()], limit,
          "rp.created_at DESC, p.id DESC", ", rp.created_at AS reposted_at",
          "JOIN reposts rp ON rp.post_id = p.id",
        );
        return json(request, env, { reposts });
      }
      return json(request, env, await profilePayload(env, row, origin, meOpt, limit));
    }

    // --- Single post (public, like profiles) ------------------------
    // Legacy share cards fetch one post by id. Anonymous allowed; a
    // valid token personalizes liked/reposted_by_me. Nothing is
    // excluded except a missing post or an expired story (404).
    const publicPostMatch = path.match(/^\/posts\/([^/]+)$/);
    if (publicPostMatch && method === "GET") {
      const postLimit = await checkRateLimit(
        env.DB, `public_post:${clientIp(request)}`, 120);
      if (!postLimit.allowed) return rateLimited(request, env, postLimit);
      const maybeAuth = await authenticate(request, env);
      const [post] = await fetchPosts(
        env, origin, maybeAuth?.sub ?? "",
        `p.id = ? AND NOT (p.kind = 'story' AND p.created_at <= ?)
         AND (${publishedSql("p")} OR p.author_id = ?)`,
        [decodeURIComponent(publicPostMatch[1]), storyCutoff(), maybeAuth?.sub ?? ""],
        1, "COALESCE(p.publish_at, p.created_at) DESC, p.id DESC", "", "", true,
      );
      if (!post) return error(request, env, 404, "not_found", "No such post.");
      return json(request, env, { post });
    }

    // --- Everything below requires auth -----------------------------
    // WebSocket upgrade cannot set Authorization headers from the
    // browser. Preferred: a short-lived (60s), single-use ticket
    // minted via POST /conversations/:id/ws-ticket (Bearer auth),
    // passed as ?ticket=. The legacy long-lived JWT in ?token= was
    // removed 2026-12-13 (URLs land in logs/history); ticket only.
    const wsMatch = path.match(/^\/conversations\/([^/]+)\/ws$/);
    let auth: JwtPayload | null = null;
    if (wsMatch) {
      // Browsers always send Origin on WS upgrades; reject origins
      // outside the CORS allowlist (cross-site WS hijacking guard).
      // Non-browser clients without Origin are unaffected — they
      // still need a ticket/token, which is not ambient authority.
      const wsOrigin = request.headers.get("Origin");
      if (wsOrigin && !allowedOrigins(env).includes(wsOrigin)) {
        return error(request, env, 403, "forbidden_origin", "Origin not allowed.");
      }
      const ticket = url.searchParams.get("ticket");
      if (ticket) {
        const conversationId = decodeURIComponent(wsMatch[1]);
        const now = Date.now();
        // Atomic consume: exactly one upgrade can claim a ticket.
        const claimed = await env.DB.prepare(
          `UPDATE ws_tickets SET used_at = ?
           WHERE ticket_hash = ? AND conversation_id = ?
             AND used_at IS NULL AND expires_at > ?
           RETURNING user_id`,
        ).bind(now, await sha256Hex(ticket), conversationId, now)
          .first<{ user_id: string }>().catch(() => null);
        if (claimed) {
          const ticketUser = await env.DB.prepare(
            "SELECT username, token_version FROM users WHERE id = ? AND is_bot = 0",
          ).bind(claimed.user_id).first<{ username: string; token_version: number }>();
          if (ticketUser) {
            auth = {
              sub: claimed.user_id, username: ticketUser.username,
              iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + 60,
              tv: ticketUser.token_version,
            };
          }
        }
      }
    } else {
      auth = await authenticate(request, env);
    }
    if (!auth) return error(request, env, 401, "unauthorized", "Log in first.");
    // The token alone is not enough: the account must still exist,
    // not be a bot, and its token_version must still match the
    // token's tv claim (revocation, migration 0021; 15s cache).
    const authUser = await authUserRow(env, auth.sub);
    if (!authUser || (auth.tv ?? 0) !== authUser.token_version) {
      return error(request, env, 401, "unauthorized", "Log in first.");
    }
    auth = { ...auth, username: authUser.username };
    const me = auth.sub;

    // Guest restrictions (0026), enforced centrally before any
    // handler (or its rate limit) runs: no password change, no
    // recovery-code rotation, no 2FA enroll/verify/disable, no
    // account deletion. Everything else is the normal surface.
    if (authUser.is_guest === 1 && isGuestRestrictedRoute(method, path)) {
      return error(request, env, 403, "guest_restricted",
        "Guest accounts cannot do that. Create an account to keep your session.");
    }

    const myRow = async (): Promise<UserRow | null> => env.DB.prepare(
      "SELECT id, username, display_name, bio, avatar_key, is_bot, is_guest, guest_expires_at, is_private, public_key, created_at, username_changed_at, bio_links, cover_key, pronouns, gender, ai_generated_label, is_professional FROM users WHERE id = ?",
    ).bind(me).first<UserRow>();

    // Rotate the recovery code while logged in: issues a fresh
    // code (shown once, hash stored) and invalidates the old
    // one. This is also how pre-0010 accounts (recovery_code_hash
    // NULL) get their first code. 5/min per user.
    if (path === "/auth/recovery-code" && method === "POST") {
      const limit = await checkRateLimit(env.DB, `recovery_rotate:${me}`, 5);
      if (!limit.allowed) return rateLimited(request, env, limit);
      const recoveryCode = generateRecoveryCode();
      const recoveryCodeHash = await hashRecoveryCode(
        auth.username, normalizeRecoveryCode(recoveryCode)!,
      );
      await env.DB.prepare(
        "UPDATE users SET recovery_code_hash = ? WHERE id = ?",
      ).bind(recoveryCodeHash, me).run();
      await auditLog(env, request, me, "recovery_code_rotated");
      return json(request, env, { ok: true, recovery_code: recoveryCode });
    }

    // Change password while logged in. Bumps token_version, so
    // every other session is revoked; the response carries a
    // fresh token so THIS device stays logged in.
    if (path === "/auth/change-password" && method === "POST") {
      const limit = await checkRateLimit(env.DB, `change_password:${me}`, 5);
      if (!limit.allowed) return rateLimited(request, env, limit);
      const body = await readJson(request);
      if (!body || !validPassword(body.current_password) ||
          !validPassword(body.new_password)) {
        return error(request, env, 400, "bad_password",
          "Passwords must be 8-128 characters.");
      }
      const row = await env.DB.prepare(
        `SELECT password_hash, password_salt, password_iterations
         FROM users WHERE id = ?`,
      ).bind(me).first<{
        password_hash: string | null; password_salt: string | null;
        password_iterations: number | null;
      }>();
      const ok = row?.password_hash && row.password_salt &&
        row.password_iterations
        ? await verifyPassword(body.current_password as string,
            row.password_hash, row.password_salt, row.password_iterations)
        : false;
      if (!ok) {
        await auditLog(env, request, me, "password_change_failed",
          "Wrong current password");
        return error(request, env, 401, "bad_credentials",
          "Current password is wrong.");
      }
      const hashed = await hashPassword(body.new_password as string);
      const updated = await env.DB.prepare(
        `UPDATE users SET password_hash = ?, password_salt = ?,
             password_iterations = ?, token_version = token_version + 1
         WHERE id = ? RETURNING token_version`,
      ).bind(hashed.hash, hashed.salt, hashed.iterations, me)
        .first<{ token_version: number }>();
      invalidateAuthCache(me);
      await revokeAllRefreshTokens(env, me);
      await auditLog(env, request, me, "password_changed",
        "All other sessions revoked");
      const session = await issueSession(env, me, auth.username,
        updated?.token_version ?? 0);
      return json(request, env, { ok: true, ...session });
    }

    // Log out everywhere: bump token_version (all existing tokens
    // die, including this one) and hand back a fresh token so the
    // current device can stay signed in if it wants to. Clients
    // that truly log out just discard it.
    if (path === "/auth/logout-all" && method === "POST") {
      const limit = await checkRateLimit(env.DB, `logout_all:${me}`, 5);
      if (!limit.allowed) return rateLimited(request, env, limit);
      const updated = await env.DB.prepare(
        `UPDATE users SET token_version = token_version + 1
         WHERE id = ? RETURNING token_version`,
      ).bind(me).first<{ token_version: number }>();
      invalidateAuthCache(me);
      await revokeAllRefreshTokens(env, me);
      await auditLog(env, request, me, "logout_all",
        "All sessions revoked");
      const session = await issueSession(env, me, auth.username,
        updated?.token_version ?? 0);
      return json(request, env, { ok: true, ...session });
    }

    // --- Two-factor authentication (TOTP, migration 0024) -----------
    // GET /auth/totp -> {enabled, enabled_at}
    // POST /auth/totp/enroll {password} -> {secret, otpauth_url,
    //   expires_in}: starts (or restarts) enrollment; the secret is
    //   shown once here and stored encrypted as pending for 10
    //   minutes. It authenticates nothing until verify promotes it.
    // POST /auth/totp/verify {code} -> enables 2FA, revokes every
    //   other session (they signed in with password only) and
    //   returns a fresh session pair for this device.
    // POST /auth/totp/disable {password, code} -> same revocation
    //   + fresh pair. Password alone never disables 2FA.
    // Lost authenticator: the recovery code works as a one-time
    // second factor at login (rotates on use), then disable here.
    if (path === "/auth/totp" && method === "GET") {
      const row = await env.DB.prepare(
        `SELECT totp_secret_enc, totp_enabled_at FROM users WHERE id = ?`,
      ).bind(me).first<{
        totp_secret_enc: string | null; totp_enabled_at: number | null;
      }>();
      return json(request, env, {
        enabled: !!row?.totp_secret_enc,
        enabled_at: row?.totp_enabled_at ?? null,
      });
    }
    if (path === "/auth/totp/enroll" && method === "POST") {
      const limit = await checkRateLimit(env.DB, `totp_enroll:${me}`, 5);
      if (!limit.allowed) return rateLimited(request, env, limit);
      const body = await readJson(request);
      if (!body) return error(request, env, 400, "bad_json", "Invalid JSON body.");
      const row = await env.DB.prepare(
        "SELECT totp_secret_enc FROM users WHERE id = ?",
      ).bind(me).first<{ totp_secret_enc: string | null }>();
      if (row?.totp_secret_enc) {
        return error(request, env, 409, "totp_already_enabled",
          "Two-factor authentication is already on. Turn it off first to re-enroll.");
      }
      if (!(await verifyOwnPassword(env, me, body.password))) {
        await auditLog(env, request, me, "two_factor_failed",
          "Wrong password at 2FA enrollment");
        return error(request, env, 401, "bad_credentials",
          "Current password is wrong.");
      }
      const secret = generateTotpSecret();
      await env.DB.prepare(
        `UPDATE users SET totp_pending_secret_enc = ?,
             totp_pending_expires_at = ?
         WHERE id = ?`,
      ).bind(
        await encryptTotpSecret(secret, env.JWT_SECRET),
        Date.now() + 10 * 60 * 1000, me,
      ).run();
      return json(request, env, {
        secret,
        otpauth_url: totpAuthUrl(auth.username, secret),
        expires_in: 600,
      });
    }
    if (path === "/auth/totp/verify" && method === "POST") {
      const limit = await checkRateLimit(env.DB, `totp_verify:${me}`, 5);
      if (!limit.allowed) return rateLimited(request, env, limit);
      const body = await readJson(request);
      if (!body) return error(request, env, 400, "bad_json", "Invalid JSON body.");
      const row = await env.DB.prepare(
        `SELECT totp_secret_enc, totp_pending_secret_enc,
                totp_pending_expires_at
         FROM users WHERE id = ?`,
      ).bind(me).first<{
        totp_secret_enc: string | null;
        totp_pending_secret_enc: string | null;
        totp_pending_expires_at: number | null;
      }>();
      if (row?.totp_secret_enc) {
        return error(request, env, 409, "totp_already_enabled",
          "Two-factor authentication is already on.");
      }
      if (!row?.totp_pending_secret_enc ||
          !row.totp_pending_expires_at ||
          row.totp_pending_expires_at <= Date.now()) {
        return error(request, env, 400, "totp_not_enrolling",
          "Start enrollment again to get a fresh secret.");
      }
      const secret = await decryptTotpSecret(
        row.totp_pending_secret_enc, env.JWT_SECRET);
      const counter = secret
        ? await verifyTotpCode(secret, body.code) : null;
      if (counter === null) {
        await auditLog(env, request, me, "two_factor_failed",
          "Wrong code at 2FA enrollment");
        return error(request, env, 401, "bad_totp_code",
          "Wrong code. Check your authenticator app and try again.");
      }
      // Promote pending -> active, burn the enrollment code as the
      // last accepted counter (it cannot double as a login code),
      // and bump token_version so password-only sessions elsewhere
      // die the moment 2FA turns on.
      const updated = await env.DB.prepare(
        `UPDATE users SET totp_secret_enc = totp_pending_secret_enc,
             totp_enabled_at = ?, totp_last_counter = ?,
             totp_pending_secret_enc = NULL,
             totp_pending_expires_at = NULL,
             token_version = token_version + 1
         WHERE id = ? AND totp_secret_enc IS NULL
           AND totp_pending_secret_enc = ?
         RETURNING token_version`,
      ).bind(Date.now(), counter, me, row.totp_pending_secret_enc)
        .first<{ token_version: number }>();
      if (!updated) {
        return error(request, env, 409, "totp_already_enabled",
          "Two-factor authentication is already on.");
      }
      invalidateAuthCache(me);
      await revokeAllRefreshTokens(env, me);
      await auditLog(env, request, me, "two_factor_enabled",
        "All other sessions revoked");
      const session = await issueSession(env, me, auth.username,
        updated.token_version);
      return json(request, env, { ok: true, enabled: true, ...session });
    }
    if (path === "/auth/totp/disable" && method === "POST") {
      const limit = await checkRateLimit(env.DB, `totp_disable:${me}`, 5);
      if (!limit.allowed) return rateLimited(request, env, limit);
      const body = await readJson(request);
      if (!body) return error(request, env, 400, "bad_json", "Invalid JSON body.");
      const row = await env.DB.prepare(
        `SELECT totp_secret_enc, totp_last_counter FROM users WHERE id = ?`,
      ).bind(me).first<{
        totp_secret_enc: string | null; totp_last_counter: number;
      }>();
      if (!row?.totp_secret_enc) {
        return error(request, env, 409, "totp_not_enabled",
          "Two-factor authentication is not on.");
      }
      if (!(await verifyOwnPassword(env, me, body.password))) {
        await auditLog(env, request, me, "two_factor_failed",
          "Wrong password at 2FA disable");
        return error(request, env, 401, "bad_credentials",
          "Current password is wrong.");
      }
      const secret = await decryptTotpSecret(
        row.totp_secret_enc, env.JWT_SECRET);
      const counter = secret
        ? await verifyTotpCode(secret, body.code) : null;
      if (counter === null || counter <= row.totp_last_counter) {
        await auditLog(env, request, me, "two_factor_failed",
          "Wrong or replayed code at 2FA disable");
        return error(request, env, 401, "bad_totp_code",
          "Wrong code. Check your authenticator app and try again.");
      }
      const updated = await env.DB.prepare(
        `UPDATE users SET totp_secret_enc = NULL,
             totp_enabled_at = NULL, totp_last_counter = -1,
             totp_pending_secret_enc = NULL,
             totp_pending_expires_at = NULL,
             token_version = token_version + 1
         WHERE id = ? AND totp_secret_enc = ? AND totp_last_counter < ?
         RETURNING token_version`,
      ).bind(me, row.totp_secret_enc, counter)
        .first<{ token_version: number }>();
      if (!updated) {
        return error(request, env, 401, "bad_totp_code",
          "Wrong code. Check your authenticator app and try again.");
      }
      invalidateAuthCache(me);
      await revokeAllRefreshTokens(env, me);
      await auditLog(env, request, me, "two_factor_disabled",
        "All other sessions revoked");
      const session = await issueSession(env, me, auth.username,
        updated.token_version);
      return json(request, env, { ok: true, enabled: false, ...session });
    }

    // E2E private-key backup: opaque client-encrypted blob
    // (passphrase-derived AES-GCM on device; server stores only
    // ciphertext and can never decrypt it). PUT replaces, GET
    // returns {blob, updated_at} or 404, DELETE removes.
    if (path === "/me/key-backup" && method === "PUT") {
      const limit = await checkRateLimit(env.DB, `key_backup:${me}`, 10);
      if (!limit.allowed) return rateLimited(request, env, limit);
      const body = await readJson(request);
      const blob = typeof body?.blob === "string" ? body.blob : "";
      if (!blob || blob.length > 65536) {
        return error(request, env, 400, "bad_blob",
          "blob must be a non-empty string up to 64 KB.");
      }
      // Replacing the backup destroys the old one: password
      // (+ TOTP when on) required, change audit-logged.
      if (!(await verifySensitiveAuth(env, me, body))) {
        return error(request, env, 401, "reauth_required",
          "Enter your password (and two-factor code if enabled) to change your key backup.");
      }
      const now = Date.now();
      await env.DB.prepare(
        `INSERT INTO key_backups (user_id, blob, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET blob = excluded.blob,
           updated_at = excluded.updated_at`,
      ).bind(me, blob, now).run();
      await auditLog(env, request, me, "key_backup_changed");
      return json(request, env, { ok: true, updated_at: now });
    }
    if (path === "/me/key-backup" && method === "GET") {
      const limit = await checkRateLimit(env.DB, `key_backup_get:${me}`, 30);
      if (!limit.allowed) return rateLimited(request, env, limit);
      const row = await env.DB.prepare(
        "SELECT blob, updated_at FROM key_backups WHERE user_id = ?",
      ).bind(me).first<{ blob: string; updated_at: number }>();
      if (!row) return error(request, env, 404, "not_found", "No key backup.");
      return json(request, env, row);
    }
    if (path === "/me/key-backup" && method === "DELETE") {
      const limit = await checkRateLimit(env.DB, `key_backup:${me}`, 10);
      if (!limit.allowed) return rateLimited(request, env, limit);
      const body = await readJson(request);
      if (!(await verifySensitiveAuth(env, me, body))) {
        return error(request, env, 401, "reauth_required",
          "Enter your password (and two-factor code if enabled) to delete your key backup.");
      }
      await env.DB.prepare("DELETE FROM key_backups WHERE user_id = ?")
        .bind(me).run();
      await auditLog(env, request, me, "key_backup_deleted");
      return json(request, env, { ok: true });
    }

    // User-visible audit log (migration 0023): my own sensitive
    // account actions, newest first. Scoped to user_id = me; there
    // is no way to read another account's log.
    if (path === "/me/audit-log" && method === "GET") {
      const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") ?? "50", 10) || 50, 1), 200);
      const offset = Math.min(Math.max(parseInt(url.searchParams.get("offset") ?? "0", 10) || 0, 0), 10000);
      const { results } = await env.DB.prepare(
        `SELECT id, action, detail, ip, user_agent, created_at
         FROM audit_log WHERE user_id = ?
         ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
      ).bind(me, limit, offset).all<Record<string, unknown>>();
      return json(request, env, { entries: results });
    }

    // --- Notifications --------------------------------------------------
    // GET /notifications?limit=&offset= -> {notifications, unread_count}
    // POST /notifications/read {id} | {ids:[...]} | {all:true} | {}
    //   ({} and {all:true} mark everything read) -> {ok, updated, unread_count}
    // Aliases the older frontend client already calls:
    // POST /notifications/read-all and POST /notifications/:id/read.
    // Every query is scoped to user_id = me: another user's
    // notification id reads as "nothing updated", never theirs.
    if (path === "/notifications" && method === "GET") {
      const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") ?? "30", 10) || 30, 1), 100);
      const offset = Math.min(Math.max(parseInt(url.searchParams.get("offset") ?? "0", 10) || 0, 0), 10000);
      const { results } = await env.DB.prepare(
        `SELECT n.id, n.type, n.post_id, n.conversation_id, n.comment_id,
                n.reaction, n.created_at, n.read_at,
                a.id AS actor_id, a.username AS actor_username,
                a.display_name AS actor_display_name,
                a.avatar_key AS actor_avatar_key, a.is_bot AS actor_is_bot,
                p.kind AS post_kind, p.caption AS post_caption,
                p.media_key AS post_media_key, p.media_type AS post_media_type,
                cm.body AS comment_body
         FROM notifications n
         JOIN users a ON a.id = n.actor_id
         LEFT JOIN posts p ON p.id = n.post_id AND ${publishedSql("p")}
         LEFT JOIN post_comments cm ON cm.id = n.comment_id
         WHERE n.user_id = ?
           AND NOT EXISTS (SELECT 1 FROM blocks b
                            WHERE (b.blocker_id = n.user_id AND b.blocked_id = n.actor_id)
                               OR (b.blocker_id = n.actor_id AND b.blocked_id = n.user_id))
         ORDER BY n.created_at DESC, n.id DESC
         LIMIT ? OFFSET ?`,
      ).bind(me, limit, offset).all<{
        id: string; type: NotificationType; post_id: string | null;
        conversation_id: string | null; comment_id: string | null;
        reaction: string | null;
        comment_body: string | null; created_at: number;
        read_at: number | null; actor_id: string; actor_username: string;
        actor_display_name: string; actor_avatar_key: string | null;
        actor_is_bot: number; post_kind: string | null;
        post_caption: string | null; post_media_key: string | null;
        post_media_type: string | null;
      }>();
      const notifications = results.map((n) => ({
        id: n.id,
        type: n.type,
        actor: {
          id: n.actor_id,
          username: n.actor_username,
          display_name: n.actor_display_name,
          avatar_url: mediaUrl(origin, n.actor_avatar_key),
          is_bot: n.actor_is_bot === 1,
        },
        actor_username: n.actor_username,
        actor_display_name: n.actor_display_name,
        actor_avatar_url: mediaUrl(origin, n.actor_avatar_key),
        post_id: n.post_id,
        conversation_id: n.conversation_id,
        comment_id: n.comment_id ?? null,
        // Which reaction, for type=reaction rows; null otherwise.
        reaction: normalizeReaction(n.reaction),
        // The comment text for type=comment rows (excerpted); null
        // once the comment is deleted (its row is retracted then,
        // so this is only a race).
        comment: n.comment_id && n.comment_body !== null
          ? { id: n.comment_id, body: excerpt(n.comment_body) }
          : null,
        // Thumbnail/caption snapshot for like/repost rows; null
        // when the post is gone (its rows are deleted with it, so
        // this is only a race) or the type has no post.
        post: n.post_id && n.post_kind
          ? {
              id: n.post_id,
              kind: n.post_kind,
              caption: n.post_caption ?? "",
              media_url: mediaUrl(origin, n.post_media_key),
              media_type: n.post_media_type,
            }
          : null,
        is_read: n.read_at !== null,
        read_at: n.read_at,
        created_at: n.created_at,
      }));
      return json(request, env, {
        notifications,
        unread_count: await unreadNotificationCount(env, me),
      });
    }

    if (path === "/notifications/unread-count" && method === "GET") {
      return json(request, env, {
        unread_count: await unreadNotificationCount(env, me),
      });
    }

    // Lightweight badge poll: one query, counts capped at 1000.
    // messages = unread messages across my conversations (not
    // deleted/expired/hidden, past my read + clear watermarks).
    if (path === "/me/unread-counts" && method === "GET") {
      const limit = await checkRateLimit(env.DB, `unread_counts:${me}`, 180);
      if (!limit.allowed) return rateLimited(request, env, limit);
      const now = Date.now();
      const row = await env.DB.prepare(
        `SELECT
           (SELECT COUNT(*) FROM (
              SELECT 1 FROM notifications n
              WHERE n.user_id = ? AND n.read_at IS NULL
                AND NOT EXISTS (SELECT 1 FROM blocks b
                                 WHERE (b.blocker_id = n.user_id AND b.blocked_id = n.actor_id)
                                    OR (b.blocker_id = n.actor_id AND b.blocked_id = n.user_id))
              LIMIT 1000
            )) AS notifications,
           (SELECT COUNT(*) FROM (
              SELECT 1 FROM participants p
              JOIN messages m ON m.conversation_id = p.conversation_id
              LEFT JOIN conversation_prefs pref
                ON pref.user_id = p.user_id
               AND pref.conversation_id = p.conversation_id
              WHERE p.user_id = ?
                AND m.sender_id != ?
                AND m.deleted_at IS NULL
                AND (m.expires_at IS NULL OR m.expires_at > ?)
                AND m.created_at > COALESCE(p.last_read_at, 0)
                AND m.created_at > COALESCE(pref.cleared_before_at, 0)
                AND NOT EXISTS (SELECT 1 FROM message_hides h
                                WHERE h.message_id = m.id AND h.user_id = ?)
              LIMIT 1000
            )) AS messages`,
      ).bind(me, me, me, now, me).first<{
        notifications: number; messages: number;
      }>();
      return json(request, env, {
        messages: row?.messages ?? 0,
        notifications: row?.notifications ?? 0,
      });
    }

    // Follow/block state vs one user, one seek (profile buttons
    // without the full profile bundle).
    const followStateMatch = path.match(/^\/users\/([^/]+)\/follow-state$/);
    if (followStateMatch && method === "GET") {
      const username = decodeURIComponent(followStateMatch[1]).toLowerCase();
      const row = await env.DB.prepare(
        `SELECT u.username AS username,
                EXISTS(SELECT 1 FROM follows
                       WHERE follower_id = ? AND followee_id = u.id) AS following,
                EXISTS(SELECT 1 FROM follows
                       WHERE follower_id = u.id AND followee_id = ?) AS followed_by,
                EXISTS(SELECT 1 FROM blocks
                       WHERE blocker_id = ? AND blocked_id = u.id) AS blocked
         FROM users u WHERE u.username = ?`,
      ).bind(me, me, me, username).first<{
        username: string; following: number;
        followed_by: number; blocked: number;
      }>();
      if (!row) return error(request, env, 404, "not_found", "No such user.");
      return json(request, env, {
        username: row.username,
        following: row.following === 1,
        followed_by: row.followed_by === 1,
        blocked: row.blocked === 1,
      });
    }

    const notifReadMatch = path.match(/^\/notifications\/([^/]+)\/read$/);
    if (method === "POST" &&
        (path === "/notifications/read" || path === "/notifications/read-all" ||
         notifReadMatch)) {
      const limit = await checkRateLimit(env.DB, `notifications_read:${me}`, 120);
      if (!limit.allowed) return rateLimited(request, env, limit);
      const now = Date.now();
      let updated = 0;
      if (path === "/notifications/read-all") {
        const res = await env.DB.prepare(
          `UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL
             AND NOT EXISTS (SELECT 1 FROM blocks b
                              WHERE (b.blocker_id = notifications.user_id AND b.blocked_id = notifications.actor_id)
                                 OR (b.blocker_id = notifications.actor_id AND b.blocked_id = notifications.user_id))`,
        ).bind(now, me).run();
        updated = res.meta.changes;
      } else if (notifReadMatch) {
        const res = await env.DB.prepare(
          `UPDATE notifications SET read_at = ? WHERE user_id = ? AND id = ? AND read_at IS NULL
             AND NOT EXISTS (SELECT 1 FROM blocks b
                              WHERE (b.blocker_id = notifications.user_id AND b.blocked_id = notifications.actor_id)
                                 OR (b.blocker_id = notifications.actor_id AND b.blocked_id = notifications.user_id))`,
        ).bind(now, me, decodeURIComponent(notifReadMatch[1])).run();
        updated = res.meta.changes;
      } else {
        // Body is optional: no/invalid JSON means "mark all read",
        // same as {} and {all:true}. {id} / {ids:[...]} scope it.
        const body = await readJson(request).catch(() => null);
        const ids = Array.isArray(body?.ids)
          ? body.ids.filter((x): x is string => typeof x === "string" && x.length <= 128).slice(0, 100)
          : typeof body?.id === "string" && body.id.length <= 128
            ? [body.id]
            : null;
        if (ids === null) {
          const res = await env.DB.prepare(
            `UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL
             AND NOT EXISTS (SELECT 1 FROM blocks b
                              WHERE (b.blocker_id = notifications.user_id AND b.blocked_id = notifications.actor_id)
                                 OR (b.blocker_id = notifications.actor_id AND b.blocked_id = notifications.user_id))`,
          ).bind(now, me).run();
          updated = res.meta.changes;
        } else if (ids.length > 0) {
          const placeholders = ids.map(() => "?").join(",");
          const res = await env.DB.prepare(
            `UPDATE notifications SET read_at = ?
             WHERE user_id = ? AND read_at IS NULL AND id IN (${placeholders})
               AND NOT EXISTS (SELECT 1 FROM blocks b
                                WHERE (b.blocker_id = notifications.user_id AND b.blocked_id = notifications.actor_id)
                                   OR (b.blocker_id = notifications.actor_id AND b.blocked_id = notifications.user_id))`,
          ).bind(now, me, ...ids).run();
          updated = res.meta.changes;
        }
      }
      return json(request, env, {
        ok: true, updated,
        unread_count: await unreadNotificationCount(env, me),
      });
    }

    // --- Notification preferences (migration 0017) --------------------
    // GET /me/notification-prefs -> {prefs:{likes,comments,follows,
    // messages}} (also spread at top level). PATCH (or PUT) takes a
    // partial flat body and/or {prefs:{...}}; only booleans count.
    // notify() checks these before creating a row: reactions ride
    // "likes", reposts have no pref yet and always send. Turning a
    // pref off does not delete rows already in the list.
    if (path === "/me/notification-prefs" &&
        (method === "GET" || method === "PATCH" || method === "PUT")) {
      if (method === "GET") {
        const prefs = await notificationPrefsFor(env, me);
        return json(request, env, { ok: true, prefs, ...prefs });
      }
      const body = await readJson(request);
      if (!body) return error(request, env, 400, "bad_json", "Invalid JSON body.");
      const source: Record<string, unknown> = {
        ...body,
        ...(typeof body.prefs === "object" && body.prefs !== null
          ? (body.prefs as Record<string, unknown>) : {}),
      };
      const keys = ["likes", "comments", "follows", "messages"] as const;
      const updates: Partial<NotificationPrefs> = {};
      for (const key of keys) {
        if (source[key] === undefined) continue;
        if (typeof source[key] !== "boolean") {
          return error(request, env, 400, "bad_notification_prefs",
            `${key} must be true or false.`);
        }
        updates[key] = source[key] as boolean;
      }
      if (Object.keys(updates).length === 0) {
        return error(request, env, 400, "nothing_to_update",
          "Send likes, comments, follows and/or messages as booleans.");
      }
      const merged = { ...(await notificationPrefsFor(env, me)), ...updates };
      await env.DB.prepare(
        `INSERT INTO notification_prefs
           (user_id, likes, comments, follows, messages, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           likes = excluded.likes, comments = excluded.comments,
           follows = excluded.follows, messages = excluded.messages,
           updated_at = excluded.updated_at`,
      ).bind(
        me, merged.likes ? 1 : 0, merged.comments ? 1 : 0,
        merged.follows ? 1 : 0, merged.messages ? 1 : 0, Date.now(),
      ).run();
      cacheSet(`prefs:${me}`, merged, 60_000);
      return json(request, env, { ok: true, prefs: merged, ...merged });
    }

    // --- Profile ------------------------------------------------------
    if (path === "/me" && method === "GET") {
      const row = await myRow();
      if (!row) return error(request, env, 404, "not_found", "User not found.");
      const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") ?? "30", 10) || 30, 1), 50);
      const payload = await profilePayload(env, row, origin, me, limit);
      // Badge count rides along so a client that already fetches
      // /me needs no second call (GET /notifications also returns
      // it, and GET /notifications/unread-count is the cheap poll).
      const inviteCount = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM users WHERE invited_by = ?",
      ).bind(me).first<{ n: number }>();
      return json(request, env, {
        ...payload,
        notifications_unread_count: await unreadNotificationCount(env, me),
        notification_prefs: await notificationPrefsFor(env, me),
        invite_count: inviteCount?.n ?? 0,
        invite_link: inviteLinkFor(row.username),
      });
    }

    if (path === "/me" && method === "PATCH") {
      const body = await readJson(request);
      if (!body) return error(request, env, 400, "bad_json", "Invalid JSON body.");
      const sets: string[] = [];
      const binds: unknown[] = [];
      if (body.username !== undefined) {
        const next = typeof body.username === "string" ? body.username.trim().toLowerCase().replace(/^@/, "") : "";
        const current = await myRow();
        if (!current) return error(request, env, 404, "not_found", "User not found.");
        if (next !== current.username) {
          if (current.is_guest === 1 || current.is_bot === 1) return error(request, env, 403, "username_locked", "Guest accounts cannot change username. Upgrade to a real account first.");
          if (!validUsername(next)) return error(request, env, 400, "bad_username", "Username must be 5-24 chars: a-z, 0-9, underscore.");
          if (next.length < 5) return error(request, env, 403, "username_premium", "Usernames under 5 characters are premium and will be available to buy later.");
          if (isReservedGuestUsername(next) || isReservedUsername(next)) return error(request, env, 400, "reserved_username", "That username is reserved.");
          const last = (current as any).username_changed_at as number | null;
          const COOLDOWN = 15 * 24 * 60 * 60 * 1000;
          if (last && Date.now() - last < COOLDOWN) {
            return json(request, env, { error: "username_cooldown", message: "You can change your username once every 15 days.", next_username_change_at: last + COOLDOWN }, 429);
          }
          const taken = await env.DB.prepare("SELECT id FROM users WHERE username = ? AND id != ?").bind(next, me).first();
          if (taken) return error(request, env, 409, "username_taken", "That username is taken.");
          sets.push("username = ?", "username_changed_at = ?");
          binds.push(next, Date.now());
        }
      }
      if (body.display_name !== undefined) {
        if (!validDisplayName(body.display_name)) {
          return error(request, env, 400, "bad_display_name", "Display name must be 1-50 characters.");
        }
        sets.push("display_name = ?");
        binds.push((body.display_name as string).trim());
      }
      if (body.bio !== undefined) {
        if (!validBio(body.bio)) {
          return error(request, env, 400, "bad_bio", "Bio must be at most 280 characters.");
        }
        sets.push("bio = ?");
        binds.push((body.bio as string).trim());
      }
      if (body.is_private !== undefined) {
        if (typeof body.is_private !== "boolean") {
          return error(request, env, 400, "bad_is_private", "is_private must be true or false.");
        }
        sets.push("is_private = ?");
        binds.push(body.is_private ? 1 : 0);
      }
      // Removing the profile photo: {avatar_key: null} (aliases
      // avatar_url/avatar). Setting one goes through
      // POST /me/avatar (upload), never a client-chosen key.
      const avatarField = "avatar_key" in body ? body.avatar_key
        : "avatar_url" in body ? body.avatar_url
        : "avatar" in body ? body.avatar : undefined;
      if (avatarField !== undefined && avatarField !== null) {
        return error(request, env, 400, "bad_avatar",
          "Send avatar_key: null to remove the photo, or POST /me/avatar to upload one.");
      }
      if (body.pronouns !== undefined) {
        if (typeof body.pronouns !== "string" || body.pronouns.trim().length > 40) {
          return error(request, env, 400, "bad_pronouns", "Pronouns must be at most 40 characters.");
        }
        sets.push("pronouns = ?"); binds.push(body.pronouns.trim());
      }
      if (body.gender !== undefined) {
        const allowedGenders = ["", "female", "male", "nonbinary", "prefer_not_to_say", "custom"];
        if (typeof body.gender !== "string" || !allowedGenders.includes(body.gender)) {
          return error(request, env, 400, "bad_gender", "Choose a valid gender option.");
        }
        sets.push("gender = ?"); binds.push(body.gender);
      }
      if (body.ai_generated_label !== undefined) {
        if (typeof body.ai_generated_label !== "boolean") {
          return error(request, env, 400, "bad_ai_generated_label", "ai_generated_label must be true or false.");
        }
        sets.push("ai_generated_label = ?"); binds.push(body.ai_generated_label ? 1 : 0);
      }
      if (body.is_professional !== undefined) {
        if (typeof body.is_professional !== "boolean") {
          return error(request, env, 400, "bad_is_professional", "is_professional must be true or false.");
        }
        sets.push("is_professional = ?"); binds.push(body.is_professional ? 1 : 0);
      }
      if (body.bio_links !== undefined) {
        if (!Array.isArray(body.bio_links) || body.bio_links.length > 5 || body.bio_links.some((x:any)=>typeof x!=="string" || !/^https:\/\//.test(x) || x.length>300)) return error(request, env, 400, "bad_bio_links", "bio_links must be up to 5 https URLs.");
        sets.push("bio_links = ?"); binds.push(JSON.stringify(body.bio_links));
      }
      let oldCoverKey: string | null = null;
      if (body.cover_key !== undefined) {
        if (body.cover_key !== null && (typeof body.cover_key!=="string" || !/^[A-Za-z0-9][A-Za-z0-9/_.-]*$/.test(body.cover_key))) return error(request, env, 400, "bad_cover", "cover_key must be an uploaded media key or null.");
        if (typeof body.cover_key === "string") {
          // Only my own uploaded image may become my cover.
          const coverMedia = await env.DB.prepare(
            "SELECT owner_id, content_type FROM media_objects WHERE key = ?",
          ).bind(body.cover_key).first<{ owner_id: string; content_type: string }>();
          if (!coverMedia || coverMedia.owner_id !== me ||
              !coverMedia.content_type.startsWith("image/")) {
            return error(request, env, 400, "bad_cover", "cover_key must be an image you uploaded.");
          }
        }
        const currentCover = await env.DB.prepare(
          "SELECT cover_key FROM users WHERE id = ?",
        ).bind(me).first<{ cover_key: string | null }>();
        oldCoverKey = currentCover?.cover_key ?? null;
        sets.push("cover_key = ?"); binds.push(body.cover_key);
      }
      if (sets.length === 0 && avatarField === undefined) return error(request, env, 400, "nothing_to_update", "Send display_name, bio, is_private and/or avatar_key: null.");
      if (sets.length > 0) {
        await env.DB.prepare(`UPDATE users SET ${sets.join(", ")} WHERE id = ?`).bind(...binds, me).run();
      }
      if (avatarField === null) await removeProfileAvatar(env, me);
      if (oldCoverKey && oldCoverKey !== body.cover_key) {
        await deleteUnreferencedMedia(env, [oldCoverKey]);
      }
      const row = await myRow();
      return json(request, env, { user: publicUser(row!, origin, me) });
    }


    // --- Invites (migration 0018) -----------------------------------
    // GET /me/invites -> {invite_count, count, invite_link, ref,
    // invited:[publicUser + joined_at]}. Attribution only: no
    // rewards, and the list is my invitees' public profiles (the
    // same fields a profile page shows anyone).
    if (path === "/me/invites" && method === "GET") {
      const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") ?? "100", 10) || 100, 1), 100);
      const { results } = await env.DB.prepare(
        `SELECT id, username, display_name, bio, avatar_key, is_bot,
                is_private, public_key, created_at
         FROM users WHERE invited_by = ?
         ORDER BY created_at DESC, id DESC LIMIT ?`,
      ).bind(me, limit).all<UserRow>();
      const count = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM users WHERE invited_by = ?",
      ).bind(me).first<{ n: number }>();
      return json(request, env, {
        invite_count: count?.n ?? 0,
        count: count?.n ?? 0,
        ref: auth.username,
        invite_link: inviteLinkFor(auth.username),
        invited: results.map((u) => publicUser(u, origin)),
      });
    }

    // --- Data export --------------------------------------------------
    // GET /me/export -> one JSON document with everything the
    // server holds about me: profile, posts, comments, likes /
    // reposts / reactions (post ids), followers / following,
    // blocked / Close Friends, saved GIFs, note, notification
    // prefs, highlights, uploaded-media metadata (keys + URLs, not
    // bytes), conversation metadata and my own messages.
    // E2E honesty: encrypted DM text (enc=1) is exported as the
    // ciphertext + IV the server stores, flagged encrypted:true —
    // the server cannot decrypt it, so no plaintext exists to
    // export. Plaintext messages (group/channel, media captions,
    // legacy) export as stored. Other people's messages are not
    // included; conversation participants are usernames only.
    // Rate-limited 5/min per user: an export is a full-table scan
    // of my rows, not a poll endpoint. Lists are capped and the
    // caps/truncation are stated in the document itself.
    if (path === "/me/export" && method === "GET") {
      const limit = await checkRateLimit(env.DB, `export:${me}`, 5, 3_600_000);
      if (!limit.allowed) return rateLimited(request, env, limit);
      const row = await myRow();
      if (!row) return error(request, env, 404, "not_found", "User not found.");
      // Expired disappearing messages / stories must not reappear
      // in an export just because no read purged them yet.
      await purgeExpired(env);
      await purgeExpiredStories(env);
      const CAPS = {
        posts: 1000, comments: 1000, messages: 2000,
        conversations: 200, follows: 1000, media: 1000,
      };
      const [
        invitedByRow, inviteCountRow, postsRes, commentsRes,
        likesRes, repostsRes, savesRes, reactionsRes, followersRes,
        followingRes, blockedRes, closeFriendsRes, gifsRes,
        noteRow, highlightsRes, highlightItemsRes, mediaRes,
        conversationsRes, participantsRes, messagesRes, auditRes,
      ] = await Promise.all([
        env.DB.prepare(
          `SELECT u.username AS username FROM users me
           JOIN users u ON u.id = me.invited_by WHERE me.id = ?`,
        ).bind(me).first<{ username: string }>(),
        env.DB.prepare(
          "SELECT COUNT(*) AS n FROM users WHERE invited_by = ?",
        ).bind(me).first<{ n: number }>(),
        env.DB.prepare(
          `SELECT id, kind, caption, media_key, media_type, views,
                  publish_at, external_share_count, created_at
           FROM posts WHERE author_id = ?
           ORDER BY created_at DESC, id DESC LIMIT ?`,
        ).bind(me, CAPS.posts + 1).all<Record<string, unknown>>(),
        env.DB.prepare(
          `SELECT id, post_id, body, created_at FROM post_comments
           WHERE author_id = ? ORDER BY created_at DESC, id DESC LIMIT ?`,
        ).bind(me, CAPS.comments + 1).all<Record<string, unknown>>(),
        env.DB.prepare(
          "SELECT post_id, created_at FROM post_likes WHERE user_id = ? ORDER BY created_at DESC LIMIT ?",
        ).bind(me, CAPS.posts + 1).all<Record<string, unknown>>(),
        env.DB.prepare(
          "SELECT post_id, created_at FROM reposts WHERE user_id = ? ORDER BY created_at DESC LIMIT ?",
        ).bind(me, CAPS.posts + 1).all<Record<string, unknown>>(),
        env.DB.prepare(
          "SELECT post_id, created_at FROM post_saves WHERE user_id = ? ORDER BY created_at DESC LIMIT ?",
        ).bind(me, CAPS.posts + 1).all<Record<string, unknown>>(),
        env.DB.prepare(
          "SELECT post_id, reaction, created_at, updated_at FROM post_reactions WHERE user_id = ? ORDER BY created_at DESC LIMIT ?",
        ).bind(me, CAPS.posts + 1).all<Record<string, unknown>>(),
        env.DB.prepare(
          `SELECT u.username AS username, f.created_at AS created_at
           FROM follows f JOIN users u ON u.id = f.follower_id
           WHERE f.followee_id = ? ORDER BY f.created_at DESC LIMIT ?`,
        ).bind(me, CAPS.follows + 1).all<Record<string, unknown>>(),
        env.DB.prepare(
          `SELECT u.username AS username, f.created_at AS created_at
           FROM follows f JOIN users u ON u.id = f.followee_id
           WHERE f.follower_id = ? ORDER BY f.created_at DESC LIMIT ?`,
        ).bind(me, CAPS.follows + 1).all<Record<string, unknown>>(),
        env.DB.prepare(
          `SELECT u.username AS username, b.created_at AS created_at
           FROM blocks b JOIN users u ON u.id = b.blocked_id
           WHERE b.blocker_id = ? ORDER BY b.created_at DESC LIMIT 500`,
        ).bind(me).all<Record<string, unknown>>(),
        env.DB.prepare(
          `SELECT u.username AS username, cf.created_at AS created_at
           FROM close_friends cf JOIN users u ON u.id = cf.friend_id
           WHERE cf.user_id = ? ORDER BY cf.created_at ASC LIMIT 500`,
        ).bind(me).all<Record<string, unknown>>(),
        env.DB.prepare(
          "SELECT gif_url, created_at FROM saved_gifs WHERE user_id = ? ORDER BY created_at DESC LIMIT 500",
        ).bind(me).all<Record<string, unknown>>(),
        env.DB.prepare(
          "SELECT body, created_at, expires_at FROM notes WHERE user_id = ?",
        ).bind(me).first<Record<string, unknown>>(),
        env.DB.prepare(
          "SELECT id, title, cover_post_id, created_at FROM highlights WHERE user_id = ? ORDER BY created_at ASC LIMIT 500",
        ).bind(me).all<Record<string, unknown>>(),
        env.DB.prepare(
          `SELECT hi.highlight_id AS highlight_id, hi.post_id AS post_id,
                  hi.created_at AS created_at
           FROM highlight_items hi JOIN highlights h ON h.id = hi.highlight_id
           WHERE h.user_id = ? ORDER BY hi.created_at ASC LIMIT 1000`,
        ).bind(me).all<Record<string, unknown>>(),
        env.DB.prepare(
          `SELECT key, content_type, size, name, storage, created_at
           FROM media_objects WHERE owner_id = ?
           ORDER BY created_at DESC LIMIT ?`,
        ).bind(me, CAPS.media + 1).all<Record<string, unknown>>(),
        env.DB.prepare(
          `SELECT c.id AS id, c.kind AS kind, c.title AS title,
                  c.avatar_key AS avatar_key, c.created_at AS created_at,
                  p.role AS my_role, p.last_read_at AS last_read_at
           FROM participants p JOIN conversations c ON c.id = p.conversation_id
           WHERE p.user_id = ? ORDER BY c.created_at DESC LIMIT ?`,
        ).bind(me, CAPS.conversations + 1).all<Record<string, unknown>>(),
        env.DB.prepare(
          `SELECT p.conversation_id AS conversation_id,
                  u.username AS username, p.role AS role
           FROM participants p
           JOIN users u ON u.id = p.user_id
           WHERE p.conversation_id IN (
             SELECT conversation_id FROM participants WHERE user_id = ?)
           ORDER BY p.conversation_id, u.username LIMIT 2000`,
        ).bind(me).all<Record<string, unknown>>(),
        env.DB.prepare(
          `SELECT id, conversation_id, kind, body, enc, iv, media_key,
                  media_url, media_name, media_mime, media_size,
                  sticker_id, post_id, duration_ms, reply_to_id,
                  edited_at, deleted_at, expires_at, created_at
           FROM messages WHERE sender_id = ?
             AND (expires_at IS NULL OR expires_at > ?)
           ORDER BY created_at DESC, id DESC LIMIT ?`,
        ).bind(me, Date.now(), CAPS.messages + 1).all<Record<string, unknown>>(),
        env.DB.prepare(
          `SELECT action, detail, ip, user_agent, created_at
           FROM audit_log WHERE user_id = ?
           ORDER BY created_at DESC, id DESC LIMIT 200`,
        ).bind(me).all<Record<string, unknown>>()
          .catch(() => ({ results: [] as Array<Record<string, unknown>> })),
      ]);
      const capped = <T,>(rows: T[], cap: number) => ({
        items: rows.slice(0, cap),
        truncated: rows.length > cap,
      });
      const posts = capped(postsRes.results, CAPS.posts);
      const comments = capped(commentsRes.results, CAPS.comments);
      const media = capped(mediaRes.results, CAPS.media);
      const conversations = capped(conversationsRes.results, CAPS.conversations);
      const messages = capped(messagesRes.results, CAPS.messages);
      const participantsByConversation = new Map<string, unknown[]>();
      for (const p of participantsRes.results) {
        const list = participantsByConversation.get(p.conversation_id as string) ?? [];
        list.push({ username: p.username, role: p.role });
        participantsByConversation.set(p.conversation_id as string, list);
      }
      const highlightItems = new Map<string, unknown[]>();
      for (const item of highlightItemsRes.results) {
        const list = highlightItems.get(item.highlight_id as string) ?? [];
        list.push({ post_id: item.post_id, created_at: item.created_at });
        highlightItems.set(item.highlight_id as string, list);
      }
      const totpRow = await env.DB.prepare(
        "SELECT totp_enabled_at FROM users WHERE id = ?",
      ).bind(me).first<{ totp_enabled_at: number | null }>()
        .catch(() => null);
      await auditLog(env, request, me, "data_export");
      return json(request, env, {
        export_version: 1,
        exported_at: Date.now(),
        notes: [
          "Encrypted messages (encrypted:true) are end-to-end encrypted: body is ciphertext and iv its IV, exactly as stored. The server cannot decrypt them, so no plaintext exists to export.",
          "Media entries are metadata + URLs, not file bytes. Download the files from their URLs before deleting the account.",
          "Other people's messages are not included; conversations list participant usernames and my own messages only.",
          "Password hashes, recovery-code hashes, TOTP secrets and refresh-token hashes are never exported.",
        ],
        caps: CAPS,
        profile: {
          ...publicUser(row, origin, me),
          invited_by: invitedByRow?.username ?? null,
          invite_count: inviteCountRow?.n ?? 0,
          invite_link: inviteLinkFor(row.username),
          two_factor_enabled: !!totpRow?.totp_enabled_at,
          two_factor_enabled_at: totpRow?.totp_enabled_at ?? null,
        },
        posts: posts.items.map((p) => ({
          ...p, media_url: mediaUrl(origin, (p.media_key as string | null) ?? null),
        })),
        posts_truncated: posts.truncated,
        comments: comments.items,
        comments_truncated: comments.truncated,
        likes: capped(likesRes.results, CAPS.posts).items,
        reposts: capped(repostsRes.results, CAPS.posts).items,
        saved_posts: capped(savesRes.results, CAPS.posts).items,
        post_reactions: capped(reactionsRes.results, CAPS.posts).items,
        followers: capped(followersRes.results, CAPS.follows).items,
        following: capped(followingRes.results, CAPS.follows).items,
        blocked: blockedRes.results,
        close_friends: closeFriendsRes.results,
        saved_gifs: gifsRes.results,
        note: noteRow ?? null,
        notification_prefs: await notificationPrefsFor(env, me),
        highlights: highlightsRes.results.map((h) => ({
          ...h, items: highlightItems.get(h.id as string) ?? [],
        })),
        media: media.items.map((m) => ({
          ...m, url: mediaUrl(origin, m.key as string),
        })),
        media_truncated: media.truncated,
        conversations: conversations.items.map((c) => ({
          ...c,
          avatar_url: mediaUrl(origin, (c.avatar_key as string | null) ?? null),
          participants: participantsByConversation.get(c.id as string) ?? [],
        })),
        conversations_truncated: conversations.truncated,
        messages: messages.items.map((m) => ({
          ...m,
          encrypted: m.enc === 1,
          ...(m.enc === 1
            ? { ciphertext: m.body, body: null }
            : { ciphertext: null }),
        })),
        messages_truncated: messages.truncated,
        audit_log: auditRes.results,
      }, 200, {
        "Content-Disposition":
          `attachment; filename="dixlen-export-${row.username}.json"`,
      });
    }

    // --- Account deletion ---------------------------------------------
    // DELETE /me {password} — permanent, password-confirmed,
    // rate-limited 5/min per user (a stolen token alone cannot
    // delete the account, and guessing is throttled).
    //
    // What happens to the data (one D1 batch, FK-safe order):
    // - My posts/reels/stories, comments, likes, reposts and post
    //   reactions are deleted, with other people's comments/likes/
    //   reactions/reposts on my posts. Shares of my posts in chats
    //   keep their message row with the post summary nulled (same
    //   as deleting a post by hand).
    // - My messages are deleted outright, in DMs, groups and
    //   channels alike — the other side keeps their own messages
    //   and sees mine gone, with reply/forward/pin references to
    //   them nulled and story/note-reply context snapshots naming
    //   me scrubbed. (Anonymizing the sender instead would keep
    //   the content, which is the opposite of deleting an account.)
    // - Follows, blocks, Close Friends, saved GIFs, note,
    //   notification prefs, notifications (mine and ones I caused),
    //   reports (by and about me), highlights, WS tickets and my
    //   participant rows are deleted. Groups/channels I owned keep
    //   existing for their members with owner_id nulled; a
    //   conversation left with no participants is deleted.
    // - Uploaded media I own is purged (D1 chunks, and R2 objects
    //   when R2 is on) with every derived reference to it: someone
    //   else's post/message/avatar or a surviving conversation
    //   avatar that pointed at my media loses the reference (the
    //   row stays, the image is gone). Media owned by others that
    //   only my deleted content referenced is deleted too once
    //   nothing references it. Refresh tokens and TOTP secrets go
    //   with the account (rows deleted / user row deleted).
    // - Accounts I invited keep existing; their invited_by is
    //   nulled. My username is freed for re-registration.
    // Sessions: JWTs are stateless, but every authenticated route
    // re-checks that the account still exists (see authUser above),
    // so deleting the user row invalidates all outstanding tokens
    // immediately — no token-version column needed.
    if (path === "/me" && method === "DELETE") {
      const limit = await checkRateLimit(env.DB, `account_delete:${me}`, 5);
      if (!limit.allowed) return rateLimited(request, env, limit);
      const body = await readJson(request);
      if (!body) return error(request, env, 400, "bad_json", "Invalid JSON body.");
      const row = await env.DB.prepare(
        `SELECT username, password_hash, password_salt, password_iterations
         FROM users WHERE id = ?`,
      ).bind(me).first<{
        username: string; password_hash: string | null;
        password_salt: string | null; password_iterations: number | null;
      }>();
      if (!row) return error(request, env, 404, "not_found", "User not found.");
      const passwordOk = validPassword(body.password);
      let verified = false;
      if (row.password_hash && row.password_salt &&
          row.password_iterations && passwordOk) {
        verified = await verifyPassword(
          body.password as string, row.password_hash,
          row.password_salt, row.password_iterations,
        );
      } else {
        // Same PBKDF2 cost as a real check (no timing oracle).
        await hashPassword(
          passwordOk ? (body.password as string) : "dummy-password-for-timing",
          "AAAAAAAAAAAAAAAAAAAAAA",
        );
      }
      if (!verified) {
        await auditLog(env, request, me, "account_deletion_failed",
          "Wrong password; account not deleted");
        return error(request, env, 401, "bad_password",
          "Wrong password. Your account was not deleted.");
      }
      // Captured before the batch: conversations I am in (to reap
      // the ones left empty) and media keys I own (to delete the
      // R2 objects the batch removes from D1).
      const myConversations = await env.DB.prepare(
        "SELECT conversation_id FROM participants WHERE user_id = ? LIMIT 500",
      ).bind(me).all<{ conversation_id: string }>();
      // Bounded: D1 bytes are deleted by owner-subquery in the
      // batch regardless; this list only drives R2/cache cleanup.
      const myMedia = await env.DB.prepare(
        "SELECT key, storage FROM media_objects WHERE owner_id = ? LIMIT 200",
      ).bind(me).all<{ key: string; storage: string }>();
      // Keys my content references but someone else owns (a forward,
      // a poster): after the batch, any of these that nothing
      // references any more are deleted as derived copies.
      const referencedMedia = await env.DB.prepare(
        `SELECT media_key AS key FROM posts
           WHERE author_id = ? AND media_key IS NOT NULL
         UNION SELECT poster_key FROM posts
           WHERE author_id = ? AND poster_key IS NOT NULL
         UNION SELECT media_360_key FROM posts
           WHERE author_id = ? AND media_360_key IS NOT NULL
         UNION SELECT media_720_key FROM posts
           WHERE author_id = ? AND media_720_key IS NOT NULL
         UNION SELECT media_key FROM messages
           WHERE sender_id = ? AND media_key IS NOT NULL
         UNION SELECT avatar_key FROM users
           WHERE id = ? AND avatar_key IS NOT NULL
         LIMIT 200`,
      ).bind(me, me, me, me, me, me).all<{ key: string }>()
        .catch(() => ({ results: [] as Array<{ key: string }> }));
      const myPosts = "SELECT id FROM posts WHERE author_id = ?";
      const myMessages = "SELECT id FROM messages WHERE sender_id = ?";
      await env.DB.batch([
        // Invitees keep their accounts, lose the attribution.
        env.DB.prepare("UPDATE users SET invited_by = NULL WHERE invited_by = ?").bind(me),
        // Notifications, prefs, note, GIFs, social lists, reports.
        env.DB.prepare("DELETE FROM notifications WHERE user_id = ? OR actor_id = ?").bind(me, me),
        env.DB.prepare("DELETE FROM notification_prefs WHERE user_id = ?").bind(me),
        env.DB.prepare("DELETE FROM notes WHERE user_id = ?").bind(me),
        env.DB.prepare("DELETE FROM saved_gifs WHERE user_id = ?").bind(me),
        env.DB.prepare("DELETE FROM close_friends WHERE user_id = ? OR friend_id = ?").bind(me, me),
        env.DB.prepare("DELETE FROM favorite_users WHERE user_id = ? OR favorite_id = ?").bind(me, me),
        env.DB.prepare("DELETE FROM key_backups WHERE user_id = ?").bind(me),
        // Audit log goes with the account (it holds IPs/user-agents;
        // keeping it would contradict the deletion promise).
        env.DB.prepare("DELETE FROM audit_log WHERE user_id = ?").bind(me),
        env.DB.prepare(`DELETE FROM message_hides WHERE user_id = ?
             OR message_id IN (${myMessages})`).bind(me, me),
        env.DB.prepare("DELETE FROM blocks WHERE blocker_id = ? OR blocked_id = ?").bind(me, me),
        env.DB.prepare("DELETE FROM reports WHERE reporter_id = ? OR reported_id = ?").bind(me, me),
        env.DB.prepare("DELETE FROM follows WHERE follower_id = ? OR followee_id = ?").bind(me, me),
        env.DB.prepare("DELETE FROM ws_tickets WHERE user_id = ?").bind(me),
        env.DB.prepare("DELETE FROM refresh_tokens WHERE user_id = ?").bind(me),
        // Highlights (mine, plus my posts saved in anyone's).
        env.DB.prepare(
          `DELETE FROM highlight_items WHERE post_id IN (${myPosts})
             OR highlight_id IN (SELECT id FROM highlights WHERE user_id = ?)`,
        ).bind(me, me),
        env.DB.prepare(
          `UPDATE highlights SET cover_post_id = NULL
           WHERE cover_post_id IN (${myPosts})`,
        ).bind(me),
        env.DB.prepare("DELETE FROM highlights WHERE user_id = ?").bind(me),
        env.DB.prepare("DELETE FROM poll_votes WHERE user_id = ?").bind(me),
        env.DB.prepare(
          `DELETE FROM poll_options WHERE poll_id IN (
             SELECT id FROM polls WHERE post_id IN (${myPosts}))`,
        ).bind(me),
        env.DB.prepare(
          `DELETE FROM polls WHERE post_id IN (${myPosts})`).bind(me),
        env.DB.prepare(
          `DELETE FROM save_collection_items
           WHERE post_id IN (${myPosts})
              OR collection_id IN (
                SELECT id FROM save_collections WHERE user_id = ?)`,
        ).bind(me, me),
        env.DB.prepare("DELETE FROM save_collections WHERE user_id = ?").bind(me),
        // Posts and everything hanging off them (mine or others').
        env.DB.prepare(`DELETE FROM reposts WHERE user_id = ? OR post_id IN (${myPosts})`).bind(me, me),
        env.DB.prepare(`DELETE FROM post_likes WHERE user_id = ? OR post_id IN (${myPosts})`).bind(me, me),
        env.DB.prepare(`DELETE FROM post_reactions WHERE user_id = ? OR post_id IN (${myPosts})`).bind(me, me),
        env.DB.prepare(`DELETE FROM post_saves WHERE user_id = ? OR post_id IN (${myPosts})`).bind(me, me),
        env.DB.prepare(`DELETE FROM post_comments WHERE author_id = ? OR post_id IN (${myPosts})`).bind(me, me),
        // Shares AND story replies lose the post reference: the
        // snapshot context naming me is scrubbed below, and the
        // snapshot media reference is scrubbed with my media.
        env.DB.prepare(
          `UPDATE messages SET post_id = NULL
           WHERE post_id IN (${myPosts})`,
        ).bind(me),
        // Saved audios (mine, and anyone's saves of my audios) and
        // my reel-audio entities go; other people's reels that used
        // my sound lose the attribution rather than keep pointing
        // at deleted media.
        env.DB.prepare(
          `DELETE FROM saved_audios WHERE user_id = ?
             OR audio_id IN (SELECT id FROM reel_audios WHERE owner_id = ?)`,
        ).bind(me, me),
        env.DB.prepare(
          `UPDATE posts SET audio_id = NULL, audio_mode = 'original'
           WHERE audio_id IN (SELECT id FROM reel_audios WHERE owner_id = ?)`,
        ).bind(me),
        env.DB.prepare("DELETE FROM reel_audios WHERE owner_id = ?").bind(me),
        env.DB.prepare("DELETE FROM posts WHERE author_id = ?").bind(me),
        // Messages: reactions/refs first, then the rows. Context
        // snapshots on other people's story/note replies that name
        // me are scrubbed so my username/text do not linger there.
        env.DB.prepare(
          `DELETE FROM message_reactions WHERE user_id = ?
             OR message_id IN (${myMessages})`,
        ).bind(me, me),
        env.DB.prepare(
          `UPDATE conversations SET pinned_message_id = NULL
           WHERE pinned_message_id IN (${myMessages})`,
        ).bind(me),
        env.DB.prepare(
          `UPDATE messages SET reply_to_id = NULL
           WHERE reply_to_id IN (${myMessages})`,
        ).bind(me),
        env.DB.prepare(
          `UPDATE messages SET forwarded_from_id = NULL
           WHERE forwarded_from_id IN (${myMessages})`,
        ).bind(me),
        env.DB.prepare(
          `UPDATE messages SET context_username = NULL, context_text = NULL
           WHERE context_username = ? AND sender_id != ?`,
        ).bind(row.username, me),
        env.DB.prepare("DELETE FROM messages WHERE sender_id = ?").bind(me),
        // Conversations: my nicknames/prefs/participation go, owned
        // groups/channels survive ownerless for their members.
        env.DB.prepare(
          "DELETE FROM conversation_nicknames WHERE setter_id = ? OR target_id = ?",
        ).bind(me, me),
        env.DB.prepare("DELETE FROM conversation_prefs WHERE user_id = ?").bind(me),
        env.DB.prepare("UPDATE conversations SET owner_id = NULL WHERE owner_id = ?").bind(me),
        env.DB.prepare("DELETE FROM participants WHERE user_id = ?").bind(me),
        // Media purge: scrub every surviving reference to media I
        // own (other people's posts/posters/messages incl.
        // story-reply snapshots, avatars, conversation avatars),
        // then delete the bytes below. Nothing of mine stays
        // fetchable at its /media/<key> URL.
        env.DB.prepare(
          `UPDATE posts SET media_key = NULL, media_type = NULL
           WHERE author_id != ? AND media_key IN (
             SELECT key FROM media_objects WHERE owner_id = ?)`,
        ).bind(me, me),
        env.DB.prepare(
          `UPDATE posts SET poster_key = NULL
           WHERE author_id != ? AND poster_key IN (
             SELECT key FROM media_objects WHERE owner_id = ?)`,
        ).bind(me, me),
        env.DB.prepare(
          `UPDATE posts SET media_360_key = NULL
           WHERE author_id != ? AND media_360_key IN (
             SELECT key FROM media_objects WHERE owner_id = ?)`,
        ).bind(me, me),
        env.DB.prepare(
          `UPDATE posts SET media_720_key = NULL
           WHERE author_id != ? AND media_720_key IN (
             SELECT key FROM media_objects WHERE owner_id = ?)`,
        ).bind(me, me),
        env.DB.prepare(
          `UPDATE messages SET media_key = NULL, media_mime = NULL,
             media_name = NULL, media_size = NULL
           WHERE media_key IN (
             SELECT key FROM media_objects WHERE owner_id = ?)`,
        ).bind(me),
        env.DB.prepare(
          `UPDATE users SET avatar_key = NULL
           WHERE id != ? AND avatar_key IN (
             SELECT key FROM media_objects WHERE owner_id = ?)`,
        ).bind(me, me),
        env.DB.prepare(
          `UPDATE conversations SET avatar_key = NULL
           WHERE avatar_key IN (
             SELECT key FROM media_objects WHERE owner_id = ?)`,
        ).bind(me),
        env.DB.prepare(
          `DELETE FROM media_chunks WHERE key IN (
             SELECT key FROM media_objects WHERE owner_id = ?)`,
        ).bind(me),
        env.DB.prepare("DELETE FROM media_objects WHERE owner_id = ?").bind(me),
        // The account itself. From here every outstanding JWT for
        // this user fails the account-exists check.
        env.DB.prepare("DELETE FROM users WHERE id = ?").bind(me),
      ]);
      // Reap conversations left with no participants (my solo
      // groups/channels, DMs whose other side already left).
      // Best-effort after the account is gone: an orphaned empty
      // conversation is invisible to everyone either way.
      const conversationIds = myConversations.results.map((c) => c.conversation_id);
      if (conversationIds.length > 0) {
        const placeholders = conversationIds.map(() => "?").join(",");
        const empty = await env.DB.prepare(
          `SELECT c.id AS id FROM conversations c
           WHERE c.id IN (${placeholders})
             AND NOT EXISTS (
               SELECT 1 FROM participants p WHERE p.conversation_id = c.id)`,
        ).bind(...conversationIds).all<{ id: string }>().catch(() => null);
        const emptyIds = empty?.results.map((c) => c.id) ?? [];
        if (emptyIds.length > 0) {
          const emptyPlaceholders = emptyIds.map(() => "?").join(",");
          await env.DB.batch([
            env.DB.prepare(
              `DELETE FROM message_reactions WHERE message_id IN (
                 SELECT id FROM messages WHERE conversation_id IN (${emptyPlaceholders}))`,
            ).bind(...emptyIds),
            env.DB.prepare(
              `UPDATE messages SET reply_to_id = NULL WHERE reply_to_id IN (
                 SELECT id FROM messages WHERE conversation_id IN (${emptyPlaceholders}))`,
            ).bind(...emptyIds),
            env.DB.prepare(
              `DELETE FROM messages WHERE conversation_id IN (${emptyPlaceholders})`,
            ).bind(...emptyIds),
            env.DB.prepare(
              `DELETE FROM notifications WHERE conversation_id IN (${emptyPlaceholders})`,
            ).bind(...emptyIds),
            env.DB.prepare(
              `DELETE FROM conversation_nicknames WHERE conversation_id IN (${emptyPlaceholders})`,
            ).bind(...emptyIds),
            env.DB.prepare(
              `DELETE FROM conversation_prefs WHERE conversation_id IN (${emptyPlaceholders})`,
            ).bind(...emptyIds),
            env.DB.prepare(
              `DELETE FROM ws_tickets WHERE conversation_id IN (${emptyPlaceholders})`,
            ).bind(...emptyIds),
            env.DB.prepare(
              `DELETE FROM conversations WHERE id IN (${emptyPlaceholders})`,
            ).bind(...emptyIds),
          ]).catch((err) => {
            console.error("account_delete_reap_failed",
              err instanceof Error ? err.message : String(err));
          });
        }
      }
      // R2 bytes for every media object I owned (the batch deleted
      // all of their D1 rows and scrubbed every reference). R2 is
      // off today; this keeps deletion complete when it is enabled.
      if (env.MEDIA) {
        for (const media of myMedia.results) {
          if (media.storage !== "r2") continue;
          await env.MEDIA.delete(media.key).catch(() => {});
        }
      }
      // Derived copies owned by others that only my deleted
      // content referenced: delete once unreferenced (a key the
      // owner still uses elsewhere is kept by the reference check).
      await deleteUnreferencedMedia(
        env, referencedMedia.results.map((r) => r.key), 200);
      for (const media of myMedia.results.slice(0, 50)) {
        await purgeMediaCache(media.key);
      }
      // Kill this isolate's cached auth/prefs/saved entries so the
      // deleted account's token dies immediately here (other
      // isolates expire within their 60s TTL).
      isolateCache.delete(`auth:${me}`);
      isolateCache.delete(`prefs:${me}`);
      isolateCache.delete(`saved:${me}`);
      return json(request, env, { ok: true, deleted: true, username: row.username });
    }

    // --- Settings lists (migration 0016) -----------------------------
    // Blocked accounts I manage, my Close Friends list, and my muted
    // chats. Unblock/unmute reuse the existing toggle/mute routes'
    // semantics but as explicit idempotent actions here, so a stale
    // Settings list can never re-block or re-mute by accident.
    if (path === "/me/blocked" && method === "GET") {
      const { results } = await env.DB.prepare(
        `SELECT u.id, u.username, u.display_name, u.bio, u.avatar_key,
                u.is_bot, u.is_private, u.public_key, u.created_at,
                b.created_at AS blocked_at
         FROM blocks b JOIN users u ON u.id = b.blocked_id
         WHERE b.blocker_id = ?
         ORDER BY b.created_at DESC, u.username ASC LIMIT 500`,
      ).bind(me).all<UserRow & { blocked_at: number }>();
      return json(request, env, {
        blocked: results.map((u) => ({ ...publicUser(u, origin), blocked_at: u.blocked_at })),
      });
    }

    const unblockMatch = path.match(/^\/me\/blocked\/([^/]+)$/);
    if (unblockMatch && method === "DELETE") {
      const username = decodeURIComponent(unblockMatch[1]).toLowerCase();
      const target = await env.DB.prepare(
        "SELECT id FROM users WHERE username = ?",
      ).bind(username).first<{ id: string }>();
      if (!target) return error(request, env, 404, "not_found", "No such user.");
      const res = await env.DB.prepare(
        "DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?",
      ).bind(me, target.id).run();
      return json(request, env, {
        ok: true, blocked: false, username, removed: (res.meta.changes ?? 0) > 0,
      });
    }

    if (path === "/me/close-friends" && method === "GET") {
      const { results } = await env.DB.prepare(
        `SELECT u.id, u.username, u.display_name, u.bio, u.avatar_key,
                u.is_bot, u.is_private, u.public_key, u.created_at,
                cf.created_at AS added_at
         FROM close_friends cf JOIN users u ON u.id = cf.friend_id
         WHERE cf.user_id = ?
         ORDER BY cf.created_at ASC, u.username ASC LIMIT 500`,
      ).bind(me).all<UserRow & { added_at: number }>();
      return json(request, env, {
        close_friends: results.map((u) => ({ ...publicUser(u, origin), added_at: u.added_at })),
      });
    }

    if (path === "/me/close-friends" && (method === "POST" || method === "DELETE")) {
      const body = await readJson(request);
      const username = typeof body?.username === "string"
        ? body.username.trim().toLowerCase().replace(/^@/, "") : "";
      if (!username) return error(request, env, 400, "bad_username", "Send {username}.");
      const target = await env.DB.prepare(
        "SELECT id, username, display_name, bio, avatar_key, is_bot, is_private, public_key, created_at FROM users WHERE username = ?",
      ).bind(username).first<UserRow>();
      if (!target) return error(request, env, 404, "not_found", "No such user.");
      if (target.id === me) {
        return error(request, env, 400, "self_action", "You cannot add yourself to Close Friends.");
      }
      if (method === "DELETE") {
        const res = await env.DB.prepare(
          "DELETE FROM close_friends WHERE user_id = ? AND friend_id = ?",
        ).bind(me, target.id).run();
        return json(request, env, {
          ok: true, username: target.username, close_friend: false,
          removed: (res.meta.changes ?? 0) > 0,
        });
      }
      const count = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM close_friends WHERE user_id = ?",
      ).bind(me).first<{ n: number }>();
      const existing = await env.DB.prepare(
        "SELECT 1 AS ok FROM close_friends WHERE user_id = ? AND friend_id = ?",
      ).bind(me, target.id).first();
      if (!existing && (count?.n ?? 0) >= 500) {
        return error(request, env, 400, "close_friends_full", "Close Friends is capped at 500 people.");
      }
      await env.DB.prepare(
        "INSERT OR IGNORE INTO close_friends (user_id, friend_id, created_at) VALUES (?, ?, ?)",
      ).bind(me, target.id, Date.now()).run();
      return json(request, env, {
        ok: true, username: target.username, close_friend: true,
        user: publicUser(target, origin),
      }, existing ? 200 : 201);
    }


    // Favorite authors (migration 0022): backs the feed Favorites
    // tab server-side (was localStorage-only). Same shape as
    // close-friends; feed reads them via GET /posts?scope=favorites.
    if (path === "/me/favorites" && method === "GET") {
      const { results } = await env.DB.prepare(
        `SELECT u.id, u.username, u.display_name, u.bio, u.avatar_key,
                u.is_bot, u.is_private, u.public_key, u.created_at,
                f.created_at AS added_at
         FROM favorite_users f JOIN users u ON u.id = f.favorite_id
         WHERE f.user_id = ?
         ORDER BY f.created_at ASC, u.username ASC LIMIT 500`,
      ).bind(me).all<UserRow & { added_at: number }>();
      return json(request, env, {
        favorites: results.map((u) => ({ ...publicUser(u, origin), added_at: u.added_at })),
      });
    }
    if (path === "/me/favorites" && (method === "POST" || method === "DELETE")) {
      const favLimit = await checkRateLimit(env.DB, `favorites:${me}`, 60);
      if (!favLimit.allowed) return rateLimited(request, env, favLimit);
      const body = await readJson(request);
      const username = typeof body?.username === "string"
        ? body.username.trim().toLowerCase().replace(/^@/, "") : "";
      if (!username) return error(request, env, 400, "bad_username", "Send {username}.");
      const target = await env.DB.prepare(
        "SELECT id, username, display_name, bio, avatar_key, is_bot, is_private, public_key, created_at FROM users WHERE username = ?",
      ).bind(username).first<UserRow>();
      if (!target) return error(request, env, 404, "not_found", "No such user.");
      if (target.id === me) {
        return error(request, env, 400, "self_action", "You cannot favorite yourself.");
      }
      if (method === "DELETE") {
        const res = await env.DB.prepare(
          "DELETE FROM favorite_users WHERE user_id = ? AND favorite_id = ?",
        ).bind(me, target.id).run();
        return json(request, env, {
          ok: true, username: target.username, favorite: false,
          removed: (res.meta.changes ?? 0) > 0,
        });
      }
      const existing = await env.DB.prepare(
        "SELECT 1 AS ok FROM favorite_users WHERE user_id = ? AND favorite_id = ?",
      ).bind(me, target.id).first();
      if (!existing) {
        const count = await env.DB.prepare(
          "SELECT COUNT(*) AS n FROM favorite_users WHERE user_id = ?",
        ).bind(me).first<{ n: number }>();
        if ((count?.n ?? 0) >= 500) {
          return error(request, env, 400, "favorites_full", "Favorites is capped at 500 people.");
        }
      }
      await env.DB.prepare(
        "INSERT OR IGNORE INTO favorite_users (user_id, favorite_id, created_at) VALUES (?, ?, ?)",
      ).bind(me, target.id, Date.now()).run();
      return json(request, env, {
        ok: true, username: target.username, favorite: true,
        user: publicUser(target, origin),
      }, existing ? 200 : 201);
    }

    if (path === "/me/muted-chats" && method === "GET") {
      const { results } = await env.DB.prepare(
        `SELECT c.id AS conversation_id, c.kind, c.title, c.avatar_key,
                u.username AS other_username,
                u.display_name AS other_display_name,
                u.avatar_key AS other_avatar_key, u.is_bot AS other_is_bot
         FROM conversation_prefs pref
         JOIN conversations c ON c.id = pref.conversation_id
         JOIN participants p ON p.conversation_id = c.id AND p.user_id = pref.user_id
         LEFT JOIN participants p2 ON p2.conversation_id = c.id
           AND p2.user_id != pref.user_id AND c.kind = 'dm'
         LEFT JOIN users u ON u.id = p2.user_id
         WHERE pref.user_id = ? AND pref.muted = 1
         ORDER BY c.created_at DESC LIMIT 500`,
      ).bind(me).all<{
        conversation_id: string; kind: string; title: string | null;
        avatar_key: string | null; other_username: string | null;
        other_display_name: string | null; other_avatar_key: string | null;
        other_is_bot: number | null;
      }>();
      return json(request, env, {
        muted_chats: results.map((r) => ({
          conversation_id: r.conversation_id, kind: r.kind, title: r.title,
          avatar_url: mediaUrl(origin, r.avatar_key),
          other_username: r.other_username,
          other_display_name: r.other_display_name,
          other_avatar_url: mediaUrl(origin, r.other_avatar_key),
          other_is_bot: r.other_is_bot === 1, muted: true,
        })),
      });
    }

    // --- Settings + Activity expansion (migration 0036) -------------
    // Account-wide preferences are an allowlisted JSON map. The UI
    // groups these into Instagram/TikTok/X/YouTube/Telegram-style
    // pages; enforcement below covers comments and new DMs, while
    // display/feed preferences are consumed by the web client.
    const SETTINGS_DEFAULTS: Record<string, unknown> = {
      comments_audience: "everyone",
      mentions_audience: "everyone",
      direct_messages: "everyone",
      story_replies: "everyone",
      reuse_content: true,
      downloads: true,
      following_list_visibility: "everyone",
      liked_videos_visibility: "only_me",
      profile_viewers: true,
      display_profile_on_share: true,
      contacts_sync: false,
      location_sharing: false,
      default_audience: "everyone",
      like_share_counts: true,
      hide_story_from: [],
      limit_interactions: "off",
      sensitive_content: "standard",
      default_feed: "for_you",
      chronological_feed: false,
      explore_personalized: true,
      daily_limit_minutes: 0,
      break_reminder_minutes: 0,
      quiet_hours: false,
      chat_enter_to_send: false,
      chat_message_preview: true,
      notification_sound: true,
      notification_badge: true,
      media_auto_download: "wifi",
      captions_enabled: false,
      caption_size: "medium",
      external_link_warning: true,
      read_receipts: true,
      presence: "everyone",
      show_online: true,
    };
    const SETTINGS_ENUMS: Record<string, string[]> = {
      comments_audience: ["everyone", "followers", "following", "close_friends", "nobody"],
      mentions_audience: ["everyone", "followers", "following", "close_friends", "nobody"],
      direct_messages: ["everyone", "followers", "following", "close_friends", "nobody"],
      story_replies: ["everyone", "followers", "following", "close_friends", "nobody"],
      following_list_visibility: ["everyone", "followers", "only_me"],
      liked_videos_visibility: ["everyone", "followers", "only_me"],
      default_audience: ["everyone", "followers", "close_friends"],
      limit_interactions: ["off", "non_followers", "new_accounts"],
      sensitive_content: ["less", "standard", "more"],
      default_feed: ["for_you", "following", "favorites"],
      media_auto_download: ["never", "wifi", "always"],
      caption_size: ["small", "medium", "large"],
      presence: ["everyone", "nobody"],
    };
    const loadUserSettings = async (userId: string) => {
      const { results } = await env.DB.prepare(
        "SELECT key, value FROM user_settings WHERE user_id = ?",
      ).bind(userId).all<{ key: string; value: string }>();
      const out: Record<string, unknown> = { ...SETTINGS_DEFAULTS };
      for (const row of results) {
        if (!(row.key in SETTINGS_DEFAULTS)) continue;
        try { out[row.key] = JSON.parse(row.value); } catch { /* keep default */ }
      }
      return out;
    };
    const audienceAllows = async (
      ownerId: string, actorId: string, audience: unknown,
    ): Promise<boolean> => {
      if (ownerId === actorId || audience === "everyone" || audience === undefined) return true;
      if (audience === "nobody" || audience === "only_me") return false;
      if (audience === "followers") {
        return Boolean(await env.DB.prepare(
          "SELECT 1 AS ok FROM follows WHERE follower_id = ? AND followee_id = ?",
        ).bind(actorId, ownerId).first());
      }
      if (audience === "following") {
        return Boolean(await env.DB.prepare(
          "SELECT 1 AS ok FROM follows WHERE follower_id = ? AND followee_id = ?",
        ).bind(ownerId, actorId).first());
      }
      if (audience === "close_friends") {
        return Boolean(await env.DB.prepare(
          "SELECT 1 AS ok FROM close_friends WHERE user_id = ? AND friend_id = ?",
        ).bind(ownerId, actorId).first());
      }
      return true;
    };

    if (path === "/me/settings" && method === "GET") {
      return json(request, env, { settings: await loadUserSettings(me) });
    }
    if ((path === "/me/settings" || path === "/me/privacy-prefs") &&
        (method === "PATCH" || method === "PUT")) {
      const body = await readJson(request);
      if (!body || typeof body !== "object") {
        return error(request, env, 400, "bad_json", "Invalid JSON body.");
      }
      const entries = Object.entries(body as Record<string, unknown>);
      if (entries.length === 0 || entries.length > 40) {
        return error(request, env, 400, "bad_settings", "Send 1-40 settings.");
      }
      for (const [key, value] of entries) {
        if (!(key in SETTINGS_DEFAULTS)) {
          return error(request, env, 400, "unknown_setting", `Unknown setting: ${key}`);
        }
        const def = SETTINGS_DEFAULTS[key];
        if (SETTINGS_ENUMS[key] && !SETTINGS_ENUMS[key].includes(String(value))) {
          return error(request, env, 400, "bad_setting", `Invalid value for ${key}.`);
        }
        if (typeof def === "boolean" && typeof value !== "boolean") {
          return error(request, env, 400, "bad_setting", `${key} must be true or false.`);
        }
        if (typeof def === "number" &&
            (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1440)) {
          return error(request, env, 400, "bad_setting", `${key} must be 0-1440.`);
        }
        if (Array.isArray(def) &&
            (!Array.isArray(value) || value.length > 500 ||
             value.some((v) => typeof v !== "string" || v.length > 64))) {
          return error(request, env, 400, "bad_setting", `${key} must be a list of usernames.`);
        }
      }
      const now = Date.now();
      await env.DB.batch(entries.map(([key, value]) =>
        env.DB.prepare(
          `INSERT INTO user_settings (user_id, key, value, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value,
             updated_at = excluded.updated_at`,
        ).bind(me, key, JSON.stringify(value), now),
      ));
      return json(request, env, { ok: true, settings: await loadUserSettings(me) });
    }

    if (path === "/me/restricted" && method === "GET") {
      const { results } = await env.DB.prepare(
        `SELECT u.id, u.username, u.display_name, u.bio, u.avatar_key,
                u.is_bot, u.is_private, u.public_key, u.created_at,
                r.created_at AS added_at
         FROM restricted_users r JOIN users u ON u.id = r.restricted_id
         WHERE r.user_id = ? ORDER BY r.created_at DESC LIMIT 500`,
      ).bind(me).all<UserRow & { added_at: number }>();
      return json(request, env, {
        restricted: results.map((u) => ({ ...publicUser(u, origin), added_at: u.added_at })),
      });
    }
    if (path === "/me/restricted" && (method === "POST" || method === "DELETE")) {
      const body = await readJson(request);
      const username = typeof body?.username === "string"
        ? body.username.trim().toLowerCase().replace(/^@/, "") : "";
      const target = await env.DB.prepare(
        "SELECT id, username, display_name, bio, avatar_key, is_bot, is_private, public_key, created_at FROM users WHERE username = ?",
      ).bind(username).first<UserRow>();
      if (!target) return error(request, env, 404, "not_found", "No such user.");
      if (target.id === me) return error(request, env, 400, "self_action", "You cannot restrict yourself.");
      if (method === "DELETE") {
        await env.DB.prepare(
          "DELETE FROM restricted_users WHERE user_id = ? AND restricted_id = ?",
        ).bind(me, target.id).run();
        return json(request, env, { ok: true, username: target.username, restricted: false });
      }
      await env.DB.prepare(
        "INSERT OR IGNORE INTO restricted_users (user_id, restricted_id, created_at) VALUES (?, ?, ?)",
      ).bind(me, target.id, Date.now()).run();
      return json(request, env, {
        ok: true, username: target.username, restricted: true,
        user: publicUser(target, origin),
      }, 201);
    }

    if (path === "/me/support-feedback" && method === "POST") {
      const limit = await checkRateLimit(env.DB, `support_feedback:${me}`, 20);
      if (!limit.allowed) return rateLimited(request, env, limit);
      const body = await readJson(request);
      const kind = typeof body?.kind === "string" ? body.kind : "feedback";
      const text = typeof body?.body === "string" ? body.body.trim() : "";
      if (!["question", "feedback", "problem"].includes(kind) || !text || text.length > 4000) {
        return error(request, env, 400, "bad_feedback", "Write 1-4000 characters.");
      }
      const id = crypto.randomUUID();
      await env.DB.prepare(
        "INSERT INTO support_feedback (id, user_id, kind, body, created_at) VALUES (?, ?, ?, ?, ?)",
      ).bind(id, me, kind, text, Date.now()).run();
      return json(request, env, { ok: true, id }, 201);
    }

    if (path === "/me/reviews" && method === "POST") {
      const limit = await checkRateLimit(env.DB, `reviews:${me}`, 30);
      if (!limit.allowed) return rateLimited(request, env, limit);
      const body = await readJson(request);
      const username = typeof body?.username === "string"
        ? body.username.trim().toLowerCase().replace(/^@/, "") : "";
      const rating = Number(body?.rating);
      const text = typeof body?.body === "string" ? body.body.trim() : "";
      if (!Number.isInteger(rating) || rating < 1 || rating > 5 || text.length > 1000) {
        return error(request, env, 400, "bad_review", "Choose 1-5 stars and keep the review under 1000 characters.");
      }
      const target = await env.DB.prepare(
        "SELECT id, username FROM users WHERE username = ?",
      ).bind(username).first<{ id: string; username: string }>();
      if (!target) return error(request, env, 404, "not_found", "No such user.");
      if (target.id === me) return error(request, env, 400, "self_action", "You cannot review yourself.");
      const now = Date.now();
      await env.DB.prepare(
        `INSERT INTO user_reviews (id, author_id, target_id, rating, body, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(author_id, target_id) DO UPDATE SET
           rating = excluded.rating, body = excluded.body, updated_at = excluded.updated_at`,
      ).bind(crypto.randomUUID(), me, target.id, rating, text, now, now).run();
      return json(request, env, { ok: true, username: target.username, rating }, 201);
    }
    const reviewDeleteMatch = path.match(/^\/me\/reviews\/([^/]+)$/);
    if (reviewDeleteMatch && method === "DELETE") {
      await env.DB.prepare("DELETE FROM user_reviews WHERE id = ? AND author_id = ?")
        .bind(decodeURIComponent(reviewDeleteMatch[1]), me).run();
      return json(request, env, { ok: true });
    }

    const activityMatch = path.match(/^\/me\/activity\/([a-z-]+)$/);
    if (activityMatch && method === "GET") {
      const kind = activityMatch[1];
      const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") ?? "50", 10) || 50, 1), 100);
      const postItems = async (where: string, binds: unknown[], order: string,
                               extraFrom = "", includeHidden = false) => {
        const posts = await fetchPosts(
          env, origin, me, where, binds, limit, order, "", extraFrom,
          false, includeHidden,
        );
        return posts.map((post) => ({
          id: post.id, type: "post", post,
          title: post.caption || `${post.kind} by @${post.author.username}`,
          subtitle: `@${post.author.username} · ${post.kind}`,
          username: post.author.username,
          media_url: post.poster_url ?? post.media_url,
          created_at: post.created_at,
        }));
      };
      let items: unknown[] = [];
      if (kind === "likes") {
        items = await postItems("pl.user_id = ?", [me], "pl.created_at DESC, p.id DESC",
          "JOIN post_likes pl ON pl.post_id = p.id");
      } else if (kind === "reposts") {
        items = await postItems("rp2.user_id = ?", [me], "rp2.created_at DESC, p.id DESC",
          "JOIN reposts rp2 ON rp2.post_id = p.id");
      } else if (kind === "posts" || kind === "reels") {
        items = await postItems("p.author_id = ? AND p.kind = ?",
          [me, kind === "posts" ? "post" : "reel"],
          "COALESCE(p.publish_at, p.created_at) DESC, p.id DESC");
      } else if (kind === "archived") {
        items = await postItems("p.author_id = ? AND p.archived_at IS NOT NULL AND p.deleted_at IS NULL",
          [me], "p.archived_at DESC, p.id DESC", "", true);
      } else if (kind === "recently-deleted") {
        items = await postItems(
          "p.author_id = ? AND p.deleted_at IS NOT NULL AND p.deleted_at > ?",
          [me, Date.now() - 30 * 24 * 60 * 60 * 1000],
          "p.deleted_at DESC, p.id DESC", "", true);
      } else if (kind === "interested" || kind === "not-interested") {
        items = await postItems("cf.user_id = ? AND cf.signal = ?",
          [me, kind === "interested" ? "interested" : "not_interested"],
          "cf.created_at DESC, p.id DESC",
          "JOIN content_feedback cf ON cf.post_id = p.id");
      } else if (kind === "tags") {
        const mine = await myRow();
        const needle = `%@${mine?.username ?? auth.username}%`;
        items = await postItems("p.author_id != ? AND lower(p.caption) LIKE lower(?)",
          [me, needle], "p.created_at DESC, p.id DESC");
      } else if (kind === "comments") {
        const { results } = await env.DB.prepare(
          `SELECT c.id, c.body, c.created_at, c.post_id, p.caption, p.kind,
                  p.poster_key, p.media_key, u.username
           FROM post_comments c JOIN posts p ON p.id = c.post_id
           JOIN users u ON u.id = p.author_id
           WHERE c.author_id = ? AND p.archived_at IS NULL AND p.deleted_at IS NULL
           ORDER BY c.created_at DESC LIMIT ?`,
        ).bind(me, limit).all<Record<string, unknown>>();
        items = results.map((r) => ({
          id: r.id, type: "comment", post_id: r.post_id,
          title: r.body, subtitle: `On @${r.username}'s ${r.kind}${r.caption ? `: ${r.caption}` : ""}`,
          username: r.username,
          media_url: mediaUrl(origin, (r.poster_key ?? r.media_key) as string | null),
          created_at: r.created_at,
        }));
      } else if (kind === "sticker-responses") {
        const { results } = await env.DB.prepare(
          `SELECT m.id, m.created_at, m.sticker_id, m.media_key, m.conversation_id,
                  c.title, c.kind AS conv_kind
           FROM messages m JOIN conversations c ON c.id = m.conversation_id
           WHERE m.sender_id = ? AND m.kind = 'sticker' AND m.deleted_at IS NULL
           ORDER BY m.created_at DESC LIMIT ?`,
        ).bind(me, limit).all<Record<string, unknown>>();
        items = results.map((r) => ({
          id: r.id, type: "sticker", conversation_id: r.conversation_id,
          title: "Sticker sent",
          subtitle: r.title ? `In ${r.title}` : `In a ${r.conv_kind} chat`,
          media_url: mediaUrl(origin, r.media_key as string | null),
          created_at: r.created_at,
        }));
      } else if (kind === "reviews") {
        const { results } = await env.DB.prepare(
          `SELECT r.id, r.rating, r.body, r.updated_at, u.username, u.display_name, u.avatar_key
           FROM user_reviews r JOIN users u ON u.id = r.target_id
           WHERE r.author_id = ? ORDER BY r.updated_at DESC LIMIT ?`,
        ).bind(me, limit).all<Record<string, unknown>>();
        items = results.map((r) => ({
          id: r.id, type: "review", rating: r.rating,
          title: `${"★".repeat(Number(r.rating))}${"☆".repeat(5 - Number(r.rating))} ${r.display_name}`,
          subtitle: r.body || `@${r.username}`,
          username: r.username,
          media_url: mediaUrl(origin, r.avatar_key as string | null),
          created_at: r.updated_at,
        }));
      } else if (kind === "highlights") {
        const { results } = await env.DB.prepare(
          `SELECT h.id, h.title, h.created_at, COUNT(hi.post_id) AS item_count,
                  COALESCE(h.cover_post_id, MIN(hi.post_id)) AS cover_post_id
           FROM highlights h LEFT JOIN highlight_items hi ON hi.highlight_id = h.id
           WHERE h.user_id = ? GROUP BY h.id ORDER BY h.created_at DESC LIMIT ?`,
        ).bind(me, limit).all<Record<string, unknown>>();
        items = results.map((r) => ({
          id: r.id, type: "highlight", title: r.title,
          subtitle: `${r.item_count} ${Number(r.item_count) === 1 ? "story" : "stories"}`,
          created_at: r.created_at,
        }));
      } else {
        return error(request, env, 404, "unknown_activity", "No such activity list.");
      }
      return json(request, env, { kind, items, count: items.length });
    }

    // --- Scheduled posts + insights (author-only) ---------------------
    // GET /me/scheduled: my not-yet-due posts/reels, soonest first.
    // Cancel = DELETE /posts/:id (existing, author-only) or publish
    // immediately via PATCH /posts/:id/publish below.
    // My saved/bookmarked posts, most recently saved first.
    // Full post objects (authoritative counts incl. save_count);
    // private-author/scheduled/expired-story gating is fetchPosts'.
    if ((path === "/me/saved-posts" || path === "/me/bookmarks") &&
        method === "GET") {
      const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") ?? "50", 10) || 50, 1), 100);
      const posts = await fetchPosts(
        env, origin, me, "ps.user_id = ? AND p.kind != 'story'", [me], limit,
        "ps.created_at DESC, p.id DESC", "",
        "JOIN post_saves ps ON ps.post_id = p.id",
      );
      return json(request, env, { posts, saved_count: posts.length });
    }

    if (path === "/me/scheduled" && method === "GET") {
      const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") ?? "50", 10) || 50, 1), 100);
      const posts = await fetchPosts(
        env, origin, me,
        "p.author_id = ? AND p.publish_at IS NOT NULL AND p.publish_at > ?",
        [me, Date.now()], limit, "p.publish_at ASC, p.id ASC", "", "", true,
      );
      return json(request, env, { posts, scheduled_count: posts.length });
    }

    // GET /me/insights: real counts for my published posts/reels
    // only (views, likes, reposts, shares). No demographics exist
    // in this system, so none are invented here.
    if (path === "/me/insights" && method === "GET") {
      const insightsLimit = await checkRateLimit(env.DB, `insights:${me}`, 30);
      if (!insightsLimit.allowed) return rateLimited(request, env, insightsLimit);
      const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") ?? "50", 10) || 50, 1), 50);
      const published = publishedSql("p");
      const totals = await env.DB.prepare(
        `SELECT
           (SELECT COUNT(*) FROM posts p WHERE p.author_id = ?
              AND p.kind IN ('post', 'reel') AND ${published}) AS post_count,
           (SELECT COALESCE(SUM(p.views), 0) FROM posts p WHERE p.author_id = ?
              AND p.kind IN ('post', 'reel') AND ${published}) AS view_count,
           (SELECT COUNT(*) FROM post_likes l JOIN posts p ON p.id = l.post_id
             WHERE p.author_id = ? AND p.kind IN ('post', 'reel') AND ${published}) AS like_count,
           (SELECT COUNT(*) FROM reposts r JOIN posts p ON p.id = r.post_id
             WHERE p.author_id = ? AND p.kind IN ('post', 'reel') AND ${published}) AS repost_count,
           (SELECT COUNT(*) FROM post_saves s JOIN posts p ON p.id = s.post_id
             WHERE p.author_id = ? AND p.kind IN ('post', 'reel') AND ${published}) AS save_count,
           (SELECT COALESCE(SUM(p.external_share_count), 0) FROM posts p
             WHERE p.author_id = ? AND p.kind IN ('post', 'reel') AND ${published}) AS external_share_count,
           (SELECT COUNT(*) FROM messages sm JOIN posts p ON p.id = sm.post_id
             WHERE p.author_id = ? AND p.kind IN ('post', 'reel') AND ${published}
               AND sm.kind = 'post_share' AND sm.deleted_at IS NULL) AS message_share_count,
           (SELECT COUNT(*) FROM posts p WHERE p.author_id = ?
              AND p.publish_at IS NOT NULL AND p.publish_at > ?) AS scheduled_count,
           (SELECT COUNT(*) FROM follows WHERE followee_id = ?) AS follower_count`,
      ).bind(me, me, me, me, me, me, me, me, Date.now(), me).first<{
        post_count: number; view_count: number; like_count: number;
        repost_count: number; save_count: number;
        external_share_count: number;
        message_share_count: number; scheduled_count: number;
        follower_count: number;
      }>();
      const { results } = await env.DB.prepare(
        `SELECT p.id, p.kind, p.caption, p.media_key, p.media_type,
                p.created_at, p.publish_at, p.views AS view_count,
                (SELECT COUNT(*) FROM post_likes l WHERE l.post_id = p.id) AS like_count,
                (SELECT COUNT(*) FROM reposts r WHERE r.post_id = p.id) AS repost_count,
                (SELECT COUNT(*) FROM post_saves s WHERE s.post_id = p.id) AS save_count,
                ${shareCountSql("p")} AS share_count
         FROM posts p
         WHERE p.author_id = ? AND p.kind IN ('post', 'reel') AND ${published}
         ORDER BY COALESCE(p.publish_at, p.created_at) DESC, p.id DESC
         LIMIT ?`,
      ).bind(me, limit).all<{
        id: string; kind: string; caption: string; media_key: string | null;
        media_type: string | null; created_at: number; publish_at: number | null;
        view_count: number; like_count: number; repost_count: number;
        save_count: number; share_count: number;
      }>();
      const shareTotal = (totals?.external_share_count ?? 0) +
        (totals?.message_share_count ?? 0);
      return json(request, env, {
        totals: {
          post_count: totals?.post_count ?? 0,
          view_count: totals?.view_count ?? 0,
          like_count: totals?.like_count ?? 0,
          repost_count: totals?.repost_count ?? 0,
          save_count: totals?.save_count ?? 0,
          share_count: shareTotal,
          message_share_count: totals?.message_share_count ?? 0,
          external_share_count: totals?.external_share_count ?? 0,
          scheduled_count: totals?.scheduled_count ?? 0,
          follower_count: totals?.follower_count ?? 0,
        },
        posts: results.map((row) => ({
          ...row,
          media_url: mediaUrl(origin, row.media_key),
          publish_at: row.publish_at ?? row.created_at,
        })),
      });
    }

    // --- Notes (migration 0013) ---------------------------------------
    // PUT/POST /me/note {body|text} sets/replaces my note (<=60
    // chars, 24h life, clock restarts on every set). DELETE
    // /me/note clears it. GET /me/note is my active note or null.
    // GET /notes is the inbox row: my note first, then active notes
    // from people I follow and my DM contacts (deduped, newest
    // first), never across a block. Expired rows are filtered on
    // read and deleted opportunistically here.
    if (path === "/notes" && method === "GET") {
      const now = Date.now();
      // Expired notes are filtered on read; the hard delete is
      // hygiene, throttled to once a minute per isolate instead
      // of a DELETE on every notes poll (quota audit).
      if (!cacheGet<boolean>("purge:notes")) {
        cacheSet("purge:notes", true, 60_000);
        await env.DB.prepare("DELETE FROM notes WHERE expires_at <= ?")
          .bind(now).run().catch(() => null);
      }
      const { results } = await env.DB.prepare(
        `SELECT n.user_id, u.username, u.display_name, u.avatar_key,
                u.is_bot, n.body, n.created_at, n.expires_at
         FROM notes n JOIN users u ON u.id = n.user_id
         WHERE n.expires_at > ?
           AND (
             n.user_id = ?
             OR (
               NOT EXISTS (
                 SELECT 1 FROM blocks b
                 WHERE (b.blocker_id = ? AND b.blocked_id = n.user_id)
                    OR (b.blocker_id = n.user_id AND b.blocked_id = ?)
               )
               AND (
                 EXISTS (
                   SELECT 1 FROM follows f
                   WHERE f.follower_id = ? AND f.followee_id = n.user_id
                 )
                 OR EXISTS (
                   SELECT 1 FROM participants p1
                   JOIN participants p2
                     ON p2.conversation_id = p1.conversation_id
                   JOIN conversations c
                     ON c.id = p1.conversation_id AND c.kind = 'dm'
                   WHERE p1.user_id = ? AND p2.user_id = n.user_id
                 )
               )
             )
           )
         ORDER BY (n.user_id = ?) DESC, n.created_at DESC
         LIMIT 100`,
      ).bind(now, me, me, me, me, me, me).all<NoteRow>();
      const notes = results.map((r) => serializeNote(r, origin, me));
      return json(request, env, {
        notes,
        my_note: notes.find((n) => n.is_own) ?? null,
      });
    }

    if (path === "/me/note" && method === "GET") {
      const note = await noteForViewer(env, me, me, origin);
      return json(request, env, { note, my_note: note });
    }

    if (path === "/me/note" && (method === "PUT" || method === "POST")) {
      const limit = await checkRateLimit(env.DB, `notes:${me}`, 30);
      if (!limit.allowed) return rateLimited(request, env, limit);
      const body = await readJson(request);
      const raw = typeof body?.body === "string" ? body.body
        : typeof body?.text === "string" ? body.text
        : typeof body?.note === "string" ? body.note : null;
      const text = raw?.trim() ?? "";
      // Count code points, so emoji/Persian text get the same 60.
      if (!text || [...text].length > NOTE_MAX_CHARS) {
        return error(request, env, 400, "bad_note", "Note must be 1-60 characters.");
      }
      const now = Date.now();
      const expiresAt = now + NOTE_TTL_MS;
      await env.DB.prepare(
        `INSERT INTO notes (user_id, body, created_at, expires_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           body = excluded.body, created_at = excluded.created_at,
           expires_at = excluded.expires_at`,
      ).bind(me, text, now, expiresAt).run();
      const row = await myRow();
      const note = serializeNote({
        user_id: me, username: auth.username,
        display_name: row?.display_name ?? auth.username,
        avatar_key: row?.avatar_key ?? null, is_bot: 0,
        body: text, created_at: now, expires_at: expiresAt,
      }, origin, me);
      return json(request, env, { ok: true, note, my_note: note });
    }

    if (path === "/me/note" && method === "DELETE") {
      const res = await env.DB.prepare("DELETE FROM notes WHERE user_id = ?")
        .bind(me).run();
      return json(request, env, {
        ok: true, deleted: res.meta.changes > 0, note: null, my_note: null,
      });
    }

    // --- E2E key directory ------------------------------------------
    // The client generates an EC P-256 keypair locally and publishes
    // only the public half here as a JWK. The server is a directory,
    // never a key holder: private keys never leave the device.
    if (path === "/me/public-key" && method === "PUT") {
      const limit = await checkRateLimit(env.DB, `public_key:${me}`, 10);
      if (!limit.allowed) return rateLimited(request, env, limit);
      const body = await readJson(request);
      if (!body || !("public_key" in body)) {
        return error(request, env, 400, "bad_public_key", "Send {public_key: <EC P-256 JWK>} or {public_key: null} to clear.");
      }
      const jwk = body.public_key === null
        ? null : validPublicKeyJwk(body.public_key);
      if (body.public_key !== null && !jwk) {
        return error(request, env, 400, "bad_public_key", "public_key must be an EC P-256 JWK: {kty: 'EC', crv: 'P-256', x, y}.");
      }
      // A bare token must not silently swap the key future DMs
      // encrypt to: password (+ TOTP when on) + audit log.
      if (!(await verifySensitiveAuth(env, me, body))) {
        return error(request, env, 401, "reauth_required",
          "Enter your password (and two-factor code if enabled) to change your encryption key.");
      }
      await env.DB.prepare("UPDATE users SET public_key = ? WHERE id = ?")
        .bind(jwk ? JSON.stringify(jwk) : null, me).run();
      await auditLog(env, request, me, "public_key_changed",
        jwk ? "Public key published/replaced" : "Public key cleared");
      return json(request, env, { ok: true, username: auth.username, public_key: jwk });
    }

    const publicKeyMatch = path.match(/^\/users\/([^/]+)\/public-key$/);
    if (publicKeyMatch && method === "GET") {
      const username = decodeURIComponent(publicKeyMatch[1]).toLowerCase();
      const row = await env.DB.prepare(
        "SELECT username, public_key FROM users WHERE username = ?",
      ).bind(username).first<{ username: string; public_key: string | null }>();
      if (!row) return error(request, env, 404, "not_found", "No such user.");
      return json(request, env, {
        username: row.username, public_key: parsePublicKey(row.public_key),
      });
    }

    // --- Saved GIFs ---------------------------------------------------
    if (path === "/me/gifs" && method === "GET") {
      const { results } = await env.DB.prepare(
        "SELECT gif_url AS url, created_at FROM saved_gifs WHERE user_id = ? ORDER BY created_at DESC, gif_url LIMIT 500",
      ).bind(me).all<{ url: string; created_at: number }>();
      return json(request, env, { gifs: results });
    }

    if (path === "/me/gifs" && method === "POST") {
      const body = await readJson(request);
      const gifUrl = body?.url ?? body?.gif_url;
      if (!validGifUrl(gifUrl)) {
        return error(request, env, 400, "bad_gif_url", "url must be an https URL (at most 2048 characters) or dixlen-gif:<id>.");
      }
      const existing = await env.DB.prepare(
        "SELECT created_at FROM saved_gifs WHERE user_id = ? AND gif_url = ?",
      ).bind(me, gifUrl).first<{ created_at: number }>();
      if (existing) {
        return json(request, env, {
          ok: true, gif: { url: gifUrl, created_at: existing.created_at },
        });
      }
      const count = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM saved_gifs WHERE user_id = ?",
      ).bind(me).first<{ n: number }>();
      if ((count?.n ?? 0) >= 500) {
        return error(request, env, 400, "too_many_gifs", "At most 500 saved GIFs.");
      }
      const now = Date.now();
      await env.DB.prepare(
        "INSERT OR IGNORE INTO saved_gifs (user_id, gif_url, created_at) VALUES (?, ?, ?)",
      ).bind(me, gifUrl, now).run();
      return json(request, env, { ok: true, gif: { url: gifUrl, created_at: now } }, 201);
    }

    if (path === "/me/gifs" && method === "DELETE") {
      const body = await readJson(request);
      const gifUrl = body?.url ?? body?.gif_url ?? url.searchParams.get("url");
      if (!validGifUrl(gifUrl)) {
        return error(request, env, 400, "bad_gif_url", "Send {url} (or ?url=) with the https GIF URL or dixlen-gif:<id> to remove.");
      }
      const result = await env.DB.prepare(
        "DELETE FROM saved_gifs WHERE user_id = ? AND gif_url = ?",
      ).bind(me, gifUrl).run();
      return json(request, env, { ok: true, url: gifUrl, deleted: result.meta.changes > 0 });
    }


    // --- Stickers & packs --------------------------------------------
    const validMediaKey = (k: unknown): k is string =>
      typeof k === "string" && /^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/.test(k) && !k.includes("..");
    const packView = async (pack: {id:string;owner_id:string;title:string;slug:string;created_at:number}) => {
      const { results } = await env.DB.prepare(
        "SELECT media_key, emoji, created_at FROM pack_stickers WHERE pack_id = ? ORDER BY created_at LIMIT 200",
      ).bind(pack.id).all();
      return { ...pack, mine: pack.owner_id === me, stickers: results };
    };
    if (path === "/me/stickers" && method === "GET") {
      const { results } = await env.DB.prepare(
        "SELECT media_key, created_at FROM saved_stickers WHERE user_id = ? ORDER BY created_at DESC LIMIT 500",
      ).bind(me).all();
      return json(request, env, { stickers: results });
    }
    if (path === "/me/stickers" && method === "POST") {
      const body = await readJson(request);
      if (!validMediaKey(body?.media_key)) return error(request, env, 400, "bad_media_key", "media_key is required.");
      const media = await env.DB.prepare("SELECT key FROM media_objects WHERE key = ?").bind(body.media_key).first();
      if (!media) return error(request, env, 404, "not_found", "No such media.");
      await env.DB.prepare("INSERT OR IGNORE INTO saved_stickers (user_id, media_key, created_at) VALUES (?, ?, ?)")
        .bind(me, body.media_key, Date.now()).run();
      return json(request, env, { ok: true }, 201);
    }
    if (path === "/me/sticker-packs" && method === "GET") {
      const { results } = await env.DB.prepare(
        `SELECT p.* FROM sticker_packs p WHERE p.owner_id = ?
         OR p.id IN (SELECT pack_id FROM user_sticker_packs WHERE user_id = ?)
         ORDER BY p.created_at DESC LIMIT 100`,
      ).bind(me, me).all<{id:string;owner_id:string;title:string;slug:string;created_at:number}>();
      return json(request, env, { packs: await Promise.all(results.map(packView)) });
    }
    if (path === "/me/sticker-packs" && method === "POST") {
      const body = await readJson(request);
      const title = typeof body?.title === "string" ? body.title.trim().slice(0, 64) : "";
      if (!title) return error(request, env, 400, "bad_title", "Pack title is required.");
      const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM sticker_packs WHERE owner_id = ?").bind(me).first<{n:number}>();
      if ((count?.n ?? 0) >= 50) return error(request, env, 400, "too_many_packs", "At most 50 packs.");
      const id = crypto.randomUUID();
      const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) + "-" + id.slice(0, 8);
      const now = Date.now();
      await env.DB.prepare("INSERT INTO sticker_packs (id, owner_id, title, slug, created_at) VALUES (?, ?, ?, ?, ?)")
        .bind(id, me, title, slug, now).run();
      return json(request, env, { pack: await packView({ id, owner_id: me, title, slug, created_at: now }) }, 201);
    }
    const packAddSticker = path.match(/^\/me\/sticker-packs\/([^/]+)\/stickers$/);
    if (packAddSticker && method === "POST") {
      const pack = await env.DB.prepare("SELECT * FROM sticker_packs WHERE id = ? AND owner_id = ?")
        .bind(decodeURIComponent(packAddSticker[1]), me).first<{id:string;owner_id:string;title:string;slug:string;created_at:number}>();
      if (!pack) return error(request, env, 404, "not_found", "No such pack of yours.");
      const body = await readJson(request);
      if (!validMediaKey(body?.media_key)) return error(request, env, 400, "bad_media_key", "media_key is required.");
      const media = await env.DB.prepare("SELECT key FROM media_objects WHERE key = ?").bind(body.media_key).first();
      if (!media) return error(request, env, 404, "not_found", "No such media.");
      const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM pack_stickers WHERE pack_id = ?").bind(pack.id).first<{n:number}>();
      if ((count?.n ?? 0) >= 200) return error(request, env, 400, "pack_full", "At most 200 stickers per pack.");
      await env.DB.prepare("INSERT OR IGNORE INTO pack_stickers (pack_id, media_key, emoji, created_at) VALUES (?, ?, ?, ?)")
        .bind(pack.id, body.media_key, typeof body.emoji === "string" ? body.emoji.slice(0, 8) : null, Date.now()).run();
      return json(request, env, { pack: await packView(pack) }, 201);
    }
    const packBySlug = path.match(/^\/sticker-packs\/([^/]+)(\/add)?$/);
    if (packBySlug && (method === "GET" || (method === "POST" && packBySlug[2]))) {
      const pack = await env.DB.prepare("SELECT * FROM sticker_packs WHERE slug = ?")
        .bind(decodeURIComponent(packBySlug[1])).first<{id:string;owner_id:string;title:string;slug:string;created_at:number}>();
      if (!pack) return error(request, env, 404, "not_found", "No such sticker pack.");
      if (method === "POST") {
        await env.DB.prepare("INSERT OR IGNORE INTO user_sticker_packs (user_id, pack_id, added_at) VALUES (?, ?, ?)")
          .bind(me, pack.id, Date.now()).run();
      }
      return json(request, env, { pack: await packView(pack) });
    }

    if (path === "/me/avatar" && method === "POST") {
      const avatarLimit = await checkRateLimit(env.DB, `avatar:${me}`, 20);
      if (!avatarLimit.allowed) return rateLimited(request, env, avatarLimit);
      let bytes: ArrayBuffer;
      let contentType: string;
      let filename: string | null = request.headers.get("X-Filename");
      if ((request.headers.get("Content-Type") ?? "").startsWith("multipart/form-data")) {
        const form = await request.formData().catch(() => null);
        const file = (form?.get("file") ?? form?.get("avatar")) as File | string | null;
        if (!file || typeof file === "string") {
          return error(request, env, 400, "bad_upload", "Multipart field 'file' (or 'avatar') is required.");
        }
        bytes = await file.arrayBuffer();
        contentType = file.type || "application/octet-stream";
        filename = file.name || filename;
      } else {
        bytes = await request.arrayBuffer();
        contentType = request.headers.get("Content-Type") ?? "application/octet-stream";
      }
      if (bytes.byteLength === 0) return error(request, env, 400, "empty_upload", "Empty upload.");
      if (bytes.byteLength > MAX_AVATAR_BYTES) {
        return error(request, env, 413, "too_large", "Avatar must be at most 5 MB.");
      }
      contentType = normalizeContentType(contentType);
      // Sniffed type is the authority; declared image/* with
      // unrecognizable bytes is rejected, not stored.
      const sniffedAvatar = sniffContentType(new Uint8Array(bytes));
      if (!sniffedAvatar || !sniffedAvatar.startsWith("image/")) {
        return error(request, env, 400, "bad_type", "Avatar must be an image.");
      }
      contentType = sniffedAvatar;
      const oldAvatar = await env.DB.prepare(
        "SELECT avatar_key FROM users WHERE id = ?",
      ).bind(me).first<{ avatar_key: string | null }>();
      const key = `avatars/${me}/${crypto.randomUUID()}.${extensionFor(filename, contentType)}`;
      try {
        await storeMedia(env, me, key, bytes, contentType, filename);
      } catch (err) {
        if (isD1QuotaError(err)) return quotaError(request, env);
        return error(request, env, 502, "storage_failed", "Could not store the upload. Please retry.");
      }
      await env.DB.prepare("UPDATE users SET avatar_key = ? WHERE id = ?").bind(key, me).run();
      if (oldAvatar?.avatar_key && oldAvatar.avatar_key !== key) {
        await deleteUnreferencedMedia(env, [oldAvatar.avatar_key]);
      }
      const row = await myRow();
      return json(request, env, {
        avatar_key: key, avatar_url: mediaUrl(origin, key), user: publicUser(row!, origin, me),
      });
    }

    if (path === "/me/avatar" && method === "DELETE") {
      await removeProfileAvatar(env, me);
      const row = await myRow();
      return json(request, env, {
        ok: true, avatar_key: null, avatar_url: null,
        user: row ? publicUser(row, origin, me) : null,
      });
    }

    if (path === "/users/search" && method === "GET") {
      const searchLimit = await checkRateLimit(env.DB, `search:${me}`, 60);
      if (!searchLimit.allowed) return rateLimited(request, env, searchLimit);
      // People-picker endpoint (New Message sheet, add-member).
      // AI bots ARE included when the query matches their username
      // or display name (they are real DM/group members); only
      // test-pattern throwaway accounts are excluded.
      const rawQ = (url.searchParams.get("q") ?? "").trim().toLowerCase();
      const q = rawQ.replace(/([%_\\])/g, "\\$1");
      if (q.length < 1) return json(request, env, { users: [] });
      const like = `%${q}%`;
      const results = await searchUsers(
        env, like, me, "(username = ?) DESC, is_bot ASC, username", [rawQ]);
      return json(request, env, {
        users: results.map((u) => ({
          ...publicUser(u, origin),
          post_count: u.post_count, follower_count: u.follower_count,
        })),
      });
    }

    // Global search: users + posts + groups/channels + hashtags.
    // Groups/channels are discoverable by title only (kind, title,
    // avatar, member count, whether I am already in); message
    // content is never searched, and a conversation I cannot join
    // from here still only exposes that metadata. Hashtags are
    // derived from captions (no tag table): a "#tag" query matches
    // captions containing it, and the response carries the tag with
    // a visible-post count so the UI can render a tag row.

    if (path === "/trending/hashtags" && method === "GET") {
      const trendingLimit = await checkRateLimit(env.DB, `trending:${me}`, 60);
      if (!trendingLimit.allowed) return rateLimited(request, env, trendingLimit);
      const since = Date.now() - 7*24*3600*1000;
      // Bounded scan: newest 200 visible captions only (private,
      // guest, test-pattern and blocked authors excluded).
      const {results} = await env.DB.prepare(
        `SELECT substr(p.caption, 1, 500) AS caption
         FROM posts p JOIN users u ON u.id = p.author_id
         WHERE p.kind != 'story' AND p.created_at > ?
           AND ${publishedSql("p")} AND ${visibleAuthorSql()}
           AND (u.is_private = 0 OR p.author_id = ?)
           AND NOT EXISTS (SELECT 1 FROM blocks tb
             WHERE (tb.blocker_id = ? AND tb.blocked_id = p.author_id)
                OR (tb.blocker_id = p.author_id AND tb.blocked_id = ?))
         ORDER BY p.created_at DESC LIMIT 200`,
      ).bind(since, me, me, me).all<{ caption: string }>();
      const counts=new Map<string,number>();
      for(const r of results) for(const m of String(r.caption||"").toLowerCase().matchAll(/#([a-z0-9_\u0600-\u06ff]{1,64})/g)) counts.set(m[1],(counts.get(m[1])||0)+1);
      return json(request, env, {hashtags:[...counts].map(([tag,post_count])=>({tag,post_count})).sort((a,b)=>b.post_count-a.post_count).slice(0,20)});
    }
    if (path === "/suggestions" && method === "GET") {
      const suggestionsLimit = await checkRateLimit(env.DB, `suggestions:${me}`, 60);
      if (!suggestionsLimit.allowed) return rateLimited(request, env, suggestionsLimit);
      const {results:users} = await env.DB.prepare(
        `SELECT id,username,display_name,bio,avatar_key,is_bot,is_private,public_key,created_at,bio_links,cover_key,pronouns,gender,ai_generated_label,is_professional
         FROM users
         WHERE id != ? AND COALESCE(is_guest,0) = 0
           AND (is_bot = 1 OR NOT ${testUsernameSql("username")})
           AND NOT EXISTS (SELECT 1 FROM follows sf
             WHERE sf.follower_id = ? AND sf.followee_id = users.id)
           AND NOT EXISTS (SELECT 1 FROM blocks sb
             WHERE (sb.blocker_id = ? AND sb.blocked_id = users.id)
                OR (sb.blocker_id = users.id AND sb.blocked_id = ?))
         ORDER BY is_bot DESC, created_at DESC LIMIT 10`,
      ).bind(me, me, me, me).all<UserRow>().catch(()=>({results:[] as UserRow[]}));
      // Member counts only for the newest 50 candidate groups,
      // not every group/channel in the table.
      const {results:groups} = await env.DB.prepare(
        `SELECT c.id,c.kind,c.title,c.avatar_key,
                (SELECT COUNT(*) FROM participants pp WHERE pp.conversation_id=c.id) AS member_count
         FROM (SELECT id,kind,title,avatar_key,created_at FROM conversations
               WHERE kind IN ('group','channel')
               ORDER BY created_at DESC LIMIT 50) c
         WHERE NOT EXISTS(SELECT 1 FROM participants pm WHERE pm.conversation_id=c.id AND pm.user_id=?)
         ORDER BY member_count DESC LIMIT 10`,
      ).bind(me).all<any>();
      return json(request, env, {users:users.map(u=>publicUser(u,origin)), groups:groups.map((g:any)=>({...g,avatar_url:mediaUrl(origin,g.avatar_key??null)}))});
    }
    if (path === "/me/collections" && method === "GET") {
      const {results} = await env.DB.prepare(
        "SELECT c.*,(SELECT COUNT(*) FROM save_collection_items i WHERE i.collection_id=c.id) AS item_count FROM save_collections c WHERE user_id=? ORDER BY created_at DESC LIMIT 100",
      ).bind(me).all<any>();
      return json(request, env, {collections:results});
    }
    if (path === "/me/collections" && method === "POST") {
      const collLimit = await checkRateLimit(env.DB, `collections:${me}`, 30);
      if (!collLimit.allowed) return rateLimited(request, env, collLimit);
      const body=await readJson(request);
      const name=typeof body?.name === "string" ? body.name.trim() : "";
      if(!name || name.length > 60) return error(request,env,400,"bad_name","name must be 1-60 characters.");
      const count = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM save_collections WHERE user_id = ?",
      ).bind(me).first<{ n: number }>();
      if ((count?.n ?? 0) >= 50) {
        return error(request, env, 400, "collection_limit", "At most 50 collections.");
      }
      const id=crypto.randomUUID();
      await env.DB.prepare("INSERT INTO save_collections (id,user_id,name,created_at) VALUES (?,?,?,?)").bind(id,me,name,Date.now()).run();
      return json(request,env,{collection:{id,name,item_count:0}},201);
    }
    const collMatch = path.match(/^\/me\/collections\/([^/]+)\/items$/);
    if (collMatch && method === "POST") {
      const collLimit = await checkRateLimit(env.DB, `collections:${me}`, 60);
      if (!collLimit.allowed) return rateLimited(request, env, collLimit);
      const body=await readJson(request);
      const collectionId = decodeURIComponent(collMatch[1]);
      const own=await env.DB.prepare("SELECT id FROM save_collections WHERE id=? AND user_id=?").bind(collectionId,me).first();
      if(!own) return error(request,env,404,"not_found","Collection not found.");
      const postId = typeof body?.post_id === "string" ? body.post_id : "";
      if (!postId || postId.length > 128) {
        return error(request, env, 400, "bad_post_id", "Send post_id.");
      }
      const post = await env.DB.prepare(
        "SELECT id, author_id, kind, created_at, publish_at, archived_at, deleted_at FROM posts WHERE id = ?",
      ).bind(postId).first<{ id: string; author_id: string; kind: string; created_at: number; publish_at: number | null }>();
      if (!post || isExpiredStory(post.kind, post.created_at) ||
          isScheduledPost(post.publish_at) ||
          !(await canViewAuthor(env, post.author_id, me))) {
        return error(request, env, 404, "not_found", "No such post.");
      }
      const itemCount = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM save_collection_items WHERE collection_id = ?",
      ).bind(collectionId).first<{ n: number }>();
      const existingItem = await env.DB.prepare(
        "SELECT 1 AS ok FROM save_collection_items WHERE collection_id = ? AND post_id = ?",
      ).bind(collectionId, postId).first();
      if (!existingItem && (itemCount?.n ?? 0) >= 500) {
        return error(request, env, 400, "collection_full", "A collection holds at most 500 posts.");
      }
      await env.DB.prepare("INSERT OR IGNORE INTO save_collection_items (collection_id,post_id,created_at) VALUES (?,?,?)").bind(collectionId,postId,Date.now()).run();
      return json(request,env,{ok:true});
    }
    const pollMatch = path.match(/^\/posts\/([^/]+)\/poll(?:\/vote)?$/);
    if (pollMatch && (method==="GET"||method==="POST")) {
      const pollLimit = await checkRateLimit(
        env.DB, `poll:${me}`, method === "POST" ? 60 : 120);
      if (!pollLimit.allowed) return rateLimited(request, env, pollLimit);
      const postId = decodeURIComponent(pollMatch[1]);
      // Gates: post exists, published, story not expired, viewer
      // may see the author (private/block). A poll on a hidden
      // post is itself hidden.
      const post = await env.DB.prepare(
        "SELECT id, author_id, kind, created_at, publish_at, archived_at, deleted_at FROM posts WHERE id = ?",
      ).bind(postId).first<{ id: string; author_id: string; kind: string; created_at: number; publish_at: number | null }>();
      if (!post || isExpiredStory(post.kind, post.created_at) ||
          isScheduledPost(post.publish_at) ||
          !(await canViewAuthor(env, post.author_id, me))) {
        return error(request, env, 404, "not_found", "No such post.");
      }
      const poll:any=await env.DB.prepare("SELECT * FROM polls WHERE post_id=?").bind(postId).first();
      if(!poll) return error(request,env,404,"not_found","No poll on this post.");
      if(method==="POST"){
        if (poll.ends_at !== null && poll.ends_at !== undefined &&
            poll.ends_at <= Date.now()) {
          return error(request, env, 410, "poll_ended", "This poll has ended.");
        }
        const body=await readJson(request);
        const optionId = typeof body?.option_id === "string" ? body.option_id : "";
        // The option must belong to THIS poll.
        const option = optionId ? await env.DB.prepare(
          "SELECT id FROM poll_options WHERE id = ? AND poll_id = ?",
        ).bind(optionId, poll.id).first() : null;
        if (!option) {
          return error(request, env, 400, "bad_option", "option_id must be an option of this poll.");
        }
        await env.DB.prepare("INSERT INTO poll_votes (poll_id,user_id,option_id,created_at) VALUES (?,?,?,?) ON CONFLICT(poll_id,user_id) DO UPDATE SET option_id=excluded.option_id").bind(poll.id,me,optionId,Date.now()).run();
      }
      const {results:opts}=await env.DB.prepare("SELECT o.id,o.label,(SELECT COUNT(*) FROM poll_votes v WHERE v.option_id=o.id) AS votes FROM poll_options o WHERE poll_id=? ORDER BY position LIMIT 10").bind(poll.id).all<any>();
      const mine:any=await env.DB.prepare("SELECT option_id FROM poll_votes WHERE poll_id=? AND user_id=?").bind(poll.id,me).first();
      return json(request,env,{poll:{...poll,options:opts,my_option_id:mine?.option_id??null}});
    }
    if (path === "/me/upgrade-guest" && method === "POST") {
      const upgradeLimit = await checkRateLimit(env.DB, `upgrade_guest:${me}`, 5);
      if (!upgradeLimit.allowed) return rateLimited(request, env, upgradeLimit);
      const body=await readJson(request);
      const row:any=await env.DB.prepare("SELECT is_guest FROM users WHERE id=?").bind(me).first();
      if(!row?.is_guest) return error(request,env,400,"not_guest","Only guest accounts can upgrade.");
      const username=String(body?.username||"").trim().toLowerCase().replace(/^@/, "");
      const password=typeof body?.password === "string" ? body.password : "";
      if(!validUsername(username)) return error(request,env,400,"bad_username","Choose a username 5-24 chars: a-z, 0-9, underscore.");
      if(username.length < 5) return error(request,env,403,"username_premium","Usernames under 5 characters are premium and will be available to buy later.");
      if(isReservedGuestUsername(username) || isReservedUsername(username)) return error(request,env,400,"reserved_username","That username is reserved.");
      if(!validPassword(password)) return error(request,env,400,"bad_password","Password must be 8-128 characters.");
      const taken=await env.DB.prepare("SELECT id FROM users WHERE username=? AND id!=?").bind(username,me).first();
      if(taken) return error(request,env,409,"username_taken","Username taken.");
      const hashed=await hashPassword(password);
      const recoveryCode=generateRecoveryCode();
      const recoveryCodeHash=await hashRecoveryCode(username, normalizeRecoveryCode(recoveryCode)!);
      await env.DB.prepare("UPDATE users SET username=?,display_name=?,password_hash=?,password_salt=?,password_iterations=?,recovery_code_hash=?,is_guest=0,guest_expires_at=NULL WHERE id=?").bind(username,username,hashed.hash,hashed.salt,hashed.iterations,recoveryCodeHash,me).run();
      invalidateAuthCache(me);
      return json(request,env,{ok:true,username,recovery_code:recoveryCode});
    }
    if (path === "/search" && method === "GET") {
      const searchLimit = await checkRateLimit(env.DB, `search:${me}`, 60);
      if (!searchLimit.allowed) return rateLimited(request, env, searchLimit);
      const rawQ = (url.searchParams.get("q") ?? "").trim().toLowerCase();
      if (rawQ.length < 1) {
        return json(request, env, {
          users: [], posts: [], groups: [], channels: [], hashtags: [],
        });
      }
      const hashtag = rawQ.replace(/^#+/, "");
      const isHashtagQuery = rawQ.startsWith("#") &&
        /^[a-z0-9_\u0600-\u06ff]{1,64}$/.test(hashtag);
      const q = rawQ.replace(/([%_\\])/g, "\\$1");
      const like = `%${q}%`;
      // Global search keeps AI bots discoverable, but test-pattern
      // throwaways (and their posts) never surface here either.
      const userRows = isHashtagQuery ? [] : await searchUsers(
        env, like, me, "is_bot DESC, username", []);
      await purgeExpiredStories(env);
      const posts = isHashtagQuery
        ? await fetchPosts(
            env, origin, me,
            `LOWER(p.caption) LIKE ? ESCAPE '\\' AND p.kind != 'story' AND ${visibleAuthorSql()}`,
            [`%#${hashtag.replace(/([%_\\])/g, "\\$1")}%`], 20,
          )
        : await fetchPosts(
            env, origin, me,
            `(LOWER(p.caption) LIKE ? ESCAPE '\\' OR u.username LIKE ? ESCAPE '\\' OR LOWER(u.display_name) LIKE ? ESCAPE '\\') AND p.kind != 'story' AND ${visibleAuthorSql()}`,
            [like, like, like], 20,
          );
      const { results: convRows } = isHashtagQuery
        ? { results: [] as Array<Record<string, unknown>> }
        : await env.DB.prepare(
            `SELECT c.id AS conversation_id, c.kind, c.title, c.avatar_key,
                    c.owner_id, c.created_at,
                    (SELECT COUNT(*) FROM participants pp
                     WHERE pp.conversation_id = c.id) AS member_count,
                    EXISTS(SELECT 1 FROM participants pm
                     WHERE pm.conversation_id = c.id AND pm.user_id = ?) AS joined
             FROM conversations c
             WHERE c.kind IN ('group', 'channel')
               AND LOWER(c.title) LIKE ? ESCAPE '\\'
             ORDER BY joined DESC, member_count DESC, c.created_at DESC
             LIMIT 20`,
          ).bind(me, like).all<Record<string, unknown>>();
      const serializeConv = (r: Record<string, unknown>) => ({
        conversation_id: r.conversation_id,
        kind: r.kind,
        title: r.title,
        avatar_key: r.avatar_key ?? null,
        avatar_url: mediaUrl(origin, (r.avatar_key as string | null) ?? null),
        owner_id: r.owner_id ?? null,
        member_count: r.member_count ?? 0,
        joined: r.joined === 1,
        created_at: r.created_at,
      });
      // Hashtag rows: the queried tag (when #-prefixed) plus tags
      // found in the matched captions, each with a count over
      // posts visible to me (private authors I do not follow and
      // test-pattern authors excluded, same gate as fetchPosts).
      const tagCandidates = new Set<string>();
      if (isHashtagQuery) tagCandidates.add(hashtag);
      for (const post of posts) {
        for (const match of (post.caption ?? "").toLowerCase()
            .matchAll(/#([a-z0-9_\u0600-\u06ff]{1,64})/g)) {
          if (match[1].includes(hashtag) || hashtag.includes(match[1])) {
            tagCandidates.add(match[1]);
          }
        }
      }
      const hashtags: Array<{ tag: string; post_count: number }> = [];
      for (const tag of [...tagCandidates].slice(0, 5)) {
        const countRow = await env.DB.prepare(
          `SELECT COUNT(*) AS n FROM (
             SELECT 1 FROM posts p JOIN users u ON u.id = p.author_id
             WHERE LOWER(p.caption) LIKE ? ESCAPE '\\' AND p.kind != 'story'
               AND ${publishedSql("p")} AND ${visibleAuthorSql()}
               AND (u.is_private = 0 OR p.author_id = ? OR EXISTS (
                 SELECT 1 FROM follows pf
                 WHERE pf.follower_id = ? AND pf.followee_id = p.author_id))
               AND NOT EXISTS (SELECT 1 FROM blocks hb
                 WHERE (hb.blocker_id = ? AND hb.blocked_id = p.author_id)
                    OR (hb.blocker_id = p.author_id AND hb.blocked_id = ?))
             LIMIT 1000)`,
        ).bind(`%#${tag.replace(/([%_\\])/g, "\\$1")}%`, me, me, me, me)
          .first<{ n: number }>().catch(() => null);
        if (countRow && countRow.n > 0) {
          hashtags.push({ tag, post_count: countRow.n });
        }
      }
      hashtags.sort((a, b) => b.post_count - a.post_count);
      return json(request, env, {
        users: userRows.map((u) => ({
          ...publicUser(u, origin),
          post_count: u.post_count, follower_count: u.follower_count,
        })),
        posts,
        groups: convRows.filter((r) => r.kind === "group").map(serializeConv),
        channels: convRows.filter((r) => r.kind === "channel").map(serializeConv),
        hashtags,
      });
    }

    // Link preview (Open Graph unfurl). Authenticated + rate
    // limited; src/linkpreview.ts gates every hop against SSRF
    // (private/loopback/link-local hosts, non-default ports,
    // credentials, redirect bounces), caps time and body size,
    // and returns parsed metadata only -- never the raw page.
    // Any failure is one honest {preview: null}.
    if (path === "/link-preview" && method === "GET") {
      const previewLimit = await checkRateLimit(env.DB, `link_preview:${me}`, 30);
      if (!previewLimit.allowed) return rateLimited(request, env, previewLimit);
      const preview = await fetchLinkPreview(url.searchParams.get("url"));
      return json(request, env, { preview });
    }

    const userActionMatch = path.match(/^\/users\/([^/]+)\/(block|report)$/);
    if (userActionMatch && method === "POST") {
      const username = decodeURIComponent(userActionMatch[1]).toLowerCase();
      const target = await env.DB.prepare(
        "SELECT id, username, display_name, bio, avatar_key, is_bot, is_private, public_key, created_at FROM users WHERE username = ?",
      ).bind(username).first<UserRow>();
      if (!target) return error(request, env, 404, "not_found", "No such user.");
      if (target.id === me) {
        return error(request, env, 400, "self_action", "You cannot block or report yourself.");
      }
      if (userActionMatch[2] === "block") {
        const existing = await env.DB.prepare(
          "SELECT 1 AS ok FROM blocks WHERE blocker_id = ? AND blocked_id = ?",
        ).bind(me, target.id).first();
        if (existing) {
          await env.DB.prepare("DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?")
            .bind(me, target.id).run();
          return json(request, env, { blocked: false, username: target.username });
        }
        await env.DB.batch([
          env.DB.prepare(
            "INSERT OR IGNORE INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)",
          ).bind(me, target.id, Date.now()),
          // Blocking severs follows in both directions (a blocked
          // follower must not keep private-account access).
          env.DB.prepare(
            "DELETE FROM follows WHERE (follower_id = ? AND followee_id = ?) OR (follower_id = ? AND followee_id = ?)",
          ).bind(me, target.id, target.id, me),
          // Blocking also clears their unread notifications from
          // my list; the badge must not keep pointing at them.
          env.DB.prepare(
            "DELETE FROM notifications WHERE user_id = ? AND actor_id = ? AND read_at IS NULL",
          ).bind(me, target.id),
        ]);
        return json(request, env, { blocked: true, username: target.username });
      }
      // Report (migration 0023): optionally names WHAT is reported
      // -- {kind: "message"|"post"|"conversation", conversation_id,
      // message_id, post_id} -- with a server-derived context
      // snapshot. E2E honesty: for an encrypted DM (enc=1) the
      // context is metadata only (enc flag, kind, timestamps). The
      // server has no plaintext to attach, and it does not attach
      // the ciphertext either; a client-sent "plaintext" field is
      // never accepted or stored, so reporting cannot become a
      // side channel that uploads decrypted DM content. Plaintext
      // surfaces (group/channel message, post caption) snapshot an
      // excerpt, which the server already holds. No screenshot or
      // other client-supplied evidence is accepted or stored: the
      // only body fields read are reason/kind and the ids, and the
      // context column is built here, server-side. The reporter must
      // actually be able to see the thing reported (participant /
      // can-view-author), so reports cannot probe private content.
      const reportLimit = await checkRateLimit(env.DB, `report:${me}`, 20);
      if (!reportLimit.allowed) return rateLimited(request, env, reportLimit);
      const body = await readJson(request);
      const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0, 500) : "";
      const kindRaw = typeof body?.kind === "string" ? body.kind : "user";
      if (!["user", "message", "post", "conversation"].includes(kindRaw)) {
        return error(request, env, 400, "bad_kind",
          "kind must be user, message, post or conversation.");
      }
      const kind = kindRaw as "user" | "message" | "post" | "conversation";
      const idField = (value: unknown): string | null =>
        typeof value === "string" && value.length > 0 && value.length <= 128
          ? value : null;
      let conversationId = idField(body?.conversation_id);
      let messageId = idField(body?.message_id);
      let postId = idField(body?.post_id);
      let context: Record<string, unknown> = { kind };
      if (kind === "message") {
        if (!messageId) {
          return error(request, env, 400, "bad_message_id",
            "message_id is required for a message report.");
        }
        const msg = await env.DB.prepare(
          `SELECT m.id, m.conversation_id, m.sender_id, m.kind, m.enc,
                  m.body, m.created_at, m.deleted_at, c.kind AS conv_kind
           FROM messages m JOIN conversations c ON c.id = m.conversation_id
           WHERE m.id = ?`,
        ).bind(messageId).first<{
          id: string; conversation_id: string; sender_id: string;
          kind: string; enc: number; body: string; created_at: number;
          deleted_at: number | null; conv_kind: string;
        }>();
        const participant = msg ? await env.DB.prepare(
          "SELECT 1 AS ok FROM participants WHERE conversation_id = ? AND user_id = ?",
        ).bind(msg.conversation_id, me).first() : null;
        if (!msg || !participant || msg.sender_id !== target.id) {
          return error(request, env, 404, "not_found", "No such message.");
        }
        conversationId = msg.conversation_id;
        context = {
          kind, conversation_kind: msg.conv_kind,
          message_kind: msg.kind, encrypted: msg.enc === 1,
          message_created_at: msg.created_at,
          deleted: msg.deleted_at !== null,
          // Plaintext only where the server already holds it
          // (group/channel/legacy); enc=1 gets no body at all.
          ...(msg.enc === 1
            ? { body: null, note: "End-to-end encrypted: metadata only, no plaintext exists server-side." }
            : { body: excerpt(msg.body) }),
        };
      } else if (kind === "post") {
        if (!postId) {
          return error(request, env, 400, "bad_post_id",
            "post_id is required for a post report.");
        }
        const post = await env.DB.prepare(
          "SELECT id, author_id, kind, caption, created_at, publish_at FROM posts WHERE id = ?",
        ).bind(postId).first<{
          id: string; author_id: string; kind: string;
          caption: string; created_at: number; publish_at: number | null;
        }>();
        // A not-yet-due scheduled post is not reportable by anyone
        // else: it is not public yet, and its caption must not be
        // snapshotted into a report before it publishes.
        if (!post || post.author_id !== target.id ||
            isScheduledPost(post.publish_at) ||
            !(await canViewAuthor(env, post.author_id, me))) {
          return error(request, env, 404, "not_found", "No such post.");
        }
        conversationId = null; messageId = null;
        context = {
          kind, post_kind: post.kind, caption: excerpt(post.caption),
          post_created_at: post.created_at,
        };
      } else if (kind === "conversation") {
        if (!conversationId) {
          return error(request, env, 400, "bad_conversation_id",
            "conversation_id is required for a conversation report.");
        }
        const conv = await env.DB.prepare(
          `SELECT c.id, c.kind, c.title, c.owner_id FROM conversations c
           JOIN participants p ON p.conversation_id = c.id AND p.user_id = ?
           WHERE c.id = ?`,
        ).bind(me, conversationId).first<{
          id: string; kind: string; title: string | null;
          owner_id: string | null;
        }>();
        if (!conv || conv.kind === "saved") {
          return error(request, env, 404, "not_found", "No such conversation.");
        }
        messageId = null; postId = null;
        context = {
          kind, conversation_kind: conv.kind, title: conv.title,
          owner_is_reported: conv.owner_id === target.id,
        };
      } else {
        conversationId = null; messageId = null; postId = null;
      }
      const reportId = crypto.randomUUID();
      const contextJson = JSON.stringify(context).slice(0, 2000);
      try {
        await env.DB.prepare(
          `INSERT INTO reports (id, reporter_id, reported_id, reason, created_at,
             kind, conversation_id, message_id, post_id, context)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(reportId, me, target.id, reason, Date.now(),
          kind, conversationId, messageId, postId, contextJson).run();
      } catch (err) {
        if (isD1QuotaError(err)) return quotaError(request, env);
        // Pre-0023 schema (Worker deployed before the migration):
        // keep the report itself rather than failing the user.
        console.error("report_context_insert_failed",
          err instanceof Error ? err.message : String(err));
        await env.DB.prepare(
          "INSERT INTO reports (id, reporter_id, reported_id, reason, created_at) VALUES (?, ?, ?, ?, ?)",
        ).bind(reportId, me, target.id, reason, Date.now()).run();
      }
      return json(request, env, {
        ok: true, report_id: reportId, username: target.username, kind,
      });
    }

    // --- Contacts -----------------------------------------------------
    // DM partners, most recent conversation first. last_active_at is
    // honestly just their last sent message to me — presence is
    // room-scoped over WebSocket, there is no global last-seen.
    if (path === "/contacts" && method === "GET") {
      await purgeExpired(env);
      // One last-message lookup per DM (join on the newest message
      // id) instead of seven correlated subqueries repeating the
      // same ORDER BY ... LIMIT 1 (quota audit).
      const { results } = await env.DB.prepare(
        `SELECT u.id, u.username, u.display_name, u.bio, u.avatar_key, u.is_bot, u.is_private, u.public_key, u.created_at,
                c.id AS conversation_id, c.created_at AS conversation_created_at,
                COALESCE(pref.muted, 0) AS muted,
                lm.created_at AS last_message_at,
                (SELECT MAX(m.created_at) FROM messages m WHERE m.conversation_id = c.id AND m.sender_id = u.id) AS last_active_at,
                lm.body AS last_body, lm.kind AS last_kind,
                lm.enc AS last_enc, lm.deleted_at AS last_deleted_at,
                sp.kind AS last_shared_kind
         FROM participants p
         JOIN conversations c ON c.id = p.conversation_id AND c.kind = 'dm'
         JOIN participants p2 ON p2.conversation_id = c.id AND p2.user_id != p.user_id
         JOIN users u ON u.id = p2.user_id
         LEFT JOIN conversation_prefs pref ON pref.user_id = p.user_id AND pref.conversation_id = c.id
         LEFT JOIN messages lm ON lm.id = (
           SELECT m.id FROM messages m WHERE m.conversation_id = c.id
           ORDER BY m.created_at DESC, m.id DESC LIMIT 1)
         LEFT JOIN posts sp ON sp.id = lm.post_id AND ${publishedSql("sp")}
         WHERE p.user_id = ?
         ORDER BY COALESCE(last_message_at, c.created_at) DESC
         LIMIT 200`,
      ).bind(me).all<UserRow & {
        conversation_id: string; muted: number;
        last_message_at: number | null; last_active_at: number | null;
        last_body: string | null; last_kind: string | null;
        last_enc: number | null; last_deleted_at: number | null;
        last_shared_kind: string | null;
      }>();
      return json(request, env, {
        contacts: results.map((r) => ({
          ...publicUser(r, origin),
          conversation_id: r.conversation_id,
          muted: r.muted === 1,
          last_message_at: r.last_message_at,
          last_active_at: r.last_active_at,
          last_body: r.last_body === null ? null : previewBody({
            deleted_at: r.last_deleted_at, enc: r.last_enc,
            kind: r.last_kind, body: r.last_body,
            shared_kind: r.last_shared_kind,
          }),
          last_kind: r.last_kind,
          last_enc: r.last_enc ?? 0,
        })),
      });
    }

    // --- Media upload ---------------------------------------------------
    if (path === "/media" && method === "POST") {
      // 30 uploads/min per user: upload spam fills D1 (media is
      // chunked there until R2 is enabled).
      const uploadLimit = await checkRateLimit(env.DB, `upload:${me}`, 30);
      if (!uploadLimit.allowed) return rateLimited(request, env, uploadLimit);
      // Raw body + Content-Type + X-Filename, or multipart file field
      // (file/media/upload) — both are accepted so either client works.
      let contentType = request.headers.get("Content-Type") ?? "application/octet-stream";
      let filename = request.headers.get("X-Filename");
      const isMultipart = contentType.startsWith("multipart/form-data");
      const declared = parseInt(request.headers.get("Content-Length") ?? "", 10);
      const declaredCap = MAX_MEDIA_BYTES + (isMultipart ? 2 * 1024 * 1024 : 0);
      if (Number.isFinite(declared) && declared > declaredCap) {
        return error(request, env, 413, "too_large", "Media must be at most 25 MB.");
      }
      let bytes: ArrayBuffer;
      if (isMultipart) {
        const form = await request.formData().catch(() => null);
        const file = (form?.get("file") ?? form?.get("media") ?? form?.get("upload")) as File | string | null;
        if (!file || typeof file === "string") {
          return error(request, env, 400, "bad_upload", "Multipart field 'file' is required.");
        }
        bytes = await file.arrayBuffer();
        contentType = file.type || "application/octet-stream";
        filename = file.name || filename;
      } else {
        bytes = await request.arrayBuffer();
      }
      if (bytes.byteLength === 0) return error(request, env, 400, "empty_upload", "Empty upload.");
      if (bytes.byteLength > MAX_MEDIA_BYTES) {
        return error(request, env, 413, "too_large", "Media must be at most 25 MB.");
      }
      contentType = normalizeContentType(contentType);
      // Sniffed type wins over the declared one. Declared media
      // (image/video/audio) whose bytes sniff as something else
      // (or nothing recognizable) is rejected, so a spoofed
      // video/mp4 can never pass the reel check downstream.
      const sniffed = sniffContentType(new Uint8Array(bytes));
      // EBML is both WebM video and WebM audio (browser voice
      // notes): a declared audio/* keeps its family.
      if (sniffed === "video/webm" && contentType.startsWith("audio/")) {
        contentType = "audio/webm";
      } else if (sniffed) contentType = sniffed;
      else if (/^(image|video|audio)\//.test(contentType)) {
        return error(request, env, 400, "bad_type",
          "That file does not look like the media type it claims to be.");
      }
      if (BLOCKED_CONTENT_TYPES.has(contentType)) {
        return error(request, env, 400, "bad_type", "HTML/JS uploads are not allowed.");
      }
      const key = `users/${me}/${crypto.randomUUID()}.${extensionFor(filename, contentType)}`;
      let storage: "r2" | "d1";
      try {
        storage = await storeMedia(env, me, key, bytes, contentType, filename);
      } catch (err) {
        if (isD1QuotaError(err)) return quotaError(request, env);
        return error(request, env, 502, "storage_failed", "Could not store the upload. Please retry.");
      }
      return json(request, env, {
        key, url: mediaUrl(origin, key), size: bytes.byteLength,
        content_type: contentType, name: filename, storage,
      }, 201);
    }

    // Reel audio page data (0033) enriched (0034): owner avatar /
    // display name, source reel poster + duration, my saved state
    // and a trending flag (>=3 uses in the last 7 days).
    // /audios/:id is the original route; /reel-audios/:id aliases it.
    const audioMatch = path.match(/^\/(?:audios|reel-audios)\/([^/]+)$/);
    if (audioMatch && method === "GET") {
      const audio = await env.DB.prepare(
        `SELECT ra.id, ra.owner_id, ra.source_post_id, ra.title, ra.media_key, ra.created_at,
                u.username AS owner_username, u.display_name AS owner_display_name,
                u.avatar_key AS owner_avatar_key,
                sp.poster_key AS source_poster_key,
                sp.media_duration_ms AS source_duration_ms,
                (SELECT COUNT(*) FROM posts ap WHERE ap.audio_id = ra.id) AS use_count,
                (SELECT COUNT(*) FROM posts ap WHERE ap.audio_id = ra.id
                   AND ap.created_at > ?) AS recent_use_count,
                (SELECT COUNT(*) FROM saved_audios sa WHERE sa.audio_id = ra.id) AS save_count,
                EXISTS(SELECT 1 FROM saved_audios sa2
                       WHERE sa2.audio_id = ra.id AND sa2.user_id = ?) AS saved_by_me
         FROM reel_audios ra JOIN users u ON u.id = ra.owner_id
         LEFT JOIN posts sp ON sp.id = ra.source_post_id
         WHERE ra.id = ?`,
      ).bind(Date.now() - 7 * 24 * 60 * 60 * 1000, me,
        decodeURIComponent(audioMatch[1])).first<any>();
      if (!audio || !(await canViewAuthor(env, audio.owner_id, me))) {
        return error(request, env, 404, "not_found", "No such audio.");
      }
      const reels = await fetchPosts(env, origin, me,
        "p.audio_id = ? AND p.kind = 'reel'", [audio.id], 60);
      const sourcePosterUrl = mediaUrl(origin, audio.source_poster_key ?? null);
      return json(request, env, { audio: {
        id: audio.id, title: audio.title,
        owner_id: audio.owner_id,
        owner_username: audio.owner_username,
        owner_display_name: audio.owner_display_name,
        owner_avatar_url: mediaUrl(origin, audio.owner_avatar_key),
        source_post_id: audio.source_post_id,
        source_poster_url: sourcePosterUrl,
        poster_url: sourcePosterUrl,
        duration_ms: audio.source_duration_ms ?? null,
        media_url: mediaUrl(origin, audio.media_key),
        use_count: audio.use_count,
        recent_use_count: audio.recent_use_count ?? 0,
        trending: (audio.recent_use_count ?? 0) >= 3,
        save_count: audio.save_count ?? 0,
        saved_by_me: audio.saved_by_me === 1,
        saved: audio.saved_by_me === 1,
        created_at: audio.created_at,
      }, reels });
    }

    // Save/unsave a reel audio (0034 saved_audios): POST toggles,
    // same privacy/block gate as viewing the audio.
    const audioSaveMatch = path.match(
      /^\/(?:audios|reel-audios)\/([^/]+)\/save$/);
    if (audioSaveMatch && method === "POST") {
      const limit = await checkRateLimit(env.DB, `audio_saves:${me}`, 60);
      if (!limit.allowed) return rateLimited(request, env, limit);
      const audioId = decodeURIComponent(audioSaveMatch[1]);
      const audio = await env.DB.prepare(
        "SELECT id, owner_id FROM reel_audios WHERE id = ?",
      ).bind(audioId).first<{ id: string; owner_id: string }>();
      if (!audio || !(await canViewAuthor(env, audio.owner_id, me))) {
        return error(request, env, 404, "not_found", "No such audio.");
      }
      const existing = await env.DB.prepare(
        "SELECT 1 AS ok FROM saved_audios WHERE user_id = ? AND audio_id = ?",
      ).bind(me, audioId).first();
      if (existing) {
        await env.DB.prepare(
          "DELETE FROM saved_audios WHERE user_id = ? AND audio_id = ?",
        ).bind(me, audioId).run();
      } else {
        await env.DB.prepare(
          "INSERT OR IGNORE INTO saved_audios (user_id, audio_id, created_at) VALUES (?, ?, ?)",
        ).bind(me, audioId, Date.now()).run();
      }
      const state = await env.DB.prepare(
        `SELECT (SELECT COUNT(*) FROM saved_audios WHERE audio_id = ?) AS n,
                EXISTS(SELECT 1 FROM saved_audios
                       WHERE audio_id = ? AND user_id = ?) AS saved`,
      ).bind(audioId, audioId, me).first<{ n: number; saved: number }>();
      return json(request, env, {
        audio_id: audioId,
        saved: state?.saved === 1,
        saved_by_me: state?.saved === 1,
        save_count: state?.n ?? 0,
      });
    }

    // --- Posts ----------------------------------------------------------
    // POST /posts is idempotent when the client sends client_id
    // (migration 0017): a retry / double-submit with the same
    // client_id returns the existing post (200, deduplicated:true)
    // instead of inserting a second row. First create is 201.
    //
    // Root cause of "Server error but the post was created": this
    // handler has no notification/insights/share side effects; the
    // only post-INSERT step used to be re-reading the author row
    // (myRow) to serialize the response. If that read failed (or
    // the response was lost after the INSERT committed), the
    // top-level handler returned 500 "Server error. Please retry."
    // for a post that exists, and the retry created a duplicate.
    // Now the author is read BEFORE the insert, the 201 is built
    // from the local row (zero counts are exact for a new post),
    // enrichment of a replayed post is best-effort, and client_id
    // makes any retry safe.
    if (path === "/posts" && method === "POST") {
      const postLimit = await checkRateLimit(env.DB, `posts_create:${me}`, 30);
      if (!postLimit.allowed) return rateLimited(request, env, postLimit);
      const body = await readJson(request);
      if (!body) return error(request, env, 400, "bad_json", "Invalid JSON body.");
      let clientId: string | null = null;
      if (body.client_id !== undefined && body.client_id !== null) {
        if (!validClientId(body.client_id) || /\s/.test(body.client_id)) {
          return error(request, env, 400, "bad_client_id",
            "client_id must be 8-64 characters with no spaces.");
        }
        clientId = body.client_id;
      }
      const author = await myRow();
      if (!author) return error(request, env, 404, "not_found", "User not found.");
      // Replay of an earlier create: return that post with its
      // authoritative counts/reactions. Enrichment is best-effort:
      // if the joined read fails, the plain row still answers 200
      // instead of turning a successful create into a 500.
      const existingPostResponse = async (row: PostRow) => {
        let post: ReturnType<typeof serializePost> | null = null;
        try {
          const [full] = await fetchPosts(
            env, origin, me, "p.id = ?", [row.id], 1,
            "COALESCE(p.publish_at, p.created_at) DESC, p.id DESC",
            "", "", true,
          );
          post = full ?? null;
        } catch (err) {
          console.error("post_replay_enrich_failed",
            err instanceof Error ? err.message : String(err));
        }
        return json(request, env, {
          post: post ?? serializePost(row, author, origin),
          deduplicated: true,
        }, 200);
      };
      if (clientId) {
        const existing = await env.DB.prepare(
          "SELECT * FROM posts WHERE author_id = ? AND client_id = ?",
        ).bind(me, clientId).first<PostRow>();
        if (existing) return existingPostResponse(existing);
      }
      const kind = body.kind === undefined ? "post" : body.kind;
      if (kind !== "post" && kind !== "reel" && kind !== "story") {
        return error(request, env, 400, "bad_kind", "kind must be post, reel or story.");
      }
      const caption = typeof body.caption === "string" ? body.caption.trim() : "";
      if (caption.length > 2200) return error(request, env, 400, "bad_caption", "Caption must be at most 2200 characters.");
      const mediaKey = typeof body.media_key === "string" && body.media_key ? body.media_key : null;
      if (mediaKey && (!/^[A-Za-z0-9][A-Za-z0-9/_.\-]*$/.test(mediaKey) || mediaKey.includes(".."))) {
        return error(request, env, 400, "bad_media_key", "media_key must be a key returned by POST /media.");
      }
      if ((kind === "reel" || kind === "story") && !mediaKey) {
        return error(request, env, 400, "media_required", "Reels and stories need media_key.");
      }
      if (!mediaKey && !caption) {
        return error(request, env, 400, "empty_post", "Send a caption and/or media_key.");
      }
      // Optional scheduling (post/reel only): publish_at is epoch ms
      // or an ISO date string. A past time publishes immediately; a
      // future time hides the post everywhere until it is due.
      const nowMs = Date.now();
      let publishAt = nowMs;
      if (body.publish_at !== undefined && body.publish_at !== null) {
        const parsed = typeof body.publish_at === "number"
          ? body.publish_at
          : typeof body.publish_at === "string"
            ? (/^\d+$/.test(body.publish_at.trim())
                ? Number(body.publish_at.trim())
                : Date.parse(body.publish_at))
            : NaN;
        if (!Number.isFinite(parsed) || parsed <= 0) {
          return error(request, env, 400, "bad_publish_at", "publish_at must be epoch milliseconds or an ISO date string.");
        }
        if (kind === "story" && parsed > nowMs) {
          return error(request, env, 400, "bad_publish_at", "Stories cannot be scheduled; schedule a post or reel instead.");
        }
        if (parsed > nowMs + MAX_SCHEDULE_AHEAD_MS) {
          return error(request, env, 400, "bad_publish_at", "publish_at can be at most one year ahead.");
        }
        publishAt = Math.max(Math.round(parsed), nowMs);
      }
      // The stored media type is the authority, never the client's
      // claim (audit-6: a photo was accepted as a reel). Look it up
      // whenever media is attached and validate kind against it.
      let mediaType: string | null = null;
      if (mediaKey) {
        const mediaObject = await env.DB.prepare(
          "SELECT content_type, owner_id FROM media_objects WHERE key = ?")
          .bind(mediaKey).first<{ content_type: string; owner_id: string }>()
          .catch(() => null);
        // Only media I uploaded may be attached to my post.
        mediaType = mediaObject?.owner_id === me
          ? mediaObject.content_type : null;
        if (!mediaType) {
          return error(request, env, 400, "bad_media_key",
            "media_key must be a key returned by POST /media.");
        }
        if (!mediaType.startsWith("image/") && !mediaType.startsWith("video/")) {
          return error(request, env, 400, "bad_media_type",
            "Posts, reels and stories need an image or a video.");
        }
        if (kind === "reel" && !mediaType.startsWith("video/")) {
          return error(request, env, 400, "reel_needs_video",
            "That is a photo, and reels need a video. Publish it as a post instead.");
        }
      }
      // Optional client-captured poster frame for reels (the
      // Worker cannot decode video; the client grabs a frame and
      // uploads it as an image via POST /media first). Validated
      // as an existing image media object, like media_key.
      let posterKey: string | null = null;
      if (typeof body.poster_key === "string" && body.poster_key) {
        if (!/^[A-Za-z0-9][A-Za-z0-9/_.-]*$/.test(body.poster_key) ||
            body.poster_key.includes("..")) {
          return error(request, env, 400, "bad_poster_key",
            "poster_key must be a key returned by POST /media.");
        }
        const posterType = await env.DB.prepare(
          "SELECT content_type, owner_id FROM media_objects WHERE key = ?",
        ).bind(body.poster_key).first<{ content_type: string; owner_id: string }>()
          .then((o) => (o?.owner_id === me ? o.content_type : null))
          .catch(() => null);
        if (!posterType?.startsWith("image/")) {
          return error(request, env, 400, "bad_poster_key",
            "poster_key must be an uploaded image.");
        }
        posterKey = body.poster_key;
      }
      // Adaptive variants (0034): optional client-transcoded
      // 360p/720p copies of the same video, uploaded via POST
      // /media first. Each must be an existing VIDEO media object
      // owned by me, distinct from the original and each other;
      // variants only make sense on a video post. Duration is the
      // client-probed source length (the Worker cannot decode).
      let media360Key: string | null = null;
      let media720Key: string | null = null;
      let mediaDurationMs: number | null = null;
      for (const [field, assign] of [
        ["media_360_key", (k: string) => { media360Key = k; }],
        ["media_720_key", (k: string) => { media720Key = k; }],
      ] as Array<[string, (k: string) => void]>) {
        const raw = body[field];
        if (raw === undefined || raw === null) continue;
        if (typeof raw !== "string" || !raw ||
            !/^[A-Za-z0-9][A-Za-z0-9/_.-]*$/.test(raw) ||
            raw.includes("..") || raw === mediaKey ||
            raw === media360Key || raw === media720Key ||
            !mediaType?.startsWith("video/")) {
          return error(request, env, 400, "bad_variant_key",
            `${field} must be a video key returned by POST /media, distinct from media_key.`);
        }
        const variant = await env.DB.prepare(
          "SELECT content_type, owner_id FROM media_objects WHERE key = ?",
        ).bind(raw).first<{ content_type: string; owner_id: string }>()
          .catch(() => null);
        if (!variant || variant.owner_id !== me ||
            !variant.content_type.startsWith("video/")) {
          return error(request, env, 400, "bad_variant_key",
            `${field} must be an uploaded video.`);
        }
        assign(raw);
      }
      if (body.media_duration_ms !== undefined &&
          body.media_duration_ms !== null) {
        const raw = body.media_duration_ms;
        if (typeof raw !== "number" || !Number.isFinite(raw) ||
            raw <= 0 || raw > 6 * 60 * 60 * 1000 ||
            !mediaType?.startsWith("video/")) {
          return error(request, env, 400, "bad_duration",
            "media_duration_ms must be a positive duration for a video post.");
        }
        mediaDurationMs = Math.round(raw);
      }
      let quotedPostId: string | null = null;
      if (body.quoted_post_id !== undefined && body.quoted_post_id !== null) {
        if (typeof body.quoted_post_id !== "string" ||
            body.quoted_post_id.length > 128) {
          return error(request, env, 400, "bad_quoted_post", "quoted_post_id must be a post id.");
        }
        const quoted = await env.DB.prepare(
          "SELECT id, author_id, kind, created_at, publish_at, archived_at, deleted_at FROM posts WHERE id = ?",
        ).bind(body.quoted_post_id).first<{
          id: string; author_id: string; kind: string;
          created_at: number; publish_at: number | null;
        }>();
        if (!quoted || isExpiredStory(quoted.kind, quoted.created_at) ||
            isScheduledPost(quoted.publish_at) ||
            !(await canViewAuthor(env, quoted.author_id, me))) {
          return error(request, env, 404, "not_found", "No such quoted post.");
        }
        quotedPostId = quoted.id;
      }
      // Poll payload validated BEFORE the post insert, so a bad
      // poll cannot leave a created post behind a 400.
      let pollInput: { question: string; options: string[]; endsAt: number | null } | null = null;
      if (body.poll !== undefined && body.poll !== null) {
        const rawPoll = body.poll as Record<string, unknown>;
        const options = Array.isArray(rawPoll.options)
          ? rawPoll.options.map((o) => typeof o === "string" ? o.trim() : "")
          : [];
        const question = typeof rawPoll.question === "string" && rawPoll.question.trim()
          ? rawPoll.question.trim() : caption;
        const endsAt = rawPoll.ends_at === undefined || rawPoll.ends_at === null
          ? null : rawPoll.ends_at;
        if (options.length < 2 || options.length > 4 ||
            options.some((o) => !o || o.length > 80) ||
            new Set(options.map((o) => o.toLowerCase())).size !== options.length ||
            !question || question.length > 200 ||
            (endsAt !== null && (typeof endsAt !== "number" ||
              !Number.isFinite(endsAt) || endsAt <= nowMs ||
              endsAt > nowMs + 30 * 24 * 60 * 60 * 1000))) {
          return error(request, env, 400, "bad_poll",
            "poll needs a question (<=200 chars), 2-4 unique options (<=80 chars) and ends_at within 30 days.");
        }
        pollInput = { question, options, endsAt: endsAt as number | null };
      }
      // Reusable audio (0033): attach another reel's original
      // sound to a new reel, replace or mix. Privacy/block gate
      // on the audio owner, same as viewing their content.
      let audioId: string | null = null;
      let audioMode = "original";
      let audioVolume = 100;
      let audioTitle: string | null = null;
      let audioOwnerUsername: string | null = null;
      let audioMediaKey: string | null = null;
      if (body.audio_id !== undefined && body.audio_id !== null) {
        if ((kind !== "reel" && kind !== "story") || typeof body.audio_id !== "string" || body.audio_id.length > 128) {
          return error(request, env, 400, "bad_audio", "audio_id is only for reels and stories.");
        }
        const mode = body.audio_mode ?? "replace";
        if (mode !== "replace" && mode !== "mix") {
          return error(request, env, 400, "bad_audio_mode", "audio_mode must be replace or mix.");
        }
        const vol = body.audio_volume ?? 100;
        if (typeof vol !== "number" || !Number.isFinite(vol) || vol < 0 || vol > 100) {
          return error(request, env, 400, "bad_audio_volume", "audio_volume must be 0-100.");
        }
        const audio = await env.DB.prepare(
          `SELECT ra.id, ra.owner_id, ra.title, ra.media_key, u.username AS owner_username
           FROM reel_audios ra JOIN users u ON u.id = ra.owner_id WHERE ra.id = ?`,
        ).bind(body.audio_id).first<{id:string;owner_id:string;title:string;media_key:string;owner_username:string}>();
        if (!audio || !(await canViewAuthor(env, audio.owner_id, me))) {
          return error(request, env, 404, "not_found", "No such audio.");
        }
        audioId = audio.id; audioMode = mode; audioVolume = Math.round(vol);
        audioTitle = audio.title; audioOwnerUsername = audio.owner_username;
        audioMediaKey = audio.media_key;
      }
      const post: PostRow = {
        id: crypto.randomUUID(), author_id: me, kind, caption,
        media_key: mediaKey, media_type: mediaType, created_at: nowMs,
        publish_at: publishAt, views: 0, external_share_count: 0,
        client_id: clientId, poster_key: posterKey,
        media_360_key: media360Key, media_720_key: media720Key,
        media_duration_ms: mediaDurationMs,
        quoted_post_id: quotedPostId,
        audio_id: audioId, audio_mode: audioMode, audio_volume: audioVolume,
        audio_title: audioTitle, audio_owner_username: audioOwnerUsername,
        audio_media_key: audioMediaKey, audio_use_count: audioId ? 2 : undefined,
      };
      try {
        await env.DB.prepare(
          "INSERT INTO posts (id, author_id, kind, caption, media_key, media_type, created_at, publish_at, client_id, poster_key, media_360_key, media_720_key, media_duration_ms, quoted_post_id, audio_id, audio_mode, audio_volume) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        ).bind(post.id, post.author_id, post.kind, post.caption, post.media_key, post.media_type, post.created_at, post.publish_at, post.client_id, post.poster_key, post.media_360_key, post.media_720_key, post.media_duration_ms, post.quoted_post_id, post.audio_id, post.audio_mode, post.audio_volume).run();
      } catch (err) {
        // Lost the race against a concurrent submit with the same
        // client_id (unique index), or the INSERT committed but
        // its result was lost: if the row is there, this request
        // is a replay, not an error. Anything else rethrows --
        // no row, honest 500.
        if (clientId) {
          const existing = await env.DB.prepare(
            "SELECT * FROM posts WHERE author_id = ? AND client_id = ?",
          ).bind(me, clientId).first<PostRow>().catch(() => null);
          if (existing) return existingPostResponse(existing);
        }
        throw err;
      }
      if (kind === "reel" && mediaKey && !audioId) {
        const ownAudioId = `aud_${post.id}`;
        await env.DB.batch([
          env.DB.prepare("INSERT OR IGNORE INTO reel_audios (id, owner_id, source_post_id, title, media_key, created_at) VALUES (?, ?, ?, 'Original audio', ?, ?)")
            .bind(ownAudioId, me, post.id, mediaKey, nowMs),
          env.DB.prepare("UPDATE posts SET audio_id = ? WHERE id = ?").bind(ownAudioId, post.id),
        ]).catch(() => {});
        post.audio_id = ownAudioId; post.audio_title = "Original audio";
        post.audio_owner_username = author.username;
        post.audio_media_key = mediaKey; post.audio_use_count = 1;
      }
      // No post-insert reads: the author was fetched above and a
      // new post's counts/reactions are exactly zero/empty, so
      // nothing after the INSERT can turn success into a 500.
      let poll:any=null;
      if (pollInput) {
        const pid=crypto.randomUUID();
        const statements = [
          env.DB.prepare("INSERT INTO polls (id,post_id,question,ends_at,created_at) VALUES (?,?,?,?,?)")
            .bind(pid, post.id, pollInput.question, pollInput.endsAt, nowMs),
        ];
        poll={id:pid,post_id:post.id,question:pollInput.question,ends_at:pollInput.endsAt,options:[]};
        for(let i=0;i<pollInput.options.length;i++){
          const oid=crypto.randomUUID();
          statements.push(env.DB.prepare("INSERT INTO poll_options (id,poll_id,label,position) VALUES (?,?,?,?)").bind(oid,pid,pollInput.options[i],i));
          poll.options.push({id:oid,label:pollInput.options[i],votes:0});
        }
        await env.DB.batch(statements);
      }
      return json(request, env, {
        post: serializePost(post, author, origin), poll, deduplicated: false,
      }, 201);
    }

    if (path === "/posts" && method === "GET") {
      const kind = url.searchParams.get("kind");
      if (kind !== null && kind !== "post" && kind !== "reel" && kind !== "story") {
        return error(request, env, 400, "bad_kind", "kind must be post, reel or story.");
      }
      const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") ?? "30", 10) || 30, 1), 100);
      const before = parseInt(url.searchParams.get("before") ?? "", 10);
      // sort=newest (default, cursor-paginated as before) or
      // sort=top: most-liked first, then most-viewed, then newest.
      // Top is a ranking, not a timeline, so the before/before_id
      // cursor does not apply (next_before reads null); the counts
      // are index-backed subqueries evaluated per candidate, which
      // is why top still honours the same limit cap.
      const sort = url.searchParams.get("sort") ?? "newest";
      if (sort !== "newest" && sort !== "top") {
        return error(request, env, 400, "bad_sort",
          "sort must be newest or top.");
      }
      if (sort === "top") {
        const topLimit = await checkRateLimit(env.DB, `posts_top:${me}`, 30);
        if (!topLimit.allowed) return rateLimited(request, env, topLimit);
      }
      await purgeExpiredStories(env);
      // Explore/feed/reels/story tray: test-pattern authors never
      // surface (bots stay). No kind excludes stories; kind=story
      // is the story tray and only returns stories under 24h old.
      const clauses: string[] = [visibleAuthorSql()];
      const binds: unknown[] = [];
      // scope=following: only authors I follow (real follows, not
      // DM contacts). Own posts included so the tab is never
      // mysteriously missing my own new post.
      const scope = url.searchParams.get("scope");
      if (scope === "following") {
        clauses.push(`(p.author_id = ? OR EXISTS (
          SELECT 1 FROM follows ff
          WHERE ff.follower_id = ? AND ff.followee_id = p.author_id))`);
        binds.push(me, me);
      } else if (scope === "favorites") {
        // Favorite authors only (migration 0022); own posts
        // included, same as following.
        clauses.push(`(p.author_id = ? OR EXISTS (
          SELECT 1 FROM favorite_users fu
          WHERE fu.user_id = ? AND fu.favorite_id = p.author_id))`);
        binds.push(me, me);
      } else if (scope !== null && scope !== "all") {
        return error(request, env, 400, "bad_scope",
          "scope must be all, following or favorites.");
      }
      if (kind === "story") {
        clauses.push("p.kind = 'story'", "p.created_at > ?");
        binds.push(storyCutoff());
      } else if (kind) {
        clauses.push("p.kind = ?");
        binds.push(kind);
      } else {
        clauses.push("p.kind != 'story'");
      }
      // Cursor: ?before=<ms>&before_id=<id> (both from the previous
      // page's next_before/next_before_id). The id tie-break keeps
      // same-millisecond posts from being skipped or repeated;
      // before alone still works (legacy, tie-unsafe).
      const beforeId = url.searchParams.get("before_id") ?? "";
      if (sort === "newest" && Number.isFinite(before) && beforeId) {
        clauses.push(`(COALESCE(p.publish_at, p.created_at) < ?
          OR (COALESCE(p.publish_at, p.created_at) = ? AND p.id < ?))`);
        binds.push(before, before, beforeId);
      } else if (sort === "newest" && Number.isFinite(before)) {
        clauses.push("COALESCE(p.publish_at, p.created_at) < ?");
        binds.push(before);
      }
      if (sort === "top") {
        // Bounded scan: top ranks only the last 30 days, so the
        // like-count sort never walks the whole posts table.
        clauses.push("COALESCE(p.publish_at, p.created_at) > ?");
        binds.push(Date.now() - 30 * 24 * 60 * 60 * 1000);
      }
      const order = sort === "top"
        ? `(SELECT COUNT(*) FROM post_likes tl WHERE tl.post_id = p.id) DESC,
           p.views DESC, COALESCE(p.publish_at, p.created_at) DESC, p.id DESC`
        : undefined;
      const posts = await fetchPosts(
        env, origin, me, clauses.join(" AND "), binds,
        sort === "top" ? Math.min(limit, 50) : limit, order);
      const lastPost = sort === "newest" && posts.length === limit &&
          posts.length > 0 ? posts[posts.length - 1] : null;
      return json(request, env, {
        posts,
        sort,
        next_before: lastPost
          ? (lastPost.publish_at ?? lastPost.created_at) : null,
        next_before_id: lastPost ? lastPost.id : null,
      });
    }

    const repostMatch = path.match(/^\/posts\/([^/]+)\/repost$/);
    if (repostMatch && method === "POST") {
      // 60 toggles/min per user: notification spam needs a ceiling.
      const limit = await checkRateLimit(env.DB, `reposts:${me}`, 60);
      if (!limit.allowed) return rateLimited(request, env, limit);
      const postId = decodeURIComponent(repostMatch[1]);
      const post = await env.DB.prepare(
        `SELECT p.id, p.author_id, p.kind, p.created_at, p.publish_at,
                u.is_private AS author_is_private
         FROM posts p JOIN users u ON u.id = p.author_id WHERE p.id = ?`)
        .bind(postId).first<{ id: string; author_id: string; kind: string; created_at: number; publish_at: number | null; author_is_private: number }>();
      if (!post || isExpiredStory(post.kind, post.created_at) ||
          isScheduledPost(post.publish_at) ||
          !(await canViewAuthor(env, post.author_id, me))) {
        return error(request, env, 404, "not_found", "No such post.");
      }
      const existing = await env.DB.prepare(
        "SELECT 1 AS ok FROM reposts WHERE user_id = ? AND post_id = ?",
      ).bind(me, postId).first();
      // Private author's post: a follower may read it, but may not
      // repost it onto their own (possibly public) profile -- same
      // rule as share-to-chat (403 private_post). The author
      // reposting their own post is fine, and un-reposting an
      // existing repost always works (author went private later),
      // so only the create arm is blocked. Read surfaces also gate
      // by author privacy (fetchPosts), this stops the row existing.
      if (!existing && post.author_is_private === 1 &&
          post.author_id !== me) {
        return error(request, env, 403, "private_post",
          "Posts from a private account cannot be reposted.");
      }
      let reposted: boolean;
      if (existing) {
        await env.DB.prepare("DELETE FROM reposts WHERE user_id = ? AND post_id = ?")
          .bind(me, postId).run();
        reposted = false;
        await retractNotification(env, {
          userId: post.author_id, actorId: me, type: "repost", postId,
        });
      } else {
        // INSERT OR IGNORE: a concurrent double-tap that also saw
        // "no existing" must not 500 on the PK. The loser of the
        // race reads back reposted=true (idempotent desired
        // state) and does not re-notify.
        const res = await env.DB.prepare(
          "INSERT OR IGNORE INTO reposts (user_id, post_id, created_at) VALUES (?, ?, ?)",
        ).bind(me, postId, Date.now()).run();
        reposted = true;
        if (res.meta.changes > 0) {
          await notify(env, {
            userId: post.author_id, actorId: me, type: "repost", postId,
          });
        }
      }
      const count = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM reposts WHERE post_id = ?",
      ).bind(postId).first<{ n: number }>();
      const [full] = await fetchPosts(env, origin, me, "p.id = ?", [postId], 1);
      return json(request, env, {
        post_id: postId, reposted, repost_count: count?.n ?? 0, post: full ?? null,
      });
    }


    const likeMatch = path.match(/^\/posts\/([^/]+)\/like$/);
    if (likeMatch && method === "POST") {
      const limit = await checkRateLimit(env.DB, `likes:${me}`, 60);
      if (!limit.allowed) return rateLimited(request, env, limit);
      const postId = decodeURIComponent(likeMatch[1]);
      const post = await env.DB.prepare("SELECT id, author_id, kind, created_at, publish_at FROM posts WHERE id = ?")
        .bind(postId).first<{ id: string; author_id: string; kind: string; created_at: number; publish_at: number | null }>();
      if (!post || isExpiredStory(post.kind, post.created_at) ||
          isScheduledPost(post.publish_at) ||
          !(await canViewAuthor(env, post.author_id, me))) {
        return error(request, env, 404, "not_found", "No such post.");
      }
      const existing = await env.DB.prepare(
        "SELECT 1 AS ok FROM post_likes WHERE user_id = ? AND post_id = ?",
      ).bind(me, postId).first();
      // INSERT OR IGNORE / DELETE + changes: a concurrent toggle
      // can no longer turn this into a PK-conflict 500, and the
      // notification fires only for the request that actually
      // changed the row. The response state is then re-read from
      // the DB, so {liked, like_count} is authoritative even if
      // another toggle landed in between.
      if (existing) {
        const res = await env.DB.prepare(
          "DELETE FROM post_likes WHERE user_id = ? AND post_id = ?",
        ).bind(me, postId).run();
        if (res.meta.changes > 0) {
          await retractNotification(env, {
            userId: post.author_id, actorId: me, type: "like", postId,
          });
        }
      } else {
        const res = await env.DB.prepare(
          "INSERT OR IGNORE INTO post_likes (user_id, post_id, created_at) VALUES (?, ?, ?)",
        ).bind(me, postId, Date.now()).run();
        if (res.meta.changes > 0) {
          await notify(env, {
            userId: post.author_id, actorId: me, type: "like", postId,
          });
        }
      }
      const state = await env.DB.prepare(
        `SELECT (SELECT COUNT(*) FROM post_likes WHERE post_id = ?) AS n,
                EXISTS(SELECT 1 FROM post_likes
                       WHERE post_id = ? AND user_id = ?) AS liked`,
      ).bind(postId, postId, me).first<{ n: number; liked: number }>();
      return json(request, env, {
        post_id: postId,
        liked: state?.liked === 1,
        liked_by_me: state?.liked === 1,
        like_count: state?.n ?? 0,
      });
    }

    // Saved/bookmarked posts (migration 0019): POST
    // /posts/:id/save toggles, DELETE /posts/:id/save unsaves
    // idempotently. No notification (saving is private, Instagram
    // model). Response state is re-read from the DB, so
    // {saved, save_count} is authoritative; post objects carry
    // the same save_count/saved_by_me everywhere (postSelect).
    const saveMatch = path.match(/^\/posts\/([^/]+)\/save$/);
    if (saveMatch && (method === "POST" || method === "DELETE")) {
      const limit = await checkRateLimit(env.DB, `saves:${me}`, 60);
      if (!limit.allowed) return rateLimited(request, env, limit);
      const postId = decodeURIComponent(saveMatch[1]);
      const post = await env.DB.prepare("SELECT id, author_id, kind, created_at, publish_at FROM posts WHERE id = ?")
        .bind(postId).first<{ id: string; author_id: string; kind: string; created_at: number; publish_at: number | null }>();
      if (!post || isExpiredStory(post.kind, post.created_at) ||
          isScheduledPost(post.publish_at) ||
          !(await canViewAuthor(env, post.author_id, me))) {
        return error(request, env, 404, "not_found", "No such post.");
      }
      const existing = await env.DB.prepare(
        "SELECT 1 AS ok FROM post_saves WHERE user_id = ? AND post_id = ?",
      ).bind(me, postId).first();
      if (existing || method === "DELETE") {
        await env.DB.prepare(
          "DELETE FROM post_saves WHERE user_id = ? AND post_id = ?",
        ).bind(me, postId).run();
      } else {
        await env.DB.prepare(
          "INSERT OR IGNORE INTO post_saves (user_id, post_id, created_at) VALUES (?, ?, ?)",
        ).bind(me, postId, Date.now()).run();
      }
      const state = await env.DB.prepare(
        `SELECT (SELECT COUNT(*) FROM post_saves WHERE post_id = ?) AS n,
                EXISTS(SELECT 1 FROM post_saves
                       WHERE post_id = ? AND user_id = ?) AS saved`,
      ).bind(postId, postId, me).first<{ n: number; saved: number }>();
      const [full] = await fetchPosts(env, origin, me, "p.id = ?", [postId], 1)
        .catch(() => [undefined]);
      return json(request, env, {
        post_id: postId,
        saved: state?.saved === 1,
        saved_by_me: state?.saved === 1,
        save_count: state?.n ?? 0,
        saved_count: state?.n ?? 0,
        post: full ?? null,
      });
    }

    // Post reactions (migration 0017): POST /posts/:id/reaction
    // {reaction: "love"|"haha"|"wow"|"sad"|"angry"|null} (the
    // matching emoji is accepted too). Set semantics, not toggle:
    // sending the same reaction again keeps it (safe to retry),
    // a different one replaces it, null removes it. The heart
    // like stays separate (POST /posts/:id/like). Response carries
    // the authoritative summary + my_reaction re-read from the DB,
    // plus the full post. A new/changed reaction notifies the
    // author (type "reaction", deduped unread, respects the
    // recipient's likes pref); removing retracts the unread row.
    const reactionMatch = path.match(/^\/posts\/([^/]+)\/reaction$/);
    if (reactionMatch && method === "POST") {
      const limit = await checkRateLimit(env.DB, `post_reactions:${me}`, 60);
      if (!limit.allowed) return rateLimited(request, env, limit);
      const postId = decodeURIComponent(reactionMatch[1]);
      const body = await readJson(request);
      if (!body || !("reaction" in body)) {
        return error(request, env, 400, "bad_reaction",
          "Send {reaction: \"love\"|\"haha\"|\"wow\"|\"sad\"|\"angry\"|null}.");
      }
      const reaction = body.reaction === null
        ? null
        : normalizeReaction(body.reaction);
      if (body.reaction !== null && !reaction) {
        return error(request, env, 400, "bad_reaction",
          "reaction must be love, haha, wow, sad, angry or null (like is separate).");
      }
      const post = await env.DB.prepare("SELECT id, author_id, kind, created_at, publish_at FROM posts WHERE id = ?")
        .bind(postId).first<{ id: string; author_id: string; kind: string; created_at: number; publish_at: number | null }>();
      if (!post || isExpiredStory(post.kind, post.created_at) ||
          isScheduledPost(post.publish_at) ||
          !(await canViewAuthor(env, post.author_id, me))) {
        return error(request, env, 404, "not_found", "No such post.");
      }
      const previous = await env.DB.prepare(
        "SELECT reaction FROM post_reactions WHERE post_id = ? AND user_id = ?",
      ).bind(postId, me).first<{ reaction: string }>();
      const now = Date.now();
      if (reaction === null) {
        const res = await env.DB.prepare(
          "DELETE FROM post_reactions WHERE post_id = ? AND user_id = ?",
        ).bind(postId, me).run();
        if (res.meta.changes > 0) {
          await retractNotification(env, {
            userId: post.author_id, actorId: me, type: "reaction", postId,
          });
        }
      } else {
        await env.DB.prepare(
          `INSERT INTO post_reactions (post_id, user_id, reaction, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(post_id, user_id) DO UPDATE SET
             reaction = excluded.reaction, updated_at = excluded.updated_at`,
        ).bind(postId, me, reaction, now, now).run();
        if (previous?.reaction !== reaction) {
          await notify(env, {
            userId: post.author_id, actorId: me, type: "reaction",
            postId, reaction,
          });
        }
      }
      const { results: summaryRows } = await env.DB.prepare(
        `SELECT reaction, COUNT(*) AS count FROM post_reactions
         WHERE post_id = ? GROUP BY reaction`,
      ).bind(postId).all<{ reaction: string; count: number }>();
      const reactions = normalizeReactionSummary(
        summaryRows as PostReactionSummary[],
      );
      const mine = await env.DB.prepare(
        "SELECT reaction FROM post_reactions WHERE post_id = ? AND user_id = ?",
      ).bind(postId, me).first<{ reaction: string }>();
      const [full] = await fetchPosts(env, origin, me, "p.id = ?", [postId], 1)
        .catch(() => [undefined]);
      return json(request, env, {
        post_id: postId,
        my_reaction: normalizeReaction(mine?.reaction),
        reactions,
        reaction_count: reactions.reduce((sum, r) => sum + r.count, 0),
        post: full ?? null,
      });
    }

    // Count a view. Everyone except the author counts (honest
    // reach); the author's own view returns the current count
    // unchanged. Not deduplicated per viewer — the client decides
    // when a view is real (e.g. reel on screen).
    const viewMatch = path.match(/^\/posts\/([^/]+)\/view$/);
    if (viewMatch && method === "POST") {
      const viewLimit = await checkRateLimit(env.DB, `views:${me}`, 120);
      if (!viewLimit.allowed) return rateLimited(request, env, viewLimit);
      const postId = decodeURIComponent(viewMatch[1]);
      const perPostLimit = await checkRateLimit(
        env.DB, `view:${me}:${postId}`, 10);
      if (!perPostLimit.allowed) return rateLimited(request, env, perPostLimit);
      const post = await env.DB.prepare(
        "SELECT author_id, views, kind, created_at, publish_at FROM posts WHERE id = ?",
      ).bind(postId).first<{ author_id: string; views: number; kind: string; created_at: number; publish_at: number | null }>();
      if (!post || isExpiredStory(post.kind, post.created_at) ||
          (isScheduledPost(post.publish_at) && post.author_id !== me) ||
          !(await canViewAuthor(env, post.author_id, me))) {
        return error(request, env, 404, "not_found", "No such post.");
      }
      if (post.author_id === me) {
        return json(request, env, { post_id: postId, view_count: post.views ?? 0 });
      }
      // In-isolate dedupe: repeat views by the same viewer within
      // a minute return the current count without a write.
      const viewKey = `viewed:${me}:${postId}`;
      if (cacheGet<boolean>(viewKey)) {
        return json(request, env, { post_id: postId, view_count: post.views ?? 0 });
      }
      cacheSet(viewKey, true, 60_000);
      const updated = await env.DB.prepare(
        "UPDATE posts SET views = views + 1 WHERE id = ? RETURNING views",
      ).bind(postId).first<{ views: number }>();
      return json(request, env, { post_id: postId, view_count: updated?.views ?? (post.views ?? 0) + 1 });
    }

    // Count an external share (copy link / native share sheet).
    // In-app shares are post_share messages and are counted from
    // those rows, so clients must NOT call this for share-to-chat.
    // The author's own share does not count, like views.
    const shareMatch = path.match(/^\/posts\/([^/]+)\/share$/);
    if (shareMatch && method === "POST") {
      const limit = await checkRateLimit(env.DB, `shares:${me}`, 60);
      if (!limit.allowed) return rateLimited(request, env, limit);
      const postId = decodeURIComponent(shareMatch[1]);
      const post = await env.DB.prepare(
        "SELECT author_id, kind, created_at, publish_at FROM posts WHERE id = ?",
      ).bind(postId).first<{ author_id: string; kind: string; created_at: number; publish_at: number | null }>();
      if (!post || isExpiredStory(post.kind, post.created_at) ||
          isScheduledPost(post.publish_at) ||
          !(await canViewAuthor(env, post.author_id, me))) {
        return error(request, env, 404, "not_found", "No such post.");
      }
      if (post.author_id !== me) {
        await env.DB.prepare(
          "UPDATE posts SET external_share_count = external_share_count + 1 WHERE id = ?",
        ).bind(postId).run();
      }
      const row = await env.DB.prepare(
        `SELECT ${shareCountSql("p")} AS share_count FROM posts p WHERE p.id = ?`,
      ).bind(postId).first<{ share_count: number }>();
      return json(request, env, { post_id: postId, share_count: row?.share_count ?? 0 });
    }

    // Publish a scheduled post right now (cancel the schedule, keep
    // the post). Author-only; already-published is an idempotent ok.
    const publishMatch = path.match(/^\/posts\/([^/]+)\/publish$/);
    if (publishMatch && method === "PATCH") {
      const postId = decodeURIComponent(publishMatch[1]);
      const post = await env.DB.prepare("SELECT * FROM posts WHERE id = ?")
        .bind(postId).first<PostRow>();
      if (!post) return error(request, env, 404, "not_found", "No such post.");
      if (post.author_id !== me) {
        return error(request, env, 403, "not_yours", "Only the author can publish this post.");
      }
      if (isScheduledPost(post.publish_at)) {
        const now = Date.now();
        await env.DB.prepare("UPDATE posts SET publish_at = ? WHERE id = ?")
          .bind(now, postId).run();
        post.publish_at = now;
      }
      // Authoritative counts/reactions when the joined read works;
      // the plain row as fallback so a read hiccup after the
      // UPDATE cannot turn a successful publish into a 500.
      const [full] = await fetchPosts(
        env, origin, me, "p.id = ?", [postId], 1,
        "COALESCE(p.publish_at, p.created_at) DESC, p.id DESC", "", "", true,
      ).catch(() => [undefined]);
      if (full) return json(request, env, { ok: true, post: full });
      const author = await myRow();
      if (!author) return error(request, env, 404, "not_found", "User not found.");
      return json(request, env, { ok: true, post: serializePost(post, author, origin) });
    }

    // --- Post comments (migration 0015) -----------------------------
    // GET/POST /posts/:id/comments, DELETE
    // /posts/:id/comments/:commentId. Auth required for all three.
    // The comment author deletes their own comment; the post author
    // deletes any comment on their post. A new comment notifies the
    // post author (type 'comment', never self/bot, one row per
    // comment); deleting the comment retracts that row. Expired
    // stories and not-yet-due scheduled posts read as missing, same
    // as like/repost. A block in either direction stops commenting.
    interface CommentJoined {
      id: string; post_id: string; parent_id?: string | null; author_id: string; body: string;
      created_at: number; author_username: string;
      author_display_name: string; author_avatar_key: string | null;
      author_is_bot: number;
    }
    const serializeComment = (row: CommentJoined) => ({
      id: row.id,
      post_id: row.post_id,
      parent_id: row.parent_id ?? null,
      body: row.body,
      text: row.body,
      created_at: row.created_at,
      author_id: row.author_id,
      author_username: row.author_username,
      author_display_name: row.author_display_name,
      author_avatar_url: mediaUrl(origin, row.author_avatar_key),
      mine: row.author_id === me,
      author: {
        id: row.author_id,
        username: row.author_username,
        display_name: row.author_display_name,
        avatar_url: mediaUrl(origin, row.author_avatar_key),
        is_bot: row.author_is_bot === 1,
      },
    });
    const commentSelect = `SELECT c.id, c.post_id, c.parent_id, c.author_id, c.body, c.created_at,
                u.username AS author_username,
                u.display_name AS author_display_name,
                u.avatar_key AS author_avatar_key, u.is_bot AS author_is_bot
         FROM post_comments c JOIN users u ON u.id = c.author_id`;
    const commentablePost = async (postId: string) => {
      const post = await env.DB.prepare(
        "SELECT id, author_id, kind, created_at, publish_at, archived_at, deleted_at FROM posts WHERE id = ?",
      ).bind(postId).first<{
        id: string; author_id: string; kind: string;
        created_at: number; publish_at: number | null;
        archived_at: number | null; deleted_at: number | null;
      }>();
      if (!post || post.archived_at || post.deleted_at ||
          isExpiredStory(post.kind, post.created_at) ||
          isScheduledPost(post.publish_at)) return null;
      // Private author (0016): comments read/write 404 for
      // non-followers, same as the post itself.
      if (!(await canViewAuthor(env, post.author_id, me))) return null;
      return post;
    };
    const commentCountFor = async (postId: string) => {
      const row = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM post_comments WHERE post_id = ?",
      ).bind(postId).first<{ n: number }>();
      return row?.n ?? 0;
    };

    const commentsMatch = path.match(/^\/posts\/([^/]+)\/comments$/);
    if (commentsMatch && method === "GET") {
      const postId = decodeURIComponent(commentsMatch[1]);
      const post = await commentablePost(postId);
      if (!post) return error(request, env, 404, "not_found", "No such post.");
      const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") ?? "100", 10) || 100, 1), 100);
      const offset = Math.min(Math.max(parseInt(url.searchParams.get("offset") ?? "0", 10) || 0, 0), 10000);
      // Newest page first in SQL, reversed for conversation order:
      // the default page is the latest `limit` comments, oldest of
      // them at the top, newest at the bottom where the composer is.
      const { results } = await env.DB.prepare(
        `${commentSelect} WHERE c.post_id = ?
         ORDER BY c.created_at DESC, c.id DESC LIMIT ? OFFSET ?`,
      ).bind(postId, limit, offset).all<CommentJoined>();
      const total = await commentCountFor(postId);
      return json(request, env, {
        comments: results.reverse().map(serializeComment),
        comment_count: total,
        has_more: offset + results.length < total,
      });
    }

    if (commentsMatch && method === "POST") {
      const limit = await checkRateLimit(env.DB, `comments:${me}`, 60);
      if (!limit.allowed) return rateLimited(request, env, limit);
      const postId = decodeURIComponent(commentsMatch[1]);
      const post = await commentablePost(postId);
      if (!post) return error(request, env, 404, "not_found", "No such post.");
      const body = await readJson(request);
      const text = typeof body?.body === "string"
        ? body.body.trim()
        : typeof body?.text === "string" ? body.text.trim() : "";
      if (!text || text.length > 1000) {
        return error(request, env, 400, "bad_comment", "Comment must be 1-1000 characters.");
      }
      if (post.author_id !== me) {
        const blocked = await env.DB.prepare(
          `SELECT 1 AS ok FROM blocks
           WHERE (blocker_id = ? AND blocked_id = ?)
              OR (blocker_id = ? AND blocked_id = ?)`,
        ).bind(me, post.author_id, post.author_id, me).first();
        if (blocked) return error(request, env, 403, "blocked", "You cannot comment on this post.");
        const ownerSettings = await loadUserSettings(post.author_id);
        if (!(await audienceAllows(post.author_id, me, ownerSettings.comments_audience))) {
          return error(request, env, 403, "comments_limited", "This account limits who can comment.");
        }
        const restricted = await env.DB.prepare(
          "SELECT 1 AS ok FROM restricted_users WHERE user_id = ? AND restricted_id = ?",
        ).bind(post.author_id, me).first();
        if (restricted) return error(request, env, 403, "restricted", "This account limits interactions from you.");
      }
      let parentId: string | null = null;
      if (typeof body?.parent_id === "string" && body.parent_id) {
        const parent = await env.DB.prepare(
          "SELECT id, parent_id FROM post_comments WHERE id = ? AND post_id = ?",
        ).bind(body.parent_id, postId).first<{ id: string; parent_id: string | null }>();
        if (!parent) return error(request, env, 400, "bad_parent", "Parent comment not found.");
        parentId = parent.parent_id ?? parent.id;
      }
      const commentId = crypto.randomUUID();
      const now = Date.now();
      // Count before the insert as the fallback: after the INSERT
      // commits, a failed enrichment read must not turn a created
      // comment into a 500 (same class as the post-create bug).
      const countBefore = await commentCountFor(postId).catch(() => null);
      await env.DB.prepare(
        "INSERT INTO post_comments (id, post_id, parent_id, author_id, body, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      ).bind(commentId, postId, parentId, me, text, now).run();
      await notify(env, {
        userId: post.author_id, actorId: me, type: "comment",
        postId, commentId,
      });
      const row = await env.DB.prepare(`${commentSelect} WHERE c.id = ?`)
        .bind(commentId).first<CommentJoined>().catch(() => null);
      const authorRow = row ? null : await myRow().catch(() => null);
      const comment = row
        ? serializeComment(row)
        : serializeComment({
            id: commentId, post_id: postId, parent_id: parentId, author_id: me, body: text,
            created_at: now,
            author_username: authorRow?.username ?? auth.username,
            author_display_name: authorRow?.display_name ?? auth.username,
            author_avatar_key: authorRow?.avatar_key ?? null,
            author_is_bot: 0,
          });
      const commentCount = await commentCountFor(postId)
        .catch(() => (countBefore === null ? null : countBefore + 1));
      return json(request, env, {
        comment,
        comment_count: commentCount,
        comments_count: commentCount,
      }, 201);
    }

    const commentDeleteMatch = path.match(/^\/posts\/([^/]+)\/comments\/([^/]+)$/);
    if (commentDeleteMatch && method === "DELETE") {
      const postId = decodeURIComponent(commentDeleteMatch[1]);
      const commentId = decodeURIComponent(commentDeleteMatch[2]);
      const comment = await env.DB.prepare(
        "SELECT id, post_id, author_id FROM post_comments WHERE id = ? AND post_id = ?",
      ).bind(commentId, postId).first<{
        id: string; post_id: string; author_id: string;
      }>();
      if (!comment) return error(request, env, 404, "not_found", "No such comment.");
      const post = await env.DB.prepare(
        "SELECT author_id FROM posts WHERE id = ?",
      ).bind(postId).first<{ author_id: string }>();
      if (comment.author_id !== me && post?.author_id !== me) {
        return error(request, env, 403, "not_yours", "Only the comment author or the post author can delete this comment.");
      }
      const countBefore = await commentCountFor(postId).catch(() => null);
      await env.DB.batch([
        env.DB.prepare("DELETE FROM notifications WHERE comment_id = ?").bind(commentId),
        env.DB.prepare("DELETE FROM post_comments WHERE id = ?").bind(commentId),
      ]);
      const commentCount = await commentCountFor(postId)
        .catch(() => (countBefore === null ? null : Math.max(countBefore - 1, 0)));
      return json(request, env, {
        ok: true, id: commentId,
        comment_count: commentCount,
        comments_count: commentCount,
      });
    }

    // Edit my own post's caption (the ... menu). Author only;
    // scheduled posts included (fix the caption before it goes
    // live). Empty caption is fine when the post has media, same
    // rule as creation.
    const postEditMatch = path.match(/^\/posts\/([^/]+)$/);
    if (postEditMatch && method === "PATCH") {
      const postId = decodeURIComponent(postEditMatch[1]);
      const post = await env.DB.prepare("SELECT * FROM posts WHERE id = ?")
        .bind(postId).first<PostRow>();
      if (!post) return error(request, env, 404, "not_found", "No such post.");
      if (post.author_id !== me) {
        return error(request, env, 403, "not_yours", "Only the author can edit this post.");
      }
      const body = await readJson(request);
      if (!body) return error(request, env, 400, "bad_json", "Invalid JSON body.");
      const caption = typeof body.caption === "string"
        ? body.caption.trim()
        : typeof body.text === "string" ? body.text.trim() : null;
      if (caption === null) {
        return error(request, env, 400, "bad_caption", "Send the new caption.");
      }
      if (caption.length > 2200) {
        return error(request, env, 400, "bad_caption", "Caption must be at most 2200 characters.");
      }
      if (!caption && !post.media_key) {
        return error(request, env, 400, "empty_post", "A post with no media needs a caption.");
      }
      await env.DB.prepare("UPDATE posts SET caption = ? WHERE id = ?")
        .bind(caption, postId).run();
      const [full] = await fetchPosts(
        env, origin, me, "p.id = ?", [postId], 1,
        "COALESCE(p.publish_at, p.created_at) DESC, p.id DESC", "", "", true,
      );
      return json(request, env, { ok: true, post: full ?? null });
    }

    const followMatch = path.match(/^\/users\/([^/]+)\/follow$/);
    if (followMatch && method === "POST") {
      const limit = await checkRateLimit(env.DB, `follows:${me}`, 60);
      if (!limit.allowed) return rateLimited(request, env, limit);
      const uname = decodeURIComponent(followMatch[1]).toLowerCase();
      const target = await env.DB.prepare("SELECT id FROM users WHERE username = ?")
        .bind(uname).first<{ id: string }>();
      if (!target) return error(request, env, 404, "not_found", "No such user.");
      if (target.id === me) return error(request, env, 400, "self_follow", "You cannot follow yourself.");
      const existing = await env.DB.prepare(
        "SELECT 1 AS ok FROM follows WHERE follower_id = ? AND followee_id = ?",
      ).bind(me, target.id).first();
      if (!existing) {
        const blocked = await env.DB.prepare(
          `SELECT 1 AS ok FROM blocks
           WHERE (blocker_id = ? AND blocked_id = ?)
              OR (blocker_id = ? AND blocked_id = ?)`,
        ).bind(me, target.id, target.id, me).first();
        if (blocked) {
          return error(request, env, 403, "blocked", "You cannot follow this user.");
        }
      }
      let following: boolean;
      if (existing) {
        await env.DB.prepare("DELETE FROM follows WHERE follower_id = ? AND followee_id = ?")
          .bind(me, target.id).run();
        following = false;
        await retractNotification(env, {
          userId: target.id, actorId: me, type: "follow",
        });
      } else {
        const res = await env.DB.prepare(
          "INSERT OR IGNORE INTO follows (follower_id, followee_id, created_at) VALUES (?, ?, ?)",
        ).bind(me, target.id, Date.now()).run();
        following = true;
        if (res.meta.changes > 0) {
          await notify(env, { userId: target.id, actorId: me, type: "follow" });
        }
      }
      const count = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM follows WHERE followee_id = ?",
      ).bind(target.id).first<{ n: number }>();
      return json(request, env, {
        username: uname, following, follower_count: count?.n ?? 0,
        followers_count: count?.n ?? 0,
      });
    }

    const postStateMatch = path.match(/^\/posts\/([^/]+)\/(archive|restore|feedback)$/);
    if (postStateMatch && method === "POST") {
      const postId = decodeURIComponent(postStateMatch[1]);
      const action = postStateMatch[2];
      const post = await env.DB.prepare("SELECT * FROM posts WHERE id = ?")
        .bind(postId).first<PostRow>();
      if (!post) return error(request, env, 404, "not_found", "No such post.");
      const body = await readJson(request).catch(() => null);
      if (action === "feedback") {
        const signal = body?.signal;
        if (signal === null || signal === "none") {
          await env.DB.prepare(
            "DELETE FROM content_feedback WHERE user_id = ? AND post_id = ?",
          ).bind(me, post.id).run();
          return json(request, env, { ok: true, signal: null });
        }
        if (signal !== "interested" && signal !== "not_interested") {
          return error(request, env, 400, "bad_signal", "signal must be interested, not_interested or null.");
        }
        await env.DB.prepare(
          `INSERT INTO content_feedback (user_id, post_id, signal, created_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(user_id, post_id) DO UPDATE SET signal = excluded.signal,
             created_at = excluded.created_at`,
        ).bind(me, post.id, signal, Date.now()).run();
        return json(request, env, { ok: true, signal });
      }
      if (post.author_id !== me) {
        return error(request, env, 403, "not_yours", "Only the author can change this post.");
      }
      if (action === "archive") {
        const archived = body?.archived !== false;
        await env.DB.prepare(
          "UPDATE posts SET archived_at = ? WHERE id = ? AND author_id = ?",
        ).bind(archived ? Date.now() : null, post.id, me).run();
        return json(request, env, { ok: true, id: post.id, archived });
      }
      await env.DB.prepare(
        "UPDATE posts SET deleted_at = NULL WHERE id = ? AND author_id = ?",
      ).bind(post.id, me).run();
      return json(request, env, { ok: true, id: post.id, restored: true });
    }

    const postMatch = path.match(/^\/posts\/([^/]+)$/);
    if (postMatch && method === "DELETE") {
      const post = await env.DB.prepare("SELECT * FROM posts WHERE id = ?")
        .bind(decodeURIComponent(postMatch[1])).first<PostRow>();
      if (!post) return error(request, env, 404, "not_found", "No such post.");
      if (post.author_id !== me) return error(request, env, 403, "not_yours", "Only the author can delete this post.");
      if (url.searchParams.get("permanent") !== "1") {
        await env.DB.prepare(
          "UPDATE posts SET deleted_at = ? WHERE id = ? AND author_id = ?",
        ).bind(Date.now(), post.id, me).run();
        return json(request, env, {
          ok: true, id: post.id, deleted: true, recoverable_days: 30,
        });
      }
      await env.DB.batch([
        // Deleting a story outright also removes it from every
        // highlight (cover falls back to the first remaining item).
        env.DB.prepare("DELETE FROM highlight_items WHERE post_id = ?").bind(post.id),
        env.DB.prepare("UPDATE highlights SET cover_post_id = NULL WHERE cover_post_id = ?").bind(post.id),
        // Notifications first (comment_id FK into post_comments).
        env.DB.prepare("DELETE FROM notifications WHERE post_id = ?").bind(post.id),
        env.DB.prepare("DELETE FROM reposts WHERE post_id = ?").bind(post.id),
        env.DB.prepare("DELETE FROM post_likes WHERE post_id = ?").bind(post.id),
        env.DB.prepare("DELETE FROM post_comments WHERE post_id = ?").bind(post.id),
        env.DB.prepare("DELETE FROM post_reactions WHERE post_id = ?").bind(post.id),
        env.DB.prepare("DELETE FROM post_saves WHERE post_id = ?").bind(post.id),
        // Shares of a deleted post keep their row, summary reads
        // null. Story replies keep post_id + snapshot text, but
        // their snapshot media reference is scrubbed so the bytes
        // below are actually deleted, not kept fetchable.
        env.DB.prepare("UPDATE messages SET post_id = NULL WHERE post_id = ? AND kind != 'story_reply'").bind(post.id),
        env.DB.prepare("UPDATE messages SET media_key = NULL, media_mime = NULL WHERE post_id = ? AND kind = 'story_reply'").bind(post.id),
        env.DB.prepare("DELETE FROM poll_votes WHERE poll_id IN (SELECT id FROM polls WHERE post_id = ?)").bind(post.id),
        env.DB.prepare("DELETE FROM poll_options WHERE poll_id IN (SELECT id FROM polls WHERE post_id = ?)").bind(post.id),
        env.DB.prepare("DELETE FROM polls WHERE post_id = ?").bind(post.id),
        env.DB.prepare("DELETE FROM save_collection_items WHERE post_id = ?").bind(post.id),
        env.DB.prepare("DELETE FROM content_feedback WHERE post_id = ?").bind(post.id),
        env.DB.prepare("UPDATE posts SET quoted_post_id = NULL WHERE quoted_post_id = ?").bind(post.id),
        // This post's original-audio entity (and saves of it) go
        // with it; reels that reused the sound lose the attribution
        // instead of pointing at deleted media.
        env.DB.prepare(
          `DELETE FROM saved_audios WHERE audio_id IN (
             SELECT id FROM reel_audios WHERE source_post_id = ?)`,
        ).bind(post.id),
        env.DB.prepare(
          `UPDATE posts SET audio_id = NULL, audio_mode = 'original'
           WHERE id != ? AND audio_id IN (
             SELECT id FROM reel_audios WHERE source_post_id = ?)`,
        ).bind(post.id, post.id),
        env.DB.prepare(
          "DELETE FROM reel_audios WHERE source_post_id = ?").bind(post.id),
        env.DB.prepare("DELETE FROM posts WHERE id = ?").bind(post.id),
      ]);
      await deleteUnreferencedMedia(env, [
        post.media_key, post.poster_key,
        post.media_360_key, post.media_720_key,
      ]);
      return json(request, env, { ok: true, id: post.id });
    }

    // --- Highlights (migration 0014) ----------------------------------
    // Save your OWN live story into a titled profile collection.
    // The story must still be inside its 24h life: saving before
    // expiry exempts it from the hard-delete purge (see
    // purgeExpiredStories), saving after is rejected -- once purged
    // there is nothing left to save, and while the row still exists
    // the answer must not depend on whether a purge happened to run.
    // Reads are public (profile payload + GET /users/:username/
    // highlights above); every write here is owner-only.
    const ownStoryForHighlight = async (postId: unknown) => {
      if (typeof postId !== "string" || !postId || postId.length > 128) {
        return { failure: error(request, env, 400, "bad_post_id", "Send the story post_id.") };
      }
      const post = await env.DB.prepare(
        "SELECT id, author_id, kind, created_at FROM posts WHERE id = ?",
      ).bind(postId).first<{ id: string; author_id: string; kind: string; created_at: number }>();
      if (!post) return { failure: error(request, env, 404, "not_found", "No such story.") };
      if (post.author_id !== me) {
        return { failure: error(request, env, 403, "not_yours", "Only your own stories can go in your highlights.") };
      }
      if (post.kind !== "story") {
        return { failure: error(request, env, 400, "not_a_story", "Highlights hold stories, not posts or reels.") };
      }
      if (isExpiredStory(post.kind, post.created_at)) {
        // Already preserved by one of my highlights: copying it into
        // another highlight is fine, it is not a rescue from purge.
        const preserved = await env.DB.prepare(
          `SELECT 1 AS ok FROM highlight_items hi
           JOIN highlights h ON h.id = hi.highlight_id
           WHERE hi.post_id = ? AND h.user_id = ?`,
        ).bind(post.id, me).first();
        if (!preserved) {
          return { failure: error(request, env, 410, "story_expired", "This story has expired. Stories can only be saved to a highlight within 24 hours.") };
        }
      }
      return { post };
    };
    const ownHighlight = async (highlightId: string) => {
      const row = await env.DB.prepare(
        "SELECT id, user_id, title, cover_post_id, created_at FROM highlights WHERE id = ?",
      ).bind(highlightId).first<HighlightRow>();
      if (!row) return { failure: error(request, env, 404, "not_found", "No such highlight.") };
      if (row.user_id !== me) {
        return { failure: error(request, env, 403, "not_yours", "Only the owner can change this highlight.") };
      }
      return { row };
    };
    const validHighlightTitle = (title: unknown): title is string =>
      typeof title === "string" && title.trim().length >= 1 && title.trim().length <= 50;

    if (path === "/highlights" && method === "POST") {
      const limit = await checkRateLimit(env.DB, `highlights:${me}`, 60);
      if (!limit.allowed) return rateLimited(request, env, limit);
      const body = await readJson(request);
      if (!body) return error(request, env, 400, "bad_json", "Invalid JSON body.");
      if (!validHighlightTitle(body.title)) {
        return error(request, env, 400, "bad_title", "Title must be 1-50 characters.");
      }
      const count = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM highlights WHERE user_id = ?",
      ).bind(me).first<{ n: number }>();
      if ((count?.n ?? 0) >= 100) {
        return error(request, env, 400, "highlight_limit", "You can have at most 100 highlights.");
      }
      // post_id is the story being saved (the normal flow); a bare
      // title creates an empty highlight to fill later.
      let story: { id: string } | null = null;
      if (body.post_id !== undefined && body.post_id !== null) {
        const checked = await ownStoryForHighlight(body.post_id);
        if (checked.failure) return checked.failure;
        story = checked.post!;
      }
      const highlightId = crypto.randomUUID();
      const now = Date.now();
      const statements = [
        env.DB.prepare(
          "INSERT INTO highlights (id, user_id, title, cover_post_id, created_at) VALUES (?, ?, ?, ?, ?)",
        ).bind(highlightId, me, (body.title as string).trim(), story?.id ?? null, now),
      ];
      if (story) {
        statements.push(env.DB.prepare(
          "INSERT INTO highlight_items (highlight_id, post_id, created_at) VALUES (?, ?, ?)",
        ).bind(highlightId, story.id, now));
      }
      await env.DB.batch(statements);
      return json(request, env, {
        highlight: await fetchOneHighlight(env, origin, me, me, highlightId),
      }, 201);
    }

    const highlightItemMatch = path.match(/^\/highlights\/([^/]+)\/items(?:\/([^/]+))?$/);
    if (highlightItemMatch && (method === "POST" || method === "DELETE")) {
      const limit = await checkRateLimit(env.DB, `highlights:${me}`, 60);
      if (!limit.allowed) return rateLimited(request, env, limit);
      const highlightId = decodeURIComponent(highlightItemMatch[1]);
      const checked = await ownHighlight(highlightId);
      if (checked.failure) return checked.failure;
      if (method === "POST") {
        const body = await readJson(request);
        if (!body) return error(request, env, 400, "bad_json", "Invalid JSON body.");
        const storyChecked = await ownStoryForHighlight(body.post_id);
        if (storyChecked.failure) return storyChecked.failure;
        const story = storyChecked.post!;
        const count = await env.DB.prepare(
          "SELECT COUNT(*) AS n FROM highlight_items WHERE highlight_id = ?",
        ).bind(highlightId).first<{ n: number }>();
        const existing = await env.DB.prepare(
          "SELECT 1 AS ok FROM highlight_items WHERE highlight_id = ? AND post_id = ?",
        ).bind(highlightId, story.id).first();
        if (!existing && (count?.n ?? 0) >= 100) {
          return error(request, env, 400, "highlight_limit", "A highlight can hold at most 100 stories.");
        }
        const inserted = await env.DB.prepare(
          "INSERT OR IGNORE INTO highlight_items (highlight_id, post_id, created_at) VALUES (?, ?, ?)",
        ).bind(highlightId, story.id, Date.now()).run();
        // First story into an empty highlight becomes its cover.
        if (!checked.row!.cover_post_id) {
          await env.DB.prepare(
            "UPDATE highlights SET cover_post_id = ? WHERE id = ? AND cover_post_id IS NULL",
          ).bind(story.id, highlightId).run();
        }
        return json(request, env, {
          ok: true,
          added: (inserted.meta.changes ?? 0) > 0,
          highlight: await fetchOneHighlight(env, origin, me, me, highlightId),
        }, (inserted.meta.changes ?? 0) > 0 ? 201 : 200);
      }
      // DELETE /highlights/:id/items/:postId (or {post_id} body).
      let postId = highlightItemMatch[2] ? decodeURIComponent(highlightItemMatch[2]) : "";
      if (!postId) {
        const body = await readJson(request);
        postId = typeof body?.post_id === "string" ? body.post_id : "";
      }
      if (!postId) return error(request, env, 400, "bad_post_id", "Send the story post_id.");
      const removed = await env.DB.prepare(
        "DELETE FROM highlight_items WHERE highlight_id = ? AND post_id = ?",
      ).bind(highlightId, postId).run();
      if (checked.row!.cover_post_id === postId) {
        const next = await env.DB.prepare(
          `SELECT post_id FROM highlight_items WHERE highlight_id = ?
           ORDER BY created_at ASC, post_id ASC LIMIT 1`,
        ).bind(highlightId).first<{ post_id: string }>();
        await env.DB.prepare(
          "UPDATE highlights SET cover_post_id = ? WHERE id = ?",
        ).bind(next?.post_id ?? null, highlightId).run();
      }
      // If that was the last reference to an already-expired story,
      // purge that story and its media now (targeted, not the
      // capped global sweep); do not leave it lingering.
      await purgeOrphanedExpiredStories(env, [postId]);
      return json(request, env, {
        ok: true,
        removed: (removed.meta.changes ?? 0) > 0,
        highlight: await fetchOneHighlight(env, origin, me, me, highlightId),
      });
    }

    const highlightMatch = path.match(/^\/highlights\/([^/]+)$/);
    if (highlightMatch && (method === "PATCH" || method === "DELETE")) {
      const limit = await checkRateLimit(env.DB, `highlights:${me}`, 60);
      if (!limit.allowed) return rateLimited(request, env, limit);
      const highlightId = decodeURIComponent(highlightMatch[1]);
      const checked = await ownHighlight(highlightId);
      if (checked.failure) return checked.failure;
      if (method === "DELETE") {
        const { results: itemRows } = await env.DB.prepare(
          "SELECT post_id FROM highlight_items WHERE highlight_id = ? LIMIT 100",
        ).bind(highlightId).all<{ post_id: string }>();
        await env.DB.batch([
          env.DB.prepare("DELETE FROM highlight_items WHERE highlight_id = ?").bind(highlightId),
          env.DB.prepare("DELETE FROM highlights WHERE id = ?").bind(highlightId),
        ]);
        // Stories only this highlight was keeping past expiry are
        // hard-deleted now, media bytes included (targeted purge of
        // exactly these ids; still-live stories are untouched).
        await purgeOrphanedExpiredStories(
          env, itemRows.map((r) => r.post_id));
        return json(request, env, { ok: true, id: highlightId });
      }
      const body = await readJson(request);
      if (!body) return error(request, env, 400, "bad_json", "Invalid JSON body.");
      const sets: string[] = [];
      const binds: unknown[] = [];
      if (body.title !== undefined) {
        if (!validHighlightTitle(body.title)) {
          return error(request, env, 400, "bad_title", "Title must be 1-50 characters.");
        }
        sets.push("title = ?");
        binds.push((body.title as string).trim());
      }
      if (body.cover_post_id !== undefined) {
        if (body.cover_post_id !== null) {
          const inHighlight = typeof body.cover_post_id === "string"
            ? await env.DB.prepare(
                "SELECT 1 AS ok FROM highlight_items WHERE highlight_id = ? AND post_id = ?",
              ).bind(highlightId, body.cover_post_id).first()
            : null;
          if (!inHighlight) {
            return error(request, env, 400, "bad_cover", "The cover must be a story in this highlight.");
          }
        }
        sets.push("cover_post_id = ?");
        binds.push(body.cover_post_id);
      }
      if (sets.length === 0) {
        return error(request, env, 400, "nothing_to_update", "Send title and/or cover_post_id.");
      }
      await env.DB.prepare(
        `UPDATE highlights SET ${sets.join(", ")} WHERE id = ?`,
      ).bind(...binds, highlightId).run();
      return json(request, env, {
        highlight: await fetchOneHighlight(env, origin, me, me, highlightId),
      });
    }

    // --- Conversations: create -----------------------------------------
    if (path === "/conversations/dm" && method === "POST") {
      const body = await readJson(request);
      const username = typeof body?.username === "string" ? body.username.toLowerCase() : "";
      const other = await env.DB.prepare(
        "SELECT id, username, display_name, bio, avatar_key, is_bot, is_private, public_key, created_at FROM users WHERE username = ?",
      ).bind(username).first<UserRow>();
      if (!other) return error(request, env, 404, "not_found", "No such user.");
      if (other.id === me) {
        // DM-ing yourself is Saved Messages (Telegram model).
        const savedId = await ensureSavedConversation(env, me, other.created_at);
        return json(request, env, {
          conversation_id: savedId, kind: "saved", title: SAVED_TITLE,
          user: publicUser(other, origin),
          avatar_key: null, avatar_url: null,
          disappearing_seconds: 0, nicknames: {},
        });
      }
      const blockedByOther = await env.DB.prepare(
        `SELECT 1 AS ok FROM blocks
         WHERE (blocker_id = ? AND blocked_id = ?)
            OR (blocker_id = ? AND blocked_id = ?)`,
      ).bind(other.id, me, me, other.id).first();
      if (blockedByOther) {
        return error(request, env, 403, "blocked", "You cannot message this user.");
      }
      {
        const [a0, b0] = [me, other.id].sort();
        const existingDm = await env.DB.prepare(
          "SELECT id FROM conversations WHERE id = ?",
        ).bind(`dm:${a0}:${b0}`).first();
        if (!existingDm) {
          const ownerSettings = await loadUserSettings(other.id);
          if (!(await audienceAllows(other.id, me, ownerSettings.direct_messages))) {
            return error(request, env, 403, "messages_limited", "This account limits who can start a direct message.");
          }
          const restricted = await env.DB.prepare(
            "SELECT 1 AS ok FROM restricted_users WHERE user_id = ? AND restricted_id = ?",
          ).bind(other.id, me).first();
          if (restricted) return error(request, env, 403, "restricted", "This account limits interactions from you.");
        }
      }
      // Deterministic id makes get-or-create idempotent without a race.
      const [a, b] = [me, other.id].sort();
      const conversationId = `dm:${a}:${b}`;
      const now = Date.now();
      await env.DB.batch([
        env.DB.prepare("INSERT OR IGNORE INTO conversations (id, kind, created_at) VALUES (?, 'dm', ?)").bind(conversationId, now),
        env.DB.prepare("INSERT OR IGNORE INTO participants (conversation_id, user_id) VALUES (?, ?)").bind(conversationId, me),
        env.DB.prepare("INSERT OR IGNORE INTO participants (conversation_id, user_id) VALUES (?, ?)").bind(conversationId, other.id),
      ]);
      // Explicitly opening the DM un-hides it if I deleted the chat.
      await upsertPref(env, me, conversationId, { deleted_at: null });
      const existingConv = await getConversation(env, conversationId);
      return json(request, env, {
        conversation_id: conversationId, kind: "dm", user: publicUser(other, origin),
        avatar_key: existingConv?.avatar_key ?? null,
        avatar_url: mediaUrl(origin, existingConv?.avatar_key ?? null),
        disappearing_seconds: existingConv?.disappearing_seconds ?? 0,
        nicknames: await nicknamesFor(env, conversationId, me),
      });
    }

    // My Saved Messages, get-or-create (it also always rides
    // first in GET /conversations; this is the direct handle).
    if (path === "/conversations/saved" && (method === "GET" || method === "POST")) {
      const savedId = await ensureSavedConversation(env, me);
      const conv = await getConversation(env, savedId);
      return json(request, env, {
        conversation_id: savedId, kind: "saved", title: SAVED_TITLE,
        conversation: {
          conversation_id: savedId, kind: "saved", title: SAVED_TITLE,
          owner_id: me, avatar_key: null, avatar_url: null,
          role: "owner", member_count: 1,
          pinned_message_id: conv?.pinned_message_id ?? null,
          pinned_message: null, muted: false,
          disappearing_seconds: 0, nicknames: {}, unread: 0,
          last_body: null, last_at: null,
          created_at: conv?.created_at ?? null,
        },
      });
    }

    if ((path === "/conversations/group" || path === "/conversations/channel") && method === "POST") {
      const kind = path.endsWith("/channel") ? "channel" : "group";
      const body = await readJson(request);
      if (!body) return error(request, env, 400, "bad_json", "Invalid JSON body.");
      if (!validTitle(body.title)) {
        return error(request, env, 400, "bad_title", "Title must be 1-80 characters.");
      }
      const createLimit = await checkRateLimit(env.DB, `group_create:${me}`, 20);
      if (!createLimit.allowed) return rateLimited(request, env, createLimit);
      const resolved = await resolveUsernames(env, body.usernames ?? [], me);
      if (!resolved) return error(request, env, 400, "bad_usernames", "usernames must be an array of at most 100 usernames.");
      if (resolved.missing.length > 0) {
        return json(request, env, {
          error: { code: "unknown_users", message: "Some usernames do not exist.", missing: resolved.missing },
        }, 400);
      }
      // Group size cap + no member across a block with me.
      if (resolved.users.length + 1 > 200) {
        return error(request, env, 400, "group_full", "A group holds at most 200 members.");
      }
      if (resolved.users.length > 0) {
        const ids = resolved.users.map((u) => u.id);
        const ph = ids.map(() => "?").join(",");
        const blocked = await env.DB.prepare(
          `SELECT 1 AS ok FROM blocks
           WHERE (blocker_id = ? AND blocked_id IN (${ph}))
              OR (blocked_id = ? AND blocker_id IN (${ph}))
           LIMIT 1`,
        ).bind(me, ...ids, me, ...ids).first();
        if (blocked) {
          return error(request, env, 403, "blocked",
            "You cannot add a user across a block.");
        }
      }
      const conversationId = crypto.randomUUID();
      const now = Date.now();
      const title = (body.title as string).trim();
      const statements = [
        env.DB.prepare(
          "INSERT INTO conversations (id, kind, title, owner_id, created_at) VALUES (?, ?, ?, ?, ?)",
        ).bind(conversationId, kind, title, me, now),
        env.DB.prepare(
          "INSERT INTO participants (conversation_id, user_id, role) VALUES (?, ?, 'owner')",
        ).bind(conversationId, me),
      ];
      // Multi-row inserts in chunks of 49 (bind cap), one batch.
      for (let i = 0; i < resolved.users.length; i += 49) {
        const chunk = resolved.users.slice(i, i + 49);
        statements.push(env.DB.prepare(
          `INSERT OR IGNORE INTO participants (conversation_id, user_id, role)
           VALUES ${chunk.map(() => "(?, ?, 'member')").join(",")}`,
        ).bind(...chunk.flatMap((u) => [conversationId, u.id])));
      }
      await env.DB.batch(statements);
      const owner = await myRow();
      return json(request, env, {
        conversation_id: conversationId,
        conversation: {
          conversation_id: conversationId, kind, title, owner_id: me,
          avatar_key: null, avatar_url: null,
          role: "owner", member_count: resolved.users.length + 1,
          pinned_message_id: null, pinned_message: null, muted: false,
          disappearing_seconds: 0, nicknames: {},
          unread: 0, last_body: null, last_at: null, created_at: now,
        },
        participants: [
          { ...publicUser(owner!, origin, me), role: "owner" },
          ...resolved.users.map((u) => ({ ...publicUser(u, origin), role: "member" })),
        ],
      }, 201);
    }

    if (path === "/conversations" && method === "GET") {
      const listLimit = await checkRateLimit(env.DB, `conversations:${me}`, 180);
      if (!listLimit.allowed) return rateLimited(request, env, listLimit);
      const pageLimit = Math.min(Math.max(
        parseInt(url.searchParams.get("limit") ?? "100", 10) || 100, 1), 100);
      const pageOffset = Math.min(Math.max(
        parseInt(url.searchParams.get("offset") ?? "0", 10) || 0, 0), 1000);
      // Lazy ensure: Saved Messages is always there, always first.
      await ensureSavedConversation(env, me);
      await purgeExpired(env);
      await purgeExpiredStories(env);
      // One last-message lookup per conversation (join on the
      // newest message id past cleared_before_at) instead of eight
      // correlated subqueries repeating the same ORDER BY ... LIMIT
      // 1, plus the unread count and member count (quota audit).
      // This list is polled, so per-row subqueries multiply fast.
      const { results } = await env.DB.prepare(
        `SELECT c.id AS conversation_id, c.kind, c.title, c.owner_id,
                c.avatar_key, c.disappearing_seconds,
                c.created_at AS conversation_created_at, c.pinned_message_id,
                p.role AS role, p.last_read_at,
                COALESCE(pref.muted, 0) AS muted, pref.cleared_before_at,
                pref.deleted_at AS chat_deleted_at,
                (SELECT COUNT(*) FROM participants pp WHERE pp.conversation_id = c.id) AS member_count,
                u.id AS other_id, u.username AS other_username,
                u.display_name AS other_display_name, u.avatar_key AS other_avatar_key,
                u.is_bot AS other_is_bot, u.public_key AS other_public_key,
                lm.body AS last_body, lm.kind AS last_kind,
                lm.sender_id AS last_sender_id,
                lm.deleted_at AS last_deleted_at, lm.enc AS last_enc,
                lm.post_id AS last_post_id,
                lm.duration_ms AS last_duration_ms,
                lsp.kind AS last_shared_kind,
                lm.created_at AS last_at,
                (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id
                   AND (m.expires_at IS NULL OR m.expires_at > ${Date.now()})
                   AND m.sender_id != ? AND m.deleted_at IS NULL
                   AND m.created_at > COALESCE(p.last_read_at, 0)
                   AND m.created_at > COALESCE(pref.cleared_before_at, 0)) AS unread,
                pm.sender_id AS pinned_sender_id, pm.body AS pinned_body,
                pm.kind AS pinned_kind, pm.created_at AS pinned_created_at,
                pm.deleted_at AS pinned_deleted_at, pu.username AS pinned_sender_username,
                pm.enc AS pinned_enc, pm.post_id AS pinned_post_id,
                pm.duration_ms AS pinned_duration_ms, psp.kind AS pinned_shared_kind
         FROM participants p
         JOIN conversations c ON c.id = p.conversation_id
         LEFT JOIN conversation_prefs pref ON pref.user_id = p.user_id AND pref.conversation_id = c.id
         LEFT JOIN participants p2 ON p2.conversation_id = c.id AND p2.user_id != p.user_id AND c.kind = 'dm'
         LEFT JOIN users u ON u.id = p2.user_id
         LEFT JOIN messages lm ON lm.id = (
           SELECT m.id FROM messages m WHERE m.conversation_id = c.id
             AND (m.expires_at IS NULL OR m.expires_at > ${Date.now()})
             AND m.created_at > COALESCE(pref.cleared_before_at, 0)
           ORDER BY m.created_at DESC, m.id DESC LIMIT 1)
         LEFT JOIN posts lsp ON lsp.id = lm.post_id AND ${publishedSql("lsp")}
         LEFT JOIN messages pm ON pm.id = c.pinned_message_id
         LEFT JOIN users pu ON pu.id = pm.sender_id
         LEFT JOIN posts psp ON psp.id = pm.post_id AND ${publishedSql("psp")}
         WHERE p.user_id = ?
         ORDER BY CASE WHEN c.kind = 'saved' THEN 0 ELSE 1 END,
                  COALESCE(last_at, c.created_at) DESC
         LIMIT ? OFFSET ?`,
      ).bind(me, me, pageLimit + 1, pageOffset).all<Record<string, unknown>>();
      const hasMoreConversations = results.length > pageLimit;
      const pageResults = results.slice(0, pageLimit);
      const { results: nicknameRows } = await env.DB.prepare(
        `SELECT n.conversation_id AS conversation_id, u.username AS username,
                n.nickname AS nickname
         FROM conversation_nicknames n JOIN users u ON u.id = n.target_id
         WHERE n.setter_id = ? LIMIT 500`,
      ).bind(me).all<{ conversation_id: string; username: string; nickname: string }>();
      const nicknamesByConv = new Map<string, Record<string, string>>();
      for (const n of nicknameRows) {
        if (!nicknamesByConv.has(n.conversation_id)) nicknamesByConv.set(n.conversation_id, {});
        nicknamesByConv.get(n.conversation_id)![n.username] = n.nickname;
      }
      const conversations = pageResults
        .filter((r) => {
          // Saved Messages can never be hidden/deleted.
          if (r.kind === "saved") return true;
          // Deleted chat stays hidden until a newer message arrives.
          const deletedAt = r.chat_deleted_at as number | null;
          if (!deletedAt) return true;
          const lastAt = (r.last_at as number | null) ?? (r.conversation_created_at as number);
          return deletedAt < lastAt;
        })
        .map((r) => {
          const {
            pinned_sender_id, pinned_body, pinned_kind, pinned_created_at,
            pinned_deleted_at, pinned_sender_username, pinned_enc,
            pinned_post_id, pinned_duration_ms, pinned_shared_kind,
            other_avatar_key, other_public_key, last_shared_kind,
            muted, other_is_bot, ...rest
          } = r;
          return {
            ...rest,
            // Saved Messages identity is contract, not stored data.
            ...(r.kind === "saved"
              ? { title: SAVED_TITLE, is_saved: true }
              : { is_saved: false }),
            // last_body is a preview, never raw ciphertext.
            last_body: r.last_body === null || r.last_body === undefined
              ? null
              : previewBody({
                  deleted_at: r.last_deleted_at as number | null,
                  enc: r.last_enc as number | null,
                  kind: r.last_kind as string | null,
                  body: r.last_body as string,
                  shared_kind: last_shared_kind as string | null,
                }),
            last_enc: (r.last_enc as number | null) ?? 0,
            nicknames: nicknamesByConv.get(r.conversation_id as string) ?? {},
            muted: muted === 1,
            avatar_key: (r.avatar_key as string | null) ?? null,
            avatar_url: mediaUrl(origin, (r.avatar_key as string | null) ?? null),
            other_avatar_url: mediaUrl(origin, (other_avatar_key as string | null) ?? null),
            other_is_bot: other_is_bot === 1,
            other_public_key: parsePublicKey(other_public_key as string | null),
            pinned_message: r.pinned_message_id
              ? {
                  id: r.pinned_message_id,
                  sender_id: pinned_sender_id ?? null,
                  sender_username: pinned_sender_username ?? null,
                  body: previewBody({
                    deleted_at: pinned_deleted_at as number | null,
                    enc: pinned_enc as number | null,
                    kind: pinned_kind as string | null,
                    body: pinned_body as string | null,
                    shared_kind: pinned_shared_kind as string | null,
                  }, true),
                  kind: pinned_kind ?? null,
                  enc: (pinned_enc as number | null) ?? 0,
                  post_id: pinned_post_id ?? null,
                  duration_ms: pinned_duration_ms ?? null,
                  created_at: pinned_created_at ?? null,
                  deleted_at: pinned_deleted_at ?? null,
                }
              : null,
          };
        });
      return json(request, env, { conversations, has_more: hasMoreConversations, limit: pageLimit, offset: pageOffset });
    }

    // --- Conversation-scoped routes -------------------------------------
    const convMatch = path.match(/^\/conversations\/([^/]+)(\/.*)?$/);
    if (convMatch) {
      const conversationId = decodeURIComponent(convMatch[1]);
      const sub = convMatch[2] ?? "";
      // Conversation + my role in one joined seek (was two).
      const convRow = await env.DB.prepare(
        `SELECT c.*, p.role AS my_role FROM conversations c
         LEFT JOIN participants p
           ON p.conversation_id = c.id AND p.user_id = ?
         WHERE c.id = ?`,
      ).bind(me, conversationId)
        .first<ConversationRow & { my_role: string | null }>();
      if (!convRow) return error(request, env, 404, "not_found", "No such conversation.");
      const conv: ConversationRow = convRow;
      const role = convRow.my_role;
      if (!role) return error(request, env, 403, "forbidden", "You are not in this conversation.");
      // Saved Messages: only its owner is ever a participant, so
      // the role check above is also the whole authorization
      // story -- anyone else gets 403 forbidden on every route.
      const isSaved = conv.kind === "saved";
      if (isSaved) conv.title = SAVED_TITLE;
      const savedPermanent = () => error(request, env, 403,
        "saved_messages_permanent",
        "Saved Messages is permanent and cannot be deleted, cleared or left.");
      // Conversation-scoped purge throttled per isolate; reads
      // filter expired messages themselves, so this is hygiene.
      if (!cacheGet<boolean>(`purge:conv:${conversationId}`)) {
        cacheSet(`purge:conv:${conversationId}`, true, 30_000);
        await purgeExpired(env, conversationId);
      }
      await purgeExpiredStories(env);
      if (conv.pinned_message_id) {
        const stillThere = await env.DB.prepare("SELECT id FROM messages WHERE id = ?")
          .bind(conv.pinned_message_id).first();
        if (!stillThere) conv.pinned_message_id = null;
      }

      // Memoized per request: messages/participants responses ask
      // for the pinned preview and nicknames twice (top level and
      // inside conversationMeta) -- one D1 read each, not two.
      let pinnedPreviewCache: ReturnType<typeof messagePreview> | null | undefined;
      const pinnedPreview = async () => {
        if (pinnedPreviewCache !== undefined) return pinnedPreviewCache;
        if (!conv.pinned_message_id) return (pinnedPreviewCache = null);
        const pinned = await getMessage(env, conv.pinned_message_id);
        return (pinnedPreviewCache = pinned ? messagePreview(pinned) : null);
      };
      let nicknamesCache: Record<string, string> | undefined;
      const myNicknames = async () => {
        if (!nicknamesCache) {
          nicknamesCache = await nicknamesFor(env, conversationId, me);
        }
        return nicknamesCache;
      };
      const conversationMeta = async () => {
        const metaRow = await env.DB.prepare(
          `SELECT
             (SELECT COUNT(*) FROM participants WHERE conversation_id = ?) AS n,
             (SELECT MAX(last_read_at) FROM participants
              WHERE conversation_id = ? AND user_id != ?) AS other_read_at,
             pref.muted AS muted,
             pref.cleared_before_at AS cleared_before_at
           FROM (SELECT 1 AS one) dummy
           LEFT JOIN conversation_prefs pref
             ON pref.user_id = ? AND pref.conversation_id = ?`,
        ).bind(conversationId, conversationId, me, me, conversationId)
          .first<{
            n: number; other_read_at: number | null;
            muted: number | null; cleared_before_at: number | null;
          }>();
        const counts = { n: metaRow?.n ?? 0 };
        const pref = metaRow
          ? { muted: metaRow.muted ?? 0, cleared_before_at: metaRow.cleared_before_at }
          : null;
        const otherRead = { at: metaRow?.other_read_at ?? null };
        return {
          conversation_id: conv.id, kind: conv.kind, title: conv.title,
          is_saved: isSaved,
          owner_id: conv.owner_id,
          avatar_key: conv.avatar_key ?? null,
          avatar_url: mediaUrl(origin, conv.avatar_key ?? null),
          role, member_count: counts?.n ?? 0,
          pinned_message_id: conv.pinned_message_id,
          pinned_message: await pinnedPreview(),
          disappearing_seconds: conv.disappearing_seconds ?? 0,
          theme_index: conv.theme_index ?? null,
          wallpaper_key: conv.wallpaper_key ?? null,
          wallpaper_url: mediaUrl(origin, conv.wallpaper_key ?? null),
          nicknames: await myNicknames(),
          muted: pref?.muted === 1,
          other_last_read_at: otherRead?.at ?? null,
          cleared_before_at: pref?.cleared_before_at ?? null,
          created_at: conv.created_at,
        };
      };

      if (sub === "" && method === "GET") {
        return json(request, env, { conversation: await conversationMeta() });
      }

      if (sub === "/participants" && method === "GET") {
        // Optional ?q= member search (username/display name);
        // bots are participants too and stay searchable.
        const rawQ = (url.searchParams.get("q") ?? "").trim().toLowerCase();
        const qClause = rawQ
          ? " AND (u.username LIKE ? ESCAPE '\\' OR LOWER(u.display_name) LIKE ? ESCAPE '\\')"
          : "";
        const like = `%${rawQ.replace(/([%_\\])/g, "\\$1")}%`;
        const { results } = await env.DB.prepare(
          `SELECT u.id, u.username, u.display_name, u.bio, u.avatar_key, u.is_bot, u.is_private, u.public_key, u.created_at, p.role,
                  n.nickname AS nickname
           FROM participants p JOIN users u ON u.id = p.user_id
           LEFT JOIN conversation_nicknames n
             ON n.conversation_id = p.conversation_id AND n.setter_id = ? AND n.target_id = u.id
           WHERE p.conversation_id = ?${qClause}
           ORDER BY CASE p.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, u.username
           LIMIT 250`,
        ).bind(me, conversationId, ...(rawQ ? [like, like] : []))
          .all<UserRow & { role: string; nickname: string | null }>();
        return json(request, env, {
          participants: results.map((u) => ({
            ...publicUser(u, origin), role: u.role, nickname: u.nickname ?? null,
          })),
          nicknames: await myNicknames(),
          avatar_key: conv.avatar_key ?? null,
          avatar_url: mediaUrl(origin, conv.avatar_key ?? null),
          conversation: await conversationMeta(),
        });
      }

      if (sub === "/participants" && method === "POST") {
        if (isSaved) return savedPermanent();
        if (conv.kind === "dm") {
          return error(request, env, 400, "dm_fixed", "You cannot add people to a DM; create a group instead.");
        }
        // Owner/admin only, groups and channels alike: a plain
        // member must not pull arbitrary people (incl. people who
        // blocked them) into the conversation.
        if (role !== "owner" && role !== "admin") {
          return error(request, env, 403, "forbidden", "Only the owner or an admin can add members.");
        }
        const addLimit = await checkRateLimit(env.DB, `participants_add:${me}`, 30);
        if (!addLimit.allowed) return rateLimited(request, env, addLimit);
        const body = await readJson(request);
        const resolved = await resolveUsernames(env, body?.usernames, me);
        if (!resolved || resolved.users.length + resolved.missing.length === 0) {
          return error(request, env, 400, "bad_usernames", "usernames must be a non-empty array.");
        }
        if (resolved.users.length > 50) {
          return error(request, env, 400, "bad_usernames", "Add at most 50 members at a time.");
        }
        if (resolved.missing.length > 0) {
          return json(request, env, {
            error: { code: "unknown_users", message: "Some usernames do not exist.", missing: resolved.missing },
          }, 400);
        }
        const ids = resolved.users.map((u) => u.id);
        const ph = ids.map(() => "?").join(",");
        // Block both ways: vs me, and vs any existing member.
        const blocked = await env.DB.prepare(
          `SELECT 1 AS ok FROM blocks b
           WHERE (b.blocker_id = ? AND b.blocked_id IN (${ph}))
              OR (b.blocked_id = ? AND b.blocker_id IN (${ph}))
              OR (b.blocker_id IN (${ph}) AND b.blocked_id IN (
                    SELECT user_id FROM participants WHERE conversation_id = ?))
              OR (b.blocked_id IN (${ph}) AND b.blocker_id IN (
                    SELECT user_id FROM participants WHERE conversation_id = ?))
           LIMIT 1`,
        ).bind(me, ...ids, me, ...ids, ...ids, conversationId, ...ids, conversationId)
          .first();
        if (blocked) {
          return error(request, env, 403, "blocked",
            "You cannot add a user across a block.");
        }
        const { results: existingRows } = await env.DB.prepare(
          `SELECT user_id FROM participants
           WHERE conversation_id = ? AND user_id IN (${ph})`,
        ).bind(conversationId, ...ids).all<{ user_id: string }>();
        const existingIds = new Set(existingRows.map((r) => r.user_id));
        const added = resolved.users.filter((u) => !existingIds.has(u.id));
        const memberCountRow = await env.DB.prepare(
          "SELECT COUNT(*) AS n FROM participants WHERE conversation_id = ?",
        ).bind(conversationId).first<{ n: number }>();
        if ((memberCountRow?.n ?? 0) + added.length > 200) {
          return error(request, env, 400, "group_full",
            "A group holds at most 200 members.");
        }
        if (added.length > 0) {
          await env.DB.prepare(
            `INSERT OR IGNORE INTO participants (conversation_id, user_id, role)
             VALUES ${added.map(() => "(?, ?, 'member')").join(",")}`,
          ).bind(...added.flatMap((u) => [conversationId, u.id])).run();
        }
        const meta = await conversationMeta();
        if (added.length > 0) {
          await broadcast(env, conversationId, {
            type: "participants:update", conversation_id: conversationId,
            added: added.map((u) => u.username), member_count: meta.member_count,
          });
        }
        return json(request, env, {
          added: added.map((u) => ({ ...publicUser(u, origin), role: "member" })),
          member_count: meta.member_count,
          avatar_key: conv.avatar_key ?? null,
          avatar_url: mediaUrl(origin, conv.avatar_key ?? null),
          conversation: meta,
        });
      }

      // Remove a member (owner/admin only; the owner cannot be
      // removed — they leave or delete the group instead; admins
      // cannot remove other admins, only the owner can).
      const removeMatch = sub.match(/^\/participants\/([^/]+)$/);
      if (removeMatch && method === "DELETE") {
        if (isSaved) return savedPermanent();
        if (conv.kind === "dm") {
          return error(request, env, 400, "dm_fixed", "You cannot remove people from a DM.");
        }
        if (role !== "owner" && role !== "admin") {
          return error(request, env, 403, "forbidden", "Only the owner or an admin can remove members.");
        }
        const targetName = decodeURIComponent(removeMatch[1]).toLowerCase();
        const target = await env.DB.prepare(
          `SELECT u.id, u.username, p.role FROM participants p
           JOIN users u ON u.id = p.user_id
           WHERE p.conversation_id = ? AND u.username = ?`,
        ).bind(conversationId, targetName)
          .first<{ id: string; username: string; role: string }>();
        if (!target) return error(request, env, 404, "not_found", "No such member.");
        if (target.id === me) {
          return error(request, env, 400, "use_leave", "Use leave to remove yourself.");
        }
        if (target.role === "owner") {
          return error(request, env, 403, "forbidden", "The owner cannot be removed.");
        }
        if (target.role === "admin" && role !== "owner") {
          return error(request, env, 403, "forbidden", "Only the owner can remove an admin.");
        }
        await env.DB.batch([
          env.DB.prepare(
            "DELETE FROM conversation_nicknames WHERE conversation_id = ? AND (setter_id = ? OR target_id = ?)",
          ).bind(conversationId, target.id, target.id),
          env.DB.prepare(
            "DELETE FROM conversation_prefs WHERE conversation_id = ? AND user_id = ?",
          ).bind(conversationId, target.id),
          env.DB.prepare(
            "DELETE FROM participants WHERE conversation_id = ? AND user_id = ?",
          ).bind(conversationId, target.id),
        ]);
        const meta = await conversationMeta();
        await broadcast(env, conversationId, {
          type: "participants:update", conversation_id: conversationId,
          added: [], removed: [target.username],
          member_count: meta.member_count,
        });
        return json(request, env, {
          ok: true, removed: target.username,
          member_count: meta.member_count, conversation: meta,
        });
      }

      // Delete the whole group/channel (owner only, irreversible:
      // messages, reactions, participants all go). Distinct from
      // DELETE /conversations/:id, which only hides it for me.
      if (sub === "/delete-group" && method === "POST") {
        if (isSaved) return savedPermanent();
        if (conv.kind === "dm") {
          return error(request, env, 400, "dm_fixed", "DMs cannot be deleted for both sides.");
        }
        if (role !== "owner") {
          return error(request, env, 403, "forbidden", "Only the owner can delete the group.");
        }
        await broadcast(env, conversationId, {
          type: "conversation:deleted", conversation_id: conversationId,
        });
        const { results: groupMedia } = await env.DB.prepare(
          `SELECT media_key AS key FROM messages
           WHERE conversation_id = ? AND media_key IS NOT NULL
           LIMIT 200`,
        ).bind(conversationId).all<{ key: string }>()
          .catch(() => ({ results: [] as Array<{ key: string }> }));
        await env.DB.batch([
          env.DB.prepare(
            `DELETE FROM message_reactions WHERE message_id IN (
               SELECT id FROM messages WHERE conversation_id = ?)`,
          ).bind(conversationId),
          env.DB.prepare(
            `DELETE FROM message_hides WHERE message_id IN (
               SELECT id FROM messages WHERE conversation_id = ?)`,
          ).bind(conversationId),
          env.DB.prepare(
            `UPDATE messages SET reply_to_id = NULL WHERE reply_to_id IN (
               SELECT id FROM messages WHERE conversation_id = ?)`,
          ).bind(conversationId),
          env.DB.prepare("DELETE FROM messages WHERE conversation_id = ?")
            .bind(conversationId),
          env.DB.prepare("DELETE FROM notifications WHERE conversation_id = ?")
            .bind(conversationId),
          env.DB.prepare("DELETE FROM ws_tickets WHERE conversation_id = ?")
            .bind(conversationId),
          env.DB.prepare("DELETE FROM conversation_nicknames WHERE conversation_id = ?")
            .bind(conversationId),
          env.DB.prepare("DELETE FROM conversation_prefs WHERE conversation_id = ?")
            .bind(conversationId),
          env.DB.prepare("DELETE FROM participants WHERE conversation_id = ?")
            .bind(conversationId),
          env.DB.prepare("DELETE FROM conversations WHERE id = ?")
            .bind(conversationId),
        ]);
        await deleteUnreferencedMedia(env, [
          ...groupMedia.map((r) => r.key),
          conv.avatar_key, conv.wallpaper_key,
        ], 200);
        return json(request, env, {
          ok: true, deleted: true, conversation_id: conversationId,
        });
      }

      // Group/channel avatar. Owner/admin only; DMs have no avatar
      // of their own (the other user's avatar is the picture).
      // Multipart file/avatar field, or a raw image body — same
      // storage path and limits as POST /me/avatar.
      if (sub === "/avatar" && method === "PATCH") {
        if (isSaved) return savedPermanent();
        if (conv.kind === "dm") {
          return error(request, env, 400, "dm_no_avatar", "DMs cannot have a conversation avatar; create a group or channel.");
        }
        if (role !== "owner" && role !== "admin") {
          return error(request, env, 403, "forbidden", "Only the owner or an admin can change the avatar.");
        }
        const groupAvatarLimit = await checkRateLimit(env.DB, `avatar:${me}`, 20);
        if (!groupAvatarLimit.allowed) return rateLimited(request, env, groupAvatarLimit);
        let bytes: ArrayBuffer;
        let contentType: string;
        let filename: string | null = request.headers.get("X-Filename");
        if ((request.headers.get("Content-Type") ?? "").startsWith("multipart/form-data")) {
          const form = await request.formData().catch(() => null);
          const file = (form?.get("file") ?? form?.get("avatar")) as File | string | null;
          if (!file || typeof file === "string") {
            return error(request, env, 400, "bad_upload", "Multipart field 'file' (or 'avatar') is required.");
          }
          bytes = await file.arrayBuffer();
          contentType = file.type || "application/octet-stream";
          filename = file.name || filename;
        } else {
          bytes = await request.arrayBuffer();
          contentType = request.headers.get("Content-Type") ?? "application/octet-stream";
        }
        if (bytes.byteLength === 0) return error(request, env, 400, "empty_upload", "Empty upload.");
        if (bytes.byteLength > MAX_AVATAR_BYTES) {
          return error(request, env, 413, "too_large", "Avatar must be at most 5 MB.");
        }
        contentType = normalizeContentType(contentType);
        const sniffedAvatar = sniffContentType(new Uint8Array(bytes));
        if (!sniffedAvatar || !sniffedAvatar.startsWith("image/")) {
          return error(request, env, 400, "bad_type", "Avatar must be an image.");
        }
        contentType = sniffedAvatar;
        const key = `avatars/conversations/${conversationId}/${crypto.randomUUID()}.${extensionFor(filename, contentType)}`;
        try {
          await storeMedia(env, me, key, bytes, contentType, filename);
        } catch (err) {
          if (isD1QuotaError(err)) return quotaError(request, env);
          return error(request, env, 502, "storage_failed", "Could not store the upload. Please retry.");
        }
        const oldGroupAvatar = conv.avatar_key;
        await env.DB.prepare("UPDATE conversations SET avatar_key = ? WHERE id = ?")
          .bind(key, conversationId).run();
        conv.avatar_key = key;
        if (oldGroupAvatar && oldGroupAvatar !== key) {
          await deleteUnreferencedMedia(env, [oldGroupAvatar]);
        }
        return json(request, env, {
          avatar_key: key, avatar_url: mediaUrl(origin, key),
          conversation: await conversationMeta(),
        });
      }

      // Mint a short-lived, single-use WebSocket ticket.
      // Contract: POST /conversations/:id/ws-ticket with Bearer
      // auth (participant only, checked above) ->
      // 201 {ticket, expires_in: 60, expires_at}. Connect within
      // 60s to GET /conversations/:id/ws?ticket=<ticket>. Each
      // ticket works exactly once and only for this conversation;
      // mint a fresh one per connect/reconnect. Only the SHA-256
      // hash is stored.
      if (sub === "/ws-ticket" && method === "POST") {
        const limit = await checkRateLimit(env.DB, `ws_ticket:${me}`, 60);
        if (!limit.allowed) return rateLimited(request, env, limit);
        const ticket = randomToken();
        const now = Date.now();
        const expiresAt = now + 60_000;
        // Expired-ticket cleanup at most once a minute per
        // isolate, not on every mint/reconnect (quota audit).
        const sweepTickets = !cacheGet<boolean>("purge:ws_tickets");
        if (sweepTickets) cacheSet("purge:ws_tickets", true, 60_000);
        await env.DB.batch([
          ...(sweepTickets
            ? [env.DB.prepare("DELETE FROM ws_tickets WHERE expires_at <= ?").bind(now)]
            : []),
          env.DB.prepare(
            `INSERT INTO ws_tickets (ticket_hash, user_id, conversation_id, expires_at, used_at, created_at)
             VALUES (?, ?, ?, ?, NULL, ?)`,
          ).bind(await sha256Hex(ticket), me, conversationId, expiresAt, now),
        ]);
        return json(request, env, {
          ticket, expires_in: 60, expires_at: expiresAt,
        }, 201);
      }

      if (sub === "/ws" && method === "GET") {
        if (request.headers.get("Upgrade") !== "websocket") {
          return error(request, env, 426, "upgrade_required", "WebSocket upgrade required.");
        }
        const headers = new Headers(request.headers);
        headers.set("x-user-id", me);
        headers.set("x-username", auth.username);
        return roomStub(env, conversationId).fetch(new Request(request.url, { headers }));
      }

      if (sub === "/messages" && method === "GET") {
        const messagesLimit = await checkRateLimit(env.DB, `messages_read:${me}`, 180);
        if (!messagesLimit.allowed) return rateLimited(request, env, messagesLimit);
        const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") ?? "50", 10) || 50, 1), 100);
        const before = parseInt(url.searchParams.get("before") ?? "", 10);
        const pref = await env.DB.prepare(
          "SELECT cleared_before_at FROM conversation_prefs WHERE user_id = ? AND conversation_id = ?",
        ).bind(me, conversationId).first<{ cleared_before_at: number | null }>();
        const clearedBefore = pref?.cleared_before_at ?? 0;
        const clauses = ["m.conversation_id = ?", "m.created_at > ?",
          "(m.expires_at IS NULL OR m.expires_at > ?)",
          `NOT EXISTS (SELECT 1 FROM message_hides h
                       WHERE h.message_id = m.id AND h.user_id = ?)`];
        const binds: unknown[] = [conversationId, clearedBefore, Date.now(), me];
        const beforeId = url.searchParams.get("before_id") ?? "";
        if (Number.isFinite(before) && beforeId) {
          clauses.push("(m.created_at < ? OR (m.created_at = ? AND m.id < ?))");
          binds.push(before, before, beforeId);
        } else if (Number.isFinite(before)) {
          clauses.push("m.created_at < ?"); binds.push(before);
        }
        const { results } = await env.DB.prepare(
          `${messageSelect()} WHERE ${clauses.join(" AND ")}
           ORDER BY m.created_at DESC, m.id DESC LIMIT ?`,
        ).bind(...binds, limit + 1).all<MessageRow>();
        const hasMore = results.length > limit;
        const rows = results.slice(0, limit).reverse();
        const reactions = await reactionsFor(env, rows.map((r) => r.id), me);
        return json(request, env, {
          messages: rows.map((r) => serializeMessage(r, origin, reactions.get(r.id) ?? [])),
          has_more: hasMore,
          next_before: hasMore && rows.length > 0 ? rows[0].created_at : null,
          next_before_id: hasMore && rows.length > 0 ? rows[0].id : null,
          pinned_message: await pinnedPreview(),
          nicknames: await myNicknames(),
          conversation: await conversationMeta(),
        });
      }

      if (sub === "/messages" && method === "POST") {
        if (!canPost(conv, role)) {
          return error(request, env, 403, "channel_read_only", "Only the channel owner/admins can post here.");
        }
        let dmOther: UserRow | null = null;
        if (conv.kind === "dm") {
          dmOther = await env.DB.prepare(
            `SELECT u.id, u.username, u.display_name, u.bio, u.avatar_key, u.is_bot, u.is_private, u.public_key, u.created_at
             FROM participants p JOIN users u ON u.id = p.user_id
             WHERE p.conversation_id = ? AND p.user_id != ?`,
          ).bind(conversationId, me).first<UserRow>();
          if (dmOther) {
            const block = await env.DB.prepare(
              `SELECT 1 AS ok FROM blocks
               WHERE (blocker_id = ? AND blocked_id = ?)
                  OR (blocker_id = ? AND blocked_id = ?)`,
            ).bind(me, dmOther.id, dmOther.id, me).first();
            if (block) {
              return error(request, env, 403, "blocked", "You cannot message this user.");
            }
          }
        }
        // 60 messages/min per user across all conversations.
        const limit = await checkRateLimit(env.DB, `messages:${me}`, 60);
        if (!limit.allowed) return rateLimited(request, env, limit);
        const body = await readJson(request);
        if (!body) return error(request, env, 400, "bad_json", "Invalid JSON body.");
        const kind = body.kind === undefined ? "text" : body.kind;
        if (kind !== "text" && kind !== "sticker" && kind !== "image" &&
            kind !== "file" && kind !== "post_share" && kind !== "voice" &&
            kind !== "gif" && kind !== "story_reply" && kind !== "note_reply") {
          return error(request, env, 400, "bad_kind", "kind must be text, sticker, image, file, post_share, voice, gif, story_reply or note_reply.");
        }
        // Encrypted text: body is base64 ciphertext, iv its IV.
        // Stored exactly as sent; plaintext length/content rules do
        // not apply (only the ciphertext size cap in validCiphertext).
        const enc = body.enc === 1 || body.enc === true ? 1 : 0;
        if (body.enc !== undefined && body.enc !== 0 && body.enc !== false && enc !== 1) {
          return error(request, env, 400, "bad_enc", "enc must be 1 (encrypted) or omitted/0.");
        }
        let iv: string | null = null;
        if (enc === 1) {
          if (kind !== "text") {
            return error(request, env, 400, "bad_enc", "Only text messages can be encrypted (enc=1).");
          }
          if (!validCiphertext(body.body)) {
            return error(request, env, 400, "bad_body", "Encrypted body must be base64 ciphertext of at most 64k characters.");
          }
          if (!validIv(body.iv)) {
            return error(request, env, 400, "bad_iv", "iv (base64/base64url, 8-64 chars) is required for encrypted messages.");
          }
          iv = body.iv;
        }
        const text = enc === 1
          ? (body.body as string)
          : typeof body.body === "string" ? body.body.trim() : "";
        if (enc === 0 && (kind === "text" || kind === "story_reply" ||
            kind === "note_reply") && !validMessageBody(body.body)) {
          return error(request, env, 400, "bad_body", "Message must be 1-4000 characters.");
        }
        if (enc === 0 && text.length > 4000) return error(request, env, 400, "bad_body", "Message must be at most 4000 characters.");
        const stickerId = typeof body.sticker_id === "string" && body.sticker_id ? body.sticker_id : null;
        if (kind === "sticker" && (!stickerId || stickerId.length > 128)) {
          return error(request, env, 400, "bad_sticker", "sticker_id (1-128 chars) is required for stickers.");
        }
        let mediaKey = typeof body.media_key === "string" && body.media_key ? body.media_key : null;
        let mediaUrlField = typeof body.media_url === "string" && body.media_url ? body.media_url : null;
        if (!mediaKey && mediaUrlField) {
          // Only this API's own /media/ URLs collapse to a key;
          // a foreign URL containing "/media/" stays an external
          // URL (validated below), never a local key reference.
          try {
            const parsed = new URL(mediaUrlField);
            if (parsed.origin === origin && parsed.pathname.startsWith("/media/")) {
              mediaKey = decodeURIComponent(parsed.pathname.slice("/media/".length));
              mediaUrlField = null;
            }
          } catch { /* not a URL: handled by validation below */ }
        }
        if (mediaKey && (!/^[A-Za-z0-9][A-Za-z0-9/_.\-]*$/.test(mediaKey) || mediaKey.includes(".."))) {
          return error(request, env, 400, "bad_media_key", "media_key must be a key returned by POST /media.");
        }
        if (mediaUrlField && kind !== "gif" &&
            (!validGifUrl(mediaUrlField) || validGifRef(mediaUrlField))) {
          // External media must be a plain https URL (no
          // javascript:/data:/credentialed URLs rendered by clients).
          return error(request, env, 400, "bad_media_url", "media_url must be an https URL.");
        }
        if ((kind === "image" || kind === "file" || kind === "voice" || kind === "gif") && !mediaKey && !mediaUrlField) {
          return error(request, env, 400, "media_required", "media_key (from POST /media) is required for image/file/voice/gif messages.");
        }
        // GIF: built-in pack travels as media_url dixlen-gif:<id>,
        // external GIFs as an https media_url (or an uploaded key).
        if (kind === "gif" && mediaUrlField &&
            !validGifRef(mediaUrlField) && !validGifUrl(mediaUrlField)) {
          return error(request, env, 400, "bad_gif_url", "gif media_url must be dixlen-gif:<id> or an https URL.");
        }
        // Voice note: uploaded audio (POST /media) + its length.
        // The audio bytes themselves are server-readable media,
        // like image/file; only DM text gets E2E ciphertext.
        let durationMs: number | null = null;
        if (kind === "voice") {
          // duration_ms is canonical; duration is the frontend
          // contract alias for the same milliseconds value. A
          // fractional duration is read as seconds (2.34 -> 2340).
          let rawDuration = body.duration_ms;
          if (rawDuration === undefined && typeof body.duration === "number") {
            rawDuration = Number.isInteger(body.duration)
              ? body.duration : body.duration * 1000;
          }
          if (!validDurationMs(rawDuration)) {
            return error(request, env, 400, "bad_duration", "duration_ms (or duration, 1 to 3600000 ms) is required for voice messages.");
          }
          durationMs = Math.round(rawDuration);
          if (typeof body.media_mime === "string" && body.media_mime &&
              !body.media_mime.startsWith("audio/")) {
            return error(request, env, 400, "bad_media_mime", "Voice media_mime must be an audio type.");
          }
        }
        // Post share: reference an existing post/reel/story; the
        // summary is embedded at serialization time.
        let postId: string | null = null;
        // story_reply / note_reply context snapshot (migration
        // 0013), always derived here from the story/note row --
        // client-sent context/media fields are overridden below.
        let contextText: string | null = null;
        let contextUsername: string | null = null;
        let snapshotMediaMime: string | null = null;
        if (kind === "post_share") {
          if (typeof body.post_id !== "string" || !body.post_id) {
            return error(request, env, 400, "bad_post_id", "post_id is required for post_share messages.");
          }
          const shared = await env.DB.prepare("SELECT id, author_id, kind, created_at, publish_at FROM posts WHERE id = ?")
            .bind(body.post_id).first<{ id: string; author_id: string; kind: string; created_at: number; publish_at: number | null }>();
          if (!shared || isExpiredStory(shared.kind, shared.created_at) ||
              isScheduledPost(shared.publish_at)) {
            return error(request, env, 404, "post_not_found", "No such post.");
          }
          // Private account: a follower must not reshare a private
          // author's post into a conversation whose members may not
          // follow the author -- the embedded summary (caption +
          // media) would leak past the private gate. The author
          // sharing their own post is their choice and stays allowed.
          if (shared.author_id !== me) {
            const authorRow = await env.DB.prepare(
              "SELECT is_private FROM users WHERE id = ?",
            ).bind(shared.author_id).first<{ is_private: number }>();
            if (authorRow?.is_private === 1) {
              return error(request, env, 403, "private_post",
                "Posts from private accounts cannot be shared.");
            }
          }
          postId = shared.id;
        }
        if (kind === "story_reply" || kind === "note_reply") {
          // Replies land in the DM with the story/note author --
          // never a group/channel, never your own story/note.
          if (conv.kind !== "dm" || !dmOther) {
            return error(request, env, 400, "dm_only", "Story and note replies go in a direct message with the author.");
          }
          if (kind === "story_reply") {
            if (typeof body.post_id !== "string" || !body.post_id) {
              return error(request, env, 400, "bad_post_id", "post_id (the story) is required for story_reply messages.");
            }
            const story = await env.DB.prepare(
              `SELECT p.id, p.author_id, p.kind, p.caption, p.media_key,
                      p.media_type, p.created_at, u.username AS author_username
               FROM posts p JOIN users u ON u.id = p.author_id
               WHERE p.id = ?`,
            ).bind(body.post_id).first<{
              id: string; author_id: string; kind: string; caption: string;
              media_key: string | null; media_type: string | null;
              created_at: number; author_username: string;
            }>();
            if (!story || story.kind !== "story") {
              return error(request, env, 404, "post_not_found", "No such story.");
            }
            if (story.author_id === me) {
              return error(request, env, 400, "own_story", "You cannot reply to your own story.");
            }
            if (story.author_id !== dmOther.id) {
              return error(request, env, 400, "story_author_mismatch", "Reply in a direct message with the story author.");
            }
            if (isExpiredStory(story.kind, story.created_at)) {
              return error(request, env, 410, "story_expired", "That story has expired.");
            }
            if (!(await canViewAuthor(env, story.author_id, me))) {
              return error(request, env, 404, "post_not_found", "No such story.");
            }
            postId = story.id;
            contextText = story.caption ?? "";
            contextUsername = story.author_username;
            // Snapshot the story media so the card survives purge.
            mediaKey = story.media_key;
            mediaUrlField = null;
            snapshotMediaMime = story.media_type;
          } else {
            const note = await env.DB.prepare(
              "SELECT body FROM notes WHERE user_id = ? AND expires_at > ?",
            ).bind(dmOther.id, Date.now()).first<{ body: string }>()
              .catch(() => null);
            if (!note) {
              return error(request, env, 410, "note_expired", "That note has expired.");
            }
            contextText = note.body;
            contextUsername = dmOther.username;
            mediaKey = null;
            mediaUrlField = null;
          }
        }
        // Media ownership: a client-supplied media_key must be a
        // media object I uploaded (story_reply snapshot keys are
        // server-derived above and exempt). Stored mime/size come
        // from the media row, never the client's claim.
        let mediaOwnedByMe = false;
        let storedMediaMime: string | null = null;
        let storedMediaSize: number | null = null;
        if (mediaKey && kind !== "story_reply" && kind !== "note_reply") {
          const mediaObject = await env.DB.prepare(
            "SELECT owner_id, content_type, size FROM media_objects WHERE key = ?",
          ).bind(mediaKey).first<{
            owner_id: string; content_type: string; size: number;
          }>().catch(() => null);
          if (!mediaObject || mediaObject.owner_id !== me) {
            return error(request, env, 400, "bad_media_key",
              "media_key must be a key returned by POST /media.");
          }
          mediaOwnedByMe = true;
          storedMediaMime = mediaObject.content_type;
          storedMediaSize = mediaObject.size;
          if (kind === "image" && !storedMediaMime.startsWith("image/")) {
            return error(request, env, 400, "bad_media_type", "Image messages need an image.");
          }
          if (kind === "voice" && !storedMediaMime.startsWith("audio/")) {
            return error(request, env, 400, "bad_media_type", "Voice messages need audio.");
          }
          if (kind === "gif" && storedMediaMime !== "image/gif" &&
              !storedMediaMime.startsWith("video/")) {
            return error(request, env, 400, "bad_media_type", "GIF messages need a GIF or video.");
          }
        }
        const replyToId = typeof body.reply_to_id === "string" && body.reply_to_id ? body.reply_to_id : null;
        if (replyToId) {
          const target = await env.DB.prepare(
            "SELECT id FROM messages WHERE id = ? AND conversation_id = ?",
          ).bind(replyToId, conversationId).first();
          if (!target) return error(request, env, 400, "bad_reply_to", "reply_to_id must be a message in this conversation.");
        }
        const clientId = body.client_id === undefined ? `srv-${crypto.randomUUID()}` : body.client_id;
        if (!validClientId(clientId)) {
          return error(request, env, 400, "bad_client_id", "client_id must be 8-64 chars.");
        }
        const messageId = crypto.randomUUID();
        const now = Date.now();
        // Gif-bot attribution only for a conversion result the
        // sender actually uploaded: media_key owned by the sender
        // is required, an external URL / name prefix alone must
        // not let anyone forge bot-sent messages.
        const senderId = dmOther?.username === "gif" && kind === "gif" &&
          mediaOwnedByMe && mediaKey &&
          typeof body.media_name === "string" &&
          body.media_name.startsWith("dixlen-gif-bot-") ? dmOther.id : me;
        try {
          const expiresAt = conv.disappearing_seconds > 0
            ? now + conv.disappearing_seconds * 1000 : null;
          await env.DB.prepare(
            `INSERT INTO messages (id, conversation_id, sender_id, body, kind, reply_to_id,
               sticker_id, media_key, media_url, media_name, media_mime, media_size,
               client_id, expires_at, enc, iv, post_id, duration_ms,
               context_text, context_username, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).bind(
            messageId, conversationId, senderId, text, kind, replyToId, stickerId,
            mediaKey, mediaUrlField,
            typeof body.media_name === "string" && kind !== "story_reply" && kind !== "note_reply"
              ? body.media_name.slice(0, 255) : null,
            snapshotMediaMime ?? storedMediaMime ??
              (typeof body.media_mime === "string" && kind !== "note_reply" && !mediaKey
                ? body.media_mime.slice(0, 127) : null),
            storedMediaSize ??
              (typeof body.media_size === "number" && Number.isFinite(body.media_size) && kind !== "story_reply" && kind !== "note_reply" && !mediaKey
                ? Math.round(body.media_size) : null),
            clientId, expiresAt, enc, iv, postId, durationMs,
            contextText, contextUsername, now,
          ).run();
        } catch {
          // Idempotent retry: same sender + client_id already stored.
          const existing = await env.DB.prepare(
            `${messageSelect()} WHERE m.sender_id = ? AND m.client_id = ?`,
          ).bind(me, clientId).first<MessageRow>();
          if (existing) {
            return json(request, env, {
              message: await serializeWithReactions(env, existing, origin, me), duplicate: true,
            });
          }
          return error(request, env, 500, "insert_failed", "Could not store the message.");
        }
        // Sending un-hides a chat I had deleted.
        await upsertPref(env, me, conversationId, { deleted_at: null });
        const stored = await getMessage(env, messageId);
        const message = serializeMessage(stored!, origin, []);
        await broadcast(env, conversationId, { type: "message:new", message });

        // DM message notification for the other participant
        // (throttled to one unread row per conversation, muted
        // chats and bots skipped — see notify()). Groups and
        // channels create none in this version.
        if (conv.kind === "dm" && dmOther && dmOther.is_bot !== 1) {
          await notify(env, {
            userId: dmOther.id, actorId: me, type: "message", conversationId,
          });
        }

        // Bot wake-on-message: DM partner is a bot, or a group
        // message @mentions a bot participant. Without a provider
        // key this is the honest offline note; with one, the bot
        // replies for real (see maybeBotReply).
        let botNote: Awaited<ReturnType<typeof maybeBotReply>> | null = null;
        if (dmOther?.is_bot === 1) {
          botNote = await maybeBotReply(env, conversationId, dmOther, origin, me);
        } else if ((conv.kind === "group" || conv.kind === "channel") &&
                   typeof body.body === "string") {
          const mention = body.body.match(/@([a-z0-9_]{2,30})/i);
          if (mention) {
            const botRow = await env.DB.prepare(
              `SELECT u.id, u.username, u.display_name, u.bio, u.avatar_key,
                      u.is_bot, u.is_private, u.public_key, u.created_at
               FROM participants p JOIN users u ON u.id = p.user_id
               WHERE p.conversation_id = ? AND u.is_bot = 1
                 AND u.username = ?`,
            ).bind(conversationId, mention[1].toLowerCase())
              .first<UserRow>();
            if (botRow) {
              botNote = await maybeBotReply(env, conversationId, botRow, origin, me);
            }
          }
        }
        return json(request, env, { message, ...(botNote ?? {}) }, 201);
      }

      const msgMatch = sub.match(/^\/messages\/([^/]+)(\/reactions|\/forward|\/hide)?$/);
      if (msgMatch) {
        const messageId = decodeURIComponent(msgMatch[1]);
        const action = msgMatch[2] ?? "";
        const row = await getMessage(env, messageId);
        if (!row || row.conversation_id !== conversationId) {
          return error(request, env, 404, "not_found", "No such message in this conversation.");
        }

        if (action === "" && method === "PATCH") {
          const editLimit = await checkRateLimit(env.DB, `message_edit:${me}`, 60);
          if (!editLimit.allowed) return rateLimited(request, env, editLimit);
          if (row.sender_id !== me) return error(request, env, 403, "not_yours", "You can only edit your own messages.");
          if (row.deleted_at) return error(request, env, 400, "message_deleted", "Deleted messages cannot be edited.");
          if (row.kind === "sticker" || row.kind === "post_share" || row.kind === "voice" || row.kind === "gif" || row.kind === "story_reply" || row.kind === "note_reply") {
            return error(request, env, 400, "not_editable", "This kind of message cannot be edited.");
          }
          const body = await readJson(request);
          // Encrypted text edits carry fresh ciphertext + iv, same
          // contract as sending. A plaintext edit of an encrypted
          // message is refused (it would downgrade the chat), and
          // only text can become encrypted.
          const enc = body?.enc === 1 || body?.enc === true ? 1 : 0;
          if (body?.enc !== undefined && body.enc !== 0 && body.enc !== false && enc !== 1) {
            return error(request, env, 400, "bad_enc", "enc must be 1 (encrypted) or omitted/0.");
          }
          // Encryption state is preserved exactly: an encrypted
          // message stays encrypted (fresh ciphertext+iv), a plain
          // message cannot be silently converted either.
          if ((row.enc === 1) !== (enc === 1)) {
            return error(request, env, 400, "not_editable", "This message cannot be edited on this device.");
          }
          let iv: string | null = null;
          if (enc === 1) {
            if (row.kind !== "text") {
              return error(request, env, 400, "bad_enc", "Only text messages can be encrypted (enc=1).");
            }
            if (!validCiphertext(body?.body)) {
              return error(request, env, 400, "bad_body", "Encrypted body must be base64 ciphertext of at most 64k characters.");
            }
            if (!validIv(body?.iv)) {
              return error(request, env, 400, "bad_iv", "iv (base64/base64url, 8-64 chars) is required for encrypted messages.");
            }
            iv = body.iv;
          }
          const text = enc === 1
            ? (body?.body as string)
            : typeof body?.body === "string" ? body.body.trim() : null;
          if (text === null || (enc === 0 && (text.length > 4000 || (row.kind === "text" && text.length === 0)))) {
            return error(request, env, 400, "bad_body", "Message must be 1-4000 characters.");
          }
          const now = Date.now();
          await env.DB.prepare("UPDATE messages SET body = ?, enc = ?, iv = ?, edited_at = ? WHERE id = ?")
            .bind(text, enc, iv, now, messageId).run();
          const updated = await getMessage(env, messageId);
          const message = await serializeWithReactions(env, updated!, origin, me);
          await broadcast(env, conversationId, { type: "message:edited", message });
          return json(request, env, { message });
        }

        if (action === "" && method === "DELETE") {
          if (row.sender_id !== me) return error(request, env, 403, "not_yours", "You can only delete your own messages.");
          if (!row.deleted_at) {
            const now = Date.now();
            const deletedMediaKey = row.media_key;
            await env.DB.prepare(
              `UPDATE messages SET deleted_at = ?, body = '', sticker_id = NULL,
                 media_key = NULL, media_url = NULL, media_name = NULL,
                 media_mime = NULL, media_size = NULL,
                 enc = 0, iv = NULL, post_id = NULL, duration_ms = NULL,
                 context_text = NULL, context_username = NULL
               WHERE id = ?`,
            ).bind(now, messageId).run();
            // Bytes too, once nothing else references the key
            // (a forward of the same media keeps it alive).
            await deleteUnreferencedMedia(env, [deletedMediaKey]);
          }
          const updated = await getMessage(env, messageId);
          const message = await serializeWithReactions(env, updated!, origin, me);
          await broadcast(env, conversationId, {
            type: "message:deleted", conversation_id: conversationId, message_id: messageId, message,
          });
          return json(request, env, { ok: true, message });
        }

        // Hide-for-me (server-side, migration 0022): the message
        // disappears from MY history on every device; everyone
        // else still sees it. DELETE un-hides.
        if (action === "/hide" && method === "POST") {
          await env.DB.prepare(
            `INSERT OR IGNORE INTO message_hides (user_id, message_id, created_at)
             VALUES (?, ?, ?)`,
          ).bind(me, messageId, Date.now()).run();
          return json(request, env, { ok: true, hidden: true, message_id: messageId });
        }
        if (action === "/hide" && method === "DELETE") {
          await env.DB.prepare(
            "DELETE FROM message_hides WHERE user_id = ? AND message_id = ?",
          ).bind(me, messageId).run();
          return json(request, env, { ok: true, hidden: false, message_id: messageId });
        }

        if (action === "/reactions" && (method === "POST" || method === "DELETE")) {
          const reactionLimit = await checkRateLimit(env.DB, `message_reactions:${me}`, 60);
          if (!reactionLimit.allowed) return rateLimited(request, env, reactionLimit);
          if (row.deleted_at) return error(request, env, 400, "message_deleted", "Cannot react to a deleted message.");
          const body = method === "POST" ? await readJson(request) : null;
          const emoji = method === "POST" ? body?.emoji : url.searchParams.get("emoji");
          if (!validEmoji(emoji)) {
            return error(request, env, 400, "bad_emoji", "emoji must be one of the supported reaction emojis.");
          }
          const existing = await env.DB.prepare(
            "SELECT 1 AS ok FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?",
          ).bind(messageId, me, emoji).first();
          if (method === "POST" && !existing && row.sender_id !== me) {
            const blocked = await env.DB.prepare(
              `SELECT 1 AS ok FROM blocks
               WHERE (blocker_id = ? AND blocked_id = ?)
                  OR (blocker_id = ? AND blocked_id = ?)`,
            ).bind(me, row.sender_id, row.sender_id, me).first();
            if (blocked) {
              return error(request, env, 403, "blocked",
                "You cannot react to this user's messages.");
            }
          }
          let active: boolean;
          if (method === "POST" && !existing) {
            await env.DB.prepare(
              "INSERT OR IGNORE INTO message_reactions (message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)",
            ).bind(messageId, me, emoji, Date.now()).run();
            active = true;
          } else {
            // POST on an existing reaction toggles it off; DELETE removes.
            await env.DB.prepare(
              "DELETE FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?",
            ).bind(messageId, me, emoji).run();
            active = false;
          }
          const reactions = (await reactionsFor(env, [messageId], me)).get(messageId) ?? [];
          await broadcast(env, conversationId, {
            type: "reaction:update", conversation_id: conversationId,
            message_id: messageId, actor_id: me, reactions,
          });
          return json(request, env, { message_id: messageId, emoji, active, reactions });
        }

        if (action === "/forward" && method === "POST") {
          if (row.deleted_at) return error(request, env, 400, "message_deleted", "Cannot forward a deleted message.");
          if (row.expires_at !== null && row.expires_at !== undefined &&
              row.expires_at <= Date.now()) {
            return error(request, env, 410, "message_expired", "This message has expired.");
          }
          // Shared-post forwards re-check the post at forward time:
          // scheduled/expired/private/blocked since the original
          // share must not leak into a new conversation.
          if (row.post_id && (row.kind === "post_share" || row.kind === "story_reply")) {
            const sharedPost = await env.DB.prepare(
              `SELECT p.author_id, p.kind, p.created_at, p.publish_at,
                      u.is_private AS author_is_private
               FROM posts p JOIN users u ON u.id = p.author_id
               WHERE p.id = ?`,
            ).bind(row.post_id).first<{
              author_id: string; kind: string; created_at: number;
              publish_at: number | null; author_is_private: number;
            }>();
            if (!sharedPost || isExpiredStory(sharedPost.kind, sharedPost.created_at) ||
                isScheduledPost(sharedPost.publish_at) ||
                (sharedPost.author_is_private === 1 && sharedPost.author_id !== me) ||
                !(await canViewAuthor(env, sharedPost.author_id, me))) {
              return error(request, env, 404, "not_found", "No such post.");
            }
          }
          if (row.enc === 1) {
            return error(request, env, 400, "encrypted_not_forwardable", "Encrypted messages cannot be forwarded; re-encrypt for the new recipient.");
          }
          const body = await readJson(request);
          const targetId = typeof body?.to_conversation_id === "string" ? body.to_conversation_id : "";
          const target = await getConversation(env, targetId);
          if (!target) return error(request, env, 404, "not_found", "No such target conversation.");
          const targetRole = await getRole(env, targetId, me);
          if (!targetRole) return error(request, env, 403, "forbidden", "You are not in the target conversation.");
          if (!canPost(target, targetRole)) {
            return error(request, env, 403, "channel_read_only", "Only the channel owner/admins can post there.");
          }
          if (target.kind === "dm") {
            const dmBlocked = await env.DB.prepare(
              `SELECT 1 AS ok FROM participants p
               JOIN blocks b ON
                 (b.blocker_id = p.user_id AND b.blocked_id = ?)
                 OR (b.blocked_id = p.user_id AND b.blocker_id = ?)
               WHERE p.conversation_id = ? AND p.user_id != ?
               LIMIT 1`,
            ).bind(me, me, targetId, me).first();
            if (dmBlocked) {
              return error(request, env, 403, "blocked", "You cannot message this user.");
            }
          }
          // Forwards create messages too; same 60/min budget.
          const limit = await checkRateLimit(env.DB, `messages:${me}`, 60);
          if (!limit.allowed) return rateLimited(request, env, limit);
          const newId = crypto.randomUUID();
          const fwdNow = Date.now();
          await env.DB.prepare(
            `INSERT INTO messages (id, conversation_id, sender_id, body, kind, forwarded_from_id,
               sticker_id, media_key, media_url, media_name, media_mime, media_size,
               client_id, expires_at, post_id, duration_ms,
               context_text, context_username, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).bind(
            newId, targetId, me, row.body, row.kind, row.id, row.sticker_id,
            row.media_key, row.media_url, row.media_name, row.media_mime, row.media_size,
            `fwd-${crypto.randomUUID()}`,
            target.disappearing_seconds > 0 ? fwdNow + target.disappearing_seconds * 1000 : null,
            row.post_id ?? null, row.duration_ms ?? null,
            row.context_text ?? null, row.context_username ?? null,
            fwdNow,
          ).run();
          await upsertPref(env, me, targetId, { deleted_at: null });
          const stored = await getMessage(env, newId);
          const message = serializeMessage(stored!, origin, []);
          await broadcast(env, targetId, { type: "message:new", message });
          // A forward into a DM is a new message there too.
          await notifyDmMessage(env, targetId, me);
          return json(request, env, { message, conversation_id: targetId }, 201);
        }
      }

      if (sub === "/nickname" && method === "PUT") {
        const body = await readJson(request);
        const username = typeof body?.username === "string" ? body.username.toLowerCase() : "";
        const nickname = typeof body?.nickname === "string" ? body.nickname.trim() : null;
        if (!username || nickname === null || nickname.length > 50) {
          return error(request, env, 400, "bad_nickname", "Send {username, nickname} with nickname at most 50 chars (empty clears).");
        }
        const target = await env.DB.prepare(
          "SELECT id, username FROM users WHERE username = ?",
        ).bind(username).first<{ id: string; username: string }>();
        if (!target) return error(request, env, 404, "not_found", "No such user.");
        const targetRole = await getRole(env, conversationId, target.id);
        if (!targetRole) {
          return error(request, env, 400, "not_participant", "That user is not in this conversation.");
        }
        if (nickname === "") {
          await env.DB.prepare(
            "DELETE FROM conversation_nicknames WHERE conversation_id = ? AND setter_id = ? AND target_id = ?",
          ).bind(conversationId, me, target.id).run();
        } else {
          await env.DB.prepare(
            `INSERT INTO conversation_nicknames (conversation_id, setter_id, target_id, nickname, updated_at)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(conversation_id, setter_id, target_id)
             DO UPDATE SET nickname = excluded.nickname, updated_at = excluded.updated_at`,
          ).bind(conversationId, me, target.id, nickname, Date.now()).run();
        }
        return json(request, env, {
          ok: true, username: target.username,
          nickname: nickname === "" ? null : nickname,
          nicknames: await nicknamesFor(env, conversationId, me),
        });
      }

      if (sub === "/disappearing" && method === "PUT") {
        if (isSaved) return savedPermanent();
        if ((conv.kind === "group" || conv.kind === "channel") &&
            role !== "owner" && role !== "admin") {
          return error(request, env, 403, "forbidden", "Only the owner or an admin can change disappearing messages.");
        }
        const body = await readJson(request);
        const seconds = body?.seconds;
        // 1s exists for testing the expiry path end to end.
        const allowed = [0, 1, 3600, 86400, 604800, 2592000];
        if (typeof seconds !== "number" || !allowed.includes(seconds)) {
          return error(request, env, 400, "bad_seconds", "seconds must be one of 0, 3600, 86400, 604800, 2592000.");
        }
        await env.DB.prepare("UPDATE conversations SET disappearing_seconds = ? WHERE id = ?")
          .bind(seconds, conversationId).run();
        conv.disappearing_seconds = seconds;
        await broadcast(env, conversationId, {
          type: "disappearing:update", conversation_id: conversationId,
          disappearing_seconds: seconds, actor_id: me, username: auth.username,
        });
        return json(request, env, {
          ok: true, conversation_id: conversationId,
          disappearing_seconds: seconds, conversation: await conversationMeta(),
        });
      }

      if (sub === "/theme" && method === "PUT") {
        const body = await readJson(request);
        const themeIndex = (body?.theme_index ?? null) as number | null;
        const wallpaperKey = (body?.wallpaper_key ?? null) as string | null;
        if (themeIndex !== null && (!Number.isInteger(themeIndex) || themeIndex < 0 || themeIndex > 7)) {
          return error(request, env, 400, "bad_theme", "theme_index must be 0-7 or null.");
        }
        if (wallpaperKey !== null && typeof wallpaperKey !== "string") {
          return error(request, env, 400, "bad_wallpaper", "wallpaper_key must be a string or null.");
        }
        if (wallpaperKey) {
          const media = await env.DB.prepare("SELECT content_type, owner_id FROM media_objects WHERE key = ?").bind(wallpaperKey).first<{content_type:string; owner_id:string}>();
          if (!media || media.owner_id !== me || !media.content_type.startsWith("image/")) return error(request, env, 400, "bad_wallpaper", "Wallpaper must be an image you uploaded.");
        }
        const oldWallpaper = conv.wallpaper_key ?? null;
        await env.DB.prepare("UPDATE conversations SET theme_index = ?, wallpaper_key = ? WHERE id = ?").bind(themeIndex, wallpaperKey, conversationId).run();
        if (oldWallpaper && oldWallpaper !== wallpaperKey) {
          await deleteUnreferencedMedia(env, [oldWallpaper]);
        }
        conv.theme_index = themeIndex; conv.wallpaper_key = wallpaperKey;
        const theme = { theme_index: themeIndex, wallpaper_key: wallpaperKey, wallpaper_url: mediaUrl(origin, wallpaperKey) };
        await broadcast(env, conversationId, { type: "theme:update", conversation_id: conversationId, ...theme, actor_id: me });
        return json(request, env, { ok: true, ...theme, conversation: await conversationMeta() });
      }

      if (sub === "/pin" && method === "POST") {
        if ((conv.kind === "group" || conv.kind === "channel") &&
            role !== "owner" && role !== "admin") {
          return error(request, env, 403, "forbidden", "Only the owner or an admin can pin messages.");
        }
        const body = await readJson(request);
        if (!body || !("message_id" in body)) {
          return error(request, env, 400, "bad_body", "Send {message_id} or {message_id: null} to unpin.");
        }
        const messageId = body.message_id === null ? null : body.message_id;
        if (messageId !== null && typeof messageId !== "string") {
          return error(request, env, 400, "bad_body", "message_id must be a string or null.");
        }
        let preview = null;
        if (messageId) {
          const target = await getMessage(env, messageId);
          if (!target || target.conversation_id !== conversationId) {
            return error(request, env, 404, "not_found", "No such message in this conversation.");
          }
          if (target.deleted_at) return error(request, env, 400, "message_deleted", "Cannot pin a deleted message.");
          preview = messagePreview(target);
        }
        await env.DB.prepare("UPDATE conversations SET pinned_message_id = ? WHERE id = ?")
          .bind(messageId, conversationId).run();
        await broadcast(env, conversationId, {
          type: "pin:update", conversation_id: conversationId,
          pinned_message_id: messageId, pinned_message: preview,
        });
        return json(request, env, { pinned_message_id: messageId, pinned_message: preview });
      }

      if (sub === "/mute" && method === "POST") {
        const body = await readJson(request);
        if (typeof body?.muted !== "boolean") {
          return error(request, env, 400, "bad_body", "Send {muted: true|false}.");
        }
        await upsertPref(env, me, conversationId, { muted: body.muted ? 1 : 0 });
        return json(request, env, { muted: body.muted });
      }

      if (sub === "/clear" && (method === "POST" || method === "DELETE")) {
        if (isSaved) return savedPermanent();
        const now = Date.now();
        await upsertPref(env, me, conversationId, { cleared_before_at: now });
        await env.DB.prepare(
          "UPDATE participants SET last_read_at = ? WHERE conversation_id = ? AND user_id = ?",
        ).bind(now, conversationId, me).run();
        return json(request, env, { cleared_before_at: now });
      }

      if (sub === "/delete-chat" && method === "POST") {
        if (isSaved) return savedPermanent();
        const now = Date.now();
        await upsertPref(env, me, conversationId, { deleted_at: now });
        return json(request, env, { deleted_at: now });
      }

      // DELETE /conversations/:id -- same per-user semantics as
      // delete-chat (hide from my list until a new message; the
      // other side keeps everything). Saved Messages: permanent.
      if (sub === "" && method === "DELETE") {
        if (isSaved) return savedPermanent();
        const now = Date.now();
        await upsertPref(env, me, conversationId, { deleted_at: now });
        return json(request, env, {
          ok: true, conversation_id: conversationId, deleted_at: now,
        });
      }

      // Leave a conversation. Group/channel: my participant row
      // goes (an owner leaving promotes the next admin/member;
      // the last one out reaps the conversation). DM: there is
      // nobody to leave to, so it hides like delete-chat.
      // Saved Messages: permanent, 403.
      if (sub === "/leave" && (method === "POST" || method === "DELETE")) {
        if (isSaved) return savedPermanent();
        if (conv.kind === "dm") {
          const now = Date.now();
          await upsertPref(env, me, conversationId, { deleted_at: now });
          return json(request, env, {
            ok: true, left: false, conversation_id: conversationId,
            kind: conv.kind, deleted_at: now,
          });
        }
        await env.DB.batch([
          env.DB.prepare(
            "DELETE FROM conversation_nicknames WHERE conversation_id = ? AND (setter_id = ? OR target_id = ?)",
          ).bind(conversationId, me, me),
          env.DB.prepare(
            "DELETE FROM conversation_prefs WHERE conversation_id = ? AND user_id = ?",
          ).bind(conversationId, me),
          env.DB.prepare(
            "DELETE FROM participants WHERE conversation_id = ? AND user_id = ?",
          ).bind(conversationId, me),
        ]);
        const remaining = await env.DB.prepare(
          `SELECT user_id, role FROM participants WHERE conversation_id = ?
           ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END,
                    user_id`,
        ).bind(conversationId).all<{ user_id: string; role: string }>();
        if (remaining.results.length === 0) {
          const { results: reapMedia } = await env.DB.prepare(
            `SELECT media_key AS key FROM messages
             WHERE conversation_id = ? AND media_key IS NOT NULL
             LIMIT 200`,
          ).bind(conversationId).all<{ key: string }>()
            .catch(() => ({ results: [] as Array<{ key: string }> }));
          await env.DB.batch([
            env.DB.prepare(
              `DELETE FROM message_reactions WHERE message_id IN (
                 SELECT id FROM messages WHERE conversation_id = ?)`,
            ).bind(conversationId),
            env.DB.prepare(
              `UPDATE messages SET reply_to_id = NULL WHERE reply_to_id IN (
                 SELECT id FROM messages WHERE conversation_id = ?)`,
            ).bind(conversationId),
            env.DB.prepare("DELETE FROM messages WHERE conversation_id = ?")
              .bind(conversationId),
            env.DB.prepare("DELETE FROM notifications WHERE conversation_id = ?")
              .bind(conversationId),
            env.DB.prepare("DELETE FROM ws_tickets WHERE conversation_id = ?")
              .bind(conversationId),
            env.DB.prepare("DELETE FROM conversations WHERE id = ?")
              .bind(conversationId),
          ]);
          await deleteUnreferencedMedia(env, [
            ...reapMedia.map((r) => r.key),
            conv.avatar_key, conv.wallpaper_key,
          ], 200);
          return json(request, env, {
            ok: true, left: true, conversation_id: conversationId,
            kind: conv.kind, member_count: 0,
          });
        }
        if (conv.owner_id === me) {
          const next = remaining.results[0];
          await env.DB.batch([
            env.DB.prepare(
              "UPDATE participants SET role = 'owner' WHERE conversation_id = ? AND user_id = ?",
            ).bind(conversationId, next.user_id),
            env.DB.prepare(
              "UPDATE conversations SET owner_id = ? WHERE id = ?",
            ).bind(next.user_id, conversationId),
          ]);
        }
        await broadcast(env, conversationId, {
          type: "participants:update", conversation_id: conversationId,
          added: [], left: [auth.username],
          member_count: remaining.results.length,
        });
        return json(request, env, {
          ok: true, left: true, conversation_id: conversationId,
          kind: conv.kind, member_count: remaining.results.length,
        });
      }

      if (sub === "/read" && method === "POST") {
        const now = Date.now();
        await env.DB.batch([
          env.DB.prepare(
            "UPDATE participants SET last_read_at = ? WHERE conversation_id = ? AND user_id = ?",
          ).bind(now, conversationId, me),
          // Reading the chat also clears its message notification,
          // so the badge never points at a chat already seen.
          env.DB.prepare(
            `UPDATE notifications SET read_at = ?
             WHERE user_id = ? AND conversation_id = ? AND type = 'message'
               AND read_at IS NULL`,
          ).bind(now, me, conversationId),
        ]);
        await broadcast(env, conversationId, { type: "read", user_id: me, read_at: now });
        return json(request, env, { read_at: now });
      }
    }

    return error(request, env, 404, "not_found", "No such route.");
}

interface PostRow {
  id: string;
  author_id: string;
  kind: string;
  caption: string;
  media_key: string | null;
  media_type: string | null;
  created_at: number;
  publish_at?: number | null;
  views?: number;
  external_share_count?: number;
  // Idempotency key from POST /posts (migration 0017).
  client_id?: string | null;
  poster_key?: string | null;
  // Adaptive variants (0034): client-transcoded 360p/720p keys +
  // client-probed source duration.
  media_360_key?: string | null;
  media_720_key?: string | null;
  media_duration_ms?: number | null;
  quoted_post_id?: string | null;
  audio_id?: string | null;
  audio_mode?: string | null;
  audio_volume?: number | null;
  audio_title?: string | null;
  audio_owner_username?: string | null;
  audio_media_key?: string | null;
  audio_use_count?: number;
  archived_at?: number | null;
  deleted_at?: number | null;
}

function serializePost(
  post: PostRow & {
    repost_count?: number; reposted_by_me?: number | boolean;
    like_count?: number; liked_by_me?: number | boolean;
    save_count?: number; saved_by_me?: number | boolean;
    comment_count?: number;
    share_count?: number;
    reposted_at?: number | null;
    reactions_json?: string;
    reactions?: PostReactionSummary[];
    my_reaction?: string | null;
  },
  author: UserRow, origin: string,
) {
  // Counts come from the DB subqueries in postSelect; the
  // defaults here are only exact for a just-created post (the
  // one caller that serializes without the joined read).
  const reactions = normalizeReactionSummary(
    post.reactions ?? post.reactions_json,
  );
  return {
    id: post.id,
    kind: post.kind,
    archived_at: post.archived_at ?? null,
    deleted_at: post.deleted_at ?? null,
    caption: post.caption,
    media_key: post.media_key,
    media_url: mediaUrl(origin, post.media_key),
    media_360_key: post.media_360_key ?? null,
    media_360_url: mediaUrl(origin, post.media_360_key ?? null),
    media_720_key: post.media_720_key ?? null,
    media_720_url: mediaUrl(origin, post.media_720_key ?? null),
    media_duration_ms: post.media_duration_ms ?? null,
    // Adaptive ladder for video posts, smallest first; original
    // height is unknown server-side (null). Images/text get [].
    media_variants: post.media_type?.startsWith("video/") && post.media_key
      ? [
          ...(post.media_360_key && post.media_360_key !== post.media_key
            ? [{ label: "360p", height: 360,
                 url: mediaUrl(origin, post.media_360_key) }]
            : []),
          ...(post.media_720_key && post.media_720_key !== post.media_key
            ? [{ label: "720p", height: 720,
                 url: mediaUrl(origin, post.media_720_key) }]
            : []),
          { label: "original", height: null as number | null,
            url: mediaUrl(origin, post.media_key) },
        ]
      : [],
    poster_key: post.poster_key ?? null,
    poster_url: mediaUrl(origin, post.poster_key ?? null),
    quoted_post_id: post.quoted_post_id ?? null,
    audio: post.audio_id ? {
      id: post.audio_id,
      title: post.audio_title ?? "Original audio",
      owner_username: post.audio_owner_username ?? author.username,
      media_url: mediaUrl(origin, post.audio_media_key ?? post.media_key),
      mode: post.audio_mode ?? "original",
      volume: post.audio_volume ?? 100,
      use_count: post.audio_use_count ?? 1,
    } : null,
    media_type: post.media_type,
    created_at: post.created_at,
    author_id: post.author_id,
    author_username: author.username,
    author_display_name: author.display_name,
    author_avatar_url: mediaUrl(origin, author.avatar_key ?? null),
    repost_count: post.repost_count ?? 0,
    reposted_by_me: post.reposted_by_me === 1 || post.reposted_by_me === true,
    like_count: post.like_count ?? 0,
    liked_by_me: post.liked_by_me === 1 || post.liked_by_me === true,
    save_count: post.save_count ?? 0,
    saved_count: post.save_count ?? 0,
    saved_by_me: post.saved_by_me === 1 || post.saved_by_me === true,
    comment_count: post.comment_count ?? 0,
    comments_count: post.comment_count ?? 0,
    reactions,
    reaction_count: reactions.reduce((sum, r) => sum + r.count, 0),
    my_reaction: normalizeReaction(post.my_reaction),
    client_id: post.client_id ?? null,
    view_count: post.views ?? 0,
    share_count: post.share_count ?? post.external_share_count ?? 0,
    publish_at: post.publish_at ?? post.created_at,
    scheduled: isScheduledPost(post.publish_at),
    ...(post.reposted_at ? { reposted_at: post.reposted_at } : {}),
    author: publicUser(author, origin),
  };
}

// One Durable Object per conversation: realtime fan-out, presence,
// typing. Hibernation-safe — per-connection state lives in
// serializeAttachment, never only in memory. Works identically for
// DM, group and channel rooms (room name = conversation id).
interface Attachment {
  userId: string;
  username: string;
}

export class ConversationRoom extends DurableObject<Env> {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/broadcast" && request.method === "POST") {
      const event = await request.text();
      for (const ws of this.ctx.getWebSockets()) {
        try {
          ws.send(event);
        } catch {
          // dead socket; close handler cleans up presence
        }
      }
      return new Response(null, { status: 204 });
    }

    if (request.headers.get("Upgrade") === "websocket") {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      const attachment: Attachment = {
        userId: request.headers.get("x-user-id") ?? "",
        username: request.headers.get("x-username") ?? "",
      };
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment(attachment);
      this.broadcastPresence();
      return new Response(null, { status: 101, webSocket: client });
    }

    return new Response("Not found", { status: 404 });
  }

  private onlineUserIds(): string[] {
    const ids = new Set<string>();
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as Attachment | null;
      if (att?.userId) ids.add(att.userId);
    }
    return [...ids];
  }

  private broadcastPresence(): void {
    const event = JSON.stringify({ type: "presence", online: this.onlineUserIds() });
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(event);
      } catch {
        // ignore
      }
    }
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    if (typeof raw !== "string") return;
    let event: { type?: string };
    try {
      event = JSON.parse(raw);
    } catch {
      return;
    }
    const att = ws.deserializeAttachment() as Attachment | null;
    if (!att) return;

    if (event.type === "ping") {
      ws.send(JSON.stringify({ type: "pong" }));
      return;
    }
    if (event.type === "typing:start" || event.type === "typing:stop") {
      const out = JSON.stringify({ type: event.type, user_id: att.userId, username: att.username });
      for (const peer of this.ctx.getWebSockets()) {
        if (peer === ws) continue;
        try {
          peer.send(out);
        } catch {
          // ignore
        }
      }
    }
    // Read receipts go through POST /read (persisted), then broadcast.
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    try {
      ws.close();
    } catch {
      // already closed
    }
    this.broadcastPresence();
  }

  async webSocketError(): Promise<void> {
    this.broadcastPresence();
  }
}
