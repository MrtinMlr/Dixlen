"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { assetUrl } from "../lib/asset";
import { useAuth } from "../lib/auth";
import { timeAgo } from "../lib/api";
import { AiBadge } from "../lib/bot-avatar";
import { Avatar } from "./Avatar";
import {
  activeStories,
  deleteRealPost,
  toggleLike,
  humanDeleteError,
  listRealPosts,
  listUserPosts,
  visiblePosts,
  type RealPost,
} from "../lib/posts-api";
import { IconHeart, IconIgMoreLines, IconPlus, IconSend, IconTkHeart, IconVerified, IconX } from "./icons";
import { FounderBadge, isFounder } from "./FounderBadge";
import { profileHref, sharePostUrl } from "../lib/profile-link";
import { useRouter } from "next/navigation";
import {
  RealApiError,
  peekStaleCache,
  replyToStory,
  resilientLoad,
} from "../lib/real-api";
import { SaveToHighlightSheet } from "./HighlightPicker";
import { useOverlayFocus } from "../lib/use-overlay-focus";
import { useLocalPrefs } from "../lib/local-prefs";

// Stories, Instagram model: posts with kind="story", visible for
// 24 hours, and only here — never in the feed, Explore/search grids
// or profile grids (lib/posts-api filters them out of those lists).
// The feed row is one ringed circle per author, your own entry first
// with a + to add; with no stories at all the row is just your own
// add ring, never sample circles. Tapping a circle opens the
// full-screen viewer: progress segments for that author's stories,
// tap left/right (or Previous/Next, or arrow keys) to move through
// them and on to the next author, hold to pause, X / Escape closes.
// Expired stories are filtered client-side even though the backend
// also only returns <24h for kind=story.

export interface ViewerStory {
  id: string;
  username: string;
  displayName?: string;
  avatarUrl?: string | null;
  isBot?: boolean;
  image: string;
  mediaType?: string | null;
  created_at: string;
  caption?: string;
  audioUrl?: string | null;
  audioTitle?: string;
  audioOwner?: string;
  verified?: boolean;
  liked?: boolean;
}

export function realToViewerStory(post: RealPost): ViewerStory {
  return {
    id: post.id,
    username: post.author.username,
    displayName: post.author.display_name,
    avatarUrl: post.author.avatar_url,
    isBot: Boolean(post.author.is_bot),
    image: post.media_url ?? "",
    mediaType: post.media_type,
    created_at: new Date(post.created_at).toISOString(),
    caption: post.caption || undefined,
    audioUrl: post.audio && post.audio.mode !== "original" ? post.audio.media_url : null,
    audioTitle: post.audio?.title,
    audioOwner: post.audio?.owner_username,
    verified: Boolean((post.author as { verified?: boolean }).verified),
    liked: Boolean(post.liked_by_me || post.my_reaction === "like"),
  };
}

/** Open the Create sheet straight on the Story composer. */
export function openCreateStory() {
  window.dispatchEvent(
    new CustomEvent("dixlen:create", { detail: { kind: "story" } }),
  );
}

// Viewed story ids persist on this device so rings go quiet grey
// after viewing, like Instagram. Capped; ids are short-lived anyway.
const VIEWED_KEY = "dixlen:viewed-stories";

function loadViewed(): Set<string> {
  try {
    const parsed: unknown = JSON.parse(
      window.localStorage.getItem(VIEWED_KEY) ?? "[]",
    );
    return new Set(
      Array.isArray(parsed)
        ? parsed.filter((x): x is string => typeof x === "string")
        : [],
    );
  } catch {
    return new Set();
  }
}

function useViewedStories(): [Set<string>, (id: string) => void] {
  const [viewed, setViewed] = useState<Set<string>>(new Set());
  useEffect(() => {
    setViewed(loadViewed());
  }, []);
  const markViewed = useCallback((id: string) => {
    setViewed((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      try {
        window.localStorage.setItem(
          VIEWED_KEY,
          JSON.stringify([...next].slice(-300)),
        );
      } catch {
        /* viewed state is a nicety, never a blocker */
      }
      return next;
    });
  }, []);
  return [viewed, markViewed];
}

export interface StoryMenuItem {
  label: string;
  danger?: boolean;
  onClick: () => void;
}

