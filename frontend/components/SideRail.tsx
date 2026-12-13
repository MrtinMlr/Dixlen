"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "../lib/auth";
import { useTheme } from "../lib/theme";
import { profileHref } from "../lib/profile-link";
import { normalizePathname } from "../lib/pathname";
import { useUnread } from "../lib/useUnread";
import { Avatar } from "./Avatar";
import { CreateSheet } from "./CreateSheet";
import {
  IconBell,
  IconDots,
  IconFriends,
  IconIgChat,
  IconIgHome,
  IconIgSearch,
  IconMembers,
  IconPlus,
  IconReels,
  IconSettings,
  IconUser,
  IconUsers,
} from "./icons";

// One nav model, both form factors (research §1/§9: five-or-fewer
// primary destinations, the same five everywhere — YouTube and
// Discord both paid for shipping two different navs).
//
// Desktop (>=1024px): persistent left rail under the top bar —
// icon + label at >=1280px, icon-only 1024–1280px. The same five as
// the mobile bar: Home · Explore · Create · Messages · Profile.
// Secondary surfaces live in the "More" overflow, not in the
// primary nav — the routes still exist, they are just demoted.
// Mobile: fixed bottom bar, same five slots, Reels in the centre.
// Create lives on the + in the mobile headers, Reels and this rail;
// every + opens the one Instagram Create sheet (CreateSheet).

function Badge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-vk-red px-1 text-[10px] font-bold leading-none text-white">
      {count > 99 ? "99+" : count}
    </span>
  );
}

// More is grouped so the secondary destinations scan as familiar
// clusters instead of one long undifferentiated list (Hick:
// grouping cuts the effective choice count). Sections with no
// backend yet (forums, blog, events, streams, marketplace,
// quests, badges, ranks, credits) are not linked from the nav;
// their routes still exist and show an honest empty state.
const MORE_GROUPS: {
  label: string;
  links: { href: string; label: string; icon: React.ReactNode }[];
}[] = [
  {
    label: "People",
    links: [
      { href: "/groups", label: "Groups", icon: <IconUsers className="h-5 w-5" /> },
      { href: "/friends", label: "Contacts", icon: <IconFriends className="h-5 w-5" /> },
      { href: "/members", label: "Members", icon: <IconMembers className="h-5 w-5" /> },
    ],
  },
  {
    label: "You",
    links: [
      { href: "/notifications", label: "Notifications", icon: <IconBell className="h-5 w-5" /> },
      { href: "/settings", label: "Settings", icon: <IconSettings className="h-5 w-5" /> },
    ],
  },
];
const MORE_LINKS = MORE_GROUPS.flatMap((g) => g.links);


