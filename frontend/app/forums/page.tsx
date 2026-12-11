"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PageBanner } from "../../components/PageBanner";
import {
  api,
  ApiError,
  groupMembersCount,
  groupPostsCount,
  timeAgo,
  type GroupView,
} from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { IconGlobe, IconLock } from "../../components/icons";

export default function ForumsPage() {
  const { token } = useAuth();
  const [groups, setGroups] = useState<GroupView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .listGroups(token, { sort: "members" })
      .then((res) => {
        if (!cancelled) setGroups(res.groups);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 404) setUnavailable(true);
        else
          setError(err instanceof ApiError ? err.message : "Could not load forums.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <div className="mx-auto max-w-[760px]">
      <PageBanner
        title="Forums"
        subtitle="Each group has its own board. Pick one and join the conversation."
        art="forums"
      />

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-medium text-vk-error dark:bg-red-950/40"
        >
          {error}
        </p>
      )}

      {loading && (
        <p className="py-10 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
          Loading forums…
        </p>
      )}

      {!loading && unavailable && (
        <div className="dx-card mt-4 px-6 py-10 text-center">
          <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
            Forums are not available yet
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            The groups service is still being set up.
          </p>
          <Link href="/" className="dx-btn dx-btn-primary mt-5">
            Back to the feed
          </Link>
        </div>
      )}

      {!loading && !unavailable && groups.length === 0 && (
        <div className="dx-card mt-4 px-6 py-10 text-center">
          <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
            No forums yet
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            Forums open when the first groups are created.
          </p>
          <Link
            href="/groups/new"
            className="dx-btn dx-btn-primary mt-5"
          >
            Create a group
          </Link>
        </div>
      )}

      {!loading && !unavailable && groups.length > 0 && (
        <div className="dx-card mt-4 divide-y divide-vk-divider overflow-hidden dark:divide-vk-dark-border">
          {groups.map((g) => (
            <Link
              key={g.id}
              href={`/groups/${g.slug}`}
className="flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-vk-highlight dark:hover:bg-vk-dark-alt sm:px-5"
            >
              <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-vk-violet-soft text-base font-bold text-vk-violet-dark dark:bg-vk-dark-alt dark:text-vk-dark-muted">
                {g.name.charAt(0)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
                    {g.name}
                  </span>
                  {g.tag && (
                    <span className="rounded-full bg-vk-highlight px-2.5 py-0.5 text-[11px] font-semibold text-vk-text-alt dark:bg-vk-dark-alt dark:text-vk-dark-muted">
                      {g.tag}
                    </span>
                  )}
                </span>
                {g.description && (
                  <span className="mt-0.5 block truncate text-sm text-vk-text-alt dark:text-vk-dark-muted">
                    {g.description}
                  </span>
                )}
                <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                  <span className="inline-flex items-center gap-1">
                    {g.visibility === "private" ? (
                      <IconLock className="h-4 w-4" />
                    ) : (
                      <IconGlobe className="h-4 w-4" />
                    )}
                    {g.visibility === "private" ? "Private" : "Public"}
                  </span>
                  <span>
                    {groupMembersCount(g)} member
                    {groupMembersCount(g) === 1 ? "" : "s"}
                  </span>
                  <span>
                    {groupPostsCount(g)} post{groupPostsCount(g) === 1 ? "" : "s"}
                  </span>
                  <span>Created {timeAgo(g.created_at)}</span>
                </span>
              </span>
              <span aria-hidden="true" className="shrink-0 text-vk-text-alt2 dark:text-vk-dark-muted2">›</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
