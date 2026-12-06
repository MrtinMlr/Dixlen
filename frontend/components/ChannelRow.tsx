// ChannelRow — one row of a group's channel list (Discord's model:
// the channel list replaces the global nav inside a group).
// Kinds: announcements (admins only), text, forum (threaded topics),
// voice (UI-only demo preview — no live call).
import type { GroupChannel, GroupChannelKind } from "../lib/demo-groups";
import {
  IconForum,
  IconHeadphones,
  IconLock,
  IconMessage,
  IconPin,
} from "./icons";

export function ChannelKindIcon({
  kind,
  className = "h-4 w-4",
}: {
  kind: GroupChannelKind;
  className?: string;
}) {
  switch (kind) {
    case "announcements":
      return <IconPin className={className} />;
    case "forum":
      return <IconForum className={className} />;
    case "voice":
      return <IconHeadphones className={className} />;
    default:
      return <IconMessage className={className} />;
  }
}

export function channelKindLabel(kind: GroupChannelKind): string {
  switch (kind) {
    case "announcements":
      return "Announcements";
    case "forum":
      return "Forum";
    case "voice":
      return "Voice room";
    default:
      return "Text channel";
  }
}

export function ChannelRow({
  channel,
  active,
  unread,
  onSelect,
}: {
  channel: GroupChannel;
  active?: boolean;
  unread?: number;
  onSelect?: (channel: GroupChannel) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect?.(channel)}
      aria-current={active ? "true" : undefined}
      title={channel.description}
      className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm font-semibold transition-colors ${
        active
          ? "bg-vk-violet/10 text-vk-violet dark:bg-vk-violet/20 dark:text-vk-cyan-light"
          : "text-vk-text-alt hover:bg-vk-highlight hover:text-vk-text dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt dark:hover:text-vk-dark-text"
      }`}
    >
      <span className="shrink-0">
        <ChannelKindIcon kind={channel.kind} />
      </span>
      <span className="min-w-0 flex-1 truncate">{channel.name}</span>
      {channel.locked && (
        <span title="Members only" className="shrink-0">
          <IconLock className="h-3.5 w-3.5" />
        </span>
      )}
      {channel.slowModeSeconds > 0 && (
        <span
          title={`Slow mode: one message every ${channel.slowModeSeconds}s`}
          className="shrink-0 rounded-full bg-vk-highlight px-1.5 py-0.5 text-[10px] font-bold text-vk-text-alt2 dark:bg-vk-dark-alt"
        >
          {channel.slowModeSeconds}s
        </span>
      )}
      {channel.kind === "voice" && (channel.inVoice ?? 0) > 0 && (
        <span className="shrink-0 rounded-full bg-vk-online/15 px-1.5 py-0.5 text-[10px] font-bold text-green-700 dark:text-green-400">
          {channel.inVoice} in voice
        </span>
      )}
      {channel.kind === "forum" && (channel.topicCount ?? 0) > 0 && (
        <span className="shrink-0 rounded-full bg-vk-highlight px-1.5 py-0.5 text-[10px] font-bold text-vk-text-alt2 dark:bg-vk-dark-alt">
          {channel.topicCount} topic{channel.topicCount === 1 ? "" : "s"}
        </span>
      )}
      {unread !== undefined && unread > 0 && (
        <span className="flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-vk-red px-1 text-[10px] font-bold text-white">
          {unread}
        </span>
      )}
    </button>
  );
}
