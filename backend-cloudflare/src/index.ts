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
  hashPassword, randomToken, sha256Hex, signJwt, verifyJwt,
  verifyPassword, type JwtPayload,
} from "./auth";
import { checkRateLimit, clientIp, type RateLimitResult } from "./ratelimit";
import {
  validBio, validCiphertext, validClientId, validDisplayName, validDurationMs,
  validEmoji, validGifRef, validGifUrl, validIv, validMessageBody, validPassword,
  validPublicKeyJwk, validTitle, validUsername,
} from "./validate";

export interface Env {
  DB: D1Database;
  CONVERSATION: DurableObjectNamespace<ConversationRoom>;
  MEDIA?: R2Bucket;
  JWT_SECRET: string;
  ALLOWED_ORIGINS: string;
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
// patterns; the is_bot arm makes that guarantee explicit).
function visibleAuthorSql(userAlias = "u"): string {
  return `(${userAlias}.is_bot = 1 OR NOT ${testUsernameSql(`${userAlias}.username`)})`;
}

// Stories live 24h from creation, then they are gone everywhere.
const STORY_TTL_MS = 24 * 60 * 60 * 1000;
function storyCutoff(now = Date.now()): number {
  return now - STORY_TTL_MS;
}
function isExpiredStory(kind: string, createdAt: number, now = Date.now()): boolean {
  return kind === "story" && createdAt <= storyCutoff(now);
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
  // E2E public key as stored JWK JSON text (migration 0006);
  // optional because not every select fetches it.
  public_key?: string | null;
  created_at: number;
}

interface ConversationRow {
  id: string;
  kind: "dm" | "group" | "channel";
  title: string | null;
  owner_id: string | null;
  pinned_message_id: string | null;
  // Group/channel avatar media key (migration 0009); null for DMs
  // and groups/channels that never set one.
  avatar_key: string | null;
  disappearing_seconds: number;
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
  created_at: number;
  // Joined sender / reply-preview fields (see MESSAGE_SELECT).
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
  user_ids: string[];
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

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const data = await request.json();
    return typeof data === "object" && data !== null ? (data as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function authenticate(request: Request, env: Env): Promise<JwtPayload | null> {
  const header = request.headers.get("Authorization") ?? "";
  if (!header.startsWith("Bearer ")) return null;
  return verifyJwt(header.slice(7), env.JWT_SECRET);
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

function publicUser(row: UserRow, origin: string) {
  return {
    id: row.id,
    username: row.username,
    display_name: row.display_name,
    bio: row.bio ?? "",
    avatar_key: row.avatar_key ?? null,
    avatar_url: mediaUrl(origin, row.avatar_key ?? null),
    is_bot: row.is_bot === 1,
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
  author_public_key: string | null;
  author_bio: string;
  author_created_at: number;
  repost_count: number;
  reposted_by_me: number;
  like_count: number;
  liked_by_me: number;
  reposted_at?: number | null;
}

function postSelect(extra = ""): string {
  return `SELECT p.*, u.username AS author_username,
                 u.display_name AS author_display_name,
                 u.avatar_key AS author_avatar_key, u.is_bot AS author_is_bot, u.public_key AS author_public_key,
                 u.bio AS author_bio, u.created_at AS author_created_at,
                 (SELECT COUNT(*) FROM reposts r WHERE r.post_id = p.id) AS repost_count,
                 EXISTS(SELECT 1 FROM reposts r2 WHERE r2.post_id = p.id AND r2.user_id = ?) AS reposted_by_me,
                 (SELECT COUNT(*) FROM post_likes l WHERE l.post_id = p.id) AS like_count,
                 EXISTS(SELECT 1 FROM post_likes l2 WHERE l2.post_id = p.id AND l2.user_id = ?) AS liked_by_me
                 ${extra}
          FROM posts p JOIN users u ON u.id = p.author_id`;
}

function serializeJoinedPost(post: PostJoined, origin: string) {
  return serializePost(post, {
    id: post.author_id, username: post.author_username,
    display_name: post.author_display_name, bio: post.author_bio,
    avatar_key: post.author_avatar_key, is_bot: post.author_is_bot,
    public_key: post.author_public_key,
    created_at: post.author_created_at,
  }, origin);
}

// First bind is always the requester id ("" when anonymous) for
// reposted_by_me; then the WHERE binds; then limit.
async function fetchPosts(
  env: Env, origin: string, me: string, where: string, binds: unknown[],
  limit: number, order = "p.created_at DESC, p.id DESC", extraSelect = "",
  extraFrom = "",
) {
  const { results } = await env.DB.prepare(
    `${postSelect(extraSelect)} ${extraFrom} ${where ? `WHERE ${where}` : ""}
     ORDER BY ${order} LIMIT ?`,
  ).bind(me, me, ...binds, limit).all<PostJoined>();
  return results.map((post) => serializeJoinedPost(post, origin));
}

async function userCounts(env: Env, userId: string) {
  const row = await env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM posts WHERE author_id = ? AND kind = 'post') AS posts,
       (SELECT COUNT(*) FROM posts WHERE author_id = ? AND kind = 'reel') AS reels,
       (SELECT COUNT(*) FROM posts WHERE author_id = ? AND kind = 'story' AND created_at > ?) AS stories,
       (SELECT COUNT(*) FROM reposts WHERE user_id = ?) AS reposts,
       (SELECT COUNT(*) FROM follows WHERE followee_id = ?) AS followers,
       (SELECT COUNT(*) FROM follows WHERE follower_id = ?) AS following`,
  ).bind(userId, userId, userId, storyCutoff(), userId, userId, userId).first<{
    posts: number; reels: number; stories: number; reposts: number;
    followers: number; following: number;
  }>();
  const posts = row?.posts ?? 0;
  const reels = row?.reels ?? 0;
  return {
    posts, reels, stories: row?.stories ?? 0, reposts: row?.reposts ?? 0,
    followers: row?.followers ?? 0, following: row?.following ?? 0,
    post_count: posts + reels, reel_count: reels,
    repost_count: row?.reposts ?? 0,
    follower_count: row?.followers ?? 0, following_count: row?.following ?? 0,
  };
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
  const [posts, reels, stories, reposts] = await Promise.all([
    fetchPosts(env, origin, me, "p.author_id = ? AND p.kind = 'post'", [row.id], limit),
    fetchPosts(env, origin, me, "p.author_id = ? AND p.kind = 'reel'", [row.id], limit),
    fetchPosts(
      env, origin, me,
      "p.author_id = ? AND p.kind = 'story' AND p.created_at > ?",
      [row.id, storyCutoff()], limit,
    ),
    fetchPosts(
      env, origin, me,
      "rp.user_id = ? AND NOT (p.kind = 'story' AND p.created_at <= ?)",
      [row.id, storyCutoff()], limit,
      "rp.created_at DESC, p.id DESC", ", rp.created_at AS reposted_at",
      "JOIN reposts rp ON rp.post_id = p.id",
    ),
  ]);
  return {
    user: {
      ...publicUser(row, origin),
      post_count: counts.post_count, reel_count: counts.reel_count,
      repost_count: counts.repost_count, follower_count: counts.follower_count, following_count: counts.following_count,
      blocked_by_me: blockedByMe,
    },
    counts, posts, reels, stories, reposts,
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

// Hard-delete expired disappearing messages (reactions, pin and
// reply references first so FKs cannot block the delete).
async function purgeExpired(env: Env, conversationId?: string): Promise<void> {
  const now = Date.now();
  const scope = conversationId ? " AND conversation_id = ?" : "";
  const binds: unknown[] = conversationId ? [now, conversationId] : [now];
  const expired = `SELECT id FROM messages WHERE expires_at IS NOT NULL AND expires_at <= ?${scope}`;
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM message_reactions WHERE message_id IN (${expired})`).bind(...binds),
    env.DB.prepare(`UPDATE conversations SET pinned_message_id = NULL WHERE pinned_message_id IN (${expired})`).bind(...binds),
    env.DB.prepare(`UPDATE messages SET reply_to_id = NULL WHERE reply_to_id IN (${expired})`).bind(...binds),
    env.DB.prepare(`DELETE FROM messages WHERE expires_at IS NOT NULL AND expires_at <= ?${scope}`).bind(...binds),
  ]);
}

// Hard-delete stories past their 24h life (likes/reposts first,
// share messages keep their row with post_id nulled — same as a
// manual post delete). Called opportunistically from feed/search/
// profile/conversation reads; every read also filters by cutoff, so
// an expired story is invisible even before this runs.
async function purgeExpiredStories(env: Env): Promise<void> {
  const cutoff = storyCutoff();
  const expired = "SELECT id FROM posts WHERE kind = 'story' AND created_at <= ?";
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM post_likes WHERE post_id IN (${expired})`).bind(cutoff),
    env.DB.prepare(`DELETE FROM reposts WHERE post_id IN (${expired})`).bind(cutoff),
    env.DB.prepare(`UPDATE messages SET post_id = NULL WHERE post_id IN (${expired})`).bind(cutoff),
    env.DB.prepare("DELETE FROM posts WHERE kind = 'story' AND created_at <= ?").bind(cutoff),
  ]);
}

const MESSAGE_SELECT = `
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
  LEFT JOIN posts sp ON sp.id = m.post_id
  LEFT JOIN users spu ON spu.id = sp.author_id`;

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
  if (fields.enc === 1) return "Encrypted message";
  if (fields.kind === "post_share") {
    return fields.shared_kind === "reel" ? "Shared a reel" : "Shared a post";
  }
  if (fields.kind === "voice") return "Voice message";
  if (fields.kind === "gif") return "GIF";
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
    // Embedded summary for kind=post_share; null when the shared
    // post has since been deleted (post_id then reads null too).
    post: shared_post_id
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
      : null,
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
  return env.DB.prepare(`${MESSAGE_SELECT} WHERE m.id = ?`).bind(messageId).first<MessageRow>();
}

async function reactionsFor(
  env: Env, messageIds: string[], me: string,
): Promise<Map<string, ReactionSummary[]>> {
  const byMessage = new Map<string, ReactionSummary[]>();
  if (messageIds.length === 0) return byMessage;
  const placeholders = messageIds.map(() => "?").join(",");
  const { results } = await env.DB.prepare(
    `SELECT message_id, emoji, user_id FROM message_reactions WHERE message_id IN (${placeholders})`,
  ).bind(...messageIds).all<{ message_id: string; emoji: string; user_id: string }>();
  const grouped = new Map<string, Map<string, ReactionSummary>>();
  for (const r of results) {
    if (!grouped.has(r.message_id)) grouped.set(r.message_id, new Map());
    const byEmoji = grouped.get(r.message_id)!;
    if (!byEmoji.has(r.emoji)) byEmoji.set(r.emoji, { emoji: r.emoji, count: 0, mine: false, user_ids: [] });
    const summary = byEmoji.get(r.emoji)!;
    summary.count += 1;
    summary.user_ids.push(r.user_id);
    if (r.user_id === me) summary.mine = true;
  }
  for (const [messageId, byEmoji] of grouped) {
    byMessage.set(messageId, [...byEmoji.values()].sort((a, b) => b.count - a.count || a.emoji.localeCompare(b.emoji)));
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
  if (!Array.isArray(usernames) || usernames.length > 200) return null;
  const wanted = [...new Set(
    usernames.filter((u): u is string => typeof u === "string").map((u) => u.toLowerCase()),
  )];
  if (wanted.length === 0) return { users: [], missing: [] };
  const placeholders = wanted.map(() => "?").join(",");
  const { results } = await env.DB.prepare(
    `SELECT id, username, display_name, bio, avatar_key, is_bot, public_key, created_at FROM users WHERE username IN (${placeholders})`,
  ).bind(...wanted).all<UserRow>();
  const found = new Set(results.map((u) => u.username));
  return {
    users: results.filter((u) => u.id !== excludeId),
    missing: wanted.filter((u) => !found.has(u)),
  };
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

async function serveMedia(request: Request, env: Env, key: string): Promise<Response> {
  if (!/^[A-Za-z0-9][A-Za-z0-9/_.\-]*$/.test(key) || key.includes("..")) {
    return error(request, env, 400, "bad_key", "Invalid media key.");
  }
  const headers: Record<string, string> = {
    "Cache-Control": "public, max-age=31536000, immutable",
    "Access-Control-Allow-Origin": "*",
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
    const inlineSafe = contentType.startsWith("image/") ||
      contentType.startsWith("video/") || contentType.startsWith("audio/") ||
      contentType === "application/pdf" || contentType === "text/plain";
    if (!inlineSafe) {
      headers["Content-Disposition"] = "attachment";
    }
  };
  const object = await env.DB.prepare(
    "SELECT content_type, size, storage FROM media_objects WHERE key = ?",
  ).bind(key).first<{ content_type: string; size: number; storage: string }>();

  if (env.MEDIA && (!object || object.storage === "r2")) {
    const r2Object = await env.MEDIA.get(key);
    if (r2Object) {
      const stored = normalizeContentType(
        object?.content_type ?? r2Object.httpMetadata?.contentType ?? "application/octet-stream",
      );
      applyContentType(BLOCKED_CONTENT_TYPES.has(stored) ? "application/octet-stream" : stored);
      headers["Content-Length"] = String(r2Object.size);
      return new Response(r2Object.body, { headers });
    }
  }
  if (!object) return error(request, env, 404, "not_found", "No such media.");
  const bytes = new Uint8Array(object.size);
  let offset = 0;
  for (let start = 0; offset < object.size; start += 8) {
    const { results } = await env.DB.prepare(
      "SELECT data FROM media_chunks WHERE key = ? ORDER BY idx LIMIT 8 OFFSET ?",
    ).bind(key, start).all<{ data: ArrayBuffer }>();
    if (results.length === 0) break;
    for (const chunk of results) {
      const part = new Uint8Array(chunk.data);
      bytes.set(part.subarray(0, Math.min(part.length, object.size - offset)), offset);
      offset += part.length;
    }
  }
  if (offset < object.size) {
    return error(request, env, 502, "media_incomplete", "Stored media is incomplete; please re-upload.");
  }
  const storedType = normalizeContentType(object.content_type);
  applyContentType(BLOCKED_CONTENT_TYPES.has(storedType) ? "application/octet-stream" : storedType);
  headers["Content-Length"] = String(object.size);
  return new Response(bytes, { headers });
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
  env: Env, conversationId: string, bot: UserRow,
): Promise<{ system_note: string; bot_offline: { username: string } }> {
  const note = `${bot.display_name} is not connected yet. Your message is saved; replies will start once the AI integration is live.`;
  await broadcast(env, conversationId, {
    type: "bot:offline", username: bot.username, display_name: bot.display_name, system_note: note,
  });
  return { system_note: note, bot_offline: { username: bot.username } };
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    try {
      return await handleFetch(request, env, ctx);
    } catch (err) {
      console.error("unhandled", err instanceof Error ? err.message : String(err));
      return error(request, env, 500, "internal", "Server error. Please retry.");
    }
  },
};

async function handleFetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const origin = url.origin;
    const method = request.method;

    if (method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: { ...SECURITY_HEADERS, ...corsHeaders(request, env) },
      });
    }
    if (path === "/health") {
      return json(request, env, {
        ok: true, api_version: 4, media_storage: env.MEDIA ? "r2" : "d1",
        max_media_bytes: MAX_MEDIA_BYTES,
      });
    }

    // Media bytes are public by unguessable key (<img> tags cannot
    // send Authorization); upload below requires auth.
    if (path.startsWith("/media/") && method === "GET") {
      return serveMedia(request, env, decodeURIComponent(path.slice("/media/".length)));
    }

    // --- Auth -------------------------------------------------------
    // Rate limits (D1 fixed window, see src/ratelimit.ts):
    // register 5/min per IP, login 10/min per IP+username.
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
      if (!validPassword(body.password)) {
        return error(request, env, 400, "bad_password", "Password must be 8-128 characters.");
      }
      const displayName = validDisplayName(body.display_name) ? (body.display_name as string).trim() : username;
      const hashed = await hashPassword(body.password);
      const user: UserRow = {
        id: crypto.randomUUID(), username, display_name: displayName,
        bio: "", avatar_key: null, is_bot: 0, public_key: null,
        created_at: Date.now(),
      };
      try {
        await env.DB.prepare(
          "INSERT INTO users (id, username, display_name, password_hash, password_salt, password_iterations, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        ).bind(user.id, user.username, user.display_name, hashed.hash, hashed.salt, hashed.iterations, user.created_at).run();
      } catch {
        return error(request, env, 409, "username_taken", "That username is taken.");
      }
      const token = await signJwt(user.id, user.username, env.JWT_SECRET);
      return json(request, env, { token, user: publicUser(user, origin) }, 201);
    }

    if (path === "/auth/login" && method === "POST") {
      const body = await readJson(request);
      if (!body) return error(request, env, 400, "bad_json", "Invalid JSON body.");
      const username = typeof body.username === "string" ? body.username.toLowerCase() : "";
      const limit = await checkRateLimit(
        env.DB, `login:${clientIp(request)}:${username.slice(0, 64)}`, 10,
      );
      if (!limit.allowed) return rateLimited(request, env, limit);
      const row = await env.DB.prepare(
        `SELECT id, username, display_name, bio, avatar_key, is_bot, public_key, created_at,
                password_hash, password_salt, password_iterations
         FROM users WHERE username = ?`,
      ).bind(username).first<UserRow & {
        password_hash: string | null; password_salt: string | null; password_iterations: number | null;
      }>();
      // Same error AND same PBKDF2 cost for unknown user, bot
      // account and wrong password: without the dummy hash, the
      // fast 401 for unknown users is a username-enumeration
      // timing oracle.
      const passwordOk = validPassword(body.password);
      let verified = false;
      if (row && row.is_bot !== 1 && row.password_hash && row.password_salt &&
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
      const token = await signJwt(row.id, row.username, env.JWT_SECRET);
      return json(request, env, { token, user: publicUser(row, origin) });
    }

    // --- Public profiles (anonymous allowed) -------------------------
    // GET /users/:username (+ /posts, /reposts) is public so profile
    // pages render logged-out; a valid token personalizes
    // reposted_by_me / blocked_by_me, an invalid one falls back to
    // anonymous. /users/search stays auth-only below.
    const publicUserMatch = path.match(/^\/users\/([^/]+)(\/posts|\/reposts)?$/);
    if (publicUserMatch && method === "GET" &&
        decodeURIComponent(publicUserMatch[1]).toLowerCase() !== "search") {
      const username = decodeURIComponent(publicUserMatch[1]).toLowerCase();
      const maybeAuth = await authenticate(request, env);
      const meOpt = maybeAuth?.sub ?? "";
      const row = await env.DB.prepare(
        "SELECT id, username, display_name, bio, avatar_key, is_bot, public_key, created_at FROM users WHERE username = ?",
      ).bind(username).first<UserRow>();
      if (!row) return error(request, env, 404, "not_found", "No such user.");
      const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") ?? "30", 10) || 30, 1), 100);
      const sub = publicUserMatch[2] ?? "";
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
      const maybeAuth = await authenticate(request, env);
      const [post] = await fetchPosts(
        env, origin, maybeAuth?.sub ?? "",
        "p.id = ? AND NOT (p.kind = 'story' AND p.created_at <= ?)",
        [decodeURIComponent(publicPostMatch[1]), storyCutoff()], 1,
      );
      if (!post) return error(request, env, 404, "not_found", "No such post.");
      return json(request, env, { post });
    }

    // --- Everything below requires auth -----------------------------
    // WebSocket upgrade cannot set Authorization headers from the
    // browser. Preferred: a short-lived (60s), single-use ticket
    // minted via POST /conversations/:id/ws-ticket (Bearer auth),
    // passed as ?ticket=. The long-lived JWT in ?token= still works
    // as a legacy fallback until the frontend switches; it is the
    // weaker path (URLs land in logs/history) and should be removed
    // once no client uses it.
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
            "SELECT username FROM users WHERE id = ? AND is_bot = 0",
          ).bind(claimed.user_id).first<{ username: string }>();
          if (ticketUser) {
            auth = {
              sub: claimed.user_id, username: ticketUser.username,
              iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + 60,
            };
          }
        }
      } else {
        auth = await verifyJwt(url.searchParams.get("token") ?? "", env.JWT_SECRET);
      }
    } else {
      auth = await authenticate(request, env);
    }
    if (!auth) return error(request, env, 401, "unauthorized", "Log in first.");
    // The token alone is not enough: the account must still exist
    // and not be a bot. (No revocation list yet — a stolen JWT is
    // valid until its 7-day expiry; deleting the account is the
    // only kill switch. See README security notes.)
    const authUser = await env.DB.prepare(
      "SELECT id, username FROM users WHERE id = ? AND is_bot = 0",
    ).bind(auth.sub).first<{ id: string; username: string }>();
    if (!authUser) return error(request, env, 401, "unauthorized", "Log in first.");
    auth = { ...auth, username: authUser.username };
    const me = auth.sub;

    const myRow = async (): Promise<UserRow | null> => env.DB.prepare(
      "SELECT id, username, display_name, bio, avatar_key, is_bot, public_key, created_at FROM users WHERE id = ?",
    ).bind(me).first<UserRow>();

    // --- Profile ------------------------------------------------------
    if (path === "/me" && method === "GET") {
      const row = await myRow();
      if (!row) return error(request, env, 404, "not_found", "User not found.");
      const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") ?? "30", 10) || 30, 1), 100);
      return json(request, env, await profilePayload(env, row, origin, me, limit));
    }

    if (path === "/me" && method === "PATCH") {
      const body = await readJson(request);
      if (!body) return error(request, env, 400, "bad_json", "Invalid JSON body.");
      const sets: string[] = [];
      const binds: unknown[] = [];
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
      if (sets.length === 0) return error(request, env, 400, "nothing_to_update", "Send display_name and/or bio.");
      await env.DB.prepare(`UPDATE users SET ${sets.join(", ")} WHERE id = ?`).bind(...binds, me).run();
      const row = await myRow();
      return json(request, env, { user: publicUser(row!, origin) });
    }


    // --- E2E key directory ------------------------------------------
    // The client generates an EC P-256 keypair locally and publishes
    // only the public half here as a JWK. The server is a directory,
    // never a key holder: private keys never leave the device.
    if (path === "/me/public-key" && method === "PUT") {
      const body = await readJson(request);
      if (!body || !("public_key" in body)) {
        return error(request, env, 400, "bad_public_key", "Send {public_key: <EC P-256 JWK>} or {public_key: null} to clear.");
      }
      if (body.public_key === null) {
        await env.DB.prepare("UPDATE users SET public_key = NULL WHERE id = ?").bind(me).run();
        return json(request, env, { ok: true, username: auth.username, public_key: null });
      }
      const jwk = validPublicKeyJwk(body.public_key);
      if (!jwk) {
        return error(request, env, 400, "bad_public_key", "public_key must be an EC P-256 JWK: {kty: 'EC', crv: 'P-256', x, y}.");
      }
      await env.DB.prepare("UPDATE users SET public_key = ? WHERE id = ?")
        .bind(JSON.stringify(jwk), me).run();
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
        "SELECT gif_url AS url, created_at FROM saved_gifs WHERE user_id = ? ORDER BY created_at DESC, gif_url",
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

    if (path === "/me/avatar" && method === "POST") {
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
      if (!contentType.startsWith("image/")) {
        return error(request, env, 400, "bad_type", "Avatar must be an image.");
      }
      const key = `avatars/${me}/${crypto.randomUUID()}.${extensionFor(filename, contentType)}`;
      try {
        await storeMedia(env, me, key, bytes, contentType, filename);
      } catch {
        return error(request, env, 502, "storage_failed", "Could not store the upload. Please retry.");
      }
      await env.DB.prepare("UPDATE users SET avatar_key = ? WHERE id = ?").bind(key, me).run();
      const row = await myRow();
      return json(request, env, {
        avatar_key: key, avatar_url: mediaUrl(origin, key), user: publicUser(row!, origin),
      });
    }

    if (path === "/users/search" && method === "GET") {
      // People-picker endpoint (New Message sheet, add-member): real
      // humans only. AI bots are reached through the Suggested section
      // (direct DM create, not search) and test-pattern accounts are
      // probe throwaways, so neither belongs in a member picker.
      const q = (url.searchParams.get("q") ?? "").toLowerCase().replace(/([%_\\])/g, "\\$1");
      if (q.length < 1) return json(request, env, { users: [] });
      const { results } = await env.DB.prepare(
        `SELECT id, username, display_name, bio, avatar_key, is_bot, public_key, created_at,
                (SELECT COUNT(*) FROM posts WHERE author_id = users.id AND kind IN ('post', 'reel')) AS post_count
         FROM users
         WHERE username LIKE ? ESCAPE '\\' AND id != ?
           AND is_bot = 0 AND NOT ${testUsernameSql("username")}
         ORDER BY username LIMIT 20`,
      ).bind(`%${q}%`, me).all<UserRow & { post_count: number }>();
      return json(request, env, {
        users: results.map((u) => ({
          ...publicUser(u, origin), post_count: u.post_count, follower_count: 0,
        })),
      });
    }

    if (path === "/search" && method === "GET") {
      const rawQ = (url.searchParams.get("q") ?? "").trim().toLowerCase();
      if (rawQ.length < 1) return json(request, env, { users: [], posts: [] });
      const q = rawQ.replace(/([%_\\])/g, "\\$1");
      const like = `%${q}%`;
      // Global search keeps AI bots discoverable, but test-pattern
      // throwaways (and their posts) never surface here either.
      const { results: userRows } = await env.DB.prepare(
        `SELECT id, username, display_name, bio, avatar_key, is_bot, public_key, created_at,
                (SELECT COUNT(*) FROM posts WHERE author_id = users.id AND kind IN ('post', 'reel')) AS post_count
         FROM users
         WHERE (username LIKE ? ESCAPE '\\' OR LOWER(display_name) LIKE ? ESCAPE '\\') AND id != ?
           AND NOT ${testUsernameSql("username")}
         ORDER BY is_bot DESC, username LIMIT 20`,
      ).bind(like, like, me).all<UserRow & { post_count: number }>();
      await purgeExpiredStories(env);
      const posts = await fetchPosts(
        env, origin, me,
        `(LOWER(p.caption) LIKE ? ESCAPE '\\' OR u.username LIKE ? ESCAPE '\\' OR LOWER(u.display_name) LIKE ? ESCAPE '\\') AND p.kind != 'story' AND ${visibleAuthorSql()}`,
        [like, like, like], 30,
      );
      return json(request, env, {
        users: userRows.map((u) => ({
          ...publicUser(u, origin), post_count: u.post_count, follower_count: 0,
        })),
        posts,
      });
    }

    const userActionMatch = path.match(/^\/users\/([^/]+)\/(block|report)$/);
    if (userActionMatch && method === "POST") {
      const username = decodeURIComponent(userActionMatch[1]).toLowerCase();
      const target = await env.DB.prepare(
        "SELECT id, username, display_name, bio, avatar_key, is_bot, public_key, created_at FROM users WHERE username = ?",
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
        await env.DB.prepare(
          "INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)",
        ).bind(me, target.id, Date.now()).run();
        return json(request, env, { blocked: true, username: target.username });
      }
      const body = await readJson(request);
      const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0, 500) : "";
      const reportId = crypto.randomUUID();
      await env.DB.prepare(
        "INSERT INTO reports (id, reporter_id, reported_id, reason, created_at) VALUES (?, ?, ?, ?, ?)",
      ).bind(reportId, me, target.id, reason, Date.now()).run();
      return json(request, env, { ok: true, report_id: reportId, username: target.username });
    }

    // --- Contacts -----------------------------------------------------
    // DM partners, most recent conversation first. last_active_at is
    // honestly just their last sent message to me — presence is
    // room-scoped over WebSocket, there is no global last-seen.
    if (path === "/contacts" && method === "GET") {
      await purgeExpired(env);
      const { results } = await env.DB.prepare(
        `SELECT u.id, u.username, u.display_name, u.bio, u.avatar_key, u.is_bot, u.public_key, u.created_at,
                c.id AS conversation_id, c.created_at AS conversation_created_at,
                COALESCE(pref.muted, 0) AS muted,
                (SELECT MAX(m.created_at) FROM messages m WHERE m.conversation_id = c.id) AS last_message_at,
                (SELECT MAX(m.created_at) FROM messages m WHERE m.conversation_id = c.id AND m.sender_id = u.id) AS last_active_at,
                (SELECT m.body FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_body,
                (SELECT m.kind FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_kind,
                (SELECT m.enc FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_enc,
                (SELECT m.deleted_at FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_deleted_at,
                (SELECT sp.kind FROM messages m LEFT JOIN posts sp ON sp.id = m.post_id WHERE m.conversation_id = c.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_shared_kind
         FROM participants p
         JOIN conversations c ON c.id = p.conversation_id AND c.kind = 'dm'
         JOIN participants p2 ON p2.conversation_id = c.id AND p2.user_id != p.user_id
         JOIN users u ON u.id = p2.user_id
         LEFT JOIN conversation_prefs pref ON pref.user_id = p.user_id AND pref.conversation_id = c.id
         WHERE p.user_id = ?
         ORDER BY COALESCE(last_message_at, c.created_at) DESC`,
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
      if (BLOCKED_CONTENT_TYPES.has(contentType)) {
        return error(request, env, 400, "bad_type", "HTML/JS uploads are not allowed.");
      }
      const key = `users/${me}/${crypto.randomUUID()}.${extensionFor(filename, contentType)}`;
      let storage: "r2" | "d1";
      try {
        storage = await storeMedia(env, me, key, bytes, contentType, filename);
      } catch {
        return error(request, env, 502, "storage_failed", "Could not store the upload. Please retry.");
      }
      return json(request, env, {
        key, url: mediaUrl(origin, key), size: bytes.byteLength,
        content_type: contentType, name: filename, storage,
      }, 201);
    }

    // --- Posts ----------------------------------------------------------
    if (path === "/posts" && method === "POST") {
      const body = await readJson(request);
      if (!body) return error(request, env, 400, "bad_json", "Invalid JSON body.");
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
      let mediaType = typeof body.media_type === "string" ? body.media_type : null;
      if (mediaKey && !mediaType) {
        const object = await env.DB.prepare("SELECT content_type FROM media_objects WHERE key = ?")
          .bind(mediaKey).first<{ content_type: string }>();
        mediaType = object?.content_type ?? null;
      }
      const post: PostRow = {
        id: crypto.randomUUID(), author_id: me, kind, caption,
        media_key: mediaKey, media_type: mediaType, created_at: Date.now(),
      };
      await env.DB.prepare(
        "INSERT INTO posts (id, author_id, kind, caption, media_key, media_type, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      ).bind(post.id, post.author_id, post.kind, post.caption, post.media_key, post.media_type, post.created_at).run();
      const author = await myRow();
      return json(request, env, { post: serializePost(post, author!, origin) }, 201);
    }

    if (path === "/posts" && method === "GET") {
      const kind = url.searchParams.get("kind");
      if (kind !== null && kind !== "post" && kind !== "reel" && kind !== "story") {
        return error(request, env, 400, "bad_kind", "kind must be post, reel or story.");
      }
      const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") ?? "30", 10) || 30, 1), 100);
      const before = parseInt(url.searchParams.get("before") ?? "", 10);
      await purgeExpiredStories(env);
      // Explore/feed/reels/story tray: test-pattern authors never
      // surface (bots stay). No kind excludes stories; kind=story
      // is the story tray and only returns stories under 24h old.
      const clauses: string[] = [visibleAuthorSql()];
      const binds: unknown[] = [];
      if (kind === "story") {
        clauses.push("p.kind = 'story'", "p.created_at > ?");
        binds.push(storyCutoff());
      } else if (kind) {
        clauses.push("p.kind = ?");
        binds.push(kind);
      } else {
        clauses.push("p.kind != 'story'");
      }
      if (Number.isFinite(before)) { clauses.push("p.created_at < ?"); binds.push(before); }
      const posts = await fetchPosts(env, origin, me, clauses.join(" AND "), binds, limit);
      return json(request, env, { posts });
    }

    const repostMatch = path.match(/^\/posts\/([^/]+)\/repost$/);
    if (repostMatch && method === "POST") {
      const postId = decodeURIComponent(repostMatch[1]);
      const post = await env.DB.prepare("SELECT id, kind, created_at FROM posts WHERE id = ?")
        .bind(postId).first<{ id: string; kind: string; created_at: number }>();
      if (!post || isExpiredStory(post.kind, post.created_at)) {
        return error(request, env, 404, "not_found", "No such post.");
      }
      const existing = await env.DB.prepare(
        "SELECT 1 AS ok FROM reposts WHERE user_id = ? AND post_id = ?",
      ).bind(me, postId).first();
      let reposted: boolean;
      if (existing) {
        await env.DB.prepare("DELETE FROM reposts WHERE user_id = ? AND post_id = ?")
          .bind(me, postId).run();
        reposted = false;
      } else {
        await env.DB.prepare(
          "INSERT INTO reposts (user_id, post_id, created_at) VALUES (?, ?, ?)",
        ).bind(me, postId, Date.now()).run();
        reposted = true;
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
      const postId = decodeURIComponent(likeMatch[1]);
      const post = await env.DB.prepare("SELECT id, kind, created_at FROM posts WHERE id = ?")
        .bind(postId).first<{ id: string; kind: string; created_at: number }>();
      if (!post || isExpiredStory(post.kind, post.created_at)) {
        return error(request, env, 404, "not_found", "No such post.");
      }
      const existing = await env.DB.prepare(
        "SELECT 1 AS ok FROM post_likes WHERE user_id = ? AND post_id = ?",
      ).bind(me, postId).first();
      let liked: boolean;
      if (existing) {
        await env.DB.prepare("DELETE FROM post_likes WHERE user_id = ? AND post_id = ?")
          .bind(me, postId).run();
        liked = false;
      } else {
        await env.DB.prepare(
          "INSERT INTO post_likes (user_id, post_id, created_at) VALUES (?, ?, ?)",
        ).bind(me, postId, Date.now()).run();
        liked = true;
      }
      const count = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM post_likes WHERE post_id = ?",
      ).bind(postId).first<{ n: number }>();
      return json(request, env, { post_id: postId, liked, like_count: count?.n ?? 0 });
    }

    // Count a view. Everyone except the author counts (honest
    // reach); the author's own view returns the current count
    // unchanged. Not deduplicated per viewer — the client decides
    // when a view is real (e.g. reel on screen).
    const viewMatch = path.match(/^\/posts\/([^/]+)\/view$/);
    if (viewMatch && method === "POST") {
      const postId = decodeURIComponent(viewMatch[1]);
      const post = await env.DB.prepare(
        "SELECT author_id, views, kind, created_at FROM posts WHERE id = ?",
      ).bind(postId).first<{ author_id: string; views: number; kind: string; created_at: number }>();
      if (!post || isExpiredStory(post.kind, post.created_at)) {
        return error(request, env, 404, "not_found", "No such post.");
      }
      if (post.author_id === me) {
        return json(request, env, { post_id: postId, view_count: post.views ?? 0 });
      }
      const updated = await env.DB.prepare(
        "UPDATE posts SET views = views + 1 WHERE id = ? RETURNING views",
      ).bind(postId).first<{ views: number }>();
      return json(request, env, { post_id: postId, view_count: updated?.views ?? (post.views ?? 0) + 1 });
    }

    const followMatch = path.match(/^\/users\/([^/]+)\/follow$/);
    if (followMatch && method === "POST") {
      const uname = decodeURIComponent(followMatch[1]).toLowerCase();
      const target = await env.DB.prepare("SELECT id FROM users WHERE username = ?")
        .bind(uname).first<{ id: string }>();
      if (!target) return error(request, env, 404, "not_found", "No such user.");
      if (target.id === me) return error(request, env, 400, "self_follow", "You cannot follow yourself.");
      const existing = await env.DB.prepare(
        "SELECT 1 AS ok FROM follows WHERE follower_id = ? AND followee_id = ?",
      ).bind(me, target.id).first();
      let following: boolean;
      if (existing) {
        await env.DB.prepare("DELETE FROM follows WHERE follower_id = ? AND followee_id = ?")
          .bind(me, target.id).run();
        following = false;
      } else {
        await env.DB.prepare(
          "INSERT INTO follows (follower_id, followee_id, created_at) VALUES (?, ?, ?)",
        ).bind(me, target.id, Date.now()).run();
        following = true;
      }
      const count = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM follows WHERE followee_id = ?",
      ).bind(target.id).first<{ n: number }>();
      return json(request, env, {
        username: uname, following, follower_count: count?.n ?? 0,
        followers_count: count?.n ?? 0,
      });
    }

    const postMatch = path.match(/^\/posts\/([^/]+)$/);
    if (postMatch && method === "DELETE") {
      const post = await env.DB.prepare("SELECT * FROM posts WHERE id = ?")
        .bind(decodeURIComponent(postMatch[1])).first<PostRow>();
      if (!post) return error(request, env, 404, "not_found", "No such post.");
      if (post.author_id !== me) return error(request, env, 403, "not_yours", "Only the author can delete this post.");
      await env.DB.batch([
        env.DB.prepare("DELETE FROM reposts WHERE post_id = ?").bind(post.id),
        env.DB.prepare("DELETE FROM post_likes WHERE post_id = ?").bind(post.id),
        // Shares of a deleted post keep their row, summary reads null.
        env.DB.prepare("UPDATE messages SET post_id = NULL WHERE post_id = ?").bind(post.id),
        env.DB.prepare("DELETE FROM posts WHERE id = ?").bind(post.id),
      ]);
      return json(request, env, { ok: true, id: post.id });
    }

    // --- Conversations: create -----------------------------------------
    if (path === "/conversations/dm" && method === "POST") {
      const body = await readJson(request);
      const username = typeof body?.username === "string" ? body.username.toLowerCase() : "";
      const other = await env.DB.prepare(
        "SELECT id, username, display_name, bio, avatar_key, is_bot, public_key, created_at FROM users WHERE username = ?",
      ).bind(username).first<UserRow>();
      if (!other) return error(request, env, 404, "not_found", "No such user.");
      if (other.id === me) return error(request, env, 400, "self_dm", "You cannot DM yourself.");
      const blockedByOther = await env.DB.prepare(
        "SELECT 1 AS ok FROM blocks WHERE blocker_id = ? AND blocked_id = ?",
      ).bind(other.id, me).first();
      if (blockedByOther) {
        return error(request, env, 403, "blocked", "You cannot message this user.");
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

    if ((path === "/conversations/group" || path === "/conversations/channel") && method === "POST") {
      const kind = path.endsWith("/channel") ? "channel" : "group";
      const body = await readJson(request);
      if (!body) return error(request, env, 400, "bad_json", "Invalid JSON body.");
      if (!validTitle(body.title)) {
        return error(request, env, 400, "bad_title", "Title must be 1-80 characters.");
      }
      const resolved = await resolveUsernames(env, body.usernames ?? [], me);
      if (!resolved) return error(request, env, 400, "bad_usernames", "usernames must be an array of at most 200 usernames.");
      if (resolved.missing.length > 0) {
        return json(request, env, {
          error: { code: "unknown_users", message: "Some usernames do not exist.", missing: resolved.missing },
        }, 400);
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
        ...resolved.users.map((u) => env.DB.prepare(
          "INSERT OR IGNORE INTO participants (conversation_id, user_id, role) VALUES (?, ?, 'member')",
        ).bind(conversationId, u.id)),
      ];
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
          { ...publicUser(owner!, origin), role: "owner" },
          ...resolved.users.map((u) => ({ ...publicUser(u, origin), role: "member" })),
        ],
      }, 201);
    }

    if (path === "/conversations" && method === "GET") {
      await purgeExpired(env);
      await purgeExpiredStories(env);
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
                (SELECT m.body FROM messages m WHERE m.conversation_id = c.id
                   AND m.created_at > COALESCE(pref.cleared_before_at, 0)
                   ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_body,
                (SELECT m.kind FROM messages m WHERE m.conversation_id = c.id
                   AND m.created_at > COALESCE(pref.cleared_before_at, 0)
                   ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_kind,
                (SELECT m.sender_id FROM messages m WHERE m.conversation_id = c.id
                   AND m.created_at > COALESCE(pref.cleared_before_at, 0)
                   ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_sender_id,
                (SELECT m.deleted_at FROM messages m WHERE m.conversation_id = c.id
                   AND m.created_at > COALESCE(pref.cleared_before_at, 0)
                   ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_deleted_at,
                (SELECT m.enc FROM messages m WHERE m.conversation_id = c.id
                   AND m.created_at > COALESCE(pref.cleared_before_at, 0)
                   ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_enc,
                (SELECT m.post_id FROM messages m WHERE m.conversation_id = c.id
                   AND m.created_at > COALESCE(pref.cleared_before_at, 0)
                   ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_post_id,
                (SELECT m.duration_ms FROM messages m WHERE m.conversation_id = c.id
                   AND m.created_at > COALESCE(pref.cleared_before_at, 0)
                   ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_duration_ms,
                (SELECT sp.kind FROM messages m LEFT JOIN posts sp ON sp.id = m.post_id
                   WHERE m.conversation_id = c.id
                   AND m.created_at > COALESCE(pref.cleared_before_at, 0)
                   ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_shared_kind,
                (SELECT MAX(m.created_at) FROM messages m WHERE m.conversation_id = c.id
                   AND m.created_at > COALESCE(pref.cleared_before_at, 0)) AS last_at,
                (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id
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
         LEFT JOIN messages pm ON pm.id = c.pinned_message_id
         LEFT JOIN users pu ON pu.id = pm.sender_id
         LEFT JOIN posts psp ON psp.id = pm.post_id
         WHERE p.user_id = ?
         ORDER BY COALESCE(last_at, c.created_at) DESC`,
      ).bind(me, me).all<Record<string, unknown>>();
      const { results: nicknameRows } = await env.DB.prepare(
        `SELECT n.conversation_id AS conversation_id, u.username AS username,
                n.nickname AS nickname
         FROM conversation_nicknames n JOIN users u ON u.id = n.target_id
         WHERE n.setter_id = ?`,
      ).bind(me).all<{ conversation_id: string; username: string; nickname: string }>();
      const nicknamesByConv = new Map<string, Record<string, string>>();
      for (const n of nicknameRows) {
        if (!nicknamesByConv.has(n.conversation_id)) nicknamesByConv.set(n.conversation_id, {});
        nicknamesByConv.get(n.conversation_id)![n.username] = n.nickname;
      }
      const conversations = results
        .filter((r) => {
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
      return json(request, env, { conversations });
    }

    // --- Conversation-scoped routes -------------------------------------
    const convMatch = path.match(/^\/conversations\/([^/]+)(\/.*)?$/);
    if (convMatch) {
      const conversationId = decodeURIComponent(convMatch[1]);
      const sub = convMatch[2] ?? "";
      const conv = await getConversation(env, conversationId);
      if (!conv) return error(request, env, 404, "not_found", "No such conversation.");
      const role = await getRole(env, conversationId, me);
      if (!role) return error(request, env, 403, "forbidden", "You are not in this conversation.");
      await purgeExpired(env, conversationId);
      await purgeExpiredStories(env);
      if (conv.pinned_message_id) {
        const stillThere = await env.DB.prepare("SELECT id FROM messages WHERE id = ?")
          .bind(conv.pinned_message_id).first();
        if (!stillThere) conv.pinned_message_id = null;
      }

      const pinnedPreview = async () => {
        if (!conv.pinned_message_id) return null;
        const pinned = await getMessage(env, conv.pinned_message_id);
        return pinned ? messagePreview(pinned) : null;
      };
      const conversationMeta = async () => {
        const counts = await env.DB.prepare(
          "SELECT COUNT(*) AS n FROM participants WHERE conversation_id = ?",
        ).bind(conversationId).first<{ n: number }>();
        const pref = await env.DB.prepare(
          "SELECT muted, cleared_before_at, deleted_at FROM conversation_prefs WHERE user_id = ? AND conversation_id = ?",
        ).bind(me, conversationId).first<{ muted: number; cleared_before_at: number | null; deleted_at: number | null }>();
        return {
          conversation_id: conv.id, kind: conv.kind, title: conv.title,
          owner_id: conv.owner_id,
          avatar_key: conv.avatar_key ?? null,
          avatar_url: mediaUrl(origin, conv.avatar_key ?? null),
          role, member_count: counts?.n ?? 0,
          pinned_message_id: conv.pinned_message_id,
          pinned_message: await pinnedPreview(),
          disappearing_seconds: conv.disappearing_seconds ?? 0,
          nicknames: await nicknamesFor(env, conversationId, me),
          muted: pref?.muted === 1,
          cleared_before_at: pref?.cleared_before_at ?? null,
          created_at: conv.created_at,
        };
      };

      if (sub === "" && method === "GET") {
        return json(request, env, { conversation: await conversationMeta() });
      }

      if (sub === "/participants" && method === "GET") {
        const { results } = await env.DB.prepare(
          `SELECT u.id, u.username, u.display_name, u.bio, u.avatar_key, u.is_bot, u.public_key, u.created_at, p.role,
                  n.nickname AS nickname
           FROM participants p JOIN users u ON u.id = p.user_id
           LEFT JOIN conversation_nicknames n
             ON n.conversation_id = p.conversation_id AND n.setter_id = ? AND n.target_id = u.id
           WHERE p.conversation_id = ?
           ORDER BY CASE p.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, u.username`,
        ).bind(me, conversationId).all<UserRow & { role: string; nickname: string | null }>();
        return json(request, env, {
          participants: results.map((u) => ({
            ...publicUser(u, origin), role: u.role, nickname: u.nickname ?? null,
          })),
          nicknames: await nicknamesFor(env, conversationId, me),
          avatar_key: conv.avatar_key ?? null,
          avatar_url: mediaUrl(origin, conv.avatar_key ?? null),
          conversation: await conversationMeta(),
        });
      }

      if (sub === "/participants" && method === "POST") {
        if (conv.kind === "dm") {
          return error(request, env, 400, "dm_fixed", "You cannot add people to a DM; create a group instead.");
        }
        if (conv.kind === "channel" && role !== "owner" && role !== "admin") {
          return error(request, env, 403, "forbidden", "Only channel owner/admins can add members.");
        }
        const body = await readJson(request);
        const resolved = await resolveUsernames(env, body?.usernames, me);
        if (!resolved || resolved.users.length + resolved.missing.length === 0) {
          return error(request, env, 400, "bad_usernames", "usernames must be a non-empty array.");
        }
        if (resolved.missing.length > 0) {
          return json(request, env, {
            error: { code: "unknown_users", message: "Some usernames do not exist.", missing: resolved.missing },
          }, 400);
        }
        const added: UserRow[] = [];
        for (const user of resolved.users) {
          const result = await env.DB.prepare(
            "INSERT OR IGNORE INTO participants (conversation_id, user_id, role) VALUES (?, ?, 'member')",
          ).bind(conversationId, user.id).run();
          if (result.meta.changes > 0) added.push(user);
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

      // Group/channel avatar. Owner/admin only; DMs have no avatar
      // of their own (the other user's avatar is the picture).
      // Multipart file/avatar field, or a raw image body — same
      // storage path and limits as POST /me/avatar.
      if (sub === "/avatar" && method === "PATCH") {
        if (conv.kind === "dm") {
          return error(request, env, 400, "dm_no_avatar", "DMs cannot have a conversation avatar; create a group or channel.");
        }
        if (role !== "owner" && role !== "admin") {
          return error(request, env, 403, "forbidden", "Only the owner or an admin can change the avatar.");
        }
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
        if (!contentType.startsWith("image/")) {
          return error(request, env, 400, "bad_type", "Avatar must be an image.");
        }
        const key = `avatars/conversations/${conversationId}/${crypto.randomUUID()}.${extensionFor(filename, contentType)}`;
        try {
          await storeMedia(env, me, key, bytes, contentType, filename);
        } catch {
          return error(request, env, 502, "storage_failed", "Could not store the upload. Please retry.");
        }
        await env.DB.prepare("UPDATE conversations SET avatar_key = ? WHERE id = ?")
          .bind(key, conversationId).run();
        conv.avatar_key = key;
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
        await env.DB.batch([
          env.DB.prepare("DELETE FROM ws_tickets WHERE expires_at <= ?").bind(now),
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
        const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") ?? "50", 10) || 50, 1), 100);
        const before = parseInt(url.searchParams.get("before") ?? "", 10);
        const pref = await env.DB.prepare(
          "SELECT cleared_before_at FROM conversation_prefs WHERE user_id = ? AND conversation_id = ?",
        ).bind(me, conversationId).first<{ cleared_before_at: number | null }>();
        const clearedBefore = pref?.cleared_before_at ?? 0;
        const clauses = ["m.conversation_id = ?", "m.created_at > ?"];
        const binds: unknown[] = [conversationId, clearedBefore];
        if (Number.isFinite(before)) { clauses.push("m.created_at < ?"); binds.push(before); }
        const { results } = await env.DB.prepare(
          `${MESSAGE_SELECT} WHERE ${clauses.join(" AND ")}
           ORDER BY m.created_at DESC, m.id DESC LIMIT ?`,
        ).bind(...binds, limit).all<MessageRow>();
        const rows = results.reverse();
        const reactions = await reactionsFor(env, rows.map((r) => r.id), me);
        return json(request, env, {
          messages: rows.map((r) => serializeMessage(r, origin, reactions.get(r.id) ?? [])),
          pinned_message: await pinnedPreview(),
          nicknames: await nicknamesFor(env, conversationId, me),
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
            `SELECT u.id, u.username, u.display_name, u.bio, u.avatar_key, u.is_bot, u.public_key, u.created_at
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
            kind !== "gif") {
          return error(request, env, 400, "bad_kind", "kind must be text, sticker, image, file, post_share, voice or gif.");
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
        if (enc === 0 && kind === "text" && !validMessageBody(body.body)) {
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
        if (kind === "post_share") {
          if (typeof body.post_id !== "string" || !body.post_id) {
            return error(request, env, 400, "bad_post_id", "post_id is required for post_share messages.");
          }
          const shared = await env.DB.prepare("SELECT id, kind, created_at FROM posts WHERE id = ?")
            .bind(body.post_id).first<{ id: string; kind: string; created_at: number }>();
          if (!shared || isExpiredStory(shared.kind, shared.created_at)) {
            return error(request, env, 404, "post_not_found", "No such post.");
          }
          postId = shared.id;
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
        try {
          const expiresAt = conv.disappearing_seconds > 0
            ? now + conv.disappearing_seconds * 1000 : null;
          await env.DB.prepare(
            `INSERT INTO messages (id, conversation_id, sender_id, body, kind, reply_to_id,
               sticker_id, media_key, media_url, media_name, media_mime, media_size,
               client_id, expires_at, enc, iv, post_id, duration_ms, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).bind(
            messageId, conversationId, me, text, kind, replyToId, stickerId,
            mediaKey, mediaUrlField,
            typeof body.media_name === "string" ? body.media_name.slice(0, 255) : null,
            typeof body.media_mime === "string" ? body.media_mime.slice(0, 127) : null,
            typeof body.media_size === "number" && Number.isFinite(body.media_size) ? Math.round(body.media_size) : null,
            clientId, expiresAt, enc, iv, postId, durationMs, now,
          ).run();
        } catch {
          // Idempotent retry: same sender + client_id already stored.
          const existing = await env.DB.prepare(
            `${MESSAGE_SELECT} WHERE m.sender_id = ? AND m.client_id = ?`,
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

        // Bot DM: no fake reply — honest offline note + WS event.
        let botNote: Awaited<ReturnType<typeof maybeBotReply>> | null = null;
        if (dmOther?.is_bot === 1) {
          botNote = await maybeBotReply(env, conversationId, dmOther);
        }
        return json(request, env, { message, ...(botNote ?? {}) }, 201);
      }

      const msgMatch = sub.match(/^\/messages\/([^/]+)(\/reactions|\/forward)?$/);
      if (msgMatch) {
        const messageId = decodeURIComponent(msgMatch[1]);
        const action = msgMatch[2] ?? "";
        const row = await getMessage(env, messageId);
        if (!row || row.conversation_id !== conversationId) {
          return error(request, env, 404, "not_found", "No such message in this conversation.");
        }

        if (action === "" && method === "PATCH") {
          if (row.sender_id !== me) return error(request, env, 403, "not_yours", "You can only edit your own messages.");
          if (row.deleted_at) return error(request, env, 400, "message_deleted", "Deleted messages cannot be edited.");
          if (row.enc === 1 || row.kind === "sticker" || row.kind === "post_share" || row.kind === "voice" || row.kind === "gif") {
            return error(request, env, 400, "not_editable", "Encrypted, sticker, post_share, voice and gif messages cannot be edited.");
          }
          const body = await readJson(request);
          const text = typeof body?.body === "string" ? body.body.trim() : null;
          if (text === null || text.length > 4000 || (row.kind === "text" && text.length === 0)) {
            return error(request, env, 400, "bad_body", "Message must be 1-4000 characters.");
          }
          const now = Date.now();
          await env.DB.prepare("UPDATE messages SET body = ?, edited_at = ? WHERE id = ?")
            .bind(text, now, messageId).run();
          const updated = await getMessage(env, messageId);
          const message = await serializeWithReactions(env, updated!, origin, me);
          await broadcast(env, conversationId, { type: "message:edited", message });
          return json(request, env, { message });
        }

        if (action === "" && method === "DELETE") {
          if (row.sender_id !== me) return error(request, env, 403, "not_yours", "You can only delete your own messages.");
          if (!row.deleted_at) {
            const now = Date.now();
            await env.DB.prepare(
              `UPDATE messages SET deleted_at = ?, body = '', sticker_id = NULL,
                 media_key = NULL, media_url = NULL, media_name = NULL,
                 enc = 0, iv = NULL, post_id = NULL, duration_ms = NULL
               WHERE id = ?`,
            ).bind(now, messageId).run();
          }
          const updated = await getMessage(env, messageId);
          const message = await serializeWithReactions(env, updated!, origin, me);
          await broadcast(env, conversationId, {
            type: "message:deleted", conversation_id: conversationId, message_id: messageId, message,
          });
          return json(request, env, { ok: true, message });
        }

        if (action === "/reactions" && (method === "POST" || method === "DELETE")) {
          if (row.deleted_at) return error(request, env, 400, "message_deleted", "Cannot react to a deleted message.");
          const body = method === "POST" ? await readJson(request) : null;
          const emoji = method === "POST" ? body?.emoji : url.searchParams.get("emoji");
          if (!validEmoji(emoji)) {
            return error(request, env, 400, "bad_emoji", "emoji must be a single emoji (no spaces, at most 32 chars).");
          }
          const existing = await env.DB.prepare(
            "SELECT 1 AS ok FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?",
          ).bind(messageId, me, emoji).first();
          let active: boolean;
          if (method === "POST" && !existing) {
            await env.DB.prepare(
              "INSERT INTO message_reactions (message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)",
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
          // Forwards create messages too; same 60/min budget.
          const limit = await checkRateLimit(env.DB, `messages:${me}`, 60);
          if (!limit.allowed) return rateLimited(request, env, limit);
          const newId = crypto.randomUUID();
          const fwdNow = Date.now();
          await env.DB.prepare(
            `INSERT INTO messages (id, conversation_id, sender_id, body, kind, forwarded_from_id,
               sticker_id, media_key, media_url, media_name, media_mime, media_size,
               client_id, expires_at, post_id, duration_ms, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).bind(
            newId, targetId, me, row.body, row.kind, row.id, row.sticker_id,
            row.media_key, row.media_url, row.media_name, row.media_mime, row.media_size,
            `fwd-${crypto.randomUUID()}`,
            target.disappearing_seconds > 0 ? fwdNow + target.disappearing_seconds * 1000 : null,
            row.post_id ?? null, row.duration_ms ?? null,
            fwdNow,
          ).run();
          await upsertPref(env, me, targetId, { deleted_at: null });
          const stored = await getMessage(env, newId);
          const message = serializeMessage(stored!, origin, []);
          await broadcast(env, targetId, { type: "message:new", message });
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
        if (conv.kind === "channel" && role !== "owner") {
          return error(request, env, 403, "forbidden", "Only the channel owner can change disappearing messages.");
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

      if (sub === "/pin" && method === "POST") {
        if (conv.kind === "channel" && role !== "owner" && role !== "admin") {
          return error(request, env, 403, "forbidden", "Only channel owner/admins can pin messages.");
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

      if (sub === "/clear" && method === "POST") {
        const now = Date.now();
        await upsertPref(env, me, conversationId, { cleared_before_at: now });
        await env.DB.prepare(
          "UPDATE participants SET last_read_at = ? WHERE conversation_id = ? AND user_id = ?",
        ).bind(now, conversationId, me).run();
        return json(request, env, { cleared_before_at: now });
      }

      if (sub === "/delete-chat" && method === "POST") {
        const now = Date.now();
        await upsertPref(env, me, conversationId, { deleted_at: now });
        return json(request, env, { deleted_at: now });
      }

      if (sub === "/read" && method === "POST") {
        const now = Date.now();
        await env.DB.prepare(
          "UPDATE participants SET last_read_at = ? WHERE conversation_id = ? AND user_id = ?",
        ).bind(now, conversationId, me).run();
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
  views?: number;
}

function serializePost(
  post: PostRow & {
    repost_count?: number; reposted_by_me?: number | boolean;
    like_count?: number; liked_by_me?: number | boolean;
    reposted_at?: number | null;
  },
  author: UserRow, origin: string,
) {
  return {
    id: post.id,
    kind: post.kind,
    caption: post.caption,
    media_key: post.media_key,
    media_url: mediaUrl(origin, post.media_key),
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
    view_count: post.views ?? 0,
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
