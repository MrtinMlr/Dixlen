"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Composer } from "./Composer";
import { PostCard } from "./PostCard";
import { StoriesRow } from "./Stories";
import { Avatar } from "./Avatar";
import { useOverlayFocus } from "../lib/use-overlay-focus";
import { IconCheck, IconChevronDown, IconInfo } from "./icons";
import type { PostView } from "../lib/api";
import { useAuth } from "../lib/auth";
import { AiBadge } from "../lib/bot-avatar";
import {
  FAVORITES_MAX,
  clearLocalFavorites,
  purgeSavedPost,
  toggleFavoriteAuthor,
  useFavorites,
} from "../lib/local-social";
import {
  applyEngagementToList,
  dedupePosts,
  listFavoriteAuthors,
  listRealPosts,
  listRealPostsPage,
  setFavoriteAuthor,
  myReactionOf,
  nonStoryPosts,
  reactionCountsOf,
  sortPostsNewest,
  type PostEngagementDetail,
  visiblePosts as filterVisiblePosts,
  type RealPost,
  type RealPostsPage,
} from "../lib/posts-api";
import { profileHref } from "../lib/profile-link";
import { RealApiError, peekStaleCache, resilientLoad } from "../lib/real-api";
import {
  followSeedOverride,
  toggleFollowUser,
  type FollowChangedDetail,
} from "../lib/social-api";
import {
  loadSuggestedPeople,
  type SuggestedPerson,
} from "../lib/suggestions";

// Home feed, real content only (Martin, 2026-12-12: delete demo
// content). Home is the latest real posts from GET /posts?kind=post
// — that is also the explore/latest surface, so a brand-new account
// following nobody still sees what real people published, or an
// honest empty state with a create CTA and suggested real people /
// AI bots. No sample posts, people or groups render anywhere here.
//
// Following is GET /posts?scope=following — posts by people you
// actually follow (backend follows table, not DM contacts) —
// newest first, never your own posts (Martin, 2026-12-12 audit:
// Following showing your own post reads as broken; the backend
// includes them, the tab filters them out). Favorites is
// account-backed (GET /me/favorites + scope=favorites) for real
// sessions; a device-local list from before that endpoint existed
// migrates up once, and the local store remains only as the
// no-real-session fallback, labelled as such. Every tab paginates
// with the next_before/next_before_id cursor (Load more).
// Every tab uses the one deterministic order (publish time desc,
// id tiebreak; lib/posts-api) — no Favorites boost in Home, because
// favorites load from localStorage after mount and boosting
// reshuffled the feed on every load (audit2).

const FEED_PAGE_SIZE = 30;

export interface FeedClientProps {
  /** Search query, read on the server and passed down. */
  q: string;
}

type ShowFilter = "everything" | "text" | "photos" | "videos";

const SHOW_OPTIONS: { key: ShowFilter; label: string }[] = [
  { key: "everything", label: "Everything" },
  { key: "text", label: "Text posts" },
  { key: "photos", label: "Photos" },
  { key: "videos", label: "Videos" },
];

function matchesShow(post: RealPost, show: ShowFilter): boolean {
  switch (show) {
    case "everything":
      return true;
    case "text":
      return !post.media_url;
    case "photos":
      return Boolean(
        post.media_url && !post.media_type?.startsWith("video/"),
      );
    case "videos":
      return Boolean(post.media_type?.startsWith("video/"));
  }
}

/** Adapt a real backend post to the PostCard view shape. */
export function realToPostView(post: RealPost): PostView {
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
    // Server truth on load: my reaction and the full reactions
    // summary (legacy like_count/liked_by_me still honored).
    reaction_counts: reactionCountsOf(post),
    my_reaction: myReactionOf(post),
    comments_count: post.comment_count ?? post.comments_count ?? 0,
    shares_count: post.share_count ?? 0,
    created_at: new Date(post.publish_at ?? post.created_at).toISOString(),
  };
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
    </div>
  );
}

function SuggestedRow({
  person,
  following,
  busy,
  onFollow,
}: {
  person: SuggestedPerson;
  /** null = follow state unknown: disabled, never an enabled Follow. */
  following: boolean | null;
  busy: boolean;
  onFollow: () => void;
}) {
  const [confirmingUnfollow, setConfirmingUnfollow] = useState(false);
  return (
    <li className="flex min-h-11 items-center gap-3 px-2 py-1.5">
      <Link
        href={profileHref(person.username)}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-xl transition-colors hover:bg-vk-highlight dark:hover:bg-vk-dark-alt"
      >
        <Avatar
          username={person.username}
          displayName={person.displayName}
          avatarUrl={person.avatarUrl}
          isBot={person.isBot}
          size="sm"
          ring={false}
        />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span
              title={person.displayName}
              className="truncate text-sm font-semibold text-vk-text dark:text-vk-dark-text"
            >
              {person.displayName}
            </span>
            {person.isBot && <AiBadge />}
          </span>
          <span
            title={`@${person.username} · ${person.reason}`}
            className="block truncate text-[13px] text-vk-text-alt2 dark:text-vk-dark-muted2"
          >
            @{person.username} · {person.reason}
          </span>
        </span>
      </Link>
      {confirmingUnfollow ? (
        <span className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={busy}
            aria-busy={busy}
            aria-label={`Unfollow @${person.username}`}
            onClick={() => {
              setConfirmingUnfollow(false);
              onFollow();
            }}
            className="dx-chip min-h-11 shrink-0 whitespace-nowrap text-vk-error dark:text-vk-error-light"
          >
            Unfollow?
          </button>
          <button
            type="button"
            onClick={() => setConfirmingUnfollow(false)}
            className="dx-chip min-h-11 shrink-0"
          >
            Keep
          </button>
        </span>
      ) : (
        <button
          type="button"
          disabled={busy || following === null}
          aria-busy={busy}
          aria-pressed={following ?? undefined}
          aria-label={
            following === null
              ? `Checking follow status for @${person.username}`
              : following
                ? `Following @${person.username}. Tap to unfollow`
                : `Follow @${person.username}`
          }
          onClick={() => (following ? setConfirmingUnfollow(true) : onFollow())}
          className="dx-chip min-h-11 shrink-0"
        >
          {following === null ? "…" : following ? "Following" : "Follow"}
        </button>
      )}
    </li>
  );
}

