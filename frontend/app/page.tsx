import { redirect } from "next/navigation";
import { FeedClient } from "../components/FeedClient";
import type { FeedResponse } from "../lib/api";
import { IS_DEMO } from "../lib/demo";
import { demoFeedFirstPage } from "../lib/demo-data";
import { validSessionToken } from "../lib/server-auth";

// The feed is signed-in only (Martin, 2026-12-01): guests are redirected
// to /login before any post is rendered — the server gate means a guest
// never receives feed HTML, so there is no flash of the feed before the
// client guard runs. Fully dynamic (no prerendered shell): the redirect
// is a plain 307, not a streamed RSC redirect.
export const instant = false;

// The Rust API lives at the same address the /api rewrite in
// next.config.ts proxies to. The server fetches it directly so the first
// page of posts is rendered into the initial HTML — no client fetch, no
// "Loading the feed…" on slow connections. Per-user reaction states are
// merged in on the client after hydration (see FeedClient).
const API_BASE = process.env.DIXLEN_API_URL ?? "http://127.0.0.1:3001";

async function fetchInitialFeed(): Promise<FeedResponse> {
  const res = await fetch(`${API_BASE}/feed?limit=20`, {
    // Fresh posts on every request — never serve a stale feed.
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`Feed request failed (${res.status})`);
  return (await res.json()) as FeedResponse;
}

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  // DEMO MODE: no gate, no API, no searchParams (a dynamic API the
  // static export cannot use). The mock first page is rendered straight
  // into the HTML, exactly like the server fetch below does live.
  if (IS_DEMO) {
    const feed = demoFeedFirstPage();
    return (
      <FeedClient
        initialPosts={feed.posts}
        initialCursor={
          feed.next_before && feed.next_before_id
            ? { before: feed.next_before, before_id: feed.next_before_id }
            : null
        }
        initialError=""
        q=""
      />
    );
  }

  // Guests never get past this line: no token (or a stale one) means
  // /login, with no posts rendered.
  const token = await validSessionToken();
  if (!token) redirect("/login");

  // Read the search query on the server (instead of useSearchParams in the
  // client) so nothing in the feed tree suspends during SSR: the posts
  // render straight into the visible HTML with no Suspense fallback in
  // the way — they show even before JS hydration.
  const { q: qParam } = await searchParams;
  const q = (Array.isArray(qParam) ? qParam[0] : qParam ?? "").trim();

  let initialPosts: FeedResponse["posts"] = [];
  let initialCursor: { before: string; before_id: string } | null = null;
  let initialError = "";
  try {
    const feed = await fetchInitialFeed();
    initialPosts = feed.posts;
    if (feed.next_before && feed.next_before_id) {
      initialCursor = {
        before: feed.next_before,
        before_id: feed.next_before_id,
      };
    }
  } catch {
    // The client retries on mount; the error is shown in the meantime.
    initialError = "Could not load the feed.";
  }

  return (
    <FeedClient
      initialPosts={initialPosts}
      initialCursor={initialCursor}
      initialError={initialError}
      q={q}
    />
  );
}
