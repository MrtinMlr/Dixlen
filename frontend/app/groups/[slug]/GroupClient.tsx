"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Avatar } from "../../../components/Avatar";
import { PostCard } from "../../../components/PostCard";
import {
  api,
  ApiError,
  groupMembersCount,
  groupOwnerName,
  timeAgo,
  type GroupMemberView,
  type GroupView,
  type PostView,
} from "../../../lib/api";
import { useAuth } from "../../../lib/auth";
import { assetUrl } from "../../../lib/asset";
import { IconGlobe, IconLock } from "../../../components/icons";

export default function GroupClient({ slug }: { slug: string }) {
  const { token, user } = useAuth();
  const [group, setGroup] = useState<GroupView | null>(null);
  const [members, setMembers] = useState<GroupMemberView[]>([]);
  const [posts, setPosts] = useState<PostView[]>([]);
  const [cursor, setCursor] = useState<{ before: string; before_id: string } | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  // Composer
  const [body, setBody] = useState("");
  const [postError, setPostError] = useState("");
  const [posting, setPosting] = useState(false);

  // Discussions — forum topics for this group. The Rust API has no
  // forum endpoints yet, so in the real app this 404s and the section
  // stays hidden; in the demo it lists the group's topics.
  const [topics, setTopics] = useState<
    { id: string; title: string; author: string; replies: number; created_at: string }[] | null
  >(null);

  useEffect(() => {
    let cancelled = false;
    api
      .groupTopics(token, slug)
      .then((res) => {
        if (!cancelled) setTopics(res.topics);
      })
      .catch(() => {
        if (!cancelled) setTopics(null);
      });
    return () => {
      cancelled = true;
    };
  }, [token, slug]);

  // Invite
  // Group invites do not exist in the API yet — members join from the
  // groups list or this page. (Kept out rather than a dead form.)

  const loadPosts = useCallback(
    async (next?: { before: string; before_id: string }) => {
      const res = await api.groupPosts(token, slug, next);
      setPosts((prev) => (next ? [...prev, ...res.posts] : res.posts));
      if (res.next_before && res.next_before_id) {
        setCursor({ before: res.next_before, before_id: res.next_before_id });
        setHasMore(true);
      } else {
        setCursor(null);
        setHasMore(false);
      }
    },
    [token, slug],
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setNotFound(false);
    api
      .getGroupWithMembers(token, slug)
      .then(async ({ group: g, members: ms }) => {
        if (cancelled) return;
        setGroup(g);
        setMembers(ms);
        try {
          await loadPosts();
        } catch {
          /* posts stay empty; the error shows below */
        }
      })
      .catch((err) => {
        if (!cancelled && err instanceof ApiError && err.status === 404) {
          setNotFound(true);
        } else if (!cancelled) {
          setError(err instanceof ApiError ? err.message : "Could not load the group.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug, token, loadPosts]);

  const toggleJoin = async () => {
    if (!token || !group || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = group.is_member
        ? await api.leaveGroup(token, slug)
        : await api.joinGroup(token, slug);
      setGroup({
        ...group,
        is_member: res.is_member,
        members_count: res.members_count,
      });
      if (res.is_member && user) {
        const me = await api.profile(user.username).catch(() => null);
        if (me) setMembers((prev) => [{ profile: me, role: "member" }, ...prev]);
      } else {
        setMembers((prev) => prev.filter((m) => m.profile.id !== user?.id));
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update membership.");
    } finally {
      setBusy(false);
    }
  };

  const submitPost = async (e: FormEvent) => {
    e.preventDefault();
    const text = body.trim();
    if (!token || !group || !text || posting) return;
    setPostError("");
    setPosting(true);
    try {
      const post = await api.createGroupPost(token, group.id, { body: text });
      setPosts((prev) => [post, ...prev]);
      setBody("");
    } catch (err) {
      setPostError(err instanceof ApiError ? err.message : "Could not post.");
    } finally {
      setPosting(false);
    }
  };

  const loadMore = async () => {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    try {
      await loadPosts(cursor);
    } catch {
      /* keep what is loaded */
    } finally {
      setLoadingMore(false);
    }
  };

  if (loading) {
    return (
      <p className="py-10 text-center text-sm font-medium text-vk-text-alt">
        Loading group…
      </p>
    );
  }

  if (notFound || !group) {
    return (
      <div className="mx-auto max-w-2xl rounded-xl bg-white px-4 py-16 text-center shadow-vk-card dark:bg-vk-dark-card">
        <h1 className="text-2xl font-semibold text-vk-text dark:text-vk-dark-text">
          No group here
        </h1>
        <p className="mt-2 font-medium text-vk-text-alt">
          {error || "There is no group with that address on Dixlen."}
        </p>
        <Link
          href="/groups"
          className="mt-6 inline-block h-12 rounded-[10px] bg-vk-violet px-5 py-3 text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
        >
          Browse groups
        </Link>
      </div>
    );
  }

  const canPost = group.is_member || group.visibility === "public";

  return (
    <div>
      {/* Cover + header */}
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
            <div>
              <h1 className="text-2xl font-semibold text-vk-text dark:text-vk-dark-text">
                {group.name}
              </h1>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-sm font-medium text-vk-text-alt">
                <span className="inline-flex items-center gap-1">
                  {group.visibility === "private" ? (
                    <IconLock className="h-4 w-4" />
                  ) : (
                    <IconGlobe className="h-4 w-4" />
                  )}
                  {group.visibility === "private" ? "Private" : "Public"}
                </span>
                <span>·</span>
                <span>
                  {groupMembersCount(group)} member{groupMembersCount(group) === 1 ? "" : "s"}
                </span>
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
            </div>
            {user ? (
              <button
                type="button"
                onClick={() => void toggleJoin()}
                disabled={busy}
                className={`h-12 shrink-0 rounded-[10px] px-5 text-sm font-semibold text-white transition-colors disabled:opacity-50 ${
                  group.is_member
                    ? "bg-vk-text hover:opacity-90 dark:bg-vk-dark-alt"
                    : "bg-vk-violet shadow-vk-btn-violet hover:bg-vk-violet-hover"
                }`}
              >
                {busy ? "Working…" : group.is_member ? "Leave group" : "Join group"}
              </button>
            ) : (
              <Link
                href="/login"
                className="h-12 shrink-0 rounded-[10px] bg-vk-violet px-5 py-3 text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
              >
                Sign in to join
              </Link>
            )}
          </div>
          {error && (
            <p role="alert" className="mt-4 text-sm font-semibold text-vk-error">
              {error}
            </p>
          )}
        </div>
      </section>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        {/* Timeline */}
        <main className="min-w-0 space-y-4">
          {user && canPost ? (
            <form
              onSubmit={(e) => void submitPost(e)}
              className="rounded-xl bg-white p-5 shadow-vk-card dark:bg-vk-dark-card"
            >
              <div className="flex gap-3">
                <Avatar
                  username={user.username}
                  displayName={user.display_name}
                  avatarUrl={user.avatar_url}
                />
                <textarea
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  rows={3}
                  maxLength={5000}
                  placeholder={`Share something with ${group.name}…`}
                  aria-label="Write a post in this group"
                  className="w-full resize-none rounded-xl border border-transparent bg-vk-card-alt px-3 py-2 text-[15px] font-medium leading-6 text-vk-text outline-none placeholder:text-vk-text-alt2 focus:border-vk-violet focus:bg-white dark:bg-vk-dark-alt dark:text-vk-dark-text dark:focus:bg-vk-dark-card"
                />
              </div>
              {postError && (
                <p role="alert" className="mt-2 text-sm font-semibold text-vk-error">
                  {postError}
                </p>
              )}
              <div className="mt-3 flex justify-end">
                <button
                  type="submit"
                  disabled={!body.trim() || posting}
                  className="h-12 rounded-[10px] bg-vk-violet px-6 text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover disabled:opacity-40"
                >
                  {posting ? "Posting…" : "Post"}
                </button>
              </div>
            </form>
          ) : (
            !user && (
              <section className="rounded-xl bg-white p-5 shadow-vk-card dark:bg-vk-dark-card">
                <p className="text-sm font-medium text-vk-text-alt">
                  <Link href="/login" className="font-semibold text-vk-violet hover:underline">
                    Sign in
                  </Link>{" "}
                  to post in this group.
                </p>
              </section>
            )
          )}

          {posts.length === 0 && (
            <div className="rounded-xl border border-dashed border-vk-border bg-white px-4 py-10 text-center shadow-vk-card dark:border-vk-dark-border dark:bg-vk-dark-card">
              <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
                Nothing posted here yet
              </h2>
              <p className="mx-auto mt-1 max-w-sm text-sm font-medium leading-6 text-vk-text-alt">
                Be the first to share something with this group.
              </p>
            </div>
          )}
          {posts.map((post) => (
            <PostCard key={post.id} post={post} />
          ))}
          {hasMore && (
            <button
              type="button"
              onClick={() => void loadMore()}
              disabled={loadingMore}
              className="h-12 w-full rounded-[10px] border border-vk-border bg-white text-sm font-semibold text-vk-text shadow-vk-card hover:bg-vk-highlight disabled:opacity-50 dark:border-vk-dark-border dark:bg-vk-dark-card dark:text-vk-dark-text dark:hover:bg-vk-dark-alt"
            >
              {loadingMore ? "Loading…" : "Load more"}
            </button>
          )}
        </main>

        {/* Members + invite */}
        <aside className="space-y-4">
          <section className="rounded-xl bg-white p-7 shadow-vk-card dark:bg-vk-dark-card">
            <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
              Members ({members.length})
            </h2>
            {members.length === 0 ? (
              <p className="mt-2 text-sm font-medium text-vk-text-alt">
                No members listed yet.
              </p>
            ) : (
              <ul className="mt-4 space-y-3">
                {members.slice(0, 12).map((m) => (
                  <li key={m.profile.id} className="flex items-center gap-3">
                    <Link href={`/u/${m.profile.username}`} className="shrink-0">
                      <Avatar
                        username={m.profile.username}
                        displayName={m.profile.display_name}
                        avatarUrl={m.profile.avatar_url}
                        size="sm"
                      />
                    </Link>
                    <span className="min-w-0 flex-1">
                      <Link
                        href={`/u/${m.profile.username}`}
                        className="block truncate text-sm font-semibold text-vk-text hover:underline dark:text-vk-dark-text"
                      >
                        {m.profile.display_name ?? m.profile.username}
                      </Link>
                      <span className="block text-xs font-medium text-vk-text-alt">
                        {m.role}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {members.length > 12 && (
              <p className="mt-3 text-xs font-medium text-vk-text-alt2">
                And {members.length - 12} more.
              </p>
            )}
          </section>

          {topics && topics.length > 0 && (
            <section className="rounded-xl bg-white p-7 shadow-vk-card dark:bg-vk-dark-card">
              <div className="flex items-baseline justify-between">
                <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
                  Discussions
                </h2>
                <Link
                  href="/forums"
                  className="text-xs font-semibold text-vk-cyan-dark hover:underline"
                >
                  All forums
                </Link>
              </div>
              <ul className="mt-4 space-y-3">
                {topics.map((t) => (
                  <li key={t.id}>
                    <Link href={`/forums/${t.id}`} className="block">
                      <span className="block text-sm font-semibold text-vk-text hover:underline dark:text-vk-dark-text">
                        {t.title}
                      </span>
                      <span className="mt-0.5 block text-xs font-medium text-vk-text-alt">
                        by {t.author} · {t.replies} repl{t.replies === 1 ? "y" : "ies"} ·{" "}
                        {timeAgo(t.created_at)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

        </aside>
      </div>
    </div>
  );
}
