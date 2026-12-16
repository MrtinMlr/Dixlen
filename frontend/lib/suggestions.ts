"use client";

// Suggested people, real only: authors of the latest real posts and
// people you already message, then the AI bot profiles (labelled AI
// everywhere they render). There is no member-directory endpoint, so
// nobody is invented to fill the list — a brand-new Dixlen suggests
// the bots and whoever has actually posted.

import { AI_BOTS } from "./bots";
import { getProfileBundle, listRealPosts, type RealPost } from "./posts-api";
import { isTestUsername, listContacts } from "./social-api";

export interface SuggestedPerson {
  username: string;
  displayName: string;
  avatarUrl: string | null;
  isBot: boolean;
  /** One quiet reason line, e.g. "Posted recently" / "AI chat". */
  reason: string;
  /**
   * Whether I already follow them, EXPLICITLY three-state. Only
   * resolved when the caller asks (withFollowState) — the profile
   * bundle is the one endpoint that carries is_following, so it
   * costs one request per person. "unknown" (not asked, lookup
   * failed, or still pending) must render a DISABLED neutral
   * button: an enabled "Follow" for someone already followed
   * silently unfollows them on tap, because the endpoint toggles.
   */
  followState: "following" | "not-following" | "unknown";
  /** Compat mirror of followState; set only when the state is known. */
  isFollowing?: boolean;
}

export function suggestedFromPosts(
  posts: RealPost[],
  meUsername?: string | null,
): SuggestedPerson[] {
  const seen = new Set<string>();
  const people: SuggestedPerson[] = [];
  for (const post of posts) {
    const author = post.author;
    if (
      seen.has(author.username) ||
      author.username === meUsername ||
      isTestUsername(author.username)
    )
      continue;
    seen.add(author.username);
    people.push({
      username: author.username,
      displayName: author.display_name || author.username,
      avatarUrl: author.avatar_url,
      isBot: Boolean(author.is_bot),
      reason: author.is_bot ? "AI chat" : "Posted recently",
      followState: "unknown",
    });
  }
  return people;
}

export function botSuggestions(exclude: Set<string>): SuggestedPerson[] {
  return AI_BOTS.filter((b) => !exclude.has(b.username)).map((b) => ({
    username: b.username,
    displayName: b.name,
    avatarUrl: null,
    isBot: true,
    // Tool bots (Gif) say what they do, not "AI chat".
    reason: b.tagline ?? "AI chat",
    followState: "unknown" as const,
  }));
}

/**
 * Load suggestions for a signed-in real user. Post authors first,
 * then DM contacts, then AI bots. Every source may fail on its own;
 * the bots always remain so the list is never a dead end.
 */
export async function loadSuggestedPeople(
  meUsername?: string | null,
  limit = 6,
  options: { withFollowState?: boolean } = {},
): Promise<SuggestedPerson[]> {
  const [posts, contacts] = await Promise.all([
    listRealPosts({ limit: 60 }).catch(() => [] as RealPost[]),
    listContacts().catch(() => []),
  ]);
  const people = suggestedFromPosts(posts, meUsername);
  const seen = new Set(people.map((p) => p.username));
  for (const contact of contacts) {
    if (
      seen.has(contact.username) ||
      contact.username === meUsername ||
      isTestUsername(contact.username)
    )
      continue;
    seen.add(contact.username);
    people.push({
      username: contact.username,
      displayName: contact.display_name || contact.username,
      avatarUrl: contact.avatar_url,
      isBot: contact.is_bot,
      reason: contact.is_bot ? "AI chat" : "You message each other",
      followState: "unknown",
    });
  }
  const picked = [...people, ...botSuggestions(seen)].slice(0, limit);
  if (!options.withFollowState) return picked;
  // Seed the real Following state so the button never lies about
  // someone already followed. A failed lookup (or a bundle without
  // is_following) leaves followState "unknown" — consumers disable
  // the button rather than showing an enabled "Follow" that could
  // silently unfollow — instead of failing the whole list.
  return Promise.all(
    picked.map(async (person) => {
      try {
        const bundle = await getProfileBundle(person.username);
        if (typeof bundle.user.is_following !== "boolean") return person;
        return {
          ...person,
          isFollowing: bundle.user.is_following,
          followState: bundle.user.is_following
            ? ("following" as const)
            : ("not-following" as const),
        };
      } catch {
        return person;
      }
    }),
  );
}
