// GroupTile — the one group card, used everywhere (directory,
// Discover "Groups for you", search results). Pinterest's lesson:
// the card is the content — same component, same shape, everywhere.
// Cover art goes through assetUrl() so the demo subpath works.
import Link from "next/link";
import { assetUrl } from "../lib/asset";
import { groupMembersCount, type GroupView } from "../lib/api";
import { IconGlobe, IconLock } from "./icons";

export function GroupTile({
  group,
  reason,
  friendsLabel,
}: {
  group: GroupView;
  /** Why this group is being shown ("3 friends are members"). */
  reason?: string;
  /** Short friends line, e.g. "Neko and Tim are members". */
  friendsLabel?: string;
}) {
  const members = groupMembersCount(group);
  const isPrivate = group.visibility !== "public";
  return (
    <article className="overflow-hidden rounded-xl bg-white shadow-vk-card dark:bg-vk-dark-card">
      <Link href={`/groups/${group.slug}`} className="block">
        <div className="relative h-24 overflow-hidden bg-vk-highlight dark:bg-vk-dark-alt">
          <img
            src={assetUrl(group.cover_url ?? "/vk/default-cover.png")}
            alt=""
            aria-hidden="true"
            className="h-full w-full object-cover"
          />
          <span className="absolute bottom-2 left-3 flex h-11 w-11 items-center justify-center rounded-full bg-vk-violet text-lg font-bold text-white ring-2 ring-white dark:ring-vk-dark-card">
            {group.name.charAt(0)}
          </span>
          {group.tag && (
            <span className="absolute right-2 top-2 rounded-full bg-black/50 px-2.5 py-0.5 text-[11px] font-bold uppercase text-white">
              {group.tag}
            </span>
          )}
        </div>
        <div className="px-4 pb-4 pt-2">
          <h3 className="truncate text-base font-bold leading-6 text-vk-text hover:underline dark:text-vk-dark-text">
            {group.name}
          </h3>
          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs font-medium text-vk-text-alt">
            <span className="inline-flex items-center gap-1">
              {isPrivate ? (
                <IconLock className="h-3.5 w-3.5" />
              ) : (
                <IconGlobe className="h-3.5 w-3.5" />
              )}
              {isPrivate ? "Members-only" : "Public"}
            </span>
            <span>·</span>
            <span>
              {members} member{members === 1 ? "" : "s"}
            </span>
          </p>
          {group.description && (
            <p className="mt-2 line-clamp-2 text-sm font-medium leading-5 text-vk-text dark:text-vk-dark-text">
              {group.description}
            </p>
          )}
          {friendsLabel && (
            <p className="mt-2 text-xs font-semibold text-vk-cyan-dark">
              {friendsLabel}
            </p>
          )}
          {reason && !friendsLabel && (
            <p className="mt-2 text-xs font-semibold text-vk-text-alt2">
              {reason}
            </p>
          )}
        </div>
      </Link>
    </article>
  );
}
