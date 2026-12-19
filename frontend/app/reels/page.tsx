"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Suspense,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  IconCheckCircle,
  IconChevronDown,
  IconChevronRight,
  IconEyeOff,
  IconMegaphone,
  IconMusic,
  IconEdit,
  IconIgChat,
  IconIgEye,
  IconIgHeart,
  IconIgMoreLines,
  IconIgRepost,
  IconIgSearch,
  IconInfoCircle,
  IconLinkCopy,
  IconPlayCircle,
  IconPlus,
  IconReport,
  IconShareNodes,
  IconTkBookmark,
  IconTkComment,
  IconTkHeart,
  IconTkShare,
  IconSmallView,
  IconUserPlus,
  IconVolume,
  IconWhatsApp,
  IconX,
  IconXCircle,
} from "../../components/icons";
import { assetUrl } from "../../lib/asset";
import { useAuth } from "../../lib/auth";
import { AiBadge, BotAvatar } from "../../lib/bot-avatar";
import { botForUsername } from "../../lib/bots";
import {
  changePostReaction,
  deleteRealPost,
  getRealPost,
  humanDeleteError,
  listRealPostsPage,
  myReactionOf,
  reactionCountsOf,
  recordPostShare,
  recordPostView,
  togglePostSave,
  toggleRepost,
  visiblePosts,
  type PostEngagementDetail,
  type ReactionKey,
  type RealPost,
} from "../../lib/posts-api";
import {
  RealApiError,
  getFollowState,
  realAvatarUrl,
  sendPostShare,
} from "../../lib/real-api";
import {
  createDm,
  followSeedOverride,
  isTestUsername,
  listContacts,
  reportPost,
  searchUsers,
  toggleFollowUser,
  type Contact,
  type SocialUser,
} from "../../lib/social-api";
import { profileHref, shareReelUrl, postHref } from "../../lib/profile-link";
import { setContentFeedback } from "../../lib/settings-api";
import { purgeSavedPost } from "../../lib/local-social";
import {
  MediaErrorState,
  SafeImage,
  mediaRetryUrl,
} from "../../components/SafeMedia";
import { EditCaptionDialog } from "../../components/OwnPostMenu";
import { PostComments } from "../../components/PostComments";
import { SheetHandle, useDraggableSheet } from "../../components/DraggableSheet";
import { useOverlayFocus } from "../../lib/use-overlay-focus";
import { useLocalPrefs } from "../../lib/local-prefs";
import {
  QUALITY_OPTIONS,
  autoQualityCeiling,
  formatQualityStatus,
  getConnection,
  initialAutoQuality,
  loadQualityPref,
  nextHigherQuality,
  nextLowerQuality,
  normalizeMediaVariants,
  pickQualitySource,
  qualityRank,
  saveQualityPref,
  type MediaVariant,
  type QualityLevel,
  type QualityPref,
} from "../../lib/adaptive-quality";

// A reel in the stage: real reels only, from GET /posts?kind=reel
// (a deep-linked real photo post opens here too). `reposts` is the
// authoritative server TOTAL including my own repost -- the same
// number feed and insights show -- displayed as-is. The old
// "excluding mine, +1 when active" math double-added whenever the
// reposted set and the item came from different snapshots
// (audit-6 #6). No sample reels exist any more.
interface ReelItem {
  id: string;
  author: {
    id: string;
    username: string;
    display_name: string | null;
    avatar_url: string | null;
    is_bot?: boolean;
  };
  headline: string;
  caption: string;
  image: string;
  likes: number;
  reposts: number;
  shares: number;
  saves: number;
  savedByMe: boolean;
  friend: boolean;
  commentCount: number;
  mediaUrl?: string | null;
  /** Transcoded renditions (360p/720p) when the backend has them;
   *  empty for old reels, which only have the original mediaUrl. */
  mediaVariants: MediaVariant[];
  mediaType?: string | null;
  posterUrl?: string | null;
  kind: RealPost["kind"];
  myReaction: ReactionKey | null;
  reactionCounts: Record<string, number>;
  audio: RealPost["audio"];
}

const REEL_REACTIONS: { key: ReactionKey; emoji: string; label: string }[] = [
  { key: "like", emoji: "👍", label: "Like" },
  { key: "love", emoji: "❤️", label: "Love" },
  { key: "haha", emoji: "😂", label: "Haha" },
  { key: "wow", emoji: "😮", label: "Wow" },
  { key: "sad", emoji: "😢", label: "Sad" },
  { key: "angry", emoji: "😡", label: "Angry" },
];

function realToReel(post: RealPost): ReelItem {
  return {
    id: post.id,
    author: {
      id: post.author.id,
      username: post.author.username,
      display_name: post.author.display_name,
      avatar_url: post.author.avatar_url,
      is_bot: Boolean(post.author.is_bot),
    },
    headline: "",
    caption: post.caption,
    image: post.media_url ?? "",
    // poster_url lands with the backend poster support; older
    // payloads simply have no field (cast until RealPost grows it).
    posterUrl:
      (post as RealPost & { poster_url?: string | null }).poster_url ?? null,
    likes: Math.max(0, (post.like_count ?? 0) - (post.liked_by_me ? 1 : 0)),
    reposts: post.repost_count ?? 0,
    shares: post.share_count ?? 0,
    saves: Math.max(0, (post.save_count ?? 0) - (post.saved_by_me ? 1 : 0)),
    savedByMe: Boolean(post.saved_by_me),
    friend: false,
    commentCount: post.comment_count ?? post.comments_count ?? 0,
    mediaUrl: post.media_url,
    // Adaptive ladder from the backend; older payloads/reels
    // simply have no variants and play the original.
    mediaVariants: normalizeMediaVariants(
      (post as RealPost & { media_variants?: unknown }).media_variants,
    ),
    mediaType: post.media_type,
    kind: post.kind,
    myReaction: myReactionOf(post),
    reactionCounts: reactionCountsOf(post),
    audio: post.audio ?? null,
  };
}

function isVideoItem(item: ReelItem): boolean {
  return Boolean(
    item.mediaType?.startsWith("video/") &&
      (item.mediaUrl || item.mediaVariants.length > 0),
  );
}

type Sheet = "comments" | "more" | "share" | "playback" | "why" | "report" | null;

// Instagram-style compact counts: 999, 3.4K, 34.8K, 1.3M. Zero
// stays an honest "0" — counters reflect real data, never padded.
const compactCount = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});
function fmt(n: number): string {
  if (n < 1000) return String(n);
  return compactCount.format(n);
}

/** "1 repost" / "2 reposts" -- never "1 reposts" (audit-6 #11). */
function countNoun(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

/** Delete/report copy follows the real kind (audit-6 #9). */
function nounForKind(kind: RealPost["kind"]): string {
  return kind === "reel" ? "reel" : kind === "story" ? "story" : "post";
}

const SOUND_PREF_KEY = "dixlen:reels-sound";

function toggleIn(set: Set<string>, id: string): Set<string> {
  const next = new Set(set);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

export default function ReelsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-dvh items-center justify-center bg-white text-vk-text dark:bg-black dark:text-white">
          <p className="text-sm font-medium text-black/60 dark:text-white/70">Loading reels…</p>
        </div>
      }
    >
      <ReelsInner />
    </Suspense>
  );
}

