// Real-account client for the Cloudflare test backend
// (backend-cloudflare/: Workers + D1 + Durable Objects).
//
// This is deliberately separate from lib/api.ts: that client serves
// the demo mock world (and the future Rust API), while this one talks
// to the live test backend for real accounts and real DMs. The real
// session (token + user) lives under its own localStorage keys, apart
// from the demo session, so entering the demo never destroys a real
// login and vice versa. lib/auth.tsx tracks which mode is active.
//
// Base URL: NEXT_PUBLIC_API_URL baked at build time (the demo build
// script sets it), falling back to the deployed workers.dev origin.

import { formatBytes, prepareUploadFile } from "./image-compress";

export const REAL_API_URL = (
  process.env.NEXT_PUBLIC_API_URL ?? "https://dixlen-api.dixlen.workers.dev"
).replace(/\/$/, "");

/**
 * Avatar URLs must be absolute before they reach an <img>: the backend
 * normally sends `${origin}/media/...`, but a relative `/media/...`
 * (older payloads, a proxy rewriting the origin) would resolve against
 * the static-export host and 404, leaving the initials disc. Anything
 * already absolute (http/data/blob) passes through; empty stays null
 * so initials only ever mean "this user truly has no photo".
 */
export function realAvatarUrl(url: string | null | undefined): string | null {
  const value = url?.trim();
  if (!value) return null;
  if (/^(https?:|data:|blob:)/.test(value)) return value;
  return `${REAL_API_URL}${value.startsWith("/") ? "" : "/"}${value}`;
}

function withAvatar<T extends { avatar_url?: string | null }>(user: T): T {
  return { ...user, avatar_url: realAvatarUrl(user.avatar_url) };
}

export const REAL_TOKEN_KEY = "dixlen_real_token";
export const REAL_USER_KEY = "dixlen_real_user";
export const REAL_REFRESH_TOKEN_KEY = "dixlen_real_refresh_token";
export const REAL_TOKEN_EXPIRES_KEY = "dixlen_real_token_expires_at";
export const AUTH_MODE_KEY = "dixlen_auth_mode";
export const SAVED_ACCOUNTS_KEY = "dixlen_saved_accounts";

export interface SavedAccount { user: RealUser; token: string; refresh_token: string | null; expires_at: number | null; }

/** Session pair from login/register/refresh: short-lived access
 *  token (expires_in seconds, 900) plus a rotating refresh token. */
export interface SessionPair {
  token: string;
  refresh_token?: string | null;
  expires_in?: number | null;
}

export interface RealUser {
  id: string;
  username: string;
  display_name: string;
  avatar_url?: string | null;
  is_bot?: boolean;
  is_guest?: boolean;
  /** Guest accounts only: epoch ms when the session expires. */
  guest_expires_at?: number | null;
  bio_links?: string[]; cover_url?: string|null; cover_key?: string|null; is_founder?: boolean;
  pronouns?: string; gender?: string;
  ai_generated_label?: boolean; is_professional?: boolean;
  created_at: number;
}

export type RealConversationKind = "dm" | "group" | "channel" | "saved";
export type RealMessageKind =
  | "text"
  | "sticker"
  | "image"
  | "file"
  | "gif"
  | "voice"
  | "post_share"
  | "story_reply"
  | "note_reply";

/** Embedded post summary on kind:"post_share" / "story_reply" messages. */
export interface RealPostSummary {
  id: string;
  kind?: string | null;
  created_at?: number | null;
  author_username?: string | null;
  author_display_name?: string | null;
  author_avatar_url?: string | null;
  caption?: string | null;
  media_key?: string | null;
  media_url?: string | null;
  media_type?: string | null;
  author?: {
    id?: string;
    username: string;
    display_name?: string | null;
    avatar_url?: string | null;
  } | null;
}

export interface RealReaction {
  emoji: string;
  count: number;
  mine: boolean;
  user_ids: string[];
}

export interface RealSender {
  id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  is_bot: boolean;
}

export interface RealReplyPreview {
  id: string;
  sender_username: string | null;
  body: string | null;
  kind: RealMessageKind;
  enc?: number | null;
  iv?: string | null;
}

export interface RealMessage {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string | null;
  kind: RealMessageKind;
  reply_to_id: string | null;
  forwarded_from_id: string | null;
  sticker_id: string | null;
  media_key: string | null;
  media_url: string | null;
  media_name: string | null;
  media_mime: string | null;
  media_size: number | null;
  client_id: string | null;
  edited_at: number | null;
  deleted_at: number | null;
  created_at: number;
  /** 1 when body is AES-GCM ciphertext (see lib/chat-crypto.ts). */
  enc?: number | null;
  iv?: string | null;
  /** kind:"post_share" target + embedded summary. */
  post_id?: string | null;
  post?: RealPostSummary | null;
  /** kind:"story_reply": story summary/snapshot + expiry flag. */
  story?: RealPostSummary | null;
  story_expired?: boolean;
  /** kind:"story_reply"/"note_reply" context snapshot (server-derived). */
  context_text?: string | null;
  context_username?: string | null;
  /** kind:"voice" length in seconds. */
  duration?: number | null;
  sender?: RealSender | null;
  sender_username?: string | null;
  reply_to?: RealReplyPreview | null;
  reactions?: RealReaction[];
}

export interface RealConversation {
  conversation_id: string;
  kind: RealConversationKind | string;
  title: string | null;
  /** Group/channel photo (PATCH /conversations/:id/avatar); null = initial disc. */
  avatar_url?: string | null;
  role: string | null;
  member_count: number | null;
  muted: boolean;
  unread: number;
  last_body: string | null;
  last_kind: RealMessageKind | null;
  /** 1 when the last message body is E2E ciphertext. */
  last_enc?: number | null;
  last_at: number | null;
  pinned_message: RealMessage | null;
  other_id: string | null;
  other_username: string | null;
  other_display_name: string | null;
  other_avatar_url: string | null;
  other_is_bot: boolean;
}

/** Conversation metadata returned alongside GET .../messages. */
export interface RealConversationInfo {
  conversation_id?: string;
  id?: string;
  kind?: RealConversationKind | string;
  title?: string | null;
  avatar_url?: string | null;
  role?: string | null;
  member_count?: number | null;
  muted?: boolean;
  other_username?: string | null;
  other_display_name?: string | null;
  other_avatar_url?: string | null;
  other_is_bot?: boolean;
  other_last_read_at?: number | null;
  theme_index?: number | null;
  wallpaper_key?: string | null;
  wallpaper_url?: string | null;
}

export type RealEvent =
  | { type: "message:new"; message: RealMessage }
  | { type: "message:edited"; message: RealMessage }
  | { type: "message:deleted"; message_id: string; message?: RealMessage }
  | {
      type: "reaction:update";
      message_id: string;
      actor_id: string;
      reactions: RealReaction[];
    }
  | { type: "pin:update"; pinned_message: RealMessage | null }
  | { type: "theme:update"; theme_index: number | null; wallpaper_key: string | null; wallpaper_url: string | null }
  | { type: "participants:update"; member_count?: number }
  | { type: "bot:offline"; system_note?: string }
  | { type: "typing:start" | "typing:stop"; user_id: string; username: string }
  | { type: "presence"; online: string[] }
  | { type: "read"; user_id: string; read_at: number }
  | { type: "pong" };

export class RealApiError extends Error {
  status: number;
  code: string;
  /** Server Retry-After, in ms, when it sent one (429/503). */
  retryAfterMs: number | null;
  constructor(message: string, status: number, code = "", retryAfterMs: number | null = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfterMs = retryAfterMs;
  }
}

