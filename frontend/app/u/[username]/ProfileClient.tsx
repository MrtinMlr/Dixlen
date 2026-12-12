"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Avatar } from "../../../components/Avatar";
import { BadgesTab } from "../../../components/BadgesTab";
import { CollectionsTab } from "../../../components/Collections";
import { Highlights } from "../../../components/Highlights";
import { PostCard } from "../../../components/PostCard";
import {
  ProfileTabBar,
  ReelsPanel,
  RepostsPanel,
  ShopPanel,
  type ProfileTabKey,
} from "../../../components/ProfileTabs";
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
import { DEMO_FOLLOWING, DEMO_USERS, demoProfile } from "../../../lib/demo-data";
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
import { botForUsername } from "../../../lib/bots";
import {
  getProfileBundle,
  type ProfileBundle,
} from "../../../lib/posts-api";
import { profileHref, shareProfileUrl } from "../../../lib/profile-link";
import { RealApiError } from "../../../lib/real-api";
import RealProfileView from "./RealProfileView";
import {
  IconCalendar,
  IconDots,
  IconLink,
  IconMessage,
  IconPin,
  IconPinned,
  IconUsers,
} from "../../../components/icons";

// Exactly four tabs (Martin, 2026-12-12): Posts, Reels, Reposts,
// Shop. Groups/About/badges/collections/Close Friends are secondary
// and open below the tabs from the More menu, never as extra tabs.

