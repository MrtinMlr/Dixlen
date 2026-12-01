"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Composer } from "./Composer";
import { PostCard } from "./PostCard";
import { api, ApiError, groupMembersCount, type GroupView, type PostView } from "../lib/api";
import { useAuth } from "../lib/auth";
import { levelForPoints, nextRank, rankForPoints } from "../lib/rank";
import { IconComment, IconPen } from "./icons";

const BADGE_GOALS = [
  { name: "First Post", desc: "Publish your first post", icon: <IconPen className="h-5 w-5" />, done: (p: { posts_count: number; points: number }) => p.posts_count >= 1 },
  { name: "Century Club", desc: "Reach 100 points", icon: <span className="text-sm font-bold">100</span>, done: (p: { posts_count: number; points: number }) => p.points >= 100 },
  { name: "Conversation Starter", desc: "Write 10 comments", icon: <IconComment className="h-5 w-5" />, done: () => false },
];

function ProfileRing({ percent }: { percent: number }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative mx-auto h-[120px] w-[120px]">
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
        <circle cx="60" cy="60" r={r} fill="none" stroke="#E7E8EE" strokeWidth="8" />
        <circle
          cx="60"
          cy="60"
          r={r}
          fill="none"
          stroke="#615DFA"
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

  const visiblePosts = q
    ? posts.filter(
        (p) =>
          p.body.toLowerCase().includes(q.toLowerCase()) ||
          (p.author.display_name ?? p.author.username)
            .toLowerCase()
            .includes(q.toLowerCase()),
      )
    : posts;

  return (
    <div>
      {/* Banner — solid violet, no gradient */}
      <section className="relative min-h-[160px] overflow-hidden rounded-xl bg-vk-violet px-8 py-8">
        <div className="relative">
          <h1 className="text-2xl font-semibold text-white sm:text-4xl">
            Newsfeed
          </h1>
          <p className="mt-2 hidden text-base font-medium text-white/90 sm:block">
            Check what your friends have been up to!
          </p>
        </div>
      </section>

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
                    <span className="block text-xl font-bold text-vk-text dark:text-vk-dark-text">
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
                    <span className="block text-xl font-bold text-vk-text dark:text-vk-dark-text">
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

              <section className="rounded-xl bg-white p-7 shadow-vk-card dark:bg-vk-dark-card">
                <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
                  Your rank
                </h2>
                {rank && (
                  <>
                    <p className="mt-3">
                      <span className="rounded-full bg-vk-violet/10 px-2.5 py-1 text-xs font-bold text-vk-violet dark:bg-vk-violet/20 dark:text-vk-cyan-light">
                        {rank.name}
                      </span>
                      <span className="ml-2 text-sm font-bold text-vk-text dark:text-vk-dark-text">
                        {user.points} points
                      </span>
                    </p>
                    <p className="mt-2 text-sm font-medium leading-6 text-vk-text-alt">
                      {rank.blurb}
                    </p>
                    {upcoming && (
                      <p className="mt-2 text-xs font-bold text-vk-violet dark:text-vk-cyan-light">
                        {upcoming.minPoints - user.points} points to{" "}
                        {upcoming.name}
                      </p>
                    )}
                  </>
                )}
              </section>
            </>
          )}
        </aside>

        {/* Center — feed */}
        <main className="order-1 min-w-0 space-y-4 lg:order-2">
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
                {q ? "Nothing matches that search" : "The feed is quiet… for now"}
              </h2>
              <p className="mx-auto mt-1 max-w-sm text-sm font-medium leading-6 text-vk-text-alt">
                {q
                  ? "Try a different word or clear the search to see everything."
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
                <p className="mt-6 text-4xl font-bold">{user.points}</p>
                <p className="mt-1 text-sm font-bold text-white/85">
                  Points
                  <span className="ml-2 text-xs font-medium text-white/70">
                    Level {levelForPoints(user.points)} · {rank.name}
                  </span>
                </p>
                <div className="mt-4 flex gap-5 text-sm">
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
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-vk-violet/10 text-sm font-bold text-vk-violet dark:bg-vk-violet/20 dark:text-vk-cyan-light">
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

          <section className="rounded-xl border border-vk-border bg-vk-card-alt p-7 dark:border-vk-dark-border dark:bg-vk-dark-alt">
            <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
              Forums
            </h2>
            <p className="mt-2 text-sm font-medium leading-6 text-vk-text-alt">
              Every group is a forum board. Browse the boards and join the
              conversation.
            </p>
            <Link
              href="/forums"
              className="mt-4 block h-12 rounded-[10px] bg-vk-violet py-3 text-center text-sm font-bold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
            >
              Browse forums
            </Link>
          </section>
        </aside>
      </div>
    </div>
  );
}
