"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Header } from "./Header";
import { RightRail } from "./RightRail";
import { SideRail } from "./SideRail";
import { useAuth } from "../lib/auth";
import { normalizePathname } from "../lib/pathname";

// Shared shell: 80px violet header (60px on mobile) + 80px icon rails
// on desktop, flush bottom nav on mobile. /login, /register, /privacy
// and /terms are bare — no chrome. Every other page is signed-in only (Martin, 2026-12-01): the
// guard below renders a loading state until auth is known and sends
// guests to /login?next=<path> before any app content renders, so a
// guest never sees the feed or any app page, even for a frame. (The /
// feed page has the same gate on the server, via the session cookie, so
// guests never receive post HTML at all.)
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
  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <p className="text-sm font-medium text-vk-text-alt">Loading…</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-full flex-col">
      <Header onToggleRail={() => setRailExpanded((v) => !v)} />
      <SideRail expanded={railExpanded} />
      <RightRail />
      <div className="flex-1 pt-[60px] lg:pl-20 lg:pr-20 lg:pt-20">
        <div className="mx-auto w-full max-w-[1184px] px-4 pb-[100px] pt-8">
          {children}
        </div>
      </div>
      <footer className="border-t border-vk-divider py-6 text-center text-xs font-medium text-vk-text-alt2 dark:border-vk-dark-border dark:text-vk-dark-muted2 lg:pl-20 lg:pr-20">
        <span>Dixlen — a community for people who share what they love.</span>
        <span className="mx-2">·</span>
        <Link href="/privacy" className="hover:underline">
          Privacy
        </Link>
        <span className="mx-2">·</span>
        <Link href="/terms" className="hover:underline">
          Terms
        </Link>
      </footer>
    </div>
  );
}
