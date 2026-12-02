"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Avatar } from "../../components/Avatar";
import { api, ApiError, type ProfileView } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { levelForPoints } from "../../lib/rank";
import { BADGE_GOALS } from "../../components/badges";
import { PageBanner } from "../../components/PageBanner";
import { HexPattern } from "../../components/HexPattern";
import { gradientForKey } from "../../components/DemoSections";
import {
  IconGrid,
  IconList,
  IconMessage,
  IconSearch,
} from "../../components/icons";

function hostOf(url: string) {
  return url
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/.*$/, "");
}

function MemberRow({
  profile,
  view,
}: {
  profile: ProfileView;
  view: "grid" | "list";
}) {
  const { token, user } = useAuth();
  const router = useRouter();
  const [following, setFollowing] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [msgBusy, setMsgBusy] = useState(false);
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

  const message = async () => {
    if (!token || msgBusy) return;
    setMsgBusy(true);
    try {
      const conversation = await api.startConversation(
        token,
        profile.username,
      );
      router.push(`/messages/${conversation.id}`);
    } catch {
      /* stays on the page */
    } finally {
      setMsgBusy(false);
    }
  };

  const avatar = (
    <Avatar
      username={profile.username}
      displayName={profile.display_name}
      avatarUrl={profile.avatar_url}
      size="lg"
      level={levelForPoints(profile.points)}
    />
  );

  const followButton = (small: boolean) => {
    if (isOwn || !token || following === null) return null;
    return (
      <button
        type="button"
        onClick={() => void toggle()}
        disabled={busy}
        className={`rounded-[10px] text-sm font-semibold text-white transition-colors disabled:opacity-50 ${
          small ? "h-10 px-4" : "h-12 flex-1"
        } ${
          following
            ? "bg-vk-text hover:opacity-90 dark:bg-vk-dark-alt"
            : "bg-vk-violet shadow-vk-btn-violet hover:bg-vk-violet-hover"
        }`}
      >
        {busy ? "Working…" : following ? "Following" : "Follow"}
      </button>
    );
  };

  const messageButton = (small: boolean) => {
    if (isOwn || !token) return null;
    return (
      <button
        type="button"
        onClick={() => void message()}
        disabled={msgBusy}
        className={`flex items-center justify-center gap-1.5 rounded-[10px] bg-vk-cyan text-sm font-semibold text-white shadow-vk-btn-cyan transition-colors hover:bg-vk-cyan-hover disabled:opacity-50 ${
          small ? "h-10 px-4" : "h-12 flex-1"
        }`}
      >
        <IconMessage className="h-5 w-5" />
        {msgBusy ? "Opening…" : "Message"}
      </button>
    );
  };

  if (view === "list") {
    return (
      <article className="flex flex-wrap items-center gap-4 rounded-xl bg-white p-5 shadow-vk-card dark:bg-vk-dark-card">
        <Link href={`/u/${profile.username}`} className="shrink-0">
          {avatar}
        </Link>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold text-vk-text dark:text-vk-dark-text">
            <Link href={`/u/${profile.username}`} className="hover:underline">
              {profile.display_name ?? profile.username}
            </Link>
          </h2>
          <p className="text-sm font-medium text-vk-text-alt">
            @{profile.username}
          </p>
          {profile.bio && (
            <p className="mt-0.5 line-clamp-1 text-sm font-medium text-vk-text-alt">
              {profile.bio}
            </p>
          )}
        </div>
        <div className="hidden shrink-0 gap-5 text-sm tabular-nums md:flex">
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
        <div className="flex shrink-0 gap-2">
          {followButton(true)}
          {messageButton(true)}
          {!isOwn && !token && (
            <Link
              href="/login"
              className="flex h-10 items-center rounded-[10px] bg-vk-violet px-4 text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
            >
              Sign in to follow
            </Link>
          )}
        </div>
      </article>
    );
  }

  return (
    <article className="overflow-hidden rounded-xl bg-white shadow-vk-card dark:bg-vk-dark-card">
      <div
        className={`relative h-24 overflow-hidden bg-gradient-to-r ${gradientForKey(profile.username)}`}
      >
        <HexPattern id={`member-cover-${profile.id}`} opacity={0.16} />
      </div>
      <div className="relative px-5 pb-5 sm:px-7 sm:pb-7">
        <div className="relative z-10 -mt-7 flex justify-center">
          <Link href={`/u/${profile.username}`}>{avatar}</Link>
        </div>
        <h2 className="mt-4 text-center text-2xl font-semibold text-vk-text dark:text-vk-dark-text">
          <Link href={`/u/${profile.username}`} className="hover:underline">
            {profile.display_name ?? profile.username}
          </Link>
        </h2>
        <p className="mt-0.5 text-center text-sm font-medium text-vk-text-alt">
          @{profile.username}
        </p>
        {profile.website && (
          <p className="mt-1 text-center text-xs font-bold uppercase tracking-wide text-vk-text-alt2">
            {hostOf(profile.website)}
          </p>
        )}
        {profile.bio && (
          <p className="mx-auto mt-3 line-clamp-2 max-w-xs text-center text-sm font-medium leading-6 text-vk-text-alt">
            {profile.bio}
          </p>
        )}
        <div className="mt-3 flex justify-center gap-2">
          {BADGE_GOALS.map((b) => {
            const done = b.done({
              posts_count: profile.posts_count,
              points: profile.points,
            });
            return (
              <span
                key={b.name}
                title={`${b.name} — ${b.desc}`}
                className={`hex-clip flex h-9 w-8 items-center justify-center ${
                  done
                    ? "bg-amber-400 text-white"
                    : "bg-vk-hover text-vk-text-alt2 opacity-60 grayscale dark:bg-vk-dark-alt"
                }`}
              >
                {b.icon}
              </span>
            );
          })}
        </div>
        <div className="mt-4 flex justify-center gap-6 border-t border-vk-divider pt-3 text-center dark:border-vk-dark-border">
          <span>
            <span className="block text-base font-bold tabular-nums text-vk-text dark:text-vk-dark-text">
              {profile.posts_count}
            </span>
            <span className="block text-[11px] font-bold uppercase tracking-wide text-vk-text-alt2">
              Posts
            </span>
          </span>
          <span>
            <span className="block text-base font-bold tabular-nums text-vk-text dark:text-vk-dark-text">
              {profile.followers_count}
            </span>
            <span className="block text-[11px] font-bold uppercase tracking-wide text-vk-text-alt2">
              Followers
            </span>
          </span>
          <span>
            <span className="block text-base font-bold tabular-nums text-vk-text dark:text-vk-dark-text">
              {profile.points}
            </span>
            <span className="block text-[11px] font-bold uppercase tracking-wide text-vk-text-alt2">
              Points
            </span>
          </span>
        </div>
        <div className="mt-5 flex gap-2">
          {followButton(false)}
          {messageButton(false)}
          {!isOwn && !token && (
            <Link
              href="/login"
              className="flex h-12 flex-1 items-center justify-center rounded-[10px] bg-vk-violet text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
            >
              Sign in to follow
            </Link>
          )}
        </div>
      </div>
    </article>
  );
}

