"use client";

// Profile identity data for the rebuild (research §3): pinned posts,
// Highlights (saved Stories as chapters), Boards/Collections (Pinterest-
// style named, shareable collections) and the Close Friends list.
// Session-only stores, keyed by username where the data belongs to a
// profile; the real API has no endpoints for any of this yet, so a
// reload resets them. Base data comes from lib/demo-data.ts — this file
// never edits it.

import {
  DEMO_GROUP_MEMBERS,
  DEMO_GROUPS,
  DEMO_POSTS,
  DEMO_STORIES,
  type DemoStory,
} from "./demo-data";
import { createStore, getUserStories, useStoreValue, type Store } from "./demo-feed";
import type { GroupView, PostView } from "./api";

// ---------------------------------------------------------------------
// Pinned posts — up to 3 per profile. Marina starts with 2 pinned:
// her cosplay post and her forum reply on fabric for armor builds.
// ---------------------------------------------------------------------

const pinnedStore: Store<Record<string, string[]>> = createStore<
  Record<string, string[]>
>({ marina: ["p5", "p11"] });

export const PINS_MAX = 3;

export function usePinned(username: string): string[] {
  const all = useStoreValue(pinnedStore);
  return all[username] ?? [];
}

export function pinnedIds(username: string): string[] {
  return pinnedStore.get()[username] ?? [];
}

export function isPinned(username: string, postId: string): boolean {
  return pinnedIds(username).includes(postId);
}

/** Toggle a pin. Returns false when pinning would exceed 3. */
export function togglePin(username: string, postId: string): boolean {
  const all = pinnedStore.get();
  const list = all[username] ?? [];
  if (list.includes(postId)) {
    pinnedStore.set({
      ...all,
      [username]: list.filter((id) => id !== postId),
    });
    return true;
  }
  if (list.length >= PINS_MAX) return false;
  pinnedStore.set({ ...all, [username]: [...list, postId] });
  return true;
}

/** Pinned posts first (in pin order), then the rest, newest first. */
export function pinnedFirst(username: string, posts: PostView[]): PostView[] {
  const pins = pinnedIds(username);
  const byId = new Map(posts.map((p) => [p.id, p]));
  const pinned = pins
    .map((id) => byId.get(id))
    .filter((p): p is PostView => !!p);
  const rest = posts
    .filter((p) => !pins.includes(p.id))
    .sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
  return [...pinned, ...rest];
}

// ---------------------------------------------------------------------
// Highlights — saved Stories as chapters, shown as circles above the
// profile grid. Marina starts with one ("Cosplay", her community photo
// story); anyone with a story gets a "Stories" chapter; the owner can
// add more from their own stories (including ones made this session in
// the Composer).
// ---------------------------------------------------------------------

export interface Highlight {
  id: string;
  title: string;
  stories: DemoStory[];
}

const highlightsStore: Store<Record<string, Highlight[]>> = createStore<
  Record<string, Highlight[]>
>({
  marina: [{ id: "hl-cosplay", title: "Cosplay", stories: [DEMO_STORIES[0]] }],
});

export function useHighlights(username: string): Highlight[] {
  const all = useStoreValue(highlightsStore);
  return highlightsFor(username, all);
}

export function highlightsFor(
  username: string,
  all: Record<string, Highlight[]> = highlightsStore.get(),
): Highlight[] {
  const mine = all[username];
  if (mine) return mine;
  const own = DEMO_STORIES.filter((s) => s.username === username);
  return own.length > 0
    ? [{ id: `hl-${username}-stories`, title: "Stories", stories: own }]
    : [];
}

export function myStoriesFor(username: string): DemoStory[] {
  const base = DEMO_STORIES.filter((s) => s.username === username);
  const mine = getUserStories()
    .filter((s) => s.username === username)
    .map((s) => ({
      id: s.id,
      username: s.username,
      image: s.image,
      created_at: s.created_at,
    }));
  return [...mine, ...base];
}

export function createHighlight(
  username: string,
  title: string,
  storyIds: string[],
): Highlight | null {
  const stories = myStoriesFor(username).filter((s) =>
    storyIds.includes(s.id),
  );
  if (stories.length === 0) return null;
  const highlight: Highlight = {
    id: `hl-${Date.now()}`,
    title: title.trim() || "Highlights",
    stories,
  };
  highlightsStore.update((all) => ({
    ...all,
    [username]: [...(all[username] ?? highlightsFor(username, all)), highlight],
  }));
  return highlight;
}

export function deleteHighlight(username: string, id: string): void {
  highlightsStore.update((all) => ({
    ...all,
    [username]: (all[username] ?? []).filter((h) => h.id !== id),
  }));
}

