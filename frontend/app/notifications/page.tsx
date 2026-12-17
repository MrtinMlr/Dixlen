"use client";

// Notifications, real (Martin, 2026-12-12): likes, new followers,
// reposts, comments and DM messages from GET /notifications on the Cloudflare
// backend. Tapping a row marks it read and opens the thing it is
// about (the post/reel, the chat, or the follower's profile).
// Opening this page does not clear the badge by itself: unread rows
// stay tinted until tapped or "Mark all read" is used, so the badge
// count always matches what is still unread here. No sample
// activity: an account nobody has interacted with gets the honest
// empty state.

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Avatar } from "../../components/Avatar";
import { PageBanner } from "../../components/PageBanner";
import { EmptyState } from "../../components/EmptyState";
import { SafeImage, SafeVideo } from "../../components/SafeMedia";
import {
  IconChat,
  IconHeart,
  IconIgRepost,
  IconMessage,
  IconUserPlus,
} from "../../components/icons";
import { timeAgo } from "../../lib/api";
import { loginHref } from "../../lib/login-href";
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationsRead,
  type RealNotification,
} from "../../lib/notifications-api";
import { profileHref, postHref } from "../../lib/profile-link";
import { peekStaleCache, resilientLoad } from "../../lib/real-api";
import { hasRealSession } from "../../lib/social-api";

const PAGE_SIZE = 30;

// Announce the exact new unread total so every bell/badge in the
// shell updates live (TopBar, MobileHeader, SideRail listen for
// detail.unread). notifications-api also fires this event without
// a count to trigger a refetch; the count here is what makes the
// badge clear immediately, before that refetch lands.
function announceUnread(unread: number) {
  try {
    window.dispatchEvent(
      new CustomEvent("dixlen:notifications-read", {
        detail: { unread: Math.max(0, unread) },
      }),
    );
  } catch {
    /* non-browser context */
  }
}

function actionText(n: RealNotification): string {
  switch (n.type) {
    case "like":
      return n.post?.kind === "reel" ? "liked your reel" : "liked your post";
    case "follow":
      return "started following you";
    case "repost":
      return n.post?.kind === "reel" ? "reposted your reel" : "reposted your post";
    case "comment":
      return n.post?.kind === "reel"
        ? "commented on your reel"
        : "commented on your post";
    case "message":
      return "sent you a message";
    default:
      return "interacted with you";
  }
}

function targetHref(n: RealNotification): string {
  if (n.type === "message" && n.conversation_id) {
    // Carry the peer identity: without ?u=/?n= the thread header
    // opened as "Conversation" with a "?" disc until (unless) the
    // conversation-list fallback landed.
    const params = new URLSearchParams({ id: n.conversation_id });
    if (n.actor.username) params.set("u", n.actor.username);
    if (n.actor.display_name) params.set("n", n.actor.display_name);
    return `/messages/thread?${params}`;
  }
  if ((n.type === "like" || n.type === "repost" || n.type === "comment") && n.post_id) {
    return n.post?.kind === "reel"
      ? `/reels?id=${encodeURIComponent(n.post_id)}`
      : postHref(n.post_id);
  }
  return profileHref(n.actor.username);
}

function TypeBadge({ type }: { type: string }) {
  const icon =
    type === "like" ? (
      <IconHeart className="h-3 w-3" />
    ) : type === "follow" ? (
      <IconUserPlus className="h-3 w-3" />
    ) : type === "repost" ? (
      <IconIgRepost className="h-3 w-3" />
    ) : type === "comment" ? (
      <IconChat className="h-3 w-3" />
    ) : (
      <IconMessage className="h-3 w-3" />
    );
  return (
    <span
      aria-hidden="true"
      className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-white bg-vk-violet text-white dark:border-vk-dark-card"
    >
      {icon}
    </span>
  );
}

function PostThumb({ n }: { n: RealNotification }) {
  const mediaUrl = n.post?.media_url;
  if (!mediaUrl) return null;
  const isVideo = Boolean(n.post?.media_type?.startsWith("video/"));
  return (
    <span className="relative block h-11 w-11 shrink-0 overflow-hidden rounded-[8px] bg-vk-highlight dark:bg-vk-dark-alt">
      {isVideo ? (
        <SafeVideo src={mediaUrl} label="" tiny className="h-full w-full object-cover" />
      ) : (
        <SafeImage src={mediaUrl} alt="" tiny className="h-full w-full object-cover" />
      )}
    </span>
  );
}

