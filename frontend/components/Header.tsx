"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useAuth } from "../lib/auth";
import { normalizePathname } from "../lib/pathname";
import { useUnread } from "../lib/useUnread";
import { useCartCount } from "../lib/demo-cart";
import { IS_DEMO } from "../lib/demo";
import { nextRank, rankForPoints } from "../lib/rank";
import { currentTheme, toggleTheme } from "../lib/theme";
import { Avatar } from "./Avatar";
import {
  IconBell,
  IconCart,
  IconGrid,
  IconMessage,
  IconMoon,
  IconSearch,
  IconSun,
} from "./icons";

const NAV_LINKS = [
  { href: "/", label: "Feed" },
  { href: "/groups", label: "Groups" },
  { href: "/members", label: "Members" },
  { href: "/friends", label: "Friends" },
  // Demo only — the marketplace is not open in the real app yet.
  ...(IS_DEMO ? [{ href: "/marketplace", label: "Marketplace" }] : []),
];

function Badge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-vk-red px-1 text-[10px] font-bold leading-none text-white">
      {count > 99 ? "99+" : count}
    </span>
  );
}

function HeaderSearch() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [value, setValue] = useState(searchParams.get("q") ?? "");

  useEffect(() => {
    setValue(searchParams.get("q") ?? "");
  }, [searchParams]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = value.trim();
    router.push(q ? `/search?q=${encodeURIComponent(q)}` : "/search");
  };

  return (
    <form onSubmit={submit} role="search" className="min-w-0 flex-1">
      <div className="relative">
        <input
          type="search"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Search"
          aria-label="Search Dixlen"
          className="h-10 w-full rounded-[10px] border border-transparent bg-vk-header-input pl-4 pr-10 text-sm font-semibold text-white outline-none placeholder:font-medium placeholder:text-vk-header-icon focus:border-vk-cyan-light"
        />
        <button
          type="submit"
          aria-label="Search"
          className="absolute right-1 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-vk-header-icon transition-colors hover:text-white"
        >
          <IconSearch className="h-5 w-5" />
        </button>
      </div>
    </form>
  );
}

