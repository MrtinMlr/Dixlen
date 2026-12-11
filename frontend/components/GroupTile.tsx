// GroupTile: the one group card, used in the directory and Discover.
// Scannable in one glance (Jakob): cover, name, privacy and member
// count, one line of description, then a single Join / Joined action
// when the caller wires one up. The whole text block is the link; the
// action sits outside it so a button never nests inside an anchor.
import Link from "next/link";
import { assetUrl } from "../lib/asset";
import { fmtK, groupMembersCount, type GroupView } from "../lib/api";
import { IconCheck, IconGlobe, IconLock } from "./icons";

export function GroupTile({
  group,
  reason,
  friendsLabel,
  onToggleJoin,
  joinBusy,
}: {
  group: GroupView;
  /** Why this group is being shown ("3 friends are members"). */
  reason?: string;
  /** Short friends line, e.g. "Neko and Tim are members". */
  friendsLabel?: string;
  /** Leave when a member. Joining links to the group page (rules first). Omit to hide the action. */
  onToggleJoin?: (group: GroupView) => void;
  joinBusy?: boolean;
}) {
  const members = groupMembersCount(group);
  const isPrivate = group.visibility !== "public";
  const social = friendsLabel ?? reason;
  return (
    <article className="dx-card flex h-full flex-col overflow-hidden">
      <Link href={`/groups/${group.slug}`} className="block min-w-0 flex-1">
        <div className="relative h-20 overflow-hidden bg-vk-violet-soft dark:bg-vk-dark-alt">
          {group.cover_url && (
            <img
              src={assetUrl(group.cover_url)}
              alt=""
              aria-hidden="true"
              className="h-full w-full object-cover"
            />
          )}
        </div>
        <div className="px-4 pb-3">
          <span className="relative -mt-6 mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-vk-violet text-lg font-bold text-white ring-4 ring-white dark:ring-vk-dark-card">
            {group.name.charAt(0)}
          </span>
          <h3 className="truncate text-base font-bold leading-6 text-vk-text hover:underline dark:text-vk-dark-text">
            {group.name}
          </h3>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
            <span className="inline-flex items-center gap-1">
              {isPrivate ? (
                <IconLock className="h-3.5 w-3.5" />
              ) : (
                <IconGlobe className="h-3.5 w-3.5" />
              )}
              {isPrivate ? "Members-only" : "Public"}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {fmtK(members)} member{members === 1 ? "" : "s"}
            </span>
            {group.tag && (
              <>
                <span aria-hidden="true">·</span>
                <span>{group.tag}</span>
              </>
            )}
          </p>
          {group.description && (
            <p className="mt-1.5 line-clamp-2 text-sm leading-5 text-vk-text-alt dark:text-vk-dark-muted">
              {group.description}
            </p>
          )}
          {social && (
            <p className="mt-2 text-[13px] font-medium text-vk-text dark:text-vk-dark-text">
              {social}
            </p>
          )}
        </div>
      </Link>
      {onToggleJoin && (
        <div className="px-4 pb-4">
          {group.is_member ? (
            <button
              type="button"
              onClick={() => onToggleJoin(group)}
              disabled={joinBusy}
              title="Leave this group"
              className="dx-btn dx-btn-secondary w-full"
            >
              <IconCheck className="h-4 w-4" />
              {joinBusy ? "Working…" : "Joined"}
            </button>
          ) : (
            // Joining starts on the group page, where the rules are
            // shown and accepted first. A tile never joins silently.
            <Link
              href={`/groups/${group.slug}`}
              className="dx-btn dx-btn-primary w-full"
            >
              Join group
            </Link>
          )}
        </div>
      )}
    </article>
  );
}
