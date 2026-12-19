// Real publishing + profile client for the Cloudflare test backend
// (posts, media upload, profile edit). Sibling of lib/real-api.ts,
// which owns auth + messages; this file only adds the publishing
// surface so the two can evolve without stepping on each other.
// Same Bearer-token session, same base URL.
//
// Media note: uploads currently land in the backend's D1 fallback
// store (R2 is not enabled on the account yet) behind the exact
// same API. Video seeking is limited until R2 is on; nothing in
// this client changes when it is.

import {
  REAL_API_URL,
  REAL_USER_KEY,
  RealApiError,
  getAuthMode,
  fetchWithRealAuth,
  refreshRealSession,
  getRealToken,
  getStoredRealUser,
  updateStaleCache,
  type RealNote,
  type RealUser,
} from "./real-api";
import { formatBytes, prepareUploadFile } from "./image-compress";
import type { Highlight } from "./highlights-api";

/** The backend user with the profile fields real-api's type predates. */
export interface RealProfile extends RealUser {
  bio: string;
  avatar_url: string | null;
  avatar_key?: string | null;
  is_bot?: boolean;
  posts_count?: number;
  reels_count?: number;
  reposts_count?: number;
  followers_count?: number;
  following_count?: number;
  likes_count?: number;
  // Raw backend (Cloudflare) spellings, normalized away below:
  // post_count is posts + reels, follower_count the follower total.
  post_count?: number;
  reel_count?: number;
  repost_count?: number;
  follower_count?: number;
  /** Private account (0016): content visible to owner + followers. */
  is_private?: boolean;
  can_view_content?: boolean;
  is_following?: boolean;
  blocked_by_me?: boolean;
  /** Active note, when visible to the viewer (null otherwise). */
  note?: RealNote | null;
}

/**
 * The backend sends post_count / follower_count (singular); the UI
 * reads posts_count / followers_count. Without this mapping the
 * header count silently fell back to the capped bundle arrays and
 * followers always showed 0.
 */
export function normalizeRealProfile(user: RealProfile): RealProfile {
  return {
    ...user,
    posts_count: user.posts_count ?? user.post_count,
    reels_count: user.reels_count ?? user.reel_count,
    reposts_count: user.reposts_count ?? user.repost_count,
    followers_count: user.followers_count ?? user.follower_count,
  };
}

export type RealPostKind = "post" | "reel" | "story";

export type ReactionKey = "like" | "love" | "haha" | "wow" | "sad" | "angry";

/** Reactions summary as the backend may spell it: a count map, or
 *  a list of {reaction, count} rows. Normalized by reactionCountsOf. */
export type ReactionsSummary =
  | Partial<Record<ReactionKey, number>>
  | { reaction: string; count: number }[];

export interface ReelAudio {
  id: string; title: string; owner_username: string;
  media_url: string | null; mode: "original" | "replace" | "mix";
  volume: number; use_count: number;
  // Enriched audio-page fields (0034); absent on post payloads.
  owner_id?: string;
  owner_display_name?: string;
  owner_avatar_url?: string | null;
  source_post_id?: string;
  source_poster_url?: string | null;
  poster_url?: string | null;
  duration_ms?: number | null;
  recent_use_count?: number;
  trending?: boolean;
  save_count?: number;
  saved_by_me?: boolean;
  saved?: boolean;
  created_at?: number;
}

/** One rung of a video post's adaptive ladder (0034), smallest
 *  first; the original's height is unknown server-side (null). */
export interface MediaVariant {
  label: "360p" | "720p" | "original" | string;
  height: number | null;
  url: string | null;
}
export interface RealPost {
  id: string;
  kind: RealPostKind;
  caption: string;
  media_key: string | null;
  media_url: string | null;
  media_type: string | null;
  /** Idempotency key the publishing client generated for this post. */
  client_id?: string | null;
  repost_count?: number;
  reposted_by_me?: boolean;
  like_count?: number;
  liked_by_me?: boolean;
  /** My reaction on this post (null = none), server truth on load. */
  my_reaction?: ReactionKey | string | null;
  reactions?: ReactionsSummary | null;
  reaction_counts?: Partial<Record<ReactionKey, number>> | null;
  comment_count?: number;
  comments_count?: number;
  view_count?: number;
  share_count?: number;
  /** Saved/bookmarked state (migration 0019), server truth. */
  save_count?: number;
  poster_key?: string | null;
  poster_url?: string | null;
  /** Adaptive variants (0034): client-transcoded 360p/720p copies. */
  media_360_key?: string | null;
  media_360_url?: string | null;
  media_720_key?: string | null;
  media_720_url?: string | null;
  media_duration_ms?: number | null;
  media_variants?: MediaVariant[];
  audio?: ReelAudio | null;
  saved_by_me?: boolean;
  publish_at?: number;
  scheduled?: boolean;
  created_at: number;
  author: {
    id: string;
    username: string;
    display_name: string;
    bio?: string;
    avatar_url: string | null;
    is_bot?: boolean;
  };
}

const REACTION_KEYS: ReactionKey[] = [
  "like",
  "love",
  "haha",
  "wow",
  "sad",
  "angry",
];

export function isReactionKey(value: unknown): value is ReactionKey {
  return (
    typeof value === "string" &&
    (REACTION_KEYS as string[]).includes(value)
  );
}

/**
 * One normalized reaction-count map from whatever the backend sent:
 * reactions (map or rows), reaction_counts, or the legacy
 * like_count alone. like_count, when present, is the authority for
 * the "like" entry so the heart count can never disagree with it.
 */
export function reactionCountsOf(
  post: Pick<RealPost, "reactions" | "reaction_counts" | "like_count">,
): Record<string, number> {
  const counts: Record<string, number> = {};
  const put = (key: unknown, value: unknown) => {
    if (isReactionKey(key) && typeof value === "number" && value > 0) {
      counts[key] = Math.floor(value);
    }
  };
  if (Array.isArray(post.reactions)) {
    for (const row of post.reactions) put(row?.reaction, row?.count);
  } else if (post.reactions && typeof post.reactions === "object") {
    for (const [key, value] of Object.entries(post.reactions)) {
      put(key, value);
    }
  }
  if (post.reaction_counts) {
    for (const [key, value] of Object.entries(post.reaction_counts)) {
      if (!(key in counts)) put(key, value);
    }
  }
  if (typeof post.like_count === "number") {
    if (post.like_count > 0) counts.like = Math.floor(post.like_count);
    else delete counts.like;
  }
  return counts;
}

/** My reaction from the server fields, legacy liked_by_me included. */
export function myReactionOf(
  post: Pick<RealPost, "my_reaction" | "liked_by_me">,
): ReactionKey | null {
  if (isReactionKey(post.my_reaction)) return post.my_reaction;
  return post.liked_by_me ? "like" : null;
}

