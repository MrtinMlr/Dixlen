// GroupHeader: cover, name, privacy, member count, one primary
// action (Join group, or Joined when already a member). Everything
// else (copy invite link, report, leave) lives in the More menu, with
// the safety and destructive items separated at the bottom. Visibility
// is stated in words, never assumed: group posts are not public by
// default to non-members.
"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { assetUrl } from "../lib/asset";
import {
  fmtK,
  groupMembersCount,
  groupOwnerName,
  timeAgo,
  type GroupView,
} from "../lib/api";
import type { GroupDetail } from "../lib/demo-groups";
import { IconCheck, IconDots, IconGlobe, IconLock } from "./icons";

function visibilityLabel(detail: GroupDetail): { label: string; note: string } {
  switch (detail.visibility) {
    case "public":
      return {
        label: "Public",
        note: "Anyone can find this group and see its posts.",
      };
    case "members-only":
      return {
        label: "Members-only",
        note: "Anyone can find this group, but only members can see posts.",
      };
    case "hidden":
      return {
        label: "Hidden",
        note: "Only reachable by invite link. It does not appear in search or the directory.",
      };
  }
}

function joinModeLabel(detail: GroupDetail): string {
  switch (detail.joinMode) {
    case "open":
      return "Anyone can join";
    case "request":
      return "Request to join";
    case "invite":
      return "Invite only";
  }
}

export function GroupHeader({
  group,
  detail,
  isMember,
  busy,
  requestSent,
  onJoinClick,
  onLeave,
  onReadRules,
}: {
  group: GroupView;
  detail: GroupDetail;
  isMember: boolean;
  busy: boolean;
  /** A join request is waiting for an admin. */
  requestSent?: boolean;
  /** Opens the rules screening step before joining. */
  onJoinClick: () => void;
  onLeave: () => void;
  /** Jump to the rules (About tab). Falls back to an anchor. */
  onReadRules?: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const menuRef = useRef<HTMLDivElement>(null);
  const vis = visibilityLabel(detail);
  const members = groupMembersCount(group);
  const owner = groupOwnerName(group);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    const onClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, [menuOpen]);

  const copyText = async (text: string, done: string) => {
    setMenuOpen(false);
    try {
      await navigator.clipboard.writeText(text);
      setNotice(done);
    } catch {
      setNotice("Copying is not available in this browser.");
    }
  };

  const notConnected = (what: string) => {
    setMenuOpen(false);
    setNotice(
      `${what} is not connected yet, so nothing was sent. Group rules and moderators are listed under About.`,
    );
  };

  return (
    <section className="dx-card overflow-hidden">
      <div className="relative h-28 overflow-hidden bg-vk-violet-soft sm:h-36 dark:bg-vk-dark-alt">
        {group.cover_url && (
          <img
            src={assetUrl(group.cover_url)}
            alt=""
            aria-hidden="true"
            className="h-full w-full object-cover"
          />
        )}
      </div>
      <div className="px-4 pb-5 sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
          <div className="min-w-0 max-w-2xl">
            <span className="relative -mt-8 mb-2 flex h-16 w-16 items-center justify-center rounded-full bg-vk-violet text-2xl font-bold text-white ring-4 ring-white dark:ring-vk-dark-card">
              {group.name.charAt(0)}
            </span>
            <h1 className="text-[22px] font-bold leading-tight text-vk-text dark:text-vk-dark-text">
              {group.name}
            </h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm text-vk-text-alt dark:text-vk-dark-muted">
              <span className="inline-flex items-center gap-1" title={vis.note}>
                {detail.visibility === "public" ? (
                  <IconGlobe className="h-4 w-4" />
                ) : (
                  <IconLock className="h-4 w-4" />
                )}
                {vis.label}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {fmtK(members)} member{members === 1 ? "" : "s"}
              </span>
              <span aria-hidden="true">·</span>
              <span>{joinModeLabel(detail)}</span>
            </p>
            {group.description && (
              <p className="mt-2 text-sm leading-6 text-vk-text dark:text-vk-dark-text">
                {group.description}
              </p>
            )}
            <p className="mt-2 text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
              {vis.note}{" "}
              <button
                type="button"
                onClick={onReadRules}
                className="font-semibold text-vk-violet hover:underline"
              >
                Read the rules
              </button>{" "}
              before you join or post.
            </p>
            <p className="mt-1 text-[13px] text-vk-text-alt2 dark:text-vk-dark-muted">
              Created {timeAgo(group.created_at)}
              {owner && (
                <>
                  {" · Started by "}
                  <Link
                    href={`/u/${owner}`}
                    className="font-semibold text-vk-violet hover:underline"
                  >
                    @{owner}
                  </Link>
                </>
              )}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2 pt-1">
            {isMember ? (
              <span
                className="dx-btn dx-btn-secondary cursor-default"
                aria-label="You are a member of this group"
              >
                <IconCheck className="h-4 w-4" /> Joined
              </span>
            ) : requestSent ? (
              <span className="dx-btn dx-btn-secondary cursor-default">
                Request sent
              </span>
            ) : (
              <button
                type="button"
                onClick={onJoinClick}
                disabled={busy}
                className="dx-btn dx-btn-primary"
              >
                {busy
                  ? "Working…"
                  : detail.joinMode === "request"
                    ? "Request to join"
                    : "Join group"}
              </button>
            )}
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label="More group actions"
                className="dx-icon-btn border border-vk-border dark:border-vk-dark-border"
              >
                <IconDots className="h-5 w-5" />
              </button>
              {menuOpen && (
                <div
                  role="menu"
                  className="dx-menu absolute right-0 top-full z-30 mt-2 w-64"
                >
                  <button
                    type="button"
                    role="menuitem"
                    className="dx-menu-item"
                    onClick={() =>
                      void copyText(window.location.href, "Group link copied.")
                    }
                  >
                    Copy link to group
                  </button>
                  {(isMember || detail.joinMode === "invite") && (
                    <button
                      type="button"
                      role="menuitem"
                      className="dx-menu-item"
                      onClick={() =>
                        void copyText(
                          `https://${detail.inviteCode}`,
                          "Invite link copied.",
                        )
                      }
                    >
                      Copy invite link
                    </button>
                  )}
                  <div
                    aria-hidden="true"
                    className="my-1.5 border-t border-vk-divider dark:border-vk-dark-border"
                  />
                  <button
                    type="button"
                    role="menuitem"
                    className="dx-menu-item"
                    onClick={() => notConnected("Reporting a group")}
                  >
                    Report group
                  </button>
                  {isMember && (
                    <button
                      type="button"
                      role="menuitem"
                      disabled={busy}
                      className="dx-menu-item font-semibold text-vk-error disabled:opacity-50"
                      onClick={() => {
                        setMenuOpen(false);
                        onLeave();
                      }}
                    >
                      Leave group
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
        {notice && (
          <p
            role="status"
            className="mt-3 rounded-[10px] bg-vk-card-alt px-3.5 py-2.5 text-sm text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"
          >
            {notice}
          </p>
        )}
      </div>
    </section>
  );
}