/** Parse a Retry-After header (delta-seconds or HTTP date) to ms. */
export function parseRetryAfterMs(value: string | null | undefined): number | null {
  if (!value) return null;
  const secs = Number(value);
  if (Number.isFinite(secs) && secs >= 0) return Math.min(secs * 1000, 5 * 60_000);
  const at = Date.parse(value);
  if (Number.isFinite(at)) return Math.max(0, Math.min(at - Date.now(), 5 * 60_000));
  return null;
}

// --- Session storage --------------------------------------------------

export function getRealToken(): string | null {
  try {
    return localStorage.getItem(REAL_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function getStoredRealUser(): RealUser | null {
  try {
    const raw = localStorage.getItem(REAL_USER_KEY);
    if (!raw) return null;
    const user = JSON.parse(raw) as RealUser;
    if (!user || typeof user.id !== "string" || typeof user.username !== "string") return null;
    // An expired guest session is dead on read, not a signed-in user
    // the server will 401 on every call.
    if (user.is_guest && typeof user.guest_expires_at === "number" && user.guest_expires_at <= Date.now()) return null;
    return user;
  } catch {
    return null;
  }
}

export function getRealRefreshToken(): string | null {
  try {
    return localStorage.getItem(REAL_REFRESH_TOKEN_KEY);
  } catch {
    return null;
  }
}


export function getSavedAccounts(): SavedAccount[] {
  try {
    const raw = localStorage.getItem(SAVED_ACCOUNTS_KEY);
    const list = raw ? (JSON.parse(raw) as SavedAccount[]) : [];
    const now = Date.now();
    const valid = (Array.isArray(list) ? list : []).filter(a =>
      a?.user?.id && a?.user?.username && a?.token &&
      // Expired guest accounts never come back.
      !(a.user.is_guest && typeof a.user.guest_expires_at === "number" && a.user.guest_expires_at <= now) &&
      // An expired access token is only useful with a refresh token
      // to renew it; without one the saved entry is a dead session.
      !(typeof a.expires_at === "number" && a.expires_at <= now && !a.refresh_token),
    );
    if (Array.isArray(list) && valid.length !== list.length) {
      try { localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(valid)); } catch {}
    }
    // Migrate a pre-multi-account session into the list.
    const active = getStoredRealUser(); const token = getRealToken();
    if (active && token && !active.is_guest && !valid.some(a => a.user.id === active.id)) {
      valid.unshift({ user: active, token, refresh_token: getRealRefreshToken(), expires_at: Number(localStorage.getItem(REAL_TOKEN_EXPIRES_KEY)) || null });
      localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(valid));
    }
    return valid;
  } catch { return []; }
}
function writeSavedAccounts(list: SavedAccount[]) {
  try { localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(list.slice(0, 8))); } catch {}
}
function activateAccount(a: SavedAccount) {
  localStorage.setItem(REAL_TOKEN_KEY, a.token);
  localStorage.setItem(REAL_USER_KEY, JSON.stringify(a.user));
  localStorage.setItem(AUTH_MODE_KEY, "real");
  if (a.refresh_token) localStorage.setItem(REAL_REFRESH_TOKEN_KEY, a.refresh_token); else localStorage.removeItem(REAL_REFRESH_TOKEN_KEY);
  if (a.expires_at) localStorage.setItem(REAL_TOKEN_EXPIRES_KEY, String(a.expires_at)); else localStorage.removeItem(REAL_TOKEN_EXPIRES_KEY);
}
export function switchToSavedAccount(id: string): SavedAccount | null {
  const list = getSavedAccounts(); const found = list.find(a => a.user.id === id);
  if (!found) return null;
  writeSavedAccounts([found, ...list.filter(a => a.user.id !== id)]);
  try { activateAccount(found); } catch {}
  return found;
}
export async function revokeSavedAccount(a: SavedAccount): Promise<void> {
  try { await fetch(`${REAL_API_URL}/auth/logout`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${a.token}` }, body: JSON.stringify(a.refresh_token ? { refresh_token: a.refresh_token } : {}) }); } catch {}
}
/** Remove one saved account; activates the next saved one if it was active. Returns next active or null. */
export function removeSavedAccount(id: string): SavedAccount | null {
  const activeId = getStoredRealUser()?.id;
  const list = getSavedAccounts().filter(a => a.user.id !== id);
  writeSavedAccounts(list);
  if (activeId !== id) return list.find(a => a.user.id === activeId) ?? null;
  const next = list[0] ?? null;
  try {
    if (next) activateAccount(next);
    else { localStorage.removeItem(REAL_TOKEN_KEY); localStorage.removeItem(REAL_REFRESH_TOKEN_KEY); localStorage.removeItem(REAL_TOKEN_EXPIRES_KEY); localStorage.removeItem(REAL_USER_KEY); localStorage.removeItem(AUTH_MODE_KEY); }
  } catch {}
  return next;
}
export function clearAllSavedAccounts() {
  try { localStorage.removeItem(SAVED_ACCOUNTS_KEY); } catch {}
  clearRealSession(true);
}

/**
 * Store a session. When `pair` is given it is authoritative: a
 * missing refresh_token clears any older one so a stale refresh
 * token can never be paired with a newer access token. When `pair`
 * is omitted (profile revalidation, password change) the stored
 * refresh token is kept.
 */
export function storeRealSession(
  token: string,
  user: RealUser,
  pair?: { refresh_token?: string | null; expires_in?: number | null },
) {
  try {
    localStorage.setItem(REAL_TOKEN_KEY, token);
    localStorage.setItem(REAL_USER_KEY, JSON.stringify(user));
    localStorage.setItem(AUTH_MODE_KEY, "real");
    if (pair) {
      if (pair.refresh_token) {
        localStorage.setItem(REAL_REFRESH_TOKEN_KEY, pair.refresh_token);
      } else {
        localStorage.removeItem(REAL_REFRESH_TOKEN_KEY);
      }
      if (typeof pair.expires_in === "number" && pair.expires_in > 0) {
        localStorage.setItem(
          REAL_TOKEN_EXPIRES_KEY,
          String(Date.now() + pair.expires_in * 1000),
        );
      } else {
        localStorage.removeItem(REAL_TOKEN_EXPIRES_KEY);
      }
    }
    if (!user.is_guest) {
      const list = getSavedAccounts().filter(a => a.user.id !== user.id);
      writeSavedAccounts([{ user, token, refresh_token: getRealRefreshToken(), expires_at: Number(localStorage.getItem(REAL_TOKEN_EXPIRES_KEY)) || null }, ...list]);
    }
  } catch {
    /* storage unavailable; session lasts for this page only */
  }
}

export function clearRealSession(all = false) {
  const activeId = getStoredRealUser()?.id;
  if (!all && activeId) { removeSavedAccount(activeId); return; }
  try {
    localStorage.removeItem(REAL_TOKEN_KEY);
    localStorage.removeItem(REAL_REFRESH_TOKEN_KEY);
    localStorage.removeItem(REAL_TOKEN_EXPIRES_KEY);
    localStorage.removeItem(REAL_USER_KEY);
    if (localStorage.getItem(AUTH_MODE_KEY) === "real") {
      localStorage.removeItem(AUTH_MODE_KEY);
    }
  } catch {
    /* nothing to clear */
  }
}

export function getAuthMode(): "real" | "demo" | null {
  try {
    const mode = localStorage.getItem(AUTH_MODE_KEY);
    return mode === "real" || mode === "demo" ? mode : null;
  } catch {
    return null;
  }
}

// --- Transient-failure resilience ------------------------------------
// A brief outage (a Worker deploy window, a stalled workers.dev
// route) must not blank surfaces that already had content. Read
// paths wrap their fetcher in resilientLoad(): retry transient
// failures at most twice with backoff, paint the last good
// payload from a stale cache meanwhile, and report `stale` so the
// surface can show a subtle "showing saved content, retrying"
// banner instead of an empty state. Non-transient failures (auth,
// validation) never serve stale data and never retry.

export interface ResilientResult<T> {
  data: T;
  /** True when `data` came from the stale cache, not the server. */
  stale: boolean;
  cachedAt: number | null;
}

const STALE_PREFIX = "dixlen:stale:";
const STALE_DEFAULT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function staleStore(storage: "local" | "session"): Storage | null {
  try {
    return storage === "session" ? sessionStorage : localStorage;
  } catch {
    return null;
  }
}

/** Last good payload for `key`, or null. Safe to call for first paint. */
export function peekStaleCache<T>(
  key: string,
  options: { storage?: "local" | "session"; maxAgeMs?: number } = {},
): { data: T; cachedAt: number } | null {
  try {
    const raw = staleStore(options.storage ?? "local")?.getItem(
      STALE_PREFIX + key,
    );
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { at?: number; data?: T };
    if (typeof parsed.at !== "number" || parsed.data === undefined) return null;
    const maxAge = options.maxAgeMs ?? STALE_DEFAULT_MAX_AGE_MS;
    if (Date.now() - parsed.at > maxAge) return null;
    return { data: parsed.data, cachedAt: parsed.at };
  } catch {
    return null;
  }
}

/** Drop stale-cache entries (mutation invalidation). */
export function invalidateStaleCache(keys: string[]) {
  for (const key of keys) {
    try {
      staleStore("local")?.removeItem(STALE_PREFIX + key);
      staleStore("session")?.removeItem(STALE_PREFIX + key);
    } catch {
      /* cache is a nicety */
    }
  }
}

/**
 * Patch a stale-cache payload in place (e.g. a post's counts after
 * a like in Reels, so the feed's first paint from cache can never
 * resurrect the old zero). No-op when nothing is cached.
 */
export function updateStaleCache<T>(
  key: string,
  updater: (data: T) => T,
) {
  const cached = peekStaleCache<T>(key);
  if (!cached) return;
  try {
    staleStore("local")?.setItem(
      STALE_PREFIX + key,
      JSON.stringify({ at: cached.cachedAt, data: updater(cached.data) }),
    );
  } catch {
    /* cache is a nicety */
  }
}

function writeStaleCache(
  key: string,
  data: unknown,
  storage: "local" | "session",
) {
  try {
    staleStore(storage)?.setItem(
      STALE_PREFIX + key,
      JSON.stringify({ at: Date.now(), data }),
    );
  } catch {
    /* quota/private mode: cache is a nicety, never a blocker */
  }
}

/**
 * Network, timeout and 5xx are worth a bounded retry; 4xx are not.
 * 429 is deliberately NOT transient here: the server just said
 * "slow down" (rate limit / quota), and retrying it amplifies the
 * exact pressure that produced it. Callers surface it / serve stale.
 */
export function isTransientError(err: unknown): boolean {
  const status = (err as { status?: unknown } | null)?.status;
  if (typeof status === "number") {
    return status === 0 || status >= 500;
  }
  return err instanceof TypeError;
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => window.setTimeout(resolve, ms));

/**
 * Fetch with retry + stale fallback. At most 3 attempts total
 * (1s, 2s backoff plus jitter); a server Retry-After on a retryable
 * 5xx is honoured as the minimum wait, capped at 30s. 429 is never
 * retried (see isTransientError) -- stale cache or the error wins.
 * `onRetry(attempt)` fires before each retry wait so the surface
 * can show its retrying banner; the caller keeps whatever it is
 * already showing until this resolves.
 */
export async function resilientLoad<T>(
  cacheKey: string,
  fetcher: () => Promise<T>,
  options: {
    storage?: "local" | "session";
    maxAgeMs?: number;
    /** Total attempts including the first. Default 3, hard max 3. */
    attempts?: number;
    onRetry?: (attempt: number) => void;
  } = {},
): Promise<ResilientResult<T>> {
  const storage = options.storage ?? "local";
  const attempts = Math.min(3, Math.max(1, options.attempts ?? 3));
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const data = await fetcher();
      writeStaleCache(cacheKey, data, storage);
      return { data, stale: false, cachedAt: null };
    } catch (err) {
      lastError = err;
      if (!isTransientError(err)) throw err;
      if (attempt === attempts) break;
      options.onRetry?.(attempt);
      const backoff = Math.min(1000 * 2 ** (attempt - 1), 16000);
      const retryAfter = (err as { retryAfterMs?: unknown } | null)?.retryAfterMs;
      const delay = typeof retryAfter === "number" && retryAfter > 0
        ? Math.min(Math.max(backoff, retryAfter), 30_000)
        : backoff;
      await sleep(delay + Math.random() * 250);
    }
  }
  const cached = peekStaleCache<T>(cacheKey, {
    storage,
    maxAgeMs: options.maxAgeMs,
  });
  if (cached) return { data: cached.data, stale: true, cachedAt: cached.cachedAt };
  throw lastError;
}

// --- REST -------------------------------------------------------------

// Single-flight refresh: concurrent 401s share one
// POST /auth/refresh, and the newest pair wins. If another tab
// rotated the refresh token while this refresh was in flight, the
// stored (newer) pair is kept and this response is discarded.
let refreshInFlight: Promise<string | null> | null = null;

export function refreshRealSession(): Promise<string | null> {
  if (refreshInFlight) return refreshInFlight;
  const usedRefreshToken = getRealRefreshToken();
  if (!usedRefreshToken) return Promise.resolve(null);
  refreshInFlight = (async (): Promise<string | null> => {
    try {
      const res = await fetch(`${REAL_API_URL}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: usedRefreshToken }),
      });
      if (!res.ok) {
        // Refresh token rejected: it is dead. Clear it only if it
        // is still the stored one (a newer tab may have replaced it).
        if (getRealRefreshToken() === usedRefreshToken) {
          try {
            localStorage.removeItem(REAL_REFRESH_TOKEN_KEY);
            localStorage.removeItem(REAL_TOKEN_EXPIRES_KEY);
          } catch {
            /* nothing to clear */
          }
        }
        return null;
      }
      const data = (await res.json().catch(() => ({}))) as Partial<SessionPair> & {
        user?: RealUser;
      };
      if (!data.token) return null;
      const storedRefresh = getRealRefreshToken();
      if (
        storedRefresh &&
        storedRefresh !== usedRefreshToken &&
        storedRefresh !== data.refresh_token
      ) {
        // Another tab already rotated to a newer pair; keep it.
        return getRealToken();
      }
      const user = data.user ?? getStoredRealUser();
      if (user) {
        storeRealSession(data.token, user, {
          refresh_token: data.refresh_token ?? usedRefreshToken,
          expires_in: data.expires_in,
        });
      } else {
        try {
          localStorage.setItem(REAL_TOKEN_KEY, data.token);
          if (data.refresh_token)
            localStorage.setItem(REAL_REFRESH_TOKEN_KEY, data.refresh_token);
        } catch {
          /* session lasts for this page only */
        }
      }
      return data.token;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