function ReelsInner() {
  // Deep link: /reels?id=<postId> opens the viewer at that real
  // post/reel (?post= / ?reel= are legacy spellings of the same
  // link). Deleted/legacy ids fall back to the reels list with a
  // clear banner and a way out, never a dead screen.
  const searchParams = useSearchParams();
  const router = useRouter();
  const targetId =
    searchParams.get("id") ??
    searchParams.get("post") ??
    searchParams.get("reel");
  const { user, realUser, loading: authLoading } = useAuth();
  const userRef = useRef(user);
  userRef.current = user;
  const realUserRef = useRef(realUser);
  realUserRef.current = realUser;
  // Top tabs (TikTok pattern): "For You" is every reel, newest
  // first; "Following" filters to authors I follow (plus my own).
  const [followingOnly, setFollowingOnly] = useState(false);
  const [realReels, setRealReels] = useState<ReelItem[]>([]);
  // Cursor for loading beyond the first 30 reels.
  const reelsCursorRef = useRef<{ before: number | null; beforeId: string | null }>({ before: null, beforeId: null });
  const reelsHasMoreRef = useRef(false);
  const reelsLoadingMoreRef = useRef(false);
  const [reelsLoading, setReelsLoading] = useState(true);
  const [reelsError, setReelsError] = useState("");
  // "Not interested" hides the reel for this session.
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set());
  // "Don't recommend creator" is remembered on this device and
  // filters that creator out of the Reels feed (their profile and
  // an explicit deep link still work).
  const [hiddenCreators, setHiddenCreators] = useState<Set<string>>(new Set());
  useEffect(() => {
    try {
      const rows = JSON.parse(localStorage.getItem("dixlen:not-recommended-creators") || "[]") as string[];
      setHiddenCreators(new Set(rows.filter((u) => typeof u === "string")));
    } catch { /* private mode: session-only */ }
  }, []);
  // Follow state per author username (audit-6): the post payload
  // carries no author is_following, so this set is seeded from the
  // cheap follow-state endpoint per distinct author below. Until an author's state is known their button is
  // disabled -- a "Follow" tap on someone already followed would
  // silently unfollow them. Declared here because the Following
  // tab filter below reads it.
  const [following, setFollowing] = useState<Set<string>>(new Set());
  const [followKnown, setFollowKnown] = useState<Set<string>>(new Set());
  // Authors whose seed lookup failed: still unknown for the follow
  // button, but the Following tab stops calling itself "loading".
  const [followSeedFailed, setFollowSeedFailed] = useState<Set<string>>(
    new Set(),
  );
  const [followBusy, setFollowBusy] = useState<Set<string>>(new Set());
  const followBusyRef = useRef<Set<string>>(new Set());
  // Authors whose seed lookup is in flight or done (per account):
  // a reels reload must not refetch every bundle, and the local
  // toggle state is the truth once known.
  const followSeededRef = useRef<Set<string>>(new Set());
  const followSeededForRef = useRef<string | null>(null);
  const [deepItem, setDeepItem] = useState<ReelItem | null>(null);
  const [deepState, setDeepState] = useState<
    "none" | "pending" | "found" | "missing" | "error"
  >(() => (targetId ? "pending" : "none"));
  const [deepAttempt, setDeepAttempt] = useState(0);
  // Real comments (backend migration 0015): counts ride on the
  // post objects; this map holds the fresher count after the
  // comments sheet adds/deletes one.
  const [commentCounts, setCommentCounts] = useState<Record<string, number>>(
    {},
  );
  // Reaction overrides after an optimistic pick; the item's own
  // server fields are the starting truth on load.
  const [myReactions, setMyReactions] = useState<
    Record<string, ReactionKey | null>
  >({});
  const [reactionCounts, setReactionCounts] = useState<
    Record<string, Record<string, number>>
  >({});
  const reactionBusyRef = useRef<Set<string>>(new Set());
  const repostBusyRef = useRef<Set<string>>(new Set());
  // Server-confirmed (or optimistic, then reconciled) repost state
  // with the moment it was set, so a list load that started before
  // a toggle cannot flip the counter back when it resolves.
  const repostConfirmedRef = useRef<
    Map<string, { reposted: boolean; count: number; at: number }>
  >(new Map());
  // Last local engagement touch per post (repost/comment/reaction):
  // loads clear stale overrides only for posts untouched since the
  // load started.
  const localEngagementAtRef = useRef<Map<string, number>>(new Map());
  // Ids deleted this session: a stale in-flight load must never
  // resurrect their repost orphan (audit-6 #4).
  const deletedIdsRef = useRef<Set<string>>(new Set());
  const reels = useMemo<ReelItem[]>(() => {
    const visible = realReels.filter(
      (r) => !dismissedIds.has(r.id) && !hiddenCreators.has(r.author.username),
    );
    const myName = realUser?.username ?? user?.username;
    const base: ReelItem[] = followingOnly
      ? visible.filter(
          (r) =>
            following.has(r.author.username) ||
            r.author.username === myName,
        )
      : visible;
    if (!targetId || followingOnly) return base;
    if (deepItem && !dismissedIds.has(deepItem.id))
      return [deepItem, ...base.filter((r) => r.id !== deepItem.id)];
    const index = base.findIndex((r) => r.id === targetId);
    if (index <= 0) return base;
    return [base[index], ...base.filter((_, i) => i !== index)];
  }, [
    followingOnly,
    realReels,
    targetId,
    deepItem,
    following,
    dismissedIds,
    hiddenCreators,
    realUser?.username,
    user?.username,
  ]);
  // Following tab still seeding author follow states: an empty
  // list here is "loading", not "nobody you follow posted".
  const followingSeeding =
    followingOnly &&
    Boolean(realUser) &&
    realReels.some(
      (r) =>
        r.author.username !== realUser?.username &&
        !followKnown.has(r.author.username) &&
        !followSeedFailed.has(r.author.username),
    );

  // Real reels only. Failure is an honest error state with retry;
  // an empty backend is an honest empty state.
  useEffect(() => {
    let cancelled = false;
    const load = () => {
      const startedAt = Date.now();
      listRealPostsPage({ kind: "reel", limit: 30 })
        .then((page) => {
          const rawPosts = page.posts;
          reelsCursorRef.current = { before: page.next_before, beforeId: page.next_before_id };
          reelsHasMoreRef.current = page.next_before !== null;
          if (cancelled) return;
          setReelsLoading(false);
          setReelsError("");
          // A post deleted while this load was in flight stays
          // deleted; its repost orphan never resurrects.
          const posts = rawPosts.filter(
            (post) => !deletedIdsRef.current.has(post.id),
          );
          const mapped = visiblePosts(
            posts,
            realUserRef.current?.username ?? userRef.current?.username,
          ).map((post) => {
            const item = realToReel(post);
            // Stale-merge guard (audit-6 #6): if I toggled this
            // repost after the load started, the snapshot predates
            // it -- keep the confirmed total + flag, not the flip.
            const confirmed = repostConfirmedRef.current.get(post.id);
            if (confirmed && confirmed.at > startedAt) {
              item.reposts = confirmed.count;
            }
            return item;
          });
          setRealReels(mapped);
          // Fresh server snapshot wins over old local overrides
          // for posts I did not touch while loading; touched posts
          // keep their (newer) override.
          const untouched = (id: string) =>
            (localEngagementAtRef.current.get(id) ?? 0) <= startedAt;
          const clearOverrides = <T,>(
            prev: Record<string, T>,
          ): Record<string, T> => {
            let next = prev;
            posts.forEach((post) => {
              if (untouched(post.id) && post.id in next) {
                if (next === prev) next = { ...prev };
                delete next[post.id];
              }
            });
            return next;
          };
          setMyReactions(clearOverrides);
          setReactionCounts(clearOverrides);
          setCommentCounts(clearOverrides);
          // Server truth per post id: replace this batch's entries
          // wholesale so a like can never leak onto another reel
          // when the list reorders (Martin, 2026-12-12).
          setLiked((prev) => {
            const next = new Set(
              [...prev].filter((id) => !posts.some((post) => post.id === id)),
            );
            posts.forEach((post) => {
              const mine = untouched(post.id)
                ? Boolean(myReactionOf(post))
                : prev.has(post.id);
              if (mine) next.add(post.id);
            });
            return next;
          });
          setSavedIds((prev) => {
            const next = new Set(
              [...prev].filter((id) => !posts.some((post) => post.id === id)),
            );
            posts.forEach((post) => {
              if (post.saved_by_me) next.add(post.id);
            });
            return next;
          });
          setReposted((prev) => {
            const next = new Set(
              [...prev].filter((id) => !posts.some((post) => post.id === id)),
            );
            posts.forEach((post) => {
              const confirmed = repostConfirmedRef.current.get(post.id);
              const mine =
                confirmed && confirmed.at > startedAt
                  ? confirmed.reposted
                  : post.reposted_by_me;
              if (mine) next.add(post.id);
            });
            return next;
          });
        })
        .catch((err) => {
          if (cancelled) return;
          setReelsLoading(false);
          setReelsError(
            err instanceof RealApiError
              ? err.message
              : "Reels could not be loaded. Check your connection.",
          );
        });
    };
    load();
    const onPublished = () => load();
    window.addEventListener("dixlen:post-published", onPublished);
    return () => {
      cancelled = true;
      window.removeEventListener("dixlen:post-published", onPublished);
    };
  }, []);
  // Load more reels as the viewer nears the end of the loaded
  // list (the first page is 30; there is no dead end there now).
  const activeForPaging = useRef(0);
  useEffect(() => {
    if (realReels.length === 0) return;
    if (activeForPaging.current < realReels.length - 5) return;
    if (!reelsHasMoreRef.current || reelsLoadingMoreRef.current) return;
    reelsLoadingMoreRef.current = true;
    const cursor = reelsCursorRef.current;
    listRealPostsPage({ kind: "reel", limit: 30, before: cursor.before, beforeId: cursor.beforeId })
      .then((page) => {
        reelsCursorRef.current = { before: page.next_before, beforeId: page.next_before_id };
        reelsHasMoreRef.current = page.next_before !== null && page.posts.length > 0;
        const fresh = page.posts.filter((post) => !deletedIdsRef.current.has(post.id));
        setRealReels((prev) => {
          const known = new Set(prev.map((r) => r.id));
          const mapped = visiblePosts(
            fresh.filter((post) => !known.has(post.id)),
            realUserRef.current?.username ?? userRef.current?.username,
          ).map((post) => realToReel(post));
          return mapped.length > 0 ? [...prev, ...mapped] : prev;
        });
        setLiked((prev) => {
          const next = new Set(prev);
          fresh.forEach((post) => { if (myReactionOf(post)) next.add(post.id); });
          return next;
        });
        setSavedIds((prev) => {
          const next = new Set(prev);
          fresh.forEach((post) => { if (post.saved_by_me) next.add(post.id); });
          return next;
        });
        setReposted((prev) => {
          const next = new Set(prev);
          fresh.forEach((post) => { if (post.reposted_by_me) next.add(post.id); });
          return next;
        });
      })
      .catch(() => {
        // Keep what is loaded; scrolling again retries.
      })
      .finally(() => {
        reelsLoadingMoreRef.current = false;
      });
  });

  // Resolve a real deep link by id (GET /posts/:id): a shared
  // reel must open even when it is far outside the latest-posts
  // window. The old latest-60 scan reported live shared reels as
  // "could not be found". 404 = deleted/legacy id ("missing");
  // a network/server failure is "error" with its own retry, so
  // offline never masquerades as a deleted post.
  useEffect(() => {
    if (!targetId || deepState !== "pending") return;
    let cancelled = false;
    getRealPost(targetId)
      .then((post) => {
        if (cancelled) return;
        if (!post) {
          setDeepState("missing");
          return;
        }
        // A text/photo post is not a reel: send it to its detail
        // page instead of parking a static card in the player
        // (no progress bar, no Pause). Only video stays here.
        if (
          post.kind === "post" &&
          !post.media_type?.startsWith("video/")
        ) {
          router.replace(postHref(post.id));
          return;
        }
        if (deletedIdsRef.current.has(post.id)) {
          setDeepState("missing");
          return;
        }
        const item = realToReel(post);
        const confirmed = repostConfirmedRef.current.get(post.id);
        if (confirmed) item.reposts = confirmed.count;
        setDeepItem(item);
        setDeepState("found");
        if (myReactionOf(post))
          setLiked((prev) => new Set(prev).add(post.id));
        if (confirmed ? confirmed.reposted : post.reposted_by_me)
          setReposted((prev) => new Set(prev).add(post.id));
      })
      .catch(() => {
        if (!cancelled) setDeepState("error");
      });
    return () => {
      cancelled = true;
    };
    // deepState is the trigger; re-running on its change is guarded
    // by the pending check above. deepAttempt re-runs a retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetId, deepAttempt]);

  const [active, setActive] = useState(0);
  // Preload chain: nothing competes with the first/active video.
  // Once it is actually playing, the next reel preloads; once the
  // next has a few seconds buffered, the one after gets metadata,
  // sequentially.
  const [playingIds, setPlayingIds] = useState<Set<string>>(new Set());
  const [bufferedMap, setBufferedMap] = useState<Record<string, number>>({});
  // Pause is per reel id, never one global flag: pausing one reel
  // must not leave every following reel stopped (Martin, 2026-12-12).
  const [pausedIds, setPausedIds] = useState<Set<string>>(new Set());
  const localPrefs = useLocalPrefs();
  // Sound (Martin, 2026-12-12): reels must not be silent by default.
  // `soundOn` is the user's preference (default ON, remembered in
  // localStorage). `autoplayMuted` is separate: the browser blocked
  // unmuted autoplay, so the active reel plays muted until the
  // first pointer/key interaction anywhere unmutes it. Effective
  // mute for the active reel = !soundOn || autoplayMuted; inactive
  // reels are always paused + muted.
  // Lazy-init from localStorage so a remembered mute applies to
  // the very first play attempt, not after a brief unmuted blip.
  // (Reels load async, so this cannot mismatch prerendered HTML.)
  const [soundOn, setSoundOn] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SOUND_PREF_KEY) !== "muted";
    } catch {
      return true;
    }
  });
  const [autoplayMuted, setAutoplayMuted] = useState(false);
  const soundOnRef = useRef(true);
  soundOnRef.current = soundOn;
  const effectiveMuted = !soundOn || autoplayMuted;
  const persistSoundPref = useCallback((on: boolean) => {
    try {
      window.localStorage.setItem(SOUND_PREF_KEY, on ? "unmuted" : "muted");
    } catch {
      /* preference just won't survive a reload */
    }
  }, []);
  const toggleSound = useCallback(() => {
    // Tapping the toggle while autoplay-blocked is itself the user
    // gesture that unlocks sound — unmute, don't flip the pref off.
    if (autoplayMuted && soundOn) {
      setAutoplayMuted(false);
      persistSoundPref(true);
      return;
    }
    const next = !soundOn;
    setSoundOn(next);
    if (next) setAutoplayMuted(false);
    persistSoundPref(next);
  }, [autoplayMuted, soundOn, persistSoundPref]);
  const onAutoplayBlocked = useCallback(() => {
    if (soundOnRef.current) setAutoplayMuted(true);
  }, []);
  // First interaction anywhere (tap, swipe start, key) unmutes a
  // browser-blocked reel. The sound toggle handles itself, so its
  // own pointerdown must not unlock-then-remute via the click.
  useEffect(() => {
    if (!autoplayMuted || !soundOn) return;
    const unlock = (event: Event) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest?.("[data-reels-sound-toggle]")) return;
      setAutoplayMuted(false);
    };
    document.addEventListener("pointerdown", unlock);
    document.addEventListener("keydown", unlock);
    return () => {
      document.removeEventListener("pointerdown", unlock);
      document.removeEventListener("keydown", unlock);
    };
  }, [autoplayMuted, soundOn]);
  // Default: the active reel loops (Martin, 2026-12-12). The
  // playback sheet can still opt into advancing at the end.
  const [autoplayNext, setAutoplayNext] = useState(false);
  // Adaptive quality: the persisted preference (Auto/360p/720p/
  // Original) plus, for Auto, the level the player is currently
  // adapting at. Auto starts from the connection estimate
  // (saveData/2G -> 360p, fast 4G -> Original, else 720p), steps
  // DOWN immediately when the active reel stalls, and steps UP
  // only for following reels after sustained fast buffering (the
  // active stage freezes its applied level against upgrades, so
  // an upgrade never re-buffers the reel being watched; the next
  // reel's preload is the first thing fetched at the new level).
  // Lazy-init like the sound pref: reels load async, so reading
  // localStorage/navigator here cannot mismatch prerendered HTML.
  const [qualityPref, setQualityPref] = useState<QualityPref>(() =>
    loadQualityPref(),
  );
  const [autoQuality, setAutoQuality] = useState<QualityLevel>(() =>
    initialAutoQuality(),
  );
  // What the active reel is actually playing ("Auto · 360p"),
  // reported by its stage: the applied level can lag autoQuality
  // while an upgrade waits for the next reel.
  const [activeQualityStatus, setActiveQualityStatus] = useState("");
  const qualityPrefRef = useRef(qualityPref);
  qualityPrefRef.current = qualityPref;
  const autoQualityRef = useRef(autoQuality);
  autoQualityRef.current = autoQuality;
  const lastQualityDowngradeRef = useRef(0);
  const lastQualityUpgradeRef = useRef(0);
  const changeQualityPref = useCallback((pref: QualityPref) => {
    setQualityPref(pref);
    qualityPrefRef.current = pref;
    saveQualityPref(pref);
    if (pref === "auto") {
      // Re-entering Auto re-reads the connection instead of
      // reviving a level adapted to an older network.
      const fresh = initialAutoQuality();
      autoQualityRef.current = fresh;
      setAutoQuality(fresh);
    }
  }, []);
  // The active reel stalled (>2.5s waiting, reported by ReelVideo
  // through its stage): step Auto one level below what that reel
  // was actually playing. Manual choices are never overridden.
  const onQualityStall = useCallback((applied: QualityLevel) => {
    if (qualityPrefRef.current !== "auto") return;
    const lower = nextLowerQuality(applied) ?? applied;
    lastQualityDowngradeRef.current = Date.now();
    if (qualityRank(lower) < qualityRank(autoQualityRef.current)) {
      autoQualityRef.current = lower;
      setAutoQuality(lower);
    }
  }, []);
  // Sustained fast buffering on the active reel: raise Auto one
  // level for the NEXT reels (never the one playing). Hysteresis:
  // no upgrade within 20s of a downgrade or 15s of the last
  // upgrade, and never past the connection ceiling (data-saver
  // stays at 360p). A pending upgrade is not stacked further
  // until a reel actually plays at the raised level.
  const onQualityUpgradeEligible = useCallback((applied: QualityLevel) => {
    if (qualityPrefRef.current !== "auto") return;
    const now = Date.now();
    if (now - lastQualityDowngradeRef.current < 20_000) return;
    if (now - lastQualityUpgradeRef.current < 15_000) return;
    if (qualityRank(autoQualityRef.current) > qualityRank(applied)) return;
    const higher = nextHigherQuality(applied);
    if (!higher) return;
    if (qualityRank(higher) > qualityRank(autoQualityCeiling())) return;
    lastQualityUpgradeRef.current = now;
    autoQualityRef.current = higher;
    setAutoQuality(higher);
  }, []);
  const onActiveQualityChange = useCallback((status: string) => {
    setActiveQualityStatus((prev) => (prev === status ? prev : status));
  }, []);
  // A connection change mid-session (Wi-Fi drop, data-saver on):
  // a worse estimate downgrades right away, a better one only
  // raises the level following reels start at, and not while a
  // recent stall says the estimate is optimistic.
  useEffect(() => {
    const connection = getConnection();
    if (!connection?.addEventListener) return;
    const onChange = () => {
      if (qualityPrefRef.current !== "auto") return;
      const fresh = initialAutoQuality(connection);
      if (qualityRank(fresh) < qualityRank(autoQualityRef.current)) {
        lastQualityDowngradeRef.current = Date.now();
        autoQualityRef.current = fresh;
        setAutoQuality(fresh);
      } else if (
        qualityRank(fresh) > qualityRank(autoQualityRef.current) &&
        Date.now() - lastQualityDowngradeRef.current > 30_000
      ) {
        autoQualityRef.current = fresh;
        setAutoQuality(fresh);
      }
    };
    connection.addEventListener("change", onChange);
    return () => connection.removeEventListener?.("change", onChange);
  }, []);
  // Playback progress is local to each ReelStage: timeupdate
  // (~4x/s) re-renders only that stage, never this whole page.
  const [sheet, setSheet] = useState<Sheet>(null);
  // Live comments-sheet drag (offset down / extra up / dragging),
  // fed by SheetShell so the same video grows back smoothly while
  // the sheet is pulled down, not only after it closes.
  const [commentDrag, setCommentDrag] = useState({ offset: 0, extra: 0, dragging: false });
  const onCommentDrag = useCallback((offset: number, extra: number, dragging: boolean) => {
    setCommentDrag((prev) => prev.offset === offset && prev.extra === extra && prev.dragging === dragging ? prev : { offset, extra, dragging });
  }, []);
  const commentProgress = (() => {
    if (sheet !== "comments") return 0;
    const vh = typeof window === "undefined" ? 800 : window.innerHeight;
    const base = 0.6 * vh;
    const raw = 1 - commentDrag.offset / base + (commentDrag.extra / (0.32 * vh)) * 0.12;
    return Math.min(1.12, Math.max(0, raw));
  })();
  // Clear display (long-press menu): hides tabs, rail, caption
  // and scrub bar for the active reel; resets on reel change.
  const [clearDisplay, setClearDisplay] = useState(false);
  // The active stage's long-press menu is open: wheel/keyboard
  // reel navigation pauses while it is up.
  const [stageMenuOpen, setStageMenuOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [burst, setBurst] = useState<{ id: string; n: number } | null>(null);
  const [liked, setLiked] = useState<Set<string>>(new Set());
  // Saved is account-backed (backend post_saves): seeded from
  // saved_by_me in the payload, toggled via togglePostSave, so a
  // reel saved here lands in the backend Saved page.
  const meUsername = realUser?.username ?? user?.username ?? null;
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [reposted, setReposted] = useState<Set<string>>(new Set());
  const [editingCaption, setEditingCaption] = useState(false);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const sectionRefs = useRef<(HTMLElement | null)[]>([]);
  // One-reel-at-a-time scroll clamp (see the clamp effect below):
  // the index the current gesture/momentum started from, the last
  // index scrolling settled on, and the target of a programmatic
  // scroll (keyboard/autoplay/deep-link) the clamp must not fight.
  const settledIndexRef = useRef(0);
  const gestureAnchorRef = useRef<number | null>(null);
  const programmaticRef = useRef<{ target: number; until: number } | null>(
    null,
  );
  const reelsLengthRef = useRef(0);
  reelsLengthRef.current = reels.length;
  const activeRef = useRef(0);
  activeRef.current = active;
  activeForPaging.current = active;
  const lastTapRef = useRef(0);
  const tapTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  // Seed each distinct reel author's real Following state from
  // GET /users/:username/follow-state. No cancellation on list
  // changes: applying a result twice is idempotent, and the
  // button cannot be tapped (so no local toggle can race the
  // lookup) until it lands. A failed lookup stays UNKNOWN -- the
  // button stays disabled,
  // because an enabled "Follow" on someone already followed
  // would silently unfollow (the endpoint toggles) -- and
  // unmarks them seeded so the next reels load retries.
  useEffect(() => {
    if (!realUser) return;
    if (followSeededForRef.current !== realUser.username) {
      followSeededForRef.current = realUser.username;
      followSeededRef.current = new Set();
      setFollowing(new Set());
      setFollowKnown(new Set());
      setFollowSeedFailed(new Set());
    }
    const authors = new Set<string>();
    for (const item of realReels) authors.add(item.author.username);
    if (deepItem) authors.add(deepItem.author.username);
    authors.delete(realUser.username);
    for (const username of authors) {
      if (followSeededRef.current.has(username)) continue;
      followSeededRef.current.add(username);
      setFollowSeedFailed((prev) => {
        if (!prev.has(username)) return prev;
        const next = new Set(prev);
        next.delete(username);
        return next;
      });
      const seedStartedAt = Date.now();
      getFollowState(username)
        .then((isFollowing) => {
          const override = followSeedOverride(username, seedStartedAt);
          if (override === undefined && typeof isFollowing !== "boolean") {
            followSeededRef.current.delete(username);
            setFollowSeedFailed((prev) => new Set(prev).add(username));
            return;
          }
          const following = override ?? Boolean(isFollowing);
          setFollowing((prev) => {
            const next = new Set(prev);
            if (following) next.add(username);
            else next.delete(username);
            return next;
          });
          setFollowKnown((prev) => new Set(prev).add(username));
        })
        .catch(() => {
          followSeededRef.current.delete(username);
          setFollowSeedFailed((prev) => new Set(prev).add(username));
        });
    }
  }, [realReels, deepItem, realUser]);

  const reel = reels[Math.min(active, reels.length - 1)] ?? reels[0];
  const playing = reel ? !pausedIds.has(reel.id) : true;
  const activeIsVideo = Boolean(reel && isVideoItem(reel));
  const setPlaying = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      if (!reel) return;
      setPausedIds((prev) => {
        const isPlaying = !prev.has(reel.id);
        const want = typeof next === "function" ? next(isPlaying) : next;
        if (want === isPlaying) return prev;
        const updated = new Set(prev);
        if (want) updated.delete(reel.id);
        else updated.add(reel.id);
        return updated;
      });
    },
    [reel],
  );

  const showNotice = useCallback((text: string) => {
    setNotice(text);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setNotice(""), 2600);
  }, []);

  const goToReels = useCallback(() => {
    setDeepState("none");
    setDeepItem(null);
    router.replace("/reels");
  }, [router]);
  const retryDeepLink = useCallback(() => {
    setDeepAttempt((n) => n + 1);
    setDeepState("pending");
  }, []);

  // The deep-linked item is first in the list; make sure the
  // scroller is actually at the top when it arrives asynchronously.
  const scrolledDeepIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!deepItem || scrolledDeepIdRef.current === deepItem.id) return;
    scrolledDeepIdRef.current = deepItem.id;
    setActive(0);
    settledIndexRef.current = 0;
    gestureAnchorRef.current = null;
    programmaticRef.current = { target: 0, until: Date.now() + 900 };
    scrollerRef.current?.scrollTo({ top: 0 });
  }, [deepItem]);

  // Arriving on a reel starts it playing (unless autoplay is off
  // in Settings, then it waits for a tap), and counts one
  // real view per session for real posts (server skips the author).
  const viewedRef = useRef<Set<string>>(new Set());
  const activeReelId = reel?.id;
  useEffect(() => {
    if (!activeReelId) return;
    setClearDisplay(false);
    setStageMenuOpen(false);
    setPausedIds((prev) => {
      const next = new Set(prev);
      if (localPrefs.autoplayVideos) next.delete(activeReelId);
      else next.add(activeReelId);
      return next;
    });
    if (realUser && !viewedRef.current.has(activeReelId)) {
      viewedRef.current.add(activeReelId);
      recordPostView(activeReelId).catch(() => {
        viewedRef.current.delete(activeReelId);
      });
    }
  }, [activeReelId, realUser, localPrefs.autoplayVideos]);

  const goTo = useCallback(
    (index: number) => {
      const clamped = Math.max(0, Math.min(index, reels.length - 1));
      // Keyboard, autoplay-next and "not interested" all land here:
      // mark the scroll programmatic so the one-at-a-time clamp
      // suppresses itself until this scroll settles (or expires).
      programmaticRef.current = { target: clamped, until: Date.now() + 900 };
      gestureAnchorRef.current = null;
      sectionRefs.current[clamped]?.scrollIntoView({ behavior: "smooth" });
    },
    [reels.length],
  );

  // Active reel from scroll position.
  useEffect(() => {
    const root = scrollerRef.current;
    if (!root) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const index = Number(
              (entry.target as HTMLElement).dataset.index ?? 0,
            );
            setActive((prev) => {
              if (prev !== index) {
                            // A pending single-tap pause belongs to the old reel;
                // never let it land on the next one.
                if (tapTimerRef.current)
                  window.clearTimeout(tapTimerRef.current);
                lastTapRef.current = 0;
              }
              return index;
            });
          }
        }
      },
      { root, threshold: 0.65 },
    );
    sectionRefs.current.forEach((el) => el && observer.observe(el));
    return () => observer.disconnect();
  }, [reels]);

  // One reel at a time, even on a fast swipe. CSS already asks for
  // it (scroll-snap-type: y mandatory on the scroller,
  // scroll-snap-stop: always on each section), but momentum still
  // skips reels in practice, so JS clamps it:
  // - touchstart / a fresh wheel burst records the anchor index the
  //   gesture started from (nearest section at that moment); a
  //   scrollbar drag falls back to the last settled index.
  // - on scroll, if the position moves more than one section away
  //   from the anchor, pin it back to the adjacent section only.
  //   Re-pinning on every scroll event also eats the remaining
  //   momentum, so the flick dies on the neighbouring reel.
  // - scrolling is "settled" after 140ms without a scroll event
  //   (or scrollend where supported) while no finger is down; only
  //   then do the anchor clear and the settled index advance, so
  //   the next gesture may move one more.
  // - programmatic scrolls (goTo, deep-link, tab switch) are
  //   suppressed until they settle or their 900ms window expires.
  const hasReels = reels.length > 0;
  useEffect(() => {
    const root = scrollerRef.current;
    if (!root || !hasReels) return;
    let touching = false;
    let lastWheelAt = 0;
    let settleTimer = 0;
    const clampIndex = (index: number) =>
      Math.max(0, Math.min(index, Math.max(0, reelsLengthRef.current - 1)));
    const nearestIndex = () =>
      root.clientHeight > 0
        ? clampIndex(Math.round(root.scrollTop / root.clientHeight))
        : settledIndexRef.current;
    const settle = () => {
      if (touching) {
        // Finger still down mid-drag: not settled yet, keep the
        // gesture anchor so this drag still moves only one reel.
        scheduleSettle();
        return;
      }
      settledIndexRef.current = nearestIndex();
      gestureAnchorRef.current = null;
      programmaticRef.current = null;
      // The IntersectionObserver normally tracks this; sync here
      // too so a clamped landing can never leave like/pause state
      // pointing at a reel that was skipped over.
      if (activeRef.current !== settledIndexRef.current) {
            if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
        lastTapRef.current = 0;
        setActive(settledIndexRef.current);
      }
    };
    const scheduleSettle = () => {
      window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(settle, 140);
    };
    const onScroll = () => {
      scheduleSettle();
      const height = root.clientHeight;
      if (height <= 0) return;
      const programmatic = programmaticRef.current;
      if (programmatic) {
        if (Date.now() <= programmatic.until) return;
        // Window expired without settling (interrupted smooth
        // scroll): adopt its target as settled, then clamp below.
        settledIndexRef.current = clampIndex(programmatic.target);
        programmaticRef.current = null;
      }
      const anchor = clampIndex(
        gestureAnchorRef.current ?? settledIndexRef.current,
      );
      const delta = root.scrollTop - anchor * height;
      if (delta > height + 1) {
        root.scrollTo({ top: clampIndex(anchor + 1) * height, behavior: "auto" });
      } else if (delta < -height - 1) {
        root.scrollTo({ top: clampIndex(anchor - 1) * height, behavior: "auto" });
      }
    };
    const onTouchStart = () => {
      touching = true;
      gestureAnchorRef.current = nearestIndex();
      // A finger catching a programmatic scroll takes over: the
      // clamp now guards this gesture from where it grabbed.
      programmaticRef.current = null;
    };
    const onTouchEnd = () => {
      touching = false;
      scheduleSettle();
    };
    const onWheel = () => {
      const now = Date.now();
      // A wheel event after a quiet gap starts a new burst (one
      // notch / one trackpad flick); events inside a burst, incl.
      // trackpad inertia, keep the burst's original anchor. A
      // wheel during a programmatic scroll is a user takeover.
      if (programmaticRef.current || now - lastWheelAt > 200) {
        programmaticRef.current = null;
        gestureAnchorRef.current = nearestIndex();
      }
      lastWheelAt = now;
    };
    const onPointerDown = (event: PointerEvent) => {
      // Mouse/pen scrollbar drag (touch is handled above).
      if (event.pointerType === "touch") return;
      programmaticRef.current = null;
      gestureAnchorRef.current = nearestIndex();
    };
    root.addEventListener("scroll", onScroll, { passive: true });
    root.addEventListener("scrollend", settle);
    root.addEventListener("touchstart", onTouchStart, { passive: true });
    root.addEventListener("touchend", onTouchEnd, { passive: true });
    root.addEventListener("touchcancel", onTouchEnd, { passive: true });
    root.addEventListener("wheel", onWheel, { passive: true });
    root.addEventListener("pointerdown", onPointerDown, { passive: true });
    return () => {
      window.clearTimeout(settleTimer);
      root.removeEventListener("scroll", onScroll);
      root.removeEventListener("scrollend", settle);
      root.removeEventListener("touchstart", onTouchStart);
      root.removeEventListener("touchend", onTouchEnd);
      root.removeEventListener("touchcancel", onTouchEnd);
      root.removeEventListener("wheel", onWheel);
      root.removeEventListener("pointerdown", onPointerDown);
    };
  }, [hasReels]);

  // No progress timer: the bar is driven solely by the video
  // element (currentTime / real duration), and advancing at the
  // end is the element's own `ended` event (onVideoEnded below),
  // so pause, buffering and loop all stay truthful for free.

  // Desktop mouse wheel: one notch = one reel. Native scrolling
  // into a mandatory-snap scroller either snapped back (small
  // trackpad deltas) or momentum-skipped, so the wheel is taken
  // over: accumulate normalized deltaY to a threshold, advance
  // exactly one reel via goTo, then lock until the scroll settles
  // (plus a quiet-gap reset) so one flick can never double-advance.
  // Touch/trackpad swipe scrolling is untouched (wheel events from
  // a trackpad flick still land here, but the lock eats inertia).
  const wheelLockRef = useRef(0);
  const wheelAccRef = useRef(0);
  const wheelLastRef = useRef(0);
  useEffect(() => {
    const root = scrollerRef.current;
    if (!root || !hasReels) return;
    const onWheelNav = (event: WheelEvent) => {
      if (sheet || stageMenuOpen || event.ctrlKey) return;
      if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      // Let inner scrollables (comments sheet, caption) scroll.
      const target = event.target as HTMLElement | null;
      if (target?.closest("[data-reel-scroll]")) return;
      event.preventDefault();
      const now = Date.now();
      if (now - wheelLastRef.current > 250) wheelAccRef.current = 0;
      wheelLastRef.current = now;
      if (now < wheelLockRef.current) return;
      const delta =
        event.deltaMode === 1
          ? event.deltaY * 33
          : event.deltaMode === 2
            ? event.deltaY * root.clientHeight
            : event.deltaY;
      wheelAccRef.current += delta;
      if (Math.abs(wheelAccRef.current) < 40) return;
      const dir = wheelAccRef.current > 0 ? 1 : -1;
      wheelAccRef.current = 0;
      wheelLockRef.current = now + 650;
      goTo(activeRef.current + dir);
    };
    root.addEventListener("wheel", onWheelNav, { passive: false });
    return () => root.removeEventListener("wheel", onWheelNav);
  }, [hasReels, sheet, stageMenuOpen, goTo]);

  // Keyboard: arrows and j/k move between reels, Escape closes sheets.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (sheet) {
        if (event.key === "Escape") setSheet(null);
        return;
      }
      // Long-press menu handles its own Escape; arrows must not
      // change reels underneath it.
      if (stageMenuOpen) return;
      if (event.key === "ArrowDown" || event.key === "j") goTo(active + 1);
      if (event.key === "ArrowUp" || event.key === "k") goTo(active - 1);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [sheet, stageMenuOpen, active, goTo]);

  // Lock page scroll while a sheet is open.
  useEffect(() => {
    if (!sheet) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [sheet]);

  const myReactionFor = useCallback(
    (target: ReelItem): ReactionKey | null =>
      target.id in myReactions ? myReactions[target.id] : target.myReaction,
    [myReactions],
  );
  const reactionCountsFor = useCallback(
    (target: ReelItem): Record<string, number> =>
      reactionCounts[target.id] ?? target.reactionCounts,
    [reactionCounts],
  );

  // Purge every local trace of a deleted post/reel so no repost,
  // saved, reaction or comment orphan survives here (audit-6 #4).
  const purgeReel = useCallback((id: string) => {
    deletedIdsRef.current.add(id);
    purgeSavedPost(id);
    setRealReels((prev) => prev.filter((r) => r.id !== id));
    setDeepItem((prev) => (prev?.id === id ? null : prev));
    const dropFromSet = (prev: Set<string>) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    };
    setReposted(dropFromSet);
    setLiked(dropFromSet);
    setPausedIds(dropFromSet);
    const dropKey = <T,>(prev: Record<string, T>): Record<string, T> => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    };
    setMyReactions(dropKey);
    setReactionCounts(dropKey);
    setCommentCounts(dropKey);
    repostConfirmedRef.current.delete(id);
    localEngagementAtRef.current.delete(id);
    viewedRef.current.delete(id);
    setBurst((b) => (b?.id === id ? null : b));
    // A sheet open on the deleted reel would otherwise rebind to
    // the next reel and show its comments/share targets.
    setSheet(null);
  }, []);

  // Server-confirmed engagement from any surface (feed card,
  // profile, another copy) reconciles this stage too -- and a
  // delete purges the orphan at once. Counts are assigned from
  // the authoritative patch, never added to the optimistic value,
  // so the engagement echo of my own toggle cannot double-count.
  useEffect(() => {
    const onEngagement = (event: Event) => {
      const detail = (event as CustomEvent<PostEngagementDetail>).detail;
      if (!detail) return;
      if (detail.patch === null) {
        purgeReel(detail.id);
        return;
      }
      const patch = detail.patch;
      const id = detail.id;
      if (
        patch.reposted_by_me !== undefined &&
        patch.repost_count !== undefined
      ) {
        repostConfirmedRef.current.set(id, {
          reposted: Boolean(patch.reposted_by_me),
          count: patch.repost_count,
          at: Date.now(),
        });
        setReposted((prev) => {
          const next = new Set(prev);
          if (patch.reposted_by_me) next.add(id);
          else next.delete(id);
          return next;
        });
      }
      const patchItem = (item: ReelItem): ReelItem => ({
        ...item,
        ...(patch.repost_count !== undefined
          ? { reposts: patch.repost_count }
          : null),
        ...(patch.share_count !== undefined
          ? { shares: patch.share_count }
          : null),
        ...(patch.comment_count !== undefined
          ? { commentCount: patch.comment_count }
          : null),
        ...(patch.caption !== undefined ? { caption: patch.caption } : null),
      });
      setRealReels((prev) =>
        prev.some((r) => r.id === id)
          ? prev.map((r) => (r.id === id ? patchItem(r) : r))
          : prev,
      );
      setDeepItem((prev) => (prev?.id === id ? patchItem(prev) : prev));
      if (patch.comment_count !== undefined) {
        setCommentCounts((prev) =>
          prev[id] === patch.comment_count
            ? prev
            : { ...prev, [id]: patch.comment_count as number },
        );
      }
      if (
        patch.my_reaction !== undefined &&
        !reactionBusyRef.current.has(id)
      ) {
        const mine = myReactionOf(patch);
        setMyReactions((prev) => ({ ...prev, [id]: mine }));
        if (
          patch.reactions ||
          patch.reaction_counts ||
          patch.like_count !== undefined
        ) {
          setReactionCounts((prev) => ({
            ...prev,
            [id]: reactionCountsOf(patch),
          }));
        }
        setLiked((prev) => {
          const next = new Set(prev);
          if (mine) next.add(id);
          else next.delete(id);
          return next;
        });
      }
    };
    const onDeleted = (event: Event) => {
      const id = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (id) purgeReel(id);
    };
    window.addEventListener("dixlen:post-engagement", onEngagement);
    window.addEventListener("dixlen:post-deleted", onDeleted);
    return () => {
      window.removeEventListener("dixlen:post-engagement", onEngagement);
      window.removeEventListener("dixlen:post-deleted", onDeleted);
    };
  }, [purgeReel]);

  // Real reactions for every key: optimistic, reconciled with the server
  // response, rolled back exactly on error. Logged-out taps never
  // move the heart.
  const reactReel = useCallback(
    (target: ReelItem, reaction: ReactionKey) => {
      if (!realUser) {
        showNotice("Log in to react");
        return;
      }
      if (reactionBusyRef.current.has(target.id)) return;
      const previousReaction = myReactionFor(target);
      const previousCounts = reactionCountsFor(target);
      const nextReaction =
        previousReaction === reaction ? null : reaction;
      const optimisticCounts = { ...previousCounts };
      if (previousReaction) {
        optimisticCounts[previousReaction] = Math.max(
          0,
          (optimisticCounts[previousReaction] ?? 0) - 1,
        );
        if (optimisticCounts[previousReaction] === 0) {
          delete optimisticCounts[previousReaction];
        }
      }
      if (nextReaction) {
        optimisticCounts[nextReaction] =
          (optimisticCounts[nextReaction] ?? 0) + 1;
      }
      reactionBusyRef.current.add(target.id);
      localEngagementAtRef.current.set(target.id, Date.now());
      setMyReactions((prev) => ({ ...prev, [target.id]: nextReaction }));
      setReactionCounts((prev) => ({
        ...prev,
        [target.id]: optimisticCounts,
      }));
      setLiked((prev) => {
        const next = new Set(prev);
        if (nextReaction) next.add(target.id);
        else next.delete(target.id);
        return next;
      });
      const rollback = (err: unknown) => {
        setMyReactions((prev) => ({
          ...prev,
          [target.id]: previousReaction,
        }));
        setReactionCounts((prev) => ({
          ...prev,
          [target.id]: previousCounts,
        }));
        setLiked((prev) => {
          const next = new Set(prev);
          if (previousReaction) next.add(target.id);
          else next.delete(target.id);
          return next;
        });
        showNotice(
          err instanceof RealApiError
            ? err.message
            : "Could not save that reaction",
        );
      };
      const settle = () => reactionBusyRef.current.delete(target.id);
      // Sequenced like/reaction move (lib/posts-api): Like->Love
      // and Love->Like both work and never double-count.
      changePostReaction(target.id, previousReaction, nextReaction)
        .then((res) => {
          setMyReactions((prev) => ({
            ...prev,
            [target.id]: res.my_reaction,
          }));
          if (res.has_summary) {
            setReactionCounts((prev) => ({
              ...prev,
              [target.id]: res.reaction_counts,
            }));
          } else if (res.like_count !== null) {
            setReactionCounts((prev) => {
              const counts = { ...(prev[target.id] ?? optimisticCounts) };
              if (res.like_count && res.like_count > 0) {
                counts.like = res.like_count;
              } else {
                delete counts.like;
              }
              return { ...prev, [target.id]: counts };
            });
          }
          setLiked((prev) => {
            const next = new Set(prev);
            if (res.my_reaction) next.add(target.id);
            else next.delete(target.id);
            return next;
          });
        })
        .catch(rollback)
        .finally(settle);
    },
    [realUser, showNotice, myReactionFor, reactionCountsFor],
  );

  const likeReel = useCallback(
    (target: ReelItem, fromDoubleTap = false) => {
      const current = myReactionFor(target);
      if (fromDoubleTap && current) {
        setBurst((b) => ({ id: target.id, n: (b?.n ?? 0) + 1 }));
        return;
      }
      if (fromDoubleTap) {
        setBurst((b) => ({ id: target.id, n: (b?.n ?? 0) + 1 }));
      }
      // Heart tap: like, or remove whatever reaction I have.
      reactReel(
        target,
        current && current !== "like" ? current : "like",
      );
    },
    [myReactionFor, reactReel],
  );

  // Gold like (long-press heart): ensure a plain like is on
  // (never toggle an existing like off, convert other reactions).
  const goldLikeReel = useCallback((target: ReelItem) => {
    if (myReactionFor(target) !== "like") reactReel(target, "like");
  }, [myReactionFor, reactReel]);

  const repostReel = useCallback(
    (target: ReelItem) => {
      if (!realUser) {
        showNotice("Log in to repost");
        return;
      }
      // One toggle in flight per reel: a double-tap used to race
      // two requests whose responses could land out of order and
      // flip the counter (audit-6 #6).
      if (repostBusyRef.current.has(target.id)) return;
      repostBusyRef.current.add(target.id);
      const wasReposted = reposted.has(target.id);
      const delta = wasReposted ? -1 : 1;
      const applyTotal = (value: number | ((prev: number) => number)) => {
        const next = (prev: number) =>
          Math.max(
            0,
            typeof value === "function" ? value(prev) : value,
          );
        setRealReels((prev) =>
          prev.map((r) =>
            r.id === target.id ? { ...r, reposts: next(r.reposts) } : r,
          ),
        );
        setDeepItem((prev) =>
          prev && prev.id === target.id
            ? { ...prev, reposts: next(prev.reposts) }
            : prev,
        );
      };
      // Optimistic: flip the flag and move the TOTAL by one. The
      // display reads the total as-is, so nothing adds a second +1.
      localEngagementAtRef.current.set(target.id, Date.now());
      repostConfirmedRef.current.set(target.id, {
        reposted: !wasReposted,
        count: Math.max(0, target.reposts + delta),
        at: Date.now(),
      });
      setReposted((prev) => toggleIn(prev, target.id));
      applyTotal((prev) => prev + delta);
      toggleRepost(target.id)
        .then((res) => {
          // Authoritative server total (same number feed/insights
          // show), assigned -- the engagement echo already set it,
          // and assigning again cannot double-add.
          const count = Math.max(res.repost_count, res.reposted ? 1 : 0);
          repostConfirmedRef.current.set(target.id, {
            reposted: res.reposted,
            count,
            at: Date.now(),
          });
          setReposted((prev) => {
            const next = new Set(prev);
            if (res.reposted) next.add(target.id);
            else next.delete(target.id);
            return next;
          });
          applyTotal(count);
          showNotice(res.reposted ? "Reposted" : "Repost removed");
        })
        .catch((err) => {
          repostConfirmedRef.current.set(target.id, {
            reposted: wasReposted,
            count: target.reposts,
            at: Date.now(),
          });
          setReposted((prev) => toggleIn(prev, target.id));
          applyTotal((prev) => prev - delta);
          showNotice(
            err instanceof RealApiError
              ? err.message
              : `Could not repost this ${nounForKind(target.kind)}`,
          );
        })
        .finally(() => {
          repostBusyRef.current.delete(target.id);
        });
    },
    [realUser, reposted, showNotice],
  );

  const deleteReel = useCallback(
    async (target: ReelItem) => {
      const noun = nounForKind(target.kind);
      try {
        // deleteRealPost already dispatches the engagement purge
        // (patch: null) + post-deleted with the id; the listener
        // above purges this stage, and every other surface purges
        // its repost orphan from the same event. No second bare
        // event without an id (listeners could not act on it).
        await deleteRealPost(target.id);
        purgeReel(target.id);
        showNotice(
          `${noun.charAt(0).toUpperCase()}${noun.slice(1)} deleted`,
        );
      } catch (err) {
        if (err instanceof RealApiError && err.status === 404) {
          // Already gone on the server: purge the local orphan.
          purgeReel(target.id);
          showNotice(`That ${noun} is already gone`);
          return;
        }
        showNotice(humanDeleteError(err, noun));
      }
    },
    [purgeReel, showNotice],
  );

  // Follow/unfollow an author: optimistic flip, reconciled with
  // the server answer, reverted exactly on failure. Unfollow only
  // reaches here after the inline confirm in ReelStage; one toggle
  // in flight per author so a double-tap cannot race two requests.
  const followReel = useCallback(
    (username: string) => {
      if (!realUser) {
        showNotice("Log in to follow");
        return;
      }
      // Fail-safe: never toggle on unknown state (could unfollow).
      if (followBusyRef.current.has(username) || !followKnown.has(username))
        return;
      const wasFollowing = following.has(username);
      followBusyRef.current.add(username);
      setFollowBusy((prev) => new Set(prev).add(username));
      const apply = (value: boolean) =>
        setFollowing((prev) => {
          const next = new Set(prev);
          if (value) next.add(username);
          else next.delete(username);
          return next;
        });
      apply(!wasFollowing);
      toggleFollowUser(username)
        .then((res) => {
          apply(res.following);
          showNotice(
            res.following
              ? `Following @${username}`
              : `Unfollowed @${username}`,
          );
        })
        .catch((err) => {
          apply(wasFollowing);
          showNotice(
            err instanceof Error
              ? err.message
              : wasFollowing
                ? "Could not unfollow. Try again."
                : "Could not follow. Try again.",
          );
        })
        .finally(() => {
          followBusyRef.current.delete(username);
          setFollowBusy((prev) => {
            const next = new Set(prev);
            next.delete(username);
            return next;
          });
        });
    },
    [realUser, showNotice, following, followKnown],
  );

  const onMediaTap = (target: ReelItem, index: number) => {
    if (index !== active) return;
    const now = Date.now();
    if (now - lastTapRef.current < 300) {
      if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
      lastTapRef.current = 0;
      likeReel(target, true);
      return;
    }
    lastTapRef.current = now;
    if (!isVideoItem(target)) return;
    tapTimerRef.current = window.setTimeout(() => {
      setPlaying((p) => !p);
    }, 280);
  };

  // Following / For You top tabs: switching feed restarts at the
  // top reel (which restarts from 0 via ReelVideo's reset).
  const switchFeed = (followingTab: boolean) => {
    if (followingTab === followingOnly) return;
    setFollowingOnly(followingTab);
    setActive(0);
    settledIndexRef.current = 0;
    gestureAnchorRef.current = null;
    programmaticRef.current = { target: 0, until: Date.now() + 900 };
    scrollerRef.current?.scrollTo({ top: 0 });
  };

  // Not interested: hide this reel for the session; the next reel
  // slides into its place (same scroll offset, same active index).
  const dismissReel = (target: ReelItem) => {
    setSheet(null);
    setDismissedIds((prev) => new Set(prev).add(target.id));
    showNotice("Got it, showing less like this");
    if (realUser) void setContentFeedback(target.id, "not_interested").catch(() => {});
  };

  const dontRecommendCreator = (target: ReelItem) => {
    setSheet(null);
    setHiddenCreators((prev) => {
      const next = new Set(prev).add(target.author.username);
      try {
        localStorage.setItem(
          "dixlen:not-recommended-creators",
          JSON.stringify([...next]),
        );
      } catch { /* private mode: session-only */ }
      return next;
    });
    showNotice(`We won't recommend @${target.author.username} on this device`);
  };

  const [reportBusy, setReportBusy] = useState(false);
  const reportReel = async (target: ReelItem) => {
    if (!realUser) {
      showNotice("Log in to report");
      return;
    }
    if (reportBusy) return;
    setReportBusy(true);
    try {
      await reportPost(target.author.username, target.id, "Reported from Reels");
      setSheet(null);
      showNotice("Report sent. Thanks for telling us");
    } catch (err) {
      showNotice(err instanceof Error ? err.message : "Could not send the report");
    } finally {
      setReportBusy(false);
    }
  };

  if (deepState === "pending") {
    return (
      <div className="flex h-dvh items-center justify-center bg-white text-vk-text dark:bg-black dark:text-white">
        <p className="text-sm font-medium text-black/60 dark:text-white/70" role="status">
          Opening post…
        </p>
      </div>
    );
  }
  if (!reel) {
    return (
      <div className="relative flex h-[calc(100dvh_-_4rem_-_env(safe-area-inset-bottom))] flex-col items-center justify-center bg-white px-6 text-center text-vk-text dark:bg-black dark:text-white lg:h-dvh">
        <h1 className="sr-only">Reels</h1>
        {reelsLoading ? (
          <p className="text-sm font-medium text-black/60 dark:text-white/70" role="status">
            Loading reels…
          </p>
        ) : reelsError ? (
          <>
            <h2 className="text-lg font-bold">Reels could not load</h2>
            <p className="mt-2 max-w-sm text-sm leading-6 text-black/60 dark:text-white/70">
              {reelsError}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="dx-btn dx-btn-primary mt-5 min-h-11 px-5"
            >
              Try again
            </button>
          </>
        ) : (
          <>
            <h2 className="text-lg font-bold">
              {deepState === "missing"
                ? "That post could not be found"
                : deepState === "error"
                  ? "That post could not be loaded"
                  : followingOnly
                    ? followingSeeding
                      ? "Loading your Following feed…"
                      : "No reels from people you follow yet"
                    : "No reels yet"}
            </h2>
            <p className="mt-2 max-w-sm text-sm leading-6 text-black/60 dark:text-white/70">
              {deepState === "missing"
                ? "It may have been deleted, or the link is from an older version of Dixlen."
                : deepState === "error"
                  ? "Check your connection and try the link again."
                  : followingOnly
                    ? followingSeeding
                      ? "Checking who you follow."
                      : realUser
                        ? "Follow creators and their reels will show up here."
                        : "Log in and follow creators to fill this feed."
                    : "Nobody has published a reel yet. Be the first."}
            </p>
            {(deepState === "missing" || deepState === "error") && (
              <div className="mt-5 flex gap-3">
                {deepState === "error" && (
                  <button
                    type="button"
                    onClick={retryDeepLink}
                    className="dx-btn dx-btn-primary min-h-11 px-5"
                  >
                    Retry
                  </button>
                )}
                <button
                  type="button"
                  onClick={goToReels}
                  className="dx-btn min-h-11 bg-black/5 px-5 text-vk-text dark:bg-white/10 dark:text-white"
                >
                  Go to reels
                </button>
              </div>
            )}
            <div className="mt-5 flex gap-3">
              <button
                type="button"
                onClick={() =>
                  window.dispatchEvent(new Event("dixlen:create"))
                }
                className="dx-btn dx-btn-primary min-h-11 px-5"
              >
                Create a reel
              </button>
              {followingOnly && (
                <button
                  type="button"
                  onClick={() => switchFeed(false)}
                  className="dx-btn min-h-11 bg-black/5 px-5 text-vk-text dark:bg-white/10 dark:text-white"
                >
                  For You
                </button>
              )}
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="relative bg-white text-vk-text dark:bg-black dark:text-white">
      <h1 className="sr-only">Reels</h1>
      <div
        ref={scrollerRef}
        className="dx-no-scrollbar h-[calc(100dvh_-_4rem_-_env(safe-area-inset-bottom))] snap-y snap-mandatory overflow-y-auto overscroll-contain lg:h-dvh"
        style={{ scrollSnapType: "y mandatory" }}
        aria-label="Reels feed"
      >
        {reels.map((item, index) => (
          <ReelStage
            key={item.id}
            reel={item}
            index={index}
            isActive={index === active}
            isNext={index === active + 1}
            playing={index === active && !pausedIds.has(item.id)}
            muted={index === active ? effectiveMuted : true}
            soundBlocked={index === active && autoplayMuted && soundOn}
            loop={!autoplayNext || index >= reels.length - 1}
            onToggleSound={toggleSound}
            onAutoplayBlocked={onAutoplayBlocked}
            mountMedia={index >= active - 1 && index <= active + 2}
            preloadLevel={
              index === active ? "auto"
              : index === active + 1 && playingIds.has(reels[active]?.id ?? "") ? "auto"
              : index === active + 2 && (bufferedMap[reels[active + 1]?.id ?? ""] ?? 0) >= 0.15 ? "metadata"
              : "none"}
            onPlayingChange={(playing) => setPlayingIds((prev) => {
              if (playing === prev.has(item.id)) return prev;
              const next = new Set(prev);
              if (playing) next.add(item.id); else next.delete(item.id);
              return next;
            })}
            onBufferedChange={(ratio) => setBufferedMap((prev) =>
              Math.abs((prev[item.id] ?? 0) - ratio) < 0.05 ? prev : { ...prev, [item.id]: ratio })}
            onVideoEnded={() => {
              if (index === active && autoplayNext) goTo(active + 1);
            }}
            burst={burst?.id === item.id ? burst.n : 0}
            liked={liked.has(item.id)}
            myReaction={myReactionFor(item)}
            reactionTotal={Object.values(reactionCountsFor(item)).reduce(
              (a, b) => a + b,
              0,
            )}
            onReact={(reaction) => reactReel(item, reaction)}
            saved={savedIds.has(item.id)}
            following={following.has(item.author.username)}
            followKnown={
              !authLoading &&
              (!realUser || followKnown.has(item.author.username))
            }
            followBusy={followBusy.has(item.author.username)}
            isOwn={
              (realUser?.username ?? user?.username) === item.author.username
            }
            commentCount={commentCounts[item.id] ?? item.commentCount}
            sectionRef={(el) => {
              sectionRefs.current[index] = el;
            }}
            clearDisplay={clearDisplay && index === active}
            commentsOpen={sheet === "comments" && index === active}
            commentProgress={index === active ? commentProgress : 0}
            commentDragging={index === active && commentDrag.dragging}
            onToggleClearDisplay={() => setClearDisplay((v) => !v)}
            autoScroll={autoplayNext}
            onToggleAutoScroll={() => setAutoplayNext((a) => !a)}
            onLongPressMenuChange={setStageMenuOpen}
            qualityPref={qualityPref}
            autoQuality={autoQuality}
            onQualityPrefChange={changeQualityPref}
            onQualityStall={onQualityStall}
            onQualityUpgradeEligible={onQualityUpgradeEligible}
            onActiveQualityChange={onActiveQualityChange}
            onNotice={showNotice}
            onMediaTap={() => onMediaTap(item, index)}
            onLike={() => likeReel(item)}
            onGoldLike={() => goldLikeReel(item)}
            onComment={() => setSheet("comments")}
            onShare={() => setSheet("share")}
            onNotInterested={() => dismissReel(item)}
            onDontRecommendCreator={() => dontRecommendCreator(item)}
            onReport={() => setSheet("report")}
            reposted={reposted.has(item.id)}
            onSave={() => {
              if (!meUsername) {
                showNotice("Log in to save");
                return;
              }
              const was = savedIds.has(item.id);
              setSavedIds((prev) => {
                const next = new Set(prev);
                if (was) next.delete(item.id); else next.add(item.id);
                return next;
              });
              togglePostSave(item.id, was)
                .then((res) => {
                  setSavedIds((prev) => {
                    const next = new Set(prev);
                    if (res.saved) next.add(item.id); else next.delete(item.id);
                    return next;
                  });
                  showNotice(res.saved ? "Saved" : "Removed from saved");
                })
                .catch(() => {
                  setSavedIds((prev) => {
                    const next = new Set(prev);
                    if (was) next.add(item.id); else next.delete(item.id);
                    return next;
                  });
                  showNotice("Could not save. Please retry.");
                });
            }}
            onMore={() => setSheet("more")}
            onFollow={() => followReel(item.author.username)}
          />
        ))}
      </div>


      {/* Fixed top tabs (TikTok pattern): create / Following /
          For You / search stay put while reels scroll underneath.
          Hidden in clear-display mode. Theme-aware since
          2026-12-13 (light bar in light mode; gradient scrim +
          white text in dark mode). */}
      {!clearDisplay && sheet !== "comments" && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 z-20 h-28 bg-gradient-to-b from-black/60 via-black/30 to-transparent opacity-0 dark:opacity-100 lg:mx-auto lg:w-[calc(min(100dvh,820px)*9/16)]"
          />
          <div className="pointer-events-none absolute inset-x-0 top-0 z-30 mx-auto flex w-full items-start border-b border-black/10 bg-white/90 px-4 pb-1 pt-[calc(0.75rem_+_env(safe-area-inset-top))] backdrop-blur dark:border-transparent dark:bg-transparent dark:pb-0 dark:backdrop-blur-none lg:w-[calc(min(100dvh,820px)*9/16)]">
            <button
              type="button"
              aria-label="Create"
              onClick={() => window.dispatchEvent(new Event("dixlen:create"))}
              className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full text-vk-text dark:text-white dark:drop-shadow-[0_1px_8px_rgba(0,0,0,0.85)]"
            >
              <IconPlus className="h-8 w-8" />
            </button>
            <div
              role="tablist"
              aria-label="Reels feed"
              className="pointer-events-auto mx-auto flex items-center gap-7 pt-1.5"
            >
              {(
                [
                  { label: "Following", followingTab: true },
                  { label: "For You", followingTab: false },
                ] as const
              ).map((tab) => {
                const selected = followingOnly === tab.followingTab;
                return (
                  <button
                    key={tab.label}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => switchFeed(tab.followingTab)}
                    className={`relative flex min-h-11 items-center text-[17px] dark:drop-shadow-[0_1px_8px_rgba(0,0,0,0.85)] ${
                      selected
                        ? "font-bold text-vk-text dark:text-white"
                        : "font-semibold text-black/55 dark:text-white/70"
                    }`}
                  >
                    {tab.label}
                    {selected && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-1 bottom-1 h-[3px] rounded-full bg-current"
                      />
                    )}
                  </button>
                );
              })}
            </div>
            <Link
              href="/search"
              aria-label="Search"
              className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full text-vk-text dark:text-white dark:drop-shadow-[0_1px_8px_rgba(0,0,0,0.85)]"
            >
              <IconIgSearch className="h-7 w-7" />
            </Link>
          </div>
        </>
      )}

      {/* Desktop mouse navigation: visible prev/next beside the
          stage, so Reels never depends on wheel deltas alone. */}
      <div
        className={`absolute right-5 top-1/2 z-30 hidden -translate-y-1/2 flex-col gap-3 ${
          clearDisplay ? "" : "lg:flex"
        }`}
      >
        <button
          type="button"
          aria-label="Previous reel"
          disabled={active <= 0}
          onClick={() => goTo(active - 1)}
          className="flex h-11 w-11 items-center justify-center rounded-full bg-black/5 text-vk-text backdrop-blur-sm transition-colors hover:bg-black/10 disabled:opacity-35 dark:bg-white/10 dark:text-white dark:hover:bg-white/20"
        >
          <IconChevronDown className="h-6 w-6 rotate-180" />
        </button>
        <button
          type="button"
          aria-label="Next reel"
          disabled={active >= reels.length - 1}
          onClick={() => goTo(active + 1)}
          className="flex h-11 w-11 items-center justify-center rounded-full bg-black/5 text-vk-text backdrop-blur-sm transition-colors hover:bg-black/10 disabled:opacity-35 dark:bg-white/10 dark:text-white dark:hover:bg-white/20"
        >
          <IconChevronDown className="h-6 w-6" />
        </button>
      </div>

      {(deepState === "missing" || deepState === "error") && (
        <div
          role="alert"
          className="dx-fade-in fixed inset-x-4 top-[calc(4.5rem_+_env(safe-area-inset-top))] z-[95] mx-auto max-w-md rounded-2xl bg-white p-4 text-center text-black shadow-xl"
        >
          <p className="text-[15px] font-bold">
            {deepState === "missing"
              ? "That post could not be found"
              : "That post could not be loaded"}
          </p>
          <p className="mt-1 text-sm leading-6 text-black/65">
            {deepState === "missing"
              ? "It may have been deleted, or the link is from an older version of Dixlen. Showing reels instead."
              : "Check your connection and try the link again, or keep watching reels."}
          </p>
          <div className="mt-3 flex justify-center gap-2">
            {deepState === "error" && (
              <button
                type="button"
                onClick={retryDeepLink}
                className="dx-btn dx-btn-primary min-h-11 px-5"
              >
                Retry
              </button>
            )}
            <button
              type="button"
              onClick={goToReels}
              className="dx-btn min-h-11 bg-black/10 px-5 font-semibold text-black"
            >
              Go to reels
            </button>
          </div>
        </div>
      )}

      {notice && (
        <p
          role="status"
          className="dx-fade-in fixed bottom-[calc(5rem_+_env(safe-area-inset-bottom))] left-1/2 z-[95] -translate-x-1/2 whitespace-nowrap rounded-full bg-white px-4 py-2 text-sm font-semibold text-black shadow-lg lg:bottom-8"
        >
          {notice}
        </p>
      )}

      {sheet && (
        <SheetShell
          reel={reel}
          kind={sheet}
          onClose={() => setSheet(null)}
          onDragChange={sheet === "comments" ? onCommentDrag : undefined}
        >
          {sheet === "comments" && (
            <>
              <h2 className="shrink-0 px-5 pb-1 pt-1 text-center text-[15px] font-bold">
                Comments
              </h2>
              <PostComments
                postId={reel.id}
                postAuthorUsername={reel.author.username}
                variant="sheet"
                initialCount={commentCounts[reel.id] ?? reel.commentCount}
                onCountChange={(count) => {
                  localEngagementAtRef.current.set(reel.id, Date.now());
                  setCommentCounts((prev) =>
                    prev[reel.id] === count
                      ? prev
                      : { ...prev, [reel.id]: count },
                  );
                }}
              />
            </>
          )}
          {sheet === "share" && (
            <ShareSheet
              reel={reel}
              onNotice={showNotice}
              reposted={reposted.has(reel.id)}
              isOwn={
                (realUser?.username ?? user?.username) ===
                reel.author.username
              }
              onRepost={() => repostReel(reel)}
              onReport={() => setSheet("report")}
              onNotInterested={() => dismissReel(reel)}
            />
          )}
          {sheet === "more" && (
            <MoreSheet
              canDelete={
                (realUser?.username ?? user?.username) ===
                reel.author.username
              }
              isVideo={activeIsVideo}
              noun={nounForKind(reel.kind)}
              onEditCaption={() => {
                setSheet(null);
                setEditingCaption(true);
              }}
              onDelete={() => void deleteReel(reel)}
              onPlayback={() => setSheet("playback")}
              onWhy={() => setSheet("why")}
              onInterested={() => {
                setSheet(null);
                showNotice("Thanks, we will show more like this");
                if (realUser) void setContentFeedback(reel.id, "interested").catch(() => {});
              }}
              onNotInterested={() => dismissReel(reel)}
              onReport={() => setSheet("report")}
            />
          )}
          {sheet === "playback" && (
            <PlaybackSheet
              playing={playing}
              muted={effectiveMuted}
              autoplayNext={autoplayNext}
              qualityPref={qualityPref}
              qualityStatus={activeQualityStatus}
              hasVariants={reel.mediaVariants.length > 0}
              onQualityPrefChange={changeQualityPref}
              onTogglePlaying={() => setPlaying((p) => !p)}
              onToggleMuted={toggleSound}
              onToggleAutoplay={() => setAutoplayNext((a) => !a)}
            />
          )}
          {sheet === "why" && (
            <div className="px-6 pb-8 pt-2">
              <h2 className="text-lg font-bold">
                Why you&apos;re seeing this {nounForKind(reel.kind)}
              </h2>
              <p className="mt-3 text-[15px] leading-6 text-white/75">
                These are the latest real reels on Dixlen, newest
                first. Nothing here is personalised yet.
              </p>
            </div>
          )}
          {sheet === "report" && (
            <div className="px-6 pb-8 pt-2">
              <h2 className="text-lg font-bold">
                Report this {nounForKind(reel.kind)}?
              </h2>
              <p className="mt-3 text-[15px] leading-6 text-white/75">
                This sends a real report about this {nounForKind(reel.kind)} to
                Dixlen moderation. The creator is not told who reported it.
              </p>
              <div className="mt-5 flex gap-3">
                <button
                  type="button"
                  onClick={() => setSheet(null)}
                  className="min-h-11 flex-1 rounded-full bg-white/10 px-4 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={reportBusy}
                  onClick={() => void reportReel(reel)}
                  className="min-h-11 flex-1 rounded-full bg-red-500 px-4 font-semibold text-white disabled:opacity-60"
                >
                  {reportBusy ? "Sending…" : "Report"}
                </button>
              </div>
            </div>
          )}
        </SheetShell>
      )}

      {editingCaption &&
        (realUser?.username ?? user?.username) === reel.author.username && (
        <EditCaptionDialog
          post={{ id: reel.id, caption: reel.caption }}
          onClose={() => setEditingCaption(false)}
          onSaved={(caption) => {
            setRealReels((prev) =>
              prev.map((r) => (r.id === reel.id ? { ...r, caption } : r)),
            );
            setDeepItem((prev) =>
              prev && prev.id === reel.id ? { ...prev, caption } : prev,
            );
            showNotice("Caption updated");
          }}
        />
      )}
    </div>
  );
}

