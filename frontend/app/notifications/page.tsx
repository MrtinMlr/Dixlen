"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Avatar } from "../../components/Avatar";
import { api, ApiError, timeAgo, type NotificationView } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import {
  IconBell,
  IconComment,
  IconHeart,
  IconSettings,
  IconUserPlus,
  IconUsers,
} from "../../components/icons";

function typeIcon(type: string) {
  switch (type) {
    case "like":
    case "reaction":
      return <IconHeart className="h-4 w-4" />;
    case "comment":
    case "mention":
      return <IconComment className="h-4 w-4" />;
    case "follow":
      return <IconUserPlus className="h-4 w-4" />;
    case "friend_request":
    case "group_invite":
      return <IconUsers className="h-4 w-4" />;
    default:
      return <IconBell className="h-4 w-4" />;
  }
}

function notificationHref(n: NotificationView): string | null {
  if (!n.ref_type || !n.ref_id) return null;
  if (n.ref_type === "user" && n.actor) return `/u/${n.actor.username}`;
  if (n.ref_type === "group") return `/groups/${n.ref_id}`;
  if (n.ref_type === "post") return `/posts/${n.ref_id}`;
  if (n.ref_type === "conversation") return `/messages/${n.ref_id}`;
  if (n.ref_type === "friend_request") return "/friends";
  return null;
}

type Filter = "all" | "unread";
type GroupKey = "today" | "week" | "earlier";

const GROUPS: { key: GroupKey; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "week", label: "This week" },
  { key: "earlier", label: "Earlier" },
];

function groupOf(createdAt: string): GroupKey {
  const then = new Date(createdAt);
  if (Number.isNaN(then.getTime())) return "earlier";
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (then >= startOfToday) return "today";
  const weekAgo = new Date(startOfToday);
  weekAgo.setDate(weekAgo.getDate() - 6);
  return then >= weekAgo ? "week" : "earlier";
}

// The preview usually already starts with the actor's name. Only add
// the name when it is missing, so rows never read "Nick Nick posted".
function rowText(n: NotificationView): string {
  const preview = (n.preview ?? "").trim();
  const name = n.actor?.display_name ?? n.actor?.username ?? "";
  if (!preview) return name;
  if (!name || preview.toLowerCase().startsWith(name.toLowerCase())) return preview;
  return `${name} ${preview}`;
}