export interface UploadedMedia {
  key: string;
  url: string;
  size: number;
  content_type: string;
  name: string | null;
}

export const STORY_TTL_MS = 24 * 60 * 60 * 1000;

// Deleted-post registry (audit-7): a post deleted on one surface
// must not resurrect as a repost/saved/grid orphan on another phone
// surface that was unmounted at delete time (profile Reposts tab,
// Saved, search) or that later repaints from a stale bundle/cache.
// Session-scoped: memory + sessionStorage, so it survives in-app
// navigation but never outlives the tab.
const DELETED_POSTS_KEY = "dixlen:deleted-posts";
const deletedPostIds = new Set<string>();
try {
  const raw = window.sessionStorage.getItem(DELETED_POSTS_KEY);
  const parsed: unknown = raw ? JSON.parse(raw) : [];
  if (Array.isArray(parsed))
    for (const id of parsed) if (typeof id === "string") deletedPostIds.add(id);
} catch {
  /* non-browser / storage unavailable: memory copy still applies */
}

export function isDeletedPostId(id: string): boolean {
  return deletedPostIds.has(id);
}

export function markPostDeleted(id: string): void {
  if (!id || deletedPostIds.has(id)) return;
  deletedPostIds.add(id);
  try {
    window.sessionStorage.setItem(
      DELETED_POSTS_KEY,
      JSON.stringify([...deletedPostIds].slice(-500)),
    );
  } catch {
    /* memory copy still applies */
  }
}

/** One copy of each post, first occurrence wins (feed/explore/search).
 *  Session-deleted posts never pass, whatever list they ride in on. */
export function dedupePosts(posts: RealPost[]): RealPost[] {
  const seen = new Set<string>();
  return posts.filter((post) => {
    if (!post?.id || seen.has(post.id) || deletedPostIds.has(post.id))
      return false;
    seen.add(post.id);
    return true;
  });
}

/**
 * Throwaway probe accounts (same patterns the backend filters in
 * visibleAuthorSql). Client-side belt: stale caches written before
 * the server filter existed must never paint a test author's post
 * for a frame and then vanish when the fresh list lands.
 */
export function isTestUsername(username: string): boolean {
  const u = username.toLowerCase();
  return (
    u.startsWith("wsd_") ||
    u.startsWith("t_") ||
    u.startsWith("wire_") ||
    u.startsWith("lk2_") ||
    u.includes("test")
  );
}

/** Posts that may surface in feed/explore/reels/story row. Bots and
 *  your own posts always stay; other test-pattern authors never do. */
export function visiblePosts(
  posts: RealPost[],
  meUsername?: string | null,
): RealPost[] {
  const me = meUsername?.toLowerCase();
  return dedupePosts(posts).filter(
    (post) =>
      post.author.is_bot ||
      post.author.username.toLowerCase() === me ||
      !isTestUsername(post.author.username),
  );
}

const POST_CACHE_KEYS = ["feed-posts", "explore-posts", "stories"];

// While a multi-step reaction move runs (clear old store, then set
// the new one), the intermediate step must not broadcast its
// half-moved counts: cards listening would paint 1 -> 2 -> 1.
// Caches still patch; only the event waits for the final state.
let engagementEventDepth = 0;

/** Keep cached post lists' counts in step with a mutation, so a
 *  cache-first paint never shows pre-like zeroes. */
function patchPostCaches(
  postId: string,
  patch: Partial<RealPost> | null,
) {
  for (const key of POST_CACHE_KEYS) {
    updateStaleCache<RealPost[]>(key, (data) =>
      Array.isArray(data)
        ? patch === null
          ? data.filter((post) => post.id !== postId)
          : data.map((post) =>
              post.id === postId ? { ...post, ...patch } : post,
            )
        : data,
    );
  }
  // The paged feed cache ({posts, next_before}) gets the same patch
  // so a cache-first paint never resurrects pre-toggle save/like
  // state; the cursor is untouched.
  // One cache per feed sort (newest/top); patch both.
  for (const key of ["feed-posts-page-v1:newest", "feed-posts-page-v1:top"]) {
    updateStaleCache<RealPostsPage>(key, (data) =>
      data && Array.isArray(data.posts)
        ? {
            ...data,
            posts:
              patch === null
                ? data.posts.filter((post) => post.id !== postId)
                : data.posts.map((post) =>
                    post.id === postId ? { ...post, ...patch } : post,
                  ),
          }
        : data,
    );
  }
  // Shared in-memory reconcile: every mounted list (feed tabs,
  // profile grids, search, saved) merges the server-confirmed patch
  // into its own copy, so repost/like/comment state can never go
  // stale when switching tabs or surfaces. patch === null = deleted.
  if (patch === null) markPostDeleted(postId);
  if (engagementEventDepth > 0) return;
  try {
    window.dispatchEvent(
      new CustomEvent("dixlen:post-engagement", {
        detail: { id: postId, patch },
      }),
    );
  } catch {
    /* non-browser context */
  }
}

export interface PostEngagementDetail {
  id: string;
  patch: Partial<RealPost> | null;
}

/** Merge one engagement event into a post list (delete purges). */
export function applyEngagementToList(
  posts: RealPost[],
  detail: PostEngagementDetail,
): RealPost[] {
  if (detail.patch === null)
    return posts.filter((post) => post.id !== detail.id);
  let changed = false;
  const next = posts.map((post) => {
    if (post.id !== detail.id) return post;
    changed = true;
    return { ...post, ...detail.patch };
  });
  return changed ? next : posts;
}

/** Plain-language delete failure; raw server codes never surface. */
export function humanDeleteError(err: unknown, noun = "post"): string {
  if (err instanceof RealApiError) {
    if (err.status === 404)
      return `That ${noun} is already gone. Refresh to see the latest.`;
    if (err.status === 401 || err.status === 403)
      return `You cannot delete that ${noun}. It may not be yours, or your session expired. Log in again and retry.`;
    if (err.status === 0 || err.code === "network")
      return `Could not delete that ${noun}: no connection. Check your internet and try again.`;
    const msg = err.message.trim();
    // Only pass through sentences a person wrote; codes like
    // "not_found" or "Request failed (500)" become plain copy.
    if (/^[A-Z][^_]*[.!]$/.test(msg) && !/request failed/i.test(msg))
      return msg;
  }
  return `Could not delete that ${noun}. Try again in a moment.`;
}

/** Stories live only in the story row/viewer, never in grids or feeds. */
export function nonStoryPosts(posts: RealPost[]): RealPost[] {
  return dedupePosts(posts).filter((post) => post.kind !== "story");
}

