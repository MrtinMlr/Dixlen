"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, type AuthorView } from "../lib/api";
import { useAuth } from "../lib/auth";
import { Avatar } from "./Avatar";
import { IconMessage } from "./icons";

// Dixlen right rail: a friends/chat avatar stack. Dixlen has no friends
// API yet, so the rail shows the authors of the most recent public posts
// (real data from the public feed) with an online dot when their latest
// post is less than a day old.

type RailMember = {
  author: AuthorView;
  latestPostAt: string;
};

export function RightRail() {
  const { user } = useAuth();
  const [members, setMembers] = useState<RailMember[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .feed(null)
      .then((res) => {
        if (cancelled) return;
        const seen = new Map<string, RailMember>();
        for (const post of res.posts) {
          if (!seen.has(post.author.id)) {
            seen.set(post.author.id, {
              author: post.author,
              latestPostAt: post.created_at,
            });
          }
        }
        setMembers([...seen.values()].slice(0, 10));
      })
      .catch(() => {
        /* rail stays empty on feed errors */
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <aside className="fixed bottom-0 right-0 top-20 z-40 hidden w-20 flex-col items-center gap-3 overflow-y-auto border-l border-vk-divider bg-white py-4 dark:border-vk-dark-border dark:bg-vk-dark-card lg:flex">
      {user && (
        <Link href={`/u/${user.username}`} aria-label="My profile">
          <Avatar
            username={user.username}
            displayName={user.display_name}
            avatarUrl={user.avatar_url}
            size="md"
            online="online"
          />
        </Link>
      )}
      {!loaded &&
        Array.from({ length: 5 }).map((_, i) => (
          <span
            key={i}
            className="block h-14 w-[50px] animate-pulse rounded-xl bg-vk-hover dark:bg-vk-dark-alt"
          />
        ))}
      {loaded &&
        members
          .filter((m) => !user || m.author.id !== user.id)
          .map(({ author, latestPostAt }) => {
            const fresh =
              Date.now() - new Date(latestPostAt).getTime() < 24 * 3600 * 1000;
            return (
              <Link
                key={author.id}
                href={`/u/${author.username}`}
                title={author.display_name ?? author.username}
                aria-label={author.display_name ?? author.username}
              >
                <Avatar
                  username={author.username}
                  displayName={author.display_name}
                  avatarUrl={author.avatar_url}
                  size="md"
                  online={fresh ? "online" : "away"}
                />
              </Link>
            );
          })}
      {user && (
        <Link
          href="/messages"
          title="Messages"
          aria-label="Messages"
          className="mt-auto flex h-12 w-12 shrink-0 items-center justify-center rounded-[10px] bg-vk-cyan text-white shadow-vk-btn-cyan transition-colors hover:bg-vk-cyan-hover"
        >
          <IconMessage className="h-5 w-5" />
        </Link>
      )}
      {loaded && members.length === 0 && !user && (
        <Link
          href="/register"
          className="flex h-12 w-12 items-center justify-center rounded-xl bg-vk-cyan text-lg font-black text-white shadow-vk-btn-cyan"
          title="Join free"
          aria-label="Join free"
        >
          +
        </Link>
      )}
    </aside>
  );
}
