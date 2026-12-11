"use client";

// Search and Explore in one familiar place. The search field comes
// first. With no query it offers recent searches, trending topics and
// the Explore media grid (with a quiet Saved view). With a query it
// shows results under three tabs: All, People, Groups. Posts live in
// All, so nobody has to choose between four near-identical tabs.
// Escape clears the field. People and group rows carry their follow
// or join action on the row itself.
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Avatar } from "../../components/Avatar";
import { PostCard } from "../../components/PostCard";
import { RECENT_SEARCHES_KEY, rememberSearch } from "../../components/SearchBar";
import {
  api,
  ApiError,
  fmtK,
  groupMembersCount,
  type GroupView,
  type PostView,
  type ProfileView,
} from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { assetUrl } from "../../lib/asset";
import { IS_DEMO } from "../../lib/demo";
import { DEMO_POSTS, DEMO_PRODUCTS, DEMO_STREAMS, demoAuthor } from "../../lib/demo-data";
import { DEMO_TRENDING_TOPICS } from "../../lib/demo-discovery";
import { money } from "../../components/DemoSections";
import {
  IconFilm,
  IconIgBookmark,
  IconIgEye,
  IconIgPlay,
  IconIgSearch,
  IconX,
} from "../../components/icons";

type Tab = "all" | "users" | "groups";

const TABS: { key: Tab; label: string }[] = [
  { key: "all", label: "All" },
  { key: "users", label: "People" },
  { key: "groups", label: "Groups" },
];

type ExploreTile = {
  id: string;
  kind: "photo" | "video" | "stream" | "product";
  href: string;
  title: string;
  image?: string;
  initials?: string;
  views?: number;
  viewers?: number;
  price?: number;
};

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w.charAt(0))
    .join("")
    .toUpperCase();
}

// The Explore grid in a fixed mixed order: photos, video, streams and
// products interleaved. Demo-only; the normal app has no demo world,
// so the grid is empty and the page is search plus recent searches.
function buildExploreTiles(): ExploreTile[] {
  const tiles: ExploreTile[] = [];
  const photoPost = DEMO_POSTS.find((p) => p.id === "p5");
  const skyPost = DEMO_POSTS.find((p) => p.id === "p19");
  const videoPost = DEMO_POSTS.find((p) => p.media?.kind === "video");
  const live = DEMO_STREAMS.filter((s) => s.live);
  const avatarUsers = ["neko", "sarah", "dex", "tim", "bearded", "goo", "alice", "bob"];

  const pushPhoto = (id: string, image: string, href: string, title: string) =>
    tiles.push({ id, kind: "photo", image, href, title });
  const pushProduct = (i: number) => {
    const p = DEMO_PRODUCTS[i];
    if (!p) return;
    tiles.push({
      id: `tile-prod-${p.id}`,
      kind: "product",
      href: `/marketplace/${p.slug}`,
      title: p.name,
      initials: initials(p.name),
      price: p.price,
    });
  };
  const pushStream = (i: number) => {
    const s = live[i];
    if (!s) return;
    tiles.push({
      id: `tile-stream-${s.id}`,
      kind: "stream",
      href: `/u/${s.username}`,
      title: `${demoAuthor(s.username).display_name}'s stream: ${s.title}`,
      viewers: s.viewers,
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
      href: `/u/${username}`,
      title: `${author.display_name}'s photo`,
    });
  };

  if (photoPost?.image_url)
    pushPhoto("tile-p5", photoPost.image_url, `/posts/${photoPost.id}`, "Marina's cosplay photo");
  if (videoPost) {
    tiles.push({
      id: "tile-p1",
      kind: "video",
      image: videoPost.author.avatar_url ?? undefined,
      href: `/posts/${videoPost.id}`,
      title: videoPost.media?.title ?? "Video",
      views: 48200,
    });
  }
  pushProduct(0);
  pushStream(0);
  pushAvatar(0);
  pushProduct(1);
  pushStream(1);
  pushAvatar(1);
  pushProduct(2);
  if (skyPost?.image_url)
    pushPhoto("tile-p19", skyPost.image_url, `/posts/${skyPost.id}`, "Clear skies over the city");
  pushStream(2);
  pushAvatar(2);
  pushProduct(3);
  pushAvatar(3);
  pushStream(3);
  pushProduct(4);
  pushAvatar(4);
  pushPhoto("tile-cover", assetUrl("/vk/default-cover.png"), "/u/marina", "Marina's cover photo");
  pushProduct(5);
  pushAvatar(5);
  pushProduct(6);
  pushAvatar(6);
  pushProduct(7);
  pushAvatar(7);
  return tiles;
}

