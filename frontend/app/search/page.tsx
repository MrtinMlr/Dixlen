"use client";

// Explore (Martin, 2026-12-12, Instagram pattern; audit2 merged
// the old /discover page into here so there is ONE Explore surface
// and one name): suggested people, then the latest real
// posts/reels grid. /discover redirects here.
// Tapping the search pill opens search: Recent searches
// (localStorage), then live real users + posts from /search (AI
// bots labelled AI). No sample tiles, products, streams or people.
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Avatar } from "../../components/Avatar";
import { RealPostTile } from "../../components/ProfileTabs";
import { SafeImage, SafeVideo } from "../../components/SafeMedia";
import { RECENT_SEARCHES_KEY } from "../../components/SearchBar";
import { fmtK } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { AiBadge, BotAvatar } from "../../lib/bot-avatar";
import { botForUsername } from "../../lib/bots";
import {
  isPostSaved,
  purgeSavedPost,
  savedPostIds,
  toggleSavedPost,
  useCollections,
} from "../../lib/local-social";
import {
  IconChevronLeft,
  IconClock,
  IconIgBookmark,
  IconIgPlay,
  IconIgSearch,
  IconPlus,
  IconX,
} from "../../components/icons";
import {
  applyEngagementToList,
  dedupePosts,
  getRealPost,
  hasActiveRealSession,
  listRealPosts,
  listSavedPosts,
  togglePostSave,
  nonStoryPosts,
  sortPostsNewest,
  visiblePosts,
  type PostEngagementDetail,
  type RealPost,
} from "../../lib/posts-api";
import { profileHref } from "../../lib/profile-link";
import { peekStaleCache, resilientLoad } from "../../lib/real-api";
import {
  followSeedOverride,
  searchAll,
  toggleFollowUser,
  type SearchGroup,
  type SearchHashtag,
  type FollowChangedDetail,
  type SocialUser,
} from "../../lib/social-api";
import {
  loadSuggestedPeople,
  type SuggestedPerson,
} from "../../lib/suggestions";

// Edge-to-edge on mobile (cancels the Shell container padding),
// centered with more columns on desktop. 2px gaps, dense flow so
// tall tiles pack like Instagram Explore.
function ExploreGrid({ children }: { children: React.ReactNode }) {
  return (
    <div className="-mx-4 sm:-mx-6 lg:mx-auto lg:max-w-5xl">
      <div className="grid grid-flow-dense grid-cols-3 gap-[2px] lg:grid-cols-4 xl:grid-cols-5">
        {children}
      </div>
    </div>
  );
}

const RECENTS_SHOWN = 5;
const RECENTS_MAX = 30;

function loadRecents(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === "string")
      : [];
  } catch {
    return [];
  }
}

function storeRecents(recents: string[]) {
  try {
    window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(recents));
  } catch {
    /* recents are a convenience, never a blocker */
  }
}

