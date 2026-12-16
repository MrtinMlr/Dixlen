"use client";

// Founder badge: @mart1n built Dixlen. Shown next to the username
// on post headers, profiles and search rows. Username comparison is
// case-insensitive, like every other username check in the app.
import { IconCrown } from "./icons";

export function isFounder(username: string | null | undefined): boolean {
  return (username ?? "").trim().replace(/^@/, "").toLowerCase() === "mart1n";
}

export function FounderBadge({
  username,
}: {
  username: string | null | undefined;
}) {
  if (!isFounder(username)) return null;
  return (
    <span
      title="Founder of Dixlen"
      aria-label="Founder of Dixlen"
      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-vk-violet-soft px-2 py-0.5 text-[11px] font-bold leading-4 text-vk-violet-ink dark:bg-vk-violet/20 dark:text-vk-violet-light"
    >
      <IconCrown className="h-3.5 w-3.5" />
      Founder
    </span>
  );
}