// Profile entry (Martin, 2026-12-12): the backend bundle wins —
// real users and AI bots render from GET /users/:username. Known
// bots render from the local table if the backend has not shipped
// their profile yet. Demo personas keep the demo profile below, and
// only when no real user of that name exists.
export default function ProfileClient({ username }: { username: string }) {
  const clean = username.trim().toLowerCase().replace(/^@/, "");
  const [bundle, setBundle] = useState<ProfileBundle | null>(null);
  const [state, setState] = useState<"loading" | "real" | "demo" | "error">(
    "loading",
  );
  const [errorText, setErrorText] = useState("");
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState("loading");
    getProfileBundle(clean)
      .then((fresh) => {
        if (cancelled) return;
        setBundle(fresh);
        setState("real");
      })
      .catch((err) => {
        if (cancelled) return;
        const bot = botForUsername(clean);
        if (bot) {
          setBundle({
            user: {
              id: `bot-${bot.username}`,
              username: bot.username,
              display_name: bot.name,
              bio: bot.bio,
              avatar_url: null,
              is_bot: true,
              created_at: 0,
            },
            posts: [],
            reels: [],
            reposts: [],
          });
          setState("real");
          return;
        }
        const isDemoPersona = DEMO_USERS.some((u) => u.username === clean);
        if (isDemoPersona || (err instanceof RealApiError && err.status === 404)) {
          setState("demo");
          return;
        }
        setErrorText(
          err instanceof RealApiError
            ? err.message
            : "Could not load this profile. Check your connection.",
        );
        setState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [clean, retryTick]);

  if (state === "loading") {
    return (
      <div aria-label="Loading profile" aria-busy="true">
        <div className="dx-card animate-pulse overflow-hidden">
          <div className="h-28 bg-vk-highlight sm:h-40 dark:bg-vk-dark-alt" />
          <div className="space-y-2 px-4 py-5 sm:px-6">
            <div className="h-5 w-40 rounded bg-vk-highlight dark:bg-vk-dark-alt" />
            <div className="h-4 w-56 rounded bg-vk-highlight dark:bg-vk-dark-alt" />
          </div>
        </div>
      </div>
    );
  }
  if (state === "real" && bundle) return <RealProfileView bundle={bundle} />;
  if (state === "error") {
    return (
      <div className="dx-card mx-auto max-w-2xl px-4 py-16 text-center">
        <h1 className="text-2xl font-semibold text-vk-text dark:text-vk-dark-text">
          Could not load @{clean}
        </h1>
        <p className="mt-2 font-medium text-vk-text-alt dark:text-vk-dark-muted">
          {errorText}
        </p>
        <button
          type="button"
          onClick={() => setRetryTick((v) => v + 1)}
          className="dx-btn dx-btn-primary mt-6 min-h-11 px-5"
        >
          Try again
        </button>
      </div>
    );
  }
  return <DemoProfileClient username={clean} />;
}

function DemoProfileClient({ username }: { username: string }) {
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
  // image; the default cover behind it stays.
  const [coverFailed, setCoverFailed] = useState(false);

  // Social state for other people's profiles
  const [following, setFollowing] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);

  // Own profile extras
  const [userPosts, setUserPosts] = useState<PostView[]>([]);
  // All feed posts, for resolving saved-post ids in the Saved tab.
  const [allPosts, setAllPosts] = useState<PostView[]>([]);
  const [tab, setTab] = useState<ProfileTabKey>("posts");
  const [aboutOpen, setAboutOpen] = useState(false);
  // Close Friends manager lives in About (own profile only).
  const [closeFriendCandidates, setCloseFriendCandidates] = useState<
    ProfileView[]
  >(IS_DEMO ? DEMO_FOLLOWING.map((u) => demoProfile(u)) : []);
  // Groups the profile belongs to (non-demo, own profile: fetched).
  const [myGroups, setMyGroups] = useState<GroupView[]>([]);
  const [pinNote, setPinNote] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const menuRef = useRef<HTMLDivElement>(null);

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

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    const onClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, [menuOpen]);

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
      <div aria-label="Loading profile">
        <div className="dx-card animate-pulse overflow-hidden">
          <div className="h-28 bg-vk-highlight sm:h-40 dark:bg-vk-dark-alt" />
          <div className="space-y-2 px-4 py-5 sm:px-6">
            <div className="h-5 w-40 rounded bg-vk-highlight dark:bg-vk-dark-alt" />
            <div className="h-4 w-56 rounded bg-vk-highlight dark:bg-vk-dark-alt" />
          </div>
        </div>
      </div>
    );
  }

  if (notFound || !profile) {
    return (
      <div className="dx-card mx-auto max-w-2xl px-4 py-16 text-center">
        <h1 className="mt-4 text-2xl font-semibold text-vk-text dark:text-vk-dark-text">
          No profile here
        </h1>
        <p className="mt-2 font-medium text-vk-text-alt">
          There is no member called @{username} on Dixlen.
        </p>
        <Link href="/" className="dx-btn dx-btn-primary mt-6">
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

  const orderedPosts = pinnedFirst(username, userPosts);
  const memberGroups = IS_DEMO
    ? groupsForUser(username)
    : isOwn
      ? myGroups
      : [];

  const copyProfileLink = async () => {
    setMenuOpen(false);
    try {
      await navigator.clipboard.writeText(shareProfileUrl(profile.username));
      setNotice("Profile link copied.");
    } catch {
      setNotice("Copying is not available in this browser.");
    }
  };

  const shareProfile = async () => {
    setMenuOpen(false);
    const url = shareProfileUrl(profile.username);
    try {
      if (navigator.share) {
        await navigator.share({
          title: profile.display_name ?? profile.username,
          url,
        });
        return;
      }
      await navigator.clipboard.writeText(url);
      setNotice("Profile link copied.");
    } catch {
      /* share sheet dismissed, or clipboard unavailable */
    }
  };

  // Mute, block and report have no backend yet. They stay findable in
  // the menu and say so plainly instead of pretending to work.
  const safetyNotConnected = (what: string) => {
    setMenuOpen(false);
    setNotice(
      `${what} is not connected yet, so nothing was changed. You can unfollow @${profile.username} from the Following button.`,
    );
  };

  const goToAboutSection = (id: string) => {
    setMenuOpen(false);
    setAboutOpen(true);
    window.setTimeout(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
    }, 50);
  };

  return (
    <div>
      {/* Profile header in the order people expect (Jakob): cover,
          avatar, actions, name and handle, bio, stats. Left aligned
          like X and Instagram, one primary action, at most one
          secondary, everything else in the More menu. */}
      <div className="dx-card overflow-hidden">
        <div className="relative h-28 overflow-hidden bg-vk-violet-soft sm:h-40 dark:bg-vk-dark-alt">
          {profile.cover_url && !coverFailed && (
            <img
              src={assetUrl(profile.cover_url)}
              alt=""
              aria-hidden="true"
              className="h-full w-full object-cover"
              onError={() => setCoverFailed(true)}
            />
          )}
        </div>

        <div className="px-4 pb-5 sm:px-6">
          <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
            <span className="relative -mt-12 rounded-full bg-white p-1 dark:bg-vk-dark-card sm:-mt-14">
              <Avatar
                username={profile.username}
                displayName={profile.display_name}
                avatarUrl={profile.avatar_url}
                size="lg"
                ring={false}
              />
            </span>
            <div className="flex items-center gap-2 pt-3">
              {isOwn && !editing && (
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  className="dx-btn dx-btn-primary"
                >
                  Edit profile
                </button>
              )}
              {!isOwn && (
                <>
                  <button
                    type="button"
                    onClick={() => void onToggleFollow()}
                    disabled={actionBusy}
                    aria-pressed={following}
                    className={
                      following
                        ? "dx-btn dx-btn-secondary"
                        : "dx-btn dx-btn-primary"
                    }
                  >
                    {following ? "Following" : "Follow"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void onMessage()}
                    disabled={actionBusy}
                    className="dx-btn dx-btn-secondary"
                  >
                    <IconMessage className="h-4 w-4" />
                    Message
                  </button>
                </>
              )}
              <div className="relative" ref={menuRef}>
                <button
                  type="button"
                  onClick={() => setMenuOpen((v) => !v)}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  aria-label="More profile actions"
                  className="dx-icon-btn border border-vk-border dark:border-vk-dark-border"
                >
                  <IconDots className="h-5 w-5" />
                </button>
                {menuOpen && (
                  <div
                    role="menu"
                    className="dx-menu absolute right-0 top-full z-30 mt-2 w-64"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      className="dx-menu-item"
                      onClick={() => void shareProfile()}
                    >
                      Share profile
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="dx-menu-item"
                      onClick={() => void copyProfileLink()}
                    >
                      Copy link to profile
                    </button>
                    {isOwn ? (
                      <>
                        <button
                          type="button"
                          role="menuitem"
                          className="dx-menu-item"
                          onClick={() => goToAboutSection("saved-collections")}
                        >
                          Saved and collections
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          className="dx-menu-item"
                          onClick={() => goToAboutSection("close-friends")}
                        >
                          Close Friends
                        </button>
                        <Link
                          href="/settings"
                          role="menuitem"
                          className="dx-menu-item"
                          onClick={() => setMenuOpen(false)}
                        >
                          Settings
                        </Link>
                      </>
                    ) : (
                      <>
                        <div
                          aria-hidden="true"
                          className="my-1.5 border-t border-vk-divider dark:border-vk-dark-border"
                        />
                        <button
                          type="button"
                          role="menuitem"
                          className="dx-menu-item"
                          onClick={() => safetyNotConnected(`Muting @${profile.username}`)}
                        >
                          Mute @{profile.username}
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          className="dx-menu-item"
                          onClick={() => safetyNotConnected(`Blocking @${profile.username}`)}
                        >
                          Block @{profile.username}
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          className="dx-menu-item font-semibold text-vk-error"
                          onClick={() => safetyNotConnected(`Reporting @${profile.username}`)}
                        >
                          Report @{profile.username}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="mt-2 min-w-0">
            <h1 className="truncate text-[22px] font-bold leading-tight text-vk-text dark:text-vk-dark-text">
              {profile.display_name ?? profile.username}
            </h1>
            <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
              @{profile.username}
              {rank && (
                <>
                  {" · "}Level {levelForPoints(profile.points)} · {rank.name}
                </>
              )}
            </p>
            {profile.bio && (
              <p className="mt-2 max-w-xl text-[15px] leading-6 text-vk-text dark:text-vk-dark-text">
                {profile.bio}
              </p>
            )}
            <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-sm text-vk-text-alt dark:text-vk-dark-muted">
              {profile.location && (
                <span className="inline-flex items-center gap-1">
                  <IconPin className="h-4 w-4" />
                  {profile.location}
                </span>
              )}
              {websiteHref && (
                <a
                  href={websiteHref}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex max-w-full items-center gap-1 truncate font-medium text-vk-violet hover:underline"
                >
                  <IconLink className="h-4 w-4 shrink-0" />
                  <span className="truncate">{profile.website}</span>
                </a>
              )}
              <span className="inline-flex items-center gap-1">
                <IconCalendar className="h-4 w-4" />
                Joined {timeAgo(profile.created_at)}
              </span>
            </p>
            <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-vk-text-alt dark:text-vk-dark-muted">
              <span>
                <strong className="font-bold text-vk-text dark:text-vk-dark-text">
                  {fmtK(profile.posts_count)}
                </strong>{" "}
                Posts
              </span>
              <span>
                <strong className="font-bold text-vk-text dark:text-vk-dark-text">
                  {fmtK(profile.followers_count)}
                </strong>{" "}
                Followers
              </span>
              <span>
                <strong className="font-bold text-vk-text dark:text-vk-dark-text">
                  {fmtK(profile.following_count)}
                </strong>{" "}
                Following
              </span>
            </p>
          </div>

          {actionError && (
            <p role="alert" className="mt-3 text-sm font-semibold text-vk-error">
              {actionError}
            </p>
          )}
          {notice && (
            <p
              role="status"
              className="mt-3 rounded-[10px] bg-vk-card-alt px-3.5 py-2.5 text-sm text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"
            >
              {notice}
            </p>
          )}
        </div>
      </div>

      {saved && (
        <p
          role="status"
          className="mt-4 rounded-[10px] border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-400"
        >
          Profile saved.
        </p>
      )}

      {/* Edit form */}
      {isOwn && editing && (
        <section className="dx-card mt-4 p-4 sm:p-6">
          <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">Edit profile</h2>
          <p className="mt-1 text-sm text-vk-text-alt dark:text-vk-dark-muted">Changes apply to your public profile. Nothing is saved until you tap Save changes.</p>
          <form onSubmit={saveProfile} className="mt-4 space-y-4">
            <Field
              label="Display name"
              value={form.display_name}
              maxLength={100}
              onChange={(v) => setForm((f) => ({ ...f, display_name: v }))}
            />
            <div>
              <label htmlFor="profile-bio" className="dx-label">Bio</label>
              <textarea
                id="profile-bio"
                value={form.bio}
                maxLength={500}
                rows={3}
                onChange={(e) =>
                  setForm((f) => ({ ...f, bio: e.target.value }))
                }
                placeholder="Tell people a little about yourself"
                className="dx-input resize-none"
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
                className="rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-semibold text-vk-error dark:bg-red-950/40"
              >
                {editError}
              </p>
            )}
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={saving}
                className="dx-btn dx-btn-primary"
              >
                {saving ? "Saving…" : "Save changes"}
              </button>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="dx-btn dx-btn-secondary"
              >
                Cancel
              </button>
            </div>
          </form>
        </section>
      )}


      {/* Highlights: saved stories, circles above the tabs (Instagram). */}
      <Highlights username={username} isOwn={isOwn} />

      <div className="mt-2">
        <ProfileTabBar tab={tab} onChange={setTab} />
      </div>

      {/* Posts, pinned first (up to 3), then newest. */}
      {tab === "posts" && (
        <section className="mt-4">
          {pinNote && (
            <p role="alert" className="mb-3 text-sm font-bold text-vk-error">
              {pinNote}
            </p>
          )}
          {orderedPosts.length === 0 ? (
            <div className="dx-card px-6 py-10 text-center">
              <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
                No posts yet
              </h2>
              <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
                {isOwn
                  ? "Share your first post and it will show up here."
                  : `@${username} has not posted yet.`}
              </p>
              {isOwn && (
                <Link href="/" className="dx-btn dx-btn-primary mt-4">
                  Go to Home to post
                </Link>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {orderedPosts.map((p) => {
                const isPin = isPinned(username, p.id);
                return (
                  <div key={p.id}>
                    {isOwn && (
                      <div className="flex items-center justify-end gap-2 px-1">
                        {isPin && (
                          <span className="flex items-center gap-1 text-[13px] font-semibold text-vk-violet">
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
                          className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-vk-text-alt hover:text-vk-text dark:text-vk-dark-muted dark:hover:text-vk-dark-text"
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

      {tab === "reels" && (
        <section className="mt-0">
          <ReelsPanel username={username} />
        </section>
      )}

      {tab === "reposts" && (
        <section className="mt-0">
          <RepostsPanel username={username} />
        </section>
      )}

      {tab === "shop" && (
        <section className="mt-0">
          <ShopPanel username={username} />
        </section>
      )}

      {aboutOpen && (
        <section className="mt-4">
          {memberGroups.length === 0 ? (
            <div className="dx-card px-6 py-10 text-center">
              <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
                No groups yet
              </h2>
              <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
                {isOwn
                  ? "Join a group for one of your interests and it will show up here."
                  : `@${username} has not joined any groups yet.`}
              </p>
              {isOwn && (
                <Link href="/groups" className="dx-btn dx-btn-primary mt-4">
                  Browse groups
                </Link>
              )}
            </div>
          ) : (
            <ul className="dx-card divide-y divide-vk-divider overflow-hidden dark:divide-vk-dark-border">
              {memberGroups.map((g) => (
                <li key={g.id}>
                  <Link
                    href={`/groups/${g.slug}`}
                    className="flex min-h-11 items-center gap-3 px-4 py-3 transition-colors hover:bg-vk-card-alt dark:hover:bg-vk-dark-alt"
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-vk-violet text-base font-bold text-white">
                      {g.name.charAt(0)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-vk-text dark:text-vk-dark-text">
                        {g.name}
                      </span>
                      <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                        {g.visibility === "public" ? "Public" : "Members-only"}
                        {" · "}
                        {fmtK(g.members_count)} members
                        {g.description ? ` · ${g.description}` : ""}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* About: details first, then the secondary sections (badges,
          saved collections, Close Friends) that used to compete as
          top-level tabs. */}
      {aboutOpen && (
        <div className="mt-4 space-y-4">
          <section className="dx-card p-5">
            <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
              About
            </h2>
            <dl className="mt-3 space-y-2.5 text-sm">
              {profile.bio && (
                <div>
                  <dt className="font-semibold text-vk-text dark:text-vk-dark-text">Bio</dt>
                  <dd className="leading-6 text-vk-text-alt dark:text-vk-dark-muted">{profile.bio}</dd>
                </div>
              )}
              {profile.location && (
                <div className="flex flex-wrap gap-x-2">
                  <dt className="font-semibold text-vk-text dark:text-vk-dark-text">Location</dt>
                  <dd className="text-vk-text-alt dark:text-vk-dark-muted">{profile.location}</dd>
                </div>
              )}
              {websiteHref && (
                <div className="flex flex-wrap gap-x-2">
                  <dt className="font-semibold text-vk-text dark:text-vk-dark-text">Website</dt>
                  <dd>
                    <a
                      href={websiteHref}
                      target="_blank"
                      rel="noreferrer"
                      className="font-medium text-vk-violet hover:underline"
                    >
                      {profile.website}
                    </a>
                  </dd>
                </div>
              )}
              <div className="flex flex-wrap gap-x-2">
                <dt className="font-semibold text-vk-text dark:text-vk-dark-text">Joined</dt>
                <dd className="text-vk-text-alt dark:text-vk-dark-muted">{timeAgo(profile.created_at)}</dd>
              </div>
              {rank && (
                <div>
                  <dt className="font-semibold text-vk-text dark:text-vk-dark-text">Level</dt>
                  <dd className="text-vk-text-alt dark:text-vk-dark-muted">
                    Level {levelForPoints(profile.points)} · {rank.name} ·{" "}
                    {profile.points} points
                    {upcoming &&
                      ` · ${upcoming.minPoints - profile.points} points to ${upcoming.name}`}
                  </dd>
                  {upcoming && (
                    <div
                      className="mt-2 h-1.5 max-w-sm overflow-hidden rounded-full bg-vk-progress-track dark:bg-vk-dark-alt"
                      role="progressbar"
                      aria-valuenow={profile.points - rank.minPoints}
                      aria-valuemin={0}
                      aria-valuemax={upcoming.minPoints - rank.minPoints}
                      aria-label={`Progress to ${upcoming.name}`}
                    >
                      <div
                        className="h-full rounded-full bg-vk-violet"
                        style={{
                          width: `${Math.min(100, Math.round(((profile.points - rank.minPoints) / (upcoming.minPoints - rank.minPoints)) * 100))}%`,
                        }}
                      />
                    </div>
                  )}
                </div>
              )}
            </dl>
          </section>

          <section className="dx-card p-5">
            <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
              Badges
            </h2>
            <div className="mt-3">
              <BadgesTab username={username} />
            </div>
          </section>

          {isOwn && (
            <section id="saved-collections" className="scroll-mt-20">
              <CollectionsTab
                username={username}
                isOwn={isOwn}
                resolvePost={resolvePost}
              />
            </section>
          )}

      {/* Close Friends manager, own profile only. The list is
          invisible to everyone else; it controls who sees Close Friends
          stories and posts. */}
      {isOwn && (
        <section id="close-friends" className="dx-card scroll-mt-20 p-5">
          <h2 className="flex items-center gap-2 text-base font-semibold text-vk-text dark:text-vk-dark-text">
            <IconUsers className="h-5 w-5 text-vk-text-alt2" /> Close Friends
          </h2>
          <p className="mt-1 text-sm font-medium leading-6 text-vk-text-alt">
            Only you can see this list. Stories and posts you share with
            Close Friends are visible only to them.
          </p>
          {closeFriendCandidates.length === 0 ? (
            <p className="mt-3 text-sm font-medium text-vk-text-alt">
              Follow people first. Your Close Friends come from the people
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
                      href={profileHref(c.username)}
                      className="flex min-h-11 min-w-0 items-center gap-3"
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
                      className={inList ? "dx-btn dx-btn-secondary shrink-0" : "dx-btn dx-btn-primary shrink-0"}
                    >
                      {inList ? "Close Friend" : "Add"}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
        </div>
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
  const id = `profile-${label.toLowerCase().replace(/[^a-z]+/g, "-")}`;
  return (
    <div>
      <label htmlFor={id} className="dx-label">
        {label}
      </label>
      <input
        id={id}
        type="text"
        value={value}
        maxLength={maxLength}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="dx-input"
      />
    </div>
  );
}
