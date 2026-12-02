"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Avatar } from "../../../components/Avatar";
import { PostCard } from "../../../components/PostCard";
import {
  api,
  ApiError,
  timeAgo,
  type PostView,
  type ProfileView,
} from "../../../lib/api";
import { useAuth } from "../../../lib/auth";
import { levelForPoints, nextRank, rankForPoints } from "../../../lib/rank";
import { IconMessage } from "../../../components/icons";
import { BADGE_GOALS } from "../../../components/badges";
import { HexPattern } from "../../../components/HexPattern";

const INPUT_CLS =
  "h-[54px] w-full rounded-xl border border-vk-border bg-vk-card-alt px-[18px] text-base font-semibold outline-none placeholder:text-sm placeholder:font-medium placeholder:text-vk-text-alt2 focus:border-vk-violet focus:bg-white dark:border-vk-dark-border dark:bg-vk-dark-alt dark:text-vk-dark-text dark:focus:bg-vk-dark-card";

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
  const [myFriends, setMyFriends] = useState<ProfileView[]>([]);
  const [userPosts, setUserPosts] = useState<PostView[]>([]);
  // Tab slider: About / Timeline / Friends (own profile only) / Badges.
  const [tab, setTab] = useState<"about" | "timeline" | "friends" | "badges">(
    "about",
  );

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

  // Following list (own profile) + recent posts for ANY profile — the
  // feed is filtered client-side for now, there is no per-user posts
  // endpoint yet. Other people's posts used to not load at all.
  useEffect(() => {
    if (!profile) return;
    if (isOwn && token) {
      api
        .followingList(token)
        .then((res) => setMyFriends(res.following))
        .catch(() => setMyFriends([]));
    }
    api
      .feed(token, undefined)
      .then((res) =>
        setUserPosts(res.posts.filter((p) => p.author.username === profile.username)),
      )
      .catch(() => setUserPosts([]));
  }, [isOwn, profile, token]);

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
      <div className="mx-auto max-w-4xl">
        <div className="h-[300px] animate-pulse rounded-xl bg-white shadow-vk-card dark:bg-vk-dark-card" />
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

  return (
    <div className="mx-auto max-w-4xl">
      {/* Profile header: cover + info bar */}
      <div className="overflow-hidden rounded-xl bg-white shadow-vk-card dark:bg-vk-dark-card">
        <div className="relative h-[200px] overflow-hidden bg-gradient-to-r from-vk-violet to-vk-cyan sm:h-[300px]">
          {profile.cover_url && !coverFailed ? (
            <Image
              src={profile.cover_url}
              alt="Profile cover"
              fill
              sizes="(max-width: 896px) 100vw, 896px"
              className="object-cover"
              unoptimized
              onError={() => setCoverFailed(true)}
            />
          ) : (
            <HexPattern id={`profile-cover-${profile.id}`} opacity={0.14} />
          )}
        </div>

        <div className="relative px-7 pb-7">
          {/* Big hex avatar, centered, overlapping the cover */}
          <div className="relative z-10 -mt-20 flex justify-center">
            <Avatar
              username={profile.username}
              displayName={profile.display_name}
              avatarUrl={profile.avatar_url}
              size="xl"
              level={levelForPoints(profile.points)}
            />
          </div>

          {/* Action buttons */}
          <div className="mt-5 flex flex-wrap justify-center gap-2 sm:absolute sm:right-7 sm:top-6 sm:mt-0">
            {isOwn && !editing && (
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="h-12 rounded-[10px] bg-vk-violet px-5 text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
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
                  className={`h-12 rounded-[10px] px-5 text-sm font-semibold transition-colors disabled:opacity-50 ${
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
                  className="flex h-12 items-center gap-2 rounded-[10px] bg-vk-cyan px-5 text-sm font-semibold text-white shadow-vk-btn-cyan hover:bg-vk-cyan-hover disabled:opacity-50"
                >
                  <IconMessage className="h-5 w-5" />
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

          {/* Name + meta */}
          <div className="mt-5 text-center">
            <h1 className="text-2xl font-semibold text-vk-text dark:text-vk-dark-text">
              {profile.display_name ?? profile.username}
            </h1>
            <p className="mt-1 font-semibold text-vk-text-alt">@{profile.username}</p>
            {profile.bio && (
              <p className="mx-auto mt-3 max-w-2xl whitespace-pre-wrap text-sm font-medium leading-6 text-vk-text dark:text-vk-dark-text">
                {profile.bio}
              </p>
            )}
            <div className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm font-medium text-vk-text-alt">
              {profile.location && <span>{profile.location}</span>}
              {websiteHref && (
                <a
                  href={websiteHref}
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-vk-cyan-dark hover:underline"
                >
                  {profile.website}
                </a>
              )}
              <span>Joined {timeAgo(profile.created_at)}</span>
            </div>
          </div>

          {/* Stats row */}
          <div className="mt-6 flex justify-center gap-6 border-t border-vk-divider pt-5 sm:gap-10 dark:border-vk-dark-border">
            {[
              { label: "Posts", value: profile.posts_count },
              { label: "Followers", value: profile.followers_count },
              { label: "Following", value: profile.following_count },
              { label: "Points", value: profile.points },
            ].map((s) => (
              <span key={s.label} className="text-center">
                <span className="block text-xl font-semibold tabular-nums text-vk-text dark:text-vk-dark-text">
                  {s.value}
                </span>
                <span className="block text-xs font-semibold text-vk-text-alt2">
                  {s.label}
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

      {/* Tab slider — About / Timeline / Friends / Badges. The Friends
          tab is own-profile only: the API exposes no public following
          list for other people. */}
      <div
        role="tablist"
        aria-label="Profile sections"
        className="mt-4 flex gap-1 overflow-x-auto rounded-xl bg-white px-2 shadow-vk-card dark:bg-vk-dark-card"
      >
        {(
          [
            { key: "about", label: "About" },
            { key: "timeline", label: "Timeline" },
            ...(isOwn
              ? [{ key: "friends", label: "Friends" } as const]
              : []),
            { key: "badges", label: "Badges" },
          ] as const
        ).map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`whitespace-nowrap border-b-2 px-3 py-3 text-sm font-bold transition-colors ${
              tab === t.key
                ? "border-vk-cyan text-vk-cyan-dark"
                : "border-transparent text-vk-text-alt hover:text-vk-text dark:text-vk-dark-muted dark:hover:text-vk-dark-text"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "about" && (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl bg-white p-7 shadow-vk-card dark:bg-vk-dark-card">
          <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
            About Me
          </h2>
          <p className="mt-3 text-sm font-medium leading-6 text-vk-text dark:text-vk-dark-text">
            {profile.bio ?? "This member hasn't written a bio yet."}
          </p>
          <dl className="mt-4 space-y-2 text-sm font-medium text-vk-text-alt">
            <div className="flex justify-between gap-2">
              <dt className="font-semibold text-vk-text-alt2">Joined</dt>
              <dd>{timeAgo(profile.created_at)}</dd>
            </div>
            {profile.location && (
              <div className="flex justify-between gap-2">
                <dt className="font-semibold text-vk-text-alt2">Location</dt>
                <dd className="text-right">{profile.location}</dd>
              </div>
            )}
            {websiteHref && (
              <div className="flex justify-between gap-2">
                <dt className="font-semibold text-vk-text-alt2">Website</dt>
                <dd className="min-w-0 truncate">
                  <a
                    href={websiteHref}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-vk-cyan-dark hover:underline"
                  >
                    {profile.website}
                  </a>
                </dd>
              </div>
            )}
          </dl>
        </section>

        <section className="rounded-xl bg-white p-7 shadow-vk-card dark:bg-vk-dark-card">
          <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
            Rank
          </h2>
          {rank && (
            <>
              <p className="mt-3">
                <span className="rounded-full bg-vk-violet/10 px-2.5 py-1 text-xs font-semibold text-vk-violet dark:bg-vk-violet/20 dark:text-vk-cyan-light">
                  {rank.name}
                </span>
                <span className="ml-2 text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                  Level {levelForPoints(profile.points)} · {profile.points}{" "}
                  points
                </span>
              </p>
              <p className="mt-3 text-sm font-medium leading-6 text-vk-text-alt">
                {rank.blurb}
              </p>
              {upcoming && (
                <div className="mt-4">
                  <div className="h-2 overflow-hidden rounded-full bg-vk-progress-track dark:bg-vk-dark-alt">
                    <div
                      className="h-full rounded-full bg-vk-violet transition-[width]"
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
                  <p className="mt-1.5 text-xs font-semibold text-vk-violet dark:text-vk-cyan-light">
                    {upcoming.minPoints - profile.points} points to{" "}
                    {upcoming.name}
                  </p>
                </div>
              )}
              <p className="mt-4 text-xs font-medium leading-5 text-vk-text-alt2">
                Earn points: +10 for a post, +2 for a comment.
              </p>
            </>
          )}
        </section>

      </div>
      )}

      {tab === "badges" && (
        <section className="mt-4 rounded-xl bg-white p-7 shadow-vk-card dark:bg-vk-dark-card">
          <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
            Badges
          </h2>
          <ul className="mt-4 space-y-3">
            {BADGE_GOALS.map((b) => {
              const done = b.done({
                posts_count: profile.posts_count,
                points: profile.points,
              });
              return (
                <li key={b.name} className="flex items-center gap-3">
                  <span
                    className={`hex-clip flex h-11 w-10 shrink-0 items-center justify-center ${
                      done
                        ? "bg-amber-400 text-white"
                        : "bg-vk-hover text-vk-text-alt2 opacity-60 grayscale dark:bg-vk-dark-alt"
                    }`}
                  >
                    {b.icon}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                      {b.name}{" "}
                      <span
                        className={`ml-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          done
                            ? "bg-vk-cyan/15 text-vk-cyan-dark"
                            : "bg-vk-hover text-vk-text-alt2 dark:bg-vk-dark-alt"
                        }`}
                      >
                        {done ? "Unlocked" : "Locked"}
                      </span>
                    </span>
                    <span className="block text-xs font-medium text-vk-text-alt">
                      {b.desc}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Following (own profile) */}
      {tab === "friends" && isOwn && (
        <section className="mt-4 rounded-xl bg-white p-7 shadow-vk-card dark:bg-vk-dark-card">
          <div className="flex items-baseline justify-between">
            <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
              Following ({myFriends.length})
            </h2>
            <Link
              href="/friends"
              className="text-xs font-semibold text-vk-cyan-dark hover:underline"
            >
              See all
            </Link>
          </div>
          {myFriends.length === 0 ? (
            <p className="mt-3 text-sm font-medium text-vk-text-alt">
              Not following anyone yet. Find people on the{" "}
              <Link href="/members" className="font-semibold text-vk-violet hover:underline">
                members page
              </Link>{" "}
              and follow them.
            </p>
          ) : (
            <ul className="mt-4 grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(220px,1fr))]">
              {myFriends.slice(0, 8).map((f) => (
                <li key={f.id} className="flex items-center gap-3">
                  <Link href={`/u/${f.username}`} className="shrink-0">
                    <Avatar
                      username={f.username}
                      displayName={f.display_name}
                      avatarUrl={f.avatar_url}
                      size="sm"
                    />
                  </Link>
                  <Link
                    href={`/u/${f.username}`}
                    className="min-w-0 truncate text-sm font-semibold text-vk-text hover:underline dark:text-vk-dark-text"
                  >
                    {f.display_name ?? f.username}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Posts */}
      {tab === "timeline" && (
        <section className="mt-4">
          <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
            Posts
          </h2>
          {userPosts.length === 0 ? (
            <p className="mt-3 rounded-xl bg-white px-6 py-8 text-center text-sm font-medium text-vk-text-alt shadow-vk-card dark:bg-vk-dark-card">
              No posts yet.
            </p>
          ) : (
            <div className="mt-3 space-y-4">
              {userPosts.map((p) => (
                <PostCard key={p.id} post={p} />
              ))}
            </div>
          )}
        </section>
      )}

      {/* Edit form */}
      {isOwn && editing && (
        <section className="mt-4 rounded-xl bg-white p-7 shadow-vk-card dark:bg-vk-dark-card">
          <h2 className="text-lg font-semibold text-vk-text dark:text-vk-dark-text">
            Edit profile
          </h2>
          <form onSubmit={saveProfile} className="mt-5 space-y-4">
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