export function SideRail() {
  const { user } = useAuth();
  const pathname = normalizePathname(usePathname());
  const { messages, notifications } = useUnread();
  const [createOpen, setCreateOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  // Escape closes the More menu and returns focus to its button
  // (audit-7); it previously only closed on outside click / link tap.
  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMoreOpen(false);
      moreButtonRef.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [moreOpen]);
  useEffect(() => {
    if (!mobileMoreOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileMoreOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [mobileMoreOpen]);
  // /@name links land on /u/?username=name (static export), so the
  // profile highlight must read the query — otherwise every /u page
  // lit Profile, whoever it belonged to. Read from location, not
  // useSearchParams, so the rail needs no Suspense boundary.
  const [queryUsername, setQueryUsername] = useState<string | null>(null);
  useEffect(() => {
    setQueryUsername(
      new URLSearchParams(window.location.search).get("username"),
    );
  }, [pathname]);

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
  // Active state matches the route exactly (Martin, 2026-12-12
  // audit): Explore is /search (audit2 merged /discover into it,
  // one name and one surface on desktop and mobile), Profile only
  // on your own profile in any of its route
  // shapes (/profile, /@you, /u/you, /u/?username=you — usernames
  // compare case-insensitively, the redirect lowercases).
  // Notifications lives in More, so More is what lights there.
  const searchActive = isActive("/search") || isActive("/discover");
  const reelsActive = isActive("/reels");
  // Reels chrome follows the theme (light bar in light mode, black
  // in dark) -- theme from the single store, never a local mirror.
  const theme = useTheme();
  const reelsDark = reelsActive && theme === "dark";
  // Inside a conversation the mobile bottom nav hides (Telegram/IG):
  // the thread is full-height (visualViewport) and its composer sits
  // at the very bottom — a fixed nav over it made chatting impossible.
  const isThread =
    pathname === "/messages/thread" ||
    (pathname.startsWith("/messages/") && pathname !== "/messages");
  const segments = pathname.split("/").filter(Boolean);
  const profileRouteName =
    segments.length === 1 && segments[0].startsWith("@")
      ? segments[0].slice(1)
      : segments.length === 2 && segments[0] === "u"
        ? segments[1]
        : pathname === "/u"
          ? queryUsername
          : null;
  const isProfileActive =
    pathname === "/profile" ||
    (!!user &&
      !!profileRouteName &&
      profileRouteName.toLowerCase() === user.username.toLowerCase());
  const moreActive = MORE_LINKS.some((l) => isActive(l.href));

  const primary = [
    {
      href: "/",
      label: "Home",
      active: homeActive,
      icon: <IconIgHome filled={homeActive} className="h-6 w-6" />,
    },
    {
      href: "/search",
      label: "Explore",
      active: searchActive,
      // Already on /search: the link alone changes nothing, so ask
      // the page to drop the Saved filter / open search (stuck
      // Saved filter). From elsewhere the plain /search URL resets.
      onClick: searchActive
        ? () => window.dispatchEvent(new Event("dixlen:explore-reset"))
        : undefined,
      icon: <IconIgSearch filled={searchActive} className="h-6 w-6" />,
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

  const profileIcon = user ? (
    <span
      className={`block rounded-full ${isProfileActive ? "ring-2 ring-vk-violet" : ""}`}
    >
      <Avatar
        username={user.username}
        displayName={user.display_name}
        avatarUrl={user.avatar_url}
        size="xs"
        ring={false}
      />
    </span>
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
              onClick={item.onClick}
            >
              {item.icon}
            </RailItem>
          ))}

          {/* Create — the primary action: violet, filled, unmissable */}
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            aria-label="Create"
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
              href={profileHref(user.username)}
              label="Profile"
              active={isProfileActive}
            >
              {profileIcon}
            </RailItem>
          )}

          {/* More — secondary surfaces, demoted from primary nav */}
          <div className="relative mt-auto">
            <button
              ref={moreButtonRef}
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              aria-haspopup="menu"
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
                  aria-hidden="true"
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
          On Reels the bar follows the theme too (light in light
          mode, black with white icons in dark). */}
      <nav
        className={`fixed inset-x-0 bottom-0 z-[80] h-[calc(4rem+env(safe-area-inset-bottom))] transform-gpu items-center justify-around px-2 pb-[env(safe-area-inset-bottom)] lg:hidden ${
          isThread ? "hidden" : "flex"
        } ${
          reelsDark
            ? "bg-black text-white"
            : "border-t border-vk-divider bg-white shadow-[0_-1px_12px_rgba(0,0,0,0.06)] dark:border-vk-dark-border dark:bg-vk-dark-card"
        }`}
        aria-label="Sections"
      >
        <IgNavItem href="/" label="Home" active={homeActive} dark={reelsDark}>
          <IconIgHome filled={homeActive} className="h-6 w-6" />
        </IgNavItem>
        <IgNavItem
          href="/search"
          label="Search"
          active={searchActive}
          dark={reelsDark}
          onClick={
            searchActive
              ? () =>
                  window.dispatchEvent(new Event("dixlen:explore-reset"))
              : undefined
          }
        >
          <IconIgSearch filled={searchActive} className="h-6 w-6" />
        </IgNavItem>
        <IgNavItem href="/reels" label="Reels" active={reelsActive} dark={reelsDark}>
          <IconReels filled={reelsActive} className="h-6 w-6" />
        </IgNavItem>
        <IgNavItem
          href="/messages"
          label="Messages"
          active={isActive("/messages")}
          badge={messages}
          dark={reelsDark}
        >
          <IconIgChat filled={isActive("/messages")} className="h-6 w-6" />
        </IgNavItem>
        <button
          type="button"
          onClick={() => setMobileMoreOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={mobileMoreOpen}
          aria-label={notifications > 0 ? `More sections, ${notifications} unread notifications` : "More sections"}
          className={`relative flex h-11 min-w-0 flex-1 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet ${
            moreActive
              ? reelsDark
                ? "dx-nav-pill bg-white/20 text-white"
                : "dx-nav-pill bg-vk-highlight text-vk-text dark:bg-white/15 dark:text-white"
              : reelsDark
                ? "text-white"
                : "text-vk-text-alt2 dark:text-vk-dark-muted"
          }`}
        >
          <span className="relative flex h-6 w-6 items-center justify-center">
            <IconDots className="h-6 w-6" />
            {notifications > 0 && (
              <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-vk-red ring-2 ring-white dark:ring-vk-dark-card" />
            )}
          </span>
        </button>
        {user ? (
          <Link
            href={profileHref(user.username)}
            aria-label="Profile"
            aria-current={isProfileActive ? "page" : undefined}
            className={`flex h-11 min-w-0 flex-1 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet ${
              isProfileActive
                ? reelsActive
                  ? "dx-nav-pill bg-white/20"
                  : "dx-nav-pill bg-vk-highlight dark:bg-white/15"
                : ""
            }`}
          >
            <span
              className={`block rounded-full ${isProfileActive ? "ring-2 ring-vk-violet" : ""}`}
            >
              <Avatar
                username={user.username}
                displayName={user.display_name}
                avatarUrl={user.avatar_url}
                pixelSize={28}
                ring={false}
              />
            </span>
          </Link>
        ) : (
          <IgNavItem href="/login" label="Sign in" active={pathname === "/login"} dark={reelsDark}>
            <IconUser className="h-6 w-6" />
          </IgNavItem>
        )}
      </nav>

      {/* Mobile More sheet: Groups/Contacts/Notifications/Settings/
          Create were desktop-only (rail More) or buried in the
          profile menu; on mobile they live here, one tap from the
          bottom bar on every surface. */}
      {mobileMoreOpen && (
        <div className="fixed inset-0 z-[90] lg:hidden" role="dialog" aria-modal="true" aria-label="More sections">
          <button
            type="button"
            aria-hidden="true"
            tabIndex={-1}
            onClick={() => setMobileMoreOpen(false)}
            className="absolute inset-0 cursor-default bg-black/40"
          />
          <div className="dx-sheet-up absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto rounded-t-[24px] bg-white px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-2 dark:bg-vk-dark-card">
            <div aria-hidden="true" className="mx-auto mb-2 h-1 w-10 rounded-full bg-vk-border dark:bg-vk-dark-border" />
            <h2 className="px-1 pb-1 text-lg font-bold text-vk-text dark:text-vk-dark-text">More</h2>
            <button
              type="button"
              onClick={() => {
                setMobileMoreOpen(false);
                setCreateOpen(true);
              }}
              className="dx-press mt-1 flex min-h-14 w-full items-center gap-3 rounded-[16px] bg-vk-violet px-4 text-left font-bold text-white"
            >
              <IconPlus className="h-5 w-5" /> Create
            </button>
            {MORE_GROUPS.map((group) => (
              <div key={group.label} className="mt-3">
                <p className="px-1 pb-1 text-xs font-semibold text-vk-text-alt2 dark:text-vk-dark-muted2">
                  {group.label}
                </p>
                {group.links.map((item) => {
                  const active = isActive(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileMoreOpen(false)}
                      aria-current={active ? "page" : undefined}
                      className={`dx-press flex min-h-14 w-full items-center gap-3 rounded-[16px] px-3 text-left text-[15px] font-medium hover:bg-vk-highlight dark:hover:bg-vk-dark-alt ${
                        active
                          ? "bg-vk-violet-soft font-semibold text-vk-violet dark:bg-vk-violet/15 dark:text-vk-cyan-light"
                          : "text-vk-text dark:text-vk-dark-text"
                      }`}
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-vk-highlight text-vk-text-alt dark:bg-vk-dark-alt dark:text-vk-dark-muted">
                        {item.icon}
                      </span>
                      <span className="min-w-0 flex-1">{item.label}</span>
                      {item.href === "/notifications" && notifications > 0 && (
                        <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-vk-red px-1.5 text-[11px] font-bold leading-none text-white">
                          {notifications > 99 ? "99+" : notifications}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Create sheet: Instagram Create menu + real publishing.
          Every + (rail, mobile headers, Reels) opens this one sheet
          via the dixlen:create event or the rail button. */}
      <CreateSheet open={createOpen} onClose={() => setCreateOpen(false)} />
    </>
  );
}

function RailItem({
  href,
  label,
  active,
  badge,
  onClick,
  children,
}: {
  href: string;
  label: string;
  active: boolean;
  badge?: number;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      onClick={onClick}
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
  onClick,
  children,
}: {
  href: string;
  label: string;
  active: boolean;
  badge?: number;
  dark?: boolean;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      aria-label={badge ? `${label}, ${badge} unread` : label}
      className={`relative flex h-11 min-w-0 flex-1 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet ${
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
