// Streaks — visit streak + DM streaks (TikTok/Snapchat's DM streaks,
// Duolingo's humane freeze). Both kinds are opt-in and pausable, a
// streak gets one freeze for a missed day, and a streak that ends
// simply stops showing — there is never a public "streak lost" state.
// A DM streak is visible only to the two people in the DM.
"use client";

import { useEffect, useState } from "react";
import {
  DEMO_DM_STREAKS,
  DEMO_VISIT_STREAK,
  dmStreakFor,
  loadChatPrefs,
  updateChatPrefs,
} from "../lib/demo-gamification";
import { demoAuthor } from "../lib/demo-data";
import { Avatar } from "./Avatar";

// Small filled flame glyph (drawn here — the theme icon set has no
// flame). Orange, like every streak flame since Snapchat.
export function FlameIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className ?? "h-4 w-4"}
    >
      <path d="M12 22c-5 0-8-3.6-8-8 0-3.4 2.3-6.3 4.3-8.7.6-.7 1.4-1.8 1.6-3 .9 1.2 1.3 2.6 1.5 3.9.5-1.1 1.6-2.1 2.6-2.4-.2 1.7.3 3.3 1.4 4.5 1.9 2.1 3.6 4.3 3.6 7.2 0 4.4-3 8-8 8z" />
    </svg>
  );
}

// Inline chip for a DM thread header: flame + count. Renders nothing
// when the streak is off, at 0 days, or not opted in.
export function DmStreakBadge({ conversationId }: { conversationId: string }) {
  const streak = dmStreakFor(conversationId);
  if (!streak || !streak.optedIn || streak.days < 1) return null;
  return (
    <span
      className="flex shrink-0 items-center gap-1 rounded-full bg-orange-100 px-2.5 py-1 text-xs font-black text-orange-600 dark:bg-orange-900/40 dark:text-orange-300"
      title="DM streak — only you two can see this"
    >
      <FlameIcon className="h-3.5 w-3.5" />
      {streak.days}-day streak
    </span>
  );
}

export function Streaks() {
  const [optedIn, setOptedIn] = useState(true);
  const [paused, setPaused] = useState(false);
  const [freezeUsed, setFreezeUsed] = useState(
    !DEMO_VISIT_STREAK.freezeAvailable,
  );

  useEffect(() => {
    const prefs = loadChatPrefs();
    setOptedIn(prefs.streaksOptIn);
    setPaused(prefs.visitStreakPaused);
  }, []);

  const toggleOptIn = () => {
    setOptedIn((prev) => {
      updateChatPrefs((p) => ({ ...p, streaksOptIn: !prev }));
      return !prev;
    });
  };

  const togglePause = () => {
    setPaused((prev) => {
      updateChatPrefs((p) => ({ ...p, visitStreakPaused: !prev }));
      return !prev;
    });
  };

  if (!optedIn) {
    return (
      <section className="rounded-xl bg-white p-6 shadow-vk-card dark:bg-vk-dark-card">
        <h3 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
          Streaks
        </h3>
        <p className="mt-1 text-sm font-medium leading-6 text-vk-text-alt">
          Streaks are off. Turn them on to count your daily visits and
          your daily messages with friends — only you see your visit
          streak, and only you and your friend see a DM streak.
        </p>
        <button
          type="button"
          onClick={toggleOptIn}
          className="mt-4 h-11 rounded-[10px] bg-vk-violet px-5 text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
        >
          Turn streaks on
        </button>
      </section>
    );
  }

  const visit = DEMO_VISIT_STREAK;

  return (
    <div className="space-y-4">
      <section className="rounded-xl bg-white p-6 shadow-vk-card dark:bg-vk-dark-card">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-base font-bold text-vk-text dark:text-vk-dark-text">
              <FlameIcon className="h-5 w-5 text-orange-500" />
              Visit streak — {visit.current} {visit.current === 1 ? "day" : "days"}
            </h3>
            <p className="mt-1 text-sm font-medium leading-6 text-vk-text-alt">
              You have opened Dixlen {visit.current} days in a row. Your
              longest streak is {visit.longest} days.
            </p>
            <p className="mt-2 text-sm font-medium leading-6 text-vk-text-alt">
              {paused
                ? "Paused — your streak is frozen while paused. Resume any time."
                : freezeUsed
                  ? "Your one freeze is used up — it saved a missed day before."
                  : "One freeze available — it saves your streak if you miss a day."}
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-orange-100 px-3 py-1.5 text-sm font-black text-orange-600 dark:bg-orange-900/40 dark:text-orange-300">
            {visit.current} days
          </span>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={togglePause}
            className="h-11 rounded-[10px] bg-vk-highlight px-4 text-sm font-semibold text-vk-text-alt hover:bg-vk-border/60 dark:bg-vk-dark-alt dark:text-vk-dark-muted"
          >
            {paused ? "Resume streak" : "Pause streak"}
          </button>
          {!freezeUsed && !paused && (
            <button
              type="button"
              onClick={() => setFreezeUsed(true)}
              className="h-11 rounded-[10px] bg-vk-highlight px-4 text-sm font-semibold text-vk-text-alt hover:bg-vk-border/60 dark:bg-vk-dark-alt dark:text-vk-dark-muted"
            >
              Use freeze
            </button>
          )}
          <button
            type="button"
            onClick={toggleOptIn}
            className="h-11 rounded-[10px] bg-vk-highlight px-4 text-sm font-semibold text-vk-text-alt hover:bg-vk-border/60 dark:bg-vk-dark-alt dark:text-vk-dark-muted"
          >
            Turn streaks off
          </button>
        </div>
      </section>

      <section className="rounded-xl bg-white p-6 shadow-vk-card dark:bg-vk-dark-card">
        <h3 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
          DM streaks
        </h3>
        <p className="mt-1 text-sm font-medium leading-6 text-vk-text-alt">
          Message a friend every day to keep a streak with them. Only the
          two of you can see it — if a streak ends, it just disappears.
        </p>
        <ul className="mt-4 space-y-4">
          {DEMO_DM_STREAKS.map((s) => {
            const author = demoAuthor(s.friendUsername);
            return (
              <li key={s.conversationId} className="flex items-center gap-3">
                <Avatar
                  username={author.username}
                  displayName={author.display_name}
                  avatarUrl={author.avatar_url}
                  size="sm"
                  ring={false}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold text-vk-text dark:text-vk-dark-text">
                    {author.display_name}
                  </span>
                  <span className="block text-xs font-medium text-vk-text-alt">
                    {s.optedIn
                      ? s.days > 0
                        ? s.freezeAvailable
                          ? "One freeze available"
                          : `Freeze used${s.freezeUsedAt ? ` on ${s.freezeUsedAt.slice(0, 10)}` : ""}`
                        : "Streak starts with your first daily message"
                      : "Streaks off with this friend — turn on to start counting"}
                  </span>
                </span>
                {s.optedIn && s.days > 0 && (
                  <span className="flex shrink-0 items-center gap-1 rounded-full bg-orange-100 px-2.5 py-1 text-xs font-black text-orange-600 dark:bg-orange-900/40 dark:text-orange-300">
                    <FlameIcon className="h-3.5 w-3.5" />
                    {s.days}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