/**
 * Fresh list, but posts I engaged with after the fetch started keep
 * their local (server-confirmed) engagement fields: the snapshot
 * predates my toggle, and adopting it wholesale flipped counters
 * 1 -> 2 -> 1 and buttons back on their own (audit-7).
 */
function mergeFreshPosts(
  prev: RealPost[],
  fresh: RealPost[],
  startedAt: number,
  engagementAt: Map<string, number>,
): RealPost[] {
  const prevById = new Map(prev.map((p) => [p.id, p]));
  return fresh.map((post) => {
    const local = prevById.get(post.id);
    if (!local || (engagementAt.get(post.id) ?? 0) <= startedAt) return post;
    return {
      ...post,
      like_count: local.like_count,
      liked_by_me: local.liked_by_me,
      my_reaction: local.my_reaction,
      reactions: local.reactions,
      reaction_counts: local.reaction_counts,
      repost_count: local.repost_count,
      reposted_by_me: local.reposted_by_me,
      comment_count: local.comment_count,
      comments_count: local.comments_count,
      share_count: local.share_count,
      save_count: local.save_count,
      saved_by_me: local.saved_by_me,
    };
  });
}

/**
 * Engagement score for the Top sort (audit batch B). The backend
 * gets ?sort=top and may order server-side; this client ordering
 * over the loaded posts keeps the toggle honest and visible even
 * on a backend that ignores the param yet. Views count least:
 * they accrue passively, reactions/comments/shares are choices.
 */
function topScore(post: RealPost): number {
  return (
    (post.like_count ?? 0) +
    (post.comment_count ?? post.comments_count ?? 0) * 2 +
    (post.share_count ?? 0) * 3 +
    (post.repost_count ?? 0) * 3 +
    (post.save_count ?? 0) * 2 +
    (post.view_count ?? 0) / 20
  );
}

function sortPostsTop(posts: RealPost[]): RealPost[] {
  return [...posts].sort(
    (a, b) =>
      topScore(b) - topScore(a) ||
      (b.publish_at ?? b.created_at) - (a.publish_at ?? a.created_at),
  );
}

