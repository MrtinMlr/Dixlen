// BadgesTab — the profile's Badges tab.
//
// CONTRACT: the profile page imports exactly this component as
// `BadgesTab({ username })`. It shows milestone badges (earned vs
// locked, with progress) and tenure badges (membership length, 1 week
// → 1 year), grouped — never one flat list.
//
// Badge state: the demo world only knows Marina's full badge state
// (DEMO_BADGES). For anyone else, earned is derived from what the
// profile actually shows — posts, points, completed fields — and
// everything unverifiable stays locked with its requirement, never
// guessed.
import { IS_DEMO } from "../lib/demo";
import { DEMO_BADGES, demoProfile, type DemoBadge } from "../lib/demo-data";
import { badgeArt } from "../lib/demo-art";
import {
  DEMO_GROUP_TENURE,
  TENURE_STEPS,
  daysSince,
  groupNameFor,
  tenureBadgeForDays,
} from "../lib/demo-gamification";
import { BADGE_GOALS } from "./badges";

function derivedUnlocked(
  badge: DemoBadge,
  profile: {
    posts_count: number;
    points: number;
    bio: string | null;
    location: string | null;
    website: string | null;
  },
): boolean {
  if (badge.id === "profile-complete") {
    return Boolean(profile.bio && profile.location && profile.website);
  }
  const goal = BADGE_GOALS.find((g) => g.id === badge.id);
  if (goal) return goal.done({ posts_count: profile.posts_count, points: profile.points });
  return false;
}

function BadgeCard({ badge }: { badge: DemoBadge }) {
  return (
    <article
      className={`rounded-xl bg-white p-6 shadow-vk-card dark:bg-vk-dark-card ${
        badge.unlocked ? "" : "opacity-70"
      }`}
    >
      <img
        src={badgeArt(badge.id)}
        alt=""
        aria-hidden="true"
        className={`h-14 w-14 object-contain ${badge.unlocked ? "" : "opacity-60 grayscale"}`}
      />
      <h3 className="mt-4 text-base font-bold text-vk-text dark:text-vk-dark-text">
        {badge.name}
      </h3>
      <p className="mt-1 text-sm font-medium leading-6 text-vk-text-alt">
        {badge.desc}
      </p>
      {badge.unlocked ? (
        <p className="mt-3 text-xs font-bold text-vk-cyan-dark">Earned</p>
      ) : (
        <p className="mt-3 text-xs font-bold text-vk-text-alt2">
          {badge.progress ?? "Not earned yet"}
        </p>
      )}
    </article>
  );
}

export function BadgesTab({ username }: { username: string }) {
  if (!IS_DEMO) {
    return (
      <div className="rounded-xl bg-white p-6 text-center shadow-vk-card dark:bg-vk-dark-card">
        <p className="text-sm font-medium leading-6 text-vk-text-alt">
          Badges live here once the server supports them.
        </p>
      </div>
    );
  }

  let profile: ReturnType<typeof demoProfile> | null = null;
  try {
    profile = demoProfile(username);
  } catch {
    profile = null;
  }

  const isDemoUser = username === "marina";
  const milestones: DemoBadge[] = DEMO_BADGES.map((b) =>
    isDemoUser || !profile
      ? b
      : {
          ...b,
          unlocked: derivedUnlocked(b, profile),
          progress: undefined,
        },
  );
  const unlockedCount = milestones.filter((b) => b.unlocked).length;

  const memberDays = profile ? daysSince(profile.created_at) : 0;
  const currentTenure = tenureBadgeForDays(memberDays);

  // Per-group tenure is demo data we only have for Marina.
  const groupTenure = isDemoUser
    ? Object.entries(DEMO_GROUP_TENURE)
        .map(([slug, days]) => ({ slug, days, badge: tenureBadgeForDays(days) }))
        .sort((a, b) => b.days - a.days)
    : [];

  return (
    <div>
      <p className="text-sm font-medium leading-6 text-vk-text-alt">
        {unlockedCount} of {milestones.length} milestone badges unlocked
        {currentTenure
          ? ` · ${currentTenure.name} member (${memberDays} days)`
          : ""}
        . Badges are earned, never bought.
      </p>

      <h3 className="mt-6 text-lg font-bold text-vk-text dark:text-vk-dark-text">
        Milestone badges
      </h3>
      <div className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {milestones.map((b) => (
          <BadgeCard key={b.id} badge={b} />
        ))}
      </div>

      <h3 className="mt-8 text-lg font-bold text-vk-text dark:text-vk-dark-text">
        Tenure badges
      </h3>
      <p className="mt-1 text-sm font-medium leading-6 text-vk-text-alt">
        Your tenure badge grows with how long you have been a member —
        inside groups it grows with how long you have belonged to that
        group. Tenure is time, not money.
      </p>
      <div className="mt-3 space-y-3">
        {TENURE_STEPS.map((step) => {
          const earned = memberDays >= step.days;
          return (
            <article
              key={step.days}
              className={`flex items-center justify-between gap-3 rounded-xl bg-white p-4 shadow-vk-card dark:bg-vk-dark-card ${
                earned ? "" : "opacity-70"
              }`}
            >
              <div>
                <p className="text-sm font-bold text-vk-text dark:text-vk-dark-text">
                  {step.name}
                </p>
                <p className="mt-0.5 text-sm font-medium text-vk-text-alt">
                  {step.desc}
                </p>
              </div>
              <span
                className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold ${
                  earned
                    ? "bg-vk-violet/10 text-vk-violet dark:text-vk-cyan-light"
                    : "bg-vk-highlight text-vk-text-alt2 dark:bg-vk-dark-alt dark:text-vk-dark-muted"
                }`}
              >
                {earned ? "Earned" : `${step.days} days`}
              </span>
            </article>
          );
        })}
      </div>

      {groupTenure.length > 0 && (
        <>
          <h3 className="mt-8 text-lg font-bold text-vk-text dark:text-vk-dark-text">
            Tenure in groups
          </h3>
          <ul className="mt-3 space-y-3">
            {groupTenure.map((row) => (
              <li
                key={row.slug}
                className="flex items-center justify-between gap-3 rounded-xl bg-white p-4 shadow-vk-card dark:bg-vk-dark-card"
              >
                <span className="min-w-0 text-sm font-bold text-vk-text dark:text-vk-dark-text">
                  {groupNameFor(row.slug) ?? row.slug}
                </span>
                <span className="shrink-0 text-sm font-medium text-vk-text-alt">
                  {row.badge ? `${row.badge.name} · ` : ""}
                  {row.days} days
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
