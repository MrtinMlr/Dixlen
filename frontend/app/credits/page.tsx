// Credits, demo-only section (see marketplace/page.tsx). The points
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
  { action: "Finish a quest", points: "10 to 50" },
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
    <div className="mx-auto max-w-[880px]">
      <PageBanner
        title="Credits"
        subtitle="Your points and where they came from."
      />

      <div className="mt-2 grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="space-y-4">
          <article className="dx-card flex items-center gap-4 p-5 sm:p-6">
            <img src={creditArt()} alt="" aria-hidden="true" className="h-12 w-12 shrink-0 object-contain" />
            <div>
              <h2 className="text-sm font-semibold text-vk-text-alt dark:text-vk-dark-muted">Your balance</h2>
              <p className="mt-0.5 text-[28px] font-bold leading-8 tabular-nums text-vk-text dark:text-vk-dark-text">
                {balance} <span className="text-base font-semibold text-vk-text-alt dark:text-vk-dark-muted">points</span>
              </p>
              <p className="mt-1 text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                Points are not money and cannot be bought or spent yet.
              </p>
            </div>
          </article>

          <article className="dx-card p-5 sm:p-6">
            <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
              Recent activity
            </h2>
            <ul className="mt-4 divide-y divide-vk-divider dark:divide-vk-dark-border">
              {DEMO_CREDIT_LEDGER.map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <span>
                    <span className="block text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                      {e.label}
                    </span>
                    <span className="block text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                      {new Date(e.created_at).toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </span>
                  </span>
                  <span
                    className={`text-sm font-bold tabular-nums ${e.points >= 0 ? "text-vk-text dark:text-vk-dark-text" : "text-vk-red"}`}
                  >
                    {e.points >= 0 ? "+" : ""}
                    {e.points}
                  </span>
                </li>
              ))}
            </ul>
          </article>
        </section>

        <aside className="dx-card h-fit p-5 sm:p-6">
          <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
            How to earn points
          </h2>
          <ul className="mt-4 space-y-3">
            {EARN_RULES.map((r) => (
              <li key={r.action} className="flex items-center justify-between gap-3 text-sm text-vk-text-alt dark:text-vk-dark-muted">
                <span>{r.action}</span>
                <span className="font-semibold tabular-nums text-vk-text dark:text-vk-dark-text">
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
