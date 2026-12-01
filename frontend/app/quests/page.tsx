// Quests — demo-only section (see marketplace/page.tsx). Quests are
// the demo user's to-do list: each one shows its progress and its
// points reward.
"use client";

import { IS_DEMO } from "../../lib/demo";
import { DEMO_QUESTS } from "../../lib/demo-data";
import { IconCheck, IconList } from "../../components/icons";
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
        subtitle={`${done} of ${DEMO_QUESTS.length} quests complete. Finish a quest to earn its points.`}
      />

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
                  <span
                    className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full ${
                      complete
                        ? "bg-vk-cyan text-white"
                        : "bg-vk-violet text-white"
                    }`}
                  >
                    {complete ? (
                      <IconCheck className="h-6 w-6" />
                    ) : (
                      <IconList className="h-6 w-6" />
                    )}
                  </span>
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
    </div>
  );
}
