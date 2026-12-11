"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Avatar } from "../../components/Avatar";
import { PageBanner } from "../../components/PageBanner";
import { api, ApiError, type ProfileView } from "../../lib/api";
import { useAuth } from "../../lib/auth";

// Friends on Dixlen are the people you follow (there is no separate
// friend-request system in the API yet). Two tabs, Following and
// Followers, with people rows and one clear action each.

function PersonRow({
  profile,
  showUnfollow,
  onUnfollow,
}: {
  profile: ProfileView;
  showUnfollow: boolean;
  onUnfollow: () => void;
}) {
  const { token } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const name = profile.display_name ?? profile.username;

  const message = async () => {
    if (!token || busy) return;
    setBusy(true);
    setError("");
    try {
      const conversation = await api.startConversation(token, profile.username);
      router.push(`/messages/${conversation.id}`);
    } catch {
      setError("Could not open messages. Try again.");
    } finally {
      setBusy(false);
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
        />
      </Link>
      <div className="min-w-0 flex-1 basis-40">
        <h2 className="truncate text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
          <Link href={`/u/${profile.username}`} className="hover:underline">
            {name}
          </Link>
        </h2>
        <p className="truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
          @{profile.username}
        </p>
        {profile.bio && (
          <p className="mt-0.5 line-clamp-1 text-sm text-vk-text-alt dark:text-vk-dark-muted">
            {profile.bio}
          </p>
        )}
        {error && (
          <p role="alert" className="mt-1 text-[13px] font-medium text-vk-error">
            {error}
          </p>
        )}
      </div>
      <div className="flex shrink-0 gap-2">
        <button
          type="button"
          onClick={() => void message()}
          disabled={busy}
          className="dx-btn dx-btn-primary"
        >
          {busy ? "Opening…" : "Message"}
        </button>
        {showUnfollow && (
          <button type="button" onClick={onUnfollow} className="dx-btn dx-btn-secondary">
            Unfollow
          </button>
        )}
      </div>
    </article>
  );
}

export default function FriendsPage() {
  const { token, user, loading } = useAuth();
  const router = useRouter();
  const [following, setFollowing] = useState<ProfileView[]>([]);
  const [followers, setFollowers] = useState<ProfileView[]>([]);
  const [tab, setTab] = useState<"following" | "followers">("following");
  const [pageLoading, setPageLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!token) return;
    setPageLoading(true);
    setError("");
    try {
      const [fing, fers] = await Promise.all([
        api.followingList(token),
        api.followersList(token),
      ]);
      setFollowing(fing.following);
      setFollowers(fers.followers);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load friends.");
    } finally {
      setPageLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  useEffect(() => {
    if (token) void load();
  }, [token, load]);

  const unfollow = async (profile: ProfileView) => {
    if (!token) return;
    const prev = following;
    setFollowing((list) => list.filter((f) => f.id !== profile.id));
    try {
      await api.unfollow(token, profile.username);
    } catch {
      setFollowing(prev);
      setError("Could not unfollow. Try again.");
    }
  };

  if (loading || !user) {
    return (
      <p className="py-10 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
        Loading…
      </p>
    );
  }

  const shown = tab === "following" ? following : followers;

  return (
    <div className="mx-auto max-w-[760px]">
      <PageBanner title="Friends" subtitle="People you follow, and people following you." />

      <div className="dx-tabs" role="tablist" aria-label="Friends">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "following"}
          onClick={() => setTab("following")}
          className="dx-tab"
        >
          Following ({following.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "followers"}
          onClick={() => setTab("followers")}
          className="dx-tab"
        >
          Followers ({followers.length})
        </button>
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

      {pageLoading && !error && (
        <p className="py-10 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
          Loading friends…
        </p>
      )}

      {!pageLoading && !error && shown.length === 0 && (
        <div className="dx-card mt-4 px-6 py-10 text-center">
          <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
            {tab === "following" ? "Not following anyone yet" : "No followers yet"}
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            {tab === "following"
              ? "Find people to follow in the member directory."
              : "Post in the feed and people will find you."}
          </p>
          <Link
            href={tab === "following" ? "/members" : "/"}
            className="dx-btn dx-btn-primary mt-5"
          >
            {tab === "following" ? "Find people" : "Go to the feed"}
          </Link>
        </div>
      )}

      {!pageLoading && shown.length > 0 && (
        <div className="dx-card mt-4 divide-y divide-vk-divider overflow-hidden dark:divide-vk-dark-border">
          {shown.map((f) => (
            <PersonRow
              key={f.id}
              profile={f}
              showUnfollow={tab === "following"}
              onUnfollow={() => void unfollow(f)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