/**
 * fetch with the real session: attaches the access token, and on
 * 401 refreshes once (single-flight) and retries the same request
 * with the newest token. Every sibling API client routes through
 * here so the 15-minute access token never surfaces as a logout.
 */
export async function fetchWithRealAuth(
  input: string,
  init: RequestInit = {},
): Promise<Response> {
  const withToken = (token: string | null): RequestInit => {
    const headers = new Headers(init.headers);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    else headers.delete("Authorization");
    return { ...init, headers };
  };
  const firstToken = getRealToken();
  const res = await fetch(input, withToken(firstToken));
  if (res.status !== 401 || !getRealRefreshToken()) return res;
  // If the token already changed since this request started, a
  // refresh already happened; just retry with the newest token.
  const currentToken = getRealToken();
  const nextToken =
    currentToken && currentToken !== firstToken
      ? currentToken
      : await refreshRealSession();
  if (!nextToken || nextToken === firstToken) return res;
  return fetch(input, withToken(nextToken));
}

/** POST /auth/logout {refresh_token}: revoke this session server-side. */
export async function realLogout(): Promise<void> {
  const refreshToken = getRealRefreshToken();
  try {
    await fetch(`${REAL_API_URL}/auth/logout`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(getRealToken()
          ? { Authorization: `Bearer ${getRealToken()}` }
          : {}),
      },
      body: JSON.stringify(
        refreshToken ? { refresh_token: refreshToken } : {},
      ),
    });
  } catch {
    /* local sign-out still proceeds */
  }
}

