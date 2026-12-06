// GroupHeader — the group's cover + identity block. Shows what a
// visitor needs before joining: what the group is, who can see it,
// how you get in, and the rules count. Visibility is stated here,
// never assumed — group posts are never public-by-default to
// non-members.
"use client";

import Link from "next/link";
import { useState } from "react";
import { assetUrl } from "../lib/asset";
import {
  groupMembersCount,
  groupOwnerName,
  timeAgo,
  type GroupView,
} from "../lib/api";
import type { GroupDetail } from "../lib/demo-groups";
import { IconGlobe, IconLink, IconLock } from "./icons";

function visibilityLabel(detail: GroupDetail): {
  label: string;
  note: string;
} {
  switch (detail.visibility) {
    case "public":
      return {
        label: "Public",
        note: "Anyone can find this group. Posts are visible to everyone.",
      };
    case "members-only":
      return {
        label: "Members-only",
        note: "Anyone can find this group, but only members can see posts.",
      };
    case "hidden":
      return {
        label: "Hidden",
        note: "Only reachable by invite link — it does not appear in search or the directory.",
      };
  }
}

function joinModeLabel(detail: GroupDetail): string {
  switch (detail.joinMode) {
    case "open":
      return "Open — join right away";
    case "request":
      return "Request to join — an admin approves you";
    case "invite":
      return "Invite only";
  }
}

export function GroupHeader({
  group,
  detail,
  isMember,
  busy,
  onJoinClick,
  onLeave,
}: {
  group: GroupView;
  detail: GroupDetail;
  isMember: boolean;
  busy: boolean;
  /** Opens the Rules Screening + interest-role picker. */
  onJoinClick: () => void;
  onLeave: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const vis = visibilityLabel(detail);
  const members = groupMembersCount(group);

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(
        `https://${detail.inviteCode}`,
      );
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section className="overflow-hidden rounded-xl bg-white shadow-vk-card dark:bg-vk-dark-card">
      <div className="relative h-32 overflow-hidden">
        <img
          src={assetUrl(group.cover_url ?? "/vk/default-cover.png")}
          alt=""
          aria-hidden="true"
          className="h-full w-full object-cover"
        />
      </div>
      <div className="px-7 pb-7 pt-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold text-vk-text dark:text-vk-dark-text">
              {group.name}
            </h1>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm font-medium text-vk-text-alt">
              <span className="inline-flex items-center gap-1" title={vis.note}>
                {detail.visibility === "public" ? (
                  <IconGlobe className="h-4 w-4" />
                ) : (
                  <IconLock className="h-4 w-4" />
                )}
                {vis.label}
              </span>
              <span>·</span>
              <span>
                {members} member{members === 1 ? "" : "s"}
              </span>
              <span>·</span>
              <span>{joinModeLabel(detail)}</span>
              <span>·</span>
              <span>Created {timeAgo(group.created_at)}</span>
            </p>
            {group.description && (
              <p className="mt-3 max-w-2xl text-sm font-medium leading-6 text-vk-text dark:text-vk-dark-text">
                {group.description}
              </p>
            )}
            {groupOwnerName(group) && (
              <p className="mt-2 text-xs font-medium text-vk-text-alt2">
                Started by{" "}
                <Link
                  href={`/u/${groupOwnerName(group)}`}
                  className="font-semibold text-vk-cyan-dark hover:underline"
                >
                  @{groupOwnerName(group)}
                </Link>
              </p>
            )}
            <p className="mt-2 text-xs font-medium text-vk-text-alt2">
              {detail.rules.length} rule{detail.rules.length === 1 ? "" : "s"} ·{" "}
              {detail.channels.length} channels ·{" "}
              <a
                href="#group-rules"
                className="font-semibold text-vk-cyan-dark hover:underline"
              >
                Read the rules
              </a>{" "}
              before you join.
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-2">
            {isMember ? (
              <button
                type="button"
                onClick={onLeave}
                disabled={busy}
                className="h-12 rounded-[10px] bg-vk-text px-5 text-sm font-semibold text-white transition-colors hover:opacity-90 disabled:opacity-50 dark:bg-vk-dark-alt"
              >
                {busy ? "Working…" : "Leave group"}
              </button>
            ) : (
              <button
                type="button"
                onClick={onJoinClick}
                disabled={busy}
                className="h-12 rounded-[10px] bg-vk-violet px-5 text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover disabled:opacity-50"
              >
                {detail.joinMode === "request"
                  ? "Request to join"
                  : detail.joinMode === "invite"
                    ? "Join with invite link"
                    : "Join group"}
              </button>
            )}
            <Link
              href={`/groups/${group.slug}`}
              className="text-xs font-semibold text-vk-cyan-dark hover:underline"
            >
              Open the group chat →
            </Link>
          </div>
        </div>
        {(detail.joinMode === "invite" || isMember) && (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl bg-vk-card-alt px-4 py-3 dark:bg-vk-dark-alt">
            <IconLink className="h-4 w-4 shrink-0 text-vk-text-alt2" />
            <code className="min-w-0 flex-1 truncate text-sm font-semibold text-vk-text dark:text-vk-dark-text">
              {detail.inviteCode}
            </code>
            <button
              type="button"
              onClick={() => void copyInvite()}
              className="h-9 shrink-0 rounded-[10px] bg-vk-violet/10 px-3 text-xs font-semibold text-vk-violet hover:bg-vk-violet/20 dark:bg-vk-violet/20 dark:text-vk-cyan-light"
            >
              {copied ? "Copied!" : "Copy invite link"}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
