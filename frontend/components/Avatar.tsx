import Image from "next/image";

// Vikinger hexagon avatar: pointy-top hexagon (h/w = 1.1) with an optional
// gradient progress ring, a dark level badge (bottom-right) and an online
// dot (top-left). The image/initials sit inside the hex.

const GRADIENTS = [
  "from-violet-500 to-fuchsia-500",
  "from-sky-500 to-emerald-500",
  "from-amber-500 to-rose-500",
  "from-indigo-500 to-cyan-500",
  "from-rose-500 to-orange-500",
  "from-emerald-500 to-teal-500",
];

function gradientFor(key: string): string {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return GRADIENTS[h % GRADIENTS.length];
}

export type AvatarSize = "sm" | "md" | "lg" | "xl";

// Outer hex (w x h), inner image hex, badge hex, dot size.
const SIZES: Record<
  AvatarSize,
  { outer: string; inner: string; badge: string; badgeInner: string; dot: string; text: string; badgeText: string }
> = {
  sm: {
    outer: "h-11 w-10",
    inner: "h-[36px] w-[32px]",
    badge: "h-8 w-7",
    badgeInner: "h-[26px] w-[22px]",
    dot: "h-3 w-3",
    text: "text-xs",
    badgeText: "text-[11px]",
  },
  md: {
    outer: "h-14 w-[50px]",
    inner: "h-11 w-10",
    badge: "h-8 w-7",
    badgeInner: "h-[26px] w-[22px]",
    dot: "h-3 w-3",
    text: "text-sm",
    badgeText: "text-[11px]",
  },
  lg: {
    outer: "h-[110px] w-[100px]",
    inner: "h-[92px] w-[84px]",
    badge: "h-8 w-7",
    badgeInner: "h-[26px] w-[22px]",
    dot: "h-3.5 w-3.5",
    text: "text-xl",
    badgeText: "text-xs",
  },
  xl: {
    outer: "h-[164px] w-[148px]",
    inner: "h-[136px] w-[124px]",
    badge: "h-8 w-7",
    badgeInner: "h-[26px] w-[22px]",
    dot: "h-4 w-4",
    text: "text-3xl",
    badgeText: "text-xs",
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
  /** Level number shown in the dark hex badge (bottom-right). */
  level?: number | null;
  /** Online dot (top-left): "online" green, "offline" red, "away" grey. */
  online?: "online" | "offline" | "away" | null;
  /** Gradient progress ring around the hex. */
  ring?: boolean;
}) {
  const s = SIZES[size];
  const initials = (displayName ?? username).slice(0, 2).toUpperCase();
  const dotColor =
    online === "online"
      ? "bg-vk-online"
      : online === "offline"
        ? "bg-vk-error"
        : online === "away"
          ? "bg-vk-text-alt2"
          : null;

  const inner = avatarUrl ? (
    <span className={`hex-clip relative block overflow-hidden ${s.inner}`}>
      <Image
        src={avatarUrl}
        alt={displayName ?? username}
        fill
        sizes="164px"
        className="object-cover"
        unoptimized
      />
    </span>
  ) : (
    <span
      className={`hex-clip flex items-center justify-center bg-gradient-to-br font-bold text-white ${gradientFor(username)} ${s.inner} ${s.text}`}
      aria-label={displayName ?? username}
    >
      {initials}
    </span>
  );

  return (
    <span className="relative inline-block shrink-0">
      {ring ? (
        <span
          className={`hex-clip flex items-center justify-center bg-gradient-to-br from-vk-violet to-vk-cyan-light p-1 ${s.outer}`}
        >
          {inner}
        </span>
      ) : (
        inner
      )}
      {dotColor && (
        <span
          className={`absolute left-0 top-0 rounded-full border-[3px] border-white dark:border-vk-dark-card ${dotColor} ${s.dot}`}
        />
      )}
      {level !== null && level !== undefined && (
        <span
          className={`hex-clip absolute -bottom-1 -right-1 flex items-center justify-center bg-white dark:bg-vk-dark-card ${s.badge}`}
        >
          <span
            className={`hex-clip flex items-center justify-center bg-vk-violet-dark font-bold text-white ${s.badgeInner} ${s.badgeText}`}
          >
            {level}
          </span>
        </span>
      )}
    </span>
  );
}
