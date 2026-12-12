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
import { DEMO_FOLLOWING, DEMO_GROUPS } from "../lib/demo-data";
import {
  FAVORITES_MAX,
  favoriteCount,
  filterFavorites,
  filterFollowing,
  isFavoriteAuthor,
  isFavoriteGroup,
  rankHomePosts,
  toggleFavoriteAuthor,
  toggleFavoriteGroup,
  useFavorites,
} from "../lib/demo-feed";
import {
  listRealPosts,
  type RealPost,
} from "../lib/posts-api";
import { profileHref } from "../lib/profile-link";
import { Avatar } from "./Avatar";
import { IconCheck, IconChevronDown, IconGlobe, IconInfo, IconLock } from "./icons";
import { StoriesRow } from "./Stories";

// Home feed, rebuilt on familiar social patterns (Jakob) with as few
// simultaneous choices as possible (Hick):
//   stories row -> composer -> three feed tabs -> posts.
// One 640px reading column. The right rail (wide screens only) holds
// two quiet modules, Suggested people and Popular groups, separated
// by hairlines instead of cards. Quests and badges no longer compete
// with posts here; they live on their own pages.
// The old ten-option "Show" dropdown and the "How your feed works"
// panel are folded into small secondary disclosures next to the tabs,
// so the reading path stays: read, react, comment.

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
  { key: "status", label: "Text posts" },
  { key: "photos", label: "Photos" },
  { key: "videos", label: "Videos" },
  { key: "media", label: "All media" },
  { key: "shares", label: "Shares" },
  { key: "friendships", label: "New friendships" },
  { key: "new_groups", label: "New groups" },
  { key: "forum_topics", label: "Forum topics" },
  { key: "forum_replies", label: "Forum replies" },
];

