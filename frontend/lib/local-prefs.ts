"use client";

// Device-local preferences that have no server endpoint yet:
// read receipts, presence visibility, video autoplay, sensitive
// media blur and muted keywords. Stored in localStorage under one
// key, shared across tabs/surfaces through a custom event, and
// labelled in the UI as device-local wherever they are set. The
// settings panel also tries PATCH /me/privacy-prefs defensively
// (see lib/settings-api.ts) so a backend that grows the endpoint
// starts receiving them without another frontend change; a 404
// there changes nothing and the local value stays the truth here.

import { useSyncExternalStore } from "react";

export interface LocalPrefs {
  /** Send read receipts (mark-read) from this device. */
  readReceipts: boolean;
  /** "nobody" hides online/last-seen from you on this device and
   *  asks the server (defensively) to hide yours. */
  presence: "everyone" | "nobody";
  /** Autoplay muted videos in feed/reels/stories. */
  autoplayVideos: boolean;
  /** "blur" blurs post media until tapped (no server flag exists
   *  for sensitive posts yet, so this blurs all post media). */
  sensitiveMedia: "show" | "blur";
  /** Words/phrases hidden from the feed on this device. */
  mutedKeywords: string[];
}

export const DEFAULT_LOCAL_PREFS: LocalPrefs = {
  readReceipts: true,
  presence: "everyone",
  autoplayVideos: true,
  sensitiveMedia: "show",
  mutedKeywords: [],
};

const KEY = "dixlen-local-prefs-v1";
const EVENT = "dixlen:local-prefs";

let cache: LocalPrefs | null = null;

function normalize(raw: unknown): LocalPrefs {
  const obj = (raw ?? {}) as Partial<LocalPrefs>;
  return {
    readReceipts: obj.readReceipts !== false,
    presence: obj.presence === "nobody" ? "nobody" : "everyone",
    autoplayVideos: obj.autoplayVideos !== false,
    sensitiveMedia: obj.sensitiveMedia === "blur" ? "blur" : "show",
    mutedKeywords: Array.isArray(obj.mutedKeywords)
      ? obj.mutedKeywords
          .filter((k): k is string => typeof k === "string")
          .map((k) => k.trim())
          .filter(Boolean)
          .slice(0, 100)
      : [],
  };
}

export function getLocalPrefs(): LocalPrefs {
  if (cache) return cache;
  try {
    const raw = window.localStorage.getItem(KEY);
    cache = normalize(raw ? JSON.parse(raw) : null);
  } catch {
    cache = { ...DEFAULT_LOCAL_PREFS };
  }
  return cache;
}

export function setLocalPrefs(patch: Partial<LocalPrefs>): LocalPrefs {
  const next = normalize({ ...getLocalPrefs(), ...patch });
  cache = next;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* in-memory only this session */
  }
  try {
    window.dispatchEvent(new CustomEvent(EVENT, { detail: next }));
  } catch {
    /* non-browser */
  }
  return next;
}

function subscribe(onChange: () => void): () => void {
  const onEvent = () => onChange();
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      cache = null;
      onChange();
    }
  };
  window.addEventListener(EVENT, onEvent);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, onEvent);
    window.removeEventListener("storage", onStorage);
  };
}

/** Live local prefs; server snapshot is the defaults (no hydration flip). */
export function useLocalPrefs(): LocalPrefs {
  return useSyncExternalStore(
    subscribe,
    getLocalPrefs,
    () => DEFAULT_LOCAL_PREFS,
  );
}

/** First muted keyword found in `text`, or null. Case-insensitive,
 *  substring match so phrases and hashtags work as typed. */
export function mutedKeywordHit(
  text: string | null | undefined,
  keywords: string[],
): string | null {
  if (!text || keywords.length === 0) return null;
  const haystack = text.toLowerCase();
  for (const keyword of keywords) {
    const needle = keyword.trim().toLowerCase();
    if (needle && haystack.includes(needle)) return keyword;
  }
  return null;
}
