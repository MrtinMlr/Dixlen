"use client";

// Search / Explore (Martin, 2026-12-12, Instagram pattern): the
// Explore grid is the default browse surface. Tapping or focusing
// the search pill opens the search view — pill autofocused, Recent
// searches (localStorage, per-item remove, See all, Clear all), and
// typing runs a live search: real users + posts from the backend
// /search first, demo results after, labelled Demo. Tapping a user
// goes to /@username; tapping a post opens its detail (reels go to
// /reels). Back returns to the grid. Successful searches are saved
// to recents.
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Avatar } from "../../components/Avatar";
import { RealPostDetail, RealPostTile } from "../../components/ProfileTabs";
import { RECENT_SEARCHES_KEY } from "../../components/SearchBar";
import {
  api,
  fmtK,
  groupMembersCount,
  type GroupView,
  type PostView,
  type ProfileView,
} from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { assetUrl } from "../../lib/asset";
import { AiBadge, BotAvatar } from "../../lib/bot-avatar";
import { botForUsername } from "../../lib/bots";
import { IS_DEMO } from "../../lib/demo";
import { DEMO_POSTS, DEMO_PRODUCTS, DEMO_STREAMS, demoAuthor } from "../../lib/demo-data";
import { money } from "../../components/DemoSections";
import {
  IconChevronLeft,
  IconClock,
  IconIgBookmark,
  IconIgEye,
  IconIgHeart,
  IconIgPlay,
  IconIgSearch,
  IconX,
} from "../../components/icons";
import { DEMO_REELS } from "../../lib/demo-reels";
import {
  listRealPosts,
  type RealPost,
} from "../../lib/posts-api";
import { profileHref } from "../../lib/profile-link";
import { searchAll, type SocialUser } from "../../lib/social-api";

type ExploreTile = {
  id: string;
  kind: "photo" | "reel" | "video" | "stream" | "product";
  href: string;
  title: string;
  image?: string;
  // Eye + count only where the demo data really carries a view
  // count (live stream viewers). Reel tiles show heart + likes,
  // which is what the data has; no view counts are invented.
  views?: number;
  likes?: number;
  price?: number;
  tall?: boolean;
};

// The Explore grid: reels, photo posts, live streams, products and
// member photos interleaved in a fixed mixed order, with an
// occasional two-row tall tile like Instagram Explore. Demo-only;
// the normal app has no demo world, so the grid is empty there.
function buildExploreTiles(): ExploreTile[] {
  const tiles: ExploreTile[] = [];
  const photoPosts = DEMO_POSTS.filter((p) => p.image_url);
  const videoPost = DEMO_POSTS.find((p) => p.media?.kind === "video");
  const live = DEMO_STREAMS.filter((s) => s.live);
  const avatarUsers = ["neko", "sarah", "dex", "tim", "bearded", "goo", "alice", "bob", "marina", "nick"];

  const pushReel = (i: number, tall = false) => {
    const r = DEMO_REELS[i];
    if (!r) return;
    tiles.push({
      id: `tile-${r.id}`,
      kind: "reel",
      image: assetUrl(r.image),
      href: "/reels",
      title: `Reel by @${r.author.username}: ${r.headline}`,
      likes: r.likes,
      tall,
    });
  };
  const pushPhotoPost = (i: number, tall = false) => {
    const post = photoPosts[i];
    if (!post?.image_url) return;
    tiles.push({
      id: `tile-${post.id}`,
      kind: "photo",
      image: post.image_url,
      href: `/posts/${post.id}`,
      title: `Post by @${post.author.username}`,
      tall,
    });
  };
  const pushProduct = (i: number) => {
    const prod = DEMO_PRODUCTS[i];
    if (!prod) return;
    tiles.push({
      id: `tile-prod-${prod.id}`,
      kind: "product",
      image: demoAuthor(prod.seller_username).avatar_url ?? undefined,
      href: `/marketplace/${prod.slug}`,
      title: prod.name,
      price: prod.price,
    });
  };
  const pushStream = (i: number, tall = false) => {
    const stream = live[i];
    if (!stream) return;
    tiles.push({
      id: `tile-stream-${stream.id}`,
      kind: "stream",
      image: demoAuthor(stream.username).avatar_url ?? undefined,
      href: profileHref(stream.username),
      title: `${demoAuthor(stream.username).display_name}'s stream: ${stream.title}`,
      views: stream.viewers,
      tall,
    });
  };
  const pushAvatar = (i: number) => {
    const username = avatarUsers[i];
    if (!username) return;
    const author = demoAuthor(username);
    tiles.push({
      id: `tile-${username}`,
      kind: "photo",
      image: author.avatar_url ?? undefined,
      href: profileHref(username),
      title: `${author.display_name}'s photo`,
    });
  };

  pushReel(0, true);
  pushPhotoPost(0);
  pushStream(0);
  pushAvatar(0);
  pushReel(1);
  pushProduct(0);
  pushAvatar(1);
  pushPhotoPost(1);
  if (videoPost) {
    tiles.push({
      id: `tile-${videoPost.id}`,
      kind: "video",
      image: videoPost.author.avatar_url ?? undefined,
      href: `/posts/${videoPost.id}`,
      title: videoPost.media?.title ?? "Video post",
      tall: true,
    });
  }
  pushReel(2);
  pushStream(1);
  pushProduct(1);
  pushAvatar(2);
  pushReel(3);
  pushAvatar(3);
  pushProduct(2);
  pushStream(2, true);
  pushReel(4);
  pushAvatar(4);
  pushProduct(3);
  pushAvatar(5);
  pushReel(5);
  pushStream(3);
  pushProduct(4);
  pushAvatar(6);
  tiles.push({
    id: "tile-cover",
    kind: "photo",
    image: assetUrl("/vk/default-cover.png"),
    href: profileHref("marina"),
    title: "Marina's cover photo",
  });
  pushProduct(5);
  pushAvatar(7);
  pushProduct(6);
  pushAvatar(8);
  pushProduct(7);
  pushAvatar(9);
  return tiles;
}

