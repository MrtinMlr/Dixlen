// Settings client for the Cloudflare backend (migration 0016):
// private account, blocked list, Close Friends list, muted chats.
// Sibling of real-api.ts / posts-api.ts, same Bearer session.

import {
  REAL_API_URL,
  RealApiError,
  getRealToken,
  realAvatarUrl,
  realMuteConversation,
  type RealUser,
} from "./real-api";

export interface SettingsUser extends RealUser {
  bio?: string;
  is_private?: boolean;
  blocked_at?: number;
  added_at?: number;
}

export interface MutedChat {
  conversation_id: string;
  kind: string;
  title: string | null;
  avatar_url: string | null;
  other_username: string | null;
  other_display_name: string | null;
  other_avatar_url: string | null;
  other_is_bot: boolean;
  muted: boolean;
}

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const token = getRealToken();
  if (token) headers["Authorization"] = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(`${REAL_API_URL}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new RealApiError(
      "Could not reach the Dixlen server. Check your connection and try again.",
      0,
      "network",
    );
  }
  const data = (await res.json().catch(() => ({}))) as {
    error?: { code?: string; message?: string };
  } & T;
  if (!res.ok) {
    throw new RealApiError(
      data.error?.message ?? `Request failed (${res.status})`,
      res.status,
      data.error?.code ?? "",
    );
  }
  return data;
}

function withAvatar<T extends { avatar_url?: string | null }>(user: T): T {
  return { ...user, avatar_url: realAvatarUrl(user.avatar_url) };
}

/** Current privacy from GET /me (user.is_private). */
export async function getMyPrivacy(): Promise<boolean> {
  const res = await request<{ user: SettingsUser }>("/me");
  return Boolean(res.user.is_private);
}

export async function setMyPrivacy(isPrivate: boolean): Promise<boolean> {
  const res = await request<{ user: SettingsUser }>("/me", {
    method: "PATCH",
    body: { is_private: isPrivate },
  });
  return Boolean(res.user.is_private);
}

export async function listBlocked(): Promise<SettingsUser[]> {
  const res = await request<{ blocked: SettingsUser[] }>("/me/blocked");
  return (res.blocked ?? []).map(withAvatar);
}

export async function unblockUser(username: string): Promise<void> {
  await request(`/me/blocked/${encodeURIComponent(username.toLowerCase())}`, {
    method: "DELETE",
  });
}

export async function listCloseFriends(): Promise<SettingsUser[]> {
  const res = await request<{ close_friends: SettingsUser[] }>(
    "/me/close-friends",
  );
  return (res.close_friends ?? []).map(withAvatar);
}

export async function addCloseFriend(username: string): Promise<SettingsUser> {
  const res = await request<{ user: SettingsUser }>("/me/close-friends", {
    method: "POST",
    body: { username: username.trim().toLowerCase().replace(/^@/, "") },
  });
  return withAvatar(res.user);
}

export async function removeCloseFriend(username: string): Promise<void> {
  await request("/me/close-friends", {
    method: "DELETE",
    body: { username: username.trim().toLowerCase().replace(/^@/, "") },
  });
}

export async function listMutedChats(): Promise<MutedChat[]> {
  const res = await request<{ muted_chats: MutedChat[] }>("/me/muted-chats");
  return (res.muted_chats ?? []).map((chat) => ({
    ...chat,
    avatar_url: realAvatarUrl(chat.avatar_url),
    other_avatar_url: realAvatarUrl(chat.other_avatar_url),
  }));
}

export async function unmuteChat(conversationId: string): Promise<void> {
  await realMuteConversation(conversationId, false);
}

// --- Notification preferences -----------------------------------------
// GET/PATCH /me/notification-prefs {likes, comments, follows,
// messages}: which in-app notification types the server creates
// for me. The response may wrap the object (prefs /
// notification_prefs) or return it bare; values may be booleans
// or 0/1 — normalize both so the switches never guess.

export interface NotificationPrefs {
  likes: boolean;
  comments: boolean;
  follows: boolean;
  messages: boolean;
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  likes: true,
  comments: true,
  follows: true,
  messages: true,
};

type RawPrefs = Partial<Record<keyof NotificationPrefs, boolean | number>>;

function normalizePrefs(raw: unknown): NotificationPrefs {
  const obj = (raw ?? {}) as {
    prefs?: RawPrefs;
    notification_prefs?: RawPrefs;
  } & RawPrefs;
  const source: RawPrefs = obj.prefs ?? obj.notification_prefs ?? obj;
  const pick = (key: keyof NotificationPrefs) =>
    source[key] === undefined
      ? DEFAULT_NOTIFICATION_PREFS[key]
      : Boolean(source[key]);
  return {
    likes: pick("likes"),
    comments: pick("comments"),
    follows: pick("follows"),
    messages: pick("messages"),
  };
}

export async function getNotificationPrefs(): Promise<NotificationPrefs> {
  return normalizePrefs(await request<unknown>("/me/notification-prefs"));
}

export async function setNotificationPrefs(
  patch: Partial<NotificationPrefs>,
): Promise<NotificationPrefs> {
  return normalizePrefs(
    await request<unknown>("/me/notification-prefs", {
      method: "PATCH",
      body: patch,
    }),
  );
}

// --- Invites, data export, account deletion ---------------------------
// GET /me/invites, GET /me/export, DELETE /me {password}.
// Invite link is the public register page with ?ref=<username>;
// lib/real-api.ts realRegister() reads that param and passes it to
// the server, which stores it as invited_by (attribution only).

export interface MyInvites {
  invite_count: number;
  invite_link: string;
  ref: string;
  invited: SettingsUser[];
}

export function inviteLinkFor(username: string): string {
  return `https://mrtinmlr.github.io/Dixlen/register/?ref=${encodeURIComponent(username)}`;
}

export async function getMyInvites(): Promise<MyInvites> {
  const res = await request<{
    invite_count?: number;
    count?: number;
    invite_link?: string;
    ref?: string;
    invited?: SettingsUser[];
  }>("/me/invites");
  return {
    invite_count: res.invite_count ?? res.count ?? 0,
    invite_link: res.invite_link ?? "",
    ref: res.ref ?? "",
    invited: (res.invited ?? []).map(withAvatar),
  };
}

/** Download GET /me/export as a JSON file. Encrypted DM text is
 * ciphertext in the export; the server cannot decrypt it. */
export async function downloadMyExport(username: string): Promise<void> {
  const data = await request<Record<string, unknown>>("/me/export");
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = `dixlen-export-${username}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/** Permanent account deletion. The server requires the current
 * password; a wrong password deletes nothing. */
export async function deleteMyAccount(password: string): Promise<void> {
  await request("/me", { method: "DELETE", body: { password } });
}
