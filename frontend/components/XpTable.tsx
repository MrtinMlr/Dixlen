// XpTable — the XP table published in-app. What earns XP, what
// never does, and which privileges each level unlocks. Levels unlock
// privileges, never power over other people, and they are never sold.
import Link from "next/link";
import { LEVEL_PRIVILEGES, XP_NO_EARNS, XP_TABLE } from "../lib/demo-gamification";

export function XpTable() {
  return (
    <div className="space-y-4">
      <section className="rounded-xl bg-white p-6 shadow-vk-card dark:bg-vk-dark-card">
        <h3 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
          What earns XP
        </h3>
        <p className="mt-1 text-sm font-medium leading-6 text-vk-text-alt">
          XP rewards what you do for the community, not how popular you
          are.
        </p>
        <ul className="mt-4 space-y-4">
          {XP_TABLE.map((rule) => (
            <li
              key={rule.action}
              className="flex items-start justify-between gap-3 border-b border-vk-divider pb-4 last:border-0 last:pb-0 dark:border-vk-dark-border"
            >
              <div className="min-w-0">
                <p className="text-sm font-bold text-vk-text dark:text-vk-dark-text">
                  {rule.action}
                </p>
                <p className="mt-0.5 text-sm font-medium leading-6 text-vk-text-alt">
                  {rule.how}
                </p>
              </div>
              <span className="shrink-0 rounded-full bg-vk-violet/10 px-3 py-1.5 text-sm font-bold text-vk-violet dark:text-vk-cyan-light">
                {rule.xp} XP
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-xl bg-white p-6 shadow-vk-card dark:bg-vk-dark-card">
        <h3 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
          What never earns XP
        </h3>
        <ul className="mt-4 space-y-3">
          {XP_NO_EARNS.map((row) => (
            <li key={row.action} className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-bold text-vk-text dark:text-vk-dark-text">
                  {row.action}
                </p>
                <p className="mt-0.5 text-sm font-medium leading-6 text-vk-text-alt">
                  {row.why}
                </p>
              </div>
              <span className="shrink-0 rounded-full bg-vk-highlight px-3 py-1.5 text-xs font-bold text-vk-text-alt2 dark:bg-vk-dark-alt dark:text-vk-dark-muted">
                No XP
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-xl bg-white p-6 shadow-vk-card dark:bg-vk-dark-card">
        <h3 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
          Levels unlock privileges, not power
        </h3>
        <p className="mt-1 text-sm font-medium leading-6 text-vk-text-alt">
          A higher level opens things you can do, never things you can do{" "}
          <em>to</em> other people. Levels are earned only, and they are
          never for sale.
        </p>
        <ol className="mt-4 space-y-4">
          {LEVEL_PRIVILEGES.map((level) => (
            <li
              key={level.level}
              className="flex items-start gap-4 border-b border-vk-divider pb-4 last:border-0 last:pb-0 dark:border-vk-dark-border"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-vk-violet text-sm font-black text-white">
                {level.level}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-bold text-vk-text dark:text-vk-dark-text">
                  {level.rankName}
                  <span className="ml-2 text-xs font-bold text-vk-text-alt2">
                    {level.minPoints}+ XP
                  </span>
                </p>
                <ul className="mt-1 space-y-0.5">
                  {level.privileges.map((p) => (
                    <li
                      key={p}
                      className="text-sm font-medium leading-6 text-vk-text-alt"
                    >
                      {p}
                    </li>
                  ))}
                </ul>
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-4 text-sm font-medium leading-6 text-vk-text-alt">
          Your XP lives on your profile. It is not shown on the feed.{" "}
          <Link href="/ranks" className="font-semibold text-vk-violet hover:underline dark:text-vk-cyan-light">
            See the rank ladder
          </Link>
        </p>
      </section>
    </div>
  );
}
