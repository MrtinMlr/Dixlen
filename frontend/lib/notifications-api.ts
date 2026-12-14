// Real notifications client for the Cloudflare backend
// (backend-cloudflare migration 0011): likes, new followers,
// reposts and DM messages, newest first. Sibling of
// lib/social-api.ts; same real-account session and base URL.
// Comment rows (migration 0015) carry comment_id + a body excerpt.
//
// Marking read dispatches "dixlen:notifications-read" on window so
// every useUnread() badge instance refreshes immediately instead of
// waiting for the next navigation.

import { REAL_API_URL, fetchWithRealAuth, getRealToken, realAvatarUrl } from "./real-api";
import { SocialApiError } from "./social-api";

export type RealNotificationType = "like" | "follow" | "repost" | "message" | "comment";

export interface RealNotification {
  id: string;
  type: RealNotificationType | string;
  actor: {
    id: string;
    username: string;
    display_name: string | null;
    avatar_url: string | null;
    is_bot: boolean;
  };
  post_id: string | null;
  conversation_id: string | null;
  comment_id?: string | null;
  /** Comment excerpt for type=comment rows; null otherwise. */
  comment?: { id: string; body: string } | null;
  /** Thumbnail snapshot for like/repost rows; null otherwise. */
  post: {
    id: string;
    kind: string;
    caption: string;
    media_url: string | null;
    media_type: string | null;
  } | null;
  is_read: boolean;
  read_at: number | null;
  /** Epoch ms, like every other backend timestamp. */
  created_at: number;
}

export interface NotificationsPage {
  notifications: RealNotification[];
  unread_count: number;
}

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const token = getRealToken();
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 20_000);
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
    error?: { code?: string; message?: string };
  } & T;
  if (!res.ok) {
    throw new SocialApiError(
      data.error?.message ?? `Request failed (${res.status})`,
      res.status,
      data.error?.code ?? "",
    );
  }
  return data;
}

function normalize(n: RealNotification): RealNotification {
  return {
    ...n,
    actor: { ...n.actor, avatar_url: realAvatarUrl(n.actor?.avatar_url) },
    post: n.post
      ? { ...n.post, media_url: realAvatarUrl(n.post.media_url) }
      : null,
  };
}

/** One page of my notifications, newest first, plus the unread total. */
export async function listNotifications(
  limit = 30,
  offset = 0,
): Promise<NotificationsPage> {
  const res = await request<Partial<NotificationsPage>>(
    `/notifications?limit=${limit}&offset=${offset}`,
  );
  return {
    notifications: (Array.isArray(res.notifications) ? res.notifications : []).map(normalize),
    unread_count: typeof res.unread_count === "number" ? res.unread_count : 0,
  };
}

/** Cheap badge poll: just the unread total. */
export async function notificationsUnreadCount(): Promise<number> {
  const res = await request<{ unread_count?: number }>("/notifications/unread-count");
  return typeof res.unread_count === "number" ? res.unread_count : 0;
}

function announceRead() {
  try {
    window.dispatchEvent(new CustomEvent("dixlen:notifications-read"));
  } catch {
    /* non-browser context */
  }
}

/** Mark specific notifications read; returns the new unread total. */
export async function markNotificationsRead(ids: string[]): Promise<number> {
  if (ids.length === 0) return notificationsUnreadCount();
  const res = await request<{ unread_count?: number }>("/notifications/read", {
    method: "POST",
    body: { ids },
  });
  announceRead();
  return typeof res.unread_count === "number" ? res.unread_count : 0;
}

/** Mark everything read; returns the new unread total (0). */
export async function markAllNotificationsRead(): Promise<number> {
  const res = await request<{ unread_count?: number }>("/notifications/read", {
    method: "POST",
    body: { all: true },
  });
  announceRead();
  return typeof res.unread_count === "number" ? res.unread_count : 0;
}