// ---------------------------------------------------------------------
// Collections — Pinterest-style boards: named, shareable collections of
// saved posts. The Saved tab shows them; the ⋯ menu on any PostCard
// saves into them. Only the owner sees their own collections (Saved is
// private); other profiles get none.
// ---------------------------------------------------------------------

export interface DemoCollection {
  id: string;
  name: string;
  postIds: string[];
  /** Shared collections are visible to anyone with the link; private
      ones are only visible to the owner. */
  shared: boolean;
}

const collectionsStore: Store<Record<string, DemoCollection[]>> = createStore<
  Record<string, DemoCollection[]>
>({
  marina: [
    { id: "col-cosplay", name: "Cosplay inspo", postIds: ["p5", "p19"], shared: true },
    { id: "col-retro", name: "Retro finds", postIds: ["p10", "p2"], shared: true },
    { id: "col-saved", name: "Saved", postIds: ["p1"], shared: false },
  ],
});

export function useCollections(username: string): DemoCollection[] {
  const all = useStoreValue(collectionsStore);
  return all[username] ?? [];
}

export function collectionsFor(username: string): DemoCollection[] {
  return collectionsStore.get()[username] ?? [];
}

export function createCollection(username: string, name: string): DemoCollection {
  const collection: DemoCollection = {
    id: `col-${Date.now()}`,
    name: name.trim() || "Untitled collection",
    postIds: [],
    shared: false,
  };
  collectionsStore.update((all) => ({
    ...all,
    [username]: [...(all[username] ?? []), collection],
  }));
  return collection;
}

export function savePostToCollection(
  username: string,
  postId: string,
  collectionId: string,
): void {
  collectionsStore.update((all) => ({
    ...all,
    [username]: (all[username] ?? []).map((c) =>
      c.id === collectionId && !c.postIds.includes(postId)
        ? { ...c, postIds: [...c.postIds, postId] }
        : c,
    ),
  }));
}

export function removePostFromCollection(
  username: string,
  postId: string,
  collectionId: string,
): void {
  collectionsStore.update((all) => ({
    ...all,
    [username]: (all[username] ?? []).map((c) =>
      c.id === collectionId
        ? { ...c, postIds: c.postIds.filter((id) => id !== postId) }
        : c,
    ),
  }));
}

export function movePostBetweenCollections(
  username: string,
  postId: string,
  fromId: string,
  toId: string,
): void {
  if (fromId === toId) return;
  removePostFromCollection(username, postId, fromId);
  savePostToCollection(username, postId, toId);
}

export function toggleCollectionShared(username: string, id: string): void {
  collectionsStore.update((all) => ({
    ...all,
    [username]: (all[username] ?? []).map((c) =>
      c.id === id ? { ...c, shared: !c.shared } : c,
    ),
  }));
}

export function deleteCollection(username: string, id: string): void {
  collectionsStore.update((all) => ({
    ...all,
    [username]: (all[username] ?? []).filter((c) => c.id !== id),
  }));
}

export function isPostSaved(username: string, postId: string): boolean {
  return collectionsFor(username).some((c) => c.postIds.includes(postId));
}

export function collectionsContaining(
  username: string,
  postId: string,
): string[] {
  return collectionsFor(username)
    .filter((c) => c.postIds.includes(postId))
    .map((c) => c.id);
}

/** The posts a profile has saved anywhere, newest-saved last. */
export function savedPostIds(username: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const c of collectionsFor(username)) {
    for (const id of c.postIds) {
      if (!seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------
// Close Friends — the audience list for Stories and posts shared with
// Close Friends. Only the owner ever sees it.
// ---------------------------------------------------------------------

const closeFriendsStore = createStore<string[]>(["sarah", "neko"]);

export function useCloseFriends(): string[] {
  return useStoreValue(closeFriendsStore);
}

export function isCloseFriend(username: string): boolean {
  return closeFriendsStore.get().includes(username);
}

export function toggleCloseFriend(username: string): void {
  closeFriendsStore.update((prev) =>
    prev.includes(username)
      ? prev.filter((u) => u !== username)
      : [...prev, username],
  );
}

// ---------------------------------------------------------------------
// Groups a profile belongs to (demo graph). Groups live inside chat —
// each row links to /groups/{slug}.
// ---------------------------------------------------------------------

export function groupsForUser(username: string): GroupView[] {
  return DEMO_GROUPS.filter((g) =>
    (DEMO_GROUP_MEMBERS[g.slug] ?? []).some(
      (m) => m.profile.username === username,
    ),
  );
}

/** Media posts (photo/video/GIF) for the profile Media tab. */
export function mediaPostsFor(username: string): PostView[] {
  return DEMO_POSTS.filter(
    (p) =>
      p.author.username === username && Boolean(p.image_url || p.media),
  ).sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
}
