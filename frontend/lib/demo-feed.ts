"use client";

// Demo feed + identity stores for the rebuild (research §2 feed, §7
// creation). Session-only, demo-first state that the real API does not
// expose yet: Favorites (up to 50 people/groups), the Home ranking, the
// "Why am I seeing this?" reasons, user-created Stories, carousel extras
// and Live/Event drafts. Everything here reads base data from
// lib/demo-data.ts and never mutates it — the stores below are the only
// mutable state, and they live for the session (a reload resets them,
// exactly like the mock world's other local state).
//
// The real API has no endpoints for any of this yet, so in non-demo mode
// the helpers fall back to generic behaviour (no favorites, no reasons
// beyond a plain-language default) instead of inventing data.

import { useSyncExternalStore } from "react";
import {
  DEMO_FOLLOWING,
  DEMO_GROUPS,
  type DemoStory,
} from "./demo-data";
import { IS_DEMO } from "./demo";
import type { GroupView, PostView } from "./api";

// ---------------------------------------------------------------------
// Tiny module store (subscribe/get/set) for session state shared
// between components that do not share a parent (Composer → StoriesRow,
// PostCard save menu → profile Saved tab).
// ---------------------------------------------------------------------

export interface Store<T> {
  get: () => T;
  set: (next: T) => void;
  update: (fn: (prev: T) => T) => void;
  subscribe: (fn: () => void) => () => void;
}

export function createStore<T>(initial: T): Store<T> {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set: (next: T) => {
      if (next !== state) {
        state = next;
        listeners.forEach((l) => l());
      }
    },
    update: (fn: (prev: T) => T) => {
      const next = fn(state);
      if (next !== state) {
        state = next;
        listeners.forEach((l) => l());
      }
    },
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}

export function useStoreValue<T>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

// ---------------------------------------------------------------------
// Groups
// ---------------------------------------------------------------------

export function demoGroupById(id: string): GroupView | undefined {
  return DEMO_GROUPS.find((g) => g.id === id);
}

export function demoGroupSlugForPost(post: PostView): string | null {
  if (!post.group_id) return null;
  return demoGroupById(post.group_id)?.slug ?? null;
}

// ---------------------------------------------------------------------
// Favorites — Instagram's model: up to 50 people/groups. Their posts
// are boosted in Home and listed, newest first, in the Favorites feed.
// ---------------------------------------------------------------------

export const FAVORITES_MAX = 50;

const favoriteAuthorsStore = createStore<string[]>(["neko", "sarah", "dex"]);
const favoriteGroupsStore = createStore<string[]>(["g-cosplayers"]);

export function useFavorites(): { authors: string[]; groups: string[] } {
  const authors = useStoreValue(favoriteAuthorsStore);
  const groups = useStoreValue(favoriteGroupsStore);
  return { authors, groups };
}

export function favoriteCount(): number {
  return (
    favoriteAuthorsStore.get().length + favoriteGroupsStore.get().length
  );
}

export function isFavoriteAuthor(username: string): boolean {
  return favoriteAuthorsStore.get().includes(username);
}

export function isFavoriteGroup(groupId: string): boolean {
  return favoriteGroupsStore.get().includes(groupId);
}

/** Toggle a favorite. Returns false when the 50-item cap blocks an add. */
export function toggleFavoriteAuthor(username: string): boolean {
  const list = favoriteAuthorsStore.get();
  if (list.includes(username)) {
    favoriteAuthorsStore.set(list.filter((u) => u !== username));
    return true;
  }
  if (favoriteCount() >= FAVORITES_MAX) return false;
  favoriteAuthorsStore.set([...list, username]);
  return true;
}

/** Toggle a favorite. Returns false when the 50-item cap blocks an add. */
export function toggleFavoriteGroup(groupId: string): boolean {
  const list = favoriteGroupsStore.get();
  if (list.includes(groupId)) {
    favoriteGroupsStore.set(list.filter((g) => g !== groupId));
    return true;
  }
  if (favoriteCount() >= FAVORITES_MAX) return false;
  favoriteGroupsStore.set([...list, groupId]);
  return true;
}

// ---------------------------------------------------------------------
// Following (demo graph) — Following is strictly chronological, no
// suggestions, and includes your own posts.
// ---------------------------------------------------------------------

export function isFollowingAuthor(post: PostView, meUsername?: string): boolean {
  if (!IS_DEMO) return false;
  return (
    post.author.username === meUsername ||
    DEMO_FOLLOWING.includes(post.author.username)
  );
}

export function filterFollowing(
  posts: PostView[],
  meUsername?: string,
  followingUsernames: string[] = DEMO_FOLLOWING,
): PostView[] {
  return posts
    .filter(
      (p) =>
        p.author.username === meUsername ||
        followingUsernames.includes(p.author.username),
    )
    .sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
}

export function filterFavorites(posts: PostView[]): PostView[] {
  return posts
    .filter(
      (p) =>
        isFavoriteAuthor(p.author.username) ||
        (p.group_id !== null && isFavoriteGroup(p.group_id)),
    )
    .sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
}

// ---------------------------------------------------------------------
// Home ranking — published in-app in plain language (see the "How your
// feed works" panel in FeedClient). Signals, in order:
//   1. Favorites (people +800…1000, groups +800) — boosted, never hidden
//   2. People you follow (+200) and groups you're a member of (+100)
//   3. Recency (decays over ~2 days) and engagement (saves/comments
//      weigh more than likes — comments ×5, shares ×3, reactions ×2)
//   4. No more than 3 posts in a row from the same author.
// ---------------------------------------------------------------------

