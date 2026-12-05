"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Composer } from "./Composer";
import { PostCard } from "./PostCard";
import {
  api,
  ApiError,
  groupMembersCount,
  type GroupView,
  type PostView,
  type ProfileView,
} from "../lib/api";
import { useAuth } from "../lib/auth";
import { IS_DEMO } from "../lib/demo";
import { DEMO_BADGES, DEMO_QUESTS } from "../lib/demo-data";
import { badgeArt, questArt } from "../lib/demo-art";
import { levelForPoints } from "../lib/rank";
import { Avatar } from "./Avatar";
import { IconGlobe, IconLock } from "./icons";
import { PageBanner } from "./PageBanner";
import { StoriesRow } from "./Stories";

// Feed, copied from the 1.3.0 theme's newsfeed
// (buddypress/activity/index.php): banner → composer → filter tabs
// (only "All Updates" + a "Show: Everything" dropdown) → posts, in a
// 3-column grid (280px / 1fr / 280px, 24px gaps at >=1366px; 2 columns
// 32.43% / 66.22% at 1024-1365px with the right column under the left;
// 1 column below that, content first). Sidebars are NOT sticky.
// Left widgets: Newest Members + Quests. Right widgets: Popular Groups
// + Badges. (The previous Profile Completion / Stats Box / Reactions
// Received widgets were inventions with no template counterpart.)

export interface FeedClientProps {
  /** First page of posts, fetched on the server and rendered into the HTML. */
  initialPosts: PostView[];
  initialCursor: { before: string; before_id: string } | null;
  /** Non-empty when the server fetch failed; the client retries on mount. */
  initialError: string;
  /** Search query, read on the server and passed down (no useSearchParams,
      so nothing in the feed tree suspends during SSR). */
  q: string;
}

type ShowFilter =
  | "everything"
  | "status"
  | "shares"
  | "media"
  | "photos"
  | "videos"
  | "friendships"
  | "new_groups"
  | "forum_topics"
  | "forum_replies";

const SHOW_OPTIONS: { key: ShowFilter; label: string }[] = [
  { key: "everything", label: "Everything" },
  { key: "status", label: "Status" },
  { key: "shares", label: "Shares" },
  { key: "media", label: "Media" },
  { key: "photos", label: "Photos" },
  { key: "videos", label: "Videos" },
  { key: "friendships", label: "Friendships" },
  { key: "new_groups", label: "New Groups" },
  { key: "forum_topics", label: "Forum Topics" },
  { key: "forum_replies", label: "Forum Replies" },
];

function matchesShow(post: PostView, show: ShowFilter): boolean {
  switch (show) {
    case "everything":
      return true;
    case "status":
      return (
        !post.activity_kind &&
        !post.media &&
        !post.poll &&
        !post.image_url
      );
    case "shares":
      return post.activity_kind === "share";
    case "media":
      return Boolean(post.media || post.image_url);
    case "photos":
      return Boolean(post.image_url || post.media?.kind === "photo" || post.media?.kind === "gif");
    case "videos":
      return post.media?.kind === "video";
    case "friendships":
      return post.activity_kind === "friendship";
    case "new_groups":
      return post.activity_kind === "new_group";
    case "forum_topics":
      return post.activity_kind === "forum_topic";
    case "forum_replies":
      return post.activity_kind === "forum_reply";
  }
}

function Widget({
  title,
  href,
  children,
}: {
  title: string;
  href?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl bg-white px-7 py-8 shadow-vk-card dark:bg-vk-dark-card">
      <div className="flex items-baseline justify-between">
        <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
          {title}
        </h2>
        {href && (
          <Link
            href={href}
            className="text-xs font-bold text-vk-cyan-dark hover:underline"
          >
            See all
          </Link>
        )}
      </div>
      <div className="mt-9">{children}</div>
    </section>
  );
}

