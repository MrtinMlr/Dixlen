"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Header } from "./Header";
import { SideRail } from "./SideRail";
import { useAuth } from "../lib/auth";
import { assetUrl } from "../lib/asset";
import { normalizePathname } from "../lib/pathname";

// Shared shell: static violet header (80px / 60px mobile) + fixed 80px
// icon rail on desktop (>=1366px, like the template), flush bottom nav
// on mobile, content-grid max-width 1184px centred in the full viewport
// (the template centres it; the fixed rail sits in the left margin),
// and the template's large white footer. /login, /register, /privacy
// and /terms are bare — no chrome. Every other page is signed-in only
// (Martin, 2026-12-01): the guard below renders a loading state until
// auth is known and sends guests to /login?next=<path> before any app
// content renders, so a guest never sees the feed or any app page, even
// for a frame. (The / feed page has the same gate on the server, via the
// session cookie, so guests never receive post HTML at all.)
const PUBLIC_PATHS = ["/login", "/register", "/privacy", "/terms"];

const FOOTER_COLS: { title: string; links: { href: string; label: string }[] }[] = [
  {
    title: "Community",
    links: [
      { href: "/", label: "Feed" },
      { href: "/members", label: "Members" },
      { href: "/messages", label: "Messages" },
      { href: "/friends", label: "Friends" },
    ],
  },
  {
    title: "Gamification",
    links: [
      { href: "/badges", label: "Badges" },
      { href: "/quests", label: "Quests" },
      { href: "/ranks", label: "Ranks" },
      { href: "/credits", label: "Credits" },
    ],
  },
  {
    title: "Forums",
    links: [
      { href: "/forums", label: "Forums" },
      { href: "/blog", label: "Blog" },
      { href: "/events", label: "Events" },
      { href: "/streams", label: "Streams" },
    ],
  },
  {
    title: "More Links",
    links: [
      { href: "/marketplace", label: "Marketplace" },
      { href: "/privacy", label: "Privacy" },
      { href: "/terms", label: "Terms" },
      { href: "/settings", label: "Settings" },
    ],
  },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = normalizePathname(usePathname());
  const router = useRouter();
  const { user, loading } = useAuth();
  const [railExpanded, setRailExpanded] = useState(false);
  const bare = PUBLIC_PATHS.includes(pathname);

  useEffect(() => {
    if (bare || loading || user) return;
    router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [bare, loading, user, pathname, router]);

  if (bare) {
    return <div className="min-h-full">{children}</div>;
  }

  // Auth still unknown, or a guest on the way to /login: render nothing
  // from the app — no header, no feed, no flash.
  //
  // BRANDED LOADING STATE (not a bare "Loading…" line): on a cold
  // load this is what the static HTML already contains, so it is the
  // first paint — before any JS runs — and on a slow connection it is
  // all the visitor sees for a while. It is pure static markup (logo
  // image + CSS spinner, no client state), so it renders identically
  // on the server and the client: no hydration mismatch. The logo src
  // is baked in at build time with the demo basePath (assetUrl()).
  if (loading || !user) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-vk-bg px-4 dark:bg-vk-dark-bg">
        <img
          src={assetUrl("/vk/logo.png")}
          alt="Dixlen"
          className="h-20 w-20 object-contain"
        />
        <span className="font-display text-2xl font-black uppercase tracking-wide text-vk-text dark:text-vk-dark-text">
          Dixlen
        </span>
        <span
          aria-hidden="true"
          className="h-6 w-6 animate-spin rounded-full border-[3px] border-vk-border border-t-vk-cyan dark:border-vk-dark-border dark:border-t-vk-cyan"
        />
        <p className="text-sm font-medium text-vk-text-alt dark:text-vk-dark-muted">
          Loading your community…
        </p>
      </div>
    );
  }

  return (
    <div className="flex min-h-full flex-col">
      <Header onToggleRail={() => setRailExpanded((v) => !v)} />
      <SideRail expanded={railExpanded} />
      <div className="flex-1">
        <div className="mx-auto w-full max-w-[1184px] px-4 pb-[100px] pt-8">
          {children}
        </div>
      </div>
      <footer className="border-t border-vk-divider bg-white dark:border-vk-dark-border dark:bg-vk-dark-card">
        <div className="mx-auto w-full max-w-[1184px] px-4 py-10">
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-5">
            <div className="lg:col-span-1">
              <Link href="/" className="flex items-center gap-2">
                <img
                  // The real file is /vk/logo.png — there is no /vk/login/
                  // directory. assetUrl() prefixes the demo basePath.
                  src={assetUrl("/vk/logo.png")}
                  alt=""
                  aria-hidden="true"
                  className="h-10 w-10 object-contain"
                />
                <span className="font-display text-xl font-black uppercase tracking-wide text-vk-text dark:text-vk-dark-text">
                  Dixlen
                </span>
              </Link>
              <p className="mt-4 text-sm font-medium leading-6 text-vk-text-alt dark:text-vk-dark-muted">
                A community for people who share what they love — games,
                art, music and the things you make.
              </p>
            </div>
            {FOOTER_COLS.map((col) => (
              <nav key={col.title} aria-label={col.title}>
                <h3 className="text-xs font-bold uppercase tracking-wide text-vk-text-alt2 dark:text-vk-dark-muted2">
                  {col.title}
                </h3>
                <ul className="mt-4 space-y-2.5">
                  {col.links.map((link) => (
                    <li key={link.href}>
                      <Link
                        href={link.href}
                        className="text-sm font-semibold text-vk-text-alt transition-colors hover:text-vk-violet dark:text-vk-dark-muted dark:hover:text-vk-dark-text"
                      >
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
          <div className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-vk-divider pt-6 dark:border-vk-dark-border">
            <p className="text-xs font-medium text-vk-text-alt2 dark:text-vk-dark-muted2">
              © 2026, Dixlen
            </p>
            <div className="flex items-center gap-5">
              <Link
                href="/privacy"
                className="text-xs font-semibold text-vk-text-alt transition-colors hover:text-vk-violet dark:text-vk-dark-muted"
              >
                Privacy
              </Link>
              <Link
                href="/terms"
                className="text-xs font-semibold text-vk-text-alt transition-colors hover:text-vk-violet dark:text-vk-dark-muted"
              >
                Terms
              </Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
