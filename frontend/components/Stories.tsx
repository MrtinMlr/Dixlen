"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { assetUrl } from "../lib/asset";
import { useAuth } from "../lib/auth";
import { timeAgo } from "../lib/api";
import { AiBadge, BotAvatar } from "../lib/bot-avatar";
import {
  activeStories,
  listRealPosts,
  listUserPosts,
  type RealPost,
} from "../lib/posts-api";
import { IconPlus, IconX } from "./icons";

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
}

function realToViewerStory(post: RealPost): ViewerStory {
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

export function StoryViewer({
  stories,
  startIndex,
  onClose,
  onViewed,
}: {
  stories: ViewerStory[];
  startIndex: number;
  onClose: () => void;
  onViewed: (id: string) => void;
}) {
  const [index, setIndex] = useState(startIndex);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [holding, setHolding] = useState(false);
  const indexRef = useRef(index);
  indexRef.current = index;
  const pausedRef = useRef(false);
  pausedRef.current = paused || holding;
  const videoRef = useRef<HTMLVideoElement>(null);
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
      setIndex(next);
      setProgress(0);
    },
    [onClose, stories.length],
  );

  // Viewing a story marks its ring viewed, however you leave it.
  useEffect(() => {
    if (story) onViewed(story.id);
  }, [story, onViewed]);

  // Images: 5 seconds, then advance. Videos advance on `ended` and
  // drive the progress bar from playback time instead.
  const progressRef = useRef(0);
  useEffect(() => {
    progressRef.current = 0;
    setProgress(0);
    if (isVideo) return;
    const t = window.setInterval(() => {
      if (pausedRef.current) return;
      progressRef.current += 2;
      if (progressRef.current >= 100) {
        go(1);
        return;
      }
      setProgress(progressRef.current);
    }, 100);
    return () => window.clearInterval(t);
  }, [index, go, isVideo]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (paused || holding) video.pause();
    else void video.play().catch(() => {});
  }, [paused, holding, index]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, onClose]);

  if (!story) return null;
  const authorName = story.displayName ?? story.username;

  // Press-and-hold pauses (Instagram); a quick tap still navigates.
  const holdProps = (dir: 1 | -1) => ({
    onPointerDown: () => {
      holdStartRef.current = Date.now();
      setHolding(true);
    },
    onPointerUp: () => setHolding(false),
    onPointerLeave: () => setHolding(false),
    onPointerCancel: () => setHolding(false),
    onClick: () => {
      if (Date.now() - holdStartRef.current > 300) return;
      go(dir);
    },
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${authorName}'s story`}
      className="fixed inset-0 z-[70] flex flex-col bg-black"
    >
      {/* Progress segments: this author's stories */}
      <div className="flex gap-1 px-3 pt-3" aria-hidden="true">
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

      {/* Header: author, time, pause, close */}
      <div className="flex items-center gap-2 px-3 pt-2">
        {story.isBot ? (
          <BotAvatar username={story.username} size={40} />
        ) : story.avatarUrl ? (
          <img
            src={assetUrl(story.avatarUrl)}
            alt=""
            aria-hidden="true"
            className="h-10 w-10 shrink-0 rounded-full object-cover"
          />
        ) : (
          <span
            aria-hidden="true"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-vk-violet text-sm font-bold text-white"
          >
            {story.username.charAt(0).toUpperCase()}
          </span>
        )}
        <span className="flex min-w-0 flex-1 items-center gap-2 truncate text-sm font-bold text-white">
          {authorName}
          {story.isBot && <AiBadge />}
          <span className="ml-2 font-medium text-white/60">
            {timeAgo(story.created_at)}
          </span>
        </span>
        <button
          type="button"
          onClick={() => setPaused((v) => !v)}
          aria-pressed={paused}
          className="flex min-h-11 shrink-0 items-center rounded-full px-3 text-sm font-semibold text-white transition-colors hover:bg-white/10"
        >
          {paused ? "Play" : "Pause"}
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close story"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white transition-colors hover:bg-white/10"
        >
          <IconX className="h-6 w-6" />
        </button>
      </div>

      {/* Media, with tap zones (hold to pause) */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center p-4">
        {isVideo ? (
          <video
            key={story.id}
            ref={videoRef}
            src={assetUrl(story.image)}
            autoPlay
            muted
            playsInline
            aria-label={`${authorName}'s story`}
            className="max-h-full max-w-full rounded-lg object-contain"
            onTimeUpdate={(e) => {
              const v = e.currentTarget;
              if (v.duration > 0) setProgress((v.currentTime / v.duration) * 100);
            }}
            onEnded={() => go(1)}
          />
        ) : story.image ? (
          <img
            src={assetUrl(story.image)}
            alt={`${authorName}'s story`}
            className="max-h-full max-w-full rounded-lg object-contain"
          />
        ) : (
          <p className="max-w-sm break-words text-center text-xl font-semibold leading-8 text-white">
            {story.caption}
          </p>
        )}
        <button
          type="button"
          {...holdProps(-1)}
          aria-label="Previous story"
          className="absolute inset-y-0 left-0 w-1/3 cursor-pointer"
        />
        <button
          type="button"
          {...holdProps(1)}
          aria-label="Next story"
          className="absolute inset-y-0 right-0 w-1/3 cursor-pointer"
        />
      </div>

      {story.caption && story.image && (
        <p className="break-words px-6 pb-2 text-center text-sm font-medium text-white">
          {story.caption}
        </p>
      )}

      {/* Labelled controls, so moving between stories never depends
          on guessing a tap zone. */}
      <div className="flex items-center justify-between gap-3 px-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <button
          type="button"
          onClick={() => go(-1)}
          disabled={index === 0}
          className="flex min-h-11 items-center rounded-full bg-white/10 px-4 text-sm font-semibold text-white transition-colors hover:bg-white/20 disabled:opacity-40"
        >
          Previous
        </button>
        <span className="text-xs font-medium text-white/60" aria-live="polite">
          {segments.findIndex(({ i }) => i === index) + 1} of {segments.length}
        </span>
        <button
          type="button"
          onClick={() => go(1)}
          className="flex min-h-11 items-center rounded-full bg-white/10 px-4 text-sm font-semibold text-white transition-colors hover:bg-white/20"
        >
          {index === stories.length - 1 ? "Finish" : "Next"}
        </button>
      </div>
    </div>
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

  // Real stories only (GET /posts?kind=story, <24h server-side and
  // re-checked here). A failed load leaves just your own add ring.
  useEffect(() => {
    let cancelled = false;
    const load = () => {
      listRealPosts({ kind: "story", limit: 60 })
        .then((next) => {
          if (!cancelled) setPosts(activeStories(next));
        })
        .catch(() => {
          if (!cancelled) setPosts([]);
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
          seen: chronological.every((p) => viewed.has(p.id)),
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

  const circle = (story: ViewerStory, ringClass: string) => (
    <span className={`block shrink-0 rounded-full p-[2.5px] ${ringClass}`}>
      {story.isBot ? (
        <span className="block overflow-hidden rounded-full border-2 border-white dark:border-vk-dark-bg">
          <BotAvatar username={story.username} size={56} />
        </span>
      ) : story.avatarUrl ? (
        <img
          src={assetUrl(story.avatarUrl)}
          alt=""
          aria-hidden="true"
          className="h-14 w-14 rounded-full border-2 border-white object-cover dark:border-vk-dark-bg"
        />
      ) : (
        <span
          aria-hidden="true"
          className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-white bg-vk-violet text-lg font-bold text-white dark:border-vk-dark-bg"
        >
          {story.username.charAt(0).toUpperCase()}
        </span>
      )}
    </span>
  );

  const plusBadge = (
    <span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-white bg-vk-violet text-white dark:border-vk-dark-bg">
      <IconPlus className="h-3 w-3" />
    </span>
  );

  return (
    <>
      <div
        className="dx-no-scrollbar flex gap-4 overflow-x-auto px-1 py-1"
        role="list"
        aria-label="Stories"
      >
        {user && !hasOwnStory && (
          <button
            type="button"
            role="listitem"
            onClick={openCreateStory}
            className="flex w-16 shrink-0 flex-col items-center gap-1.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet"
            aria-label="Add a story"
          >
            <span className="relative">
              <span className="block shrink-0 rounded-full bg-vk-border p-[2.5px] dark:bg-vk-dark-border">
                {user.avatar_url ? (
                  <img
                    src={assetUrl(user.avatar_url)}
                    alt=""
                    aria-hidden="true"
                    className="h-14 w-14 rounded-full border-2 border-white object-cover dark:border-vk-dark-bg"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-white bg-vk-violet text-lg font-bold text-white dark:border-vk-dark-bg"
                  >
                    {user.username.charAt(0).toUpperCase()}
                  </span>
                )}
              </span>
              {plusBadge}
            </span>
            <span className="w-full truncate text-center text-xs text-vk-text-alt dark:text-vk-dark-muted">
              Add story
            </span>
          </button>
        )}

        {groups.map((group) => {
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
              className="relative flex w-16 shrink-0 flex-col items-center gap-1.5"
            >
              <button
                type="button"
                onClick={() => setOpenIndex(startIndex)}
                className="flex flex-col items-center gap-1.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet"
                aria-label={`${name}${story.isBot ? " (AI)" : ""}${group.seen ? " (viewed)" : ""}`}
              >
                {circle(
                  story,
                  group.seen
                    ? "bg-vk-border dark:bg-vk-dark-border"
                    : "bg-vk-violet",
                )}
                <span
                  className={`w-16 truncate text-center text-xs ${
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
                  className="absolute right-0 top-9 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-vk-violet text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet dark:border-vk-dark-bg"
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
        />
      )}
    </>
  );
}

/**
 * Profile-header avatar with the Instagram story ring: violet ring
 * + tap-to-view while the author has an active (<24h) story, quiet
 * grey once viewed, and on your own profile a + badge to add one.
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
      className={`block shrink-0 rounded-full p-[3px] ${
        hasStory
          ? seen
            ? "bg-vk-border dark:bg-vk-dark-border"
            : "bg-vk-violet"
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
          className="block rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet"
        >
          {ringed}
        </button>
      ) : isOwn ? (
        <button
          type="button"
          onClick={openCreateStory}
          aria-label="Add a story"
          className="block rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet"
        >
          {ringed}
        </button>
      ) : (
        ringed
      )}
      {isOwn && (
        <button
          type="button"
          onClick={openCreateStory}
          aria-label={hasStory ? "Add another story" : "Add a story"}
          className="absolute bottom-1 right-1 flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-vk-violet text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet dark:border-vk-dark-bg"
        >
          <IconPlus className="h-4 w-4" />
        </button>
      )}
      {open && hasStory && (
        <StoryViewer
          stories={chronological.map(realToViewerStory)}
          startIndex={0}
          onClose={() => setOpen(false)}
          onViewed={markViewed}
        />
      )}
    </span>
  );
}
