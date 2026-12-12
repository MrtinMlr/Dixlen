"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "../lib/auth";
import { normalizePathname } from "../lib/pathname";
import { useUnread } from "../lib/useUnread";
import {
  IconArchive,
  IconChevronDown,
  IconChevronLeft,
  IconCompose,
  IconIgBookmark,
  IconIgHeart,
  IconIgSearch,
  IconLogout,
  IconMenu,
  IconSettings,
} from "./icons";

// Instagram-style mobile header (Martin, 2026-12-12): no logo mark,
// no global search pill, no bell/avatar bar. Each primary surface
// gets the header Instagram gives it, and everything else gets a
// quiet back + title row:
//   home      +  |  Dixlen wordmark  |  heart (notifications)
//   messages  username⌄ centred      |  compose
//   search    search pill            |  bookmark (saved)
//   profile   +  |  username⌄        |  hamburger (account menu)
//   other     back | title
// Threads and Reels render no header here — they own their chrome.
// Desktop keeps the TopBar + left rail; this is lg:hidden.

const TITLES: Record<string, string> = {
  notifications: "Notifications",
  settings: "Settings and activity",
  groups: "Groups",
  friends: "Contacts",
  members: "Members",
  forums: "Forums",
  events: "Events",
  streams: "Streams",
  blog: "Blog",
  marketplace: "Marketplace",
  badges: "Badges",
  quests: "Quests",
  credits: "Credits",
  ranks: "Ranks",
  posts: "Post",
};

const iconBtn =
  "dx-press relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-vk-text transition-colors hover:bg-vk-highlight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet dark:text-vk-dark-text dark:hover:bg-vk-dark-alt";

function Badge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="absolute right-1 top-1 flex h-[15px] min-w-[15px] items-center justify-center rounded-full bg-vk-red px-0.5 text-[9px] font-bold leading-none text-white ring-2 ring-white dark:ring-vk-dark-card">
      {count > 99 ? "99+" : count}
    </span>
  );
}


// Live badge override: the notifications page announces the exact
// new unread total ("dixlen:notifications-read" with detail.unread)
// the moment Mark all read / a tap lands, so the bell clears
// instantly instead of waiting for useUnread's refetch (which also
// waits on the conversations request). The override holds only
// until the server count moves off the value it replaced, then the
// server count is truth again.
function useLiveNotifications(serverCount: number): number {
  const [override, setOverride] = useState<{
    count: number;
    base: number;
  } | null>(null);
  useEffect(() => {
    if (override && serverCount !== override.base) setOverride(null);
  }, [serverCount, override]);
  useEffect(() => {
    const onRead = (event: Event) => {
      const unread = (event as CustomEvent<{ unread?: unknown }>).detail
        ?.unread;
      if (typeof unread === "number") {
        setOverride({ count: Math.max(0, unread), base: serverCount });
      }
    };
    window.addEventListener("dixlen:notifications-read", onRead);
    return () =>
      window.removeEventListener("dixlen:notifications-read", onRead);
  }, [serverCount]);
  return override?.count ?? serverCount;
}

