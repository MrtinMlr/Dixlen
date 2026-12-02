// The badge goals live here so the profile page and the members
// directory show the same badges with the same rules. (They were
// copy-pasted in three places before; the copies drifted.) Each goal
// maps to a real theme badge PNG via badgeArt(id) in lib/demo-art.

export type BadgeGoalInput = { posts_count: number; points: number };

export const BADGE_GOALS = [
  {
    id: "first-post",
    name: "First Post",
    desc: "Publish your first post",
    done: (p: BadgeGoalInput) => p.posts_count >= 1,
  },
  {
    id: "century-club",
    name: "Century Club",
    desc: "Reach 100 points",
    done: (p: BadgeGoalInput) => p.points >= 100,
  },
  {
    id: "conversation-starter",
    name: "Conversation Starter",
    desc: "Write 10 comments",
    done: () => false,
  },
];
