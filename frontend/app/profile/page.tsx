"use client";

import { useCallback, useEffect, useState } from "react";
import { Avatar } from "../../components/Avatar";
import { FounderBadge } from "../../components/FounderBadge";
import { RichText } from "../../components/RichText";
import { EditProfile } from "../../components/EditProfile";
import { FollowListSheet } from "../../components/FollowList";
import { Highlights } from "../../components/Highlights";
import { ProfileStoryAvatar } from "../../components/Stories";
import { ProfileNoteWrap } from "../../components/Notes";
import {
  ProfileTabBar,
  RealPostsPanel,
  RepostsPanel,
  ShopPanel,
  type ProfileTabKey,
} from "../../components/ProfileTabs";
import { useAuth } from "../../lib/auth";
import {
  getCachedProfileBundle,
  getProfileBundle,
  getStoredRealProfile,
  type RealProfile,
  type RealPost,
} from "../../lib/posts-api";
import { shareProfileUrl } from "../../lib/profile-link";
import ProfileClient from "../u/[username]/ProfileClient";

// Your own profile, at a fixed route (the static export cannot
// prerender a page per real username). Renders the backend user
// with their real avatar, bio and published posts.

export default function OwnProfilePage() {
  const { user, realUser } = useAuth();
  if (!user) return null;
  if (!realUser) return <ProfileClient username={user.username} />;
  return <RealProfile />;
}