function SearchInner() {
  const { user, realUser } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const qParam = searchParams.get("q") ?? "";
  const focusParam = searchParams.get("focus") !== null;
  const savedParam = searchParams.get("saved") !== null;

  const [view, setView] = useState<"explore" | "search">(
    qParam || focusParam ? "search" : "explore",
  );
  const [query, setQuery] = useState(qParam);
  const [recents, setRecents] = useState<string[]>([]);
  const [showAllRecents, setShowAllRecents] = useState(false);
  const [realUsers, setRealUsers] = useState<SocialUser[]>([]);
  const [realPostResults, setRealPostResults] = useState<RealPost[]>([]);
  const [realGroups, setRealGroups] = useState<SearchGroup[]>([]);
  const [realHashtags, setRealHashtags] = useState<SearchHashtag[]>([]);
  // Result tabs (audit batch B): All keeps the mixed list; the rest
  // filter to one kind. Groups/hashtags come from /search when the
  // backend sends them, else honest client fallbacks (my groups,
  // tags in the returned posts) -- see lib/social-api.ts.
  const [searchTab, setSearchTab] = useState<
    "all" | "people" | "posts" | "groups" | "hashtags"
  >("all");
  const [loading, setLoading] = useState(false);
  const [searchedQuery, setSearchedQuery] = useState("");
  const [showSaved, setShowSaved] = useState(savedParam);
  const [, setSaveTick] = useState(0);
  const [exploreRealPosts, setExploreRealPosts] = useState<RealPost[]>([]);
  const [exploreError, setExploreError] = useState(false);
  const [exploreStale, setExploreStale] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [searchStale, setSearchStale] = useState(false);
  const [exploreLoading, setExploreLoading] = useState(true);
  const [suggested, setSuggested] = useState<SuggestedPerson[]>([]);
  const [followed, setFollowed] = useState<Set<string>>(new Set());
  // Usernames whose follow state is KNOWN; suggested-but-unknown
  // renders a disabled "…" button, never an enabled "Follow" that
  // could silently unfollow (the endpoint toggles).
  const [knownFollow, setKnownFollow] = useState<Set<string>>(new Set());
  const [followBusy, setFollowBusy] = useState<string | null>(null);
  const [confirmUnfollow, setConfirmUnfollow] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingSaveRef = useRef(false);
  const meUsernameRef = useRef<string | null>(null);
  meUsernameRef.current = realUser?.username ?? user?.username ?? null;
  const runSeqRef = useRef(0);


  useEffect(() => {
    setRecents(loadRecents());
  }, []);

  const saveRecent = useCallback((raw: string) => {
    const q = raw.trim();
    if (!q) return;
    setRecents((prev) => {
      const next = [
        q,
        ...prev.filter((x) => x.toLowerCase() !== q.toLowerCase()),
      ].slice(0, RECENTS_MAX);
      storeRecents(next);
      return next;
    });
  }, []);

  const removeRecent = (item: string) => {
    setRecents((prev) => {
      const next = prev.filter((x) => x !== item);
      storeRecents(next);
      return next;
    });
  };

  const clearRecents = () => {
    setRecents([]);
    setShowAllRecents(false);
    storeRecents([]);
  };

  // Explore is the latest real posts and reels. Transient failure
  // retries with backoff and falls back to the last good grid from
  // the stale cache (banner, not a blank page); only a failure
  // with no cache shows the honest error. Never sample tiles.
  const loadExplore = useCallback(async () => {
    const cached = peekStaleCache<RealPost[]>("explore-posts");
    if (cached) {
      setExploreRealPosts(
        sortPostsNewest(
          nonStoryPosts(visiblePosts(cached.data, meUsernameRef.current)),
        ),
      );
      setExploreLoading(false);
    }
    try {
      const { data, stale } = await resilientLoad("explore-posts", () =>
        listRealPosts({ limit: 60 }),
      );
      // Explore is posts/reels only: stories excluded, deduped by id.
      setExploreRealPosts(
        sortPostsNewest(
          nonStoryPosts(visiblePosts(data, meUsernameRef.current)),
        ),
      );
      setExploreError(false);
      setExploreStale(stale);
    } catch {
      setExploreError(true);
    } finally {
      setExploreLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const seedStartedAt = Date.now();
    loadSuggestedPeople(realUser?.username ?? user?.username ?? null, 8, {
      withFollowState: true,
    })
      .then((people) => {
        if (cancelled) return;
        setSuggested(people);
        // Seed Following from the server: someone already followed
        // must read "Following" (tap asks to confirm unfollow),
        // never "Follow" (which would unfollow on tap). Merge, and
        // never overwrite a toggle confirmed after the seed started
        // -- that flipped buttons back on their own (audit-7).
        const known = new Set<string>();
        setFollowed((prev) => {
          const next = new Set(prev);
          for (const person of people) {
            const following =
              followSeedOverride(person.username, seedStartedAt) ??
              (person.followState === "unknown"
                ? undefined
                : person.followState === "following");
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
        /* suggestions are optional; the grid still works */
      });
    return () => {
      cancelled = true;
    };
  }, [realUser?.username, user?.username]);

  useEffect(() => {
    const onFollowChanged = (event: Event) => {
      const detail = (event as CustomEvent<FollowChangedDetail>).detail;
      if (!detail) return;
      setKnownFollow((prev) => new Set(prev).add(detail.username));
      setFollowed((prev) => {
        const updated = new Set(prev);
        if (detail.following) updated.add(detail.username);
        else updated.delete(detail.username);
        return updated;
      });
    };
    window.addEventListener("dixlen:follow-changed", onFollowChanged);
    return () =>
      window.removeEventListener("dixlen:follow-changed", onFollowChanged);
  }, []);

  const followSuggested = async (username: string, next: boolean) => {
    // Fail-safe: never toggle on unknown state (could unfollow).
    if (followBusy || !knownFollow.has(username)) return;
    setFollowBusy(username);
    // Optimistic: the button flips to Following (or back to Follow
    // after a confirmed unfollow) on tap, not seconds later when
    // the request lands. Reverted if the server disagrees/fails.
    setFollowed((prev) => {
      const updated = new Set(prev);
      if (next) updated.add(username);
      else updated.delete(username);
      return updated;
    });
    try {
      const res = await toggleFollowUser(username);
      setFollowed((prev) => {
        const updated = new Set(prev);
        if (res.following) updated.add(username);
        else updated.delete(username);
        return updated;
      });
    } catch {
      setFollowed((prev) => {
        const updated = new Set(prev);
        if (next) updated.delete(username);
        else updated.add(username);
        return updated;
      });
    } finally {
      setFollowBusy(null);
    }
  };

  useEffect(() => {
    void loadExplore();
    const onPublished = () => void loadExplore();
    const onDeleted = (event: Event) => {
      const id = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (id) {
        purgeSavedPost(id);
        setExploreRealPosts((prev) => prev.filter((post) => post.id !== id));
        setRealPostResults((prev) => prev.filter((post) => post.id !== id));
        setFetchedSaved((prev) => prev.filter((post) => post.id !== id));
        setBackendSaved((prev) => prev.filter((post) => post.id !== id));
      }
      void loadExplore();
    };
    const onEngagement = (event: Event) => {
      const detail = (event as CustomEvent<PostEngagementDetail>).detail;
      if (!detail) return;
      setExploreRealPosts((prev) => applyEngagementToList(prev, detail));
      setRealPostResults((prev) => applyEngagementToList(prev, detail));
      setBackendSaved((prev) =>
        detail.patch?.saved_by_me === false
          ? prev.filter((post) => post.id !== detail.id)
          : applyEngagementToList(prev, detail),
      );
    };
    window.addEventListener("dixlen:post-published", onPublished);
    window.addEventListener("dixlen:post-deleted", onDeleted);
    window.addEventListener("dixlen:post-engagement", onEngagement);
    return () => {
      window.removeEventListener("dixlen:post-published", onPublished);
      window.removeEventListener("dixlen:post-deleted", onDeleted);
      window.removeEventListener("dixlen:post-engagement", onEngagement);
    };
  }, [loadExplore]);

  const runSearch = useCallback(
    async (raw: string) => {
      const q = raw.trim();
      const seq = ++runSeqRef.current;
      if (!q) {
        setRealUsers([]);
        setRealPostResults([]);
        setRealGroups([]);
        setRealHashtags([]);
        setSearchedQuery("");
        setLoading(false);
        setSearchError(false);
        setSearchStale(false);
        return;
      }
      setLoading(true);
      setSearchError(false);
      // Retry transient failures; a brief outage serves the last
      // results for this exact query (session cache) with a banner
      // instead of a misleading "No results".
      let real: Awaited<ReturnType<typeof searchAll>>;
      let stale = false;
      try {
        const result = await resilientLoad(
          `search:${q.toLowerCase()}`,
          () => searchAll(q),
          { storage: "session", attempts: 2 },
        );
        real = result.data;
        stale = result.stale;
      } catch {
        if (seq !== runSeqRef.current) return;
        // Distinct error state: previous query's results must not
        // sit under the error pretending to answer this query.
        setRealUsers([]);
        setRealPostResults([]);
        setRealGroups([]);
        setRealHashtags([]);
        setSearchStale(false);
        setSearchError(true);
        setSearchedQuery(q);
        setLoading(false);
        pendingSaveRef.current = false;
        return;
      }
      if (seq !== runSeqRef.current) return;
      const users = real.users ?? [];
      // Search results never carry stories; dedupe by post id.
      const posts = nonStoryPosts(
        visiblePosts(real.posts ?? [], meUsernameRef.current),
      );
      setRealUsers(users);
      setRealPostResults(posts);
      setRealGroups(real.groups ?? []);
      setRealHashtags(real.hashtags ?? []);
      setSearchedQuery(q);
      setSearchStale(stale);
      setLoading(false);
      const anyResults =
        users.length +
          posts.length +
          (real.groups?.length ?? 0) +
          (real.hashtags?.length ?? 0) >
        0;
      if (pendingSaveRef.current && anyResults) saveRecent(q);
      pendingSaveRef.current = false;
    },
    [saveRecent],
  );

  // Typing = live search, debounced.
  useEffect(() => {
    if (view !== "search") return;
    const timer = window.setTimeout(() => void runSearch(query), 250);
    return () => window.clearTimeout(timer);
  }, [query, view, runSearch]);

  // The URL owns the entry state, in BOTH directions: ?q=/?focus=
  // opens search, ?saved=1 opens Saved, and plain /search (Explore
  // in the nav, back, a fresh link) resets to Explore. The old
  // effect only ever set showSaved=true, so once Saved was opened
  // via ?saved=1 it stayed stuck on every later Explore visit in
  // the same mount. Manual in-page toggles (bookmark button, pill
  // focus) do not change the params, so this never fights them.
  useEffect(() => {
    setShowSaved(savedParam);
    if (qParam) {
      setQuery(qParam);
      setView("search");
      pendingSaveRef.current = true;
    } else if (focusParam) {
      setQuery("");
      setSearchedQuery("");
      setView("search");
    } else {
      setView("explore");
      setQuery("");
      setSearchedQuery("");
      setRealUsers([]);
      setRealPostResults([]);
      setRealGroups([]);
      setRealHashtags([]);
      setLoading(false);
      setShowAllRecents(false);
    }
  }, [qParam, focusParam, savedParam]);

  // Tapping Explore in the nav while already on /search (same URL,
  // so no param change above) still means "back to Explore": drop
  // the Saved filter and any open search. SideRail dispatches this.
  useEffect(() => {
    const reset = () => {
      setShowSaved(false);
      setView("explore");
      setQuery("");
      setSearchedQuery("");
      setRealUsers([]);
      setRealPostResults([]);
      setRealGroups([]);
      setRealHashtags([]);
      setLoading(false);
      setShowAllRecents(false);
      if (qParam || focusParam || savedParam) router.replace("/search");
      inputRef.current?.blur();
    };
    window.addEventListener("dixlen:explore-reset", reset);
    return () => window.removeEventListener("dixlen:explore-reset", reset);
  }, [qParam, focusParam, savedParam, router]);

  // Autofocus the pill when the search view opens.
  useEffect(() => {
    if (view === "search") inputRef.current?.focus();
  }, [view]);

  // TopBar pill (desktop) asks us to open + focus while already here.
  useEffect(() => {
    const open = () => {
      setView("search");
      window.setTimeout(() => inputRef.current?.focus(), 0);
    };
    window.addEventListener("dixlen:search-open", open);
    return () => window.removeEventListener("dixlen:search-open", open);
  }, []);

  const openSearch = () => {
    setShowSaved(false);
    setView("search");
  };

  const backToExplore = () => {
    setView("explore");
    setQuery("");
    setSearchedQuery("");
    setRealUsers([]);
    setRealPostResults([]);
    setRealGroups([]);
    setRealHashtags([]);
    setLoading(false);
    setShowAllRecents(false);
    setShowSaved(false);
    if (qParam || focusParam || savedParam) router.replace("/search");
    inputRef.current?.blur();
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    pendingSaveRef.current = true;
    void runSearch(q);
    router.replace(`/search?q=${encodeURIComponent(q)}`);
  };

  const pickRecent = (item: string) => {
    setQuery(item);
    pendingSaveRef.current = true;
    inputRef.current?.focus();
  };

  const meUsername = realUser?.username ?? user?.username ?? null;
  // Saved is account-backed in real mode: GET /me/saved-posts is
  // the source of truth (most recently saved first), unsave goes
  // through DELETE /posts/:id/save. The device-local collections
  // store is only the demo-mode fallback, labelled as such below.
  const savedIsBackend = Boolean(realUser) && hasActiveRealSession();
  useCollections(meUsername);
  const savedIds =
    !savedIsBackend && meUsername ? savedPostIds(meUsername) : [];
  const [fetchedSaved, setFetchedSaved] = useState<RealPost[]>([]);
  const [backendSaved, setBackendSaved] = useState<RealPost[]>([]);
  const [savedLoading, setSavedLoading] = useState(false);
  const [savedError, setSavedError] = useState("");
  const [saveBusyId, setSaveBusyId] = useState<string | null>(null);
  const [savedReloadTick, setSavedReloadTick] = useState(0);

  useEffect(() => {
    if (!showSaved || !savedIsBackend) return;
    let cancelled = false;
    setSavedLoading(true);
    setSavedError("");
    listSavedPosts(100)
      .then((posts) => {
        if (!cancelled)
          setBackendSaved(posts.filter((post) => post.kind !== "story"));
      })
      .catch(() => {
        if (!cancelled)
          setSavedError(
            "Your saved posts could not be loaded. Check your connection and try again.",
          );
      })
      .finally(() => {
        if (!cancelled) setSavedLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [showSaved, savedIsBackend, realUser?.username, savedReloadTick]);

  // A save/unsave on another surface (feed card, reels) agrees here
  // at once: unsaved leaves the grid, newly saved joins the front.
  useEffect(() => {
    const onSaveChanged = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          id?: string;
          saved?: boolean;
          post?: RealPost | null;
        }>
      ).detail;
      if (!detail?.id) return;
      setBackendSaved((prev) => {
        if (!detail.saved)
          return prev.filter((post) => post.id !== detail.id);
        if (prev.some((post) => post.id === detail.id)) return prev;
        return detail.post ? [detail.post, ...prev] : prev;
      });
    };
    window.addEventListener("dixlen:post-save-changed", onSaveChanged);
    return () =>
      window.removeEventListener("dixlen:post-save-changed", onSaveChanged);
  }, []);

  const savedIdsKey = savedIds.join(",");
  useEffect(() => {
    // Demo fallback only: fetch device-saved posts by id when they
    // are outside the Explore window.
    if (!showSaved || savedIsBackend || !meUsername) return;
    const ids = savedIdsKey ? savedIdsKey.split(",") : [];
    const known = new Set(exploreRealPosts.map((post) => post.id));
    const missing = ids.filter((id) => !known.has(id)).slice(0, 100);
    if (missing.length === 0) {
      setFetchedSaved([]);
      return;
    }
    let cancelled = false;
    setSavedLoading(true);
    Promise.all(
      missing.map((id) => getRealPost(id).catch(() => null)),
    )
      .then((posts) => {
        if (!cancelled) {
          setFetchedSaved(
            posts.filter((post): post is RealPost => post !== null),
          );
        }
      })
      .finally(() => {
        if (!cancelled) setSavedLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // exploreRealPosts identity changes on load; ids are the input.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showSaved, savedIsBackend, meUsername, savedIdsKey]);
  const savedPosts = savedIsBackend
    ? dedupePosts(backendSaved).filter((post) => post.kind !== "story")
    : meUsername
      ? sortPostsNewest(
          dedupePosts([...exploreRealPosts, ...fetchedSaved]).filter(
            (post) =>
              post.kind !== "story" && isPostSaved(meUsername, post.id),
          ),
        )
      : [];
  const toggleSave = useCallback(
    async (id: string) => {
      if (!meUsername || saveBusyId) return;
      if (!savedIsBackend) {
        toggleSavedPost(meUsername, id);
        setSaveTick((v) => v + 1);
        return;
      }
      // Backend unsave: optimistic removal, restored exactly if the
      // server disagrees/fails. saved_by_me in the response decides.
      const removed = backendSaved.find((post) => post.id === id);
      const removedIndex = backendSaved.findIndex((post) => post.id === id);
      setSaveBusyId(id);
      setSavedError("");
      setBackendSaved((prev) => prev.filter((post) => post.id !== id));
      try {
        const res = await togglePostSave(id, true);
        if (res.saved && removed) {
          setBackendSaved((prev) => {
            const next = [...prev];
            next.splice(Math.min(removedIndex, next.length), 0, {
              ...removed,
              saved_by_me: true,
              save_count: res.save_count,
            });
            return next;
          });
        }
      } catch {
        if (removed) {
          setBackendSaved((prev) => {
            if (prev.some((post) => post.id === id)) return prev;
            const next = [...prev];
            next.splice(Math.min(removedIndex, next.length), 0, removed);
            return next;
          });
        }
        setSavedError("Could not remove that saved post. Try again.");
      } finally {
        setSaveBusyId(null);
      }
    },
    [meUsername, saveBusyId, savedIsBackend, backendSaved],
  );

  const trimmed = query.trim();
  const hasRealResults =
    realUsers.length > 0 ||
    realPostResults.length > 0 ||
    realGroups.length > 0 ||
    realHashtags.length > 0;
  const tabCounts = {
    all: realUsers.length + realPostResults.length + realGroups.length + realHashtags.length,
    people: realUsers.length,
    posts: realPostResults.length,
    groups: realGroups.length,
    hashtags: realHashtags.length,
  };
  const showPeople = searchTab === "all" || searchTab === "people";
  const showPosts = searchTab === "all" || searchTab === "posts";
  const showGroups = searchTab === "all" || searchTab === "groups";
  const showHashtags = searchTab === "all" || searchTab === "hashtags";
  // Pending from the first keystroke, not from when the debounced
  // request starts: while the typed query differs from the last
  // completed one the skeleton shows immediately, so typing never
  // leaves blank seconds (debounce + network) on screen.
  const searchPending =
    trimmed.length > 0 && (loading || searchedQuery !== trimmed);
  const visibleRecents = showAllRecents
    ? recents
    : recents.slice(0, RECENTS_SHOWN);

  const userRow = (
    key: string,
    username: string,
    displayName: string | null,
    avatarUrl: string | null,
    subtitle: string,
    isBot: boolean,
  ) => (
    <li key={key}>
      <Link
        href={profileHref(username)}
        onClick={() => saveRecent(trimmed)}
        className="flex min-h-14 items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-vk-highlight dark:hover:bg-vk-dark-alt"
      >
        {isBot || botForUsername(username) ? (
          <BotAvatar username={username} size={44} />
        ) : (
          <Avatar
            username={username}
            displayName={displayName}
            avatarUrl={avatarUrl}
            size="sm"
            ring={false}
          />
        )}
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="break-words text-[15px] font-semibold leading-snug text-vk-text dark:text-vk-dark-text">
              {displayName || username}
            </span>
            {isBot && <AiBadge />}
          </span>
          <span className="block break-words text-[13px] leading-snug text-vk-text-alt dark:text-vk-dark-muted">
            {subtitle}
          </span>
        </span>
      </Link>
    </li>
  );

  return (
    <div>
      <h1 className="sr-only">Explore</h1>

      {/* Search pill row: back (in search view) + pill + saved. */}
      {/* Fixed-width slots on both sides: the pill never shifts or
          resizes when back/saved swap or the clear button appears. */}
      <div className="mx-auto flex max-w-5xl items-center gap-1 pb-3">
        {view === "search" ? (
          <button
            type="button"
            onClick={backToExplore}
            aria-label="Back to Explore"
            className="dx-icon-btn shrink-0"
          >
            <IconChevronLeft className="h-6 w-6" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event("dixlen:create"))}
            aria-label="Create"
            className="dx-icon-btn shrink-0"
          >
            <IconPlus className="h-6 w-6" />
          </button>
        )}
        <form
          role="search"
          onSubmit={submit}
          className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full bg-vk-highlight pl-4 pr-1.5 transition-colors focus-within:bg-white focus-within:ring-2 focus-within:ring-vk-violet dark:bg-vk-dark-alt dark:focus-within:bg-vk-dark-card"
        >
          <IconIgSearch className="h-5 w-5 shrink-0 text-vk-text-alt2 dark:text-vk-dark-muted" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={openSearch}
            onClick={openSearch}
            placeholder="Search people and posts"
            aria-label="Search Dixlen"
            autoComplete="off"
            className="min-w-0 flex-1 bg-transparent text-base text-vk-text outline-none placeholder:text-vk-text-alt2 dark:text-vk-dark-text dark:placeholder:text-vk-dark-muted2 [&::-webkit-search-cancel-button]:hidden"
          />
          <button
            type="button"
            onClick={backToExplore}
            aria-label="Clear search and back to Explore"
            aria-hidden={!query}
            tabIndex={query ? 0 : -1}
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-vk-text-alt dark:text-vk-dark-muted ${
              query ? "" : "invisible"
            }`}
          >
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-vk-border dark:bg-vk-dark-border">
              <IconX className="h-3 w-3" />
            </span>
          </button>
        </form>
        {view === "explore" ? (
          <button
            type="button"
            onClick={() => setShowSaved((v) => !v)}
            aria-pressed={showSaved}
            aria-label="Saved"
            className="dx-icon-btn shrink-0"
          >
            <IconIgBookmark filled={showSaved} className="h-6 w-6" />
          </button>
        ) : (
          <span className="h-11 w-11 shrink-0" aria-hidden="true" />
        )}
      </div>

      {view === "explore" && !showSaved && suggested.length > 0 && (
        <section aria-label="Suggested people" className="mx-auto max-w-5xl pb-4">
          <h2 className="px-1 pb-2 text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
            Suggested people
          </h2>
          <ul className="dx-no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-1">
            {suggested.map((person) => (
              <li
                key={person.username}
                className="flex w-36 shrink-0 flex-col items-center rounded-2xl border border-vk-divider px-3 py-4 text-center dark:border-vk-dark-border"
              >
                <Link
                  href={profileHref(person.username)}
                  className="flex min-h-11 flex-col items-center gap-2 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet"
                >
                  <Avatar
                    username={person.username}
                    displayName={person.displayName}
                    avatarUrl={person.avatarUrl}
                    isBot={person.isBot}
                    size="md"
                    ring={false}
                  />
                  <span className="flex max-w-full items-center gap-1.5">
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
                    className="block max-w-full truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted"
                  >
                    @{person.username} · {person.reason}
                  </span>
                </Link>
                {confirmUnfollow === person.username ? (
                  <span className="mt-3 flex w-full flex-col gap-1">
                    <button
                      type="button"
                      disabled={followBusy === person.username}
                      aria-busy={followBusy === person.username}
                      aria-label={`Unfollow @${person.username}`}
                      onClick={() => {
                        setConfirmUnfollow(null);
                        void followSuggested(person.username, false);
                      }}
                      className="dx-chip min-h-11 w-full justify-center whitespace-nowrap text-vk-error dark:text-vk-error-light"
                    >
                      Unfollow?
                    </button>
                    <button
                      type="button"
                      autoFocus
                      onClick={() => setConfirmUnfollow(null)}
                      className="dx-chip min-h-11 w-full justify-center"
                    >
                      Keep following
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={
                      followBusy === person.username ||
                      !knownFollow.has(person.username)
                    }
                    aria-busy={followBusy === person.username}
                    aria-pressed={
                      knownFollow.has(person.username)
                        ? followed.has(person.username)
                        : undefined
                    }
                    aria-label={
                      !knownFollow.has(person.username)
                        ? `Checking follow status for @${person.username}`
                        : followed.has(person.username)
                          ? `Following @${person.username}. Tap to unfollow`
                          : `Follow @${person.username}`
                    }
                    onClick={() =>
                      followed.has(person.username)
                        ? setConfirmUnfollow(person.username)
                        : void followSuggested(person.username, true)
                    }
                    className="dx-chip mt-3 min-h-11 w-full justify-center"
                  >
                    {!knownFollow.has(person.username)
                      ? "…"
                      : followed.has(person.username)
                        ? "Following"
                        : "Follow"}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {view === "explore" &&
        (showSaved ? (
          savedPosts.length === 0 ? (
            <div className="py-12 text-center">
              {!savedLoading && !savedError && (
                <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
                  Nothing saved yet
                </h2>
              )}
              <p
                role={savedError ? "alert" : undefined}
                className="mt-1 text-sm text-vk-text-alt dark:text-vk-dark-muted"
              >
                {savedLoading
                  ? "Loading your saved posts…"
                  : savedError
                    ? savedError
                    : savedIds.length > 0
                      ? "Your saved posts could not be loaded. They may have been deleted."
                      : "Tap the bookmark on any post or reel and it will show up here."}
              </p>
              {!savedIsBackend && (
                <p className="mt-1 text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                  In demo mode, saved posts stay on this device only.
                </p>
              )}
              {savedError ? (
                <button
                  type="button"
                  onClick={() => setSavedReloadTick((v) => v + 1)}
                  className="dx-btn dx-btn-primary mt-4 min-h-11 px-5"
                >
                  Try again
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowSaved(false)}
                  className="dx-btn dx-btn-primary mt-4 min-h-11 px-5"
                >
                  Explore Dixlen
                </button>
              )}
            </div>
          ) : (
            <>
              {!savedIsBackend && (
                <p className="mx-auto max-w-5xl px-1 pb-3 text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                  In demo mode, saved posts stay on this device only.
                </p>
              )}
              {savedError && (
                <p
                  role="alert"
                  className="mx-auto mb-3 max-w-5xl px-1 text-sm font-semibold text-vk-error dark:text-vk-error-light"
                >
                  {savedError}
                </p>
              )}
              <ExploreGrid>
                {savedPosts.map((post) => (
                  <div key={post.id} className="relative">
                    <RealPostTile post={post} />
                    <button
                      type="button"
                      onClick={() => void toggleSave(post.id)}
                      disabled={saveBusyId === post.id}
                      aria-busy={saveBusyId === post.id}
                      aria-label="Remove from saved"
                      className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center text-white"
                    >
                      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-black/45">
                        <IconIgBookmark
                          filled={post.saved_by_me !== false}
                          className="h-4 w-4"
                        />
                      </span>
                    </button>
                  </div>
                ))}
              </ExploreGrid>
            </>
          )
        ) : exploreRealPosts.length > 0 ? (
          <section aria-label="Explore">
            {(exploreError || exploreStale) && (
              <p
                role="status"
                className="mx-auto mb-3 max-w-2xl rounded-[10px] bg-vk-highlight px-4 py-3 text-sm font-medium text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"
              >
                {exploreStale
                  ? "Connection hiccup — showing saved posts while we retry. "
                  : "New posts could not be loaded. "}
                <button
                  type="button"
                  onClick={() => void loadExplore()}
                  className="font-semibold text-vk-violet-ink dark:text-vk-violet-light hover:underline"
                >
                  Try again
                </button>
              </p>
            )}
            <ExploreGrid>
              {exploreRealPosts.map((post, i) => (
                <RealPostTile
                  key={post.id}
                  post={post}
                  tall={i === 0 && post.media_url !== null}
                />
              ))}
            </ExploreGrid>
          </section>
        ) : exploreLoading ? (
          <ExploreGrid>
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <span key={i} className="dx-skeleton aspect-[3/4]" aria-hidden="true" />
            ))}
          </ExploreGrid>
        ) : (
          <div className="py-12 text-center">
            <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
              {exploreError
                ? "Posts could not be loaded. Check your connection."
                : "No posts yet. Nothing has been published on Dixlen yet. Be the first."}
            </p>
            <button
              type="button"
              onClick={() =>
                exploreError
                  ? void loadExplore()
                  : window.dispatchEvent(new Event("dixlen:create"))
              }
              className="dx-btn dx-btn-primary mt-4 min-h-11 px-5"
            >
              {exploreError ? "Try again" : "Create with +"}
            </button>
          </div>
        ))}

      {view === "search" && !trimmed && (
        <section aria-label="Recent searches" className="mx-auto max-w-2xl">
          <p className="px-2 pb-1 pt-1 text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
            Results appear as you type — no need to press Enter. Clear
            the search to go back to Explore.
          </p>
          {recents.length === 0 ? (
            <p className="px-2 py-10 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
              Search for people and posts. Your recent searches will
              show up here.
            </p>
          ) : (
            <>
              <div className="flex items-center justify-between px-2 pb-1 pt-2">
                <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
                  Recent
                </h2>
                {recents.length > RECENTS_SHOWN && !showAllRecents ? (
                  <button
                    type="button"
                    onClick={() => setShowAllRecents(true)}
                    className="flex min-h-11 items-center px-2 text-sm font-semibold text-vk-violet-ink dark:text-vk-violet-light hover:underline"
                  >
                    See all
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={clearRecents}
                    className="flex min-h-11 items-center px-2 text-sm font-semibold text-vk-violet-ink dark:text-vk-violet-light hover:underline"
                  >
                    Clear all
                  </button>
                )}
              </div>
              <ul>
                {visibleRecents.map((item) => (
                  <li key={item} className="flex items-center">
                    <button
                      type="button"
                      onClick={() => pickRecent(item)}
                      className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors hover:bg-vk-highlight dark:hover:bg-vk-dark-alt"
                    >
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-vk-border text-vk-text-alt dark:border-vk-dark-border dark:text-vk-dark-muted">
                        <IconClock className="h-5 w-5" />
                      </span>
                      <span className="min-w-0 flex-1 break-words text-[15px] font-semibold leading-snug text-vk-text dark:text-vk-dark-text">
                        {item}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => removeRecent(item)}
                      aria-label={`Remove ${item} from recent searches`}
                      className="dx-icon-btn shrink-0 text-vk-text-alt dark:text-vk-dark-muted"
                    >
                      <IconX className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
              {showAllRecents && recents.length > RECENTS_SHOWN && (
                <button
                  type="button"
                  onClick={clearRecents}
                  className="mt-2 flex min-h-11 items-center px-2 text-sm font-semibold text-vk-violet-ink dark:text-vk-violet-light hover:underline"
                >
                  Clear all
                </button>
              )}
            </>
          )}
        </section>
      )}

      {view === "search" && trimmed && (
        <div className="mx-auto max-w-2xl" aria-busy={searchPending}>
          {searchPending && (
            <div className="animate-pulse space-y-4 px-2 pt-4" aria-busy="true" aria-label="Searching">
              <p className="sr-only" role="status">Searching…</p>
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-center gap-3">
                  <span className="dx-skeleton h-11 w-11 shrink-0 rounded-full" />
                  <span className="min-w-0 flex-1 space-y-2">
                    <span className="block h-3.5 w-2/5 rounded bg-vk-highlight dark:bg-vk-dark-alt" />
                    <span className="block h-3 w-3/5 rounded bg-vk-highlight dark:bg-vk-dark-alt" />
                  </span>
                </div>
              ))}
            </div>
          )}

          {searchStale && hasRealResults && (
            <p
              role="status"
              className="mb-3 rounded-[10px] bg-vk-highlight px-4 py-3 text-sm font-medium text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"
            >
              Connection hiccup — showing saved results.{" "}
              <button
                type="button"
                onClick={() => void runSearch(trimmed)}
                className="font-semibold text-vk-violet-ink dark:text-vk-violet-light hover:underline"
              >
                Try again
              </button>
            </p>
          )}

          {!loading && searchError && searchedQuery === trimmed && (
            <div className="py-14 text-center">
              <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
                Search could not reach Dixlen
              </h2>
              <p className="mt-1 text-sm text-vk-text-alt dark:text-vk-dark-muted">
                This is a connection problem, not an empty result.
              </p>
              <button
                type="button"
                onClick={() => void runSearch(trimmed)}
                className="dx-btn dx-btn-primary mt-4 min-h-11 px-5"
              >
                Try again
              </button>
            </div>
          )}

          {!loading && !searchError && searchedQuery === trimmed && !hasRealResults && (
            <div className="py-14 text-center">
              <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
                No results for &ldquo;{trimmed}&rdquo;
              </h2>
              <p className="mt-1 text-sm text-vk-text-alt dark:text-vk-dark-muted">
                Check the spelling, or try a shorter word.
              </p>
            </div>
          )}

          {hasRealResults && !searchError && (
            <section
              aria-label="Results"
              className={searchPending ? "opacity-60 transition-opacity" : "transition-opacity"}
            >
              <div
                role="tablist"
                aria-label="Search result types"
                className="mb-2 flex gap-1 overflow-x-auto px-1"
              >
                {(
                  [
                    ["all", "All"],
                    ["people", "People"],
                    ["posts", "Posts"],
                    ["groups", "Groups"],
                    ["hashtags", "Hashtags"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={searchTab === key}
                    onClick={() => setSearchTab(key)}
                    className={`min-h-11 shrink-0 rounded-full px-3.5 text-sm font-semibold transition-colors ${
                      searchTab === key
                        ? "bg-vk-violet text-white"
                        : "text-vk-text-alt hover:bg-vk-highlight dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
                    }`}
                  >
                    {label}
                    {tabCounts[key] > 0 ? ` ${tabCounts[key]}` : ""}
                  </button>
                ))}
              </div>
              {tabCounts[searchTab] === 0 && (
                <p className="px-2 py-10 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
                  No {searchTab} match &ldquo;{trimmed}&rdquo;.
                </p>
              )}
              {showPeople && (
              <ul>
                {realUsers.map((u) =>
                  userRow(
                    `real-user-${u.id}`,
                    u.username,
                    u.display_name,
                    u.avatar_url,
                    `@${u.username}${
                      u.is_bot
                        ? " · AI chat"
                        : u.followers_count !== undefined
                          ? ` · ${fmtK(u.followers_count)} followers`
                          : u.posts_count !== undefined
                            ? ` · ${fmtK(u.posts_count)} posts`
                            : u.bio
                              ? ` · ${u.bio}`
                              : ""
                    }`,
                    u.is_bot,
                  ),
                )}
              </ul>
              )}
              {showGroups && realGroups.length > 0 && (
                <ul aria-label="Groups">
                  {realGroups.map((group) => (
                    <li key={`group-${group.conversation_id}`}>
                      <Link
                        href={`/messages/thread?id=${encodeURIComponent(group.conversation_id)}`}
                        onClick={() => saveRecent(trimmed)}
                        className="flex min-h-14 items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-vk-highlight dark:hover:bg-vk-dark-alt"
                      >
                        <Avatar
                          username={group.title}
                          displayName={group.title}
                          avatarUrl={group.avatar_url}
                          size="sm"
                          ring={false}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block break-words text-[15px] font-semibold leading-snug text-vk-text dark:text-vk-dark-text">
                            {group.title}
                          </span>
                          <span className="block break-words text-[13px] capitalize leading-snug text-vk-text-alt dark:text-vk-dark-muted">
                            {group.kind}
                            {group.mine ? " · you are a member" : ""}
                            {group.member_count !== null
                              ? ` · ${fmtK(group.member_count)} members`
                              : ""}
                          </span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {showHashtags && realHashtags.length > 0 && (
                <ul aria-label="Hashtags">
                  {realHashtags.map((hashtag) => (
                    <li key={`tag-${hashtag.tag}`}>
                      <button
                        type="button"
                        onClick={() => {
                          setSearchTab("posts");
                          setQuery(`#${hashtag.tag}`);
                          pendingSaveRef.current = true;
                        }}
                        className="flex min-h-14 w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors hover:bg-vk-highlight dark:hover:bg-vk-dark-alt"
                      >
                        <span
                          aria-hidden="true"
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-vk-border text-base font-bold text-vk-text-alt dark:border-vk-dark-border dark:text-vk-dark-muted"
                        >
                          #
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block break-words text-[15px] font-semibold leading-snug text-vk-text dark:text-vk-dark-text">
                            #{hashtag.tag}
                          </span>
                          {hashtag.count > 0 && (
                            <span className="block text-[13px] leading-snug text-vk-text-alt dark:text-vk-dark-muted">
                              {fmtK(hashtag.count)}{" "}
                              {hashtag.count === 1 ? "post" : "posts"}
                            </span>
                          )}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {showPosts && realPostResults.length > 0 && (
                <ul>
                  {realPostResults.map((post) => (
                    <li key={`real-post-${post.id}`}>
                      <button
                        type="button"
                        onClick={() => {
                          saveRecent(trimmed);
                          router.push(
                            `/reels?id=${encodeURIComponent(post.id)}`,
                          );
                        }}
                        className="flex min-h-14 w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors hover:bg-vk-highlight dark:hover:bg-vk-dark-alt"
                      >
                        {post.media_url &&
                        post.media_type?.startsWith("video/") ? (
                          <span className="relative h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-vk-highlight dark:bg-vk-dark-alt">
                            <SafeVideo
                              src={post.media_url}
                              label=""
                              tiny
                              className="h-full w-full object-cover"
                            />
                            <span className="absolute inset-0 flex items-center justify-center text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]">
                              <IconIgPlay className="h-4 w-4" />
                            </span>
                          </span>
                        ) : post.media_url ? (
                          <SafeImage
                            src={post.media_url}
                            alt=""
                            tiny
                            className="h-11 w-11 shrink-0 rounded-lg object-cover"
                          />
                        ) : (
                          <span
                            aria-hidden="true"
                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-vk-violet-soft text-[15px] font-bold uppercase text-vk-violet-ink dark:text-vk-violet-light dark:bg-vk-dark-alt"
                          >
                            {(post.caption.trim()[0] ?? post.kind[0] ?? "D")}
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block whitespace-pre-wrap break-words text-[15px] font-semibold leading-snug text-vk-text dark:text-vk-dark-text">
                            {post.caption || `${post.kind} by @${post.author.username}`}
                          </span>
                          <span className="block break-words text-[13px] capitalize leading-snug text-vk-text-alt dark:text-vk-dark-muted">
                            {post.kind} · @{post.author.username}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

        </div>
      )}

    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense
      fallback={
        <div className="animate-pulse space-y-4 px-2 pt-4" aria-busy="true">
          <p className="sr-only" role="status">
            Loading search
          </p>
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-3" aria-hidden="true">
              <span className="dx-skeleton h-11 w-11 shrink-0 rounded-full" />
              <span className="min-w-0 flex-1 space-y-2">
                <span className="block h-3.5 w-2/5 rounded bg-vk-highlight dark:bg-vk-dark-alt" />
                <span className="block h-3 w-3/5 rounded bg-vk-highlight dark:bg-vk-dark-alt" />
              </span>
            </div>
          ))}
        </div>
      }
    >
      <SearchInner />
    </Suspense>
  );
}