function ReelVideo(props: {
  src: string;
  /** Original url: a variant that errors falls back to this
   *  (same position) instead of the error tile. */
  fallbackSrc?: string | null;
  poster?: string;
  caption?: string;
  isActive: boolean;
  isNext: boolean;
  preloadLevel: "auto" | "metadata" | "none";
  audio?: RealPost["audio"];
  onPlayingChange?: (playing: boolean) => void;
  playing: boolean;
  muted: boolean;
  loop: boolean;
  videoRef: (el: HTMLVideoElement | null) => void;
  onAutoplayBlocked: () => void;
  onTime: (t: number) => void;
  onDuration: (d: number) => void;
  onBuffered: (ratio: number) => void;
  onWaitingChange: (waiting: boolean) => void;
  /** Active+playing but waiting/stalled for >2.5s: Auto should
   *  step down (the stage/parent decide; manual ignores it). */
  onStall?: () => void;
  /** The chosen variant errored and the original took over. */
  onSourceFallback?: () => void;
  onEnded: () => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const wasActiveRef = useRef(false);
  // A dead media URL must never sit as a black stage: error state
  // with a retry that cache-busts and remounts the element.
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [buffering, setBuffering] = useState(false);
  // The url actually on the element. props.src changes (quality
  // switch, stall downgrade, manual pick) are applied through
  // state one render later so the effect below can capture the
  // playback position from the OLD source first -- setting the
  // src attribute directly resets currentTime to 0, and by the
  // time an effect ran after that commit the position was gone.
  const [displayedSrc, setDisplayedSrc] = useState(props.src);
  const displayedSrcRef = useRef(props.src);
  displayedSrcRef.current = displayedSrc;
  // True once the source has switched (quality/fallback/retry):
  // the #t=0.1 first-frame fragment below is only for the very
  // first source, and must never reappear afterwards -- toggling
  // it would change the src attribute and reload the video.
  const [hasSwitched, setHasSwitched] = useState(false);
  const prevSrcRef = useRef(props.src);
  // Position/intent to restore after a src switch: seek back to
  // `time` once metadata lands, keep playing iff it was playing,
  // keep the playback rate (long-press speed / hold-2x).
  const pendingResumeRef = useRef<{
    time: number;
    play: boolean;
    rate: number;
  } | null>(null);
  // A quality switch is in flight: the element's pause/timeupdate
  // -to-0 noise during the reload must not report "paused" (the
  // preload chain would flap) or rewind the progress bar.
  const switchingRef = useRef(false);
  const lastTimeRef = useRef(0);
  // props.src value whose variant already fell back to the
  // original, so a second error lands on the error tile.
  const fallbackForRef = useRef<string | null>(null);
  // Latest intent for event handlers (canplay etc.), which fire
  // outside the effect below.
  const intentRef = useRef(props);
  intentRef.current = props;
  const setWaiting = useCallback((waiting: boolean) => {
    setBuffering(waiting);
    intentRef.current.onWaitingChange(waiting);
  }, []);

  const captureResume = useCallback(() => {
    const video = ref.current;
    const time =
      video && Number.isFinite(video.currentTime) && video.currentTime > 0
        ? video.currentTime
        : lastTimeRef.current;
    pendingResumeRef.current = {
      time,
      play: intentRef.current.isActive && intentRef.current.playing,
      rate: video?.playbackRate ?? 1,
    };
    switchingRef.current = intentRef.current.isActive;
  }, []);

  // Apply a new chosen source (quality change). While active the
  // position/play intent is captured first and restored on the
  // new source; while inactive (the preloaded next reel) the new
  // source simply replaces the preload -- only the chosen quality
  // is ever fetched for it.
  useEffect(() => {
    if (prevSrcRef.current === props.src) return;
    prevSrcRef.current = props.src;
    fallbackForRef.current = null;
    if (props.src === displayedSrcRef.current) {
      // Already playing this url (a variant fell back to the
      // original and Original was then chosen): no reload, and
      // no pending resume to wait for an onPlaying that will
      // never refire.
      pendingResumeRef.current = null;
      switchingRef.current = false;
      setFailed(false);
      return;
    }
    if (intentRef.current.isActive) captureResume();
    else {
      pendingResumeRef.current = null;
      switchingRef.current = false;
      lastTimeRef.current = 0;
    }
    setFailed(false);
    setAttempt(0);
    setHasSwitched(true);
    setDisplayedSrc(props.src);
    if (intentRef.current.isActive && intentRef.current.playing)
      setWaiting(true);
  }, [props.src, captureResume, setWaiting]);

  // Stall downgrade: waiting/stalled for over 2.5s while this
  // reel should be playing asks Auto to step down one level; the
  // resulting src switch preserves position via captureResume.
  // Each step gets its own 2.5s grace (buffering/src change
  // re-arms the timer), so it walks down, never cascades.
  useEffect(() => {
    if (!props.isActive || !props.playing || !buffering || failed) return;
    const timer = window.setTimeout(() => {
      const video = ref.current;
      if (!video || video.ended) return;
      if (document.visibilityState === "hidden") return;
      // A wait that starts at the very end (loop wrap / advance)
      // is not a bandwidth stall.
      if (
        Number.isFinite(video.duration) &&
        video.duration > 0 &&
        video.duration - video.currentTime < 0.5
      )
        return;
      intentRef.current.onStall?.();
    }, 2_500);
    return () => window.clearTimeout(timer);
  }, [props.isActive, props.playing, buffering, displayedSrc, failed]);

  // Buffering timeout: a stall that never errors (dead Range
  // fetch, dropped connection) used to spin forever over black.
  // If playback has not advanced within 15s of becoming
  // active+playing (or of a retry), fall to the error tile with
  // its Retry instead. Pausing/inactivating cancels the timer.
  // Still-buffering at fire time also fails: after a quality
  // switch the resume seek alone counts as "advanced", so the
  // position check by itself would let a dead variant spin.
  useEffect(() => {
    if (!props.isActive || !props.playing || failed) return;
    const startAt = ref.current?.currentTime ?? 0;
    const timer = window.setTimeout(() => {
      const video = ref.current;
      if (!video) return;
      const advanced = Math.abs(video.currentTime - startAt) > 0.25;
      if ((buffering || !advanced) && video.readyState < 3) {
        switchingRef.current = false;
        pendingResumeRef.current = null;
        intentRef.current.onWaitingChange(false);
        setFailed(true);
      }
    }, 15_000);
    return () => window.clearTimeout(timer);
  }, [props.isActive, props.playing, displayedSrc, attempt, failed, buffering]);

  // Seek back to the captured position on the new source. Runs
  // on loadedmetadata (before first frame/play) and again from
  // attemptPlay/canplay in case metadata raced the switch.
  const applyPendingResume = useCallback(() => {
    const video = ref.current;
    const pending = pendingResumeRef.current;
    if (!video || !pending || video.readyState < 1) return;
    if (video.playbackRate !== pending.rate)
      video.playbackRate = pending.rate;
    const duration = video.duration;
    const target =
      Number.isFinite(duration) && duration > 0
        ? Math.min(pending.time, Math.max(0, duration - 0.05))
        : pending.time;
    if (Math.abs(video.currentTime - target) > 0.25) {
      try {
        video.currentTime = target;
      } catch {
        /* seek queues once metadata arrives; canplay retries */
      }
    }
  }, []);

  const attemptPlay = useCallback(() => {
    const video = ref.current;
    if (!video || !intentRef.current.playing || !intentRef.current.isActive)
      return;
    applyPendingResume();
    video.muted = intentRef.current.muted;
    const promise = video.play();
    if (promise) {
      promise.catch((err: unknown) => {
        const name = err instanceof DOMException ? err.name : "";
        if (name === "NotAllowedError" && !video.muted) {
          // Browser blocked unmuted autoplay: fall back to muted
          // playback right away and tell the page, which unmutes
          // on the first user interaction anywhere.
          video.muted = true;
          intentRef.current.onAutoplayBlocked();
          void video.play().catch(() => {});
        }
        // AbortError (a pause/seek interrupted play) and friends:
        // the canplay/loadeddata retry below restarts playback
        // instead of leaving a black rectangle.
      });
    }
  }, [applyPendingResume]);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    // Set the property directly: React's muted attribute does not
    // reliably update the element's muted state after mount.
    video.muted = props.muted || attached?.mode === "replace";
    video.volume = attached?.mode === "mix" ? 0.6 : 1;
    if (!props.isActive) {
      // Inactive: paused, muted (prop), and reset so it restarts
      // from 0 when it becomes active again.
      switchingRef.current = false;
      pendingResumeRef.current = null;
      lastTimeRef.current = 0;
      video.pause();
      try {
        if (video.currentTime !== 0) video.currentTime = 0;
      } catch {
        /* metadata not loaded yet; activation resets again */
      }
      wasActiveRef.current = false;
      return;
    }
    if (!wasActiveRef.current) {
      // Becoming active always restarts from the beginning.
      try {
        video.currentTime = 0;
      } catch {
        /* seek queues once metadata arrives */
      }
      lastTimeRef.current = 0;
      wasActiveRef.current = true;
    }
    // Metadata may have loaded while inactive (no event refires):
    // report the real duration for the progress bar on activation.
    if (Number.isFinite(video.duration) && video.duration > 0) {
      props.onDuration(video.duration);
    }
    // Active with nothing buffered yet (first play, or a quality
    // switch): report waiting so the spinner shows and the 2.5s
    // stall timer is armed even if no `waiting` event fires.
    if (props.playing && video.paused && video.readyState < 3)
      setWaiting(true);
    if (props.playing) attemptPlay();
    else video.pause();
    // displayedSrc: re-assert play/pause intent on the element
    // after a quality switch commits the new source. wasActiveRef
    // is already true then, so this never rewinds to 0.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.isActive, props.playing, props.muted, displayedSrc, attemptPlay, setWaiting]);

  // With a server poster_url the <video poster> paints instantly;
  // without one the #t=0.1 media fragment makes browsers paint the
  // first frame before playback (Safari shows black otherwise).
  // The fragment is only for a from-0 start: after a quality
  // switch it would fight the resume seek, so switched sources
  // never carry it (see hasSwitched).
  const retrySrc = mediaRetryUrl(displayedSrc, attempt);
  const srcWithFirstFrame =
    !props.poster &&
    !hasSwitched &&
    retrySrc.startsWith("http") &&
    !retrySrc.includes("#")
      ? `${retrySrc}#t=0.1`
      : retrySrc;
  const attached = props.audio && props.audio.mode !== "original" ? props.audio : null;
  const syncAudio = (play: boolean) => {
    const a = audioRef.current; const v = ref.current;
    if (!a || !attached) return;
    a.muted = props.muted;
    a.volume = Math.min(1, Math.max(0, (attached.volume ?? 100) / 100));
    if (v && Math.abs(a.currentTime - v.currentTime) > 0.4) {
      try { a.currentTime = v.currentTime % (a.duration || v.currentTime || 1); } catch {}
    }
    if (play && props.isActive) void a.play().catch(() => {});
    else a.pause();
  };
  if (failed) {
    return (
      <MediaErrorState
        kind="video"
        caption={props.caption}
        message="This video could not be played. It may have been removed, or your connection dropped."
        className="h-full w-full"
        onRetry={() => {
          // Retry resumes where playback died, not from 0.
          captureResume();
          setHasSwitched(true);
          setAttempt((n) => n + 1);
          setFailed(false);
        }}
      />
    );
  }
  return (
    <>
    {attached?.media_url && props.isActive && (
      <audio ref={audioRef} src={attached.media_url} loop preload="auto" />
    )}
    <video
      key={attempt}
      ref={(el) => {
        ref.current = el;
        props.videoRef(el);
      }}
      src={srcWithFirstFrame}
      poster={props.poster}
      muted={props.muted}
      loop={props.loop}
      playsInline
      autoPlay={props.playing && props.isActive}
      preload={props.preloadLevel}
      controlsList="nodownload"
      draggable={false}
      onContextMenu={(e) => e.preventDefault()}
      onLoadedMetadata={(e) => {
        const d = e.currentTarget.duration;
        if (Number.isFinite(d) && d > 0) props.onDuration(d);
        applyPendingResume();
      }}
      onLoadedData={attemptPlay}
      onCanPlay={() => {
        applyPendingResume();
        // A switch made while paused is complete once the seek
        // lands; don't leave a pending resume suppressing
        // timeupdates from a later scrub.
        if (!intentRef.current.playing) {
          pendingResumeRef.current = null;
          switchingRef.current = false;
        }
        setWaiting(false);
        attemptPlay();
      }}
      onProgress={(e) => {
        const v = e.currentTarget;
        if (v.duration > 0 && v.buffered.length > 0) {
          props.onBuffered(
            Math.min(1, v.buffered.end(v.buffered.length - 1) / v.duration),
          );
        }
      }}
      onWaiting={() => setWaiting(true)}
      onStalled={() => setWaiting(true)}
      onPlaying={() => {
        // Playback (re)started on the current source: the switch
        // is complete and its captured position is live.
        switchingRef.current = false;
        pendingResumeRef.current = null;
        setWaiting(false);
        props.onPlayingChange?.(true);
        syncAudio(true);
      }}
      onPause={() => {
        // The element pauses itself while a new source loads;
        // that is not the user pausing and must not flap the
        // preload chain or the attached audio.
        if (switchingRef.current) return;
        setWaiting(false);
        props.onPlayingChange?.(false);
        syncAudio(false);
      }}
      onCanPlayThrough={() => setWaiting(false)}
      onTimeUpdate={(e) => {
        const t = e.currentTarget.currentTime;
        const pending = pendingResumeRef.current;
        // Suppress the new source's from-0 timeupdates until the
        // resume seek lands, so progress never rewinds on switch.
        if (pending && t < pending.time - 1) return;
        lastTimeRef.current = t;
        if (props.isActive) props.onTime(t);
      }}
      onEnded={props.onEnded}
      onError={(e) => {
        // MEDIA_ERR_ABORTED (1) is a pause/seek/src-switch
        // interrupting a load, not a dead file.
        if (e.currentTarget.error?.code === 1) return;
        // A variant that errors (missing transcode, bad Range)
        // falls back to the original at the same position
        // instead of the error tile; only if the original also
        // errors is the reel actually unplayable.
        const fallback = intentRef.current.fallbackSrc;
        if (
          fallback &&
          displayedSrc !== fallback &&
          fallbackForRef.current !== intentRef.current.src
        ) {
          fallbackForRef.current = intentRef.current.src;
          if (intentRef.current.isActive) captureResume();
          setHasSwitched(true);
          setDisplayedSrc(fallback);
          intentRef.current.onSourceFallback?.();
          if (intentRef.current.isActive && intentRef.current.playing)
            setWaiting(true);
          return;
        }
        switchingRef.current = false;
        pendingResumeRef.current = null;
        setWaiting(false);
        setFailed(true);
      }}
      className="h-full w-full select-none bg-gradient-to-br from-vk-violet to-neutral-900 object-cover [-webkit-touch-callout:none]"
    />
    </>
  );
}

const ReelStage = memo(function ReelStage(props: {
  reel: ReelItem;
  muted: boolean;
  soundBlocked: boolean;
  loop: boolean;
  onToggleSound: () => void;
  onAutoplayBlocked: () => void;
  onVideoEnded: () => void;
  index: number;
  isActive: boolean;
  isNext: boolean;
  /** Only nearby stages mount a <video>; far ones show the poster. */
  mountMedia: boolean;
  preloadLevel: "auto" | "metadata" | "none";
  onPlayingChange: (playing: boolean) => void;
  onBufferedChange: (ratio: number) => void;
  playing: boolean;
  burst: number;
  liked: boolean;
  myReaction: ReactionKey | null;
  reactionTotal: number;
  onReact: (reaction: ReactionKey) => void;
  saved: boolean;
  following: boolean;
  /** Server follow state for this author has landed (button live). */
  followKnown: boolean;
  followBusy: boolean;
  isOwn: boolean;
  commentCount: number;
  sectionRef: (el: HTMLElement | null) => void;
  /** Clear display: rail, caption and scrub bar hidden. */
  clearDisplay: boolean;
  /** Comments sheet open on this reel: the same video shrinks up. */
  commentsOpen: boolean;
  /** 0 = full-screen video, 1 = shrunk above the comments sheet. */
  commentProgress: number;
  commentDragging: boolean;
  onToggleClearDisplay: () => void;
  /** Auto-scroll: advance to the next reel when this one ends. */
  autoScroll: boolean;
  onToggleAutoScroll: () => void;
  onLongPressMenuChange: (open: boolean) => void;
  /** Adaptive quality: persisted preference + Auto's current
   *  level, and the reports this stage makes back to the page. */
  qualityPref: QualityPref;
  autoQuality: QualityLevel;
  onQualityPrefChange: (pref: QualityPref) => void;
  onQualityStall: (applied: QualityLevel) => void;
  onQualityUpgradeEligible: (applied: QualityLevel) => void;
  onActiveQualityChange: (status: string) => void;
  onNotice: (text: string) => void;
  onMediaTap: () => void;
  onLike: () => void;
  onGoldLike: () => void;
  onComment: () => void;
  onShare: () => void;
  onNotInterested: () => void;
  onDontRecommendCreator: () => void;
  onReport: () => void;
  reposted: boolean;
  onSave: () => void;
  onMore: () => void;
  onFollow: () => void;
}) {
  const { reel } = props;
  const isVideo = isVideoItem(reel);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [quickShareOpen, setQuickShareOpen] = useState(false);
  const [quickShare, setQuickShare] = useState<Contact[]>([]);
  const [quickShareLoading, setQuickShareLoading] = useState(false);
  const [quickShareSelected, setQuickShareSelected] = useState<string | null>(null);
  const quickShareBarRef = useRef<HTMLDivElement>(null);
  const quickShareSelectedRef = useRef<string | null>(null);
  const quickShareGestureRef = useRef({ id: 0, active: false, x: 0, y: 0 });
  // Gold like: long-press turns the heart gold with a sparkle
  // burst (persisted per reel). The reaction that existed before
  // gold is remembered, so tapping the gold heart only removes
  // the gold and restores that earlier state. Holding gold again
  // does nothing -- no Repost pill on the heart any more.
  const [goldLike, setGoldLike] = useState(false);
  const [goldBurst, setGoldBurst] = useState(0);
  const goldPriorRef = useRef<ReactionKey | null | "unknown">("unknown");
  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem("dixlen:gold-likes-v2") || "{}") as Record<string, ReactionKey | null>;
      if (Object.prototype.hasOwnProperty.call(stored, reel.id)) {
        setGoldLike(true);
        goldPriorRef.current = stored[reel.id] ?? null;
        return;
      }
      // Migrate the first gold-like format (a bare id list): the
      // earlier reaction is unknown, so tapping gold will simply
      // remove the gold and keep the current like.
      const ids = JSON.parse(localStorage.getItem("dixlen:gold-likes") || "[]") as string[];
      setGoldLike(ids.includes(reel.id));
      goldPriorRef.current = "unknown";
    } catch {
      setGoldLike(false);
      goldPriorRef.current = "unknown";
    }
  }, [reel.id]);
  const persistGold = (on: boolean, prior?: ReactionKey | null) => {
    setGoldLike(on);
    if (on) goldPriorRef.current = prior ?? null;
    try {
      const stored = JSON.parse(localStorage.getItem("dixlen:gold-likes-v2") || "{}") as Record<string, ReactionKey | null>;
      if (on) stored[reel.id] = prior ?? null;
      else delete stored[reel.id];
      localStorage.setItem("dixlen:gold-likes-v2", JSON.stringify(stored));
      const ids = JSON.parse(localStorage.getItem("dixlen:gold-likes") || "[]") as string[];
      localStorage.setItem("dixlen:gold-likes", JSON.stringify(ids.filter((id) => id !== reel.id)));
    } catch { /* private mode: gold stays for this session */ }
  };
  const selectQuickShareAt = useCallback((x: number, y: number) => {
    const bar = quickShareBarRef.current;
    let found: string | null = null;
    if (bar) {
      for (const el of Array.from(bar.querySelectorAll<HTMLElement>("[data-quick-share-username]"))) {
        const r = el.getBoundingClientRect();
        if (x >= r.left - 8 && x <= r.right + 8 && y >= r.top - 14 && y <= r.bottom + 14) {
          found = el.dataset.quickShareUsername ?? null;
          break;
        }
      }
    }
    quickShareSelectedRef.current = found;
    setQuickShareSelected(found);
  }, []);
  const sendQuickShare = useCallback(async (person: Contact) => {
    try {
      // Contacts already carry their DM id: send straight there
      // instead of a second create-DM round trip that could fail.
      const cid = person.conversation_id || await createDm(person.username);
      await sendPostShare(cid, reel.id);
      try {
        const prev = JSON.parse(localStorage.getItem("dixlen:reel-share-recent") || "[]") as string[];
        localStorage.setItem("dixlen:reel-share-recent", JSON.stringify([person.username, ...prev.filter((u) => u !== person.username)].slice(0, 12)));
      } catch { /* recents are best-effort */ }
      props.onNotice(`Sent to @${person.username}`);
    } catch (err) {
      props.onNotice(err instanceof Error ? err.message : `Could not send to @${person.username}`);
    }
  }, [props, reel.id]);
  const [pickerKeyboard, setPickerKeyboard] = useState(false);
  const [captionOpen, setCaptionOpen] = useState(false);
  // Unfollow needs its inline confirm (audit-6): tapping Following
  // asks first, never unfollows on the spot. Scrolling away or
  // landing back on Follow closes the question.
  const [confirmingUnfollow, setConfirmingUnfollow] = useState(false);
  useEffect(() => {
    if (!props.isActive || !props.following)
      // eslint-disable-next-line react-hooks/set-state-in-effect -- closing a stale confirm when the reel scrolls away
      setConfirmingUnfollow(false);
  }, [props.isActive, props.following]);
  // Long-press pins the picker (touch): it stays until a choice,
  // an outside tap, Escape, or its close button. Only a
  // hover-opened picker closes on mouse-leave (desktop).
  const pickerPinnedRef = useRef(false);
  const pickerWrapRef = useRef<HTMLDivElement>(null);
  const closePicker = useCallback(() => {
    pickerPinnedRef.current = false;
    setPickerKeyboard(false);
    setPickerOpen(false);
  }, []);
  // Reaction picker keyboard: focus in only when opened with
  // ArrowDown/Up on Like; arrows move, Escape/Tab close and
  // return focus to Like. Hover/long-press never steal focus.
  const pickerPanelRef = useOverlayFocus(pickerOpen, closePicker, {
    mode: "menu",
    autoFocus: pickerKeyboard,
  });
  useEffect(() => {
    if (!pickerOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (
        pickerWrapRef.current &&
        !pickerWrapRef.current.contains(event.target as Node)
      ) {
        closePicker();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [pickerOpen, closePicker]);
  const myReactionMeta = REEL_REACTIONS.find(
    (r) => r.key === props.myReaction,
  );
  // Playback upgrade (Martin, 2026-12-13): progressive streaming
  // state, draggable scrub bar, hold-right-side 2x speed.
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const [bufferedRatio, setBufferedRatio] = useState(0);
  const [waiting, setWaiting] = useState(false);
  const [posterFailed, setPosterFailed] = useState(false);
  useEffect(() => {
    setPosterFailed(false);
  }, [reel.id, reel.posterUrl, reel.image]);
  const [duration, setDuration] = useState(0);
  // Local progress: timeupdate updates only this stage.
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!props.isActive) setElapsed(0);
  }, [props.isActive, reel.id]);
  const [scrubRatio, setScrubRatio] = useState<number | null>(null);
  const [speed2x, setSpeed2x] = useState(false);
  // Long-press menu playback speed (0.5x-2x). The hold-right-side
  // 2x is temporary on top of it: releasing restores this speed,
  // not always 1x.
  const [speed, setSpeed] = useState(1);
  const speedRef = useRef(1);
  speedRef.current = speed;
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuSection, setMenuSection] = useState<"description" | "captions" | "audio" | null>(null);
  // Adaptive quality for THIS reel. `desiredLevel` is what the
  // preference/Auto currently wants; `appliedLevel` is what this
  // stage actually loads. They differ only while this reel is
  // active and Auto wants to go UP: upgrades apply to following
  // reels (their preload fetches the new level) and never
  // re-buffer the reel being watched. Downgrades (stall, worse
  // connection) and any manual preference change apply at once,
  // preserving position in ReelVideo. Inactive stages always
  // follow desired, so the preloaded next reel only ever fetches
  // the currently chosen quality.
  const desiredLevel: QualityLevel =
    props.qualityPref === "auto" ? props.autoQuality : props.qualityPref;
  const [appliedLevel, setAppliedLevel] = useState<QualityLevel>(desiredLevel);
  const prevQualityPrefRef = useRef(props.qualityPref);
  useEffect(() => {
    const prefChanged = prevQualityPrefRef.current !== props.qualityPref;
    prevQualityPrefRef.current = props.qualityPref;
    if (
      !props.isActive ||
      prefChanged ||
      props.qualityPref !== "auto" ||
      qualityRank(desiredLevel) < qualityRank(appliedLevel)
    ) {
      setAppliedLevel(desiredLevel);
    }
  }, [desiredLevel, appliedLevel, props.isActive, props.qualityPref]);
  // The one source this stage loads: a variant at the applied
  // level, or the original for old variant-less reels.
  const chosenSource = isVideo
    ? pickQualitySource(reel.mediaVariants, reel.mediaUrl, appliedLevel)
    : null;
  const chosenUrl = chosenSource?.url ?? null;
  // The chosen variant errored and ReelVideo fell back to the
  // original: the status label must say so, not claim 360p.
  const [sourceFellBack, setSourceFellBack] = useState(false);
  useEffect(() => {
    setSourceFellBack(false);
  }, [reel.id, chosenUrl]);
  const qualityStatus = chosenSource
    ? formatQualityStatus(
        props.qualityPref,
        sourceFellBack
          ? { level: "original" as QualityLevel, label: "Original" }
          : chosenSource,
      )
    : "";
  const { onActiveQualityChange } = props;
  useEffect(() => {
    if (props.isActive && qualityStatus)
      onActiveQualityChange(qualityStatus);
  }, [props.isActive, qualityStatus, onActiveQualityChange]);
  // A source switch invalidates the buffered ratio: the preload
  // chain must not treat the old quality's buffer as the new
  // one's when deciding to preload the reel after next.
  // (Via ref: the page passes an inline callback, and depending
  // on its identity would reset the ratio on every page render.)
  const onBufferedChangeRef = useRef(props.onBufferedChange);
  onBufferedChangeRef.current = props.onBufferedChange;
  useEffect(() => {
    setBufferedRatio(0);
    onBufferedChangeRef.current(0);
  }, [chosenUrl]);
  // Sustained fast buffering earns an upgrade for following
  // reels: playing with no waiting and a deep buffer ahead (8s+,
  // or essentially the whole reel) continuously for 10s. Any
  // stall/pause/scroll-away resets the clock. The page applies
  // cooldowns and the connection ceiling.
  const bufferedAhead =
    duration > 0 ? bufferedRatio * duration - elapsed : 0;
  const healthyBuffer =
    props.isActive &&
    props.playing &&
    !waiting &&
    duration > 0 &&
    (bufferedAhead >= 8 || bufferedRatio >= 0.95);
  const { onQualityUpgradeEligible } = props;
  useEffect(() => {
    if (!healthyBuffer || props.qualityPref !== "auto") return;
    const timer = window.setTimeout(
      () => onQualityUpgradeEligible(appliedLevel),
      10_000,
    );
    return () => window.clearTimeout(timer);
  }, [
    healthyBuffer,
    props.qualityPref,
    appliedLevel,
    onQualityUpgradeEligible,
  ]);
  const holdTimerRef = useRef<number | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const holdStartRef = useRef<{ x: number; y: number } | null>(null);
  const suppressTapRef = useRef(false);
  const endHold = useCallback(() => {
    if (holdTimerRef.current) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    holdStartRef.current = null;
    if (videoElRef.current)
      videoElRef.current.playbackRate = speedRef.current;
    setSpeed2x(false);
  }, []);
  useEffect(() => {
    if (!props.isActive) {
      endHold();
      setScrubRatio(null);
      setWaiting(false);
      setMenuOpen(false);
    }
  }, [props.isActive, endHold]);
  // Apply the chosen speed whenever it changes or this reel
  // becomes active (activation restarts the element).
  useEffect(() => {
    if (props.isActive && videoElRef.current && !speed2x)
      videoElRef.current.playbackRate = speed;
  }, [speed, props.isActive, speed2x]);
  const { onLongPressMenuChange } = props;
  useEffect(() => {
    if (props.isActive) onLongPressMenuChange(menuOpen);
  }, [menuOpen, props.isActive, onLongPressMenuChange]);
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menuOpen]);
  const pipSupported =
    typeof document !== "undefined" &&
    (document.pictureInPictureEnabled ||
      typeof (
        videoElRef.current as
          | (HTMLVideoElement & {
              webkitSupportsPresentationMode?: (mode: string) => boolean;
            })
          | null
      )?.webkitSupportsPresentationMode === "function");
  const togglePictureInPicture = async () => {
    const video = videoElRef.current as
      | (HTMLVideoElement & {
          webkitSetPresentationMode?: (mode: string) => void;
          webkitPresentationMode?: string;
        })
      | null;
    if (!video) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (typeof video.requestPictureInPicture === "function") {
        await video.requestPictureInPicture();
      } else if (video.webkitSetPresentationMode) {
        video.webkitSetPresentationMode(
          video.webkitPresentationMode === "picture-in-picture"
            ? "inline"
            : "picture-in-picture",
        );
      } else {
        props.onNotice("Picture in picture is not available here");
        return;
      }
      setMenuOpen(false);
    } catch {
      props.onNotice("Picture in picture could not start");
    }
  };
  const seekToRatio = useCallback(
    (ratio: number) => {
      const v = videoElRef.current;
      const d = duration || v?.duration || 0;
      if (!v || !Number.isFinite(d) || d <= 0) return;
      const t = Math.min(d - 0.05, Math.max(0, ratio * d));
      try {
        v.currentTime = t;
      } catch {
        /* metadata pending */
      }
      setElapsed(t);
    },
    [duration],
  );
  const fmtTime = (sec: number) => {
    const t = Math.max(0, Math.floor(sec));
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
  };
  const shownRatio =
    scrubRatio ??
    (duration > 0 ? Math.min(1, Math.max(0, elapsed / duration)) : 0);
  return (
    <section
      ref={props.sectionRef}
      data-index={props.index}
      aria-label={`Reel by ${reel.author.username}`}
      className="flex h-full snap-start snap-always items-center justify-center bg-white dark:bg-black"
      style={{ scrollSnapAlign: "start", scrollSnapStop: "always" }}
    >
      <div
        className="relative h-full w-full overflow-hidden bg-neutral-900 lg:aspect-[9/16] lg:h-[min(100dvh,820px)] lg:w-auto lg:max-w-[calc(100vw_-_8rem)] lg:rounded-2xl xl:max-w-[calc(100vw_-_18rem)]"
        style={(() => {
          const p = props.commentProgress;
          if (p === 0) return { transition: "width .48s cubic-bezier(.32,.72,0,1), height .48s cubic-bezier(.32,.72,0,1), transform .48s cubic-bezier(.32,.72,0,1), border-radius .48s cubic-bezier(.32,.72,0,1)" };
          return {
            width: `calc(100% - ${p} * (100% - min(64vw, 340px)))`,
            height: `calc(100% - ${p} * (100% - 32dvh))`,
            borderRadius: 22 * Math.min(1, p),
            transform: `translateY(${-27 * p}dvh)`,
            transition: props.commentDragging
              ? "none"
              : "width .48s cubic-bezier(.32,.72,0,1), height .48s cubic-bezier(.32,.72,0,1), transform .48s cubic-bezier(.32,.72,0,1), border-radius .48s cubic-bezier(.32,.72,0,1)",
          };
        })()}
      >
        <button
          type="button"
          aria-label={
            isVideo
              ? props.playing
                ? "Pause reel. Long-press for playback options"
                : "Play reel. Long-press for playback options"
              : `Post by ${reel.author.username}. Double-tap to like`
          }
          onClick={() => {
            if (suppressTapRef.current) {
              suppressTapRef.current = false;
              return;
            }
            props.onMediaTap();
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            // Desktop right-click opens the same menu as a
            // long-press (TikTok pattern).
            if (isVideo && props.isActive) setMenuOpen(true);
          }}
          onPointerDown={(e) => {
            if (!isVideo || !props.isActive || !e.isPrimary || e.button > 0)
              return;
            const rect = e.currentTarget.getBoundingClientRect();
            holdStartRef.current = { x: e.clientX, y: e.clientY };
            // Hold on the right side = 2x while held (Instagram);
            // long-press anywhere else opens the playback menu
            // (speed, clear display, auto-scroll, PiP).
            if (e.clientX - rect.left >= rect.width * 0.55) {
              if (holdTimerRef.current)
                window.clearTimeout(holdTimerRef.current);
              holdTimerRef.current = window.setTimeout(() => {
                holdTimerRef.current = null;
                suppressTapRef.current = true;
                if (videoElRef.current)
                  videoElRef.current.playbackRate = 2;
                setSpeed2x(true);
              }, 350);
            } else {
              if (longPressTimerRef.current)
                window.clearTimeout(longPressTimerRef.current);
              longPressTimerRef.current = window.setTimeout(() => {
                longPressTimerRef.current = null;
                suppressTapRef.current = true;
                navigator.vibrate?.(10);
                setMenuOpen(true);
              }, 500);
            }
          }}
          onPointerMove={(e) => {
            const start = holdStartRef.current;
            if (
              start &&
              !speed2x &&
              (Math.abs(e.clientX - start.x) > 14 ||
                Math.abs(e.clientY - start.y) > 14)
            ) {
              // A swipe starting on the reel must not open the
              // menu or engage 2x mid-scroll.
              endHold();
            }
          }}
          onPointerUp={endHold}
          onPointerCancel={endHold}
          onPointerLeave={(e) => {
            if (e.pointerType === "mouse") endHold();
          }}
          className="absolute inset-0 h-full w-full cursor-pointer touch-pan-y select-none [-webkit-touch-callout:none]"
        >
          {isVideo && chosenUrl && !props.mountMedia ? (
            // Far from the active reel: poster/placeholder only, no
            // mounted <video> (unbounded videos in the DOM was the
            // old behaviour). The stage height is unchanged.
            (reel.posterUrl || (reel.image && reel.image !== reel.mediaUrl)) &&
            !posterFailed ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={assetUrl(reel.posterUrl ?? reel.image)}
                alt=""
                aria-hidden="true"
                loading="lazy"
                onError={() => setPosterFailed(true)}
                className="h-full w-full bg-gradient-to-br from-vk-violet to-neutral-900 object-cover"
              />
            ) : (
              // No poster (or it 404s): caption tile, never a
              // silent black thumb.
              <span
                className="flex h-full w-full flex-col items-center justify-center gap-3 bg-gradient-to-br from-vk-violet to-neutral-900 px-8 text-center text-white"
                aria-hidden="true"
              >
                <IconPlayCircle className="h-14 w-14 opacity-90" />
                {reel.caption && (
                  <span className="line-clamp-3 max-w-xs break-words text-sm font-semibold leading-6">
                    {reel.caption}
                  </span>
                )}
                <span className="text-xs font-medium text-white/75">
                  @{reel.author.username}
                </span>
              </span>
            )
          ) : isVideo && chosenUrl ? (
            <ReelVideo
              src={chosenUrl}
              fallbackSrc={reel.mediaUrl}
              onStall={() => props.onQualityStall(appliedLevel)}
              onSourceFallback={() => setSourceFellBack(true)}
              caption={reel.caption}
              poster={
                reel.posterUrl
                  ? assetUrl(reel.posterUrl)
                  : reel.image && reel.image !== reel.mediaUrl
                    ? assetUrl(reel.image)
                    : undefined
              }
              isActive={props.isActive}
              isNext={props.isNext}
              preloadLevel={props.preloadLevel}
              audio={reel.audio}
              onPlayingChange={props.onPlayingChange}
              videoRef={(el) => {
                videoElRef.current = el;
              }}
              onBuffered={(r) => { setBufferedRatio(r); props.onBufferedChange(r); }}
              onWaitingChange={setWaiting}
              playing={props.playing && props.isActive}
              muted={props.muted}
              loop={props.loop}
              onAutoplayBlocked={props.onAutoplayBlocked}
              onTime={setElapsed}
              onDuration={setDuration}
              onEnded={props.onVideoEnded}
            />
          ) : reel.image ? (
            <SafeImage
              src={assetUrl(reel.image)}
              alt={`Post by @${reel.author.username}${reel.caption ? `: ${reel.caption}` : ""}`}
              caption={reel.caption}
              loading="eager"
              className="h-full w-full object-cover"
            />
          ) : (
            <span className="flex h-full w-full items-center justify-center bg-vk-violet px-8 text-center text-xl font-bold text-white">
              {reel.caption}
            </span>
          )}
          {/* Legibility gradients only — never a flat black overlay
              hiding the video itself. */}
          <span
            className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/45 to-transparent"
            aria-hidden="true"
          />
          <span
            className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-black/55 to-transparent"
            aria-hidden="true"
          />
          {reel.headline && (
            <span className="absolute inset-x-8 top-[16%] text-center text-[28px] font-extrabold leading-tight text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.55)]">
              {reel.headline}
            </span>
          )}
          {isVideo && props.isActive && waiting && props.playing && (
            <span
              className="absolute left-1/2 top-1/2 h-12 w-12 -translate-x-1/2 -translate-y-1/2 animate-spin rounded-full border-[3px] border-white/30 border-t-white"
              role="status"
              aria-label="Buffering"
            />
          )}
          {isVideo && props.isActive && speed2x && (
            <span className="absolute left-1/2 top-[18%] -translate-x-1/2 rounded-full bg-black/55 px-3 py-1 text-sm font-bold text-white">
              2×
            </span>
          )}
          {isVideo && !props.playing && props.isActive && (
            <span className="absolute left-1/2 top-1/2 flex h-20 w-20 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white">
              <IconPlayCircle className="h-12 w-12" />
            </span>
          )}
          {props.burst > 0 && (
            <span
              key={props.burst}
              className="dx-heart-burst absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-white drop-shadow-[0_4px_18px_rgba(0,0,0,0.5)]"
              aria-hidden="true"
            >
              <IconIgHeart filled className="h-28 w-28" />
            </span>
          )}
        </button>

        {/* Sound toggle lives above the center play icon and only
            shows while paused (Martin screenshot, 2026-12-13);
            no standalone sound button during playback. */}
        {props.isActive && isVideo && !props.playing && !props.clearDisplay && (
          <button
            type="button"
            data-reels-sound-toggle
            onClick={props.onToggleSound}
            aria-label={props.muted ? "Unmute reel" : "Mute reel"}
            aria-pressed={!props.muted}
            className="absolute left-1/2 top-1/2 z-20 flex h-11 w-11 -translate-x-1/2 -translate-y-[calc(50%_+_4.25rem)] items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm transition-transform active:scale-95"
          >
            <IconVolume muted={props.muted} className="h-6 w-6" />
          </button>
        )}

        {/* Right action rail (TikTok pattern): author avatar with
            follow badge, then heart / comment / save / share with
            compact counts, more at the bottom. Repost lives in
            the share sheet. */}
        <div
          style={{ opacity: props.commentsOpen ? 0 : 1, pointerEvents: props.commentsOpen ? "none" : undefined, transition: "opacity .3s ease" }}
          className={`absolute bottom-9 right-2 z-10 flex-col items-center gap-[var(--dixlen-component-reels-rail-gap)] ${
            props.clearDisplay ? "hidden" : "flex"
          }`}
        >
          <div
            className="relative"
            ref={pickerWrapRef}
            onMouseEnter={() => {
              if (
                !pickerPinnedRef.current &&
                window.matchMedia("(hover: hover)").matches
              ) {
                setPickerOpen(true);
              }
            }}
            onMouseLeave={() => {
              if (
                !pickerPinnedRef.current &&
                window.matchMedia("(hover: hover)").matches
              ) {
                setPickerOpen(false);
              }
            }}
          >
            {pickerOpen && (
              <div
                ref={pickerPanelRef}
                role="menu"
                aria-label="Choose a reaction"
                className="absolute bottom-full right-0 z-20 mb-2 flex gap-0.5 rounded-full bg-black/70 p-1 backdrop-blur-sm"
              >
                {REEL_REACTIONS.map((r) => (
                  <button
                    key={r.key}
                    type="button"
                    role="menuitemradio"
                    aria-checked={props.myReaction === r.key}
                    aria-label={r.label}
                    title={r.label}
                    onClick={() => {
                      closePicker();
                      props.onReact(r.key);
                    }}
                    className={`flex h-11 w-11 items-center justify-center rounded-full text-xl transition-transform hover:scale-110 ${
                      props.myReaction === r.key
                        ? "bg-white/20 ring-2 ring-white"
                        : ""
                    }`}
                  >
                    {r.emoji}
                  </button>
                ))}
                <button
                  type="button"
                  aria-label="Close reactions"
                  title="Close"
                  onClick={closePicker}
                  className="flex h-11 w-11 items-center justify-center rounded-full text-white/85 transition-colors hover:bg-white/15"
                >
                  <IconX className="h-5 w-5" />
                </button>
              </div>
            )}
            <RailAction
              label={
                goldLike
                  ? `Gold like, ${fmt(props.reactionTotal)}. Tap to remove the gold`
                  : myReactionMeta
                    ? `Your reaction is ${myReactionMeta.label}, ${fmt(props.reactionTotal)}. Tap to remove, long-press for a gold like`
                    : `Like, ${fmt(props.reactionTotal)}. Long-press for a gold like`
              }
              count={fmt(props.reactionTotal)}
              onClick={() => {
                if (!goldLike) {
                  props.onLike();
                  return;
                }
                // Tap on gold: only the gold goes away. Restore
                // whatever reaction was there before it -- no
                // reaction, the plain like, or another reaction.
                const prior = goldPriorRef.current;
                persistGold(false);
                if (prior === null) props.onLike();
                else if (prior !== "unknown" && prior !== "like") props.onReact(prior);
              }}
              expanded={pickerOpen}
              onLongPress={() => {
                if (goldLike) return;
                persistGold(true, props.myReaction ?? null);
                setGoldBurst((n) => n + 1);
                props.onGoldLike();
                navigator.vibrate?.(18);
              }}
              onKeyboardOpen={() => {
                pickerPinnedRef.current = true;
                setPickerKeyboard(true);
                setPickerOpen(true);
              }}
            >
              <span className="relative flex items-center justify-center">
                {goldBurst > 0 && (
                  <span key={goldBurst} aria-hidden="true" className="pointer-events-none absolute inset-0">
                    {Array.from({ length: 10 }).map((_, i) => (
                      <span key={i} className="dx-gold-spark" style={{ ["--a" as string]: `${i * 36}deg`, animationDelay: `${(i % 3) * 35}ms` }} />
                    ))}
                  </span>
                )}
                {myReactionMeta && myReactionMeta.key !== "like" && !goldLike ? (
                  <span aria-hidden="true" className="flex h-[var(--dixlen-component-reels-rail-icon)] w-[var(--dixlen-component-reels-rail-icon)] items-center justify-center text-[var(--dixlen-component-reels-rail-icon)] leading-none">
                    {myReactionMeta.emoji}
                  </span>
                ) : (
                  <IconTkHeart
                    className={"h-[var(--dixlen-component-reels-rail-icon)] w-[var(--dixlen-component-reels-rail-icon)] " + (goldLike ? (goldBurst > 0 ? "dx-gold-heart " : "") + "text-[#f5b301] drop-shadow-[0_0_10px_rgba(245,179,1,0.75)]" : props.liked ? "text-[#fe2c55]" : "text-white")}
                  />
                )}
              </span>
            </RailAction>
          </div>
          <RailAction
            label={`Comments, ${countNoun(props.commentCount, "comment")}`}
            count={fmt(props.commentCount)}
            onClick={props.onComment}
          >
            <IconTkComment className="h-[var(--dixlen-component-reels-rail-icon)] w-[var(--dixlen-component-reels-rail-icon)] text-white" />
          </RailAction>
          <RailAction
            label={`Save, ${countNoun(reel.saves + (props.saved ? 1 : 0), "save")}`}
            count={fmt(reel.saves + (props.saved ? 1 : 0))}
            onClick={props.onSave}
          >
            <IconTkBookmark className={`h-[var(--dixlen-component-reels-rail-icon)] w-[var(--dixlen-component-reels-rail-icon)] ${props.saved ? "text-[#face15]" : "text-white"}`} />
          </RailAction>
          <div className="relative">
          {quickShareOpen && (
            <div ref={quickShareBarRef} aria-hidden="true"
              className="dx-sheet-up pointer-events-none absolute bottom-0 right-full z-30 mr-3 flex items-center gap-1.5 rounded-full bg-black/80 p-1.5 shadow-2xl ring-1 ring-white/20 backdrop-blur-md">
              {quickShareLoading && <span className="whitespace-nowrap px-3 py-2 text-sm font-semibold text-white/80">Recent chats…</span>}
              {!quickShareLoading && quickShare.length === 0 && <span className="whitespace-nowrap px-3 py-2 text-sm font-semibold text-white/80">No recent chats</span>}
              {quickShare.map((person) => {
                const selected = quickShareSelected === person.username;
                return (
                  <span key={person.id} data-quick-share-username={person.username}
                    className={`relative shrink-0 transition-transform duration-150 ${selected ? "-translate-y-2 scale-[1.15]" : "scale-100"}`}>
                    {realAvatarUrl(person.avatar_url) ? (
                      <img src={realAvatarUrl(person.avatar_url) as string} alt="" className={`h-14 w-14 rounded-full object-cover ${selected ? "ring-[3px] ring-vk-violet" : "ring-2 ring-white/70"}`} />
                    ) : (
                      <span className={`flex h-14 w-14 items-center justify-center rounded-full bg-vk-violet font-bold text-white ${selected ? "ring-[3px] ring-vk-violet" : "ring-2 ring-white/70"}`}>{person.username.charAt(0).toUpperCase()}</span>
                    )}
                    {selected && (
                      <span className="absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-white px-2 py-0.5 text-[11px] font-bold text-black shadow-lg">
                        @{person.username}
                      </span>
                    )}
                  </span>
                );
              })}
            </div>
          )}
          <RailAction
            label={`Share, ${countNoun(reel.shares, "share")}. Long-press and drag to a recent person, release to send`}
            count={fmt(reel.shares)}
            onClick={props.onShare}
            dragLongPress
            onLongPress={() => {
              const gesture = quickShareGestureRef.current;
              gesture.id += 1;
              gesture.active = true;
              const gestureId = gesture.id;
              quickShareSelectedRef.current = null;
              setQuickShareSelected(null);
              setQuickShare([]);
              setQuickShareLoading(true);
              setQuickShareOpen(true);
              navigator.vibrate?.(12);
              listContacts().then((rows) => {
                if (!quickShareGestureRef.current.active || quickShareGestureRef.current.id !== gestureId) return;
                const recent = JSON.parse(localStorage.getItem("dixlen:reel-share-recent") || "[]") as string[];
                const clean = rows.filter((u) => !u.is_bot && !isTestUsername(u.username));
                clean.sort((a, b) => {
                  const ai = recent.indexOf(a.username), bi = recent.indexOf(b.username);
                  return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
                });
                setQuickShare(clean.slice(0, 4));
                setQuickShareLoading(false);
                // The finger may already be over a recipient by
                // the time contacts land: select under it now.
                requestAnimationFrame(() => {
                  const g = quickShareGestureRef.current;
                  if (g.active && g.id === gestureId) selectQuickShareAt(g.x, g.y);
                });
              }).catch(() => {
                if (!quickShareGestureRef.current.active || quickShareGestureRef.current.id !== gestureId) return;
                setQuickShareLoading(false);
                props.onNotice("Could not load recent chats");
              });
            }}
            onLongPressMove={(x, y) => {
              quickShareGestureRef.current.x = x;
              quickShareGestureRef.current.y = y;
              selectQuickShareAt(x, y);
            }}
            onLongPressEnd={(x, y, cancelled) => {
              const gesture = quickShareGestureRef.current;
              gesture.active = false;
              gesture.id += 1;
              if (!cancelled) selectQuickShareAt(x, y);
              const username = cancelled ? null : quickShareSelectedRef.current;
              const person = username ? quickShare.find((u) => u.username === username) : undefined;
              setQuickShareOpen(false);
              setQuickShareLoading(false);
              quickShareSelectedRef.current = null;
              setQuickShareSelected(null);
              if (person) void sendQuickShare(person);
            }}
          >
            <IconTkShare className="h-[var(--dixlen-component-reels-rail-share-icon)] w-[var(--dixlen-component-reels-rail-share-icon)] text-white" />
          </RailAction>
          </div>
          {(() => {
            // The spinning disc is part of the rail on every reel.
            // Older/legacy payloads may not carry an audio entity;
            // those still have the reel's original sound, so show
            // the author's disc instead of dropping the music.
            const disc = (
              <span className="relative block h-[var(--dixlen-component-reels-rail-disc)] w-[var(--dixlen-component-reels-rail-disc)] overflow-hidden rounded-full border-[3px] border-neutral-800 bg-neutral-900 shadow-lg"
                style={{ animation: "dx-disc-spin 6s linear infinite", animationPlayState: props.playing && props.isActive ? "running" : "paused" }}>
                {reel.author.avatar_url ? (
                  <img src={assetUrl(reel.author.avatar_url)} alt="" className="h-full w-full rounded-full object-cover" />
                ) : (
                  <span className="flex h-full w-full items-center justify-center rounded-full bg-vk-violet text-sm font-bold text-white">{(reel.audio?.owner_username ?? reel.author.username).charAt(0).toUpperCase()}</span>
                )}
                <span className="absolute left-1/2 top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-black ring-2 ring-white/40" />
              </span>
            );
            return reel.audio ? (
              <Link href={`/audio/?id=${encodeURIComponent(reel.audio.id)}`} aria-label={`Audio: ${reel.audio.title}`}
                className="mt-1 block shrink-0">
                {disc}
              </Link>
            ) : (
              <span role="img" aria-label={`Original audio by @${reel.author.username}`} className="mt-1 block shrink-0">
                {disc}
              </span>
            );
          })()}
        </div>

        {/* Author + caption: @handle with the follow pill beside
            it (Shorts subscribe-pill pattern); the avatar itself
            lives on the right rail. */}
        <div
          style={{ opacity: props.commentsOpen ? 0 : 1, pointerEvents: props.commentsOpen ? "none" : undefined, transition: "opacity .3s ease, bottom .3s ease" }}
          className={`absolute left-4 right-20 z-10 ${reel.caption ? "bottom-4" : "bottom-[4.25rem]"} ${
            props.clearDisplay ? "hidden" : ""
          }`}
        >
          <div className="flex items-center gap-2.5">
            <>
              <Link href={profileHref(reel.author.username)} aria-label={`${reel.author.username} profile`} className="shrink-0">
                {reel.author.avatar_url ? (
                  <img src={assetUrl(reel.author.avatar_url)} alt="" className="h-9 w-9 rounded-full border border-white/70 object-cover" />
                ) : (
                  <span className="flex h-9 w-9 items-center justify-center rounded-full border border-white/70 bg-vk-violet text-sm font-bold text-white">{reel.author.username.charAt(0).toUpperCase()}</span>
                )}
              </Link>
              <Link
                href={profileHref(reel.author.username)}
                className="truncate text-[15px] font-bold text-white drop-shadow-[0_1px_6px_rgba(0,0,0,0.7)]"
              >
                @{reel.author.username}
              </Link>
              {(reel.author.is_bot || botForUsername(reel.author.username)) && (
                <AiBadge />
              )}
            </>
            {!props.isOwn &&
              (confirmingUnfollow && props.following ? (
                <span className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={props.followBusy}
                    aria-busy={props.followBusy}
                    aria-label={`Unfollow @${reel.author.username}`}
                    onClick={() => {
                      setConfirmingUnfollow(false);
                      props.onFollow();
                    }}
                    className="min-h-9 shrink-0 rounded-full border border-white bg-white px-3 text-sm font-semibold text-red-600 transition-colors disabled:opacity-60"
                  >
                    Unfollow?
                  </button>
                  <button
                    type="button"
                    autoFocus
                    onClick={() => setConfirmingUnfollow(false)}
                    className="min-h-9 shrink-0 rounded-full border border-white/80 bg-black/20 px-3 text-sm font-semibold text-white transition-colors hover:bg-black/40"
                  >
                    Keep
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  disabled={!props.followKnown || props.followBusy}
                  aria-busy={!props.followKnown || props.followBusy}
                  onClick={() =>
                    props.following
                      ? setConfirmingUnfollow(true)
                      : props.onFollow()
                  }
                  aria-pressed={props.following}
                  aria-label={
                    !props.followKnown
                      ? `Loading follow state for @${reel.author.username}`
                      : props.following
                        ? `Following @${reel.author.username}. Tap to unfollow`
                        : `Follow @${reel.author.username}`
                  }
                  className={`min-h-9 shrink-0 rounded-full border px-4 text-sm font-bold transition-colors disabled:opacity-60 ${
                    props.following
                      ? "border-white/35 bg-white/15 text-white backdrop-blur-sm hover:bg-white/25"
                      : "border-white bg-white text-black hover:bg-white/90"
                  }`}
                >
                  {!props.followKnown
                    ? "…"
                    : props.following
                      ? "Following"
                      : "Follow"}
                </button>
              ))}
          </div>
          {reel.caption && (
            <div className="mt-2.5">
              <p
                data-reel-scroll={captionOpen || undefined}
                className={`whitespace-pre-wrap break-words text-[15px] leading-5 text-white drop-shadow-[0_1px_6px_rgba(0,0,0,0.7)] ${
                  captionOpen
                    ? "max-h-40 overflow-y-auto pr-1"
                    : "line-clamp-2"
                }`}
              >
                {reel.caption}
              </p>
              {(reel.caption.length > 90 || reel.caption.includes("\n")) && (
                <button
                  type="button"
                  aria-expanded={captionOpen}
                  onClick={() => setCaptionOpen((v) => !v)}
                  className="mt-1 min-h-11 text-sm font-semibold text-white/85 drop-shadow-[0_1px_6px_rgba(0,0,0,0.7)]"
                >
                  {captionOpen ? "less" : "more"}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Clear display exit: the one control that stays. */}
        {props.clearDisplay && props.isActive && (
          <button
            type="button"
            aria-label="Show controls"
            onClick={props.onToggleClearDisplay}
            className="absolute bottom-6 right-3 z-20 flex h-11 w-11 items-center justify-center rounded-full bg-black/35 text-white/85 backdrop-blur-sm transition-transform active:scale-95"
          >
            <IconIgEye className="h-6 w-6" />
          </button>
        )}

        {/* Draggable progress: buffered track, played fill, thumb
            and time preview while scrubbing (video only). */}
        {isVideo && props.isActive && !props.clearDisplay && (
          <div
            style={{ opacity: props.commentsOpen ? 0 : 1, pointerEvents: props.commentsOpen ? "none" : undefined, transition: "opacity .3s ease" }}
            className="absolute inset-x-0 bottom-0 z-20 flex h-7 cursor-pointer touch-none items-end"
            role="slider"
            tabIndex={0}
            aria-label="Seek"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(shownRatio * duration)}
            aria-valuetext={`${fmtTime(shownRatio * duration)} of ${fmtTime(duration)}`}
            onPointerDown={(e) => {
              e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
              setScrubRatio(ratio);
              seekToRatio(ratio);
            }}
            onPointerMove={(e) => {
              if (scrubRatio === null) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
              setScrubRatio(ratio);
              seekToRatio(ratio);
            }}
            onPointerUp={() => setScrubRatio(null)}
            onPointerCancel={() => setScrubRatio(null)}
            onKeyDown={(e) => {
              if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
              e.preventDefault();
              const delta = (e.key === "ArrowRight" ? 5 : -5) / (duration || 1);
              seekToRatio(Math.min(1, Math.max(0, shownRatio + delta)));
            }}
          >
            {scrubRatio !== null && duration > 0 && (
              <span
                className="pointer-events-none absolute bottom-8 -translate-x-1/2 rounded-full bg-black/70 px-2.5 py-1 text-xs font-bold text-white"
                style={{ left: `${Math.min(92, Math.max(8, scrubRatio * 100))}%` }}
              >
                {fmtTime(scrubRatio * duration)} / {fmtTime(duration)}
              </span>
            )}
            <div className={`relative w-full bg-white/25 ${scrubRatio !== null ? "h-[5px]" : "h-[3px]"}`}>
              <div
                className="absolute inset-y-0 left-0 bg-white/40 transition-[width] duration-300 ease-linear"
                style={{ width: `${bufferedRatio * 100}%` }}
              />
              <div
                className={`absolute inset-y-0 left-0 bg-white ${scrubRatio !== null ? "" : "transition-[width] duration-300 ease-linear"}`}
                style={{ width: `${shownRatio * 100}%` }}
              />
              <span
                className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow ${scrubRatio !== null ? "h-3.5 w-3.5" : "h-2.5 w-2.5 transition-[left] duration-300 ease-linear"}`}
                style={{ left: `${shownRatio * 100}%` }}
              />
            </div>
          </div>
        )}

        {/* Long-press video settings sheet: description, clear
            screen, captions, audio track, quality and the
            recommendation/report actions. Unavailable features
            say so honestly instead of pretending to work. */}
        {menuOpen && props.isActive && (
          <div className="absolute inset-0 z-40">
            <button
              type="button"
              aria-label="Close video settings"
              onClick={() => setMenuOpen(false)}
              className="dx-fade-in absolute inset-0 cursor-default bg-black/45"
            />
            <div
              role="menu"
              aria-label="Video settings"
              className="dx-sheet-up absolute inset-x-3 bottom-3 max-h-[calc(100%-1.5rem)] overflow-y-auto rounded-3xl bg-[#16181d]/95 p-4 text-white shadow-2xl backdrop-blur"
            >
              <div className="flex items-center justify-between gap-3 px-1">
                <h2 className="text-[15px] font-bold">Playback speed</h2>
                <span className="text-xs text-white/55">Hold right side for 2×</span>
              </div>
              <div role="group" aria-label="Playback speed" className="mt-2.5 flex gap-1.5">
                {[0.5, 0.75, 1, 1.25, 1.5, 2].map((value) => (
                  <button key={value} type="button" aria-pressed={speed === value}
                    onClick={() => setSpeed(value)}
                    className={`min-h-11 flex-1 rounded-full text-sm font-bold transition-colors ${speed === value ? "bg-white text-black" : "bg-white/10 text-white hover:bg-white/20"}`}>
                    {value}×
                  </button>
                ))}
              </div>

              <div className="mt-2 divide-y divide-white/10">
                <div>
                  <button type="button" aria-expanded={menuSection === "description"}
                    onClick={() => setMenuSection(menuSection === "description" ? null : "description")}
                    className="flex min-h-14 w-full items-center gap-4 px-1 text-left">
                    <IconInfoCircle className="h-6 w-6 shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-medium">Description</span>
                      <span className="block truncate text-[13px] text-white/55">
                        {reel.caption || `By @${reel.author.username}`}
                      </span>
                    </span>
                    <IconChevronRight className={`h-5 w-5 shrink-0 text-white/50 transition-transform ${menuSection === "description" ? "rotate-90" : ""}`} />
                  </button>
                  {menuSection === "description" && (
                    <div className="px-1 pb-4 pl-10 text-[14px] leading-6 text-white/80">
                      <p className="font-semibold text-white">@{reel.author.username}</p>
                      <p className="mt-1 whitespace-pre-wrap break-words">
                        {reel.caption || "No description was added to this video."}
                      </p>
                    </div>
                  )}
                </div>

                <button type="button" role="switch" aria-checked={props.clearDisplay}
                  onClick={() => { props.onToggleClearDisplay(); setMenuOpen(false); }}
                  className="flex min-h-14 w-full items-center gap-4 px-1 text-left">
                  <IconIgEye className="h-6 w-6 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-medium">Clear Screen</span>
                    <span className="block text-[13px] text-white/55">Hide buttons and caption</span>
                  </span>
                  <span aria-hidden="true" className={`relative h-8 w-[52px] shrink-0 rounded-full transition-colors ${props.clearDisplay ? "bg-sky-500" : "bg-white/25"}`}>
                    <span className={`absolute top-1 h-6 w-6 rounded-full bg-white transition-all ${props.clearDisplay ? "left-[24px]" : "left-1"}`} />
                  </span>
                </button>

                <div>
                  <button type="button" aria-expanded={menuSection === "captions"}
                    onClick={() => setMenuSection(menuSection === "captions" ? null : "captions")}
                    className="flex min-h-14 w-full items-center gap-4 px-1 text-left">
                    <IconIgChat className="h-6 w-6 shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-medium">Captions</span>
                      <span className="block text-[13px] text-white/55">Not available for this video</span>
                    </span>
                    <IconChevronRight className={`h-5 w-5 shrink-0 text-white/50 transition-transform ${menuSection === "captions" ? "rotate-90" : ""}`} />
                  </button>
                  {menuSection === "captions" && (
                    <p className="px-1 pb-4 pl-10 text-[14px] leading-6 text-white/70">
                      This video has no caption track yet, so there are no
                      subtitles to turn on. The creator&apos;s description is
                      under Description above.
                    </p>
                  )}
                </div>

                <div>
                  <button type="button" aria-expanded={menuSection === "audio"}
                    onClick={() => setMenuSection(menuSection === "audio" ? null : "audio")}
                    className="flex min-h-14 w-full items-center gap-4 px-1 text-left">
                    <IconMusic className="h-6 w-6 shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-medium">Audio Track</span>
                      <span className="block truncate text-[13px] text-white/55">
                        {reel.audio ? `${reel.audio.title} · @${reel.audio.owner_username}` : `Original audio · @${reel.author.username}`}
                      </span>
                    </span>
                    <IconChevronRight className={`h-5 w-5 shrink-0 text-white/50 transition-transform ${menuSection === "audio" ? "rotate-90" : ""}`} />
                  </button>
                  {menuSection === "audio" && (
                    <div className="px-1 pb-4 pl-10 text-[14px] leading-6 text-white/70">
                      <p>
                        {reel.audio
                          ? `${reel.audio.mode === "mix" ? "Mixed with the video sound" : reel.audio.mode === "replace" ? "Replaces the video sound" : "Original sound from this video"} · used in ${fmt(reel.audio.use_count)} ${reel.audio.use_count === 1 ? "reel" : "reels"}`
                          : "This video uses its own original sound. There is no separate audio track to switch to."}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button type="button" onClick={props.onToggleSound}
                          className="min-h-11 rounded-full bg-white/10 px-4 text-sm font-semibold text-white">
                          {props.muted ? "Unmute" : "Mute"}
                        </button>
                        {reel.audio && (
                          <Link href={`/audio/?id=${encodeURIComponent(reel.audio.id)}`}
                            className="flex min-h-11 items-center rounded-full bg-white px-4 text-sm font-semibold text-black">
                            Open audio page
                          </Link>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-4">
                <QualitySelector
                  pref={props.qualityPref}
                  status={qualityStatus}
                  hasVariants={reel.mediaVariants.length > 0}
                  onChange={props.onQualityPrefChange}
                />
              </div>

              <div className="mt-2 divide-y divide-white/10">
                {!props.isOwn && (
                  <>
                    <button type="button"
                      onClick={() => { setMenuOpen(false); props.onNotInterested(); }}
                      className="flex min-h-14 w-full items-center gap-4 px-1 text-left">
                      <IconXCircle className="h-6 w-6 shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-medium">Not interested</span>
                        <span className="block text-[13px] text-white/55">Hide this video and show less like it</span>
                      </span>
                    </button>
                    <button type="button"
                      onClick={() => { setMenuOpen(false); props.onDontRecommendCreator(); }}
                      className="flex min-h-14 w-full items-center gap-4 px-1 text-left">
                      <IconEyeOff className="h-6 w-6 shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-medium">Don&apos;t recommend creator</span>
                        <span className="block truncate text-[13px] text-white/55">Stop recommending @{reel.author.username} on this device</span>
                      </span>
                    </button>
                    <button type="button"
                      onClick={() => { setMenuOpen(false); props.onReport(); }}
                      className="flex min-h-14 w-full items-center gap-4 px-1 text-left text-red-400">
                      <IconReport className="h-6 w-6 shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-medium">Report</span>
                        <span className="block text-[13px] text-red-300/70">Send this video to moderation</span>
                      </span>
                    </button>
                  </>
                )}
                <a href="https://github.com/MrtinMlr/Dixlen/issues/new" target="_blank" rel="noreferrer"
                  className="flex min-h-14 w-full items-center gap-4 px-1 text-left">
                  <IconMegaphone className="h-6 w-6 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-medium">Send feedback</span>
                    <span className="block text-[13px] text-white/55">Opens the public Dixlen issue tracker</span>
                  </span>
                </a>
                <button type="button" role="switch" aria-checked={props.autoScroll}
                  onClick={props.onToggleAutoScroll}
                  className="flex min-h-14 w-full items-center gap-4 px-1 text-left">
                  <IconPlayCircle className="h-6 w-6 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-medium">Auto-scroll</span>
                    <span className="block text-[13px] text-white/55">Next reel when this one ends</span>
                  </span>
                  <span aria-hidden="true" className={`relative h-8 w-[52px] shrink-0 rounded-full transition-colors ${props.autoScroll ? "bg-sky-500" : "bg-white/25"}`}>
                    <span className={`absolute top-1 h-6 w-6 rounded-full bg-white transition-all ${props.autoScroll ? "left-[24px]" : "left-1"}`} />
                  </span>
                </button>
                {pipSupported && (
                  <button type="button" onClick={() => void togglePictureInPicture()}
                    className="flex min-h-14 w-full items-center gap-4 px-1 text-left">
                    <IconSmallView className="h-6 w-6 shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-medium">Picture in picture</span>
                      <span className="block text-[13px] text-white/55">Keep watching in a floating window</span>
                    </span>
                  </button>
                )}
                <button type="button"
                  onClick={() => { setMenuOpen(false); props.onMore(); }}
                  className="flex min-h-14 w-full items-center gap-4 px-1 text-left">
                  <IconIgMoreLines className="h-6 w-6 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-medium">More options</span>
                    <span className="block text-[13px] text-white/55">Edit and playback settings</span>
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
});

/** Quality picker shared by the long-press menu and the Playback
 *  sheet. The heading shows what is actually playing right now
 *  ("Auto · 360p"); the buttons are the persisted preference. */
function QualitySelector(props: {
  pref: QualityPref;
  status: string;
  hasVariants: boolean;
  onChange: (pref: QualityPref) => void;
}) {
  return (
    <div>
      <div className="flex items-center justify-between gap-3 px-1">
        <h2 className="text-[15px] font-bold">Quality</h2>
        {props.status && (
          <span className="text-xs text-white/55">{props.status}</span>
        )}
      </div>
      <div role="group" aria-label="Video quality" className="mt-2.5 flex gap-1.5">
        {QUALITY_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={props.pref === option.value}
            onClick={() => props.onChange(option.value)}
            className={`min-h-11 flex-1 rounded-full text-sm font-bold transition-colors ${
              props.pref === option.value
                ? "bg-white text-black"
                : "bg-white/10 text-white hover:bg-white/20"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
      <p className="px-1 pt-2 text-[13px] text-white/55">
        {props.hasVariants
          ? props.pref === "auto"
            ? "Adjusts to your connection"
            : "Applies to every reel"
          : "This reel is only available in Original"}
      </p>
    </div>
  );
}

function RailAction(props: {
  label: string;
  count?: string;
  onClick: () => void;
  onLongPress?: () => void;
  /** Hold-then-drag selection (quick share): movement before the
   *  long-press fires does not cancel it, moves after it are
   *  reported, and release reports the final point. */
  dragLongPress?: boolean;
  onLongPressMove?: (x: number, y: number) => void;
  onLongPressEnd?: (x: number, y: number, cancelled: boolean) => void;
  onKeyboardOpen?: () => void;
  expanded?: boolean;
  children: React.ReactNode;
}) {
  const timerRef = useRef<number | null>(null);
  const suppressRef = useRef(false);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const latestRef = useRef<{ x: number; y: number } | null>(null);
  const longPressActiveRef = useRef(false);
  const cancel = () => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };
  const finishLongPress = (x: number, y: number, cancelled: boolean) => {
    cancel();
    if (!longPressActiveRef.current) return;
    longPressActiveRef.current = false;
    props.onLongPressEnd?.(x, y, cancelled);
  };
  return (
    <button
      type="button"
      aria-label={props.label}
      aria-expanded={props.expanded}
      aria-haspopup={props.onLongPress ? "menu" : undefined}
      onClick={() => {
        if (suppressRef.current) {
          suppressRef.current = false;
          return;
        }
        props.onClick();
      }}
      onPointerDown={(event) => {
        if (!props.onLongPress || !event.isPrimary || event.button > 0)
          return;
        // Fresh gesture clears a stale suppress flag (long-press
        // released off-button), so the next tap still likes.
        suppressRef.current = false;
        longPressActiveRef.current = false;
        startRef.current = { x: event.clientX, y: event.clientY };
        latestRef.current = { x: event.clientX, y: event.clientY };
        if (props.dragLongPress) {
          try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* capture is best-effort */ }
        }
        cancel();
        // 420ms, inside the 400-450ms deliberate-press window.
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          suppressRef.current = true;
          longPressActiveRef.current = true;
          props.onLongPress?.();
          const latest = latestRef.current;
          if (latest) props.onLongPressMove?.(latest.x, latest.y);
        }, 420);
      }}
      onPointerMove={(event) => {
        latestRef.current = { x: event.clientX, y: event.clientY };
        if (longPressActiveRef.current) {
          props.onLongPressMove?.(event.clientX, event.clientY);
          return;
        }
        if (props.dragLongPress) return;
        // Swiping to the next reel starting on the heart must not
        // open the picker mid-scroll.
        const start = startRef.current;
        if (
          start &&
          (Math.abs(event.clientX - start.x) > 14 ||
            Math.abs(event.clientY - start.y) > 14)
        ) {
          cancel();
        }
      }}
      onPointerUp={(event) => finishLongPress(event.clientX, event.clientY, false)}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse" && !props.dragLongPress) cancel();
      }}
      onPointerCancel={(event) => finishLongPress(event.clientX, event.clientY, true)}
      onContextMenu={(e) => {
        if (props.onLongPress) e.preventDefault();
      }}
      onKeyDown={(event) => {
        if (
          props.onKeyboardOpen &&
          (event.key === "ArrowDown" || event.key === "ArrowUp")
        ) {
          event.preventDefault();
          props.onKeyboardOpen();
        }
      }}
      className={`flex min-h-[var(--dixlen-component-reels-rail-target)] min-w-[var(--dixlen-component-reels-rail-target)] select-none flex-col items-center justify-center gap-1 text-white drop-shadow-[0_1px_6px_rgba(0,0,0,0.65)] transition-transform [-webkit-touch-callout:none] active:scale-90 ${props.dragLongPress ? "touch-none" : "touch-manipulation"}`}
    >
      {props.children}
      {props.count && (
        <span className="text-[var(--dixlen-component-reels-rail-count)] font-semibold leading-none">
          {props.count}
        </span>
      )}
    </button>
  );
}

