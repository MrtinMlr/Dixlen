// Streaks have no backend yet. No sample streak counts anywhere:
// the DM badge renders nothing, and the panel says so plainly.
import { IconFlame } from "./icons";

export function FlameIcon({ className }: { className?: string }) {
  return <IconFlame className={className ?? "h-4 w-4"} />;
}

// Inline chip for a DM thread header. Streaks are not connected
// yet, so this never invents a count.
export function DmStreakBadge({
  conversationId: _conversationId,
}: {
  conversationId: string;
}) {
  return null;
}

export function Streaks() {
  return (
    <div className="dx-card px-6 py-10 text-center">
      <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
        No streaks yet
      </h2>
      <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
        Streaks are not connected yet, so no visit or message streak is being
        counted.
      </p>
    </div>
  );
}
