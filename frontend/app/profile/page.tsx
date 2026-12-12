"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Avatar } from "../../components/Avatar";
import { EditProfile } from "../../components/EditProfile";
import { IconUser } from "../../components/icons";
import {
  ProfileTabBar,
  RealPostsPanel,
  RepostsPanel,
  ShopPanel,
  type ProfileTabKey,
} from "../../components/ProfileTabs";
import { useAuth } from "../../lib/auth";
import {
  getPublicProfile,
  getStoredRealProfile,
  type RealProfile,
} from "../../lib/posts-api";
import ProfileClient from "../u/[username]/ProfileClient";

// Your own profile, at a fixed route. The bottom nav used to link to
// /u/<username>, which the static export only prerenders for demo
// usernames — a real account's profile 404'd on GitHub Pages
// (Martin, 2026-12-12). /profile always exists: demo mode renders
// Marina's full demo profile, real mode renders the backend user
// with their real avatar, bio and published posts. /u/[username]
// stays for other people.

export default function OwnProfilePage() {
  const { user, realUser } = useAuth();
  if (!user) return null;
  if (!realUser) return <ProfileClient username={user.username} />;
  return <RealProfile />;
}

function RealProfile() {
  const { realUser } = useAuth();
  const [tab, setTab] = useState<ProfileTabKey>("posts");
  const [notice, setNotice] = useState("");
  const [editOpen, setEditOpen] = useState(false);
  const [profile, setProfile] = useState<RealProfile | null>(() =>
    getStoredRealProfile(),
  );
  const [postsCount, setPostsCount] = useState<number | null>(null);
  const [reelsCount, setReelsCount] = useState(0);

  const username = realUser?.username ?? "";

  // Refresh name/bio/avatar from the server; the stored copy paints
  // first so there is no flash of empty fields.
  useEffect(() => {
    if (!username) return;
    let cancelled = false;
    getPublicProfile(username)
      .then((fresh) => {
        if (!cancelled) setProfile(fresh);
      })
      .catch(() => {
        /* offline: keep the stored profile */
      });
    return () => {
      cancelled = true;
    };
  }, [username]);

  const onPostsCount = useCallback((count: number) => setPostsCount(count), []);
  const onReelsCount = useCallback((count: number) => setReelsCount(count), []);

  if (!realUser) return null;

  const displayName = profile?.display_name || realUser.display_name;
  const bio = profile?.bio ?? "";
  const totalPosts =
    postsCount === null ? null : postsCount + reelsCount;

  const joined = new Date(realUser.created_at).toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });

  const share = async () => {
    const text = `@${realUser.username} on Dixlen`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "Dixlen", text });
        return;
      }
      throw new Error("no share sheet");
    } catch {
      try {
        await navigator.clipboard.writeText(text);
        setNotice("Username copied. Send it to a friend so they can find you.");
      } catch {
        setNotice(text);
      }
    }
  };

  return (
    <div className="mx-auto w-full min-w-0 max-w-2xl">
      <div className="flex items-center gap-5 px-1 pt-2 sm:gap-8">
        <Avatar
          username={realUser.username}
          displayName={displayName}
          avatarUrl={profile?.avatar_url}
          size="lg"
          ring={false}
        />
        <dl className="grid min-w-0 flex-1 grid-cols-3 text-center">
          {[
            [totalPosts === null ? "–" : String(totalPosts), "posts"],
            ["0", "followers"],
            ["0", "following"],
          ].map(([value, label]) => (
            <div key={label} className="min-w-0">
              <dd className="text-[17px] font-bold text-vk-text dark:text-vk-dark-text">
                {value}
              </dd>
              <dt className="block truncate text-sm text-vk-text-alt dark:text-vk-dark-muted">
                {label}
              </dt>
            </div>
          ))}
        </dl>
      </div>

      <div className="px-1 pt-4">
        <h1 className="truncate text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
          {displayName || realUser.username}
        </h1>
        <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
          @{realUser.username} · Joined {joined}
        </p>
        {bio ? (
          <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-vk-text dark:text-vk-dark-text">
            {bio}
          </p>
        ) : (
          <p className="mt-1 text-sm text-vk-text-alt dark:text-vk-dark-muted">
            No bio yet.
          </p>
        )}
      </div>

      <div className="flex gap-2 px-1 pt-4">
        <button
          type="button"
          onClick={() => setEditOpen(true)}
          className="dx-btn dx-btn-secondary min-h-11 flex-1"
        >
          Edit profile
        </button>
        <button
          type="button"
          onClick={() => void share()}
          className="dx-btn dx-btn-secondary min-h-11 flex-1"
        >
          Share profile
        </button>
        <Link
          href="/search"
          aria-label="Find people"
          className="dx-btn dx-btn-secondary min-h-11 w-11 shrink-0 px-0"
        >
          <IconUser className="h-5 w-5" />
        </Link>
      </div>

      {notice && (
        <p
          role="status"
          className="mx-1 mt-3 rounded-[10px] bg-vk-highlight px-4 py-3 text-sm font-medium text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"
        >
          {notice}
        </p>
      )}

      <div className="mt-6">
        <ProfileTabBar tab={tab} onChange={setTab} />
      </div>

      {/* Posts and Reels stay mounted so the header count is real
          even before the Reels tab is opened. */}
      <div className={tab === "posts" ? "" : "hidden"}>
        <RealPostsPanel
          username={realUser.username}
          kind="post"
          emptyTitle="No posts yet"
          emptyBody="Posts you publish with the + button will show up here."
          onCount={onPostsCount}
        />
      </div>
      <div className={tab === "reels" ? "" : "hidden"}>
        <RealPostsPanel
          username={realUser.username}
          kind="reel"
          emptyTitle="No reels yet"
          emptyBody="Reels you publish with the + button will show up here."
          onCount={onReelsCount}
        />
      </div>
      {tab === "reposts" && <RepostsPanel username={realUser.username} real />}
      {tab === "shop" && <ShopPanel username={realUser.username} real />}

      <EditProfile
        open={editOpen}
        onClose={() => setEditOpen(false)}
        onSaved={(saved) => {
          setProfile(saved);
          setNotice("Profile saved.");
        }}
      />
    </div>
  );
}