function SheetShell(props: {
  reel: ReelItem;
  kind: Exclude<Sheet, null>;
  onClose: () => void;
  onDragChange?: (offset: number, extra: number, dragging: boolean) => void;
  children: React.ReactNode;
}) {
  // Focus the panel on open, Tab trapped inside the sheet,
  // Escape closes, focus returns to the rail action that opened it.
  const panelRef = useOverlayFocus(true, props.onClose, {
    focusKey: props.kind,
  });
  const tall = props.kind === "comments" || props.kind === "share";
  // Draggable by the handle (Martin, 2026-12-18): pull down to
  // close, pull up to expand the tall sheets, spring snap.
  // Comments starts lower (60dvh) so the same reel, shrunk up
  // with rounded corners like Instagram, stays visible above it
  // -- no second copy of the video is mounted here any more.
  const drag = useDraggableSheet(props.onClose, {
    expandableVh:
      tall ? [45, 92] : undefined,
  });
  const { onDragChange } = props;
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    onDragChange?.(drag.offset, drag.extra, drag.dragging);
  }, [onDragChange, drag.offset, drag.extra, drag.dragging]);
  return (
    <div
      className="fixed inset-0 z-[90] flex flex-col justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={`${props.kind} sheet`}
    >
      <button
        type="button"
        aria-label="Close sheet"
        onClick={props.onClose}
        className={`dx-fade-in absolute inset-0 cursor-default ${
          props.kind === "comments" ? "bg-black/25" : "bg-black/55"
        }`}
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        style={drag.sheetStyle}
        onAnimationEnd={() => setEntered(true)}
        className={`${entered ? "" : "dx-sheet-up"} relative z-10 mx-auto flex w-full max-w-[560px] flex-col overflow-hidden rounded-t-[28px] bg-[#16181d] text-white shadow-2xl outline-none ${
          tall ? "" : "max-h-[82dvh]"
        }`}
      >
        <SheetHandle
          {...drag.handleProps}
          onPointerDown={(event) => {
            setEntered(true);
            drag.handleProps.onPointerDown(event);
          }}
        />
        {props.children}
      </div>
    </div>
  );
}

