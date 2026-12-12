// Social-graph client for the Cloudflare test backend: contacts,
// people search, and creating DMs / groups / channels.
//
// Sibling of lib/real-api.ts (auth + DM history + sockets). It reuses
// that file's base URL and token storage so there is exactly one
// session definition; this file only adds the endpoints the New
// Message sheet needs. Everything here requires a real account —
// callers check hasRealSession() first and show the demo note instead
// of firing requests that can only 401.

import { REAL_API_URL, getRealToken } from "./real-api";

export interface SocialUser {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  is_bot: boolean;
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
  try {
    res = await fetch(`${REAL_API_URL}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new SocialApiError(
      "Could not reach the Dixlen server. Check your connection and try again.",
      0,
      "network",
    );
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
 * Find people by username (the backend matches usernames, bots
 * first). An empty query returns nobody without a request.
 */
export async function searchUsers(query: string): Promise<SocialUser[]> {
  const q = query.trim().toLowerCase().replace(/^@/, "");
  if (!q) return [];
  const res = await request<{ users: SocialUser[] }>(
    `/users/search?q=${encodeURIComponent(q)}`,
  );
  return res.users ?? [];
}

/** Open (or create) the DM with a username, e.g. an AI bot. */
export async function createDm(username: string): Promise<string> {
  const res = await request<{ conversation_id: string }>("/conversations/dm", {
    method: "POST",
    body: { username: username.trim().toLowerCase().replace(/^@/, "") },
  });
  return res.conversation_id;
}

async function createGroupLike(
  kind: "group" | "channel",
  title: string,
  usernames: string[],
): Promise<CreatedConversation> {
  return request<CreatedConversation>(`/conversations/${kind}`, {
    method: "POST",
    body: {
      title: title.trim(),
      usernames: usernames.map((u) => u.trim().toLowerCase().replace(/^@/, "")),
    },
  });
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
