// GroupLeaderboard — per-group leaderboards ONLY.
//
// CONTRACT: group pages import exactly this component as
// `GroupLeaderboard({ groupSlug })`. It shows the top contributors in
// THIS group this week. There is deliberately no global leaderboard:
// global boards reward volume over quality and invite farming.
"use client";

import Link from "next/link";
import { IS_DEMO } from "../lib/demo";
import { demoProfile } from "../lib/demo-data";
import { useAuth } from "../lib/auth";
import { Avatar } from "./Avatar";
import { rankForPoints } from "../lib/rank";
import { groupNameFor, weeklyLeaderboard } from "../lib/demo-gamification";

export function GroupLeaderboard({ groupSlug }: { groupSlug: string }) {
  const { user } = useAuth();

  if (!IS_DEMO) {
    return (
      <div className="rounded-xl bg-white p-6 shadow-vk-card dark:bg-vk-dark-card">
        <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
          Top contributors this week
        </h2>
        <p className="mt-2 text-sm font-medium leading-6 text-vk-text-alt">
          The weekly leaderboard needs the live server.
        </p>
      </div>
    );
  }

  const rows = weeklyLeaderboard(groupSlug);
  const groupName = groupNameFor(groupSlug) ?? "this group";

  return (
    <section className="rounded-xl bg-white p-6 shadow-vk-card dark:bg-vk-dark-card">
      <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
        Top contributors this week
      </h2>
      <p className="mt-1 text-sm font-medium leading-6 text-vk-text-alt">
        The most helpful members of {groupName} — this week only, resetting
        Monday.
      </p>

      {rows.length === 0 ? (
        <p className="mt-4 text-sm font-medium leading-6 text-vk-text-alt">
          No contributions this week yet — be the first to post.
        </p>
      ) : (
        <ol className="mt-4 space-y-4">
          {rows.map((row, i) => {
            let profile: ReturnType<typeof demoProfile> | null = null;
            try {
              profile = demoProfile(row.username);
            } catch {
              profile = null;
            }
            if (!profile) return null;
            const isMe = user?.username === row.username;
            return (
              <li
                key={row.username}
                className={`flex items-center gap-3 rounded-xl p-2 ${
                  isMe ? "bg-vk-violet/5 dark:bg-vk-violet/10" : ""
                }`}
              >
                <span className="w-5 shrink-0 text-center text-sm font-black text-vk-text-alt2">
                  {i + 1}
                </span>
                <Avatar
                  username={profile.username}
                  displayName={profile.display_name}
                  avatarUrl={profile.avatar_url}
                  size="sm"
                  ring={false}
                />
                <span className="min-w-0 flex-1">
                  <Link
                    href={`/u/${profile.username}`}
                    className="block truncate text-sm font-bold text-vk-text hover:underline dark:text-vk-dark-text"
                  >
                    {profile.display_name}
                    {isMe && (
                      <span className="ml-2 rounded-full bg-vk-violet/10 px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-vk-violet dark:text-vk-cyan-light">
                        You
                      </span>
                    )}
                  </Link>
                  <span className="block text-xs font-medium text-vk-text-alt">
                    {rankForPoints(profile.points).name} · {row.posts}{" "}
                    {row.posts === 1 ? "post" : "posts"} · {row.helpful}{" "}
                    helpful {row.helpful === 1 ? "answer" : "answers"}
                  </span>
                </span>
                <span className="shrink-0 text-sm font-bold text-vk-violet dark:text-vk-cyan-light">
                  {row.xp} XP
                </span>
              </li>
            );
          })}
        </ol>
      )}

      <p className="mt-4 border-t border-vk-divider pt-4 text-xs font-medium leading-5 text-vk-text-alt2 dark:border-vk-dark-border">
        Leaderboards are per-group only — there is no global leaderboard.
        Weekly XP comes from posting, helpful answers and welcoming new
        members, never from likes.
      </p>
    </section>
  );
}
