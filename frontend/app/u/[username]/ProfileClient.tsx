"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Avatar } from "../../../components/Avatar";
import { BadgesTab } from "../../../components/BadgesTab";
import { CollectionsTab } from "../../../components/Collections";
import { Highlights } from "../../../components/Highlights";
import { PostCard } from "../../../components/PostCard";
import {
  api,
  ApiError,
  fmtK,
  timeAgo,
  type GroupView,
  type PostView,
  type ProfileView,
} from "../../../lib/api";
import { useAuth } from "../../../lib/auth";
import { assetUrl } from "../../../lib/asset";
import { IS_DEMO } from "../../../lib/demo";
import { DEMO_FOLLOWING, demoProfile } from "../../../lib/demo-data";
import {
  PINS_MAX,
  groupsForUser,
  isCloseFriend,
  isPinned,
  pinnedFirst,
  toggleCloseFriend,
  togglePin,
} from "../../../lib/demo-identity";
import { levelForPoints, nextRank, rankForPoints } from "../../../lib/rank";
import {
  IconLock,
  IconMessage,
  IconPinned,
  IconUsers,
} from "../../../components/icons";

// The template's profile header shows the country as a fourth stat
// (flag + name) next to Posts / Friends / Visits. Flags are emoji
// stand-ins — the template uses flag images, which the zip doesn't ship.
function countryOf(location: string | null): { flag: string; name: string } | null {
  if (!location) return null;
  const l = location.toLowerCase();
  if (l.includes("japan")) return { flag: "🇯🇵", name: "Japan" };
  if (l.includes("korea")) return { flag: "🇰🇷", name: "South Korea" };
  if (l.includes("uk") || l.includes("london") || l.includes("united kingdom"))
    return { flag: "🇬🇧", name: "UK" };
  if (
    l.includes("usa") ||
    l.includes("united states") ||
    l.includes(", tx") ||
    l.includes(", or") ||
    l.includes(", ca") ||
    l.includes(", ny")
  )
    return { flag: "🇺🇸", name: "USA" };
  return null;
}

const INPUT_CLS =
  "h-12 w-full rounded-xl border border-vk-border bg-vk-card-alt px-4 text-base font-semibold outline-none placeholder:text-sm placeholder:font-medium placeholder:text-vk-text-alt2 focus:border-vk-violet focus:bg-white dark:border-vk-dark-border dark:bg-vk-dark-alt dark:text-vk-dark-text dark:focus:bg-vk-dark-card";

type ProfileTab = "posts" | "media" | "saved" | "groups" | "badges";

const TABS: { key: ProfileTab; label: string; lock?: boolean }[] = [
  { key: "posts", label: "Posts" },
  { key: "media", label: "Media" },
  { key: "saved", label: "Saved", lock: true },
  { key: "groups", label: "Groups" },
  { key: "badges", label: "Badges" },
];

