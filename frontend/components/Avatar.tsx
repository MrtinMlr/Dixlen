import Image from "next/image";
import { assetUrl } from "../lib/asset";
import { BotAvatar } from "../lib/bot-avatar";
import { botForUsername } from "../lib/bots";

// THE avatar rule, everywhere (Martin, 2026-12-12 audit): one
// component decides what a person's circle shows, in this order —
//   1. a known AI bot's real logo asset (Claude, ChatGPT),
//   2. their uploaded photo,
//   3. a bot's initial disc (bots with no logo asset),
//   4. initials on a quiet violet tint.
// Never a stock face, never a generic person icon, and never "CL"
// initials for Claude in one list while his logo shows in another:
// call sites pass username/displayName/avatarUrl (plus isBot when
// the backend said so) and must not branch on bot-ness themselves.
// A plain circle, the shape every social app uses. The optional
// ring is a thin solid violet ring (story style), the level marker
// is a small dark badge at the bottom right, and presence is a
// small dot. No gradient, no hexagon.

export type AvatarSize = "xs" | "sm" | "md" | "lg" | "xl";

const SIZES: Record<
  AvatarSize,
  { outer: string; px: number; initials: string; badge: string; badgeText: string }
> = {
  xs: { outer: "h-6 w-6", px: 24, initials: "text-[10px]", badge: "h-[18px] min-w-[18px] px-0.5", badgeText: "text-[10px]" },
  sm: { outer: "h-11 w-11", px: 44, initials: "text-sm", badge: "h-[18px] min-w-[18px] px-0.5", badgeText: "text-[10px]" },
  md: { outer: "h-14 w-14", px: 56, initials: "text-base", badge: "h-[18px] min-w-[18px] px-0.5", badgeText: "text-[10px]" },
  lg: { outer: "h-[100px] w-[100px]", px: 100, initials: "text-3xl", badge: "h-[22px] min-w-[22px] px-1", badgeText: "text-[11px]" },
  xl: { outer: "h-[148px] w-[148px]", px: 148, initials: "text-5xl", badge: "h-7 min-w-7 px-1.5", badgeText: "text-xs" },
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
  pixelSize,
  isBot = false,
  level,
  online,
  ring = true,
}: {
  username: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  size?: AvatarSize;
  /** Exact pixel size for chrome slots (nav, top bar) off the scale. */
  pixelSize?: number;
  /** Backend said this account is a bot (known bots are detected too). */
  isBot?: boolean;
  /** Level number shown in the small badge at the bottom right. */
  level?: number | null;
  /** Presence dot: "online" green, "offline" red, "away" grey. */
  online?: "online" | "offline" | "away" | null;
  /** Thin solid violet ring around the avatar. */
  ring?: boolean;
}) {
  const s = SIZES[size];
  const px = pixelSize ?? s.px;
  const hasPhoto = Boolean(avatarUrl && avatarUrl.trim());
  const bot = botForUsername(username);
  // Logo asset beats a photo (one consistent mark for the bot);
  // a photo beats the initial disc for bots with no asset.
  const showBotDisc = Boolean(bot?.logo) || (!hasPhoto && (isBot || bot));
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
        style={pixelSize ? { width: px, height: px } : undefined}
        className={`flex items-center justify-center rounded-full ${ring ? "bg-vk-violet p-[2px]" : ""} ${pixelSize ? "" : s.outer}`}
      >
        {showBotDisc ? (
          <BotAvatar username={username} size={ring ? px - 4 : px} />
        ) : (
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
                style={
                  pixelSize
                    ? { fontSize: Math.max(10, Math.round(px * 0.38)) }
                    : undefined
                }
                className={`flex h-full w-full items-center justify-center font-semibold text-vk-violet-dark dark:text-vk-dark-muted ${pixelSize ? "" : s.initials}`}
              >
                {initialsFor(displayName, username)}
              </span>
            )}
          </span>
        )}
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
