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

export const REAL_API_URL = (
  process.env.NEXT_PUBLIC_API_URL ?? "https://dixlen-api.dixlen.workers.dev"
).replace(/\/$/, "");

export const REAL_TOKEN_KEY = "dixlen_real_token";
export const REAL_USER_KEY = "dixlen_real_user";
export const AUTH_MODE_KEY = "dixlen_auth_mode";

export interface RealUser {
  id: string;
  username: string;
  display_name: string;
  avatar_url?: string | null;
  is_bot?: boolean;
  created_at: number;
}

export type RealConversationKind = "dm" | "group" | "channel";
export type RealMessageKind = "text" | "sticker" | "image" | "file";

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
  sender?: RealSender | null;
  sender_username?: string | null;
  reply_to?: RealReplyPreview | null;
  reactions?: RealReaction[];
}

export interface RealConversation {
  conversation_id: string;
  kind: RealConversationKind | string;
  title: string | null;
  role: string | null;
  member_count: number | null;
  muted: boolean;
  unread: number;
  last_body: string | null;
  last_kind: RealMessageKind | null;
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
  role?: string | null;
  member_count?: number | null;
  muted?: boolean;
  other_username?: string | null;
  other_display_name?: string | null;
  other_avatar_url?: string | null;
  other_is_bot?: boolean;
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
  | { type: "participants:update"; member_count?: number }
  | { type: "bot:offline"; system_note?: string }
  | { type: "typing:start" | "typing:stop"; user_id: string; username: string }
  | { type: "presence"; online: string[] }
  | { type: "read"; user_id: string; read_at: number }
  | { type: "pong" };

export class RealApiError extends Error {
  status: number;
  code: string;
  constructor(message: string, status: number, code = "") {
    super(message);
    this.status = status;
    this.code = code;
  }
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
    return user && typeof user.id === "string" && typeof user.username === "string"
      ? user
      : null;
  } catch {
    return null;
  }
}

export function storeRealSession(token: string, user: RealUser) {
  try {
    localStorage.setItem(REAL_TOKEN_KEY, token);
    localStorage.setItem(REAL_USER_KEY, JSON.stringify(user));
    localStorage.setItem(AUTH_MODE_KEY, "real");
  } catch {
    /* storage unavailable; session lasts for this page only */
  }
}

export function clearRealSession() {
  try {
    localStorage.removeItem(REAL_TOKEN_KEY);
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

// --- REST -------------------------------------------------------------

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown; auth?: boolean } = {},
): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (options.auth !== false) {
    const token = getRealToken();
    if (token) headers["Authorization"] = `Bearer ${token}`;
  }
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

export async function realRegister(
  username: string,
  password: string,
  displayName?: string,
): Promise<{ token: string; user: RealUser }> {
  const res = await request<{ token: string; user: RealUser }>("/auth/register", {
    method: "POST",
    auth: false,
    body: {
      username: username.trim().toLowerCase(),
      password,
      ...(displayName?.trim() ? { display_name: displayName.trim() } : {}),
    },
  });
  storeRealSession(res.token, res.user);
  return res;
}

export async function realLogin(
  username: string,
  password: string,
): Promise<{ token: string; user: RealUser }> {
  const res = await request<{ token: string; user: RealUser }>("/auth/login", {
    method: "POST",
    auth: false,
    body: { username: username.trim().toLowerCase(), password },
  });
  storeRealSession(res.token, res.user);
  return res;
}

export async function realMe(): Promise<RealUser> {
  const res = await request<{ user: RealUser }>("/me");
  return res.user;
}

export async function realSearchUsers(query: string): Promise<RealUser[]> {
  const res = await request<{ users: RealUser[] }>(
    `/users/search?q=${encodeURIComponent(query.trim().toLowerCase())}`,
  );
  return res.users;
}

export async function realCreateDm(
  username: string,
): Promise<{ conversation_id: string; user: RealUser }> {
  return request("/conversations/dm", {
    method: "POST",
    body: { username: username.trim().toLowerCase() },
  });
}

export async function realListConversations(): Promise<RealConversation[]> {
  const res = await request<{ conversations: RealConversation[] }>("/conversations");
  return res.conversations;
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
  const res = await request<Partial<RealHistoryPage>>(
    `/conversations/${encodeURIComponent(conversationId)}/messages?${params}`,
  );
  return {
    messages: res.messages ?? [],
    pinned_message: res.pinned_message ?? null,
    conversation: res.conversation ?? null,
  };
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
  body: string,
): Promise<RealMessage> {
  const res = await request<{ message: RealMessage }>(msgPath(conversationId, messageId), {
    method: "PATCH",
    body: { body },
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
}

export async function realDeleteChat(conversationId: string): Promise<void> {
  await request(`${convPath(conversationId)}/delete-chat`, {
    method: "POST",
    body: {},
  });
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
  const token = getRealToken();
  let res: Response;
  try {
    res = await fetch(`${REAL_API_URL}/media`, {
      method: "POST",
      headers: {
        "Content-Type": file.type || "application/octet-stream",
        "X-Filename": encodeURIComponent(file.name),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: file,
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
  } & RealMediaUpload;
  if (!res.ok) {
    throw new RealApiError(
      data.error?.message ?? `Upload failed (${res.status})`,
      res.status,
      data.error?.code ?? "",
    );
  }
  return data;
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

// --- WebSocket --------------------------------------------------------
// One socket per open conversation. Reconnects with capped backoff;
// the caller refetches history on reconnect (onOpen after the first)
// so messages missed while offline are not lost. A ping every 30s
// keeps the socket warm; the room answers pong.

export interface RealSocket {
  sendTyping: (typing: boolean) => void;
  close: () => void;
}

export function connectConversation(
  conversationId: string,
  handlers: {
    onEvent: (event: RealEvent) => void;
    onOpen?: (reconnected: boolean) => void;
    onStatus?: (online: boolean) => void;
  },
): RealSocket {
  let socket: WebSocket | null = null;
  let closed = false;
  let attempt = 0;
  let openedOnce = false;
  let reconnectTimer = 0;
  let pingTimer = 0;

  const connect = () => {
    if (closed) return;
    const token = getRealToken();
    if (!token) return;
    const wsBase = REAL_API_URL.replace(/^http/, "ws");
    socket = new WebSocket(
      `${wsBase}/conversations/${encodeURIComponent(conversationId)}/ws?token=${encodeURIComponent(token)}`,
    );
    socket.onopen = () => {
      attempt = 0;
      handlers.onStatus?.(true);
      handlers.onOpen?.(openedOnce);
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
      handlers.onStatus?.(false);
      if (closed) return;
      attempt += 1;
      const delay = Math.min(1000 * 2 ** attempt, 15000);
      reconnectTimer = window.setTimeout(connect, delay);
    };
    socket.onerror = () => {
      try {
        socket?.close();
      } catch {
        /* close handler reconnects */
      }
    };
  };

  connect();

  return {
    sendTyping: (typing: boolean) => {
      if (socket?.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: typing ? "typing:start" : "typing:stop" }));
      }
    },
    close: () => {
      closed = true;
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
