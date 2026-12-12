"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "../lib/auth";
import { assetUrl } from "../lib/asset";
import { IS_DEMO } from "../lib/demo";
import { normalizePathname } from "../lib/pathname";
import { useUnread } from "../lib/useUnread";
import { Composer } from "./Composer";
import {
  IconBell,
  IconCalendar,
  IconCart,
  IconCredits,
  IconDots,
  IconFilm,
  IconForum,
  IconFriends,
  IconIgChat,
  IconIgHome,
  IconIgSearch,
  IconList,
  IconMedal,
  IconMembers,
  IconPlus,
  IconRank,
  IconReels,
  IconSettings,
  IconUser,
  IconUsers,
  IconX,
} from "./icons";

// One nav model, both form factors (research §1/§9: five-or-fewer
// primary destinations, the same five everywhere — YouTube and
// Discord both paid for shipping two different navs).
//
// Desktop (>=1024px): persistent left rail under the top bar —
// icon + label at >=1280px, icon-only 1024–1280px. The same five as
// the mobile bar: Home · Discover · Create · Messages · Profile.
// Secondary surfaces live in the "More" overflow, not in the
// primary nav — the routes still exist, they are just demoted.
// Mobile: fixed bottom bar, same five slots, Create (+) raised in
// the centre. The + opens the composer sheet exactly as before
// (Composer's onPosted contract is untouched).

function Badge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-vk-red px-1 text-[10px] font-bold leading-none text-white">
      {count > 99 ? "99+" : count}
    </span>
  );
}

// More is grouped so ten secondary destinations scan as three
// familiar clusters instead of one long undifferentiated list
// (Hick: grouping cuts the effective choice count).
const MORE_GROUPS: {
  label: string;
  links: { href: string; label: string; icon: React.ReactNode }[];
}[] = [
  {
    label: "People",
    links: [
      { href: "/groups", label: "Groups", icon: <IconUsers className="h-5 w-5" /> },
      { href: "/friends", label: "Friends", icon: <IconFriends className="h-5 w-5" /> },
      { href: "/members", label: "Members", icon: <IconMembers className="h-5 w-5" /> },
    ],
  },
  {
    label: "Community",
    links: [
      { href: "/forums", label: "Forums", icon: <IconForum className="h-5 w-5" /> },
      { href: "/events", label: "Events", icon: <IconCalendar className="h-5 w-5" /> },
      { href: "/streams", label: "Streams", icon: <IconFilm className="h-5 w-5" /> },
      { href: "/blog", label: "Blog", icon: <IconForum className="h-5 w-5" /> },
      // Demo only: the marketplace is not open in the real app yet.
      ...(IS_DEMO
        ? [{ href: "/marketplace", label: "Marketplace", icon: <IconCart className="h-5 w-5" /> }]
        : []),
    ],
  },
  {
    label: "You",
    links: [
      { href: "/notifications", label: "Notifications", icon: <IconBell className="h-5 w-5" /> },
      { href: "/badges", label: "Badges", icon: <IconMedal className="h-5 w-5" /> },
      { href: "/quests", label: "Quests", icon: <IconList className="h-5 w-5" /> },
      { href: "/credits", label: "Credits", icon: <IconCredits className="h-5 w-5" /> },
      { href: "/ranks", label: "Ranks", icon: <IconRank className="h-5 w-5" /> },
      { href: "/settings", label: "Settings", icon: <IconSettings className="h-5 w-5" /> },
    ],
  },
];
const MORE_LINKS = MORE_GROUPS.flatMap((g) => g.links);

