"use client";

import Link from "next/link";
import { useState } from "react";
import { Avatar } from "../../components/Avatar";
import { IconUser } from "../../components/icons";
import {
  ProfileEmpty,
  ProfileTabBar,
  ReelsPanel,
  RepostsPanel,
  ShopPanel,
  type ProfileTabKey,
} from "../../components/ProfileTabs";
import { useAuth } from "../../lib/auth";
import ProfileClient from "../u/[username]/ProfileClient";

// Your own profile, at a fixed route. The bottom nav used to link to
// /u/<username>, which the static export only prerenders for demo
// usernames — a real account's profile 404'd on GitHub Pages
// (Martin, 2026-12-12). /profile always exists: demo mode renders
// Marina's full demo profile, real mode renders the backend user
// with honest empty fields. /u/[username] stays for other people.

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
  if (!realUser) return null;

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
          displayName={realUser.display_name}
          size="lg"
          ring={false}
        />
        <dl className="grid min-w-0 flex-1 grid-cols-3 text-center">
          {[
            ["0", "posts"],
            ["0", "followers"],
            ["0", "following"],
          ].map(([value, label]) => (
            <div key={label} className="min-w-0">
              <dt className="order-2 block truncate text-sm text-vk-text-alt dark:text-vk-dark-muted">
                {label}
              </dt>
              <dd className="text-[17px] font-bold text-vk-text dark:text-vk-dark-text">
                {value}
              </dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="px-1 pt-4">
        <h1 className="truncate text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
          {realUser.display_name || realUser.username}
        </h1>
        <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
          @{realUser.username} · Joined {joined}
        </p>
        <p className="mt-1 text-sm text-vk-text-alt dark:text-vk-dark-muted">
          No bio yet.
        </p>
      </div>

      <div className="flex gap-2 px-1 pt-4">
        <button
          type="button"
          onClick={() =>
            setNotice("Profile editing is not connected yet. Your name and username are saved on your account.")
          }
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

      {tab === "posts" && (
        <ProfileEmpty
          title="No posts yet"
          body="Posting from a real account is not connected yet. Messages already work."
          action={
            <Link href="/messages" className="dx-btn dx-btn-primary mt-5 min-h-11 px-5">
              Open messages
            </Link>
          }
        />
      )}
      {tab === "reels" && <ReelsPanel username={realUser.username} real />}
      {tab === "reposts" && <RepostsPanel username={realUser.username} real />}
      {tab === "shop" && <ShopPanel username={realUser.username} real />}
    </div>
  );
}
