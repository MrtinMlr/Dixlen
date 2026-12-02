"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useAuth } from "../lib/auth";
import { assetUrl } from "../lib/asset";
import { normalizePathname } from "../lib/pathname";
import { useUnread } from "../lib/useUnread";
import { useCartCount } from "../lib/demo-cart";
import { IS_DEMO } from "../lib/demo";
import { currentTheme, toggleTheme } from "../lib/theme";
import {
  IconBell,
  IconCart,
  IconGrid,
  IconMessage,
  IconMoon,
  IconSearch,
  IconSettings,
  IconSun,
} from "./icons";

// Header, copied from the 1.3.0 theme's logged-in header
// (template-part/header/header-logged-in.php): solid violet #615DFA,
// NOT sticky, 80px desktop / 60px at <=960px, logo image + "DIXLEN"
// brand text (Titillium 900, 1.25rem, uppercase), grid trigger cell,
// nav links padding 0 24px / line-height 80px / 0.875rem 700 / hover
// #41EFFF, search 30% with #4E4AC8 input, action cells 80x80 with
// #8B88FF icons and #7A77FD dividers, settings gear with dropdown.
// The XP bar is dropped (live demo has none); the avatar lives in the
// expanded rail, not the header. Nav is compact like the theme's:
// Feed / Groups / Members / Friends + a "More" dropdown.

const NAV_LINKS = [
  { href: "/", label: "Feed" },
  { href: "/groups", label: "Groups" },
  { href: "/members", label: "Members" },
  { href: "/friends", label: "Friends" },
];

const MORE_LINKS = [
  { href: "/forums", label: "Forums" },
  // Demo only — the marketplace is not open in the real app yet.
  ...(IS_DEMO ? [{ href: "/marketplace", label: "Marketplace" }] : []),
  { href: "/badges", label: "Badges" },
  { href: "/quests", label: "Quests" },
  { href: "/events", label: "Events" },
  { href: "/streams", label: "Streams" },
  { href: "/blog", label: "Blog" },
];

function Badge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="absolute -right-2 -top-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-vk-red px-1 text-[10px] font-bold leading-none text-white">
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
          placeholder="Enter your search here…"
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