// 2026 header: Dixlen violet (#615DFA), 80px desktop / 60px mobile,
// blurred slightly on scroll with a hairline bottom edge. The violet is
// the brand — the modern restyle is in the surface (blur, hairline,
// quiet icons), not in removing the color. Search field is #4E4AC8,
// idle icons #8B88FF.
export function Header({ onToggleRail }: { onToggleRail: () => void }) {
  const { user, loading, logout } = useAuth();
  const pathname = normalizePathname(usePathname());
  const router = useRouter();
  const { messages, notifications } = useUnread();
  const cartCount = useCartCount();
  const [theme, setThemeState] = useState<"dark" | "light">("light");
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    setThemeState(currentTheme());
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const onToggleTheme = () => setThemeState(toggleTheme());

  const onLogout = () => {
    logout();
    setMenuOpen(false);
    router.push("/login");
  };

  const rank = user ? rankForPoints(user.points) : null;
  const upcoming = user ? nextRank(user.points) : null;
  const xpProgress = user
    ? upcoming
      ? Math.min(
          100,
          Math.round(
            ((user.points - (rank?.minPoints ?? 0)) /
              (upcoming.minPoints - (rank?.minPoints ?? 0))) *
              100,
          ),
        )
      : 100
    : 0;
  const xpNext = upcoming ? upcoming.minPoints - user!.points : 0;

  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 h-[60px] border-b border-white/15 transition-colors lg:h-20 ${
        scrolled ? "bg-vk-violet/90 backdrop-blur-md" : "bg-vk-violet"
      }`}
    >
      <div className="mx-auto flex h-full max-w-[1440px] items-center gap-2 px-4">
        {/* Logo */}
        <Link
          href="/"
          aria-label="Dixlen home"
          className="flex shrink-0 items-center gap-2"
        >
          <span className="hex-clip flex h-9 w-8 items-center justify-center bg-vk-cyan-dark font-display text-xl font-black text-white lg:h-11 lg:w-10 lg:text-2xl">
            D
          </span>
          <span className="font-display text-xl font-bold tracking-tight text-white">
            Dixlen
          </span>
        </Link>

        {/* Grid trigger — expands / collapses the left rail */}
        <button
          type="button"
          onClick={onToggleRail}
          aria-label="Toggle navigation menu"
          className="ml-1 hidden h-10 w-10 items-center justify-center rounded-[10px] text-vk-header-icon transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-cyan-light lg:flex"
        >
          <IconGrid className="h-5 w-5" />
        </button>

        {/* Nav */}
        <nav className="ml-2 hidden items-center gap-1 lg:flex" aria-label="Main">
          {NAV_LINKS.map((item) => {
            const active =
              pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`rounded-[10px] px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-cyan-light ${
                  active
                    ? "bg-white/15 text-white"
                    : "text-white/85 hover:bg-white/10 hover:text-white"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* Search */}
        <div className="mx-2 hidden min-w-0 flex-1 justify-center sm:flex sm:max-w-sm">
          <Suspense
            fallback={
              <div className="h-10 w-full rounded-[10px] bg-vk-header-input" />
            }
          >
            <HeaderSearch />
          </Suspense>
        </div>
        <div className="flex-1 sm:hidden" />
        <Link
          href="/search"
          aria-label="Search"
          className="flex h-10 w-10 items-center justify-center rounded-[10px] text-vk-header-icon transition-colors hover:bg-white/10 hover:text-white sm:hidden"
        >
          <IconSearch className="h-5 w-5" />
        </Link>

        {/* XP progress */}
        {user && upcoming && (
          <div className="mr-1 hidden w-[110px] shrink-0 xl:block">
            <p className="text-xs font-bold tracking-wide text-white">
              NEXT: <span className="text-vk-cyan-light">{xpNext} EXP</span>
            </p>
            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-vk-xp-track">
              <div
                className="h-full rounded-full bg-vk-cyan-light transition-[width]"
                style={{ width: `${xpProgress}%` }}
              />
            </div>
          </div>
        )}

        <div className="mx-1 hidden h-8 w-px bg-vk-header-divider xl:block" />

        {/* Theme toggle */}
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label="Toggle dark mode"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] text-vk-header-icon transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-cyan-light"
        >
          {theme === "dark" ? (
            <IconSun className="h-5 w-5" />
          ) : (
            <IconMoon className="h-5 w-5" />
          )}
        </button>

        {/* User / guest actions */}
        {loading ? (
          <span className="h-10 w-24 animate-pulse rounded-[10px] bg-white/20" />
        ) : user ? (
          <>
            <Link
              href="/messages"
              aria-label={`Messages, ${messages} unread`}
              className="relative hidden h-10 w-10 items-center justify-center rounded-[10px] text-vk-header-icon transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-cyan-light sm:flex"
            >
              <IconMessage className="h-5 w-5" />
              <Badge count={messages} />
            </Link>
            <Link
              href="/notifications"
              aria-label={`Notifications, ${notifications} unread`}
              className="relative hidden h-10 w-10 items-center justify-center rounded-[10px] text-vk-header-icon transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-cyan-light sm:flex"
            >
              <IconBell className="h-5 w-5" />
              <Badge count={notifications} />
            </Link>
            {IS_DEMO && (
              <Link
                href="/marketplace/cart"
                aria-label={`Shopping cart, ${cartCount} items`}
                className="relative hidden h-10 w-10 items-center justify-center rounded-[10px] text-vk-header-icon transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-cyan-light sm:flex"
              >
                <IconCart className="h-5 w-5" />
                <Badge count={cartCount} />
              </Link>
            )}
            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                aria-label="Account menu"
                aria-expanded={menuOpen}
                className="flex items-center gap-2 rounded-[10px] py-1 pl-1 pr-2 transition-colors hover:bg-white/10"
              >
                <Avatar
                  username={user.username}
                  displayName={user.display_name}
                  avatarUrl={user.avatar_url}
                  size="sm"
                />
                <span className="hidden max-w-28 truncate text-sm font-semibold text-white md:block">
                  {user.display_name ?? user.username}
                </span>
              </button>
              {menuOpen && (
                <div className="absolute right-0 mt-2 w-52 overflow-hidden rounded-xl border border-vk-divider bg-white shadow-vk-over-dark dark:border-vk-dark-border dark:bg-vk-dark-card">
                  <Link
                    href={`/u/${user.username}`}
                    onClick={() => setMenuOpen(false)}
                    className="block px-4 py-2.5 text-sm font-semibold text-vk-text hover:bg-vk-highlight dark:text-vk-dark-text dark:hover:bg-vk-dark-alt"
                  >
                    My profile
                  </Link>
                  <Link
                    href="/settings"
                    onClick={() => setMenuOpen(false)}
                    className="block px-4 py-2.5 text-sm font-semibold text-vk-text hover:bg-vk-highlight dark:text-vk-dark-text dark:hover:bg-vk-dark-alt"
                  >
                    Settings
                  </Link>
                  <Link
                    href="/friends"
                    onClick={() => setMenuOpen(false)}
                    className="block px-4 py-2.5 text-sm font-semibold text-vk-text hover:bg-vk-highlight dark:text-vk-dark-text dark:hover:bg-vk-dark-alt"
                  >
                    Friends
                  </Link>
                  <button
                    type="button"
                    onClick={onLogout}
                    className="block w-full px-4 py-2.5 text-left text-sm font-semibold text-vk-red hover:bg-vk-highlight dark:hover:bg-vk-dark-alt"
                  >
                    Sign out
                  </button>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="flex shrink-0 items-center gap-2">
            <Link
              href="/login"
              className="rounded-[10px] px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-white/10"
            >
              Sign in
            </Link>
            <Link
              href="/register"
              className="rounded-[10px] bg-vk-violet px-4 py-2 text-sm font-semibold text-white shadow-vk-btn-violet transition-colors hover:bg-vk-violet-hover"
            >
              Join free
            </Link>
          </div>
        )}
      </div>
    </header>
  );
}
