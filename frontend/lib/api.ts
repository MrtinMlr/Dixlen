// Dixlen API client + shared types.
// API base: NEXT_PUBLIC_API_URL when set, otherwise the /api proxy on this
// same server (see rewrites in next.config.ts) — so the browser never needs
// a second public URL for the API.
//
// DEMO MODE (NEXT_PUBLIC_DEMO=1, static GitHub Pages preview): request()
// answers from lib/demo-data.ts instead of the network — see mockRequest().
// The real API never returns `media`/`poll`; those fields only exist on
// demo posts, so PostCard renders them only when present.
import { IS_DEMO, mockRequest } from "./demo-data";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "/api";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export interface AuthorView {
  id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  // Demo-only: the theme's post header shows the author's level badge,
  // a verified tick and a "Pro Member" pill. The real API sends no
  // points/verified/pro yet, so these are set by demoAuthor() only.
  points?: number;
  verified?: boolean;
  pro?: boolean;
}

export type ActivityKind =
  | "status"
  | "video"
  | "photo"
  | "media"
  | "share"
  | "friendship"
  | "new_group"
  | "joined_group"
  | "forum_topic"
  | "forum_reply";

export interface PostView {
  id: string;
  author: AuthorView;
  group_id: string | null;
  body: string;
  image_url: string | null;
  visibility: string;
  reaction_counts: Record<string, number>;
  my_reaction: string | null;
  comments_count: number;
  created_at: string;
  // Demo-only activity type + target (the theme's feed shows forum
  // replies, group joins, shares, friendships — not just status posts).
  // PostCard derives the action sentence from these; unset = status.
  activity_kind?: ActivityKind;
  activity_target?: string | null;
  activity_target_href?: string | null;
  shares_count?: number;
  // Demo-only rich media (video/GIF/photo tile). The real API never
  // sends these; PostCard renders the tile only when present.
  media?: {
    kind: "video" | "gif" | "photo";
    title: string;
    url?: string | null;
  } | null;
  // Demo-only poll. Same rule: rendered only when present.
  poll?: {
    question: string;
    options: { label: string; votes: number }[];
    ends_at: string;
  } | null;
}

export interface CommentView {
  id: string;
  post_id: string;
  parent_id: string | null;
  author: AuthorView;
  body: string;
  created_at: string;
}

export interface ProfileView {
  id: string;
  username: string;
  display_name: string | null;
  bio: string | null;
  avatar_url: string | null;
  cover_url: string | null;
  location: string | null;
  website: string | null;
  points: number;
  followers_count: number;
  following_count: number;
  posts_count: number;
  // Demo-only: the theme's profile shows a visits count (5.7K for
  // Marina). The real API has no visits column yet.
  visits?: number;
  created_at: string;
}

export interface MeView extends ProfileView {
  email: string;
}

export interface AuthUser {
  id: string;
  username: string;
  email: string;
}

export interface FeedResponse {
  posts: PostView[];
  next_before: string | null;
  next_before_id: string | null;
}

export interface PostDetailResponse {
  post: PostView;
  comments: CommentView[];
}

export interface ReactionResponse {
  post_id: string;
  my_reaction: string;
  reaction_counts: Record<string, number>;
}

// ---------------------------------------------------------------------
// Groups
// ---------------------------------------------------------------------

export interface GroupView {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  tag?: string | null;
  cover_url: string | null;
  visibility: string;
  // Owner is an object in one backend shape, flat fields in the other.
  owner?: AuthorView;
  owner_id?: string;
  owner_username?: string;
  members_count: number;
  member_count?: number;
  posts_count?: number;
  // Demo-only: the theme's group card shows a visits count.
  visits?: number;
  is_member: boolean;
  my_role?: string | null;
  created_at: string;
}

export interface GroupMemberView {
  profile: ProfileView;
  role: string;
}

export interface GroupMembershipResponse {
  is_member: boolean;
  members_count: number;
}

// ---------------------------------------------------------------------
// Follows
// ---------------------------------------------------------------------

export interface FollowingResponse {
  following: boolean;
}

export interface FollowResponse {
  following: boolean;
  followers_count: number;
}

// ---------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------

export interface NotificationView {
  id: string;
  // One backend shape uses `type` + `actor` + `ref_*` + `preview`;
  // the other uses `kind` + flat actor fields + `body` + links.
  type?: string;
  kind?: string;
  actor?: AuthorView | null;
  actor_username?: string | null;
  actor_display_name?: string | null;
  actor_avatar_url?: string | null;
  ref_type?: string | null;
  ref_id?: string | null;
  post_id?: string | null;
  group_slug?: string | null;
  preview?: string | null;
  body?: string;
  is_read: boolean;
  created_at: string;
}

export interface NotificationsResponse {
  notifications: NotificationView[];
  unread_count: number;
}

