"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { Avatar } from "../../components/Avatar";
import { PostCard } from "../../components/PostCard";
import {
  api,
  ApiError,
  groupMembersCount,
  type GroupView,
  type PostView,
  type ProfileView,
} from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { IconGlobe, IconSearch } from "../../components/icons";

type Tab = "all" | "users" | "posts" | "groups";

const TABS: { key: Tab; label: string }[] = [
  { key: "all", label: "All" },
  { key: "users", label: "People" },
  { key: "posts", label: "Posts" },
  { key: "groups", label: "Groups" },
];

function SearchInner() {
  const { token } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const qParam = searchParams.get("q") ?? "";
  const [input, setInput] = useState(qParam);
  const [tab, setTab] = useState<Tab>("all");
  const [users, setUsers] = useState<ProfileView[]>([]);
  const [posts, setPosts] = useState<PostView[]>([]);
  const [groups, setGroups] = useState<GroupView[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState("");
  const [unavailable, setUnavailable] = useState(false);

  const run = useCallback(
    async (q: string, t: Tab) => {
      const query = q.trim();
      if (!query) {
        setUsers([]);
        setPosts([]);
        setGroups([]);
        setSearched(false);
        return;
      }
      setLoading(true);
      setError("");
      try {
        const res = await api.search(token, query, t, 10);
        setUsers(res.users ?? []);
        setPosts(res.posts ?? []);
        setGroups(res.groups ?? []);
        setSearched(true);
        setUnavailable(false);
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          setUnavailable(true);
        } else {
          setError(err instanceof ApiError ? err.message : "Search failed.");
        }
      } finally {
        setLoading(false);
      }
    },
    [token],
  );

  useEffect(() => {
    setInput(qParam);
    if (qParam.trim()) void run(qParam, tab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qParam]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = input.trim();
    router.push(q ? `/search?q=${encodeURIComponent(q)}` : "/search");
    if (q) void run(q, tab);
  };

  const pickTab = (t: Tab) => {
    setTab(t);
    if (qParam.trim()) void run(qParam, t);
  };

  const anyResults =
    users.length > 0 || posts.length > 0 || groups.length > 0;

  return (
    <div>
      <section className="relative min-h-[120px] overflow-hidden rounded-xl bg-vk-violet px-8 py-6">
        <div className="relative">
          <h1 className="text-2xl font-semibold text-white sm:text-3xl">
            Search
          </h1>
          <p className="mt-1.5 hidden text-base font-medium text-white/90 sm:block">
            Find people, posts, and groups on Dixlen.
          </p>
        </div>
      </section>

      <form
        onSubmit={submit}
        role="search"
        className="mt-4 flex items-center gap-2 rounded-xl bg-white p-4 shadow-vk-card dark:bg-vk-dark-card"
      >
        <input
          type="search"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Search"
          aria-label="Search Dixlen"
          autoFocus
          className="h-12 min-w-0 flex-1 rounded-xl border border-vk-border bg-vk-card-alt px-4 text-sm font-semibold outline-none placeholder:text-vk-text-alt2 focus:border-vk-violet dark:border-vk-dark-border dark:bg-vk-dark-alt dark:text-vk-dark-text"
        />
        <button
          type="submit"
          aria-label="Search"
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[10px] bg-vk-cyan text-white shadow-vk-btn-cyan transition-colors hover:bg-vk-cyan-hover"
        >
          <IconSearch className="h-5 w-5" />
        </button>
      </form>

      <div className="mt-4 flex items-center gap-1" role="tablist" aria-label="Search results">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => pickTab(t.key)}
            className={`rounded-[10px] px-4 py-2 text-sm font-semibold transition-colors ${
              tab === t.key
                ? "bg-vk-violet/10 text-vk-violet dark:bg-vk-violet/20 dark:text-vk-cyan-light"
                : "text-vk-text-alt hover:bg-vk-highlight hover:text-vk-text dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt dark:hover:text-vk-dark-text"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <p role="alert" className="mt-4 rounded-xl border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-semibold text-vk-error dark:bg-red-950/40">
          {error}
        </p>
      )}

      {loading && (
        <p className="py-10 text-center text-sm font-medium text-vk-text-alt">
          Searching…
        </p>
      )}

      {!loading && unavailable && searched && (
        <div className="mt-4 rounded-xl bg-white px-6 py-10 text-center shadow-vk-card dark:bg-vk-dark-card">
          <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
            Search is not available yet
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm font-medium leading-6 text-vk-text-alt">
            The search service is still being set up. Check back soon.
          </p>
        </div>
      )}

      {!loading && !unavailable && searched && !anyResults && (
        <div className="mt-4 rounded-xl bg-white px-6 py-10 text-center shadow-vk-card dark:bg-vk-dark-card">
          <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
            Nothing matches “{qParam.trim()}”
          </h2>
          <p className="mt-1 text-sm font-medium text-vk-text-alt">
            Try a different word.
          </p>
        </div>
      )}

      {!loading && !unavailable && anyResults && (
        <div className="mt-4 space-y-8">
          {users.length > 0 && (tab === "all" || tab === "users") && (
            <section>
              <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
                People
              </h2>
              <ul className="mt-3 space-y-2">
                {users.map((u) => (
                  <li key={u.id}>
                    <Link
                      href={`/u/${u.username}`}
                      className="flex items-center gap-3 rounded-xl bg-white p-4 shadow-vk-card transition-colors hover:bg-vk-highlight dark:bg-vk-dark-card dark:hover:bg-vk-dark-alt"
                    >
                      <Avatar
                        username={u.username}
                        displayName={u.display_name}
                        avatarUrl={u.avatar_url}
                        size="md"
                      />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                          {u.display_name ?? u.username}
                        </span>
                        <span className="block text-xs font-medium text-vk-text-alt">
                          @{u.username}
                          {u.bio ? ` · ${u.bio}` : ""}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {groups.length > 0 && (tab === "all" || tab === "groups") && (
            <section>
              <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
                Groups
              </h2>
              <ul className="mt-3 space-y-2">
                {groups.map((g) => (
                  <li key={g.id}>
                    <Link
                      href={`/groups/${g.slug}`}
                      className="flex items-center gap-3 rounded-xl bg-white p-4 shadow-vk-card transition-colors hover:bg-vk-highlight dark:bg-vk-dark-card dark:hover:bg-vk-dark-alt"
                    >
                      <span className="flex h-11 w-10 shrink-0 items-center justify-center rounded-xl bg-vk-violet/10 text-vk-violet dark:bg-vk-violet/20 dark:text-vk-cyan-light">
                        <IconGlobe className="h-5 w-5" />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                          {g.name}
                        </span>
                        <span className="block truncate text-xs font-medium text-vk-text-alt">
                          {groupMembersCount(g)} member{groupMembersCount(g) === 1 ? "" : "s"}
                          {g.description ? ` · ${g.description}` : ""}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {posts.length > 0 && (tab === "all" || tab === "posts") && (
            <section>
              <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
                Posts
              </h2>
              <div className="mt-3 space-y-4">
                {posts.map((p) => (
                  <PostCard key={p.id} post={p} />
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {!searched && !loading && (
        <p className="mt-8 text-center text-sm font-medium text-vk-text-alt">
          Type something above to search people, posts, and groups.
        </p>
      )}
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense
      fallback={
        <p className="py-10 text-center text-sm font-medium text-vk-text-alt">
          Loading search…
        </p>
      }
    >
      <SearchInner />
    </Suspense>
  );
}
