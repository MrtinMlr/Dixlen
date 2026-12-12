"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "../lib/auth";
import { assetUrl } from "../lib/asset";
import { currentTheme, toggleTheme } from "../lib/theme";
import { useUnread } from "../lib/useUnread";
import { profileHref } from "../lib/profile-link";
import { Avatar } from "./Avatar";
import {
  IconBell,
  IconPlus,
  IconIgSearch,
  IconLogout,
  IconMoon,
  IconSettings,
  IconSun,
  IconUser,
} from "./icons";

// Slim top bar — on EVERY app page. This replaces the old solid-violet
// 80px header that only existed on profile pages: logo + persistent
// search + notifications bell + avatar menu, 56px tall, white/dark
// surface with a hairline bottom border. Settings and the theme toggle
// are now reachable from anywhere (the old header-only-on-profile rule
// hid them from every other page).
function Badge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="absolute -right-2 -top-1.5 flex h-[15px] min-w-[15px] items-center justify-center rounded-full bg-vk-red px-0.5 text-[9px] font-bold leading-none text-white ring-2 ring-white dark:ring-vk-dark-card">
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

export function TopBar() {
  const { user, loading, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const { notifications: serverNotifications } = useUnread();
  const notifications = useLiveNotifications(serverNotifications);
  const [theme, setThemeState] = useState<"dark" | "light">("light");
  const [menuOpen, setMenuOpen] = useState(false);
  const accountButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setThemeState(currentTheme());
  }, []);

  // Navigating anywhere (bottom nav, rail, links) closes the menu.
  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMenuOpen(false);
      accountButtonRef.current?.focus();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  const onToggleTheme = () => {
    setThemeState(toggleTheme());
    setMenuOpen(false);
  };

  const onLogout = () => {
    logout();
    setMenuOpen(false);
    router.push("/login");
  };

  // Desktop only — mobile uses the Instagram-style MobileHeader.
  return (
    <header className="fixed inset-x-0 top-0 z-50 hidden h-14 border-b border-vk-divider bg-white dark:border-vk-dark-border dark:bg-vk-dark-card lg:block">
      <div className="mx-auto flex h-full w-full min-w-0 max-w-[1360px] items-center gap-2 px-3 sm:gap-3 sm:px-4">
        {/* Logo */}
        <Link
          href="/"
          aria-label="Dixlen home"
          className="flex min-h-11 shrink-0 items-center gap-2 rounded-full px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet"
        >
          <img
            src={assetUrl("/vk/logo.png")}
            alt=""
            aria-hidden="true"
            className="h-9 w-9 object-contain"
          />
          <span className="hidden text-[19px] font-bold tracking-tight text-vk-text dark:text-vk-dark-text md:block">
            Dixlen
          </span>
        </Link>

        {/* Search pill — tapping opens the IG-style search view on
            /search (recents + live results), pill autofocused. On
            /search itself the page owns the one real search input,
            so the slot shows the surface name instead of a second
            stacked search box or an empty hole (Martin, 2026-12-12
            audit): same layout, no duplicate input. */}
        <div className="min-w-0 flex-1">
          {pathname === "/search" || pathname === "/search/" ? (
            <p
              aria-current="page"
              className="flex h-11 items-center justify-center text-[17px] font-bold tracking-tight text-vk-text dark:text-vk-dark-text"
            >
              Explore
            </p>
          ) : (
          <button
            type="button"
            aria-label="Search Dixlen"
            onClick={() => router.push("/search?focus=1")}
            className="mx-auto flex h-11 w-full min-w-0 max-w-[480px] items-center gap-2 rounded-full bg-vk-highlight px-4 text-left transition-colors hover:bg-vk-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet dark:bg-vk-dark-alt dark:hover:bg-vk-dark-border"
          >
            <IconIgSearch className="h-5 w-5 shrink-0 text-vk-text-alt2 dark:text-vk-dark-muted" />
            <span className="truncate text-[15px] text-vk-text-alt2 dark:text-vk-dark-muted2">
              Search
            </span>
          </button>
          )}
        </div>

        {/* Create: always visible in the header, every page. */}
        <button
          type="button"
          aria-label="Create"
          onClick={() => window.dispatchEvent(new Event("dixlen:create"))}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-vk-violet text-white transition-colors hover:bg-vk-violet-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet"
        >
          <IconPlus className="h-6 w-6" />
        </button>

        {/* Notifications bell */}
        <Link
          href="/notifications"
          aria-label={`Notifications, ${notifications} unread`}
          className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-vk-text-alt transition-colors hover:bg-vk-highlight hover:text-vk-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt dark:hover:text-vk-dark-text"
        >
          <span className="relative">
            <IconBell className="h-[22px] w-[22px]" />
            <Badge count={notifications} />
          </span>
        </Link>

        {/* Avatar menu: profile / settings / theme toggle / sign out */}
        {loading ? (
          <span className="h-9 w-9 shrink-0 animate-pulse rounded-full bg-vk-highlight dark:bg-vk-dark-alt" />
        ) : user ? (
          <div className="relative shrink-0">
            <button
              ref={accountButtonRef}
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="Account and settings menu"
              aria-expanded={menuOpen}
              className="flex h-11 w-11 items-center justify-center rounded-full transition-colors hover:ring-2 hover:ring-vk-violet focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet"
            >
              <Avatar
                username={user.username}
                displayName={user.display_name}
                avatarUrl={user.avatar_url}
                pixelSize={36}
                ring={false}
              />
            </button>
            {menuOpen && (
              <>
                <button
                  type="button"
                  aria-hidden="true"
                  tabIndex={-1}
                  onClick={() => setMenuOpen(false)}
                  className="fixed inset-0 z-40 cursor-default bg-transparent"
                />
                <div className="absolute right-0 top-full z-50 mt-2 dx-menu w-60">
                  <div className="border-b border-vk-divider px-4 py-3 dark:border-vk-dark-border">
                    <p className="truncate text-sm font-bold text-vk-text dark:text-vk-dark-text">
                      {user.display_name ?? user.username}
                    </p>
                    <p className="truncate text-xs font-medium text-vk-text-alt dark:text-vk-dark-muted">
                      @{user.username}
                    </p>
                  </div>
                  <Link
                    href={profileHref(user.username)}
                    onClick={() => setMenuOpen(false)}
                    className="flex min-h-11 items-center gap-2.5 px-4 py-2.5 text-sm font-semibold text-vk-text hover:bg-vk-highlight dark:text-vk-dark-text dark:hover:bg-vk-dark-alt"
                  >
                    <IconUser className="h-5 w-5 text-vk-text-alt dark:text-vk-dark-muted" />
                    My profile
                  </Link>
                  <Link
                    href="/settings"
                    onClick={() => setMenuOpen(false)}
                    className="flex min-h-11 items-center gap-2.5 px-4 py-2.5 text-sm font-semibold text-vk-text hover:bg-vk-highlight dark:text-vk-dark-text dark:hover:bg-vk-dark-alt"
                  >
                    <IconSettings className="h-5 w-5 text-vk-text-alt dark:text-vk-dark-muted" />
                    Settings
                  </Link>
                  <button
                    type="button"
                    onClick={onToggleTheme}
                    className="flex min-h-11 w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm font-semibold text-vk-text hover:bg-vk-highlight dark:text-vk-dark-text dark:hover:bg-vk-dark-alt"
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
                      onClick={onLogout}
                      className="flex min-h-11 w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm font-semibold text-vk-red hover:bg-vk-highlight dark:hover:bg-vk-dark-alt"
                    >
                      <IconLogout className="h-5 w-5" />
                      Sign out
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        ) : (
          <Link
            href="/login"
            className="dx-btn dx-btn-primary shrink-0"
          >
            Log in
          </Link>
        )}
      </div>
    </header>
  );
}
