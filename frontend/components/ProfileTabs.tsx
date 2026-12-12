"use client";

// The four profile tabs Martin ordered (2026-12-12), Instagram-style:
// Posts, Reels, Reposts, Shop. Icon + text-label tab bar with an
// underline on the active tab. Every panel reads the real backend;
// Shop has no products endpoint yet, so it is an honest empty state
// with a real next step (DM / register interest), never fake products.
//
// Count definition (2026-12-12 audit): the header "posts" count is
// posts + reels (the backend's post_count), so the Posts tab is the
// combined posts+reels grid and Reels is the reels-only subset.
// That keeps "2 posts" from sitting above an empty Posts tab when
// both items are reels.
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  IconCart,
  IconGrid,
  IconIgEye,
  IconIgPlay,
  IconIgRepost,
  IconReels,
} from "./icons";
import {
  dedupePosts,
  getProfileBundle,
  isVideoPost,
  listUserPosts,
  nonStoryPosts,
  sortPostsNewest,
  type RealPost,
  type RealPostKind,
} from "../lib/posts-api";
import { fmtK } from "../lib/api";
import { SafeImage, SafeVideo } from "./SafeMedia";
import { useAuth } from "../lib/auth";
import { OwnPostTileMenu } from "./OwnPostMenu";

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
}: {
  tab: ProfileTabKey;
  onChange: (t: ProfileTabKey) => void;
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
          aria-label={t.label}
          title={t.label}
          onClick={() => onChange(t.key)}
          className={`flex min-h-14 flex-col items-center justify-center gap-0.5 border-t-2 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet ${
            tab === t.key
              ? "-mt-px border-vk-text text-vk-text dark:border-vk-dark-text dark:text-vk-dark-text"
              : "border-transparent text-vk-text-alt2 hover:text-vk-text dark:text-vk-dark-muted2 dark:hover:text-vk-dark-text"
          }`}
        >
          {t.icon}
          <span className="text-[13px] font-semibold leading-4">{t.label}</span>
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
  return (
    <div className="px-6 py-14 text-center">
      <p className="text-base font-bold text-vk-text dark:text-vk-dark-text">{title}</p>
      <p className="mx-auto mt-1 max-w-xs text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
        {body}
      </p>
      {action}
    </div>
  );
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
  // Repost grid never carries stories; dedupe by id.
  const rawReposts = provided ?? fetched;
  const reposts = rawReposts === null
    ? null
    : nonStoryPosts(rawReposts)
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
        body={error || `Posts @${username} reposts will show up here.`}
      />
    );
  }
  return (
    <div className="grid grid-cols-3 gap-[2px]">
      {reposts.map((post) => (
        <RealPostTile
          key={post.id}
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
        body="Listings, checkout and payments do not exist on Dixlen yet, so there is nothing to set up here. For now, say what you sell in your bio and take orders by DM."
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
      body={`@${username} has no listings, and Dixlen has no checkout or payments yet. If they sell something, ask in a DM and agree on payment and delivery there — only pay people you trust.`}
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
  onDeleted,
  onCaptionSaved,
}: {
  post: RealPost;
  tall?: boolean;
  onDeleted?: (id: string) => void;
  onCaptionSaved?: (id: string, caption: string) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const { user, realUser } = useAuth();
  const isOwn =
    (realUser?.username ?? user?.username) === post.author.username &&
    Boolean(realUser);
  const video = isVideoPost(post);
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
      onMouseEnter={() => {
        void videoRef.current?.play().catch(() => {});
      }}
      onMouseLeave={() => {
        videoRef.current?.pause();
      }}
    >
      {post.media_url && video ? (
        <SafeVideo
          videoRef={videoRef}
          src={post.media_url}
          caption={post.caption}
          compact
          loop
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : post.media_url ? (
        <SafeImage
          src={post.media_url}
          caption={post.caption}
          compact
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : (
        <span className="absolute inset-0 flex items-center bg-vk-violet-soft p-3 dark:bg-vk-dark-alt">
          <span className="line-clamp-6 text-sm font-medium leading-6 text-vk-text dark:text-vk-dark-text">
            {post.caption}
          </span>
        </span>
      )}
      {video && (
        <span className="pointer-events-none absolute right-2 top-2 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">
          <IconIgPlay className="h-5 w-5" />
        </span>
      )}
      {post.kind !== "post" && (
        <span className="pointer-events-none absolute left-2 top-2 rounded-md bg-black/55 px-1.5 py-0.5 text-xs font-semibold capitalize text-white">
          {post.kind}
        </span>
      )}
      {/* Instagram Explore grammar: eye + real view count bottom-left,
          never a username/id label on the tile (Martin, 2026-12-12). */}
      <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/55 to-transparent px-2 pb-1.5 pt-6 text-[13px] font-semibold text-white">
        <span className="flex items-center gap-1 drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">
          <IconIgEye className="h-4 w-4" />
          {fmtK(post.view_count ?? 0)}
        </span>
      </span>
    </Link>
    {isOwn && (
      <OwnPostTileMenu
        post={post}
        onDeleted={onDeleted}
        onCaptionSaved={onCaptionSaved}
      />
    )}
    </div>
  );
}

/** "all" = the Posts tab: posts + reels (what the header count says). */
export type ProfileGridKind = RealPostKind | "all";

function visibleGridPosts(raw: RealPost[], kind: ProfileGridKind): RealPost[] {
  if (kind === "all") {
    return sortPostsNewest(nonStoryPosts(raw));
  }
  return sortPostsNewest(dedupePosts(raw).filter((post) => post.kind === kind));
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
  // "all" (Posts) shows posts + reels so it matches the header
  // count; "reel" (Reels) is the reels-only subset.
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
      // No kind = backend profile grid (posts + reels, no stories).
      const next =
        kind === "all"
          ? await listUserPosts(username, { limit: 100 })
          : await listUserPosts(username, { kind, limit: 100 });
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
    window.addEventListener("dixlen:post-published", onPublished);
    window.addEventListener("dixlen:post-deleted", onPublished);
    window.addEventListener("dixlen:post-updated", onPublished);
    return () => {
      window.removeEventListener("dixlen:post-published", onPublished);
      window.removeEventListener("dixlen:post-deleted", onPublished);
      window.removeEventListener("dixlen:post-updated", onPublished);
    };
  }, [load]);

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
      {posts.map((post) => (
        <RealPostTile
          key={post.id}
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
