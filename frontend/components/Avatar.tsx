"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { getStoredRealProfile } from "../lib/posts-api";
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
  // Strip a leading @ so "@martin" initials as "MA", not "@M".
  // Array.from keeps surrogate pairs (emoji / non-Latin scripts)
  // intact where charAt/slice would split them.
  const source = ((displayName ?? "").trim() || username.trim()).replace(/^@+/, "");
  const parts = source.split(/\s+/).filter(Boolean);
  const first = (word: string) => Array.from(word)[0] ?? "";
  const letters =
    parts.length > 1
      ? `${first(parts[0])}${first(parts[1])}`
      : Array.from(source).slice(0, 2).join("");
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
  // Global avatar refresh: when I change/remove my photo, every
  // mounted Avatar of me (feed, nav, comments, profile) adopts the
  // stored copy at once instead of waiting for its parent list to
  // refetch. Other people's avatars are untouched.
  const [ownOverride, setOwnOverride] = useState<{
    url: string | null;
    version: number;
  } | null>(null);
  useEffect(() => {
    const sync = () => {
      const me = getStoredRealProfile();
      if (me && me.username.toLowerCase() === username.toLowerCase()) {
        setOwnOverride((prev) => ({
          url: me.avatar_url,
          version: (prev?.version ?? 0) + 1,
        }));
      }
    };
    // Passive: these handlers never preventDefault, so the browser
    // never has to wait on them before scrolling/input.
    window.addEventListener("dixlen:avatar-changed", sync, { passive: true });
    window.addEventListener("dixlen:real-user", sync, { passive: true });
    return () => {
      window.removeEventListener("dixlen:avatar-changed", sync);
      window.removeEventListener("dixlen:real-user", sync);
    };
  }, [username]);
  const effectiveAvatarUrl = ownOverride ? ownOverride.url : avatarUrl;
  // A photo URL that 404s / fails to decode falls back to the
  // initials disc instead of a broken-image glyph. Keyed by src, so
  // a new URL (or an own-photo change bumping the version) retries.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const photoSrc = (() => {
    if (!effectiveAvatarUrl || !effectiveAvatarUrl.trim()) return null;
    const base = assetUrl(effectiveAvatarUrl);
    return ownOverride && ownOverride.version >= 1
      ? `${base}${base.includes("?") ? "&" : "?"}v=${ownOverride.version}`
      : base;
  })();
  const hasPhoto = Boolean(photoSrc && failedSrc !== photoSrc);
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
        className={`flex aspect-square items-center justify-center rounded-full ${ring ? "bg-vk-violet p-[2px]" : ""} ${pixelSize ? "" : s.outer}`}
      >
        {showBotDisc ? (
          <BotAvatar username={username} size={ring ? px - 4 : px} />
        ) : (
          <span className="relative block aspect-square h-full w-full overflow-hidden rounded-full bg-vk-violet-soft dark:bg-vk-dark-alt">
            {hasPhoto && photoSrc ? (
              <Image
                src={photoSrc}
                alt={`${displayName ?? username}'s profile photo`}
                fill
                sizes={`${px}px`}
                className="object-cover object-center select-none [-webkit-touch-callout:none]" draggable={false}
                unoptimized
                onError={() => setFailedSrc(photoSrc)}
              />
            ) : (
              <span
                role="img"
                aria-label={`${displayName ?? username}'s profile photo`}
                style={
                  pixelSize
                    ? { fontSize: Math.max(10, Math.round(px * 0.38)) }
                    : undefined
                }
                className={`dx-avatar-initials ${pixelSize ? "" : s.initials}`}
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