export async function realApi<T>(path:string,options:{method?:string;body?:unknown;auth?:boolean}={}):Promise<T>{return request<T>(path,options);}
async function request<T>(
  path: string,
  options: { method?: string; body?: unknown; auth?: boolean } = {},
): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  // A stalled workers.dev route must fail (and become retryable)
  // instead of hanging the surface forever: this client previously
  // had no timeout at all, unlike social/notifications clients.
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 15_000);
  let res: Response;
  try {
    res =
      options.auth === false
        ? await fetch(`${REAL_API_URL}${path}`, {
            method: options.method ?? "GET",
            headers,
            body:
              options.body !== undefined
                ? JSON.stringify(options.body)
                : undefined,
            signal: controller.signal,
          })
        : await fetchWithRealAuth(`${REAL_API_URL}${path}`, {
            method: options.method ?? "GET",
            headers,
            body:
              options.body !== undefined
                ? JSON.stringify(options.body)
                : undefined,
            signal: controller.signal,
          });
  } catch (err) {
    const timedOut = err instanceof DOMException && err.name === "AbortError";
    throw new RealApiError(
      timedOut
        ? "The Dixlen server took too long to answer. Try again."
        : "Could not reach the Dixlen server. Check your connection and try again.",
      0,
      timedOut ? "timeout" : "network",
    );
  } finally {
    window.clearTimeout(timer);
  }
  const text = await res.text().catch(() => "");
  let data = {} as {
    error?: { code?: string; message?: string } | string;
    message?: string;
    retry_after?: unknown;
  } & T;
  try {
    data = JSON.parse(text) as typeof data;
  } catch {
    /* plain-text body: handled below */
  }
  if (!res.ok) {
    const serverMessage =
      typeof data.error === "string"
        ? data.error
        : (data.error?.message ?? data.message ?? text.trim().slice(0, 300));
    const bodyRetry = typeof data.retry_after === "number" && data.retry_after > 0
      ? Math.min(data.retry_after * 1000, 5 * 60_000)
      : null;
    throw new RealApiError(
      serverMessage || `Request failed (${res.status})`,
      res.status,
      typeof data.error === "object" ? (data.error?.code ?? "") : "",
      parseRetryAfterMs(res.headers.get("Retry-After")) ?? bodyRetry,
    );
  }
  return data;
}

export interface RealRegisterResult extends SessionPair {
  user: RealUser;
  /** Shown once at signup; the only way back in (no email reset). */
  recovery_code?: string;
}

export async function realRegister(
  username: string,
  password: string,
  ageConfirmed: boolean,
  displayName?: string,
  invitedBy?: string,
): Promise<RealRegisterResult> {
  // Invite link: /register/?ref=<username>. Read it here so every
  // register entry point passes it without page changes; an
  // explicit argument wins. The server stores it as invited_by
  // (attribution only) and ignores unknown refs.
  let ref = invitedBy?.trim().toLowerCase().replace(/^@/, "") ?? "";
  if (!ref && typeof window !== "undefined") {
    ref = (new URLSearchParams(window.location.search).get("ref") ?? "")
      .trim()
      .toLowerCase()
      .replace(/^@/, "");
  }
  const res = await request<RealRegisterResult>("/auth/register", {
    method: "POST",
    auth: false,
    body: {
      username: username.trim().toLowerCase(),
      password,
      // Explicit 13+ / Terms / Privacy consent from the signup
      // checkbox; the backend 400s (consent_required) without it.
      age_confirmed: ageConfirmed,
      ...(displayName?.trim() ? { display_name: displayName.trim() } : {}),
      ...(ref ? { ref } : {}),
    },
  });
  storeRealSession(res.token, res.user, res);
  return res;
}

/** Login needs a TOTP code: answer with realLoginTotp(). */
export class TotpChallengeError extends RealApiError {
  challengeToken: string;
  constructor(challengeToken: string) {
    super(
      "This account uses two-factor authentication. Enter the 6-digit code from your authenticator app.",
      401,
      "requires_totp",
    );
    this.challengeToken = challengeToken;
  }
}

export async function realLogin(
  username: string,
  password: string,
  totpCode?: string,
): Promise<{ token: string; user: RealUser }> {
  const code = totpCode?.replace(/\s+/g, "");
  const res = await request<
    Partial<SessionPair> & {
      user?: RealUser;
      requires_totp?: boolean;
      challenge_token?: string;
    }
  >("/auth/login", {
    method: "POST",
    auth: false,
    body: {
      username: username.trim().toLowerCase(),
      password,
      // Legacy inline answer, only when the user entered one
      // before the challenge; the challenge flow below is primary.
      ...(code ? { totp_code: code } : {}),
    },
  });
  if (res.requires_totp && res.challenge_token) {
    throw new TotpChallengeError(res.challenge_token);
  }
  if (!res.token || !res.user) {
    throw new RealApiError(
      "Sign-in did not complete. Try again.",
      200,
      "bad_response",
    );
  }
  storeRealSession(res.token, res.user, res);
  return { token: res.token, user: res.user };
}

/** Guest entry: POST /auth/guest -> session pair for a real,
 *  limited guest account (reviewers/AI can see the whole site). */
export async function realGuestLogin(): Promise<{ token: string; user: RealUser }> {
  const res = await request<SessionPair & { user: RealUser }>("/auth/guest", {
    method: "POST",
    auth: false,
    body: {},
  });
  storeRealSession(res.token, res.user, res);
  return { token: res.token, user: res.user };
}

/** POST /auth/login/totp {challenge_token, code} -> session pair. */
export async function realLoginTotp(
  challengeToken: string,
  code: string,
): Promise<{ token: string; user: RealUser }> {
  const res = await request<SessionPair & { user: RealUser }>(
    "/auth/login/totp",
    {
      method: "POST",
      auth: false,
      body: {
        challenge_token: challengeToken,
        code: code.replace(/\s+/g, ""),
      },
    },
  );
  storeRealSession(res.token, res.user, res);
  return { token: res.token, user: res.user };
}

/** Forgot password: username + recovery code -> new password.
 *  Returns a NEW recovery code (the old one stops working). */
