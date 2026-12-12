// GroupLeaderboard: XP/leaderboards have no backend yet. Honest
// empty state, no sample contributors or points.
export function GroupLeaderboard({
  groupSlug: _groupSlug,
}: {
  groupSlug: string;
}) {
  return (
    <div className="dx-card p-6">
      <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
        Top contributors this week
      </h2>
      <p className="mt-2 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
        Leaderboards are not connected yet, so there is no ranking to show.
      </p>
    </div>
  );
}
