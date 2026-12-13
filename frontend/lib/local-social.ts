"use client";

// Device-local social state with no backend endpoint yet: Favorites
// (people whose posts boost in Home / fill the Favorites tab) and
// Saved-post collections. Both start EMPTY for every real account —
// no sample people, no pre-saved posts — and persist in
// localStorage so a reload keeps what the user actually chose.

import { useSyncExternalStore } from "react";

const FAVORITES_KEY = "dixlen_favorites_v1";
const COLLECTIONS_KEY = "dixlen_collections_v1";

export const FAVORITES_MAX = 50;

type Listener = () => void;
const listeners = new Set<Listener>();

function emit() {
  listeners.forEach((l) => l());
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === FAVORITES_KEY || e.key === COLLECTIONS_KEY) {
      cache.favorites = null;
      cache.collections = null;
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

const cache: {
  favorites: string[] | null;
  collections: Record<string, LocalCollection[]> | null;
} = { favorites: null, collections: null };

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable; state still applies for this session */
  }
}

// --- Favorites -------------------------------------------------------

function loadFavorites(): string[] {
  if (cache.favorites) return cache.favorites;
  const parsed =
    typeof window === "undefined"
      ? []
      : readJson<unknown>(FAVORITES_KEY, []);
  cache.favorites = Array.isArray(parsed)
    ? parsed.filter((x): x is string => typeof x === "string")
    : [];
  return cache.favorites;
}

const EMPTY: string[] = [];

export function useFavorites(): string[] {
  return useSyncExternalStore(subscribe, loadFavorites, () => EMPTY);
}

export function isFavoriteAuthor(username: string): boolean {
  return loadFavorites().includes(username);
}

/** Toggle a favorite. Returns false when the cap blocks an add. */
export function toggleFavoriteAuthor(username: string): boolean {
  const list = loadFavorites();
  if (list.includes(username)) {
    cache.favorites = list.filter((u) => u !== username);
  } else {
    if (list.length >= FAVORITES_MAX) return false;
    cache.favorites = [...list, username];
  }
  writeJson(FAVORITES_KEY, cache.favorites);
  emit();
  return true;
}

/** Drop the device-local list (after it migrated to the account). */
export function clearLocalFavorites() {
  cache.favorites = [];
  writeJson(FAVORITES_KEY, cache.favorites);
  emit();
}

// --- Saved collections ----------------------------------------------

export interface LocalCollection {
  id: string;
  name: string;
  postIds: string[];
}

function loadCollections(): Record<string, LocalCollection[]> {
  if (cache.collections) return cache.collections;
  const parsed =
    typeof window === "undefined"
      ? {}
      : readJson<Record<string, LocalCollection[]>>(COLLECTIONS_KEY, {});
  const raw =
    parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed
      : {};
  // Username keys are case-insensitive everywhere else in the app;
  // merge any case variants saved by older builds so the bookmark
  // in the feed and the Saved page always read the same store.
  const merged: Record<string, LocalCollection[]> = {};
  for (const [name, list] of Object.entries(raw)) {
    if (!Array.isArray(list)) continue;
    const key = name.toLowerCase();
    const existing = merged[key] ?? [];
    for (const collection of list) {
      if (!collection || typeof collection.id !== "string") continue;
      const postIds = Array.isArray(collection.postIds)
        ? collection.postIds.filter((id) => typeof id === "string")
        : [];
      const twin = existing.find((c) => c.id === collection.id);
      if (twin) {
        twin.postIds = [...new Set([...twin.postIds, ...postIds])];
      } else {
        existing.push({
          id: collection.id,
          name:
            typeof collection.name === "string" && collection.name
              ? collection.name
              : "Saved posts",
          postIds: [...new Set(postIds)],
        });
      }
    }
    merged[key] = existing;
  }
  cache.collections = merged;
  return cache.collections;
}

function saveCollections(next: Record<string, LocalCollection[]>) {
  cache.collections = next;
  writeJson(COLLECTIONS_KEY, next);
  emit();
}