export async function realResetPassword(
  username: string,
  recoveryCode: string,
  newPassword: string,
): Promise<{ recovery_code: string }> {
  const res = await request<{ recovery_code?: string }>("/auth/reset-password", {
    method: "POST",
    auth: false,
    body: {
      username: username.trim().toLowerCase().replace(/^@/, ""),
      recovery_code: recoveryCode.trim(),
      new_password: newPassword,
    },
  });
  if (!res.recovery_code) {
    throw new RealApiError(
      "Your password was reset, but the server did not return a new recovery code. Log in and generate one in Settings.",
      200,
      "bad_response",
    );
  }
  return { recovery_code: res.recovery_code };
}

/** Settings: mint a fresh recovery code (invalidates the old one). */
export async function realNewRecoveryCode(): Promise<{ recovery_code: string }> {
  const res = await request<{ recovery_code?: string }>("/auth/recovery-code", {
    method: "POST",
    body: {},
  });
  if (!res.recovery_code) {
    throw new RealApiError(
      "The server did not return a recovery code. Try again.",
      200,
      "bad_response",
    );
  }
  return { recovery_code: res.recovery_code };
}

export async function realMe(): Promise<RealUser> {
  const res = await request<{ user: RealUser }>("/me");
  return withAvatar(res.user);
}

export interface UnreadCounts { messages: number; notifications: number; }

/**
 * GET /me/unread-counts: both badge totals in one cheap request,
 * instead of polling the full conversation list + a second count.
 * Field spellings are read defensively; a missing field is null
 * (unknown), never an invented zero.
 */
export async function realUnreadCounts(): Promise<{ messages: number | null; notifications: number | null }> {
  const res = await request<Record<string, unknown>>("/me/unread-counts");
  const pick = (...keys: string[]): number | null => {
    for (const k of keys) {
      const v = res[k];
      if (typeof v === "number" && Number.isFinite(v)) return Math.max(0, v);
    }
    return null;
  };
  return {
    messages: pick("messages", "message_unread", "unread_messages", "messages_unread", "conversation_unread", "unread_conversations"),
    notifications: pick("notifications", "notification_unread", "unread_notifications", "notifications_unread", "unread_count"),
  };
}

/**
 * GET /users/:username/follow-state: just { is_following }, instead
 * of a whole profile bundle per suggested/reel author. Returns
 * null when the server does not say (unknown, never guessed).
 */
export async function getFollowState(username: string): Promise<boolean | null> {
  const res = await request<Record<string, unknown>>(
    `/users/${encodeURIComponent(username.trim().toLowerCase().replace(/^@/, ""))}/follow-state`,
  );
  for (const k of ["is_following", "following", "followed_by_me", "i_follow"]) {
    if (typeof res[k] === "boolean") return res[k] as boolean;
  }
  return null;
}

export async function realSearchUsers(query: string): Promise<RealUser[]> {
  const res = await request<{ users: RealUser[] }>(
    `/users/search?q=${encodeURIComponent(query.trim().toLowerCase())}`,
  );
  return res.users.map(withAvatar);
}

export async function realCreateDm(
  username: string,
): Promise<{ conversation_id: string; user: RealUser }> {
  const res = await request<{ conversation_id: string; user: RealUser }>(
    "/conversations/dm",
    {
      method: "POST",
      body: { username: username.trim().toLowerCase() },
    },
  );
  return { ...res, user: withAvatar(res.user) };
}

export async function realListConversations(): Promise<RealConversation[]> {
  // Retry + session stale cache: a brief outage keeps the inbox
  // list (with previews) on screen instead of blanking it. Session
  // storage only — message previews do not persist across tabs.
  const { data, stale } = await resilientLoad(
    "conversations",
    async () => {
      const res = await request<{ conversations: RealConversation[] }>(
        "/conversations",
      );
      return res.conversations.map((c) => ({
        ...c,
        avatar_url: realAvatarUrl(c.avatar_url),
        other_avatar_url: realAvatarUrl(c.other_avatar_url),
      }));
    },
    { storage: "session" },
  );
  if (stale) announceStale("conversations");
  return data;
}

/** Let list surfaces show a subtle offline/retrying banner. */
function announceStale(key: string) {
  try {
    window.dispatchEvent(
      new CustomEvent("dixlen:api-stale", { detail: { key } }),
    );
  } catch {
    /* non-browser context */
  }
}

export interface RealHistoryPage {
  messages: RealMessage[];
  pinned_message: RealMessage | null;
  conversation: RealConversationInfo | null;
}

export async function realHistoryPage(
  conversationId: string,
  options: { before?: number; limit?: number } = {},
): Promise<RealHistoryPage> {
  const params = new URLSearchParams();
  if (options.before) params.set("before", String(options.before));
  params.set("limit", String(options.limit ?? 50));
  const fetchPage = async (): Promise<RealHistoryPage> => {
    const res = await request<Partial<RealHistoryPage>>(
      `/conversations/${encodeURIComponent(conversationId)}/messages?${params}`,
    );
    return {
      messages: (res.messages ?? []).map((m) =>
        m.sender
          ? { ...m, sender: { ...m.sender, avatar_url: realAvatarUrl(m.sender.avatar_url) } }
          : m,
      ),
      pinned_message: res.pinned_message ?? null,
      conversation: res.conversation
        ? {
            ...res.conversation,
            avatar_url: realAvatarUrl(res.conversation.avatar_url),
            wallpaper_url: realAvatarUrl(res.conversation.wallpaper_url),
            other_avatar_url: realAvatarUrl(res.conversation.other_avatar_url),
          }
        : null,
    };
  };
  // Only the first page gets the stale treatment (older pages are
  // an explicit scroll action); session storage only, as above.
  if (options.before) return fetchPage();
  const { data, stale } = await resilientLoad(
    `history:${conversationId}`,
    fetchPage,
    { storage: "session" },
  );
  if (stale) announceStale(`history:${conversationId}`);
  return data;
}

export async function realHistory(
  conversationId: string,
  options: { before?: number; limit?: number } = {},
): Promise<RealMessage[]> {
  return (await realHistoryPage(conversationId, options)).messages;
}

export interface RealSendPayload {
  body?: string;
  kind?: RealMessageKind;
  client_id?: string;
  reply_to_id?: string;
  sticker_id?: string;
  media_key?: string;
  media_name?: string;
  media_mime?: string;
  media_size?: number;
  /** E2E: body is base64 ciphertext, iv base64 (lib/chat-crypto). */
  enc?: 1;
  iv?: string;
  /** kind:"post_share" target post. */
  post_id?: string;
  /** kind:"gif" source url (or dixlen-gif:<id> for built-ins). */
  media_url?: string;
  /** kind:"voice" length in seconds. */
  duration?: number;
}

export interface RealSendResult {
  message: RealMessage;
  duplicate?: boolean;
  /** Bot DMs: honest note from the backend when no AI is connected. */
  system_note?: string;
  bot_offline?: boolean;
}

export async function realSend(
  conversationId: string,
  payload: RealSendPayload,
): Promise<RealSendResult> {
  return request(`/conversations/${encodeURIComponent(conversationId)}/messages`, {
    method: "POST",
    body: payload,
  });
}

export async function realSendMessage(
  conversationId: string,
  body: string,
  clientId: string,
): Promise<RealSendResult> {
  return realSend(conversationId, { body, client_id: clientId });
}

const convPath = (id: string) => `/conversations/${encodeURIComponent(id)}`;
const msgPath = (id: string, mid: string) =>
  `${convPath(id)}/messages/${encodeURIComponent(mid)}`;

export async function realEditMessage(
  conversationId: string,
  messageId: string,
  fields: { body: string; enc?: 1; iv?: string },
): Promise<RealMessage> {
  const res = await request<{ message: RealMessage }>(msgPath(conversationId, messageId), {
    method: "PATCH",
    body: fields,
  });
  return res.message;
}