function ShareSheet(props: {
  reel: ReelItem;
  onNotice: (text: string) => void;
  reposted: boolean;
  isOwn: boolean;
  onRepost: () => void;
  onReport: () => void;
  onNotInterested: () => void;
}) {
  const { realUser } = useAuth();
  const [query, setQuery] = useState("");
  const [sentTo, setSentTo] = useState<Set<string>>(new Set());
  const [sendingTo, setSendingTo] = useState<string | null>(null);
  const [contacts, setContacts] = useState<SocialUser[]>([]);
  const [results, setResults] = useState<SocialUser[]>([]);
  const [loading, setLoading] = useState(Boolean(realUser));
  const [loadError, setLoadError] = useState("");

  // Real people only (Martin, 2026-12-12): DM contacts first, then
  // username search. Test-pattern accounts and bots never list.
  useEffect(() => {
    if (!realUser) return;
    let cancelled = false;
    listContacts()
      .then((rows) => {
        if (cancelled) return;
        setContacts(
          rows.filter(
            (u) =>
              !u.is_bot &&
              !isTestUsername(u.username) &&
              u.username !== realUser.username,
          ),
        );
      })
      .catch(() => {
        if (!cancelled)
          setLoadError("Your contacts could not be loaded. Search by username instead.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [realUser]);

  useEffect(() => {
    const q = query.trim();
    if (!realUser || !q) {
      setResults([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      searchUsers(q)
        .then((rows) => {
          if (!cancelled)
            setResults(rows.filter((u) => u.username !== realUser.username));
        })
        .catch(() => {
          if (!cancelled) setResults([]);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, realUser]);

  const people = query.trim()
    ? [
        ...contacts.filter(
          (u) =>
            u.username.includes(query.trim().toLowerCase()) ||
            u.display_name.toLowerCase().includes(query.trim().toLowerCase()),
        ),
        ...results.filter(
          (u) => !contacts.some((c) => c.username === u.username),
        ),
      ]
    : contacts;

  const reelUrl = () => shareReelUrl(props.reel.id);

  const sendTo = async (person: SocialUser) => {
    if (sentTo.has(person.username) || sendingTo) return;
    setSendingTo(person.username);
    try {
      const conversationId = await createDm(person.username);
      // Native post_share card in the DM (thumbnail + author, tap
      // opens the reel), not a text link. Copy link / WhatsApp /
      // native share below still send the plain URL.
      await sendPostShare(conversationId, props.reel.id);
      setSentTo((prev) => new Set(prev).add(person.username));
      props.onNotice(`Sent to @${person.username}`);
    } catch (err) {
      props.onNotice(
        err instanceof Error ? err.message : `Could not send to @${person.username}`,
      );
    } finally {
      setSendingTo(null);
    }
  };

  // External share counting for the author's insights; send-to-chat
  // above is a post_share message and is counted from that row.
  const countExternalShare = () => {
    if (realUser && realUser.username !== props.reel.author.username) {
      void recordPostShare(props.reel.id).catch(() => {});
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(reelUrl());
      countExternalShare();
      props.onNotice("Link copied");
    } catch {
      props.onNotice("Copy failed, long-press the address bar instead");
    }
  };

  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Reel by ${props.reel.author.username}`,
          text: props.reel.caption,
          url: reelUrl(),
        });
        countExternalShare();
        return;
      } catch {
        return;
      }
    }
    await copyLink();
  };

  return (
    <>
      <div className="flex shrink-0 items-center gap-3 px-5 pb-2 pt-2">
        <label className="flex min-h-12 min-w-0 flex-1 items-center gap-2.5 rounded-2xl bg-white/10 px-4">
          <span className="sr-only">Search people</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search"
            className="min-w-0 flex-1 bg-transparent text-[16px] text-white outline-none placeholder:text-white/55"
          />
        </label>
        <button
          type="button"
          aria-label="Add people"
          onClick={() =>
            props.onNotice("Search a username above to send this reel")
          }
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white/10"
        >
          <IconUserPlus className="h-6 w-6" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
        {!realUser ? (
          <p className="py-10 text-center text-white/60">
            Log in with a real account to send this reel to a friend.
          </p>
        ) : loading ? (
          <p className="py-10 text-center text-white/60" role="status">
            Loading your people…
          </p>
        ) : people.length === 0 ? (
          <p className="py-10 text-center text-white/60">
            {query.trim()
              ? `No people match “${query.trim()}”.`
              : loadError ||
                "No chats yet. Search a username to send this reel."}
          </p>
        ) : (
          <>
            {!query.trim() && (
              <p className="pb-4 text-sm font-semibold text-white/60">
                Send to
              </p>
            )}
            <ul className="grid grid-cols-3 gap-x-3 gap-y-6">
              {people.map((person) => {
                const sent = sentTo.has(person.username);
                const sending = sendingTo === person.username;
                const avatar = realAvatarUrl(person.avatar_url);
                return (
                  <li key={person.id}>
                    <button
                      type="button"
                      aria-pressed={sent}
                      disabled={sending}
                      onClick={() => void sendTo(person)}
                      className="flex w-full flex-col items-center gap-2 disabled:opacity-60"
                    >
                      <span className="relative">
                        {avatar ? (
                          <img
                            src={avatar}
                            alt=""
                            aria-hidden="true"
                            className="h-[76px] w-[76px] rounded-full object-cover"
                          />
                        ) : (
                          <span className="flex h-[76px] w-[76px] items-center justify-center rounded-full bg-vk-violet text-2xl font-bold text-white">
                            {person.username.charAt(0).toUpperCase()}
                          </span>
                        )}
                        {sent && (
                          <span className="absolute bottom-0 right-0 flex h-6 w-6 items-center justify-center rounded-full bg-sky-500 text-white ring-2 ring-[#16181d]">
                            <IconCheckCircle className="h-4 w-4" />
                          </span>
                        )}
                      </span>
                      <span className="w-full truncate text-center text-sm font-medium">
                        {sending ? "Sending…" : sent ? "Sent" : person.username}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>

      {/* TikTok share actions: copy link / repost / share /
          WhatsApp / not interested / report. */}
      <div className="dx-no-scrollbar flex shrink-0 gap-1 overflow-x-auto border-t border-white/10 px-3 pb-[calc(1rem_+_env(safe-area-inset-bottom))] pt-4">
        <ShareAction label="Copy link" onClick={copyLink}>
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/10">
            <IconLinkCopy className="h-7 w-7" />
          </span>
        </ShareAction>
        <ShareAction
          label={props.reposted ? "Reposted" : "Repost"}
          pressed={props.reposted}
          onClick={props.onRepost}
        >
          <span
            className={`flex h-14 w-14 items-center justify-center rounded-full ${
              props.reposted
                ? "bg-emerald-500/20 text-emerald-400"
                : "bg-white/10"
            }`}
          >
            <IconIgRepost className="h-7 w-7" />
          </span>
        </ShareAction>
        <ShareAction label="Share" onClick={share}>
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/10">
            <IconShareNodes className="h-7 w-7" />
          </span>
        </ShareAction>
        <ShareAction
          label="WhatsApp"
          onClick={() =>
            window.open(
              `https://wa.me/?text=${encodeURIComponent(reelUrl())}`,
              "_blank",
              "noopener,noreferrer",
            )
          }
        >
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#25d366] text-white">
            <IconWhatsApp className="h-7 w-7" />
          </span>
        </ShareAction>
        {!props.isOwn && (
          <ShareAction label="Not interested" onClick={props.onNotInterested}>
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/10">
              <IconXCircle className="h-7 w-7" />
            </span>
          </ShareAction>
        )}
        {!props.isOwn && (
          <ShareAction label="Report" danger onClick={props.onReport}>
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-red-500/15 text-red-400">
              <IconReport className="h-7 w-7" />
            </span>
          </ShareAction>
        )}
      </div>
    </>
  );
}

function ShareAction(props: {
  label: string;
  onClick: () => void;
  pressed?: boolean;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={props.pressed}
      onClick={props.onClick}
      className={`flex w-[68px] shrink-0 flex-col items-center gap-2 text-center text-[12px] font-medium leading-tight ${
        props.danger ? "text-red-400" : ""
      }`}
    >
      {props.children}
      {props.label}
    </button>
  );
}

function MoreSheet(props: {
  canDelete: boolean;
  isVideo: boolean;
  noun: string;
  onEditCaption: () => void;
  onDelete: () => void;
  onPlayback: () => void;
  onWhy: () => void;
  onInterested: () => void;
  onNotInterested: () => void;
  onReport: () => void;
}) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const items = [
    ...(props.isVideo
      ? [{ label: "Playback", icon: <IconPlayCircle className="h-7 w-7" />, onClick: props.onPlayback }]
      : []),
    { label: `Why you're seeing this ${props.noun}`, icon: <IconInfoCircle className="h-7 w-7" />, onClick: props.onWhy },
    { label: "Interested", icon: <IconCheckCircle className="h-7 w-7" />, onClick: props.onInterested },
    { label: "Not interested", icon: <IconXCircle className="h-7 w-7" />, onClick: props.onNotInterested },
  ];
  return (
    <div className="overflow-y-auto px-2 pb-[calc(1rem_+_env(safe-area-inset-bottom))]">
      {props.canDelete && (
        <button
          type="button"
          onClick={props.onEditCaption}
          className="flex min-h-16 w-full items-center gap-5 border-b border-white/10 px-5 text-left text-[17px] font-medium"
        >
          <IconEdit className="h-7 w-7" />
          Edit caption
        </button>
      )}
      {items.map((item, index) => (
        <button
          key={item.label}
          type="button"
          onClick={item.onClick}
          className={`flex min-h-16 w-full items-center gap-5 px-5 text-left text-[17px] font-medium ${
            index === 0 ? "border-b border-white/10" : ""
          }`}
        >
          {item.icon}
          {item.label}
        </button>
      ))}
      {!props.canDelete && (
        <button
          type="button"
          onClick={props.onReport}
          className="flex min-h-16 w-full items-center gap-5 px-5 text-left text-[17px] font-medium text-red-400"
        >
          <IconReport className="h-7 w-7" />
          Report
        </button>
      )}
      {props.canDelete &&
        (confirmingDelete ? (
          <div className="px-5 pb-2 pt-3">
            <p className="text-[15px] font-bold">
              Delete this {props.noun}?
            </p>
            <p className="mt-1 text-sm leading-6 text-white/65">
              It will be removed for everyone, with its comments,
              likes and reposts.
            </p>
            <div className="mt-3 flex gap-3">
              <button
                type="button"
                autoFocus
                onClick={() => setConfirmingDelete(false)}
                className="min-h-11 flex-1 rounded-full bg-white/10 px-4 font-semibold"
              >
                Keep it
              </button>
              <button
                type="button"
                onClick={props.onDelete}
                className="min-h-11 flex-1 rounded-full bg-red-500 px-4 font-semibold text-white"
              >
                Delete {props.noun}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmingDelete(true)}
            className="flex min-h-16 w-full items-center gap-5 px-5 text-left text-[17px] font-medium text-red-400"
          >
            <IconXCircle className="h-7 w-7" />
            Delete {props.noun}
          </button>
        ))}
    </div>
  );
}

function PlaybackSheet(props: {
  playing: boolean;
  muted: boolean;
  autoplayNext: boolean;
  qualityPref: QualityPref;
  qualityStatus: string;
  hasVariants: boolean;
  onQualityPrefChange: (pref: QualityPref) => void;
  onTogglePlaying: () => void;
  onToggleMuted: () => void;
  onToggleAutoplay: () => void;
}) {
  const rows = [
    {
      label: props.playing ? "Pause" : "Play",
      hint: "Tap the reel to play or pause",
      value: props.playing,
      onClick: props.onTogglePlaying,
      icon: <IconPlayCircle className="h-7 w-7" />,
    },
    {
      label: props.muted ? "Unmute" : "Mute",
      hint: "Sound for this reel",
      value: !props.muted,
      onClick: props.onToggleMuted,
      icon: <IconVolume muted={props.muted} className="h-7 w-7" />,
    },
    {
      label: "Auto-scroll",
      hint: "Move on when this reel ends",
      value: props.autoplayNext,
      onClick: props.onToggleAutoplay,
      icon: <IconIgRepost className="h-7 w-7" />,
    },
  ];
  return (
    <div className="overflow-y-auto px-2 pb-[calc(1rem_+_env(safe-area-inset-bottom))]">
      <h2 className="px-5 pb-1 pt-1 text-lg font-bold">Playback</h2>
      <div className="px-4 pb-2 pt-2">
        <QualitySelector
          pref={props.qualityPref}
          status={props.qualityStatus}
          hasVariants={props.hasVariants}
          onChange={props.onQualityPrefChange}
        />
      </div>
      {rows.map((row) => (
        <button
          key={row.label}
          type="button"
          role="switch"
          aria-checked={row.value}
          onClick={row.onClick}
          className="flex min-h-16 w-full items-center gap-5 px-5 text-left"
        >
          {row.icon}
          <span className="min-w-0 flex-1">
            <span className="block text-[16px] font-medium">{row.label}</span>
            <span className="block text-sm text-white/55">{row.hint}</span>
          </span>
          <span
            aria-hidden="true"
            className={`relative h-8 w-[52px] shrink-0 rounded-full transition-colors ${
              row.value ? "bg-sky-500" : "bg-white/25"
            }`}
          >
            <span
              className={`absolute top-1 h-6 w-6 rounded-full bg-white transition-all ${
                row.value ? "left-[24px]" : "left-1"
              }`}
            />
          </span>
        </button>
      ))}
    </div>
  );
}
