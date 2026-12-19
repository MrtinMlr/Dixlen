"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { botForUsername } from "../../../lib/bots";
import {
  getCachedProfileBundle,
  getProfileBundle,
  getStoredRealProfile,
  type ProfileBundle,
} from "../../../lib/posts-api";
import { RealApiError } from "../../../lib/real-api";
import RealProfileView from "./RealProfileView";

// Exactly four tabs (Martin, 2026-12-12): Posts, Reels, Reposts,
// Shop. Groups/About/badges/collections/Close Friends are secondary
// and open below the tabs from the More menu, never as extra tabs.

// Profile entry (Martin, 2026-12-12): ONE profile system, the real
// one. Real users and AI bots render from GET /users/:username
// (bots keep their AI tag + description, with the local table as
// fallback). Unknown names get an honest not-found state.
export default function ProfileClient({ username }: { username: string }) {
  const clean = username.trim().toLowerCase().replace(/^@/, "");
  // Paint instantly: session cache first, else (own profile) the
  // stored account seed, so the header never waits on the bundle
  // request. Fresh data replaces the seed when it lands.
  const [bundle, setBundle] = useState<ProfileBundle | null>(() => {
    const cached = getCachedProfileBundle(clean);
    if (cached) return cached;
    const stored = getStoredRealProfile();
    if (stored && stored.username.toLowerCase() === clean) {
      return {
        user: stored,
        posts: [],
        reels: [],
        reposts: [],
        stories: [],
        highlights: [],
        note: stored.note ?? null,
      };
    }
    return null;
  });
  const [state, setState] = useState<"loading" | "real" | "missing" | "error">(
    () => (bundle ? "real" : "loading"),
  );
  const [errorText, setErrorText] = useState("");
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const cached = getCachedProfileBundle(clean);
    if (cached) {
      setBundle(cached);
      setState("real");
    }
    getProfileBundle(clean, { force: retryTick > 0 })
      .then((fresh) => {
        if (cancelled) return;
        setBundle(fresh);
        setState("real");
      })
      .catch((err) => {
        if (cancelled) return;
        if (cached || bundle) return; // keep the painted bundle/seed
        const bot = botForUsername(clean);
        if (bot) {
          setBundle({
            user: {
              id: `bot-${bot.username}`,
              username: bot.username,
              display_name: bot.name,
              bio: bot.bio,
              avatar_url: null,
              is_bot: true,
              created_at: 0,
            },
            posts: [],
            reels: [],
            reposts: [],
            stories: [],
            highlights: [],
            note: null,
          });
          setState("real");
          return;
        }
        if (err instanceof RealApiError && err.status === 404) {
          setState("missing");
          return;
        }
        setErrorText(
          err instanceof RealApiError
            ? err.message
            : "Could not load this profile. Check your connection.",
        );
        setState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [clean, retryTick]);

  if (state === "loading") {
    return (
      <div aria-label="Loading profile" aria-busy="true">
        <div className="animate-pulse">
          <div className="h-28 rounded-3xl bg-vk-highlight sm:h-36 dark:bg-vk-dark-alt" />
          <div className="-mt-10 ml-1 h-[88px] w-[88px] rounded-full bg-vk-highlight ring-4 ring-vk-bg dark:bg-vk-dark-alt dark:ring-vk-dark-bg" />
          <div className="space-y-2 px-1 pt-3">
            <div className="h-5 w-40 rounded bg-vk-highlight dark:bg-vk-dark-alt" />
            <div className="h-4 w-56 rounded bg-vk-highlight dark:bg-vk-dark-alt" />
          </div>
        </div>
      </div>
    );
  }
  if (state === "real" && bundle)
    return <RealProfileView key={bundle.user.username} bundle={bundle} />;
  if (state === "error") {
    return (
      <div className="dx-card mx-auto max-w-2xl px-4 py-16 text-center">
        <h1 className="text-2xl font-semibold text-vk-text dark:text-vk-dark-text">
          Could not load @{clean}
        </h1>
        <p className="mt-2 font-medium text-vk-text-alt dark:text-vk-dark-muted">
          {errorText}
        </p>
        <button
          type="button"
          onClick={() => setRetryTick((v) => v + 1)}
          className="dx-btn dx-btn-primary mt-6 min-h-11 px-5"
        >
          Try again
        </button>
      </div>
    );
  }
  // Unknown name: no such real account.
  return (
    <div className="dx-card mx-auto max-w-2xl px-4 py-16 text-center">
      <h1 className="text-2xl font-semibold text-vk-text dark:text-vk-dark-text">
        User not found
      </h1>
      <p className="mx-auto mt-2 max-w-md font-medium text-vk-text-alt dark:text-vk-dark-muted">
        There is no Dixlen account called @{clean}. Check the spelling,
        or explore what real people have published.
      </p>
      <div className="mt-6 flex justify-center gap-3">
        <Link href="/search" className="dx-btn dx-btn-primary min-h-11 px-5">
          Explore
        </Link>
        <Link href="/" className="dx-btn min-h-11 px-5">
          Back to feed
        </Link>
      </div>
    </div>
  );
}
