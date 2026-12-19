// Settings client for the Cloudflare backend (migration 0016):
// private account, blocked list, Close Friends list, muted chats.
// Sibling of real-api.ts / posts-api.ts, same Bearer session.

import {
  REAL_API_URL,
  RealApiError,
  fetchWithRealAuth,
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
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 15_000);
  let res: Response;
  try {
    res = await fetchWithRealAuth(`${REAL_API_URL}${path}`, {
      method: options.method ?? "GET",
      headers,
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

export interface ExportDecryptSummary {
  decrypted: number;
  undecryptable: number;
}

/**
 * Decrypt the export's own E2E messages on this device, in place.
 * The server export carries ciphertext + IV, the conversation list
 * with participant usernames, and only my own messages, which is
 * exactly what the DM key derivation needs (peer username +
 * conversation id). Each encrypted message gains `decrypted_body`
 * (or null) and `decrypt_status`; the ciphertext stays untouched.
 * Messages whose peer key changed since, or whose key lives on
 * another device, stay undecryptable and are counted honestly.
 */
async function decryptExportMessages(
  data: Record<string, unknown>,
  username: string,
): Promise<ExportDecryptSummary> {
  const summary: ExportDecryptSummary = { decrypted: 0, undecryptable: 0 };
  const messages = Array.isArray(data.messages) ? data.messages : [];
  const conversations = Array.isArray(data.conversations)
    ? data.conversations
    : [];
  const peerByConversation = new Map<string, string>();
  const kindByConversation = new Map<string, string>();
  for (const raw of conversations) {
    const conv = raw as {
      id?: string;
      kind?: string;
      participants?: { username?: string }[];
    };
    if (!conv.id) continue;
    kindByConversation.set(conv.id, conv.kind ?? "");
    if (conv.kind === "saved") {
      peerByConversation.set(conv.id, username);
      continue;
    }
    const peer = (conv.participants ?? []).find(
      (p) => p.username && p.username.toLowerCase() !== username.toLowerCase(),
    )?.username;
    if (peer) peerByConversation.set(conv.id, peer);
  }
  const { dmKeyFor, decryptText } = await import("./chat-crypto");
  const keyByConversation = new Map<
    string,
    Awaited<ReturnType<typeof dmKeyFor>>
  >();
  for (const raw of messages) {
    const msg = raw as Record<string, unknown>;
    const ciphertext =
      typeof msg.ciphertext === "string"
        ? msg.ciphertext
        : msg.enc === 1 && typeof msg.body === "string"
          ? msg.body
          : null;
    if (!ciphertext) continue;
    const conversationId = String(msg.conversation_id ?? "");
    const kind = kindByConversation.get(conversationId) ?? "";
    const peer = peerByConversation.get(conversationId);
    if (!peer || (kind && kind !== "dm" && kind !== "saved")) {
      msg.decrypted_body = null;
      msg.decrypt_status = "no_peer_key";
      summary.undecryptable += 1;
      continue;
    }
    if (!keyByConversation.has(conversationId)) {
      keyByConversation.set(
        conversationId,
        await dmKeyFor(username, peer, conversationId).catch(() => null),
      );
    }
    const dm = keyByConversation.get(conversationId);
    const plain = dm
      ? await decryptText(
          dm.key,
          ciphertext,
          typeof msg.iv === "string" ? msg.iv : null,
        )
      : null;
    msg.decrypted_body = plain;
    msg.decrypt_status = plain !== null ? "decrypted_on_device" : "undecryptable_on_device";
    if (plain !== null) summary.decrypted += 1;
    else summary.undecryptable += 1;
  }
  data.decryption = {
    note: "decrypted_body was produced on the exporting device from ciphertext + iv. The server never saw the plaintext or the key. Messages marked undecryptable_on_device need the device/key that encrypted them (or a restored key backup).",
    ...summary,
  };
  return summary;
}

/** Download GET /me/export as a JSON file. Encrypted DM text is
 * ciphertext in the export; the server cannot decrypt it. With
 * `decrypt`, this device decrypts its own E2E messages locally
 * before saving (see decryptExportMessages). */
export async function downloadMyExport(
  username: string,
  options: { decrypt?: boolean } = {},
): Promise<ExportDecryptSummary | null> {
  const data = await request<Record<string, unknown>>("/me/export");
  const summary = options.decrypt
    ? await decryptExportMessages(data, username)
    : null;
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
  return summary;
}

/** Permanent account deletion. The server requires the current
 * password; a wrong password deletes nothing. */
export async function deleteMyAccount(password: string): Promise<void> {
  await request("/me", { method: "DELETE", body: { password } });
}

// --- Account audit log --------------------------------------------------
// GET /me/audit-log (backend added in parallel, audit batch B): the
// account's own security-relevant events (sign-ins, password and
// recovery-code changes, privacy changes...). Coded defensively
// like searchAll: the wrapper key and field spellings are
// normalized, and a backend without the endpoint yet (404) resolves
// to null so Settings can say "not available yet" instead of
// erroring. Other failures throw with the server message.

export interface AuditLogEntry {
  id: string;
  /** Raw action string from the server, e.g. "auth.login". */
  action: string;
  /** ms epoch, or null when the server sent no usable time. */
  at: number | null;
  detail: string | null;
  ip: string | null;
  userAgent: string | null;
}

type RawAuditEntry = Record<string, unknown>;

function auditTime(raw: RawAuditEntry): number | null {
  const value = raw.created_at ?? raw.at ?? raw.timestamp ?? raw.time;
  if (typeof value === "number" && Number.isFinite(value)) {
    // Seconds vs milliseconds: anything before ~2001 in ms is seconds.
    return value < 1_000_000_000_000 ? value * 1000 : value;
  }
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

function auditDetail(raw: RawAuditEntry): string | null {
  const value = raw.detail ?? raw.details ?? raw.description ?? raw.message;
  if (typeof value === "string" && value.trim()) return value.trim();
  const meta = raw.metadata ?? raw.meta;
  if (meta && typeof meta === "object") {
    const parts = Object.entries(meta as Record<string, unknown>)
      .filter(([, v]) => typeof v === "string" || typeof v === "number")
      .map(([k, v]) => `${k}: ${String(v)}`);
    return parts.length ? parts.join(" · ") : null;
  }
  return null;
}

/** Null = endpoint not on the backend yet; [] = no events recorded. */
export async function listMyAuditLog(
  limit = 50,
): Promise<AuditLogEntry[] | null> {
  let res: Record<string, unknown>;
  try {
    res = await request<Record<string, unknown>>(
      `/me/audit-log?limit=${limit}`,
    );
  } catch (err) {
    if (err instanceof RealApiError && err.status === 404) return null;
    throw err;
  }
  const rows = [res.entries, res.audit_log, res.events, res.log, res.items].find(
    Array.isArray,
  ) as RawAuditEntry[] | undefined;
  if (!rows) return [];
  return rows
    .filter((row) => row && typeof row === "object")
    .map((row, index) => ({
      id: String(row.id ?? `${index}`),
      action: String(row.action ?? row.event ?? row.type ?? "event"),
      at: auditTime(row),
      detail: auditDetail(row),
      ip: typeof row.ip === "string" ? row.ip : null,
      userAgent:
        typeof row.user_agent === "string"
          ? row.user_agent
          : typeof row.userAgent === "string"
            ? row.userAgent
            : null,
    }));
}

// --- Two-factor authentication (TOTP) ---------------------------------
// Backend contract:
//   GET  /auth/totp          -> { enabled, ... }
//   POST /auth/totp/enroll   { password } -> { secret, otpauth_url }
//   POST /auth/totp/verify   { code }
//   POST /auth/totp/disable  { password, code }
// Login challenge: POST /auth/login may return
// { requires_totp: true, challenge_token }, answered at
// POST /auth/login/totp { challenge_token, code } (lib/real-api.ts).

export interface TwoFactorEnrollment {
  secret: string | null;
  otpauthUrl: string | null;
  qrUrl: string | null;
  backupCodes: string[];
}

function stringField(
  obj: Record<string, unknown>,
  keys: string[],
): string | null {
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

function backupCodesOf(obj: Record<string, unknown>): string[] {
  const raw = obj.backup_codes ?? obj.backupCodes ?? obj.recovery_codes;
  return Array.isArray(raw)
    ? raw.filter((c): c is string => typeof c === "string" && Boolean(c.trim()))
    : [];
}

/** Current 2FA state; null when the server does not say. */
export async function getTwoFactorStatus(): Promise<boolean | null> {
  const res = await request<Record<string, unknown>>("/auth/totp");
  const inner =
    res.totp && typeof res.totp === "object"
      ? (res.totp as Record<string, unknown>)
      : res;
  for (const key of ["enabled", "totp_enabled", "two_factor_enabled", "active"]) {
    if (typeof inner[key] === "boolean") return inner[key] as boolean;
    if (inner[key] === 1 || inner[key] === 0) return inner[key] === 1;
  }
  return null;
}

export async function enrollTwoFactor(
  password: string,
): Promise<TwoFactorEnrollment> {
  const res = await request<Record<string, unknown>>("/auth/totp/enroll", {
    method: "POST",
    body: { password },
  });
  const inner =
    res.totp && typeof res.totp === "object"
      ? (res.totp as Record<string, unknown>)
      : res;
  return {
    secret: stringField(inner, ["secret", "totp_secret", "key"]),
    otpauthUrl: stringField(inner, ["otpauth_url", "otpauthUrl", "uri", "url"]),
    qrUrl: stringField(inner, ["qr_url", "qrUrl", "qr_code_url", "qr"]),
    backupCodes: backupCodesOf(inner),
  };
}

export async function verifyTwoFactor(
  code: string,
): Promise<{ backupCodes: string[] }> {
  const res = await request<Record<string, unknown>>("/auth/totp/verify", {
    method: "POST",
    body: { code: code.replace(/\s+/g, "") },
  });
  return { backupCodes: backupCodesOf(res) };
}

export async function disableTwoFactor(
  code: string,
  password: string,
): Promise<void> {
  await request("/auth/totp/disable", {
    method: "POST",
    body: { password, code: code.replace(/\s+/g, "") },
  });
}

/** True when an error looks like the backend has no 2FA endpoint yet. */
export function isTwoFactorUnavailable(err: unknown): boolean {
  return err instanceof RealApiError && err.status === 404;
}

// --- Privacy prefs server sync (defensive) ------------------------------
// Read receipts / presence live on this device (lib/local-prefs.ts).
// This best-effort PATCH lets a backend that adds
// /me/privacy-prefs start enforcing them account-wide; until then
// it resolves false and the UI keeps calling them device settings.

export async function syncPrivacyPrefs(prefs: {
  readReceipts: boolean;
  presence: "everyone" | "nobody";
}): Promise<boolean> {
  try {
    await request("/me/privacy-prefs", {
      method: "PATCH",
      body: {
        read_receipts: prefs.readReceipts,
        presence: prefs.presence,
        show_online: prefs.presence === "everyone",
      },
    });
    return true;
  } catch {
    return false;
  }
}

// --- Account settings + Your activity (migration 0036) ----------------
export type AccountSettings = Record<string, unknown> & {
  comments_audience: string;
  mentions_audience: string;
  direct_messages: string;
  story_replies: string;
  reuse_content: boolean;
  downloads: boolean;
  following_list_visibility: string;
  liked_videos_visibility: string;
  profile_viewers: boolean;
  display_profile_on_share: boolean;
  contacts_sync: boolean;
  location_sharing: boolean;
  default_audience: string;
  like_share_counts: boolean;
  hide_story_from: string[];
  limit_interactions: string;
  sensitive_content: string;
  default_feed: string;
  chronological_feed: boolean;
  explore_personalized: boolean;
  daily_limit_minutes: number;
  break_reminder_minutes: number;
  quiet_hours: boolean;
  chat_enter_to_send: boolean;
  chat_message_preview: boolean;
  notification_sound: boolean;
  notification_badge: boolean;
  media_auto_download: string;
  captions_enabled: boolean;
  caption_size: string;
  external_link_warning: boolean;
};

export async function getAccountSettings(): Promise<AccountSettings> {
  const res = await request<{ settings: AccountSettings }>("/me/settings");
  return res.settings;
}

export async function setAccountSettings(
  patch: Record<string, unknown>,
): Promise<AccountSettings> {
  const res = await request<{ settings: AccountSettings }>("/me/settings", {
    method: "PATCH",
    body: patch,
  });
  return res.settings;
}

export interface ActivityItem {
  id: string;
  type: string;
  title: string;
  subtitle?: string;
  username?: string;
  media_url?: string | null;
  created_at: number;
  post_id?: string;
  conversation_id?: string;
  rating?: number;
  post?: {
    id: string;
    kind: string;
    caption?: string;
    media_url?: string | null;
    poster_url?: string | null;
    author?: { username?: string };
  };
}

export async function getActivity(kind: string): Promise<ActivityItem[]> {
  const res = await request<{ items: ActivityItem[] }>(
    `/me/activity/${encodeURIComponent(kind)}?limit=100`,
  );
  return (res.items ?? []).map((item) => ({
    ...item,
    media_url: realAvatarUrl(item.media_url),
    post: item.post
      ? {
          ...item.post,
          media_url: realAvatarUrl(item.post.media_url),
          poster_url: realAvatarUrl(item.post.poster_url),
        }
      : undefined,
  }));
}

export async function archivePost(id: string, archived: boolean) {
  return request(`/posts/${encodeURIComponent(id)}/archive`, {
    method: "POST",
    body: { archived },
  });
}
export async function restorePost(id: string) {
  return request(`/posts/${encodeURIComponent(id)}/restore`, { method: "POST", body: {} });
}
export async function permanentlyDeletePost(id: string) {
  return request(`/posts/${encodeURIComponent(id)}?permanent=1`, { method: "DELETE" });
}
export async function setContentFeedback(
  id: string,
  signal: "interested" | "not_interested" | null,
) {
  return request(`/posts/${encodeURIComponent(id)}/feedback`, {
    method: "POST",
    body: { signal },
  });
}
export async function listRestricted(): Promise<SettingsUser[]> {
  const res = await request<{ restricted: SettingsUser[] }>("/me/restricted");
  return (res.restricted ?? []).map(withAvatar);
}
export async function setRestricted(username: string, restricted: boolean) {
  return request("/me/restricted", {
    method: restricted ? "POST" : "DELETE",
    body: { username: username.trim().toLowerCase().replace(/^@/, "") },
  });
}
export async function sendSupportFeedback(
  kind: "question" | "feedback" | "problem",
  body: string,
) {
  return request("/me/support-feedback", { method: "POST", body: { kind, body } });
}
export async function saveReview(username: string, rating: number, body: string) {
  return request("/me/reviews", {
    method: "POST",
    body: { username: username.trim().toLowerCase().replace(/^@/, ""), rating, body },
  });
}
export async function deleteReview(id: string) {
  return request(`/me/reviews/${encodeURIComponent(id)}`, { method: "DELETE" });
}
