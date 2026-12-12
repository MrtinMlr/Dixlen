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
  created_at: number;
}

export interface RealConversation {
  conversation_id: string;
  kind: string;
  other_id: string | null;
  other_username: string | null;
  other_display_name: string | null;
  last_body: string | null;
  last_at: number | null;
  unread: number;
}

export interface RealMessage {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string;
  client_id: string;
  created_at: number;
}

export type RealEvent =
  | { type: "message:new"; message: RealMessage }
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

export async function realHistory(
  conversationId: string,
  options: { before?: number; limit?: number } = {},
): Promise<RealMessage[]> {
  const params = new URLSearchParams();
  if (options.before) params.set("before", String(options.before));
  params.set("limit", String(options.limit ?? 50));
  const res = await request<{ messages: RealMessage[] }>(
    `/conversations/${encodeURIComponent(conversationId)}/messages?${params}`,
  );
  return res.messages;
}

export async function realSendMessage(
  conversationId: string,
  body: string,
  clientId: string,
): Promise<{ message: RealMessage; duplicate?: boolean }> {
  return request(`/conversations/${encodeURIComponent(conversationId)}/messages`, {
    method: "POST",
    body: { body, client_id: clientId },
  });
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
