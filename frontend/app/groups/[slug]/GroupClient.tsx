// Groups v1 — the group's own home (Discord's architecture,
// Telegram's broadcast/discussion split).
//
// Inside a group the left rail switches to the group's channels:
// an Announcements channel (admins only), text channels, forum
// channels (threaded topics) and voice rooms. Voice rooms are
// UI-ONLY in the demo — labelled "Voice rooms (demo preview)", never
// a fake live call.
//
// Joining runs Rules Screening: the group's rules (up to 10) are
// shown at join, the new member accepts them and picks interest
// roles before they can post. Join modes: open / request-to-join /
// invite link. Moderators get slow mode, keyword AutoMod, a report
// queue and the audit log.
//
// Outside demo mode the channel/role data has no backend yet, so the
// page falls back to the plain feed + members view it had before.
"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Avatar } from "../../../components/Avatar";
import { ChannelRow, channelKindLabel } from "../../../components/ChannelRow";
import { GroupHeader } from "../../../components/GroupHeader";
import { GroupLeaderboard } from "../../../components/Leaderboard";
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
import { IS_DEMO } from "../../../lib/demo";
import {
  GROUP_ROLES,
  getGroupDetail,
  type GroupChannel,
  type GroupDetail,
  type GroupReport,
  type GroupRoleId,
} from "../../../lib/demo-groups";
import {
  IconForum,
  IconGlobe,
  IconHeadphones,
  IconLock,
  IconMembers,
  IconModShield,
  IconPin,
} from "../../../components/icons";

const ROLE_ORDER: GroupRoleId[] = ["owner", "admin", "moderator", "member"];

function roleLabel(role: GroupRoleId): string {
  return GROUP_ROLES.find((r) => r.id === role)?.name ?? role;
}

