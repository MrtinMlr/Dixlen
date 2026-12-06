// Discover — the discovery tab (research, Synthesis §6: Pinterest's
// search + Related Pins, TikTok's fair exposure made transparent,
// YouTube's Subs). Search on top, trending topics, "Groups for you",
// "People you may know" (friends-of-friends first), and Related posts
// under every open post.
//
// Every recommendation carries its reason — discovery here is always
// explainable. Demo-only: built from lib/demo-discovery.ts. In the
// normal app there is no discovery backend yet, so it renders an
// honest "not open yet" state.
"use client";

import Link from "next/link";
import { useState } from "react";
import { Avatar } from "../../components/Avatar";
import { NotOpenYet } from "../../components/DemoSections";
import { GroupTile } from "../../components/GroupTile";
import { PageBanner } from "../../components/PageBanner";
import { PostCard } from "../../components/PostCard";
import { SearchBar } from "../../components/SearchBar";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { IS_DEMO } from "../../lib/demo";
import { DEMO_POSTS } from "../../lib/demo-data";
import {
  DEMO_TRENDING_TOPICS,
  exposureFor,
  groupsForYou,
  peopleYouMayKnow,
  relatedPostsFor,
} from "../../lib/demo-discovery";
import { friendsInGroup } from "../../lib/demo-groups";
import { IconUserPlus } from "../../components/icons";

export default function DiscoverPage() {
  const { token, user } = useAuth();
  const [followed, setFollowed] = useState<Set<string>>(new Set());

  if (!IS_DEMO) {
    return (
      <NotOpenYet
        title="Discover isn't open yet"
        text="Search, trending topics and recommendations are still being built. Check back soon."
      />
    );
  }

  const trending = DEMO_TRENDING_TOPICS;
  const groups = groupsForYou(6);
  const people = peopleYouMayKnow(6);
  // Featured post for the Related-posts section: the most-reacted
  // demo post, with its graduated-exposure note shown honestly.
  const featured = DEMO_POSTS[0];
  const related = featured ? relatedPostsFor(featured, 4) : [];
  const exposure = featured ? exposureFor(featured) : null;

  const toggleFollow = async (username: string) => {
    if (!token || !user) return;
    const isFollowing = followed.has(username);
    try {
      if (isFollowing) await api.unfollow(token, username);
      else await api.follow(token, username);
      setFollowed((prev) => {
        const next = new Set(prev);
        if (isFollowing) next.delete(username);
        else next.add(username);
        return next;
      });
    } catch {
      /* follow stays as it was; the button is honest about failure */
    }
  };

  const friendsLabel = (slug: string): string => {
    const names = friendsInGroup(slug);
    if (names.length === 0) return "";
    if (names.length === 1) return `${names[0]} is a member`;
    if (names.length === 2) return `${names[0]} and ${names[1]} are members`;
    return `${names[0]}, ${names[1]} and ${names.length - 2} more friends are members`;
  };

  return (
    <div>
      <PageBanner
        title="Discover"
        subtitle="New people, new groups, new ideas — and always a reason why you're seeing them."
        art="feed"
      />

      <div className="mt-4">
        <SearchBar placeholder="Search Dixlen" />
      </div>

      {/* Trending topics */}
      <section className="mt-6">
        <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
          Trending topics
        </h2>
        <ul className="mt-3 flex flex-wrap gap-2">
          {trending.map((t) => (
            <li key={t.id}>
              <Link
                href={`/search?q=${encodeURIComponent(t.label)}`}
                title={t.reason}
                className="flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-vk-text shadow-vk-card transition-colors hover:bg-vk-highlight dark:bg-vk-dark-card dark:text-vk-dark-text dark:hover:bg-vk-dark-alt"
              >
                #{t.label}
                <span className="rounded-full bg-vk-violet/10 px-2 py-0.5 text-[11px] font-bold text-vk-violet dark:bg-vk-violet/20 dark:text-vk-cyan-light">
                  {t.posts} post{t.posts === 1 ? "" : "s"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs font-medium text-vk-text-alt2">
          Trending means people are actually talking about it — counts come
          from posts and forum topics.
        </p>
      </section>

      {/* Groups for you */}
      <section className="mt-8">
        <div className="flex items-baseline justify-between">
          <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
            Groups for you
          </h2>
          <Link
            href="/groups"
            className="text-xs font-semibold text-vk-cyan-dark hover:underline"
          >
            Browse all groups
          </Link>
        </div>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          {groups.map(({ group, reason }) => (
            <GroupTile
              key={group.id}
              group={group}
              reason={reason}
              friendsLabel={friendsLabel(group.slug) || undefined}
            />
          ))}
        </div>
      </section>

      {/* People you may know — friends-of-friends first */}
      <section className="mt-8">
        <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
          People you may know
        </h2>
        <p className="mt-0.5 text-xs font-medium text-vk-text-alt">
          Friends of your friends first — never strangers.
        </p>
        <ul className="mt-3 space-y-2">
          {people.map(({ profile, reason }) => {
            const isFollowing = followed.has(profile.username);
            return (
              <li
                key={profile.id}
                className="flex items-center gap-3 rounded-xl bg-white p-4 shadow-vk-card dark:bg-vk-dark-card"
              >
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
                  <span className="block truncate text-xs font-medium text-vk-text-alt">
                    @{profile.username} · {reason}
                  </span>
                  {profile.bio && (
                    <span className="mt-0.5 block truncate text-xs font-medium text-vk-text-alt2">
                      {profile.bio}
                    </span>
                  )}
                </span>
                {user && (
                  <button
                    type="button"
                    onClick={() => void toggleFollow(profile.username)}
                    className={`flex h-10 shrink-0 items-center gap-1.5 rounded-[10px] px-4 text-xs font-semibold text-white transition-colors ${
                      isFollowing
                        ? "bg-vk-text hover:opacity-90 dark:bg-vk-dark-alt"
                        : "bg-vk-violet shadow-vk-btn-violet hover:bg-vk-violet-hover"
                    }`}
                  >
                    <IconUserPlus className="h-4 w-4" />
                    {isFollowing ? "Following" : "Follow"}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {/* Related posts — under every open post (Pinterest's engine). */}
      {featured && related.length > 0 && (
        <section className="mt-8">
          <h2 className="text-base font-semibold text-vk-text dark:text-vk-dark-text">
            Related posts
          </h2>
          <p className="mt-0.5 text-xs font-medium text-vk-text-alt">
            Related to{" "}
            <Link
              href={`/posts/${featured.id}`}
              className="font-semibold text-vk-cyan-dark hover:underline"
            >
              {featured.author.display_name ?? featured.author.username}
              &apos;s post
            </Link>
            {exposure && (
              <>
                {" "}· shown to {exposure.shownTo} people so far —{" "}
                {exposure.stage.toLowerCase()}
              </>
            )}
          </p>
          <div className="mt-3 space-y-4">
            {related.map(({ post, reason }) => (
              <div key={post.id}>
                <PostCard post={post} />
                <p className="mt-1 pl-1 text-xs font-semibold text-vk-text-alt2">
                  Why this? {reason}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
