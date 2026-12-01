"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { HexPattern } from "../../components/HexPattern";
import {
  api,
  ApiError,
  groupMembersCount,
  groupPostsCount,
  timeAgo,
  type GroupView,
} from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { IconForum, IconGlobe, IconLock } from "../../components/icons";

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
    <div>
      {/* Banner */}
      <section className="relative min-h-[160px] overflow-hidden rounded-xl bg-gradient-to-r from-vk-violet to-vk-cyan px-8 py-8">
        <HexPattern id="forums-banner-hex" opacity={0.14} />
        <div className="relative">
          <h1 className="text-2xl font-bold text-white sm:text-4xl">Forums</h1>
          <p className="mt-2 hidden text-base font-medium text-white/90 sm:block">
            Every group is a forum board — pick one and join the conversation.
          </p>
        </div>
      </section>

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-bold text-vk-error"
        >
          {error}
        </p>
      )}

      {loading && (
        <p className="py-10 text-center text-sm font-medium text-vk-text-alt">
          Loading forums…
        </p>
      )}

      {!loading && unavailable && (
        <div className="mt-4 rounded-xl bg-white px-6 py-10 text-center shadow-vk-card dark:bg-vk-dark-card">
          <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
            Forums are not available yet
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm font-medium leading-6 text-vk-text-alt">
            The groups service is still being set up. Check back soon.
          </p>
        </div>
      )}

      {!loading && !unavailable && groups.length === 0 && (
        <div className="mt-4 rounded-xl bg-white px-6 py-10 text-center shadow-vk-card dark:bg-vk-dark-card">
          <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
            No forums yet
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm font-medium leading-6 text-vk-text-alt">
            Forums open when the first groups are created.
          </p>
          <Link
            href="/groups/new"
            className="mt-4 inline-block h-12 rounded-[10px] bg-vk-violet px-5 py-3 text-sm font-bold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
          >
            Create a group
          </Link>
        </div>
      )}

      {!loading && !unavailable && groups.length > 0 && (
        <div className="mt-4 overflow-hidden rounded-xl bg-white shadow-vk-card dark:bg-vk-dark-card">
          {groups.map((g, i) => (
            <Link
              key={g.id}
              href={`/groups/${g.slug}`}
              className={`flex items-center gap-4 px-7 py-5 transition-colors hover:bg-vk-highlight dark:hover:bg-vk-dark-alt ${
                i > 0 ? "border-t border-vk-divider dark:border-vk-dark-border" : ""
              }`}
            >
              <span className="hex-clip flex h-14 w-[50px] shrink-0 items-center justify-center bg-vk-violet text-xl font-bold text-white">
                {g.name.charAt(0)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-bold text-vk-text dark:text-vk-dark-text">
                    {g.name}
                  </span>
                  {g.tag && (
                    <span className="rounded-full bg-vk-violet/10 px-2.5 py-0.5 text-[11px] font-bold uppercase text-vk-violet dark:bg-vk-violet/20 dark:text-vk-cyan-light">
                      {g.tag}
                    </span>
                  )}
                </span>
                {g.description && (
                  <span className="mt-0.5 block truncate text-sm font-medium text-vk-text-alt">
                    {g.description}
                  </span>
                )}
                <span className="mt-1 flex flex-wrap items-center gap-x-3 text-xs font-bold text-vk-text-alt2">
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
              <IconForum className="h-5 w-5 shrink-0 text-vk-text-alt2" />
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