function roleColor(role: GroupRoleId): string {
  return GROUP_ROLES.find((r) => r.id === role)?.color ?? "#8f91ac";
}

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

  // Groups v1 state (demo only — detail is null outside demo mode).
  const detail: GroupDetail | null = useMemo(
    () => (IS_DEMO && group ? getGroupDetail(slug, group) : null),
    [slug, group],
  );
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null);
  const [showJoin, setShowJoin] = useState(false);
  const [rulesAccepted, setRulesAccepted] = useState(false);
  const [pickedRoles, setPickedRoles] = useState<Set<string>>(new Set());
  const [requestSent, setRequestSent] = useState(false);
  const [slowModes, setSlowModes] = useState<Record<string, number>>({});
  const [automod, setAutomod] = useState<string[]>([]);
  const [newKeyword, setNewKeyword] = useState("");
  const [reports, setReports] = useState<GroupReport[]>([]);

  const selectedChannel: GroupChannel | null = useMemo(() => {
    if (!detail) return null;
    return (
      detail.channels.find((c) => c.id === selectedChannelId) ??
      detail.channels[0] ??
      null
    );
  }, [detail, selectedChannelId]);

  // My role in this group (for the mod panel + announcements posting).
  const myRole: GroupRoleId | null = useMemo(() => {
    if (!user || !group) return null;
    if (groupOwnerName(group) === user.username) return "owner";
    const me = members.find((m) => m.profile.username === user.username);
    if (!me) return null;
    return me.role === "admin" || me.role === "moderator" ? me.role : "member";
  }, [user, group, members]);

  const isMod =
    myRole === "owner" || myRole === "admin" || myRole === "moderator";

  useEffect(() => {
    if (!detail) return;
    setSelectedChannelId(detail.channels[0]?.id ?? null);
    setSlowModes(
      Object.fromEntries(
        detail.channels.map((c) => [c.id, c.slowModeSeconds]),
      ),
    );
    setAutomod(detail.automodKeywords);
    setReports(detail.reports);
  }, [detail]);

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

  // Join after Rules Screening: open groups and invite-link groups
  // join through the API; request-to-join groups only record the
  // request (an admin approves it — in the demo there is no admin
  // inbox yet, so the state is shown honestly as "sent").
  const confirmJoin = async () => {
    if (!detail || !group) return;
    if (detail.joinMode === "request") {
      setRequestSent(true);
      setShowJoin(false);
      return;
    }
    setShowJoin(false);
    await toggleJoin();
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

  const togglePickedRole = (id: string) => {
    setPickedRoles((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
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

  // -- Shared bits: composer + post list -------------------------------
  const composer = user && canPost && (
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
  );

  const postList = (
    <>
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
    </>
  );

  // -- Legacy view (no channel data: the real app, for now) ------------
  if (!detail) {
    return (
      <div>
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
          <main className="min-w-0 space-y-4">
            {composer}
            {!user && (
              <section className="rounded-xl bg-white p-5 shadow-vk-card dark:bg-vk-dark-card">
                <p className="text-sm font-medium text-vk-text-alt">
                  <Link href="/login" className="font-semibold text-vk-violet hover:underline">
                    Sign in
                  </Link>{" "}
                  to post in this group.
                </p>
              </section>
            )}
            {postList}
          </main>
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

  // -- Groups v1 view (demo) -------------------------------------------
  const channelGroups: { label: string; channels: GroupChannel[] }[] = [
    {
      label: "Announcements",
      channels: detail.channels.filter((c) => c.kind === "announcements"),
    },
    {
      label: "Text channels",
      channels: detail.channels.filter((c) => c.kind === "text"),
    },
    {
      label: "Topic forums",
      channels: detail.channels.filter((c) => c.kind === "forum"),
    },
    {
      label: "Voice rooms · demo preview",
      channels: detail.channels.filter((c) => c.kind === "voice"),
    },
  ].filter((g) => g.channels.length > 0);

  const membersByRole = ROLE_ORDER.map((role) => ({
    role,
    members: detail.membersByRole.filter((m) => m.role === role),
  })).filter((g) => g.members.length > 0);

  const voiceMembers =
    selectedChannel?.kind === "voice"
      ? detail.membersByRole.slice(0, selectedChannel.inVoice ?? 0)
      : [];

  const openReports = reports.filter((r) => r.status === "open");

  return (
    <div>
      <GroupHeader
        group={group}
        detail={detail}
        isMember={group.is_member}
        busy={busy}
        onJoinClick={() => setShowJoin(true)}
        onLeave={() => void toggleJoin()}
      />
      {error && (
        <p role="alert" className="mt-4 text-sm font-semibold text-vk-error">
          {error}
        </p>
      )}
      {requestSent && (
        <p className="mt-4 rounded-xl border border-vk-cyan/30 bg-cyan-50 px-4 py-3 text-sm font-semibold text-vk-cyan-dark dark:bg-cyan-950/40">
          Request sent — an admin will review it. In the demo there is no
          admin inbox yet, so nothing else happens.
        </p>
      )}

      {/* Rules Screening — shown at join, before the member can post. */}
      {showJoin && !group.is_member && (
        <section className="mt-4 rounded-xl bg-white p-7 shadow-vk-card dark:bg-vk-dark-card">
          <h2 className="text-lg font-semibold text-vk-text dark:text-vk-dark-text">
            Before you join {group.name}
          </h2>
          <p className="mt-1 text-sm font-medium leading-6 text-vk-text-alt">
            Every group has rules. Read them, accept them, pick your
            interests — then you can post.
          </p>
          <ol className="mt-4 space-y-3">
            {detail.rules.map((rule, i) => (
              <li key={rule.id} className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-vk-violet/10 text-xs font-bold text-vk-violet dark:bg-vk-violet/20 dark:text-vk-cyan-light">
                  {i + 1}
                </span>
                <span>
                  <span className="block text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                    {rule.title}
                  </span>
                  <span className="block text-sm font-medium leading-6 text-vk-text-alt">
                    {rule.detail}
                  </span>
                </span>
              </li>
            ))}
          </ol>
          {detail.interestRoles.length > 0 && (
            <div className="mt-5">
              <h3 className="text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                Pick your interests
              </h3>
              <p className="mt-0.5 text-xs font-medium text-vk-text-alt">
                Self-assignable roles — they show next to your name in the
                group.
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {detail.interestRoles.map((r) => {
                  const picked = pickedRoles.has(r.id);
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => togglePickedRole(r.id)}
                      aria-pressed={picked}
                      className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                        picked
                          ? "border-transparent text-white"
                          : "border-vk-border text-vk-text-alt hover:border-vk-violet hover:text-vk-violet dark:border-vk-dark-border dark:text-vk-dark-muted"
                      }`}
                      style={picked ? { backgroundColor: r.color } : undefined}
                    >
                      {r.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <label className="mt-5 flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={rulesAccepted}
              onChange={(e) => setRulesAccepted(e.target.checked)}
              className="mt-1 accent-[#615dfa]"
            />
            <span className="text-sm font-semibold text-vk-text dark:text-vk-dark-text">
              I have read the rules and I agree to follow them.
            </span>
          </label>
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => void confirmJoin()}
              disabled={!rulesAccepted || busy}
              className="h-12 rounded-[10px] bg-vk-violet px-5 text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover disabled:opacity-40"
            >
              {busy
                ? "Working…"
                : detail.joinMode === "request"
                  ? "Send join request"
                  : detail.joinMode === "invite"
                    ? "Join with invite link"
                    : "Join group"}
            </button>
            <button
              type="button"
              onClick={() => setShowJoin(false)}
              className="h-12 rounded-[10px] px-5 text-sm font-semibold text-vk-text-alt hover:bg-vk-highlight dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
            >
              Cancel
            </button>
          </div>
        </section>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)_300px]">
        {/* Channel rail — the group's nav (Discord's model). */}
        <nav
          aria-label="Group channels"
          className="rounded-xl bg-white p-4 shadow-vk-card dark:bg-vk-dark-card lg:sticky lg:top-4 lg:self-start"
        >
          <Link
            href="/groups"
            className="mb-3 block text-xs font-semibold text-vk-cyan-dark hover:underline"
          >
            ← All groups
          </Link>
          {channelGroups.map((g) => (
            <div key={g.label} className="mt-3 first:mt-0">
              <h3 className="px-2.5 pb-1 text-[11px] font-bold uppercase tracking-wide text-vk-text-alt2">
                {g.label}
              </h3>
              <ul className="space-y-0.5">
                {g.channels.map((c) => (
                  <li key={c.id}>
                    <ChannelRow
                      channel={{ ...c, slowModeSeconds: slowModes[c.id] ?? c.slowModeSeconds }}
                      active={selectedChannel?.id === c.id}
                      onSelect={(ch) => setSelectedChannelId(ch.id)}
                    />
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <p className="mt-4 border-t border-vk-divider px-2.5 pt-3 text-[11px] font-medium leading-5 text-vk-text-alt2 dark:border-vk-dark-border">
            Channels are added only when one gets too noisy — a group
            starts with 8–12, not 40.
          </p>
        </nav>

        {/* Active channel */}
        <main className="min-w-0 space-y-4">
          {selectedChannel && (
            <div className="rounded-xl bg-white px-5 py-4 shadow-vk-card dark:bg-vk-dark-card">
              <h2 className="flex flex-wrap items-center gap-2 text-base font-semibold text-vk-text dark:text-vk-dark-text">
                {selectedChannel.kind === "voice" ? (
                  <IconHeadphones className="h-5 w-5 text-vk-text-alt2" />
                ) : selectedChannel.kind === "forum" ? (
                  <IconForum className="h-5 w-5 text-vk-text-alt2" />
                ) : (
                  <span className="text-vk-text-alt2">#</span>
                )}
                {selectedChannel.name}
                <span className="rounded-full bg-vk-highlight px-2 py-0.5 text-[11px] font-bold uppercase text-vk-text-alt2 dark:bg-vk-dark-alt">
                  {channelKindLabel(selectedChannel.kind)}
                </span>
              </h2>
              <p className="mt-1 text-sm font-medium leading-6 text-vk-text-alt">
                {selectedChannel.description}
              </p>
              {(slowModes[selectedChannel.id] ?? 0) > 0 && (
                <p className="mt-1 text-xs font-semibold text-vk-text-alt2">
                  Slow mode is on: one message every{" "}
                  {slowModes[selectedChannel.id]}s.
                </p>
              )}
            </div>
          )}

          {selectedChannel?.kind === "announcements" && (
            <>
              <p className="rounded-xl bg-vk-violet/5 px-4 py-3 text-xs font-semibold text-vk-text-alt dark:bg-vk-violet/10">
                Announcements are posted by admins only — this is the
                group&apos;s broadcast channel.
              </p>
              {detail.pinned.map((p) => (
                <article
                  key={p.id}
                  className="rounded-xl bg-white p-5 shadow-vk-card dark:bg-vk-dark-card"
                >
                  <p className="flex items-center gap-2 text-xs font-semibold text-vk-text-alt2">
                    <IconPin className="h-4 w-4" />
                    Pinned by {p.author} · {timeAgo(p.created_at)}
                  </p>
                  <p className="mt-2 text-sm font-medium leading-6 text-vk-text dark:text-vk-dark-text">
                    {p.body}
                  </p>
                </article>
              ))}
              {isMod && composer}
              {postList}
            </>
          )}

          {selectedChannel?.kind === "text" && (
            <>
              {composer}
              {!user && (
                <section className="rounded-xl bg-white p-5 shadow-vk-card dark:bg-vk-dark-card">
                  <p className="text-sm font-medium text-vk-text-alt">
                    <Link href="/login" className="font-semibold text-vk-violet hover:underline">
                      Sign in
                    </Link>{" "}
                    to post in this group.
                  </p>
                </section>
              )}
              {postList}
            </>
          )}

          {selectedChannel?.kind === "forum" && (
            <>
              {topics && topics.length > 0 ? (
                <section className="overflow-hidden rounded-xl bg-white shadow-vk-card dark:bg-vk-dark-card">
                  {topics.map((t, i) => (
                    <Link
                      key={t.id}
                      href={`/forums/${t.id}`}
                      className={`flex items-start gap-3 px-5 py-4 transition-colors hover:bg-vk-highlight dark:hover:bg-vk-dark-alt ${
                        i > 0 ? "border-t border-vk-divider dark:border-vk-dark-border" : ""
                      }`}
                    >
                      <IconForum className="mt-0.5 h-5 w-5 shrink-0 text-vk-text-alt2" />
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-vk-text hover:underline dark:text-vk-dark-text">
                          {t.title}
                        </span>
                        <span className="mt-0.5 block text-xs font-medium text-vk-text-alt">
                          by {t.author} · {t.replies} repl{t.replies === 1 ? "y" : "ies"} ·{" "}
                          {timeAgo(t.created_at)}
                        </span>
                      </span>
                    </Link>
                  ))}
                </section>
              ) : (
                <div className="rounded-xl border border-dashed border-vk-border bg-white px-4 py-10 text-center shadow-vk-card dark:border-vk-dark-border dark:bg-vk-dark-card">
                  <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
                    No topics yet
                  </h2>
                  <p className="mx-auto mt-1 max-w-sm text-sm font-medium leading-6 text-vk-text-alt">
                    Forum topics are one post per conversation — persistent
                    and searchable, unlike chat.
                  </p>
                </div>
              )}
              <Link
                href="/forums"
                className="inline-block text-sm font-semibold text-vk-cyan-dark hover:underline"
              >
                Browse all forums →
              </Link>
            </>
          )}

          {selectedChannel?.kind === "voice" && (
            <section className="rounded-xl bg-white p-7 shadow-vk-card dark:bg-vk-dark-card">
              <h2 className="flex items-center gap-2 text-base font-semibold text-vk-text dark:text-vk-dark-text">
                <IconHeadphones className="h-5 w-5 text-vk-text-alt2" />
                Voice rooms (demo preview)
              </h2>
              <p className="mt-2 text-sm font-medium leading-6 text-vk-text-alt">
                Voice rooms are drop-in: no call to start, just join and
                talk. In this demo they are UI-only — no live call happens,
                and nobody can hear you. The people below are shown as
                being in the room for the preview.
              </p>
              {voiceMembers.length > 0 ? (
                <ul className="mt-4 space-y-3">
                  {voiceMembers.map((m) => (
                    <li key={m.profile.id} className="flex items-center gap-3">
                      <Avatar
                        username={m.profile.username}
                        displayName={m.profile.display_name}
                        avatarUrl={m.profile.avatar_url}
                        size="sm"
                        online="online"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                          {m.profile.display_name ?? m.profile.username}
                        </span>
                        <span className="block text-xs font-medium text-vk-online">
                          In voice · speaking
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-4 text-sm font-medium text-vk-text-alt">
                  Nobody is in this room right now.
                </p>
              )}
              <button
                type="button"
                disabled
                title="Voice rooms are UI-only in the demo — no live call."
                className="mt-5 h-12 cursor-not-allowed rounded-[10px] bg-vk-violet px-5 text-sm font-semibold text-white opacity-40"
              >
                Join voice (demo preview)
              </button>
            </section>
          )}
        </main>

        {/* Right rail: rules, leaderboard, members by role, moderation. */}
        <aside className="space-y-4">
          {/* Rules — published here, not just a count in the header:
              every visitor can read them before joining, and the
              header's "Read the rules" link scrolls to this section.
              Joining still runs Rules Screening (accept + pick roles)
              before a member can post. */}
          <section
            id="group-rules"
            className="scroll-mt-20 rounded-xl bg-white p-7 shadow-vk-card dark:bg-vk-dark-card"
          >
            <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
              Group rules ({detail.rules.length})
            </h2>
            <p className="mt-1 text-xs font-medium leading-5 text-vk-text-alt">
              Read them before you join — every member agrees to follow
              them.
            </p>
            <ol className="mt-4 space-y-3">
              {detail.rules.map((rule, i) => (
                <li key={rule.id} className="flex gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-vk-violet/10 text-xs font-bold text-vk-violet dark:bg-vk-violet/20 dark:text-vk-cyan-light">
                    {i + 1}
                  </span>
                  <span>
                    <span className="block text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                      {rule.title}
                    </span>
                    <span className="block text-sm font-medium leading-6 text-vk-text-alt">
                      {rule.detail}
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          </section>

          <GroupLeaderboard groupSlug={slug} />

          <section className="rounded-xl bg-white p-7 shadow-vk-card dark:bg-vk-dark-card">
            <h2 className="flex items-center gap-2 text-base font-semibold text-vk-text dark:text-vk-dark-text">
              <IconMembers className="h-5 w-5 text-vk-text-alt2" />
              Members ({detail.membersByRole.length})
            </h2>
            {membersByRole.map((g) => (
              <div key={g.role} className="mt-4">
                <h3
                  className="text-[11px] font-bold uppercase tracking-wide"
                  style={{ color: roleColor(g.role) }}
                >
                  {roleLabel(g.role)} — {g.members.length}
                </h3>
                <ul className="mt-2 space-y-3">
                  {g.members.map((m) => (
                    <li key={m.profile.id} className="flex items-start gap-3">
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
                          className="block truncate text-sm font-semibold hover:underline"
                          style={{ color: roleColor(g.role) }}
                        >
                          {m.profile.display_name ?? m.profile.username}
                        </Link>
                        {(m.interestRoles.length > 0 || m.earnedRoles.length > 0) && (
                          <span className="mt-1 flex flex-wrap gap-1">
                            {m.interestRoles.map((r) => (
                              <span
                                key={r}
                                className="rounded-full bg-vk-violet/10 px-2 py-0.5 text-[10px] font-bold text-vk-violet dark:bg-vk-violet/20 dark:text-vk-cyan-light"
                              >
                                {r}
                              </span>
                            ))}
                            {m.earnedRoles.map((r) => (
                              <span
                                key={r}
                                className="rounded-full bg-vk-highlight px-2 py-0.5 text-[10px] font-bold text-vk-text-alt2 dark:bg-vk-dark-alt"
                              >
                                {r}
                              </span>
                            ))}
                          </span>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>

          {isMod && (
            <section className="rounded-xl bg-white p-7 shadow-vk-card dark:bg-vk-dark-card">
              <h2 className="flex items-center gap-2 text-base font-semibold text-vk-text dark:text-vk-dark-text">
                <IconModShield className="h-5 w-5 text-vk-text-alt2" />
                Moderation
              </h2>
              <p className="mt-1 text-xs font-medium leading-5 text-vk-text-alt">
                You are a {myRole} here. Changes below are demo-only — they
                reset when the page reloads.
              </p>

              <h3 className="mt-5 text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                Slow mode
              </h3>
              <label className="mt-2 flex items-center gap-2 text-xs font-semibold text-vk-text-alt">
                {selectedChannel ? `#${selectedChannel.name}` : "Channel"}
                <select
                  value={slowModes[selectedChannel?.id ?? ""] ?? 0}
                  disabled={!selectedChannel}
                  onChange={(e) =>
                    setSlowModes((prev) => ({
                      ...prev,
                      [selectedChannel?.id ?? ""]: Number(e.target.value),
                    }))
                  }
                  className="h-9 rounded-[10px] border border-vk-border bg-white px-2 text-sm font-semibold text-vk-text outline-none dark:border-vk-dark-border dark:bg-vk-dark-card dark:text-vk-dark-text"
                >
                  {[0, 10, 30, 60, 300].map((s) => (
                    <option key={s} value={s}>
                      {s === 0 ? "Off" : `${s}s between messages`}
                    </option>
                  ))}
                </select>
              </label>

              <h3 className="mt-5 text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                Keyword AutoMod
              </h3>
              <p className="mt-0.5 text-xs font-medium text-vk-text-alt">
                Messages containing these words are held for review.
              </p>
              <ul className="mt-2 space-y-1.5">
                {automod.map((k) => (
                  <li
                    key={k}
                    className="flex items-center justify-between gap-2 rounded-lg bg-vk-card-alt px-3 py-2 text-sm font-semibold text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"
                  >
                    <span className="truncate">{k}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setAutomod((prev) => prev.filter((x) => x !== k))
                      }
                      className="shrink-0 text-xs font-semibold text-vk-error hover:underline"
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const kw = newKeyword.trim().toLowerCase();
                  if (!kw || automod.includes(kw)) return;
                  setAutomod((prev) => [...prev, kw]);
                  setNewKeyword("");
                }}
                className="mt-2 flex gap-2"
              >
                <input
                  type="text"
                  value={newKeyword}
                  onChange={(e) => setNewKeyword(e.target.value)}
                  placeholder="Add a keyword…"
                  aria-label="Add an AutoMod keyword"
                  className="h-10 min-w-0 flex-1 rounded-xl border border-vk-border bg-vk-card-alt px-3 text-sm font-semibold outline-none placeholder:text-sm placeholder:font-medium placeholder:text-vk-text-alt2 focus:border-vk-violet focus:bg-white dark:border-vk-dark-border dark:bg-vk-dark-alt dark:text-vk-dark-text dark:focus:bg-vk-dark-card"
                />
                <button
                  type="submit"
                  disabled={!newKeyword.trim()}
                  className="h-10 shrink-0 rounded-[10px] bg-vk-violet px-4 text-xs font-semibold text-white hover:bg-vk-violet-hover disabled:opacity-40"
                >
                  Add
                </button>
              </form>

              <h3 className="mt-5 text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                Reports {openReports.length > 0 && `(${openReports.length} open)`}
              </h3>
              {reports.length === 0 ? (
                <p className="mt-1 text-xs font-medium text-vk-text-alt">
                  No reports — the queue is empty.
                </p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {reports.map((r) => (
                    <li
                      key={r.id}
                      className="rounded-lg bg-vk-card-alt px-3 py-2 dark:bg-vk-dark-alt"
                    >
                      <p className="text-xs font-semibold text-vk-text dark:text-vk-dark-text">
                        {r.reason} — {r.target}
                      </p>
                      <p className="mt-0.5 text-[11px] font-medium text-vk-text-alt">
                        Reported by {r.reporter} · {timeAgo(r.created_at)} ·{" "}
                        {r.status}
                      </p>
                      {r.status === "open" && (
                        <span className="mt-1.5 flex gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setReports((prev) =>
                                prev.map((x) =>
                                  x.id === r.id ? { ...x, status: "resolved" } : x,
                                ),
                              )
                            }
                            className="text-[11px] font-semibold text-vk-cyan-dark hover:underline"
                          >
                            Resolve
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setReports((prev) =>
                                prev.map((x) =>
                                  x.id === r.id ? { ...x, status: "dismissed" } : x,
                                ),
                              )
                            }
                            className="text-[11px] font-semibold text-vk-text-alt hover:underline"
                          >
                            Dismiss
                          </button>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              <h3 className="mt-5 text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                Audit log
              </h3>
              <ul className="mt-2 space-y-2">
                {detail.auditLog.map((entry) => (
                  <li
                    key={entry.id}
                    className="text-xs font-medium leading-5 text-vk-text-alt"
                  >
                    <span className="font-semibold text-vk-text dark:text-vk-dark-text">
                      {entry.action}
                    </span>{" "}
                    by {entry.actor}
                    {entry.target ? ` — ${entry.target}` : ""} ·{" "}
                    {timeAgo(entry.created_at)}
                    {entry.note && (
                      <span className="block text-vk-text-alt2">{entry.note}</span>
                    )}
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
