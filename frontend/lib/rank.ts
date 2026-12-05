// Points-based ranks. Neutral, general-community flavor (the site is a
// general social network — no audience is baked into the product).
export interface Rank {
  name: string;
  minPoints: number;
  blurb: string;
  chip: string;
}

export const RANKS: Rank[] = [
  {
    name: "Newcomer",
    minPoints: 0,
    blurb: "Just joined. Post, react and comment to level up.",
    chip: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  },
  {
    name: "Regular",
    minPoints: 50,
    blurb: "Settling in — the community is starting to notice you.",
    chip: "bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300",
  },
  {
    name: "Contributor",
    minPoints: 200,
    blurb: "A reliable regular. Your posts carry weight here.",
    chip: "bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300",
  },
  {
    name: "Veteran",
    minPoints: 500,
    blurb: "Been around a while. People listen when you post.",
    chip: "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300",
  },
  {
    name: "Legend",
    minPoints: 1500,
    blurb: "Top of the leaderboard. A Dixlen legend.",
    chip: "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/40 dark:text-yellow-300",
  },
];

export function rankForPoints(points: number): Rank {
  let current = RANKS[0];
  for (const rank of RANKS) {
    if (points >= rank.minPoints) current = rank;
  }
  return current;
}

/** Level number (1-5) shown in the circular level badge. */
export function levelForPoints(points: number): number {
  return RANKS.indexOf(rankForPoints(points)) + 1;
}

export function nextRank(points: number): Rank | null {
  for (const rank of RANKS) {
    if (points < rank.minPoints) return rank;
  }
  return null;
}