export function MobileHeader() {
  const pathname = normalizePathname(usePathname());
  const router = useRouter();
  const { user, logout } = useAuth();
  const { notifications: serverNotifications } = useUnread();
  const notifications = useLiveNotifications(serverNotifications);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  // Own profile is usually NOT /profile: nav links use /@username,
  // which the static export serves via the 404 redirect to
  // /u/?username=name — so an exact "/profile" check missed it and
  // the header fell back to back + "Profile" (Martin, 2026-12-12).
  // Read ?username= from location (not useSearchParams: this header
  // renders in the Shell on every page and must not force a Suspense
  // bailout on all of them).
  const [queryUsername, setQueryUsername] = useState<string | null>(null);

  useEffect(() => {
    setMenuOpen(false);
    setQueryUsername(
      new URLSearchParams(window.location.search).get("username"),
    );
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMenuOpen(false);
      menuButtonRef.current?.focus();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  const isThread =
    pathname === "/messages/thread" ||
    (pathname.startsWith("/messages/") && pathname !== "/messages");
  // Search owns its pill + saved row; no second header above it.
  if (isThread || pathname === "/reels" || pathname === "/search") return null;

  const username = user?.username ?? "";
  const create = () => window.dispatchEvent(new Event("dixlen:create"));

  // Every route shape that lands on your own profile: /profile,
  // /@me, /u/me and /u/?username=me (the /@me redirect target;
  // usernames compare case-insensitively, the redirect lowercases).
  const segments = pathname.split("/").filter(Boolean);
  const profileRouteName =
    segments.length === 1 && segments[0].startsWith("@")
      ? segments[0].slice(1)
      : segments.length === 2 && segments[0] === "u"
        ? segments[1]
        : pathname === "/u"
          ? queryUsername
          : null;
  const isOwnProfile =
    pathname === "/profile" ||
    (!!username &&
      !!profileRouteName &&
      profileRouteName.toLowerCase() === username.toLowerCase());

  const accountMenu = menuOpen && user && (
    <>
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        onClick={() => setMenuOpen(false)}
        className="fixed inset-0 z-40 cursor-default bg-transparent"
      />
      <div className="dx-menu absolute right-2 top-full z-50 mt-1 w-60">
        <div className="border-b border-vk-divider px-4 py-3 dark:border-vk-dark-border">
          <p className="truncate text-sm font-bold text-vk-text dark:text-vk-dark-text">
            {user.display_name ?? user.username}
          </p>
          <p className="truncate text-xs font-medium text-vk-text-alt dark:text-vk-dark-muted">
            @{user.username}
          </p>
        </div>
        {/* Profile menu, cleaned up (Martin, 2026-12-12): only items
            that go somewhere real. No My profile (you are on it), no
            theme toggle (it lives in Settings), no Notifications
            (the heart on home owns that). */}
        <Link
          href="/settings"
          onClick={() => setMenuOpen(false)}
          className="dx-menu-item"
        >
          <IconSettings className="h-5 w-5 text-vk-text-alt dark:text-vk-dark-muted" />
          Settings
        </Link>
        <Link
          href="/search?saved=1"
          onClick={() => setMenuOpen(false)}
          className="dx-menu-item"
        >
          <IconIgBookmark className="h-5 w-5 text-vk-text-alt dark:text-vk-dark-muted" />
          Saved
        </Link>
        <Link
          href="/settings#archive"
          onClick={() => setMenuOpen(false)}
          className="dx-menu-item"
        >
          <IconArchive className="h-5 w-5 text-vk-text-alt dark:text-vk-dark-muted" />
          Archive
        </Link>
        <div className="border-t border-vk-divider dark:border-vk-dark-border">
          <button
            type="button"
            onClick={() => {
              logout();
              setMenuOpen(false);
              router.push("/login");
            }}
            className="dx-menu-item w-full text-left font-semibold text-vk-red"
          >
            <IconLogout className="h-5 w-5" />
            Log out
          </button>
        </div>
      </div>
    </>
  );

  const usernameButton = (
    <button
      ref={menuButtonRef}
      type="button"
      onClick={() => setMenuOpen((v) => !v)}
      aria-haspopup="menu"
      aria-expanded={menuOpen}
      aria-label={`Account menu for ${username}`}
      className="dx-press flex h-11 min-w-0 items-center gap-1 rounded-full px-2 text-[17px] font-bold tracking-tight text-vk-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet dark:text-vk-dark-text"
    >
      <span className="truncate">{username}</span>
      <IconChevronDown className="h-4 w-4 shrink-0" />
    </button>
  );

  let content: React.ReactNode;
  if (pathname === "/" || pathname === "/feed") {
    content = (
      <>
        <button type="button" onClick={create} aria-label="Create" className={iconBtn}>
          <span aria-hidden="true" className="text-[28px] font-light leading-none">+</span>
        </button>
        <span className="min-w-0 flex-1 truncate text-center text-[22px] font-bold tracking-tight text-vk-text dark:text-vk-dark-text">
          Dixlen
        </span>
        <Link
          href="/notifications"
          aria-label={`Notifications, ${notifications} unread`}
          className={iconBtn}
        >
          <IconIgHeart className="h-6 w-6" />
          <Badge count={notifications} />
        </Link>
      </>
    );
  } else if (pathname === "/messages") {
    content = (
      <>
        <button type="button" onClick={create} aria-label="Create" className={iconBtn}>
          <span aria-hidden="true" className="text-[28px] font-light leading-none">+</span>
        </button>
        <span className="flex min-w-0 flex-1 justify-center">{usernameButton}</span>
        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event("dixlen:compose-message"))}
          aria-label="New message"
          className={iconBtn}
        >
          <IconCompose className="h-6 w-6" />
        </button>
      </>
    );
  } else if (pathname === "/discover") {
    content = (
      <>
        <button
          type="button"
          aria-label="Search Dixlen"
          onClick={() => router.push("/search?focus=1")}
          className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full bg-vk-highlight pl-3.5 pr-1.5 text-left dark:bg-vk-dark-alt"
        >
          <IconIgSearch className="h-5 w-5 shrink-0 text-vk-text-alt2 dark:text-vk-dark-muted" />
          <span className="truncate text-base text-vk-text-alt2 dark:text-vk-dark-muted2">
            Search
          </span>
        </button>
        <button type="button" onClick={create} aria-label="Create" className={iconBtn}>
          <span aria-hidden="true" className="text-[28px] font-light leading-none">+</span>
        </button>
        <Link href="/search?saved=1" aria-label="Saved" className={iconBtn}>
          <IconIgBookmark className="h-6 w-6" />
        </Link>
      </>
    );
  } else if (isOwnProfile) {
    content = (
      <>
        <button type="button" onClick={create} aria-label="Create" className={iconBtn}>
          <span aria-hidden="true" className="text-[28px] font-light leading-none">+</span>
        </button>
        <span className="flex min-w-0 flex-1 justify-center">{usernameButton}</span>
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-label="Account and settings menu"
          className={iconBtn}
        >
          <IconMenu className="h-6 w-6" />
        </button>
      </>
    );
  } else {
    const segment = segments[0] ?? "";
    const title =
      segment === "u" || segment.startsWith("@")
        ? (profileRouteName ?? "Profile")
        : (TITLES[segment] ??
          (segment ? segment[0].toUpperCase() + segment.slice(1) : "Dixlen"));
    content = (
      <>
        <button
          type="button"
          onClick={() => router.back()}
          aria-label="Back"
          className={iconBtn}
        >
          <IconChevronLeft className="h-6 w-6" />
        </button>
        <span className="min-w-0 flex-1 truncate text-[17px] font-bold tracking-tight text-vk-text dark:text-vk-dark-text">
          {title}
        </span>
        <button type="button" onClick={create} aria-label="Create" className={iconBtn}>
          <span aria-hidden="true" className="text-[28px] font-light leading-none">+</span>
        </button>
      </>
    );
  }

  return (
    <header className="fixed inset-x-0 top-0 z-50 h-14 border-b border-vk-divider bg-white dark:border-vk-dark-border dark:bg-vk-dark-card lg:hidden">
      <div className="relative mx-auto flex h-full w-full min-w-0 items-center gap-1 px-2">
        {content}
        {accountMenu}
      </div>
    </header>
  );
}
