// ChannelRow: one real group/channel conversation row, linking
// into Messages where the conversation lives. No sample channels.
import Link from "next/link";
import { IconForum, IconUsers } from "./icons";

export type ChannelKind = "group" | "channel";

export function ChannelKindIcon({
  kind,
  className = "h-4 w-4",
}: {
  kind: ChannelKind | string;
  className?: string;
}) {
  return kind === "channel" ? (
    <IconForum className={className} />
  ) : (
    <IconUsers className={className} />
  );
}

export function channelKindLabel(kind: ChannelKind | string): string {
  return kind === "channel" ? "Channel" : "Group";
}

export function ChannelRow({
  title,
  kind,
  href,
  memberCount,
  unread = 0,
}: {
  title: string;
  kind: ChannelKind | string;
  href: string;
  memberCount?: number | null;
  unread?: number;
}) {
  return (
    <Link
      href={href}
      className="flex min-h-11 items-center gap-3 px-4 py-3 transition-colors hover:bg-vk-highlight/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-vk-violet dark:hover:bg-vk-dark-alt/60"
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-vk-violet-soft text-vk-violet-ink dark:bg-vk-violet/15 dark:text-vk-cyan-light">
        <ChannelKindIcon kind={kind} className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
          {title}
        </span>
        <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
          {channelKindLabel(kind)}
          {memberCount
            ? ` · ${memberCount} member${memberCount === 1 ? "" : "s"}`
            : ""}
        </span>
      </span>
      {unread > 0 && (
        <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-vk-red px-1.5 text-[11px] font-bold leading-none text-white">
          {unread > 99 ? "99+" : unread}
        </span>
      )}
    </Link>
  );
}
