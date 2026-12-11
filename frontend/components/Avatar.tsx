import Image from "next/image";
import { assetUrl } from "../lib/asset";

// Dixlen avatar: a plain circle, the shape every social app uses.
// No photo means initials on a quiet violet tint, never a stock
// face. The optional ring is a thin solid violet ring (story style),
// the level marker is a small dark badge at the bottom right, and
// presence is a small dot. No gradient, no hexagon.

export type AvatarSize = "sm" | "md" | "lg" | "xl";

const SIZES: Record<
  AvatarSize,
  { outer: string; initials: string; badge: string; badgeText: string }
> = {
  sm: { outer: "h-11 w-11", initials: "text-sm", badge: "h-[18px] min-w-[18px] px-0.5", badgeText: "text-[10px]" },
  md: { outer: "h-14 w-14", initials: "text-base", badge: "h-[18px] min-w-[18px] px-0.5", badgeText: "text-[10px]" },
  lg: { outer: "h-[100px] w-[100px]", initials: "text-3xl", badge: "h-[22px] min-w-[22px] px-1", badgeText: "text-[11px]" },
  xl: { outer: "h-[148px] w-[148px]", initials: "text-5xl", badge: "h-7 min-w-7 px-1.5", badgeText: "text-xs" },
};

function initialsFor(displayName: string | null | undefined, username: string) {
  const source = (displayName ?? "").trim() || username.trim();
  const parts = source.split(/\s+/).filter(Boolean);
  const letters =
    parts.length > 1 ? `${parts[0].charAt(0)}${parts[1].charAt(0)}` : source.slice(0, 2);
  return letters.toUpperCase() || "?";
}

export function Avatar({
  username,
  displayName,
  avatarUrl,
  size = "md",
  level,
  online,
  ring = true,
}: {
  username: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  size?: AvatarSize;
  /** Level number shown in the small badge at the bottom right. */
  level?: number | null;
  /** Presence dot: "online" green, "offline" red, "away" grey. */
  online?: "online" | "offline" | "away" | null;
  /** Thin solid violet ring around the avatar. */
  ring?: boolean;
}) {
  const s = SIZES[size];
  const hasPhoto = Boolean(avatarUrl && avatarUrl.trim());
  const dotColor =
    online === "online"
      ? "bg-vk-online"
      : online === "offline"
        ? "bg-vk-error"
        : online === "away"
          ? "bg-vk-text-alt2"
          : null;
  const hasLevel = level !== null && level !== undefined;

  return (
    <span className="relative inline-block shrink-0">
      <span
        className={`flex items-center justify-center rounded-full ${ring ? "bg-vk-violet p-[2px]" : ""} ${s.outer}`}
      >
        <span className="relative block h-full w-full overflow-hidden rounded-full bg-vk-violet-soft dark:bg-vk-dark-alt">
          {hasPhoto ? (
            <Image
              src={assetUrl(avatarUrl as string)}
              alt={displayName ?? username}
              fill
              sizes="164px"
              className="object-cover"
              unoptimized
            />
          ) : (
            <span
              role="img"
              aria-label={displayName ?? username}
              className={`flex h-full w-full items-center justify-center font-semibold text-vk-violet-dark dark:text-vk-dark-muted ${s.initials}`}
            >
              {initialsFor(displayName, username)}
            </span>
          )}
        </span>
      </span>
      {dotColor && (
        <span
          aria-hidden="true"
          className={`absolute bottom-0 h-3 w-3 rounded-full border-2 border-white dark:border-vk-dark-card ${hasLevel ? "left-0" : "right-0"} ${dotColor}`}
        />
      )}
      {hasLevel && (
        <span
          aria-label={`Level ${level}`}
          className={`absolute -bottom-0.5 -right-0.5 flex items-center justify-center rounded-full border-2 border-white bg-vk-violet-dark font-bold text-white dark:border-vk-dark-card ${s.badge} ${s.badgeText}`}
        >
          {level}
        </span>
      )}
    </span>
  );
}
