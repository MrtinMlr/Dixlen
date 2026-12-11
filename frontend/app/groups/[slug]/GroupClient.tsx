// Group page. Three tabs max (Hick): Discussion first, then Members,
// then About. Channels, roles, rules and moderation are secondary and
// live in About or behind one channel picker, so they never compete
// with the conversation. Rules are readable before joining, joining
// runs rules screening, and the composer always says where a post
// goes and who can see it. Voice rooms are UI-only in the demo and
// labelled as a preview.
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
  const [tab, setTab] = useState<"discussion" | "members" | "about">(
    "discussion",
  );
  const [safetyNotice, setSafetyNotice] = useState("");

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
      <div aria-label="Loading group" className="dx-card animate-pulse overflow-hidden">
        <div className="h-28 bg-vk-highlight sm:h-36 dark:bg-vk-dark-alt" />
        <div className="space-y-2 px-4 py-5 sm:px-6">
          <div className="h-5 w-48 rounded bg-vk-highlight dark:bg-vk-dark-alt" />
          <div className="h-4 w-64 rounded bg-vk-highlight dark:bg-vk-dark-alt" />
        </div>
      </div>
    );
  }

  if (notFound || !group) {
    return (
      <div className="dx-card mx-auto max-w-2xl px-4 py-16 text-center">
        <h1 className="text-2xl font-semibold text-vk-text dark:text-vk-dark-text">
          No group here
        </h1>
        <p className="mt-2 font-medium text-vk-text-alt">
          {error || "There is no group with that address on Dixlen."}
        </p>
        <Link href="/groups" className="dx-btn dx-btn-primary mt-6">
          Browse groups
        </Link>
      </div>
    );
  }

  const canPost = group.is_member || group.visibility === "public";

  const tabBar = (
    <div role="tablist" aria-label="Group sections" className="dx-tabs mt-2">
      {(
        [
          ["discussion", "Discussion"],
          ["members", "Members"],
          ["about", "About"],
        ] as const
      ).map(([key, label]) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={tab === key}
          onClick={() => setTab(key)}
          className="dx-tab"
        >
          {label}
        </button>
      ))}
    </div>
  );

  // Report and block have no backend yet. They stay findable under
  // About and say so plainly instead of pretending to work.
  const safetyNotConnected = (what: string) => {
    setSafetyNotice(
      `${what} is not connected yet, so nothing was sent. The group rules and moderators are listed on this page.`,
    );
  };

  const safetySection = (
    <section className="dx-card p-5">
      <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
        Safety
      </h2>
      <p className="mt-1 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
        If something here breaks the rules, report it. Blocking stops a
        person from contacting you.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => safetyNotConnected("Reporting this group")}
          className="dx-btn dx-btn-secondary"
        >
          Report group
        </button>
        {groupOwnerName(group) && groupOwnerName(group) !== user?.username && (
          <button
            type="button"
            onClick={() =>
              safetyNotConnected(`Blocking @${groupOwnerName(group)}`)
            }
            className="dx-btn dx-btn-secondary"
          >
            Block @{groupOwnerName(group)}
          </button>
        )}
      </div>
      {safetyNotice && (
        <p
          role="status"
          className="mt-3 rounded-[10px] bg-vk-card-alt px-3.5 py-2.5 text-sm text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"
        >
          {safetyNotice}
        </p>
      )}
    </section>
  );

  // -- Shared bits: composer + post list -------------------------------
  const composer = user && canPost && (
    <form
      onSubmit={(e) => void submitPost(e)}
      className="dx-card p-4 sm:p-5"
    >
      <p className="mb-3 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
        Posting in{" "}
        <strong className="font-semibold text-vk-text dark:text-vk-dark-text">
          {group.name}
          {detail && selectedChannel ? `, #${selectedChannel.name}` : ""}
        </strong>
        .{" "}
        {(detail ? detail.visibility === "public" : group.visibility === "public")
          ? "Everyone can see this post."
          : "Only group members can see this post."}{" "}
        {detail && (
          <button
            type="button"
            onClick={() => setTab("about")}
            className="font-semibold text-vk-violet hover:underline"
          >
            Group rules apply
          </button>
        )}
      </p>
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
          placeholder={`Share something with ${group.name}`}
          aria-label="Write a post in this group"
          className="dx-input resize-none"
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
          className="dx-btn dx-btn-primary"
        >
          {posting ? "Posting…" : "Post"}
        </button>
      </div>
    </form>
  );

  const postList = (
    <>
      {posts.length === 0 && (
        <div className="dx-card px-4 py-10 text-center">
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
          className="dx-btn dx-btn-secondary w-full"
        >
          {loadingMore ? "Loading…" : "Load more"}
        </button>
      )}
    </>
  );

  // -- Legacy view (no channel data: the real app, for now) ------------
  // Same three tabs as the demo view, so the page never changes shape.
  if (!detail) {
    const isPrivate = group.visibility === "private";
    return (
      <div>
        <section className="dx-card overflow-hidden">
          <div className="relative h-28 overflow-hidden bg-vk-highlight sm:h-36 dark:bg-vk-dark-alt">
            <img
              src={assetUrl(group.cover_url ?? "/vk/default-cover.png")}
              alt=""
              aria-hidden="true"
              className="h-full w-full object-cover"
            />
          </div>
          <div className="px-4 pb-5 sm:px-6">
            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
              <div className="min-w-0 max-w-2xl">
                <span className="relative -mt-8 mb-2 flex h-16 w-16 items-center justify-center rounded-full bg-vk-violet text-2xl font-bold text-white ring-4 ring-white dark:ring-vk-dark-card">
                  {group.name.charAt(0)}
                </span>
                <h1 className="text-[22px] font-bold leading-tight text-vk-text dark:text-vk-dark-text">
                  {group.name}
                </h1>
                <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm text-vk-text-alt dark:text-vk-dark-muted">
                  <span className="inline-flex items-center gap-1">
                    {isPrivate ? (
                      <IconLock className="h-4 w-4" />
                    ) : (
                      <IconGlobe className="h-4 w-4" />
                    )}
                    {isPrivate ? "Members-only" : "Public"}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {groupMembersCount(group)} member
                    {groupMembersCount(group) === 1 ? "" : "s"}
                  </span>
                </p>
                {group.description && (
                  <p className="mt-2 text-sm leading-6 text-vk-text dark:text-vk-dark-text">
                    {group.description}
                  </p>
                )}
                <p className="mt-2 text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                  {isPrivate
                    ? "Anyone can find this group, but only members can see posts."
                    : "Anyone can find this group and see its posts."}
                </p>
              </div>
              <div className="shrink-0 pt-1">
                {!user ? (
                  <Link href="/login" className="dx-btn dx-btn-primary">
                    Sign in to join
                  </Link>
                ) : group.is_member ? (
                  <span className="dx-btn dx-btn-secondary cursor-default">
                    Joined
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => void toggleJoin()}
                    disabled={busy}
                    className="dx-btn dx-btn-primary"
                  >
                    {busy ? "Working…" : "Join group"}
                  </button>
                )}
              </div>
            </div>
            {error && (
              <p role="alert" className="mt-3 text-sm font-semibold text-vk-error">
                {error}
              </p>
            )}
          </div>
        </section>

        {tabBar}

        {tab === "discussion" && (
          <main className="mt-4 space-y-4">
            {composer}
            {user && !canPost && (
              <section className="dx-card p-5">
                <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
                  Members post here
                </h2>
                <p className="mt-1 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
                  You can look around first. Join the group when you want
                  to post.
                </p>
                <button
                  type="button"
                  onClick={() => void toggleJoin()}
                  disabled={busy}
                  className="dx-btn dx-btn-primary mt-3"
                >
                  {busy ? "Working…" : "Join group"}
                </button>
              </section>
            )}
            {!user && (
              <section className="dx-card p-5">
                <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
                  <Link href="/login" className="font-semibold text-vk-violet hover:underline">
                    Sign in
                  </Link>{" "}
                  to post in this group.
                </p>
              </section>
            )}
            {postList}
            {topics && topics.length > 0 && (
              <section className="dx-card p-5">
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
                    Discussions
                  </h2>
                  <Link
                    href="/forums"
                    className="inline-flex min-h-11 items-center text-sm font-semibold text-vk-violet hover:underline"
                  >
                    All forums
                  </Link>
                </div>
                <ul className="mt-2 divide-y divide-vk-divider dark:divide-vk-dark-border">
                  {topics.map((t) => (
                    <li key={t.id}>
                      <Link href={`/forums/${t.id}`} className="block min-h-11 py-3">
                        <span className="block text-sm font-semibold text-vk-text hover:underline dark:text-vk-dark-text">
                          {t.title}
                        </span>
                        <span className="mt-0.5 block text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                          by {t.author} · {t.replies} repl{t.replies === 1 ? "y" : "ies"} ·{" "}
                          {timeAgo(t.created_at)}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </main>
        )}

        {tab === "members" && (
          <section className="dx-card mt-4 p-5">
            <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
              Members ({members.length})
            </h2>
            {members.length === 0 ? (
              <p className="mt-2 text-sm text-vk-text-alt dark:text-vk-dark-muted">
                No members listed yet.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-vk-divider dark:divide-vk-dark-border">
                {members.map((m) => (
                  <li key={m.profile.id}>
                    <Link
                      href={`/u/${m.profile.username}`}
                      className="flex min-h-11 items-center gap-3 py-2.5"
                    >
                      <Avatar
                        username={m.profile.username}
                        displayName={m.profile.display_name}
                        avatarUrl={m.profile.avatar_url}
                        size="sm"
                        ring={false}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                          {m.profile.display_name ?? m.profile.username}
                        </span>
                        <span className="block text-[13px] capitalize text-vk-text-alt dark:text-vk-dark-muted">
                          {m.role}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {tab === "about" && (
          <div className="mt-4 space-y-4">
            <section className="dx-card p-5">
              <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
                About this group
              </h2>
              <dl className="mt-3 space-y-2.5 text-sm">
                <div className="flex flex-wrap gap-x-2">
                  <dt className="font-semibold text-vk-text dark:text-vk-dark-text">Visibility</dt>
                  <dd className="text-vk-text-alt dark:text-vk-dark-muted">
                    {isPrivate
                      ? "Members-only. Only members can see posts."
                      : "Public. Everyone can see posts."}
                  </dd>
                </div>
                <div className="flex flex-wrap gap-x-2">
                  <dt className="font-semibold text-vk-text dark:text-vk-dark-text">Created</dt>
                  <dd className="text-vk-text-alt dark:text-vk-dark-muted">
                    {timeAgo(group.created_at)}
                  </dd>
                </div>
                {groupOwnerName(group) && (
                  <div className="flex flex-wrap gap-x-2">
                    <dt className="font-semibold text-vk-text dark:text-vk-dark-text">Started by</dt>
                    <dd>
                      <Link
                        href={`/u/${groupOwnerName(group)}`}
                        className="font-semibold text-vk-violet hover:underline"
                      >
                        @{groupOwnerName(group)}
                      </Link>
                    </dd>
                  </div>
                )}
              </dl>
              {group.is_member && (
                <button
                  type="button"
                  onClick={() => void toggleJoin()}
                  disabled={busy}
                  className="dx-btn dx-btn-danger mt-4"
                >
                  {busy ? "Working…" : "Leave group"}
                </button>
              )}
            </section>
            {safetySection}
          </div>
        )}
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
      label: "Voice rooms (demo preview)",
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
        requestSent={requestSent}
        onJoinClick={() => setShowJoin(true)}
        onLeave={() => void toggleJoin()}
        onReadRules={() => setTab("about")}
      />
      {tabBar}
      {error && (
        <p role="alert" className="mt-4 text-sm font-semibold text-vk-error">
          {error}
        </p>
      )}
      {requestSent && (
        <p className="mt-4 rounded-[10px] bg-vk-card-alt px-4 py-3 text-sm text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text">
          Request sent. An admin will review it. In this demo there is no
          admin inbox yet, so nothing else happens.
        </p>
      )}

      {/* Rules Screening — shown at join, before the member can post. */}
      {showJoin && !group.is_member && (
        <section className="dx-card mt-4 p-4 sm:p-6" aria-label="Group rules before joining">
          <h2 className="text-lg font-semibold text-vk-text dark:text-vk-dark-text">
            Before you join {group.name}
          </h2>
          <p className="mt-1 text-sm font-medium leading-6 text-vk-text-alt">
            Read the rules and accept them before you join. Picking interests is optional.
          </p>
          <ol className="mt-4 space-y-3">
            {detail.rules.map((rule, i) => (
              <li key={rule.id} className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-vk-violet/10 text-xs font-bold text-vk-violet">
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
                These show next to your name in the group. You can skip this.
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
                      className="dx-chip min-h-11 px-4"
                    >
                      {r.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <label className="mt-5 flex min-h-11 cursor-pointer items-center gap-3">
            <input
              type="checkbox"
              checked={rulesAccepted}
              onChange={(e) => setRulesAccepted(e.target.checked)}
              className="h-5 w-5 shrink-0 accent-[#615dfa]"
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
              className="dx-btn dx-btn-primary"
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
              className="dx-btn dx-btn-secondary"
            >
              Cancel
            </button>
          </div>
        </section>
      )}

      {tab === "discussion" && (
      <main className="mt-4 min-w-0 space-y-4">
        {/* One channel picker instead of a permanent channel rail:
            the conversation stays the page, channels are a choice
            inside it. The full list also lives under About. */}
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-0 flex-1 sm:max-w-xs">
            <span className="dx-label">Channel</span>
            <select
              value={selectedChannel?.id ?? ""}
              onChange={(e) => setSelectedChannelId(e.target.value)}
              className="dx-input"
              aria-label="Choose a channel"
            >
              {channelGroups.map((g) => (
                <optgroup key={g.label} label={g.label}>
                  {g.channels.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.kind === "voice" || c.kind === "forum"
                        ? c.name
                        : `#${c.name}`}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <Link
            href="/groups"
            className="inline-flex min-h-11 items-center text-sm font-semibold text-vk-violet hover:underline"
          >
            All groups
          </Link>
        </div>

        {!group.is_member && !showJoin && (
          <section className="dx-card p-5">
            <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
              {detail.visibility === "public"
                ? "You are viewing as a guest"
                : "Members post here"}
            </h2>
            <p className="mt-1 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
              Look around first. The rules are under About, and joining
              asks you to accept them before you can post.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setShowJoin(true)}
                disabled={busy || requestSent}
                className="dx-btn dx-btn-primary"
              >
                {requestSent
                  ? "Request sent"
                  : detail.joinMode === "request"
                    ? "Request to join"
                    : "Join group"}
              </button>
              <button
                type="button"
                onClick={() => setTab("about")}
                className="dx-btn dx-btn-secondary"
              >
                Read the rules
              </button>
            </div>
          </section>
        )}
        {selectedChannel && (
          <div className="dx-card px-5 py-4">
            <h2 className="flex flex-wrap items-center gap-2 text-base font-semibold text-vk-text dark:text-vk-dark-text">
              {selectedChannel.kind === "voice" ? (
                <IconHeadphones className="h-5 w-5 text-vk-text-alt2" />
              ) : selectedChannel.kind === "forum" ? (
                <IconForum className="h-5 w-5 text-vk-text-alt2" />
              ) : (
                <span className="text-vk-text-alt2">#</span>
              )}
              {selectedChannel.name}
              <span className="rounded-full bg-vk-highlight px-2 py-0.5 text-xs font-medium text-vk-text-alt dark:bg-vk-dark-alt dark:text-vk-dark-muted">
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
            <p className="rounded-[10px] bg-vk-card-alt px-4 py-3 text-[13px] text-vk-text-alt dark:bg-vk-dark-alt dark:text-vk-dark-muted">
              Announcements are posted by admins only. This is the group broadcast channel.
            </p>
            {detail.pinned.map((p) => (
              <article
                key={p.id}
                className="dx-card p-5"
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
              <section className="dx-card p-5">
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
              <section className="dx-card overflow-hidden">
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
              <div className="dx-card px-4 py-10 text-center">
                <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
                  No topics yet
                </h2>
                <p className="mx-auto mt-1 max-w-sm text-sm font-medium leading-6 text-vk-text-alt">
                  Forum topics are one post per conversation, persistent and searchable.
                </p>
              </div>
            )}
            <Link
              href="/forums"
              className="inline-flex min-h-11 items-center text-sm font-semibold text-vk-violet hover:underline"
            >
              Browse all forums
            </Link>
          </>
        )}

        {selectedChannel?.kind === "voice" && (
          <section className="dx-card p-5">
            <h2 className="flex items-center gap-2 text-base font-semibold text-vk-text dark:text-vk-dark-text">
              <IconHeadphones className="h-5 w-5 text-vk-text-alt2" />
              Voice rooms (demo preview)
            </h2>
            <p className="mt-2 text-sm font-medium leading-6 text-vk-text-alt">
              Voice rooms are drop-in: no call to start, just join and talk. In this demo they are UI-only. No live call happens,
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
                      <span className="block text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                        In voice (demo preview)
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
              title="Voice rooms are UI-only in the demo. No live call."
              className="dx-btn dx-btn-primary mt-5 cursor-not-allowed"
            >
              Join voice (demo preview)
            </button>
          </section>
        )}
      </main>
      )}

      {tab === "members" && (
        <div className="mt-4 space-y-4">
        <section className="dx-card p-5">
          <h2 className="flex items-center gap-2 text-base font-semibold text-vk-text dark:text-vk-dark-text">
            <IconMembers className="h-5 w-5 text-vk-text-alt2" />
            Members ({detail.membersByRole.length})
          </h2>
          {membersByRole.map((g) => (
            <div key={g.role} className="mt-4">
              <h3 className="text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                {roleLabel(g.role)} ({g.members.length})
              </h3>
              <ul className="mt-2 space-y-3">
                {g.members.map((m) => (
                  <li key={m.profile.id} className="flex min-h-11 items-center gap-3">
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
                      {(m.interestRoles.length > 0 || m.earnedRoles.length > 0) && (
                        <span className="mt-1 flex flex-wrap gap-1">
                          {m.interestRoles.map((r) => (
                            <span
                              key={r}
                              className="rounded-full bg-vk-violet/10 px-2 py-0.5 text-xs font-medium text-vk-violet"
                            >
                              {r}
                            </span>
                          ))}
                          {m.earnedRoles.map((r) => (
                            <span
                              key={r}
                              className="rounded-full bg-vk-highlight px-2 py-0.5 text-xs font-medium text-vk-text-alt dark:bg-vk-dark-alt dark:text-vk-dark-muted"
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
          <GroupLeaderboard groupSlug={slug} />
        </div>
      )}

      {tab === "about" && (
        <div className="mt-4 space-y-4">
        <section
          id="group-rules"
          className="dx-card scroll-mt-20 p-5"
        >
          <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
            Group rules ({detail.rules.length})
          </h2>
          <p className="mt-1 text-xs font-medium leading-5 text-vk-text-alt">
            Every member agrees to follow these. Moderators can remove posts that break them.
          </p>
          <ol className="mt-4 space-y-3">
            {detail.rules.map((rule, i) => (
              <li key={rule.id} className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-vk-violet/10 text-xs font-bold text-vk-violet">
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
      <section className="dx-card p-5">
        <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
          Channels
        </h2>
        <p className="mt-1 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
          Pick a channel to open it in Discussion.
        </p>
        {channelGroups.map((g) => (
          <div key={g.label} className="mt-4">
            <h3 className="px-2.5 pb-1 text-[13px] font-semibold text-vk-text-alt dark:text-vk-dark-muted">
              {g.label}
            </h3>
            <ul className="space-y-0.5">
              {g.channels.map((c) => (
                <li key={c.id}>
                  <ChannelRow
                    channel={{ ...c, slowModeSeconds: slowModes[c.id] ?? c.slowModeSeconds }}
                    active={selectedChannel?.id === c.id}
                    onSelect={(ch) => { setSelectedChannelId(ch.id); setTab("discussion"); }}
                  />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>
          <section className="dx-card p-5">
            <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
              Roles
            </h2>
            <ul className="mt-3 space-y-3">
              {GROUP_ROLES.map((r) => (
                <li key={r.id} className="text-sm leading-6">
                  <span className="font-semibold text-vk-text dark:text-vk-dark-text">
                    {r.name}
                  </span>
                  <span className="text-vk-text-alt dark:text-vk-dark-muted">
                    {" "}{r.description} Can: {r.permissions.join(", ").toLowerCase()}.
                  </span>
                </li>
              ))}
            </ul>
            {(detail.joinMode === "invite" || group.is_member) && (
              <p className="mt-4 break-all rounded-[10px] bg-vk-card-alt px-3.5 py-2.5 text-sm text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text">
                Invite link: {detail.inviteCode}
              </p>
            )}
          </section>
          {safetySection}
        {isMod && (
          <section className="dx-card p-5">
            <h2 className="flex items-center gap-2 text-base font-semibold text-vk-text dark:text-vk-dark-text">
              <IconModShield className="h-5 w-5 text-vk-text-alt2" />
              Moderation
            </h2>
            <p className="mt-1 text-xs font-medium leading-5 text-vk-text-alt">
              You are a {myRole} here. Changes below are demo-only and reset when the page reloads.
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
                className="dx-input w-auto"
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
                  className="flex min-h-11 items-center justify-between gap-2 rounded-[10px] bg-vk-card-alt px-3 py-2 text-sm font-semibold text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"
                >
                  <span className="truncate">{k}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setAutomod((prev) => prev.filter((x) => x !== k))
                    }
                    className="inline-flex min-h-11 shrink-0 items-center text-sm font-semibold text-vk-error hover:underline"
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
                placeholder="Add a keyword"
                aria-label="Add an AutoMod keyword"
                className="dx-input min-w-0 flex-1"
              />
              <button
                type="submit"
                disabled={!newKeyword.trim()}
                className="dx-btn dx-btn-primary shrink-0"
              >
                Add
              </button>
            </form>

            <h3 className="mt-5 text-sm font-semibold text-vk-text dark:text-vk-dark-text">
              Reports {openReports.length > 0 && `(${openReports.length} open)`}
            </h3>
            {reports.length === 0 ? (
              <p className="mt-1 text-xs font-medium text-vk-text-alt">
                No reports. The queue is empty.
              </p>
            ) : (
              <ul className="mt-2 space-y-2">
                {reports.map((r) => (
                  <li
                    key={r.id}
                    className="rounded-[10px] bg-vk-card-alt px-3 py-2 dark:bg-vk-dark-alt"
                  >
                    <p className="text-xs font-semibold text-vk-text dark:text-vk-dark-text">
                      {r.reason}: {r.target}
                    </p>
                    <p className="mt-0.5 text-[13px] text-vk-text-alt">
                      Reported by {r.reporter} · {timeAgo(r.created_at)} ·{" "}
                      {r.status}
                    </p>
                    {r.status === "open" && (
                      <span className="flex gap-4">
                        <button
                          type="button"
                          onClick={() =>
                            setReports((prev) =>
                              prev.map((x) =>
                                x.id === r.id ? { ...x, status: "resolved" } : x,
                              ),
                            )
                          }
                          className="inline-flex min-h-11 items-center text-sm font-semibold text-vk-violet hover:underline"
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
                          className="inline-flex min-h-11 items-center text-sm font-semibold text-vk-text-alt hover:underline dark:text-vk-dark-muted"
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
                  {entry.target ? `: ${entry.target}` : ""} ·{" "}
                  {timeAgo(entry.created_at)}
                  {entry.note && (
                    <span className="block text-vk-text-alt2">{entry.note}</span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
        </div>
      )}
    </div>
  );
}