const PRE_SAVED = new Set(["tile-reel-marina-cosplay", "tile-prod-prod-3", "tile-neko"]);

function ExploreTileView({
  tile,
  saved,
  onToggleSave,
  showSaveButton,
}: {
  tile: ExploreTile;
  saved: boolean;
  onToggleSave: (id: string) => void;
  showSaveButton?: boolean;
}) {
  return (
    <div
      className={`relative overflow-hidden bg-vk-highlight dark:bg-vk-dark-alt ${
        tile.tall ? "row-span-2 h-full" : "aspect-[3/4]"
      }`}
    >
      <Link href={tile.href} aria-label={tile.title} className="absolute inset-0">
        {tile.image && (
          <img
            src={tile.image}
            alt=""
            aria-hidden="true"
            loading="lazy"
            className="absolute inset-0 h-full w-full object-cover"
          />
        )}
      </Link>
      {(tile.kind === "reel" || tile.kind === "video") && (
        <span className="pointer-events-none absolute right-2 top-2 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">
          <IconIgPlay className="h-5 w-5" />
        </span>
      )}
      {tile.kind === "stream" ? (
        <span className="dx-live-badge pointer-events-none absolute left-2 top-2">
          Live
        </span>
      ) : (
        <span className="pointer-events-none absolute left-2 top-2 rounded-md bg-black/55 px-1.5 py-0.5 text-[11px] font-semibold text-white">
          Demo
        </span>
      )}
      {(tile.views !== undefined || tile.likes !== undefined || tile.price !== undefined) && (
        <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/55 to-transparent px-2 pb-1.5 pt-6 text-xs font-semibold text-white">
          <span className="flex items-center gap-1 drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">
            {tile.views !== undefined ? (
              <>
                <IconIgEye className="h-4 w-4" />
                {fmtK(tile.views)}
              </>
            ) : tile.likes !== undefined ? (
              <>
                <IconIgHeart filled className="h-4 w-4" />
                {fmtK(tile.likes)}
              </>
            ) : (
              money(tile.price ?? 0)
            )}
          </span>
        </span>
      )}
      {showSaveButton && (
        <button
          type="button"
          onClick={() => onToggleSave(tile.id)}
          aria-label={`Remove ${tile.title} from saved`}
          className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center text-white"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-black/45">
            <IconIgBookmark filled={saved} className="h-4 w-4" />
          </span>
        </button>
      )}
    </div>
  );
}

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
  const { token } = useAuth();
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
  const [demoUsers, setDemoUsers] = useState<ProfileView[]>([]);
  const [demoPosts, setDemoPosts] = useState<PostView[]>([]);
  const [demoGroups, setDemoGroups] = useState<GroupView[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchedQuery, setSearchedQuery] = useState("");
  const [showSaved, setShowSaved] = useState(savedParam);
  const [saved, setSaved] = useState<Set<string>>(PRE_SAVED);
  const [exploreRealPosts, setExploreRealPosts] = useState<RealPost[]>([]);
  const [exploreError, setExploreError] = useState(false);
  const [selectedReal, setSelectedReal] = useState<RealPost | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingSaveRef = useRef(false);
  const runSeqRef = useRef(0);

  const tiles = useMemo(() => (IS_DEMO ? buildExploreTiles() : []), []);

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

  // Real published posts lead the Explore grid; demo tiles follow,
  // badged. Anonymous fetch is attempted; failure keeps the demo grid.
  const loadExplore = useCallback(async () => {
    try {
      setExploreRealPosts(await listRealPosts({ limit: 60 }));
      setExploreError(false);
    } catch {
      setExploreError(true);
    }
  }, []);

  useEffect(() => {
    void loadExplore();
    const onPublished = () => void loadExplore();
    window.addEventListener("dixlen:post-published", onPublished);
    return () => window.removeEventListener("dixlen:post-published", onPublished);
  }, [loadExplore]);

  const runSearch = useCallback(
    async (raw: string) => {
      const q = raw.trim();
      const seq = ++runSeqRef.current;
      if (!q) {
        setRealUsers([]);
        setRealPostResults([]);
        setDemoUsers([]);
        setDemoPosts([]);
        setDemoGroups([]);
        setSearchedQuery("");
        setLoading(false);
        return;
      }
      setLoading(true);
      const [real, demo] = await Promise.all([
        searchAll(q).catch(() => ({ users: [], posts: [] })),
        api
          .search(token ?? "", q, "all", 10)
          .catch(() => ({ users: [], posts: [], groups: [] })),
      ]);
      if (seq !== runSeqRef.current) return;
      const users = real.users ?? [];
      const posts = real.posts ?? [];
      setRealUsers(users);
      setRealPostResults(posts);
      setDemoUsers(demo.users ?? []);
      setDemoPosts(demo.posts ?? []);
      setDemoGroups(demo.groups ?? []);
      setSearchedQuery(q);
      setLoading(false);
      const anyResults =
        users.length +
          posts.length +
          (demo.users?.length ?? 0) +
          (demo.posts?.length ?? 0) +
          (demo.groups?.length ?? 0) >
        0;
      if (pendingSaveRef.current && anyResults) saveRecent(q);
      pendingSaveRef.current = false;
    },
    [token, saveRecent],
  );

  // Typing = live search, debounced.
  useEffect(() => {
    if (view !== "search") return;
    const timer = window.setTimeout(() => void runSearch(query), 250);
    return () => window.clearTimeout(timer);
  }, [query, view, runSearch]);

  // Arriving with ?q= or ?focus= opens the search view; ?q= also
  // counts as a submitted search for recents.
  useEffect(() => {
    if (qParam) {
      setQuery(qParam);
      setView("search");
      pendingSaveRef.current = true;
    } else if (focusParam) {
      setView("search");
    }
    if (savedParam) setShowSaved(true);
  }, [qParam, focusParam, savedParam]);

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
    setShowAllRecents(false);
    if (qParam || focusParam) router.replace("/search");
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

  const toggleSave = useCallback((id: string) => {
    setSaved((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const savedTiles = tiles.filter((t) => saved.has(t.id));
  const trimmed = query.trim();
  const hasRealResults = realUsers.length > 0 || realPostResults.length > 0;
  const hasDemoResults =
    demoUsers.length > 0 || demoPosts.length > 0 || demoGroups.length > 0;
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
    demo: boolean,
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
            <span className="truncate text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">
              {displayName || username}
            </span>
            {isBot && <AiBadge />}
            {demo && (
              <span className="shrink-0 rounded-md bg-vk-highlight px-1.5 py-0.5 text-[11px] font-semibold text-vk-text-alt dark:bg-vk-dark-alt dark:text-vk-dark-muted">
                Demo
              </span>
            )}
          </span>
          <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
            {subtitle}
          </span>
        </span>
      </Link>
    </li>
  );

  return (
    <div>
      <h1 className="sr-only">Search</h1>

      {/* Search pill row: back (in search view) + pill + saved. */}
      <div className="mx-auto flex max-w-5xl items-center gap-1 pb-3">
        {view === "search" && (
          <button
            type="button"
            onClick={backToExplore}
            aria-label="Back to Explore"
            className="dx-icon-btn shrink-0"
          >
            <IconChevronLeft className="h-6 w-6" />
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
            placeholder="Search"
            aria-label="Search Dixlen"
            autoComplete="off"
            className="min-w-0 flex-1 bg-transparent text-base text-vk-text outline-none placeholder:text-vk-text-alt2 dark:text-vk-dark-text dark:placeholder:text-vk-dark-muted2 [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-vk-text-alt dark:text-vk-dark-muted"
            >
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-vk-border dark:bg-vk-dark-border">
                <IconX className="h-3 w-3" />
              </span>
            </button>
          )}
        </form>
        {view === "explore" && tiles.length > 0 && (
          <button
            type="button"
            onClick={() => setShowSaved((v) => !v)}
            aria-pressed={showSaved}
            aria-label="Saved"
            className="dx-icon-btn shrink-0"
          >
            <IconIgBookmark filled={showSaved} className="h-6 w-6" />
          </button>
        )}
      </div>

      {view === "explore" &&
        (showSaved ? (
          savedTiles.length === 0 ? (
            <div className="py-12 text-center">
              <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
                Nothing saved yet.
              </p>
              <button
                type="button"
                onClick={() => setShowSaved(false)}
                className="dx-btn dx-btn-primary mt-4 min-h-11 px-5"
              >
                Explore Dixlen
              </button>
            </div>
          ) : (
            <ExploreGrid>
              {savedTiles.map((t) => (
                <ExploreTileView
                  key={t.id}
                  tile={t}
                  saved={saved.has(t.id)}
                  onToggleSave={toggleSave}
                  showSaveButton
                />
              ))}
            </ExploreGrid>
          )
        ) : exploreRealPosts.length > 0 || tiles.length > 0 ? (
          <section aria-label="Explore">
            {exploreError && (
              <p
                role="status"
                className="mx-auto mb-3 max-w-2xl rounded-[10px] bg-vk-highlight px-4 py-3 text-sm font-medium text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"
              >
                New posts could not be loaded.{" "}
                <button
                  type="button"
                  onClick={() => void loadExplore()}
                  className="font-semibold text-vk-violet hover:underline"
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
                  onOpen={setSelectedReal}
                />
              ))}
              {tiles.map((t) => (
                <ExploreTileView
                  key={t.id}
                  tile={t}
                  saved={saved.has(t.id)}
                  onToggleSave={toggleSave}
                />
              ))}
            </ExploreGrid>
            {exploreRealPosts.length > 0 && tiles.length > 0 && (
              <p className="mx-auto mt-3 max-w-2xl px-1 text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                Real posts come first. Tiles marked Demo are sample content.
              </p>
            )}
          </section>
        ) : (
          <div className="py-12 text-center">
            <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
              {exploreError
                ? "Posts could not be loaded. Check your connection."
                : "Nothing published yet. Be the first."}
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
                    className="flex min-h-11 items-center px-2 text-sm font-semibold text-vk-violet hover:underline"
                  >
                    See all
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={clearRecents}
                    className="flex min-h-11 items-center px-2 text-sm font-semibold text-vk-violet hover:underline"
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
                      <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">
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
                  className="mt-2 flex min-h-11 items-center px-2 text-sm font-semibold text-vk-violet hover:underline"
                >
                  Clear all
                </button>
              )}
            </>
          )}
        </section>
      )}

      {view === "search" && trimmed && (
        <div className="mx-auto max-w-2xl">
          {loading && (
            <div className="space-y-4 px-2 pt-4" aria-busy="true" aria-label="Searching">
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-center gap-3">
                  <span className="h-11 w-11 shrink-0 rounded-full bg-vk-highlight dark:bg-vk-dark-alt" />
                  <span className="min-w-0 flex-1 space-y-2">
                    <span className="block h-3.5 w-2/5 rounded bg-vk-highlight dark:bg-vk-dark-alt" />
                    <span className="block h-3 w-3/5 rounded bg-vk-highlight dark:bg-vk-dark-alt" />
                  </span>
                </div>
              ))}
            </div>
          )}

          {!loading && searchedQuery === trimmed && !hasRealResults && !hasDemoResults && (
            <div className="py-14 text-center">
              <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
                No results for &ldquo;{trimmed}&rdquo;
              </h2>
              <p className="mt-1 text-sm text-vk-text-alt dark:text-vk-dark-muted">
                Check the spelling, or try a shorter word.
              </p>
            </div>
          )}

          {!loading && hasRealResults && (
            <section aria-label="Results">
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
                    false,
                  ),
                )}
              </ul>
              {realPostResults.length > 0 && (
                <ul>
                  {realPostResults.map((post) => (
                    <li key={`real-post-${post.id}`}>
                      <button
                        type="button"
                        onClick={() => {
                          saveRecent(trimmed);
                          if (post.kind === "reel") router.push("/reels");
                          else setSelectedReal(post);
                        }}
                        className="flex min-h-14 w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors hover:bg-vk-highlight dark:hover:bg-vk-dark-alt"
                      >
                        {post.media_url && !post.media_type?.startsWith("video/") ? (
                          <img
                            src={post.media_url}
                            alt=""
                            aria-hidden="true"
                            className="h-11 w-11 shrink-0 rounded-lg object-cover"
                          />
                        ) : (
                          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-vk-violet-soft text-vk-violet dark:bg-vk-dark-alt">
                            <IconIgPlay className="h-5 w-5" />
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">
                            {post.caption || `${post.kind} by @${post.author.username}`}
                          </span>
                          <span className="block truncate text-[13px] capitalize text-vk-text-alt dark:text-vk-dark-muted">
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

          {!loading && hasDemoResults && (
            <section aria-label="Demo results" className="mt-4">
              <h2 className="px-2 pb-1 text-sm font-bold uppercase tracking-wide text-vk-text-alt dark:text-vk-dark-muted">
                Demo
              </h2>
              <ul>
                {demoUsers.map((u) =>
                  userRow(
                    `demo-user-${u.id}`,
                    u.username,
                    u.display_name,
                    u.avatar_url,
                    `@${u.username} · ${fmtK(u.followers_count)} followers`,
                    false,
                    true,
                  ),
                )}
                {demoGroups.map((g) => (
                  <li key={`demo-group-${g.id}`}>
                    <Link
                      href={`/groups/${g.slug}`}
                      onClick={() => saveRecent(trimmed)}
                      className="flex min-h-14 items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-vk-highlight dark:hover:bg-vk-dark-alt"
                    >
                      <span
                        aria-hidden="true"
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-vk-violet-soft text-base font-bold text-vk-violet dark:bg-vk-dark-alt dark:text-vk-cyan-light"
                      >
                        {g.name.charAt(0)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">
                          {g.name}
                        </span>
                        <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                          Group · {groupMembersCount(g)} members
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
                {demoPosts.map((post) => (
                  <li key={`demo-post-${post.id}`}>
                    <Link
                      href={`/posts/${post.id}`}
                      onClick={() => saveRecent(trimmed)}
                      className="flex min-h-14 items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-vk-highlight dark:hover:bg-vk-dark-alt"
                    >
                      <Avatar
                        username={post.author.username}
                        displayName={post.author.display_name}
                        avatarUrl={post.author.avatar_url}
                        size="sm"
                        ring={false}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">
                          {post.body || `Post by @${post.author.username}`}
                        </span>
                        <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                          Post · @{post.author.username}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      <RealPostDetail
        post={selectedReal}
        onClose={() => setSelectedReal(null)}
        onDeleted={(id) =>
          setExploreRealPosts((prev) => prev.filter((p) => p.id !== id))
        }
      />
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense
      fallback={
        <p className="py-10 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
          Loading search…
        </p>
      }
    >
      <SearchInner />
    </Suspense>
  );
}
