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
  demoChatPreview,
  type DemoChatMeta,
} from "../../lib/demo-data";
import { IconMute, IconSearch } from "../../components/icons";

// Messages — ONE unified Telegram-style list (2026-12-05): DMs, group
// chats, channels and AI chats interleaved in a single list, sorted by
// last activity, with filter pills on top (All / Personal / Groups /
// Channels / AI). No separate sections. Groups moved here from their
// own page; the /groups routes redirect here. Group/channel/AI threads
// are demo content for now — in the normal app only DMs render (the
// real backend has no group-chat endpoint yet).

type Filter = "all" | "dm" | "group" | "channel" | "ai";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "dm", label: "Personal" },
  { key: "group", label: "Groups" },
  { key: "channel", label: "Channels" },
  { key: "ai", label: "AI" },
];

interface ChatItem {
  id: string;
  kind: Exclude<Filter, "all">;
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

function ItemAvatar({ item }: { item: ChatItem }) {
  if (item.kind === "ai") return <AiAvatar id={item.id} />;
  if (item.kind === "channel") return <ChannelTile />;
  if (item.kind === "group" && item.meta) return <GroupTile meta={item.meta} />;
  const other = item.other;
  if (!other) return null;
  return (
    <Avatar
      username={other.username}
      displayName={other.display_name}
      avatarUrl={other.avatar_url}
      size="md"
    />
  );
}

function Row({ item }: { item: ChatItem }) {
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
              <span className="truncate">{item.title}</span>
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
            {item.unread > 0 && (
              <span
                className={`mt-0.5 flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-bold text-white ${
                  item.muted ? "bg-vk-text-alt2" : "bg-vk-violet"
                }`}
              >
                {item.unread > 99 ? "99+" : item.unread}
              </span>
            )}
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
  const [filter, setFilter] = useState<Filter>("all");
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!loading && !user) router.replace("/");
  }, [loading, user, router]);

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

  // One merged list — DMs + demo group/channel/AI threads — sorted by
  // last activity, newest first.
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
        muted: false,
        other,
      });
    }
    if (IS_DEMO) {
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
          muted: t.muted ?? false,
          meta: t,
        });
      }
    }
    list.sort(
      (a, b) => (Date.parse(b.at ?? "") || 0) - (Date.parse(a.at ?? "") || 0),
    );
    return list;
  }, [conversations, user?.id]);

  const counts = useMemo(() => {
    const c: Record<Filter, number> = {
      all: items.length,
      dm: 0,
      group: 0,
      channel: 0,
      ai: 0,
    };
    for (const it of items) c[it.kind] += 1;
    return c;
  }, [items]);

  const visible = items.filter(
    (it) =>
      (filter === "all" || it.kind === filter) &&
      (!query.trim() ||
        it.title.toLowerCase().includes(query.trim().toLowerCase())),
  );

  if (loading || !user) {
    return (
      <p className="py-10 text-center text-sm font-medium text-vk-text-alt">
        Loading…
      </p>
    );
  }

  return (
    <div className="mx-auto max-w-3xl">
      {/* Telegram-style header: title + search icon. */}
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-vk-text dark:text-vk-dark-text">
          Messages
        </h1>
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

      {/* Filter pills, horizontally scrollable, with counts. */}
      <div
        className="mt-4 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        role="tablist"
        aria-label="Filter chats"
      >
        {FILTERS.map((f) => {
          const active = filter === f.key;
          return (
            <button
              key={f.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFilter(f.key)}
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
                {counts[f.key]}
              </span>
            </button>
          );
        })}
      </div>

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
            <Row key={item.id} item={item} />
          ))}
          {visible.length === 0 && (
            <li className="py-10 text-center text-sm font-medium text-vk-text-alt">
              Nothing here — try another filter.
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