// ---------------------------------------------------------------------
// Conversations / messages
// ---------------------------------------------------------------------

export interface ConversationView {
  id: string;
  other_user: AuthorView;
  last_message?: {
    body: string;
    sender_id: string;
    created_at: string;
  } | null;
  last_body?: string | null;
  last_at?: string | null;
  unread_count: number;
  updated_at?: string;
  created_at?: string;
}

export interface MessageView {
  id: string;
  conversation_id: string;
  sender_id?: string;
  // One backend shape uses `sender`, the other `author`.
  sender?: AuthorView;
  author?: AuthorView;
  body: string;
  created_at: string;
  // Demo-only: channel posts carry a view count (Telegram-style).
  views?: number;
}

// ---------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------

export interface SearchResponse {
  users: ProfileView[];
  groups: GroupView[];
  posts: PostView[];
}

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown; token?: string | null } = {},
): Promise<T> {
  // Demo mode: no network — the mock world in lib/demo-data.ts answers.
  // IS_DEMO is inlined at build time, so this branch is eliminated from
  // the normal build entirely.
  if (IS_DEMO) return (await mockRequest(path, options)) as T;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (options.token) headers["Authorization"] = `Bearer ${options.token}`;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 15_000);
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    const timedOut = err instanceof DOMException && err.name === "AbortError";
    throw new ApiError(
      timedOut
        ? "The Dixlen server took too long to answer. Try again."
        : "Could not reach the Dixlen server. Check your connection and try again.",
      0,
    );
  } finally {
    window.clearTimeout(timer);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      typeof data?.error === "string"
        ? data.error
        : `Request failed (${res.status})`,
      res.status,
    );
  }
  return data as T;
}