function matchesShow(post: PostView, show: ShowFilter): boolean {
  switch (show) {
    case "everything":
      return true;
    case "status":
      return !post.activity_kind && !post.media && !post.poll && !post.image_url;
    case "shares":
      return post.activity_kind === "share";
    case "media":
      return Boolean(post.media || post.image_url);
    case "photos":
      return Boolean(
        post.image_url || post.media?.kind === "photo" || post.media?.kind === "gif",
      );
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

/** Quiet right-rail module: a heading, hairline, rows. No card. */
function RailModule({
  title,
  href,
  children,
}: {
  title: string;
  href: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={title}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
          {title}
        </h2>
        <Link
          href={href}
          className="flex min-h-11 items-center text-sm font-semibold text-vk-violet hover:underline"
        >
          See all
        </Link>
      </div>
      <div className="border-t border-vk-divider pt-2 dark:border-vk-dark-border">
        {children}
      </div>
    </section>
  );
}

function PostSkeleton() {
  return (
    <div className="dx-card animate-pulse px-4 py-4 sm:px-5" aria-hidden="true">
      <div className="flex items-center gap-3">
        <span className="h-11 w-11 shrink-0 rounded-full bg-vk-highlight dark:bg-vk-dark-alt" />
        <span className="min-w-0 flex-1 space-y-2">
          <span className="block h-3.5 w-36 max-w-full rounded bg-vk-highlight dark:bg-vk-dark-alt" />
          <span className="block h-3 w-24 max-w-full rounded bg-vk-highlight dark:bg-vk-dark-alt" />
        </span>
      </div>
      <div className="mt-4 space-y-2">
        <span className="block h-3.5 w-full rounded bg-vk-highlight dark:bg-vk-dark-alt" />
        <span className="block h-3.5 w-4/5 rounded bg-vk-highlight dark:bg-vk-dark-alt" />
      </div>
      <div className="mt-4 flex gap-6 border-t border-vk-divider pt-3 dark:border-vk-dark-border">
        <span className="h-3.5 w-14 rounded bg-vk-highlight dark:bg-vk-dark-alt" />
        <span className="h-3.5 w-20 rounded bg-vk-highlight dark:bg-vk-dark-alt" />
        <span className="h-3.5 w-14 rounded bg-vk-highlight dark:bg-vk-dark-alt" />
      </div>
    </div>
  );
}

/** Adapt a real backend post to the PostCard view shape. */
function realToPostView(post: RealPost): PostView {
  return {
    id: post.id,
    author: {
      id: post.author.id,
      username: post.author.username,
      display_name: post.author.display_name,
      avatar_url: post.author.avatar_url,
    },
    group_id: null,
    body: post.caption,
    image_url: post.media_type?.startsWith("video/") ? null : post.media_url,
    visibility: "public",
    reaction_counts: post.like_count ? { like: post.like_count } : {},
    my_reaction: post.liked_by_me ? "like" : null,
    comments_count: 0,
    created_at: new Date(post.created_at).toISOString(),
  };
}

export function FeedClient({
  initialPosts,
  initialCursor,
  initialError,
  q,
}: FeedClientProps) {
  const { user, token, loading } = useAuth();
  const router = useRouter();
  const [posts, setPosts] = useState<PostView[]>(initialPosts);
  const [cursor, setCursor] = useState<{ before: string; before_id: string } | null>(
    initialCursor,
  );
  const [hasMore, setHasMore] = useState(initialCursor !== null);
  const [feedLoading, setFeedLoading] = useState(initialError !== "");
  const [feedError, setFeedError] = useState(initialError);
  const [loadingMore, setLoadingMore] = useState(false);
  const [show, setShow] = useState<ShowFilter>("everything");
  const [filterOpen, setFilterOpen] = useState(false);
  // Feed switcher: Home (ranked) | Following (strictly chronological,
  // no suggestions) | Favorites (up to 50 people/groups).
  const [feedTab, setFeedTab] = useState<"home" | "following" | "favorites">("home");
  const [howOpen, setHowOpen] = useState(false);
  const favorites = useFavorites();
  const [favoriteCapNote, setFavoriteCapNote] = useState("");
  const [followingUsernames, setFollowingUsernames] = useState<string[]>(
    IS_DEMO ? DEMO_FOLLOWING : [],
  );
  const [suggestedPeople, setSuggestedPeople] = useState<ProfileView[]>([]);
  const [realPosts, setRealPosts] = useState<RealPost[]>([]);
  const [popularGroups, setPopularGroups] = useState<GroupView[]>([]);
  const refreshedRef = useRef(false);
  const filterRef = useRef<HTMLDivElement>(null);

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

  // Real posts lead the Home feed; demo-labelled content follows.
  // Anonymous fetch is attempted too — the endpoint may allow it —
  // and any failure simply leaves the demo feed as it was.
  useEffect(() => {
    let cancelled = false;
    const load = () => {
      listRealPosts({ kind: "post", limit: 30 })
        .then((posts) => {
          if (!cancelled) setRealPosts(posts);
        })
        .catch(() => {
          /* demo feed only */
        });
    };
    load();
    const onPublished = () => load();
    window.addEventListener("dixlen:post-published", onPublished);
    return () => {
      cancelled = true;
      window.removeEventListener("dixlen:post-published", onPublished);
    };
  }, []);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    api
      .members(token, 6, 0)
      .then((res) => {
        if (!cancelled)
          setSuggestedPeople(
            res.members.filter((m) => m.username !== user?.username).slice(0, 5),
          );
      })
      .catch(() => {
        /* rail module stays hidden */
      });
    api
      .groups(token, { limit: 5 })
      .then((res) => {
        if (!cancelled) setPopularGroups(res.groups.slice(0, 5));
      })
      .catch(() => {
        /* rail module stays hidden */
      });
    if (!IS_DEMO) {
      api
        .followingList(token)
        .then((res) => {
          if (!cancelled)
            setFollowingUsernames(res.following.map((m) => m.username));
        })
        .catch(() => {
          /* Following falls back to an empty list */
        });
    }
    return () => {
      cancelled = true;
    };
  }, [token, user?.username]);

  useEffect(() => {
    if (loading) return;
    if (initialError) {
      setFeedLoading(true);
      void loadFeed().finally(() => setFeedLoading(false));
      return;
    }
    // Posts are already on the page from the server. For signed-in
    // users, silently refresh once with the token so per-user reaction
    // states (my_reaction) show. Posts stay visible throughout.
    if (token && !refreshedRef.current) {
      refreshedRef.current = true;
      void (async () => {
        try {
          const res = await api.feed(token);
          setPosts((prev) => {
            const byId = new Map(prev.map((p) => [p.id, p]));
            const freshIds = new Set(res.posts.map((p) => p.id));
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
            setCursor({ before: res.next_before, before_id: res.next_before_id });
            setHasMore(true);
          } else {
            setCursor(null);
            setHasMore(false);
          }
        } catch {
          // Keep the server-rendered posts.
        }
      })();
    }
  }, [loading, token, initialError, loadFeed]);

  // Escape closes the filter menu; a click outside does too.
  useEffect(() => {
    if (!filterOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFilterOpen(false);
    };
    const onClick = (e: MouseEvent) => {
      if (filterRef.current && !filterRef.current.contains(e.target as Node)) {
        setFilterOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, [filterOpen]);

  const loadMore = async () => {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    await loadFeed(cursor);
    setLoadingMore(false);
  };

  const retry = async () => {
    setFeedLoading(true);
    await loadFeed();
    setFeedLoading(false);
  };

  const tabPosts =
    feedTab === "home"
      ? rankHomePosts(posts)
      : feedTab === "following"
        ? filterFollowing(posts, user?.username, followingUsernames)
        : filterFavorites(posts);

  const visiblePosts = tabPosts.filter((p) => {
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

  const showLabel = SHOW_OPTIONS.find((o) => o.key === show)?.label ?? "Everything";
  const favoriteTotal = favorites.authors.length + favorites.groups.length;

  const emptyState = q
    ? {
        title: "Nothing matches that search",
        body: "Try a different word, or clear the search to see your whole feed.",
        action: (
          <button
            type="button"
            onClick={() => router.push("/")}
            className="dx-btn dx-btn-primary mt-4"
          >
            Clear search
          </button>
        ),
      }
    : show !== "everything"
      ? {
          title: `No ${showLabel.toLowerCase()} here yet`,
          body: "This filter is empty right now. Everything shows every post.",
          action: (
            <button
              type="button"
              onClick={() => setShow("everything")}
              className="dx-btn dx-btn-primary mt-4"
            >
              Show everything
            </button>
          ),
        }
      : feedTab === "following"
        ? {
            title: "Nothing from people you follow yet",
            body: "Follow people and their newest posts will show up here, in order, with no suggestions.",
            action: (
              <Link href="/members" className="dx-btn dx-btn-primary mt-4">
                Find people to follow
              </Link>
            ),
          }
        : feedTab === "favorites"
          ? {
              title: "No favorites yet",
              body: `Pick up to ${FAVORITES_MAX} people and groups. Their posts live here and come first in Home.`,
              action: (
                <button
                  type="button"
                  onClick={() => setHowOpen(true)}
                  className="dx-btn dx-btn-primary mt-4"
                >
                  Choose favorites
                </button>
              ),
            }
          : {
              title: "Your feed is quiet",
              body: "Follow people or join a group and their posts will show up here. Or share the first post yourself, above.",
              action: (
                <Link href="/members" className="dx-btn dx-btn-primary mt-4">
                  Find people to follow
                </Link>
              ),
            };

  return (
    <div className="mx-auto grid w-full max-w-[1000px] justify-center gap-10 xl:grid-cols-[minmax(0,640px)_300px]">
      {/* Reading column */}
      <main className="w-full min-w-0 max-w-[640px] space-y-4 justify-self-center xl:justify-self-stretch">
        <h1 className="sr-only">Home feed</h1>

        {IS_DEMO && feedTab === "home" && !q && <StoriesRow />}

        {!q && (
          <div id="create-post" className="scroll-mt-20">
            <Composer
              onPosted={(post) => {
                setPosts((prev) => [post, ...prev.filter((p) => p.id !== post.id)]);
                setFeedTab("home");
                setShow("everything");
              }}
            />
          </div>
        )}

        {/* Three quiet tabs, plus two small secondary controls:
            a filter menu and the feed explanation. */}
        <div>
        <div className="flex items-end justify-between gap-2">
          <div role="tablist" aria-label="Feed" className="dx-tabs min-w-0 flex-1 border-b-0">
            {(
              [
                { key: "home", label: "Home" },
                { key: "following", label: "Following" },
                { key: "favorites", label: "Favorites" },
              ] as const
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={feedTab === t.key}
                onClick={() => setFeedTab(t.key)}
                aria-label={
                  t.key === "favorites" && favoriteTotal > 0
                    ? `Favorites, ${favoriteTotal}`
                    : t.label
                }
                className="dx-tab"
              >
                {t.label}
                {t.key === "favorites" && favoriteTotal > 0 && (
                  <span className="ml-1 hidden text-xs font-semibold text-vk-text-alt2 dark:text-vk-dark-muted2 sm:inline">
                    {favoriteTotal}
                  </span>
                )}
              </button>
            ))}
          </div>
          <div className="flex shrink-0 items-center">
            <div className="relative" ref={filterRef}>
              <button
                type="button"
                onClick={() => setFilterOpen((v) => !v)}
                aria-expanded={filterOpen}
                aria-haspopup="menu"
                className={`flex min-h-11 items-center gap-1 rounded-full px-2 text-sm font-semibold sm:px-3 transition-colors hover:bg-vk-highlight dark:hover:bg-vk-dark-alt ${
                  show === "everything"
                    ? "text-vk-text-alt dark:text-vk-dark-muted"
                    : "text-vk-violet"
                }`}
              >
                {show === "everything" ? "Filter" : showLabel}
                <IconChevronDown
                  className={`h-4 w-4 transition-transform ${filterOpen ? "rotate-180" : ""}`}
                />
              </button>
              {filterOpen && (
                <div
                  role="menu"
                  aria-label="Filter posts"
                  className="dx-menu absolute right-0 top-full z-50 mt-1 max-h-[70vh] w-56 overflow-y-auto"
                >
                  {SHOW_OPTIONS.map((o) => (
                    <button
                      key={o.key}
                      type="button"
                      role="menuitemradio"
                      aria-checked={show === o.key}
                      onClick={() => {
                        setShow(o.key);
                        setFilterOpen(false);
                      }}
                      className="dx-menu-item justify-between"
                    >
                      {o.label}
                      {show === o.key && (
                        <IconCheck className="h-4 w-4 shrink-0 text-vk-violet" />
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setHowOpen((v) => !v)}
              aria-expanded={howOpen}
              aria-label="How your feed works"
              title="How your feed works"
              className="dx-icon-btn"
            >
              <IconInfo className="h-5 w-5" />
            </button>
          </div>
        </div>
        <div className="border-b border-vk-divider dark:border-vk-dark-border" />
        </div>

        {howOpen && (
          <section
            aria-label="How your feed works"
            className="dx-card px-4 py-4 sm:px-5"
          >
            <h2 className="text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
              How your feed works
            </h2>
            <ul className="mt-2 space-y-1.5 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
              <li>
                <strong className="font-semibold text-vk-text dark:text-vk-dark-text">
                  Home
                </strong>{" "}
                is ranked: your Favorites first, then people you follow, then
                your groups, then suggested posts. No one person fills more
                than 3 posts in a row.
              </li>
              <li>
                <strong className="font-semibold text-vk-text dark:text-vk-dark-text">
                  Following
                </strong>{" "}
                is strictly newest first, only people you follow, no
                suggestions.
              </li>
              <li>
                <strong className="font-semibold text-vk-text dark:text-vk-dark-text">
                  Favorites
                </strong>{" "}
                holds up to {FAVORITES_MAX} people and groups, boosted in Home.
                Every post can explain itself from its menu: Why am I seeing
                this?
              </li>
            </ul>

            <h3 className="mt-5 text-sm font-bold text-vk-text dark:text-vk-dark-text">
              Your favorites ({favoriteCount()} of {FAVORITES_MAX})
            </h3>
            {favoriteCapNote && (
              <p role="alert" className="mt-1 text-sm font-semibold text-vk-error">
                {favoriteCapNote}
              </p>
            )}
            <ul className="mt-1 divide-y divide-vk-divider dark:divide-vk-dark-border">
              {followingUsernames.map((username) => {
                const fav = isFavoriteAuthor(username);
                return (
                  <li
                    key={username}
                    className="flex min-h-11 items-center justify-between gap-3 py-1"
                  >
                    <span className="min-w-0 truncate text-sm font-medium text-vk-text dark:text-vk-dark-text">
                      @{username}
                    </span>
                    <button
                      type="button"
                      aria-pressed={fav}
                      onClick={() => {
                        const ok = toggleFavoriteAuthor(username);
                        setFavoriteCapNote(
                          ok
                            ? ""
                            : `Favorites is full (${FAVORITES_MAX}). Remove one first.`,
                        );
                      }}
                      className="dx-chip min-h-11 shrink-0"
                    >
                      {fav ? "Favorited" : "Add to favorites"}
                    </button>
                  </li>
                );
              })}
              {(IS_DEMO
                ? DEMO_GROUPS.filter((g) => g.is_member)
                : popularGroups.filter((g) => g.is_member)
              ).map((g) => {
                const fav = isFavoriteGroup(g.id);
                return (
                  <li
                    key={g.id}
                    className="flex min-h-11 items-center justify-between gap-3 py-1"
                  >
                    <span className="min-w-0 truncate text-sm font-medium text-vk-text dark:text-vk-dark-text">
                      {g.name}{" "}
                      <span className="text-vk-text-alt2 dark:text-vk-dark-muted2">
                        (group)
                      </span>
                    </span>
                    <button
                      type="button"
                      aria-pressed={fav}
                      onClick={() => {
                        const ok = toggleFavoriteGroup(g.id);
                        setFavoriteCapNote(
                          ok
                            ? ""
                            : `Favorites is full (${FAVORITES_MAX}). Remove one first.`,
                        );
                      }}
                      className="dx-chip min-h-11 shrink-0"
                    >
                      {fav ? "Favorited" : "Add to favorites"}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {q && (
          <div className="flex items-center justify-between gap-3">
            <p className="min-w-0 truncate text-sm font-semibold text-vk-text dark:text-vk-dark-text">
              Results for “{q}”: {visiblePosts.length} post
              {visiblePosts.length === 1 ? "" : "s"}
            </p>
            <button
              type="button"
              onClick={() => router.push("/")}
              className="flex min-h-11 shrink-0 items-center text-sm font-semibold text-vk-violet hover:underline"
            >
              Clear
            </button>
          </div>
        )}

        {feedLoading && (
          <div className="space-y-4" aria-busy="true">
            <p className="sr-only" role="status">
              Loading the feed
            </p>
            <PostSkeleton />
            <PostSkeleton />
            <PostSkeleton />
          </div>
        )}

        {feedError && !feedLoading && (
          <div className="dx-card px-4 py-5 text-center sm:px-5" role="alert">
            <h2 className="text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
              The feed could not load
            </h2>
            <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
              {feedError}
            </p>
            <button
              type="button"
              onClick={() => void retry()}
              className="dx-btn dx-btn-primary mt-4"
            >
              Try again
            </button>
          </div>
        )}

        {!feedLoading && !feedError && visiblePosts.length === 0 && (
          <div className="dx-card px-4 py-10 text-center sm:px-5">
            <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
              {emptyState.title}
            </h2>
            <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
              {emptyState.body}
            </p>
            {emptyState.action}
          </div>
        )}

        {feedTab === "home" &&
          !q &&
          realPosts.map((post) => (
            <PostCard
              key={`real-${post.id}`}
              post={realToPostView(post)}
              realPost={post}
            />
          ))}

        {visiblePosts.map((post) => (
          <PostCard key={post.id} post={post} />
        ))}

        {hasMore && !q && visiblePosts.length > 0 && (
          <button
            type="button"
            onClick={() => void loadMore()}
            disabled={loadingMore}
            className="dx-btn dx-btn-outline mx-auto flex"
          >
            {loadingMore ? "Loading..." : "Load more posts"}
          </button>
        )}
      </main>

      {/* Right rail: wide screens only, two quiet modules. */}
      <aside className="hidden w-[300px] space-y-8 xl:block">
        {suggestedPeople.length > 0 && (
          <RailModule title="Suggested people" href="/members">
            <ul>
              {suggestedPeople.map((m) => (
                <li key={m.id}>
                  <Link
                    href={profileHref(m.username)}
                    className="flex min-h-11 items-center gap-3 rounded-xl px-2 py-1.5 transition-colors hover:bg-vk-highlight dark:hover:bg-vk-dark-alt"
                  >
                    <Avatar
                      username={m.username}
                      displayName={m.display_name}
                      avatarUrl={m.avatar_url}
                      size="sm"
                      ring={false}
                    />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                        {m.display_name ?? m.username}
                      </span>
                      <span className="block truncate text-[13px] text-vk-text-alt2 dark:text-vk-dark-muted2">
                        @{m.username}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </RailModule>
        )}

        {popularGroups.length > 0 && (
          <RailModule title="Popular groups" href="/groups">
            <ul>
              {popularGroups.map((g) => (
                <li key={g.id}>
                  <Link
                    href={`/groups/${g.slug}`}
                    className="flex min-h-11 items-center gap-3 rounded-xl px-2 py-1.5 transition-colors hover:bg-vk-highlight dark:hover:bg-vk-dark-alt"
                  >
                    <span
                      aria-hidden="true"
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-vk-highlight text-[15px] font-bold text-vk-text-alt dark:bg-vk-dark-alt dark:text-vk-dark-muted"
                    >
                      {g.name.charAt(0)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                        {g.name}
                      </span>
                      <span className="block text-[13px] text-vk-text-alt2 dark:text-vk-dark-muted2">
                        {groupMembersCount(g)} member
                        {groupMembersCount(g) === 1 ? "" : "s"}
                        {g.visibility === "private" ? ", private" : ""}
                      </span>
                    </span>
                    <span className="shrink-0 text-vk-text-alt2 dark:text-vk-dark-muted2">
                      {g.visibility === "private" ? (
                        <IconLock className="h-[18px] w-[18px]" />
                      ) : (
                        <IconGlobe className="h-[18px] w-[18px]" />
                      )}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </RailModule>
        )}
      </aside>
    </div>
  );
}
