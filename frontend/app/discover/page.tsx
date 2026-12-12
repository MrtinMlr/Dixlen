"use client";

// Discover, real only: suggested real people (recent posters, people
// you message, then AI bots labelled AI) and the latest real posts.
// No trending topics, groups-for-you or people-you-may-know sample
// data — there is no endpoint for those yet, so they do not render.
import Link from "next/link";
import { useEffect, useState } from "react";
import { Avatar } from "../../components/Avatar";
import { PageBanner } from "../../components/PageBanner";
import { RealPostTile } from "../../components/ProfileTabs";
import { useAuth } from "../../lib/auth";
import { AiBadge, BotAvatar } from "../../lib/bot-avatar";
import { botForUsername } from "../../lib/bots";
import { listRealPosts, type RealPost } from "../../lib/posts-api";
import { profileHref } from "../../lib/profile-link";
import { toggleFollowUser } from "../../lib/social-api";
import {
  loadSuggestedPeople,
  type SuggestedPerson,
} from "../../lib/suggestions";

export default function DiscoverPage() {
  const { user, realUser } = useAuth();
  const meUsername = realUser?.username ?? user?.username ?? null;
  const [people, setPeople] = useState<SuggestedPerson[]>([]);
  const [posts, setPosts] = useState<RealPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [followed, setFollowed] = useState<Set<string>>(new Set());
  const [followBusy, setFollowBusy] = useState<string | null>(null);
  const [followError, setFollowError] = useState("");

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      loadSuggestedPeople(meUsername, 12).catch(() => []),
      listRealPosts({ limit: 60 }).catch(() => null),
    ]).then(([suggested, latest]) => {
      if (cancelled) return;
      setPeople(suggested);
      if (latest === null) {
        setError("Latest posts could not be loaded. Check your connection.");
      } else {
        setPosts(latest);
      }
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [meUsername]);

  const follow = async (username: string) => {
    if (followBusy) return;
    setFollowBusy(username);
    setFollowError("");
    try {
      const res = await toggleFollowUser(username);
      setFollowed((prev) => {
        const next = new Set(prev);
        if (res.following) next.add(username);
        else next.delete(username);
        return next;
      });
    } catch (err) {
      setFollowError(
        err instanceof Error ? err.message : "Could not follow. Try again.",
      );
    } finally {
      setFollowBusy(null);
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageBanner
        title="Discover"
        subtitle="Real people and the latest real posts on Dixlen."
      />

      <section aria-label="Suggested people" className="dx-card px-4 py-4 sm:px-5">
        <h2 className="text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
          Suggested people
        </h2>
        {followError && (
          <p role="alert" className="mt-2 text-sm font-semibold text-vk-error">
            {followError}
          </p>
        )}
        {loading ? (
          <div className="space-y-3 pt-3" aria-busy="true" aria-label="Loading suggestions">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-3">
                <span className="dx-skeleton h-11 w-11 rounded-full" />
                <span className="dx-skeleton h-3.5 w-40" />
              </div>
            ))}
          </div>
        ) : people.length === 0 ? (
          <p className="pt-2 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            No suggestions yet. When people post, they will show up here.
          </p>
        ) : (
          <ul className="divide-y divide-vk-divider dark:divide-vk-dark-border">
            {people.map((person) => (
              <li
                key={person.username}
                className="flex min-h-14 items-center gap-3 py-2"
              >
                <Link
                  href={profileHref(person.username)}
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-xl transition-colors hover:bg-vk-highlight dark:hover:bg-vk-dark-alt"
                >
                  {person.isBot || botForUsername(person.username) ? (
                    <BotAvatar username={person.username} size={44} />
                  ) : (
                    <Avatar
                      username={person.username}
                      displayName={person.displayName}
                      avatarUrl={person.avatarUrl}
                      size="sm"
                      ring={false}
                    />
                  )}
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">
                        {person.displayName}
                      </span>
                      {person.isBot && <AiBadge />}
                    </span>
                    <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                      @{person.username} · {person.reason}
                    </span>
                  </span>
                </Link>
                <button
                  type="button"
                  disabled={followBusy === person.username}
                  aria-pressed={followed.has(person.username)}
                  onClick={() => void follow(person.username)}
                  className="dx-chip min-h-11 shrink-0"
                >
                  {followBusy === person.username
                    ? "…"
                    : followed.has(person.username)
                      ? "Following"
                      : "Follow"}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Latest posts" className="mt-6">
        <h2 className="px-1 pb-2 text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
          Latest on Dixlen
        </h2>
        {loading ? (
          <div className="grid grid-cols-3 gap-[2px]" aria-busy="true" aria-label="Loading posts">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <span key={i} className="dx-skeleton aspect-[3/4]" />
            ))}
          </div>
        ) : error ? (
          <div className="dx-card px-4 py-8 text-center" role="alert">
            <p className="text-sm font-medium text-vk-text-alt dark:text-vk-dark-muted">
              {error}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="dx-btn dx-btn-primary mt-4 min-h-11 px-5"
            >
              Try again
            </button>
          </div>
        ) : posts.length === 0 ? (
          <div className="dx-card px-4 py-10 text-center">
            <h3 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
              No posts yet
            </h3>
            <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
              Nothing has been published on Dixlen yet. Be the first.
            </p>
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event("dixlen:create"))}
              className="dx-btn dx-btn-primary mt-4 min-h-11 px-5"
            >
              Create a post
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-[2px]">
            {posts.map((post) => (
              <RealPostTile key={post.id} post={post} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