export function FeedClient({
  initialPosts,
  initialCursor,
  initialError,
  q,
}: FeedClientProps) {
  const { user, token, loading, refreshMe } = useAuth();
  const router = useRouter();
  const [posts, setPosts] = useState<PostView[]>(initialPosts);
  const [cursor, setCursor] = useState<{ before: string; before_id: string } | null>(
    initialCursor,
  );
  const [hasMore, setHasMore] = useState(initialCursor !== null);
  const [feedLoading, setFeedLoading] = useState(initialError !== "");
  const [feedError, setFeedError] = useState(initialError);
  const [loadingMore, setLoadingMore] = useState(false);
  // The theme's feed has one tab ("All Updates") + a "Show" dropdown.
  const [show, setShow] = useState<ShowFilter>("everything");
  const [showOpen, setShowOpen] = useState(false);
  const [newestMembers, setNewestMembers] = useState<ProfileView[]>([]);
  const [popularGroups, setPopularGroups] = useState<GroupView[]>([]);
  // The silent signed-in refresh below runs once per mount.
  const refreshedRef = useRef(false);

  const loadFeed = useCallback(
    async (next?: { before: string; before_id: string }) => {
      try {
        const res = await api.feed(token, next);
        setFeedError("");
        setPosts((prev) => (next ? [...prev, ...res.posts] : res.posts));
        if (res.next_before && res.next_before_id) {
          setCursor({ before: res.next_before, before_id: res.next_before_id });
          setHasMore(true);
        } else {
          setCursor(null);
          setHasMore(false);
        }
      } catch (err) {
        setFeedError(
          err instanceof ApiError ? err.message : "Could not load the feed.",
        );
      }
    },
    [token],
  );

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    api
      .members(token, 6, 0)
      .then((res) => {
        if (!cancelled)
          setNewestMembers(
            res.members
              .filter((m) => m.username !== user?.username)
              .slice(0, 5),
          );
      })
      .catch(() => {
        /* widget stays hidden */
      });
    api
      .groups(token, { limit: 5 })
      .then((res) => {
        if (!cancelled) setPopularGroups(res.groups.slice(0, 5));
      })
      .catch(() => {
        /* widget stays hidden */
      });
    return () => {
      cancelled = true;
    };
  }, [token, user?.username]);

  useEffect(() => {
    if (loading) return;
    // The server fetch failed — retry from the client with the loading state.
    if (initialError) {
      setFeedLoading(true);
      void loadFeed().finally(() => setFeedLoading(false));
      return;
    }
    // Posts are already on the page from the server. For signed-in users,
    // silently refresh once with the token so per-user reaction states
    // (my_reaction) show — the server has no token, so it renders them
    // generic. The posts stay visible the whole time; only the reaction
    // highlights/counts are merged in.
    if (token && !refreshedRef.current) {
      refreshedRef.current = true;
      void (async () => {
        try {
          const res = await api.feed(token);
          setPosts((prev) => {
            const byId = new Map(prev.map((p) => [p.id, p]));
            const freshIds = new Set(res.posts.map((p) => p.id));
            // Posts created locally after the server render (e.g. just
            // posted) are newer than everything the refresh returns.
            const localOnly = prev.filter((p) => !freshIds.has(p.id));
            const merged = res.posts.map((fp) => {
              const existing = byId.get(fp.id);
              return existing
                ? {
                    ...existing,
                    my_reaction: fp.my_reaction,
                    reaction_counts: fp.reaction_counts,
                    comments_count: fp.comments_count,
                  }
                : fp;
            });
            return [...localOnly, ...merged];
          });
          if (res.next_before && res.next_before_id) {
            setCursor({
              before: res.next_before,
              before_id: res.next_before_id,
            });
            setHasMore(true);
          } else {
            setCursor(null);
            setHasMore(false);
          }
        } catch {
          // Keep the server-rendered posts; reaction states stay generic.
        }
      })();
    }
  }, [loading, token, initialError, loadFeed]);

  const onPosted = (post: PostView) => {
    setPosts((prev) => [post, ...prev]);
    void refreshMe();
  };

  const loadMore = async () => {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    await loadFeed(cursor);
    setLoadingMore(false);
  };

  const visiblePosts = posts.filter((p) => {
    if (
      q &&
      !(
        p.body.toLowerCase().includes(q.toLowerCase()) ||
        (p.author.display_name ?? p.author.username)
          .toLowerCase()
          .includes(q.toLowerCase())
      )
    )
      return false;
    return matchesShow(p, show);
  });

  const showLabel =
    SHOW_OPTIONS.find((o) => o.key === show)?.label ?? "Everything";
  const quests = IS_DEMO ? DEMO_QUESTS.slice(0, 5) : [];
  const badges = IS_DEMO ? DEMO_BADGES.slice(0, 5) : [];

  return (
    <div>
      <PageBanner
        title="Newsfeed"
        subtitle="Check what your friends have been up to!"
        art="feed"
      />

      <div className="mt-8 grid gap-6 lg:grid-cols-[32.43%_minmax(0,1fr)] min-[1366px]:grid-cols-[280px_minmax(0,1fr)_280px]">
        {/* Left column */}
        <aside className="order-2 space-y-6 lg:order-none lg:col-start-1 lg:row-start-1 min-[1366px]:col-start-1 min-[1366px]:row-start-1">
          {newestMembers.length > 0 && (
            <Widget title="Newest Members" href="/members">
              <ul className="space-y-5">
                {newestMembers.map((m) => (
                  <li key={m.id}>
                    <Link href={`/u/${m.username}`} className="flex items-center gap-3">
                      <Avatar
                        username={m.username}
                        displayName={m.display_name}
                        avatarUrl={m.avatar_url}
                        size="md"
                        level={levelForPoints(m.points)}
                      />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-bold text-vk-text dark:text-vk-dark-text">
                          {m.display_name ?? m.username}
                        </span>
                        <span className="block truncate text-xs font-medium text-vk-text-alt">
                          @{m.username}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Widget>
          )}

          {quests.length > 0 && (
            <Widget title="Quests" href="/quests">
              <ul className="space-y-5">
                {quests.map((quest) => {
                  const pct =
                    quest.total > 0
                      ? Math.min(100, Math.round((quest.done / quest.total) * 100))
                      : 0;
                  return (
                    <li key={quest.id}>
                      <Link href="/quests" className="flex items-start gap-3">
                        <img
                          src={questArt(quest.id, quest.done)}
                          alt=""
                          aria-hidden="true"
                          className="h-11 w-11 shrink-0 object-contain"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-bold text-vk-text dark:text-vk-dark-text">
                            {quest.name}
                          </span>
                          <span className="block truncate text-xs font-medium text-vk-text-alt">
                            {quest.desc}
                          </span>
                          <span className="mt-2 block h-1 overflow-hidden rounded-full bg-vk-progress-track">
                            <span
                              className="block h-full rounded-full bg-gradient-to-r from-vk-violet to-vk-cyan-light"
                              style={{ width: `${pct}%` }}
                            />
                          </span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </Widget>
          )}
        </aside>

        {/* Center — feed */}
        <main className="order-1 min-w-0 space-y-6 lg:order-none lg:col-start-2 lg:row-start-1 lg:row-span-2 min-[1366px]:col-start-2 min-[1366px]:row-start-1 min-[1366px]:row-span-1">
          {/* Stories row (demo only) — Instagram-style, above the composer. */}
          {IS_DEMO && <StoriesRow />}

          <Composer onPosted={onPosted} />

          <div className="flex h-14 items-center justify-between rounded-xl bg-white px-7 shadow-vk-card dark:bg-vk-dark-card">
            <button
              type="button"
              aria-current="page"
              className="flex h-9 items-center border-b-4 border-vk-cyan text-sm font-bold text-vk-text dark:text-vk-dark-text"
            >
              All Updates
            </button>
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowOpen((v) => !v)}
                aria-expanded={showOpen}
                aria-haspopup="true"
                className="flex items-center gap-1.5 text-sm font-bold text-vk-text-alt transition-colors hover:text-vk-text dark:text-vk-dark-muted dark:hover:text-vk-dark-text"
              >
                Show: {showLabel}
                <span
                  aria-hidden="true"
                  className={`inline-block h-0 w-0 border-x-4 border-t-[5px] border-x-transparent border-t-current transition-transform ${
                    showOpen ? "rotate-180" : ""
                  }`}
                />
              </button>
              {showOpen && (
                <>
                  <button
                    type="button"
                    aria-label="Close menu"
                    tabIndex={-1}
                    onClick={() => setShowOpen(false)}
                    className="fixed inset-0 z-40 cursor-default bg-transparent"
                  />
                  <div className="absolute right-0 top-full z-50 mt-2 w-48 overflow-hidden rounded-xl border border-vk-divider bg-white py-1 shadow-vk-over-dark dark:border-vk-dark-border dark:bg-vk-dark-card">
                    {SHOW_OPTIONS.map((o) => (
                      <button
                        key={o.key}
                        type="button"
                        onClick={() => {
                          setShow(o.key);
                          setShowOpen(false);
                        }}
                        className={`block w-full px-4 py-2.5 text-left text-sm font-semibold transition-colors hover:bg-vk-highlight dark:hover:bg-vk-dark-alt ${
                          show === o.key
                            ? "text-vk-violet dark:text-vk-cyan-light"
                            : "text-vk-text dark:text-vk-dark-text"
                        }`}
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>

          {q && (
            <div className="flex items-center justify-between rounded-xl bg-white px-5 py-3 shadow-vk-card dark:bg-vk-dark-card">
              <p className="text-sm font-bold text-vk-text dark:text-vk-dark-text">
                Results for “{q}” — {visiblePosts.length} post
                {visiblePosts.length === 1 ? "" : "s"}
              </p>
              <button
                type="button"
                onClick={() => router.push("/")}
                className="text-sm font-bold text-vk-cyan-dark hover:underline"
              >
                Clear
              </button>
            </div>
          )}

          {feedLoading && (
            <p className="py-8 text-center text-sm font-medium text-vk-text-alt">
              Loading the feed…
            </p>
          )}
          {feedError && (
            <p
              role="alert"
              className="rounded-xl border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-bold text-vk-error"
            >
              {feedError}
            </p>
          )}
          {!feedLoading && !feedError && visiblePosts.length === 0 && (
            <div className="rounded-xl border border-dashed border-vk-border bg-white px-4 py-10 text-center shadow-vk-card dark:border-vk-dark-border dark:bg-vk-dark-card">
              <h2 className="mt-2 text-base font-bold text-vk-text dark:text-vk-dark-text">
                {q
                  ? "Nothing matches that search"
                  : show !== "everything"
                    ? "Nothing in this filter yet"
                    : "The feed is quiet… for now"}
              </h2>
              <p className="mx-auto mt-1 max-w-sm text-sm font-medium leading-6 text-vk-text-alt">
                {q
                  ? "Try a different word or clear the search to see everything."
                  : show !== "everything"
                    ? "Try Everything to see every post."
                    : "No posts yet. Be the first to share a thought, a photo, or something you made — the first post earns 10 points."}
              </p>
            </div>
          )}
          {visiblePosts.map((post) => (
            <PostCard key={post.id} post={post} />
          ))}

          {hasMore && !q && (
            <button
              type="button"
              onClick={() => void loadMore()}
              disabled={loadingMore}
              className="mx-auto block px-4 py-4 text-sm font-bold text-vk-text-alt2 transition-colors hover:text-vk-text disabled:opacity-50 dark:text-vk-dark-muted dark:hover:text-vk-dark-text"
            >
              {loadingMore ? "Loading…" : "Load More"}
            </button>
          )}
        </main>

        {/* Right column */}
        <aside className="order-3 space-y-6 lg:col-start-1 lg:row-start-2 min-[1366px]:col-start-3 min-[1366px]:row-start-1">
          {popularGroups.length > 0 && (
            <Widget title="Popular Groups" href="/messages">
              <ul className="space-y-5">
                {popularGroups.map((g) => (
                  <li key={g.id}>
                    <Link href={`/messages/group-${g.slug}`} className="flex items-center gap-3">
                      <span className="hex-clip flex h-14 w-[50px] shrink-0 items-center justify-center bg-vk-violet text-base font-bold text-white">
                        {g.name.charAt(0)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-bold text-vk-text dark:text-vk-dark-text">
                          {g.name}
                        </span>
                        <span className="block text-xs font-medium text-vk-text-alt">
                          {groupMembersCount(g)} member
                          {groupMembersCount(g) === 1 ? "" : "s"}
                        </span>
                      </span>
                      <span className="shrink-0 text-vk-text-alt2">
                        {g.visibility === "private" ? (
                          <IconLock className="h-5 w-5" />
                        ) : (
                          <IconGlobe className="h-5 w-5" />
                        )}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Widget>
          )}

          {badges.length > 0 && (
            <Widget title="Badges" href="/badges">
              <ul className="space-y-5">
                {badges.map((b) => (
                  <li key={b.id}>
                    <Link href="/badges" className="flex items-start gap-3">
                      <img
                        src={badgeArt(b.id)}
                        alt=""
                        aria-hidden="true"
                        className="h-12 w-11 shrink-0 object-contain"
                      />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-bold text-vk-text dark:text-vk-dark-text">
                          {b.name}
                        </span>
                        <span className="block text-xs font-medium leading-5 text-vk-text-alt">
                          {b.desc}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Widget>
          )}
        </aside>
      </div>
    </div>
  );
}
