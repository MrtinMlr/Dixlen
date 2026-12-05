"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { Avatar } from "../../components/Avatar";
import { PostCard } from "../../components/PostCard";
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
import {
  DEMO_POSTS,
  DEMO_PRODUCTS,
  DEMO_STREAMS,
  demoAuthor,
} from "../../lib/demo-data";
import { gradientForKey, money } from "../../components/DemoSections";
import {
  IconFilm,
  IconGlobe,
  IconIgBookmark,
  IconIgEye,
  IconIgPlay,
  IconIgSearch,
} from "../../components/icons";

// Explore, rebuilt from Martin's Instagram screenshot (2026-12-05):
// a rounded search bar on top with a save/bookmark button at its
// RIGHT, and below it a 3-column Explore grid of MIXED media — post
// photos, video tiles (play icon + view count), live streams (LIVE
// badge + viewer count) and products (price tag, same gradient tile
// treatment as the marketplace page) — not just videos. Typing in the
// search bar keeps the existing search behaviour (filter people /
// posts / groups, with tabs). The bookmark toggles an in-page Saved
// view of the grid (client-side demo state, a few tiles pre-saved).
// No network images — only local art that exists (post photos,
// avatars, the marketplace/stream gradient tiles).

type Tab = "all" | "users" | "posts" | "groups";

const TABS: { key: Tab; label: string }[] = [
  { key: "all", label: "All" },
  { key: "users", label: "People" },
  { key: "posts", label: "Posts" },
  { key: "groups", label: "Groups" },
];

