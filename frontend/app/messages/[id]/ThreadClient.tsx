// One conversation thread: 1:1 DM, group DM, group-channel chat,
// channel or AI chat — same Telegram template as the real thread
// (pill header, pinned bar, wallpaper, grouped bubbles, reactions,
// reply quotes, stickers/photos/files, attach sheet, long-press
// menu, swipe-to-reply, forward picker). In the Marina demo all of
// it is device-local: reactions, edits, pins, hides and sent
// stickers/photos live in this browser only, and the UI says so
// where it matters. On desktop the conversation list stays in the
// left pane; on mobile it is list-to-thread with a back link.
// Drafts survive switching threads (session storage). Enter sends,
// Shift+Enter adds a new line.
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Avatar } from "../../../components/Avatar";
import { api, ApiError, fmtK, type AuthorView, type ConversationView } from "../../../lib/api";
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
  IconCheck,
  IconChevronDown,
  IconDots,
  IconIgEye,
  IconMic,
  IconMute,
  IconPhone,
  IconSearch,
  IconSend,
  IconSmile,
  IconThumbtack,
  IconUsers,
  IconVolume,
  IconX,
} from "../../../components/icons";
import {
  EmojiPanel,
  StickerPanel,
  parseSticker,
  stickerPreview,
} from "../../../components/StickerPanel";
import {
  AttachSheet,
  ConfirmDialog,
  ForwardPicker,
  IconDownload,
  IconFileDoc,
  MessageContextMenu,
  SwipeToReply,
  Ticks,
  WallpaperLayer,
  clockTime,
  dayLabel,
  fileSize,
  menuIcons,
  useWallpaper,
  type ContextMenuAction,
  type ForwardTarget,
} from "../ChatBits";
import {
  ChatProfileSheet,
  HeartBurst,
  NotifyPrompt,
  extractLinks,
  useDoubleTapHeart,
  useThreadViewportStyle,
  writeGroupHandoff,
  type ChatSharedLink,
  type ChatSharedMedia,
  type ChatSharedRepost,
} from "../ChatProfile";

// Demo message: the API MessageView plus the local-only kinds the
// Telegram UI sends (sticker/photo/file never leave this device).
interface DemoMsg {
  id: string;
  conversation_id: string;
  sender_id?: string;
  sender?: AuthorView;
  author?: AuthorView;
  body: string;
  created_at: string;
  views?: number;
  kind?: "text" | "sticker" | "image" | "file";
  sticker_id?: string;
  media_url?: string;
  media_name?: string;
  media_size?: number;
  forwarded?: boolean;
}

interface DemoChatLocal {
  reactions: Record<string, string[]>;
  edited: Record<string, string>;
  hidden: string[];
  pinned: { messageId: string; body: string } | null | undefined;
  clearedAt: number;
}

const EMPTY_LOCAL: DemoChatLocal = {
  reactions: {},
  edited: {},
  hidden: [],
  pinned: undefined,
  clearedAt: 0,
};

function loadLocal(id: string): DemoChatLocal {
  try {
    const raw = window.localStorage.getItem(`dixlen-demo-chat-${id}`);
    if (!raw) return EMPTY_LOCAL;
    return { ...EMPTY_LOCAL, ...(JSON.parse(raw) as Partial<DemoChatLocal>) };
  } catch {
    return EMPTY_LOCAL;
  }
}

function msgPreview(m: DemoMsg): string {
  if (m.kind === "sticker") return stickerPreview(m.sticker_id);
  if (m.kind === "image") return m.body ? `Photo · ${m.body}` : "Photo";
  if (m.kind === "file") return m.media_name || "File";
  return m.body;
}

// Thread header tile for a group / channel / AI chat: a circle tile —
// letter for groups, the Dixlen logo for the channel — and the real
// brand logo on a white circle for AI.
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
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white">
        <img
          src={assetUrl(id === "ai-claude" ? "/ai/claude.svg" : "/ai/chatgpt.svg")}
          alt=""
          aria-hidden="true"
          className="h-7 w-7 object-contain"
        />
      </span>
    );
  }
  if (kind === "channel") {
    return (
      <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white dark:bg-vk-dark-alt">
        <img src={assetUrl("/vk/logo.png")} alt="" aria-hidden="true" className="h-8 w-8 object-contain" />
        <span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-vk-highlight bg-vk-violet text-white dark:border-vk-dark-alt">
          <IconVolume className="h-3 w-3" />
        </span>
      </span>
    );
  }
  return (
    <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-vk-violet text-sm font-bold text-white">
      {initial}
      <span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-vk-highlight bg-vk-violet text-white dark:border-vk-dark-alt">
        <IconUsers className="h-3 w-3" />
      </span>
    </span>
  );
}

function PresenceDot({ username }: { username: string }) {
  const p = presenceFor(username);
  if (p.status === "offline") return null;
  const color =
    p.status === "online" ? "bg-vk-online" : p.status === "idle" ? "bg-amber-400" : "bg-red-500";
  return (
    <span
      className={`absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-white dark:border-vk-dark-card ${color}`}
      title={p.status}
    />
  );
}