export const api = {
  register: (body: {
    username: string; email: string; password: string; age_confirmed: boolean;
  }) =>
    request<{ user: AuthUser; recovery_code?: string }>("/auth/register", {
      method: "POST",
      body,
    }),
  login: (body: { login: string; password: string; totp_code?: string }) =>
    request<{
      token?: string;
      refresh_token?: string;
      expires_in?: number;
      user?: AuthUser;
      requires_totp?: boolean;
      challenge_token?: string;
    }>("/auth/login", {
      method: "POST",
      body,
    }),
  loginTotp: (body: { challenge_token: string; code: string }) =>
    request<{
      token: string;
      refresh_token?: string;
      expires_in?: number;
      user: AuthUser;
    }>("/auth/login/totp", {
      method: "POST",
      body,
    }),
  resetPassword: (body: {
    username: string;
    recovery_code: string;
    new_password: string;
  }) =>
    request<{ recovery_code: string }>("/auth/reset-password", {
      method: "POST",
      body,
    }),
  newRecoveryCode: (token: string) =>
    request<{ recovery_code: string }>("/auth/recovery-code", {
      method: "POST",
      token,
      body: {},
    }),
  me: (token: string) => request<MeView>("/me", { token }),
  profile: (username: string) =>
    request<ProfileView>(`/profiles/${encodeURIComponent(username)}`),
  updateProfile: (
    token: string,
    body: Partial<{
      display_name: string;
      bio: string;
      avatar_url: string;
      cover_url: string;
      location: string;
      website: string;
    }>,
  ) => request<ProfileView>("/me/profile", { method: "PATCH", body, token }),
  createPost: (
    token: string,
    body: { body: string; image_url?: string; group_id?: string },
  ) => request<PostView>("/posts", { method: "POST", body, token }),
  feed: (
    token: string | null,
    cursor?: { before: string; before_id: string },
  ) => {
    const q = new URLSearchParams({ limit: "20" });
    if (cursor) {
      q.set("before", cursor.before);
      q.set("before_id", cursor.before_id);
    }
    return request<FeedResponse>(`/feed?${q.toString()}`, { token });
  },
  post: (id: string, token: string | null) =>
    request<PostDetailResponse>(`/posts/${id}`, { token }),
  react: (token: string, postId: string, reaction: string) =>
    request<ReactionResponse>(`/posts/${postId}/reactions`, {
      method: "POST",
      body: { reaction },
      token,
    }),
  comment: (
    token: string,
    postId: string,
    body: { body: string; parent_id?: string },
  ) =>
    request<CommentView>(`/posts/${postId}/comments`, {
      method: "POST",
      body,
      token,
    }),
  // -- Friends ---------------------------------------------------------
  // There is no friend-request system in the API yet: "friends" on
  // Dixlen are the people you follow. The Friends page lists following
  // + followers from these two endpoints.
  followingList: (token: string) =>
    request<{ following: ProfileView[] }>("/me/following", { token }),
  followersList: (token: string) =>
    request<{ followers: ProfileView[] }>("/me/followers", { token }),
  // -- Follows ---------------------------------------------------------
  follow: (token: string, username: string) =>
    request<{ following: boolean; followers_count: number }>(
      `/follows/${encodeURIComponent(username)}`,
      { method: "POST", token },
    ),
  unfollow: (token: string, username: string) =>
    request<{ following: boolean }>(
      `/follows/${encodeURIComponent(username)}`,
      { method: "DELETE", token },
    ),
  followStatus: (token: string | null, username: string) =>
    request<{ following: boolean }>(
      `/me/following/${encodeURIComponent(username)}`,
      { token },
    ),
  // -- Members ---------------------------------------------------------
  members: (
    token: string | null,
    limit = 24,
    offset = 0,
    q?: string,
  ) => {
    const qs = new URLSearchParams({
      limit: String(limit),
      offset: String(offset),
    });
    if (q) qs.set("q", q);
    return request<{ members: ProfileView[]; total: number }>(
      `/members?${qs.toString()}`,
      { token },
    );
  },
  // -- Groups ----------------------------------------------------------
  groups: (
    token: string | null,
    opts?: {
      limit?: number;
      offset?: number;
      q?: string;
      sort?: "new" | "members" | "az";
    },
  ) => {
    const q = new URLSearchParams({
      limit: String(opts?.limit ?? 24),
      offset: String(opts?.offset ?? 0),
    });
    if (opts?.q) q.set("q", opts.q);
    if (opts?.sort) q.set("sort", opts.sort);
    return request<{ groups: GroupView[] }>(`/groups?${q.toString()}`, {
      token,
    });
  },
  group: (token: string | null, slug: string) =>
    request<GroupView>(`/groups/${encodeURIComponent(slug)}`, { token }),
  createGroup: (
    token: string,
    body: {
      name: string;
      description?: string;
      tag?: string;
      visibility?: string;
    },
  ) => request<GroupView>("/groups", { method: "POST", body, token }),
  joinGroup: (token: string, slug: string) =>
    request<GroupMembershipResponse>(
      `/groups/${encodeURIComponent(slug)}/join`,
      { method: "POST", token },
    ),
  leaveGroup: (token: string, slug: string) =>
    request<GroupMembershipResponse>(
      `/groups/${encodeURIComponent(slug)}/join`,
      { method: "DELETE", token },
    ),
  groupMembers: (token: string | null, slug: string) =>
    request<{ members: GroupMemberView[] }>(
      `/groups/${encodeURIComponent(slug)}/members`,
      { token },
    ),
  // -- Forum topics (demo only for now — the Rust API has no forum
  // endpoints yet, so the real app gets a 404 and hides the section).
  groupTopics: (token: string | null, slug: string) =>
    request<{
      topics: { id: string; title: string; author: string; replies: number; created_at: string }[];
    }>(`/groups/${encodeURIComponent(slug)}/topics`, { token }),
  groupPosts: (
    token: string | null,
    slug: string,
    cursor?: { before: string; before_id: string },
  ) => {
    const q = new URLSearchParams({ limit: "20" });
    if (cursor) {
      q.set("before", cursor.before);
      q.set("before_id", cursor.before_id);
    }
    return request<FeedResponse>(
      `/groups/${encodeURIComponent(slug)}/feed?${q.toString()}`,
      { token },
    );
  },
  // Post into a group via POST /posts with group_id (the group route
  // has no post endpoint — the contract backend posts by group id).
  createGroupPost: (
    token: string,
    groupId: string,
    body: { body: string; image_url?: string },
  ) =>
    request<PostView>("/posts", {
      method: "POST",
      body: { ...body, group_id: groupId },
      token,
    }),
  // -- Messages --------------------------------------------------------
  conversations: (token: string) =>
    request<{ conversations: ConversationView[] }>("/conversations", {
      token,
    }),
  startConversation: (token: string, username: string) =>
    request<ConversationView>("/conversations", {
      method: "POST",
      body: { username },
      token,
    }),
  messages: (token: string, id: string, limit = 50, before?: string) => {
    const q = new URLSearchParams({ limit: String(limit) });
    if (before) q.set("before", before);
    return request<{ messages: MessageView[] }>(
      `/conversations/${encodeURIComponent(id)}/messages?${q.toString()}`,
      { token },
    );
  },
  sendMessage: (token: string, id: string, body: string) =>
    request<MessageView>(`/conversations/${encodeURIComponent(id)}/messages`, {
      method: "POST",
      body: { body },
      token,
    }),
  // -- Notifications ---------------------------------------------------
  notifications: (token: string, limit = 30, offset = 0) =>
    request<{ notifications: NotificationView[]; unread_count: number }>(
      `/notifications?limit=${limit}&offset=${offset}`,
      { token },
    ),
  readNotification: (token: string, id: string) =>
    request<{ ok: boolean }>(`/notifications/${id}/read`, {
      method: "POST",
      token,
    }),
  readAllNotifications: (token: string) =>
    request<{ ok: boolean }>("/notifications/read-all", {
      method: "POST",
      token,
    }),
  // -- Search ----------------------------------------------------------
  search: (
    token: string | null,
    q: string,
    type: "all" | "users" | "posts" | "groups" = "all",
    limit = 10,
  ) =>
    request<SearchResponse>(
      `/search?q=${encodeURIComponent(q)}&type=${type}&limit=${limit}`,
      { token },
    ),
  // -- Contract aliases ------------------------------------------------
  // Short names matching the task contract; each delegates to the method
  // above (same endpoint). The backend returns flat objects, so no
  // envelope unwrapping is needed.
  listGroups: (
    token: string | null,
    opts: { q?: string; sort?: "new" | "members" | "az" } = {},
  ) => api.groups(token, { q: opts.q, sort: opts.sort }),
  getGroup: (slug: string, token: string | null) => api.group(token, slug),
  getGroupWithMembers: async (token: string | null, slug: string) => {
    const [group, members] = await Promise.all([
      api.group(token, slug),
      api.groupMembers(token, slug),
    ]);
    return { group, members: members.members };
  },
  groupFeed: (slug: string, token: string | null, limit = 20) =>
    api.groupPosts(token, slug),
  listMembers: (opts: { q?: string; limit?: number; offset?: number } = {}) =>
    api.members(null, opts.limit ?? 20, opts.offset ?? 0, opts.q),
  getFollowing: async (token: string, username: string) => {
    const s = await api.followStatus(token, username);
    return { following: s.following };
  },
  listNotifications: (token: string, limit = 20) =>
    api.notifications(token, limit, 0),
  markNotificationRead: (token: string, id: string) =>
    api.readNotification(token, id),
  markAllNotificationsRead: (token: string) =>
    api.readAllNotifications(token),
  listConversations: (token: string) => api.conversations(token),
  createConversation: (token: string, username: string) =>
    api.startConversation(token, username),
  listMessages: (token: string, id: string, limit = 50) =>
    api.messages(token, id, limit),
  searchAll: (q: string) => api.search(null, q, "all", 5),
};

