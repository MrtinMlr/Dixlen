// Discover — demo data + recommendation helpers (research, Synthesis
// §6: Pinterest's search + Related Pins, TikTok's fair exposure made
// transparent, YouTube's Subs). Every recommendation carries its
// reason — discovery here is always explainable, never a black box.
//
// Demo-only: built from lib/demo-data.ts + lib/demo-groups.ts. In the
// normal build the page renders a "not open yet" state.
import type { GroupView, PostView, ProfileView } from "./api";
import {
  DEMO_FOLLOWERS,
  DEMO_FOLLOWING,
  DEMO_GROUPS,
  DEMO_POSTS,
  DEMO_TOPICS,
  DEMO_USERS,
  demoProfile,
} from "./demo-data";
import { friendsInGroup } from "./demo-groups";
import { groupMembersCount, groupPostsCount } from "./api";

// ---------------------------------------------------------------------
// Social graph (demo only) — who each demo user follows.
// Marina's row matches DEMO_FOLLOWING exactly.
// ---------------------------------------------------------------------

export const DEMO_SOCIAL_GRAPH: Record<string, string[]> = {
  marina: [...DEMO_FOLLOWING],
  neko: ["marina", "sarah", "dex"],
  sarah: ["marina", "neko", "tim"],
  dex: ["neko", "nick", "marina"],
  nick: ["dex", "marina", "bearded"],
  bearded: ["marina", "goo", "tim"],
  tim: ["marina", "sarah", "neko"],
  goo: ["bearded", "dex"],
  alice: ["marina", "neko"],
  bob: ["marina", "goo"],
};

// ---------------------------------------------------------------------
// Trending topics — counts are computed from the demo posts + forum
// topics, not invented: a topic trends when people are actually
// talking about it.
// ---------------------------------------------------------------------

export interface TrendingTopic {
  id: string;
  label: string;
  posts: number;
  reason: string;
}

function countMentions(keywords: string[]): number {
  const haystacks = [
    ...DEMO_POSTS.map((p) => p.body),
    ...DEMO_TOPICS.map((t) => `${t.title} ${t.body}`),
  ];
  return haystacks.filter((h) =>
    keywords.some((k) => h.toLowerCase().includes(k)),
  ).length;
}

export const DEMO_TRENDING_TOPICS: TrendingTopic[] = [
  {
    id: "cosplay",
    label: "Cosplay",
    posts: countMentions(["cosplay", "costume", "armor", "sewing", "foam"]),
    reason: "Talked about in 2 of your groups",
  },
  {
    id: "retro-gaming",
    label: "Retro gaming",
    posts: countMentions(["retro", "speedrun", "cartridge", "console", "marathon"]),
    reason: "Talked about in Retro Gamers",
  },
  {
    id: "indie-music",
    label: "Indie music",
    posts: countMentions(["indie", "playlist", "track", "music", "listen"]),
    reason: "Talked about in Indie Music Club",
  },
  {
    id: "photography",
    label: "Photography",
    posts: countMentions(["photo", "shoot", "camera", "lens"]),
    reason: "3 friends posted photos this week",
  },
  {
    id: "cooking",
    label: "Cooking",
    posts: countMentions(["recipe", "cook", "kitchen", "taste", "bake"]),
    reason: "Talked about in Test Kitchen",
  },
  {
    id: "streaming",
    label: "Streaming",
    posts: countMentions(["stream", "live", "twitch", "video"]),
    reason: "4 streams are live right now",
  },
  // A trend with 0 posts is a contradiction — a topic only trends
  // when people are actually talking about it (#Cooking showed 0).
].filter((t) => t.posts > 0).sort((a, b) => b.posts - a.posts);

// ---------------------------------------------------------------------
// People you may know — friends-of-friends first (never strangers).
// ---------------------------------------------------------------------

export interface SuggestedPerson {
  profile: ProfileView;
  /** Display names of the mutual friends, for the reason line. */
  mutuals: string[];
  reason: string;
}