export function FeedClient({ q }: FeedClientProps) {
  const { user, realUser } = useAuth();
  const router = useRouter();
  const [posts, setPosts] = useState<RealPost[]>([]);
  // Newer posts found by the quiet poll, held back until tapped so
  // the feed never reshuffles under the reader (audit2).
  const [pendingPosts, setPendingPosts] = useState<RealPost[] | null>(null);
  const postsRef = useRef<RealPost[]>([]);
  postsRef.current = posts;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [feedStale, setFeedStale] = useState(false);
  const [show, setShow] = useState<ShowFilter>("everything");
  const [filterOpen, setFilterOpen] = useState(false);
  const [feedTab, setFeedTab] = useState<"home" | "following" | "favorites">(
    "home",
  );
  // Newest (default, chronological) vs Top (engagement). Passed to
  // the API as ?sort=top and applied client-side over loaded posts.
  const [feedSort, setFeedSort] = useState<"newest" | "top">("newest");
  const feedSortRef = useRef(feedSort);
  feedSortRef.current = feedSort;
  const [howOpen, setHowOpen] = useState(false);
  const localFavorites = useFavorites();
  // Account favorites (null = not loaded / no real session: the
  // device-local list is the honest fallback until the server
  // answers, and permanently when there is no real session).
  const [backendFavorites, setBackendFavorites] = useState<string[] | null>(
    null,
  );
  const favorites = backendFavorites ?? localFavorites;
  const favoritesAreBackend = backendFavorites !== null;
  const [favoriteCapNote, setFavoriteCapNote] = useState("");
  const [favoriteBusy, setFavoriteBusy] = useState<string | null>(null);
  const [suggested, setSuggested] = useState<SuggestedPerson[]>([]);
  const [followed, setFollowed] = useState<Set<string>>(new Set());
  // Usernames whose follow state is KNOWN (seeded from the server,
  // toggled here, or changed on another surface). Anyone suggested
  // but not in this set renders a disabled "…" button: an enabled
  // "Follow" on unknown state could silently unfollow.
  const [knownFollow, setKnownFollow] = useState<Set<string>>(new Set());
  // Pagination cursors (next_before + id tiebreak); null = exhausted.
  const [nextBefore, setNextBefore] = useState<number | null>(null);
  const [nextBeforeId, setNextBeforeId] = useState<string | null>(null);
  const [followingPosts, setFollowingPosts] = useState<RealPost[]>([]);
  const [followingNextBefore, setFollowingNextBefore] =
    useState<number | null>(null);
  const [followingNextBeforeId, setFollowingNextBeforeId] = useState<
    string | null
  >(null);
  const [followingLoading, setFollowingLoading] = useState(false);
  const [followingError, setFollowingError] = useState("");
  const [favoritePosts, setFavoritePosts] = useState<RealPost[]>([]);
  const [favoritesNextBefore, setFavoritesNextBefore] = useState<
    number | null
  >(null);
  const [favoritesNextBeforeId, setFavoritesNextBeforeId] = useState<
    string | null
  >(null);
  const [favoritesLoading, setFavoritesLoading] = useState(false);
  const [favoritesError, setFavoritesError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const loadingMoreRef = useRef(false);
  const [loadMoreError, setLoadMoreError] = useState("");
  const [followBusy, setFollowBusy] = useState<string | null>(null);
  const followBusyRef = useRef<string | null>(null);
  // Last local engagement per post: a poll/load snapshot that
  // started before my like/repost must not merge its older counts
  // over the confirmed ones (the 1 -> 2 -> 1 counter jump).
  const engagementAtRef = useRef<Map<string, number>>(new Map());
  const [followError, setFollowError] = useState("");
  const filterRef = useRef<HTMLDivElement>(null);

  const meUsername = realUser?.username ?? user?.username ?? null;
  const meUsernameRef = useRef(meUsername);
  meUsernameRef.current = meUsername;

  useEffect(() => {
    const root = document.documentElement;
    const previous = root.style.scrollbarGutter;
    root.style.scrollbarGutter = "stable";
    return () => {
      root.style.scrollbarGutter = previous;
    };
  }, []);

  const load = useCallback(async (showLoading = true) => {
    const startedAt = Date.now();
    if (showLoading) setLoading(true);
    try {
      const cached = peekStaleCache<RealPostsPage>(
        `feed-posts-page-v1:${feedSortRef.current}`,
      );
      if (cached && postsRef.current.length === 0) {
        // Filter test-pattern authors out of the cache paint too:
        // they must never flash in and vanish on the fresh list.
        setPosts(
          nonStoryPosts(
            filterVisiblePosts(cached.data.posts, meUsernameRef.current),
          ),
        );
        setNextBefore(cached.data.next_before);
        setNextBeforeId(cached.data.next_before_id ?? null);
      }
      const { data: page, stale } = await resilientLoad(
        `feed-posts-page-v1:${feedSortRef.current}`,
        () =>
          listRealPostsPage({
            kind: "post",
            limit: FEED_PAGE_SIZE,
            sort: feedSortRef.current,
          }),
      );
      const fresh = nonStoryPosts(
        filterVisiblePosts(page.posts, meUsernameRef.current),
      );
      setPosts((prev) => {
        const merged = mergeFreshPosts(
          prev,
          fresh,
          startedAt,
          engagementAtRef.current,
        );
        // Keep already-loaded older pages across a refresh: only
        // posts strictly older than this first page (and only when
        // a next page exists) survive; anything else the fresh
        // page omitted is gone, not resurrected.
        if (page.next_before === null || fresh.length === 0) return merged;
        const freshIds = new Set(fresh.map((post) => post.id));
        const oldestFresh = Math.min(
          ...fresh.map((post) => post.publish_at ?? post.created_at),
        );
        const older = prev.filter(
          (post) =>
            !freshIds.has(post.id) &&
            (post.publish_at ?? post.created_at) < oldestFresh,
        );
        return dedupePosts([...merged, ...older]);
      });
      // A stale page's cursor is only trusted when nothing newer
      // was loaded on top of it; a fresh page always resets it.
      if (!stale || postsRef.current.length === 0) {
        setNextBefore(page.next_before);
        setNextBeforeId(page.next_before_id);
      }
      setFeedStale(stale);
      setPendingPosts(null);
      setError("");
    } catch (err) {
      if (postsRef.current.length === 0)
        setError(
          err instanceof RealApiError
            ? err.message
            : "Could not load the feed. Check your connection.",
        );
      else setFeedStale(true);
    } finally {
      setLoading(false);
    }
  }, []);

  // Quiet poll: surface a "N new posts" pill instead of silently
  // reordering the feed being read.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      const startedAt = Date.now();
      listRealPosts({ kind: "post", limit: FEED_PAGE_SIZE })
        .then((next) => {
          const fresh = nonStoryPosts(
            filterVisiblePosts(next, meUsernameRef.current),
          );
          const known = new Set(postsRef.current.map((p) => p.id));
          // Merge fresh counts/reactions into the posts already
          // on screen (a like made in Reels shows here without a
          // reload); only brand-new posts wait behind the pill so
          // the feed never reshuffles under the reader.
          const freshById = new Map(fresh.map((p) => [p.id, p]));
          setPosts((prev) =>
            mergeFreshPosts(
              prev,
              prev.map((p) => freshById.get(p.id) ?? p),
              startedAt,
              engagementAtRef.current,
            ),
          );
          if (fresh.some((p) => !known.has(p.id))) setPendingPosts(fresh);
        })
        .catch(() => {
          /* a failed poll changes nothing on screen */
        });
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const newCount = pendingPosts
    ? pendingPosts.filter((p) => !posts.some((old) => old.id === p.id)).length
    : 0;

  useEffect(() => {
    void load(false);
    const onPublished = () => void load(false);
    const onDeleted = (event: Event) => {
      const id = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (id) {
        purgeSavedPost(id);
        setPosts((prev) => prev.filter((post) => post.id !== id));
        setFollowingPosts((prev) => prev.filter((post) => post.id !== id));
        setFavoritePosts((prev) => prev.filter((post) => post.id !== id));
        setPendingPosts((prev) =>
          prev ? prev.filter((post) => post.id !== id) : prev,
        );
      }
      void load(false);
    };
    const onEngagement = (event: Event) => {
      const detail = (event as CustomEvent<PostEngagementDetail>).detail;
      if (!detail) return;
      engagementAtRef.current.set(detail.id, Date.now());
      setPosts((prev) => applyEngagementToList(prev, detail));
      setFollowingPosts((prev) => applyEngagementToList(prev, detail));
      setFavoritePosts((prev) => applyEngagementToList(prev, detail));
      setPendingPosts((prev) =>
        prev ? applyEngagementToList(prev, detail) : prev,
      );
    };
    window.addEventListener("dixlen:post-published", onPublished);
    window.addEventListener("dixlen:post-deleted", onDeleted);
    window.addEventListener("dixlen:post-updated", onPublished);
    window.addEventListener("dixlen:post-engagement", onEngagement);
    return () => {
      window.removeEventListener("dixlen:post-published", onPublished);
      window.removeEventListener("dixlen:post-deleted", onDeleted);
      window.removeEventListener("dixlen:post-updated", onPublished);
      window.removeEventListener("dixlen:post-engagement", onEngagement);
    };
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    const seedStartedAt = Date.now();
    loadSuggestedPeople(meUsername, 6, { withFollowState: true })
      .then((people) => {
        if (cancelled) return;
        setSuggested(people);
        // Seed Following from the server (audit-6): someone already
        // followed must read "Following" so a tap opens the unfollow
        // confirm, never "Follow" (which silently unfollowed). Only
        // the suggested usernames are reconciled; anyone else in the
        // set keeps their local state.
        const known = new Set<string>();
        setFollowed((prev) => {
          const next = new Set(prev);
          for (const person of people) {
            // A toggle confirmed after this seed started wins; the
            // seed snapshot must not flip the button back (audit-7).
            const override = followSeedOverride(
              person.username,
              seedStartedAt,
            );
            const following =
              override ??
              (person.followState === "unknown"
                ? undefined
                : person.followState === "following");
            // Unknown stays unknown: no entry in knownFollow, so
            // the button renders disabled instead of an enabled
            // "Follow" that could silently unfollow.
            if (following === undefined) continue;
            known.add(person.username);
            if (following) next.add(person.username);
            else next.delete(person.username);
          }
          return next;
        });
        setKnownFollow((prev) => new Set([...prev, ...known]));
      })
      .catch(() => {
        /* suggestions stay empty; the feed itself still works */
      });
    return () => {
      cancelled = true;
    };
  }, [meUsername]);

  // Filter menu: focus the checked option on open, arrows move,
  // Escape/Tab close and return focus to the Filter button.
  const filterMenuRef = useOverlayFocus(
    filterOpen,
    () => setFilterOpen(false),
    { mode: "menu" },
  );
  useEffect(() => {
    if (!filterOpen) return;
    const onClick = (e: MouseEvent) => {
      if (filterRef.current && !filterRef.current.contains(e.target as Node)) {
        setFilterOpen(false);
      }
    };
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("mousedown", onClick);
    };
  }, [filterOpen]);

  // Another surface toggled this person: agree at once.
  useEffect(() => {
    const onFollowChanged = (event: Event) => {
      const detail = (event as CustomEvent<FollowChangedDetail>).detail;
      if (!detail) return;
      setKnownFollow((prev) => new Set(prev).add(detail.username));
      setFollowed((prev) => {
        const next = new Set(prev);
        if (detail.following) next.add(detail.username);
        else next.delete(detail.username);
        return next;
      });
    };
    window.addEventListener("dixlen:follow-changed", onFollowChanged);
    return () =>
      window.removeEventListener("dixlen:follow-changed", onFollowChanged);
  }, []);

  const follow = async (username: string) => {
    // Fail-safe: never toggle on unknown state (could unfollow).
    if (followBusyRef.current || !knownFollow.has(username)) return;
    followBusyRef.current = username;
    const wasFollowing = followed.has(username);
    setFollowBusy(username);
    setFollowError("");
    // Optimistic flip on tap; reconciled with the server answer
    // below and reverted exactly if the request fails.
    setFollowed((prev) => {
      const next = new Set(prev);
      if (wasFollowing) next.delete(username);
      else next.add(username);
      return next;
    });
    try {
      const res = await toggleFollowUser(username);
      setFollowed((prev) => {
        const next = new Set(prev);
        if (res.following) next.add(username);
        else next.delete(username);
        return next;
      });
    } catch (err) {
      setFollowed((prev) => {
        const next = new Set(prev);
        if (wasFollowing) next.add(username);
        else next.delete(username);
        return next;
      });
      setFollowError(
        err instanceof Error
          ? err.message
          : "Could not follow. Try again.",
      );
    } finally {
      followBusyRef.current = null;
      setFollowBusy(null);
    }
  };

  // Following tab: real follows via scope=following, loaded lazily
  // on first open and refreshed on each open (first page; older
  // loaded pages are kept the same way Home keeps them).
  const loadFollowing = useCallback(async () => {
    const startedAt = Date.now();
    setFollowingLoading(true);
    try {
      const page = await listRealPostsPage({
        kind: "post",
        limit: FEED_PAGE_SIZE,
        scope: "following",
        sort: feedSortRef.current,
      });
      const fresh = nonStoryPosts(
        filterVisiblePosts(page.posts, meUsernameRef.current),
      );
      setFollowingPosts((prev) => {
        const merged = mergeFreshPosts(
          prev,
          fresh,
          startedAt,
          engagementAtRef.current,
        );
        if (page.next_before === null || fresh.length === 0) return merged;
        const freshIds = new Set(fresh.map((post) => post.id));
        const oldestFresh = Math.min(
          ...fresh.map((post) => post.publish_at ?? post.created_at),
        );
        const older = prev.filter(
          (post) =>
            !freshIds.has(post.id) &&
            (post.publish_at ?? post.created_at) < oldestFresh,
        );
        return dedupePosts([...merged, ...older]);
      });
      setFollowingNextBefore(page.next_before);
      setFollowingNextBeforeId(page.next_before_id);
      setFollowingError("");
    } catch (err) {
      setFollowingError(
        err instanceof RealApiError
          ? err.message
          : "Could not load Following. Check your connection.",
      );
    } finally {
      setFollowingLoading(false);
    }
  }, []);

  useEffect(() => {
    if (feedTab === "following") void loadFollowing();
  }, [feedTab, loadFollowing]);

  // Account favorites: load once per real session. A device-local
  // list from before the endpoint existed migrates up (idempotent
  // POSTs, so a partial migration simply retries next load) and is
  // cleared only when every name landed; until then the local list
  // stays the displayed fallback. A load failure keeps the local
  // fallback too -- never an empty list pretending to be truth.
  const favoritesLoadedForRef = useRef<string | null>(null);
  useEffect(() => {
    if (!realUser || favoritesLoadedForRef.current === realUser.username)
      return;
    favoritesLoadedForRef.current = realUser.username;
    let cancelled = false;
    (async () => {
      try {
        const server = await listFavoriteAuthors();
        const local = localFavorites.filter(
          (name) =>
            name !== realUser.username &&
            !server.some((s) => s.toLowerCase() === name.toLowerCase()),
        );
        const migrated: string[] = [];
        for (const name of local) {
          try {
            if (await setFavoriteAuthor(name, true)) migrated.push(name);
          } catch {
            /* stays local; retried on a later load */
          }
        }
        if (cancelled) return;
        if (local.length > 0 && migrated.length === local.length)
          clearLocalFavorites();
        setBackendFavorites([...server, ...migrated]);
      } catch {
        if (!cancelled) favoritesLoadedForRef.current = null;
      }
    })();
    return () => {
      cancelled = true;
    };
    // localFavorites is read once at load; later local edits are
    // the no-session fallback path, not a migration source.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [realUser]);

  const toggleFavorite = async (username: string) => {
    if (favoriteBusy) return;
    setFavoriteCapNote("");
    if (!favoritesAreBackend) {
      const ok = toggleFavoriteAuthor(username);
      setFavoriteCapNote(
        ok ? "" : `Favorites is full (${FAVORITES_MAX}). Remove one first.`,
      );
      return;
    }
    const wasFavorite = favorites.includes(username);
    if (!wasFavorite && favorites.length >= FAVORITES_MAX) {
      setFavoriteCapNote(
        `Favorites is full (${FAVORITES_MAX}). Remove one first.`,
      );
      return;
    }
    setFavoriteBusy(username);
    setBackendFavorites((prev) =>
      prev === null
        ? prev
        : wasFavorite
          ? prev.filter((name) => name !== username)
          : [...prev, username],
    );
    try {
      const confirmed = await setFavoriteAuthor(username, !wasFavorite);
      setBackendFavorites((prev) =>
        prev === null
          ? prev
          : confirmed
            ? prev.includes(username)
              ? prev
              : [...prev, username]
            : prev.filter((name) => name !== username),
      );
      // The Favorites tab reads scope=favorites: refetch so an
      // added/removed author's posts agree with the list at once.
      if (feedTab === "favorites") void loadFavoritesTab();
    } catch (err) {
      setBackendFavorites((prev) =>
        prev === null
          ? prev
          : wasFavorite
            ? prev.includes(username)
              ? prev
              : [...prev, username]
            : prev.filter((name) => name !== username),
      );
      setFavoriteCapNote(
        err instanceof Error
          ? err.message
          : "That favorite could not be saved. Try again.",
      );
    } finally {
      setFavoriteBusy(null);
    }
  };

  // Favorites tab: scope=favorites for real sessions (own posts
  // filtered out, like Following); the device-local fallback
  // filters Home posts by the local list, as before.
  const loadFavoritesTab = useCallback(async () => {
    if (!favoritesAreBackend) return;
    const startedAt = Date.now();
    setFavoritesLoading(true);
    try {
      const page = await listRealPostsPage({
        kind: "post",
        limit: FEED_PAGE_SIZE,
        scope: "favorites",
        sort: feedSortRef.current,
      });
      const fresh = nonStoryPosts(
        filterVisiblePosts(page.posts, meUsernameRef.current),
      );
      setFavoritePosts((prev) => {
        const merged = mergeFreshPosts(
          prev,
          fresh,
          startedAt,
          engagementAtRef.current,
        );
        if (page.next_before === null || fresh.length === 0) return merged;
        const freshIds = new Set(fresh.map((post) => post.id));
        const oldestFresh = Math.min(
          ...fresh.map((post) => post.publish_at ?? post.created_at),
        );
        const older = prev.filter(
          (post) =>
            !freshIds.has(post.id) &&
            (post.publish_at ?? post.created_at) < oldestFresh,
        );
        return dedupePosts([...merged, ...older]);
      });
      setFavoritesNextBefore(page.next_before);
      setFavoritesNextBeforeId(page.next_before_id);
      setFavoritesError("");
    } catch (err) {
      setFavoritesError(
        err instanceof RealApiError
          ? err.message
          : "Could not load Favorites. Check your connection.",
      );
    } finally {
      setFavoritesLoading(false);
    }
  }, [favoritesAreBackend]);

  useEffect(() => {
    if (feedTab === "favorites") void loadFavoritesTab();
  }, [feedTab, loadFavoritesTab]);

  // Load more: each tab pages through its own cursor (the local
  // Favorites fallback pages Home, since it filters Home posts).
  // Append deduped by id, stop at next_before null.
  const activeNextBefore =
    feedTab === "following"
      ? followingNextBefore
      : feedTab === "favorites" && favoritesAreBackend
        ? favoritesNextBefore
        : nextBefore;
  const activeNextBeforeId =
    feedTab === "following"
      ? followingNextBeforeId
      : feedTab === "favorites" && favoritesAreBackend
        ? favoritesNextBeforeId
        : nextBeforeId;
  const loadMore = async () => {
    if (loadingMoreRef.current || activeNextBefore === null) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setLoadMoreError("");
    const forFollowing = feedTab === "following";
    const forFavorites = feedTab === "favorites" && favoritesAreBackend;
    try {
      const page = await listRealPostsPage({
        kind: "post",
        limit: FEED_PAGE_SIZE,
        scope: forFollowing
          ? "following"
          : forFavorites
            ? "favorites"
            : undefined,
        sort: feedSortRef.current,
        before: activeNextBefore,
        beforeId: activeNextBeforeId,
      });
      const fresh = nonStoryPosts(
        filterVisiblePosts(page.posts, meUsernameRef.current),
      );
      const append = (prev: RealPost[]) => {
        const freshById = new Map(fresh.map((post) => [post.id, post]));
        const updated = prev.map((post) => freshById.get(post.id) ?? post);
        const knownIds = new Set(prev.map((post) => post.id));
        return dedupePosts([
          ...updated,
          ...fresh.filter((post) => !knownIds.has(post.id)),
        ]);
      };
      if (forFollowing) {
        setFollowingPosts(append);
        setFollowingNextBefore(page.next_before);
        setFollowingNextBeforeId(page.next_before_id);
      } else if (forFavorites) {
        setFavoritePosts(append);
        setFavoritesNextBefore(page.next_before);
        setFavoritesNextBeforeId(page.next_before_id);
      } else {
        setPosts(append);
        setNextBefore(page.next_before);
        setNextBeforeId(page.next_before_id);
      }
    } catch (err) {
      setLoadMoreError(
        err instanceof RealApiError
          ? err.message
          : "Could not load more posts. Try again.",
      );
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  };

  const tabPosts = (feedSort === "top" ? sortPostsTop : sortPostsNewest)(
    feedTab === "home"
      ? posts
      : feedTab === "following"
        ? followingPosts.filter((p) => p.author.username !== meUsername)
        : favoritesAreBackend
          ? favoritePosts.filter((p) => p.author.username !== meUsername)
          : posts.filter((p) => favorites.includes(p.author.username)),
  );

  const visiblePosts = dedupePosts(tabPosts).filter((p) => {
    if (p.kind === "story") return false;
    if (
      q &&
      !(
        p.caption.toLowerCase().includes(q.toLowerCase()) ||
        p.author.display_name.toLowerCase().includes(q.toLowerCase()) ||
        p.author.username.toLowerCase().includes(q.toLowerCase())
      )
    )
      return false;
    return matchesShow(p, show);
  });

  const showLabel =
    SHOW_OPTIONS.find((o) => o.key === show)?.label ?? "Everything";

  const createCta = (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event("dixlen:create"))}
      className="dx-btn dx-btn-primary mt-4"
    >
      Create a post
    </button>
  );

  const emptyState = q
    ? {
        title: "Nothing matches that search",
        body: "Try a different word, or clear the search to see the latest posts.",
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
          title: `No ${showLabel.toLowerCase()} in ${feedTab === "home" ? "Home" : feedTab === "following" ? "Following" : "Favorites"} yet`,
          body: "This filter is empty in this tab right now. Everything shows every post in the tab.",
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
            body: "Following shows posts by people you follow, newest first. Your own posts live on your profile, not here.",
            action: (
              <Link href="/search" className="dx-btn dx-btn-primary mt-4">
                Find people in Explore
              </Link>
            ),
          }
        : feedTab === "favorites"
          ? {
              title:
                favorites.length > 0
                  ? "No posts from your favorites yet"
                  : "No favorites yet",
              body:
                favorites.length > 0
                  ? "When your favorites publish, their posts are collected here, newest first."
                  : `Pick up to ${FAVORITES_MAX} people. Their posts are collected here, newest first. ${favoritesAreBackend ? "Favorites are saved on your account." : "Favorites are saved on this device only."}`,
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
              title: "No posts yet",
              body: "Nobody has published here yet. Be the first, or follow someone below.",
              action: createCta,
            };

  // People who can be favorited: suggested + anyone who has posted.
  const favoriteCandidates = (() => {
    const seen = new Set<string>();
    const out: { username: string; label: string }[] = [];
    for (const person of suggested) {
      if (person.username === meUsername || seen.has(person.username))
        continue;
      seen.add(person.username);
      out.push({
        username: person.username,
        label: `@${person.username}${person.isBot ? " (AI)" : ""}`,
      });
    }
    for (const post of posts) {
      const username = post.author.username;
      if (username === meUsername || seen.has(username)) continue;
      seen.add(username);
      out.push({ username, label: `@${username}` });
    }
    for (const username of favorites) {
      if (seen.has(username)) continue;
      seen.add(username);
      out.push({ username, label: `@${username}` });
    }
    return out;
  })();

  const tabLoading =
    feedTab === "following"
      ? followingLoading
      : feedTab === "favorites" && favoritesAreBackend
        ? favoritesLoading
        : loading;
  const tabError =
    feedTab === "following"
      ? followingError
      : feedTab === "favorites" && favoritesAreBackend
        ? favoritesError
        : error;

  const suggestedSection = suggested.length > 0 && (
    <section aria-label="Suggested people">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
          Suggested people
        </h2>
        <Link
          href="/search"
          className="flex min-h-11 items-center text-sm font-semibold text-vk-violet-ink dark:text-vk-violet-light hover:underline"
        >
          See all
        </Link>
      </div>
      <div className="border-t border-vk-divider pt-2 dark:border-vk-dark-border">
        {followError && (
          <p role="alert" className="px-2 pb-2 text-sm font-semibold text-vk-error dark:text-vk-error-light">
            {followError}
          </p>
        )}
        <ul>
          {suggested.map((person) => (
            <SuggestedRow
              key={person.username}
              person={person}
              following={
                knownFollow.has(person.username)
                  ? followed.has(person.username)
                  : null
              }
              busy={followBusy === person.username}
              onFollow={() => void follow(person.username)}
            />
          ))}
        </ul>
      </div>
    </section>
  );

  return (
    <div className="mx-auto grid w-full max-w-[1100px] justify-center gap-10 xl:grid-cols-[minmax(0,700px)_300px] 2xl:max-w-[1180px] 2xl:grid-cols-[minmax(0,740px)_340px]">
      <main className="w-full min-w-0 max-w-[700px] space-y-4 justify-self-center xl:justify-self-stretch 2xl:max-w-[740px]">
        <h1 className="sr-only">Home feed</h1>

        {feedTab === "home" && !q && <StoriesRow />}
        {feedStale && (
          <p role="status" className="rounded-xl bg-amber-500/10 px-3 py-2 text-[13px] text-amber-700 dark:text-amber-300">
            Connection hiccup — showing saved posts while we retry.
          </p>
        )}

        {!q && (
          <div id="create-post" className="scroll-mt-20">
            <Composer onPosted={() => void load()} />
          </div>
        )}

        <div>
          <div className="flex items-end justify-between gap-2">
            <div
              role="tablist"
              aria-label="Feed"
              className="dx-tabs min-w-0 flex-1 border-b-0"
            >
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
                  onClick={() => {
                    setFeedTab(t.key);
                    // The media filter is per-tab: carrying "Photos"
                    // into Following/Favorites made those tabs look
                    // empty when they were only filtered (audit2).
                    setShow("everything");
                    setFilterOpen(false);
                  }}
                  aria-label={
                    t.key === "favorites" && favorites.length > 0
                      ? `Favorites, ${favorites.length} ${favorites.length === 1 ? "person" : "people"}`
                      : t.label
                  }
                  className="dx-tab"
                >
                  {t.label}
                  {t.key === "favorites" && favorites.length > 0 && (
                    <span className="ml-1 hidden text-xs font-semibold text-vk-text-alt2 dark:text-vk-dark-muted2 sm:inline">
                      {favorites.length}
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
                  className={`flex min-h-11 items-center gap-1 rounded-full px-2 text-sm font-semibold transition-colors hover:bg-vk-highlight dark:hover:bg-vk-dark-alt sm:px-3 ${
                    show === "everything"
                      ? "text-vk-text-alt dark:text-vk-dark-muted"
                      : "text-vk-violet-ink dark:text-vk-violet-light"
                  }`}
                >
                  {show === "everything" ? "Filter" : showLabel}
                  <IconChevronDown
                    className={`h-4 w-4 transition-transform ${filterOpen ? "rotate-180" : ""}`}
                  />
                </button>
                {filterOpen && (
                  <div
                    ref={filterMenuRef}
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
                        data-autofocus={show === o.key || undefined}
                        onClick={() => {
                          setShow(o.key);
                          setFilterOpen(false);
                        }}
                        className="dx-menu-item justify-between"
                      >
                        {o.label}
                        {show === o.key && (
                          <IconCheck className="h-4 w-4 shrink-0 text-vk-violet-ink dark:text-vk-violet-light" />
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
          <div
            role="group"
            aria-label="Feed order"
            className="flex items-center gap-1 pt-1"
          >
            {(
              [
                ["newest", "Newest"],
                ["top", "Top"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={feedSort === key}
                onClick={() => {
                  if (feedSort === key) return;
                  setFeedSort(key);
                  feedSortRef.current = key;
                  // Reload the active tab so the server order (when
                  // it supports ?sort=top) and its cursor match the
                  // chosen sort; loaded posts re-order immediately
                  // via tabPosts either way.
                  if (feedTab === "following") void loadFollowing();
                  else if (feedTab === "favorites" && favoritesAreBackend)
                    void loadFavoritesTab();
                  else void load(false);
                }}
                className={`min-h-11 rounded-full px-3.5 text-sm font-semibold transition-colors ${
                  feedSort === key
                    ? "bg-vk-violet text-white"
                    : "text-vk-text-alt hover:bg-vk-highlight dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
                }`}
              >
                {label}
              </button>
            ))}
            <span className="px-1 text-[13px] text-vk-text-alt2 dark:text-vk-dark-muted2">
              {feedSort === "top"
                ? "Most reactions, comments and shares first"
                : "Chronological, no suggestions mixed in"}
            </span>
          </div>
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
                is the latest real posts on Dixlen, newest first. The
                order never changes between loads, and nothing is
                sample content.
              </li>
              <li>
                <strong className="font-semibold text-vk-text dark:text-vk-dark-text">
                  Following
                </strong>{" "}
                is posts by people you follow, newest first. Your
                own posts are on your profile.
              </li>
              <li>
                <strong className="font-semibold text-vk-text dark:text-vk-dark-text">
                  Favorites
                </strong>{" "}
                holds up to {FAVORITES_MAX} people you pick.{" "}
                {favoritesAreBackend
                  ? "Favorites are saved on your account, so they follow you across devices."
                  : "Favorites are saved on this device only, not on your account."}
              </li>
            </ul>

            <h3 className="mt-5 text-sm font-bold text-vk-text dark:text-vk-dark-text">
              Your favorites ({favorites.length} of {FAVORITES_MAX})
            </h3>
            {favoriteCapNote && (
              <p role="alert" className="mt-1 text-sm font-semibold text-vk-error dark:text-vk-error-light">
                {favoriteCapNote}
              </p>
            )}
            {favoriteCandidates.length === 0 ? (
              <p className="mt-1 text-sm text-vk-text-alt dark:text-vk-dark-muted">
                Nobody to pick yet. When people post, they will show up here.
              </p>
            ) : (
              <ul className="mt-1 divide-y divide-vk-divider dark:divide-vk-dark-border">
                {favoriteCandidates.map(({ username, label }) => {
                  const fav = favorites.includes(username);
                  return (
                    <li
                      key={username}
                      className="flex min-h-11 items-center justify-between gap-3 py-1"
                    >
                      <span
                        title={label}
                        className="min-w-0 break-words text-sm font-medium text-vk-text dark:text-vk-dark-text"
                      >
                        {label}
                      </span>
                      <button
                        type="button"
                        aria-pressed={fav}
                        aria-busy={favoriteBusy === username}
                        disabled={favoriteBusy !== null}
                        onClick={() => void toggleFavorite(username)}
                        className="dx-chip min-h-11 shrink-0 disabled:opacity-50"
                      >
                        {favoriteBusy === username
                          ? "Saving…"
                          : fav
                            ? "Favorited"
                            : "Add to favorites"}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}

        {q && (
          <div className="flex items-center justify-between gap-3">
            <p
              title={q}
              className="min-w-0 break-words text-sm font-semibold text-vk-text dark:text-vk-dark-text"
            >
              Results for “{q}”: {visiblePosts.length} post
              {visiblePosts.length === 1 ? "" : "s"}
            </p>
            <button
              type="button"
              onClick={() => router.push("/")}
              className="flex min-h-11 shrink-0 items-center text-sm font-semibold text-vk-violet-ink dark:text-vk-violet-light hover:underline"
            >
              Clear
            </button>
          </div>
        )}

        {newCount > 0 && pendingPosts && (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => {
                setPosts((prev) => {
                  const pendingIds = new Set(pendingPosts.map((p) => p.id));
                  return dedupePosts([
                    ...pendingPosts,
                    ...prev.filter((p) => !pendingIds.has(p.id)),
                  ]);
                });
                setPendingPosts(null);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              className="dx-pop flex min-h-11 items-center rounded-full bg-vk-violet px-5 text-sm font-bold text-white shadow-vk-over transition-colors hover:bg-vk-violet-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet"
              role="status"
            >
              {newCount} new post{newCount === 1 ? "" : "s"} — tap to show
            </button>
          </div>
        )}

        {tabLoading &&
          visiblePosts.length === 0 && (
          <div className="space-y-4" aria-busy="true">
            <p className="sr-only" role="status">
              Loading the feed
            </p>
            <PostSkeleton />
            <PostSkeleton />
            <PostSkeleton />
          </div>
        )}

        {feedTab !== "home"
          ? !tabLoading &&
            tabError &&
            visiblePosts.length === 0 && (
              <div className="dx-card px-4 py-5 text-center sm:px-5" role="alert">
                <h2 className="text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
                  {feedTab === "following"
                    ? "Following could not load"
                    : "Favorites could not load"}
                </h2>
                <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
                  {tabError}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    void (feedTab === "following"
                      ? loadFollowing()
                      : loadFavoritesTab())
                  }
                  className="dx-btn dx-btn-primary mt-4"
                >
                  Try again
                </button>
              </div>
            )
          : !loading &&
            error && (
              <div className="dx-card px-4 py-5 text-center sm:px-5" role="alert">
                <h2 className="text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
                  The feed could not load
                </h2>
                <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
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

        {!tabLoading &&
          !tabError &&
          visiblePosts.length === 0 && (
          <>
            <div className="dx-card px-4 py-10 text-center sm:px-5">
              <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
                {emptyState.title}
              </h2>
              <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
                {emptyState.body}
              </p>
              {emptyState.action}
            </div>
            {/* On narrow screens the rail is hidden, so suggestions
                ride under the empty state instead. */}
            <div className="xl:hidden">{suggestedSection}</div>
          </>
        )}

        {visiblePosts.map((post) => (
          <PostCard
            key={post.id}
            post={realToPostView(post)}
            realPost={post}
          />
        ))}

        {activeNextBefore !== null &&
          !(feedTab === "favorites" && favorites.length === 0) &&
          !tabLoading && (
          <div className="px-4 py-6 text-center">
            {loadMoreError && (
              <p role="alert" className="mb-3 text-sm font-semibold text-vk-error dark:text-vk-error-light">
                {loadMoreError}
              </p>
            )}
            <button
              type="button"
              onClick={() => void loadMore()}
              disabled={loadingMore}
              aria-busy={loadingMore}
              className="dx-btn dx-btn-secondary min-h-11 px-6"
            >
              {loadingMore ? "Loading…" : "Load more posts"}
            </button>
          </div>
        )}

        {!tabLoading &&
          !tabError &&
          activeNextBefore === null &&
          visiblePosts.length > 0 && (
          <div className="px-4 py-8 text-center" role="status">
            <p className="text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
              {q ? "End of results" : "You're all caught up"}
            </p>
            <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
              {q
                ? "That is every post matching your search."
                : "You have seen every post here. New posts will appear at the top."}
            </p>
          </div>
        )}
      </main>

      <aside className="hidden w-[300px] space-y-8 xl:block 2xl:w-[340px]">
        {suggestedSection}
      </aside>
    </div>
  );
}
