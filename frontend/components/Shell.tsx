"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Header } from "./Header";
import { SideRail } from "./SideRail";
import { useAuth } from "../lib/auth";
import { assetUrl } from "../lib/asset";
import { normalizePathname } from "../lib/pathname";

// Shared shell: the violet header (80px / 60px mobile) exists ONLY on
// profile pages (Martin, 2026-12-05); the fixed 80px icon rail on
// desktop (>=1366px, like the template) starts at top-0 without it and
// top-20 under it on profile pages; flush bottom nav on mobile,
// content-grid max-width 1184px centred in the full viewport
// (the template centres it; the fixed rail sits in the left margin).
// No footer — removed entirely (Martin, 2026-12-05).
// /login, /register, /privacy and /terms are bare — no chrome. Every
// other page is signed-in only (Martin, 2026-12-01): the guard below
// renders a loading state until auth is known and sends guests to
// /login?next=<path> before any app content renders, so a guest never
// sees the feed or any app page, even for a frame. (The / feed page has
// the same gate on the server, via the session cookie, so guests never
// receive post HTML at all.)
const PUBLIC_PATHS = ["/login", "/register", "/privacy", "/terms"];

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

  // The header lives ONLY on profile pages (Martin, 2026-12-05); every
  // other app page has no header. The rail offset follows it (top-0
  // without the header, top-20 under it on profile pages).
  const isProfilePage =
    pathname === "/u" ||
    (pathname != null && pathname.startsWith("/u/"));

  return (
    <div className="flex min-h-full flex-col">
      {isProfilePage && (
        <Header onToggleRail={() => setRailExpanded((v) => !v)} />
      )}
      <SideRail expanded={railExpanded} hasHeader={isProfilePage} />
      <div className="flex-1">
        <div className="mx-auto w-full max-w-[1184px] px-4 pb-[100px] pt-8">
          {children}
        </div>
      </div>
    </div>
  );
}
