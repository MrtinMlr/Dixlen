// Quests: XP/quests have no backend yet. Honest empty state, no
// sample quests or rewards.
export function Quests() {
  return (
    <div className="dx-card px-6 py-10 text-center">
      <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
        No quests yet
      </h2>
      <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
        Quests are not connected yet, so there is nothing to complete here.
      </p>
    </div>
  );
}
