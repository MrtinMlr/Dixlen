"use client";

// The four profile tabs Martin ordered (2026-12-12), Instagram-style:
// Posts, Reels, Reposts, Shop. Icon tab bar with an underline on the
// active tab, shared by /profile (real mode) and /u/[username]
// (demo profiles, which is also demo mode's own profile).
// Data honesty: reels/reposts/shop read the existing demo data in
// demo mode; real mode gets honest empty states, never demo content
// dressed as the user's own.
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { PostCard } from "./PostCard";
import { money } from "./DemoSections";
import {
  IconCart,
  IconGrid,
  IconIgEye,
  IconIgHeart,
  IconIgPlay,
  IconIgRepost,
  IconReels,
} from "./icons";
import {
  getProfileBundle,
  isVideoPost,
  listUserPosts,
  type RealPost,
  type RealPostKind,
} from "../lib/posts-api";
import { fmtK } from "../lib/api";
import { assetUrl } from "../lib/asset";
import { IS_DEMO } from "../lib/demo";
import { DEMO_POSTS, DEMO_PRODUCTS, demoAuthor } from "../lib/demo-data";
import { DEMO_REELS } from "../lib/demo-reels";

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
          className={`flex min-h-12 items-center justify-center border-t-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet ${
            tab === t.key
              ? "-mt-px border-vk-text text-vk-text dark:border-vk-dark-text dark:text-vk-dark-text"
              : "border-transparent text-vk-text-alt2 hover:text-vk-text dark:text-vk-dark-muted2 dark:hover:text-vk-dark-text"
          }`}
        >
          {t.icon}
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

// Portrait media tile, Explore/profile-grid style: image fills the
// cell, count bottom-left over a soft shadow. No titles on the tile.
function MediaTile({
  href,
  image,
  label,
  count,
  countIcon,
  footer,
}: {
  href: string;
  image?: string;
  label: string;
  count?: number;
  countIcon?: React.ReactNode;
  footer?: string;
}) {
  return (
    <Link
      href={href}
      aria-label={label}
      className="relative block aspect-[3/4] overflow-hidden bg-vk-highlight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-vk-violet dark:bg-vk-dark-alt"
    >
      {image && (
        <img
          src={image}
          alt=""
          aria-hidden="true"
          loading="lazy"
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
      {(count !== undefined || footer) && (
        <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/55 to-transparent px-2 pb-1.5 pt-6 text-xs font-semibold text-white">
          {count !== undefined && (
            <span className="flex items-center gap-1 drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">
              {countIcon}
              {fmtK(count)}
            </span>
          )}
          {footer && <span className="block truncate">{footer}</span>}
        </span>
      )}
    </Link>
  );
}

export function ReelsPanel({ username, real }: { username: string; real?: boolean }) {
  if (real) {
    return (
      <RealPostsPanel
        username={username}
        kind="reel"
        emptyTitle="No reels yet"
        emptyBody="Reels you publish with the + button will show up here."
      />
    );
  }
  const reels = IS_DEMO ? DEMO_REELS.filter((r) => r.author.username === username) : [];
  if (reels.length === 0) {
    return (
      <ProfileEmpty
        title="No reels yet"
        body={`@${username} has not posted a reel yet.`}
        action={
          <Link href="/reels" className="dx-btn dx-btn-primary mt-5 min-h-11 px-5">
            Watch reels
          </Link>
        }
      />
    );
  }
  return (
    <div className="grid grid-cols-3 gap-[2px]">
      {reels.map((r) => (
        <MediaTile
          key={r.id}
          href={`/reels?id=${encodeURIComponent(r.id)}`}
          image={assetUrl(r.image)}
          label={`Reel by @${r.author.username}: ${r.headline}`}
          count={r.likes}
          countIcon={<IconIgHeart filled className="h-4 w-4" />}
        />
      ))}
    </div>
  );
}

export function RepostsPanel({
  username,
  real,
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
    if (!real || provided) return;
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
  }, [username, real, provided]);

  if (real) {
    const reposts = provided ?? fetched;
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
          <RealPostTile key={post.id} post={post} />
        ))}
      </div>
    );
  }

  // Demo reposts are the existing share-activity posts; there is no
  // separate repost graph in the demo data, so nothing is invented.
  const reposts = IS_DEMO
    ? DEMO_POSTS.filter((p) => p.author.username === username && p.activity_kind === "share")
    : [];
  if (reposts.length === 0) {
    return (
      <ProfileEmpty
        title="No reposts yet"
        body={`Posts @${username} reposts will show up here.`}
      />
    );
  }
  return (
    <div className="space-y-3 pt-3">
      {reposts.map((p) => (
        <div key={p.id}>
          <p className="flex items-center gap-1.5 px-1 pb-1 text-[13px] font-semibold text-vk-text-alt dark:text-vk-dark-muted">
            <IconIgRepost className="h-4 w-4" /> Reposted
            {p.activity_target ? <span className="font-normal">· {p.activity_target}</span> : null}
          </p>
          <PostCard post={p} />
        </div>
      ))}
    </div>
  );
}

