// Events — demo-only section (see marketplace/page.tsx). A December
// 2026 calendar (Dec 1, 2026 is a Tuesday) with the demo events marked,
// and the event list below it.
"use client";

import Link from "next/link";
import { useState } from "react";
import { IS_DEMO } from "../../lib/demo";
import { DEMO_EVENTS } from "../../lib/demo-data";
import { NotOpenYet, PageBanner } from "../../components/DemoSections";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const FIRST_WEEKDAY = 2; // Dec 1, 2026 is a Tuesday
const DAYS_IN_MONTH = 31;

export default function EventsPage() {
  const [selected, setSelected] = useState<number | null>(null);

  if (!IS_DEMO) {
    return (
      <NotOpenYet
        title="Events aren't open yet"
        text="Events need the live server. This page is part of the demo preview."
      />
    );
  }

  const byDay = new Map<number, typeof DEMO_EVENTS>();
  for (const e of DEMO_EVENTS) {
    const list = byDay.get(e.day) ?? [];
    list.push(e);
    byDay.set(e.day, list);
  }

  const shown = selected
    ? DEMO_EVENTS.filter((e) => e.day === selected)
    : DEMO_EVENTS;

  const cells: (number | null)[] = [
    ...Array<null>(FIRST_WEEKDAY).fill(null),
    ...Array.from({ length: DAYS_IN_MONTH }, (_, i) => i + 1),
  ];

  return (
    <div>
      <PageBanner
        title="Events"
        subtitle="December 2026. Pick a day to see what's on, or browse everything below."
      />

      <section className="mt-4 rounded-xl bg-white p-7 shadow-vk-card dark:bg-vk-dark-card">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
            December 2026
          </h2>
          {selected && (
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="text-sm font-semibold text-vk-cyan-dark hover:underline"
            >
              Show all
            </button>
          )}
        </div>
        <div className="mt-4 grid grid-cols-7 gap-1 text-center">
          {DAYS.map((d) => (
            <span
              key={d}
              className="py-1 text-xs font-bold uppercase tracking-wide text-vk-text-alt2"
            >
              {d}
            </span>
          ))}
          {cells.map((day, i) => {
            if (day === null)
              return <span key={`blank-${i}`} aria-hidden="true" />;
            const events = byDay.get(day) ?? [];
            const isSelected = selected === day;
            return (
              <button
                key={day}
                type="button"
                onClick={() => setSelected(day)}
                aria-label={`December ${day}${events.length ? `, ${events.length} event${events.length === 1 ? "" : "s"}` : ""}`}
                className={`flex min-h-11 flex-col items-center justify-center rounded-lg text-sm font-bold transition-colors ${
                  isSelected
                    ? "bg-vk-violet text-white"
                    : events.length
                      ? "bg-vk-violet/10 text-vk-violet hover:bg-vk-violet/20 dark:text-vk-cyan-light"
                      : "text-vk-text hover:bg-vk-highlight dark:text-vk-dark-text"
                }`}
              >
                {day}
                {events.length > 0 && (
                  <span
                    aria-hidden="true"
                    className={`mt-0.5 h-1.5 w-1.5 rounded-full ${isSelected ? "bg-white" : "bg-vk-cyan"}`}
                  />
                )}
              </button>
            );
          })}
        </div>
      </section>

      <div className="mt-4 space-y-4">
        {shown.map((e) => (
          <article
            key={e.id}
            className="rounded-xl bg-white p-6 shadow-vk-card dark:bg-vk-dark-card"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
                  {e.title}
                </h2>
                <p className="mt-1 text-sm font-medium text-vk-text-alt">
                  {e.month} {e.day}
                  {" · "}
                  {e.time}
                  {" · "}
                  {e.group}
                </p>
              </div>
              <span className="rounded-full bg-vk-violet/10 px-3 py-1.5 text-sm font-bold text-vk-violet dark:text-vk-cyan-light">
                {e.going} going
              </span>
            </div>
            <p className="mt-3 text-sm font-medium leading-6 text-vk-text dark:text-vk-dark-text">
              {e.desc}
            </p>
            <p className="mt-3 text-sm font-medium text-vk-text-alt">
              Hosted by{" "}
              <Link
                href={`/messages/group-${e.group_slug}`}
                className="font-semibold text-vk-cyan-dark hover:underline"
              >
                {e.group}
              </Link>
            </p>
          </article>
        ))}
      </div>
    </div>
  );
}
