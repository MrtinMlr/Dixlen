// GroupHeader: plain header for a real group/channel. Groups are
// conversations in Messages; there is no public group page, cover,
// rules screening or join flow yet, so none is faked here.
import Link from "next/link";
import { ChannelKindIcon, channelKindLabel } from "./ChannelRow";

export function GroupHeader({
  title,
  kind = "group",
  memberCount,
  conversationId,
}: {
  title: string;
  kind?: "group" | "channel" | string;
  memberCount?: number | null;
  conversationId?: string;
}) {
  return (
    <header className="dx-card flex flex-wrap items-center gap-4 px-5 py-5">
      <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-vk-violet-soft text-vk-violet-ink dark:bg-vk-violet/15 dark:text-vk-cyan-light">
        <ChannelKindIcon kind={kind} className="h-7 w-7" />
      </span>
      <div className="min-w-0 flex-1 basis-48">
        <h1 className="truncate text-xl font-bold text-vk-text dark:text-vk-dark-text">
          {title}
        </h1>
        <p className="mt-0.5 text-sm text-vk-text-alt dark:text-vk-dark-muted">
          {channelKindLabel(kind)}
          {memberCount
            ? ` · ${memberCount} member${memberCount === 1 ? "" : "s"}`
            : ""}
        </p>
      </div>
      {conversationId && (
        <Link
          href={`/messages/thread?id=${encodeURIComponent(conversationId)}`}
          className="dx-btn dx-btn-primary shrink-0"
        >
          Open in Messages
        </Link>
      )}
    </header>
  );
}