export function StoryViewer({
  stories,
  startIndex,
  onClose,
  onViewed,
  menuItems,
  headerLabel,
  onIndexChange,
  onDeleted,
}: {
  stories: ViewerStory[];
  startIndex: number;
  onClose: () => void;
  onViewed: (id: string) => void;
  /** Extra own-menu rows (highlight viewer: remove / rename / delete). */
  menuItems?: StoryMenuItem[];
  /** Shown next to the author instead of just the age (highlight title). */
  headerLabel?: string;
  onIndexChange?: (index: number) => void;
  /** Own story deleted in the viewer; parent drops it from its list. */
  onDeleted?: (id: string) => void;
}) {
  const { realUser } = useAuth();
  const localPrefs = useLocalPrefs();
  const router = useRouter();
  const [index, setIndex] = useState(startIndex);
  const [reply, setReply] = useState("");
  const [replyFocused, setReplyFocused] = useState(false);
  const [replySending, setReplySending] = useState(false);
  const [replyError, setReplyError] = useState("");
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [holding, setHolding] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [likedById, setLikedById] = useState<Record<string, boolean>>({});
  const [shareNotice, setShareNotice] = useState("");
  // Media must actually be on screen before the clock runs: the
  // first view used to sit black while the 5s timer burned.
  const [mediaLoaded, setMediaLoaded] = useState(false);
  const [mediaFailed, setMediaFailed] = useState(false);
  const [mediaAttempt, setMediaAttempt] = useState(0);
  const indexRef = useRef(index);
  indexRef.current = index;
  const pausedRef = useRef(false);
  pausedRef.current =
    paused || holding || menuOpen || pickerOpen || replyFocused ||
    replySending || confirmingDelete || deleting;
  const videoRef = useRef<HTMLVideoElement>(null);
  // Viewer keyboard: focus in on open, Tab trapped, focus
  // returns to the ring that opened it. Escape stays with the
  // viewer's own handler below (it must not fire while typing a
  // reply); the options menu is a separate overlay on top.
  const viewerRef = useOverlayFocus(true, onClose, { escape: false });
  const menuRef = useOverlayFocus(
    menuOpen,
    () => {
      setMenuOpen(false);
      setConfirmingDelete(false);
    },
    { mode: "menu", focusKey: confirmingDelete },
  );
  const holdStartRef = useRef(0);

  const story = stories[index];
  const isVideo = Boolean(story?.mediaType?.startsWith("video/"));
  // Progress segments are the current author's stories (Instagram),
  // even though tap-through continues into the next author.
  const segments = useMemo(
    () =>
      story
        ? stories
            .map((s, i) => ({ s, i }))
            .filter(({ s }) => s.username === story.username)
        : [],
    [stories, story],
  );

  const go = useCallback(
    (dir: 1 | -1) => {
      const next = indexRef.current + dir;
      if (next < 0) {
        setProgress(0);
        return;
      }
      if (next >= stories.length) {
        onClose();
        return;
      }
      setMenuOpen(false);
      setIndex(next);
      setProgress(0);
    },
    [onClose, stories.length],
  );

  useEffect(() => {
    onIndexChange?.(index);
  }, [index, onIndexChange]);

  // Parent dropped a deleted story: stay on the next one, or
  // close when none are left.
  useEffect(() => {
    if (stories.length === 0) onClose();
    else if (index >= stories.length) setIndex(stories.length - 1);
  }, [stories.length, index, onClose]);

  // Reset load state per story; text stories are ready instantly.
  // Preload the next story's image so tap-through is not black.
  useEffect(() => {
    // Autoplay off (Settings): video stories wait for Play.
    if (story?.mediaType?.startsWith("video/") && !localPrefs.autoplayVideos)
      setPaused(true);
    setMediaLoaded(!story?.image);
    setMediaFailed(false);
    setMediaAttempt(0);
    setConfirmingDelete(false);
    setDeleteError("");
    const next = stories[index + 1];
    if (next?.image && !next.mediaType?.startsWith("video/")) {
      const img = new Image();
      img.src = assetUrl(next.image);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, story?.id]);

  // Viewing a story marks its ring viewed, however you leave it.
  const onViewedRef = useRef(onViewed);
  onViewedRef.current = onViewed;
  useEffect(() => {
    if (story?.id) onViewedRef.current(story.id);
    // story object identity changes when parents remap their list;
    // only the id is a new view.
     
  }, [story?.id]);

  // A half-typed reply belongs to the story it was typed against.
  useEffect(() => {
    setReply("");
    setReplyError("");
    setReplyFocused(false);
  }, [index]);

  // Images: 5 seconds, then advance. Videos advance on `ended` and
  // drive the progress bar from playback time instead.
  const progressRef = useRef(0);
  const goRef = useRef(go);
  goRef.current = go;
  useEffect(() => {
    progressRef.current = 0;
    setProgress(0);
    if (isVideo || !mediaLoaded) return;
    const t = window.setInterval(() => {
      if (pausedRef.current) return;
      progressRef.current += 2;
      if (progressRef.current >= 100) {
        goRef.current(1);
        return;
      }
      setProgress(progressRef.current);
    }, 100);
    return () => window.clearInterval(t);
    // go via ref: inline onClose props change its identity on every
    // parent render, which must not restart the story clock.
  }, [index, isVideo, mediaLoaded]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (
      paused ||
      holding ||
      menuOpen ||
      pickerOpen ||
      replyFocused ||
      confirmingDelete ||
      deleting
    )
      video.pause();
    else void video.play().catch(() => {});
  }, [
    paused,
    holding,
    menuOpen,
    pickerOpen,
    replyFocused,
    confirmingDelete,
    deleting,
    index,
  ]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Typing a reply: arrows/Escape belong to the input.
      if ((e.target as HTMLElement | null)?.tagName === "INPUT") return;
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, onClose]);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  if (!story) return null;
  const authorName = story.displayName ?? story.username;
  const isOwnStory = Boolean(
    realUser && story.username.toLowerCase() === realUser.username.toLowerCase(),
  );
  // Reply box: someone else's live story only. Highlight items can
  // be past 24h -- those are expired and cannot take replies.
  const storyExpired =
    Date.now() - new Date(story.created_at).getTime() > 24 * 60 * 60 * 1000;
  const canReply = Boolean(realUser) && !isOwnStory && !storyExpired;
  const sendReply = async () => {
    const text = reply.trim();
    if (!text || replySending) return;
    setReplySending(true);
    setReplyError("");
    try {
      const { conversation_id } = await replyToStory(
        story.username,
        story.id,
        text,
      );
      onClose();
      router.push(
        `/messages/thread?id=${encodeURIComponent(conversation_id)}&u=${encodeURIComponent(story.username)}&n=${encodeURIComponent(authorName)}`,
      );
    } catch (err) {
      setReplyError(
        err instanceof RealApiError
          ? err.message
          : "Could not send that reply. Try again.",
      );
      setReplySending(false);
    }
  };

  const storyLiked = likedById[story.id] ?? Boolean(story.liked);
  const toggleStoryLike = async () => {
    if (!realUser || isOwnStory) return;
    const next = !storyLiked;
    setLikedById((prev) => ({ ...prev, [story.id]: next }));
    try {
      const res = await toggleLike(story.id);
      setLikedById((prev) => ({ ...prev, [story.id]: res.liked }));
    } catch {
      setLikedById((prev) => ({ ...prev, [story.id]: !next }));
      setShareNotice("Could not like that story. Try again.");
    }
  };
  const shareStory = async () => {
    const url = sharePostUrl(story.id);
    try {
      if (navigator.share) {
        await navigator.share({ title: `${authorName} on Dixlen`, url });
        return;
      }
      throw new Error("no native share");
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      try {
        await navigator.clipboard.writeText(url);
        setShareNotice("Link copied");
      } catch {
        setShareNotice(url);
      }
    }
  };

  const deleteOwnStory = async () => {
    if (deleting || !isOwnStory) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await deleteRealPost(story.id);
      setConfirmingDelete(false);
      setMenuOpen(false);
      onDeleted?.(story.id);
      if (!onDeleted) onClose();
    } catch (err) {
      setDeleteError(humanDeleteError(err, "story"));
    } finally {
      setDeleting(false);
    }
  };

  // Press-and-hold pauses (Instagram); a quick tap still navigates.
  const dragStartYRef = useRef<number | null>(null);
  const holdProps = (dir: 1 | -1) => ({
    onPointerDown: (e: React.PointerEvent) => {
      holdStartRef.current = Date.now();
      dragStartYRef.current = e.clientY;
      setHolding(true);
    },
    onPointerMove: (e: React.PointerEvent) => {
      // Drag down to exit (Instagram).
      if (dragStartYRef.current !== null && e.clientY - dragStartYRef.current > 90) {
        dragStartYRef.current = null;
        setHolding(false);
        onClose();
      }
    },
    onPointerUp: () => { dragStartYRef.current = null; setHolding(false); },
    onPointerLeave: () => setHolding(false),
    onPointerCancel: () => setHolding(false),
    onClick: () => {
      if (Date.now() - holdStartRef.current > 300) return;
      go(dir);
    },
  });

  // Portal to body: fullscreen is consistent wherever the viewer
  // was opened from (feed row, profile ring, highlight, create
  // sheet) -- no transformed ancestor can shrink or offset it.
  return createPortal(
    <div
      ref={viewerRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={`${authorName}'s story`}
      className="dx-fade-in fixed inset-0 z-[95] flex h-dvh flex-col bg-black pt-2 outline-none"
    >
      {/* Instagram story stage: rounded media card, progress and
          author overlaid on the media, actions in the black bar
          below (Martin, 2026-12-18). Highlights use the same viewer. */}
      <div className="relative min-h-0 flex-1 overflow-hidden rounded-[20px] bg-neutral-900 sm:mx-auto sm:w-[min(500px,100%)]">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 z-10 h-28 bg-gradient-to-b from-black/55 to-transparent" />
      {/* Progress segments: this author's stories */}
      <div className="absolute inset-x-0 top-0 z-20 flex gap-1 px-3 pt-3" aria-hidden="true">
        {segments.map(({ s, i }) => (
          <span
            key={s.id}
            className="h-0.5 flex-1 overflow-hidden rounded-full bg-white/30"
          >
            <span
              className="block h-full rounded-full bg-white"
              style={{
                width: `${i < index ? 100 : i === index ? progress : 0}%`,
              }}
            />
          </span>
        ))}
      </div>

      {/* Header: avatar, username, time, menu */}
      <div className="absolute inset-x-0 top-4 z-20 flex items-center gap-2.5 px-3">
        <Avatar
          username={story.username}
          displayName={story.displayName}
          avatarUrl={story.avatarUrl}
          isBot={story.isBot}
          pixelSize={34}
          ring={false}
        />
        <span
          title={authorName}
          className="flex min-w-0 flex-1 flex-wrap items-center gap-2 break-words text-sm font-bold text-white"
        >
          {story.username}
          {story.isBot && <AiBadge />}
          <FounderBadge username={story.username} />
          {story.verified && !isFounder(story.username) && (
            <IconVerified className="h-[18px] w-[18px] shrink-0" />
          )}
          <span className="font-medium text-white/70">
            {headerLabel ? `${headerLabel} · ` : ""}
            {timeAgo(story.created_at)}
          </span>
        </span>
        {(
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="Story options"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white transition-colors hover:bg-white/10"
          >
            <IconIgMoreLines className="h-7 w-7" />
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close story"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white transition-colors hover:bg-white/10"
        >
          <IconX className="h-6 w-6" />
        </button>
      </div>

      {story.audioUrl && !paused && (<audio key={story.id} src={story.audioUrl} autoPlay loop preload="auto" />)}
      {story.audioUrl && (<p className="absolute inset-x-0 top-[74px] z-20 px-4 text-center text-xs font-semibold text-white/90 drop-shadow">♪ {story.audioTitle} · @{story.audioOwner}</p>)}
      {/* Media, with tap zones (hold to pause) */}
      <div className="absolute inset-0 flex items-center justify-center">
        {isVideo ? (
          <video
            key={`${story.id}-${mediaAttempt}`}
            ref={videoRef}
            src={`${assetUrl(story.image)}${mediaAttempt ? `${assetUrl(story.image).includes("?") ? "&" : "?"}retry=${mediaAttempt}` : ""}`}
            autoPlay={localPrefs.autoplayVideos}
            muted
            playsInline
            preload="auto"
            aria-label={`${authorName}'s story`}
            className={`h-full max-h-full w-full max-w-full object-cover transition-opacity ${mediaLoaded ? "opacity-100" : "opacity-0"}`}
            onLoadedData={() => setMediaLoaded(true)}
            onCanPlay={() => setMediaLoaded(true)}
            onError={() => {
              setMediaFailed(true);
              setMediaLoaded(true);
            }}
            onTimeUpdate={(e) => {
              const v = e.currentTarget;
              if (v.duration > 0) setProgress((v.currentTime / v.duration) * 100);
            }}
            onEnded={() => go(1)}
          />
        ) : story.image ? (
          <img
            key={`${story.id}-${mediaAttempt}`}
            src={`${assetUrl(story.image)}${mediaAttempt ? `${assetUrl(story.image).includes("?") ? "&" : "?"}retry=${mediaAttempt}` : ""}`}
            alt={`${authorName}'s story`}
            onLoad={() => setMediaLoaded(true)}
            onError={() => {
              setMediaFailed(true);
              setMediaLoaded(true);
            }}
            className={`h-full max-h-full w-full max-w-full object-cover transition-opacity ${mediaLoaded ? "opacity-100" : "opacity-0"}`}
          />
        ) : (
          // Full text, never clipped mid-sentence: long captions
          // wrap and scroll inside the stage instead of overflowing
          // the fixed dialog.
          <p className="relative z-10 max-h-full max-w-sm overflow-y-auto whitespace-pre-wrap break-words px-2 text-center text-xl font-semibold leading-8 text-white">
            {story.caption}
          </p>
        )}
        {!mediaLoaded && story.image && (
          <span
            role="status"
            aria-label="Loading story"
            className="absolute inset-0 flex flex-col items-center justify-center gap-3"
          >
            <span
              aria-hidden="true"
              className="h-8 w-8 animate-spin rounded-full border-[3px] border-white/25 border-t-white"
            />
            <span className="text-sm font-medium text-white/70">
              Loading story…
            </span>
          </span>
        )}
        {mediaFailed && (
          <span className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 px-6 text-center">
            <span className="text-[15px] font-semibold text-white">
              This story could not load
            </span>
            <button
              type="button"
              onClick={() => {
                setMediaFailed(false);
                setMediaLoaded(false);
                setMediaAttempt((n) => n + 1);
              }}
              className="flex min-h-11 items-center rounded-full bg-white px-5 text-sm font-bold text-black"
            >
              Retry
            </button>
          </span>
        )}
        <button
          type="button"
          {...holdProps(-1)}
          aria-label="Previous story"
          className="absolute inset-y-0 left-0 w-[30%] cursor-pointer"
        />
        <button
          type="button"
          {...holdProps(1)}
          aria-label="Next story"
          className="absolute inset-y-0 left-[30%] right-0 cursor-pointer"
        />
      </div>

      {story.caption && story.image && (
        // Wrap in full; very long captions scroll in a capped band
        // rather than pushing the reply/controls off screen or
        // being cut mid-sentence.
        <p className="absolute inset-x-0 bottom-0 z-20 max-h-28 overflow-y-auto whitespace-pre-wrap break-words bg-gradient-to-t from-black/60 to-transparent px-4 pb-4 pt-10 text-left text-sm font-medium leading-6 text-white">
          {story.caption}
        </p>
      )}

      </div>

      {/* Instagram bottom bar: Send message pill, heart, share.
          The reply lands in the DM as a story_reply card. */}
      <div className="shrink-0 px-3 pb-[calc(0.85rem+env(safe-area-inset-bottom))] pt-3 sm:mx-auto sm:w-[min(500px,100%)]">
        <div className="flex items-center gap-2">
          {canReply ? (
            <input
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              onFocus={() => setReplyFocused(true)}
              onBlur={() => setReplyFocused(false)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void sendReply();
                if (e.key === "Escape") e.currentTarget.blur();
              }}
              placeholder="Send message"
              aria-label={`Reply to ${authorName}'s story`}
              className="min-h-12 min-w-0 flex-1 rounded-full border border-white/35 bg-transparent px-4 text-base text-white outline-none placeholder:text-white/80 focus:border-white"
            />
          ) : (
            <span className="flex min-h-12 min-w-0 flex-1 items-center rounded-full border border-white/20 px-4 text-sm font-medium text-white/60">
              {isOwnStory ? "Your story" : headerLabel ?? "Story"}
            </span>
          )}
          {canReply && reply.trim() && (
            <button
              type="button"
              onClick={() => void sendReply()}
              disabled={replySending}
              className="min-h-11 shrink-0 px-1 text-sm font-bold text-white disabled:opacity-40"
            >
              {replySending ? "Sending…" : "Send"}
            </button>
          )}
          <button
            type="button"
            onClick={() => void toggleStoryLike()}
            disabled={!realUser || isOwnStory}
            aria-label={storyLiked ? "Unlike story" : "Like story"}
            aria-pressed={storyLiked}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white transition-transform active:scale-90 disabled:opacity-40"
          >
            {storyLiked ? (
              <IconTkHeart className="h-8 w-8 text-[#fe2c55]" />
            ) : (
              <IconHeart className="h-8 w-8" />
            )}
          </button>
          <button
            type="button"
            onClick={() => void shareStory()}
            aria-label="Share story"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white transition-transform active:scale-90"
          >
            <IconSend className="h-7 w-7" />
          </button>
        </div>
        {(replyError || shareNotice) && (
          <p role="status" className="mt-2 break-words text-sm font-semibold text-white/85">
            {replyError || shareNotice}
          </p>
        )}
      </div>

      {/* Own-story menu: save to a highlight (before the 24h expiry
          purge -- saved stories are exempt and stay on the profile),
          plus caller rows in the highlight viewer. */}
      {menuOpen && (
        <div className="absolute inset-0 z-10" role="menu" aria-label="Story options">
          <button
            type="button"
            aria-label="Close story options"
            onClick={() => setMenuOpen(false)}
            className="absolute inset-0 cursor-default bg-black/50"
          />
          <div ref={menuRef} className="dx-sheet-up absolute inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] max-h-[80dvh] overflow-y-auto rounded-3xl bg-white p-2 dark:bg-vk-dark-card sm:inset-x-auto sm:right-4 sm:w-80">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                setPaused((v) => !v);
              }}
              className="flex min-h-12 w-full items-center rounded-2xl px-4 text-left text-[15px] font-semibold text-vk-text transition-colors hover:bg-vk-highlight dark:text-vk-dark-text dark:hover:bg-vk-dark-alt"
            >
              {paused ? "Play" : "Pause"}
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onClose();
                router.push(profileHref(story.username));
              }}
              className="flex min-h-12 w-full items-center rounded-2xl px-4 text-left text-[15px] font-semibold text-vk-text transition-colors hover:bg-vk-highlight dark:text-vk-dark-text dark:hover:bg-vk-dark-alt"
            >
              View profile
            </button>
            {isOwnStory && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                setPickerOpen(true);
              }}
              className="flex min-h-12 w-full items-center rounded-2xl px-4 text-left text-[15px] font-semibold text-vk-text transition-colors hover:bg-vk-highlight dark:text-vk-dark-text dark:hover:bg-vk-dark-alt"
            >
              Add to highlight
            </button>
            )}
            {isOwnStory && (confirmingDelete ? (
              <div className="px-4 py-3">
                <p className="text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
                  Delete this story?
                </p>
                <p className="mt-1 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
                  It will be removed for everyone right away, including
                  from any highlight it is saved in.
                </p>
                {deleteError && (
                  <p role="alert" className="mt-2 text-sm font-semibold text-vk-error dark:text-vk-error-light">
                    {deleteError}
                  </p>
                )}
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    data-autofocus
                    onClick={() => setConfirmingDelete(false)}
                    disabled={deleting}
                    className="dx-btn dx-btn-secondary min-h-11 flex-1"
                  >
                    Keep it
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteOwnStory()}
                    disabled={deleting}
                    className="dx-btn min-h-11 flex-1 bg-vk-error text-white hover:bg-vk-red-hover disabled:opacity-50"
                  >
                    {deleting ? "Deleting…" : "Delete story"}
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                role="menuitem"
                onClick={() => setConfirmingDelete(true)}
                className="flex min-h-12 w-full items-center rounded-2xl px-4 text-left text-[15px] font-semibold text-vk-error dark:text-vk-error-light transition-colors hover:bg-vk-highlight dark:hover:bg-vk-dark-alt"
              >
                Delete story
              </button>
            ))}
            {(menuItems ?? []).map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  item.onClick();
                }}
                className={`flex min-h-12 w-full items-center rounded-2xl px-4 text-left text-[15px] font-semibold transition-colors hover:bg-vk-highlight dark:hover:bg-vk-dark-alt ${
                  item.danger
                    ? "text-vk-error dark:text-vk-error-light"
                    : "text-vk-text dark:text-vk-dark-text"
                }`}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setConfirmingDelete(false);
              }}
              className="flex min-h-12 w-full items-center justify-center rounded-2xl px-4 text-[15px] font-semibold text-vk-text-alt transition-colors hover:bg-vk-highlight dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      {pickerOpen && isOwnStory && (
        <SaveToHighlightSheet
          postId={story.id}
          onClose={() => setPickerOpen(false)}
        />
      )}
    </div>,
    document.body,
  );
}

