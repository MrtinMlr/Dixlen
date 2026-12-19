"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { MobileHeader } from "./MobileHeader";
import { SideRail } from "./SideRail";
import { TopBar } from "./TopBar";
import { useAuth } from "../lib/auth";
import { DixlenLogo } from "./DixlenLogo";
import { BootSplash } from "./BootSplash";
import { normalizePathname } from "../lib/pathname";
import { getRealToken } from "../lib/real-api";
import { loginHref } from "../lib/login-href";
import { profileHref } from "../lib/profile-link";
import { GuestBanner } from "./GuestBanner";

// Shared shell (2026-12-06 rebuild): a slim top bar on EVERY app
// page (logo, persistent search, notifications bell, avatar menu —
// settings and the theme toggle are reachable everywhere now; the
// old solid-violet header that only existed on profile pages is
// gone) + the persistent left rail on desktop / bottom bar on mobile
// (SideRail). Content sits below the top bar and beside the rail
// (lg: 80px icon rail, xl: 240px labelled rail); pages keep their
// own internal layout inside the 1184px container — the feed's own
// 3-column grid and the right rail live there, untouched.
// No footer — removed entirely (Martin, 2026-12-05).
// /login, /register, the public pages (/about, /contact, /faq,
// /guidelines, /changelog, /privacy, /terms, /transparency) are bare — no chrome,
// and guests may read them. /onboarding is bare too but signed-in
// only: it is the step right after signup. Every
// other page is signed-in only (Martin, 2026-12-01): the guard below
// renders a loading state until auth is known and sends guests to
// /login?next=<path> before any app content renders, so a guest never
// sees the feed or any app page, even for a frame. (The / feed page has
// the same gate on the server, via the session cookie, so guests never
// receive post HTML at all.)
const PUBLIC_PATHS = [
  "/login",
  "/register",
  "/signup",
  "/about",
  "/contact",
  "/faq",
  "/guidelines",
  "/changelog",
  "/privacy",
  "/terms",
  "/transparency",
  // Linked from the public footer; guests must reach them too.
  "/status",
  "/moderation",
];

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = normalizePathname(usePathname());
  const router = useRouter();
  const { user, loading, logout } = useAuth();
  const [loopBroken, setLoopBroken] = useState(false);
  const isPublic = PUBLIC_PATHS.includes(pathname);
  // Guest public-profile exception (audit batch B): ONLY /u and
  // /u/<username> may render signed-out, because the profile bundle
  // endpoint is anonymous-allowed and private accounts still lock
  // their content server-side (can_view_content). The general login
  // gate is untouched: feed, search, messages and every other app
  // page still redirect guests to /login. Follow/Message on a
  // guest profile already route to /login?next=/@username.
  const isGuestProfile =
    pathname === "/u" || pathname.startsWith("/u/");
  const bare = isPublic || pathname === "/onboarding";
  const immersive = pathname === "/reels";
  const [slideDir, setSlideDir] = useState<"next" | "prev" | null>(null);

  // Native long-press menus (copy/download/share image or link)
  // do not belong inside the app; Dixlen has its own long-press
  // actions. Text fields keep their native editing menu.
  useEffect(() => {
    const onContextMenu = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (target.closest("input, textarea, select, [contenteditable='true']")) return;
      if (target.closest("img, video, a, button, [role='button']")) event.preventDefault();
    };
    document.addEventListener("contextmenu", onContextMenu);
    return () => document.removeEventListener("contextmenu", onContextMenu);
  }, []);

  // Swipe between the five bottom-nav pages (Martin, 2026-12-16):
  // Home -> Reels -> Messages -> Search -> Profile, in nav order.
  // Horizontal scrollers (stories, chips, carousels), inputs and
  // videos keep their gesture; vertical scrolling (incl. Reels)
  // is never hijacked — only a clear horizontal swipe navigates.
  useEffect(() => {
    try {
      const dir = window.sessionStorage.getItem("dixlen:swipe-dir");
      if (dir === "next" || dir === "prev") {
        setSlideDir(dir);
        window.sessionStorage.removeItem("dixlen:swipe-dir");
      } else setSlideDir(null);
    } catch { setSlideDir(null); }
  }, [pathname]);

  useEffect(() => {
    if (!user || window.innerWidth >= 1024) return;
    // Profile must use the real static route (/u/?username=), like the
    // bottom nav: /@username is not an exported route, so pushing it
    // fell into the 404 page, full-reloaded the app (the 1-2s
    // loading Martin saw swiping in from Search) and left the router
    // desynced from the address bar, which then swallowed bottom-nav
    // profile taps. The address bar still shows /@username via the
    // canonical rewrite on the profile page itself.
    const pages = ["/", "/reels", "/messages", "/search", profileHref(user.username)];
    const current = pathname === "/" || pathname === "/feed" ? 0
      : pathname === "/reels" ? 1
      : pathname === "/messages" ? 2
      : pathname === "/search" ? 3
      : pathname === "/profile" || pathname === `/@${user.username}`.toLowerCase() || pathname === "/u" ? 4
      : -1;
    if (current < 0) return;
    let startX = 0, startY = 0, startT = 0, blocked = false;
    const onStart = (e: TouchEvent) => {
      const t = e.touches[0];
      startX = t.clientX; startY = t.clientY; startT = Date.now();
      blocked = false;
      let el = e.target as HTMLElement | null;
      while (el && el !== document.body) {
        if (el.matches(immersive ? "input,textarea,select,[contenteditable],[data-no-swipe]" : "input,textarea,select,[contenteditable],video,[data-no-swipe]")) { blocked = true; break; }
        const style = window.getComputedStyle(el);
        if ((style.overflowX === "auto" || style.overflowX === "scroll") && el.scrollWidth > el.clientWidth + 4) { blocked = true; break; }
        el = el.parentElement;
      }
      // Edge swipes belong to the browser/OS back gesture.
      if (startX < 24 || startX > window.innerWidth - 24) blocked = true;
    };
    const onEnd = (e: TouchEvent) => {
      if (blocked) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - startX, dy = t.clientY - startY;
      if (Date.now() - startT > 600 || Math.abs(dx) < 72 || Math.abs(dx) < Math.abs(dy) * 1.8) return;
      const next = dx < 0 ? current + 1 : current - 1;
      if (next < 0 || next >= pages.length) return;
      try { window.sessionStorage.setItem("dixlen:swipe-dir", dx < 0 ? "next" : "prev"); } catch {}
      router.push(pages[next]);
    };
    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchend", onEnd, { passive: true });
    return () => {
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchend", onEnd);
    };
  }, [pathname, router, user]);

  // Random-logout guard: a user who WAS signed in this session (or
  // whose real token is still stored) must not be bounced to
  // /login the instant `user` flickers null during an auth
  // restore/refresh hiccup. Give auth a short grace window to
  // restore the user; only a still-signed-out state after it (or a
  // true guest with no token, who redirects immediately) goes to
  // /login. Explicit sign-out navigates to /login itself, so it
  // is never delayed by this.
  const hadUserRef = useRef(false);
  useEffect(() => {
    if (user) {
      hadUserRef.current = true;
      // A restored session ends any redirect-loop accounting.
      try {
        window.sessionStorage.removeItem("dixlen:login-redirects");
      } catch {
        /* storage unavailable */
      }
    }
  }, [user]);
  useEffect(() => {
    if (isPublic || isGuestProfile || loading || user) return;
    const toLogin = () => {
      // Loop breaker: if /login keeps sending us back here while
      // auth still resolves signed-out (stale cookie vs dead local
      // session), stop bouncing and offer recovery instead of an
      // infinite / <-> /login loop.
      try {
        const raw = window.sessionStorage.getItem("dixlen:login-redirects");
        const prev = raw
          ? (JSON.parse(raw) as { count?: number; at?: number })
          : null;
        const recent = prev && Date.now() - (prev.at ?? 0) < 15_000;
        const count = recent ? (prev.count ?? 0) + 1 : 1;
        if (count > 2) {
          setLoopBroken(true);
          return;
        }
        window.sessionStorage.setItem(
          "dixlen:login-redirects",
          JSON.stringify({ count, at: Date.now() }),
        );
      } catch {
        /* storage unavailable: redirect as before */
      }
      // Preserve path AND query (e.g. /search?saved=1, /reels?id=…):
      // dropping the query landed people on the wrong view after
      // login. loginHref reads window.location at redirect time so
      // no useSearchParams/Suspense boundary is needed in the shell.
      router.replace(loginHref());
    };
    let hasToken = false;
    try {
      hasToken = getRealToken() !== null;
    } catch {
      hasToken = false;
    }
    if (!hadUserRef.current && !hasToken) {
      toLogin();
      return;
    }
    const timer = window.setTimeout(toLogin, 3000);
    return () => window.clearTimeout(timer);
  }, [isPublic, isGuestProfile, loading, user, pathname, router]);

  if (isPublic) {
    return (
      <div className="min-h-full">
        <BootSplash ready={!loading} />
        <div key={pathname} className="dx-page-in">
          {children}
        </div>
      </div>
    );
  }

  // Guest on a public profile: bare page with a minimal header, no
  // app chrome (TopBar/SideRail assume a signed-in user). While
  // auth is still resolving, fall through to the loading state so
  // a signed-in user never flashes the guest header.
  if (isGuestProfile && !loading && !user) {
    return (
      <div className="min-h-full">
        <BootSplash ready={!loading} />
        <header className="dx-glass sticky top-0 z-50 border-b border-vk-divider dark:border-vk-dark-border">
          <div className="mx-auto flex min-h-14 w-full max-w-2xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link
            href="/login"
            className="flex min-h-11 items-center gap-2 text-lg font-bold tracking-tight text-vk-text hover:underline dark:text-vk-dark-text"
          >
            <DixlenLogo className="h-8 w-8" />
            <span className="dx-wordmark">Dixlen</span>
          </Link>
          <span className="flex items-center gap-1 text-sm font-semibold">
            <Link
              href="/login"
              className="dx-press flex min-h-11 items-center rounded-full px-3 text-vk-violet-ink hover:bg-vk-violet-soft dark:text-vk-violet-light dark:hover:bg-vk-violet/15"
            >
              Log in
            </Link>
            <Link
              href="/register"
              className="dx-btn dx-btn-primary min-h-11 px-4"
            >
              Create account
            </Link>
          </span>
          </div>
        </header>
        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-2xl px-4 pb-12 pt-2 outline-none sm:px-6"
        >
          <div key={pathname} className="dx-page-in">{children}</div>
        </main>
      </div>
    );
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
  if (loopBroken && !loading && !user) {
    return (
      <div id="main-content" tabIndex={-1} className="flex min-h-screen flex-col items-center justify-center px-4 text-center outline-none">
        <div className="dx-card dx-page-in flex w-full max-w-md flex-col items-center gap-4 p-8 shadow-vk-over dark:shadow-vk-over-dark">
        <DixlenLogo className="dx-splash-mark h-20 w-20" />
        <h1 className="text-xl font-bold text-vk-text dark:text-vk-dark-text">
          Your session could not be restored
        </h1>
        <p className="max-w-sm text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
          Dixlen kept bouncing between sign-in and the app, so it
          stopped. Reload to try again, or sign out on this device
          and sign back in.
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <button
            type="button"
            className="dx-btn dx-btn-primary min-h-11 px-5"
            onClick={() => {
              try {
                window.sessionStorage.removeItem("dixlen:login-redirects");
              } catch {
                /* ignore */
              }
              window.location.reload();
            }}
          >
            Reload
          </button>
          <button
            type="button"
            className="dx-btn dx-btn-secondary min-h-11 px-5"
            onClick={() => {
              try {
                window.sessionStorage.removeItem("dixlen:login-redirects");
              } catch {
                /* ignore */
              }
              const href = loginHref();
              logout();
              router.replace(href);
            }}
          >
            Sign out and sign in again
          </button>
        </div>
        </div>
      </div>
    );
  }

  if (loading || !user) {
    return (
      <div id="main-content" tabIndex={-1} className="flex min-h-screen flex-col items-center justify-center gap-4 bg-vk-bg px-4 outline-none dark:bg-vk-dark-bg">
        <BootSplash ready={!loading} />
        <DixlenLogo className="dx-splash-mark h-24 w-24" />
        <span className="dx-wordmark text-[28px] font-extrabold">
          Dixlen
        </span>
        <span aria-hidden="true" className="dx-loading-track">
          <span className="dx-loading-fill block" />
        </span>
        <p className="text-sm font-medium text-vk-text-alt dark:text-vk-dark-muted">
          Loading your community…
        </p>
      </div>
    );
  }

  if (bare) {
    // Signed-in onboarding: no chrome, but the login gate above has
    // already run, so guests never see it.
    return (
      <div className="min-h-full">
        <BootSplash ready={!loading} />
        <div key={pathname} className="dx-page-in">
          {children}
        </div>
      </div>
    );
  }

  if (immersive) {
    return (
      <div className="min-h-full bg-white dark:bg-black">
        <BootSplash ready={!loading} />
        <div className="dx-chrome">
          <SideRail />
        </div>
        <main id="main-content" tabIndex={-1} className="outline-none lg:pl-20 xl:pl-60">
          <div key={pathname} className={slideDir ? `dx-slide-${slideDir}` : "dx-fade-in"}>{children}</div>
        </main>
      </div>
    );
  }

  // Threads own their chat header; the global bars stay out of the
  // way on mobile so there is never a double header.
  const isThread =
    pathname === "/messages/thread" ||
    (pathname.startsWith("/messages/") && pathname !== "/messages");
  // Search has no mobile header (its pill row is the header), so no
  // top offset for one below lg; desktop TopBar offset stays.
  const noMobileHeader = isThread || pathname === "/search";

  return (
    <div className="min-h-full">
      <BootSplash ready={!loading} />
      {/* dx-chrome: globals.css gives the fixed bars inside (top bar,
          mobile header, bottom nav) their glass blur + violet pill
          without those components needing to know. Plain wrapper:
          no transform/filter, so fixed positioning is untouched. */}
      <div className="dx-chrome">
        <TopBar />
        <MobileHeader />
      {/* Bottom nav on every surface EXCEPT inside a conversation
          thread (Telegram/IG): the thread is full-height and its
          composer owns the bottom edge. SideRail hides itself there. */}
        <SideRail />
      </div>
      <main
        id="main-content"
        tabIndex={-1}
        className={`w-full min-w-0 max-w-full outline-none lg:pl-20 lg:pt-14 xl:pl-60 ${
          noMobileHeader ? "pt-0" : "pt-[calc(3.5rem+env(safe-area-inset-top))]"
        }`}
      >
        <div
          className={`mx-auto w-full min-w-0 max-w-[1120px] overflow-x-clip px-4 pt-4 sm:px-6 lg:pb-12 lg:pt-6 2xl:max-w-[1280px] ${
            isThread
              ? "pb-0"
              : "pb-[calc(4.5rem+env(safe-area-inset-bottom))]"
          }`}
        >
          {/* Not inside a chat thread: it is full-height and its
              composer owns the bottom edge. */}
          {!isThread && <GuestBanner className="mb-4" />}
          <div key={pathname} className={`${slideDir ? `dx-slide-${slideDir}` : "dx-page-in"} min-w-0 max-w-full`}>
            {children}
          </div>
        </div>
      </main>
    </div>
  );
}
