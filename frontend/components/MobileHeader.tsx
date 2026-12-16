"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "../lib/auth";
import { normalizePathname } from "../lib/pathname";
import { useUnread } from "../lib/useUnread";
import { toggleTheme, useTheme } from "../lib/theme";
import { useOverlayFocus } from "../lib/use-overlay-focus";
import {
  IconArchive,
  IconChevronDown,
  IconChevronLeft,
  IconCompose,
  IconIgBookmark,
  IconIgHeart,
  IconFriends,
  IconIgSearch,
  IconLogout,
  IconMembers,
  IconMenu,
  IconMoon,
  IconPlus,
  IconSettings,
  IconSun,
  IconUsers,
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
  const { user, logout } = useAuth();
  const { notifications } = useUnread();
  const theme = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmingLogout, setConfirmingLogout] = useState(false);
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

  // Account menu keyboard: focus first item on open, arrows
  // move, Escape/Tab close and return focus to the trigger;
  // the log-out confirm view focuses its safe "Stay" button.
  const accountMenuRef = useOverlayFocus(
    menuOpen,
    () => {
      setMenuOpen(false);
      setConfirmingLogout(false);
    },
    { mode: "menu", focusKey: confirmingLogout },
  );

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
      <div ref={accountMenuRef} role="menu" aria-label="Account and settings" className="dx-menu absolute right-2 top-full z-50 mt-1 max-h-[80dvh] w-60 overflow-y-auto">
        <div className="border-b border-vk-divider px-4 py-3 dark:border-vk-dark-border">
          <p className="truncate text-sm font-bold text-vk-text dark:text-vk-dark-text">
            {user.display_name ?? user.username}
          </p>
          <p className="truncate text-xs font-medium text-vk-text-alt dark:text-vk-dark-muted">
            @{user.username}
          </p>
        </div>
        {/* Account menu: everything secondary must be reachable on
            mobile — Settings, Notifications, Groups, Contacts,
            Create and the theme toggle live here (bottom nav has no
            More item, Martin 2026-12-13). No My profile (you are
            on it). */}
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
          onClick={() => toggleTheme()}
          aria-pressed={theme === "dark"}
          className="dx-menu-item w-full text-left"
        >
          {theme === "dark" ? (
            <IconSun className="h-5 w-5 text-vk-text-alt dark:text-vk-dark-muted" />
          ) : (
            <IconMoon className="h-5 w-5 text-vk-text-alt dark:text-vk-dark-muted" />
          )}
          {theme === "dark" ? "Light mode" : "Dark mode"}
        </button>
        <Link
          href="/notifications"
          onClick={() => setMenuOpen(false)}
          className="dx-menu-item"
        >
          <IconIgHeart className="h-5 w-5 text-vk-text-alt dark:text-vk-dark-muted" />
          Notifications
          {notifications > 0 && (
            <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-vk-red px-1.5 text-[11px] font-bold leading-none text-white">
              {notifications > 99 ? "99+" : notifications}
            </span>
          )}
        </Link>
        <Link
          href="/groups"
          onClick={() => setMenuOpen(false)}
          className="dx-menu-item"
        >
          <IconUsers className="h-5 w-5 text-vk-text-alt dark:text-vk-dark-muted" />
          Groups
        </Link>
        <Link
          href="/friends"
          onClick={() => setMenuOpen(false)}
          className="dx-menu-item"
        >
          <IconFriends className="h-5 w-5 text-vk-text-alt dark:text-vk-dark-muted" />
          Contacts
        </Link>
        <Link
          href="/members"
          onClick={() => setMenuOpen(false)}
          className="dx-menu-item"
        >
          <IconMembers className="h-5 w-5 text-vk-text-alt dark:text-vk-dark-muted" />
          Members
        </Link>
        <button
          type="button"
          onClick={() => {
            setMenuOpen(false);
            create();
          }}
          className="dx-menu-item w-full text-left"
        >
          <IconPlus className="h-5 w-5 text-vk-text-alt dark:text-vk-dark-muted" />
          Create
        </button>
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
          {confirmingLogout ? (
            <div className="px-4 py-3" role="alertdialog" aria-label="Confirm log out">
              <p className="text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                Log out of Dixlen?
              </p>
              <p className="mt-0.5 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
                You will need your password (or recovery code) to sign
                back in on this device.
              </p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  data-autofocus
                  onClick={() => setConfirmingLogout(false)}
                  className="dx-btn dx-btn-secondary min-h-11 flex-1"
                >
                  Stay
                </button>
                <button
                  type="button"
                  onClick={() => {
                    logout();
                    setConfirmingLogout(false);
                    setMenuOpen(false);
                    router.push("/login");
                  }}
                  className="dx-btn min-h-11 flex-1 bg-vk-error font-semibold text-white"
                >
                  Log out
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmingLogout(true)}
              className="dx-menu-item w-full text-left font-semibold text-vk-red dark:text-vk-error-light"
            >
              <IconLogout className="h-5 w-5" />
              Log out
            </button>
          )}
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
      <IconChevronDown className={`h-4 w-4 shrink-0 text-vk-violet-ink transition-transform duration-300 [transition-timing-function:cubic-bezier(0.34,1.56,0.64,1)] dark:text-vk-violet-light ${menuOpen ? "rotate-180" : ""}`} />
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
          <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-full bg-vk-violet-soft text-[26px] font-light leading-none text-vk-violet-ink dark:bg-vk-violet/20 dark:text-vk-violet-light">+</span>
        </button>
      </>
    );
  }

  return (
    <header className="dx-glass fixed inset-x-0 top-0 z-50 h-[calc(3.5rem+env(safe-area-inset-top))] border-b border-vk-divider pt-[env(safe-area-inset-top)] dark:border-vk-dark-border lg:hidden">
      <div key={pathname} className="dx-header-in relative mx-auto flex h-full w-full min-w-0 items-center gap-1 px-2">
        {content}
        {accountMenu}
      </div>
    </header>
  );
}