export async function realDeleteMessage(
  conversationId: string,
  messageId: string,
): Promise<void> {
  await request(msgPath(conversationId, messageId), { method: "DELETE" });
}

export async function realToggleReaction(
  conversationId: string,
  messageId: string,
  emoji: string,
): Promise<RealReaction[]> {
  const res = await request<{ reactions?: RealReaction[]; message?: RealMessage }>(
    `${msgPath(conversationId, messageId)}/reactions`,
    { method: "POST", body: { emoji } },
  );
  return res.reactions ?? res.message?.reactions ?? [];
}

export async function realForwardMessage(
  conversationId: string,
  messageId: string,
  toConversationId: string,
): Promise<RealMessage> {
  const res = await request<{ message: RealMessage }>(
    `${msgPath(conversationId, messageId)}/forward`,
    { method: "POST", body: { to_conversation_id: toConversationId } },
  );
  return res.message;
}

export async function realPinMessage(
  conversationId: string,
  messageId: string | null,
): Promise<RealMessage | null> {
  const res = await request<{ pinned_message?: RealMessage | null }>(
    `${convPath(conversationId)}/pin`,
    { method: "POST", body: { message_id: messageId } },
  );
  return res.pinned_message ?? null;
}

export async function realSetConversationTheme(conversationId: string, themeIndex: number | null, wallpaperKey: string | null) {
  const res = await request<{ theme_index: number | null; wallpaper_key: string | null; wallpaper_url: string | null }>(`/conversations/${encodeURIComponent(conversationId)}/theme`, { method: "PUT", body: { theme_index: themeIndex, wallpaper_key: wallpaperKey } });
  return { ...res, wallpaper_url: realAvatarUrl(res.wallpaper_url) };
}

export async function realMuteConversation(
  conversationId: string,
  muted: boolean,
): Promise<void> {
  await request(`${convPath(conversationId)}/mute`, {
    method: "POST",
    body: { muted },
  });
}

export async function realClearHistory(conversationId: string): Promise<void> {
  await request(`${convPath(conversationId)}/clear`, { method: "POST", body: {} });
  // Drop the stale caches that would resurrect the cleared preview,
  // and tell list surfaces (Contacts/inbox) to refetch now instead
  // of showing the pre-clear last message until next mount.
  try {
    sessionStorage.removeItem(`${STALE_PREFIX}conversations`);
    sessionStorage.removeItem(`${STALE_PREFIX}history:${conversationId}`);
    window.dispatchEvent(
      new CustomEvent("dixlen:history-cleared", {
        detail: { conversation_id: conversationId },
      }),
    );
  } catch {
    /* non-browser context */
  }
}

export async function realDeleteChat(conversationId: string): Promise<void> {
  await request(`${convPath(conversationId)}/delete-chat`, {
    method: "POST",
    body: {},
  });
  try {
    sessionStorage.removeItem(`${STALE_PREFIX}conversations`);
    sessionStorage.removeItem(`${STALE_PREFIX}history:${conversationId}`);
    window.dispatchEvent(
      new CustomEvent("dixlen:history-cleared", {
        detail: { conversation_id: conversationId },
      }),
    );
  } catch {
    /* non-browser context */
  }
}

/**
 * Set a group/channel photo: PATCH /conversations/:id/avatar,
 * multipart field "file" (owner/admin only server-side). XHR for
 * upload progress; the image is downscaled first like every other
 * upload. Returns the absolute avatar_url and broadcasts
 * dixlen:conversation-avatar so list/header surfaces can refresh.
 */
export async function uploadConversationAvatar(
  conversationId: string,
  file: File,
  onProgress?: (fraction: number) => void,
): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new RealApiError("Choose an image file for the photo.", 400, "bad_file");
  }
  const prepared = await prepareUploadFile(file, { maxDimension: 512, squareCrop: true });
  const MAX_BYTES = 5 * 1024 * 1024;
  if (prepared.size > MAX_BYTES) {
    throw new RealApiError(
      `That photo is ${formatBytes(prepared.size)} even after compression. The limit is ${formatBytes(MAX_BYTES)}.`,
      413,
      "file_too_large",
    );
  }
  const attempt = () =>
    new Promise<string>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PATCH", `${REAL_API_URL}${convPath(conversationId)}/avatar`);
      const token = getRealToken();
      if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && onProgress) {
          onProgress(event.loaded / event.total);
        }
      };
      xhr.onload = () => {
        let data: {
          error?: { code?: string; message?: string } | string;
          message?: string;
          avatar_url?: string | null;
          conversation?: { avatar_url?: string | null } | null;
        } = {};
        try {
          data = JSON.parse(xhr.responseText) as typeof data;
        } catch {
          /* plain-text body */
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          const url = realAvatarUrl(
            data.avatar_url ?? data.conversation?.avatar_url,
          );
          if (url) resolve(url);
          else
            reject(
              new RealApiError(
                "The photo uploaded but the server did not return its URL. Reopen the chat to check.",
                xhr.status,
                "bad_response",
              ),
            );
        } else {
          const serverMessage =
            typeof data.error === "string"
              ? data.error
              : (data.error?.message ??
                data.message ??
                xhr.responseText.trim().slice(0, 300));
          reject(
            new RealApiError(
              serverMessage || `Upload failed (${xhr.status})`,
              xhr.status,
              typeof data.error === "object" ? (data.error?.code ?? "") : "",
            ),
          );
        }
      };
      xhr.onerror = () =>
        reject(
          new RealApiError(
            "Could not reach the Dixlen server. Check your connection and try again.",
            0,
            "network",
          ),
        );
      const form = new FormData();
      form.append("file", prepared, prepared.name || "avatar.jpg");
      xhr.send(form);
    });
  let avatarUrl: string;
  try {
    avatarUrl = await attempt();
  } catch (err) {
    if (err instanceof RealApiError && err.code === "network") {
      onProgress?.(0);
      avatarUrl = await attempt();
    } else if (
      err instanceof RealApiError &&
      err.status === 401 &&
      (await refreshRealSession())
    ) {
      onProgress?.(0);
      avatarUrl = await attempt();
    } else {
      throw err;
    }
  }
  try {
    window.dispatchEvent(
      new CustomEvent("dixlen:conversation-avatar", {
        detail: { conversation_id: conversationId, avatar_url: avatarUrl },
      }),
    );
  } catch {
    /* non-browser context */
  }
  return avatarUrl;
}

// --- Media ------------------------------------------------------------
// POST /media takes the raw file bytes with its Content-Type and an
// X-Filename header; GET /media/<key> is public.

export interface RealMediaUpload {
  key: string;
  url: string;
  size: number;
  content_type: string;
  name: string;
}