function RealProfile() {
  const { realUser } = useAuth();
  const [tab, setTab] = useState<ProfileTabKey>("posts");
  const [visited, setVisited] = useState<Set<ProfileTabKey>>(new Set(["posts"]));
  const [notice, setNotice] = useState("");
  const [editOpen, setEditOpen] = useState(false);
  const [profile, setProfile] = useState<RealProfile | null>(() =>
    getStoredRealProfile(),
  );
  const [postsCount, setPostsCount] = useState<number | null>(null);
  const [reelsCount, setReelsCount] = useState<number | null>(null);
  const [bundlePosts, setBundlePosts] = useState<RealPost[] | undefined>(() => getCachedProfileBundle(realUser?.username ?? "")?.posts);
  const [bundleReels, setBundleReels] = useState<RealPost[] | undefined>(() => getCachedProfileBundle(realUser?.username ?? "")?.reels);
  // Backend total (posts + reels); the grid is capped, so this wins
  // when known. Refreshed on publish/delete below.
  const [backendTotal, setBackendTotal] = useState<number | null>(null);
  const [reposts, setReposts] = useState<RealPost[] | undefined>(undefined);
  const [stories, setStories] = useState<RealPost[]>([]);
  const [highlights, setHighlights] = useState<import("../../lib/highlights-api").Highlight[] | undefined>(undefined);
  const [followers, setFollowers] = useState(0);
  const [following, setFollowing] = useState(0);
  const [followList, setFollowList] = useState<
    "followers" | "following" | null
  >(null);

  const username = realUser?.username ?? "";

  // Refresh name/bio/avatar from the server; the stored copy paints
  // first so there is no flash of empty fields.
  useEffect(() => {
    if (!username) return;
    let cancelled = false;
    const loadBundle = (force = false) => {
      getProfileBundle(username, { force })
        .then((bundle) => {
          if (cancelled) return;
          setProfile(bundle.user);
          setBundlePosts(bundle.posts);
          setBundleReels(bundle.reels);
          setReposts(bundle.reposts);
          setStories(bundle.stories);
          setHighlights(bundle.highlights);
          setFollowers(bundle.user.followers_count ?? 0);
          setFollowing(bundle.user.following_count ?? 0);
          if (bundle.user.posts_count !== undefined) {
            setBackendTotal(bundle.user.posts_count);
          }
        })
        .catch(() => {
          /* offline: keep the stored profile */
        });
    };
    loadBundle();
    const reloadBundle = () => loadBundle(true);
    window.addEventListener("dixlen:post-published", reloadBundle);
    window.addEventListener("dixlen:post-deleted", reloadBundle);
    window.addEventListener("dixlen:avatar-changed", reloadBundle);
    window.addEventListener("dixlen:real-user", reloadBundle);
    return () => {
      cancelled = true;
      window.removeEventListener("dixlen:post-published", reloadBundle);
      window.removeEventListener("dixlen:post-deleted", reloadBundle);
      window.removeEventListener("dixlen:avatar-changed", reloadBundle);
      window.removeEventListener("dixlen:real-user", reloadBundle);
    };
  }, [username]);

  const onPostsCount = useCallback((count: number) => setPostsCount(count), []);
  const onReelsCount = useCallback((count: number) => setReelsCount(count), []);

  if (!realUser) return null;

  const displayName = profile?.display_name || realUser.display_name;
  const bio = profile?.bio ?? "";
  // Header count is labelled "posts + reels" (backend total,
  // uncapped). The Posts tab grid is photo/text only and the Reels
  // tab reels only; each tab carries its own grid count.
  const totalPosts =
    backendTotal ??
    (postsCount === null && reelsCount === null
      ? null
      : (postsCount ?? 0) + (reelsCount ?? 0));

  const joined = new Date(realUser.created_at).toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });

  const share = async () => {
    const url = shareProfileUrl(realUser.username);
    try {
      if (navigator.share) {
        await navigator.share({
          title: `${displayName} on Dixlen`,
          url,
        });
        return;
      }
      throw new Error("no share sheet");
    } catch {
      try {
        await navigator.clipboard.writeText(url);
        setNotice("Link copied");
      } catch {
        setNotice(url);
      }
    }
  };

  return (
    <div className="mx-auto w-full min-w-0 max-w-2xl">
      <div className="flex items-center gap-5 px-1 pt-2 sm:gap-8">
        <ProfileNoteWrap
          username={realUser.username}
          displayName={displayName}
          avatarUrl={profile?.avatar_url}
          isOwn
          initialNote={profile?.note ?? null}
        >
        <ProfileStoryAvatar
          username={realUser.username}
          displayName={displayName}
          isOwn
          initialStories={stories}
        >
          <Avatar
            username={realUser.username}
            displayName={displayName}
            avatarUrl={profile?.avatar_url}
            size="lg"
            ring={false}
          />
        </ProfileStoryAvatar>
        </ProfileNoteWrap>
        <dl className="grid min-w-0 flex-1 grid-cols-3 text-center">
          <div className="min-w-0">
            <dd className="text-[17px] font-bold text-vk-text dark:text-vk-dark-text">
              {totalPosts === null ? "–" : totalPosts}
            </dd>
            <dt className="block truncate text-sm text-vk-text-alt dark:text-vk-dark-muted">
              posts + reels
            </dt>
          </div>
          {(
            [
              [String(followers), "followers"],
              [String(following), "following"],
            ] as const
          ).map(([value, label]) => (
            <div key={label} className="min-w-0">
              <dd>
                <button
                  type="button"
                  onClick={() => setFollowList(label)}
                  aria-label={`See your ${label}, ${value}`}
                  className="min-h-11 min-w-11 rounded-xl px-1 transition-colors hover:bg-vk-highlight dark:hover:bg-vk-dark-alt"
                >
                  <span className="block text-[17px] font-bold leading-tight text-vk-text dark:text-vk-dark-text">
                    {value}
                  </span>
                  <span className="block truncate text-sm leading-tight text-vk-text-alt dark:text-vk-dark-muted">
                    {label}
                  </span>
                </button>
              </dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="px-1 pt-4">
        <h1 className="flex min-w-0 items-center gap-2 text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
          <span className="truncate">{displayName || realUser.username}</span>
          <FounderBadge username={realUser.username} />
          {realUser.is_guest && (
            <span className="inline-flex shrink-0 items-center rounded-full bg-vk-highlight px-2 py-0.5 text-[11px] font-bold leading-4 text-vk-text-alt dark:bg-vk-dark-alt dark:text-vk-dark-muted">
              Guest
            </span>
          )}
        </h1>
        <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
          @{realUser.username} · Joined {joined}
        </p>
        {bio ? (
          <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-vk-text dark:text-vk-dark-text">
            <RichText text={bio} />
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
      </div>

      {notice && (
        <p
          role="status"
          className="mx-1 mt-3 rounded-[10px] bg-vk-highlight px-4 py-3 text-sm font-medium text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"
        >
          {notice}
        </p>
      )}

      {(() => { const pinnedId = typeof window!=="undefined" ? localStorage.getItem("dixlen-pinned-post") : null; const pinned=[...(bundlePosts??[]),...(bundleReels??[])].find(p=>p.id===pinnedId); return pinned ? (
        <section className="mx-1 mt-4 rounded-3xl border border-vk-divider p-4 dark:border-vk-dark-border" aria-label="Pinned post">
          <p className="text-xs font-black uppercase tracking-wide text-vk-violet-ink dark:text-vk-violet-light">Pinned</p>
          <p className="mt-1 line-clamp-3 text-sm font-semibold">{pinned.caption || "Pinned post"}</p>
        </section>) : null; })()}
      <Highlights
        username={realUser.username}
        isOwn
        initialHighlights={highlights}
      />

      <div className="mt-6">
        <ProfileTabBar
          tab={tab}
          onChange={(t) => { setTab(t); setVisited((v) => new Set(v).add(t)); }}
          counts={{
            posts: postsCount ?? bundlePosts?.length,
            reels: reelsCount ?? bundleReels?.length,
            reposts: reposts?.length,
          }}
        />
      </div>

      {/* Posts (posts + reels) and Reels stay mounted so tab
          switches do not refetch or flash skeletons. */}
      <div className={tab === "posts" ? "" : "hidden"}>
        <RealPostsPanel
          username={realUser.username}
          kind="post"
          posts={bundlePosts}
          emptyTitle="No posts yet"
          emptyBody="Photo and text posts you publish with the + button will show up here. Reels live in the Reels tab."
          onCount={onPostsCount}
        />
      </div>
      {visited.has("reels") && (<div className={tab === "reels" ? "" : "hidden"}>
        <RealPostsPanel
          username={realUser.username}
          kind="reel"
          posts={bundleReels}
          emptyTitle="No reels yet"
          emptyBody="Reels you publish with the + button will show up here."
          onCount={onReelsCount}
        />
      </div>)}
      {tab === "reposts" && (
        <RepostsPanel username={realUser.username} real posts={reposts} />
      )}
      {tab === "shop" && <ShopPanel username={realUser.username} real isOwn />}

      {followList && (
        <FollowListSheet
          username={realUser.username}
          kind={followList}
          onClose={() => setFollowList(null)}
        />
      )}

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
