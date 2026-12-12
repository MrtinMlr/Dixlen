"use client";

// Real-account messages: same chat UI language as the demo list/thread
// (folder-era header, pill search, 56px rows, wallpaper, grouped
// bubbles, mic-to-send composer), but every row and message comes
// from the Cloudflare test backend. Demo-only extras (folders, notes,
// pinned bar, streaks, requests) are absent here rather than faked.
// Reactions/reply are not offered in real mode yet; nothing pretends
// to be stored that is not.

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Avatar } from "../../components/Avatar";
import {
  IconCheck,
  IconChevronDown,
  IconCompose,
  IconMic,
  IconSearch,
  IconSend,
  IconX,
} from "../../components/icons";
import { useAuth } from "../../lib/auth";
import {
  RealApiError,
  connectConversation,
  newClientId,
  realCreateDm,
  realHistory,
  realListConversations,
  realMarkRead,
  realSearchUsers,
  realSendMessage,
  type RealConversation,
  type RealMessage,
  type RealSocket,
  type RealUser,
} from "../../lib/real-api";

function clockTime(ms: number): string {
  return new Date(ms).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

function listTime(ms: number | null): string {
  if (!ms) return "";
  const d = new Date(ms);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return clockTime(ms);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  if (now.getTime() - ms < 7 * 24 * 3600 * 1000) {
    return d.toLocaleDateString([], { weekday: "short" });
  }
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

function dayLabel(ms: number): string {
  const d = new Date(ms);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return "Today";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
}

function threadHref(id: string, username?: string | null, name?: string | null) {
  const params = new URLSearchParams({ id });
  if (username) params.set("u", username);
  if (name) params.set("n", name);
  return `/messages/thread?${params}`;
}

function errorText(err: unknown, fallback: string): string {
  return err instanceof RealApiError ? err.message : fallback;
}

// --- New message search (shared by empty state + compose sheet) ------

function UserSearch({ onPick }: { onPick: (user: RealUser) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<RealUser[]>([]);
  const [searched, setSearched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const search = async (e: FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q || busy) return;
    setBusy(true);
    setError("");
    try {
      setResults(await realSearchUsers(q));
      setSearched(true);
    } catch (err) {
      setError(errorText(err, "Search failed. Try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <form onSubmit={(e) => void search(e)} className="flex items-center gap-2">
        <div className="flex h-12 min-w-0 flex-1 items-center gap-2 rounded-full bg-vk-highlight pl-4 pr-2 focus-within:bg-white focus-within:ring-2 focus-within:ring-vk-violet dark:bg-vk-dark-alt dark:focus-within:bg-vk-dark-card">
          <IconSearch className="h-5 w-5 shrink-0 text-vk-text-alt2 dark:text-vk-dark-muted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by username"
            aria-label="Search by username"
            autoComplete="off"
            className="min-w-0 flex-1 bg-transparent text-base text-vk-text outline-none placeholder:text-vk-text-alt2 dark:text-vk-dark-text dark:placeholder:text-vk-dark-muted2 [&::-webkit-search-cancel-button]:hidden"
          />
        </div>
        <button type="submit" disabled={busy || !query.trim()} className="dx-btn dx-btn-primary shrink-0">
          {busy ? "Searching…" : "Search"}
        </button>
      </form>
      {error && (
        <p role="alert" className="mt-3 text-sm font-medium text-vk-error">
          {error}
        </p>
      )}
      {searched && results.length === 0 && !error && (
        <p className="mt-3 text-sm text-vk-text-alt dark:text-vk-dark-muted">
          No real account with that username yet. Ask them to create one on
          the sign-in page, then search again.
        </p>
      )}
      <ul className="mt-2 divide-y divide-vk-divider dark:divide-vk-dark-border">
        {results.map((u) => (
          <li key={u.id}>
            <button
              type="button"
              onClick={() => onPick(u)}
              className="dx-press flex w-full items-center gap-3 rounded-[14px] px-2 py-3 text-left hover:bg-vk-highlight dark:hover:bg-vk-dark-alt"
            >
              <Avatar username={u.username} displayName={u.display_name} size="md" ring={false} />
              <span className="min-w-0">
                <span className="block truncate text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">
                  {u.display_name || u.username}
                </span>
                <span className="block truncate text-sm text-vk-text-alt dark:text-vk-dark-muted">
                  @{u.username}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// --- Conversation list -------------------------------------------------

export function RealMessagesList() {
  const { realUser } = useAuth();
  const router = useRouter();
  const [conversations, setConversations] = useState<RealConversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [composeOpen, setComposeOpen] = useState(false);

  // Mobile header compose icon opens the same new-message sheet.
  useEffect(() => {
    const open = () => setComposeOpen(true);
    window.addEventListener("dixlen:compose-message", open);
    return () => window.removeEventListener("dixlen:compose-message", open);
  }, []);

  const load = useCallback(async () => {
    try {
      setConversations(await realListConversations());
      setError("");
    } catch (err) {
      setError(errorText(err, "Could not load your messages."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const t = window.setInterval(() => void load(), 15000);
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(t);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  const startDm = async (user: RealUser) => {
    try {
      const res = await realCreateDm(user.username);
      router.push(threadHref(res.conversation_id, res.user.username, res.user.display_name));
    } catch (err) {
      setError(errorText(err, "Could not start that conversation."));
      setComposeOpen(false);
    }
  };

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        (c.other_username ?? "").toLowerCase().includes(q) ||
        (c.other_display_name ?? "").toLowerCase().includes(q) ||
        (c.last_body ?? "").toLowerCase().includes(q),
    );
  }, [conversations, query]);

  return (
    <div className="min-w-0">
      <div className="hidden items-center gap-2 pb-3 lg:flex">
        <h1 className="min-w-0 flex-1 truncate text-[28px] font-bold leading-9 text-vk-text dark:text-vk-dark-text">
          Messages
        </h1>
        <button
          type="button"
          onClick={() => setComposeOpen(true)}
          aria-label="New message"
          className="dx-press flex h-11 w-11 items-center justify-center rounded-full bg-vk-highlight text-vk-text hover:bg-vk-hover dark:bg-vk-dark-alt dark:text-vk-dark-text"
        >
          <IconCompose className="h-5 w-5" />
        </button>
      </div>
      <p className="hidden pb-3 text-sm text-vk-text-alt dark:text-vk-dark-muted lg:block">
        Signed in as @{realUser?.username}. These are your real conversations.
      </p>

      <div className="flex h-12 items-center gap-2 rounded-full bg-vk-highlight pl-4 pr-1.5 focus-within:bg-white focus-within:ring-2 focus-within:ring-vk-violet dark:bg-vk-dark-alt dark:focus-within:bg-vk-dark-card">
        <IconSearch className="h-5 w-5 shrink-0 text-vk-text-alt2 dark:text-vk-dark-muted" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setQuery("");
          }}
          placeholder="Search chats"
          aria-label="Search chats"
          className="min-w-0 flex-1 bg-transparent text-base text-vk-text outline-none placeholder:text-vk-text-alt2 dark:text-vk-dark-text dark:placeholder:text-vk-dark-muted2 [&::-webkit-search-cancel-button]:hidden"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery("")}
            aria-label="Clear chat search"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-vk-text-alt hover:bg-vk-hover dark:text-vk-dark-muted dark:hover:bg-vk-dark-border"
          >
            <IconX className="h-5 w-5" />
          </button>
        )}
      </div>

      {error && (
        <p role="alert" className="mt-4 rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-medium text-vk-error dark:bg-red-950/40">
          {error}
        </p>
      )}

      {loading ? (
        <div className="mt-4 space-y-2" aria-label="Loading conversations">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-3 px-2 py-2">
              <span className="dx-shimmer h-14 w-14 shrink-0 rounded-full" />
              <span className="min-w-0 flex-1 space-y-2">
                <span className="dx-shimmer block h-4 w-2/5 rounded" />
                <span className="dx-shimmer block h-3.5 w-3/5 rounded" />
              </span>
            </div>
          ))}
        </div>
      ) : conversations.length === 0 ? (
        <div className="dx-card mt-4 px-5 py-6">
          <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
            No conversations yet
          </h2>
          <p className="mt-1 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            Search for a username to start your first real DM. The other
            person needs a real account too.
          </p>
          <div className="mt-4">
            <UserSearch onPick={(u) => void startDm(u)} />
          </div>
        </div>
      ) : visible.length === 0 ? (
        <p className="mt-6 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
          No chats match “{query}”.
        </p>
      ) : (
        <ul className="mt-2">
          {visible.map((c, i) => (
            <li key={c.conversation_id} className="dx-row-in" style={{ animationDelay: `${Math.min(i, 8) * 35}ms` }}>
              <Link
                href={threadHref(c.conversation_id, c.other_username, c.other_display_name)}
                className="flex items-center gap-3 rounded-[18px] px-2 py-2.5 hover:bg-vk-highlight dark:hover:bg-vk-dark-alt"
              >
                <Avatar
                  username={c.other_username ?? "?"}
                  displayName={c.other_display_name}
                  size="md"
                  ring={false}
                />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className={`min-w-0 flex-1 truncate text-[15px] text-vk-text dark:text-vk-dark-text ${c.unread > 0 ? "font-bold" : "font-semibold"}`}>
                      {c.other_display_name || c.other_username || "Conversation"}
                    </span>
                    <span className={`shrink-0 text-xs ${c.unread > 0 ? "font-semibold text-vk-violet" : "text-vk-text-alt2 dark:text-vk-dark-muted2"}`}>
                      {listTime(c.last_at)}
                    </span>
                  </span>
                  <span className="mt-0.5 flex items-center gap-2">
                    <span className={`min-w-0 flex-1 truncate text-sm ${c.unread > 0 ? "font-semibold text-vk-text dark:text-vk-dark-text" : "text-vk-text-alt dark:text-vk-dark-muted"}`}>
                      {c.last_body ?? "Say hello"}
                    </span>
                    {c.unread > 0 && (
                      <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-vk-violet px-1.5 text-[11px] font-bold text-white">
                        {c.unread > 99 ? "99+" : c.unread}
                        <span className="sr-only"> unread</span>
                      </span>
                    )}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <button
        type="button"
        onClick={() => setComposeOpen(true)}
        aria-label="New message"
        className="dx-fab-in dx-press fixed bottom-[calc(6rem+env(safe-area-inset-bottom))] right-4 z-[85] flex h-14 w-14 items-center justify-center rounded-full bg-vk-violet text-white shadow-vk-over lg:hidden"
      >
        <IconCompose className="h-6 w-6" />
      </button>

      {composeOpen && (
        <div className="fixed inset-0 z-[90]" role="dialog" aria-modal="true" aria-label="New message">
          <button
            type="button"
            aria-label="Close new message"
            className="absolute inset-0 cursor-default bg-black/50"
            onClick={() => setComposeOpen(false)}
          />
          <div className="dx-pop absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto rounded-t-[24px] bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] dark:bg-vk-dark-card sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-24 sm:w-[480px] sm:-translate-x-1/2 sm:rounded-[24px]">
            <div className="mb-4 flex items-center gap-2">
              <h2 className="min-w-0 flex-1 text-lg font-bold text-vk-text dark:text-vk-dark-text">
                New message
              </h2>
              <button
                type="button"
                onClick={() => setComposeOpen(false)}
                aria-label="Close"
                className="dx-press flex h-11 w-11 items-center justify-center rounded-full bg-vk-highlight text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"
              >
                <IconX className="h-5 w-5" />
              </button>
            </div>
            <UserSearch onPick={(u) => void startDm(u)} />
          </div>
        </div>
      )}
    </div>
  );
}

// --- Thread ------------------------------------------------------------

export function RealThread({
  id,
  username,
  displayName,
}: {
  id: string;
  username?: string | null;
  displayName?: string | null;
}) {
  const { realUser } = useAuth();
  const [messages, setMessages] = useState<RealMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const [error, setError] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [otherTyping, setOtherTyping] = useState(false);
  const [otherOnline, setOtherOnline] = useState(false);
  const [otherReadAt, setOtherReadAt] = useState(0);
  const [socketOnline, setSocketOnline] = useState(false);
  const [other, setOther] = useState<{ username: string; name: string } | null>(
    username ? { username, name: displayName || username } : null,
  );
  const scrollRef = useRef<HTMLDivElement>(null);
  const socketRef = useRef<RealSocket | null>(null);
  const typingTimerRef = useRef(0);
  const typingSentRef = useRef(false);
  const nearBottomRef = useRef(true);
  const firstScrollRef = useRef(true);

  const appendMessage = useCallback((message: RealMessage) => {
    setMessages((prev) =>
      prev.some((m) => m.id === message.id || m.client_id === message.client_id)
        ? prev
        : [...prev, message].sort((a, b) => a.created_at - b.created_at),
    );
  }, []);

  const markRead = useCallback(() => {
    void realMarkRead(id).catch(() => {
      /* read receipt retries on next open/message */
    });
  }, [id]);

  // Identity fallback when the link carried no username: resolve from
  // the conversation list.
  useEffect(() => {
    if (other) return;
    let cancelled = false;
    realListConversations()
      .then((list) => {
        const found = list.find((c) => c.conversation_id === id);
        if (!cancelled && found?.other_username) {
          setOther({
            username: found.other_username,
            name: found.other_display_name || found.other_username,
          });
        }
      })
      .catch(() => {
        /* header stays generic */
      });
    return () => {
      cancelled = true;
    };
  }, [id, other]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    realHistory(id, { limit: 50 })
      .then((history) => {
        if (cancelled) return;
        setMessages(history);
        setHasOlder(history.length >= 50);
        markRead();
      })
      .catch((err) => {
        if (!cancelled) setError(errorText(err, "Could not load this conversation."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, markRead]);

  useEffect(() => {
    const socket = connectConversation(id, {
      onStatus: setSocketOnline,
      onOpen: (reconnected) => {
        if (!reconnected) return;
        // Catch up on anything missed while the socket was down.
        realHistory(id, { limit: 50 })
          .then((history) => {
            setMessages((prev) => {
              const known = new Set(prev.map((m) => m.id));
              const merged = [...prev, ...history.filter((m) => !known.has(m.id))];
              return merged.sort((a, b) => a.created_at - b.created_at);
            });
            markRead();
          })
          .catch(() => {
            /* next reconnect retries */
          });
      },
      onEvent: (event) => {
        if (event.type === "message:new") {
          appendMessage(event.message);
          if (event.message.sender_id !== realUser?.id) {
            setOtherTyping(false);
            markRead();
          }
        } else if (event.type === "typing:start") {
          if (event.user_id !== realUser?.id) setOtherTyping(true);
        } else if (event.type === "typing:stop") {
          if (event.user_id !== realUser?.id) setOtherTyping(false);
        } else if (event.type === "presence") {
          setOtherOnline(event.online.some((uid) => uid !== realUser?.id));
        } else if (event.type === "read") {
          if (event.user_id !== realUser?.id) {
            setOtherReadAt((prev) => Math.max(prev, event.read_at));
          }
        }
      },
    });
    socketRef.current = socket;
    return () => {
      socket.close();
      socketRef.current = null;
    };
  }, [id, realUser?.id, appendMessage, markRead]);

  // Draft persistence per thread, same as the demo thread.
  useEffect(() => {
    try {
      setBody(window.sessionStorage.getItem(`dixlen-real-draft-${id}`) ?? "");
    } catch {
      setBody("");
    }
    firstScrollRef.current = true;
    nearBottomRef.current = true;
  }, [id]);

  const updateBody = (value: string) => {
    setBody(value);
    try {
      if (value) window.sessionStorage.setItem(`dixlen-real-draft-${id}`, value);
      else window.sessionStorage.removeItem(`dixlen-real-draft-${id}`);
    } catch {
      /* draft stays in memory */
    }
    if (value.trim()) {
      if (!typingSentRef.current) {
        typingSentRef.current = true;
        socketRef.current?.sendTyping(true);
      }
      window.clearTimeout(typingTimerRef.current);
      typingTimerRef.current = window.setTimeout(() => {
        typingSentRef.current = false;
        socketRef.current?.sendTyping(false);
      }, 2500);
    }
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || messages.length === 0) return;
    if (firstScrollRef.current) {
      el.scrollTop = el.scrollHeight;
      firstScrollRef.current = false;
    } else if (nearBottomRef.current) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }
  }, [messages, otherTyping]);

  const loadOlder = async () => {
    const oldest = messages[0];
    if (!oldest || loadingOlder) return;
    setLoadingOlder(true);
    const el = scrollRef.current;
    const prevHeight = el?.scrollHeight ?? 0;
    try {
      const older = await realHistory(id, { before: oldest.created_at, limit: 50 });
      setHasOlder(older.length >= 50);
      setMessages((prev) => {
        const known = new Set(prev.map((m) => m.id));
        return [...older.filter((m) => !known.has(m.id)), ...prev];
      });
      requestAnimationFrame(() => {
        if (el) el.scrollTop += el.scrollHeight - prevHeight;
      });
    } catch (err) {
      setError(errorText(err, "Could not load older messages."));
    } finally {
      setLoadingOlder(false);
    }
  };

  const send = async () => {
    const text = body.trim();
    if (!text || sending) return;
    setSending(true);
    setError("");
    const clientId = newClientId();
    try {
      const res = await realSendMessage(id, text, clientId);
      appendMessage(res.message);
      nearBottomRef.current = true;
      updateBody("");
      typingSentRef.current = false;
      socketRef.current?.sendTyping(false);
    } catch (err) {
      setError(errorText(err, "Message could not be sent. Your draft is kept."));
    } finally {
      setSending(false);
    }
  };

  const status = otherTyping
    ? "typing…"
    : otherOnline
      ? "Online"
      : other
        ? `@${other.username}`
        : "Real conversation";

  return (
    <div className="-mb-[calc(5.5rem+env(safe-area-inset-bottom))] flex h-[calc(100dvh-5rem-env(safe-area-inset-bottom))] min-w-0 max-w-full flex-col lg:-mb-12 lg:h-[calc(100dvh-5rem)]">
      <div className="flex shrink-0 items-center gap-2 pb-3">
        <Link
          href="/messages"
          aria-label="Back to messages"
          className="dx-press flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-vk-highlight text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"
        >
          <IconChevronDown className="h-6 w-6 rotate-90" />
        </Link>
        <span className="relative shrink-0">
          <Avatar
            username={other?.username ?? "?"}
            displayName={other?.name}
            size="sm"
            ring={false}
            online={otherOnline ? "online" : null}
          />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">
            {other?.name ?? "Conversation"}
          </span>
          <span className="block truncate text-xs font-medium text-vk-text-alt dark:text-vk-dark-muted" role="status">
            {status}
            {!socketOnline && !loading ? " · reconnecting…" : ""}
          </span>
        </span>
      </div>

      <div
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
        }}
        className="dx-chat-wallpaper min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-[24px] border border-vk-divider px-3 py-4 dark:border-vk-dark-border sm:px-4"
      >
        {loading ? (
          <div className="space-y-3" aria-label="Loading messages">
            <span className="dx-shimmer block h-10 w-3/5 rounded-[20px]" />
            <span className="dx-shimmer ml-auto block h-10 w-2/5 rounded-[20px]" />
            <span className="dx-shimmer block h-10 w-1/2 rounded-[20px]" />
          </div>
        ) : messages.length === 0 ? (
          <div className="mx-auto flex max-w-sm flex-col items-center px-4 pb-2 pt-8 text-center">
            <Avatar username={other?.username ?? "?"} displayName={other?.name} size="lg" ring={false} />
            <h2 className="mt-3 text-lg font-bold text-vk-text dark:text-vk-dark-text">
              {other?.name ?? "Conversation"}
            </h2>
            {other && (
              <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">@{other.username}</p>
            )}
            <p className="mt-2 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
              This is the beginning of your real conversation. Messages are
              stored on the Dixlen test server and delivered live. They are
              not end-to-end encrypted.
            </p>
          </div>
        ) : (
          <>
            {hasOlder && (
              <div className="pb-2 text-center">
                <button
                  type="button"
                  onClick={() => void loadOlder()}
                  disabled={loadingOlder}
                  className="dx-btn dx-btn-secondary min-h-11 px-4"
                >
                  {loadingOlder ? "Loading…" : "Load older messages"}
                </button>
              </div>
            )}
            {messages.map((m, i) => {
              const mine = m.sender_id === realUser?.id;
              const prev = messages[i - 1];
              const next = messages[i + 1];
              const newDay = !prev || dayLabel(prev.created_at) !== dayLabel(m.created_at);
              const groupedWithPrev =
                !newDay && prev?.sender_id === m.sender_id &&
                m.created_at - prev.created_at < 120 * 60 * 1000;
              const lastOfGroup =
                !next || next.sender_id !== m.sender_id ||
                dayLabel(next.created_at) !== dayLabel(m.created_at);
              const read = mine && otherReadAt >= m.created_at;
              return (
                <div key={m.id}>
                  {newDay && (
                    <div className="my-4 flex items-center gap-3" aria-label={dayLabel(m.created_at)}>
                      <span className="h-px flex-1 bg-vk-divider dark:bg-vk-dark-border" />
                      <span className="text-xs font-semibold text-vk-text-alt dark:text-vk-dark-muted">
                        {dayLabel(m.created_at)}
                      </span>
                      <span className="h-px flex-1 bg-vk-divider dark:bg-vk-dark-border" />
                    </div>
                  )}
                  <div className={`flex items-end gap-2 ${mine ? "justify-end" : "justify-start"} ${groupedWithPrev ? "mt-1" : "mt-3"}`}>
                    {!mine &&
                      (lastOfGroup ? (
                        <Avatar username={other?.username ?? "?"} displayName={other?.name} size="sm" ring={false} />
                      ) : (
                        <span className="w-11 shrink-0" aria-hidden="true" />
                      ))}
                    <div
                      className={`relative max-w-[80%] px-4 py-2.5 shadow-sm sm:max-w-[70%] ${
                        mine
                          ? `rounded-[20px] bg-vk-violet text-white ${lastOfGroup ? "rounded-br-md" : ""}`
                          : `rounded-[20px] bg-white text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text ${lastOfGroup ? "rounded-bl-md" : ""}`
                      }`}
                    >
                      <p className="whitespace-pre-wrap break-words text-[15px] leading-6">{m.body}</p>
                      <p className={`mt-1 flex items-center justify-end gap-0.5 text-[11px] font-medium ${mine ? "text-white/80" : "text-vk-text-alt2 dark:text-vk-dark-muted2"}`}>
                        {clockTime(m.created_at)}
                        {mine && (
                          <>
                            <IconCheck className="h-3.5 w-3.5" />
                            {read && <IconCheck className="-ml-2 h-3.5 w-3.5" />}
                            <span className="sr-only">{read ? "Read" : "Sent"}</span>
                          </>
                        )}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
            {otherTyping && (
              <div className="mt-3 flex items-end gap-2" role="status" aria-label={`${other?.name ?? "They"} is typing`}>
                <Avatar username={other?.username ?? "?"} displayName={other?.name} size="sm" ring={false} />
                <span className="flex items-center gap-1 rounded-[20px] rounded-bl-md bg-white px-4 py-3.5 shadow-sm dark:bg-vk-dark-alt">
                  <span className="dx-typing-dot h-1.5 w-1.5 rounded-full bg-vk-text-alt2" />
                  <span className="dx-typing-dot h-1.5 w-1.5 rounded-full bg-vk-text-alt2 [animation-delay:150ms]" />
                  <span className="dx-typing-dot h-1.5 w-1.5 rounded-full bg-vk-text-alt2 [animation-delay:300ms]" />
                </span>
              </div>
            )}
          </>
        )}
      </div>

      {error && (
        <p role="alert" className="mt-2 rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-2.5 text-sm font-medium text-vk-error dark:bg-red-950/40">
          {error}
        </p>
      )}

      <form
        className="shrink-0 pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <div className="flex items-end gap-2">
          <div className="flex min-w-0 flex-1 items-end gap-1 rounded-[26px] border border-vk-border bg-white py-1.5 pl-4 pr-1.5 focus-within:ring-2 focus-within:ring-vk-violet dark:border-vk-dark-border dark:bg-vk-dark-card">
            <textarea
              value={body}
              onChange={(e) => updateBody(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  window.matchMedia("(pointer: fine)").matches
                ) {
                  e.preventDefault();
                  void send();
                }
              }}
              rows={1}
              maxLength={4000}
              placeholder={other ? `Message ${other.name}…` : "Message…"}
              aria-label="Write a message"
              className="max-h-32 min-h-10 min-w-0 flex-1 resize-none overflow-y-auto bg-transparent py-2 text-base leading-6 text-vk-text outline-none placeholder:text-vk-text-alt2 dark:text-vk-dark-text dark:placeholder:text-vk-dark-muted2"
            />
          </div>
          <span className="relative h-12 w-12 shrink-0">
            <button
              type="button"
              aria-label="Voice messages are not connected yet"
              title="Voice messages are not connected yet"
              aria-hidden={!!body.trim()}
              tabIndex={body.trim() ? -1 : 0}
              className={`dx-press absolute inset-0 flex items-center justify-center rounded-full bg-vk-violet text-white transition-all duration-300 ${body.trim() ? "pointer-events-none rotate-90 scale-50 opacity-0" : "rotate-0 scale-100 opacity-100"}`}
            >
              <IconMic className="h-6 w-6" />
            </button>
            <button
              type="submit"
              disabled={!body.trim() || sending}
              aria-label="Send message"
              aria-hidden={!body.trim()}
              tabIndex={body.trim() ? 0 : -1}
              className={`dx-press absolute inset-0 flex items-center justify-center rounded-full bg-vk-violet text-white transition-all duration-300 disabled:opacity-60 ${body.trim() ? "rotate-0 scale-100 opacity-100" : "pointer-events-none -rotate-90 scale-50 opacity-0"}`}
            >
              <IconSend className="h-5 w-5" />
            </button>
          </span>
        </div>
        <p className="mt-1.5 hidden px-2 text-xs text-vk-text-alt2 dark:text-vk-dark-muted2 sm:block">
          Enter to send. Shift+Enter for a new line.
        </p>
      </form>
    </div>
  );
}
