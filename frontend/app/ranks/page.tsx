// Ranks, demo-only section (see marketplace/page.tsx). The ladder
// comes from the app's own rank rules (lib/rank.ts); the member counts
// are mock numbers, and Marina's current rank is highlighted.
"use client";

import Link from "next/link";
import { useAuth } from "../../lib/auth";
import { IS_DEMO } from "../../lib/demo";
import { DEMO_USERS } from "../../lib/demo-data";
import { RANKS, nextRank, rankForPoints } from "../../lib/rank";
import { Avatar } from "../../components/Avatar";
import { rankArt } from "../../lib/demo-art";
import { NotOpenYet, PageBanner } from "../../components/DemoSections";

// Mock member counts per rank (the ladder itself comes from rank.ts).
const MEMBERS_PER_RANK: Record<string, number> = {
  Newcomer: 124,
  Regular: 86,
  Contributor: 41,
  Guide: 18,
  Elder: 4,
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
    <div className="mx-auto max-w-[880px]">
      <PageBanner
        title="Ranks"
        subtitle={`You are ${myRank.name} with ${myPoints} points. Earn points by posting, reacting and finishing quests.`}
      />

      <div className="mt-2 grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="dx-card h-fit divide-y divide-vk-divider overflow-hidden dark:divide-vk-dark-border">
          {RANKS.map((r) => {
            const current = r.name === myRank.name;
            return (
              <article
                key={r.name}
                className={`p-4 sm:p-5 ${current ? "bg-vk-violet-soft dark:bg-vk-dark-alt" : ""}`}
              >
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                  <div className="flex min-w-0 items-center gap-4">
                    <img
                      src={rankArt(r.name)}
                      alt=""
                      aria-hidden="true"
                      className="h-10 w-10 shrink-0 rounded-full bg-vk-highlight object-contain dark:bg-vk-dark-alt"
                    />
                    <div>
                      <h2
className="text-[15px] font-bold text-vk-text dark:text-vk-dark-text"
                      >
                        {r.name}
                        {current && (
                          <span className="ml-2 rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-vk-violet-dark dark:bg-vk-dark-card dark:text-vk-dark-muted">
                            Your rank
                          </span>
                        )}
                      </h2>
                      <p
className="mt-0.5 text-sm text-vk-text-alt dark:text-vk-dark-muted"
                      >
                        {r.blurb}
                      </p>
                    </div>
                  </div>
                  <span
className="shrink-0 pl-14 text-sm font-semibold tabular-nums text-vk-text-alt dark:text-vk-dark-muted sm:pl-0 sm:text-right"
                  >
                    {r.minPoints}+ pts
                    <span className="block text-[13px] font-normal">
                      {MEMBERS_PER_RANK[r.name] ?? 0} members
                    </span>
                  </span>
                </div>
                {current && next && (
                  <p className="mt-3 text-sm font-medium text-vk-text-alt dark:text-vk-dark-muted">
                    {next.minPoints - myPoints} points to {next.name}.
                  </p>
                )}
              </article>
            );
          })}
        </section>

        <aside className="dx-card h-fit p-5 sm:p-6">
          <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
            Top members
          </h2>
          <ul className="mt-4 space-y-4">
            {leaders.map((u, i) => (
              <li key={u.username}>
                <Link href={`/u/${u.username}`} className="flex min-h-11 items-center gap-3">
                  <span className="w-5 text-sm font-semibold tabular-nums text-vk-text-alt dark:text-vk-dark-muted">
                    {i + 1}
                  </span>
                  <Avatar
                    username={u.username}
                    displayName={u.display_name}
                    size="sm"
                    ring={false}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-vk-text hover:underline dark:text-vk-dark-text">
                      {u.display_name}
                    </span>
                    <span className="block text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                      {rankForPoints(u.points).name}
                    </span>
                  </span>
                  <span className="text-sm font-semibold tabular-nums text-vk-text-alt dark:text-vk-dark-muted">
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
