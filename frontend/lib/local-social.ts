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
  cache.collections =
    parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed
      : {};
  return cache.collections;
}

function saveCollections(next: Record<string, LocalCollection[]>) {
  cache.collections = next;
  writeJson(COLLECTIONS_KEY, next);
  emit();
}

export function collectionsFor(username: string): LocalCollection[] {
  return loadCollections()[username] ?? [];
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
  const all = loadCollections();
  saveCollections({
    ...all,
    [username]: [...(all[username] ?? []), collection],
  });
  return collection;
}

export function savePostToCollection(
  username: string,
  postId: string,
  collectionId: string,
) {
  const all = loadCollections();
  saveCollections({
    ...all,
    [username]: (all[username] ?? []).map((c) =>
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
  const all = loadCollections();
  saveCollections({
    ...all,
    [username]: (all[username] ?? []).map((c) =>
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