// Desktop left pane: the same conversations as the Messages list.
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
  const { token, user, loading, realUser } = useAuth();
  const router = useRouter();
  const [messages, setMessages] = useState<DemoMsg[]>([]);
  const [pageLoading, setPageLoading] = useState(true);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [typing, setTyping] = useState(false);
  const [prefs, setPrefs] = useState<ChatPrefs>(() => loadChatPrefs());
  const [listOther, setListOther] = useState<AuthorView | null>(null);
  const [panel, setPanel] = useState<"none" | "emoji" | "sticker">("none");
  const [attachOpen, setAttachOpen] = useState(false);
  const [local, setLocal] = useState<DemoChatLocal>(EMPTY_LOCAL);
  const [extraLocal, setExtraLocal] = useState<DemoMsg[]>([]);
  const [replyTo, setReplyTo] = useState<DemoMsg | null>(null);
  const [editing, setEditing] = useState<DemoMsg | null>(null);
  const [replyQuotes, setReplyQuotes] = useState<Record<string, { body: string; name: string }>>({});
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchIdx, setSearchIdx] = useState(0);
  const [flashId, setFlashId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{ msg: DemoMsg; x: number; y: number } | null>(null);
  const [forwardMsg, setForwardMsg] = useState<DemoMsg | null>(null);
  const [confirmKind, setConfirmKind] = useState<"clear" | "delete" | "deleteMsg" | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DemoMsg | null>(null);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [nickname, setNickname] = useState("");
  const {
    wallpaperIndex,
    wallpaper,
    cycle: cycleWallpaper,
    setWallpaper,
  } = useWallpaper();
  const threadStyle = useThreadViewportStyle();
  const doubleTap = useDoubleTapHeart();
  const seenIdsRef = useRef<Set<string> | null>(null);
  const longPressRef = useRef<{ timer: number; x: number; y: number } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const nearBottomRef = useRef(true);
  const firstScrollRef = useRef(true);
  const lastSeenRef = useRef<string>("");
  const noticeTimerRef = useRef(0);

  const groupDm = IS_DEMO ? groupDmById(id) : undefined;
  const [localMessages, setLocalMessages] = useState<DemoMsg[]>(groupDm?.messages ?? []);

  useEffect(() => {
    setLocalMessages(groupDm?.messages ?? []);
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setPrefs(loadChatPrefs());
  }, []);

  // Device-local chat state (reactions/edits/hides/pin/clear) and
  // messages forwarded into this thread from another demo chat.
  useEffect(() => {
    setLocal(loadLocal(id));
    try {
      const raw = window.localStorage.getItem(`dixlen-demo-forwarded-${id}`);
      setExtraLocal(raw ? (JSON.parse(raw) as DemoMsg[]) : []);
    } catch {
      setExtraLocal([]);
    }
  }, [id]);

  const updateLocal = useCallback(
    (update: (prev: DemoChatLocal) => DemoChatLocal) => {
      setLocal((prev) => {
        const next = update(prev);
        try {
          window.localStorage.setItem(`dixlen-demo-chat-${id}`, JSON.stringify(next));
        } catch {
          /* device-local only */
        }
        return next;
      });
    },
    [id],
  );

  const baseMessages = groupDm ? localMessages : messages;
  const shownMessages = useMemo(() => {
    const merged = [...baseMessages, ...extraLocal]
      .filter((m) => !local.hidden.includes(m.id))
      .filter((m) => Date.parse(m.created_at) > local.clearedAt)
      .map((m) => (local.edited[m.id] ? { ...m, body: local.edited[m.id] } : m));
    merged.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
    return merged;
  }, [baseMessages, extraLocal, local.hidden, local.clearedAt, local.edited]);

  useEffect(() => {
    try {
      setBody(window.sessionStorage.getItem(`dixlen-draft-${id}`) ?? "");
    } catch {
      setBody("");
    }
    try {
      window.localStorage.setItem(`dixlen-read-${id}`, String(Date.now()));
    } catch {
      /* read marker is device-local only */
    }
    setMenuOpen(false);
    setProfileOpen(false);
    try {
      setNickname(window.localStorage.getItem(`dixlen-demo-nickname-${id}`) ?? "");
    } catch {
      setNickname("");
    }
    setNotice("");
    setReplyTo(null);
    setEditing(null);
    setPanel("none");
    setSearchQuery("");
    setSearchOpen(false);
    seenIdsRef.current = null;
  }, [id]);

  const updateBody = (value: string) => {
    setBody(value);
    if (!editing) {
      try {
        if (value) window.sessionStorage.setItem(`dixlen-draft-${id}`, value);
        else window.sessionStorage.removeItem(`dixlen-draft-${id}`);
      } catch {
        /* the draft simply stays in memory */
      }
    }
  };

  const showNotice = useCallback((text: string) => {
    setNotice(text);
    window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setNotice(""), 4500);
  }, []);

  // Demo-only typing simulation: the other side "types" on a slow
  // cycle so the indicator can be seen. No message arrives.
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
      setMessages(res.messages as DemoMsg[]);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setNotFound(true);
      else setError(err instanceof ApiError ? err.message : "Could not load messages.");
    }
  }, [token, id]);

  useEffect(() => {
    if (!loading && !user) router.replace("/");
  }, [loading, user, router]);

  useEffect(() => {
    if (!token) return;
    if (groupDm) {
      setPageLoading(false);
      return;
    }
    setPageLoading(true);
    void load().finally(() => setPageLoading(false));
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
      [key]: p[key].includes(id) ? p[key].filter((x) => x !== id) : [...p[key], id],
    }));
  };

  const mySender = useCallback((): AuthorView => {
    try {
      return demoAuthor(user?.username ?? "marina");
    } catch {
      return {
        id: user?.id ?? "me",
        username: user?.username ?? "marina",
        display_name: null,
        avatar_url: null,
      };
    }
  }, [user?.id, user?.username]);

  const appendLocal = useCallback(
    (msg: DemoMsg) => {
      if (replyTo) {
        setReplyQuotes((prev) => ({
          ...prev,
          [msg.id]: {
            body: msgPreview(replyTo),
            name:
              replyTo.sender_id === user?.id
                ? "You"
                : (replyTo.sender?.display_name ?? replyTo.sender?.username ?? "Message"),
          },
        }));
      }
      setExtraLocal((prev) => [...prev, msg]);
      nearBottomRef.current = true;
    },
    [replyTo, user?.id],
  );

  const send = async () => {
    const text = body.trim();
    if (!text || sending) return;
    if (editing) {
      updateLocal((prev) => ({
        ...prev,
        edited: { ...prev.edited, [editing.id]: text },
      }));
      setEditing(null);
      updateBody("");
      showNotice("Edited on this device only (demo).");
      return;
    }
    if (groupDm) {
      if (!user) return;
      const localId = `msg-local-${Date.now()}`;
      if (replyTo) {
        setReplyQuotes((prev) => ({
          ...prev,
          [localId]: {
            body: msgPreview(replyTo),
            name: replyTo.sender?.display_name ?? replyTo.sender?.username ?? "Message",
          },
        }));
      }
      setLocalMessages((prev) => [
        ...prev,
        {
          id: localId,
          conversation_id: id,
          sender_id: user.id,
          sender: mySender(),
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
      const created = (await api.sendMessage(token, id, text)) as DemoMsg;
      if (replyTo) {
        setReplyQuotes((prev) => ({
          ...prev,
          [created.id]: {
            body: msgPreview(replyTo),
            name: replyTo.sender?.display_name ?? replyTo.sender?.username ?? "Message",
          },
        }));
      }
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

  const sendSticker = (stickerId: string) => {
    if (!user) return;
    appendLocal({
      id: `msg-local-${Date.now()}`,
      conversation_id: id,
      sender_id: user.id,
      sender: mySender(),
      body: "",
      kind: "sticker",
      sticker_id: stickerId,
      created_at: new Date().toISOString(),
    });
    setReplyTo(null);
  };

  const sendImages = (files: File[], caption: string) => {
    if (!user) return;
    files.forEach((file, i) => {
      appendLocal({
        id: `msg-local-${Date.now()}-${i}`,
        conversation_id: id,
        sender_id: user.id,
        sender: mySender(),
        body: i === 0 ? caption : "",
        kind: "image",
        media_url: URL.createObjectURL(file),
        media_name: file.name,
        media_size: file.size,
        created_at: new Date(Date.now() + i).toISOString(),
      });
    });
    setReplyTo(null);
    setAttachOpen(false);
    showNotice("Photos stay on this device in the demo. Nothing was uploaded.");
  };

  const sendFiles = (files: File[]) => {
    if (!user) return;
    files.forEach((file, i) => {
      appendLocal({
        id: `msg-local-${Date.now()}-${i}`,
        conversation_id: id,
        sender_id: user.id,
        sender: mySender(),
        body: "",
        kind: "file",
        media_url: URL.createObjectURL(file),
        media_name: file.name,
        media_size: file.size,
        created_at: new Date(Date.now() + i).toISOString(),
      });
    });
    setReplyTo(null);
    setAttachOpen(false);
    showNotice("Files stay on this device in the demo. Nothing was uploaded.");
  };

  const react = (msg: DemoMsg, emoji: string) => {
    setContextMenu(null);
    updateLocal((prev) => {
      const mine = prev.reactions[msg.id] ?? [];
      const next = mine.includes(emoji)
        ? mine.filter((e) => e !== emoji)
        : [...mine, emoji];
      return { ...prev, reactions: { ...prev.reactions, [msg.id]: next } };
    });
  };

  const forwardTargets: ForwardTarget[] = useMemo(() => {
    if (!IS_DEMO) return [];
    const rows: ForwardTarget[] = [];
    for (const t of DEMO_GROUP_DMS) {
      rows.push({
        id: t.id,
        title: t.title,
        subtitle: "Group DM",
        avatar: (
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-vk-violet text-sm font-bold text-white" aria-hidden="true">
            {t.title.charAt(0)}
          </span>
        ),
      });
    }
    for (const t of DEMO_CHAT_THREADS) {
      rows.push({
        id: t.id,
        title: t.title,
        subtitle: t.kind === "channel" ? "Channel" : t.kind === "ai" ? "AI chat" : "Group",
        avatar: (
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-vk-violet text-sm font-bold text-white" aria-hidden="true">
            {t.initial}
          </span>
        ),
      });
    }
    return rows;
  }, []);

  const doForward = (targetId: string) => {
    if (!forwardMsg || !user) return;
    const copy: DemoMsg = {
      ...forwardMsg,
      id: `msg-fwd-${Date.now()}`,
      conversation_id: targetId,
      sender_id: user.id,
      sender: mySender(),
      forwarded: true,
      created_at: new Date().toISOString(),
      // Blob URLs die with the page; a forwarded photo/file to
      // another chat keeps its caption/name as text instead.
      ...(forwardMsg.media_url?.startsWith("blob:")
        ? {
            kind: "text" as const,
            media_url: undefined,
            body:
              forwardMsg.kind === "image"
                ? forwardMsg.body || "Photo"
                : forwardMsg.media_name || "File",
          }
        : {}),
    };
    if (targetId === id) {
      setExtraLocal((prev) => [...prev, copy]);
      nearBottomRef.current = true;
    } else {
      try {
        const key = `dixlen-demo-forwarded-${targetId}`;
        const raw = window.localStorage.getItem(key);
        const existing = raw ? (JSON.parse(raw) as DemoMsg[]) : [];
        window.localStorage.setItem(key, JSON.stringify([...existing, copy]));
      } catch {
        /* device-local only */
      }
    }
    setForwardMsg(null);
    showNotice("Forwarded on this device (demo).");
  };

  const jumpToMessage = useCallback((messageId: string) => {
    setFlashId(messageId);
    window.setTimeout(() => {
      document
        .getElementById(`msg-${messageId}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 30);
    window.setTimeout(() => setFlashId(null), 1400);
  }, []);

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return shownMessages.filter((m) => m.body.toLowerCase().includes(q));
  }, [shownMessages, searchQuery]);

  const jumpSearch = (dir: 1 | -1) => {
    if (searchMatches.length === 0) return;
    const next = (searchIdx + dir + searchMatches.length) % searchMatches.length;
    setSearchIdx(next);
    jumpToMessage(searchMatches[next].id);
  };

  if (loading || !user) {
    return <p className="py-10 text-center text-sm font-medium text-vk-text-alt">Loading…</p>;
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
  const meta = IS_DEMO ? demoChatMeta(id) : undefined;
  const isDm = !meta && !groupDm && !!other;
  const otherPresence = other ? presenceFor(other.username) : null;
  const streak = dmStreakFor(id);
  const isPinnedChat = prefs.pinned.includes(id);
  const isArchived = prefs.archived.includes(id);
  const isMuted = prefs.muted.includes(id);
  const personName = other?.display_name ?? other?.username ?? "this person";
  const pinnedMessage =
    local.pinned !== undefined ? local.pinned : IS_DEMO ? DEMO_PINNED_MESSAGES[id] : undefined;
  if (seenIdsRef.current === null && shownMessages.length > 0) {
    seenIdsRef.current = new Set(shownMessages.map((m) => m.id));
  }
  const notConnected = (what: string) =>
    showNotice(
      IS_DEMO
        ? `${what} is not connected in this demo yet. Nothing was sent.`
        : `${what} is not available yet. Nothing was sent.`,
    );

  const status = typing
    ? IS_DEMO
      ? "typing… (demo)"
      : "typing…"
    : meta
      ? meta.subtitle
      : groupDm
        ? `Group DM · ${groupDm.members.length + 1} people`
        : otherPresence
          ? presenceLabel(otherPresence)
          : "";

  const contextActions = (msg: DemoMsg): ContextMenuAction[] => {
    const mine = msg.sender_id === user.id;
    const actions: ContextMenuAction[] = [
      {
        key: "reply",
        label: "Reply",
        icon: menuIcons.reply,
        onClick: () => {
          setReplyTo(msg);
          setEditing(null);
          composerRef.current?.focus();
        },
      },
    ];
    if (msg.body) {
      actions.push({
        key: "copy",
        label: "Copy",
        icon: menuIcons.copy,
        onClick: () => {
          void navigator.clipboard
            ?.writeText(msg.body)
            .then(() => showNotice("Copied"))
            .catch(() => showNotice("Copy is not available here"));
        },
      });
    }
    actions.push(
      {
        key: "forward",
        label: "Forward",
        icon: menuIcons.forward,
        onClick: () => setForwardMsg(msg),
      },
      {
        key: "pin",
        label: pinnedMessage?.messageId === msg.id ? "Unpin" : "Pin",
        icon: menuIcons.pin,
        onClick: () => {
          const unpin = pinnedMessage?.messageId === msg.id;
          updateLocal((prev) => ({
            ...prev,
            pinned: unpin ? null : { messageId: msg.id, body: msgPreview(msg) },
          }));
          showNotice(unpin ? "Message unpinned (this device)" : "Message pinned (this device)");
        },
      },
    );
    if (mine && (!msg.kind || msg.kind === "text")) {
      actions.push({
        key: "edit",
        label: "Edit",
        icon: menuIcons.edit,
        onClick: () => {
          setEditing(msg);
          setReplyTo(null);
          setBody(msg.body);
          composerRef.current?.focus();
        },
      });
    }
    actions.push({
      key: "delete",
      label: mine ? "Delete" : "Hide for me",
      icon: menuIcons.delete,
      danger: true,
      onClick: () => {
        setDeleteTarget(msg);
        setConfirmKind("deleteMsg");
      },
    });
    return actions;
  };

  const renderMessage = (m: DemoMsg, i: number) => {
    const mine = m.sender_id === user.id && meta?.kind !== "channel";
    const prev = shownMessages[i - 1];
    const next = shownMessages[i + 1];
    const senderKey = m.sender_id ?? m.sender?.username ?? "";
    const newDay =
      !prev || new Date(prev.created_at).toDateString() !== new Date(m.created_at).toDateString();
    const groupedWithPrev =
      !newDay &&
      (prev?.sender_id ?? prev?.sender?.username ?? "") === senderKey &&
      Date.parse(m.created_at) - Date.parse(prev.created_at) < 120 * 60_000;
    const lastOfGroup =
      !next ||
      (next.sender_id ?? next.sender?.username ?? "") !== senderKey ||
      Date.parse(next.created_at) - Date.parse(m.created_at) >= 120 * 60_000;
    const sticker = m.kind === "sticker" ? parseSticker(m.sticker_id) : null;
    const animate = seenIdsRef.current !== null && !seenIdsRef.current.has(m.id);
    const myReactions = local.reactions[m.id] ?? [];
    const timeRow = (
      <span
        className={`inline-flex items-center gap-1 text-[11px] font-medium ${
          mine ? "text-white/80" : "text-vk-text-alt2 dark:text-vk-dark-muted2"
        }`}
      >
        {local.edited[m.id] ? <span>edited</span> : null}
        {clockTime(Date.parse(m.created_at))}
        {mine && (
          <>
            <Ticks read={false} />
            <span className="sr-only">Sent</span>
          </>
        )}
      </span>
    );

    let content: ReactNode;
    if (sticker) {
      content = (
        <div className="relative">
          {sticker.type === "emoji" ? (
            <span className="block text-[84px] leading-none" role="img" aria-label={`${sticker.emoji} sticker`}>
              {sticker.emoji}
            </span>
          ) : (
            <img src={assetUrl(sticker.path)} alt="Artwork sticker" className="h-40 w-40 rounded-[24px] object-cover shadow-sm" />
          )}
          <span className="absolute -bottom-1 right-0 rounded-full bg-black/45 px-2 py-0.5 text-white [&_span]:text-white">
            {timeRow}
          </span>
        </div>
      );
    } else if (m.kind === "image" && m.media_url) {
      content = (
        <div className={`overflow-hidden rounded-[20px] shadow-sm ${mine ? "rounded-br-md bg-vk-violet text-white" : "rounded-bl-md bg-white text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"}`}>
          <button type="button" onClick={() => setLightbox(m.media_url!)} aria-label="Open photo full screen" className="relative block w-full">
            <img src={m.media_url} alt={m.body || m.media_name || "Photo"} className="max-h-80 w-full min-w-52 object-cover" />
            {!m.body && (
              <span className="absolute bottom-2 right-2 rounded-full bg-black/45 px-2 py-0.5 text-white [&_span]:text-white">
                {timeRow}
              </span>
            )}
          </button>
          {m.body && (
            <div className="px-3.5 py-2">
              <p className="whitespace-pre-wrap break-words text-[15px] leading-6">{m.body}</p>
              <p className="mt-0.5 flex justify-end">{timeRow}</p>
            </div>
          )}
        </div>
      );
    } else if (m.kind === "file") {
      content = (
        <div className={`flex items-center gap-3 rounded-[20px] px-3.5 py-3 shadow-sm ${mine ? "rounded-br-md bg-vk-violet text-white" : "rounded-bl-md bg-white text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"}`}>
          <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${mine ? "bg-white/20 text-white" : "bg-vk-violet-soft text-vk-violet dark:bg-vk-dark-card dark:text-vk-cyan-light"}`}>
            <IconFileDoc className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block max-w-52 truncate text-[15px] font-semibold">{m.media_name || "File"}</span>
            <span className={`block text-xs ${mine ? "text-white/80" : "text-vk-text-alt dark:text-vk-dark-muted"}`}>
              {fileSize(m.media_size)}
              {m.media_size ? " · " : ""}
              {timeRow}
            </span>
          </span>
          {m.media_url && (
            <a
              href={m.media_url}
              download={m.media_name || undefined}
              aria-label={`Download ${m.media_name || "file"}`}
              className={`dx-press flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${mine ? "bg-white/20 text-white" : "bg-vk-highlight text-vk-text dark:bg-vk-dark-card dark:text-vk-dark-text"}`}
            >
              <IconDownload className="h-5 w-5" />
            </a>
          )}
        </div>
      );
    } else {
      content = (
        <div
          className={`px-4 py-2.5 shadow-sm ${
            mine
              ? `rounded-[20px] bg-vk-violet text-white ${lastOfGroup ? "rounded-br-md" : ""}`
              : `rounded-[20px] bg-white text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text ${lastOfGroup ? "rounded-bl-md" : ""}`
          }`}
        >
          {m.forwarded && (
            <p className={`text-xs font-semibold ${mine ? "text-white/85" : "text-vk-violet dark:text-vk-cyan-light"}`}>
              Forwarded message
            </p>
          )}
          {replyQuotes[m.id] && (
            <p className={`mb-1.5 rounded-xl border-l-[3px] px-2.5 py-1.5 text-[13px] leading-5 ${mine ? "border-white/70 bg-white/15 text-white/90" : "border-vk-violet bg-vk-violet-soft text-vk-text-alt dark:bg-vk-dark-card dark:text-vk-dark-muted"}`}>
              <span className="block font-bold">{replyQuotes[m.id].name}</span>
              <span className="line-clamp-2">{replyQuotes[m.id].body}</span>
            </p>
          )}
          {!mine && !groupedWithPrev && (groupDm || meta?.kind === "group") && (
            <p className="text-[13px] font-bold text-vk-violet dark:text-vk-cyan-light">
              {m.sender?.display_name ?? m.sender?.username ?? "Someone"}
            </p>
          )}
          <p className="whitespace-pre-wrap break-words text-[15px] leading-6">{m.body}</p>
          <p className="mt-1 flex items-center justify-end gap-2">
            {m.views !== undefined && (
              <span className={`inline-flex items-center gap-1 text-[11px] font-medium ${mine ? "text-white/80" : "text-vk-text-alt2 dark:text-vk-dark-muted2"}`}>
                <IconIgEye className="h-3.5 w-3.5" />
                {fmtK(m.views)}
              </span>
            )}
            {timeRow}
          </p>
        </div>
      );
    }

    return (
      <div key={m.id}>
        {newDay && (
          <div className="flex items-center gap-3 py-3" aria-label={dayLabel(Date.parse(m.created_at))}>
            <span className="h-px flex-1 bg-vk-border/70 dark:bg-vk-dark-border" aria-hidden="true" />
            <span className="rounded-full bg-white/80 px-3 py-1 text-xs font-semibold text-vk-text-alt shadow-sm dark:bg-vk-dark-alt dark:text-vk-dark-muted">
              {dayLabel(Date.parse(m.created_at))}
            </span>
            <span className="h-px flex-1 bg-vk-border/70 dark:bg-vk-dark-border" aria-hidden="true" />
          </div>
        )}
        <SwipeToReply
          onReply={() => {
            setReplyTo(m);
            setEditing(null);
            composerRef.current?.focus();
          }}
        >
          <div
            id={`msg-${m.id}`}
            className={`relative flex items-end gap-2 ${mine ? "justify-end" : "justify-start"} ${groupedWithPrev ? "mt-1" : "mt-3"} ${animate ? `dx-msg-in ${mine ? "" : "dx-msg-in-left"}` : ""}`}
          >
            <div
              onContextMenu={(e) => {
                e.preventDefault();
                setContextMenu({ msg: m, x: e.clientX, y: e.clientY });
              }}
              onPointerDown={(e) => {
                doubleTap.onPointerDown(e);
                if (e.pointerType === "mouse") return;
                const { clientX, clientY } = e;
                longPressRef.current = {
                  x: clientX,
                  y: clientY,
                  timer: window.setTimeout(
                    () => setContextMenu({ msg: m, x: clientX, y: clientY }),
                    450,
                  ),
                };
              }}
              onPointerMove={(e) => {
                const lp = longPressRef.current;
                if (lp && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 10) {
                  window.clearTimeout(lp.timer);
                  longPressRef.current = null;
                }
              }}
              onPointerUp={(e) => {
                if (longPressRef.current) window.clearTimeout(longPressRef.current.timer);
                longPressRef.current = null;
                doubleTap.onPointerUp(e, m.id, () => heartMessage(m));
              }}
              onDoubleClick={(e) => doubleTap.onDoubleClick(m.id, () => heartMessage(m), e)}
              onPointerLeave={() => {
                if (longPressRef.current) window.clearTimeout(longPressRef.current.timer);
                longPressRef.current = null;
              }}
              className={`relative max-w-[80%] select-none sm:max-w-[70%] ${flashId === m.id ? "dx-flash rounded-[20px]" : ""}`}
              style={{ WebkitTouchCallout: "none" }}
            >
              {content}
              {doubleTap.burstId === m.id && <HeartBurst key={doubleTap.burstKey} />}
              {myReactions.length > 0 && (
                <div className={`mt-1 flex flex-wrap gap-1 ${mine ? "justify-end" : "justify-start"}`}>
                  {myReactions.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => react(m, emoji)}
                      aria-label={`${emoji} reaction, including you (this device only)`}
                      aria-pressed="true"
                      className="dx-reaction-pop dx-press flex h-7 items-center gap-1 rounded-full bg-vk-violet px-2 text-sm text-white shadow-sm"
                    >
                      {emoji}
                      <span className="text-xs font-bold">1</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </SwipeToReply>
      </div>
    );
  };

  const menuItem = (
    label: string,
    onClick: () => void,
    opts?: { checked?: boolean; danger?: boolean; hint?: string },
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
      {opts?.hint && (
        <span className="text-xs font-medium text-vk-text-alt2 dark:text-vk-dark-muted2">{opts.hint}</span>
      )}
      {opts?.checked && <IconCheck className="h-4 w-4 shrink-0" aria-label="On" />}
    </button>
  );

  const title =
    meta?.title ?? groupDm?.title ?? (nickname.trim() || personName);

  const sharedMedia: ChatSharedMedia[] = shownMessages
    .filter((m) => m.kind === "image" && m.media_url)
    .map((m) => ({ id: m.id, url: m.media_url as string, label: m.body || m.media_name || "Photo" }))
    .reverse();
  const sharedLinks: ChatSharedLink[] = shownMessages
    .flatMap((m) =>
      extractLinks(m.body).map((url, i) => ({
        id: `${m.id}-${i}`,
        url,
        label: `Shared by ${m.sender_id === user.id ? "you" : m.sender?.display_name ?? m.sender?.username ?? title}`,
      })),
    )
    .reverse();
  const sharedReposts: ChatSharedRepost[] = shownMessages
    .filter((m) => m.forwarded)
    .map((m) => ({
      id: m.id,
      label: msgPreview(m) || "Shared post",
      sublabel: `Forwarded by ${m.sender_id === user.id ? "you" : m.sender?.display_name ?? m.sender?.username ?? title}`,
    }))
    .reverse();

  const heartMessage = (m: DemoMsg) => {
    if (!(local.reactions[m.id] ?? []).includes("❤️")) react(m, "❤️");
  };

  return (
    <div
      className="grid h-[calc(100dvh-1rem)] min-w-0 max-w-full grid-cols-[minmax(0,1fr)] lg:-mb-12 lg:h-[calc(100dvh-5rem)] lg:grid-cols-[320px_minmax(0,1fr)] lg:gap-8"
      style={threadStyle}
    >
      <ConversationList currentId={id} token={token} />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* Telegram pill header: back left, identity pill CENTRED
            (tapping opens the profile sheet), call+menu right. On
            desktop the back circle hides, so a spacer keeps the
            pill centred in the thread column. */}
        <div className="relative flex h-[52px] shrink-0 items-center justify-between gap-2">
          <Link
            href="/messages"
            aria-label="Back to messages"
            className="dx-press flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-vk-highlight text-vk-text transition-colors hover:bg-vk-hover dark:bg-vk-dark-alt dark:text-vk-dark-text lg:hidden"
          >
            <IconChevronDown className="h-6 w-6 rotate-90" />
          </Link>
          <span className="hidden h-11 w-11 shrink-0 lg:block" aria-hidden="true" />
          <button
            type="button"
            onClick={() => setProfileOpen(true)}
            aria-label={`${title} details`}
            aria-haspopup="dialog"
            className="dx-press absolute left-1/2 flex max-w-[calc(100%-10.75rem)] -translate-x-1/2 items-center gap-2.5 rounded-full bg-vk-highlight py-1 pl-1 pr-4 text-left dark:bg-vk-dark-alt sm:max-w-md"
          >
            {meta ? (
              <ThreadTile kind={meta.kind} initial={meta.initial} id={meta.id} />
            ) : groupDm ? (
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
                      className={`absolute h-7 w-7 overflow-hidden rounded-full border-2 border-vk-highlight dark:border-vk-dark-alt ${
                        i === 0 ? "left-0 top-0" : "bottom-0 right-0"
                      }`}
                    >
                      <img src={assetUrl(avatarUrl ?? "/vk/default-avatar.jpg")} alt="" aria-hidden="true" className="h-full w-full object-cover" />
                    </span>
                  );
                })}
              </span>
            ) : other ? (
              <span className="relative shrink-0">
                <Avatar username={other.username} displayName={other.display_name} avatarUrl={other.avatar_url} size="sm" ring={false} />
                <PresenceDot username={other.username} />
              </span>
            ) : null}
            <span className="min-w-0 flex-1">
              <span className="flex max-w-[9rem] items-center gap-1.5 truncate text-[15px] font-semibold text-vk-text dark:text-vk-dark-text sm:max-w-[14rem]">
                <span className="min-w-0 truncate">{title}</span>
                {meta?.kind === "ai" && (
                  <span className="shrink-0 text-xs font-normal text-vk-text-alt2 dark:text-vk-dark-muted2">AI chat</span>
                )}
                {isMuted && <IconMute className="h-4 w-4 shrink-0 text-vk-text-alt2" aria-label="Muted" />}
              </span>
              <span className="block max-w-[9rem] truncate text-xs font-medium text-vk-text-alt dark:text-vk-dark-muted sm:max-w-[14rem]" role="status">
                {status}
              </span>
            </span>
          </button>
          <div className="relative flex shrink-0 items-center rounded-full bg-vk-highlight p-0.5 dark:bg-vk-dark-alt">
            {meta?.kind !== "channel" && (
              <button
                type="button"
                onClick={() => notConnected("Voice calls")}
                aria-label="Voice call"
                className="dx-press flex h-10 w-10 items-center justify-center rounded-full text-vk-text hover:bg-vk-hover dark:text-vk-dark-text dark:hover:bg-vk-dark-border"
              >
                <IconPhone className="h-5 w-5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="Conversation options"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              className="dx-press flex h-10 w-10 items-center justify-center rounded-full text-vk-text hover:bg-vk-hover dark:text-vk-dark-text dark:hover:bg-vk-dark-border"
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
                  {menuItem("Chat details", () => setProfileOpen(true))}
                  {menuItem("Chat info", () => setInfoOpen((v) => !v), { checked: infoOpen })}
                  {menuItem(isMuted ? "Unmute" : "Mute", () => toggleList("muted"), { checked: isMuted })}
                  {menuItem("Search", () => setSearchOpen(true))}
                  {menuItem("Change Wallpaper", cycleWallpaper, { hint: wallpaper.name })}
                  {menuItem(isPinnedChat ? "Unpin from top" : "Pin to top", () => toggleList("pinned"), { checked: isPinnedChat })}
                  {menuItem(isArchived ? "Unarchive" : "Archive", () => {
                    toggleList("archived");
                    if (!isArchived) router.push("/messages");
                  })}
                  <div className="my-1 border-t border-vk-divider dark:border-vk-dark-border" />
                  {menuItem("Clear History", () => setConfirmKind("clear"))}
                  {menuItem("Delete Chat", () => setConfirmKind("delete"), { danger: true })}
                  <div className="my-1 border-t border-vk-divider dark:border-vk-dark-border" />
                  {menuItem(isDm ? `Block ${personName}` : "Block", () =>
                    showNotice(
                      IS_DEMO
                        ? "Blocking is not available in this demo yet. You can mute or archive this chat now, and message requests keep strangers out of your inbox."
                        : "Blocking is not available yet. You can mute or archive this chat now.",
                    ),
                    { danger: true },
                  )}
                  {menuItem("Report conversation", () =>
                    showNotice(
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

        <NotifyPrompt enabled={Boolean(realUser)} />

        {pinnedMessage && (
          <div className="dx-pop mb-2 flex shrink-0 items-center gap-1 rounded-2xl bg-vk-highlight py-1 pl-4 pr-1.5 dark:bg-vk-dark-alt">
            <button
              type="button"
              onClick={() => jumpToMessage(pinnedMessage.messageId)}
              className="flex min-w-0 flex-1 items-center gap-3 py-1.5 text-left"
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
            <button
              type="button"
              onClick={() => updateLocal((prev) => ({ ...prev, pinned: null }))}
              aria-label="Unpin message"
              className="dx-press flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-vk-text-alt hover:bg-vk-hover dark:text-vk-dark-muted dark:hover:bg-vk-dark-border"
            >
              <IconX className="h-5 w-5" />
            </button>
          </div>
        )}

        {searchOpen && (
          <div className="dx-pop mb-2 flex shrink-0 items-center gap-1 rounded-full bg-vk-highlight py-1 pl-4 pr-1.5 focus-within:bg-white dark:bg-vk-dark-alt dark:focus-within:bg-vk-dark-card">
            <IconSearch className="h-5 w-5 shrink-0 text-vk-text-alt2 dark:text-vk-dark-muted" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchIdx(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setSearchOpen(false);
                  setSearchQuery("");
                }
                if (e.key === "Enter") jumpSearch(1);
              }}
              placeholder="Search in conversation"
              aria-label="Search in conversation"
              autoFocus
              className="min-w-0 flex-1 bg-transparent text-base text-vk-text outline-none placeholder:text-vk-text-alt2 dark:text-vk-dark-text dark:placeholder:text-vk-dark-muted2 [&::-webkit-search-cancel-button]:hidden"
            />
            {searchQuery.trim() && (
              <span className="shrink-0 text-xs font-semibold text-vk-text-alt2 dark:text-vk-dark-muted2" role="status">
                {searchMatches.length === 0 ? "0 found" : `${searchIdx + 1} of ${searchMatches.length}`}
              </span>
            )}
            <button type="button" onClick={() => jumpSearch(-1)} aria-label="Previous match" className="dx-press flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-vk-text-alt hover:bg-vk-hover dark:text-vk-dark-muted dark:hover:bg-vk-dark-border">
              <IconChevronDown className="h-5 w-5 rotate-180" />
            </button>
            <button type="button" onClick={() => jumpSearch(1)} aria-label="Next match" className="dx-press flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-vk-text-alt hover:bg-vk-hover dark:text-vk-dark-muted dark:hover:bg-vk-dark-border">
              <IconChevronDown className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setSearchOpen(false);
                setSearchQuery("");
              }}
              aria-label="Close conversation search"
              className="dx-press flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-vk-text-alt hover:bg-vk-hover dark:text-vk-dark-muted dark:hover:bg-vk-dark-border"
            >
              <IconX className="h-4 w-4" />
            </button>
          </div>
        )}

        {notice && (
          <div role="status" className="dx-pop mb-2 flex shrink-0 items-start justify-between gap-3 rounded-2xl bg-vk-highlight px-4 py-3 dark:bg-vk-dark-alt">
            <p className="text-sm leading-6 text-vk-text dark:text-vk-dark-text">{notice}</p>
            <button type="button" onClick={() => setNotice("")} aria-label="Dismiss" className="dx-icon-btn -mr-2 -mt-1 shrink-0">
              <IconX className="h-5 w-5" />
            </button>
          </div>
        )}

        {infoOpen && (
          <section className="dx-card mb-2 max-h-[45%] shrink-0 overflow-y-auto p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">Chat info</h2>
              <button type="button" onClick={() => setInfoOpen(false)} aria-label="Close chat info" className="dx-icon-btn -mr-2">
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
                  A group DM with {groupDm.members.length + 1} people, up to 10.
                  Group DMs are DMs, not groups: a group chat lives inside its
                  group, this lives in Messages.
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
                        <Avatar username={author.username} displayName={author.display_name} avatarUrl={author.avatar_url} size="sm" ring={false} />
                        <span className="text-sm font-bold text-vk-text dark:text-vk-dark-text">
                          {author.display_name ?? author.username}
                          {username === "marina" && (
                            <span className="ml-2 text-xs font-bold text-vk-text-alt2">(you)</span>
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
                This is a demo chat. Replies are canned examples, not a live AI.
              </p>
            )}
            {meta?.kind === "group" && (
              <p className="mt-2 text-sm font-medium leading-6 text-vk-text-alt">
                This is a group-channel chat. It lives inside its group, not in
                your DMs. The full group (channels, members, roles) opens from
                the group page.
              </p>
            )}
            <div className="mt-5 border-t border-vk-divider pt-4 dark:border-vk-dark-border">
              <h3 className="text-sm font-bold text-vk-text dark:text-vk-dark-text">
                Encryption, stated plainly
              </h3>
              <p className="mt-1 text-sm font-medium leading-6 text-vk-text-alt">
                This is a demo preview: these messages live on this device only,
                and they are <strong>not end-to-end encrypted</strong>. In the
                real Dixlen, messages will be encrypted in transit and stored
                encrypted on Dixlen&apos;s servers. They will still not be
                end-to-end encrypted, so reported messages can be reviewed and
                abuse can be stopped. We will never claim encryption we
                don&apos;t have.
              </p>
            </div>
          </section>
        )}

        {error && (
          <p role="alert" className="mb-2 shrink-0 rounded-xl border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-semibold text-vk-error dark:bg-red-950/40">
            {error}
          </p>
        )}

        <div className="relative min-h-0 flex-1 overflow-hidden rounded-[24px] border border-vk-divider dark:border-vk-dark-border">
          <WallpaperLayer index={wallpaperIndex} />
          <div
            ref={scrollRef}
            onScroll={(e) => {
              const el = e.currentTarget;
              nearBottomRef.current =
                el.scrollHeight - el.scrollTop - el.clientHeight < 120;
            }}
            className="relative h-full overflow-y-auto overscroll-contain px-3 py-4 sm:px-4"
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
                  <p className="mt-3 text-lg font-bold text-vk-text dark:text-vk-dark-text">{title}</p>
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
                    {meta?.kind === "channel" ? " in this channel" : ""}. Messages
                    here are not end-to-end encrypted.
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
                    <button type="button" onClick={() => setInfoOpen(true)} className="dx-btn dx-btn-secondary px-5">
                      Chat info
                    </button>
                  </div>
                  {isDm && (
                    <div className="mt-3 flex items-center gap-2 border-t border-vk-divider pt-3 dark:border-vk-dark-border">
                      <button
                        type="button"
                        onClick={() =>
                          showNotice(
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
                          showNotice(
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
                {shownMessages.map((m, i) => renderMessage(m, i))}
                {typing && (
                  <div className="mt-3 flex items-end gap-2" role="status" aria-label="Typing">
                    <span className="flex items-center gap-1 rounded-2xl rounded-bl-md bg-white px-4 py-3.5 shadow-sm dark:bg-vk-dark-alt" aria-hidden="true">
                      <span className="h-1.5 w-1.5 dx-typing-dot rounded-full bg-vk-text-alt2" />
                      <span className="h-1.5 w-1.5 dx-typing-dot rounded-full bg-vk-text-alt2 [animation-delay:150ms]" />
                      <span className="h-1.5 w-1.5 dx-typing-dot rounded-full bg-vk-text-alt2 [animation-delay:300ms]" />
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {meta?.kind === "channel" ? (
          <div className="shrink-0 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 lg:pb-4">
            <button
              type="button"
              onClick={() => toggleList("muted")}
              className="dx-press flex h-12 w-full items-center justify-center gap-2 rounded-full bg-vk-highlight text-[15px] font-semibold text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"
            >
              {isMuted ? <IconVolume className="h-5 w-5" /> : <IconMute className="h-5 w-5" />}
              {isMuted ? "Unmute" : "Mute"}
            </button>
            <p className="mt-1.5 text-center text-xs text-vk-text-alt2 dark:text-vk-dark-muted2">
              This is a channel. Only admins can post here.
            </p>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
            className="relative shrink-0 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 lg:pb-4"
          >
            {(replyTo || editing) && (
              <div className="dx-pop mb-2 flex items-center gap-3 rounded-2xl bg-vk-highlight px-4 py-2.5 dark:bg-vk-dark-alt">
                <span className="h-9 w-1 shrink-0 rounded-full bg-vk-violet" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-bold text-vk-violet dark:text-vk-cyan-light">
                    {editing
                      ? "Edit message"
                      : `Reply to ${replyTo!.sender?.display_name ?? replyTo!.sender?.username ?? personName}`}
                  </span>
                  <span className="block truncate text-sm text-vk-text-alt dark:text-vk-dark-muted">
                    {msgPreview((editing ?? replyTo)!)}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setReplyTo(null);
                    if (editing) {
                      setEditing(null);
                      updateBody("");
                    }
                  }}
                  aria-label={editing ? "Cancel edit" : "Cancel reply"}
                  className="dx-icon-btn shrink-0"
                >
                  <IconX className="h-5 w-5" />
                </button>
              </div>
            )}

            {panel !== "none" && (
              <div>
                <div className="mb-2 flex gap-1 rounded-full bg-vk-highlight p-1 dark:bg-vk-dark-alt" role="tablist" aria-label="Emoji and stickers">
                  {(["emoji", "sticker"] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      role="tab"
                      aria-selected={panel === tab}
                      onClick={() => setPanel(tab)}
                      className={`dx-press flex h-10 flex-1 items-center justify-center rounded-full text-sm font-semibold ${
                        panel === tab
                          ? "bg-vk-violet text-white"
                          : "text-vk-text-alt hover:bg-vk-hover dark:text-vk-dark-muted dark:hover:bg-vk-dark-border"
                      }`}
                    >
                      {tab === "emoji" ? "Emoji" : "Stickers"}
                    </button>
                  ))}
                </div>
                {panel === "emoji" ? (
                  <EmojiPanel
                    onPick={(emoji) => {
                      updateBody(body + emoji);
                      composerRef.current?.focus();
                    }}
                  />
                ) : (
                  <StickerPanel onPick={sendSticker} />
                )}
              </div>
            )}

            <div className="flex items-end gap-2">
              <div className="flex min-w-0 flex-1 items-end gap-0.5 rounded-[26px] border border-vk-border bg-white py-1.5 pl-1.5 pr-1.5 dark:border-vk-dark-border dark:bg-vk-dark-card">
                <button
                  type="button"
                  onClick={() => setPanel((p) => (p === "none" ? "emoji" : "none"))}
                  aria-label="Emoji and stickers"
                  aria-expanded={panel !== "none"}
                  className={`dx-press flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-vk-highlight dark:hover:bg-vk-dark-alt ${panel !== "none" ? "text-vk-violet dark:text-vk-cyan-light" : "text-vk-text-alt dark:text-vk-dark-muted"}`}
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
                  placeholder="Message"
                  aria-label="Write a message"
                  className="max-h-32 min-h-10 min-w-0 flex-1 resize-none overflow-y-auto bg-transparent py-2 text-base leading-6 text-vk-text outline-none placeholder:text-vk-text-alt2 dark:text-vk-dark-text dark:placeholder:text-vk-dark-muted2"
                />
                <button
                  type="button"
                  onClick={() => setAttachOpen(true)}
                  aria-label="Attach"
                  className="dx-press flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-vk-text-alt hover:bg-vk-highlight dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
                >
                  <IconAttach className="h-6 w-6" />
                </button>
              </div>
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
                  aria-label={editing ? "Save edit" : "Send message"}
                  aria-hidden={!body.trim()}
                  tabIndex={body.trim() ? 0 : -1}
                  className={`dx-press absolute inset-0 flex items-center justify-center rounded-full bg-vk-violet text-white transition-all duration-300 disabled:opacity-60 ${body.trim() ? "rotate-0 scale-100 opacity-100" : "pointer-events-none -rotate-90 scale-50 opacity-0"}`}
                >
                  {editing ? <IconCheck className="h-6 w-6" /> : <IconSend className="h-5 w-5" />}
                </button>
              </span>
            </div>
            <p className="mt-1.5 hidden px-2 text-xs text-vk-text-alt2 dark:text-vk-dark-muted2 sm:block">
              Enter to send. Shift+Enter for a new line.
            </p>
          </form>
        )}
      </div>

      <ChatProfileSheet
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        mode="demo"
        title={title}
        username={isDm && other ? other.username : null}
        avatarUrl={other?.avatar_url}
        avatarNode={
          meta ? (
            <span className="inline-flex scale-[2.2] py-6">
              <ThreadTile kind={meta.kind} initial={meta.initial} id={meta.id} />
            </span>
          ) : groupDm ? (
            <span className="flex h-[100px] w-[100px] items-center justify-center rounded-full bg-vk-violet text-3xl font-bold text-white" aria-hidden="true">
              {groupDm.title.charAt(0)}
            </span>
          ) : undefined
        }
        status={status}
        muted={isMuted}
        onToggleMute={() => toggleList("muted")}
        onSearch={() => setSearchOpen(true)}
        onOptions={() => setMenuOpen(true)}
        profileHref={isDm && other ? `/u/${other.username}` : null}
        wallpaperIndex={wallpaperIndex}
        onPickWallpaper={setWallpaper}
        nickname={nickname}
        onSetNickname={async (next) => {
          setNickname(next);
          try {
            if (next) window.localStorage.setItem(`dixlen-demo-nickname-${id}`, next);
            else window.localStorage.removeItem(`dixlen-demo-nickname-${id}`);
          } catch {
            /* device-local only */
          }
        }}
        onCreateGroup={
          isDm && other
            ? () => {
                writeGroupHandoff(other.username, other.display_name);
                router.push(
                  `/messages?create=group&with=${encodeURIComponent(other.username)}`,
                );
              }
            : undefined
        }
        media={sharedMedia}
        links={sharedLinks}
        reposts={sharedReposts}
        onOpenMedia={(url) => {
          setProfileOpen(false);
          setLightbox(url);
        }}
      />

      <AttachSheet
        open={attachOpen}
        onClose={() => setAttachOpen(false)}
        onSendImages={sendImages}
        onSendFiles={sendFiles}
      />

      <ForwardPicker
        open={forwardMsg !== null}
        targets={forwardTargets}
        onPick={doForward}
        onClose={() => setForwardMsg(null)}
      />

      {contextMenu && (
        <MessageContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          myReactions={new Set(local.reactions[contextMenu.msg.id] ?? [])}
          actions={contextActions(contextMenu.msg)}
          onReact={(emoji) => react(contextMenu.msg, emoji)}
          onClose={() => setContextMenu(null)}
        />
      )}

      {confirmKind && (
        <ConfirmDialog
          title={
            confirmKind === "deleteMsg"
              ? deleteTarget?.sender_id === user.id
                ? "Delete message?"
                : "Hide message?"
              : confirmKind === "clear"
                ? "Clear history?"
                : "Delete chat?"
          }
          body={
            confirmKind === "deleteMsg"
              ? IS_DEMO
                ? "This only removes it on this device in the demo."
                : "This message will be removed on this device."
              : confirmKind === "clear"
                ? "Messages in this chat will be cleared on this device. This cannot be undone here."
                : "This chat will be archived and removed from your list on this device."
          }
          confirmLabel={confirmKind === "clear" ? "Clear" : "Delete"}
          danger
          onConfirm={() => {
            if (confirmKind === "deleteMsg" && deleteTarget) {
              updateLocal((prev) => ({
                ...prev,
                hidden: [...prev.hidden, deleteTarget.id],
              }));
              setDeleteTarget(null);
            } else if (confirmKind === "clear") {
              updateLocal((prev) => ({ ...prev, clearedAt: Date.now(), pinned: null }));
              showNotice("History cleared on this device.");
            } else if (confirmKind === "delete") {
              if (!isArchived) toggleList("archived");
              router.push("/messages");
              return;
            }
            setConfirmKind(null);
          }}
          onClose={() => {
            setConfirmKind(null);
            setDeleteTarget(null);
          }}
        />
      )}

      {lightbox && (
        <div className="fixed inset-0 z-[96] flex items-center justify-center bg-black/90 p-4" role="dialog" aria-modal="true" aria-label="Photo">
          <button type="button" aria-label="Close photo" onClick={() => setLightbox(null)} className="absolute inset-0 cursor-default" />
          <img src={lightbox} alt="Photo, full screen" className="dx-fade-in relative max-h-full max-w-full rounded-2xl object-contain" />
          <button
            type="button"
            onClick={() => setLightbox(null)}
            aria-label="Close"
            className="dx-press absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white"
          >
            <IconX className="h-6 w-6" />
          </button>
        </div>
      )}
    </div>
  );
}
