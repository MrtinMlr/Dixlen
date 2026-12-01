// Ranks — demo-only section (see marketplace/page.tsx). The ladder
// comes from the app's own rank rules (lib/rank.ts); the member counts
// are mock numbers, and Marina's current rank is highlighted.
"use client";

import Link from "next/link";
import { useAuth } from "../../lib/auth";
import { IS_DEMO } from "../../lib/demo";
import { DEMO_USERS } from "../../lib/demo-data";
import { RANKS, nextRank, rankForPoints } from "../../lib/rank";
import { Avatar } from "../../components/Avatar";
import { IconMedal } from "../../components/icons";
import { NotOpenYet, PageBanner } from "../../components/DemoSections";

// Mock member counts per rank (the ladder itself comes from rank.ts).
const MEMBERS_PER_RANK: Record<string, number> = {
  Newcomer: 124,
  Regular: 86,
  Contributor: 41,
  Veteran: 18,
  Legend: 4,
};

export default function RanksPage() {
  const { user } = useAuth();

  if (!IS_DEMO) {
    return (
      <NotOpenYet
        title="Ranks aren't open yet"
        text="The rank ladder needs the live server. This page is part of the demo preview."
      />
    );
  }

  const myPoints = user?.points ?? 0;
  const myRank = rankForPoints(myPoints);
  const next = nextRank(myPoints);

  // Top members by points, for the leaderboard.
  const leaders = [...DEMO_USERS].sort((a, b) => b.points - a.points).slice(0, 5);

  return (
    <div>
      <PageBanner
        title="Ranks"
        subtitle={`You are ${myRank.name} with ${myPoints} points. Earn points by posting, reacting and finishing quests.`}
      />

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className="space-y-4">
          {RANKS.map((r) => {
            const current = r.name === myRank.name;
            return (
              <article
                key={r.name}
                className={`rounded-xl p-6 shadow-vk-card ${
                  current
                    ? "bg-vk-violet text-white"
                    : "bg-white dark:bg-vk-dark-card"
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-4">
                    <span
                      className={`flex h-12 w-12 items-center justify-center rounded-full ${
                        current
                          ? "bg-white/20 text-white"
                          : "bg-vk-violet text-white"
                      }`}
                    >
                      <IconMedal className="h-6 w-6" />
                    </span>
                    <div>
                      <h2
                        className={`text-base font-bold ${current ? "text-white" : "text-vk-text dark:text-vk-dark-text"}`}
                      >
                        {r.name}
                        {current && (
                          <span className="ml-2 rounded-full bg-white/20 px-2.5 py-1 text-xs font-bold">
                            Your rank
                          </span>
                        )}
                      </h2>
                      <p
                        className={`mt-0.5 text-sm font-medium ${current ? "text-white/80" : "text-vk-text-alt"}`}
                      >
                        {r.blurb}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 text-right text-sm font-bold ${current ? "text-white" : "text-vk-text-alt2"}`}
                  >
                    {r.minPoints}+ pts
                    <span className="block text-xs font-medium">
                      {MEMBERS_PER_RANK[r.name] ?? 0} members
                    </span>
                  </span>
                </div>
                {current && next && (
                  <p className="mt-4 text-sm font-semibold text-white/90">
                    {next.minPoints - myPoints} points to {next.name}.
                  </p>
                )}
              </article>
            );
          })}
        </section>

        <aside className="h-fit rounded-xl bg-white p-7 shadow-vk-card dark:bg-vk-dark-card">
          <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
            Top members
          </h2>
          <ul className="mt-4 space-y-4">
            {leaders.map((u, i) => (
              <li key={u.username}>
                <Link href={`/u/${u.username}`} className="flex items-center gap-3">
                  <span className="w-5 text-sm font-black text-vk-text-alt2">
                    {i + 1}
                  </span>
                  <Avatar
                    username={u.username}
                    displayName={u.display_name}
                    size="sm"
                    ring={false}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-vk-text hover:underline dark:text-vk-dark-text">
                      {u.display_name}
                    </span>
                    <span className="block text-xs font-medium text-vk-text-alt">
                      {rankForPoints(u.points).name}
                    </span>
                  </span>
                  <span className="text-sm font-bold text-vk-violet dark:text-vk-cyan-light">
                    {u.points} pts
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}
