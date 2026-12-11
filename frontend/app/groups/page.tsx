// Groups directory. One primary action (Create group), search first,
// then at most two filter controls (category, sort) as native selects
// instead of a row of ten category chips (Hick's Law). Groups friends
// are in carry that line on their tile; they are not duplicated in a
// second section. Joining from a tile goes to the group page first,
// where the rules are shown and accepted; leaving works from the tile.
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { GroupTile } from "../../components/GroupTile";
import { PageBanner } from "../../components/PageBanner";
import { IconSearch } from "../../components/icons";
import { api, ApiError, type GroupView } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { IS_DEMO } from "../../lib/demo";
import { GROUP_CATEGORIES, friendsInGroup } from "../../lib/demo-groups";

type Sort = "members" | "az" | "new";

const SORTS: { key: Sort; label: string }[] = [
  { key: "members", label: "Most members" },
  { key: "az", label: "A to Z" },
  { key: "new", label: "Newest" },
];

export default function GroupsPage() {
  const { token } = useAuth();
  const router = useRouter();
  const [groups, setGroups] = useState<GroupView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [unavailable, setUnavailable] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [sort, setSort] = useState<Sort>("members");
  const [joinBusySlug, setJoinBusySlug] = useState<string | null>(null);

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
      new Set(groups.map((g) => g.tag).filter((t): t is string => Boolean(t))),
    ).sort();
    const all = Array.from(new Set([...GROUP_CATEGORIES, ...fromApi])).sort();
    return ["All", ...all];
  }, [groups]);

  const friendsLabel = (g: GroupView): string | undefined => {
    if (!IS_DEMO) return undefined;
    const names = friendsInGroup(g.slug);
    if (names.length === 0) return undefined;
    if (names.length === 1) return `${names[0]} is a member`;
    if (names.length === 2) return `${names[0]} and ${names[1]} are members`;
    return `${names[0]}, ${names[1]} and ${names.length - 2} more friends are members`;
  };

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = groups;
    if (category !== "All") list = list.filter((g) => g.tag === category);
    if (q) {
      list = list.filter(
        (g) =>
          g.name.toLowerCase().includes(q) ||
          (g.description ?? "").toLowerCase().includes(q) ||
          (g.tag ?? "").toLowerCase().includes(q),
      );
    }
    const sorted = [...list];
    if (sort === "az") sorted.sort((a, b) => a.name.localeCompare(b.name));
    else if (sort === "new")
      sorted.sort((a, b) => b.created_at.localeCompare(a.created_at));
    else
      sorted.sort((a, b) => (b.members_count ?? 0) - (a.members_count ?? 0));
    return sorted;
  }, [groups, category, sort, query]);

  const toggleJoin = async (group: GroupView) => {
    if (!token) {
      router.push("/login");
      return;
    }
    if (joinBusySlug) return;
    setError("");
    setJoinBusySlug(group.slug);
    // Optimistic: the button answers at once, rolls back on failure.
    setGroups((prev) =>
      prev.map((g) =>
        g.slug === group.slug
          ? {
              ...g,
              is_member: !g.is_member,
              members_count: Math.max(
                0,
                g.members_count + (g.is_member ? -1 : 1),
              ),
            }
          : g,
      ),
    );
    try {
      const res = group.is_member
        ? await api.leaveGroup(token, group.slug)
        : await api.joinGroup(token, group.slug);
      setGroups((prev) =>
        prev.map((g) =>
          g.slug === group.slug
            ? { ...g, is_member: res.is_member, members_count: res.members_count }
            : g,
        ),
      );
    } catch (err) {
      setGroups((prev) =>
        prev.map((g) => (g.slug === group.slug ? group : g)),
      );
      setError(
        err instanceof ApiError ? err.message : "Could not update membership.",
      );
    } finally {
      setJoinBusySlug(null);
    }
  };

  const filtering = query.trim() !== "" || category !== "All";

  return (
    <div>
      <PageBanner
        title="Groups"
        subtitle="Find a group for one interest, or start your own."
        action={
          <Link href="/groups/new" className="dx-btn dx-btn-primary">
            Create group
          </Link>
        }
      />

      <div className="relative">
        <IconSearch className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-vk-text-alt2 dark:text-vk-dark-muted" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search groups"
          aria-label="Search groups"
          className="dx-input rounded-full pl-11"
        />
      </div>

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-semibold text-vk-error dark:bg-red-950/40"
        >
          {error}
        </p>
      )}

      {loading && (
        <div aria-label="Loading groups" className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="dx-card animate-pulse overflow-hidden">
              <div className="h-20 bg-vk-highlight dark:bg-vk-dark-alt" />
              <div className="space-y-2 px-4 py-4">
                <div className="h-4 w-2/3 rounded bg-vk-highlight dark:bg-vk-dark-alt" />
                <div className="h-3 w-1/2 rounded bg-vk-highlight dark:bg-vk-dark-alt" />
                <div className="h-11 rounded-full bg-vk-highlight dark:bg-vk-dark-alt" />
              </div>
            </div>
          ))}
        </div>
      )}

      {!loading && unavailable && (
        <div className="dx-card mt-4 px-6 py-10 text-center">
          <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
            Groups are not available yet
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            The groups service is still being set up. Check back soon.
          </p>
        </div>
      )}

      {!loading && !unavailable && groups.length === 0 && (
        <div className="dx-card mt-4 px-6 py-10 text-center">
          <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
            No groups yet
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            Start the first one and invite your people.
          </p>
          <Link href="/groups/new" className="dx-btn dx-btn-primary mt-4">
            Create group
          </Link>
        </div>
      )}

      {!loading && !unavailable && groups.length > 0 && (
        <section className="mt-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
              {category === "All" ? "All groups" : category}
              <span className="ml-2 text-sm font-normal text-vk-text-alt dark:text-vk-dark-muted">
                {visible.length} of {groups.length}
              </span>
            </h2>
            <div className="flex flex-wrap gap-3">
              <label className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
                <span className="dx-label">Category</span>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="dx-input w-auto min-w-36"
                >
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c === "All" ? "All categories" : c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
                <span className="dx-label">Sort by</span>
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as Sort)}
                  className="dx-input w-auto min-w-36"
                >
                  {SORTS.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          {visible.length === 0 ? (
            <div className="dx-card mt-4 px-6 py-10 text-center">
              <h3 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
                No groups match
              </h3>
              <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
                {query.trim()
                  ? `Nothing matches "${query.trim()}"${category !== "All" ? ` in ${category}` : ""}.`
                  : `There are no groups in ${category} yet.`}
              </p>
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setCategory("All");
                }}
                className="dx-btn dx-btn-secondary mt-4"
              >
                Show all groups
              </button>
            </div>
          ) : (
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {visible.map((g) => (
                <GroupTile
                  key={g.id}
                  group={g}
                  friendsLabel={friendsLabel(g)}
                  onToggleJoin={(grp) => void toggleJoin(grp)}
                  joinBusy={joinBusySlug === g.slug}
                />
              ))}
            </div>
          )}
          {filtering && visible.length > 0 && (
            <p className="mt-4 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
              Showing filtered groups.{" "}
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setCategory("All");
                }}
                className="font-semibold text-vk-violet hover:underline"
              >
                Clear filters
              </button>
            </p>
          )}
        </section>
      )}
    </div>
  );
}
