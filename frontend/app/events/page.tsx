// Events, demo-only section (see marketplace/page.tsx). A simple
// list of what is on, in date order. The month calendar grid is cut:
// with a handful of events it repeated the list and added a second
// way to do the same job.
"use client";

import Link from "next/link";
import { useState } from "react";
import { IS_DEMO } from "../../lib/demo";
import { DEMO_EVENTS } from "../../lib/demo-data";
import { NotOpenYet, PageBanner } from "../../components/DemoSections";

export default function EventsPage() {
  const [interested, setInterested] = useState<Set<string>>(new Set());

  if (!IS_DEMO) {
    return (
      <NotOpenYet
        title="Events aren't open yet"
        text="Events need the live server. This page is part of the demo preview."
      />
    );
  }

  const events = [...DEMO_EVENTS].sort((a, b) => a.day - b.day);

  const toggle = (id: string) =>
    setInterested((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="mx-auto max-w-[760px]">
      <PageBanner title="Events" subtitle="What is on in December 2026, in date order." />

      {events.length === 0 ? (
        <div className="dx-card mt-2 px-6 py-10 text-center">
          <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
            Nothing scheduled
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            Events will show up here when groups schedule them.
          </p>
          <Link href="/groups" className="dx-btn dx-btn-primary mt-5">
            Browse groups
          </Link>
        </div>
      ) : (
        <div className="dx-card mt-2 divide-y divide-vk-divider overflow-hidden dark:divide-vk-dark-border">
          {events.map((e) => {
            const going = interested.has(e.id);
            return (
              <article key={e.id} className="flex gap-4 p-4 sm:p-5">
                <div
                  aria-hidden="true"
                  className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-[10px] bg-vk-highlight dark:bg-vk-dark-alt"
                >
                  <span className="text-lg font-bold leading-5 text-vk-text dark:text-vk-dark-text">
                    {e.day}
                  </span>
                  <span className="text-[11px] font-semibold text-vk-text-alt dark:text-vk-dark-muted">
                    {e.month.slice(0, 3)}
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
                    {e.title}
                  </h2>
                  <p className="mt-0.5 text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                    {e.month} {e.day} · {e.time} · {e.going + (going ? 1 : 0)} going
                  </p>
                  <p className="mt-2 text-sm leading-6 text-vk-text dark:text-vk-dark-text">
                    {e.desc}
                  </p>
                  <p className="mt-2 text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                    Hosted by{" "}
                    <Link
                      href={`/groups/${e.group_slug}`}
                      className="font-semibold text-vk-violet hover:underline"
                    >
                      {e.group}
                    </Link>
                  </p>
                  <button
                    type="button"
                    onClick={() => toggle(e.id)}
                    aria-pressed={going}
                    className={`dx-btn mt-3 ${going ? "dx-btn-secondary" : "dx-btn-primary"}`}
                  >
                    {going ? "Interested" : "I'm interested"}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <p className="mt-4 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
        Static preview. Marking interest only changes this page in your browser.
      </p>
    </div>
  );
}
