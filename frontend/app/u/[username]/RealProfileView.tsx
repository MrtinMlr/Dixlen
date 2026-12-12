"use client";

// Real profile (Martin, 2026-12-12): other people's profiles render
// from the backend bundle (GET /users/:username) with Posts / Reels
// / Reposts / Shop tabs; AI bots get the same page with a logo
// avatar, AI badge, honest replies-not-connected note and a Message
// button into the bot DM. Share copies the /@username link. Own
// profile is reachable here too (/@ownname) with Edit profile.

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Avatar } from "../../../components/Avatar";
import { EditProfile } from "../../../components/EditProfile";
import { Highlights } from "../../../components/Highlights";
import { ProfileStoryAvatar } from "../../../components/Stories";
import { ProfileNoteWrap } from "../../../components/Notes";
import {
  ProfileTabBar,
  RealPostsPanel,
  RepostsPanel,
  ShopPanel,
  type ProfileTabKey,
} from "../../../components/ProfileTabs";
import { IconMessage } from "../../../components/icons";
import { useAuth } from "../../../lib/auth";
import { AiBadge, BotAvatar } from "../../../lib/bot-avatar";
import { botForUsername } from "../../../lib/bots";
import type { ProfileBundle, RealProfile } from "../../../lib/posts-api";
import { shareProfileUrl } from "../../../lib/profile-link";
import {
  SocialApiError,
  createDm,
  toggleFollowUser,
} from "../../../lib/social-api";

