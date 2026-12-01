// Badges — demo-only section (see marketplace/page.tsx). The badges
// are the demo user's collection: unlocked ones show their icon, locked
// ones show how to earn them.
"use client";

import { IS_DEMO } from "../../lib/demo";
import { DEMO_BADGES } from "../../lib/demo-data";
import { IconMedal } from "../../components/icons";
import { NotOpenYet, PageBanner } from "../../components/DemoSections";

export default function BadgesPage() {
  if (!IS_DEMO) {
    return (
      <NotOpenYet
        title="Badges aren't open yet"
        text="Earning badges needs the live server. This page is part of the demo preview."
      />
    );
  }

  const unlocked = DEMO_BADGES.filter((b) => b.unlocked);
  const locked = DEMO_BADGES.filter((b) => !b.unlocked);

  return (
    <div>
      <PageBanner
        title="Badges"
        subtitle={`${unlocked.length} of ${DEMO_BADGES.length} badges unlocked. Keep posting, joining groups and coming back to earn the rest.`}
      />

      <h2 className="mt-6 text-lg font-bold text-vk-text dark:text-vk-dark-text">
        Unlocked
      </h2>
      <div className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {unlocked.map((b) => (
          <article
            key={b.id}
            className="rounded-xl bg-white p-6 shadow-vk-card dark:bg-vk-dark-card"
          >
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-vk-violet text-white">
              <IconMedal className="h-7 w-7" />
            </span>
            <h3 className="mt-4 text-base font-bold text-vk-text dark:text-vk-dark-text">
              {b.name}
            </h3>
            <p className="mt-1 text-sm font-medium leading-6 text-vk-text-alt">
              {b.desc}
            </p>
          </article>
        ))}
      </div>

      <h2 className="mt-8 text-lg font-bold text-vk-text dark:text-vk-dark-text">
        Locked
      </h2>
      <div className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {locked.map((b) => (
          <article
            key={b.id}
            className="rounded-xl bg-white p-6 opacity-70 shadow-vk-card dark:bg-vk-dark-card"
          >
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-vk-highlight text-vk-text-alt2 dark:bg-vk-dark-alt">
              <IconMedal className="h-7 w-7" />
            </span>
            <h3 className="mt-4 text-base font-bold text-vk-text dark:text-vk-dark-text">
              {b.name}
            </h3>
            <p className="mt-1 text-sm font-medium leading-6 text-vk-text-alt">
              {b.desc}
            </p>
            {b.progress && (
              <p className="mt-3 text-xs font-bold text-vk-text-alt2">
                {b.progress}
              </p>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}
