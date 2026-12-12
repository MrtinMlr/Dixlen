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
import { hashPassword, signJwt, verifyJwt, verifyPassword, type JwtPayload } from "./auth";
import {
  validBio, validClientId, validDisplayName, validEmoji, validMessageBody,
  validPassword, validTitle, validUsername,
} from "./validate";

export interface Env {
  DB: D1Database;
  CONVERSATION: DurableObjectNamespace<ConversationRoom>;
  MEDIA?: R2Bucket;
  JWT_SECRET: string;
  ALLOWED_ORIGINS: string;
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
  created_at: number;
}

interface ConversationRow {
  id: string;
  kind: "dm" | "group" | "channel";
  title: string | null;
  owner_id: string | null;
  pinned_message_id: string | null;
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
}

interface ReactionSummary {
  emoji: string;
  count: number;
  mine: boolean;
  user_ids: string[];
}

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get("Origin") ?? "";
  const allowed = env.ALLOWED_ORIGINS.split(",").map((o) => o.trim());
  if (!allowed.includes(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Filename",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function json(request: Request, env: Env, data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders(request, env) },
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

function publicUser(row: UserRow, origin: string) {
  return {
    id: row.id,
    username: row.username,
    display_name: row.display_name,
    bio: row.bio ?? "",
    avatar_key: row.avatar_key ?? null,
    avatar_url: mediaUrl(origin, row.avatar_key ?? null),
    is_bot: row.is_bot === 1,
    created_at: row.created_at,
    joined_at: row.created_at,
  };
}

const MESSAGE_SELECT = `
  SELECT m.*,
         u.username AS sender_username, u.display_name AS sender_display_name,
         u.avatar_key AS sender_avatar_key, u.is_bot AS sender_is_bot,
         r.sender_id AS reply_sender_id, r.body AS reply_body, r.kind AS reply_kind,
         r.deleted_at AS reply_deleted_at, r.created_at AS reply_created_at,
         ru.username AS reply_sender_username
  FROM messages m
  JOIN users u ON u.id = m.sender_id
  LEFT JOIN messages r ON r.id = m.reply_to_id
  LEFT JOIN users ru ON ru.id = r.sender_id`;

function excerpt(body: string | null | undefined): string {
  const text = body ?? "";
  return text.length > 120 ? `${text.slice(0, 120)}…` : text;
}

function serializeMessage(row: MessageRow, origin: string, reactions: ReactionSummary[] = []) {
  const {
    sender_username, sender_display_name, sender_avatar_key, sender_is_bot,
    reply_sender_id, reply_body, reply_kind, reply_deleted_at, reply_created_at,
    reply_sender_username, ...rest
  } = row;
  return {
    ...rest,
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
          body: reply_deleted_at ? "" : excerpt(reply_body),
          kind: reply_kind ?? null,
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
    body: row.deleted_at ? "" : excerpt(row.body),
    kind: row.kind,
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
    `SELECT id, username, display_name, bio, avatar_key, is_bot, created_at FROM users WHERE username IN (${placeholders})`,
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

function extensionFor(filename: string | null, contentType: string): string {
  const fromName = filename?.match(/\.([A-Za-z0-9]{1,10})$/)?.[1]?.toLowerCase();
  if (fromName) return fromName;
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
  await env.DB.prepare(
    "INSERT INTO media_objects (key, owner_id, content_type, size, name, storage, created_at) VALUES (?, ?, ?, ?, ?, 'd1', ?)",
  ).bind(key, ownerId, contentType, bytes.byteLength, name, now).run();
  const view = new Uint8Array(bytes);
  const statements: D1PreparedStatement[] = [];
  for (let offset = 0, idx = 0; offset < view.length || idx === 0; offset += MEDIA_CHUNK_BYTES, idx++) {
    statements.push(env.DB.prepare(
      "INSERT INTO media_chunks (key, idx, data) VALUES (?, ?, ?)",
    ).bind(key, idx, view.slice(offset, offset + MEDIA_CHUNK_BYTES)));
    if (offset + MEDIA_CHUNK_BYTES >= view.length) break;
  }
  for (let i = 0; i < statements.length; i += 10) {
    await env.DB.batch(statements.slice(i, i + 10));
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
    "X-Content-Type-Options": "nosniff",
  };
  const object = await env.DB.prepare(
    "SELECT content_type, size, storage FROM media_objects WHERE key = ?",
  ).bind(key).first<{ content_type: string; size: number; storage: string }>();

  if (env.MEDIA && (!object || object.storage === "r2")) {
    const r2Object = await env.MEDIA.get(key);
    if (r2Object) {
      headers["Content-Type"] = object?.content_type ?? r2Object.httpMetadata?.contentType ?? "application/octet-stream";
      headers["Content-Length"] = String(r2Object.size);
      return new Response(r2Object.body, { headers });
    }
  }
  if (!object) return error(request, env, 404, "not_found", "No such media.");
  const { results } = await env.DB.prepare(
    "SELECT data FROM media_chunks WHERE key = ? ORDER BY idx",
  ).bind(key).all<{ data: ArrayBuffer }>();
  const bytes = new Uint8Array(object.size);
  let offset = 0;
  for (const chunk of results) {
    const part = new Uint8Array(chunk.data);
    bytes.set(part.subarray(0, Math.min(part.length, object.size - offset)), offset);
    offset += part.length;
  }
  headers["Content-Type"] = object.content_type;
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
    const url = new URL(request.url);
    const path = url.pathname;
    const origin = url.origin;
    const method = request.method;

    if (method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(request, env) });
    }
    if (path === "/health") {
      return json(request, env, { ok: true, media_storage: env.MEDIA ? "r2" : "d1" });
    }

    // Media bytes are public by unguessable key (<img> tags cannot
    // send Authorization); upload below requires auth.
    if (path.startsWith("/media/") && method === "GET") {
      return serveMedia(request, env, decodeURIComponent(path.slice("/media/".length)));
    }

    // --- Auth -------------------------------------------------------
    // Rate limiting note: add Cloudflare Rate Limiting rules or
    // Turnstile before public launch.
    if (path === "/auth/register" && method === "POST") {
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
        bio: "", avatar_key: null, is_bot: 0, created_at: Date.now(),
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
      const row = await env.DB.prepare(
        `SELECT id, username, display_name, bio, avatar_key, is_bot, created_at,
                password_hash, password_salt, password_iterations
         FROM users WHERE username = ?`,
      ).bind(username).first<UserRow & {
        password_hash: string | null; password_salt: string | null; password_iterations: number | null;
      }>();
      // Same error for unknown user, bot account and wrong password.
      if (!row || row.is_bot === 1 || !row.password_hash || !row.password_salt ||
          !row.password_iterations || !validPassword(body.password) ||
          !(await verifyPassword(body.password, row.password_hash, row.password_salt, row.password_iterations))) {
        return error(request, env, 401, "bad_credentials", "Wrong username or password.");
      }
      const token = await signJwt(row.id, row.username, env.JWT_SECRET);
      return json(request, env, { token, user: publicUser(row, origin) });
    }

    // --- Everything below requires auth -----------------------------
    // WebSocket upgrade cannot set Authorization headers from the
    // browser, so /ws accepts ?token= instead (test-phase tradeoff;
    // revisit with short-lived tickets before public launch).
    const wsMatch = path.match(/^\/conversations\/([^/]+)\/ws$/);
    const auth = wsMatch
      ? await verifyJwt(url.searchParams.get("token") ?? "", env.JWT_SECRET)
      : await authenticate(request, env);
    if (!auth) return error(request, env, 401, "unauthorized", "Log in first.");
    const me = auth.sub;

    const myRow = async (): Promise<UserRow | null> => env.DB.prepare(
      "SELECT id, username, display_name, bio, avatar_key, is_bot, created_at FROM users WHERE id = ?",
    ).bind(me).first<UserRow>();

    // --- Profile ------------------------------------------------------
    if (path === "/me" && method === "GET") {
      const row = await myRow();
      if (!row) return error(request, env, 404, "not_found", "User not found.");
      return json(request, env, { user: publicUser(row, origin) });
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
      if (!contentType.startsWith("image/")) {
        return error(request, env, 400, "bad_type", "Avatar must be an image.");
      }
      const key = `avatars/${me}/${crypto.randomUUID()}.${extensionFor(filename, contentType)}`;
      await storeMedia(env, me, key, bytes, contentType, filename);
      await env.DB.prepare("UPDATE users SET avatar_key = ? WHERE id = ?").bind(key, me).run();
      const row = await myRow();
      return json(request, env, {
        avatar_key: key, avatar_url: mediaUrl(origin, key), user: publicUser(row!, origin),
      });
    }

    if (path === "/users/search" && method === "GET") {
      const q = (url.searchParams.get("q") ?? "").toLowerCase().replace(/([%_\\])/g, "\\$1");
      if (q.length < 1) return json(request, env, { users: [] });
      const { results } = await env.DB.prepare(
        `SELECT id, username, display_name, bio, avatar_key, is_bot, created_at FROM users
         WHERE username LIKE ? ESCAPE '\\' AND id != ?
         ORDER BY is_bot DESC, username LIMIT 20`,
      ).bind(`%${q}%`, me).all<UserRow>();
      return json(request, env, { users: results.map((u) => publicUser(u, origin)) });
    }

    const userPostsMatch = path.match(/^\/users\/([^/]+)\/posts$/);
    const userMatch = path.match(/^\/users\/([^/]+)$/);
    if ((userMatch || userPostsMatch) && method === "GET") {
      const username = decodeURIComponent((userPostsMatch ?? userMatch)![1]).toLowerCase();
      const row = await env.DB.prepare(
        "SELECT id, username, display_name, bio, avatar_key, is_bot, created_at FROM users WHERE username = ?",
      ).bind(username).first<UserRow>();
      if (!row) return error(request, env, 404, "not_found", "No such user.");
      if (userMatch) return json(request, env, { user: publicUser(row, origin) });
      const kind = url.searchParams.get("kind");
      const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") ?? "30", 10) || 30, 1), 100);
      const stmt = kind
        ? env.DB.prepare("SELECT * FROM posts WHERE author_id = ? AND kind = ? ORDER BY created_at DESC, id DESC LIMIT ?").bind(row.id, kind, limit)
        : env.DB.prepare("SELECT * FROM posts WHERE author_id = ? ORDER BY created_at DESC, id DESC LIMIT ?").bind(row.id, limit);
      const { results } = await stmt.all<PostRow>();
      return json(request, env, { posts: results.map((p) => serializePost(p, row, origin)) });
    }

    // --- Contacts -----------------------------------------------------
    // DM partners, most recent conversation first. last_active_at is
    // honestly just their last sent message to me — presence is
    // room-scoped over WebSocket, there is no global last-seen.
    if (path === "/contacts" && method === "GET") {
      const { results } = await env.DB.prepare(
        `SELECT u.id, u.username, u.display_name, u.bio, u.avatar_key, u.is_bot, u.created_at,
                c.id AS conversation_id, c.created_at AS conversation_created_at,
                COALESCE(pref.muted, 0) AS muted,
                (SELECT MAX(m.created_at) FROM messages m WHERE m.conversation_id = c.id) AS last_message_at,
                (SELECT MAX(m.created_at) FROM messages m WHERE m.conversation_id = c.id AND m.sender_id = u.id) AS last_active_at,
                (SELECT m.body FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_body
         FROM participants p
         JOIN conversations c ON c.id = p.conversation_id AND c.kind = 'dm'
         JOIN participants p2 ON p2.conversation_id = c.id AND p2.user_id != p.user_id
         JOIN users u ON u.id = p2.user_id
         LEFT JOIN conversation_prefs pref ON pref.user_id = p.user_id AND pref.conversation_id = c.id
         WHERE p.user_id = ?
         ORDER BY COALESCE(last_message_at, c.created_at) DESC`,
      ).bind(me).all<UserRow & {
        conversation_id: string; muted: number;
        last_message_at: number | null; last_active_at: number | null; last_body: string | null;
      }>();
      return json(request, env, {
        contacts: results.map((r) => ({
          ...publicUser(r, origin),
          conversation_id: r.conversation_id,
          muted: r.muted === 1,
          last_message_at: r.last_message_at,
          last_active_at: r.last_active_at,
          last_body: r.last_body,
        })),
      });
    }

    // --- Media upload ---------------------------------------------------
    if (path === "/media" && method === "POST") {
      const contentType = request.headers.get("Content-Type") ?? "application/octet-stream";
      const filename = request.headers.get("X-Filename");
      const declared = parseInt(request.headers.get("Content-Length") ?? "", 10);
      if (Number.isFinite(declared) && declared > MAX_MEDIA_BYTES) {
        return error(request, env, 413, "too_large", "Media must be at most 25 MB.");
      }
      const bytes = await request.arrayBuffer();
      if (bytes.byteLength === 0) return error(request, env, 400, "empty_upload", "Empty upload.");
      if (bytes.byteLength > MAX_MEDIA_BYTES) {
        return error(request, env, 413, "too_large", "Media must be at most 25 MB.");
      }
      const key = `users/${me}/${crypto.randomUUID()}.${extensionFor(filename, contentType)}`;
      const storage = await storeMedia(env, me, key, bytes, contentType, filename);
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
      const clauses: string[] = [];
      const binds: unknown[] = [];
      if (kind) { clauses.push("p.kind = ?"); binds.push(kind); }
      if (Number.isFinite(before)) { clauses.push("p.created_at < ?"); binds.push(before); }
      const { results } = await env.DB.prepare(
        `SELECT p.*, u.username AS author_username, u.display_name AS author_display_name,
                u.avatar_key AS author_avatar_key, u.is_bot AS author_is_bot, u.bio AS author_bio,
                u.created_at AS author_created_at
         FROM posts p JOIN users u ON u.id = p.author_id
         ${clauses.length ? `WHERE ${clauses.join(" AND ")}` : ""}
         ORDER BY p.created_at DESC, p.id DESC LIMIT ?`,
      ).bind(...binds, limit).all<PostRow & {
        author_username: string; author_display_name: string;
        author_avatar_key: string | null; author_is_bot: number;
        author_bio: string; author_created_at: number;
      }>();
      return json(request, env, {
        posts: results.map((p) => serializePost(p, {
          id: p.author_id, username: p.author_username, display_name: p.author_display_name,
          bio: p.author_bio, avatar_key: p.author_avatar_key, is_bot: p.author_is_bot,
          created_at: p.author_created_at,
        }, origin)),
      });
    }

    const postMatch = path.match(/^\/posts\/([^/]+)$/);
    if (postMatch && method === "DELETE") {
      const post = await env.DB.prepare("SELECT * FROM posts WHERE id = ?")
        .bind(decodeURIComponent(postMatch[1])).first<PostRow>();
      if (!post) return error(request, env, 404, "not_found", "No such post.");
      if (post.author_id !== me) return error(request, env, 403, "not_yours", "Only the author can delete this post.");
      await env.DB.prepare("DELETE FROM posts WHERE id = ?").bind(post.id).run();
      return json(request, env, { ok: true, id: post.id });
    }

    // --- Conversations: create -----------------------------------------
    if (path === "/conversations/dm" && method === "POST") {
      const body = await readJson(request);
      const username = typeof body?.username === "string" ? body.username.toLowerCase() : "";
      const other = await env.DB.prepare(
        "SELECT id, username, display_name, bio, avatar_key, is_bot, created_at FROM users WHERE username = ?",
      ).bind(username).first<UserRow>();
      if (!other) return error(request, env, 404, "not_found", "No such user.");
      if (other.id === me) return error(request, env, 400, "self_dm", "You cannot DM yourself.");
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
      return json(request, env, { conversation_id: conversationId, kind: "dm", user: publicUser(other, origin) });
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
          role: "owner", member_count: resolved.users.length + 1,
          pinned_message_id: null, pinned_message: null, muted: false,
          unread: 0, last_body: null, last_at: null, created_at: now,
        },
        participants: [
          { ...publicUser(owner!, origin), role: "owner" },
          ...resolved.users.map((u) => ({ ...publicUser(u, origin), role: "member" })),
        ],
      }, 201);
    }

    if (path === "/conversations" && method === "GET") {
      const { results } = await env.DB.prepare(
        `SELECT c.id AS conversation_id, c.kind, c.title, c.owner_id,
                c.created_at AS conversation_created_at, c.pinned_message_id,
                p.role AS role, p.last_read_at,
                COALESCE(pref.muted, 0) AS muted, pref.cleared_before_at,
                pref.deleted_at AS chat_deleted_at,
                (SELECT COUNT(*) FROM participants pp WHERE pp.conversation_id = c.id) AS member_count,
                u.id AS other_id, u.username AS other_username,
                u.display_name AS other_display_name, u.avatar_key AS other_avatar_key,
                u.is_bot AS other_is_bot,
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
                (SELECT MAX(m.created_at) FROM messages m WHERE m.conversation_id = c.id
                   AND m.created_at > COALESCE(pref.cleared_before_at, 0)) AS last_at,
                (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id
                   AND m.sender_id != ? AND m.deleted_at IS NULL
                   AND m.created_at > COALESCE(p.last_read_at, 0)
                   AND m.created_at > COALESCE(pref.cleared_before_at, 0)) AS unread,
                pm.sender_id AS pinned_sender_id, pm.body AS pinned_body,
                pm.kind AS pinned_kind, pm.created_at AS pinned_created_at,
                pm.deleted_at AS pinned_deleted_at, pu.username AS pinned_sender_username
         FROM participants p
         JOIN conversations c ON c.id = p.conversation_id
         LEFT JOIN conversation_prefs pref ON pref.user_id = p.user_id AND pref.conversation_id = c.id
         LEFT JOIN participants p2 ON p2.conversation_id = c.id AND p2.user_id != p.user_id AND c.kind = 'dm'
         LEFT JOIN users u ON u.id = p2.user_id
         LEFT JOIN messages pm ON pm.id = c.pinned_message_id
         LEFT JOIN users pu ON pu.id = pm.sender_id
         WHERE p.user_id = ?
         ORDER BY COALESCE(last_at, c.created_at) DESC`,
      ).bind(me, me).all<Record<string, unknown>>();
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
            pinned_deleted_at, pinned_sender_username, other_avatar_key,
            muted, other_is_bot, ...rest
          } = r;
          return {
            ...rest,
            muted: muted === 1,
            other_avatar_url: mediaUrl(origin, (other_avatar_key as string | null) ?? null),
            other_is_bot: other_is_bot === 1,
            pinned_message: r.pinned_message_id
              ? {
                  id: r.pinned_message_id,
                  sender_id: pinned_sender_id ?? null,
                  sender_username: pinned_sender_username ?? null,
                  body: pinned_deleted_at ? "" : excerpt(pinned_body as string | null),
                  kind: pinned_kind ?? null,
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
          owner_id: conv.owner_id, role, member_count: counts?.n ?? 0,
          pinned_message_id: conv.pinned_message_id,
          pinned_message: await pinnedPreview(),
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
          `SELECT u.id, u.username, u.display_name, u.bio, u.avatar_key, u.is_bot, u.created_at, p.role
           FROM participants p JOIN users u ON u.id = p.user_id
           WHERE p.conversation_id = ?
           ORDER BY CASE p.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, u.username`,
        ).bind(conversationId).all<UserRow & { role: string }>();
        return json(request, env, {
          participants: results.map((u) => ({ ...publicUser(u, origin), role: u.role })),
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
        });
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
          conversation: await conversationMeta(),
        });
      }

      if (sub === "/messages" && method === "POST") {
        if (!canPost(conv, role)) {
          return error(request, env, 403, "channel_read_only", "Only the channel owner/admins can post here.");
        }
        const body = await readJson(request);
        if (!body) return error(request, env, 400, "bad_json", "Invalid JSON body.");
        const kind = body.kind === undefined ? "text" : body.kind;
        if (kind !== "text" && kind !== "sticker" && kind !== "image" && kind !== "file") {
          return error(request, env, 400, "bad_kind", "kind must be text, sticker, image or file.");
        }
        const text = typeof body.body === "string" ? body.body.trim() : "";
        if (kind === "text" && !validMessageBody(body.body)) {
          return error(request, env, 400, "bad_body", "Message must be 1-4000 characters.");
        }
        if (text.length > 4000) return error(request, env, 400, "bad_body", "Message must be at most 4000 characters.");
        const stickerId = typeof body.sticker_id === "string" && body.sticker_id ? body.sticker_id : null;
        if (kind === "sticker" && (!stickerId || stickerId.length > 128)) {
          return error(request, env, 400, "bad_sticker", "sticker_id (1-128 chars) is required for stickers.");
        }
        let mediaKey = typeof body.media_key === "string" && body.media_key ? body.media_key : null;
        let mediaUrlField = typeof body.media_url === "string" && body.media_url ? body.media_url : null;
        if (!mediaKey && mediaUrlField) {
          const marker = "/media/";
          const at = mediaUrlField.indexOf(marker);
          if (at >= 0) {
            mediaKey = decodeURIComponent(mediaUrlField.slice(at + marker.length));
            mediaUrlField = null;
          }
        }
        if ((kind === "image" || kind === "file") && !mediaKey && !mediaUrlField) {
          return error(request, env, 400, "media_required", "media_key (from POST /media) is required for image/file messages.");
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
          await env.DB.prepare(
            `INSERT INTO messages (id, conversation_id, sender_id, body, kind, reply_to_id,
               sticker_id, media_key, media_url, media_name, media_mime, media_size,
               client_id, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).bind(
            messageId, conversationId, me, text, kind, replyToId, stickerId,
            mediaKey, mediaUrlField,
            typeof body.media_name === "string" ? body.media_name.slice(0, 255) : null,
            typeof body.media_mime === "string" ? body.media_mime.slice(0, 127) : null,
            typeof body.media_size === "number" && Number.isFinite(body.media_size) ? Math.round(body.media_size) : null,
            clientId, now,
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
        if (conv.kind === "dm") {
          const other = await env.DB.prepare(
            `SELECT u.id, u.username, u.display_name, u.bio, u.avatar_key, u.is_bot, u.created_at
             FROM participants p JOIN users u ON u.id = p.user_id
             WHERE p.conversation_id = ? AND p.user_id != ?`,
          ).bind(conversationId, me).first<UserRow>();
          if (other?.is_bot === 1) {
            botNote = await maybeBotReply(env, conversationId, other);
          }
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
          if (row.kind === "sticker") return error(request, env, 400, "not_editable", "Stickers cannot be edited.");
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
                 media_key = NULL, media_url = NULL, media_name = NULL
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
          const body = await readJson(request);
          const targetId = typeof body?.to_conversation_id === "string" ? body.to_conversation_id : "";
          const target = await getConversation(env, targetId);
          if (!target) return error(request, env, 404, "not_found", "No such target conversation.");
          const targetRole = await getRole(env, targetId, me);
          if (!targetRole) return error(request, env, 403, "forbidden", "You are not in the target conversation.");
          if (!canPost(target, targetRole)) {
            return error(request, env, 403, "channel_read_only", "Only the channel owner/admins can post there.");
          }
          const newId = crypto.randomUUID();
          await env.DB.prepare(
            `INSERT INTO messages (id, conversation_id, sender_id, body, kind, forwarded_from_id,
               sticker_id, media_key, media_url, media_name, media_mime, media_size,
               client_id, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).bind(
            newId, targetId, me, row.body, row.kind, row.id, row.sticker_id,
            row.media_key, row.media_url, row.media_name, row.media_mime, row.media_size,
            `fwd-${crypto.randomUUID()}`, Date.now(),
          ).run();
          await upsertPref(env, me, targetId, { deleted_at: null });
          const stored = await getMessage(env, newId);
          const message = serializeMessage(stored!, origin, []);
          await broadcast(env, targetId, { type: "message:new", message });
          return json(request, env, { message, conversation_id: targetId }, 201);
        }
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
  },
};

interface PostRow {
  id: string;
  author_id: string;
  kind: string;
  caption: string;
  media_key: string | null;
  media_type: string | null;
  created_at: number;
}

function serializePost(post: PostRow, author: UserRow, origin: string) {
  return {
    id: post.id,
    kind: post.kind,
    caption: post.caption,
    media_key: post.media_key,
    media_url: mediaUrl(origin, post.media_key),
    media_type: post.media_type,
    created_at: post.created_at,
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
