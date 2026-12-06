// Messages — ONE unified Telegram-style list (2026-12-05): DMs, group
// chats, channels and AI chats interleaved in a single list, sorted by
// last activity. Group/channel/AI threads are demo content for now — in
// the normal app only DMs render (the real backend has no group-chat
// endpoint yet).
//
// Phase-1 DMs (rebuild): the list is organised by chat FOLDERS
// (Telegram-style) — All / Friends / Groups / Unread / Archived, plus
// folders the user creates — with pinned chats on top, archive + mute,
// presence dots, DM streaks, a Notes row at the top of the inbox, and
// the message-requests + permission model. Group DMs (up to 10 people)
// live here with the other DMs; a group chat is NOT a DM with more
// people — it lives inside its group (see the Groups folder, which
// lists group-channel chats).
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Avatar } from "../../components/Avatar";
import {
  api,
  ApiError,
  conversationLastAt,
  conversationLastBody,
  timeAgo,
  type AuthorView,
  type ConversationView,
} from "../../lib/api";
import { assetUrl } from "../../lib/asset";
import { useAuth } from "../../lib/auth";
import { IS_DEMO } from "../../lib/demo";
import {
  DEMO_CHAT_THREADS,
  DEMO_MESSAGES,
  demoAuthor,
  demoChatPreview,
  type DemoChatMeta,
} from "../../lib/demo-data";
import {
  DEMO_GROUP_DMS,
  DEMO_MESSAGE_REQUESTS,
  DEMO_NOTES,
  MESSAGE_DELIVERY_LABELS,
  MESSAGE_SENDER_GROUPS,
  MY_NOTE_DEFAULT,
  NOTE_MAX_LENGTH,
  dmStreakFor,
  loadChatPrefs,
  presenceFor,
  updateChatPrefs,
  type ChatFolderDef,
  type ChatKind,
  type ChatPrefs,
  type MessageDelivery,
  type MessageSettings,
} from "../../lib/demo-gamification";
import { FlameIcon } from "../../components/Streaks";
import { IconMute, IconPin, IconSearch, IconSettings } from "../../components/icons";

type BuiltInFolder = "all" | "friends" | "groups" | "unread" | "archived";
type FolderId = BuiltInFolder | string;

const BUILT_IN_FOLDERS: { key: BuiltInFolder; label: string }[] = [
  { key: "all", label: "All" },
  { key: "friends", label: "Friends" },
  { key: "groups", label: "Groups" },
  { key: "unread", label: "Unread" },
  { key: "archived", label: "Archived" },
];

const KIND_LABELS: { key: ChatKind; label: string }[] = [
  { key: "dm", label: "DMs" },
  { key: "group", label: "Groups" },
  { key: "channel", label: "Channels" },
  { key: "ai", label: "AI" },
];

interface ChatItem {
  id: string;
  kind: Exclude<ChatKind, "all">;
  href: string;
  title: string;
  /** Sender-name prefix for the preview ("Neko" in groups, "You" if
      the last message is mine); null for plain previews. */
  prefix: string | null;
  preview: string;
  at: string | null;
  unread: number;
  muted: boolean;
  other?: AuthorView;
  meta?: DemoChatMeta;
  /** Group DM: the member usernames (the row shows stacked avatars). */
  groupDm?: { members: string[] };
}

function GroupTile({ meta }: { meta: DemoChatMeta }) {
  return (
    <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-vk-violet text-base font-bold text-white">
      {meta.initial}
    </span>
  );
}

function ChannelTile() {
  return (
    <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-white dark:bg-vk-dark-alt">
      <img
        src={assetUrl("/vk/logo.png")}
        alt=""
        aria-hidden="true"
        className="h-10 w-10 object-contain"
      />
    </span>
  );
}

