// Social-graph client for the Cloudflare test backend: contacts,
// people search, and creating DMs / groups / channels.
//
// Sibling of lib/real-api.ts (auth + DM history + sockets). It reuses
// that file's base URL and token storage so there is exactly one
// session definition; this file only adds the endpoints the New
// Message sheet needs. Everything here requires a real account —
// callers check hasRealSession() first and show the demo note instead
// of firing requests that can only 401.

import {
  REAL_API_URL,
  fetchWithRealAuth,
  getRealToken,
  realAvatarUrl,
  realListConversations,
} from "./real-api";
import { isTestUsername, nonStoryPosts, type RealPost } from "./posts-api";

export { isTestUsername };

export interface SocialUser {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  is_bot: boolean;
  bio?: string | null;
  followers_count?: number;
  posts_count?: number;
  /** Raw backend spelling (posts + reels), normalized in searchAll. */
  post_count?: number;
}

export interface Contact extends SocialUser {
  conversation_id: string;
  muted: boolean;
  /** ms epoch of the newest message in the DM, or null if none yet. */
  last_message_at: number | null;
  /**
   * ms epoch of their last sent message to me, or null. This is the
   * honest "last seen" the backend can offer: presence is room-scoped
   * over WebSocket, there is no global last-seen timestamp.
   */
  last_active_at: number | null;
  last_body: string | null;
}

export interface CreatedConversation {
  conversation_id: string;
  /** Group/channel photo, once one is set via PATCH .../avatar. */
  avatar_url?: string | null;
  participants?: Array<SocialUser & { role?: string }>;
}

export class SocialApiError extends Error {
  status: number;
  code: string;
  /** Usernames the server could not resolve (group/channel create). */
  missing: string[];
  constructor(message: string, status: number, code = "", missing: string[] = []) {
    super(message);
    this.status = status;
    this.code = code;
    this.missing = missing;
  }
}