type ExploreTile = {
  id: string;
  kind: "photo" | "video" | "stream" | "product";
  href: string;
  title: string;
  image?: string;
  gradientKey?: string;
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

// The grid, in a fixed mixed order (photos, video, streams, products
// interleaved). Demo-only: in the normal app there is no demo world,
// so the grid is empty and the page is just search.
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
      gradientKey: p.id,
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
      gradientKey: s.id,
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
    const author = videoPost.author;
    tiles.push({
      id: "tile-p1",
      kind: "video",
      image: author.avatar_url ?? undefined,
      href: `/posts/${videoPost.id}`,
      title: videoPost.media?.title ?? "Video",
      // The post says "almost 50,000 views" — the count on the tile.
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
  /** Show the bookmark button (Saved view only — the Explore grid has
      no per-tile save buttons). */
  showSaveButton?: boolean;
}) {
  return (
    <Link
      href={tile.href}
      className="relative block aspect-square overflow-hidden bg-vk-highlight"
      aria-label={tile.title}
    >
      {tile.image ? (
        <img
          src={tile.image}
          alt=""
          aria-hidden="true"
          loading="lazy"
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : (
        <span
          className={`absolute inset-0 flex items-center justify-center bg-gradient-to-br ${gradientForKey(tile.gradientKey ?? tile.id)}`}
        >
          {tile.kind === "stream" ? (
            <IconFilm className="h-10 w-10 text-white" />
          ) : (
            <span className="px-2 text-center text-2xl font-black tracking-wide text-white">
              {tile.initials}
            </span>
          )}
        </span>
      )}
      {tile.kind === "video" && (
        <>
          <span className="absolute right-2 top-2 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">
            <IconIgPlay className="h-5 w-5" />
          </span>
          <span className="absolute bottom-2 left-2 flex items-center gap-1 text-xs font-bold text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">
            <IconIgEye className="h-4 w-4" />
            {fmtK(tile.views ?? 0)}
          </span>
        </>
      )}
      {tile.kind === "stream" && (
        <>
          <span className="absolute left-2 top-2 flex items-center gap-1.5 rounded-md bg-vk-red px-2 py-1 text-[10px] font-black tracking-wide text-white">
            <span className="h-2 w-2 rounded-full bg-white" />
            LIVE
          </span>
          <span className="absolute bottom-2 left-2 flex items-center gap-1 text-xs font-bold text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">
            <IconIgEye className="h-4 w-4" />
            {fmtK(tile.viewers ?? 0)} watching
          </span>
        </>
      )}
      {tile.kind === "product" && (
        <span className="absolute bottom-2 left-2 rounded-md bg-black/50 px-2 py-0.5 text-xs font-bold text-white">
          {money(tile.price ?? 0)}
        </span>
      )}
      {showSaveButton && (
        <button
          type="button"
          onClick={(e) => {
            // Inside a Link: preventDefault stops the navigation.
            e.preventDefault();
            onToggleSave(tile.id);
          }}
          aria-label={`Remove ${tile.title} from saved`}
          className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/40 text-white transition-colors hover:bg-black/60"
        >
          <IconIgBookmark filled={saved} className="h-4 w-4" />
        </button>
      )}
    </Link>
  );
}

function SearchInner() {
  const { token } = useAuth();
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
  // Saved view (in-page, client-side demo state).
  const [showSaved, setShowSaved] = useState(false);
  const [saved, setSaved] = useState<Set<string>>(PRE_SAVED);

  const tiles = useMemo(() => (IS_DEMO ? buildExploreTiles() : []), []);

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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qParam]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = input.trim();
    setShowSaved(false);
    router.push(q ? `/search?q=${encodeURIComponent(q)}` : "/search");
    if (q) void run(q, tab);
  };

  const pickTab = (t: Tab) => {
    setTab(t);
    if (qParam.trim()) void run(qParam, t);
  };

  const anyResults =
    users.length > 0 || posts.length > 0 || groups.length > 0;
  const savedTiles = tiles.filter((t) => saved.has(t.id));

  return (
    <div>
      {/* Instagram-style search bar + save button at its right. */}
      <div className="flex items-center gap-2">
        <form onSubmit={submit} role="search" className="relative min-w-0 flex-1">
          <input
            type="search"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Search"
            aria-label="Search Dixlen"
            className="h-12 w-full rounded-full bg-[#efefef] pl-11 pr-4 text-sm font-semibold text-vk-text outline-none placeholder:text-vk-text-alt2 focus:ring-2 focus:ring-vk-violet/30 dark:bg-vk-dark-alt dark:text-vk-dark-text"
          />
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-vk-text-alt2">
            <IconIgSearch className="h-5 w-5" />
          </span>
        </form>
        <button
          type="button"
          onClick={() => setShowSaved((v) => !v)}
          aria-label={showSaved ? "Show explore" : "Show saved"}
          aria-pressed={showSaved}
          title={showSaved ? "Show explore" : "Show saved"}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-vk-text transition-colors hover:bg-vk-highlight dark:text-vk-dark-text dark:hover:bg-vk-dark-alt"
        >
          <IconIgBookmark filled={showSaved} className="h-6 w-6" />
        </button>
      </div>

      {error && (
        <p role="alert" className="mt-4 rounded-xl border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-semibold text-vk-error dark:bg-red-950/40">
          {error}
        </p>
      )}

      {/* No query: Explore grid (or the Saved view). */}
      {!searched && !loading && (
        <>
          {showSaved ? (
            <>
              <h1 className="mt-6 text-lg font-bold text-vk-text dark:text-vk-dark-text">
                Saved · {savedTiles.length}
              </h1>
              {savedTiles.length === 0 ? (
                <p className="mt-8 text-center text-sm font-medium text-vk-text-alt">
                  Nothing saved yet.
                </p>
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
          ) : tiles.length > 0 ? (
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
          ) : (
            <p className="mt-8 text-center text-sm font-medium text-vk-text-alt">
              Type something above to search people, posts, and groups.
            </p>
          )}
        </>
      )}

      {/* Query: the existing search results, with tabs. */}
      {searched && (
        <div className="mt-4 flex items-center gap-1" role="tablist" aria-label="Search results">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => pickTab(t.key)}
              className={`rounded-[10px] px-4 py-2 text-sm font-semibold transition-colors ${
                tab === t.key
                  ? "bg-vk-violet/10 text-vk-violet dark:bg-vk-violet/20 dark:text-vk-cyan-light"
                  : "text-vk-text-alt hover:bg-vk-highlight hover:text-vk-text dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt dark:hover:text-vk-dark-text"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {loading && (
        <p className="py-10 text-center text-sm font-medium text-vk-text-alt">
          Searching…
        </p>
      )}

      {!loading && unavailable && searched && (
        <div className="mt-4 rounded-xl bg-white px-6 py-10 text-center shadow-vk-card dark:bg-vk-dark-card">
          <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
            Search is not available yet
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm font-medium leading-6 text-vk-text-alt">
            The search service is still being set up. Check back soon.
          </p>
        </div>
      )}

      {!loading && !unavailable && searched && !anyResults && (
        <div className="mt-4 rounded-xl bg-white px-6 py-10 text-center shadow-vk-card dark:bg-vk-dark-card">
          <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
            Nothing matches “{qParam.trim()}”
          </h2>
          <p className="mt-1 text-sm font-medium text-vk-text-alt">
            Try a different word.
          </p>
        </div>
      )}

      {!loading && !unavailable && anyResults && (
        <div className="mt-4 space-y-8">
          {users.length > 0 && (tab === "all" || tab === "users") && (
            <section>
              <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
                People
              </h2>
              <ul className="mt-3 space-y-2">
                {users.map((u) => (
                  <li key={u.id}>
                    <Link
                      href={`/u/${u.username}`}
                      className="flex items-center gap-3 rounded-xl bg-white p-4 shadow-vk-card transition-colors hover:bg-vk-highlight dark:bg-vk-dark-card dark:hover:bg-vk-dark-alt"
                    >
                      <Avatar
                        username={u.username}
                        displayName={u.display_name}
                        avatarUrl={u.avatar_url}
                        size="md"
                      />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                          {u.display_name ?? u.username}
                        </span>
                        <span className="block text-xs font-medium text-vk-text-alt">
                          @{u.username}
                          {u.bio ? ` · ${u.bio}` : ""}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {groups.length > 0 && (tab === "all" || tab === "groups") && (
            <section>
              <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
                Groups
              </h2>
              <ul className="mt-3 space-y-2">
                {groups.map((g) => (
                  <li key={g.id}>
                    <Link
                      href={`/messages/group-${g.slug}`}
                      className="flex items-center gap-3 rounded-xl bg-white p-4 shadow-vk-card transition-colors hover:bg-vk-highlight dark:bg-vk-dark-card dark:hover:bg-vk-dark-alt"
                    >
                      <span className="flex h-11 w-10 shrink-0 items-center justify-center rounded-xl bg-vk-violet/10 text-vk-violet dark:bg-vk-violet/20 dark:text-vk-cyan-light">
                        <IconGlobe className="h-5 w-5" />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                          {g.name}
                        </span>
                        <span className="block truncate text-xs font-medium text-vk-text-alt">
                          {groupMembersCount(g)} member{groupMembersCount(g) === 1 ? "" : "s"}
                          {g.description ? ` · ${g.description}` : ""}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {posts.length > 0 && (tab === "all" || tab === "posts") && (
            <section>
              <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
                Posts
              </h2>
              <div className="mt-3 space-y-4">
                {posts.map((p) => (
                  <PostCard key={p.id} post={p} />
                ))}
              </div>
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
        <p className="py-10 text-center text-sm font-medium text-vk-text-alt">
          Loading search…
        </p>
      }
    >
      <SearchInner />
    </Suspense>
  );
}