export function isActiveStory(post: RealPost, now = Date.now()): boolean {
  return post.kind === "story" && post.created_at >= now - STORY_TTL_MS;
}

/**
 * The one deterministic post order (Martin, 2026-12-12 audit2):
 * effective publish time desc, id desc as tiebreak. Every feed /
 * explore / profile grid sorts with this, so equal timestamps can
 * never shuffle between loads depending on API return order.
 */
export function comparePostsNewest(a: RealPost, b: RealPost): number {
  const ta = a.publish_at ?? a.created_at;
  const tb = b.publish_at ?? b.created_at;
  return tb - ta || b.id.localeCompare(a.id);
}

export function sortPostsNewest(posts: RealPost[]): RealPost[] {
  return [...posts].sort(comparePostsNewest);
}

/** Active (<24h) stories only, deduped, newest first. */
export function activeStories(posts: RealPost[], now = Date.now()): RealPost[] {
  return sortPostsNewest(
    dedupePosts(posts).filter((post) => isActiveStory(post, now)),
  );
}

export const MAX_MEDIA_BYTES = 25 * 1024 * 1024;
export const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
export const MAX_CAPTION_CHARS = 2200;
export const MAX_BIO_CHARS = 280;

/** True when a real session is stored AND real mode is active. */
export function hasActiveRealSession(): boolean {
  return Boolean(getRealToken()) && getAuthMode() !== "demo";
}

/** Stored real user merged with any profile fields saved alongside it. */
export function getStoredRealProfile(): RealProfile | null {
  const base = getStoredRealUser();
  if (!base) return null;
  const extra = base as Partial<RealProfile>;
  return {
    ...base,
    bio: typeof extra.bio === "string" ? extra.bio : "",
    avatar_url:
      typeof extra.avatar_url === "string" ? extra.avatar_url : null,
  };
}

/**
 * Merge profile fields into the stored real user so a reload keeps
 * the new name/bio/avatar, and notify listeners in this tab.
 */
export function updateStoredRealUser(patch: Partial<RealProfile>): void {
  try {
    const raw = localStorage.getItem(REAL_USER_KEY);
    if (!raw) return;
    const current = JSON.parse(raw) as Record<string, unknown>;
    localStorage.setItem(REAL_USER_KEY, JSON.stringify({ ...current, ...patch }));
    window.dispatchEvent(new CustomEvent("dixlen:real-user", { detail: patch }));
    if ("avatar_url" in patch) {
      window.dispatchEvent(
        new CustomEvent("dixlen:avatar-changed", {
          detail: { avatar_url: patch.avatar_url ?? null },
        }),
      );
    }
  } catch {
    /* storage unavailable; the server copy is still saved */
  }
}

function authHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const token = getRealToken();
  return {
    ...extra,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function parseError(res: Response): Promise<RealApiError> {
  const text = await res.text().catch(() => "");
  let message = "";
  let code = "";
  try {
    const data = JSON.parse(text) as {
      error?: { code?: string; message?: string } | string;
      message?: string;
    };
    if (typeof data.error === "string") message = data.error;
    else {
      message = data.error?.message ?? data.message ?? "";
      code = data.error?.code ?? "";
    }
  } catch {
    message = text.trim().slice(0, 300);
  }
  return new RealApiError(
    message || `Request failed (${res.status})`,
    res.status,
    code,
  );
}

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  let res: Response;
  // A stalled route must fail visibly (Insights/search/profile used
  // to spin forever on this client, which had no timeout at all).
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 15_000);
  try {
    res = await fetchWithRealAuth(`${REAL_API_URL}${path}`, {
      method: options.method ?? "GET",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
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
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as T;
}

/**
 * Raw-body upload with progress (XHR, because fetch cannot report
 * upload progress and a 25 MB video on a slow connection needs a
 * moving bar, not a spinner).
 */
function uploadRaw<T>(
  path: string,
  file: File,
  onProgress?: (fraction: number) => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${REAL_API_URL}${path}`);
    const token = getRealToken();
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.timeout = 120_000;
    xhr.setRequestHeader(
      "Content-Type",
      file.type || mimeFromFilename(file.name) || "application/octet-stream",
    );
    try {
      xhr.setRequestHeader("X-Filename", encodeURIComponent(file.name));
    } catch {
      /* filename is decoration; never block the upload on it */
    }
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(event.loaded / event.total);
      }
    };
    xhr.onload = () => {
      let data: {
        error?: { code?: string; message?: string } | string;
        message?: string;
      } & T;
      try {
        data = JSON.parse(xhr.responseText) as typeof data;
      } catch {
        data = {} as typeof data;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(data);
      } else {
        // Show the server's real message (JSON error.message, a
        // string error, or a plain-text body), never a generic one.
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
    xhr.ontimeout = () =>
      reject(
        new RealApiError(
          "The upload took too long and was stopped. Check your connection and try again.",
          0,
          "timeout",
        ),
      );
    xhr.send(file);
  });
}

/**
 * Upload with the reliability rules (Martin, 2026-12-12): images are
 * downscaled/compressed first (see lib/image-compress.ts), oversize
 * video is refused with a clear message before any bytes move, and
 * one automatic retry happens on a network failure. Server errors
 * surface with the server's own message.
 */
/** Some Android pickers hand over files with an empty MIME type;
 *  the extension is the honest fallback (a story photo must not be
 *  rejected, or stored as octet-stream, for a missing type). */
export function mimeFromFilename(name: string): string | null {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  const byExt: Record<string, string> = {
    jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png",
    gif: "image/gif", webp: "image/webp", avif: "image/avif",
    heic: "image/heic", heif: "image/heif",
    mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime",
    webm: "video/webm",
  };
  return byExt[ext] ?? null;
}

async function uploadPrepared<T>(
  path: string,
  file: File,
  onProgress?: (fraction: number) => void,
  maxDimension?: number,
  squareCrop = false,
): Promise<T> {
  if (file.size === 0) {
    throw new RealApiError(
      "That file is empty. Choose a different photo or video.",
      400,
      "empty_file",
    );
  }
  const prepared = await prepareUploadFile(file, { maxDimension, squareCrop });
  if (prepared.type.startsWith("video/") && prepared.size > MAX_MEDIA_BYTES) {
    throw new RealApiError(
      `That video is ${formatBytes(prepared.size)}. The limit is ${formatBytes(MAX_MEDIA_BYTES)} — trim it or choose a shorter clip.`,
      413,
      "file_too_large",
    );
  }
  if (prepared.size > MAX_MEDIA_BYTES) {
    throw new RealApiError(
      `That file is ${formatBytes(prepared.size)} even after compression. The limit is ${formatBytes(MAX_MEDIA_BYTES)}.`,
      413,
      "file_too_large",
    );
  }
  try {
    return await uploadRaw<T>(path, prepared, onProgress);
  } catch (err) {
    // Access token expired mid-upload: refresh once and retry.
    if (err instanceof RealApiError && err.status === 401) {
      const token = await refreshRealSession();
      if (token) return uploadRaw<T>(path, prepared, onProgress);
    }
    // One automatic retry for transient failures only (network,
    // timeout, storage 502/503/504, rate limit): a story upload
    // that dies on a storage hiccup should land on the retry, not
    // make the user re-pick the photo. Definite rejections (4xx
    // validation) surface at once with the server's message.
    const transient =
      err instanceof RealApiError &&
      (err.status === 0 || err.status === 429 || err.status >= 502);
    if (transient) {
      await new Promise((resolve) => window.setTimeout(resolve, 900));
      onProgress?.(0);
      return uploadRaw<T>(path, prepared, onProgress);
    }
    throw err;
  }
}

export function uploadMedia(
  file: File,
  onProgress?: (fraction: number) => void,
): Promise<UploadedMedia> {
  return uploadPrepared<UploadedMedia>("/media", file, onProgress);
}

/**
 * Was a publish failure a definite "not posted", or is the outcome
 * unknown? A 4xx means the server saw and rejected the request, so
 * nothing was created. A network failure, a 5xx, or an unreadable
 * success body can all happen after the post was committed, so the
 * outcome is genuinely unknown and the copy must say so.
 */
export function publishOutcomeUnknown(err: unknown): boolean {
  if (err instanceof RealApiError) {
    return err.status === 0 || err.status >= 500;
  }
  return true;
}

export async function createRealPost(input: {
  kind: RealPostKind;
  caption?: string;
  mediaKey?: string;
  mediaType?: string;
  /** Epoch ms; future = scheduled (post/reel only). */
  publishAt?: number;
  /**
   * Idempotency key for this draft. The caller generates it once
   * per draft and reuses it on every retry, so a retry after an
   * unknown outcome returns the same post instead of a duplicate.
   * Generated here only as a fallback for callers without a draft.
   */
  clientId?: string;
  /** Client-captured reel poster frame (uploaded image key). */
  posterKey?: string;
  /** Client-transcoded adaptive variant keys (uploaded videos). */
  media360Key?: string;
  media720Key?: string;
  /** Client-probed source duration. */
  mediaDurationMs?: number;
  audioId?: string; audioMode?: "replace" | "mix"; audioVolume?: number;
}): Promise<RealPost> {
  // A reel is video-only; never send a photo as one (audit-6). The
  // server enforces this too, from the stored media type.
  if (input.kind === "reel" && input.mediaType && !input.mediaType.startsWith("video/")) {
    throw new RealApiError(
      "That is a photo, and reels need a video. Publish it as a post instead.",
      400,
      "reel_needs_video",
    );
  }
  if ((input.kind === "reel" || input.kind === "story") && !input.mediaKey) {
    throw new RealApiError("Reels and stories need media.", 400, "media_required");
  }
  const res = await request<{ post: RealPost }>("/posts", {
    method: "POST",
    body: {
      kind: input.kind,
      client_id: input.clientId ?? crypto.randomUUID(),
      ...(input.caption?.trim() ? { caption: input.caption.trim() } : {}),
      ...(input.mediaKey ? { media_key: input.mediaKey } : {}),
      ...(input.mediaType ? { media_type: input.mediaType } : {}),
      ...(input.publishAt ? { publish_at: input.publishAt } : {}),
      ...(input.posterKey ? { poster_key: input.posterKey } : {}),
      ...(input.media360Key ? { media_360_key: input.media360Key } : {}),
      ...(input.media720Key ? { media_720_key: input.media720Key } : {}),
      ...(input.mediaDurationMs
        ? { media_duration_ms: Math.round(input.mediaDurationMs) } : {}),
      ...(input.audioId ? { audio_id: input.audioId, audio_mode: input.audioMode ?? "replace", audio_volume: input.audioVolume ?? 100 } : {}),
    },
  });
  if (!res.post?.id) {
    // A 2xx without the created post confirms nothing. Surface it
    // as an unknown outcome, never as success.
    throw new RealApiError(
      "The server did not confirm the post.",
      502,
      "unconfirmed_publish",
    );
  }
  try {
    // A scheduled post is not live yet: feed/profile/reels listeners
    // must not insert it. It surfaces on its own when due.
    window.dispatchEvent(
      new CustomEvent(
        res.post.scheduled ? "dixlen:post-scheduled" : "dixlen:post-published",
        { detail: res.post },
      ),
    );
  } catch {
    /* non-browser context */
  }
  return res.post;
}

/** My not-yet-due posts/reels, soonest first (author-only). */
export async function listScheduledPosts(): Promise<RealPost[]> {
  const res = await request<{ posts: RealPost[] }>("/me/scheduled?limit=100");
  return Array.isArray(res.posts) ? res.posts : [];
}

/** Cancel the schedule: publish this post right now. */
export async function publishScheduledNow(id: string): Promise<RealPost> {
  const res = await request<{ post: RealPost }>(
    `/posts/${encodeURIComponent(id)}/publish`,
    { method: "PATCH", body: {} },
  );
  try {
    window.dispatchEvent(
      new CustomEvent("dixlen:post-published", { detail: res.post }),
    );
  } catch {
    /* non-browser context */
  }
  return res.post;
}

export interface PostInsights {
  totals: {
    post_count: number;
    view_count: number;
    like_count: number;
    repost_count: number;
    share_count: number;
    message_share_count: number;
    external_share_count: number;
    scheduled_count: number;
    follower_count: number;
  };
  posts: {
    id: string;
    kind: RealPostKind;
    caption: string;
    media_url: string | null;
    media_type: string | null;
    created_at: number;
    publish_at: number;
    view_count: number;
    like_count: number;
    repost_count: number;
    share_count: number;
  }[];
}

/** Real counts for my published posts/reels (author-only).
 *  Normalized defensively: a partial/error-shaped 200 (missing
 *  totals, string counts) must become a clean error the panel can
 *  show with a retry, never a crash or NaN tiles. */
export async function getMyInsights(limit = 50): Promise<PostInsights> {
  const res = await request<Partial<PostInsights>>(
    `/me/insights?limit=${limit}`,
  );
  const num = (value: unknown): number =>
    typeof value === "number" && Number.isFinite(value)
      ? Math.max(0, Math.floor(value))
      : 0;
  if (!res || typeof res !== "object" || !res.totals) {
    throw new RealApiError(
      "Insights are unavailable right now. Try again in a moment.",
      502,
      "bad_insights_response",
    );
  }
  const t = res.totals;
  return {
    totals: {
      post_count: num(t.post_count),
      view_count: num(t.view_count),
      like_count: num(t.like_count),
      repost_count: num(t.repost_count),
      share_count: num(t.share_count),
      message_share_count: num(t.message_share_count),
      external_share_count: num(t.external_share_count),
      scheduled_count: num(t.scheduled_count),
      follower_count: num(t.follower_count),
    },
    posts: (Array.isArray(res.posts) ? res.posts : [])
      .filter((post) => post && typeof post.id === "string")
      .map((post) => ({
        ...post,
        caption: typeof post.caption === "string" ? post.caption : "",
        view_count: num(post.view_count),
        like_count: num(post.like_count),
        repost_count: num(post.repost_count),
        share_count: num(post.share_count),
      })),
  };
}

/**
 * Count an external share (copy link / native sheet). Share-to-chat
 * is a post_share message and is counted from that row instead, so
 * never call this for in-app shares.
 */
export async function recordPostShare(id: string): Promise<number> {
  const res = await request<{ share_count: number }>(
    `/posts/${encodeURIComponent(id)}/share`,
    { method: "POST", body: {} },
  );
  const count = res.share_count ?? 0;
  patchPostCaches(id, { share_count: count });
  return count;
}

export interface RealPostsPage {
  posts: RealPost[];
  /** Cursor for the next page (pass as `before`); null = exhausted. */
  next_before: number | null;
  /** Id tiebreak for next_before (same-ms posts); pass as `beforeId`. */
  next_before_id: string | null;
}

/**
 * One page of GET /posts. `scope: "following"` is real follows only
 * (backend follows table, not DM contacts); `scope: "favorites"` is
 * favorite authors only (backend favorite_users). `before`/`beforeId`
 * are the previous page's next_before/next_before_id cursor pair --
 * the id tiebreak keeps same-millisecond posts from being skipped.
 */
export async function listRealPostsPage(
  options: {
    kind?: RealPostKind;
    limit?: number;
    scope?: "all" | "following" | "favorites";
    /** "top" asks the backend for engagement order (audit batch B);
     * older backends ignore it and the feed re-sorts client-side. */
    sort?: "newest" | "top";
    before?: number | null;
    beforeId?: string | null;
  } = {},
): Promise<RealPostsPage> {
  const params = new URLSearchParams();
  if (options.kind) params.set("kind", options.kind);
  if (options.scope) params.set("scope", options.scope);
  if (options.sort && options.sort !== "newest") params.set("sort", options.sort);
  if (typeof options.before === "number" && Number.isFinite(options.before)) {
    params.set("before", String(options.before));
    if (options.beforeId) params.set("before_id", options.beforeId);
  }
  params.set("limit", String(options.limit ?? 60));
  const res = await request<{
    posts: RealPost[];
    next_before?: unknown;
    next_before_id?: unknown;
  }>(`/posts?${params}`);
  const posts = Array.isArray(res.posts) ? res.posts : [];
  // Client-side belt to the backend contract: default/explore/feed
  // lists never carry stories; an explicit kind filters to it.
  // Expiry for kind=story is enforced by the story surfaces via
  // activeStories() so management lists can still see old stories.
  const visible = visiblePosts(posts, getStoredRealUser()?.username);
  return {
    posts: options.kind
      ? visible.filter((post) => post.kind === options.kind)
      : nonStoryPosts(visible),
    next_before:
      typeof res.next_before === "number" && Number.isFinite(res.next_before)
        ? res.next_before
        : null,
    next_before_id:
      typeof res.next_before_id === "string" && res.next_before_id
        ? res.next_before_id
        : null,
  };
}

/** Favorite authors on the account (GET /me/favorites), oldest first. */
export async function listFavoriteAuthors(): Promise<string[]> {
  const res = await request<{
    favorites?: { username?: unknown }[];
  }>("/me/favorites");
  return (Array.isArray(res.favorites) ? res.favorites : [])
    .map((f) => (typeof f.username === "string" ? f.username : ""))
    .filter(Boolean);
}

/**
 * Add/remove a favorite author. POST and DELETE are both idempotent
 * desired-state writes (no toggle), so a retry can never flip the
 * state back. Resolves to the server's confirmed state.
 */
export async function setFavoriteAuthor(
  username: string,
  favorite: boolean,
): Promise<boolean> {
  const res = await request<{ favorite?: unknown }>("/me/favorites", {
    method: favorite ? "POST" : "DELETE",
    body: { username: username.trim().toLowerCase().replace(/^@/, "") },
  });
  return typeof res.favorite === "boolean" ? res.favorite : favorite;
}

export async function listRealPosts(
  options: { kind?: RealPostKind; limit?: number } = {},
): Promise<RealPost[]> {
  return (await listRealPostsPage(options)).posts;
}

/**
 * My saved posts from the account (GET /me/saved-posts), most
 * recently saved first — backend order is kept, not re-sorted.
 */
export async function listSavedPosts(limit = 50): Promise<RealPost[]> {
  const res = await request<{ posts: RealPost[] }>(
    `/me/saved-posts?limit=${limit}`,
  );
  const posts = Array.isArray(res.posts) ? res.posts : [];
  return nonStoryPosts(
    visiblePosts(posts, getStoredRealUser()?.username),
  );
}

export interface PostSaveState {
  saved: boolean;
  save_count: number;
  post: RealPost | null;
}

/**
 * Save/unsave on the account. POST /posts/:id/save TOGGLES and
 * DELETE unsaves idempotently, so pass the known current state:
 * known-saved goes through DELETE (a POST would toggle it off),
 * known-unsaved/unknown through POST. The response state is
 * authoritative; caches and mounted lists are patched with
 * saved_by_me/save_count, and a dixlen:post-save-changed event
 * ({id, saved, save_count, post}) fires for the Saved surface.
 */
export async function togglePostSave(
  id: string,
  knownSaved?: boolean,
): Promise<PostSaveState> {
  const res = await request<{
    saved?: boolean;
    saved_by_me?: boolean;
    save_count?: number;
    post?: RealPost | null;
  }>(`/posts/${encodeURIComponent(id)}/save`, {
    method: knownSaved ? "DELETE" : "POST",
    body: {},
  });
  const saved = Boolean(res.saved_by_me ?? res.saved);
  const saveCount =
    typeof res.save_count === "number" ? res.save_count : 0;
  patchPostCaches(id, { saved_by_me: saved, save_count: saveCount });
  try {
    window.dispatchEvent(
      new CustomEvent("dixlen:post-save-changed", {
        detail: { id, saved, save_count: saveCount, post: res.post ?? null },
      }),
    );
  } catch {
    /* non-browser context */
  }
  return { saved, save_count: saveCount, post: res.post ?? null };
}

export async function listUserPosts(
  username: string,
  options: { kind?: RealPostKind; limit?: number } = {},
): Promise<RealPost[]> {
  const params = new URLSearchParams();
  if (options.kind) params.set("kind", options.kind);
  params.set("limit", String(options.limit ?? 60));
  const res = await request<{ posts: RealPost[] }>(
    `/users/${encodeURIComponent(username.toLowerCase())}/posts?${params}`,
  );
  const posts = Array.isArray(res.posts) ? res.posts : [];
  return options.kind
    ? dedupePosts(posts).filter((post) => post.kind === options.kind)
    : nonStoryPosts(posts);
}

/**
 * One post by id (GET /posts/:id, public; a valid token
 * personalizes liked/reposted state). Returns null on 404 —
 * deleted post or expired story — and throws on network/server
 * failure so the page can offer a retry instead of a false
 * "not here". Notification taps land here, so this must work for
 * posts far outside the recent-feed window.
 */
export async function getRealPost(id: string): Promise<RealPost | null> {
  try {
    const res = await request<{ post: RealPost }>(
      `/posts/${encodeURIComponent(id)}`,
    );
    return res.post ?? null;
  } catch (err) {
    if (err instanceof RealApiError && err.status === 404) return null;
    throw err;
  }
}

/** Count one real view of a post/reel (server skips the author). */
export async function recordPostView(id: string): Promise<number> {
  const res = await request<{ view_count: number }>(
    `/posts/${encodeURIComponent(id)}/view`,
    { method: "POST", body: {} },
  );
  return res.view_count ?? 0;
}

export async function deleteRealPost(id: string): Promise<void> {
  await request(`/posts/${encodeURIComponent(id)}`, { method: "DELETE" });
  patchPostCaches(id, null);
  try {
    window.dispatchEvent(
      new CustomEvent("dixlen:post-deleted", { detail: { id } }),
    );
  } catch {
    /* non-browser context */
  }
}

/** Edit my own post's caption (PATCH /posts/:id, author only). */
export async function updatePostCaption(
  id: string,
  caption: string,
): Promise<RealPost> {
  const res = await request<{ post: RealPost }>(
    `/posts/${encodeURIComponent(id)}`,
    { method: "PATCH", body: { caption } },
  );
  patchPostCaches(id, { caption: res.post.caption });
  try {
    window.dispatchEvent(
      new CustomEvent("dixlen:post-updated", { detail: res.post }),
    );
  } catch {
    /* non-browser context */
  }
  return res.post;
}

// --- Post comments (backend migration 0015) ---------------------------
// GET/POST /posts/:id/comments, DELETE /posts/:id/comments/:commentId.
// The comment author deletes their own; the post author deletes any
// comment on their post. Counts ride on every post object as
// comment_count.

export interface RealComment {
  id: string;
  post_id: string;
  /** Parent comment for one-level replies, when the backend sends it. */
  parent_id?: string | null;
  body: string;
  created_at: number;
  author_id: string;
  mine?: boolean;
  author: {
    id: string;
    username: string;
    display_name: string;
    avatar_url: string | null;
    is_bot?: boolean;
  };
}

export const MAX_COMMENT_CHARS = 1000;

export async function listPostComments(
  postId: string,
  limit = 100,
): Promise<{ comments: RealComment[]; comment_count: number }> {
  const res = await request<{
    comments?: RealComment[];
    comment_count?: number;
  }>(`/posts/${encodeURIComponent(postId)}/comments?limit=${limit}`);
  const comments = Array.isArray(res.comments) ? res.comments : [];
  return {
    comments,
    comment_count:
      typeof res.comment_count === "number" ? res.comment_count : comments.length,
  };
}

export async function createPostComment(
  postId: string,
  body: string,
  parentId?: string | null,
): Promise<{ comment: RealComment; comment_count: number | null }> {
  const res = await request<{
    comment: RealComment;
    comment_count?: number;
  }>(`/posts/${encodeURIComponent(postId)}/comments`, {
    method: "POST",
    // parent_id is sent for replies; a backend without nested
    // comments ignores it and returns a top-level comment, which
    // the caller detects from the missing parent_id and reports.
    body: { body, ...(parentId ? { parent_id: parentId } : {}) },
  });
  if (typeof res.comment_count === "number") {
    patchPostCaches(postId, { comment_count: res.comment_count });
  }
  return {
    comment: res.comment,
    // Null when the backend did not send a count: the caller keeps
    // its optimistic count instead of snapping to a made-up number.
    comment_count:
      typeof res.comment_count === "number" ? res.comment_count : null,
  };
}

export async function deletePostComment(
  postId: string,
  commentId: string,
): Promise<{ comment_count: number | null }> {
  const res = await request<{ comment_count?: number }>(
    `/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`,
    { method: "DELETE" },
  );
  const comment_count =
    typeof res.comment_count === "number" ? res.comment_count : null;
  if (comment_count !== null) patchPostCaches(postId, { comment_count });
  return { comment_count };
}

export async function getPublicProfile(username: string): Promise<RealProfile> {
  const res = await request<{ user: RealProfile }>(
    `/users/${encodeURIComponent(username.toLowerCase())}`,
  );
  return normalizeRealProfile(res.user);
}

export async function patchMe(input: {
  display_name?: string;
  bio?: string;
  username?: string;
  pronouns?: string;
  gender?: string;
  bio_links?: string[];
  cover_key?: string | null;
  ai_generated_label?: boolean;
  is_professional?: boolean;
}): Promise<RealProfile> {
  const res = await request<{ user: RealProfile }>("/me", {
    method: "PATCH",
    body: input,
  });
  updateStoredRealUser({
    username: res.user.username,
    display_name: res.user.display_name,
    bio: res.user.bio ?? "",
    avatar_url: res.user.avatar_url ?? null,
    bio_links: res.user.bio_links ?? [],
    cover_url: res.user.cover_url ?? null,
    cover_key: res.user.cover_key ?? null,
    pronouns: res.user.pronouns ?? "",
    gender: res.user.gender ?? "",
    ai_generated_label: res.user.ai_generated_label ?? false,
    is_professional: res.user.is_professional ?? false,
  });
  return normalizeRealProfile(res.user);
}

export async function uploadAvatar(
  file: File,
  onProgress?: (fraction: number) => void,
): Promise<{ avatar_url: string; user: RealProfile }> {
  const res = await uploadPrepared<{ avatar_url: string; user: RealProfile }>(
    "/me/avatar",
    file,
    onProgress,
    512,
    true,
  );
  updateStoredRealUser({
    username: res.user.username,
    display_name: res.user.display_name,
    bio: res.user.bio ?? "",
    avatar_url: res.avatar_url,
  });
  return res;
}

/** Remove my profile photo (DELETE /me/avatar). */
export async function deleteAvatar(): Promise<RealProfile | null> {
  const res = await request<{ user?: RealProfile; avatar_url?: string | null }>(
    "/me/avatar",
    { method: "DELETE" },
  ).catch((err: unknown) => {
    // Some backends answer 204 with no JSON body; request() would
    // throw on the empty parse only after a 2xx -- treat a bare
    // success-shaped failure as removed only if it is not an API error.
    if (err instanceof RealApiError) throw err;
    return {} as { user?: RealProfile; avatar_url?: string | null };
  });
  updateStoredRealUser({ avatar_url: null });
  return res.user ? normalizeRealProfile(res.user) : null;
}

// --- Repost / like ----------------------------------------------------
// POST /posts/:id/repost toggles and returns {reposted, repost_count}.
// Like is coded the same defensive way ({liked, like_count}); if the
// backend has not shipped it, the server's error is what surfaces.

export interface RepostResult {
  reposted: boolean;
  repost_count: number;
}

export async function toggleRepost(postId: string): Promise<RepostResult> {
  const res = await request<Partial<RepostResult>>(
    `/posts/${encodeURIComponent(postId)}/repost`,
    { method: "POST", body: {} },
  );
  const result = {
    reposted: Boolean(res.reposted),
    repost_count: typeof res.repost_count === "number" ? res.repost_count : 0,
  };
  patchPostCaches(postId, {
    reposted_by_me: result.reposted,
    repost_count: result.repost_count,
  });
  return result;
}

export interface LikeResult {
  liked: boolean;
  like_count: number;
}

export async function toggleLike(postId: string): Promise<LikeResult> {
  const res = await request<Partial<LikeResult> & { liked_by_me?: boolean }>(
    `/posts/${encodeURIComponent(postId)}/like`,
    { method: "POST", body: {} },
  );
  const result = {
    liked: Boolean(res.liked ?? res.liked_by_me),
    like_count: typeof res.like_count === "number" ? res.like_count : 0,
  };
  patchPostCaches(postId, {
    liked_by_me: result.liked,
    like_count: result.like_count,
  });
  return result;
}

export interface ReactionResult {
  my_reaction: ReactionKey | null;
  reaction_counts: Record<string, number>;
  /** False when the response carried no summary at all; the caller
   *  then keeps its optimistic counts instead of wiping them. */
  has_summary: boolean;
  like_count: number | null;
}

/**
 * POST /posts/:id/reaction {reaction} for the non-like reactions
 * (love/haha/wow/sad/angry, or null to clear). The backend stores
 * the heart like separately (POST /posts/:id/like) and rejects
 * "like" here, so callers go through changePostReaction below,
 * which sequences the two endpoints into the single-reaction
 * model the UI shows. The response is the authority: my_reaction
 * plus the reactions summary reconcile the optimistic UI.
 */
export async function setPostReaction(
  postId: string,
  reaction: Exclude<ReactionKey, "like"> | null,
): Promise<ReactionResult> {
  const res = await request<{
    my_reaction?: string | null;
    reaction?: string | null;
    reactions?: ReactionsSummary | null;
    reaction_counts?: Partial<Record<ReactionKey, number>> | null;
    like_count?: number;
    liked?: boolean;
    liked_by_me?: boolean;
    post?: RealPost;
  }>(`/posts/${encodeURIComponent(postId)}/reaction`, {
    method: "POST",
    body: { reaction },
  });
  const source = res.post ?? res;
  const myReaction = isReactionKey(source.my_reaction)
    ? source.my_reaction
    : isReactionKey(res.reaction)
      ? res.reaction
      : res.liked || res.liked_by_me || source.liked_by_me
        ? ("like" as ReactionKey)
        : null;
  const likeCount =
    typeof source.like_count === "number"
      ? source.like_count
      : typeof res.like_count === "number"
        ? res.like_count
        : null;
  const result: ReactionResult = {
    my_reaction: myReaction,
    has_summary: Boolean(
      source.reactions ?? res.reactions ?? source.reaction_counts ??
        res.reaction_counts,
    ),
    reaction_counts: reactionCountsOf({
      reactions: source.reactions ?? res.reactions,
      reaction_counts: source.reaction_counts ?? res.reaction_counts,
      like_count: likeCount ?? undefined,
    }),
    like_count: likeCount,
  };
  patchPostCaches(postId, {
    my_reaction: result.my_reaction,
    reactions: source.reactions ?? res.reactions ?? undefined,
    ...(likeCount !== null ? { like_count: likeCount } : {}),
    liked_by_me: result.my_reaction === "like",
  });
  return result;
}

/**
 * Move my single UI reaction from `current` to `next` (null =
 * remove) on the real backend, whatever the pair is:
 *  - like lives on POST /posts/:id/like (a toggle),
 *  - love/haha/wow/sad/angry live on POST /posts/:id/reaction
 *    (set semantics; null clears),
 * and the two must never coexist, or the total double-counts me.
 * So switching kinds first clears the old store, then sets the
 * new one; if the second call fails the first is rolled back
 * best-effort before the error surfaces.
 */
export async function changePostReaction(
  postId: string,
  current: ReactionKey | null,
  next: ReactionKey | null,
): Promise<ReactionResult> {
  if (current === next) {
    // Nothing to move; still answer with a summary-shaped result
    // the caller can reconcile against (has_summary false keeps
    // its optimistic counts).
    return {
      my_reaction: next,
      reaction_counts: {},
      has_summary: false,
      like_count: null,
    };
  }
  const clearCurrent = async (): Promise<ReactionResult | LikeResult> =>
    current === "like"
      ? toggleLike(postId)
      : setPostReaction(postId, null);
  const setNext = async (): Promise<ReactionResult | LikeResult> =>
    next === "like"
      ? toggleLike(postId)
      : setPostReaction(postId, next as Exclude<ReactionKey, "like">);

  let cleared: ReactionResult | LikeResult | null = null;
  // Suppress the intermediate clear's engagement broadcast; only
  // the settled state below is announced (no 1 -> 2 -> 1 paint).
  engagementEventDepth += 1;
  let result: ReactionResult;
  try {
  if (current !== null && next !== null && (current === "like") !== (next === "like")) {
    cleared = await clearCurrent();
  }
  try {
    const res =
      next === null ? await clearCurrent() : await setNext();
    if ("my_reaction" in res) {
      result = res;
    } else {
    // Like endpoint answered: fold it into the reaction shape.
    // A leftover non-like summary cannot exist here (cleared
    // above when switching), so counts are the like count alone
    // plus whatever the clear step reported.
    const base =
      cleared && "reaction_counts" in cleared ? cleared.reaction_counts : {};
    const counts = { ...base };
    if (res.like_count > 0) counts.like = res.like_count;
    else delete counts.like;
    result = {
      my_reaction: res.liked ? "like" : null,
      reaction_counts: counts,
      has_summary: Boolean(cleared && "has_summary" in cleared && cleared.has_summary),
      like_count: res.like_count,
    };
    }
  } catch (err) {
    // Roll the clear back so server state matches the UI rollback.
    if (cleared) {
      try {
        if (current === "like") await toggleLike(postId);
        else if (current) {
          await setPostReaction(
            postId,
            current as Exclude<ReactionKey, "like">,
          );
        }
      } catch {
        /* best effort; the original error is the one to show */
      }
    }
    throw err;
  }
  } finally {
    engagementEventDepth = Math.max(0, engagementEventDepth - 1);
  }
  // Announce only the settled state, once, with authoritative counts.
  if (result.has_summary || result.like_count !== null) {
    patchPostCaches(postId, {
      my_reaction: result.my_reaction,
      ...(result.has_summary
        ? { reaction_counts: result.reaction_counts }
        : {}),
      ...(result.like_count !== null
        ? { like_count: result.like_count }
        : {}),
      liked_by_me: result.my_reaction === "like",
    });
  }
  return result;
}

// --- Public profile bundle ---------------------------------------------
// GET /users/:username (anonymous allowed) returns the user with
// counts plus posts / reels / reposts arrays. Every field is read
// defensively: older backends return only {user}.

export interface ProfileBundle {
  user: RealProfile;
  posts: RealPost[];
  reels: RealPost[];
  reposts: RealPost[];
  /** Active stories for the profile ring, when the backend sends them. */
  stories: RealPost[];
  /** Saved-story highlights for the profile row (expired items included). */
  highlights: Highlight[];
  /** Active note bubble for the profile header, when visible. */
  note: RealNote | null;
}

const bundleCacheKey = (u: string) => `dixlen:profile-bundle:${u.toLowerCase()}`;
// The bundle is the most expensive read in the app, so its cache is
// actually read now: fresh (<60s) bundles are served without a
// request, concurrent callers share one in-flight fetch, and the
// session copy paints first on remount. Mutations that must see
// fresh data pass { force: true }.
const BUNDLE_TTL_MS = 60_000;
const bundleMemory = new Map<string, { at: number; bundle: ProfileBundle }>();
const bundleInFlight = new Map<string, Promise<ProfileBundle>>();

export function getCachedProfileBundle(username: string): ProfileBundle | null {
  const key = username.trim().toLowerCase();
  const mem = bundleMemory.get(key);
  if (mem) return mem.bundle;
  try {
    const raw =
      sessionStorage.getItem(bundleCacheKey(username)) ??
      localStorage.getItem(bundleCacheKey(username));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { at?: number; bundle?: ProfileBundle } | ProfileBundle;
    const bundle = (parsed as { bundle?: ProfileBundle }).bundle ?? (parsed as ProfileBundle);
    const at = (parsed as { at?: number }).at;
    if (!bundle?.user) return null;
    if (typeof at === "number") bundleMemory.set(key, { at, bundle });
    return bundle;
  } catch { return null; }
}

export async function getProfileBundle(
  username: string,
  options: { force?: boolean } = {},
): Promise<ProfileBundle> {
  const key = username.trim().toLowerCase();
  if (!options.force) {
    const mem = bundleMemory.get(key);
    if (mem && Date.now() - mem.at < BUNDLE_TTL_MS) return mem.bundle;
    const pending = bundleInFlight.get(key);
    if (pending) return pending;
  }
  const run = fetchProfileBundle(username);
  bundleInFlight.set(key, run);
  try {
    return await run;
  } finally {
    if (bundleInFlight.get(key) === run) bundleInFlight.delete(key);
  }
}

async function fetchProfileBundle(
  username: string,
): Promise<ProfileBundle> {
  const res = await request<{
    user: RealProfile;
    posts?: RealPost[];
    reels?: RealPost[];
    reposts?: RealPost[];
    stories?: RealPost[];
    highlights?: Highlight[];
    note?: RealNote | null;
  }>(`/users/${encodeURIComponent(username.trim().toLowerCase())}`);
  const posts = Array.isArray(res.posts) ? res.posts : [];
  const reels = Array.isArray(res.reels) ? res.reels : [];
  const bundle: ProfileBundle = {
    user: normalizeRealProfile(res.user),
    // Profile grids are posts/reels only; stories go to the ring.
    posts: dedupePosts(posts).filter((post) => post.kind === "post"),
    reels: dedupePosts(reels).filter((post) => post.kind === "reel"),
    reposts: nonStoryPosts(Array.isArray(res.reposts) ? res.reposts : []),
    stories: activeStories([
      ...(Array.isArray(res.stories) ? res.stories : []),
      ...posts,
      ...reels,
    ]),
    highlights: (Array.isArray(res.highlights) ? res.highlights : []).filter(
      (h) => h && typeof h.id === "string" && Array.isArray(h.items),
    ),
    note: res.note ?? res.user.note ?? null,
  };
  bundleMemory.set(username.trim().toLowerCase(), { at: Date.now(), bundle });
  try {
    const raw = JSON.stringify({ at: Date.now(), bundle });
    sessionStorage.setItem(bundleCacheKey(username), raw);
    // localStorage copy survives reload/PWA restart so the profile
    // paints instantly even on a cold start; fresh data replaces it.
    localStorage.setItem(bundleCacheKey(username), raw);
  } catch {}
  return bundle;
}

/** Warm the profile bundle cache ahead of navigation (nav hover /
 * touch / idle), so tapping Profile paints from cache with no
 * skeleton. Fire-and-forget; failures are silent. */
export function prefetchProfileBundle(username: string): void {
  if (!username) return;
  void getProfileBundle(username).catch(() => {});
}

export function isVideoPost(post: RealPost): boolean {
  return Boolean(post.media_type?.startsWith("video/"));
}

export function formatPostDate(createdAt: number): string {
  const date = new Date(createdAt);
  const diffMs = Date.now() - createdAt;
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
  });
}

export type ReelAudioDetail = ReelAudio & {
  owner_display_name: string;
  owner_avatar_url: string | null;
  source_post_id: string;
};

export async function getReelAudio(id: string): Promise<{ audio: ReelAudioDetail; reels: RealPost[] }> {
  return request(`/audios/${encodeURIComponent(id)}`);
}

/** Toggle saving a reel audio (0034 saved_audios). */
export async function saveReelAudio(id: string): Promise<{
  audio_id: string; saved: boolean; saved_by_me: boolean; save_count: number;
}> {
  return request(`/reel-audios/${encodeURIComponent(id)}/save`, {
    method: "POST", body: {},
  });
}
