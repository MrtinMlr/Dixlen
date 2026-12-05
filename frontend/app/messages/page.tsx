"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Avatar } from "../../components/Avatar";
import {
  api,
  ApiError,
  conversationLastAt,
  conversationLastBody,
  timeAgo,
  type ConversationView,
} from "../../lib/api";
import { assetUrl } from "../../lib/asset";
import { useAuth } from "../../lib/auth";
import { IS_DEMO } from "../../lib/demo";
import {
  DEMO_CHAT_THREADS,
  demoChatPreview,
  type DemoChatMeta,
} from "../../lib/demo-data";
import { IconSparkle } from "../../components/icons";

// Messages, rebuilt Telegram-style (2026-12-05): one list with
// sections — Chats (DMs), Groups (group chats), Channels (one-way
// announcements) and AI chats (ChatGPT and Claude, clearly badged).
// Groups moved here from their own section; the /groups routes now
// redirect here. Group/channel/AI threads are demo content for now —
// in the normal app only the DM section renders (the real backend has
// no group-chat endpoint yet).

function Row({
  href,
  title,
  subtitle,
  preview,
  at,
  unread,
  avatar,
  ai,
}: {
  href: string;
  title: string;
  subtitle?: string;
  preview: string;
  at: string | null;
  unread: number;
  avatar: React.ReactNode;
  ai?: boolean;
}) {
  return (
    <li>
      <Link
        href={href}
        className={`flex items-center gap-3 rounded-xl bg-white p-4 shadow-vk-card transition-colors hover:bg-vk-highlight dark:bg-vk-dark-card dark:hover:bg-vk-dark-alt ${
          unread > 0 ? "ring-1 ring-vk-violet/30" : ""
        }`}
      >
        {avatar}
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <span
              className={`flex min-w-0 items-center gap-2 truncate text-sm ${
                unread > 0
                  ? "font-bold text-vk-text dark:text-vk-dark-text"
                  : "font-semibold text-vk-text dark:text-vk-dark-text"
              }`}
            >
              <span className="truncate">{title}</span>
              {ai && (
                <span className="shrink-0 rounded-full bg-vk-violet/10 px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-vk-violet dark:bg-vk-violet/20 dark:text-vk-cyan-light">
                  AI
                </span>
              )}
            </span>
            <span className="shrink-0 text-xs font-medium text-vk-text-alt2">
              {at ? timeAgo(at) : ""}
            </span>
          </span>
          <span className="mt-0.5 block truncate text-sm font-medium text-vk-text-alt">
            {subtitle ? `${subtitle} · ` : ""}
            {preview}
          </span>
        </span>
        {unread > 0 && (
          <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-vk-red px-1.5 text-[11px] font-bold text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </Link>
    </li>
  );
}

function ChatTile({ meta }: { meta: DemoChatMeta }) {
  if (meta.kind === "ai") {
    return (
      <span className="hex-clip flex h-14 w-[50px] shrink-0 items-center justify-center bg-gradient-to-br from-vk-violet to-vk-cyan-light text-white">
        <IconSparkle className="h-5 w-5" />
      </span>
    );
  }
  if (meta.kind === "channel") {
    return (
      <span className="hex-clip flex h-14 w-[50px] shrink-0 items-center justify-center bg-white dark:bg-vk-dark-alt">
        <img
          src={assetUrl("/vk/logo.png")}
          alt=""
          aria-hidden="true"
          className="h-10 w-10 object-contain"
        />
      </span>
    );
  }
  return (
    <span className="hex-clip flex h-14 w-[50px] shrink-0 items-center justify-center bg-vk-violet text-base font-bold text-white">
      {meta.initial}
    </span>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-6">
      <h2 className="px-1 text-xs font-bold uppercase tracking-wide text-vk-text-alt2">
        {title}
      </h2>
      <ul className="mt-2 space-y-2">{children}</ul>
    </section>
  );
}

export default function MessagesPage() {
  const { token, user, loading } = useAuth();
  const router = useRouter();
  const [conversations, setConversations] = useState<ConversationView[]>([]);
  const [pageLoading, setPageLoading] = useState(true);
  const [error, setError] = useState("");
  const [unavailable, setUnavailable] = useState(false);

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

  if (loading || !user) {
    return (
      <p className="py-10 text-center text-sm font-medium text-vk-text-alt">
        Loading…
      </p>
    );
  }

  const demoThreads = IS_DEMO ? DEMO_CHAT_THREADS : [];
  const groups = demoThreads.filter((t) => t.kind === "group");
  const channels = demoThreads.filter((t) => t.kind === "channel");
  const aiChats = demoThreads.filter((t) => t.kind === "ai");
  const hasAnything =
    conversations.length > 0 || demoThreads.length > 0;

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-2xl font-bold text-vk-text dark:text-vk-dark-text">
        Messages
      </h1>
      <p className="mt-1 text-sm font-medium text-vk-text-alt">
        Chats, groups, channels and AI — all in one place.
      </p>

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

      {!pageLoading && !unavailable && !hasAnything && (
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

      {!pageLoading && !unavailable && conversations.length > 0 && (
        <Section title="Chats">
          {conversations.map((c) => {
            const other = c.other_user;
            return (
              <Row
                key={c.id}
                href={`/messages/${c.id}`}
                title={other.display_name ?? other.username}
                preview={conversationLastBody(c) ?? "No messages yet"}
                at={conversationLastAt(c)}
                unread={c.unread_count}
                avatar={
                  <Avatar
                    username={other.username}
                    displayName={other.display_name}
                    avatarUrl={other.avatar_url}
                    size="md"
                  />
                }
              />
            );
          })}
        </Section>
      )}

      {!pageLoading && groups.length > 0 && (
        <Section title="Groups">
          {groups.map((t) => {
            const preview = demoChatPreview(t.id);
            return (
              <Row
                key={t.id}
                href={`/messages/${t.id}`}
                title={t.title}
                subtitle={t.subtitle}
                preview={preview?.body ?? "No messages yet"}
                at={preview?.at ?? null}
                unread={t.unread}
                avatar={<ChatTile meta={t} />}
              />
            );
          })}
        </Section>
      )}

      {!pageLoading && channels.length > 0 && (
        <Section title="Channels">
          {channels.map((t) => {
            const preview = demoChatPreview(t.id);
            return (
              <Row
                key={t.id}
                href={`/messages/${t.id}`}
                title={t.title}
                subtitle={t.subtitle}
                preview={preview?.body ?? "No posts yet"}
                at={preview?.at ?? null}
                unread={t.unread}
                avatar={<ChatTile meta={t} />}
              />
            );
          })}
        </Section>
      )}

      {!pageLoading && aiChats.length > 0 && (
        <Section title="AI chats">
          {aiChats.map((t) => {
            const preview = demoChatPreview(t.id);
            return (
              <Row
                key={t.id}
                href={`/messages/${t.id}`}
                title={t.title}
                subtitle={t.subtitle}
                preview={preview?.body ?? "Say hello"}
                at={preview?.at ?? null}
                unread={t.unread}
                avatar={<ChatTile meta={t} />}
                ai
              />
            );
          })}
        </Section>
      )}

      <p className="mt-6 text-center text-xs font-medium text-vk-text-alt2">
        Messages are private — only you and the other person can read them.
        AI chats are clearly marked.
      </p>
    </div>
  );
}
