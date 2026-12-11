// Discover: search first, then familiar scannable rows for topics,
// groups, people and posts. Three tabs at most (All, People, Groups).
// Every suggestion keeps its reason as one quiet line, so a newcomer
// can look around safely and pick one low-risk first step: follow a
// person or join a group. Nobody is pushed to post.
//
// Demo-only data from lib/demo-discovery.ts. In the normal app there
// is no discovery backend yet, so it renders an honest empty state.
"use client";

import Link from "next/link";
import { useState } from "react";
import { Avatar } from "../../components/Avatar";
import { NotOpenYet } from "../../components/DemoSections";
import { PageBanner } from "../../components/PageBanner";
import { SearchBar } from "../../components/SearchBar";
import { api, groupMembersCount, type GroupView } from "../../lib/api";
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

type Tab = "all" | "people" | "groups";

const TABS: { key: Tab; label: string }[] = [
  { key: "all", label: "All" },
  { key: "people", label: "People" },
  { key: "groups", label: "Groups" },
];

export default function DiscoverPage() {
  const { token, user } = useAuth();
  const [tab, setTab] = useState<Tab>("all");
  const [followed, setFollowed] = useState<Set<string>>(new Set());
  // slug -> joined, overriding the group's own is_member once tapped.
  const [joined, setJoined] = useState<Record<string, boolean>>({});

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
  const featured = DEMO_POSTS[0];
  const related = featured ? relatedPostsFor(featured, 4) : [];
  const exposure = featured ? exposureFor(featured) : null;

  const toggleFollow = async (username: string) => {
    if (!token || !user) return;
    const isFollowing = followed.has(username);
    // Optimistic: the button answers at once, and reverts on failure.
    setFollowed((prev) => {
      const next = new Set(prev);
      if (isFollowing) next.delete(username);
      else next.add(username);
      return next;
    });
    try {
      if (isFollowing) await api.unfollow(token, username);
      else await api.follow(token, username);
    } catch {
      setFollowed((prev) => {
        const next = new Set(prev);
        if (isFollowing) next.add(username);
        else next.delete(username);
        return next;
      });
    }
  };

  const toggleJoin = async (group: GroupView) => {
    if (!token || !user) return;
    const isJoined = joined[group.slug] ?? group.is_member;
    setJoined((prev) => ({ ...prev, [group.slug]: !isJoined }));
    try {
      if (isJoined) await api.leaveGroup(token, group.slug);
      else await api.joinGroup(token, group.slug);
    } catch {
      setJoined((prev) => ({ ...prev, [group.slug]: isJoined }));
    }
  };

  const friendsLabel = (slug: string): string => {
    const names = friendsInGroup(slug);
    if (names.length === 0) return "";
    if (names.length === 1) return `${names[0]} is a member`;
    if (names.length === 2) return `${names[0]} and ${names[1]} are members`;
    return `${names[0]}, ${names[1]} and ${names.length - 2} more friends are members`;
  };

  const groupRows = (limit: number) => (
    <ul className="divide-y divide-vk-divider dark:divide-vk-dark-border">
      {groups.slice(0, limit).map(({ group, reason }) => {
        const members = groupMembersCount(group);
        const isJoined = joined[group.slug] ?? group.is_member;
        const why = friendsLabel(group.slug) || reason;
        return (
          <li key={group.id} className="flex items-center gap-3 py-3">
            <Link
              href={`/groups/${group.slug}`}
              className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg"
            >
              <span
                aria-hidden="true"
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-vk-violet-soft text-base font-bold text-vk-violet dark:bg-vk-dark-alt dark:text-vk-cyan-light"
              >
                {group.name.charAt(0)}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">
                  {group.name}
                </span>
                <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                  {group.visibility === "public" ? "Public" : "Members-only"}
                  {" · "}
                  {members} member{members === 1 ? "" : "s"}
                  {why ? ` · ${why}` : ""}
                </span>
                {group.description && (
                  <span className="mt-0.5 line-clamp-1 block text-[13px] text-vk-text-alt2 dark:text-vk-dark-muted2">
                    {group.description}
                  </span>
                )}
              </span>
            </Link>
            {user && (
              <button
                type="button"
                onClick={() => void toggleJoin(group)}
                aria-pressed={isJoined}
                className={`dx-btn shrink-0 px-4 ${isJoined ? "dx-btn-secondary" : "dx-btn-primary"}`}
              >
                {isJoined ? "Joined" : "Join"}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );

  const peopleRows = (limit: number) => (
    <ul className="divide-y divide-vk-divider dark:divide-vk-dark-border">
      {people.slice(0, limit).map(({ profile, reason }) => {
        const isFollowing = followed.has(profile.username);
        return (
          <li key={profile.id} className="flex items-center gap-3 py-3">
            <Link
              href={`/u/${profile.username}`}
              className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg"
            >
              <Avatar
                username={profile.username}
                displayName={profile.display_name}
                avatarUrl={profile.avatar_url}
                size="sm"
                ring={false}
              />
              <span className="min-w-0">
                <span className="block truncate text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">
                  {profile.display_name ?? profile.username}
                </span>
                <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                  @{profile.username} · {reason}
                </span>
                {profile.bio && (
                  <span className="mt-0.5 line-clamp-1 block text-[13px] text-vk-text-alt2 dark:text-vk-dark-muted2">
                    {profile.bio}
                  </span>
                )}
              </span>
            </Link>
            {user && (
              <button
                type="button"
                onClick={() => void toggleFollow(profile.username)}
                aria-pressed={isFollowing}
                className={`dx-btn shrink-0 px-4 ${isFollowing ? "dx-btn-secondary" : "dx-btn-primary"}`}
              >
                {isFollowing ? "Following" : "Follow"}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="mx-auto max-w-2xl">
      <PageBanner title="Discover" subtitle="People, groups and topics to explore." />

      <SearchBar placeholder="Search Dixlen" />
      <p className="mt-3 text-sm text-vk-text-alt dark:text-vk-dark-muted">
        Look around first. When something looks interesting, follow a person
        or join a group. You do not need to post anything.
      </p>

      <div className="dx-tabs mt-4" role="tablist" aria-label="Discover">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className="dx-tab"
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "all" && (
        <>
          {trending.length > 0 && (
            <section className="mt-6" aria-labelledby="discover-trending">
              <h2
                id="discover-trending"
                className="text-base font-semibold text-vk-text dark:text-vk-dark-text"
              >
                Trending topics
              </h2>
              <ul className="mt-3 flex flex-wrap gap-2">
                {trending.map((t) => (
                  <li key={t.id}>
                    <Link
                      href={`/search?q=${encodeURIComponent(t.label)}`}
                      title={t.reason}
                      className="dx-chip min-h-11 px-4"
                    >
                      <span className="font-semibold text-vk-text dark:text-vk-dark-text">
                        #{t.label}
                      </span>
                      <span className="text-vk-text-alt2 dark:text-vk-dark-muted2">
                        {t.posts} post{t.posts === 1 ? "" : "s"}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="mt-8" aria-labelledby="discover-groups">
            <div className="flex items-center justify-between gap-3">
              <h2
                id="discover-groups"
                className="text-base font-semibold text-vk-text dark:text-vk-dark-text"
              >
                Groups for you
              </h2>
              <button
                type="button"
                onClick={() => setTab("groups")}
                className="flex min-h-11 items-center px-2 text-sm font-semibold text-vk-violet hover:underline dark:text-vk-cyan-light"
              >
                See all
              </button>
            </div>
            {groups.length > 0 ? (
              groupRows(4)
            ) : (
              <div className="py-8 text-center">
                <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
                  No group suggestions yet.
                </p>
                <Link href="/groups" className="dx-btn dx-btn-primary mt-4">
                  Browse groups
                </Link>
              </div>
            )}
          </section>

          <section className="mt-8" aria-labelledby="discover-people">
            <div className="flex items-center justify-between gap-3">
              <h2
                id="discover-people"
                className="text-base font-semibold text-vk-text dark:text-vk-dark-text"
              >
                People you may know
              </h2>
              <button
                type="button"
                onClick={() => setTab("people")}
                className="flex min-h-11 items-center px-2 text-sm font-semibold text-vk-violet hover:underline dark:text-vk-cyan-light"
              >
                See all
              </button>
            </div>
            {people.length > 0 ? (
              peopleRows(4)
            ) : (
              <div className="py-8 text-center">
                <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
                  No people to suggest yet.
                </p>
                <Link href="/search" className="dx-btn dx-btn-primary mt-4">
                  Search for people
                </Link>
              </div>
            )}
          </section>

          {featured && related.length > 0 && (
            <section className="mt-8" aria-labelledby="discover-posts">
              <h2
                id="discover-posts"
                className="text-base font-semibold text-vk-text dark:text-vk-dark-text"
              >
                Posts to explore
              </h2>
              <p className="mt-1 text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                Related to{" "}
                <Link
                  href={`/posts/${featured.id}`}
                  className="font-semibold text-vk-violet hover:underline dark:text-vk-cyan-light"
                >
                  {featured.author.display_name ?? featured.author.username}
                  &apos;s post
                </Link>
                .
                {exposure
                  ? ` New posts reach a small group first, then more people. This one has reached ${exposure.shownTo} people so far.`
                  : ""}
              </p>
              <ul className="mt-2 divide-y divide-vk-divider dark:divide-vk-dark-border">
                {related.map(({ post, reason }) => (
                  <li key={post.id}>
                    <Link
                      href={`/posts/${post.id}`}
                      className="flex min-h-11 items-start gap-3 rounded-lg py-3"
                    >
                      <Avatar
                        username={post.author.username}
                        displayName={post.author.display_name}
                        avatarUrl={post.author.avatar_url}
                        size="sm"
                        ring={false}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">
                          {post.author.display_name ?? post.author.username}
                        </span>
                        <span className="mt-0.5 line-clamp-2 block text-sm text-vk-text-alt dark:text-vk-dark-muted">
                          {post.body}
                        </span>
                        <span className="mt-1 block text-[13px] text-vk-text-alt2 dark:text-vk-dark-muted2">
                          {reason}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {tab === "people" && (
        <section className="mt-4" aria-label="People you may know">
          <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
            Friends of your friends first.
          </p>
          {people.length > 0 ? (
            peopleRows(6)
          ) : (
            <div className="py-10 text-center">
              <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
                No people to suggest yet.
              </p>
              <Link href="/search" className="dx-btn dx-btn-primary mt-4">
                Search for people
              </Link>
            </div>
          )}
        </section>
      )}

      {tab === "groups" && (
        <section className="mt-4" aria-label="Groups for you">
          {groups.length > 0 ? (
            <>
              {groupRows(6)}
              <Link
                href="/groups"
                className="mt-2 flex min-h-11 items-center justify-center text-sm font-semibold text-vk-violet hover:underline dark:text-vk-cyan-light"
              >
                Browse all groups
              </Link>
            </>
          ) : (
            <div className="py-10 text-center">
              <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
                No group suggestions yet.
              </p>
              <Link href="/groups" className="dx-btn dx-btn-primary mt-4">
                Browse groups
              </Link>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
