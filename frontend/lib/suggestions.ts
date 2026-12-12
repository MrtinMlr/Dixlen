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
   * Whether I already follow them. Only resolved when the caller
   * asks (withFollowState) — the profile bundle is the one endpoint
   * that carries is_following, so it costs one request per person.
   * Without it a card for someone already followed wrongly reads
   * "Follow" and tapping it silently unfollows them.
   */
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
    reason: "AI chat",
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
    });
  }
  const picked = [...people, ...botSuggestions(seen)].slice(0, limit);
  if (!options.withFollowState) return picked;
  // Seed the real Following state so the button never lies about
  // someone already followed. A failed lookup leaves isFollowing
  // undefined (button reads Follow, as before) rather than failing
  // the whole list.
  return Promise.all(
    picked.map(async (person) => {
      try {
        const bundle = await getProfileBundle(person.username);
        return { ...person, isFollowing: Boolean(bundle.user.is_following) };
      } catch {
        return person;
      }
    }),
  );
}