// ---------------------------------------------------------------------
// Small formatting helpers
// ---------------------------------------------------------------------

export function timeAgo(iso: string): string {
  const then = new Date(iso).getTime();
  const diff = Date.now() - then;
  const min = Math.floor(diff / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min}m ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function displayNameOf(
  author: AuthorView,
): { name: string; handle: string } {
  return {
    name: author.display_name ?? author.username,
    handle: `@${author.username}`,
  };
}

// The template's compact count: 5700 -> "5.7K", 930 -> "930".
export function fmtK(n: number): string {
  if (n < 1000) return String(n);
  const v = (n / 1000).toFixed(1).replace(/\.0$/, "");
  return `${v}K`;
}

// ---------------------------------------------------------------------
// Normalizers for the two backend shapes the client accepts (flat vs
// wrapped). Pages use these instead of reading the raw fields.
// ---------------------------------------------------------------------

export function groupMembersCount(g: GroupView): number {
  return g.members_count ?? g.member_count ?? 0;
}

export function groupOwnerName(g: GroupView): string {
  return g.owner_username ?? g.owner?.username ?? "";
}

export function groupPostsCount(g: GroupView): number {
  return g.posts_count ?? 0;
}

export function notificationActor(n: NotificationView): AuthorView | null {
  if (n.actor) return n.actor;
  if (!n.actor_username) return null;
  return {
    id: n.actor_username,
    username: n.actor_username,
    display_name: n.actor_display_name ?? null,
    avatar_url: n.actor_avatar_url ?? null,
  };
}

export function notificationBody(n: NotificationView): string {
  return n.body ?? n.preview ?? "";
}

export function notificationTarget(n: NotificationView): string | null {
  if (n.post_id) return `/posts/${n.post_id}`;
  // Groups live inside chat now — a group notification opens its chat.
  if (n.group_slug) return `/groups/${n.group_slug}`;
  if (n.ref_type === "post" && n.ref_id) return `/posts/${n.ref_id}`;
  if (n.ref_type === "group" && n.ref_id) return `/groups/${n.ref_id}`;
  return null;
}

export function messageAuthor(m: MessageView): AuthorView {
  return m.author ?? m.sender!;
}

export function conversationLastBody(c: ConversationView): string | null {
  return c.last_body ?? c.last_message?.body ?? null;
}

export function conversationLastAt(c: ConversationView): string | null {
  return c.last_at ?? c.last_message?.created_at ?? c.updated_at ?? c.created_at ?? null;
}