export function collectionsFor(username: string): LocalCollection[] {
  return loadCollections()[username.toLowerCase()] ?? [];
}

export function createCollection(
  username: string,
  name: string,
): LocalCollection {
  const collection: LocalCollection = {
    id: `col-${Date.now()}`,
    name: name.trim() || "Saved posts",
    postIds: [],
  };
  const key = username.toLowerCase();
  const all = loadCollections();
  saveCollections({
    ...all,
    [key]: [...(all[key] ?? []), collection],
  });
  return collection;
}

export function savePostToCollection(
  username: string,
  postId: string,
  collectionId: string,
) {
  const key = username.toLowerCase();
  const all = loadCollections();
  saveCollections({
    ...all,
    [key]: (all[key] ?? []).map((c) =>
      c.id === collectionId && !c.postIds.includes(postId)
        ? { ...c, postIds: [...c.postIds, postId] }
        : c,
    ),
  });
}

export function removePostFromCollection(
  username: string,
  postId: string,
  collectionId: string,
) {
  const key = username.toLowerCase();
  const all = loadCollections();
  saveCollections({
    ...all,
    [key]: (all[key] ?? []).map((c) =>
      c.id === collectionId
        ? { ...c, postIds: c.postIds.filter((id) => id !== postId) }
        : c,
    ),
  });
}

export function collectionsContaining(
  username: string,
  postId: string,
): string[] {
  return collectionsFor(username)
    .filter((c) => c.postIds.includes(postId))
    .map((c) => c.id);
}

export function isPostSaved(username: string, postId: string): boolean {
  return collectionsContaining(username, postId).length > 0;
}

const EMPTY_COLLECTIONS: LocalCollection[] = [];

/** Reactive collections for one user: every bookmark surface
 *  (feed card, reels rail, Saved page) subscribes to the same
 *  store, so a save anywhere fills/unfills everywhere at once. */
export function useCollections(
  username: string | null | undefined,
): LocalCollection[] {
  return useSyncExternalStore(
    subscribe,
    () =>
      username
        ? (loadCollections()[username.toLowerCase()] ?? EMPTY_COLLECTIONS)
        : EMPTY_COLLECTIONS,
    () => EMPTY_COLLECTIONS,
  );
}

/** Every saved post id for a user, newest collection last. */
export function savedPostIds(username: string): string[] {
  const ids: string[] = [];
  for (const collection of collectionsFor(username)) {
    for (const id of collection.postIds) {
      if (!ids.includes(id)) ids.push(id);
    }
  }
  return ids;
}

/**
 * One-tap save/unsave shared by feed, reels and Saved: saves into
 * the first collection (creating "Saved posts"), unsaves from
 * everywhere. Returns the new saved state.
 */
export function toggleSavedPost(username: string, postId: string): boolean {
  if (isPostSaved(username, postId)) {
    for (const id of collectionsContaining(username, postId)) {
      removePostFromCollection(username, postId, id);
    }
    return false;
  }
  const target =
    collectionsFor(username)[0] ?? createCollection(username, "Saved posts");
  savePostToCollection(username, postId, target.id);
  return true;
}

/** Reactive saved state for exactly one post id (never leaks to
 *  neighbouring cards: the snapshot is a boolean for this id only). */
export function useIsPostSaved(
  username: string | null | undefined,
  postId: string,
): boolean {
  return useSyncExternalStore(
    subscribe,
    () => (username ? isPostSaved(username, postId) : false),
    () => false,
  );
}

/** A deleted post leaves every saved collection (no ghost tiles). */
export function purgeSavedPost(postId: string): void {
  const all = loadCollections();
  let changed = false;
  const next: Record<string, LocalCollection[]> = {};
  for (const [user, list] of Object.entries(all)) {
    next[user] = list.map((c) => {
      if (!c.postIds.includes(postId)) return c;
      changed = true;
      return { ...c, postIds: c.postIds.filter((id) => id !== postId) };
    });
  }
  if (changed) saveCollections(next);
}
