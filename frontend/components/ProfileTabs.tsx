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
import { Avatar } from "./Avatar";
import { PostCard } from "./PostCard";
import { money } from "./DemoSections";
import {
  IconCart,
  IconGrid,
  IconIgHeart,
  IconIgPlay,
  IconIgRepost,
  IconReels,
  IconX,
} from "./icons";
import {
  deleteRealPost,
  formatPostDate,
  getProfileBundle,
  isVideoPost,
  listUserPosts,
  toggleRepost,
  type RealPost,
  type RealPostKind,
} from "../lib/posts-api";
import { profileHref } from "../lib/profile-link";
import { RealApiError } from "../lib/real-api";
import { useAuth } from "../lib/auth";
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
          href="/reels"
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
  const [selected, setSelected] = useState<RealPost | null>(null);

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
      <>
        <div className="grid grid-cols-3 gap-[2px]">
          {reposts.map((post) => (
            <RealPostTile key={post.id} post={post} onOpen={setSelected} />
          ))}
        </div>
        <RealPostDetail post={selected} onClose={() => setSelected(null)} />
      </>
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
// imports the tile + detail from here. Real posts always render
// ahead of demo tiles and never wear a demo badge.
// ---------------------------------------------------------------------

export function RealPostTile({
  post,
  tall,
  onOpen,
}: {
  post: RealPost;
  tall?: boolean;
  onOpen: (post: RealPost) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const video = isVideoPost(post);
  return (
    <button
      type="button"
      onClick={() => onOpen(post)}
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
      <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/55 to-transparent px-2 pb-1.5 pt-6 text-xs font-semibold text-white">
        <span className="block truncate drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">
          @{post.author.username}
        </span>
      </span>
    </button>
  );
}

export function RealPostDetail({
  post,
  onClose,
  onDeleted,
}: {
  post: RealPost | null;
  onClose: () => void;
  onDeleted?: (id: string) => void;
}) {
  const { realUser } = useAuth();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const [reposted, setReposted] = useState(false);
  const [repostCount, setRepostCount] = useState(0);
  const [repostBusy, setRepostBusy] = useState(false);

  useEffect(() => {
    setReposted(Boolean(post?.reposted_by_me));
    setRepostCount(post?.repost_count ?? 0);
  }, [post]);

  useEffect(() => {
    setConfirming(false);
    setError("");
    if (!post) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [post, onClose]);

  if (!post) return null;
  const own = realUser?.username === post.author.username;
  const authorHref = profileHref(post.author.username);

  const onRepost = async () => {
    if (repostBusy) return;
    if (!realUser) {
      setError("Log in to repost.");
      return;
    }
    const prevReposted = reposted;
    const prevCount = repostCount;
    setReposted(!prevReposted);
    setRepostCount(Math.max(0, prevCount + (prevReposted ? -1 : 1)));
    setRepostBusy(true);
    setError("");
    try {
      const res = await toggleRepost(post.id);
      setReposted(res.reposted);
      setRepostCount(res.repost_count);
    } catch (err) {
      setReposted(prevReposted);
      setRepostCount(prevCount);
      setError(
        err instanceof RealApiError ? err.message : "Could not repost. Try again.",
      );
    } finally {
      setRepostBusy(false);
    }
  };

  const remove = async () => {
    setDeleting(true);
    setError("");
    try {
      await deleteRealPost(post.id);
      onDeleted?.(post.id);
      onClose();
    } catch {
      setError("Could not delete this post. Try again.");
      setDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[90]" role="dialog" aria-modal="true" aria-label={`Post by @${post.author.username}`}>
      <button
        type="button"
        aria-label="Close post"
        onClick={onClose}
        className="dx-fade-in absolute inset-0 cursor-default bg-black/70"
      />
      <div className="dx-sheet-up absolute inset-x-0 bottom-0 max-h-[94dvh] overflow-y-auto rounded-t-3xl bg-white pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-vk-over-dark dark:bg-vk-dark-card sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-full sm:max-w-[560px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl sm:pb-5">
        <div className="flex items-center gap-3 px-4 pb-3 pt-4">
          <Link
            href={authorHref}
            onClick={onClose}
            className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-[10px]"
          >
            <Avatar
              username={post.author.username}
              displayName={post.author.display_name}
              avatarUrl={post.author.avatar_url}
              size="sm"
              ring={false}
            />
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
                {post.author.display_name || post.author.username}
              </span>
              <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                @{post.author.username} · {formatPostDate(post.created_at)}
                {post.kind !== "post" ? ` · ${post.kind}` : ""}
              </span>
            </span>
          </Link>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="dx-icon-btn shrink-0"
          >
            <IconX className="h-5 w-5" />
          </button>
        </div>

        {post.media_url &&
          (isVideoPost(post) ? (
            <video
              src={post.media_url}
              controls
              playsInline
              className="max-h-[62dvh] w-full bg-black object-contain"
            />
          ) : (
            <img
              src={post.media_url}
              alt={post.caption || `Photo by @${post.author.username}`}
              className="max-h-[62dvh] w-full bg-vk-highlight object-contain dark:bg-vk-dark-alt"
            />
          ))}

        {post.caption && (
          <p className="whitespace-pre-wrap px-4 pt-3 text-[15px] leading-6 text-vk-text dark:text-vk-dark-text">
            <Link
              href={authorHref}
              onClick={onClose}
              className="font-bold hover:underline"
            >
              {post.author.username}
            </Link>{" "}
            {post.caption}
          </p>
        )}

        {error && (
          <p role="alert" className="mx-4 mt-3 rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-medium text-vk-error dark:bg-red-950/40">
            {error}
          </p>
        )}

        <div className="flex items-center gap-2 px-4 pt-4">
          <button
            type="button"
            onClick={() => void onRepost()}
            disabled={repostBusy}
            aria-pressed={reposted}
            className={`dx-btn min-h-11 flex-1 ${reposted ? "dx-btn-secondary text-emerald-600 dark:text-emerald-400" : "dx-btn-outline"}`}
          >
            <IconIgRepost className="h-5 w-5" />
            {reposted ? "Reposted" : "Repost"}
            {repostCount > 0 ? ` · ${fmtK(repostCount)}` : ""}
          </button>
        </div>

        {own && (
          <div className="px-4 pt-4">
            {confirming ? (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void remove()}
                  disabled={deleting}
                  className="dx-btn min-h-11 flex-1 bg-vk-red font-semibold text-white hover:bg-vk-red-hover"
                >
                  {deleting ? "Deleting…" : "Delete this post"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  disabled={deleting}
                  className="dx-btn dx-btn-secondary min-h-11 flex-1"
                >
                  Keep it
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirming(true)}
                className="dx-btn dx-btn-danger min-h-11 w-full"
              >
                Delete post
              </button>
            )}
          </div>
        )}
      </div>
    </div>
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
  const [selected, setSelected] = useState<RealPost | null>(null);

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
    return () => window.removeEventListener("dixlen:post-published", onPublished);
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
    <>
      <div className="grid grid-cols-3 gap-[2px]">
        {posts.map((post) => (
          <RealPostTile key={post.id} post={post} onOpen={setSelected} />
        ))}
      </div>
      <RealPostDetail
        post={selected}
        onClose={() => setSelected(null)}
        onDeleted={(id) => {
          setPosts((prev) => {
            const next = (prev ?? []).filter((p) => p.id !== id);
            onCount?.(next.length);
            return next;
          });
        }}
      />
    </>
  );
}
