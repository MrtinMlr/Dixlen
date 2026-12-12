"use client";

// The four profile tabs Martin ordered (2026-12-12), Instagram-style:
// Posts, Reels, Reposts, Shop. Icon tab bar with an underline on the
// active tab, shared by /profile (real mode) and /u/[username]
// (demo profiles, which is also demo mode's own profile).
// Data honesty: reels/reposts/shop read the existing demo data in
// demo mode; real mode gets honest empty states, never demo content
// dressed as the user's own.
import Link from "next/link";
import { PostCard } from "./PostCard";
import { money } from "./DemoSections";
import {
  IconCart,
  IconGrid,
  IconIgHeart,
  IconIgRepost,
  IconReels,
} from "./icons";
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
  const reels = !real && IS_DEMO ? DEMO_REELS.filter((r) => r.author.username === username) : [];
  if (reels.length === 0) {
    return (
      <ProfileEmpty
        title="No reels yet"
        body={
          real
            ? "Posting reels from a real account is not connected yet. Messages already work."
            : `@${username} has not posted a reel yet.`
        }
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

export function RepostsPanel({ username, real }: { username: string; real?: boolean }) {
  // Demo reposts are the existing share-activity posts; there is no
  // separate repost graph in the demo data, so nothing is invented.
  const reposts =
    !real && IS_DEMO
      ? DEMO_POSTS.filter((p) => p.author.username === username && p.activity_kind === "share")
      : [];
  if (reposts.length === 0) {
    return (
      <ProfileEmpty
        title="No reposts yet"
        body={
          real
            ? "Reposting from a real account is not connected yet."
            : `Posts @${username} reposts will show up here.`
        }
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
            ? "Selling from a real account is not connected yet. The marketplace is still a demo."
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
