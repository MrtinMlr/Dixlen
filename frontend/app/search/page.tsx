"use client";

// Search is Instagram Explore (Martin, 2026-12-12): search pill +
// bookmark in the header, then an edge-to-edge media grid and
// nothing else. Typing a query replaces the grid with results under
// three tabs: All, People, Groups. The bookmark opens the Saved
// grid. No headings, no recent/trending clutter over the grid.
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Avatar } from "../../components/Avatar";
import { PostCard } from "../../components/PostCard";
import { RealPostDetail, RealPostTile } from "../../components/ProfileTabs";
import {
  hasActiveRealSession,
  listRealPosts,
  type RealPost,
} from "../../lib/posts-api";
import { rememberSearch } from "../../components/SearchBar";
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
import { money } from "../../components/DemoSections";
import {
  IconIgBookmark,
  IconIgEye,
  IconIgHeart,
  IconIgPlay,
} from "../../components/icons";
import { DEMO_REELS } from "../../lib/demo-reels";

type Tab = "all" | "users" | "groups";

const TABS: { key: Tab; label: string }[] = [
  { key: "all", label: "All" },
  { key: "users", label: "People" },
  { key: "groups", label: "Groups" },
];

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
      href: `/u/${stream.username}`,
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
      href: `/u/${username}`,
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
    href: "/u/marina",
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

function SearchInner() {
  const { token, user, realUser } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const qParam = searchParams.get("q") ?? "";
  const [, setInput] = useState(qParam);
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
  const [followed, setFollowed] = useState<Set<string>>(new Set());
  const [realPosts, setRealPosts] = useState<RealPost[]>([]);
  const [realError, setRealError] = useState(false);
  const [selectedReal, setSelectedReal] = useState<RealPost | null>(null);
  const [joined, setJoined] = useState<Record<string, boolean>>({});
  const inputRef = useRef<HTMLInputElement>(null);

  const tiles = useMemo(() => (IS_DEMO ? buildExploreTiles() : []), []);

  // Real published posts lead the grid; demo tiles follow, badged.
  // The endpoint needs a real session, so demo mode without one
  // simply keeps the demo grid exactly as before.
  const loadRealPosts = useCallback(async () => {
    if (!hasActiveRealSession()) return;
    try {
      setRealPosts(await listRealPosts({ limit: 60 }));
      setRealError(false);
    } catch {
      setRealError(true);
    }
  }, []);

  useEffect(() => {
    void loadRealPosts();
    const onPublished = () => void loadRealPosts();
    window.addEventListener("dixlen:post-published", onPublished);
    return () => window.removeEventListener("dixlen:post-published", onPublished);
  }, [loadRealPosts, realUser]);

  const toggleSave = useCallback((id: string) => {
    setSaved((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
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

  const savedParam = searchParams.get("saved");
  useEffect(() => {
    if (savedParam) setShowSaved(true);
  }, [savedParam]);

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
    <div>
      <h1 className="sr-only">Search</h1>
      <div className="mx-auto hidden max-w-5xl items-center justify-between gap-2 pb-4 lg:flex">
        <div>
          <h2 className="text-[22px] font-bold leading-tight text-vk-text dark:text-vk-dark-text">
            Search
          </h2>
          <p className="mt-0.5 text-sm text-vk-text-alt dark:text-vk-dark-muted">
            Use the search field at the top.
          </p>
        </div>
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
          className="mx-auto mt-4 max-w-2xl rounded-xl border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-medium text-vk-error dark:bg-red-950/40"
        >
          {error}
        </p>
      )}

      {!searched && !loading && (
        <>
          {showSaved ? (
            savedTiles.length === 0 ? (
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
          ) : realPosts.length > 0 || tiles.length > 0 ? (
            <section aria-label="Explore">
              {realError && (
                <p role="status" className="mx-auto mb-3 max-w-2xl rounded-[10px] bg-vk-highlight px-4 py-3 text-sm font-medium text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text">
                  New posts could not be loaded.{" "}
                  <button
                    type="button"
                    onClick={() => void loadRealPosts()}
                    className="font-semibold text-vk-violet hover:underline"
                  >
                    Try again
                  </button>
                </p>
              )}
              <ExploreGrid>
                {realPosts.map((post, i) => (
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
              {realPosts.length > 0 && tiles.length > 0 && (
                <p className="mx-auto mt-3 max-w-2xl px-1 text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                  Real posts come first. Tiles marked Demo are sample content.
                </p>
              )}
            </section>
          ) : (
            <div className="py-12 text-center">
              <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
                {realError
                  ? "Posts could not be loaded. Check your connection."
                  : "Nothing published yet. Be the first."}
              </p>
              <button
                type="button"
                onClick={() =>
                  realError
                    ? void loadRealPosts()
                    : window.dispatchEvent(new Event("dixlen:create"))
                }
                className="dx-btn dx-btn-primary mt-4 min-h-11 px-5"
              >
                {realError ? "Try again" : "Create with +"}
              </button>
            </div>
          )}
        </>
      )}

      {searched && (
        <div className="dx-tabs mx-auto mt-4 max-w-2xl" role="tablist" aria-label="Search results">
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
        <div className="mx-auto mt-6 max-w-2xl space-y-4" aria-busy="true" aria-label="Searching">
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
        <div className="mx-auto mt-2 max-w-2xl space-y-8">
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

      <RealPostDetail
        post={selectedReal}
        onClose={() => setSelectedReal(null)}
        onDeleted={(id) =>
          setRealPosts((prev) => prev.filter((p) => p.id !== id))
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
