"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { DEMO_USERS } from "../../../lib/demo-data";
import { botForUsername } from "../../../lib/bots";
import {
  getProfileBundle,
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
// fallback). Demo personas — Marina included — have no profile at
// all: tapping one lands on the labelled demo notice below, never
// a second demo profile.
export default function ProfileClient({ username }: { username: string }) {
  const clean = username.trim().toLowerCase().replace(/^@/, "");
  const [bundle, setBundle] = useState<ProfileBundle | null>(null);
  const [state, setState] = useState<"loading" | "real" | "demo" | "error">(
    "loading",
  );
  const [errorText, setErrorText] = useState("");
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState("loading");
    getProfileBundle(clean)
      .then((fresh) => {
        if (cancelled) return;
        setBundle(fresh);
        setState("real");
      })
      .catch((err) => {
        if (cancelled) return;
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
          });
          setState("real");
          return;
        }
        const isDemoPersona = DEMO_USERS.some((u) => u.username === clean);
        if (isDemoPersona || (err instanceof RealApiError && err.status === 404)) {
          setState("demo");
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
        <div className="dx-card animate-pulse overflow-hidden">
          <div className="h-28 bg-vk-highlight sm:h-40 dark:bg-vk-dark-alt" />
          <div className="space-y-2 px-4 py-5 sm:px-6">
            <div className="h-5 w-40 rounded bg-vk-highlight dark:bg-vk-dark-alt" />
            <div className="h-4 w-56 rounded bg-vk-highlight dark:bg-vk-dark-alt" />
          </div>
        </div>
      </div>
    );
  }
  if (state === "real" && bundle) return <RealProfileView bundle={bundle} />;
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
  // Demo persona or unknown name: no demo profile exists anymore.
  return (
    <div className="dx-card mx-auto max-w-2xl px-4 py-16 text-center">
      <span className="inline-block rounded-md bg-vk-highlight px-2 py-0.5 text-[11px] font-semibold text-vk-text-alt dark:bg-vk-dark-alt dark:text-vk-dark-muted">
        Demo
      </span>
      <h1 className="mt-4 text-2xl font-semibold text-vk-text dark:text-vk-dark-text">
        @{clean} is sample content
      </h1>
      <p className="mx-auto mt-2 max-w-md font-medium text-vk-text-alt dark:text-vk-dark-muted">
        This is a demo creator from Dixlen&apos;s sample content, not a
        real account, so there is no profile here. Real profiles live
        at /@username.
      </p>
      <div className="mt-6 flex justify-center gap-3">
        <Link href="/search" className="dx-btn dx-btn-primary min-h-11 px-5">
          Explore
        </Link>
        <Link href="/feed" className="dx-btn min-h-11 px-5">
          Back to feed
        </Link>
      </div>
    </div>
  );
}