// Real brand logos, on a white circle (the ChatGPT knot is black, the
// Claude symbol is coral — both need a light disc to read).
function AiAvatar({ id, size = "md" }: { id: string; size?: "md" | "sm" }) {
  const src = assetUrl(
    id === "ai-claude" ? "/ai/claude.svg" : "/ai/chatgpt.svg",
  );
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-full bg-white shadow-vk-card ${
        size === "sm" ? "h-11 w-11" : "h-14 w-14"
      }`}
    >
      <img
        src={src}
        alt=""
        aria-hidden="true"
        className={size === "sm" ? "h-7 w-7 object-contain" : "h-9 w-9 object-contain"}
      />
    </span>
  );
}

// Presence dot (Discord's model): green online, amber idle, red busy.
// Offline shows no dot — the thread header says when they were last
// seen instead.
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

// Group DM avatar: the first two members' photos, stacked.
function GroupDmAvatar({ members }: { members: string[] }) {
  const shown = members.slice(0, 2);
  return (
    <span className="relative flex h-14 w-14 shrink-0 items-center justify-center">
      {shown.map((username, i) => {
        let avatarUrl: string | null = null;
        try {
          avatarUrl = demoAuthor(username).avatar_url;
        } catch {
          avatarUrl = null;
        }
        return (
          <span
            key={username}
            className={`absolute h-9 w-9 overflow-hidden rounded-full border-2 border-white dark:border-vk-dark-card ${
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
      {members.length > 2 && (
        <span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-vk-violet text-[10px] font-black text-white">
          +{members.length - 2}
        </span>
      )}
    </span>
  );
}

function ItemAvatar({ item }: { item: ChatItem }) {
  if (item.kind === "ai") return <AiAvatar id={item.id} />;
  if (item.kind === "channel") return <ChannelTile />;
  if (item.kind === "group" && item.meta) return <GroupTile meta={item.meta} />;
  if (item.groupDm) return <GroupDmAvatar members={item.groupDm.members} />;
  const other = item.other;
  if (!other) return null;
  return (
    <span className="relative shrink-0">
      <Avatar
        username={other.username}
        displayName={other.display_name}
        avatarUrl={other.avatar_url}
        size="md"
      />
      <PresenceDot username={other.username} />
    </span>
  );
}

function Row({
  item,
  pinned,
}: {
  item: ChatItem;
  pinned: boolean;
}) {
  const streak =
    item.kind === "dm" && !item.groupDm ? dmStreakFor(item.id) : undefined;
  const showStreak = streak && streak.optedIn && streak.days > 0;
  return (
    <li>
      <Link
        href={item.href}
        className="flex items-center gap-3 border-b border-vk-divider px-2 py-3 transition-colors hover:bg-vk-highlight dark:border-vk-dark-border dark:hover:bg-vk-dark-alt"
      >
        <ItemAvatar item={item} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <span className="flex min-w-0 items-center gap-1.5 truncate text-sm font-semibold text-vk-text dark:text-vk-dark-text">
              {pinned && (
                <IconPin
                  className="h-4 w-4 shrink-0 text-vk-text-alt2"
                  aria-label="Pinned"
                />
              )}
              <span className="truncate">{item.title}</span>
              {item.groupDm && (
                <span className="shrink-0 rounded-full bg-vk-highlight px-2 py-0.5 text-[10px] font-bold text-vk-text-alt dark:bg-vk-dark-alt dark:text-vk-dark-muted">
                  Group DM · {item.groupDm.members.length + 1}
                </span>
              )}
              {item.kind === "ai" && (
                <span className="shrink-0 rounded-full bg-vk-violet/10 px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-vk-violet dark:bg-vk-violet/20 dark:text-vk-cyan-light">
                  AI
                </span>
              )}
              {item.muted && (
                <IconMute
                  className="h-4 w-4 shrink-0 text-vk-text-alt2"
                  aria-label="Muted"
                />
              )}
            </span>
            <span className="shrink-0 text-xs font-medium text-vk-text-alt2">
              {item.at ? timeAgo(item.at) : ""}
            </span>
          </span>
          <span className="mt-0.5 flex items-start justify-between gap-2">
            <span className="block min-w-0 truncate text-sm font-medium text-vk-text-alt">
              {item.prefix ? (
                <span className="font-semibold text-vk-cyan-dark">
                  {item.prefix}:{" "}
                </span>
              ) : null}
              {item.preview}
            </span>
            <span className="flex shrink-0 items-center gap-1.5">
              {showStreak && (
                <span
                  className="mt-0.5 flex items-center gap-0.5 text-[11px] font-black text-orange-500"
                  title={`${streak.days}-day DM streak — only you two can see this`}
                >
                  <FlameIcon className="h-3.5 w-3.5" />
                  {streak.days}
                </span>
              )}
              {item.unread > 0 && (
                <span
                  className={`mt-0.5 flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold text-white ${
                    item.muted ? "bg-vk-text-alt2" : "bg-vk-violet"
                  }`}
                >
                  {item.unread > 99 ? "99+" : item.unread}
                </span>
              )}
            </span>
          </span>
        </span>
      </Link>
    </li>
  );
}