export default function ProfileClient({ username }: { username: string }) {
  const { user: me, token, refreshMe } = useAuth();
  const router = useRouter();
  const [profile, setProfile] = useState<ProfileView | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editError, setEditError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [actionError, setActionError] = useState("");
  // A cover image that fails to load hides instead of showing a broken
  // image; the gradient + hex-pattern cover behind it stays.
  const [coverFailed, setCoverFailed] = useState(false);

  // Social state for other people's profiles
  const [following, setFollowing] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);

  // Own profile extras
  const [userPosts, setUserPosts] = useState<PostView[]>([]);
  // All feed posts, for resolving saved-post ids in the Saved tab.
  const [allPosts, setAllPosts] = useState<PostView[]>([]);
  // Tab slider: Posts / Media / Saved / Groups / Badges — slim text
  // tabs, X-style (research §3).
  const [tab, setTab] = useState<ProfileTab>("posts");
  // Close Friends manager (own profile only).
  const [closeFriendsOpen, setCloseFriendsOpen] = useState(false);
  const [closeFriendCandidates, setCloseFriendCandidates] = useState<
    ProfileView[]
  >(IS_DEMO ? DEMO_FOLLOWING.map((u) => demoProfile(u)) : []);
  // Groups the profile belongs to (non-demo, own profile: fetched).
  const [myGroups, setMyGroups] = useState<GroupView[]>([]);
  const [pinNote, setPinNote] = useState("");

  const [form, setForm] = useState({
    display_name: "",
    bio: "",
    avatar_url: "",
    cover_url: "",
    location: "",
    website: "",
  });

  useEffect(() => {
    if (!username) return;
    setLoading(true);
    setNotFound(false);
    api
      .profile(username)
      .then((p) => {
        setProfile(p);
        setForm({
          display_name: p.display_name ?? "",
          bio: p.bio ?? "",
          avatar_url: p.avatar_url ?? "",
          cover_url: p.cover_url ?? "",
          location: p.location ?? "",
          website: p.website ?? "",
        });
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 404) setNotFound(true);
      })
      .finally(() => setLoading(false));
  }, [username]);

  const isOwn = !!me && profile !== null && me.username === profile.username;
  const rank = profile ? rankForPoints(profile.points) : null;
  const upcoming = profile ? nextRank(profile.points) : null;

  const loadSocial = useCallback(async () => {
    if (!token || !profile || isOwn) return;
    try {
      const status = await api.followStatus(token, profile.username);
      setFollowing(status.following);
    } catch {
      setFollowing(false);
    }
  }, [token, profile, isOwn]);

  useEffect(() => {
    void loadSocial();
  }, [loadSocial]);

  // Posts for ANY profile — the feed is paged through (up to 5 pages)
  // so the profile shows every post, not just the first page, and the
  // Saved tab can resolve posts from other people. There is no per-user
  // posts endpoint yet.
  useEffect(() => {
    if (!profile) return;
    let cancelled = false;
    (async () => {
      let all: PostView[] = [];
      let cursor: { before: string; before_id: string } | undefined;
      for (let i = 0; i < 5; i++) {
        const res = await api.feed(token, cursor);
        all = [...all, ...res.posts];
        if (!res.next_before || !res.next_before_id) break;
        cursor = { before: res.next_before, before_id: res.next_before_id };
      }
      if (cancelled) return;
      setAllPosts(all);
      setUserPosts(
        all.filter((p) => p.author.username === profile.username),
      );
    })().catch(() => {
      if (!cancelled) {
        setAllPosts([]);
        setUserPosts([]);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [profile, token]);

  // Own profile extras (non-demo): Close Friends candidates + member
  // groups. Demo uses the fixed demo graph.
  useEffect(() => {
    if (!isOwn || !token || IS_DEMO) return;
    let cancelled = false;
    api
      .followingList(token)
      .then((res) => {
        if (!cancelled) setCloseFriendCandidates(res.following);
      })
      .catch(() => {
        /* Close Friends list stays empty */
      });
    api
      .groups(token, { limit: 50 })
      .then((res) => {
        if (!cancelled)
          setMyGroups(res.groups.filter((g) => g.is_member));
      })
      .catch(() => {
        /* Groups tab stays empty */
      });
    return () => {
      cancelled = true;
    };
  }, [isOwn, token]);

  const resolvePost = useCallback(
    (id: string) => allPosts.find((p) => p.id === id),
    [allPosts],
  );

  const saveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || saving) return;
    setEditError("");
    setSaving(true);
    try {
      const updated = await api.updateProfile(token, {
        display_name: form.display_name,
        bio: form.bio,
        avatar_url: form.avatar_url,
        cover_url: form.cover_url,
        location: form.location,
        website: form.website,
      });
      setProfile(updated);
      setEditing(false);
      setSaved(true);
      window.setTimeout(() => setSaved(false), 4000);
      await refreshMe();
    } catch (err) {
      setEditError(
        err instanceof ApiError ? err.message : "Could not save your profile.",
      );
    } finally {
      setSaving(false);
    }
  };

  const requireAuth = () => {
    if (!token) {
      router.push("/login");
      return false;
    }
    return true;
  };

  const onToggleFollow = async () => {
    if (!requireAuth() || !profile || actionBusy) return;
    setActionError("");
    setActionBusy(true);
    try {
      if (following) {
        await api.unfollow(token!, profile.username);
        setFollowing(false);
        setProfile((p) =>
          p ? { ...p, followers_count: Math.max(0, p.followers_count - 1) } : p,
        );
      } else {
        await api.follow(token!, profile.username);
        setFollowing(true);
        setProfile((p) =>
          p ? { ...p, followers_count: p.followers_count + 1 } : p,
        );
      }
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Could not update follow.");
    } finally {
      setActionBusy(false);
    }
  };

  const onMessage = async () => {
    if (!requireAuth() || !profile || actionBusy) return;
    setActionError("");
    setActionBusy(true);
    try {
      const conversation = await api.startConversation(token!, profile.username);
      router.push(`/messages/${conversation.id}`);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Could not start a conversation.");
    } finally {
      setActionBusy(false);
    }
  };

  if (loading) {
    return (
      <div>
        <div className="h-[76px] animate-pulse rounded-xl bg-white shadow-vk-card min-[481px]:h-[200px] min-[1366px]:h-[300px] dark:bg-vk-dark-card" />
        <p className="mt-4 text-center text-sm font-medium text-vk-text-alt">
          Loading profile…
        </p>
      </div>
    );
  }

  if (notFound || !profile) {
    return (
      <div className="mx-auto max-w-2xl rounded-xl bg-white px-4 py-16 text-center shadow-vk-card dark:bg-vk-dark-card">
        <h1 className="mt-4 text-2xl font-semibold text-vk-text dark:text-vk-dark-text">
          No profile here
        </h1>
        <p className="mt-2 font-medium text-vk-text-alt">
          There is no member called @{username} on Dixlen.
        </p>
        <Link
          href="/"
          className="mt-6 inline-block h-12 rounded-[10px] bg-vk-violet px-5 py-3 text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
        >
          Back to the feed
        </Link>
      </div>
    );
  }

  const websiteHref = profile.website
    ? profile.website.startsWith("http")
      ? profile.website
      : `https://${profile.website}`
    : null;

  const country = countryOf(profile.location);
  const visits = profile.visits ?? 0;
  const orderedPosts = pinnedFirst(username, userPosts);
  const mediaPosts = userPosts.filter((p) => p.image_url || p.media);
  const memberGroups = IS_DEMO
    ? groupsForUser(username)
    : isOwn
      ? myGroups
      : [];

  return (
    <div>
      {/* Profile header — the cover is decorative ONLY. Everything
          essential (avatar, buttons, name, bio, joined, stats) lives
          on the solid card surface below it, in normal flow: no fixed
          height, no absolute positioning, so nothing can be clipped
          by the card's overflow or land on the cover photo. The avatar
          (148px) overlaps the cover edge by exactly half (-74px at
          desktop). The bio lives under the name (the old About tab is
          gone — tabs are Posts / Media / Saved / Groups / Badges). */}
      <div className="overflow-hidden rounded-xl bg-white shadow-vk-card dark:bg-vk-dark-card">
        <div className="relative h-[76px] overflow-hidden min-[481px]:h-[200px] min-[1366px]:h-[300px]">
          <img
            src={
              profile.cover_url && !coverFailed
                ? assetUrl(profile.cover_url)
                : assetUrl("/vk/default-cover.png")
            }
            alt="Profile cover"
            className="h-full w-full object-cover"
            onError={() => setCoverFailed(true)}
          />
        </div>

        <div className="relative px-5 pb-7 sm:px-7">
          {/* Big circle avatar, centered, overlapping the cover edge
              by half — plain circle, not the hex (Martin, 2026-12-05). */}
          <div className="relative z-10 -mt-[60px] flex justify-center min-[481px]:-mt-20 min-[1366px]:-mt-[74px]">
            <Avatar
              username={profile.username}
              displayName={profile.display_name}
              avatarUrl={profile.avatar_url}
              size="xl"
              level={levelForPoints(profile.points)}
            />
          </div>

          {/* Action buttons: two equal-width buttons sharing the row
              below the avatar at every width — never overlapping the
              cover. On narrow phones (<481px) they are flex-1 with
              no-wrap labels and shrink-proof icons, so "Close Friends"
              / "Send Message" fit on one line; from 481px up they are
              the fixed 180px buttons. Follow / Send Message: Dixlen's
              model is follow (there is no friend-request system in the
              API yet), so the template's "Add Friend +" is "Follow"
              here. */}
          <div className="mt-4 flex flex-wrap justify-center gap-3">
            {isOwn && !editing && (
              <>
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  className="h-12 min-w-0 flex-1 whitespace-nowrap rounded-[10px] bg-vk-violet px-2 text-[13px] font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover min-[481px]:w-[180px] min-[481px]:flex-none min-[481px]:px-0 min-[481px]:text-sm"
                >
                  Edit profile
                </button>
                <button
                  type="button"
                  onClick={() => setCloseFriendsOpen((v) => !v)}
                  aria-expanded={closeFriendsOpen}
                  className="flex h-12 min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] bg-vk-highlight px-2 text-[13px] font-semibold text-vk-text hover:bg-vk-border min-[481px]:w-[180px] min-[481px]:flex-none min-[481px]:gap-2 min-[481px]:px-0 min-[481px]:text-sm dark:bg-vk-dark-alt dark:text-vk-dark-text"
                >
                  <IconUsers className="h-4 w-4 shrink-0 min-[481px]:h-5 min-[481px]:w-5" />
                  Close Friends
                </button>
              </>
            )}
            {!isOwn && (
              <>
                <button
                  type="button"
                  onClick={() => void onToggleFollow()}
                  disabled={actionBusy}
                  className={`h-12 min-w-0 flex-1 whitespace-nowrap rounded-[10px] px-2 text-[13px] font-semibold transition-colors disabled:opacity-50 min-[481px]:w-[180px] min-[481px]:flex-none min-[481px]:px-0 min-[481px]:text-sm ${
                    following
                      ? "bg-vk-highlight text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"
                      : "bg-vk-violet text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
                  }`}
                >
                  {following ? "Following" : "Follow"}
                </button>
                <button
                  type="button"
                  onClick={() => void onMessage()}
                  disabled={actionBusy}
                  className="flex h-12 min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] bg-vk-cyan px-2 text-[13px] font-semibold text-white shadow-vk-btn-cyan hover:bg-vk-cyan-hover disabled:opacity-50 min-[481px]:w-[180px] min-[481px]:flex-none min-[481px]:gap-2 min-[481px]:px-0 min-[481px]:text-sm"
                >
                  <IconMessage className="h-4 w-4 shrink-0 min-[481px]:h-5 min-[481px]:w-5" />
                  Send Message
                </button>
              </>
            )}
          </div>
          {actionError && (
            <p role="alert" className="mt-3 text-center text-sm font-semibold text-vk-error">
              {actionError}
            </p>
          )}

          {/* Name + @mention + website + bio + joined — on the solid
              surface, in flow, so all of it is always visible. */}
          <div className="mt-4 text-center">
            <h1 className="text-2xl font-bold text-vk-text dark:text-vk-dark-text">
              {profile.display_name ?? profile.username}
            </h1>
            <p className="mt-1 text-xs font-medium text-vk-text-alt">@{profile.username}</p>
            {websiteHref && (
              <a
                href={websiteHref}
                target="_blank"
                rel="noreferrer"
                className="mt-1 block truncate text-xs font-semibold uppercase text-vk-text-alt2 hover:underline"
              >
                {profile.website}
              </a>
            )}
            {profile.bio && (
              <p className="mx-auto mt-2 max-w-md text-sm font-medium leading-6 text-vk-text dark:text-vk-dark-text">
                {profile.bio}
              </p>
            )}
            <p className="mt-1 text-xs font-medium text-vk-text-alt2">
              Joined {timeAgo(profile.created_at)}
              {profile.location ? ` · ${profile.location}` : ""}
            </p>
          </div>

          {/* Stats: POSTS / FRIENDS / VISITS (+ country) — an in-flow
              row on the solid surface, never on the cover. No visits
              data in the real API yet, so real profiles show FOLLOWERS
              here. */}
          <div className="mt-5 flex flex-wrap justify-center">
            {[
              { value: fmtK(profile.posts_count), label: "Posts" },
              { value: fmtK(profile.following_count), label: "Friends" },
              {
                value: fmtK(visits > 0 ? visits : profile.followers_count),
                label: visits > 0 ? "Visits" : "Followers",
              },
              ...(country
                ? [{ value: country.flag, label: country.name }]
                : []),
            ].map((s, i) => (
              <span key={s.label} className="flex items-center">
                {i > 0 && (
                  <span
                    aria-hidden="true"
                    className="h-5 w-px bg-vk-divider dark:bg-vk-dark-border"
                  />
                )}
                <span className="px-2 text-center min-[481px]:px-5">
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
        </div>
      </div>

      {saved && (
        <p
          role="status"
          className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-400"
        >
          Profile saved.
        </p>
      )}

      {/* Close Friends manager — own profile only. The list is
          invisible to everyone else; it controls who sees Close Friends
          stories and posts. */}
      {isOwn && closeFriendsOpen && (
        <section className="mt-3 rounded-xl bg-white p-5 shadow-vk-card dark:bg-vk-dark-card">
          <h2 className="flex items-center gap-2 text-sm font-bold text-vk-text dark:text-vk-dark-text">
            <IconUsers className="h-4 w-4" /> Close Friends
          </h2>
          <p className="mt-1 text-sm font-medium leading-6 text-vk-text-alt">
            Only you can see this list. Stories and posts you share with
            Close Friends are visible only to them.
          </p>
          {closeFriendCandidates.length === 0 ? (
            <p className="mt-3 text-sm font-medium text-vk-text-alt">
              Follow people first — your Close Friends come from the people
              you follow.
            </p>
          ) : (
            <ul className="mt-3 space-y-2">
              {closeFriendCandidates.map((c) => {
                const inList = isCloseFriend(c.username);
                return (
                  <li
                    key={c.id}
                    className="flex items-center justify-between gap-3"
                  >
                    <Link
                      href={`/u/${c.username}`}
                      className="flex min-w-0 items-center gap-3"
                    >
                      <Avatar
                        username={c.username}
                        displayName={c.display_name}
                        avatarUrl={c.avatar_url}
                        size="sm"
                      />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-bold text-vk-text dark:text-vk-dark-text">
                          {c.display_name ?? c.username}
                        </span>
                        <span className="block truncate text-xs font-medium text-vk-text-alt">
                          @{c.username}
                        </span>
                      </span>
                    </Link>
                    <button
                      type="button"
                      onClick={() => toggleCloseFriend(c.username)}
                      aria-pressed={inList}
                      className={`h-9 shrink-0 rounded-[10px] px-4 text-xs font-bold transition-colors ${
                        inList
                          ? "bg-vk-highlight text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"
                          : "bg-vk-violet text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
                      }`}
                    >
                      {inList ? "Close Friend ✓" : "Add"}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {/* Highlights — saved Stories as chapters, circles above the grid. */}
      <Highlights username={username} isOwn={isOwn} />

      {/* Slim text tab row, X-style: 48px tall, visible labels, active
          tab gets a cyan underline. No icon-only items, no dividers. */}
      <div
        role="tablist"
        aria-label="Profile sections"
        className="mt-3 flex h-12 items-stretch overflow-x-auto rounded-xl bg-white shadow-vk-card dark:bg-vk-dark-card"
      >
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`flex flex-1 items-center justify-center gap-1 whitespace-nowrap border-b-2 px-2 text-[13px] font-bold transition-colors min-[481px]:px-3 min-[481px]:text-sm ${
              tab === t.key
                ? "border-vk-cyan text-vk-text dark:text-vk-dark-text"
                : "border-transparent text-vk-text-alt2 hover:bg-vk-highlight hover:text-vk-text dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt dark:hover:text-vk-dark-text"
            }`}
          >
            {t.lock && <IconLock className="h-3.5 w-3.5" />}
            {t.label}
          </button>
        ))}
      </div>

      {/* Posts — pinned first (up to 3), then newest. */}
      {tab === "posts" && (
        <section className="mt-3">
          {rank && (
            <div className="mb-3 rounded-xl bg-white px-5 py-3 shadow-vk-card dark:bg-vk-dark-card">
              <p className="text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                <span className="rounded-full bg-vk-violet/10 px-2.5 py-1 text-xs font-semibold text-vk-violet dark:bg-vk-violet/20 dark:text-vk-cyan-light">
                  {rank.name}
                </span>
                <span className="ml-2">
                  Level {levelForPoints(profile.points)} · {profile.points}{" "}
                  points
                </span>
              </p>
              {upcoming && (
                <div className="mt-2">
                  <div className="h-2 overflow-hidden rounded-full bg-vk-progress-track dark:bg-vk-dark-alt">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-vk-violet to-vk-cyan-light transition-[width]"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            ((profile.points - rank.minPoints) /
                              (upcoming.minPoints - rank.minPoints)) *
                              100,
                          ),
                        )}%`,
                      }}
                    />
                  </div>
                  <p className="mt-1 text-xs font-semibold text-vk-violet dark:text-vk-cyan-light">
                    {upcoming.minPoints - profile.points} points to{" "}
                    {upcoming.name}
                  </p>
                </div>
              )}
            </div>
          )}
          {pinNote && (
            <p role="alert" className="mb-3 text-sm font-bold text-vk-error">
              {pinNote}
            </p>
          )}
          {orderedPosts.length === 0 ? (
            <p className="rounded-xl bg-white px-6 py-8 text-center text-sm font-medium text-vk-text-alt shadow-vk-card dark:bg-vk-dark-card">
              No posts yet.
            </p>
          ) : (
            <div className="space-y-3">
              {orderedPosts.map((p) => {
                const isPin = isPinned(username, p.id);
                return (
                  <div key={p.id}>
                    {isOwn && (
                      <div className="mb-1 flex items-center justify-end gap-2 px-1">
                        {isPin && (
                          <span className="flex items-center gap-1 text-xs font-bold text-vk-violet dark:text-vk-cyan-light">
                            <IconPinned className="h-3.5 w-3.5" /> Pinned
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            const ok = togglePin(username, p.id);
                            setPinNote(
                              ok
                                ? ""
                                : `You can pin up to ${PINS_MAX} posts. Unpin one first.`,
                            );
                          }}
                          className="text-xs font-bold text-vk-text-alt hover:text-vk-text dark:text-vk-dark-muted dark:hover:text-vk-dark-text"
                        >
                          {isPin ? "Unpin" : "Pin to profile"}
                        </button>
                      </div>
                    )}
                    <PostCard post={p} />
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Media — photo/video posts in a tight grid. */}
      {tab === "media" && (
        <section className="mt-3">
          {mediaPosts.length === 0 ? (
            <p className="rounded-xl bg-white px-6 py-8 text-center text-sm font-medium text-vk-text-alt shadow-vk-card dark:bg-vk-dark-card">
              No photos or videos yet.
            </p>
          ) : (
            <div className="grid grid-cols-3 gap-1">
              {mediaPosts.map((p) => {
                const thumb =
                  p.image_url ??
                  (p.media?.kind !== "video" ? p.media?.url : null) ??
                  null;
                return (
                  <Link
                    key={p.id}
                    href={`/posts/${p.id}`}
                    className="relative block aspect-square overflow-hidden rounded-lg bg-vk-highlight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-cyan dark:bg-vk-dark-alt"
                    aria-label={`Open post by ${p.author.display_name ?? p.author.username}`}
                  >
                    {thumb ? (
                      <img
                        src={assetUrl(thumb)}
                        alt=""
                        aria-hidden="true"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center bg-vk-text text-sm font-bold text-white dark:bg-vk-dark-alt">
                        ▶ Video
                      </span>
                    )}
                    {p.media?.kind === "video" && (
                      <span className="absolute bottom-2 right-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white">
                        <span className="ml-0.5 text-xs">▶</span>
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Saved (private) — collections of saved posts. */}
      {tab === "saved" && (
        <CollectionsTab
          username={username}
          isOwn={isOwn}
          resolvePost={resolvePost}
        />
      )}

      {/* Groups — the groups this profile belongs to. Groups live
          inside chat, so each row opens its group chat. */}
      {tab === "groups" && (
        <section className="mt-3">
          {memberGroups.length === 0 ? (
            <p className="rounded-xl bg-white px-6 py-8 text-center text-sm font-medium text-vk-text-alt shadow-vk-card dark:bg-vk-dark-card">
              {isOwn
                ? "You're not in any groups yet — join one from Discover or Messages."
                : `@${username} hasn't joined any groups yet.`}
            </p>
          ) : (
            <ul className="space-y-3">
              {memberGroups.map((g) => (
                <li
                  key={g.id}
                  className="rounded-xl bg-white shadow-vk-card dark:bg-vk-dark-card"
                >
                  <Link
                    href={`/groups/${g.slug}`}
                    className="flex items-center gap-3 px-5 py-4"
                  >
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-vk-violet text-base font-bold text-white">
                      {g.name.charAt(0)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-vk-text dark:text-vk-dark-text">
                        {g.name}
                      </span>
                      <span className="block truncate text-xs font-medium text-vk-text-alt">
                        {g.description ?? `${g.members_count} members`}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs font-bold text-vk-text-alt2">
                      {g.members_count} members
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Badges — owned by the gamification worker (components/BadgesTab). */}
      {tab === "badges" && <BadgesTab username={username} />}

      {/* Edit form */}
      {isOwn && editing && (
        <section className="mt-3 rounded-xl bg-white p-5 shadow-vk-card dark:bg-vk-dark-card">
          <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
            Edit profile
          </h2>
          <form onSubmit={saveProfile} className="mt-4 space-y-3">
            <Field
              label="Display name"
              value={form.display_name}
              maxLength={100}
              onChange={(v) => setForm((f) => ({ ...f, display_name: v }))}
            />
            <div>
              <label className="mb-1.5 block text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                Bio
              </label>
              <textarea
                value={form.bio}
                maxLength={500}
                rows={3}
                onChange={(e) =>
                  setForm((f) => ({ ...f, bio: e.target.value }))
                }
                placeholder="Tell the community a little about yourself…"
                className="w-full resize-none rounded-xl border border-vk-border bg-vk-card-alt px-[18px] py-3 text-base font-semibold outline-none placeholder:text-sm placeholder:font-medium placeholder:text-vk-text-alt2 focus:border-vk-violet focus:bg-white dark:border-vk-dark-border dark:bg-vk-dark-alt dark:text-vk-dark-text"
              />
            </div>
            <Field
              label="Avatar URL"
              value={form.avatar_url}
              maxLength={2048}
              placeholder="https://…"
              onChange={(v) => setForm((f) => ({ ...f, avatar_url: v }))}
            />
            <Field
              label="Cover URL"
              value={form.cover_url}
              maxLength={2048}
              placeholder="https://…"
              onChange={(v) => setForm((f) => ({ ...f, cover_url: v }))}
            />
            <Field
              label="Location"
              value={form.location}
              maxLength={100}
              placeholder="City, Country"
              onChange={(v) => setForm((f) => ({ ...f, location: v }))}
            />
            <Field
              label="Website"
              value={form.website}
              maxLength={2048}
              placeholder="your-site.com"
              onChange={(v) => setForm((f) => ({ ...f, website: v }))}
            />
            {editError && (
              <p
                role="alert"
                className="rounded-xl border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-semibold text-vk-error dark:bg-red-950/40"
              >
                {editError}
              </p>
            )}
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={saving}
                className="h-12 rounded-[10px] bg-vk-violet px-5 text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover disabled:opacity-50"
              >
                {saving ? "Saving…" : "Save changes"}
              </button>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="h-12 rounded-[10px] px-5 text-sm font-semibold text-vk-text-alt hover:bg-vk-highlight dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
              >
                Cancel
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  maxLength,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  maxLength?: number;
  placeholder?: string;
}) {
  return (
    <div>
      <label className="mb-1.5 block text-sm font-semibold text-vk-text dark:text-vk-dark-text">
        {label}
      </label>
      <input
        type="text"
        value={value}
        maxLength={maxLength}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={INPUT_CLS}
      />
    </div>
  );
}