export function ShopPanel({ username, real }: { username: string; real?: boolean }) {
  const products =
    !real && IS_DEMO ? DEMO_PRODUCTS.filter((p) => p.seller_username === username) : [];
  if (products.length === 0) {
    return (
      <ProfileEmpty
        title="Nothing for sale yet"
        body={
          real
            ? "Nothing for sale here yet. Selling from a real account is not connected yet."
            : `@${username} is not selling anything yet.`
        }
        action={
          <Link href="/marketplace" className="dx-btn dx-btn-primary mt-5 min-h-11 px-5">
            Browse the marketplace
          </Link>
        }
      />
    );
  }
  return (
    <div className="grid grid-cols-3 gap-[2px]">
      {products.map((p) => (
        <MediaTile
          key={p.id}
          href={`/marketplace/${p.slug}`}
          image={demoAuthor(p.seller_username).avatar_url ?? undefined}
          label={`${p.name}, ${money(p.price)}`}
          footer={`${money(p.price)} · ${p.name}`}
        />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------
// Real published posts: grid tile, detail sheet and per-user panel.
// Shared by the own profile (Posts/Reels tabs) and Explore, which
// imports the tile from here. Tapping a tile opens the post in the
// Reels viewer (/reels?id=…). Real posts always render ahead of
// demo tiles and never wear a demo badge.
// ---------------------------------------------------------------------

export function RealPostTile({
  post,
  tall,
}: {
  post: RealPost;
  tall?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const video = isVideoPost(post);
  // Tapping any post/reel tile opens it in the Reels viewer at that
  // item (Martin, 2026-12-12) — photo posts included; the viewer
  // constructs an entry for posts that are not reels.
  return (
    <Link
      href={`/reels?id=${encodeURIComponent(post.id)}`}
      aria-label={`${post.kind} by @${post.author.username}${post.caption ? `: ${post.caption}` : ""}`}
      className={`group relative block w-full overflow-hidden bg-vk-highlight text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-vk-violet dark:bg-vk-dark-alt ${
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
        <video
          ref={videoRef}
          src={post.media_url}
          muted
          loop
          playsInline
          preload="metadata"
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : post.media_url ? (
        <img
          src={post.media_url}
          alt=""
          aria-hidden="true"
          loading="lazy"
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
        <span className="pointer-events-none absolute left-2 top-2 rounded-md bg-black/55 px-1.5 py-0.5 text-[11px] font-semibold capitalize text-white">
          {post.kind}
        </span>
      )}
      {/* Instagram Explore grammar: eye + real view count bottom-left,
          never a username/id label on the tile (Martin, 2026-12-12). */}
      <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/55 to-transparent px-2 pb-1.5 pt-6 text-xs font-semibold text-white">
        <span className="flex items-center gap-1 drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">
          <IconIgEye className="h-4 w-4" />
          {fmtK(post.view_count ?? 0)}
        </span>
      </span>
    </Link>
  );
}

export function RealPostsPanel({
  username,
  kind,
  emptyTitle,
  emptyBody,
  onCount,
  posts: provided,
  hideCreateAction = false,
}: {
  username: string;
  kind: RealPostKind;
  emptyTitle: string;
  emptyBody: string;
  onCount?: (count: number) => void;
  /** Posts from an already-loaded profile bundle, when available. */
  posts?: RealPost[];
  hideCreateAction?: boolean;
}) {
  const [fetched, setFetched] = useState<RealPost[] | null>(null);
  const posts = provided ?? fetched;
  const setPosts = setFetched;
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (provided) {
      onCount?.(provided.length);
      return;
    }
    setError("");
    try {
      const next = await listUserPosts(username, { kind, limit: 60 });
      setPosts(next);
      onCount?.(next.length);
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
    return () => {
      window.removeEventListener("dixlen:post-published", onPublished);
      window.removeEventListener("dixlen:post-deleted", onPublished);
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
        <RealPostTile key={post.id} post={post} />
      ))}
    </div>
  );
}