interface AuthorGroup {
  username: string;
  /** Chronological, oldest first — the order the viewer plays them. */
  stories: ViewerStory[];
  latestAt: number;
  seen: boolean;
}

export function StoriesRow() {
  const { user, realUser } = useAuth();
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [viewed, markViewed] = useViewedStories();
  const [posts, setPosts] = useState<RealPost[]>([]);
  const [stale, setStale] = useState(false);

  // Real stories only (GET /posts?kind=story, <24h server-side and
  // re-checked here). Transient failures retry with backoff and
  // fall back to the last good row from the stale cache, so a
  // brief outage never blanks the story row; only a failure with
  // no cache at all leaves just your own add ring.
  useEffect(() => {
    let cancelled = false;
    const cached = peekStaleCache<RealPost[]>("stories");
    if (cached)
      setPosts(
        activeStories(
          visiblePosts(cached.data, realUser?.username ?? user?.username),
        ),
      );
    const load = () => {
      resilientLoad("stories", () =>
        listRealPosts({ kind: "story", limit: 60 }),
      )
        .then(({ data, stale: fromCache }) => {
          if (cancelled) return;
          setPosts(
            activeStories(
              visiblePosts(data, realUser?.username ?? user?.username),
            ),
          );
          setStale(fromCache);
        })
        .catch(() => {
          // Keep whatever is already showing (cache paint above).
          if (!cancelled) setStale(true);
        });
    };
    load();
    window.addEventListener("dixlen:post-published", load);
    window.addEventListener("dixlen:post-deleted", load);
    return () => {
      cancelled = true;
      window.removeEventListener("dixlen:post-published", load);
      window.removeEventListener("dixlen:post-deleted", load);
    };
  }, []);

  const meUsername = realUser?.username ?? user?.username;

  const groups = useMemo<AuthorGroup[]>(() => {
    const byAuthor = new Map<string, RealPost[]>();
    for (const post of posts) {
      if (!post.media_url && !post.caption) continue;
      const list = byAuthor.get(post.author.username) ?? [];
      list.push(post);
      byAuthor.set(post.author.username, list);
    }
    const out: AuthorGroup[] = [...byAuthor.entries()].map(
      ([username, authorPosts]) => {
        const chronological = [...authorPosts].sort(
          (a, b) => a.created_at - b.created_at,
        );
        return {
          username,
          stories: chronological.map(realToViewerStory),
          latestAt: chronological[chronological.length - 1].created_at,
          seen:
            chronological.length > 0 &&
            chronological.every((p) => viewed.has(p.id)),
        };
      },
    );
    // Your own first, then unseen authors, then seen; newest first
    // within each band.
    return out.sort((a, b) => {
      const band = (g: AuthorGroup) =>
        g.username === meUsername ? 0 : g.seen ? 2 : 1;
      return band(a) - band(b) || b.latestAt - a.latestAt;
    });
  }, [posts, viewed, meUsername]);

  const flatStories = useMemo(
    () => groups.flatMap((g) => g.stories),
    [groups],
  );
  const hasOwnStory = groups.some((g) => g.username === meUsername);

  // Signed out with nothing to show: no row. Signed in, the row is
  // always there — at minimum your own add ring.
  if (!user && groups.length === 0) return null;

  // One size for every story circle (Martin, 2026-12-15): 66px
  // outer, own story included. Own story carries no ring at all,
  // just the avatar and the small + badge.
  const circle = (story: ViewerStory, ringClass: string, own = false) =>
    own ? (
      <Avatar
        username={story.username}
        displayName={story.displayName}
        avatarUrl={story.avatarUrl}
        isBot={story.isBot}
        pixelSize={66}
        ring={false}
      />
    ) : (
      <span
        className={`block h-[66px] w-[66px] shrink-0 rounded-full p-[3px] transition-[background-color] duration-300 ${ringClass}`}
      >
        <span className="block overflow-hidden rounded-full border-2 border-white dark:border-black">
          <Avatar
            username={story.username}
            displayName={story.displayName}
            avatarUrl={story.avatarUrl}
            isBot={story.isBot}
            pixelSize={56}
            ring={false}
          />
        </span>
      </span>
    );

  const plusBadge = (
    <span className="absolute bottom-0 right-0 flex h-6 w-6 items-center justify-center rounded-full border-[2.5px] border-white bg-vk-violet text-white dark:border-black">
      <IconPlus className="h-3.5 w-3.5" />
    </span>
  );

  return (
    <>
      {stale && groups.length > 0 && (
        <p
          role="status"
          className="px-1 pb-1 text-[13px] font-medium text-vk-text-alt dark:text-vk-dark-muted"
        >
          Connection hiccup — showing saved stories while we retry.
        </p>
      )}
      <div
        className="dx-no-scrollbar flex gap-3 overflow-x-auto px-3 pb-2 pt-1"
        role="list"
        aria-label="Stories"
      >
        {user && !hasOwnStory && (
          <button
            type="button"
            role="listitem"
            onClick={openCreateStory}
            className="dx-row-in flex w-[76px] shrink-0 flex-col items-center gap-1.5 rounded-xl transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet"
            aria-label="Add to your story"
          >
            <span className="relative">
              <Avatar
                username={user.username}
                displayName={user.display_name}
                avatarUrl={user.avatar_url}
                pixelSize={66}
                ring={false}
              />
              {plusBadge}
            </span>
            <span className="w-full truncate text-center text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
              Your story
            </span>
          </button>
        )}

        {groups.map((group, groupIndex) => {
          const story = group.stories[group.stories.length - 1];
          const isOwn = group.username === meUsername;
          const name = isOwn
            ? "Your story"
            : (story.displayName ?? story.username);
          const startIndex = flatStories.findIndex(
            (s) => s.id === group.stories[0].id,
          );
          return (
            <div
              key={group.username}
              role="listitem"
              className="dx-row-in relative flex w-[76px] shrink-0 flex-col items-center gap-1.5"
              style={{ animationDelay: `${Math.min(groupIndex, 8) * 35}ms` }}
            >
              <button
                type="button"
                onClick={() => setOpenIndex(startIndex)}
                className="flex flex-col items-center gap-1.5 rounded-xl transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet"
                aria-label={`${name}${story.isBot ? " (AI)" : ""}${group.seen ? " (viewed)" : ""}`}
              >
                {circle(
                  story,
                  group.seen
                    ? "bg-vk-border dark:bg-vk-dark-border"
                    : "bg-gradient-to-tr from-amber-400 via-rose-500 to-vk-violet",
                  isOwn,
                )}
                <span
                  title={name}
                  className={`w-[76px] truncate text-center text-[13px] leading-5 ${
                    group.seen
                      ? "text-vk-text-alt2 dark:text-vk-dark-muted2"
                      : "font-medium text-vk-text dark:text-vk-dark-text"
                  }`}
                >
                  {name}
                </span>
              </button>
              {isOwn && (
                <button
                  type="button"
                  onClick={openCreateStory}
                  aria-label="Add another story"
                  className="absolute right-1 top-[42px] flex h-6 w-6 items-center justify-center rounded-full border-[2.5px] border-white bg-vk-violet text-white after:absolute after:-inset-2.5 after:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet dark:border-black"
                >
                  <IconPlus className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {openIndex !== null && flatStories.length > 0 && (
        <StoryViewer
          stories={flatStories}
          startIndex={Math.min(openIndex, flatStories.length - 1)}
          onClose={() => setOpenIndex(null)}
          onViewed={markViewed}
          onDeleted={(id) =>
            setPosts((prev) => prev.filter((post) => post.id !== id))
          }
        />
      )}
    </>
  );
}

/**
 * Profile-header avatar with the Instagram story ring: the same
 * gradient ring as the feed row + tap-to-view while the author has
 * an active (<24h) story, quiet grey once viewed, and on your own
 * profile a + badge to add one.
 * `children` is the avatar itself (Avatar / BotAvatar), ring={false}.
 */
export function ProfileStoryAvatar({
  username,
  displayName,
  isOwn = false,
  initialStories,
  children,
}: {
  username: string;
  displayName?: string | null;
  isOwn?: boolean;
  /** Stories from an already-loaded profile bundle, when available. */
  initialStories?: RealPost[];
  children: ReactNode;
}) {
  const [stories, setStories] = useState<RealPost[]>(() =>
    activeStories(initialStories ?? []),
  );
  const [open, setOpen] = useState(false);
  const [viewed, markViewed] = useViewedStories();

  // Bundle stories may land after mount (own profile); adopt them
  // until the direct fetch below answers.
  useEffect(() => {
    if (initialStories && initialStories.length > 0) {
      setStories((prev) =>
        prev.length > 0 ? prev : activeStories(initialStories),
      );
    }
  }, [initialStories]);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      listUserPosts(username, { kind: "story", limit: 60 })
        .then((next) => {
          if (!cancelled) {
            setStories(
              activeStories(next).filter(
                (p) =>
                  p.author.username.toLowerCase() ===
                    username.toLowerCase() &&
                  (p.media_url || p.caption),
              ),
            );
          }
        })
        .catch(() => {
          /* keep whatever the bundle gave us */
        });
    };
    load();
    window.addEventListener("dixlen:post-published", load);
    window.addEventListener("dixlen:post-deleted", load);
    return () => {
      cancelled = true;
      window.removeEventListener("dixlen:post-published", load);
      window.removeEventListener("dixlen:post-deleted", load);
    };
  }, [username]);

  const chronological = useMemo(
    () => [...stories].sort((a, b) => a.created_at - b.created_at),
    [stories],
  );
  const hasStory = chronological.length > 0;
  const seen = hasStory && chronological.every((p) => viewed.has(p.id));
  const name = displayName || username;

  const ringed = (
    <span
      className={`block shrink-0 rounded-full p-[3px] transition-[background-color] duration-300 ${
        hasStory
          ? seen
            ? "bg-vk-border dark:bg-vk-dark-border"
            : "bg-gradient-to-tr from-amber-400 via-rose-500 to-vk-violet"
          : "bg-transparent"
      }`}
    >
      <span className="block overflow-hidden rounded-full border-2 border-white dark:border-vk-dark-bg">
        {children}
      </span>
    </span>
  );

  return (
    <span className="relative inline-block shrink-0">
      {hasStory ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`View ${isOwn ? "your" : `${name}'s`} story`}
          className="block rounded-full transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet"
        >
          {ringed}
        </button>
      ) : isOwn ? (
        <button
          type="button"
          onClick={openCreateStory}
          aria-label="Add a story"
          className="block rounded-full transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet"
        >
          {ringed}
        </button>
      ) : (
        ringed
      )}
      {isOwn &&
        (hasStory ? (
          <button
            type="button"
            onClick={openCreateStory}
            aria-label="Add another story"
            className="absolute bottom-1 right-1 flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-vk-violet text-white after:absolute after:-inset-2 after:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet dark:border-vk-dark-bg"
          >
            <IconPlus className="h-4 w-4" />
          </button>
        ) : (
          // No story yet: the avatar itself is the Add button, so
          // the badge is visual only (not a second duplicate tap
          // target with the same label).
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-1 right-1 flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-vk-violet text-white dark:border-vk-dark-bg"
          >
            <IconPlus className="h-4 w-4" />
          </span>
        ))}
      {open && hasStory && (
        <StoryViewer
          stories={chronological.map(realToViewerStory)}
          startIndex={0}
          onClose={() => setOpen(false)}
          onViewed={markViewed}
          onDeleted={(id) =>
            setStories((prev) => prev.filter((post) => post.id !== id))
          }
        />
      )}
    </span>
  );
}