export function peopleYouMayKnow(limit = 6): SuggestedPerson[] {
  const candidates = DEMO_USERS.filter(
    (u) =>
      u.username !== "marina" && !DEMO_FOLLOWING.includes(u.username),
  );
  const scored = candidates.map((u) => {
    // Mutual friends: people Marina follows who also follow this person.
    const mutuals = DEMO_FOLLOWING.filter((f) =>
      (DEMO_SOCIAL_GRAPH[f] ?? []).includes(u.username),
    );
    // Followers-of-followers: also count people who follow Marina and
    // follow this person (the other direction of the same signal).
    const followedBy = DEMO_FOLLOWERS.filter(
      (f) =>
        f !== "marina" &&
        (DEMO_SOCIAL_GRAPH[f] ?? []).includes(u.username),
    );
    const allMutuals = Array.from(new Set([...mutuals, ...followedBy]));
    return { profile: u, mutuals: allMutuals };
  });
  scored.sort(
    (a, b) =>
      b.mutuals.length - a.mutuals.length ||
      b.profile.followers_count - a.profile.followers_count,
  );
  return scored.slice(0, limit).map(({ profile, mutuals }) => {
    const names = mutuals
      .slice(0, 2)
      .map((m) => demoProfile(m).display_name ?? m);
    const reason =
      mutuals.length === 0
        ? "New on Dixlen — be one of their first friends"
        : mutuals.length === 1
          ? `Followed by ${names[0]}`
          : mutuals.length === 2
            ? `Followed by ${names[0]} and ${names[1]}`
            : `Followed by ${names[0]}, ${names[1]} and ${mutuals.length - 2} more`;
    return { profile, mutuals, reason };
  });
}

// ---------------------------------------------------------------------
// Groups for you — scored by friends inside + activity, with the
// reason written out (research §6: every recommendation explains
// itself).
// ---------------------------------------------------------------------

export interface SuggestedGroup {
  group: GroupView;
  reason: string;
}

export function groupsForYou(limit = 6): SuggestedGroup[] {
  const scored = DEMO_GROUPS.map((g) => {
    const friends = friendsInGroup(g.slug);
    return { group: g, friends };
  });
  scored.sort(
    (a, b) =>
      b.friends.length - a.friends.length ||
      groupMembersCount(b.group) - groupMembersCount(a.group),
  );
  return scored.slice(0, limit).map(({ group, friends }) => {
    let reason: string;
    if (friends.length === 1) {
      reason = `${friends[0]} is a member`;
    } else if (friends.length === 2) {
      reason = `${friends[0]} and ${friends[1]} are members`;
    } else if (friends.length > 2) {
      reason = `${friends[0]}, ${friends[1]} and ${friends.length - 2} more friends are members`;
    } else if (groupPostsCount(group) > 0) {
      reason = `Active in ${group.tag ?? "this topic"} — ${groupPostsCount(group)} recent post${groupPostsCount(group) === 1 ? "" : "s"}`;
    } else {
      reason = `Popular in ${group.tag ?? "this topic"}`;
    }
    return { group, reason };
  });
}

// ---------------------------------------------------------------------
// Related posts — Pinterest's engine: under every open post.
// Same group first, then the same author, then shared words.
// ---------------------------------------------------------------------

export interface RelatedPost {
  post: PostView;
  reason: string;
}

function sharedWords(a: string, b: string): string[] {
  const words = (s: string) =>
    new Set(
      s
        .toLowerCase()
        .replace(/[^a-z\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length > 4),
    );
  const wa = words(a);
  const wb = words(b);
  return [...wa].filter((w) => wb.has(w));
}

export function relatedPostsFor(
  post: PostView,
  limit = 4,
): RelatedPost[] {
  const groupName = post.group_id
    ? DEMO_GROUPS.find((g) => g.id === post.group_id)?.name
    : null;
  const scored = DEMO_POSTS.filter((p) => p.id !== post.id).map((p) => {
    let score = 0;
    let reason = "";
    if (post.group_id && p.group_id === post.group_id) {
      score += 3;
      reason = groupName ? `Same group · ${groupName}` : "Same group";
    }
    const shared = sharedWords(post.body, p.body);
    if (shared.length > 0) {
      score += Math.min(shared.length, 3);
      if (!reason) reason = `About ${shared.slice(0, 2).join(", ")}`;
    }
    if (p.author.username === post.author.username) {
      score += 1;
      if (!reason)
        reason = `Also by ${p.author.display_name ?? p.author.username}`;
    }
    return { post: p, score, reason };
  });
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ post: p, reason }) => ({
      post: p,
      reason: reason || "More from Dixlen",
    }));
}

// ---------------------------------------------------------------------
// Graduated exposure, made transparent (research §6): a new post is
// first shown to a small audience, then graduates. The numbers below
// are the demo's honest stand-ins for that pipeline — shown to the
// author, not hidden.
// ---------------------------------------------------------------------

export interface ExposureNote {
  shownTo: number;
  saves: number;
  stage: string;
}

export function exposureFor(post: PostView): ExposureNote {
  const reactions = Object.values(post.reaction_counts).reduce(
    (a, b) => a + b,
    0,
  );
  const shownTo = 20 + reactions * 4 + post.comments_count * 6;
  return {
    shownTo,
    saves: Math.max(0, Math.floor(reactions / 3)),
    stage:
      reactions >= 20
        ? "Reaching more people across Dixlen"
        : reactions >= 8
          ? "Shown to your friends and one group — doing well"
          : "Shown to your friends first — it graduates if people save it or reply",
  };
}
