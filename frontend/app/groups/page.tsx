"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  api,
  ApiError,
  fmtK,
  groupMembersCount,
  groupPostsCount,
  type GroupMemberView,
  type GroupView,
} from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { assetUrl } from "../../lib/asset";
import {
  IconGlobe,
  IconGrid,
  IconJoinGroup,
  IconList,
  IconLock,
  IconPlus,
  IconSearch,
  IconUsers,
} from "../../components/icons";
import { Avatar } from "../../components/Avatar";
import { PageBanner } from "../../components/PageBanner";

// Groups directory, copied from the 1.3.0 theme: the
// .section-filters-bar (96px, padding 0 28px, search + 162px filter tabs
// + grid/list toggles), the directory grid repeat(auto-fit, 384px), and
// the .user-preview.small card — 96px cover (the real default-cover),
// hex avatar overlapping 54px, name 20px/700, muted caps tagline, stats
// MEMBERS / POSTS / VISITS with dividers, member hex row (+N violet
// hex), and a full-width "Join Group!" button. The Create group button
// lives in the filter bar, not the banner.

export default function GroupsPage() {
  const { token, user } = useAuth();
  const [groups, setGroups] = useState<GroupView[]>([]);
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [sort, setSort] = useState<"new" | "members" | "az">("new");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busySlug, setBusySlug] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  // Member hex rows (first members per group). Fetched for the first 12
  // groups only — a 50-group list would need 50 extra calls otherwise.
  const [groupMembers, setGroupMembers] = useState<
    Record<string, GroupMemberView[]>
  >({});

  const load = useCallback(
    async (q: string, s: "new" | "members" | "az") => {
      setLoading(true);
      setError("");
      try {
        const res = await api.groups(token, {
          limit: 50,
          q: q || undefined,
          sort: s,
        });
        setGroups(res.groups);
        setUnavailable(false);
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          setUnavailable(true);
        } else {
          setError(err instanceof ApiError ? err.message : "Could not load groups.");
        }
      } finally {
        setLoading(false);
      }
    },
    [token],
  );

  useEffect(() => {
    void load(appliedQuery, sort);
  }, [load, appliedQuery, sort]);

  useEffect(() => {
    if (groups.length === 0) return;
    let cancelled = false;
    void (async () => {
      const out: Record<string, GroupMemberView[]> = {};
      await Promise.all(
        groups.slice(0, 12).map(async (g) => {
          try {
            const res = await api.groupMembers(token, g.slug);
            out[g.slug] = res.members;
          } catch {
            /* hex row stays hidden for this group */
          }
        }),
      );
      if (!cancelled) setGroupMembers(out);
    })();
    return () => {
      cancelled = true;
    };
  }, [groups, token]);

  const toggleJoin = async (g: GroupView) => {
    if (!token || busySlug) return;
    setBusySlug(g.slug);
    try {
      const res = g.is_member
        ? await api.leaveGroup(token, g.slug)
        : await api.joinGroup(token, g.slug);
      setGroups((prev) =>
        prev.map((x) =>
          x.slug === g.slug
            ? { ...x, is_member: res.is_member, members_count: res.members_count }
            : x,
        ),
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update membership.");
    } finally {
      setBusySlug(null);
    }
  };

  const search = (e: React.FormEvent) => {
    e.preventDefault();
    setAppliedQuery(query.trim());
  };

  return (
    <div>
      <PageBanner
        title="Groups"
        subtitle="Browse all the groups of the community!"
        art="groups"
      />

      <form
        onSubmit={search}
        role="search"
        className="mt-8 flex min-h-24 flex-wrap items-center gap-x-6 gap-y-3 rounded-xl bg-white px-7 shadow-vk-card dark:bg-vk-dark-card"
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search groups"
            aria-label="Search groups"
            className="h-12 min-w-0 flex-1 rounded-xl border border-vk-border bg-vk-card-alt px-4 text-sm font-semibold outline-none placeholder:text-vk-text-alt2 focus:border-vk-violet dark:border-vk-dark-border dark:bg-vk-dark-alt dark:text-vk-dark-text"
          />
          <button
            type="submit"
            aria-label="Search groups"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[10px] bg-vk-cyan text-white shadow-vk-btn-cyan transition-colors hover:bg-vk-cyan-hover"
          >
            <IconSearch className="h-5 w-5" />
          </button>
        </div>
        <div className="flex items-center">
          {(
            [
              { key: "new", label: "Newly Created" },
              { key: "members", label: "Most Members" },
              { key: "az", label: "Alphabetical" },
            ] as const
          ).map((t, i, arr) => (
            <span key={t.key} className="relative flex items-center">
              <button
                type="button"
                onClick={() => setSort(t.key)}
                className={`flex h-24 w-[162px] items-center justify-center border-b-4 px-3 text-sm font-bold transition-colors ${
                  sort === t.key
                    ? "border-vk-cyan text-vk-text dark:text-vk-dark-text"
                    : "border-transparent text-vk-text-alt2 hover:text-vk-text dark:hover:text-vk-dark-text"
                }`}
              >
                {t.label}
              </button>
              {i < arr.length - 1 && (
                <span
                  aria-hidden="true"
                  className="h-5 w-px shrink-0 bg-vk-divider dark:bg-vk-dark-border"
                />
              )}
            </span>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setView("grid")}
            aria-label="Grid view"
            title="Grid view"
            className={`flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
              view === "grid"
                ? "bg-vk-highlight text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"
                : "text-vk-text-alt2 hover:bg-vk-highlight dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
            }`}
          >
            <IconGrid className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => setView("list")}
            aria-label="List view"
            title="List view"
            className={`flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
              view === "list"
                ? "bg-vk-highlight text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"
                : "text-vk-text-alt2 hover:bg-vk-highlight dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
            }`}
          >
            <IconList className="h-5 w-5" />
          </button>
        </div>
        {user && (
          <Link
            href="/groups/new"
            className="flex h-12 items-center gap-2 rounded-[10px] bg-vk-violet px-5 text-sm font-semibold text-white shadow-vk-btn-violet transition-colors hover:bg-vk-violet-hover"
          >
            <IconPlus className="h-5 w-5" />
            Create group
          </Link>
        )}
      </form>

      {error && (
        <p role="alert" className="mt-4 rounded-xl border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-semibold text-vk-error dark:bg-red-950/40">
          {error}
        </p>
      )}

      {loading && (
        <p className="py-10 text-center text-sm font-medium text-vk-text-alt">
          Loading groups…
        </p>
      )}

      {!loading && unavailable && (
        <div className="mt-8 rounded-xl bg-white px-6 py-10 text-center shadow-vk-card dark:bg-vk-dark-card">
          <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
            Groups are not available yet
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm font-medium leading-6 text-vk-text-alt">
            The groups service is still being set up. Check back soon, or
            start posting in the feed meanwhile.
          </p>
          <Link
            href="/"
            className="mt-4 inline-block h-12 rounded-[10px] bg-vk-violet px-5 py-3 text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
          >
            Go to the feed
          </Link>
        </div>
      )}

      {!loading && !unavailable && groups.length === 0 && (
        <div className="mt-8 rounded-xl bg-white px-6 py-10 text-center shadow-vk-card dark:bg-vk-dark-card">
          <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
            {appliedQuery ? `No groups match “${appliedQuery}”` : "No groups yet"}
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm font-medium leading-6 text-vk-text-alt">
            {appliedQuery
              ? "Try a different word, or clear the search to see all groups."
              : "Be the first to start one."}
          </p>
          {appliedQuery ? (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setAppliedQuery("");
              }}
              className="mt-4 h-12 rounded-[10px] bg-vk-violet px-5 text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
            >
              Show all groups
            </button>
          ) : (
            user && (
              <Link
                href="/groups/new"
                className="mt-4 inline-block h-12 rounded-[10px] bg-vk-violet px-5 py-3 text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
              >
                Create a group
              </Link>
            )
          )}
        </div>
      )}

      {!loading && !unavailable && groups.length > 0 && (
        <div
          className={
            view === "grid"
              ? "mt-8 grid justify-center gap-4 [grid-template-columns:repeat(auto-fit,384px)]"
              : "mt-8 space-y-4"
          }
        >
          {groups.map((g) => {
            const members = groupMembers[g.slug] ?? [];
            const shownMembers = members.slice(0, 2);
            const moreMembers = groupMembersCount(g) - shownMembers.length;
            const visits = g.visits ?? 0;
            return (
              <article
                key={g.id}
                className="overflow-hidden rounded-xl bg-white shadow-vk-card dark:bg-vk-dark-card"
              >
                <div className="relative h-24 overflow-hidden">
                  <img
                    src={assetUrl(g.cover_url ?? "/vk/default-cover.png")}
                    alt=""
                    aria-hidden="true"
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="relative px-7 pb-8">
                  <div className="relative z-10 -mt-[54px] flex justify-center">
                    <span className="relative inline-block">
                      <span className="hex-clip flex h-14 w-[50px] items-center justify-center bg-vk-violet text-xl font-semibold text-white">
                        {g.name.charAt(0)}
                      </span>
                      <span
                        title={g.visibility === "private" ? "Private group" : "Public group"}
                        className="absolute -right-2 -top-1 flex h-7 w-7 items-center justify-center rounded-lg bg-white text-vk-text-alt shadow-vk-over dark:bg-vk-dark-card dark:text-vk-dark-muted"
                      >
                        {g.visibility === "private" ? (
                          <IconLock className="h-4 w-4" />
                        ) : (
                          <IconGlobe className="h-4 w-4" />
                        )}
                      </span>
                    </span>
                  </div>
                  <h2 className="mt-7 text-center text-xl font-bold text-vk-text dark:text-vk-dark-text">
                    <Link href={`/groups/${g.slug}`} className="hover:underline">
                      {g.name}
                    </Link>
                  </h2>
                  {g.tag && (
                    <p className="mt-1 text-center text-xs font-bold uppercase tracking-wide text-vk-text-alt2">
                      {g.tag}
                    </p>
                  )}
                  <div className="mt-[30px] flex justify-center">
                    {[
                      { value: fmtK(groupMembersCount(g)), label: "Members" },
                      { value: fmtK(groupPostsCount(g)), label: "Posts" },
                      { value: fmtK(visits), label: "Visits" },
                    ].map((s, i) => (
                      <span key={s.label} className="flex items-center">
                        {i > 0 && (
                          <span
                            aria-hidden="true"
                            className="h-5 w-px bg-vk-divider dark:bg-vk-dark-border"
                          />
                        )}
                        <span className="px-3 text-center">
                          <span className="block text-sm font-bold text-vk-text dark:text-vk-dark-text">
                            {s.value}
                          </span>
                          <span className="block text-xs font-bold uppercase text-vk-text-alt2">
                            {s.label}
                          </span>
                        </span>
                      </span>
                    ))}
                  </div>
                  {shownMembers.length > 0 && (
                    <div className="mt-[34px] flex h-9 items-center justify-center">
                      {shownMembers.map((m) => (
                        <Link
                          key={m.profile.id}
                          href={`/u/${m.profile.username}`}
                          title={m.profile.display_name ?? m.profile.username}
                          className="-ml-1.5 first:ml-0"
                        >
                          <Avatar
                            username={m.profile.username}
                            displayName={m.profile.display_name}
                            avatarUrl={m.profile.avatar_url}
                            size="sm"
                            ring={false}
                          />
                        </Link>
                      ))}
                      {moreMembers > 0 && (
                        <Link
                          href={`/groups/${g.slug}`}
                          title={`${moreMembers} more members`}
                          className="hex-clip -ml-1.5 flex h-11 w-10 items-center justify-center bg-vk-violet text-xs font-bold text-white"
                        >
                          +{moreMembers}
                        </Link>
                      )}
                    </div>
                  )}
                  {user ? (
                    <button
                      type="button"
                      onClick={() => void toggleJoin(g)}
                      disabled={busySlug === g.slug}
                      className={`mt-10 flex h-12 w-full items-center justify-center gap-2 rounded-[10px] text-sm font-semibold text-white transition-colors disabled:opacity-50 ${
                        g.is_member
                          ? "bg-vk-text hover:opacity-90 dark:bg-vk-dark-alt"
                          : "bg-vk-violet shadow-vk-btn-violet hover:bg-vk-violet-hover"
                      }`}
                    >
                      <IconJoinGroup className="h-5 w-5" />
                      {busySlug === g.slug
                        ? "Working…"
                        : g.is_member
                          ? "Leave group"
                          : "Join Group!"}
                    </button>
                  ) : (
                    <Link
                      href="/login"
                      className="mt-10 flex h-12 w-full items-center justify-center gap-2 rounded-[10px] bg-vk-violet text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
                    >
                      <IconJoinGroup className="h-5 w-5" />
                      Sign in to join
                    </Link>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
