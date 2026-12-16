"use client";

import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { api } from "./api";
import { useAuth } from "./auth";
import { getRealToken, realUnreadCounts } from "./real-api";

// Unread badge counts (messages + notifications) as ONE shared store.
//
// TopBar, SideRail and MobileHeader each mount useUnread(); they used
// to fetch independently, so the bell, the rail dot and the mobile
// heart could disagree and each navigation fired up to three
// conversations + unread-count requests. Now there is a single
// module-level state, a single in-flight fetch, one 60s poll while
// any subscriber is mounted, and one mark-read listener — every
// surface renders the same count and new notifications land while
// staying on the page. The hook API ({ messages, notifications,
// refresh }) is unchanged, so existing callers need no edits.
//
// Real accounts read the Cloudflare backend: one cheap
// GET /me/unread-counts for both totals (never the full
// conversation list just to sum a badge). The legacy token path
// stays for the non-real build. Silent on failure so badges just
// stay as-is instead of erroring the chrome.

interface UnreadState {
  messages: number;
  notifications: number;
}

let state: UnreadState = { messages: 0, notifications: 0 };
const listeners = new Set<() => void>();

// Who the counts belong to. A login/logout/account switch resets the
// counts immediately and invalidates any fetch still in flight for
// the previous identity, so badges never show another account's mail.
let identity = "";
let demoToken: string | null = null;
let authReady = false;

let inFlight: Promise<void> | null = null;
let refreshQueued = false;
let lastFetchAt = 0;
let pollTimer: number | null = null;
let globalListenersBound = false;

function emit() {
  for (const listener of listeners) listener();
}

function setState(patch: Partial<UnreadState>) {
  const next = { ...state, ...patch };
  if (next.messages === state.messages && next.notifications === state.notifications) {
    return;
  }
  state = next;
  emit();
}

async function fetchCounts(forIdentity: string): Promise<void> {
  try {
    if (getRealToken()) {
      const counts = await realUnreadCounts().catch(() => null);
      if (identity !== forIdentity || !counts) return;
      setState({
        ...(counts.messages !== null ? { messages: counts.messages } : {}),
        ...(counts.notifications !== null ? { notifications: counts.notifications } : {}),
      });
      return;
    }
    if (!demoToken) {
      if (identity === forIdentity) setState({ messages: 0, notifications: 0 });
      return;
    }
    const token = demoToken;
    const [convs, notifs] = await Promise.all([
      api.conversations(token).catch(() => null),
      api.notifications(token, 1, 0).catch(() => null),
    ]);
    if (identity !== forIdentity) return;
    if (convs) {
      setState({
        messages: convs.conversations.reduce(
          (a, c) => a + (c.unread_count ?? 0),
          0,
        ),
      });
    }
    if (notifs) setState({ notifications: notifs.unread_count ?? 0 });
  } catch {
    /* badges stay as-is */
  }
}

/**
 * Refresh the shared counts. Concurrent callers share one fetch;
 * unforced calls within a few seconds of the last fetch are dropped
 * (three chrome instances navigating at once must not triple-fetch).
 * A forced call during an in-flight fetch queues exactly one
 * follow-up, so a mark-read that lands mid-fetch is not lost.
 */
function refreshUnread(force = false): Promise<void> {
  if (!authReady) return Promise.resolve();
  if (inFlight) {
    if (force) refreshQueued = true;
    return inFlight;
  }
  // Focus/visibility/navigation reconciles are throttled hard:
  // tab-switching must not refire the counts request every time.
  if (!force && Date.now() - lastFetchAt < 30_000) return Promise.resolve();
  lastFetchAt = Date.now();
  const forIdentity = identity;
  inFlight = fetchCounts(forIdentity).finally(() => {
    inFlight = null;
    if (refreshQueued) {
      refreshQueued = false;
      void refreshUnread(true);
    }
  });
  return inFlight;
}

function bindGlobalListeners() {
  if (globalListenersBound || typeof window === "undefined") return;
  globalListenersBound = true;
  // Mark-read: the notifications page announces the exact new total
  // (detail.unread) so every badge clears instantly, then a forced
  // refetch reconciles with the server. Without a total (the
  // notifications-api announce), the refetch alone does it.
  window.addEventListener("dixlen:notifications-read", (event) => {
    const unread = (event as CustomEvent<{ unread?: unknown }>).detail?.unread;
    if (typeof unread === "number") {
      setState({ notifications: Math.max(0, unread) });
    }
    void refreshUnread(true);
  });
  // A chat was cleared/deleted: its unread contribution is gone.
  window.addEventListener("dixlen:history-cleared", () => {
    void refreshUnread(true);
  });
  // Coming back to the tab is when stale badges are most visible.
  window.addEventListener("focus", () => void refreshUnread());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void refreshUnread();
  });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  bindGlobalListeners();
  if (pollTimer === null && typeof window !== "undefined") {
    // One poll for all surfaces: new notifications/messages update
    // the badges while staying on the page, no navigation needed.
    pollTimer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshUnread(true);
    }, 60_000);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && pollTimer !== null) {
      window.clearInterval(pollTimer);
      pollTimer = null;
    }
  };
}

function getSnapshot(): UnreadState {
  return state;
}

const SERVER_SNAPSHOT: UnreadState = { messages: 0, notifications: 0 };
function getServerSnapshot(): UnreadState {
  return SERVER_SNAPSHOT;
}

export function useUnread() {
  const { token, realUser, loading } = useAuth();
  const pathname = usePathname();
  const { messages, notifications } = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );

  // Publish the current identity to the store. Real token presence is
  // read from storage at fetch time (as before); the demo token only
  // exists in auth state, so the hook hands it over.
  useEffect(() => {
    if (loading) return;
    const nextIdentity = realUser
      ? `real:${realUser.id}`
      : token
        ? "demo"
        : "none";
    demoToken = token;
    authReady = true;
    if (nextIdentity !== identity) {
      identity = nextIdentity;
      refreshQueued = false;
      setState({ messages: 0, notifications: 0 });
      lastFetchAt = 0;
    }
    void refreshUnread();
  }, [loading, token, realUser]);

  // Navigation is a natural reconcile point (throttled + deduped in
  // the store, so the three chrome instances cost one fetch).
  useEffect(() => {
    if (loading) return;
    void refreshUnread();
  }, [loading, pathname]);

  return { messages, notifications, refresh: () => refreshUnread(true) };
}