export function SideRail() {
  const { user } = useAuth();
  const pathname = normalizePathname(usePathname());
  const router = useRouter();
  const { messages, notifications } = useUnread();
  const [createOpen, setCreateOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  // Reels top-left + opens the same create sheet (no second composer).
  useEffect(() => {
    const open = () => setCreateOpen(true);
    window.addEventListener("dixlen:create", open);
    return () => window.removeEventListener("dixlen:create", open);
  }, []);

  const isActive = (href: string) =>
    href === "/"
      ? pathname === "/"
      : pathname === href || pathname.startsWith(`${href}/`);
  // Home IS the feed: / renders it, and /feed is the legacy route
  // that renders it too in the demo (a redirect in the real app).
  const homeActive = pathname === "/" || pathname === "/feed";
  // Discover covers both discovery surfaces: /discover is the
  // Discover tab (trending, Groups for you, People you may know)
  // and /search is Explore + search results, reached from the
  // top-bar search. The rail links to /discover — the Discover page
  // had no entry point at all before this.
  const discoverActive = isActive("/discover") || isActive("/search");
  const reelsActive = isActive("/reels");
  const isProfileActive =
    pathname === "/profile" ||
    (!!user && pathname === `/u/${user.username}`);
  const moreActive = MORE_LINKS.some((l) => isActive(l.href));

  const primary = [
    {
      href: "/",
      label: "Home",
      active: homeActive,
      icon: <IconIgHome filled={homeActive} className="h-6 w-6" />,
    },
    {
      href: "/discover",
      label: "Discover",
      active: discoverActive,
      icon: <IconIgSearch filled={discoverActive} className="h-6 w-6" />,
    },
    {
      href: "/reels",
      label: "Reels",
      active: reelsActive,
      icon: <IconReels filled={reelsActive} className="h-6 w-6" />,
    },
    {
      href: "/messages",
      label: "Messages",
      active: isActive("/messages"),
      badge: messages,
      icon: <IconIgChat filled={isActive("/messages")} className="h-6 w-6" />,
    },
  ];

  const profileIcon = user?.avatar_url ? (
    <img
      src={assetUrl(user.avatar_url)}
      alt=""
      aria-hidden="true"
      className={`h-6 w-6 rounded-full object-cover ${
        isProfileActive ? "ring-2 ring-vk-violet" : ""
      }`}
    />
  ) : (
    <IconUser className="h-6 w-6" />
  );

  return (
    <>
      {/* Desktop rail — under the top bar, fixed to the left edge */}
      <aside className={`fixed bottom-0 left-0 z-40 hidden w-20 flex-col border-r border-vk-divider bg-white dark:border-vk-dark-border dark:bg-vk-dark-card lg:flex xl:w-60 ${reelsActive ? "top-0" : "top-14"}`}>
        <nav className="flex flex-1 flex-col gap-1 px-3 py-4" aria-label="Sections">
          {primary.slice(0, 2).map((item) => (
            <RailItem
              key={item.href}
              href={item.href}
              label={item.label}
              active={item.active}
              badge={item.badge}
            >
              {item.icon}
            </RailItem>
          ))}

          {/* Create — the primary action: violet, filled, unmissable */}
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            aria-label="Create post"
            className="mt-1 flex h-12 w-12 items-center justify-center self-center rounded-full bg-vk-violet text-white transition-colors hover:bg-vk-violet-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet xl:h-12 xl:w-full xl:px-4"
          >
            <IconPlus className="h-6 w-6 shrink-0" />
            <span className="hidden text-sm font-bold xl:ml-2.5 xl:block">
              Create
            </span>
          </button>

          {primary.slice(2).map((item) => (
            <RailItem
              key={item.href}
              href={item.href}
              label={item.label}
              active={item.active}
              badge={item.badge}
            >
              {item.icon}
            </RailItem>
          ))}

          {user && (
            <RailItem
              href="/profile"
              label="Profile"
              active={isProfileActive}
            >
              {profileIcon}
            </RailItem>
          )}

          {/* More — secondary surfaces, demoted from primary nav */}
          <div className="relative mt-auto">
            <button
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              aria-label="More sections"
              aria-expanded={moreOpen}
              className={`flex h-12 w-12 items-center justify-center self-center rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet xl:h-12 xl:w-full xl:justify-start xl:px-4 ${
                moreActive || moreOpen
                  ? "bg-vk-violet-soft text-vk-violet dark:bg-vk-violet/15 dark:text-vk-cyan-light"
                  : "text-vk-text-alt hover:bg-vk-highlight hover:text-vk-text dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt dark:hover:text-vk-dark-text"
              }`}
            >
              <span className="relative flex h-6 w-6 items-center justify-center">
                <IconDots className="h-6 w-6" />
                {notifications > 0 && (
                  <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-vk-red ring-2 ring-white dark:ring-vk-dark-card" />
                )}
              </span>
              <span className="hidden text-sm font-bold xl:ml-2.5 xl:block">
                More
              </span>
            </button>
            {moreOpen && (
              <>
                <button
                  type="button"
                  aria-label="Close menu"
                  tabIndex={-1}
                  onClick={() => setMoreOpen(false)}
                  className="fixed inset-0 z-40 cursor-default bg-transparent"
                />
                <div className="dx-menu absolute bottom-0 left-full z-50 ml-3 max-h-[80vh] w-60 overflow-y-auto">
                  {MORE_GROUPS.map((group, gi) => (
                    <div
                      key={group.label}
                      className={
                        gi > 0
                          ? "mt-1 border-t border-vk-divider pt-1 dark:border-vk-dark-border"
                          : ""
                      }
                    >
                      <p className="px-3 pb-1 pt-2 text-xs font-semibold text-vk-text-alt2 dark:text-vk-dark-muted2">
                        {group.label}
                      </p>
                      {group.links.map((item) => {
                        const active = isActive(item.href);
                        return (
                          <Link
                            key={item.href}
                            href={item.href}
                            onClick={() => setMoreOpen(false)}
                            aria-current={active ? "page" : undefined}
                            className={`dx-menu-item ${
                              active
                                ? "bg-vk-violet-soft font-semibold text-vk-violet dark:bg-vk-violet/15 dark:text-vk-cyan-light"
                                : ""
                            }`}
                          >
                            <span className="flex h-5 w-5 items-center justify-center text-vk-text-alt2 dark:text-vk-dark-muted">
                              {item.icon}
                            </span>
                            {item.label}
                            {item.href === "/notifications" &&
                              notifications > 0 && (
                                <span className="ml-auto flex h-4 min-w-4 items-center justify-center rounded-full bg-vk-red px-1 text-[10px] font-bold leading-none text-white">
                                  {notifications > 99 ? "99+" : notifications}
                                </span>
                              )}
                          </Link>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </nav>
      </aside>

      {/* Mobile bottom nav, Instagram order (Martin, 2026-12-11):
          Home, Search, Reels centre (square-play, no Add), Messages
          paper plane, Profile avatar. Selected item sits in a pill.
          On Reels the bar is black with white icons like Instagram;
          elsewhere it follows the app theme. */}
      <nav
        className={`fixed inset-x-0 bottom-0 z-[80] flex h-[calc(4rem+env(safe-area-inset-bottom))] transform-gpu items-center justify-around px-2 pb-[env(safe-area-inset-bottom)] lg:hidden ${
          reelsActive
            ? "bg-black text-white"
            : "border-t border-vk-divider bg-white shadow-[0_-1px_12px_rgba(0,0,0,0.06)] dark:border-vk-dark-border dark:bg-vk-dark-card"
        }`}
        aria-label="Sections"
      >
        <IgNavItem href="/" label="Home" active={homeActive} dark={reelsActive}>
          <IconIgHome filled={homeActive} className="h-6 w-6" />
        </IgNavItem>
        <IgNavItem
          href="/search"
          label="Search"
          active={discoverActive}
          dark={reelsActive}
        >
          <IconIgSearch filled={discoverActive} className="h-6 w-6" />
        </IgNavItem>
        <IgNavItem href="/reels" label="Reels" active={reelsActive} dark={reelsActive}>
          <IconReels filled={reelsActive} className="h-6 w-6" />
        </IgNavItem>
        <IgNavItem
          href="/messages"
          label="Messages"
          active={isActive("/messages")}
          badge={messages}
          dark={reelsActive}
        >
          <IconIgChat filled={isActive("/messages")} className="h-6 w-6" />
        </IgNavItem>
        {user ? (
          <Link
            href="/profile"
            aria-label="Profile"
            aria-current={isProfileActive ? "page" : undefined}
            className={`flex h-11 w-16 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet ${
              isProfileActive
                ? reelsActive
                  ? "dx-nav-pill bg-white/20"
                  : "dx-nav-pill bg-vk-highlight dark:bg-white/15"
                : ""
            }`}
          >
            {user.avatar_url ? (
              <img
                src={assetUrl(user.avatar_url)}
                alt=""
                aria-hidden="true"
                className={`h-7 w-7 rounded-full object-cover ${
                  isProfileActive ? "ring-2 ring-vk-violet" : ""
                }`}
              />
            ) : (
              <IconUser className="h-6 w-6" />
            )}
          </Link>
        ) : (
          <IgNavItem href="/login" label="Sign in" active={pathname === "/login"} dark={reelsActive}>
            <IconUser className="h-6 w-6" />
          </IgNavItem>
        )}
      </nav>

      {/* Create sheet — the composer. Bottom sheet on mobile, centred
          dialog on desktop; same <Composer> and onPosted contract as
          before (close + go home after posting). */}
      {createOpen && (
        <div
          className="fixed inset-0 z-[90]"
          role="dialog"
          aria-label="Create post"
        >
          <button
            type="button"
            aria-label="Close"
            onClick={() => setCreateOpen(false)}
            className="absolute inset-0 cursor-default bg-black/60"
          />
          <div className="absolute inset-x-0 bottom-0 max-h-[85vh] overflow-y-auto rounded-t-3xl bg-white px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3 shadow-vk-over-dark dark:bg-vk-dark-card sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-full sm:max-w-[600px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl sm:pb-4">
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

function RailItem({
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
      className={`flex h-12 w-12 items-center justify-center self-center rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet xl:h-12 xl:w-full xl:justify-start xl:px-4 ${
        active
          ? "bg-vk-violet-soft text-vk-violet dark:bg-vk-violet/15 dark:text-vk-cyan-light"
          : "text-vk-text-alt hover:bg-vk-highlight hover:text-vk-text dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt dark:hover:text-vk-dark-text"
      }`}
    >
      <span className="relative flex h-6 w-6 items-center justify-center">
        {children}
        {badge ? <Badge count={badge} /> : null}
      </span>
      <span className="hidden text-sm font-bold xl:ml-2.5 xl:block">
        {label}
      </span>
    </Link>
  );
}

function IgNavItem({
  href,
  label,
  active,
  badge,
  dark,
  children,
}: {
  href: string;
  label: string;
  active: boolean;
  badge?: number;
  dark?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      aria-label={badge ? `${label}, ${badge} unread` : label}
      className={`relative flex h-11 w-16 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet ${
        active
          ? dark
            ? "dx-nav-pill bg-white/20 text-white"
            : "dx-nav-pill bg-vk-highlight text-vk-text dark:bg-white/15 dark:text-white"
          : dark
            ? "text-white"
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