export function Header({ onToggleRail }: { onToggleRail: () => void }) {
  const { user, loading, logout } = useAuth();
  const pathname = normalizePathname(usePathname());
  const router = useRouter();
  const { messages, notifications } = useUnread();
  const cartCount = useCartCount();
  const [theme, setThemeState] = useState<"dark" | "light">("light");
  const [menuOpen, setMenuOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    setThemeState(currentTheme());
  }, []);

  const onToggleTheme = () => setThemeState(toggleTheme());

  const onLogout = () => {
    logout();
    setMenuOpen(false);
    router.push("/login");
  };

  const moreActive = MORE_LINKS.some(
    (l) => pathname === l.href || pathname.startsWith(`${l.href}/`),
  );

  return (
    <header className="h-[60px] bg-vk-violet min-[961px]:h-20">
      <div className="flex h-full items-center">
        {/* Logo: real template logo mark (80x80) + brand text */}
        <Link
          href="/"
          aria-label="Dixlen home"
          className="flex h-full shrink-0 items-center"
        >
          <img
            // The real file is /vk/logo.png — there is no /vk/login/
            // directory. assetUrl() prefixes the demo basePath.
            src={assetUrl("/vk/logo.png")}
            alt=""
            aria-hidden="true"
            className="h-[60px] w-[60px] object-contain min-[961px]:h-20 min-[961px]:w-20"
          />
          <span className="ml-5 hidden font-display text-xl font-black uppercase tracking-wide text-white lg:block">
            Dixlen
          </span>
        </Link>

        {/* Grid trigger — expands / collapses the left rail (>=1366px) */}
        <button
          type="button"
          onClick={onToggleRail}
          aria-label="Toggle navigation menu"
          className="hidden h-[60px] w-[60px] items-center justify-center text-vk-header-icon transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-vk-cyan-light min-[961px]:h-20 min-[961px]:w-20 min-[1366px]:flex"
        >
          <IconGrid className="h-5 w-5" />
        </button>

        {/* Nav (>=1366px, like the theme) */}
        <nav
          className="hidden items-center min-[1366px]:flex"
          aria-label="Main"
        >
          {NAV_LINKS.map((item) => {
            const active =
              pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`flex h-20 items-center px-6 text-sm font-bold leading-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-vk-cyan-light ${
                  active ? "text-vk-cyan-light" : "text-white hover:text-vk-cyan-light"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
          <div className="relative">
            <button
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              aria-expanded={moreOpen}
              aria-haspopup="true"
              className={`flex h-20 items-center gap-1.5 px-6 text-sm font-bold leading-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-vk-cyan-light ${
                moreActive || moreOpen
                  ? "text-vk-cyan-light"
                  : "text-white hover:text-vk-cyan-light"
              }`}
            >
              More
              <span
                aria-hidden="true"
                className={`inline-block h-0 w-0 border-x-4 border-t-[5px] border-x-transparent border-t-current transition-transform ${
                  moreOpen ? "rotate-180" : ""
                }`}
              />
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
                <div className="absolute left-0 top-full z-50 w-52 overflow-hidden rounded-xl border border-vk-divider bg-white shadow-vk-over-dark dark:border-vk-dark-border dark:bg-vk-dark-card">
                  {MORE_LINKS.map((item) => (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMoreOpen(false)}
                      className="block px-4 py-2.5 text-sm font-semibold text-vk-text hover:bg-vk-highlight dark:text-vk-dark-text dark:hover:bg-vk-dark-alt"
                    >
                      {item.label}
                    </Link>
                  ))}
                </div>
              </>
            )}
          </div>
        </nav>

        {/* Search: 30% of the header at >=1366px, flexible below */}
        <div className="mx-2 hidden min-w-0 flex-1 justify-center sm:flex min-[1366px]:mx-0 min-[1366px]:w-[30%] min-[1366px]:flex-none min-[1366px]:justify-start min-[1366px]:px-0">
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
          className="flex h-[60px] w-[60px] items-center justify-center text-vk-header-icon transition-colors hover:text-white min-[961px]:h-20 min-[961px]:w-20 sm:hidden"
        >
          <IconSearch className="h-5 w-5" />
        </Link>

        {/* Right side: action cells 80x80 (>=961px), 60x60 below */}
        <div className="ml-auto flex h-full shrink-0 items-stretch">
          {/* Theme toggle */}
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Toggle dark mode"
            className="hidden h-full w-[60px] items-center justify-center text-vk-header-icon transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-vk-cyan-light sm:flex min-[961px]:w-20"
          >
            {theme === "dark" ? (
              <IconSun className="h-5 w-5" />
            ) : (
              <IconMoon className="h-5 w-5" />
            )}
          </button>

          {loading ? (
            <span className="mx-2 hidden h-10 w-24 animate-pulse self-center rounded-[10px] bg-white/20 sm:block" />
          ) : user ? (
            <>
              <Link
                href="/messages"
                aria-label={`Messages, ${messages} unread`}
                className="relative hidden h-full w-[60px] items-center justify-center text-vk-header-icon transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-vk-cyan-light sm:flex min-[961px]:w-20"
              >
                <span className="relative">
                  <IconMessage className="h-5 w-5" />
                  <Badge count={messages} />
                </span>
              </Link>
              <Link
                href="/notifications"
                aria-label={`Notifications, ${notifications} unread`}
                className="relative hidden h-full w-[60px] items-center justify-center text-vk-header-icon transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-vk-cyan-light sm:flex min-[961px]:w-20"
              >
                <span className="relative">
                  <IconBell className="h-5 w-5" />
                  <Badge count={notifications} />
                </span>
              </Link>
              {IS_DEMO && (
                <Link
                  href="/marketplace/cart"
                  aria-label={`Shopping cart, ${cartCount} items`}
                  className="relative hidden h-full w-[60px] items-center justify-center text-vk-header-icon transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-vk-cyan-light sm:flex min-[961px]:w-20"
                >
                  <span className="relative">
                    <IconCart className="h-5 w-5" />
                    <Badge count={cartCount} />
                  </span>
                </Link>
              )}
              {/* Settings gear + dropdown (the theme's header-settings) */}
              <div className="relative flex h-full">
                <button
                  type="button"
                  onClick={() => setMenuOpen((v) => !v)}
                  aria-label="Account and settings menu"
                  aria-expanded={menuOpen}
                  className="flex h-full w-[60px] items-center justify-center text-vk-header-icon transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-vk-cyan-light min-[961px]:w-20"
                >
                  <IconSettings className="h-5 w-5" />
                </button>
                {menuOpen && (
                  <>
                    <button
                      type="button"
                      aria-label="Close menu"
                      tabIndex={-1}
                      onClick={() => setMenuOpen(false)}
                      className="fixed inset-0 z-40 cursor-default bg-transparent"
                    />
                    <div className="absolute right-0 top-full z-50 w-52 overflow-hidden rounded-xl border border-vk-divider bg-white shadow-vk-over-dark dark:border-vk-dark-border dark:bg-vk-dark-card">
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
                  </>
                )}
              </div>
            </>
          ) : (
            <div className="flex shrink-0 items-center gap-2 pr-4">
              <Link
                href="/login"
                className="flex h-12 items-center rounded-[10px] bg-vk-cyan px-6 text-sm font-bold text-white shadow-vk-btn-cyan transition-colors hover:bg-vk-cyan-hover"
              >
                Login
              </Link>
              <Link
                href="/register"
                className="hidden px-3 py-2 text-sm font-semibold text-white transition-colors hover:text-vk-cyan-light sm:block"
              >
                Join free
              </Link>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