export default function RealProfileView({
  bundle,
}: {
  bundle: ProfileBundle;
}) {
  const { realUser } = useAuth();
  const router = useRouter();
  const [tab, setTab] = useState<ProfileTabKey>("posts");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [messageBusy, setMessageBusy] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [profile, setProfile] = useState<RealProfile>(bundle.user);
  const [following, setFollowing] = useState(Boolean(bundle.user.is_following));
  const [followers, setFollowers] = useState<number | null>(
    bundle.user.followers_count ?? null,
  );

  const username = profile.username;
  const isOwn = realUser?.username === username;
  const bot = botForUsername(username);
  const isBot = Boolean(profile.is_bot || bot);
  const displayName = profile.display_name || bot?.name || username;
  const bio = profile.bio || bot?.bio || "";
  // Header "posts" = posts + reels (backend post_count, normalized
  // to posts_count); the Posts tab shows that same combined grid.
  const [deletedIds, setDeletedIds] = useState<Set<string>>(new Set());
  const deletedCount = deletedIds.size;
  const noteDeleted = (id: string) =>
    setDeletedIds((prev) => new Set(prev).add(id));
  const postsTotal = Math.max(
    0,
    (profile.posts_count ?? bundle.posts.length + bundle.reels.length) -
      deletedCount,
  );
  const followingCount = profile.following_count ?? 0;
  const isPrivateLocked =
    Boolean(profile.is_private) && profile.can_view_content === false && !isOwn;

  const share = async () => {
    const url = shareProfileUrl(username);
    setNotice("");
    try {
      if (navigator.share) {
        await navigator.share({ title: `${displayName} on Dixlen`, url });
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

  const message = async () => {
    if (messageBusy) return;
    if (!realUser) {
      router.push(`/login?next=${encodeURIComponent(`/@${username}`)}`);
      return;
    }
    setMessageBusy(true);
    setError("");
    try {
      const conversationId = await createDm(username);
      router.push(`/messages/thread?id=${encodeURIComponent(conversationId)}`);
    } catch (err) {
      setError(
        err instanceof SocialApiError
          ? err.message
          : "Could not open the conversation. Try again.",
      );
      setMessageBusy(false);
    }
  };

  const follow = async () => {
    if (busy) return;
    if (!realUser) {
      router.push(`/login?next=${encodeURIComponent(`/@${username}`)}`);
      return;
    }
    const prevFollowing = following;
    const prevFollowers = followers;
    setFollowing(!prevFollowing);
    setFollowers((prev) =>
      prev === null ? prev : Math.max(0, prev + (prevFollowing ? -1 : 1)),
    );
    setBusy(true);
    setError("");
    try {
      const res = await toggleFollowUser(username);
      setFollowing(res.following);
      if (res.followers_count) setFollowers(res.followers_count);
    } catch (err) {
      setFollowing(prevFollowing);
      setFollowers(prevFollowers);
      setError(
        err instanceof SocialApiError
          ? err.message
          : "Could not update follow. Try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto w-full min-w-0 max-w-2xl">
      <div className="flex items-center gap-5 px-1 pt-2 sm:gap-8">
        <ProfileNoteWrap
          username={username}
          displayName={displayName}
          avatarUrl={profile.avatar_url}
          isOwn={isOwn}
          initialNote={bundle.note ?? profile.note ?? null}
        >
        <ProfileStoryAvatar
          username={username}
          displayName={displayName}
          isOwn={isOwn}
          initialStories={bundle.stories}
        >
          {isBot ? (
            <BotAvatar username={username} size={88} />
          ) : (
            <Avatar
              username={username}
              displayName={displayName}
              avatarUrl={profile.avatar_url}
              size="lg"
              ring={false}
            />
          )}
        </ProfileStoryAvatar>
        </ProfileNoteWrap>
        <dl className="grid min-w-0 flex-1 grid-cols-3 text-center">
          {[
            [String(postsTotal), "posts"],
            [followers === null ? "0" : String(followers), "followers"],
            [String(followingCount), "following"],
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
        <h1 className="flex min-w-0 items-center gap-2 text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
          <span className="truncate">{displayName}</span>
          {isBot && <AiBadge />}
        </h1>
        <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
          @{username}
          {isBot ? " · AI chat" : ""}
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
        {isPrivateLocked && (
          <p className="mt-2 rounded-[10px] bg-vk-highlight px-3.5 py-2.5 text-[13px] leading-5 text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text">
            This account is private. Follow @{username} to see their
            posts, reels and stories. Following takes effect right away.
          </p>
        )}
        {isBot && (
          <p className="mt-2 rounded-[10px] bg-vk-highlight px-3.5 py-2.5 text-[13px] leading-5 text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text">
            This is an AI bot account. You can open the chat, but AI
            replies are not connected yet, so it cannot answer for now.
          </p>
        )}
      </div>

      <div className="flex gap-2 px-1 pt-4">
        {isOwn ? (
          <>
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
          </>
        ) : (
          <>
            {!isBot && (
              <button
                type="button"
                onClick={() => void follow()}
                disabled={busy}
                aria-pressed={following}
                className={`dx-btn min-h-11 flex-1 ${following ? "dx-btn-secondary" : "dx-btn-primary"}`}
              >
                {following ? "Following" : "Follow"}
              </button>
            )}
            <button
              type="button"
              onClick={() => void message()}
              disabled={messageBusy}
              aria-busy={messageBusy}
              className={`dx-btn min-h-11 flex-1 ${isBot ? "dx-btn-primary" : "dx-btn-secondary"}`}
            >
              <IconMessage className="h-4 w-4" />
              {messageBusy ? "Opening…" : "Message"}
            </button>
            <button
              type="button"
              onClick={() => void share()}
              className="dx-btn dx-btn-secondary min-h-11 flex-1"
            >
              Share profile
            </button>
          </>
        )}
      </div>

      {error && (
        <p role="alert" className="mx-1 mt-3 text-sm font-semibold text-vk-error">
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="mx-1 mt-3 break-all rounded-[10px] bg-vk-highlight px-4 py-3 text-sm font-medium text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"
        >
          {notice}
        </p>
      )}

      <Highlights
        username={username}
        isOwn={isOwn}
        initialHighlights={bundle.highlights}
      />

      <div className="mt-6">
        <ProfileTabBar tab={tab} onChange={setTab} />
      </div>

      {tab === "posts" && (
        <RealPostsPanel
          username={username}
          kind="all"
          onDeleted={noteDeleted}
          posts={[...bundle.posts, ...bundle.reels].filter(
            (post) => !deletedIds.has(post.id),
          )}
          hideCreateAction={!isOwn}
          emptyTitle={isPrivateLocked ? "This account is private" : "No posts yet"}
          emptyBody={
            isBot
              ? `@${username} has not posted anything.`
              : isOwn
                ? "Posts and reels you publish with the + button will show up here."
                : `@${username} has not posted yet.`
          }
        />
      )}
      {tab === "reels" && (
        <RealPostsPanel
          username={username}
          kind="reel"
          onDeleted={noteDeleted}
          posts={bundle.reels.filter((post) => !deletedIds.has(post.id))}
          hideCreateAction={!isOwn}
          emptyTitle="No reels yet"
          emptyBody={
            isBot
              ? `@${username} has not posted a reel.`
              : isOwn
                ? "Reels you publish with the + button will show up here."
                : `@${username} has not posted a reel yet.`
          }
        />
      )}
      {tab === "reposts" && (
        <RepostsPanel username={username} real posts={bundle.reposts} />
      )}
      {tab === "shop" && (
        <ShopPanel
          username={username}
          real
          isOwn={isOwn}
          onMessage={isOwn || isBot ? undefined : () => void message()}
        />
      )}

      {isOwn && (
        <EditProfile
          open={editOpen}
          onClose={() => setEditOpen(false)}
          onSaved={(saved) => {
            setProfile(saved);
            setNotice("Profile saved.");
          }}
        />
      )}
    </div>
  );
}

