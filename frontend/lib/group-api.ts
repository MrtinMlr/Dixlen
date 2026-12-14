// Group/channel membership + message hide-for-me client.
//
// These endpoints are not in lib/real-api.ts (that file is owned by
// another workstream), so they live here using the same request
// pattern as lib/notifications-api.ts: real-account bearer token,
// JSON, 20s timeout, server error message surfaced verbatim.

import { REAL_API_URL, RealApiError, fetchWithRealAuth, getRealToken, realAvatarUrl } from "./real-api";

export interface ConversationParticipant {
  user_id: string | null;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  /** "owner" | "admin" | "member" | "subscriber" … as the server sends it. */
  role: string | null;
  is_bot: boolean;
  /** True for the signed-in user when the server marks it. */
  is_self: boolean;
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
    throw new RealApiError(
      serverMessage || `Request failed (${res.status})`,
      res.status,
      typeof data.error === "object" ? (data.error?.code ?? "") : "",
    );
  }
  return data;
}

const convPath = (id: string) => `/conversations/${encodeURIComponent(id)}`;

type RawParticipant = Partial<ConversationParticipant> & {
  id?: string | null;
  user?: {
    id?: string | null;
    username?: string | null;
    display_name?: string | null;
    avatar_url?: string | null;
    is_bot?: boolean | null;
  } | null;
};

function normalizeParticipant(raw: RawParticipant): ConversationParticipant | null {
  const username = raw.username ?? raw.user?.username ?? "";
  if (!username) return null;
  return {
    user_id: raw.user_id ?? raw.id ?? raw.user?.id ?? null,
    username,
    display_name: raw.display_name ?? raw.user?.display_name ?? null,
    avatar_url: realAvatarUrl(raw.avatar_url ?? raw.user?.avatar_url),
    role: raw.role ?? null,
    is_bot: Boolean(raw.is_bot ?? raw.user?.is_bot),
    is_self: Boolean(raw.is_self),
  };
}

function participantsFrom(data: unknown): ConversationParticipant[] | null {
  const rows = Array.isArray(data)
    ? data
    : ((data as { participants?: unknown; members?: unknown })?.participants ??
      (data as { members?: unknown })?.members);
  if (!Array.isArray(rows)) return null;
  return rows
    .map((r) => normalizeParticipant(r as RawParticipant))
    .filter((p): p is ConversationParticipant => p !== null);
}

/**
 * Members of a group/channel. `q` filters server-side and includes
 * bot members (backend contract), so search results are the server's,
 * not a client-side guess over a partial list.
 */
export async function listParticipants(
  conversationId: string,
  query?: string,
): Promise<ConversationParticipant[]> {
  const q = query?.trim();
  const res = await request<unknown>(
    `${convPath(conversationId)}/participants${q ? `?q=${encodeURIComponent(q)}` : ""}`,
  );
  return participantsFrom(res) ?? [];
}

/** Add members by username. Returns the updated list when sent. */
export async function addParticipants(
  conversationId: string,
  usernames: string[],
): Promise<ConversationParticipant[] | null> {
  const res = await request<unknown>(`${convPath(conversationId)}/participants`, {
    method: "POST",
    body: {
      usernames: usernames.map((u) => u.trim().toLowerCase().replace(/^@/, "")),
    },
  });
  return participantsFrom(res);
}

/** Remove a member (owner/admin only server-side). */
export async function removeParticipant(
  conversationId: string,
  username: string,
): Promise<ConversationParticipant[] | null> {
  const res = await request<unknown>(
    `${convPath(conversationId)}/participants/${encodeURIComponent(
      username.trim().toLowerCase().replace(/^@/, ""),
    )}`,
    { method: "DELETE" },
  );
  return participantsFrom(res);
}

/** Leave a group/channel. */
export async function leaveConversation(conversationId: string): Promise<void> {
  await request(`${convPath(conversationId)}/leave`, {
    method: "POST",
    body: {},
  });
}

/** Delete the group for everyone (owner only, irreversible). */
export async function deleteGroup(conversationId: string): Promise<void> {
  await request(`${convPath(conversationId)}/delete-group`, {
    method: "POST",
    body: {},
  });
}

/**
 * Hide a message for me, server-side: hidden on every device signed
 * into this account, still visible to everyone else.
 */
export async function hideMessageForMe(
  conversationId: string,
  messageId: string,
): Promise<void> {
  await request(
    `${convPath(conversationId)}/messages/${encodeURIComponent(messageId)}/hide`,
    { method: "POST", body: {} },
  );
}

/** Undo hide-for-me (DELETE on the same endpoint). */
export async function unhideMessageForMe(
  conversationId: string,
  messageId: string,
): Promise<void> {
  await request(
    `${convPath(conversationId)}/messages/${encodeURIComponent(messageId)}/hide`,
    { method: "DELETE" },
  );
}
