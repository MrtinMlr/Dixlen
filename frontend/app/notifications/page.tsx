"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Avatar } from "../../components/Avatar";
import {
  api,
  ApiError,
  timeAgo,
  type NotificationView,
} from "../../lib/api";
import { useAuth } from "../../lib/auth";
import {
  IconBell,
  IconComment,
  IconHeart,
  IconUserPlus,
  IconUsers,
} from "../../components/icons";

function typeIcon(type: string) {
  switch (type) {
    case "like":
    case "reaction":
      return <IconHeart className="h-5 w-5" />;
    case "comment":
      return <IconComment className="h-5 w-5" />;
    case "follow":
      return <IconUserPlus className="h-5 w-5" />;
    case "friend_request":
    case "group_invite":
      return <IconUsers className="h-5 w-5" />;
    default:
      return <IconBell className="h-5 w-5" />;
  }
}

function typeLabel(type: string) {
  switch (type) {
    case "like":
      return "Reaction";
    case "comment":
      return "Comment";
    case "follow":
      return "New follower";
    case "friend_request":
      return "Friend request";
    case "group_invite":
      return "Group invitation";
    case "mention":
      return "Mention";
    default:
      return type.replace(/_/g, " ");
  }
}

function notificationHref(n: NotificationView): string | null {
  if (!n.ref_type || !n.ref_id) return null;
  if (n.ref_type === "user" && n.actor) return `/u/${n.actor.username}`;
  if (n.ref_type === "group") return `/messages/group-${n.ref_id}`;
  if (n.ref_type === "post") return `/posts/${n.ref_id}`;
  if (n.ref_type === "conversation") return `/messages/${n.ref_id}`;
  if (n.ref_type === "friend_request") return "/friends";
  return null;
}

export default function NotificationsPage() {
  const { token, user, loading } = useAuth();
  const router = useRouter();
  const [notifications, setNotifications] = useState<NotificationView[]>([]);
  const [unread, setUnread] = useState(0);
  const [pageLoading, setPageLoading] = useState(true);
  const [error, setError] = useState("");
  const [unavailable, setUnavailable] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const res = await api.notifications(token, 30, 0);
      setNotifications(res.notifications);
      setUnread(res.unread_count);
      setUnavailable(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setUnavailable(true);
      } else {
        setError(err instanceof ApiError ? err.message : "Could not load notifications.");
      }
    } finally {
      setPageLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (!loading && !user) router.replace("/");
  }, [loading, user, router]);

  useEffect(() => {
    if (token) void load();
  }, [token, load]);

  const markAllRead = async () => {
    if (!token) return;
    try {
      await api.readAllNotifications(token);
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnread(0);
    } catch {
      /* stays unread */
    }
  };

  const openNotification = async (n: NotificationView) => {
    if (!token) return;
    if (!n.is_read) {
      try {
        await api.readNotification(token, n.id);
        setNotifications((prev) =>
          prev.map((x) => (x.id === n.id ? { ...x, is_read: true } : x)),
        );
        setUnread((u) => Math.max(0, u - 1));
      } catch {
        /* navigation still happens */
      }
    }
    const href = notificationHref(n);
    if (href) router.push(href);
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
      <section className="relative min-h-[120px] overflow-hidden rounded-xl bg-vk-violet px-8 py-6">
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-white sm:text-3xl">
              Notifications{unread > 0 ? ` (${unread} unread)` : ""}
            </h1>
            <p className="mt-1.5 hidden text-base font-medium text-white/90 sm:block">
              Reactions, comments, follows, and invitations.
            </p>
          </div>
          {unread > 0 && (
            <button
              type="button"
              onClick={() => void markAllRead()}
              className="h-12 rounded-[10px] bg-white px-5 text-sm font-semibold text-vk-violet transition-colors hover:bg-white/90"
            >
              Mark all read
            </button>
          )}
        </div>
      </section>

      {error && (
        <p role="alert" className="mt-4 rounded-xl border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-semibold text-vk-error dark:bg-red-950/40">
          {error}
        </p>
      )}

      {pageLoading && (
        <p className="py-10 text-center text-sm font-medium text-vk-text-alt">
          Loading notifications…
        </p>
      )}

      {!pageLoading && unavailable && (
        <div className="mt-4 rounded-xl bg-white px-6 py-10 text-center shadow-vk-card dark:bg-vk-dark-card">
          <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
            Notifications are not available yet
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm font-medium leading-6 text-vk-text-alt">
            The notifications service is still being set up. Check back soon.
          </p>
        </div>
      )}

      {!pageLoading && !unavailable && notifications.length === 0 && (
        <div className="mt-4 rounded-xl bg-white px-6 py-10 text-center shadow-vk-card dark:bg-vk-dark-card">
          <p className="text-sm font-medium text-vk-text-alt">
            Nothing yet. When someone reacts to your posts, follows you, or
            invites you somewhere, it will show up here.
          </p>
        </div>
      )}

      {!pageLoading && !unavailable && notifications.length > 0 && (
        <ul className="mt-4 space-y-2">
          {notifications.map((n) => {
            const href = notificationHref(n);
            const inner = (
              <>
                {n.actor ? (
                  <Avatar
                    username={n.actor.username}
                    displayName={n.actor.display_name}
                    avatarUrl={n.actor.avatar_url}
                    size="md"
                  />
                ) : (
                  <span className="flex h-11 w-10 shrink-0 items-center justify-center rounded-xl bg-vk-highlight text-vk-text-alt dark:bg-vk-dark-alt">
                    {typeIcon(n.type ?? "")}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                    <span className="mr-2 inline-flex items-center gap-1 rounded-full bg-vk-violet/10 px-2 py-0.5 align-middle text-[11px] font-semibold text-vk-violet dark:bg-vk-violet/20 dark:text-vk-cyan-light">
                      {typeLabel(n.type ?? "")}
                    </span>
                    {n.actor ? (
                      <>{n.actor.display_name ?? n.actor.username} </>
                    ) : null}
                    {n.preview ?? ""}
                  </span>
                  <span className="mt-0.5 block text-xs font-medium text-vk-text-alt2">
                    {timeAgo(n.created_at)}
                  </span>
                </span>
                {!n.is_read && (
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-vk-violet" aria-label="Unread" />
                )}
              </>
            );
            const cls = `flex items-center gap-3 rounded-xl p-4 shadow-vk-card transition-colors ${
              n.is_read
                ? "bg-white dark:bg-vk-dark-card"
                : "bg-vk-highlight ring-1 ring-vk-violet/20 dark:bg-vk-dark-alt"
            } ${href ? "cursor-pointer hover:bg-vk-highlight dark:hover:bg-vk-dark-alt" : ""}`;
            return (
              <li key={n.id}>
                {href ? (
                  <button type="button" onClick={() => void openNotification(n)} className={`${cls} w-full text-left`}>
                    {inner}
                  </button>
                ) : (
                  <div className={cls}>{inner}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
