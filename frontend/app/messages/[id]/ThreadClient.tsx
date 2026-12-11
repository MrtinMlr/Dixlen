// One conversation thread: 1:1 DM, group DM, group-channel chat,
// channel or AI chat. On desktop the conversation list stays in the
// left pane and the thread reads on the right; on mobile it is
// list-to-thread with an obvious back link. Mute, pin, archive,
// block and report live in the thread menu. Drafts survive switching
// threads (kept in session storage on this device). Enter sends,
// Shift+Enter adds a new line.
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Avatar } from "../../../components/Avatar";
import { api, ApiError, fmtK, type AuthorView, type ConversationView, type MessageView } from "../../../lib/api";
import { assetUrl } from "../../../lib/asset";
import { useAuth } from "../../../lib/auth";
import { IS_DEMO } from "../../../lib/demo";
import { DEMO_CHAT_THREADS, DEMO_PINNED_MESSAGES, demoAuthor, demoChatMeta } from "../../../lib/demo-data";
import {
  DEMO_GROUP_DMS,
  DEMO_TYPING_CHATS,
  dmStreakFor,
  groupDmById,
  loadChatPrefs,
  presenceFor,
  presenceLabel,
  updateChatPrefs,
  type ChatPrefs,
} from "../../../lib/demo-gamification";
import {
  IconAttach,
  IconCamera,
  IconCheck,
  IconChevronDown,
  IconDots,
  IconGift,
  IconIgEye,
  IconImage,
  IconMic,
  IconPhone,
  IconPlus,
  IconReply,
  IconSearch,
  IconSend,
  IconSmile,
  IconSticker,
  IconThumbtack,
  IconVideo,
  IconX,
} from "../../../components/icons";

// Thread header for a group / channel / AI chat (demo threads from
// DEMO_CHAT_THREADS): a circle tile — letter for groups, the Dixlen logo
// for the channel — and the real brand logo on a white circle for AI.
// DMs keep the old header (the other person's avatar + name).
function ThreadTile({
  kind,
  initial,
  id,
}: {
  kind: "group" | "channel" | "ai";
  initial: string;
  id?: string;
}) {
  if (kind === "ai") {
    return (
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white ">
        <img
          src={assetUrl(
            id === "ai-claude" ? "/ai/claude.svg" : "/ai/chatgpt.svg",
          )}
          alt=""
          aria-hidden="true"
          className="h-7 w-7 object-contain"
        />
      </span>
    );
  }
  if (kind === "channel") {
    return (
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white dark:bg-vk-dark-alt">
        <img
          src={assetUrl("/vk/logo.png")}
          alt=""
          aria-hidden="true"
          className="h-8 w-8 object-contain"
        />
      </span>
    );
  }
  return (
    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-vk-violet text-sm font-bold text-white">
      {initial}
    </span>
  );
}

// Small avatar next to incoming messages — the real brand logo on a
// white circle for AI senders, the person's circle avatar otherwise.
function MessageAvatar({ sender }: { sender?: AuthorView | null }) {
  const url = sender?.avatar_url ?? "";
  if (url.endsWith(".svg")) {
    return (
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white ">
        <img
          src={assetUrl(url)}
          alt=""
          aria-hidden="true"
          className="h-6 w-6 object-contain"
        />
      </span>
    );
  }
  return (
    <Avatar
      username={sender?.username ?? "user"}
      displayName={sender?.display_name}
      avatarUrl={sender?.avatar_url}
      size="sm"
      ring={false}
    />
  );
}

function clockTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function dayLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], {
    day: "numeric",
    month: "short",
    year: d.getFullYear() === today.getFullYear() ? undefined : "numeric",
  });
}

function PresenceDot({ username }: { username: string }) {
  const p = presenceFor(username);
  if (p.status === "offline") return null;
  const color =
    p.status === "online"
      ? "bg-vk-online"
      : p.status === "idle"
        ? "bg-amber-400"
        : "bg-red-500";
  return (
    <span
      className={`absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-white dark:border-vk-dark-card ${color}`}
      title={p.status}
    />
  );
}

