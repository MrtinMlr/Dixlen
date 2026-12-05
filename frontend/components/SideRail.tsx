"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { useAuth } from "../lib/auth";
import { assetUrl } from "../lib/asset";
import { IS_DEMO } from "../lib/demo";
import { DEMO_BADGES } from "../lib/demo-data";
import { badgeArt } from "../lib/demo-art";
import { normalizePathname } from "../lib/pathname";
import { useUnread } from "../lib/useUnread";
import { Avatar } from "./Avatar";
import { Composer } from "./Composer";
import {
  IconBell,
  IconCalendar,
  IconCart,
  IconForum,
  IconFriends,
  IconHome,
  IconIgChat,
  IconIgCreate,
  IconIgHome,
  IconIgSearch,
  IconList,
  IconMedal,
  IconMembers,
  IconMessage,
  IconUser,
  IconX,
} from "./icons";

// Left rail (desktop, >=1366px like the theme): the template's
// #navigation-widget-small — a fixed 80px white rail, NO avatar on top,
// NO badges, 11 outline-grey icons, active = cyan tile (bg #23D2E2 +
// cyan shadow, white icon). The grid trigger expands it to the 300px
// navigation widget: cover strip 76px (the user's cover), medium avatar
// + name + @mention overlapping, badge hexes (max 4 + "+N"), user stats,
// then the menu. Mobile: flush full-width bottom nav (Dixlen's own;
// the template has a guest-only floaty bar instead — see the audit).

function Badge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-vk-red px-1 text-[10px] font-bold leading-none text-white">
      {count > 99 ? "99+" : count}
    </span>
  );
}

function RailItem({
  href,
  label,
  active,
  expanded,
  children,
}: {
  href: string;
  label: string;
  active: boolean;
  expanded: boolean;
  children: React.ReactNode;
}) {
  const cls = active
    ? "bg-vk-cyan text-white shadow-vk-btn-cyan"
    : "text-vk-text-alt2 hover:bg-vk-highlight hover:text-vk-text dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt dark:hover:text-vk-dark-text";
  if (expanded) {
    return (
      <Link
        href={href}
        aria-current={active ? "page" : undefined}
        className={`flex items-center gap-3 rounded-[10px] px-[30px] py-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-cyan ${cls}`}
      >
        <span className="flex h-6 w-6 items-center justify-center">
          {children}
        </span>
        {label}
      </Link>
    );
  }
  return (
    <Link
      href={href}
      title={label}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      className={`flex h-12 w-12 items-center justify-center rounded-[10px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-cyan ${cls}`}
    >
      {children}
    </Link>
  );
}

