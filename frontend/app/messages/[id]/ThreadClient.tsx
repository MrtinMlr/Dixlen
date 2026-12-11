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
import { DEMO_CHAT_THREADS, demoAuthor, demoChatMeta } from "../../../lib/demo-data";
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
import { IconCheck, IconChevronDown, IconDots, IconIgEye, IconSend, IconX } from "../../../components/icons";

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
    setMenuOpen(false);
    setSafetyNotice("");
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
      setLocalMessages((prev) => [
        ...prev,
        {
          id: `msg-local-${Date.now()}`,
          conversation_id: id,
          sender_id: user.id,
          sender,
          body: text,
          created_at: new Date().toISOString(),
        },
      ]);
      updateBody("");
      return;
    }
    if (!token) return;
    setSending(true);
    try {
      const created = await api.sendMessage(token, id, text);
      setMessages((prev) => [...prev, created]);
      updateBody("");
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

  return (
    <div className="-mb-[calc(5.5rem+env(safe-area-inset-bottom))] flex h-[calc(100dvh-8.5rem-env(safe-area-inset-bottom))] flex-col lg:-mb-12 lg:grid lg:h-[calc(100dvh-5rem)] lg:grid-cols-[320px_minmax(0,1fr)] lg:gap-8">
      <ConversationList currentId={id} token={token} />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-vk-divider pb-3 dark:border-vk-dark-border">
        <Link
          href="/messages"
          aria-label="Back to messages"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-vk-text transition-colors hover:bg-vk-highlight dark:text-vk-dark-text dark:hover:bg-vk-dark-alt lg:hidden"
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
        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="Conversation options"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            className="dx-icon-btn"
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
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 py-4"
        aria-label="Messages"
      >
      {pageLoading ? (
        <p className="py-10 text-center text-sm font-medium text-vk-text-alt">
          Loading messages…
        </p>
      ) : shownMessages.length === 0 ? (
        <div className="flex h-full items-center justify-center px-6 text-center">
          <p className="text-sm font-medium text-vk-text-alt">
            No messages yet. Say hello below.
          </p>
        </div>
      ) : (
        <div>
          {shownMessages.map((m, i) => {
            const mine = m.sender_id === user.id;
            const prev = shownMessages[i - 1];
            const next = shownMessages[i + 1];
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
                  <p className="py-3 text-center">
                    <span className="rounded-full bg-vk-highlight px-3 py-1 text-xs font-semibold text-vk-text-alt dark:bg-vk-dark-alt dark:text-vk-dark-muted">
                      {dayLabel(m.created_at)}
                    </span>
                  </p>
                )}
                <div
                  className={`flex items-end gap-2 ${mine ? "justify-end" : "justify-start"} ${groupedWithPrev && !newDay ? "mt-1" : "mt-3"}`}
                >
                  {!mine &&
                    (lastOfGroup ? (
                      <MessageAvatar sender={m.sender ?? m.author} />
                    ) : (
                      <span className="w-11 shrink-0" aria-hidden="true" />
                    ))}
                  <div
                    className={`max-w-[80%] px-4 py-2.5 sm:max-w-[70%] ${
                      mine
                        ? `rounded-2xl bg-vk-violet text-white ${lastOfGroup ? "rounded-br-md" : ""}`
                        : `rounded-2xl bg-vk-highlight text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text ${lastOfGroup ? "rounded-bl-md" : ""}`
                    }`}
                  >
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
                </div>
              </div>
            );
          })}
          {typing && (
            <div className="mt-3 flex items-end gap-2" role="status" aria-label="Typing">
              {other && <MessageAvatar sender={other} />}
              <span className="flex items-center gap-1 rounded-2xl rounded-bl-md bg-vk-highlight px-4 py-3.5 dark:bg-vk-dark-alt" aria-hidden="true">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-vk-text-alt2" />
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-vk-text-alt2 [animation-delay:150ms]" />
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-vk-text-alt2 [animation-delay:300ms]" />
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
          className="shrink-0 border-t border-vk-divider bg-vk-bg pb-3 pt-3 dark:border-vk-dark-border dark:bg-vk-dark-bg lg:pb-4"
        >
          <div className="flex items-end gap-2">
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
                      : "Write a message…"
              }
              aria-label="Write a message"
              className="max-h-32 min-h-11 min-w-0 flex-1 resize-none overflow-y-auto rounded-3xl border border-vk-border bg-white px-4 py-2.5 text-base leading-6 text-vk-text outline-none placeholder:text-vk-text-alt2 focus:border-vk-violet dark:border-vk-dark-border dark:bg-vk-dark-card dark:text-vk-dark-text dark:placeholder:text-vk-dark-muted2"
            />
            <button
              type="submit"
              disabled={!body.trim() || sending}
              aria-label="Send message"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-vk-violet text-white transition-colors hover:bg-vk-violet-hover disabled:opacity-40"
            >
              <IconSend className="h-5 w-5" />
            </button>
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