// Desktop left pane: the same conversations as the Messages list, so
// switching threads never loses your place. Hidden on mobile, where
// the back link returns to the full list.
function ConversationList({ currentId, token }: { currentId: string; token: string | null }) {
  const [conversations, setConversations] = useState<ConversationView[]>([]);
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    api
      .conversations(token)
      .then((res) => {
        if (!cancelled) setConversations(res.conversations);
      })
      .catch(() => {
        /* the thread itself still works without the list */
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const rows: { id: string; title: string; unread: number; other?: AuthorView }[] = [
    ...conversations.map((c) => ({
      id: c.id,
      title: c.other_user.display_name ?? c.other_user.username,
      unread: c.unread_count,
      other: c.other_user,
    })),
    ...(IS_DEMO
      ? [
          ...DEMO_GROUP_DMS.map((t) => ({ id: t.id, title: t.title, unread: t.unread })),
          ...DEMO_CHAT_THREADS.map((t) => ({ id: t.id, title: t.title, unread: t.unread })),
        ]
      : []),
  ];

  return (
    <nav aria-label="Conversations" className="hidden min-h-0 lg:block">
      <div className="h-full overflow-y-auto pr-1">
        <h2 className="pb-2 text-base font-semibold text-vk-text dark:text-vk-dark-text">
          <Link href="/messages" className="flex min-h-11 items-center rounded-lg px-2 hover:bg-vk-highlight dark:hover:bg-vk-dark-alt">
            Messages
          </Link>
        </h2>
        <ul className="divide-y divide-vk-divider dark:divide-vk-dark-border">
          {rows.map((row) => {
            const active = row.id === currentId;
            return (
              <li key={row.id}>
                <Link
                  href={`/messages/${row.id}`}
                  aria-current={active ? "page" : undefined}
                  className={`flex min-h-11 items-center gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-vk-highlight dark:hover:bg-vk-dark-alt ${
                    active ? "bg-vk-highlight dark:bg-vk-dark-alt" : ""
                  }`}
                >
                  {row.other ? (
                    <Avatar
                      username={row.other.username}
                      displayName={row.other.display_name}
                      avatarUrl={row.other.avatar_url}
                      size="sm"
                      ring={false}
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-vk-violet-soft text-sm font-bold text-vk-violet dark:bg-vk-dark-alt dark:text-vk-cyan-light"
                    >
                      {row.title.charAt(0)}
                    </span>
                  )}
                  <span
                    className={`min-w-0 flex-1 truncate text-[15px] text-vk-text dark:text-vk-dark-text ${
                      active || row.unread > 0 ? "font-semibold" : ""
                    }`}
                  >
                    {row.title}
                  </span>
                  {row.unread > 0 && !active && (
                    <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-vk-violet px-1.5 text-[11px] font-bold text-white">
                      {row.unread > 99 ? "99+" : row.unread}
                      <span className="sr-only"> unread</span>
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </nav>
  );
}

export default function ThreadClient({ id }: { id: string }) {
  const { token, user, loading } = useAuth();
  const router = useRouter();
  const [messages, setMessages] = useState<MessageView[]>([]);
  const [pageLoading, setPageLoading] = useState(true);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [safetyNotice, setSafetyNotice] = useState("");
  const [typing, setTyping] = useState(false);
  const [prefs, setPrefs] = useState<ChatPrefs>(() => loadChatPrefs());
  const [listOther, setListOther] = useState<AuthorView | null>(null);
  const [attachOpen, setAttachOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [reactions, setReactions] = useState<Record<string, string>>({});
  const [reactionFor, setReactionFor] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<{ id: string; body: string; name: string } | null>(null);
  const [replyQuotes, setReplyQuotes] = useState<Record<string, { body: string; name: string }>>({});
  const [threadSearchOpen, setThreadSearchOpen] = useState(false);
  const [threadQuery, setThreadQuery] = useState("");
  const [flashId, setFlashId] = useState<string | null>(null);
  const seenIdsRef = useRef<Set<string> | null>(null);
  const longPressRef = useRef<number>(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const nearBottomRef = useRef(true);
  const firstScrollRef = useRef(true);
  const lastSeenRef = useRef<string>("");

  // Group DM (demo only): the thread lives in demo-gamification, not
  // in the API — messages start here and sending stays local.
  const groupDm = IS_DEMO ? groupDmById(id) : undefined;
  const [localMessages, setLocalMessages] = useState<MessageView[]>(
    groupDm?.messages ?? [],
  );

  const shownMessages = groupDm ? localMessages : messages;

  // The component instance is reused when navigating between threads,
  // so the local group-DM messages reset when the thread id changes.
  useEffect(() => {
    setLocalMessages(groupDm?.messages ?? []);
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setPrefs(loadChatPrefs());
  }, []);

  // Restore this thread's unsent draft. Switching threads and coming
  // back never loses what you were writing.
  useEffect(() => {
    try {
      setBody(window.sessionStorage.getItem(`dixlen-draft-${id}`) ?? "");
    } catch {
      setBody("");
    }
    try { window.localStorage.setItem(`dixlen-read-${id}`, String(Date.now())); } catch { /* read marker is device-local only */ }
    setMenuOpen(false);
    setSafetyNotice("");
    setReplyTo(null);
    setReactionFor(null);
    setThreadQuery("");
    setThreadSearchOpen(false);
    seenIdsRef.current = null;
  }, [id]);

  const updateBody = (value: string) => {
    setBody(value);
    try {
      if (value) window.sessionStorage.setItem(`dixlen-draft-${id}`, value);
      else window.sessionStorage.removeItem(`dixlen-draft-${id}`);
    } catch {
      /* the draft simply stays in memory */
    }
  };

  // Demo-only typing simulation: in this 1:1 thread the other side
  // "types" on a slow cycle, so the indicator can be seen. No message
  // arrives at the end of it.
  useEffect(() => {
    if (!DEMO_TYPING_CHATS.includes(id)) return;
    let on = false;
    let timer = 0;
    const tick = () => {
      on = !on;
      setTyping(on);
      timer = window.setTimeout(tick, on ? 4000 : 9000);
    };
    timer = window.setTimeout(tick, 6000);
    return () => window.clearTimeout(timer);
  }, [id]);

  // Header identity comes from the conversation list too, so a new
  // or own-messages-only DM still shows who it is with (deriving it
  // from messages alone showed yourself, or nobody).
  useEffect(() => {
    if (!token || groupDm || (IS_DEMO && demoChatMeta(id))) return;
    let cancelled = false;
    api
      .conversations(token)
      .then((res) => {
        if (cancelled) return;
        const found = res.conversations.find((c) => c.id === id);
        if (found) setListOther(found.other_user);
      })
      .catch(() => {
        /* header falls back to message senders */
      });
    return () => {
      cancelled = true;
    };
  }, [token, id, groupDm]);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const res = await api.messages(token, id, 50);
      setMessages(res.messages);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setNotFound(true);
      else setError(err instanceof ApiError ? err.message : "Could not load messages.");
    }
  }, [token, id]);

  useEffect(() => {
    if (!loading && !user) router.replace("/");
  }, [loading, user, router]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  useEffect(() => {
    if (!token) return;
    if (groupDm) {
      setPageLoading(false);
      return;
    }
    setPageLoading(true);
    void load().finally(() => setPageLoading(false));
    // Refresh while the thread is open, so new replies arrive.
    const t = window.setInterval(() => void load(), 15000);
    return () => window.clearInterval(t);
  }, [token, load, groupDm]);

  useEffect(() => {
    firstScrollRef.current = true;
    nearBottomRef.current = true;
  }, [id]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || shownMessages.length === 0) return;
    const last = shownMessages[shownMessages.length - 1];
    // The 15s poll replaces the array even when nothing arrived;
    // only scroll when the newest message actually changed.
    if (lastSeenRef.current === last?.id && !firstScrollRef.current) return;
    lastSeenRef.current = last?.id ?? "";
    const mine = last?.sender_id === user?.id;
    if (firstScrollRef.current) {
      el.scrollTop = el.scrollHeight;
      firstScrollRef.current = false;
    } else if (mine || nearBottomRef.current) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }
  }, [shownMessages, user?.id]);

  useEffect(() => {
    const el = scrollRef.current;
    if (typing && el && nearBottomRef.current) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }
  }, [typing]);

  // Composer grows with the draft (it was fixed at one row, so long
  // messages scrolled invisibly inside a single line).
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [body]);

  const applyPrefs = (update: (p: ChatPrefs) => ChatPrefs) => {
    setPrefs((prev) => {
      const next = update(prev);
      updateChatPrefs(() => next);
      return next;
    });
  };

  const toggleList = (key: "pinned" | "archived" | "muted") => {
    applyPrefs((p) => ({
      ...p,
      [key]: p[key].includes(id)
        ? p[key].filter((x) => x !== id)
        : [...p[key], id],
    }));
  };

  const send = async () => {
    const text = body.trim();
    if (!text || sending) return;
    if (groupDm) {
      if (!user) return;
      let sender: AuthorView;
      try {
        sender = demoAuthor(user.username);
      } catch {
        sender = {
          id: user.id,
          username: user.username,
          display_name: null,
          avatar_url: null,
        };
      }
      const localId = `msg-local-${Date.now()}`;
      if (replyTo) setReplyQuotes((prev) => ({ ...prev, [localId]: { body: replyTo.body, name: replyTo.name } }));
      setLocalMessages((prev) => [
        ...prev,
        {
          id: localId,
          conversation_id: id,
          sender_id: user.id,
          sender,
          body: text,
          created_at: new Date().toISOString(),
        },
      ]);
      updateBody("");
      setReplyTo(null);
      return;
    }
    if (!token) return;
    setSending(true);
    try {
      const created = await api.sendMessage(token, id, text);
      if (replyTo) setReplyQuotes((prev) => ({ ...prev, [created.id]: { body: replyTo.body, name: replyTo.name } }));
      setMessages((prev) => [...prev, created]);
      updateBody("");
      setReplyTo(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not send the message.");
    } finally {
      setSending(false);
    }
  };

  if (loading || !user) {
    return (
      <p className="py-10 text-center text-sm font-medium text-vk-text-alt">
        Loading…
      </p>
    );
  }

  if (notFound) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <h1 className="text-2xl font-semibold text-vk-text dark:text-vk-dark-text">
          No conversation here
        </h1>
        <p className="mt-2 font-medium text-vk-text-alt">
          This conversation does not exist, or it is not yours.
        </p>
        <Link href="/messages" className="dx-btn dx-btn-primary mt-6">
          Back to messages
        </Link>
      </div>
    );
  }

  const other =
    listOther ??
    shownMessages.find((m) => m.sender_id !== user.id)?.sender ??
    shownMessages.find((m) => m.sender_id !== user.id)?.author;
  // Group / channel / AI threads (demo): the header comes from the
  // chat registry, not from a message sender.
  const meta = IS_DEMO ? demoChatMeta(id) : undefined;
  const isDm = !meta && !groupDm && !!other;
  const otherPresence = other ? presenceFor(other.username) : null;
  const streak = dmStreakFor(id);
  const isPinned = prefs.pinned.includes(id);
  const isArchived = prefs.archived.includes(id);
  const isMuted = prefs.muted.includes(id);

  const menuItem = (
    label: string,
    onClick: () => void,
    opts?: { checked?: boolean; danger?: boolean },
  ) => (
    <button
      key={label}
      type="button"
      role="menuitem"
      onClick={() => {
        onClick();
        setMenuOpen(false);
      }}
      className={`dx-menu-item justify-between ${opts?.danger ? "text-vk-red" : ""}`}
    >
      <span>{label}</span>
      {opts?.checked && <IconCheck className="h-4 w-4 shrink-0" aria-label="On" />}
    </button>
  );

  const personName = other?.display_name ?? other?.username ?? "this person";
  const pinnedMessage = IS_DEMO ? DEMO_PINNED_MESSAGES[id] : undefined;
  const visibleMessages = threadQuery.trim()
    ? shownMessages.filter((m) => m.body.toLowerCase().includes(threadQuery.trim().toLowerCase()))
    : shownMessages;
  if (seenIdsRef.current === null && shownMessages.length > 0) {
    seenIdsRef.current = new Set(shownMessages.map((m) => m.id));
  }
  const notConnected = (what: string) =>
    setSafetyNotice(
      IS_DEMO
        ? `${what} is not connected in this demo yet. Nothing was sent.`
        : `${what} is not available yet. Nothing was sent.`,
    );
  const jumpToMessage = (messageId: string) => {
    setThreadQuery("");
    setFlashId(messageId);
    window.setTimeout(() => {
      document
        .getElementById(`msg-${messageId}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 30);
    window.setTimeout(() => setFlashId(null), 1400);
  };

  return (
    <div className="-mb-[calc(5.5rem+env(safe-area-inset-bottom))] grid h-[calc(100dvh-8.5rem-env(safe-area-inset-bottom))] min-w-0 max-w-full grid-cols-[minmax(0,1fr)] lg:-mb-12 lg:h-[calc(100dvh-5rem)] lg:grid-cols-[320px_minmax(0,1fr)] lg:gap-8">
      <ConversationList currentId={id} token={token} />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-2 pb-3">
        <Link
          href="/messages"
          aria-label="Back to messages"
          className="dx-press flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-vk-highlight text-vk-text transition-colors hover:bg-vk-hover dark:bg-vk-dark-alt dark:text-vk-dark-text lg:hidden"
        >
          <IconChevronDown className="h-6 w-6 rotate-90" />
        </Link>
        {meta ? (
          <>
            <ThreadTile kind={meta.kind} initial={meta.initial} id={meta.id} />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2 truncate text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">
                {meta.title}
                {meta.kind === "ai" && (
                  <span className="shrink-0 text-xs font-normal text-vk-text-alt2 dark:text-vk-dark-muted2">
                    AI chat
                  </span>
                )}
              </span>
              <span className="block truncate text-xs font-medium text-vk-text-alt">
                {meta.subtitle}
              </span>
            </span>
          </>
        ) : groupDm ? (
          <>
            <span className="relative flex h-11 w-11 shrink-0 items-center justify-center">
              {groupDm.members.slice(0, 2).map((username, i) => {
                let avatarUrl: string | null = null;
                try {
                  avatarUrl = demoAuthor(username).avatar_url;
                } catch {
                  avatarUrl = null;
                }
                return (
                  <span
                    key={username}
                    className={`absolute h-7 w-7 overflow-hidden rounded-full border-2 border-white dark:border-vk-dark-card ${
                      i === 0 ? "left-0 top-0" : "bottom-0 right-0"
                    }`}
                  >
                    <img
                      src={assetUrl(avatarUrl ?? "/vk/default-avatar.jpg")}
                      alt=""
                      aria-hidden="true"
                      className="h-full w-full object-cover"
                    />
                  </span>
                );
              })}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">
                {groupDm.title}
              </span>
              <span className="block truncate text-xs font-medium text-vk-text-alt">
                Group DM · {groupDm.members.length + 1} people
              </span>
            </span>
          </>
        ) : (
          other && (
            <>
              <span className="relative shrink-0">
                <Link href={`/u/${other.username}`}>
                  <Avatar
                    username={other.username}
                    displayName={other.display_name}
                    avatarUrl={other.avatar_url}
                    size="sm"
                  />
                </Link>
                <PresenceDot username={other.username} />
              </span>
              <span className="min-w-0 flex-1">
                <Link
                  href={`/u/${other.username}`}
                  className="block truncate text-[15px] font-semibold text-vk-text hover:underline dark:text-vk-dark-text"
                >
                  {other.display_name ?? other.username}
                </Link>
                <span className="block truncate text-xs font-medium text-vk-text-alt">
                  {typing
                    ? IS_DEMO
                      ? "typing… (demo)"
                      : "typing…"
                    : otherPresence
                      ? presenceLabel(otherPresence)
                      : ""}
                </span>
              </span>
            </>
          )
        )}
        {meta?.kind !== "channel" && (
          <>
            <button
              type="button"
              onClick={() => notConnected("Voice calls")}
              aria-label="Voice call"
              className="dx-press hidden h-11 w-11 shrink-0 items-center justify-center rounded-full bg-vk-highlight text-vk-text hover:bg-vk-hover dark:bg-vk-dark-alt dark:text-vk-dark-text min-[420px]:flex"
            >
              <IconPhone className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => notConnected("Video calls")}
              aria-label="Video call"
              className="dx-press hidden h-11 w-11 shrink-0 items-center justify-center rounded-full bg-vk-highlight text-vk-text hover:bg-vk-hover dark:bg-vk-dark-alt dark:text-vk-dark-text min-[420px]:flex"
            >
              <IconVideo className="h-5 w-5" />
            </button>
          </>
        )}
        <button
          type="button"
          onClick={() => { setThreadSearchOpen((v) => !v); setThreadQuery(""); }}
          aria-label="Search in conversation"
          aria-expanded={threadSearchOpen}
          className="dx-press flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-vk-highlight text-vk-text hover:bg-vk-hover dark:bg-vk-dark-alt dark:text-vk-dark-text"
        >
          <IconSearch className="h-5 w-5" />
        </button>
        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="Conversation options"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            className="dx-press flex h-11 w-11 items-center justify-center rounded-full bg-vk-highlight text-vk-text hover:bg-vk-hover dark:bg-vk-dark-alt dark:text-vk-dark-text"
          >
            <IconDots className="h-5 w-5" />
          </button>
          {menuOpen && (
            <>
              <button
                type="button"
                aria-label="Close menu"
                className="fixed inset-0 z-20 cursor-default"
                onClick={() => setMenuOpen(false)}
              />
              <div role="menu" className="dx-menu absolute right-0 top-12 z-30 w-64">
                {menuItem("Chat info", () => setInfoOpen((v) => !v), {
                  checked: infoOpen,
                })}
                {menuItem(isMuted ? "Unmute" : "Mute", () => toggleList("muted"), {
                  checked: isMuted,
                })}
                {menuItem(isPinned ? "Unpin" : "Pin to top", () => toggleList("pinned"), {
                  checked: isPinned,
                })}
                {menuItem(isArchived ? "Unarchive" : "Archive", () => {
                  toggleList("archived");
                  if (!isArchived) router.push("/messages");
                })}
                <div className="my-1 border-t border-vk-divider dark:border-vk-dark-border" />
                {menuItem(
                  isDm ? `Block ${personName}` : "Block",
                  () =>
                    setSafetyNotice(
                      IS_DEMO
                        ? "Blocking is not available in this demo yet. You can mute or archive this chat now, and message requests keep strangers out of your inbox."
                        : "Blocking is not available yet. You can mute or archive this chat now.",
                    ),
                  { danger: true },
                )}
                {menuItem(
                  "Report conversation",
                  () =>
                    setSafetyNotice(
                      IS_DEMO
                        ? "Reporting is not available in this demo yet. Nothing was sent. You can mute or archive this chat now."
                        : "Reporting is not available yet. Nothing was sent. You can mute or archive this chat now.",
                    ),
                  { danger: true },
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {pinnedMessage && (
        <button
          type="button"
          onClick={() => jumpToMessage(pinnedMessage.messageId)}
          className="dx-pop mb-2 flex shrink-0 items-center gap-3 rounded-2xl bg-vk-highlight px-4 py-2.5 text-left transition-colors hover:bg-vk-hover dark:bg-vk-dark-alt dark:hover:bg-vk-dark-border"
        >
          <span className="h-9 w-1 shrink-0 rounded-full bg-vk-violet" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 text-[13px] font-bold text-vk-violet dark:text-vk-cyan-light">
              <IconThumbtack className="h-3.5 w-3.5" /> Pinned message
            </span>
            <span className="block truncate text-sm text-vk-text-alt dark:text-vk-dark-muted">
              {pinnedMessage.body}
            </span>
          </span>
        </button>
      )}

      {threadSearchOpen && (
        <div className="dx-pop mb-2 flex shrink-0 items-center gap-2 rounded-full bg-vk-highlight py-1 pl-4 pr-1.5 focus-within:bg-white focus-within:ring-2 focus-within:ring-vk-violet dark:bg-vk-dark-alt dark:focus-within:bg-vk-dark-card">
          <IconSearch className="h-5 w-5 shrink-0 text-vk-text-alt2 dark:text-vk-dark-muted" />
          <input
            type="search"
            value={threadQuery}
            onChange={(e) => setThreadQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") { setThreadQuery(""); setThreadSearchOpen(false); } }}
            placeholder="Search in conversation"
            aria-label="Search in conversation"
            autoFocus
            className="min-w-0 flex-1 bg-transparent text-base text-vk-text outline-none placeholder:text-vk-text-alt2 dark:text-vk-dark-text dark:placeholder:text-vk-dark-muted2 [&::-webkit-search-cancel-button]:hidden"
          />
          {threadQuery && (
            <span className="shrink-0 text-xs font-semibold text-vk-text-alt2 dark:text-vk-dark-muted2">
              {visibleMessages.length} found
            </span>
          )}
          <button
            type="button"
            onClick={() => { setThreadQuery(""); setThreadSearchOpen(false); }}
            aria-label="Close conversation search"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-vk-text-alt hover:bg-vk-hover dark:text-vk-dark-muted dark:hover:bg-vk-dark-border"
          >
            <IconX className="h-4 w-4" />
          </button>
        </div>
      )}

      {safetyNotice && (
        <div
          role="status"
          className="mt-3 flex shrink-0 items-start justify-between gap-3 rounded-xl bg-vk-highlight px-4 py-3 dark:bg-vk-dark-alt"
        >
          <p className="text-sm leading-6 text-vk-text dark:text-vk-dark-text">
            {safetyNotice}
          </p>
          <button
            type="button"
            onClick={() => setSafetyNotice("")}
            aria-label="Dismiss"
            className="dx-icon-btn -mr-2 -mt-1 shrink-0"
          >
            <IconX className="h-5 w-5" />
          </button>
        </div>
      )}

      {/* Chat info: participants, presence, streak,
          and the encryption state, stated plainly. */}
      {infoOpen && (
        <section className="dx-card mt-3 max-h-[45%] shrink-0 overflow-y-auto p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
              Chat info
            </h2>
            <button
              type="button"
              onClick={() => setInfoOpen(false)}
              aria-label="Close chat info"
              className="dx-icon-btn -mr-2"
            >
              <IconX className="h-5 w-5" />
            </button>
          </div>
          {isDm && other && (
            <p className="mt-2 text-sm font-medium leading-6 text-vk-text-alt">
              <Link href={`/u/${other.username}`} className="font-semibold text-vk-violet hover:underline dark:text-vk-cyan-light">
                {other.display_name ?? other.username}
              </Link>
              {". "}
              {otherPresence ? presenceLabel(otherPresence) : ""}
              {streak && streak.optedIn && streak.days > 0 && (
                <> Streak: {streak.days} days. Only you two can see it.</>
              )}
            </p>
          )}
          {groupDm && (
            <div className="mt-2">
              <p className="text-sm font-medium leading-6 text-vk-text-alt">
                A group DM with {groupDm.members.length + 1} people, up to
                10. Group DMs are DMs, not groups: a group chat lives
                inside its group, this lives in Messages.
              </p>
              <ul className="mt-3 space-y-2">
                {["marina", ...groupDm.members].map((username) => {
                  let author: AuthorView | null = null;
                  try {
                    author = demoAuthor(username);
                  } catch {
                    author = null;
                  }
                  if (!author) return null;
                  return (
                    <li key={username} className="flex items-center gap-2">
                      <Avatar
                        username={author.username}
                        displayName={author.display_name}
                        avatarUrl={author.avatar_url}
                        size="sm"
                        ring={false}
                      />
                      <span className="text-sm font-bold text-vk-text dark:text-vk-dark-text">
                        {author.display_name ?? author.username}
                        {username === "marina" && (
                          <span className="ml-2 text-xs font-bold text-vk-text-alt2">
                            (you)
                          </span>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {meta?.kind === "ai" && (
            <p className="mt-2 text-sm font-medium leading-6 text-vk-text-alt">
              This is a demo chat. Replies are canned examples, not a
              live AI.
            </p>
          )}
          {meta?.kind === "group" && (
            <p className="mt-2 text-sm font-medium leading-6 text-vk-text-alt">
              This is a group-channel chat. It lives inside its group, not
              in your DMs. The full group (channels, members, roles) opens
              from the group page.
            </p>
          )}

          <div className="mt-5 border-t border-vk-divider pt-4 dark:border-vk-dark-border">
            <h3 className="text-sm font-bold text-vk-text dark:text-vk-dark-text">
              Encryption, stated plainly
            </h3>
            <p className="mt-1 text-sm font-medium leading-6 text-vk-text-alt">
              This is a demo preview: these messages live on this device
              only, and they are <strong>not end-to-end encrypted</strong>.
              In the real Dixlen, messages will be encrypted in transit
              and stored encrypted on Dixlen&apos;s servers. They will
              still not be end-to-end encrypted, so reported messages can
              be reviewed and abuse can be stopped. We will never claim
              encryption we don&apos;t have.
            </p>
          </div>
        </section>
      )}

      {error && (
        <p role="alert" className="mt-3 shrink-0 rounded-xl border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-semibold text-vk-error dark:bg-red-950/40">
          {error}
        </p>
      )}

      <div
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          nearBottomRef.current =
            el.scrollHeight - el.scrollTop - el.clientHeight < 120;
        }}
        className="dx-chat-wallpaper min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-[24px] border border-vk-divider px-3 py-4 dark:border-vk-dark-border sm:px-4"
        aria-label="Messages"
      >
      {pageLoading ? (
        <p className="py-10 text-center text-sm font-medium text-vk-text-alt">
          Loading messages…
        </p>
      ) : visibleMessages.length === 0 ? (
        <div className="flex h-full items-center justify-center px-6 text-center">
          <p className="text-sm font-medium text-vk-text-alt">
            {threadQuery.trim()
              ? `No messages match "${threadQuery.trim()}".`
              : "No messages yet. Say hello below."}
          </p>
        </div>
      ) : (
        <div>
          {!threadQuery.trim() && (
            <div className="dx-row-in mx-auto mb-2 flex max-w-sm flex-col items-center px-4 pb-2 pt-4 text-center">
              {meta ? (
                <ThreadTile kind={meta.kind} initial={meta.initial} id={meta.id} />
              ) : groupDm ? (
                <span className="flex h-16 w-16 items-center justify-center rounded-full bg-vk-violet text-xl font-bold text-white">
                  {groupDm.title.charAt(0)}
                </span>
              ) : other ? (
                <Avatar username={other.username} displayName={other.display_name} avatarUrl={other.avatar_url} size="lg" />
              ) : null}
              <p className="mt-3 text-lg font-bold text-vk-text dark:text-vk-dark-text">
                {meta?.title ?? groupDm?.title ?? personName}
              </p>
              <p className="mt-0.5 text-sm font-medium text-vk-text-alt dark:text-vk-dark-muted">
                {meta
                  ? meta.subtitle
                  : groupDm
                    ? `Group DM · ${groupDm.members.length + 1} people`
                    : other
                      ? `@${other.username}${otherPresence ? ` · ${presenceLabel(otherPresence)}` : ""}`
                      : ""}
              </p>
              <p className="mt-2 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
                This is the very beginning of your conversation
                {meta?.kind === "channel" ? " in this channel" : ""}.
                Messages here are not end-to-end encrypted.
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {isDm && other && (
                  <Link href={`/u/${other.username}`} className="dx-btn dx-btn-secondary px-5">
                    View profile
                  </Link>
                )}
                {meta?.kind === "group" && (
                  <Link href="/groups" className="dx-btn dx-btn-secondary px-5">
                    Open group
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => setInfoOpen(true)}
                  className="dx-btn dx-btn-secondary px-5"
                >
                  Chat info
                </button>
              </div>
              {isDm && (
                <div className="mt-3 flex items-center gap-2 border-t border-vk-divider pt-3 dark:border-vk-dark-border">
                  <button
                    type="button"
                    onClick={() =>
                      setSafetyNotice(
                        IS_DEMO
                          ? "Blocking is not available in this demo yet. You can mute or archive this chat now, and message requests keep strangers out of your inbox."
                          : "Blocking is not available yet. You can mute or archive this chat now.",
                      )
                    }
                    className="dx-btn dx-btn-danger px-4"
                  >
                    Block
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSafetyNotice(
                        IS_DEMO
                          ? "Reporting is not available in this demo yet. Nothing was sent. You can mute or archive this chat now."
                          : "Reporting is not available yet. Nothing was sent. You can mute or archive this chat now.",
                      )
                    }
                    className="dx-btn dx-btn-danger px-4"
                  >
                    Report
                  </button>
                </div>
              )}
            </div>
          )}
          {visibleMessages.map((m, i) => {
            const mine = m.sender_id === user.id;
            const prev = visibleMessages[i - 1];
            const next = visibleMessages[i + 1];
            const senderKey = m.sender_id ?? m.sender?.username ?? "";
            const groupedWithPrev =
              !!prev &&
              (prev.sender_id ?? prev.sender?.username ?? "") === senderKey &&
              Date.parse(m.created_at) - Date.parse(prev.created_at) < 120 * 60_000;
            const lastOfGroup =
              !next ||
              (next.sender_id ?? next.sender?.username ?? "") !== senderKey ||
              Date.parse(next.created_at) - Date.parse(m.created_at) >= 120 * 60_000;
            const newDay =
              !prev ||
              new Date(prev.created_at).toDateString() !==
                new Date(m.created_at).toDateString();
            return (
              <div key={m.id}>
                {newDay && (
                  <div className="flex items-center gap-3 py-3" aria-label={dayLabel(m.created_at)}>
                    <span className="h-px flex-1 bg-vk-border/70 dark:bg-vk-dark-border" aria-hidden="true" />
                    <span className="rounded-full bg-white/80 px-3 py-1 text-xs font-semibold text-vk-text-alt shadow-sm dark:bg-vk-dark-alt dark:text-vk-dark-muted">
                      {dayLabel(m.created_at)}
                    </span>
                    <span className="h-px flex-1 bg-vk-border/70 dark:bg-vk-dark-border" aria-hidden="true" />
                  </div>
                )}
                <div
                  id={`msg-${m.id}`}
                  className={`group relative flex items-end gap-2 ${mine ? "justify-end" : "justify-start"} ${groupedWithPrev && !newDay ? "mt-1" : "mt-3"} ${seenIdsRef.current && !seenIdsRef.current.has(m.id) ? `dx-msg-in ${mine ? "" : "dx-msg-in-left"}` : ""}`}
                >
                  {!mine &&
                    (lastOfGroup ? (
                      <MessageAvatar sender={m.sender ?? m.author} />
                    ) : (
                      <span className="w-11 shrink-0" aria-hidden="true" />
                    ))}
                  <div
                    onPointerDown={() => {
                      longPressRef.current = window.setTimeout(
                        () => setReactionFor(m.id),
                        450,
                      );
                    }}
                    onPointerUp={() => window.clearTimeout(longPressRef.current)}
                    onPointerLeave={() => window.clearTimeout(longPressRef.current)}
                    className={`relative max-w-[80%] px-4 py-2.5 shadow-sm sm:max-w-[70%] ${
                      mine
                        ? `rounded-[20px] bg-vk-violet text-white ${lastOfGroup ? "rounded-br-md" : ""}`
                        : `rounded-[20px] bg-white text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text ${lastOfGroup ? "rounded-bl-md" : ""}`
                    } ${flashId === m.id ? "dx-flash" : ""} ${reactions[m.id] ? "mb-3" : ""}`}
                  >
                    {replyQuotes[m.id] && (
                      <p className={`mb-1.5 rounded-xl border-l-[3px] px-2.5 py-1.5 text-[13px] leading-5 ${mine ? "border-white/70 bg-white/15 text-white/90" : "border-vk-violet bg-vk-violet-soft text-vk-text-alt dark:bg-vk-dark-card dark:text-vk-dark-muted"}`}>
                        <span className="block font-bold">{replyQuotes[m.id].name}</span>
                        <span className="line-clamp-2">{replyQuotes[m.id].body}</span>
                      </p>
                    )}
                    {!mine && !groupedWithPrev && (groupDm || meta?.kind === "group") && (
                      <p className="text-xs font-semibold text-vk-text-alt dark:text-vk-dark-muted">
                        {m.sender?.display_name ?? m.sender?.username ?? "Someone"}
                      </p>
                    )}
                    <p className="whitespace-pre-wrap break-words text-[15px] leading-6">
                      {m.body}
                    </p>
                    <p
                      className={`mt-1 flex items-center justify-end gap-1 text-[11px] font-medium ${
                        mine ? "text-white/80" : "text-vk-text-alt2 dark:text-vk-dark-muted2"
                      }`}
                    >
                      {clockTime(m.created_at)}
                      {mine && (
                        <>
                          <IconCheck className="h-3.5 w-3.5" />
                          <span className="sr-only">Sent</span>
                        </>
                      )}
                    </p>
                    {reactions[m.id] && (
                      <span
                        className={`dx-reaction-pop absolute -bottom-3 ${mine ? "left-2" : "right-2"} flex h-6 min-w-6 items-center justify-center rounded-full bg-white px-1 text-sm shadow-md ring-1 ring-black/5 dark:bg-vk-dark-card`}
                        aria-label={`Your reaction: ${reactions[m.id]} (on this device only)`}
                      >
                        {reactions[m.id]}
                      </span>
                    )}
                    {m.views !== undefined && (
                      <p
                        className={`mt-0.5 flex items-center justify-end gap-1 text-[11px] font-medium ${
                          mine ? "text-white/80" : "text-vk-text-alt2 dark:text-vk-dark-muted2"
                        }`}
                      >
                        <IconIgEye className="h-3.5 w-3.5" />
                        {fmtK(m.views)} views
                      </p>
                    )}
                  </div>
                  <span className={`relative shrink-0 ${mine ? "order-first" : ""}`}>
                    <button
                      type="button"
                      onClick={() => setReactionFor(reactionFor === m.id ? null : m.id)}
                      aria-label="React or reply"
                      aria-expanded={reactionFor === m.id}
                      className="dx-press flex h-9 w-9 items-center justify-center rounded-full bg-white/80 text-vk-text-alt opacity-0 shadow-sm transition-opacity hover:opacity-100 focus-visible:opacity-100 group-hover:opacity-100 dark:bg-vk-dark-alt dark:text-vk-dark-muted max-lg:opacity-60"
                    >
                      <IconSmile className="h-5 w-5" />
                    </button>
                    {reactionFor === m.id && (
                      <span className={`dx-pop absolute bottom-full z-20 mb-1 flex items-center gap-0.5 rounded-full bg-white p-1 shadow-vk-over ring-1 ring-black/5 dark:bg-vk-dark-card ${mine ? "left-0" : "right-0"}`}>
                        {["❤️", "😂", "🔥", "👍", "😮", "😢"].map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            aria-label={`React ${emoji} (saved on this device only)`}
                            onClick={() => {
                              setReactions((prev) => {
                                const next = { ...prev };
                                if (next[m.id] === emoji) delete next[m.id];
                                else next[m.id] = emoji;
                                return next;
                              });
                              setReactionFor(null);
                            }}
                            className="dx-press flex h-10 w-10 items-center justify-center rounded-full text-xl hover:bg-vk-highlight dark:hover:bg-vk-dark-alt"
                          >
                            {emoji}
                          </button>
                        ))}
                        <button
                          type="button"
                          aria-label="Reply to this message"
                          onClick={() => {
                            setReplyTo({
                              id: m.id,
                              body: m.body,
                              name: mine ? "You" : (m.sender?.display_name ?? m.sender?.username ?? personName),
                            });
                            setReactionFor(null);
                            composerRef.current?.focus();
                          }}
                          className="dx-press flex h-10 w-10 items-center justify-center rounded-full text-vk-text-alt hover:bg-vk-highlight dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
                        >
                          <IconReply className="h-5 w-5" />
                        </button>
                      </span>
                    )}
                  </span>
                </div>
              </div>
            );
          })}
          {typing && (
            <div className="mt-3 flex items-end gap-2" role="status" aria-label="Typing">
              {other && <MessageAvatar sender={other} />}
              <span className="flex items-center gap-1 rounded-2xl rounded-bl-md bg-vk-highlight px-4 py-3.5 dark:bg-vk-dark-alt" aria-hidden="true">
                <span className="h-1.5 w-1.5 dx-typing-dot rounded-full bg-vk-text-alt2" />
                <span className="h-1.5 w-1.5 dx-typing-dot rounded-full bg-vk-text-alt2 [animation-delay:150ms]" />
                <span className="h-1.5 w-1.5 dx-typing-dot rounded-full bg-vk-text-alt2 [animation-delay:300ms]" />
              </span>
            </div>
          )}
        </div>
      )}
      </div>

      {meta?.kind === "channel" ? (
        <p className="shrink-0 rounded-xl bg-vk-highlight px-4 py-3 text-center text-sm text-vk-text-alt dark:bg-vk-dark-alt dark:text-vk-dark-muted">
          This is a channel. Only admins can post here.
        </p>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
          className="relative shrink-0 pb-3 pt-2 lg:pb-4"
        >
          {replyTo && (
            <div className="dx-pop mb-2 flex items-center gap-3 rounded-2xl bg-vk-highlight px-4 py-2.5 dark:bg-vk-dark-alt">
              <span className="h-9 w-1 shrink-0 rounded-full bg-vk-violet" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-bold text-vk-violet dark:text-vk-cyan-light">
                  Reply to {replyTo.name}
                </span>
                <span className="block truncate text-sm text-vk-text-alt dark:text-vk-dark-muted">
                  {replyTo.body}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setReplyTo(null)}
                aria-label="Cancel reply"
                className="dx-icon-btn shrink-0"
              >
                <IconX className="h-5 w-5" />
              </button>
            </div>
          )}
          {emojiOpen && (
            <div className="dx-pop mb-2 flex flex-wrap gap-1 rounded-[24px] bg-white p-2 shadow-vk-over ring-1 ring-black/5 dark:bg-vk-dark-card" aria-label="Emoji picker">
              {["😀","😂","🥰","😍","😎","🤔","😢","😡","👍","👏","🙏","🔥","❤️","🎉","👀","💯"].map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  aria-label={`Insert ${emoji}`}
                  onClick={() => {
                    updateBody(body + emoji);
                    composerRef.current?.focus();
                  }}
                  className="dx-press flex h-11 w-11 items-center justify-center rounded-full text-[22px] hover:bg-vk-highlight dark:hover:bg-vk-dark-alt"
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}
          {attachOpen && (
            <>
              <button
                type="button"
                aria-label="Close attach menu"
                className="fixed inset-0 z-20 cursor-default"
                onClick={() => setAttachOpen(false)}
              />
              <div className="dx-pop absolute bottom-full left-0 z-30 mb-2 w-64 rounded-[24px] bg-white p-2 shadow-vk-over ring-1 ring-black/5 dark:bg-vk-dark-card" role="menu" aria-label="Attach">
                {[
                  { label: "Camera", icon: <IconCamera className="h-5 w-5" /> },
                  { label: "Photo or video", icon: <IconImage className="h-5 w-5" /> },
                  { label: "Sticker", icon: <IconSticker className="h-5 w-5" /> },
                  { label: "Gift", icon: <IconGift className="h-5 w-5" /> },
                  { label: "File", icon: <IconAttach className="h-5 w-5" /> },
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAttachOpen(false);
                      notConnected(item.label);
                    }}
                    className="dx-menu-item"
                  >
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-vk-violet-soft text-vk-violet dark:bg-vk-dark-alt dark:text-vk-cyan-light">
                      {item.icon}
                    </span>
                    {item.label}
                  </button>
                ))}
              </div>
            </>
          )}
          <div className="flex items-end gap-2">
            <button
              type="button"
              onClick={() => { setAttachOpen((v) => !v); setEmojiOpen(false); }}
              aria-label="Attach"
              aria-expanded={attachOpen}
              className={`dx-press flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white transition-transform duration-300 ${attachOpen ? "rotate-45 bg-neutral-500" : "bg-vk-violet"}`}
            >
              <IconPlus className="h-6 w-6" />
            </button>
            <div className="flex min-w-0 flex-1 items-end gap-1 rounded-[26px] border border-vk-border bg-white pl-2 pr-1.5 py-1.5 transition-shadow focus-within:ring-2 focus-within:ring-vk-violet dark:border-vk-dark-border dark:bg-vk-dark-card">
              <button
                type="button"
                onClick={() => { setEmojiOpen((v) => !v); setAttachOpen(false); }}
                aria-label="Emoji"
                aria-expanded={emojiOpen}
                className="dx-press flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-vk-text-alt hover:bg-vk-highlight dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
              >
                <IconSmile className="h-6 w-6" />
              </button>
              <textarea
                ref={composerRef}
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
                maxLength={5000}
                placeholder={
                  meta?.kind === "ai"
                    ? `Message ${meta.title}…`
                    : meta?.kind === "group"
                      ? `Message ${meta.title}…`
                      : groupDm
                        ? `Message ${groupDm.title}…`
                        : "Message…"
                }
                aria-label="Write a message"
                className="max-h-32 min-h-10 min-w-0 flex-1 resize-none overflow-y-auto bg-transparent py-2 text-base leading-6 text-vk-text outline-none placeholder:text-vk-text-alt2 dark:text-vk-dark-text dark:placeholder:text-vk-dark-muted2"
              />
              <button
                type="button"
                onClick={() => notConnected("Camera")}
                aria-label="Camera"
                className="dx-press hidden h-10 w-10 shrink-0 items-center justify-center rounded-full text-vk-text-alt hover:bg-vk-highlight dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt min-[420px]:flex"
              >
                <IconCamera className="h-6 w-6" />
              </button>
            </div>
            {/* Mic morphs to Send when there is text (Telegram). */}
            <span className="relative h-12 w-12 shrink-0">
              <button
                type="button"
                onClick={() => notConnected("Voice messages")}
                aria-label="Voice message"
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
      )}
      </div>
    </div>
  );
}
