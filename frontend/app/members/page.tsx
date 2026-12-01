"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Avatar } from "../../components/Avatar";
import { api, ApiError, type ProfileView } from "../../lib/api";
import { useAuth } from "../../lib/auth";

function MemberRow({ profile }: { profile: ProfileView }) {
  const { token, user } = useAuth();
  const [following, setFollowing] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const isOwn = user?.id === profile.id;

  useEffect(() => {
    if (!token || isOwn) return;
    let cancelled = false;
    api
      .followStatus(token, profile.username)
      .then((s) => {
        if (!cancelled) setFollowing(s.following);
      })
      .catch(() => {
        /* follow button stays hidden */
      });
    return () => {
      cancelled = true;
    };
  }, [token, isOwn, profile.username]);

  const toggle = async () => {
    if (!token || following === null || busy) return;
    setBusy(true);
    try {
      if (following) {
        await api.unfollow(token, profile.username);
        setFollowing(false);
      } else {
        await api.follow(token, profile.username);
        setFollowing(true);
      }
    } catch {
      /* state stays as-is */
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="rounded-xl bg-white p-7 text-center shadow-vk-card dark:bg-vk-dark-card">
      <Link href={`/u/${profile.username}`} className="inline-block">
        <Avatar
          username={profile.username}
          displayName={profile.display_name}
          avatarUrl={profile.avatar_url}
          size="lg"
        />
      </Link>
      <h2 className="mt-4 text-lg font-semibold text-vk-text dark:text-vk-dark-text">
        <Link href={`/u/${profile.username}`} className="hover:underline">
          {profile.display_name ?? profile.username}
        </Link>
      </h2>
      <p className="mt-0.5 text-sm font-medium text-vk-text-alt">
        @{profile.username}
      </p>
      {profile.bio && (
        <p className="mx-auto mt-3 line-clamp-2 max-w-xs text-sm font-medium leading-6 text-vk-text-alt">
          {profile.bio}
        </p>
      )}
      <div className="mt-4 flex justify-center gap-5 text-sm">
        <span>
          <strong className="text-vk-text dark:text-vk-dark-text">
            {profile.posts_count}
          </strong>{" "}
          <span className="font-medium text-vk-text-alt">Posts</span>
        </span>
        <span>
          <strong className="text-vk-text dark:text-vk-dark-text">
            {profile.followers_count}
          </strong>{" "}
          <span className="font-medium text-vk-text-alt">Followers</span>
        </span>
        <span>
          <strong className="text-vk-text dark:text-vk-dark-text">
            {profile.points}
          </strong>{" "}
          <span className="font-medium text-vk-text-alt">Points</span>
        </span>
      </div>
      {!isOwn && token && following !== null && (
        <button
          type="button"
          onClick={() => void toggle()}
          disabled={busy}
          className={`mt-5 h-12 w-full rounded-[10px] text-sm font-semibold text-white transition-colors disabled:opacity-50 ${
            following
              ? "bg-vk-text hover:opacity-90 dark:bg-vk-dark-alt"
              : "bg-vk-violet shadow-vk-btn-violet hover:bg-vk-violet-hover"
          }`}
        >
          {busy ? "Working…" : following ? "Following" : "Follow"}
        </button>
      )}
      {!isOwn && !token && (
        <Link
          href="/login"
          className="mt-5 block h-12 rounded-[10px] bg-vk-violet py-3 text-center text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
        >
          Sign in to follow
        </Link>
      )}
    </article>
  );
}

export default function MembersPage() {
  const { token } = useAuth();
  const [members, setMembers] = useState<ProfileView[]>([]);
  const [total, setTotal] = useState(0);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [unavailable, setUnavailable] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.members(token, 48, 0);
      setMembers(res.members);
      setTotal(res.total);
      setUnavailable(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setUnavailable(true);
      } else {
        setError(err instanceof ApiError ? err.message : "Could not load members.");
      }
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const q = query.trim().toLowerCase();
  const visible = q
    ? members.filter(
        (m) =>
          m.username.toLowerCase().includes(q) ||
          (m.display_name ?? "").toLowerCase().includes(q) ||
          (m.bio ?? "").toLowerCase().includes(q),
      )
    : members;

  return (
    <div>
      <section className="relative min-h-[160px] overflow-hidden rounded-xl bg-vk-violet px-8 py-8">
        <div className="relative">
          <h1 className="text-2xl font-semibold text-white sm:text-4xl">
            Members{total > 0 ? ` (${total})` : ""}
          </h1>
          <p className="mt-2 hidden text-base font-medium text-white/90 sm:block">
            Everyone on Dixlen — find people worth following.
          </p>
        </div>
      </section>

      <div className="mt-4 flex items-center gap-2 rounded-xl bg-white p-4 shadow-vk-card dark:bg-vk-dark-card">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search members"
          aria-label="Search members"
          className="h-12 min-w-0 flex-1 rounded-xl border border-vk-border bg-vk-card-alt px-4 text-sm font-semibold outline-none placeholder:text-vk-text-alt2 focus:border-vk-violet dark:border-vk-dark-border dark:bg-vk-dark-alt dark:text-vk-dark-text"
        />
      </div>

      {error && (
        <p role="alert" className="mt-4 rounded-xl border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-semibold text-vk-error dark:bg-red-950/40">
          {error}
        </p>
      )}

      {loading && (
        <p className="py-10 text-center text-sm font-medium text-vk-text-alt">
          Loading members…
        </p>
      )}

      {!loading && unavailable && (
        <div className="mt-4 rounded-xl bg-white px-6 py-10 text-center shadow-vk-card dark:bg-vk-dark-card">
          <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
            The member list is not available yet
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm font-medium leading-6 text-vk-text-alt">
            The directory service is still being set up. Check back soon.
          </p>
        </div>
      )}

      {!loading && !unavailable && visible.length === 0 && (
        <div className="mt-4 rounded-xl bg-white px-6 py-10 text-center shadow-vk-card dark:bg-vk-dark-card">
          <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
            {q ? `No members match “${query.trim()}”` : "No members yet"}
          </h2>
          <p className="mt-1 text-sm font-medium text-vk-text-alt">
            {q ? "Try a different word." : "Be the first to join."}
          </p>
        </div>
      )}

      {!loading && !unavailable && visible.length > 0 && (
        <div className="mt-4 grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(300px,1fr))]">
          {visible.map((m) => (
            <MemberRow key={m.id} profile={m} />
          ))}
        </div>
      )}
    </div>
  );
}
