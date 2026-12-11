// Quests, demo-only section (see marketplace/page.tsx). Weekly
// community quests (opt-in, badge/decoration rewards), streaks, and
// the demo user's own quests, with the XP table published below so
// the rules are visible where the rewards are.
"use client";

import { IS_DEMO } from "../../lib/demo";
import { DEMO_QUESTS } from "../../lib/demo-data";
import { questArt } from "../../lib/demo-art";
import { Quests } from "../../components/Quests";
import { Streaks } from "../../components/Streaks";
import { XpTable } from "../../components/XpTable";
import { NotOpenYet, PageBanner } from "../../components/DemoSections";

export default function QuestsPage() {
  if (!IS_DEMO) {
    return (
      <NotOpenYet
        title="Quests aren't open yet"
        text="Quests need the live server. This page is part of the demo preview."
      />
    );
  }

  const done = DEMO_QUESTS.filter((q) => q.done >= q.total).length;

  return (
    <div className="mx-auto max-w-[880px]">
      <PageBanner
        title="Quests"
        subtitle="Small goals for taking part. Points are explained at the bottom."
      />

      <h2 className="mt-6 text-base font-bold text-vk-text dark:text-vk-dark-text">
        Weekly community quests
      </h2>
      <div className="mt-3">
        <Quests />
      </div>

      <h2 className="mt-8 text-base font-bold text-vk-text dark:text-vk-dark-text">
        Streaks
      </h2>
      <div className="mt-3">
        <Streaks />
      </div>

      <h2 className="mt-8 text-base font-bold text-vk-text dark:text-vk-dark-text">
        Your quests
      </h2>
      <p className="mt-1 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
        {done} of {DEMO_QUESTS.length} quests complete. Finish a quest to
        earn its points.
      </p>

      <div className="dx-card mt-3 divide-y divide-vk-divider overflow-hidden dark:divide-vk-dark-border">
        {DEMO_QUESTS.map((q) => {
          const pct = Math.min(
            100,
            Math.round((q.done / q.total) * 100),
          );
          const complete = q.done >= q.total;
          return (
            <article
              key={q.id}
className="p-4 sm:p-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-4">
                  <img
                    src={questArt(q.id, complete ? 1 : 0)}
                    alt=""
                    aria-hidden="true"
                    className="h-10 w-10 shrink-0 object-contain"
                  />
                  <div>
                    <h3 className="text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
                      {q.name}
                    </h3>
                    <p className="mt-1 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
                      {q.desc}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 text-sm font-semibold text-vk-text-alt dark:text-vk-dark-muted">
                  +{q.reward} pts
                </span>
              </div>
              <div className="mt-4 flex items-center gap-3">
                <div
                  className="h-2 flex-1 overflow-hidden rounded-full bg-vk-progress-track dark:bg-vk-dark-alt"
                  role="progressbar"
                  aria-valuenow={pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={q.name}
                >
                  <div
                    className="h-full rounded-full bg-vk-violet"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="text-[13px] font-medium tabular-nums text-vk-text-alt dark:text-vk-dark-muted">
                  {complete ? "Done" : `${q.done} of ${q.total}`}
                </span>
              </div>
            </article>
          );
        })}
      </div>

      <details className="mt-8">
        <summary className="flex min-h-11 cursor-pointer items-center text-base font-bold text-vk-text hover:underline dark:text-vk-dark-text">
          How points work
        </summary>
        <div className="mt-3">
          <XpTable />
        </div>
      </details>
    </div>
  );
}
