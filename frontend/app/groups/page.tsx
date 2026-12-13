// Groups: real groups and channels are conversations on the
// backend, so this lists yours (from GET /conversations) and opens
// them in Messages. There is no public group directory yet, and no
// sample groups are shown.
"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PageBanner } from "../../components/PageBanner";
import { IconSearch, IconUsers } from "../../components/icons";
import { useAuth } from "../../lib/auth";
import {
  peekStaleCache,
  realListConversations,
  type RealConversation,
} from "../../lib/real-api";
import { hasRealSession } from "../../lib/social-api";

// Module-level copy of the last good list. Navigating to
// /groups/new and cancelling remounts this page; without a seed the
// remount started from [] and a slow/failed refetch left the list
// vanished behind the empty state. The seed (plus the session stale
// cache realListConversations maintains) paints instantly and the
// refetch only ever replaces it with fresh data.
let cachedGroups: RealConversation[] | null = null;

function seedGroups(): RealConversation[] {
  // Module cache only: reading sessionStorage in a state initializer
  // would disagree with the static-export HTML (hydration). The
  // session stale cache is applied in an effect below instead.
  return cachedGroups ?? [];
}

function staleGroups(): RealConversation[] {
  const stale = peekStaleCache<RealConversation[]>("conversations", {
    storage: "session",
  });
  if (!stale) return [];
  return stale.data.filter((c) => c.kind === "group" || c.kind === "channel");
}

function threadHref(id: string): string {
  return `/messages/thread?id=${encodeURIComponent(id)}`;
}

export default function GroupsPage() {
  const { loading: authLoading } = useAuth();
  const [groups, setGroups] = useState<RealConversation[]>(seedGroups);
  const [loading, setLoading] = useState(() => seedGroups().length === 0);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    if (!hasRealSession()) {
      setLoading(false);
      return;
    }
    // Only show the skeleton when there is nothing to paint; a
    // refetch over a seeded list must never blank it.
    setLoading((prev) => prev && seedGroups().length === 0);
    try {
      const conversations = await realListConversations();
      const next = conversations.filter(
        (c) => c.kind === "group" || c.kind === "channel",
      );
      cachedGroups = next;
      setGroups(next);
      setError("");
    } catch {
      // Keep whatever is already on screen; the error card only
      // replaces the list when there is no list to keep.
      if (seedGroups().length === 0 && staleGroups().length === 0) {
        setError("Could not load your groups. Check your connection and try again.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Wait for auth restore: fetching (or deciding signed-out)
    // before the session is resolved is the reload race.
    if (authLoading) return;
    // First mount after a reload: paint the session stale cache
    // immediately while the refetch runs.
    if (seedGroups().length === 0) {
      const stale = staleGroups();
      if (stale.length > 0) {
        cachedGroups = stale;
        setGroups(stale);
        setLoading(false);
      }
    }
    void load();
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    window.addEventListener("pageshow", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("pageshow", onFocus);
    };
  }, [load, authLoading]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter((g) => (g.title ?? "").toLowerCase().includes(q));
  }, [groups, query]);

  return (
    <div className="mx-auto max-w-[760px]">
      <PageBanner
        title="Groups"
        subtitle="Your groups and channels. They open in Messages, where the conversation lives."
        action={
          <Link href="/groups/new" className="dx-btn dx-btn-primary">
            Create group
          </Link>
        }
      />

      <label className="relative block">
        <span className="sr-only">Search your groups</span>
        <IconSearch className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-vk-text-alt2 dark:text-vk-dark-muted2" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search your groups"
          className="dx-input pl-11"
        />
      </label>

      {error && groups.length === 0 && (
        <div className="dx-card mt-4 px-6 py-10 text-center" role="alert">
          <p className="text-sm font-medium text-vk-text-alt dark:text-vk-dark-muted">
            {error}
          </p>
          <button
            type="button"
            onClick={() => void load()}
            className="dx-btn dx-btn-primary mt-4"
          >
            Try again
          </button>
        </div>
      )}

      {loading && groups.length === 0 && (
        <div className="dx-card mt-4 animate-pulse px-5 py-5" aria-busy="true">
          <p className="sr-only" role="status">
            Loading your groups
          </p>
          <div className="space-y-4" aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-3">
                <span className="h-11 w-11 shrink-0 rounded-full bg-vk-highlight dark:bg-vk-dark-alt" />
                <span className="min-w-0 flex-1 space-y-2">
                  <span className="block h-3.5 w-40 max-w-full rounded bg-vk-highlight dark:bg-vk-dark-alt" />
                  <span className="block h-3 w-24 max-w-full rounded bg-vk-highlight dark:bg-vk-dark-alt" />
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {!loading && visible.length === 0 && groups.length === 0 && (
        <div className="dx-card mt-4 px-6 py-12 text-center">
          <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
            {query.trim() ? "No groups match that search" : "No groups yet"}
          </h2>
          <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            {query.trim()
              ? "Try a different name, or clear the search to see all your groups."
              : "You are not in any group or channel yet. Create one and invite people by username."}
          </p>
          {query.trim() ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="dx-btn dx-btn-primary mt-5"
            >
              Clear search
            </button>
          ) : (
            <Link href="/groups/new" className="dx-btn dx-btn-primary mt-5">
              Create a group
            </Link>
          )}
        </div>
      )}

      {!loading && groups.length > 0 && visible.length === 0 && (
        <div className="dx-card mt-4 px-6 py-12 text-center">
          <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
            No groups match that search
          </h2>
          <button
            type="button"
            onClick={() => setQuery("")}
            className="dx-btn dx-btn-primary mt-5"
          >
            Clear search
          </button>
        </div>
      )}

      {visible.length > 0 && (
        <ul className="dx-card mt-4 divide-y divide-vk-divider dark:divide-vk-dark-border">
          {visible.map((group) => (
            <li key={group.conversation_id}>
              <Link
                href={threadHref(group.conversation_id)}
                className="flex min-h-11 items-center gap-3 px-4 py-3.5 transition-colors hover:bg-vk-highlight/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-vk-violet dark:hover:bg-vk-dark-alt/60 sm:px-5"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-vk-violet-soft text-vk-violet-ink dark:bg-vk-violet/15 dark:text-vk-cyan-light">
                  <IconUsers className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
                    {group.title?.trim() || "Untitled group"}
                  </span>
                  <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                    {/* Privacy label, always English: real groups and
                        channels are members-only conversations (no
                        public directory), so they read Private. */}
                    {"Private · "}
                    {group.kind === "channel" ? "Channel" : "Group"}
                    {group.member_count
                      ? ` · ${group.member_count} member${group.member_count === 1 ? "" : "s"}`
                      : ""}
                    {group.last_body ? ` · ${group.last_body}` : ""}
                  </span>
                </span>
                {group.unread > 0 && (
                  <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-vk-red px-1.5 text-[11px] font-bold leading-none text-white">
                    {group.unread > 99 ? "99+" : group.unread}
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
