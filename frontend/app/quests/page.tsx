// Quests — demo-only section (see marketplace/page.tsx). Weekly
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
    <div>
      <PageBanner
        title="Quests"
        subtitle="Weekly community quests, your streaks, and your own quests — with the XP rules published underneath."
      />

      <h2 className="mt-6 text-lg font-bold text-vk-text dark:text-vk-dark-text">
        Weekly community quests
      </h2>
      <div className="mt-3">
        <Quests />
      </div>

      <h2 className="mt-8 text-lg font-bold text-vk-text dark:text-vk-dark-text">
        Streaks
      </h2>
      <div className="mt-3">
        <Streaks />
      </div>

      <h2 className="mt-8 text-lg font-bold text-vk-text dark:text-vk-dark-text">
        Your quests
      </h2>
      <p className="mt-1 text-sm font-medium leading-6 text-vk-text-alt">
        {done} of {DEMO_QUESTS.length} quests complete. Finish a quest to
        earn its points.
      </p>

      <div className="mt-4 space-y-4">
        {DEMO_QUESTS.map((q) => {
          const pct = Math.min(
            100,
            Math.round((q.done / q.total) * 100),
          );
          const complete = q.done >= q.total;
          return (
            <article
              key={q.id}
              className="rounded-xl bg-white p-6 shadow-vk-card dark:bg-vk-dark-card"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-4">
                  <img
                    src={questArt(q.id, complete ? 1 : 0)}
                    alt=""
                    aria-hidden="true"
                    className="h-12 w-12 shrink-0 object-contain"
                  />
                  <div>
                    <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
                      {q.name}
                    </h2>
                    <p className="mt-1 text-sm font-medium leading-6 text-vk-text-alt">
                      {q.desc}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 rounded-full bg-vk-violet/10 px-3 py-1.5 text-sm font-bold text-vk-violet dark:text-vk-cyan-light">
                  +{q.reward} pts
                </span>
              </div>
              <div className="mt-4 flex items-center gap-3">
                <div
                  className="h-2.5 flex-1 overflow-hidden rounded-full bg-vk-highlight dark:bg-vk-dark-alt"
                  role="progressbar"
                  aria-valuenow={pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={q.name}
                >
                  <div
                    className={`h-full rounded-full ${complete ? "bg-vk-cyan" : "bg-vk-violet"}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="text-sm font-bold text-vk-text-alt2">
                  {q.done}/{q.total}
                </span>
              </div>
            </article>
          );
        })}
      </div>

      <h2 className="mt-8 text-lg font-bold text-vk-text dark:text-vk-dark-text">
        How XP works
      </h2>
      <div className="mt-3">
        <XpTable />
      </div>
    </div>
  );
}
