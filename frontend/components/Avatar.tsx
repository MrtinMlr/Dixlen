import Image from "next/image";
import { assetUrl } from "../lib/asset";

// Dixlen avatar: a plain CIRCLE (Instagram-style — Martin, 2026-12-05:
// all avatars are circles now, no more hexagon/diamond anywhere), with
// an optional gradient ring (#615DFA→#23D2E2), a dark CIRCULAR rank
// badge at the bottom-right and a 12px online dot at the top-left.
// No photo → the template's default-avatar.jpg, never gradient
// initials.

export type AvatarSize = "sm" | "md" | "lg" | "xl";

// Outer (incl. ring), inner image, badge circle, badge text.
const SIZES: Record<
  AvatarSize,
  { outer: string; inner: string; badge: string; badgeText: string }
> = {
  sm: {
    outer: "h-11 w-11",
    inner: "h-[36px] w-[36px]",
    badge: "h-[22px] w-[22px]",
    badgeText: "text-[10px]",
  },
  md: {
    outer: "h-14 w-14",
    inner: "h-11 w-11",
    badge: "h-[22px] w-[22px]",
    badgeText: "text-[10px]",
  },
  lg: {
    outer: "h-[100px] w-[100px]",
    inner: "h-[92px] w-[92px]",
    badge: "h-7 w-7",
    badgeText: "text-xs",
  },
  xl: {
    outer: "h-[148px] w-[148px]",
    inner: "h-[140px] w-[140px]",
    badge: "h-10 w-10",
    badgeText: "text-base",
  },
};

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
  /** Level number shown in the dark circular badge (bottom-right). */
  level?: number | null;
  /** Online dot (top-left): "online" green, "offline" red, "away" grey. */
  online?: "online" | "offline" | "away" | null;
  /** Gradient ring around the avatar. */
  ring?: boolean;
}) {
  const s = SIZES[size];
  // Fallback goes through assetUrl() so the demo (basePath /Dixlen)
  // requests it under the subpath; avatarUrl values already carry the
  // prefix from their source (demo-data / API), and assetUrl() leaves
  // already-prefixed and absolute URLs untouched.
  const src = assetUrl(avatarUrl ?? "/vk/default-avatar.jpg");
  const dotColor =
    online === "online"
      ? "bg-vk-online"
      : online === "offline"
        ? "bg-vk-error"
        : online === "away"
          ? "bg-vk-text-alt2"
          : null;

  const img = (
    <Image
      src={src}
      alt={displayName ?? username}
      fill
      sizes="164px"
      className="object-cover"
      unoptimized
    />
  );

  const dot = dotColor && (
    <span
      className={`absolute left-[-2px] top-[3px] h-3 w-3 rounded-full border-[3px] border-white dark:border-vk-dark-card ${dotColor}`}
    />
  );

  const badge =
    level !== null &&
    level !== undefined && (
      <span
        className={`absolute -bottom-1 -right-1 flex items-center justify-center rounded-full bg-white p-[2px] dark:bg-vk-dark-card ${s.badge}`}
      >
        <span
          className={`flex h-full w-full items-center justify-center rounded-full bg-vk-violet-dark font-bold text-white ${s.badgeText}`}
        >
          {level}
        </span>
      </span>
    );

  return (
    <span className="relative inline-block shrink-0">
      <span
        className={`flex items-center justify-center rounded-full ${
          ring ? "bg-gradient-to-br from-vk-violet to-vk-cyan p-1" : ""
        } ${s.outer}`}
      >
        <span
          className={`relative block overflow-hidden rounded-full ${s.inner}`}
        >
          {img}
        </span>
      </span>
      {dot}
      {badge}
    </span>
  );
}