export default function MessagesPage() {
  const { token, user, loading } = useAuth();
  const router = useRouter();
  const [conversations, setConversations] = useState<ConversationView[]>([]);
  const [pageLoading, setPageLoading] = useState(true);
  const [error, setError] = useState("");
  const [unavailable, setUnavailable] = useState(false);
  const [folder, setFolder] = useState<FolderId>("all");
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [prefs, setPrefs] = useState<ChatPrefs>(() => loadChatPrefs());
  const [folderFormOpen, setFolderFormOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [newFolderKinds, setNewFolderKinds] = useState<ChatKind[]>(["dm"]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [requestsOpen, setRequestsOpen] = useState(false);
  const [requests, setRequests] = useState(DEMO_MESSAGE_REQUESTS);
  const [requestNotice, setRequestNotice] = useState("");
  const [noteEditing, setNoteEditing] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");

  useEffect(() => {
    if (!loading && !user) router.replace("/");
  }, [loading, user, router]);

  // Stored chat preferences (pinned / archived / muted / custom
  // folders / message settings / your Note) load after mount — the
  // static export prerenders without localStorage.
  useEffect(() => {
    setPrefs(loadChatPrefs());
  }, []);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    api
      .conversations(token)
      .then((res) => {
        if (!cancelled) {
          setConversations(res.conversations);
          setUnavailable(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          if (err instanceof ApiError && err.status === 404) {
            setUnavailable(true);
          } else {
            setError(err instanceof ApiError ? err.message : "Could not load messages.");
          }
        }
      })
      .finally(() => {
        if (!cancelled) setPageLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const applyPrefs = (update: (p: ChatPrefs) => ChatPrefs) => {
    setPrefs((prev) => {
      const next = update(prev);
      updateChatPrefs(() => next);
      return next;
    });
  };

  // One merged list — DMs + group DMs + demo group/channel/AI threads
  // — sorted by last activity, newest first, pinned chats first.
  const items = useMemo<ChatItem[]>(() => {
    const list: ChatItem[] = [];
    for (const c of conversations) {
      const other = c.other_user;
      let prefix: string | null = null;
      if (IS_DEMO) {
        const thread = DEMO_MESSAGES[c.id];
        const last = thread?.[thread.length - 1];
        if (last && last.sender_id === user?.id) prefix = "You";
      } else if (c.last_message?.sender_id === user?.id) {
        prefix = "You";
      }
      list.push({
        id: c.id,
        kind: "dm",
        href: `/messages/${c.id}`,
        title: other.display_name ?? other.username,
        prefix,
        preview: conversationLastBody(c) ?? "No messages yet",
        at: conversationLastAt(c),
        unread: c.unread_count,
        muted: prefs.muted.includes(c.id),
        other,
      });
    }
    if (IS_DEMO) {
      // Group DMs (up to 10 people) — DMs, not group chats.
      for (const t of DEMO_GROUP_DMS) {
        const last = t.messages[t.messages.length - 1];
        list.push({
          id: t.id,
          kind: "dm",
          href: `/messages/${t.id}`,
          title: t.title,
          prefix:
            last && last.sender_id !== user?.id
              ? (last.sender?.display_name ?? last.sender?.username ?? null)
              : last
                ? "You"
                : null,
          preview: last?.body ?? "No messages yet",
          at: t.lastAt,
          unread: t.unread,
          muted: prefs.muted.includes(t.id) || t.muted,
          groupDm: { members: t.members },
        });
      }
      for (const t of DEMO_CHAT_THREADS) {
        const preview = demoChatPreview(t.id);
        const thread = DEMO_MESSAGES[t.id];
        const last = thread?.[thread.length - 1];
        let prefix: string | null = null;
        if (t.kind === "group" && preview?.sender) {
          prefix = last?.sender_id === user?.id ? "You" : preview.sender;
        } else if (t.kind === "ai" && last?.sender_id === user?.id) {
          prefix = "You";
        }
        list.push({
          id: t.id,
          kind: t.kind,
          href: `/messages/${t.id}`,
          title: t.title,
          prefix,
          preview:
            preview?.body ??
            (t.kind === "channel"
              ? "No posts yet"
              : t.kind === "ai"
                ? "Say hello"
                : "No messages yet"),
          at: preview?.at ?? null,
          unread: t.unread,
          muted: prefs.muted.includes(t.id) || (t.muted ?? false),
          meta: t,
        });
      }
    }
    list.sort(
      (a, b) => (Date.parse(b.at ?? "") || 0) - (Date.parse(a.at ?? "") || 0),
    );
    // Pinned chats on top, each group still newest-first.
    const pinned = list.filter((it) => prefs.pinned.includes(it.id));
    const rest = list.filter((it) => !prefs.pinned.includes(it.id));
    return [...pinned, ...rest];
  }, [conversations, user?.id, prefs.muted, prefs.pinned]);

  const inFolder = (it: ChatItem, folderId: FolderId): boolean => {
    const archived = prefs.archived.includes(it.id);
    if (folderId === "archived") return archived;
    if (archived) return false;
    switch (folderId) {
      case "all":
        return true;
      case "friends":
        return it.kind === "dm";
      case "groups":
        return it.kind === "group";
      case "unread":
        return it.unread > 0;
      default: {
        const custom = prefs.folders.find((f) => f.id === folderId);
        return custom ? custom.kinds.includes(it.kind) : true;
      }
    }
  };

  const folderCount = (folderId: FolderId): number =>
    items.filter((it) => inFolder(it, folderId)).length;

  const visible = items.filter(
    (it) =>
      inFolder(it, folder) &&
      (!query.trim() ||
        it.title.toLowerCase().includes(query.trim().toLowerCase())),
  );

  const activeCustomFolder: ChatFolderDef | undefined =
    folder !== "all" &&
    folder !== "friends" &&
    folder !== "groups" &&
    folder !== "unread" &&
    folder !== "archived"
      ? prefs.folders.find((f) => f.id === folder)
      : undefined;

  const createFolder = () => {
    const name = newFolderName.trim();
    if (!name || newFolderKinds.length === 0) return;
    const id = `custom-${Date.now()}`;
    applyPrefs((p) => ({
      ...p,
      folders: [...p.folders, { id, name, kinds: newFolderKinds }],
    }));
    setNewFolderName("");
    setNewFolderKinds(["dm"]);
    setFolderFormOpen(false);
    setFolder(id);
  };

  const deleteFolder = () => {
    if (!activeCustomFolder) return;
    applyPrefs((p) => ({
      ...p,
      folders: p.folders.filter((f) => f.id !== activeCustomFolder.id),
    }));
    setFolder("all");
  };

  const setSetting = (key: keyof MessageSettings, value: MessageDelivery) => {
    applyPrefs((p) => ({
      ...p,
      settings: { ...p.settings, [key]: value },
    }));
  };

  const myNote = prefs.myNote ?? MY_NOTE_DEFAULT;

  const saveNote = () => {
    const text = noteDraft.trim().slice(0, NOTE_MAX_LENGTH);
    applyPrefs((p) => ({ ...p, myNote: text || null }));
    setNoteEditing(false);
  };

  const acceptRequest = (id: string) => {
    setRequests((prev) => prev.filter((r) => r.id !== id));
    setRequestNotice("Accepted — their messages will arrive in your inbox.");
  };

  const declineRequest = (id: string) => {
    setRequests((prev) => prev.filter((r) => r.id !== id));
    setRequestNotice("Declined — they won't be told, and can't message you again from this request.");
  };

  if (loading || !user) {
    return (
      <p className="py-10 text-center text-sm font-medium text-vk-text-alt">
        Loading…
      </p>
    );
  }

  return (
    <div className="mx-auto max-w-3xl">
      {/* Telegram-style header: title + search + message settings. */}
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-vk-text dark:text-vk-dark-text">
          Messages
        </h1>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setSettingsOpen((v) => !v);
              setSearchOpen(false);
            }}
            aria-label={settingsOpen ? "Close message settings" : "Who can message you"}
            aria-expanded={settingsOpen}
            className="flex h-10 w-10 items-center justify-center rounded-full text-vk-text transition-colors hover:bg-vk-highlight dark:text-vk-dark-text dark:hover:bg-vk-dark-alt"
          >
            <IconSettings className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setSearchOpen((v) => !v);
              setQuery("");
            }}
            aria-label={searchOpen ? "Close search" : "Search chats"}
            aria-expanded={searchOpen}
            className="flex h-10 w-10 items-center justify-center rounded-full text-vk-text transition-colors hover:bg-vk-highlight dark:text-vk-dark-text dark:hover:bg-vk-dark-alt"
          >
            <IconSearch className="h-5 w-5" />
          </button>
        </div>
      </div>

      {searchOpen && (
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search chats"
          aria-label="Search chats"
          autoFocus
          className="mt-3 h-11 w-full rounded-full bg-vk-highlight px-4 text-sm font-semibold text-vk-text outline-none placeholder:text-vk-text-alt2 focus:ring-2 focus:ring-vk-violet/30 dark:bg-vk-dark-alt dark:text-vk-dark-text"
        />
      )}

      {/* Who can message you (Pinterest's permission model): per
          sender group — Friends / Group members / Everyone — choose
          Inbox / Requests / Don't deliver. Requests is the default
          for strangers. */}
      {settingsOpen && (
        <section className="mt-4 rounded-xl bg-white p-6 shadow-vk-card dark:bg-vk-dark-card">
          <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
            Who can message you
          </h2>
          <p className="mt-1 text-sm font-medium leading-6 text-vk-text-alt">
            Choose where each group&apos;s first message goes. Requests is
            the default for strangers — their message waits for your yes.
          </p>
          <ul className="mt-4 space-y-4">
            {MESSAGE_SENDER_GROUPS.map((g) => (
              <li
                key={g.key}
                className="flex flex-wrap items-center justify-between gap-3 border-b border-vk-divider pb-4 last:border-0 last:pb-0 dark:border-vk-dark-border"
              >
                <div className="min-w-0">
                  <p className="text-sm font-bold text-vk-text dark:text-vk-dark-text">
                    {g.label}
                  </p>
                  <p className="mt-0.5 text-sm font-medium text-vk-text-alt">
                    {g.desc}
                  </p>
                </div>
                <label className="sr-only" htmlFor={`msg-setting-${g.key}`}>
                  {g.label} messages go to
                </label>
                <select
                  id={`msg-setting-${g.key}`}
                  value={prefs.settings[g.key]}
                  onChange={(e) =>
                    setSetting(g.key, e.target.value as MessageDelivery)
                  }
                  className="h-11 rounded-xl border border-vk-border bg-vk-card-alt px-3 text-sm font-semibold text-vk-text outline-none focus:border-vk-violet dark:border-vk-dark-border dark:bg-vk-dark-alt dark:text-vk-dark-text"
                >
                  {(Object.keys(MESSAGE_DELIVERY_LABELS) as MessageDelivery[]).map(
                    (value) => (
                      <option key={value} value={value}>
                        {MESSAGE_DELIVERY_LABELS[value]}
                      </option>
                    ),
                  )}
                </select>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Notes — 60-character statuses at the top of the inbox
          (Instagram's Notes), expiring after 24 hours. */}
      <div
        className="mt-4 flex gap-4 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        aria-label="Notes"
      >
        <button
          type="button"
          onClick={() => {
            setNoteDraft(myNote);
            setNoteEditing((v) => !v);
          }}
          className="flex w-[76px] shrink-0 flex-col items-center gap-1"
        >
          <span className="relative">
            <Avatar
              username={user.username}
              displayName={user.display_name ?? user.username}
              avatarUrl={null}
              size="sm"
              ring={false}
            />
            <span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-white bg-vk-violet text-xs font-black text-white dark:border-vk-dark-card">
              +
            </span>
          </span>
          <span className="text-[11px] font-bold text-vk-text dark:text-vk-dark-text">
            Your note
          </span>
          <span className="line-clamp-2 text-center text-[11px] font-medium leading-4 text-vk-text-alt">
            {myNote}
          </span>
        </button>
        {DEMO_NOTES.map((note) => {
          let author: AuthorView | null = null;
          try {
            author = demoAuthor(note.username);
          } catch {
            author = null;
          }
          if (!author) return null;
          return (
            <div
              key={note.username}
              className="flex w-[76px] shrink-0 flex-col items-center gap-1"
            >
              <span className="relative">
                <Avatar
                  username={author.username}
                  displayName={author.display_name}
                  avatarUrl={author.avatar_url}
                  size="sm"
                  ring={false}
                />
                <PresenceDot username={author.username} />
              </span>
              <span className="truncate text-[11px] font-bold text-vk-text dark:text-vk-dark-text">
                {author.display_name ?? author.username}
              </span>
              <span
                className="line-clamp-2 text-center text-[11px] font-medium leading-4 text-vk-text-alt"
                title={`${note.text} — expires in ${note.expiresInHours}h`}
              >
                {note.text}
              </span>
            </div>
          );
        })}
      </div>

      {noteEditing && (
        <div className="mt-3 flex gap-2">
          <input
            type="text"
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value.slice(0, NOTE_MAX_LENGTH))}
            maxLength={NOTE_MAX_LENGTH}
            placeholder="Your note — up to 60 characters"
            aria-label="Your note"
            autoFocus
            className="h-11 min-w-0 flex-1 rounded-xl border border-vk-border bg-vk-card-alt px-4 text-sm font-medium outline-none placeholder:text-vk-text-alt2 focus:border-vk-violet dark:border-vk-dark-border dark:bg-vk-dark-alt dark:text-vk-dark-text"
          />
          <span className="flex h-11 items-center text-xs font-bold text-vk-text-alt2">
            {noteDraft.length}/{NOTE_MAX_LENGTH}
          </span>
          <button
            type="button"
            onClick={saveNote}
            className="h-11 shrink-0 rounded-[10px] bg-vk-violet px-4 text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
          >
            Save
          </button>
        </div>
      )}

      {/* Chat folders (Telegram-style): All / Friends / Groups /
          Unread / Archived, plus folders you create. Pinned chats sit
          on top inside every folder. */}
      <div
        className="mt-4 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        role="tablist"
        aria-label="Chat folders"
      >
        {BUILT_IN_FOLDERS.map((f) => {
          const active = folder === f.key;
          return (
            <button
              key={f.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFolder(f.key)}
              className={`flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-semibold transition-colors ${
                active
                  ? "bg-vk-violet text-white shadow-vk-btn-violet"
                  : "bg-vk-highlight text-vk-text-alt hover:bg-vk-border/60 dark:bg-vk-dark-alt dark:text-vk-dark-muted dark:hover:bg-vk-dark-border"
              }`}
            >
              {f.label}
              <span
                className={`flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-bold ${
                  active
                    ? "bg-white/25 text-white"
                    : "bg-vk-border/60 text-vk-text-alt dark:bg-vk-dark-border dark:text-vk-dark-muted"
                }`}
              >
                {folderCount(f.key)}
              </span>
            </button>
          );
        })}
        {prefs.folders.map((f) => {
          const active = folder === f.id;
          return (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFolder(f.id)}
              className={`flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-semibold transition-colors ${
                active
                  ? "bg-vk-violet text-white shadow-vk-btn-violet"
                  : "bg-vk-highlight text-vk-text-alt hover:bg-vk-border/60 dark:bg-vk-dark-alt dark:text-vk-dark-muted dark:hover:bg-vk-dark-border"
              }`}
            >
              {f.name}
              <span
                className={`flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-bold ${
                  active
                    ? "bg-white/25 text-white"
                    : "bg-vk-border/60 text-vk-text-alt dark:bg-vk-dark-border dark:text-vk-dark-muted"
                }`}
              >
                {folderCount(f.id)}
              </span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setFolderFormOpen((v) => !v)}
          aria-expanded={folderFormOpen}
          className="flex shrink-0 items-center rounded-full bg-vk-highlight px-3.5 py-2 text-sm font-semibold text-vk-text-alt hover:bg-vk-border/60 dark:bg-vk-dark-alt dark:text-vk-dark-muted dark:hover:bg-vk-dark-border"
        >
          + New folder
        </button>
      </div>

      {folderFormOpen && (
        <div className="mt-3 rounded-xl bg-white p-4 shadow-vk-card dark:bg-vk-dark-card">
          <input
            type="text"
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            maxLength={30}
            placeholder="Folder name, e.g. AI chats"
            aria-label="Folder name"
            className="h-11 w-full rounded-xl border border-vk-border bg-vk-card-alt px-4 text-sm font-medium outline-none placeholder:text-vk-text-alt2 focus:border-vk-violet dark:border-vk-dark-border dark:bg-vk-dark-alt dark:text-vk-dark-text"
          />
          <fieldset className="mt-3">
            <legend className="text-xs font-bold text-vk-text-alt2">
              Include
            </legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {KIND_LABELS.map((k) => {
                const checked = newFolderKinds.includes(k.key);
                return (
                  <label
                    key={k.key}
                    className={`flex cursor-pointer items-center gap-2 rounded-full px-3 py-2 text-sm font-semibold ${
                      checked
                        ? "bg-vk-violet/10 text-vk-violet dark:text-vk-cyan-light"
                        : "bg-vk-highlight text-vk-text-alt dark:bg-vk-dark-alt dark:text-vk-dark-muted"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setNewFolderKinds((prev) =>
                          checked
                            ? prev.filter((x) => x !== k.key)
                            : [...prev, k.key],
                        )
                      }
                      className="accent-vk-violet"
                    />
                    {k.label}
                  </label>
                );
              })}
            </div>
          </fieldset>
          <button
            type="button"
            onClick={createFolder}
            disabled={!newFolderName.trim() || newFolderKinds.length === 0}
            className="mt-4 h-11 rounded-[10px] bg-vk-violet px-5 text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover disabled:opacity-40"
          >
            Create folder
          </button>
        </div>
      )}

      {activeCustomFolder && (
        <button
          type="button"
          onClick={deleteFolder}
          className="mt-2 text-xs font-bold text-vk-text-alt2 hover:underline"
        >
          Delete the “{activeCustomFolder.name}” folder
        </button>
      )}

      {/* Message requests — strangers wait here until you say yes. */}
      {requests.length > 0 && (
        <div className="mt-4 rounded-xl bg-white p-4 shadow-vk-card dark:bg-vk-dark-card">
          <button
            type="button"
            onClick={() => setRequestsOpen((v) => !v)}
            aria-expanded={requestsOpen}
            className="flex w-full items-center justify-between gap-3 text-left"
          >
            <span className="text-sm font-bold text-vk-text dark:text-vk-dark-text">
              {requests.length} message{" "}
              {requests.length === 1 ? "request" : "requests"}
            </span>
            <span className="text-xs font-bold text-vk-cyan-dark">
              {requestsOpen ? "Hide" : "Review"}
            </span>
          </button>
          {requestsOpen && (
            <ul className="mt-4 space-y-4">
              {requests.map((r) => {
                let author: AuthorView | null = null;
                try {
                  author = demoAuthor(r.username);
                } catch {
                  author = null;
                }
                if (!author) return null;
                return (
                  <li
                    key={r.id}
                    className="flex items-start gap-3 border-b border-vk-divider pb-4 last:border-0 last:pb-0 dark:border-vk-dark-border"
                  >
                    <Avatar
                      username={author.username}
                      displayName={author.display_name}
                      avatarUrl={author.avatar_url}
                      size="sm"
                      ring={false}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-sm font-bold text-vk-text dark:text-vk-dark-text">
                          {author.display_name ?? author.username}
                        </span>
                        <span className="shrink-0 text-xs font-medium text-vk-text-alt2">
                          {timeAgo(r.at)}
                        </span>
                      </span>
                      <span className="mt-0.5 block text-sm font-medium leading-6 text-vk-text-alt">
                        {r.preview}
                      </span>
                      <span className="mt-2 flex gap-2">
                        <button
                          type="button"
                          onClick={() => acceptRequest(r.id)}
                          className="h-9 rounded-[10px] bg-vk-violet px-4 text-xs font-bold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          onClick={() => declineRequest(r.id)}
                          className="h-9 rounded-[10px] bg-vk-highlight px-4 text-xs font-bold text-vk-text-alt hover:bg-vk-border/60 dark:bg-vk-dark-alt dark:text-vk-dark-muted"
                        >
                          Decline
                        </button>
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
      {requestNotice && (
        <p className="mt-3 rounded-xl bg-vk-violet/10 px-4 py-3 text-sm font-semibold text-vk-violet dark:bg-vk-violet/20 dark:text-vk-cyan-light">
          {requestNotice}
        </p>
      )}

      {error && (
        <p role="alert" className="mt-4 rounded-xl border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-semibold text-vk-error dark:bg-red-950/40">
          {error}
        </p>
      )}

      {pageLoading && (
        <p className="py-10 text-center text-sm font-medium text-vk-text-alt">
          Loading conversations…
        </p>
      )}

      {!pageLoading && unavailable && (
        <div className="mt-4 rounded-xl bg-white px-6 py-10 text-center shadow-vk-card dark:bg-vk-dark-card">
          <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
            Messages are not available yet
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm font-medium leading-6 text-vk-text-alt">
            The messaging service is still being set up. Check back soon.
          </p>
        </div>
      )}

      {!pageLoading && !unavailable && items.length === 0 && (
        <div className="mt-4 rounded-xl bg-white px-6 py-10 text-center shadow-vk-card dark:bg-vk-dark-card">
          <p className="mx-auto max-w-sm text-sm font-medium leading-6 text-vk-text-alt">
            No conversations yet. Visit a friend&apos;s profile and send them
            a message to start one.
          </p>
          <Link
            href="/friends"
            className="mt-4 inline-block h-12 rounded-[10px] bg-vk-violet px-5 py-3 text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
          >
            Go to friends
          </Link>
        </div>
      )}

      {!pageLoading && !unavailable && items.length > 0 && (
        <ul className="mt-2">
          {visible.map((item) => (
            <Row
              key={item.id}
              item={item}
              pinned={prefs.pinned.includes(item.id)}
            />
          ))}
          {visible.length === 0 && (
            <li className="py-10 text-center text-sm font-medium text-vk-text-alt">
              Nothing here — try another folder.
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
