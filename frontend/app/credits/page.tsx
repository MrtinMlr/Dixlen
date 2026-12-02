// Credits — demo-only section (see marketplace/page.tsx). The points
// wallet: balance, how points are earned, and the recent ledger.
"use client";

import { useAuth } from "../../lib/auth";
import { IS_DEMO } from "../../lib/demo";
import { DEMO_CREDIT_LEDGER } from "../../lib/demo-data";
import { creditArt } from "../../lib/demo-art";
import { NotOpenYet, PageBanner } from "../../components/DemoSections";

const EARN_RULES = [
  { action: "Create a post", points: 10 },
  { action: "Leave a comment", points: 5 },
  { action: "React to a post", points: 1 },
  { action: "Finish a quest", points: "10–50" },
  { action: "Complete your profile", points: 20 },
];

export default function CreditsPage() {
  const { user } = useAuth();

  if (!IS_DEMO) {
    return (
      <NotOpenYet
        title="Credits aren't open yet"
        text="The points wallet needs the live server. This page is part of the demo preview."
      />
    );
  }

  const balance = user?.points ?? 0;

  return (
    <div>
      <PageBanner
        title="Credits"
        subtitle="Your points, what you earned them for, and how to earn more."
      />

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className="space-y-4">
          <article className="relative overflow-hidden rounded-xl bg-vk-violet p-7 text-white shadow-vk-card">
            <img
              src={creditArt()}
              alt=""
              aria-hidden="true"
              className="absolute -right-2 -top-2 h-24 w-24 object-contain opacity-40"
            />
            <h2 className="relative text-sm font-bold text-white/80">Your balance</h2>
            <p className="relative mt-1 text-5xl font-black tabular-nums">{balance}</p>
            <p className="relative mt-2 text-sm font-semibold text-white/80">
              points · worth nothing yet, worth everything later
            </p>
          </article>

          <article className="rounded-xl bg-white p-7 shadow-vk-card dark:bg-vk-dark-card">
            <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
              Recent activity
            </h2>
            <ul className="mt-4 divide-y divide-vk-divider dark:divide-vk-dark-border">
              {DEMO_CREDIT_LEDGER.map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <span>
                    <span className="block text-sm font-bold text-vk-text dark:text-vk-dark-text">
                      {e.label}
                    </span>
                    <span className="block text-xs font-medium text-vk-text-alt">
                      {new Date(e.created_at).toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </span>
                  </span>
                  <span
                    className={`text-sm font-black tabular-nums ${e.points >= 0 ? "text-vk-cyan-dark" : "text-vk-red"}`}
                  >
                    {e.points >= 0 ? "+" : ""}
                    {e.points}
                  </span>
                </li>
              ))}
            </ul>
          </article>
        </section>

        <aside className="h-fit rounded-xl bg-white p-7 shadow-vk-card dark:bg-vk-dark-card">
          <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
            How to earn points
          </h2>
          <ul className="mt-4 space-y-3">
            {EARN_RULES.map((r) => (
              <li key={r.action} className="flex items-center justify-between gap-3 text-sm font-medium text-vk-text-alt">
                <span>{r.action}</span>
                <span className="font-bold text-vk-violet dark:text-vk-cyan-light">
                  +{r.points}
                </span>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}
