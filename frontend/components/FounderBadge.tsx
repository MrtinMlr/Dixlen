"use client";

// Founder mark (Martin, 2026-12-18): no "Founder" label any more.
// Next to @mart1n's name sits the blue verified tick, then the
// small Dixlen logo; tapping the logo opens the official Dixlen
// page (@dixlen), like the organisation mark beside a name on X.
// Username comparison is case-insensitive, like every other
// username check in the app.
import { useRouter } from "next/navigation";
import { profileHref } from "../lib/profile-link";
import { DixlenLogo } from "./DixlenLogo";
import { IconVerified } from "./icons";

export function isFounder(username: string | null | undefined): boolean {
  return (username ?? "").trim().replace(/^@/, "").toLowerCase() === "mart1n";
}

export function FounderBadge({
  username,
}: {
  username: string | null | undefined;
}) {
  const router = useRouter();
  if (!isFounder(username)) return null;
  const openOfficial = (event: React.SyntheticEvent) => {
    // The badge can sit inside a profile link (search rows): the
    // logo must win over the row's own destination.
    event.preventDefault();
    event.stopPropagation();
    router.push(profileHref("dixlen"));
  };
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      <IconVerified className="h-[18px] w-[18px] shrink-0" />
      <span
        role="link"
        tabIndex={0}
        title="Dixlen"
        aria-label="Open the official Dixlen page"
        onClick={openOfficial}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") openOfficial(event);
        }}
        className="inline-flex shrink-0 cursor-pointer items-center rounded-[5px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet"
      >
        <DixlenLogo className="h-[18px] w-[18px]" />
      </span>
    </span>
  );
}
