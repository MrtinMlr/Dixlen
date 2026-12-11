"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Avatar } from "../../components/Avatar";
import { PageBanner } from "../../components/PageBanner";
import { IconSearch } from "../../components/icons";
import { api, ApiError, fmtK, type ProfileView } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { levelForPoints } from "../../lib/rank";

// People directory as scannable rows, the way every social app lists
// people: avatar, name, handle, one line of context, then Follow and
// Message. The old cover-card grid, badge strip, stat columns and
// grid/list toggle are cut; search plus three sort tabs is enough.

function MemberRow({ profile }: { profile: ProfileView }) {
  const { token, user } = useAuth();
  const router = useRouter();
  const [following, setFollowing] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [msgBusy, setMsgBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const isOwn = user?.id === profile.id;
  const name = profile.display_name ?? profile.username;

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
    setActionError("");
    const next = !following;
    setFollowing(next);
    try {
      if (next) await api.follow(token, profile.username);
      else await api.unfollow(token, profile.username);
    } catch {
      setFollowing(!next);
      setActionError("Could not update. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const message = async () => {
    if (!token || msgBusy) return;
    setMsgBusy(true);
    setActionError("");
    try {
      const conversation = await api.startConversation(token, profile.username);
      router.push(`/messages/${conversation.id}`);
    } catch {
      setActionError("Could not open messages. Try again.");
    } finally {
      setMsgBusy(false);
    }
  };

  return (
    <article className="flex flex-wrap items-center gap-x-3 gap-y-3 px-4 py-3.5 sm:px-5">
      <Link href={`/u/${profile.username}`} className="shrink-0" aria-label={name}>
        <Avatar
          username={profile.username}
          displayName={profile.display_name}
          avatarUrl={profile.avatar_url}
          size="sm"
          ring={false}
          level={levelForPoints(profile.points)}
        />
      </Link>
      <div className="min-w-0 flex-1 basis-40">
        <h2 className="truncate text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
          <Link href={`/u/${profile.username}`} className="hover:underline">
            {name}
          </Link>
        </h2>
        <p className="truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
          @{profile.username} · {fmtK(profile.followers_count)} followers ·{" "}
          {fmtK(profile.posts_count)} posts
        </p>
        {profile.bio && (
          <p className="mt-0.5 line-clamp-1 text-sm text-vk-text-alt dark:text-vk-dark-muted">
            {profile.bio}
          </p>
        )}
        {actionError && (
          <p role="alert" className="mt-1 text-[13px] font-medium text-vk-error">
            {actionError}
          </p>
        )}
      </div>
      {!isOwn && (
        <div className="flex shrink-0 gap-2">
          {token && following !== null && (
            <button
              type="button"
              onClick={() => void toggle()}
              disabled={busy}
              aria-pressed={following}
              className={`dx-btn ${following ? "dx-btn-secondary" : "dx-btn-primary"}`}
            >
              {busy ? "Working…" : following ? "Following" : "Follow"}
            </button>
          )}
          {token && (
            <button
              type="button"
              onClick={() => void message()}
              disabled={msgBusy}
              className="dx-btn dx-btn-secondary"
            >
              {msgBusy ? "Opening…" : "Message"}
            </button>
          )}
          {!token && (
            <Link href="/login" className="dx-btn dx-btn-primary">
              Sign in to follow
            </Link>
          )}
        </div>
      )}
    </article>
  );
}

export default function MembersPage() {
  const { token } = useAuth();
  const [members, setMembers] = useState<ProfileView[]>([]);
  const [total, setTotal] = useState(0);
  const [query, setQuery] = useState("");
  // "Active" sorts by post count: the API has no last-active
  // timestamp, and post count is the closest activity signal.
  const [sort, setSort] = useState<"active" | "new" | "az">("active");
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
      if (sort === "active") return b.posts_count - a.posts_count;
      if (sort === "new") return +new Date(b.created_at) - +new Date(a.created_at);
      return a.username.localeCompare(b.username);
    });

  return (
    <div className="mx-auto max-w-[760px]">
      <PageBanner
        title="Members"
        subtitle={total > 0 ? `${total} people in the community.` : "People in the community."}
      />

      <form onSubmit={(e) => e.preventDefault()} role="search" className="relative">
        <label htmlFor="member-search" className="sr-only">
          Search members
        </label>
        <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-vk-text-alt2 dark:text-vk-dark-muted2">
          <IconSearch className="h-5 w-5" />
        </span>
        <input
          id="member-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search members"
          className="dx-input pl-11"
        />
      </form>

      <div className="dx-tabs mt-2" role="tablist" aria-label="Sort members">
        {(
          [
            { key: "active", label: "Active" },
            { key: "new", label: "Newest" },
            { key: "az", label: "A to Z" },
          ] as const
        ).map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={sort === t.key}
            onClick={() => setSort(t.key)}
            className="dx-tab"
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="dx-card mt-4 px-6 py-10 text-center">
          <p role="alert" className="text-sm font-medium text-vk-error">
            {error}
          </p>
          <button type="button" onClick={() => void load()} className="dx-btn dx-btn-primary mt-4">
            Try again
          </button>
        </div>
      )}

      {loading && !error && (
        <p className="py-10 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
          Loading members…
        </p>
      )}

      {!loading && unavailable && (
        <div className="dx-card mt-4 px-6 py-10 text-center">
          <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
            The member list is not available yet
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            The directory service is still being set up.
          </p>
          <Link href="/" className="dx-btn dx-btn-primary mt-5">
            Back to the feed
          </Link>
        </div>
      )}

      {!loading && !unavailable && !error && visible.length === 0 && (
        <div className="dx-card mt-4 px-6 py-10 text-center">
          <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
            {q ? `No members match "${query.trim()}"` : "No members yet"}
          </h2>
          <p className="mt-1 text-sm text-vk-text-alt dark:text-vk-dark-muted">
            {q ? "Try a different word." : "People will show up here as they join."}
          </p>
          {q && (
            <button type="button" onClick={() => setQuery("")} className="dx-btn dx-btn-primary mt-5">
              Clear search
            </button>
          )}
        </div>
      )}

      {!loading && !unavailable && visible.length > 0 && (
        <div className="dx-card mt-4 divide-y divide-vk-divider overflow-hidden dark:divide-vk-dark-border">
          {visible.map((m) => (
            <MemberRow key={m.id} profile={m} />
          ))}
        </div>
      )}
    </div>
  );
}