export default function NotificationsPage() {
  const { token, user, loading } = useAuth();
  const router = useRouter();
  const [notifications, setNotifications] = useState<NotificationView[]>([]);
  const [unread, setUnread] = useState(0);
  const [filter, setFilter] = useState<Filter>("all");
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
    const prev = notifications;
    setNotifications((list) => list.map((n) => ({ ...n, is_read: true })));
    setUnread(0);
    try {
      await api.readAllNotifications(token);
    } catch {
      setNotifications(prev);
      setUnread(prev.filter((n) => !n.is_read).length);
    }
  };

  const openNotification = async (n: NotificationView) => {
    if (!token) return;
    if (!n.is_read) {
      setNotifications((prev) =>
        prev.map((x) => (x.id === n.id ? { ...x, is_read: true } : x)),
      );
      setUnread((u) => Math.max(0, u - 1));
      try {
        await api.readNotification(token, n.id);
      } catch {
        /* navigation still happens */
      }
    }
    const href = notificationHref(n);
    if (href) router.push(href);
  };

  const visible = useMemo(
    () => (filter === "unread" ? notifications.filter((n) => !n.is_read) : notifications),
    [filter, notifications],
  );

  if (loading || !user) {
    return (
      <p className="py-10 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
        Loading…
      </p>
    );
  }

  return (
    <div className="mx-auto max-w-2xl">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 pb-4 pt-1">
        <div className="min-w-0">
          <h1 className="text-[22px] font-bold leading-tight text-vk-text dark:text-vk-dark-text">
            Notifications
          </h1>
          <p className="mt-1 text-sm text-vk-text-alt dark:text-vk-dark-muted">
            {unread > 0
              ? `${unread} unread`
              : "Reactions, comments, follows and invitations."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {unread > 0 && (
            <button
              type="button"
              onClick={() => void markAllRead()}
              className="dx-btn dx-btn-secondary"
            >
              Mark all read
            </button>
          )}
          <Link
            href="/settings#notifications"
            aria-label="Notification settings"
            title="Notification settings"
            className="dx-icon-btn"
          >
            <IconSettings className="h-5 w-5" />
          </Link>
        </div>
      </header>

      <div className="dx-tabs" role="tablist" aria-label="Notifications">
        {(
          [
            { key: "all", label: "All" },
            { key: "unread", label: unread > 0 ? `Unread (${unread})` : "Unread" },
          ] as { key: Filter; label: string }[]
        ).map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={filter === t.key}
            onClick={() => setFilter(t.key)}
            className="dx-tab"
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-medium text-vk-error dark:bg-red-950/40"
        >
          {error}
        </p>
      )}

      {pageLoading && (
        <div className="mt-4 space-y-4" aria-busy="true" aria-label="Loading notifications">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-3">
              <span className="h-11 w-11 shrink-0 rounded-full bg-vk-highlight dark:bg-vk-dark-alt" />
              <span className="min-w-0 flex-1 space-y-2">
                <span className="block h-3.5 w-3/4 rounded bg-vk-highlight dark:bg-vk-dark-alt" />
                <span className="block h-3 w-1/4 rounded bg-vk-highlight dark:bg-vk-dark-alt" />
              </span>
            </div>
          ))}
        </div>
      )}

      {!pageLoading && unavailable && (
        <div className="py-14 text-center">
          <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
            Notifications are not available yet
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            The notifications service is still being set up. Check back soon.
          </p>
        </div>
      )}

      {!pageLoading && !unavailable && visible.length === 0 && (
        <div className="py-14 text-center">
          <p className="mx-auto max-w-sm text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            {filter === "unread" && notifications.length > 0
              ? "You are all caught up."
              : "Nothing here yet. When someone reacts to your posts, follows you, or invites you somewhere, it will show up here."}
          </p>
          {filter === "unread" && notifications.length > 0 && (
            <button
              type="button"
              onClick={() => setFilter("all")}
              className="dx-btn dx-btn-secondary mt-4"
            >
              Show all
            </button>
          )}
        </div>
      )}

      {!pageLoading &&
        !unavailable &&
        GROUPS.map(({ key, label }) => {
          const rows = visible.filter((n) => groupOf(n.created_at) === key);
          if (rows.length === 0) return null;
          return (
            <section key={key} className="mt-6" aria-label={label}>
              <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
                {label}
              </h2>
              <ul className="mt-1 divide-y divide-vk-divider dark:divide-vk-dark-border">
                {rows.map((n) => {
                  const href = notificationHref(n);
                  const inner = (
                    <>
                      <span className="relative shrink-0">
                        {n.actor ? (
                          <Avatar
                            username={n.actor.username}
                            displayName={n.actor.display_name}
                            avatarUrl={n.actor.avatar_url}
                            size="sm"
                            ring={false}
                          />
                        ) : (
                          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-vk-highlight text-vk-text-alt dark:bg-vk-dark-alt dark:text-vk-dark-muted">
                            {typeIcon(n.type ?? "")}
                          </span>
                        )}
                        {n.actor && (
                          <span className="absolute -bottom-0.5 -right-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-vk-violet text-white ring-2 ring-white dark:ring-vk-dark-card">
                            {typeIcon(n.type ?? "")}
                          </span>
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span
                          className={`block text-[15px] leading-5 text-vk-text dark:text-vk-dark-text ${
                            n.is_read ? "font-normal" : "font-semibold"
                          }`}
                        >
                          {rowText(n)}
                          {!n.is_read && <span className="sr-only"> (unread)</span>}
                        </span>
                        <span className="mt-0.5 block text-[13px] text-vk-text-alt2 dark:text-vk-dark-muted2">
                          {timeAgo(n.created_at)}
                        </span>
                      </span>
                      {!n.is_read && (
                        <span
                          aria-hidden="true"
                          className="h-2.5 w-2.5 shrink-0 rounded-full bg-vk-violet"
                        />
                      )}
                    </>
                  );
                  const cls =
                    "flex min-h-11 w-full items-center gap-3 rounded-lg px-2 py-3 text-left transition-colors";
                  return (
                    <li key={n.id}>
                      {href ? (
                        <button
                          type="button"
                          onClick={() => void openNotification(n)}
                          className={`${cls} hover:bg-vk-highlight dark:hover:bg-vk-dark-alt`}
                        >
                          {inner}
                        </button>
                      ) : (
                        <div className={cls}>{inner}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}

      {!pageLoading && !unavailable && notifications.length > 0 && (
        <p className="mt-8 text-center text-[13px] text-vk-text-alt2 dark:text-vk-dark-muted2">
          Choose what reaches you in{" "}
          <Link
            href="/settings#notifications"
            className="font-semibold text-vk-violet hover:underline dark:text-vk-cyan-light"
          >
            notification settings
          </Link>
          .
        </p>
      )}
    </div>
  );
}
