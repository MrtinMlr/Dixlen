"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Avatar } from "../../components/Avatar";
import { api, ApiError, type ProfileView } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { IconMessage } from "../../components/icons";

// Friends on Dixlen are the people you follow (there is no separate
// friend-request system in the API yet). This page lists who you follow
// and who follows you, with unfollow + message actions that work.

function PersonCard({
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

  const message = async () => {
    if (!token || busy) return;
    setBusy(true);
    try {
      const conversation = await api.startConversation(token, profile.username);
      router.push(`/messages/${conversation.id}`);
    } catch {
      /* stay on the page */
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="flex items-center gap-3 rounded-xl bg-white p-5 shadow-vk-card dark:bg-vk-dark-card">
      <Link href={`/u/${profile.username}`} className="shrink-0">
        <Avatar
          username={profile.username}
          displayName={profile.display_name}
          avatarUrl={profile.avatar_url}
          size="md"
        />
      </Link>
      <span className="min-w-0 flex-1">
        <Link
          href={`/u/${profile.username}`}
          className="block truncate text-sm font-semibold text-vk-text hover:underline dark:text-vk-dark-text"
        >
          {profile.display_name ?? profile.username}
        </Link>
        <span className="block text-xs font-medium text-vk-text-alt">
          @{profile.username}
        </span>
      </span>
      <button
        type="button"
        onClick={() => void message()}
        disabled={busy}
        aria-label={`Message ${profile.display_name ?? profile.username}`}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-vk-cyan text-white shadow-vk-btn-cyan transition-colors hover:bg-vk-cyan-hover disabled:opacity-50"
      >
        <IconMessage className="h-5 w-5" />
      </button>
      {showUnfollow && (
        <button
          type="button"
          onClick={onUnfollow}
          className="h-10 shrink-0 rounded-[10px] px-3 text-sm font-semibold text-vk-text-alt transition-colors hover:bg-vk-highlight hover:text-vk-red dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
        >
          Unfollow
        </button>
      )}
    </article>
  );
}

export default function FriendsPage() {
  const { token, user, loading } = useAuth();
  const router = useRouter();
  const [following, setFollowing] = useState<ProfileView[]>([]);
  const [followers, setFollowers] = useState<ProfileView[]>([]);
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
    try {
      await api.unfollow(token, profile.username);
      setFollowing((prev) => prev.filter((f) => f.id !== profile.id));
    } catch {
      /* stays listed */
    }
  };

  if (loading || !user) {
    return (
      <p className="py-10 text-center text-sm font-medium text-vk-text-alt">
        Loading…
      </p>
    );
  }

  return (
    <div>
      <section className="relative min-h-[160px] overflow-hidden rounded-xl bg-vk-violet px-8 py-8">
        <div className="relative">
          <h1 className="text-2xl font-semibold text-white sm:text-4xl">
            Friends
          </h1>
          <p className="mt-2 hidden text-base font-medium text-white/90 sm:block">
            People you follow — and people following you.
          </p>
        </div>
      </section>

      {error && (
        <p role="alert" className="mt-4 rounded-xl border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-semibold text-vk-error dark:bg-red-950/40">
          {error}
        </p>
      )}

      {pageLoading && (
        <p className="py-10 text-center text-sm font-medium text-vk-text-alt">
          Loading friends…
        </p>
      )}

      {!pageLoading && (
        <div className="mt-4 space-y-8">
          <section>
            <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
              Following ({following.length})
            </h2>
            {following.length === 0 ? (
              <div className="mt-3 rounded-xl bg-white px-6 py-10 text-center shadow-vk-card dark:bg-vk-dark-card">
                <p className="text-sm font-medium leading-6 text-vk-text-alt">
                  Not following anyone yet. Find people on the{" "}
                  <Link href="/members" className="font-semibold text-vk-violet hover:underline">
                    members page
                  </Link>
                  .
                </p>
              </div>
            ) : (
              <div className="mt-3 grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(320px,1fr))]">
                {following.map((f) => (
                  <PersonCard
                    key={f.id}
                    profile={f}
                    showUnfollow
                    onUnfollow={() => void unfollow(f)}
                  />
                ))}
              </div>
            )}
          </section>

          <section>
            <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
              Followers ({followers.length})
            </h2>
            {followers.length === 0 ? (
              <div className="mt-3 rounded-xl bg-white px-6 py-10 text-center shadow-vk-card dark:bg-vk-dark-card">
                <p className="text-sm font-medium leading-6 text-vk-text-alt">
                  No followers yet. Post in the feed and people will find you.
                </p>
              </div>
            ) : (
              <div className="mt-3 grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(320px,1fr))]">
                {followers.map((f) => (
                  <PersonCard
                    key={f.id}
                    profile={f}
                    showUnfollow={false}
                    onUnfollow={() => {}}
                  />
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