export async function realUploadMedia(file: File): Promise<RealMediaUpload> {
  // Same reliability rules as the Create sheet (lib/posts-api.ts):
  // compress images first, refuse oversize video with a clear
  // message, retry once on a network failure, and surface the
  // server's real error message. Chat uploads benefit too.
  const prepared = await prepareUploadFile(file);
  const MAX_BYTES = 25 * 1024 * 1024;
  if (prepared.size > MAX_BYTES) {
    throw new RealApiError(
      prepared.type.startsWith("video/")
        ? `That video is ${formatBytes(prepared.size)}. The limit is ${formatBytes(MAX_BYTES)} — trim it or choose a shorter clip.`
        : `That file is ${formatBytes(prepared.size)}. The limit is ${formatBytes(MAX_BYTES)}.`,
      413,
      "file_too_large",
    );
  }
  const attempt = async (): Promise<RealMediaUpload> => {
    const token = getRealToken();
    let res: Response;
    try {
      res = await fetchWithRealAuth(`${REAL_API_URL}/media`, {
        method: "POST",
        headers: {
          "Content-Type": prepared.type || "application/octet-stream",
          "X-Filename": encodeURIComponent(prepared.name),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: prepared,
      });
    } catch {
      throw new RealApiError(
        "Could not reach the Dixlen server. Check your connection and try again.",
        0,
        "network",
      );
    }
    const text = await res.text().catch(() => "");
    let data = {} as {
      error?: { code?: string; message?: string } | string;
      message?: string;
    } & RealMediaUpload;
    try {
      data = JSON.parse(text) as typeof data;
    } catch {
      /* plain-text body */
    }
    if (!res.ok) {
      const serverMessage =
        typeof data.error === "string"
          ? data.error
          : (data.error?.message ?? data.message ?? text.trim().slice(0, 300));
      throw new RealApiError(
        serverMessage || `Upload failed (${res.status})`,
        res.status,
        typeof data.error === "object" ? (data.error?.code ?? "") : "",
      );
    }
    return data;
  };
  try {
    return await attempt();
  } catch (err) {
    if (err instanceof RealApiError && err.code === "network") return attempt();
    throw err;
  }
}

/** Absolute URL for a message's media (media_url may be relative). */
export function realMediaUrl(message: {
  media_url?: string | null;
  media_key?: string | null;
}): string | null {
  if (message.media_url) {
    return message.media_url.startsWith("http")
      ? message.media_url
      : `${REAL_API_URL}${message.media_url.startsWith("/") ? "" : "/"}${message.media_url}`;
  }
  if (message.media_key) return `${REAL_API_URL}/media/${message.media_key}`;
  return null;
}

export async function realMarkRead(conversationId: string): Promise<number> {
  const res = await request<{ read_at: number }>(
    `/conversations/${encodeURIComponent(conversationId)}/read`,
    { method: "POST", body: {} },
  );
  return res.read_at;
}

export function newClientId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `c-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  }
}

// --- E2E keys, saved GIFs, post shares -------------------------------

/**
 * Re-authentication fields for sensitive key changes. The backend
 * requires the account password (plus totp_code when 2FA is on)
 * for public-key and key-backup writes, answering 401
 * reauth_required without them; guests are exempt.
 */
export interface ReauthFields {
  password?: string;
  totp_code?: string;
}

export function isReauthRequired(err: unknown): boolean {
  const e = err as { status?: unknown; code?: unknown } | null;
  return e?.status === 401 && e?.code === "reauth_required";
}

/** Upload this device's ECDH public JWK (lib/chat-crypto.ts). */
export async function putPublicKey(
  publicKey: JsonWebKey,
  reauth: ReauthFields = {},
): Promise<void> {
  await request("/me/public-key", {
    method: "PUT",
    body: { public_key: publicKey, ...reauth },
  });
}

/** Peer's public JWK, or null when they have not uploaded one yet. */
export async function getPeerPublicKey(
  username: string,
): Promise<(JsonWebKey & { x: string; y: string }) | null> {
  const res = await request<{
    public_key: (JsonWebKey & { x: string; y: string }) | null;
  }>(`/users/${encodeURIComponent(username.trim().toLowerCase())}/public-key`);
  return res.public_key ?? null;
}

export interface SavedGif {
  url: string;
  created_at?: number;
}

export async function listSavedGifs(): Promise<SavedGif[]> {
  const res = await request<{ gifs?: Array<SavedGif | string> }>("/me/gifs");
  return (res.gifs ?? []).map((g) =>
    typeof g === "string" ? { url: g } : g,
  );
}

export async function saveGif(url: string): Promise<void> {
  await request("/me/gifs", { method: "POST", body: { url } });
}

export async function deleteSavedGif(url: string): Promise<void> {
  await request(`/me/gifs?url=${encodeURIComponent(url)}`, {
    method: "DELETE",
    body: { url },
  });
}

export interface PackSticker { media_key: string; emoji?: string | null; created_at?: number }
export interface StickerPack { id: string; owner_id: string; title: string; slug: string; mine?: boolean; stickers: PackSticker[] }
export async function listSavedStickers(): Promise<PackSticker[]> {
  const res = await request<{ stickers?: PackSticker[] }>("/me/stickers");
  return res.stickers ?? [];
}
export async function saveSticker(mediaKey: string): Promise<void> {
  await request("/me/stickers", { method: "POST", body: { media_key: mediaKey } });
}
export async function listStickerPacks(): Promise<StickerPack[]> {
  const res = await request<{ packs?: StickerPack[] }>("/me/sticker-packs");
  return res.packs ?? [];
}
export async function createStickerPack(title: string): Promise<StickerPack> {
  const res = await request<{ pack: StickerPack }>("/me/sticker-packs", { method: "POST", body: { title } });
  return res.pack;
}
export async function addStickerToPack(packId: string, mediaKey: string): Promise<StickerPack> {
  const res = await request<{ pack: StickerPack }>(`/me/sticker-packs/${encodeURIComponent(packId)}/stickers`, { method: "POST", body: { media_key: mediaKey } });
  return res.pack;
}
export async function getStickerPack(slug: string): Promise<StickerPack> {
  const res = await request<{ pack: StickerPack }>(`/sticker-packs/${encodeURIComponent(slug)}`);
  return res.pack;
}
export async function installStickerPack(slug: string): Promise<StickerPack> {
  const res = await request<{ pack: StickerPack }>(`/sticker-packs/${encodeURIComponent(slug)}/add`, { method: "POST", body: {} });
  return res.pack;
}

/**
 * Share a post into a conversation as a kind:"post_share" card
 * (rendered IG-style in the thread, tap opens /reels?id=<post_id>).
 * The reels/feed share sheets call this instead of sending a text
 * link. `enc` lets the chat layer pass an encrypted caption; the
 * post_id itself is server-visible so the backend can embed the
 * post summary.
 */
export async function sendPostShare(
  conversationId: string,
  postId: string,
  options: {
    caption?: string;
    enc?: { body: string; enc: 1; iv: string };
    replyToId?: string;
  } = {},
): Promise<RealSendResult> {
  return realSend(conversationId, {
    kind: "post_share",
    post_id: postId,
    client_id: newClientId(),
    ...(options.enc
      ? options.enc
      : options.caption
        ? { body: options.caption }
        : {}),
    ...(options.replyToId ? { reply_to_id: options.replyToId } : {}),
  });
}

// --- Notes + story/note replies --------------------------------------
// Notes: one <=60-char thought, 24h life, visible to followers and
// DM contacts. Replies land in the DM with the author as
// kind:"note_reply" / "story_reply" messages whose context snapshot
// the backend derives from the note/story row itself.

export const NOTE_MAX_CHARS = 60;

export interface RealNote {
  user_id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  is_bot?: boolean;
  is_guest?: boolean;
  body: string;
  created_at: number;
  expires_at: number;
  is_own: boolean;
}

function normalizeNote(raw: Partial<RealNote> & { text?: string; note?: string }): RealNote {
  return {
    user_id: raw.user_id ?? "",
    username: raw.username ?? "",
    display_name: raw.display_name ?? raw.username ?? "",
    avatar_url: realAvatarUrl(raw.avatar_url),
    is_bot: Boolean(raw.is_bot),
    body: raw.body ?? raw.text ?? raw.note ?? "",
    created_at: raw.created_at ?? 0,
    expires_at: raw.expires_at ?? 0,
    is_own: Boolean(raw.is_own),
  };
}

/** Inbox notes row: mine first, then following + DM contacts. */
export async function listNotes(): Promise<RealNote[]> {
  const res = await request<{ notes?: Array<Partial<RealNote>> }>("/notes");
  const now = Date.now();
  return (res.notes ?? [])
    .map(normalizeNote)
    .filter((n) => n.username && n.body && n.expires_at > now);
}

export async function setMyNote(text: string): Promise<RealNote> {
  const res = await request<{ note: Partial<RealNote> }>("/me/note", {
    method: "PUT",
    body: { body: text.trim() },
  });
  const note = normalizeNote({ ...res.note, is_own: true });
  try {
    window.dispatchEvent(new CustomEvent("dixlen:note-changed"));
  } catch { /* non-browser */ }
  return note;
}

export async function deleteMyNote(): Promise<void> {
  await request("/me/note", { method: "DELETE" });
  try {
    window.dispatchEvent(new CustomEvent("dixlen:note-changed"));
  } catch { /* non-browser */ }
}

async function encryptedReplyFields(
  peerUsername: string,
  conversationId: string,
  text: string,
): Promise<{ body: string; enc?: 1; iv?: string }> {
  try {
    const raw = window.localStorage.getItem(REAL_USER_KEY);
    const me = raw ? (JSON.parse(raw) as { username?: string }) : null;
    if (!me?.username) return { body: text };
    const { encryptedDmFields } = await import("./chat-crypto");
    return await encryptedDmFields(me.username, peerUsername, conversationId, text);
  } catch (err) {
    // Own-key mismatch must surface, not downgrade to plaintext.
    if (err instanceof Error && err.message.includes("registered encryption device")) throw err;
    return { body: text };
  }
}

/** Reply to someone's note: opens (or reuses) the DM and sends a
 *  kind:"note_reply" message carrying the note as context. */
export async function replyToNote(
  username: string,
  text: string,
): Promise<{ conversation_id: string; message: RealMessage }> {
  const dm = await realCreateDm(username);
  const fields = await encryptedReplyFields(username, dm.conversation_id, text.trim());
  const sent = await realSend(dm.conversation_id, {
    kind: "note_reply",
    ...fields,
    client_id: newClientId(),
  });
  return { conversation_id: dm.conversation_id, message: sent.message };
}

/** Reply to a story: opens (or reuses) the DM with its author and
 *  sends a kind:"story_reply" message with the story preview. */
export async function replyToStory(
  username: string,
  storyId: string,
  text: string,
): Promise<{ conversation_id: string; message: RealMessage }> {
  const dm = await realCreateDm(username);
  const fields = await encryptedReplyFields(username, dm.conversation_id, text.trim());
  const sent = await realSend(dm.conversation_id, {
    kind: "story_reply",
    post_id: storyId,
    ...fields,
    client_id: newClientId(),
  });
  return { conversation_id: dm.conversation_id, message: sent.message };
}

// --- WebSocket --------------------------------------------------------
// One socket per open conversation. Reconnects with exponential
// backoff capped at 60s, paused while the tab is hidden (a hidden
// tab minting tickets forever is pure quota burn); becoming visible
// or coming back online reconnects promptly. The caller decides
// whether a reconnect needs a history refetch (onOpen after the
// first, with how long the socket was down). A ping every 30s
// keeps the socket warm; the room answers pong.
//
// Socket liveness is also broadcast (dixlen:ws-status) so list
// surfaces can poll only while no socket is carrying updates.

export interface RealSocket {
  sendTyping: (typing: boolean) => void;
  close: () => void;
}

export function connectConversation(
  conversationId: string,
  handlers: {
    onEvent: (event: RealEvent) => void;
    /** reconnected + ms the socket was down (0 on first open). */
    onOpen?: (reconnected: boolean, downMs: number) => void;
    onStatus?: (online: boolean) => void;
  },
): RealSocket {
  let socket: WebSocket | null = null;
  let closed = false;
  let attempt = 0;
  let openedOnce = false;
  let reconnectTimer = 0;
  let pingTimer = 0;
  let downSince = 0;
  let connecting = false;

  const announce = (online: boolean) => {
    handlers.onStatus?.(online);
    try {
      window.dispatchEvent(new CustomEvent("dixlen:ws-status", { detail: { online } }));
    } catch { /* non-browser */ }
  };
  const scheduleReconnect = () => {
    if (closed) return;
    if (!downSince) downSince = Date.now();
    window.clearTimeout(reconnectTimer);
    // Hidden tab: do not reconnect (or mint tickets) at all; the
    // visibility listener below reconnects on return.
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    attempt += 1;
    const delay = Math.min(1000 * 2 ** attempt, 60_000) + Math.random() * 500;
    reconnectTimer = window.setTimeout(() => void connect(), delay);
  };
  const onVisibleOrOnline = () => {
    if (closed || connecting) return;
    if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) return;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    window.clearTimeout(reconnectTimer);
    attempt = 0;
    void connect();
  };

  const connect = async () => {
    if (closed || connecting) return;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      if (!downSince) downSince = Date.now();
      return;
    }
    connecting = true;
    try {
      await connectOnce();
    } finally {
      connecting = false;
    }
  };

  const connectOnce = async () => {
    if (closed) return;
    const token = getRealToken();
    if (!token) return;
    const wsBase = REAL_API_URL.replace(/^http/, "ws");
    // Short-lived single-use ticket only: the long-lived JWT must
    // never sit in a URL (logs/history). The legacy ?token=
    // fallback was removed server-side 2026-12-13; if ticket
    // minting fails, schedule a reconnect instead.
    let authQuery = "";
    try {
      const res = await request<{ ticket?: string }>(
        `/conversations/${encodeURIComponent(conversationId)}/ws-ticket`,
        { method: "POST" },
      );
      if (res.ticket) authQuery = `ticket=${encodeURIComponent(res.ticket)}`;
    } catch {
      /* retry below */
    }
    if (!authQuery) {
      // Ticket minting failed (offline / 429 / quota): same
      // exponential backoff as a dropped socket, never a 3s loop.
      scheduleReconnect();
      return;
    }
    if (closed) return;
    socket = new WebSocket(
      `${wsBase}/conversations/${encodeURIComponent(conversationId)}/ws?${authQuery}`,
    );
    socket.onopen = () => {
      attempt = 0;
      const downMs = downSince ? Date.now() - downSince : 0;
      downSince = 0;
      announce(true);
      handlers.onOpen?.(openedOnce, downMs);
      openedOnce = true;
      window.clearInterval(pingTimer);
      pingTimer = window.setInterval(() => {
        if (socket?.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: "ping" }));
        }
      }, 30000);
    };
    socket.onmessage = (ev) => {
      try {
        handlers.onEvent(JSON.parse(String(ev.data)) as RealEvent);
      } catch {
        /* ignore malformed frames */
      }
    };
    socket.onclose = () => {
      window.clearInterval(pingTimer);
      announce(false);
      if (closed) return;
      scheduleReconnect();
    };
    socket.onerror = () => {
      try {
        socket?.close();
      } catch {
        /* close handler reconnects */
      }
    };
  };

  document.addEventListener("visibilitychange", onVisibleOrOnline);
  window.addEventListener("online", onVisibleOrOnline);
  void connect();

  return {
    sendTyping: (typing: boolean) => {
      if (socket?.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: typing ? "typing:start" : "typing:stop" }));
      }
    },
    close: () => {
      closed = true;
      document.removeEventListener("visibilitychange", onVisibleOrOnline);
      window.removeEventListener("online", onVisibleOrOnline);
      window.clearTimeout(reconnectTimer);
      window.clearInterval(pingTimer);
      try {
        socket?.close();
      } catch {
        /* already closed */
      }
    },
  };
}
