// Quests — the weekly community quests (Discord's model, without
// the sponsors). Weekly, opt-in, shared: finish one by Sunday and the
// reward is a badge or a profile decoration. Never cash, never
// loot-box randomness, never sponsored tasks.
"use client";

import { useEffect, useState } from "react";
import {
  WEEKLY_QUESTS,
  loadChatPrefs,
  updateChatPrefs,
} from "../lib/demo-gamification";
import { questArt } from "../lib/demo-art";

export function Quests() {
  const [optIn, setOptIn] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(WEEKLY_QUESTS.map((q) => [q.id, q.optedIn])),
  );

  // Stored opt-ins win over the seed once the demo has been used.
  useEffect(() => {
    const stored = loadChatPrefs().weeklyQuestOptIn;
    setOptIn((prev) => ({ ...prev, ...stored }));
  }, []);

  const toggle = (id: string) => {
    setOptIn((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      updateChatPrefs((p) => ({
        ...p,
        weeklyQuestOptIn: { ...p.weeklyQuestOptIn, [id]: next[id] },
      }));
      return next;
    });
  };

  return (
    <div>
      <p className="text-sm font-medium leading-6 text-vk-text-alt">
        Weekly community quests. Opt in, finish by Sunday. Rewards are
        badges and profile decorations. Never cash, never random, never
        sponsored.
      </p>
      <div className="mt-4 space-y-4">
        {WEEKLY_QUESTS.map((q) => {
          const pct = Math.min(100, Math.round((q.done / q.target) * 100));
          const complete = q.done >= q.target;
          const joined = optIn[q.id] ?? false;
          return (
            <article
              key={q.id}
              className="rounded-xl bg-white p-6 shadow-vk-card dark:bg-vk-dark-card"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex min-w-0 items-start gap-4">
                  <img
                    src={questArt(q.id, q.done)}
                    alt=""
                    aria-hidden="true"
                    className="h-12 w-12 shrink-0 object-contain"
                  />
                  <div>
                    <h3 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
                      {q.name}
                      <span className="ml-2 text-xs font-bold text-vk-text-alt2">
                        {q.weekLabel}
                      </span>
                    </h3>
                    <p className="mt-1 text-sm font-medium leading-6 text-vk-text-alt">
                      {q.desc}
                    </p>
                    <p className="mt-2 text-sm font-semibold text-vk-text-alt dark:text-vk-dark-muted">
                      Reward: {q.rewardLabel}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => toggle(q.id)}
                  aria-pressed={joined}
                  className={`min-h-11 shrink-0 self-start rounded-full px-4 py-2 text-sm font-bold transition-colors sm:self-auto ${
                    joined
                      ? "bg-vk-highlight text-vk-text-alt hover:bg-vk-border/60 dark:bg-vk-dark-alt dark:text-vk-dark-muted"
                      : "bg-vk-violet text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
                  }`}
                >
                  {complete ? "Completed" : joined ? "Joined ✓" : "Join quest"}
                </button>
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
                    className="h-full rounded-full bg-vk-violet"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="text-sm font-bold text-vk-text-alt2">
                  {q.done}/{q.target}
                </span>
              </div>
              {!joined && !complete && (
                <p className="mt-3 text-xs font-medium leading-5 text-vk-text-alt2">
                  You are not in this quest yet. Join to start counting
                  progress.
                </p>
              )}
              {complete && (
                <p className="mt-3 text-xs font-semibold text-vk-violet dark:text-vk-cyan-light">
                  Completed. {q.rewardLabel} earned.
                </p>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
