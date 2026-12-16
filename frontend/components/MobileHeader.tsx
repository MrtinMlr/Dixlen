"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "../lib/auth";
import { normalizePathname } from "../lib/pathname";
import { useUnread } from "../lib/useUnread";
import { toggleTheme, useTheme } from "../lib/theme";
import { AccountSwitcher } from "./AccountSwitcher";
import {
  IconChevronDown,
  IconChevronLeft,
  IconCompose,
  IconIgBookmark,
  IconIgHeart,
  IconIgSearch,
  IconMenu,
  IconMoon,
  IconPlus,
  IconSettings,
  IconSun,
} from "./icons";

// Instagram-style mobile header (Martin, 2026-12-12): no logo mark,
// no global search pill, no bell/avatar bar. Each primary surface
// gets the header Instagram gives it, and everything else gets a
// quiet back + title row:
//   home      +  |  Dixlen wordmark  |  heart (notifications)
//   messages  username⌄ centred      |  compose
//   search    search pill            |  bookmark (saved)
//   profile   +  |  username⌄ (switcher) |  hamburger -> Settings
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
  "dx-press relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-vk-text hover:bg-vk-violet-soft hover:text-vk-violet-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet dark:text-vk-dark-text dark:hover:bg-vk-violet/15 dark:hover:text-vk-violet-light";

function Badge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span key={count} className="dx-badge-pop absolute right-1 top-1 flex h-[15px] min-w-[15px] items-center justify-center rounded-full bg-vk-red px-0.5 text-[9px] font-bold leading-none text-white ring-2 ring-white dark:ring-vk-dark-card">
      {count > 99 ? "99+" : count}
    </span>
  );
}


export function MobileHeader() {
  const pathname = normalizePathname(usePathname());
  const router = useRouter();
  const { user } = useAuth();
  const { notifications } = useUnread();
  const theme = useTheme();
  const [switcherOpen, setSwitcherOpen] = useState(false);
  // Own profile is usually NOT /profile: nav links use /@username,
  // which the static export serves via the 404 redirect to
  // /u/?username=name — so an exact "/profile" check missed it and
  // the header fell back to back + "Profile" (Martin, 2026-12-12).
  // Read ?username= from location (not useSearchParams: this header
  // renders in the Shell on every page and must not force a Suspense
  // bailout on all of them).
  const [queryUsername, setQueryUsername] = useState<string | null>(null);

  useEffect(() => {
    setSwitcherOpen(false);
    setQueryUsername(
      new URLSearchParams(window.location.search).get("username"),
    );
  }, [pathname]);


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

  const usernameButton = (
    <button
      type="button"
      onClick={() => setSwitcherOpen(true)}
      aria-haspopup="dialog"
      aria-expanded={switcherOpen}
      aria-label={`Switch account, current @${username}`}
      className="dx-press flex h-11 min-w-0 items-center gap-1 rounded-full px-2 text-[17px] font-bold tracking-tight text-vk-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet dark:text-vk-dark-text"
    >
      <span className="truncate">{username}</span>
      <IconChevronDown className={`h-4 w-4 shrink-0 text-vk-violet-ink transition-transform duration-300 [transition-timing-function:cubic-bezier(0.34,1.56,0.64,1)] dark:text-vk-violet-light ${switcherOpen ? "rotate-180" : ""}`} />
    </button>
  );

  let content: React.ReactNode;
  if (pathname === "/" || pathname === "/feed") {
    content = (
      <>
        <button type="button" onClick={create} aria-label="Create" className={iconBtn}>
          <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-full bg-vk-violet-soft text-[26px] font-light leading-none text-vk-violet-ink dark:bg-vk-violet/20 dark:text-vk-violet-light">+</span>
        </button>
        <span className="dx-wordmark min-w-0 flex-1 truncate text-center text-[23px] font-extrabold">
          Dixlen
        </span>
        <button
          type="button"
          onClick={() => toggleTheme()}
          aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
          aria-pressed={theme === "dark"}
          className={iconBtn}
        >
          {theme === "dark" ? (
            <IconSun className="h-6 w-6" />
          ) : (
            <IconMoon className="h-6 w-6" />
          )}
        </button>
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
        <Link href="/settings" aria-label="Settings" className={iconBtn}>
          <IconSettings className="h-6 w-6" />
        </Link>
        <span className="min-w-0 flex-1 truncate text-[17px] font-bold tracking-tight text-vk-text dark:text-vk-dark-text">Messages</span>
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
          className="dx-press flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full border border-vk-divider bg-vk-highlight pl-3.5 pr-1.5 text-left hover:border-vk-violet/30 dark:border-vk-dark-border dark:bg-vk-dark-alt dark:hover:border-vk-violet-light/30"
        >
          <IconIgSearch className="h-5 w-5 shrink-0 text-vk-text-alt2 dark:text-vk-dark-muted" />
          <span className="truncate text-base text-vk-text-alt2 dark:text-vk-dark-muted2">
            Search
          </span>
        </button>
        <button type="button" onClick={create} aria-label="Create" className={iconBtn}>
          <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-full bg-vk-violet-soft text-[26px] font-light leading-none text-vk-violet-ink dark:bg-vk-violet/20 dark:text-vk-violet-light">+</span>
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
          <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-full bg-vk-violet-soft text-[26px] font-light leading-none text-vk-violet-ink dark:bg-vk-violet/20 dark:text-vk-violet-light">+</span>
        </button>
        <span className="flex min-w-0 flex-1 justify-center">{usernameButton}</span>
        <Link href="/settings" aria-label="Settings" className={iconBtn}>
          <IconMenu className="h-6 w-6" />
        </Link>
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
        {pathname === "/settings" ? (
          <span className="h-11 w-11 shrink-0" aria-hidden="true" />
        ) : (
          <button type="button" onClick={create} aria-label="Create" className={iconBtn}>
            <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-full bg-vk-violet-soft text-[26px] font-light leading-none text-vk-violet-ink dark:bg-vk-violet/20 dark:text-vk-violet-light">+</span>
          </button>
        )}
      </>
    );
  }

  return (
    <header className="dx-glass fixed inset-x-0 top-0 z-50 h-[calc(3.5rem+env(safe-area-inset-top))] border-b border-vk-divider pt-[env(safe-area-inset-top)] dark:border-vk-dark-border lg:hidden">
      <div key={pathname} className="dx-header-in relative mx-auto flex h-full w-full min-w-0 items-center gap-1 px-2">
        {content}
        <AccountSwitcher open={switcherOpen} onClose={() => setSwitcherOpen(false)} />
      </div>
    </header>
  );
}