/** True when a real-account token is stored (demo mode has none). */
export function hasRealSession(): boolean {
  return getRealToken() !== null;
}

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const token = getRealToken();
  if (token) headers["Authorization"] = `Bearer ${token}`;
  let res: Response;
  // A hung request (workers.dev can stall on some networks) must fail
  // visibly instead of leaving a button stuck on "Creating…" forever.
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 20_000);
  try {
    res = await fetchWithRealAuth(`${REAL_API_URL}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    const timedOut = err instanceof DOMException && err.name === "AbortError";
    throw new SocialApiError(
      timedOut
        ? "The Dixlen server took too long to answer. Try again."
        : "Could not reach the Dixlen server. Check your connection and try again.",
      0,
      timedOut ? "timeout" : "network",
    );
  } finally {
    window.clearTimeout(timer);
  }
  const data = (await res.json().catch(() => ({}))) as {
    error?: { code?: string; message?: string; missing?: unknown };
  } & T;
  if (!res.ok) {
    const missing = Array.isArray(data.error?.missing)
      ? data.error.missing.filter((m): m is string => typeof m === "string")
      : [];
    throw new SocialApiError(
      data.error?.message ?? `Request failed (${res.status})`,
      res.status,
      data.error?.code ?? "",
      missing,
    );
  }
  return data;
}

/** People I already have a DM with, most recent conversation first. */
export async function listContacts(): Promise<Contact[]> {
  const res = await request<{ contacts: Contact[] }>("/contacts");
  return res.contacts ?? [];
}

/**
 * Find people by username for picking (DM, group/channel members).
 * Real humans only: AI bots are reached via the Suggested section
 * (direct DM create), test-pattern accounts never surface. An empty
 * query returns nobody without a request.
 */
export async function searchUsers(query: string): Promise<SocialUser[]> {
  const q = query.trim().toLowerCase().replace(/^@/, "");
  if (!q) return [];
  const res = await request<{ users: SocialUser[] }>(
    `/users/search?q=${encodeURIComponent(q)}`,
  );
  return (res.users ?? []).filter((u) => !u.is_bot && !isTestUsername(u.username));
}

/** Open (or create) the DM with a username, e.g. an AI bot. */
export async function createDm(username: string): Promise<string> {
  const res = await request<{ conversation_id: string }>("/conversations/dm", {
    method: "POST",
    body: { username: username.trim().toLowerCase().replace(/^@/, "") },
  });
  if (!res.conversation_id) {
    throw new SocialApiError("The server did not return a conversation. Try again.", 0, "bad_response");
  }
  return res.conversation_id;
}

async function createGroupLike(
  kind: "group" | "channel",
  title: string,
  usernames: string[],
): Promise<CreatedConversation> {
  const res = await request<CreatedConversation>(`/conversations/${kind}`, {
    method: "POST",
    body: {
      title: title.trim(),
      usernames: usernames.map((u) => u.trim().toLowerCase().replace(/^@/, "")),
    },
  });
  // Never navigate to an undefined thread: a malformed success is an
  // error the user must see, not a silent no-op.
  if (!res.conversation_id) {
    throw new SocialApiError(
      `The server did not confirm the ${kind} was created. Try again.`,
      0,
      "bad_response",
    );
  }
  return { ...res, avatar_url: realAvatarUrl(res.avatar_url) };
}

/** Create a group chat. Title 1-80 chars; usernames may be empty. */
export function createGroup(
  title: string,
  usernames: string[],
): Promise<CreatedConversation> {
  return createGroupLike("group", title, usernames);
}

/** Create a channel. Only the owner/admins can post in it. */
export function createChannel(
  title: string,
  usernames: string[],
): Promise<CreatedConversation> {
  return createGroupLike("channel", title, usernames);
}

// --- Global search ------------------------------------------------------
// GET /search?q= returns {users, posts}. Coded defensively: a backend
// without the endpoint yet (404) resolves to empty results so the
// search page can still show its demo results, labelled.


export interface SearchGroup {
  conversation_id: string;
  title: string;
  kind: "group" | "channel";
  avatar_url: string | null;
  member_count: number | null;
  /** True when this came from my own conversation list (client
   * fallback), not a server-wide group search. UI labels it. */
  mine: boolean;
}

export interface SearchHashtag {
  tag: string;
  /** Posts in the result set carrying the tag, or the server count. */
  count: number;
}

export interface SearchResults {
  users: SocialUser[];
  posts: RealPost[];
  groups: SearchGroup[];
  hashtags: SearchHashtag[];
}

type RawSearchGroup = Record<string, unknown>;

function normalizeSearchGroups(raw: unknown): SearchGroup[] | null {
  if (!Array.isArray(raw)) return null;
  return raw
    .filter((g): g is RawSearchGroup => Boolean(g) && typeof g === "object")
    .map((g) => ({
      conversation_id: String(g.conversation_id ?? g.id ?? ""),
      title: String(g.title ?? g.name ?? ""),
      kind: g.kind === "channel" ? ("channel" as const) : ("group" as const),
      avatar_url: realAvatarUrl(
        typeof g.avatar_url === "string" ? g.avatar_url : null,
      ),
      member_count:
        typeof g.member_count === "number"
          ? g.member_count
          : typeof g.members_count === "number"
            ? g.members_count
            : null,
      mine: false,
    }))
    .filter((g) => g.conversation_id && g.title);
}

function normalizeSearchHashtags(raw: unknown): SearchHashtag[] | null {
  if (!Array.isArray(raw)) return null;
  const out: SearchHashtag[] = [];
  for (const item of raw) {
    if (typeof item === "string") {
      const tag = item.replace(/^#/, "").toLowerCase();
      if (tag) out.push({ tag, count: 0 });
    } else if (item && typeof item === "object") {
      const row = item as Record<string, unknown>;
      const tag = String(row.tag ?? row.name ?? row.hashtag ?? "")
        .replace(/^#/, "")
        .toLowerCase();
      if (tag) {
        out.push({
          tag,
          count:
            typeof row.count === "number"
              ? row.count
              : typeof row.post_count === "number"
                ? row.post_count
                : typeof row.posts_count === "number"
                  ? row.posts_count
                  : 0,
        });
      }
    }
  }
  return out;
}

/** Hashtags present in the returned posts, matching the query. */
function hashtagsFromPosts(posts: RealPost[], q: string): SearchHashtag[] {
  const needle = q.replace(/^#/, "").toLowerCase();
  const counts = new Map<string, number>();
  for (const post of posts) {
    const seen = new Set<string>();
    for (const match of (post.caption ?? "").matchAll(
      /#([\p{L}\p{N}_]+)/gu,
    )) {
      const tag = match[1].toLowerCase();
      if (!tag.includes(needle) || seen.has(tag)) continue;
      seen.add(tag);
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/**
 * Client fallback for group search until /search returns groups:
 * my own groups/channels whose title matches. Labelled `mine` so
 * the UI never presents it as a server-wide directory.
 */
async function myGroupsMatching(q: string): Promise<SearchGroup[]> {
  try {
    const conversations = await realListConversations();
    const needle = q.toLowerCase();
    return conversations
      .filter(
        (c) =>
          (c.kind === "group" || c.kind === "channel") &&
          c.title &&
          c.title.toLowerCase().includes(needle),
      )
      .map((c) => ({
        conversation_id: c.conversation_id,
        title: c.title as string,
        kind: c.kind === "channel" ? ("channel" as const) : ("group" as const),
        avatar_url: c.avatar_url ?? null,
        member_count: c.member_count ?? null,
        mine: true,
      }));
  } catch {
    return [];
  }
}

export async function searchAll(query: string): Promise<SearchResults> {
  const q = query.trim().replace(/^@/, "");
  if (!q) return { users: [], posts: [], groups: [], hashtags: [] };
  try {
    const res = await request<{
      users?: SocialUser[];
      posts?: RealPost[];
      groups?: unknown;
      channels?: unknown;
      hashtags?: unknown;
      tags?: unknown;
    }>(`/search?q=${encodeURIComponent(q)}`);
    const seenUsers = new Set<string>();
    const result: SearchResults = {
      // Global search keeps bots discoverable; test throwaways go.
      users: (Array.isArray(res.users) ? res.users : [])
        .filter((u) => {
          if (isTestUsername(u.username) || seenUsers.has(u.username)) return false;
          seenUsers.add(u.username);
          return true;
        })
        // Backend sends post_count (posts + reels); UI reads
        // posts_count. Its follower_count in search is a hardcoded
        // 0, so it is deliberately not mapped.
        .map((u) => ({ ...u, posts_count: u.posts_count ?? u.post_count })),
      // Stories never appear in search results; dedupe by post id.
      posts: nonStoryPosts(Array.isArray(res.posts) ? res.posts : []),
      groups: [],
      hashtags: [],
    };
    // Groups + channels: the backend returns them as separate
    // arrays; the UI has one Groups tab whose rows already label
    // group vs channel, so merge (deduped) instead of dropping
    // channels. Honest client fallback (my groups) only when the
    // server sends neither field.
    const serverGroups = normalizeSearchGroups(res.groups);
    const serverChannels = normalizeSearchGroups(res.channels);
    if (serverGroups === null && serverChannels === null) {
      result.groups = await myGroupsMatching(q);
    } else {
      const seen = new Set<string>();
      result.groups = [...(serverGroups ?? []), ...(serverChannels ?? [])]
        .filter((g) => {
          if (seen.has(g.conversation_id)) return false;
          seen.add(g.conversation_id);
          return true;
        });
    }
    const serverTags = normalizeSearchHashtags(res.hashtags ?? res.tags);
    result.hashtags =
      serverTags && serverTags.length > 0
        ? serverTags
        : hashtagsFromPosts(result.posts, q);
    return result;
  } catch (err) {
    if (err instanceof SocialApiError && err.status === 404) {
      return { users: [], posts: [], groups: [], hashtags: [] };
    }
    throw err;
  }
}

// --- Confirmed follow state (audit-7) --------------------------------
// One session-wide record of the last server-confirmed follow state
// per username, with the moment it was confirmed. Surfaces seed
// their Follow/Following button from slow lookups (suggested people,
// profile bundles); a seed that STARTED before a toggle the user
// already made must never land afterwards and flip the button back
// on its own. Seeds therefore only apply when no newer confirmed
// state exists, and every toggle broadcasts so all mounted buttons
// for that person agree at once.
const confirmedFollow = new Map<string, { following: boolean; at: number }>();

export interface FollowChangedDetail {
  username: string;
  following: boolean;
  followers_count?: number;
}

export function recordConfirmedFollow(
  username: string,
  following: boolean,
  followersCount?: number,
): void {
  const key = username.trim().toLowerCase();
  confirmedFollow.set(key, { following, at: Date.now() });
  try {
    window.dispatchEvent(
      new CustomEvent<FollowChangedDetail>("dixlen:follow-changed", {
        detail: { username: key, following, followers_count: followersCount },
      }),
    );
  } catch {
    /* non-browser context */
  }
}

/**
 * The confirmed state for a seed lookup that began at `seedStartedAt`:
 * returns the confirmed value when a toggle landed after the lookup
 * started (the seed snapshot predates it and must be ignored), else
 * null meaning "the seed may apply".
 */
export function followSeedOverride(
  username: string,
  seedStartedAt: number,
): boolean | null {
  const confirmed = confirmedFollow.get(username.trim().toLowerCase());
  return confirmed && confirmed.at > seedStartedAt
    ? confirmed.following
    : null;
}

/** Report a real post/reel to moderation (backend reports table). */
export async function reportPost(
  username: string,
  postId: string,
  reason: string,
): Promise<{ report_id: string }> {
  const res = await request<{ report_id?: string }>(
    `/users/${encodeURIComponent(username.trim().toLowerCase())}/report`,
    { method: "POST", body: { reason, kind: "post", post_id: postId } },
  );
  return { report_id: res.report_id ?? "" };
}

/** Toggle following a real user. Defensive: surfaces the server error. */
export async function toggleFollowUser(
  username: string,
): Promise<{ following: boolean; followers_count: number }> {
  const res = await request<{ following?: boolean; followers_count?: number }>(
    `/users/${encodeURIComponent(username.trim().toLowerCase())}/follow`,
    { method: "POST", body: {} },
  );
  const result = {
    following: Boolean(res.following),
    followers_count:
      typeof res.followers_count === "number" ? res.followers_count : 0,
  };
  recordConfirmedFollow(username, result.following, result.followers_count);
  return result;
}

/**
 * Followers / following list for a profile header count tap.
 * GET /users/:username/followers|following; the payload spelling is
 * read defensively ({users}, {followers} or {following}). A backend
 * without the route yet answers 404, surfaced as code
 * "list_unavailable" so the sheet can say so honestly instead of
 * claiming the list is empty.
 */
export async function listFollowPeople(
  username: string,
  kind: "followers" | "following",
): Promise<SocialUser[]> {
  let res: {
    users?: SocialUser[];
    followers?: SocialUser[];
    following?: SocialUser[];
  };
  try {
    res = await request(
      `/users/${encodeURIComponent(username.trim().toLowerCase())}/${kind}`,
    );
  } catch (err) {
    if (err instanceof SocialApiError && err.status === 404) {
      throw new SocialApiError(
        "This list is not available on Dixlen yet.",
        404,
        "list_unavailable",
      );
    }
    throw err;
  }
  const rows = res.users ?? res[kind] ?? [];
  const seen = new Set<string>();
  return (Array.isArray(rows) ? rows : [])
    .filter((u) => {
      if (!u?.username || isTestUsername(u.username) || seen.has(u.username))
        return false;
      seen.add(u.username);
      return true;
    })
    .map((u) => ({ ...u, avatar_url: realAvatarUrl(u.avatar_url) }));
}