const PRE_SAVED = new Set(["tile-p5", "tile-stream-st1", "tile-prod-prod-3", "tile-neko"]);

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
    <div className="relative aspect-square overflow-hidden bg-vk-highlight dark:bg-vk-dark-alt">
      <Link href={tile.href} aria-label={tile.title} className="absolute inset-0">
        {tile.image ? (
          <img
            src={tile.image}
            alt=""
            aria-hidden="true"
            loading="lazy"
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <span className="absolute inset-0 flex items-center justify-center bg-vk-highlight text-vk-text-alt2 dark:bg-vk-dark-alt dark:text-vk-dark-muted2">
            {tile.kind === "stream" ? (
              <IconFilm className="h-10 w-10" />
            ) : (
              <span className="px-2 text-center text-2xl font-bold">{tile.initials}</span>
            )}
          </span>
        )}
      </Link>
      {tile.kind === "video" && (
        <>
          <span className="pointer-events-none absolute right-2 top-2 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">
            <IconIgPlay className="h-5 w-5" />
          </span>
          <span className="pointer-events-none absolute bottom-2 left-2 flex items-center gap-1 text-xs font-semibold text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">
            <IconIgEye className="h-4 w-4" />
            {fmtK(tile.views ?? 0)}
          </span>
        </>
      )}
      {tile.kind === "stream" && (
        <>
          <span className="pointer-events-none absolute left-2 top-2 flex items-center gap-1.5 rounded-md bg-vk-red px-2 py-1 text-xs font-semibold text-white">
            <span className="h-2 w-2 rounded-full bg-white" />
            Live
          </span>
          <span className="pointer-events-none absolute bottom-2 left-2 flex items-center gap-1 text-xs font-semibold text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">
            <IconIgEye className="h-4 w-4" />
            {fmtK(tile.viewers ?? 0)} watching
          </span>
        </>
      )}
      {tile.kind === "product" && (
        <span className="pointer-events-none absolute bottom-2 left-2 rounded-md bg-black/55 px-2 py-0.5 text-xs font-semibold text-white">
          {money(tile.price ?? 0)}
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

function SearchInner() {
  const { token, user } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const qParam = searchParams.get("q") ?? "";
  const [input, setInput] = useState(qParam);
  const [tab, setTab] = useState<Tab>("all");
  const [users, setUsers] = useState<ProfileView[]>([]);
  const [posts, setPosts] = useState<PostView[]>([]);
  const [groups, setGroups] = useState<GroupView[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState("");
  const [unavailable, setUnavailable] = useState(false);
  const [showSaved, setShowSaved] = useState(false);
  const [saved, setSaved] = useState<Set<string>>(PRE_SAVED);
  const [recent, setRecent] = useState<string[]>([]);
  const [followed, setFollowed] = useState<Set<string>>(new Set());
  const [joined, setJoined] = useState<Record<string, boolean>>({});
  const inputRef = useRef<HTMLInputElement>(null);

  const tiles = useMemo(() => (IS_DEMO ? buildExploreTiles() : []), []);
  const trending = IS_DEMO ? DEMO_TRENDING_TOPICS : [];

  const toggleSave = useCallback((id: string) => {
    setSaved((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY);
      if (raw) setRecent((JSON.parse(raw) as string[]).slice(0, 6));
    } catch {
      /* no recent searches on this device */
    }
  }, []);

  const run = useCallback(
    async (q: string, t: Tab) => {
      const query = q.trim();
      if (!query) {
        setUsers([]);
        setPosts([]);
        setGroups([]);
        setSearched(false);
        return;
      }
      setLoading(true);
      setError("");
      try {
        const res = await api.search(token, query, t, 10);
        setUsers(res.users ?? []);
        setPosts(res.posts ?? []);
        setGroups(res.groups ?? []);
        setSearched(true);
        setUnavailable(false);
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          setUnavailable(true);
          setSearched(true);
        } else {
          setError(err instanceof ApiError ? err.message : "Search failed.");
        }
      } finally {
        setLoading(false);
      }
    },
    [token],
  );

  useEffect(() => {
    setInput(qParam);
    if (qParam.trim()) void run(qParam, tab);
    else {
      setSearched(false);
      setUsers([]);
      setPosts([]);
      setGroups([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qParam]);

  const goSearch = (raw: string) => {
    const q = raw.trim();
    setShowSaved(false);
    rememberSearch(q);
    if (q) {
      setRecent((prev) =>
        [q, ...prev.filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 6),
      );
    }
    router.push(q ? `/search?q=${encodeURIComponent(q)}` : "/search");
    if (q) void run(q, tab);
  };

  const clearSearch = () => {
    setInput("");
    setShowSaved(false);
    if (qParam) router.push("/search");
    inputRef.current?.focus();
  };

  const pickTab = (t: Tab) => {
    setTab(t);
    if (qParam.trim()) void run(qParam, t);
  };

  const toggleFollow = async (username: string) => {
    if (!token || !user) return;
    const isFollowing = followed.has(username);
    setFollowed((prev) => {
      const next = new Set(prev);
      if (isFollowing) next.delete(username);
      else next.add(username);
      return next;
    });
    try {
      if (isFollowing) await api.unfollow(token, username);
      else await api.follow(token, username);
    } catch {
      setFollowed((prev) => {
        const next = new Set(prev);
        if (isFollowing) next.add(username);
        else next.delete(username);
        return next;
      });
    }
  };

  const toggleJoin = async (group: GroupView) => {
    if (!token || !user) return;
    const isJoined = joined[group.slug] ?? group.is_member;
    setJoined((prev) => ({ ...prev, [group.slug]: !isJoined }));
    try {
      if (isJoined) await api.leaveGroup(token, group.slug);
      else await api.joinGroup(token, group.slug);
    } catch {
      setJoined((prev) => ({ ...prev, [group.slug]: isJoined }));
    }
  };

  const anyResults = users.length > 0 || posts.length > 0 || groups.length > 0;
  const savedTiles = tiles.filter((t) => saved.has(t.id));
  const showPeople = tab === "all" || tab === "users";
  const showGroups = tab === "all" || tab === "groups";
  const showPosts = tab === "all";

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="sr-only">Search</h1>
      <div className="flex items-center gap-2">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            goSearch(input);
          }}
          role="search"
          className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full bg-vk-highlight pl-4 pr-1.5 transition-colors focus-within:bg-white focus-within:ring-2 focus-within:ring-vk-violet dark:bg-vk-dark-alt dark:focus-within:bg-vk-dark-card"
        >
          <IconIgSearch className="h-5 w-5 shrink-0 text-vk-text-alt2 dark:text-vk-dark-muted" />
          <input
            ref={inputRef}
            type="search"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              if (input || qParam) clearSearch();
              else inputRef.current?.blur();
            }}
            placeholder="Search people, groups and posts"
            aria-label="Search Dixlen"
            autoComplete="off"
            className="min-w-0 flex-1 bg-transparent text-[15px] text-vk-text outline-none placeholder:text-vk-text-alt2 dark:text-vk-dark-text dark:placeholder:text-vk-dark-muted2 [&::-webkit-search-cancel-button]:hidden"
          />
          {input && (
            <button
              type="button"
              onClick={clearSearch}
              aria-label="Clear search"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-vk-text-alt transition-colors hover:bg-vk-hover hover:text-vk-text dark:text-vk-dark-muted dark:hover:bg-vk-dark-border dark:hover:text-vk-dark-text"
            >
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-vk-border dark:bg-vk-dark-border">
                <IconX className="h-3 w-3" />
              </span>
            </button>
          )}
        </form>
        {tiles.length > 0 && (
          <button
            type="button"
            onClick={() => setShowSaved((v) => !v)}
            aria-pressed={showSaved}
            className={`dx-btn shrink-0 px-4 ${showSaved ? "dx-btn-secondary" : "dx-btn-outline"}`}
          >
            <IconIgBookmark filled={showSaved} className="h-5 w-5" />
            <span className="hidden sm:inline">Saved</span>
            <span className="sr-only sm:hidden">Saved</span>
          </button>
        )}
      </div>

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-medium text-vk-error dark:bg-red-950/40"
        >
          {error}
        </p>
      )}

      {!searched && !loading && (
        <>
          {showSaved ? (
            <>
              <h2 className="mt-6 text-base font-semibold text-vk-text dark:text-vk-dark-text">
                Saved
              </h2>
              {savedTiles.length === 0 ? (
                <div className="py-12 text-center">
                  <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
                    Nothing saved yet.
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowSaved(false)}
                    className="dx-btn dx-btn-primary mt-4"
                  >
                    Explore Dixlen
                  </button>
                </div>
              ) : (
                <div className="mt-3 grid grid-cols-3 gap-[2px]">
                  {savedTiles.map((t) => (
                    <ExploreTileView
                      key={t.id}
                      tile={t}
                      saved={saved.has(t.id)}
                      onToggleSave={toggleSave}
                      showSaveButton
                    />
                  ))}
                </div>
              )}
            </>
          ) : (
            <>
              {recent.length > 0 && (
                <section className="mt-6" aria-labelledby="search-recent">
                  <div className="flex items-center justify-between gap-3">
                    <h2
                      id="search-recent"
                      className="text-base font-semibold text-vk-text dark:text-vk-dark-text"
                    >
                      Recent searches
                    </h2>
                    <button
                      type="button"
                      onClick={() => {
                        setRecent([]);
                        try {
                          window.localStorage.removeItem(RECENT_SEARCHES_KEY);
                        } catch {
                          /* already gone */
                        }
                      }}
                      className="flex min-h-11 items-center px-2 text-sm font-semibold text-vk-violet hover:underline dark:text-vk-cyan-light"
                    >
                      Clear
                    </button>
                  </div>
                  <ul className="divide-y divide-vk-divider dark:divide-vk-dark-border">
                    {recent.map((q) => (
                      <li key={q}>
                        <button
                          type="button"
                          onClick={() => goSearch(q)}
                          className="flex min-h-11 w-full items-center gap-3 rounded-lg px-2 py-2 text-left text-[15px] text-vk-text transition-colors hover:bg-vk-highlight dark:text-vk-dark-text dark:hover:bg-vk-dark-alt"
                        >
                          <IconIgSearch className="h-5 w-5 shrink-0 text-vk-text-alt2 dark:text-vk-dark-muted2" />
                          <span className="min-w-0 truncate">{q}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {trending.length > 0 && (
                <section className="mt-6" aria-labelledby="search-trending">
                  <h2
                    id="search-trending"
                    className="text-base font-semibold text-vk-text dark:text-vk-dark-text"
                  >
                    Trending topics
                  </h2>
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {trending.map((t) => (
                      <li key={t.id}>
                        <button
                          type="button"
                          onClick={() => goSearch(t.label)}
                          title={t.reason}
                          className="dx-chip min-h-11 px-4"
                        >
                          <span className="font-semibold text-vk-text dark:text-vk-dark-text">
                            #{t.label}
                          </span>
                          <span className="text-vk-text-alt2 dark:text-vk-dark-muted2">
                            {t.posts} post{t.posts === 1 ? "" : "s"}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {tiles.length > 0 ? (
                <section className="mt-8" aria-labelledby="search-explore">
                  <h2
                    id="search-explore"
                    className="text-base font-semibold text-vk-text dark:text-vk-dark-text"
                  >
                    Explore
                  </h2>
                  <div className="mt-3 grid grid-cols-3 gap-[2px]">
                    {tiles.map((t) => (
                      <ExploreTileView
                        key={t.id}
                        tile={t}
                        saved={saved.has(t.id)}
                        onToggleSave={toggleSave}
                      />
                    ))}
                  </div>
                </section>
              ) : (
                recent.length === 0 &&
                trending.length === 0 && (
                  <p className="mt-10 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
                    Search for people, groups and posts.
                  </p>
                )
              )}
            </>
          )}
        </>
      )}

      {searched && (
        <div className="dx-tabs mt-4" role="tablist" aria-label="Search results">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => pickTab(t.key)}
              className="dx-tab"
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {loading && (
        <div className="mt-6 space-y-4" aria-busy="true" aria-label="Searching">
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

      {!loading && unavailable && searched && (
        <div className="py-14 text-center">
          <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
            Search is not available yet
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            The search service is still being set up. Check back soon.
          </p>
        </div>
      )}

      {!loading && !unavailable && searched && !anyResults && (
        <div className="py-14 text-center">
          <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
            No results for &ldquo;{qParam.trim()}&rdquo;
          </h2>
          <p className="mt-1 text-sm text-vk-text-alt dark:text-vk-dark-muted">
            Check the spelling, or try a shorter word.
          </p>
          <button type="button" onClick={clearSearch} className="dx-btn dx-btn-primary mt-4">
            Clear search
          </button>
        </div>
      )}

      {!loading && !unavailable && searched && anyResults && (
        <div className="mt-2 space-y-8">
          {showPeople && users.length > 0 && (
            <section aria-labelledby="search-people">
              <h2
                id="search-people"
                className="mt-4 text-base font-semibold text-vk-text dark:text-vk-dark-text"
              >
                People
              </h2>
              <ul className="divide-y divide-vk-divider dark:divide-vk-dark-border">
                {users.map((u) => {
                  const isFollowing = followed.has(u.username);
                  return (
                    <li key={u.id} className="flex items-center gap-3 py-3">
                      <Link
                        href={`/u/${u.username}`}
                        className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg"
                      >
                        <Avatar
                          username={u.username}
                          displayName={u.display_name}
                          avatarUrl={u.avatar_url}
                          size="sm"
                          ring={false}
                        />
                        <span className="min-w-0">
                          <span className="block truncate text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">
                            {u.display_name ?? u.username}
                          </span>
                          <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                            @{u.username}
                            {u.bio ? ` · ${u.bio}` : ""}
                          </span>
                        </span>
                      </Link>
                      {user && u.username !== user.username && (
                        <button
                          type="button"
                          onClick={() => void toggleFollow(u.username)}
                          aria-pressed={isFollowing}
                          className={`dx-btn shrink-0 px-4 ${isFollowing ? "dx-btn-secondary" : "dx-btn-primary"}`}
                        >
                          {isFollowing ? "Following" : "Follow"}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {showGroups && groups.length > 0 && (
            <section aria-labelledby="search-groups">
              <h2
                id="search-groups"
                className="mt-4 text-base font-semibold text-vk-text dark:text-vk-dark-text"
              >
                Groups
              </h2>
              <ul className="divide-y divide-vk-divider dark:divide-vk-dark-border">
                {groups.map((g) => {
                  const members = groupMembersCount(g);
                  const isJoined = joined[g.slug] ?? g.is_member;
                  return (
                    <li key={g.id} className="flex items-center gap-3 py-3">
                      <Link
                        href={`/groups/${g.slug}`}
                        className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg"
                      >
                        <span
                          aria-hidden="true"
                          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-vk-violet-soft text-base font-bold text-vk-violet dark:bg-vk-dark-alt dark:text-vk-cyan-light"
                        >
                          {g.name.charAt(0)}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">
                            {g.name}
                          </span>
                          <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                            {g.visibility === "public" ? "Public" : "Members-only"}
                            {" · "}
                            {members} member{members === 1 ? "" : "s"}
                            {g.description ? ` · ${g.description}` : ""}
                          </span>
                        </span>
                      </Link>
                      {user && (
                        <button
                          type="button"
                          onClick={() => void toggleJoin(g)}
                          aria-pressed={isJoined}
                          className={`dx-btn shrink-0 px-4 ${isJoined ? "dx-btn-secondary" : "dx-btn-primary"}`}
                        >
                          {isJoined ? "Joined" : "Join"}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {showPosts && posts.length > 0 && (
            <section aria-labelledby="search-posts">
              <h2
                id="search-posts"
                className="mt-4 text-base font-semibold text-vk-text dark:text-vk-dark-text"
              >
                Posts
              </h2>
              <div className="mt-3 space-y-4">
                {posts.map((p) => (
                  <PostCard key={p.id} post={p} />
                ))}
              </div>
            </section>
          )}

          {((tab === "users" && users.length === 0) ||
            (tab === "groups" && groups.length === 0)) && (
            <div className="py-12 text-center">
              <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
                No {tab === "users" ? "people" : "groups"} match this search.
              </p>
              <button
                type="button"
                onClick={() => pickTab("all")}
                className="dx-btn dx-btn-secondary mt-4"
              >
                Show all results
              </button>
            </div>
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
        <p className="py-10 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
          Loading search…
        </p>
      }
    >
      <SearchInner />
    </Suspense>
  );
}
