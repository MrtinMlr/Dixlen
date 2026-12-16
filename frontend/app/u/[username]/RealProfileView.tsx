"use client";

// Real profile (Martin, 2026-12-12): other people's profiles render
// from the backend bundle (GET /users/:username) with Posts / Reels
// / Reposts / Shop tabs; AI bots get the same page with a logo
// avatar, AI badge, honest replies-not-connected note, a Message
// button into the bot DM and the same Follow/Following button as
// people (bots can be followed and unfollowed). Share copies the
// /@username link. Own profile is reachable here too (/@ownname)
// with Edit profile.

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Avatar } from "../../../components/Avatar";
import { FounderBadge } from "../../../components/FounderBadge";
import { RichText } from "../../../components/RichText";
import { EditProfile } from "../../../components/EditProfile";
import { FollowListSheet } from "../../../components/FollowList";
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
import { loginHref } from "../../../lib/login-href";
import { AiBadge, BotAvatar } from "../../../lib/bot-avatar";
import { botForUsername } from "../../../lib/bots";
import {
  getStoredRealProfile,
  type ProfileBundle,
  type RealProfile,
} from "../../../lib/posts-api";

function isOwnProfile(bundle: ProfileBundle, me?: string): boolean {
  return Boolean(me && me.toLowerCase() === bundle.user.username.toLowerCase());
}
import { shareProfileUrl } from "../../../lib/profile-link";
import {
  SocialApiError,
  createDm,
  toggleFollowUser,
  type FollowChangedDetail,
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
  // null = follow state unknown (bundle carried no is_following):
  // the button stays disabled rather than showing an enabled
  // "Follow" whose tap could silently unfollow (endpoint toggles).
  const [following, setFollowing] = useState<boolean | null>(
    typeof bundle.user.is_following === "boolean"
      ? bundle.user.is_following
      : null,
  );
  const [confirmingUnfollow, setConfirmingUnfollow] = useState(false);
  const [followList, setFollowList] = useState<
    "followers" | "following" | null
  >(null);
  const followBusyRef = useRef(false);
  const [postsGridCount, setPostsGridCount] = useState<number | null>(null);
  const [reelsGridCount, setReelsGridCount] = useState<number | null>(null);
  // Avatar/name refresh when this is my own profile and I edit it.
  useEffect(() => {
    if (!isOwnProfile(bundle, realUser?.username)) return;
    const sync = () => {
      const stored = getStoredRealProfile();
      if (stored && stored.username.toLowerCase() === bundle.user.username.toLowerCase()) {
        setProfile((prev) => ({
          ...prev,
          display_name: stored.display_name,
          bio: stored.bio,
          avatar_url: stored.avatar_url,
        }));
      }
    };
    window.addEventListener("dixlen:avatar-changed", sync);
    window.addEventListener("dixlen:real-user", sync);
    return () => {
      window.removeEventListener("dixlen:avatar-changed", sync);
      window.removeEventListener("dixlen:real-user", sync);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bundle.user.username, realUser?.username]);
  const [followers, setFollowers] = useState<number | null>(
    bundle.user.followers_count ?? null,
  );

  const username = profile.username;
  const isOwn = realUser?.username === username;
  const bot = botForUsername(username);
  const isBot = Boolean(profile.is_bot || bot);
  const displayName = profile.display_name || bot?.name || username;
  const bio = profile.bio || bot?.bio || "";
  // Header count is labelled "posts + reels" (backend post_count).
  // Posts tab = photo/text only, Reels tab = reels only, each with
  // its own grid count in the tab bar.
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
      router.push(loginHref(`/@${username}${typeof window !== "undefined" ? window.location.search : ""}`));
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

  // Another surface toggled this person: agree at once, never flip
  // back when a stale bundle/seed lands later (audit-7).
  useEffect(() => {
    const onFollowChanged = (event: Event) => {
      const detail = (event as CustomEvent<FollowChangedDetail>).detail;
      if (!detail || detail.username !== username.toLowerCase()) return;
      if (followBusyRef.current) return;
      setFollowing(detail.following);
      if (typeof detail.followers_count === "number")
        setFollowers(detail.followers_count);
    };
    window.addEventListener("dixlen:follow-changed", onFollowChanged);
    return () =>
      window.removeEventListener("dixlen:follow-changed", onFollowChanged);
     
  }, [username]);

  const follow = async () => {
    if (busy || followBusyRef.current || following === null) return;
    if (!realUser) {
      router.push(loginHref(`/@${username}${typeof window !== "undefined" ? window.location.search : ""}`));
      return;
    }
    followBusyRef.current = true;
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
      // Authoritative total, assigned as-is -- including 0, which
      // the old truthiness check dropped, leaving a stale count.
      setFollowers(res.followers_count);
    } catch (err) {
      setFollowing(prevFollowing);
      setFollowers(prevFollowers);
      setError(
        err instanceof SocialApiError
          ? err.message
          : "Could not update follow. Try again.",
      );
    } finally {
      followBusyRef.current = false;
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
          <div className="min-w-0">
            <dd className="text-[17px] font-bold text-vk-text dark:text-vk-dark-text">
              {postsTotal}
            </dd>
            <dt className="block truncate text-sm text-vk-text-alt dark:text-vk-dark-muted">
              posts + reels
            </dt>
          </div>
          {(
            [
              [followers === null ? "0" : String(followers), "followers"],
              [String(followingCount), "following"],
            ] as const
          ).map(([value, label]) => (
            <div key={label} className="min-w-0">
              <dd>
                <button
                  type="button"
                  onClick={() => setFollowList(label)}
                  aria-label={`See ${label} of @${username}, ${value}`}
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
          <span className="truncate">{displayName}</span>
          {isBot && <AiBadge username={username} />}
          <FounderBadge username={username} />
          {profile.is_guest && (
            <span className="inline-flex shrink-0 items-center rounded-full bg-vk-highlight px-2 py-0.5 text-[11px] font-bold leading-4 text-vk-text-alt dark:bg-vk-dark-alt dark:text-vk-dark-muted">
              Guest
            </span>
          )}
        </h1>
        <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
          @{username}
          {bot?.tagline ? ` · ${bot.tagline}` : isBot ? " · AI chat" : ""}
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

      <div className="flex flex-wrap gap-2 px-1 pt-4">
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
            {confirmingUnfollow ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmingUnfollow(false);
                      void follow();
                    }}
                    disabled={busy}
                    aria-busy={busy}
                    aria-label={`Unfollow @${username}`}
                    className="dx-btn min-h-11 min-w-[7.5rem] flex-1 whitespace-nowrap bg-vk-error text-white hover:bg-vk-red-hover"
                  >
                    Unfollow?
                  </button>
                  <button
                    type="button"
                    autoFocus
                    onClick={() => setConfirmingUnfollow(false)}
                    className="dx-btn dx-btn-secondary min-h-11 min-w-[7.5rem] flex-1 whitespace-nowrap"
                  >
                    Keep following
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    following ? setConfirmingUnfollow(true) : void follow()
                  }
                  disabled={busy || (following === null && Boolean(realUser))}
                  aria-busy={busy}
                  aria-pressed={following ?? undefined}
                  aria-label={
                    following === null && realUser
                      ? `Checking follow status for @${username}`
                      : following
                        ? `Following @${username}. Tap to unfollow`
                        : `Follow @${username}`
                  }
                  className={`dx-btn min-h-11 flex-1 ${following ? "dx-btn-secondary" : "dx-btn-primary"}`}
                >
                  {following === null && realUser
                    ? "…"
                    : following
                      ? "Following"
                      : "Follow"}
                </button>
              )}
            <button
              type="button"
              onClick={() => void message()}
              disabled={messageBusy}
              aria-busy={messageBusy}
              className="dx-btn dx-btn-secondary min-h-11 flex-1"
            >
              <IconMessage className="h-4 w-4" />
              {messageBusy
                ? "Opening…"
                : isBot
                  ? "Message AI (replies not connected yet)"
                  : "Message"}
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
        <p role="alert" className="mx-1 mt-3 text-sm font-semibold text-vk-error dark:text-vk-error-light">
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
        <ProfileTabBar
          tab={tab}
          onChange={setTab}
          counts={{
            posts: postsGridCount ?? bundle.posts.length,
            reels: reelsGridCount ?? bundle.reels.length,
            reposts: bundle.reposts.length,
          }}
        />
      </div>

      {tab === "posts" && (
        <RealPostsPanel
          username={username}
          kind="post"
          onDeleted={noteDeleted}
          onCount={setPostsGridCount}
          posts={bundle.posts.filter((post) => !deletedIds.has(post.id))}
          hideCreateAction={!isOwn}
          emptyTitle={isPrivateLocked ? "This account is private" : "No posts yet"}
          emptyBody={
            isBot
              ? `@${username} has not posted anything.`
              : isOwn
                ? "Photo and text posts you publish with the + button will show up here. Reels live in the Reels tab."
                : `@${username} has not posted yet.`
          }
        />
      )}
      {tab === "reels" && (
        <RealPostsPanel
          username={username}
          kind="reel"
          onDeleted={noteDeleted}
          onCount={setReelsGridCount}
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

      {followList && (
        <FollowListSheet
          username={username}
          kind={followList}
          onClose={() => setFollowList(null)}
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

