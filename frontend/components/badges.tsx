import { IconComment, IconPen } from "./icons";

// The badge goals live here so the feed, the profile page and the
// members directory all show the same badges with the same rules.
// (They were copy-pasted in three places before; the copies drifted.)

export type BadgeGoalInput = { posts_count: number; points: number };

export const BADGE_GOALS = [
  {
    name: "First Post",
    desc: "Publish your first post",
    icon: <IconPen className="h-5 w-5" />,
    done: (p: BadgeGoalInput) => p.posts_count >= 1,
  },
  {
    name: "Century Club",
    desc: "Reach 100 points",
    icon: <span className="text-sm font-bold">100</span>,
    done: (p: BadgeGoalInput) => p.points >= 100,
  },
  {
    name: "Conversation Starter",
    desc: "Write 10 comments",
    icon: <IconComment className="h-5 w-5" />,
    done: () => false,
  },
];

export function FeaturedBadges({
  postsCount,
  points,
}: {
  postsCount: number;
  points: number;
}) {
  const unlocked = BADGE_GOALS.filter((b) =>
    b.done({ posts_count: postsCount, points }),
  ).length;
  return (
    <section className="rounded-xl bg-white p-7 shadow-vk-card dark:bg-vk-dark-card">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
          Featured Badges
        </h2>
        <span className="shrink-0 text-xs font-bold tabular-nums text-vk-text-alt2">
          {unlocked}/{BADGE_GOALS.length} unlocked
        </span>
      </div>
      <ul className="mt-4 space-y-3">
        {BADGE_GOALS.map((b) => {
          const done = b.done({ posts_count: postsCount, points });
          return (
            <li key={b.name} className="flex items-center gap-3">
              <span
                title={`${b.name} — ${b.desc}`}
                className={`hex-clip flex h-11 w-10 shrink-0 items-center justify-center ${
                  done
                    ? "bg-amber-400 text-white"
                    : "bg-vk-hover text-vk-text-alt2 opacity-60 grayscale dark:bg-vk-dark-alt"
                }`}
              >
                {b.icon}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-bold text-vk-text dark:text-vk-dark-text">
                  {b.name}
                </span>
                <span className="block truncate text-xs font-medium text-vk-text-alt">
                  {b.desc}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
