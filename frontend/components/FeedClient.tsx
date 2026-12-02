"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Composer } from "./Composer";
import { PostCard, REACTIONS } from "./PostCard";
import { api, ApiError, groupMembersCount, type GroupView, type PostView } from "../lib/api";
import { useAuth } from "../lib/auth";
import { levelForPoints, nextRank, rankForPoints } from "../lib/rank";
import { BADGE_GOALS, FeaturedBadges } from "./badges";
import { PageBanner } from "./PageBanner";

function ProfileRing({ percent }: { percent: number }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative mx-auto h-[120px] w-[120px]">
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
        <defs>
          <linearGradient id="profile-ring-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#615DFA" />
            <stop offset="100%" stopColor="#23D2E2" />
          </linearGradient>
        </defs>
        <circle cx="60" cy="60" r={r} fill="none" stroke="#E7E8EE" strokeWidth="8" />
        <circle
          cx="60"
          cy="60"
          r={r}
          fill="none"
          stroke="url(#profile-ring-grad)"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - percent / 100)}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[26px] font-bold text-vk-text dark:text-vk-dark-text">
        {percent}%
      </span>
    </div>
  );
}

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
  // Feed filter tabs (All Updates / Mentions / Friends / Groups).
  // All four are real client-side filters; there is no Blog Posts tab
  // because Dixlen has no blog-post type.
  const [filter, setFilter] = useState<"all" | "mentions" | "friends" | "groups">("all");
  const [followingNames, setFollowingNames] = useState<Set<string> | null>(null);
  // Real groups for the right rail (fetched from the API; hidden until
  // the backend serves them).
  const [trendingGroups, setTrendingGroups] = useState<GroupView[]>([]);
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
      .followingList(token)
      .then((res) => {
        if (!cancelled)
          setFollowingNames(new Set(res.following.map((p) => p.username)));
      })
      .catch(() => {
        /* Friends filter falls back to showing everything */
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    let cancelled = false;
    api
      .groups(token, { limit: 4 })
      .then((res) => {
        if (!cancelled) setTrendingGroups(res.groups);
      })
      .catch(() => {
        /* rail section stays hidden */
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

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

  const rank = user ? rankForPoints(user.points) : null;
  const upcoming = user ? nextRank(user.points) : null;
  const fields = user
    ? [
        user.display_name,
        user.bio,
        user.avatar_url,
        user.cover_url,
        user.location,
        user.website,
      ]
    : [];
  const fieldsFilled = fields.filter((f) => f && f.trim() !== "").length;
  const completion = user ? Math.round((fieldsFilled / fields.length) * 100) : 0;
  const badgesUnlocked = user
    ? BADGE_GOALS.filter((b) =>
        b.done({ posts_count: user.posts_count, points: user.points }),
      ).length
    : 0;

  // Reactions received across the loaded posts, for the right-rail
  // widget. The four most-used reactions are shown, template-style.
  const receivedCounts = REACTIONS.map((r) => ({
    ...r,
    count: posts.reduce((s, p) => s + (p.reaction_counts[r.key] ?? 0), 0),
  }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 4);
  const totalReceived = receivedCounts.reduce((s, r) => s + r.count, 0);
  const RECEIVED_COLORS: Record<string, string> = {
    like: "bg-vk-cyan",
    love: "bg-[#FD4350]",
    haha: "bg-amber-400",
    wow: "bg-vk-violet",
    sad: "bg-sky-400",
    angry: "bg-rose-500",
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
    if (filter === "friends")
      return followingNames ? followingNames.has(p.author.username) : true;
    if (filter === "groups") return p.group_id !== null;
    if (filter === "mentions")
      return user ? p.body.includes(`@${user.username}`) : false;
    return true;
  });

  return (
    <div>
      <PageBanner
        title="Newsfeed"
        subtitle="Check what your friends have been up to!"
        art="feed"
      />

      <div className="mt-4 grid gap-4 lg:grid-cols-[24%_minmax(0,1fr)_24%]">
        {/* Left column — signed in only; guests never reach the feed. */}
        <aside className="order-2 space-y-4 lg:order-1">
          {user && (
            <>
              <section className="rounded-xl bg-white p-7 text-center shadow-vk-card dark:bg-vk-dark-card">
                <ProfileRing percent={completion} />
                <h2 className="mt-4 text-base font-bold text-vk-text dark:text-vk-dark-text">
                  Profile Completion
                </h2>
                <p className="mt-0.5 text-sm font-medium text-vk-text-alt">
                  {user.display_name ?? user.username}
                </p>
                <p className="mt-3 text-sm font-medium leading-6 text-vk-text-alt">
                  Complete your profile by filling profile info fields and
                  unlocking badges.
                </p>
                <div className="mt-5 flex justify-center gap-8 border-t border-vk-divider pt-4 dark:border-vk-dark-border">
                  <span>
                    <span className="block text-xl font-bold tabular-nums text-vk-text dark:text-vk-dark-text">
                      {badgesUnlocked}/3
                    </span>
                    <span className="block text-xs font-bold uppercase tracking-wide text-vk-text-alt2">
                      Badges
                    </span>
                    <span className="block text-[11px] font-bold uppercase text-vk-text-alt2">
                      Unlocked
                    </span>
                  </span>
                  <span>
                    <span className="block text-xl font-bold tabular-nums text-vk-text dark:text-vk-dark-text">
                      {fieldsFilled}/6
                    </span>
                    <span className="block text-xs font-bold uppercase tracking-wide text-vk-text-alt2">
                      Fields
                    </span>
                    <span className="block text-[11px] font-bold uppercase text-vk-text-alt2">
                      Complete
                    </span>
                  </span>
                </div>
                <div className="mt-4 flex justify-center gap-3">
                  {BADGE_GOALS.map((b) => {
                    const done = b.done({
                      posts_count: user.posts_count,
                      points: user.points,
                    });
                    return (
                      <span
                        key={b.name}
                        title={`${b.name} — ${b.desc}`}
                        className={`hex-clip flex h-11 w-10 items-center justify-center ${
                          done
                            ? "bg-amber-400 text-white"
                            : "bg-vk-hover text-vk-text-alt2 opacity-60 grayscale dark:bg-vk-dark-alt"
                        }`}
                      >
                        {b.icon}
                      </span>
                    );
                  })}
                </div>
                <Link
                  href={`/u/${user.username}`}
                  className="mt-5 block text-sm font-bold text-vk-cyan-dark hover:underline"
                >
                  Complete your profile →
                </Link>
              </section>

              <FeaturedBadges postsCount={user.posts_count} points={user.points} />
            </>
          )}
        </aside>

        {/* Center — feed */}
        <main className="order-1 min-w-0 space-y-4 lg:order-2">
          <div
            role="tablist"
            aria-label="Feed filter"
            className="flex gap-1 overflow-x-auto rounded-xl bg-white px-2 shadow-vk-card dark:bg-vk-dark-card"
          >
            {(
              [
                { key: "all", label: "All Updates" },
                { key: "mentions", label: "Mentions" },
                { key: "friends", label: "Friends" },
                { key: "groups", label: "Groups" },
              ] as const
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={filter === t.key}
                onClick={() => setFilter(t.key)}
                className={`whitespace-nowrap border-b-2 px-3 py-3 text-sm font-bold transition-colors ${
                  filter === t.key
                    ? "border-vk-cyan text-vk-cyan-dark"
                    : "border-transparent text-vk-text-alt hover:text-vk-text dark:text-vk-dark-muted dark:hover:text-vk-dark-text"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <Composer onPosted={onPosted} />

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
                  : filter !== "all"
                    ? "Nothing in this filter yet"
                    : "The feed is quiet… for now"}
              </h2>
              <p className="mx-auto mt-1 max-w-sm text-sm font-medium leading-6 text-vk-text-alt">
                {q
                  ? "Try a different word or clear the search to see everything."
                  : filter !== "all"
                    ? "Try All Updates to see every post."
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
              className="h-12 w-full rounded-[10px] border border-vk-border bg-white text-sm font-bold text-vk-text shadow-vk-card hover:bg-vk-highlight disabled:opacity-50 dark:border-vk-dark-border dark:bg-vk-dark-card dark:text-vk-dark-text dark:hover:bg-vk-dark-alt"
            >
              {loadingMore ? "Loading…" : "Load more"}
            </button>
          )}
        </main>

        {/* Right column */}
        <aside className="order-3 space-y-4">
          {user && rank && (
            <section className="relative min-h-[220px] overflow-hidden rounded-xl bg-vk-violet p-7 text-white shadow-vk-card">
              <div className="relative">
                <h2 className="text-base font-bold">Stats Box</h2>
                <p className="mt-6 text-4xl font-bold tabular-nums">{user.points}</p>
                <p className="mt-1 text-sm font-bold text-white/85">
                  Points
                  <span className="ml-2 text-xs font-medium text-white/70">
                    Level {levelForPoints(user.points)} · {rank.name}
                  </span>
                </p>
                <div className="mt-4 flex gap-5 text-sm tabular-nums">
                  <span>
                    <strong className="text-white">{user.posts_count}</strong>{" "}
                    <span className="font-medium text-white/75">Posts</span>
                  </span>
                  <span>
                    <strong className="text-white">{user.followers_count}</strong>{" "}
                    <span className="font-medium text-white/75">Followers</span>
                  </span>
                  <span>
                    <strong className="text-white">{user.following_count}</strong>{" "}
                    <span className="font-medium text-white/75">Following</span>
                  </span>
                </div>
                {upcoming && (
                  <div className="mt-4">
                    <div className="h-1.5 overflow-hidden rounded-full bg-white/25">
                      <div
                        className="h-full rounded-full bg-vk-cyan-light"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.round(
                              ((user.points - rank.minPoints) /
                                (upcoming.minPoints - rank.minPoints)) *
                                100,
                            ),
                          )}%`,
                        }}
                      />
                    </div>
                    <p className="mt-1.5 text-xs font-bold text-white/85">
                      {upcoming.minPoints - user.points} points to{" "}
                      {upcoming.name}
                    </p>
                  </div>
                )}
              </div>
            </section>
          )}

          {trendingGroups.length > 0 && (
            <section className="rounded-xl bg-white p-7 shadow-vk-card dark:bg-vk-dark-card">
              <div className="flex items-baseline justify-between">
                <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
                  Groups
                </h2>
                <Link
                  href="/groups"
                  className="text-xs font-bold text-vk-cyan-dark hover:underline"
                >
                  See all
                </Link>
              </div>
              <ul className="mt-4 space-y-3">
                {trendingGroups.map((g) => (
                  <li key={g.id}>
                    <Link
                      href={`/groups/${g.slug}`}
                      className="flex items-center gap-3"
                    >
                      <span className="hex-clip flex h-10 w-9 shrink-0 items-center justify-center bg-gradient-to-br from-vk-violet to-vk-cyan text-sm font-bold text-white">
                        {g.name.charAt(0)}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-bold text-vk-text dark:text-vk-dark-text">
                          {g.name}
                        </span>
                        <span className="block text-xs font-medium text-vk-text-alt">
                          {groupMembersCount(g)} member{groupMembersCount(g) === 1 ? "" : "s"}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {totalReceived > 0 && (
            <section className="rounded-xl bg-white p-7 shadow-vk-card dark:bg-vk-dark-card">
              <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
                Reactions Received
              </h2>
              <div className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-vk-divider dark:bg-vk-dark-border">
                {receivedCounts.map((r) => (
                  <div
                    key={r.key}
                    className="flex items-center gap-3 bg-white px-4 py-3.5 dark:bg-vk-dark-card"
                  >
                    <span
                      aria-hidden="true"
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-base ${RECEIVED_COLORS[r.key] ?? "bg-vk-violet"}`}
                    >
                      {r.emoji}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-base font-bold tabular-nums text-vk-text dark:text-vk-dark-text">
                        {r.count}
                      </span>
                      <span className="block text-xs font-bold uppercase tracking-wide text-vk-text-alt2">
                        {r.label}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
