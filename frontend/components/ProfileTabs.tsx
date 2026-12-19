"use client";

// The four profile tabs Martin ordered (2026-12-12), Instagram-style:
// Posts, Reels, Reposts, Shop. Icon + text-label tab bar with an
// underline on the active tab. Every panel reads the real backend;
// Shop has no products endpoint yet, so it is an honest empty state
// with a real next step (DM / register interest), never fake products.
//
// Count definition: the header count is labelled "posts + reels"
// (the backend's post_count). The Posts tab is photo/text posts
// only and the Reels tab is reels only, each tab labelled with its
// own grid count, so no item appears in two tabs.
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  IconCart,
  IconGrid,
  IconIgEye,
  IconIgRepost,
  IconPin,
  IconReels,
} from "./icons";
import {
  applyEngagementToList,
  dedupePosts,
  getProfileBundle,
  isVideoPost,
  listUserPosts,
  nonStoryPosts,
  sortPostsNewest,
  type PostEngagementDetail,
  type RealPost,
  type RealPostKind,
} from "../lib/posts-api";
import { fmtK } from "../lib/api";
import { SafeImage, SafeVideo } from "./SafeMedia";
import { useAuth } from "../lib/auth";
import { EmptyState } from "./EmptyState";

export type ProfileTabKey = "posts" | "reels" | "reposts" | "shop";

const TABS: { key: ProfileTabKey; label: string; icon: React.ReactNode }[] = [
  { key: "posts", label: "Posts", icon: <IconGrid className="h-6 w-6" /> },
  { key: "reels", label: "Reels", icon: <IconReels className="h-6 w-6" /> },
  { key: "reposts", label: "Reposts", icon: <IconIgRepost className="h-6 w-6" /> },
  { key: "shop", label: "Shop", icon: <IconCart className="h-6 w-6" /> },
];

export function ProfileTabBar({
  tab,
  onChange,
  counts,
}: {
  tab: ProfileTabKey;
  onChange: (t: ProfileTabKey) => void;
  /** Grid counts per tab, shown next to the label when known. */
  counts?: Partial<Record<ProfileTabKey, number>>;
}) {
  return (
    <div
      role="tablist"
      aria-label="Profile sections"
      className="grid grid-cols-4 border-t border-vk-divider dark:border-vk-dark-border"
    >
      {TABS.map((t) => (
        <button
          key={t.key}
          type="button"
          role="tab"
          aria-selected={tab === t.key}
          aria-label={
            counts?.[t.key] !== undefined
              ? `${t.label}, ${counts[t.key]}`
              : t.label
          }
          title={t.label}
          onClick={() => onChange(t.key)}
          className={`flex min-h-14 flex-col items-center justify-center gap-0.5 border-t-2 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet ${
            tab === t.key
              ? "-mt-px border-vk-text text-vk-text dark:border-vk-dark-text dark:text-vk-dark-text"
              : "border-transparent text-vk-text-alt2 hover:text-vk-text dark:text-vk-dark-muted2 dark:hover:text-vk-dark-text"
          }`}
        >
          {t.icon}
          <span className="text-[13px] font-semibold leading-4">
            {t.label}
            {counts?.[t.key] !== undefined && (
              <span className="ml-1 font-medium text-vk-text-alt2 dark:text-vk-dark-muted2">
                {counts[t.key]}
              </span>
            )}
          </span>
        </button>
      ))}
    </div>
  );
}

export function ProfileEmpty({
  title,
  body,
  action,
}: {
  title: string;
  body: string;
  action?: React.ReactNode;
}) {
  return <EmptyState title={title} body={body} action={action} />;
}

export function ReelsPanel({ username }: { username: string; real?: boolean }) {
  return (
    <RealPostsPanel
      username={username}
      kind="reel"
      emptyTitle="No reels yet"
      emptyBody={`Reels @${username} publishes will show up here.`}
    />
  );
}