export default function MembersPage() {
  const { token } = useAuth();
  const [members, setMembers] = useState<ProfileView[]>([]);
  const [total, setTotal] = useState(0);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"followed" | "new" | "az">("followed");
  const [view, setView] = useState<"grid" | "list">("grid");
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
  const visible = [...members]
    .filter(
      (m) =>
        !q ||
        m.username.toLowerCase().includes(q) ||
        (m.display_name ?? "").toLowerCase().includes(q) ||
        (m.bio ?? "").toLowerCase().includes(q),
    )
    .sort((a, b) => {
      if (sort === "followed") return b.followers_count - a.followers_count;
      if (sort === "new")
        return +new Date(b.created_at) - +new Date(a.created_at);
      return a.username.localeCompare(b.username);
    });

  return (
    <div>
      <PageBanner
        title={`Members${total > 0 ? ` (${total})` : ""}`}
        subtitle="Everyone on Dixlen — find people worth following."
        art="members"
      />

      <form
        onSubmit={(e) => e.preventDefault()}
        role="search"
        className="mt-4 flex flex-wrap items-center gap-3 rounded-xl bg-white p-4 shadow-vk-card dark:bg-vk-dark-card"
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search members"
            aria-label="Search members"
            className="h-12 min-w-0 flex-1 rounded-xl border border-vk-border bg-vk-card-alt px-4 text-sm font-semibold outline-none placeholder:text-vk-text-alt2 focus:border-vk-violet dark:border-vk-dark-border dark:bg-vk-dark-alt dark:text-vk-dark-text"
          />
          <button
            type="submit"
            aria-label="Search members"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[10px] bg-vk-cyan text-white shadow-vk-btn-cyan transition-colors hover:bg-vk-cyan-hover"
          >
            <IconSearch className="h-5 w-5" />
          </button>
        </div>
        <div className="flex items-center gap-1">
          {(
            [
              { key: "followed", label: "Most Followed" },
              { key: "new", label: "Newest" },
              { key: "az", label: "Alphabetical" },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setSort(t.key)}
              className={`border-b-4 px-3 py-2 text-sm font-bold transition-colors ${
                sort === t.key
                  ? "border-vk-cyan text-vk-text dark:text-vk-dark-text"
                  : "border-transparent text-vk-text-alt2 hover:text-vk-text dark:hover:text-vk-dark-text"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            onClick={() => setView("grid")}
            aria-label="Grid view"
            title="Grid view"
            className={`flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
              view === "grid"
                ? "bg-vk-highlight text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"
                : "text-vk-text-alt2 hover:bg-vk-highlight dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
            }`}
          >
            <IconGrid className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => setView("list")}
            aria-label="List view"
            title="List view"
            className={`flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
              view === "list"
                ? "bg-vk-highlight text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"
                : "text-vk-text-alt2 hover:bg-vk-highlight dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
            }`}
          >
            <IconList className="h-5 w-5" />
          </button>
        </div>
      </form>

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
        <div
          className={
            view === "grid"
              ? "mt-4 grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(300px,1fr))]"
              : "mt-4 space-y-4"
          }
        >
          {visible.map((m) => (
            <MemberRow key={m.id} profile={m} view={view} />
          ))}
        </div>
      )}
    </div>
  );
}