export function SideRail({
  expanded,
  hasHeader,
}: {
  expanded: boolean;
  /** True on profile pages, where the header still exists — the rail
      then starts below it (top-20); everywhere else it starts at the
      very top (top-0). */
  hasHeader: boolean;
}) {
  const { user, loading } = useAuth();
  const pathname = normalizePathname(usePathname());
  const router = useRouter();
  const { messages } = useUnread();
  const [createOpen, setCreateOpen] = useState(false);

  const isActive = (href: string) =>
    href === "/"
      ? pathname === "/"
      : pathname === href || pathname.startsWith(`${href}/`);

  const items = [
    { href: "/", label: "Feed", icon: <IconHome className="h-5 w-5" /> },
    // Groups are gone from navigation — they live inside chat now
    // (Messages > Groups). The routes redirect to /messages.
    { href: "/members", label: "Members", icon: <IconMembers className="h-5 w-5" /> },
    { href: "/friends", label: "Friends", icon: <IconFriends className="h-5 w-5" /> },
    { href: "/messages", label: "Messages", icon: <IconMessage className="h-5 w-5" /> },
    { href: "/notifications", label: "Notifications", icon: <IconBell className="h-5 w-5" /> },
    { href: "/forums", label: "Forums", icon: <IconForum className="h-5 w-5" /> },
    // Demo-only sections (marketplace, gamification, events, blog,
    // streams) — the real app has no backend for these yet, so they stay
    // out of the nav until they launch. In the static demo they are the
    // whole point, so they show here. Streams + Blog live in the header
    // "More" dropdown and the footer, not the rail (11 icons, like the
    // template's rail).
    ...(IS_DEMO
      ? [
          { href: "/marketplace", label: "Marketplace", icon: <IconCart className="h-5 w-5" /> },
          { href: "/badges", label: "Badges", icon: <IconMedal className="h-5 w-5" /> },
          { href: "/quests", label: "Quests", icon: <IconList className="h-5 w-5" /> },
          { href: "/events", label: "Events", icon: <IconCalendar className="h-5 w-5" /> },
        ]
      : []),
  ];

  const unlockedBadges = IS_DEMO
    ? DEMO_BADGES.filter((b) => b.unlocked)
    : [];
  const shownBadges = unlockedBadges.slice(0, 4);
  const moreBadges = unlockedBadges.length - shownBadges.length;

  return (
    <>
      {/* Desktop rail */}
      <aside
        className={`fixed bottom-0 left-0 z-40 hidden flex-col overflow-y-auto bg-white shadow-vk-over dark:bg-vk-dark-card min-[1366px]:flex ${
          hasHeader ? "top-20" : "top-0"
        } ${expanded ? "w-[300px]" : "w-20 items-center py-5"}`}
      >
        {expanded ? (
          <>
            {/* Cover strip (76px) + user, like .navigation-widget */}
            <div className="relative shrink-0">
              <img
                src={assetUrl(user?.cover_url ?? "/vk/default-cover.png")}
                alt=""
                aria-hidden="true"
                className="h-[76px] w-full object-cover"
              />
              <div className="-mt-[54px] flex justify-center">
                {loading ? (
                  <span className="block h-[110px] w-[100px] animate-pulse bg-vk-highlight dark:bg-vk-dark-alt" />
                ) : user ? (
                  <Link href={`/u/${user.username}`} aria-label="My profile">
                    <Avatar
                      username={user.username}
                      displayName={user.display_name}
                      avatarUrl={user.avatar_url}
                      size="lg"
                    />
                  </Link>
                ) : null}
              </div>
              {user && (
                <div className="px-4 pb-2 pt-3 text-center">
                  <Link
                    href={`/u/${user.username}`}
                    className="block truncate text-base font-bold text-vk-text hover:underline dark:text-vk-dark-text"
                  >
                    {user.display_name ?? user.username}
                  </Link>
                  <span className="mt-0.5 block text-xs font-medium text-vk-text-alt">
                    @{user.username}
                  </span>
                </div>
              )}
              {/* Badge hexes, max 4 + "+N" */}
              {shownBadges.length > 0 && (
                <div className="flex items-center justify-center gap-1.5 px-4 pb-3">
                  {shownBadges.map((b) => (
                    <Link key={b.id} href="/badges" title={b.name} aria-label={b.name}>
                      <img
                        src={badgeArt(b.id)}
                        alt=""
                        aria-hidden="true"
                        className="h-[35px] w-8 object-contain"
                      />
                    </Link>
                  ))}
                  {moreBadges > 0 && (
                    <Link
                      href="/badges"
                      aria-label={`${moreBadges} more badges`}
                      className="hex-clip flex h-[35px] w-8 items-center justify-center bg-vk-highlight text-xs font-bold text-vk-text-alt2 dark:bg-vk-dark-alt"
                    >
                      +{moreBadges}
                    </Link>
                  )}
                </div>
              )}
              {/* User stats: posts / friends / followers */}
              {user && (
                <div className="flex items-center justify-center px-4 pb-4">
                  <div className="px-3 text-center">
                    <p className="text-sm font-bold text-vk-text dark:text-vk-dark-text">
                      {user.posts_count}
                    </p>
                    <p className="text-xs font-bold uppercase text-vk-text-alt2">
                      Posts
                    </p>
                  </div>
                  <span aria-hidden="true" className="h-5 w-px bg-vk-divider dark:bg-vk-dark-border" />
                  <div className="px-3 text-center">
                    <p className="text-sm font-bold text-vk-text dark:text-vk-dark-text">
                      {user.following_count}
                    </p>
                    <p className="text-xs font-bold uppercase text-vk-text-alt2">
                      Friends
                    </p>
                  </div>
                  <span aria-hidden="true" className="h-5 w-px bg-vk-divider dark:bg-vk-dark-border" />
                  <div className="px-3 text-center">
                    <p className="text-sm font-bold text-vk-text dark:text-vk-dark-text">
                      {user.followers_count}
                    </p>
                    <p className="text-xs font-bold uppercase text-vk-text-alt2">
                      Followers
                    </p>
                  </div>
                </div>
              )}
            </div>

            <p className="px-[30px] pb-2 pt-1 text-xs font-bold uppercase text-vk-text-alt2">
              Sections
            </p>
            <nav
              className="flex w-full flex-col gap-1 px-0 pb-10"
              aria-label="Sections"
            >
              {items.map((item) => (
                <RailItem
                  key={item.href}
                  href={item.href}
                  label={item.label}
                  active={isActive(item.href)}
                  expanded
                >
                  {item.icon}
                </RailItem>
              ))}
            </nav>
          </>
        ) : (
          <nav
            className="mt-[26px] flex flex-col gap-2.5"
            aria-label="Sections"
          >
            {items.map((item) => (
              <RailItem
                key={item.href}
                href={item.href}
                label={item.label}
                active={isActive(item.href)}
                expanded={false}
              >
                {item.icon}
              </RailItem>
            ))}
          </nav>
        )}
      </aside>

      {/* Mobile bottom nav — Instagram order, LTR left→right:
          Home | Search | + (create) | Chat | Profile. Icons only, no
          labels (like Instagram); the active tab shows the filled icon,
          and the profile tab shows the user's real photo in a circle
          with a ring when active. + opens the composer as a bottom
          sheet. The template has a guest-only floaty bar instead — see
          the audit — this is Dixlen's own nav. */}
      <nav
        className="fixed inset-x-0 bottom-0 z-40 flex h-16 items-center justify-around border-t border-vk-divider bg-white pb-[env(safe-area-inset-bottom)] dark:border-vk-dark-border dark:bg-vk-dark-card min-[1366px]:hidden"
        aria-label="Sections"
      >
        <IgNavItem href="/" label="Home" active={pathname === "/"}>
          <IconIgHome filled={pathname === "/"} className="h-6 w-6" />
        </IgNavItem>
        <IgNavItem
          href="/search"
          label="Search"
          active={isActive("/search")}
        >
          <IconIgSearch filled={isActive("/search")} className="h-6 w-6" />
        </IgNavItem>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          aria-label="Create post"
          className="flex h-12 w-12 items-center justify-center text-vk-text transition-colors hover:text-vk-violet focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-cyan dark:text-vk-dark-text"
        >
          <IconIgCreate className="h-6 w-6" />
        </button>
        <IgNavItem
          href="/messages"
          label="Chat"
          active={isActive("/messages")}
          badge={messages}
        >
          <IconIgChat filled={isActive("/messages")} className="h-6 w-6" />
        </IgNavItem>
        {user ? (
          <Link
            href={`/u/${user.username}`}
            aria-label="Profile"
            aria-current={
              pathname === `/u/${user.username}` ? "page" : undefined
            }
            className="flex h-12 w-12 items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-cyan"
          >
            {user.avatar_url ? (
              <img
                src={assetUrl(user.avatar_url)}
                alt=""
                aria-hidden="true"
                className={`h-7 w-7 rounded-full object-cover ${
                  pathname === `/u/${user.username}`
                    ? "ring-2 ring-vk-text ring-offset-2 ring-offset-white dark:ring-white dark:ring-offset-vk-dark-card"
                    : ""
                }`}
              />
            ) : (
              <IconUser className="h-6 w-6 text-vk-text-alt2 dark:text-vk-dark-muted" />
            )}
          </Link>
        ) : (
          <IgNavItem href="/login" label="Sign in" active={pathname === "/login"}>
            <IconUser className="h-6 w-6" />
          </IgNavItem>
        )}
      </nav>

      {/* Create sheet — the composer as a bottom sheet (mobile nav +). */}
      {createOpen && (
        <div className="fixed inset-0 z-[60] min-[1366px]:hidden" role="dialog" aria-label="Create post">
          <button
            type="button"
            aria-label="Close"
            onClick={() => setCreateOpen(false)}
            className="absolute inset-0 cursor-default bg-black/60"
          />
          <div className="absolute inset-x-0 bottom-0 max-h-[85vh] overflow-y-auto rounded-t-3xl bg-white px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3 shadow-vk-over-dark dark:bg-vk-dark-card">
            <div className="flex items-center justify-between px-1 pb-3">
              <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
                Create post
              </h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Close create sheet"
                className="flex h-10 w-10 items-center justify-center rounded-full text-vk-text-alt2 transition-colors hover:bg-vk-highlight dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
              >
                <IconX className="h-5 w-5" />
              </button>
            </div>
            <Composer
              onPosted={() => {
                setCreateOpen(false);
                router.push("/");
              }}
            />
          </div>
        </div>
      )}
    </>
  );
}

function IgNavItem({
  href,
  label,
  active,
  badge,
  children,
}: {
  href: string;
  label: string;
  active: boolean;
  badge?: number;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      aria-label={badge ? `${label}, ${badge} unread` : label}
      className={`relative flex h-12 w-12 items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-cyan ${
        active
          ? "text-vk-text dark:text-white"
          : "text-vk-text-alt2 dark:text-vk-dark-muted"
      }`}
    >
      <span className="relative flex h-6 w-6 items-center justify-center">
        {children}
        {badge ? <Badge count={badge} /> : null}
      </span>
    </Link>
  );
}