export default function NotificationsPage() {
  const [filter, setFilter] = useState("all");
  const [items, setItems] = useState<RealNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [markingAll, setMarkingAll] = useState(false);
  // Set in the effect, not during render: the prerendered HTML has
  // no localStorage, so reading the session while rendering would
  // hydrate differently from the server markup.
  const [signedIn, setSignedIn] = useState(false);
  const [stale, setStale] = useState(false);

  const load = useCallback(async (quiet = false) => {
    if (!hasRealSession()) {
      setSignedIn(false);
      setLoading(false);
      return;
    }
    setSignedIn(true);
    if (!quiet) setLoading(true);
    try {
      // Retry transient failures; fall back to the last good page
      // (session cache) with a banner instead of blanking the list.
      const { data: page, stale: fromCache } = await resilientLoad(
        "notifications",
        () => listNotifications(PAGE_SIZE, 0),
        { storage: "session" },
      );
      setItems(page.notifications);
      setUnread(page.unread_count);
      setHasMore(page.notifications.length === PAGE_SIZE);
      setStale(fromCache);
      setError("");
    } catch {
      setItems((prev) => {
        if (prev.length === 0) {
          setError(
            "Could not load your notifications. Check your connection and try again.",
          );
        } else {
          setStale(true);
        }
        return prev;
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const cached = peekStaleCache<{
      notifications: RealNotification[];
      unread_count: number;
    }>("notifications", { storage: "session" });
    if (cached && hasRealSession()) {
      setSignedIn(true);
      setItems(cached.data.notifications);
      setUnread(cached.data.unread_count);
      setHasMore(cached.data.notifications.length === PAGE_SIZE);
      setLoading(false);
    }
    void load(Boolean(cached));
    // Focus/visibility refresh is throttled: tab-switching back
    // and forth must not refetch the whole list every time.
    let lastRefreshAt = Date.now();
    const refresh = () => {
      if (Date.now() - lastRefreshAt < 60_000) return;
      lastRefreshAt = Date.now();
      void load(true);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [load]);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const page = await listNotifications(PAGE_SIZE, items.length);
      setItems((prev) => {
        const seen = new Set(prev.map((n) => n.id));
        return [...prev, ...page.notifications.filter((n) => !seen.has(n.id))];
      });
      setUnread(page.unread_count);
      setHasMore(page.notifications.length === PAGE_SIZE);
    } catch {
      setNotice("Could not load more notifications. Try again.");
    } finally {
      setLoadingMore(false);
    }
  };

  const markAll = async () => {
    setMarkingAll(true);
    setNotice("");
    try {
      const remaining = await markAllNotificationsRead();
      setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnread(remaining);
      announceUnread(remaining);
    } catch {
      setNotice("Could not mark everything read. Try again.");
    } finally {
      setMarkingAll(false);
    }
  };

  // Tap = read + navigate (the Link does the navigating; this runs
  // first and is optimistic, the server call is fire-and-forget so
  // a slow network never blocks opening the post or chat).
  const onTap = (n: RealNotification) => {
    if (n.is_read) return;
    setItems((prev) =>
      prev.map((x) => (x.id === n.id ? { ...x, is_read: true } : x)),
    );
    const nextUnread = Math.max(0, unread - 1);
    setUnread(nextUnread);
    announceUnread(nextUnread);
    void markNotificationsRead([n.id])
      .then((remaining) => announceUnread(remaining))
      .catch(() => {
        /* badge refresh on next navigation reconciles */
      });
  };

  return (
    <div className="mx-auto w-full min-w-0 max-w-[680px]">
      <PageBanner
        title="Notifications"
        subtitle="Likes, new followers, reposts, comments and messages."
        action={
          unread > 0 ? (
            <button
              type="button"
              onClick={() => void markAll()}
              disabled={markingAll}
              className="dx-btn dx-btn-secondary min-h-11 px-4"
            >
              {markingAll ? "Marking…" : `Mark all read (${unread})`}
            </button>
          ) : undefined
        }
      />

      {stale && items.length > 0 && (
        <p
          role="status"
          className="mb-3 rounded-[10px] bg-vk-highlight px-4 py-3 text-sm font-medium text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"
        >
          Connection hiccup — showing your saved notifications while we
          retry.
        </p>
      )}

      {notice && (
        <p
          role="status"
          className="mb-3 rounded-[10px] bg-vk-highlight px-4 py-3 text-sm font-medium text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"
        >
          {notice}
        </p>
      )}

      {!signedIn && !loading && (
        <div className="dx-card px-6 py-12 text-center">
          <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
            Log in to see notifications
          </h2>
          <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            Notifications belong to your account: likes, new followers,
            reposts, comments and messages show up here.
          </p>
          <Link href={loginHref()} className="dx-btn dx-btn-primary mt-5">
            Log in
          </Link>
        </div>
      )}

      {signedIn && error && items.length === 0 && (
        <div className="dx-card px-6 py-10 text-center" role="alert">
          <p className="text-sm font-medium text-vk-text-alt dark:text-vk-dark-muted">
            {error}
          </p>
          <button
            type="button"
            onClick={() => void load()}
            className="dx-btn dx-btn-primary mt-4"
          >
            Try again
          </button>
        </div>
      )}

      {loading && items.length === 0 && (
        <div className="dx-card animate-pulse px-5 py-5" aria-busy="true">
          <p className="sr-only" role="status">
            Loading notifications
          </p>
          <div className="space-y-4" aria-hidden="true">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex items-center gap-3">
                <span className="h-11 w-11 shrink-0 rounded-full bg-vk-highlight dark:bg-vk-dark-alt" />
                <span className="min-w-0 flex-1 space-y-2">
                  <span className="block h-3.5 w-48 max-w-full rounded bg-vk-highlight dark:bg-vk-dark-alt" />
                  <span className="block h-3 w-24 max-w-full rounded bg-vk-highlight dark:bg-vk-dark-alt" />
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {signedIn && !error && !loading && items.length === 0 && (
        <div className="dx-card">
          <EmptyState
            title="No notifications yet"
            body="When someone likes your post, follows you, reposts you, comments or sends you a message, it will show up here."
            action={
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                <Link href="/" className="dx-btn dx-btn-primary min-h-11 px-5">
                  Go to your feed
                </Link>
                <Link href="/members" className="dx-btn dx-btn-secondary min-h-11 px-5">
                  Find people
                </Link>
              </div>
            }
          />
        </div>
      )}

      {signedIn && items.length > 0 && (
        <>
          <div className="mb-3 flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Notification groups">
            {([["all","All"],["like","Likes"],["follow","Follows"],["comment","Comments"],["message","Messages"]] as const).map(([k,l])=>(
              <button key={k} type="button" role="tab" aria-selected={filter===k} onClick={()=>setFilter(k)} className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-bold ${filter===k?"bg-vk-violet text-white":"bg-vk-highlight dark:bg-vk-dark-alt"}`}>{l}</button>))}
          </div>
          <div className="dx-card divide-y divide-vk-divider overflow-hidden dark:divide-vk-dark-border">
            {items.filter((n)=>filter==="all"||n.type===filter).map((n) => {
              const name = n.actor.display_name || n.actor.username;
              return (
                <Link
                  key={n.id}
                  href={targetHref(n)}
                  onClick={() => onTap(n)}
                  className={`flex min-h-11 items-center gap-3 px-4 py-3 transition-colors hover:bg-vk-hover dark:hover:bg-vk-dark-alt sm:px-5 ${
                    n.is_read ? "" : "bg-vk-violet-soft/60 dark:bg-vk-dark-alt/60"
                  }`}
                  aria-label={`${name} ${actionText(n)}, ${timeAgo(new Date(n.created_at).toISOString())}${n.is_read ? "" : ", unread"}`}
                >
                  <span className="relative shrink-0">
                    <Avatar
                      username={n.actor.username}
                      displayName={n.actor.display_name}
                      avatarUrl={n.actor.avatar_url}
                      size="sm"
                      ring={false}
                    />
                    <TypeBadge type={n.type} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm leading-5 text-vk-text dark:text-vk-dark-text">
                      <span className="font-bold">{name}</span>{" "}
                      <span className="text-vk-text-alt dark:text-vk-dark-muted">
                        {actionText(n)}
                      </span>{" "}
                      <span className="whitespace-nowrap text-[13px] text-vk-text-alt2 dark:text-vk-dark-muted2">
                        {timeAgo(new Date(n.created_at).toISOString())}
                      </span>
                    </span>
                    {n.type === "comment" && n.comment?.body ? (
                      <span className="mt-0.5 line-clamp-2 block text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                        “{n.comment.body}”
                      </span>
                    ) : n.post?.caption ? (
                      <span className="mt-0.5 line-clamp-1 block text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                        {n.post.caption}
                      </span>
                    ) : (
                      <span className="mt-0.5 block truncate text-[13px] text-vk-text-alt2 dark:text-vk-dark-muted2">
                        @{n.actor.username}
                      </span>
                    )}
                  </span>
                  <PostThumb n={n} />
                  {!n.is_read && (
                    <span
                      aria-hidden="true"
                      className="h-2.5 w-2.5 shrink-0 rounded-full bg-vk-violet"
                    />
                  )}
                </Link>
              );
            })}
          </div>
          {hasMore && (
            <div className="mt-4 text-center">
              <button
                type="button"
                onClick={() => void loadMore()}
                disabled={loadingMore}
                className="dx-btn dx-btn-secondary min-h-11 px-5"
              >
                {loadingMore ? "Loading…" : "Load more"}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
