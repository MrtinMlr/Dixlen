// Groups directory — the real thing (Groups v1, 2026-12-06). The old
// /groups → /messages redirect is gone: groups are places you go to,
// not a chat tab. Browse by category + search, and see the groups
// your friends are in first.
//
// Demo mode renders the mock world; the normal app lists groups from
// the API. "Groups your friends are in" is demo-only — the API has no
// friends-in-group endpoint yet, so the section stays hidden outside
// the demo rather than guessing.
"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { GroupTile } from "../../components/GroupTile";
import { PageBanner } from "../../components/PageBanner";
import { SearchBar } from "../../components/SearchBar";
import { api, ApiError, type GroupView } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { IS_DEMO } from "../../lib/demo";
import { DEMO_FOLLOWING } from "../../lib/demo-data";
import { GROUP_CATEGORIES, friendsInGroup } from "../../lib/demo-groups";

type Sort = "members" | "az" | "new";

const SORTS: { key: Sort; label: string }[] = [
  { key: "members", label: "Most members" },
  { key: "az", label: "A–Z" },
  { key: "new", label: "Newest" },
];

export default function GroupsPage() {
  const { token } = useAuth();
  const [groups, setGroups] = useState<GroupView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [unavailable, setUnavailable] = useState(false);
  const [category, setCategory] = useState("All");
  const [sort, setSort] = useState<Sort>("members");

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
          setError(err instanceof ApiError ? err.message : "Could not load groups.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const categories = useMemo(() => {
    const fromApi = Array.from(
      new Set(
        groups.map((g) => g.tag).filter((t): t is string => Boolean(t)),
      ),
    ).sort();
    const all = Array.from(new Set([...GROUP_CATEGORIES, ...fromApi])).sort();
    return ["All", ...all];
  }, [groups]);

  const visible = useMemo(() => {
    let list = groups;
    if (category !== "All") list = list.filter((g) => g.tag === category);
    const sorted = [...list];
    if (sort === "az") sorted.sort((a, b) => a.name.localeCompare(b.name));
    else if (sort === "new")
      sorted.sort((a, b) => b.created_at.localeCompare(a.created_at));
    else
      sorted.sort(
        (a, b) =>
          (b.members_count ?? 0) - (a.members_count ?? 0),
      );
    return sorted;
  }, [groups, category, sort]);

  // Demo-only: groups at least one of Marina's friends is in, from the
  // demo membership tables. Hidden outside the demo (no API for it yet).
  const friendsGroups = useMemo(() => {
    if (!IS_DEMO) return [] as GroupView[];
    return groups
      .filter((g) => friendsInGroup(g.slug).length > 0)
      .sort(
        (a, b) =>
          friendsInGroup(b.slug).length - friendsInGroup(a.slug).length,
      );
  }, [groups]);

  const friendsLabel = (g: GroupView): string => {
    const names = friendsInGroup(g.slug);
    if (names.length === 0) return "";
    if (names.length === 1) return `${names[0]} is a member`;
    if (names.length === 2) return `${names[0]} and ${names[1]} are members`;
    return `${names[0]}, ${names[1]} and ${names.length - 2} more friends are members`;
  };

  return (
    <div>
      <PageBanner
        title="Groups"
        subtitle="A group is a home for one interest — its own channels, members and conversation."
        art="groups"
        action={
          <Link
            href="/groups/new"
            className="inline-block h-12 rounded-[10px] bg-white px-5 py-3 text-sm font-semibold text-vk-violet shadow-vk-btn-violet hover:bg-vk-highlight"
          >
            Create a group
          </Link>
        }
      />

      <div className="mt-4">
        <SearchBar placeholder="Search groups" />
      </div>

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-semibold text-vk-error dark:bg-red-950/40"
        >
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
            The groups service is still being set up. Check back soon.
          </p>
        </div>
      )}

      {!loading && !unavailable && groups.length === 0 && (
        <div className="mt-4 rounded-xl bg-white px-6 py-10 text-center shadow-vk-card dark:bg-vk-dark-card">
          <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
            No groups yet
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm font-medium leading-6 text-vk-text-alt">
            Be the first to start one — pick a template and invite your
            people.
          </p>
          <Link
            href="/groups/new"
            className="mt-4 inline-block h-12 rounded-[10px] bg-vk-violet px-5 py-3 text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
          >
            Create a group
          </Link>
        </div>
      )}

      {!loading && !unavailable && groups.length > 0 && (
        <>
          {friendsGroups.length > 0 && (
            <section className="mt-6">
              <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
                Groups your friends are in
              </h2>
              <p className="mt-0.5 text-xs font-medium text-vk-text-alt">
                {DEMO_FOLLOWING.length} people you follow are members here.
              </p>
              <div className="mt-3 grid gap-4 sm:grid-cols-2">
                {friendsGroups.map((g) => (
                  <GroupTile
                    key={g.id}
                    group={g}
                    friendsLabel={friendsLabel(g)}
                  />
                ))}
              </div>
            </section>
          )}

          <section className="mt-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
                {category === "All" ? "All groups" : category}
              </h2>
              <label className="flex items-center gap-2 text-xs font-semibold text-vk-text-alt">
                Sort by
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as Sort)}
                  className="h-9 rounded-[10px] border border-vk-border bg-white px-2 text-sm font-semibold text-vk-text outline-none dark:border-vk-dark-border dark:bg-vk-dark-card dark:text-vk-dark-text"
                >
                  {SORTS.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div
              className="mt-3 flex gap-1 overflow-x-auto pb-1"
              role="tablist"
              aria-label="Group categories"
            >
              {categories.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="tab"
                  aria-selected={category === c}
                  onClick={() => setCategory(c)}
                  className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold transition-colors ${
                    category === c
                      ? "bg-vk-violet text-white shadow-vk-btn-violet"
                      : "bg-white text-vk-text-alt shadow-vk-card hover:bg-vk-highlight hover:text-vk-text dark:bg-vk-dark-card dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt dark:hover:text-vk-dark-text"
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>

            {visible.length === 0 ? (
              <p className="mt-8 text-center text-sm font-medium text-vk-text-alt">
                No groups in {category} yet.
              </p>
            ) : (
              <div className="mt-3 grid gap-4 sm:grid-cols-2">
                {visible.map((g) => (
                  <GroupTile
                    key={g.id}
                    group={g}
                    friendsLabel={
                      friendsGroups.some((f) => f.id === g.id)
                        ? friendsLabel(g)
                        : undefined
                    }
                  />
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
