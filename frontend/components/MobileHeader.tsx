"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "../lib/auth";
import { normalizePathname } from "../lib/pathname";
import { currentTheme, toggleTheme } from "../lib/theme";
import { useUnread } from "../lib/useUnread";
import {
  IconBell,
  IconChevronDown,
  IconChevronLeft,
  IconCompose,
  IconIgBookmark,
  IconIgHeart,
  IconIgSearch,
  IconLogout,
  IconMenu,
  IconMoon,
  IconSettings,
  IconSun,
  IconUser,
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
  settings: "Settings",
  groups: "Groups",
  friends: "Friends",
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

export function MobileHeader() {
  const pathname = normalizePathname(usePathname());
  const router = useRouter();
  const { user, logout } = useAuth();
  const { notifications } = useUnread();
  const [menuOpen, setMenuOpen] = useState(false);
  const [theme, setThemeState] = useState<"dark" | "light">("light");
  const [query, setQuery] = useState("");
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setThemeState(currentTheme());
    setMenuOpen(false);
    try {
      setQuery(new URLSearchParams(window.location.search).get("q") ?? "");
    } catch {
      setQuery("");
    }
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
  if (isThread || pathname === "/reels") return null;

  const username = user?.username ?? "";
  const create = () => window.dispatchEvent(new Event("dixlen:create"));

  const accountMenu = menuOpen && user && (
    <>
      <button
        type="button"
        aria-label="Close menu"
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
        <Link
          href="/profile"
          onClick={() => setMenuOpen(false)}
          className="dx-menu-item"
        >
          <IconUser className="h-5 w-5 text-vk-text-alt dark:text-vk-dark-muted" />
          My profile
        </Link>
        <Link
          href="/notifications"
          onClick={() => setMenuOpen(false)}
          className="dx-menu-item"
        >
          <IconBell className="h-5 w-5 text-vk-text-alt dark:text-vk-dark-muted" />
          Notifications
          {notifications > 0 && (
            <span className="ml-auto flex h-4 min-w-4 items-center justify-center rounded-full bg-vk-red px-1 text-[10px] font-bold leading-none text-white">
              {notifications > 99 ? "99+" : notifications}
            </span>
          )}
        </Link>
        <Link
          href="/settings"
          onClick={() => setMenuOpen(false)}
          className="dx-menu-item"
        >
          <IconSettings className="h-5 w-5 text-vk-text-alt dark:text-vk-dark-muted" />
          Settings
        </Link>
        <button
          type="button"
          onClick={() => {
            setThemeState(toggleTheme());
            setMenuOpen(false);
          }}
          className="dx-menu-item w-full text-left"
        >
          {theme === "dark" ? (
            <IconSun className="h-5 w-5 text-vk-text-alt dark:text-vk-dark-muted" />
          ) : (
            <IconMoon className="h-5 w-5 text-vk-text-alt dark:text-vk-dark-muted" />
          )}
          {theme === "dark" ? "Light mode" : "Dark mode"}
        </button>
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
            Sign out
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
        <button type="button" onClick={create} aria-label="Create post" className={iconBtn}>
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
        <span className="w-11 shrink-0" aria-hidden="true" />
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
  } else if (pathname === "/search" || pathname === "/discover") {
    content = (
      <>
        <form
          className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-full bg-vk-highlight pl-3.5 pr-1.5 focus-within:bg-white focus-within:ring-2 focus-within:ring-vk-violet dark:bg-vk-dark-alt dark:focus-within:bg-vk-dark-card"
          onSubmit={(e) => {
            e.preventDefault();
            const q = query.trim();
            router.push(q ? `/search?q=${encodeURIComponent(q)}` : "/search");
          }}
        >
          <IconIgSearch className="h-5 w-5 shrink-0 text-vk-text-alt2 dark:text-vk-dark-muted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search"
            aria-label="Search Dixlen"
            className="min-w-0 flex-1 bg-transparent text-base text-vk-text outline-none placeholder:text-vk-text-alt2 dark:text-vk-dark-text dark:placeholder:text-vk-dark-muted2 [&::-webkit-search-cancel-button]:hidden"
          />
        </form>
        <Link href="/search?saved=1" aria-label="Saved" className={iconBtn}>
          <IconIgBookmark className="h-6 w-6" />
        </Link>
      </>
    );
  } else if (pathname === "/profile") {
    content = (
      <>
        <button type="button" onClick={create} aria-label="Create post" className={iconBtn}>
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
    const segment = pathname.split("/").filter(Boolean)[0] ?? "";
    const title =
      segment === "u"
        ? (pathname.split("/").filter(Boolean)[1] ?? "Profile")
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
        <span className="w-11 shrink-0" aria-hidden="true" />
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
