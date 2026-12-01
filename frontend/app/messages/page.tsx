"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Avatar } from "../../components/Avatar";
import { api, ApiError, timeAgo, type ConversationView } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { IconMessage } from "../../components/icons";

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

  return (
    <div className="mx-auto max-w-3xl">
      <section className="relative min-h-[120px] overflow-hidden rounded-xl bg-vk-violet px-8 py-6">
        <div className="relative">
          <h1 className="text-2xl font-semibold text-white sm:text-3xl">
            Messages
          </h1>
          <p className="mt-1.5 hidden text-base font-medium text-white/90 sm:block">
            Private conversations with your friends.
          </p>
        </div>
      </section>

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

      {!pageLoading && !unavailable && conversations.length === 0 && (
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
        <ul className="mt-4 space-y-2">
          {conversations.map((c) => {
            const other = c.other_user;
            return (
              <li key={c.id}>
                <Link
                  href={`/messages/${c.id}`}
                  className={`flex items-center gap-3 rounded-xl bg-white p-4 shadow-vk-card transition-colors hover:bg-vk-highlight dark:bg-vk-dark-card dark:hover:bg-vk-dark-alt ${
                    c.unread_count > 0 ? "ring-1 ring-vk-violet/30" : ""
                  }`}
                >
                  <Avatar
                    username={other.username}
                    displayName={other.display_name}
                    avatarUrl={other.avatar_url}
                    size="md"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span
                        className={`truncate text-sm ${
                          c.unread_count > 0
                            ? "font-bold text-vk-text dark:text-vk-dark-text"
                            : "font-semibold text-vk-text dark:text-vk-dark-text"
                        }`}
                      >
                        {other.display_name ?? other.username}
                      </span>
                      <span className="shrink-0 text-xs font-medium text-vk-text-alt2">
                        {c.updated_at ? timeAgo(c.updated_at) : ""}
                      </span>
                    </span>
                    <span className="mt-0.5 block truncate text-sm font-medium text-vk-text-alt">
                      {c.last_message
                        ? c.last_message.body
                        : "No messages yet"}
                    </span>
                  </span>
                  {c.unread_count > 0 && (
                    <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-vk-red px-1.5 text-[11px] font-bold text-white">
                      {c.unread_count > 99 ? "99+" : c.unread_count}
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      <p className="mt-6 flex items-center justify-center gap-2 text-center text-xs font-medium text-vk-text-alt2">
        <IconMessage className="h-4 w-4" />
        Messages are private — only you and the other person can read them.
      </p>
    </div>
  );
}