function totalReactions(counts: Record<string, number>): number {
  return Object.values(counts).reduce((a, b) => a + b, 0);
}

export function scorePost(post: PostView): number {
  const ageHours = Math.max(
    0,
    (Date.now() - new Date(post.created_at).getTime()) / 3600000,
  );
  const recency = Math.max(0, 100 - ageHours * 2);
  const engagement = Math.min(
    60,
    totalReactions(post.reaction_counts) * 2 +
      post.comments_count * 5 +
      (post.shares_count ?? 0) * 3,
  );
  let boost = 0;
  if (isFavoriteAuthor(post.author.username)) boost += 1000;
  if (post.group_id) {
    if (isFavoriteGroup(post.group_id)) boost += 800;
    else if (demoGroupById(post.group_id)?.is_member) boost += 100;
  } else if (IS_DEMO && isFollowingAuthor(post)) {
    boost += 200;
  }
  return boost + recency + engagement;
}

export function rankHomePosts(posts: PostView[]): PostView[] {
  const scored = [...posts].sort((a, b) => scorePost(b) - scorePost(a));
  const out: PostView[] = [];
  const deferred: PostView[] = [];
  for (const p of scored) {
    const tail = out.slice(-3);
    if (
      tail.length === 3 &&
      tail.every((x) => x.author.username === p.author.username)
    ) {
      deferred.push(p);
    } else {
      out.push(p);
    }
  }
  return [...out, ...deferred];
}

// ---------------------------------------------------------------------
// "Why am I seeing this?" — one plain-language reason per post.
// ---------------------------------------------------------------------

export function whyForPost(post: PostView): string {
  const name = post.author.display_name ?? post.author.username;
  if (!IS_DEMO) {
    return "From your Home feed — ranked by recency, your Favorites, and people you follow.";
  }
  if (isFavoriteAuthor(post.author.username)) {
    return `${name} is in your Favorites, so their posts are boosted in Home and always appear in your Favorites feed.`;
  }
  const group = post.group_id ? demoGroupById(post.group_id) : undefined;
  if (group) {
    if (isFavoriteGroup(group.id)) {
      return `From ${group.name}, a group in your Favorites.`;
    }
    if (group.is_member) {
      return `From ${group.name}, a group you're a member of.`;
    }
    return `From ${group.name} (a public group).`;
  }
  if (isFollowingAuthor(post)) {
    return `You're following ${name}.`;
  }
  return `Suggested for you — this post is popular with people you follow.`;
}

// ---------------------------------------------------------------------
// User-created Stories — the Composer's Story format adds here; the
// Stories row reads them. Session-only: there is no story endpoint yet.
// ---------------------------------------------------------------------

export interface UserStory {
  id: string;
  username: string;
  image: string;
  caption: string;
  created_at: string;
}

const userStoriesStore = createStore<UserStory[]>([]);

export function useUserStories(): UserStory[] {
  return useStoreValue(userStoriesStore);
}

export function getUserStories(): UserStory[] {
  return userStoriesStore.get();
}

export function addUserStory(
  username: string,
  image: string,
  caption: string,
): UserStory {
  const story: UserStory = {
    id: `st-user-${Date.now()}`,
    username,
    image,
    caption,
    created_at: new Date().toISOString(),
  };
  userStoriesStore.update((prev) => [story, ...prev]);
  return story;
}

/** Demo stories + session stories, as the viewer expects them. */
export function toViewerStory(s: DemoStory | UserStory): {
  id: string;
  username: string;
  image: string;
  created_at: string;
  caption?: string;
} {
  return {
    id: s.id,
    username: s.username,
    image: s.image,
    created_at: s.created_at,
    caption: "caption" in s ? s.caption : undefined,
  };
}

// ---------------------------------------------------------------------
// Carousel extras — Photo posts can carry up to 10 images; the API only
// stores one image_url, so the rest live here keyed by post id (demo).
// ---------------------------------------------------------------------

const carouselExtras = new Map<string, string[]>();

export function setCarouselImages(postId: string, urls: string[]): void {
  carouselExtras.set(postId, urls);
}

export function getCarouselImages(postId: string): string[] {
  return carouselExtras.get(postId) ?? [];
}

// ---------------------------------------------------------------------
// Drafts — Live and Event have no working backend yet, so the Composer
// saves them as honest drafts, clearly labelled, never as fake posts.
// ---------------------------------------------------------------------

export interface DemoDraft {
  id: string;
  kind: "live" | "event";
  title: string;
  detail: string;
  created_at: string;
}

const draftsStore = createStore<DemoDraft[]>([]);

export function useDrafts(): DemoDraft[] {
  return useStoreValue(draftsStore);
}

export function addDraft(
  kind: DemoDraft["kind"],
  title: string,
  detail: string,
): DemoDraft {
  const draft: DemoDraft = {
    id: `draft-${Date.now()}`,
    kind,
    title,
    detail,
    created_at: new Date().toISOString(),
  };
  draftsStore.update((prev) => [draft, ...prev]);
  return draft;
}

export function removeDraft(id: string): void {
  draftsStore.update((prev) => prev.filter((d) => d.id !== id));
}
