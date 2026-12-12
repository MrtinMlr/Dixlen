"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { assetUrl } from "../lib/asset";
import { useAuth } from "../lib/auth";
import { timeAgo } from "../lib/api";
import { AiBadge, BotAvatar } from "../lib/bot-avatar";
import { listRealPosts, type RealPost } from "../lib/posts-api";
import { IconPlus, IconX } from "./icons";

// Stories, the way every social app does them: a row of circles with
// a ring (violet when unseen, quiet grey once viewed), your own
// entry first, names truncated underneath. No card around the row;
// it sits directly on the feed background.
//
// Tapping your entry opens your story if you posted one this
// session, otherwise it jumps to the composer (labelled "Add
// story", because that is what it does). The viewer has a labelled
// close button, labelled Previous and Next buttons as well as tap
// zones, a pause control, and Escape / arrow-key support.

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
  const indexRef = useRef(index);
  indexRef.current = index;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const story = stories[index];
  const author = story
    ? {
        username: story.username,
        display_name: story.displayName ?? story.username,
        avatar_url: story.avatarUrl ?? null,
      }
    : null;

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
      onViewed(stories[indexRef.current].id);
      setIndex(next);
      setProgress(0);
    },
    [onClose, onViewed, stories],
  );

  // 5 seconds per story, then advance. Pausing holds the progress.
  const progressRef = useRef(0);
  useEffect(() => {
    progressRef.current = 0;
    setProgress(0);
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
  }, [index, go]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, onClose]);

  if (!story || !author) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${author.display_name ?? author.username}'s story`}
      className="fixed inset-0 z-[70] flex flex-col bg-black"
    >
      {/* Progress segments */}
      <div className="flex gap-1 px-3 pt-3" aria-hidden="true">
        {stories.map((s, i) => (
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
          <BotAvatar username={author.username} size={40} />
        ) : author.avatar_url ? (
          <img
            src={assetUrl(author.avatar_url)}
            alt=""
            aria-hidden="true"
            className="h-10 w-10 shrink-0 rounded-full object-cover"
          />
        ) : (
          <span
            aria-hidden="true"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-vk-violet text-sm font-bold text-white"
          >
            {author.username.charAt(0).toUpperCase()}
          </span>
        )}
        <span className="flex min-w-0 flex-1 items-center gap-2 truncate text-sm font-bold text-white">
          {author.display_name ?? author.username}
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

      {/* Image, with tap zones for touch */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center p-4">
        {story.mediaType?.startsWith("video/") ? (
          <video
            src={assetUrl(story.image)}
            autoPlay
            muted
            playsInline
            loop
            aria-label={`${author.display_name ?? author.username}'s story`}
            className="max-h-full max-w-full rounded-lg object-contain"
          />
        ) : (
          <img
            src={assetUrl(story.image)}
            alt={`${author.display_name ?? author.username}'s story`}
            className="max-h-full max-w-full rounded-lg object-contain"
          />
        )}
        <button
          type="button"
          onClick={() => go(-1)}
          aria-label="Previous story"
          className="absolute inset-y-0 left-0 w-1/3 cursor-pointer"
        />
        <button
          type="button"
          onClick={() => go(1)}
          aria-label="Next story"
          className="absolute inset-y-0 right-0 w-1/3 cursor-pointer"
        />
      </div>

      {story.caption && (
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
          {index + 1} of {stories.length}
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

export function StoriesRow() {
  const { user, realUser } = useAuth();
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [viewed, setViewed] = useState<Set<string>>(new Set());
  const [stories, setStories] = useState<ViewerStory[]>([]);

  // Real stories only (GET /posts?kind=story). No real stories, no
  // row at all — never sample circles.
  useEffect(() => {
    let cancelled = false;
    const load = () => {
      listRealPosts({ kind: "story", limit: 60 })
        .then((posts) => {
          if (cancelled) return;
          const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
          setStories(
            posts
              .filter((post) => post.media_url && post.created_at >= dayAgo)
              .sort((a, b) => b.created_at - a.created_at)
              .map(realToViewerStory),
          );
        })
        .catch(() => {
          if (!cancelled) setStories([]);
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

  const markViewed = useCallback((id: string) => {
    setViewed((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  if (stories.length === 0) return null;

  const meUsername = realUser?.username ?? user?.username;
  // One circle per author (their newest story), your own first.
  const byAuthor = new Map<string, { story: ViewerStory; index: number }>();
  stories.forEach((story, index) => {
    if (!byAuthor.has(story.username)) byAuthor.set(story.username, { story, index });
  });
  const entries = [...byAuthor.values()].sort((a, b) =>
    a.story.username === meUsername
      ? -1
      : b.story.username === meUsername
        ? 1
        : 0,
  );
  const hasOwnStory = meUsername ? byAuthor.has(meUsername) : false;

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
            onClick={() => window.dispatchEvent(new Event("dixlen:create"))}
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
              <span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-white bg-vk-violet text-white dark:border-vk-dark-bg">
                <IconPlus className="h-3 w-3" />
              </span>
            </span>
            <span className="w-full truncate text-center text-xs text-vk-text-alt dark:text-vk-dark-muted">
              Add story
            </span>
          </button>
        )}

        {entries.map(({ story, index }) => {
          const seen = viewed.has(story.id);
          const isOwn = story.username === meUsername;
          const name = isOwn
            ? "Your story"
            : (story.displayName ?? story.username);
          return (
            <button
              key={story.id}
              type="button"
              role="listitem"
              onClick={() => setOpenIndex(index)}
              className="flex w-16 shrink-0 flex-col items-center gap-1.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet"
              aria-label={`${name}${story.isBot ? " (AI)" : ""}${seen ? " (viewed)" : ""}`}
            >
              <span className="relative">
                {circle(
                  story,
                  seen
                    ? "bg-vk-border dark:bg-vk-dark-border"
                    : "bg-vk-violet",
                )}
                {isOwn && (
                  <span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-white bg-vk-violet text-white dark:border-vk-dark-bg">
                    <IconPlus className="h-3 w-3" />
                  </span>
                )}
              </span>
              <span
                className={`w-full truncate text-center text-xs ${
                  seen
                    ? "text-vk-text-alt2 dark:text-vk-dark-muted2"
                    : "font-medium text-vk-text dark:text-vk-dark-text"
                }`}
              >
                {name}
              </span>
            </button>
          );
        })}
      </div>

      {openIndex !== null && (
        <StoryViewer
          stories={stories}
          startIndex={openIndex}
          onClose={() => setOpenIndex(null)}
          onViewed={markViewed}
        />
      )}
    </>
  );
}
