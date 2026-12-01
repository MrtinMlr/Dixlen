"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError, type GroupView } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import {
  IconGlobe,
  IconGrid,
  IconList,
  IconLock,
  IconPlus,
  IconSearch,
  IconUsers,
} from "../../components/icons";
import { groupMembersCount, groupOwnerName, groupPostsCount } from "../../lib/api";

export default function GroupsPage() {
  const { token, user } = useAuth();
  const [groups, setGroups] = useState<GroupView[]>([]);
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [sort, setSort] = useState<"new" | "az">("new");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busySlug, setBusySlug] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  const load = useCallback(
    async (q: string, s: "new" | "az") => {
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
      <section className="relative min-h-[160px] overflow-hidden rounded-xl bg-vk-violet px-8 py-8">
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-white sm:text-4xl">
              Groups
            </h1>
            <p className="mt-2 hidden text-base font-medium text-white/90 sm:block">
              Find a group for your thing, or start one.
            </p>
          </div>
          {user && (
            <Link
              href="/groups/new"
              className="flex h-12 items-center gap-2 rounded-[10px] bg-white px-5 text-sm font-semibold text-vk-violet transition-colors hover:bg-white/90"
            >
              <IconPlus className="h-5 w-5" />
              Create group
            </Link>
          )}
        </div>
      </section>

      <form
        onSubmit={search}
        role="search"
        className="mt-4 flex flex-wrap items-center gap-3 rounded-xl bg-white p-4 shadow-vk-card dark:bg-vk-dark-card"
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
        <div className="flex items-center gap-1">
          {(
            [
              { key: "new", label: "All Groups" },
              { key: "az", label: "Alphabetical" },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setSort(t.key)}
              className={`border-b-4 px-3 py-2 text-sm font-bold transition-colors ${
                sort === t.key
                  ? "border-vk-cyan text-vk-text dark:text-vk-dark-text"
                  : "border-transparent text-vk-text-alt2 hover:text-vk-text dark:hover:text-vk-dark-text"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-1">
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
        <div className="mt-4 rounded-xl bg-white px-6 py-10 text-center shadow-vk-card dark:bg-vk-dark-card">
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
        <div className="mt-4 rounded-xl bg-white px-6 py-10 text-center shadow-vk-card dark:bg-vk-dark-card">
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
              ? "mt-4 grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(340px,1fr))]"
              : "mt-4 space-y-4"
          }
        >          {groups.map((g) => (
            <article
              key={g.id}
              className="overflow-hidden rounded-xl bg-white shadow-vk-card dark:bg-vk-dark-card"
            >
              <div className="relative flex h-24 items-center justify-center overflow-hidden bg-vk-violet/10 dark:bg-vk-violet/20">
                <span aria-hidden="true" className="text-3xl font-semibold text-vk-violet dark:text-vk-cyan-light">
                  {g.name.charAt(0)}
                </span>
              </div>
              <div className="relative px-7 pb-7">
                <div className="relative z-10 -mt-7 flex justify-center">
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
                <h2 className="mt-4 text-center text-lg font-semibold text-vk-text dark:text-vk-dark-text">
                  <Link href={`/groups/${g.slug}`} className="hover:underline">
                    {g.name}
                  </Link>
                </h2>
                {g.tag && (
                  <p className="mt-1 text-center text-xs font-bold uppercase tracking-wide text-vk-cyan-dark">
                    {g.tag}
                  </p>
                )}
                <p className="mt-1 text-center text-xs font-semibold text-vk-text-alt2">
                  {g.visibility === "private" ? "Private" : "Public"} ·{" "}
                  {groupMembersCount(g)} member{groupMembersCount(g) === 1 ? "" : "s"}
                  {g.posts_count !== undefined && (
                    <>
                      {" · "}
                      {groupPostsCount(g)} post{groupPostsCount(g) === 1 ? "" : "s"}
                    </>
                  )}
                </p>
                {g.description && (
                  <p className="mt-3 text-center text-sm font-medium leading-6 text-vk-text-alt">
                    {g.description}
                  </p>
                )}
                {groupOwnerName(g) && (
                  <p className="mt-3 text-center text-xs font-medium text-vk-text-alt2">
                    Started by{" "}
                    <Link
                      href={`/u/${groupOwnerName(g)}`}
                      className="font-semibold text-vk-cyan-dark hover:underline"
                    >
                      @{groupOwnerName(g)}
                    </Link>
                  </p>
                )}
                {user ? (
                  <button
                    type="button"
                    onClick={() => void toggleJoin(g)}
                    disabled={busySlug === g.slug}
                    className={`mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-[10px] text-sm font-semibold text-white transition-colors disabled:opacity-50 ${
                      g.is_member
                        ? "bg-vk-text hover:opacity-90 dark:bg-vk-dark-alt"
                        : "bg-vk-violet shadow-vk-btn-violet hover:bg-vk-violet-hover"
                    }`}
                  >
                    <IconUsers className="h-5 w-5" />
                    {busySlug === g.slug
                      ? "Working…"
                      : g.is_member
                        ? "Leave group"
                        : "Join group"}
                  </button>
                ) : (
                  <Link
                    href="/login"
                    className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-[10px] bg-vk-violet text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
                  >
                    <IconUsers className="h-5 w-5" />
                    Sign in to join
                  </Link>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      <div className="mt-4 rounded-xl border border-dashed border-vk-border bg-white px-6 py-8 text-center shadow-vk-card dark:border-vk-dark-border dark:bg-vk-dark-card">
        <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
          Your thing is not listed?
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm font-medium leading-6 text-vk-text-alt">
          Start a group for it — pick a name and write a short description.
        </p>
        {user ? (
          <Link
            href="/groups/new"
            className="mt-4 inline-block h-12 rounded-[10px] bg-vk-violet px-5 py-3 text-sm font-bold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
          >
            Create a group
          </Link>
        ) : (
          <Link
            href="/login"
            className="mt-4 inline-block h-12 rounded-[10px] bg-vk-violet px-5 py-3 text-sm font-bold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
          >
            Sign in to create a group
          </Link>
        )}
      </div>
    </div>
  );
}