export function RepostsPanel({
  username,
  posts: provided,
}: {
  username: string;
  real?: boolean;
  /** Reposts from an already-loaded profile bundle, when available. */
  posts?: RealPost[];
}) {
  const { realUser } = useAuth();
  const isOwnPanel =
    realUser?.username.toLowerCase() === username.toLowerCase();
  const [fetched, setFetched] = useState<RealPost[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (provided) return;
    let cancelled = false;
    getProfileBundle(username)
      .then((bundle) => {
        if (!cancelled) setFetched(bundle.reposts);
      })
      .catch(() => {
        if (!cancelled) {
          setFetched([]);
          setError("Could not load reposts. Check your connection.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [username, provided]);

  const [deletedIds, setDeletedIds] = useState<Set<string>>(new Set());
  const [captionOverrides, setCaptionOverrides] = useState<Record<string, string>>({});
  const [engagementPatches, setEngagementPatches] = useState<
    Record<string, Partial<RealPost>>
  >({});
  const [panelUsername, setPanelUsername] = useState(username);
  if (panelUsername !== username) {
    setPanelUsername(username);
    setDeletedIds(new Set());
    setCaptionOverrides({});
    setEngagementPatches({});
  }
  // A deleted post's repost ghost leaves this grid at once, and
  // server-confirmed engagement merges into the tile copy.
  useEffect(() => {
    const onDeleted = (event: Event) => {
      const id = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (id) setDeletedIds((prev) => new Set(prev).add(id));
    };
    const onEngagement = (event: Event) => {
      const detail = (event as CustomEvent<PostEngagementDetail>).detail;
      if (!detail) return;
      if (detail.patch === null) {
        setDeletedIds((prev) => new Set(prev).add(detail.id));
      } else {
        const patch = detail.patch;
        // Un-reposting from any phone surface purges the tile from
        // my own Reposts grid at once -- no orphan left behind
        // until the next bundle reload (audit-7).
        if (isOwnPanel && patch.reposted_by_me === false) {
          setDeletedIds((prev) => new Set(prev).add(detail.id));
          return;
        }
        setEngagementPatches((prev) => ({
          ...prev,
          [detail.id]: { ...prev[detail.id], ...patch },
        }));
      }
    };
    window.addEventListener("dixlen:post-deleted", onDeleted);
    window.addEventListener("dixlen:post-engagement", onEngagement);
    return () => {
      window.removeEventListener("dixlen:post-deleted", onDeleted);
      window.removeEventListener("dixlen:post-engagement", onEngagement);
    };
  }, [isOwnPanel]);
  // Repost grid never carries stories; dedupe by id (which also
  // drops session-deleted orphans from stale bundles).
  const rawReposts = provided ?? fetched;
  const reposts = rawReposts === null
    ? null
    : dedupePosts(nonStoryPosts(rawReposts))
        .map((post) =>
          engagementPatches[post.id]
            ? { ...post, ...engagementPatches[post.id] }
            : post,
        )
        .filter((post) => !deletedIds.has(post.id))
        .map((post) =>
          captionOverrides[post.id] !== undefined
            ? { ...post, caption: captionOverrides[post.id] }
            : post,
        );
  if (reposts === null) {
    return (
      <div className="grid grid-cols-3 gap-[2px]" aria-busy="true" aria-label="Loading reposts">
        {[0, 1, 2].map((i) => (
          <span key={i} className="dx-skeleton aspect-[3/4]" />
        ))}
      </div>
    );
  }
  if (reposts.length === 0) {
    return (
      <ProfileEmpty
        title="No reposts yet"
        body={
          error ||
          (isOwnPanel
            ? "Tap the repost icon on any post and it will show up here."
            : `Posts @${username} reposts will show up here.`)
        }
        action={
          !error && isOwnPanel ? (
            <Link href="/search" className="dx-btn dx-btn-primary mt-5 min-h-11 px-5">
              Explore posts
            </Link>
          ) : undefined
        }
      />
    );
  }
  return (
    <div className="grid grid-cols-3 gap-[2px]">
      {reposts.slice(0, 24).map((post, i) => (
        <RealPostTile
          key={post.id}
          index={i}
          post={post}
          onDeleted={(id) =>
            setDeletedIds((prev) => new Set(prev).add(id))
          }
          onCaptionSaved={(id, caption) =>
            setCaptionOverrides((prev) => ({ ...prev, [id]: caption }))
          }
        />
      ))}
    </div>
  );
}

const SHOP_INTEREST_KEY = "dixlen:shop-interest";

export function ShopPanel({
  username,
  isOwn = false,
  onMessage,
}: {
  username: string;
  real?: boolean;
  isOwn?: boolean;
  /** Opens a DM with this user (other people's profiles only). */
  onMessage?: () => void;
}) {
  // No products/checkout endpoint on the backend yet: honest empty
  // state, never sample products, plus the one real next step that
  // exists today — DM orders for buyers, registering interest (on
  // this device only, labelled as such) for the owner.
  // ShopPanel only mounts after a tab tap, so reading localStorage
  // in the initializer cannot mismatch server markup.
  const [interested, setInterested] = useState(() => {
    try {
      const raw = window.localStorage.getItem(SHOP_INTEREST_KEY);
      const list: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) && list.includes(username);
    } catch {
      return false;
    }
  });

  const toggleInterest = () => {
    const next = !interested;
    setInterested(next);
    try {
      const raw = window.localStorage.getItem(SHOP_INTEREST_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      const list = Array.isArray(parsed)
        ? parsed.filter((x): x is string => typeof x === "string")
        : [];
      window.localStorage.setItem(
        SHOP_INTEREST_KEY,
        JSON.stringify(
          next
            ? [...new Set([...list, username])]
            : list.filter((x) => x !== username),
        ),
      );
    } catch {
      /* keep the in-memory state */
    }
  };

  if (isOwn) {
    return (
      <ProfileEmpty
        title="Your shop is not connected yet"
        body="Listings, checkout and payments do not exist on Dixlen yet, so there is nothing to set up here. Do not take payment outside Dixlen or share bank or card details in DMs; selling opens when in-app checkout exists."
        action={
          <>
            <button
              type="button"
              onClick={toggleInterest}
              aria-pressed={interested}
              className="dx-btn dx-btn-primary mt-5 min-h-11 px-5"
            >
              {interested ? "Interest saved ✓" : "I want to sell on Dixlen"}
            </button>
            <p className="mx-auto mt-2 max-w-xs text-xs leading-5 text-vk-text-alt dark:text-vk-dark-muted">
              {interested
                ? "Saved on this device only. Tap again to undo."
                : "Saves your interest on this device only — it does not create a shop."}
            </p>
          </>
        }
      />
    );
  }
  return (
    <ProfileEmpty
      title="Nothing for sale yet"
      body={`@${username} has no listings, and Dixlen has no checkout or payments yet. Do not pay outside Dixlen or share payment details in DMs; wait for in-app checkout, where payment is protected.`}
      action={
        onMessage ? (
          <button
            type="button"
            onClick={onMessage}
            className="dx-btn dx-btn-primary mt-5 min-h-11 px-5"
          >
            Message @{username}
          </button>
        ) : undefined
      }
    />
  );
}

// ---------------------------------------------------------------------
// Real published posts: grid tile, detail sheet and per-user panel.
// Shared by the own profile (Posts/Reels tabs) and Explore, which
// imports the tile from here. Tapping a tile opens the post in the
// Reels viewer (/reels?id=…).
// ---------------------------------------------------------------------

export function RealPostTile({
  post,
  tall,
  index = 99,
}: {
  post: RealPost;
  tall?: boolean;
  /** Grid position: first rows load posters first (Martin,
   *  2026-12-18, thumbnails must paint instantly). */
  index?: number;
  onDeleted?: (id: string) => void;
  onCaptionSaved?: (id: string, caption: string) => void;
}) {
  const [hoverPlay, setHoverPlay] = useState(false);
  const video = isVideoPost(post);
  const priority = index < 9;
  // Tapping any post/reel tile opens it in the Reels viewer at that
  // item (Martin, 2026-12-12) — photo posts included; the viewer
  // constructs an entry for posts that are not reels. Your own
  // tiles also carry the ... menu (edit caption / delete).
  return (
    <div className={`relative w-full ${tall ? "row-span-2 h-full" : ""}`}>
    <Link
      href={`/reels?id=${encodeURIComponent(post.id)}`}
      aria-label={`${post.kind} by @${post.author.username}${post.caption ? `: ${post.caption}` : ""}`}
      className={`group relative block w-full overflow-hidden bg-gradient-to-br from-vk-violet-soft to-vk-highlight text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-vk-violet dark:bg-vk-dark-alt ${
        tall ? "row-span-2 h-full" : "aspect-[3/4]"
      }`}
      onMouseEnter={() => setHoverPlay(true)}
      onMouseLeave={() => setHoverPlay(false)}
    >
      {post.media_url && video && post.poster_url && !hoverPlay ? (
        // Poster as a plain image: paints instantly from cache and
        // downloads no video bytes until hover/tap (Martin,
        // 2026-12-18). Hover swaps in the playing video (desktop).
        <SafeImage
          src={post.poster_url}
          alt={`${post.kind} by @${post.author.username}${post.caption ? `: ${post.caption}` : ""}`}
          caption={post.caption}
          compact
          priority={priority}
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : post.media_url && video ? (
        <SafeVideo
          src={post.media_url}
          label={`${post.kind} by @${post.author.username}${post.caption ? `: ${post.caption}` : ""}`}
          caption={post.caption}
          compact
          preload={hoverPlay || priority ? "metadata" : "none"}
          lazy={!priority && !hoverPlay}
          autoPlay={hoverPlay}
          poster={post.poster_url ?? undefined}
          loop
          muted
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : post.media_url ? (
        <SafeImage
          src={post.media_url}
          alt={`${post.kind} by @${post.author.username}${post.caption ? `: ${post.caption}` : ""}`}
          caption={post.caption}
          compact
          priority={priority}
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : (
        <span className="absolute inset-0 flex items-center bg-vk-violet-soft p-3 dark:bg-vk-dark-alt">
          <span className="line-clamp-6 text-sm font-medium leading-6 text-vk-text dark:text-vk-dark-text">
            {post.caption}
          </span>
        </span>
      )}
      {/* Instagram Explore grammar: eye + real view count bottom-left,
          never a username/id label on the tile (Martin, 2026-12-12). */}
      {typeof window !== "undefined" &&
        localStorage.getItem("dixlen-pinned-post") === post.id && (
          <span className="pointer-events-none absolute right-1.5 top-1.5 flex items-center gap-1 rounded-md bg-black/55 px-1.5 py-0.5 text-[11px] font-bold text-white">
            <IconPin className="h-3 w-3" /> Pinned
          </span>
        )}
      <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/55 to-transparent px-2 pb-1.5 pt-6 text-[13px] font-semibold text-white">
        <span className="flex items-center gap-1 drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">
          <IconIgEye className="h-4 w-4" />
          {fmtK(post.view_count ?? 0)}
        </span>
      </span>
    </Link>
    </div>
  );
}

/** "all" is legacy for the Posts tab: photo/text posts only.
 *  Reels live only in the Reels tab, so nothing shows twice. */
export type ProfileGridKind = RealPostKind | "all";

function visibleGridPosts(raw: RealPost[], kind: ProfileGridKind): RealPost[] {
  const wanted = kind === "all" ? "post" : kind;
  return sortPostsNewest(
    dedupePosts(raw).filter((post) => post.kind === wanted),
  );
}

export function RealPostsPanel({
  username,
  kind,
  emptyTitle,
  emptyBody,
  onCount,
  onDeleted,
  posts: provided,
  hideCreateAction = false,
}: {
  username: string;
  kind: ProfileGridKind;
  emptyTitle: string;
  emptyBody: string;
  onCount?: (count: number) => void;
  /** A tile was deleted here; header counts decrement at once. */
  onDeleted?: (id: string) => void;
  /** Posts from an already-loaded profile bundle, when available. */
  posts?: RealPost[];
  hideCreateAction?: boolean;
}) {
  const [fetched, setFetched] = useState<RealPost[] | null>(null);
  // Stories never enter a profile grid, duplicates collapse by id.
  // Posts = photo/text only; Reels = reels only.
  const [deletedIds, setDeletedIds] = useState<Set<string>>(new Set());
  const [captionOverrides, setCaptionOverrides] = useState<Record<string, string>>({});
  const rawPosts = provided ?? fetched;
  const posts = rawPosts === null
    ? null
    : visibleGridPosts(rawPosts, kind)
        .filter((post) => !deletedIds.has(post.id))
        .map((post) =>
          captionOverrides[post.id] !== undefined
            ? { ...post, caption: captionOverrides[post.id] }
            : post,
        );
  const setPosts = setFetched;
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (provided) {
      onCount?.(visibleGridPosts(provided, kind).length);
      return;
    }
    setError("");
    try {
      const next = await listUserPosts(username, {
        kind: kind === "all" ? "post" : kind,
        limit: 100,
      });
      const clean = visibleGridPosts(next, kind);
      setPosts(clean);
      onCount?.(clean.length);
    } catch {
      setError("Could not load your posts. Check your connection.");
      setPosts([]);
    }
    // onCount is a stable-enough callback from the profile page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [username, kind, provided]);

  useEffect(() => {
    void load();
    const onPublished = () => void load();
    const onDeleted = (event: Event) => {
      const id = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (id) setDeletedIds((prev) => new Set(prev).add(id));
      void load();
    };
    const onEngagement = (event: Event) => {
      const detail = (event as CustomEvent<PostEngagementDetail>).detail;
      if (!detail) return;
      if (detail.patch === null) {
        setDeletedIds((prev) => new Set(prev).add(detail.id));
      } else {
        setFetched((prev) =>
          prev ? applyEngagementToList(prev, detail) : prev,
        );
      }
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

  // Keep the parent's tab count in step with the visible grid,
  // including optimistic deletes (no counter lag).
  const visibleCount = posts?.length;
  useEffect(() => {
    if (visibleCount !== undefined) onCount?.(visibleCount);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleCount]);

  if (posts === null) {
    return (
      <div className="grid grid-cols-3 gap-[2px]" aria-busy="true" aria-label="Loading posts">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <span key={i} className="dx-skeleton aspect-[3/4]" />
        ))}
      </div>
    );
  }

  if (posts.length === 0) {
    return (
      <ProfileEmpty
        title={emptyTitle}
        body={error || emptyBody}
        action={
          error ? (
            <button
              type="button"
              onClick={() => void load()}
              className="dx-btn dx-btn-primary mt-5 min-h-11 px-5"
            >
              Try again
            </button>
          ) : hideCreateAction ? undefined : (
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event("dixlen:create"))}
              className="dx-btn dx-btn-primary mt-5 min-h-11 px-5"
            >
              Create with +
            </button>
          )
        }
      />
    );
  }

  return (
    <div className="grid grid-cols-3 gap-[2px]">
      {posts.slice(0, 24).map((post, i) => (
        <RealPostTile
          key={post.id}
          index={i}
          post={post}
          onDeleted={(id) => {
            setDeletedIds((prev) => new Set(prev).add(id));
            onDeleted?.(id);
          }}
          onCaptionSaved={(id, caption) =>
            setCaptionOverrides((prev) => ({ ...prev, [id]: caption }))
          }
        />
      ))}
    </div>
  );
}
