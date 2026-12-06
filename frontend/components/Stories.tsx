"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { assetUrl } from "../lib/asset";
import { useAuth } from "../lib/auth";
import { DEMO_STORIES, demoAuthor } from "../lib/demo-data";
import { toViewerStory, useUserStories } from "../lib/demo-feed";
import { timeAgo } from "../lib/api";
import { IconPlus, IconX } from "./icons";

// Stories: a horizontally scrolling row of small circular avatars
// with the SITE's gradient ring (violet #615DFA → cyan #23D2E2 — not
// Instagram's pink-orange), "Your story" first with a blue + badge,
// names underneath. The horizontal scrollbar is hidden (scrolling
// still works). Tapping a story opens a full-screen viewer — progress
// segments on top, the image in the middle, tap left/right to move,
// auto-advance after 5 seconds. Demo-only content: the stories come
// from DEMO_STORIES (avatars + post photos) plus stories created this
// session in the Composer (lib/demo-feed.ts), and the row only renders
// in demo mode (see FeedClient).

const RING_VIEWED = "bg-vk-border dark:bg-vk-dark-border";
const RING_UNVIEWED = "bg-gradient-to-tr from-vk-violet to-vk-cyan";

export interface ViewerStory {
  id: string;
  username: string;
  image: string;
  created_at: string;
  caption?: string;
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
  const indexRef = useRef(index);
  indexRef.current = index;

  const story = stories[index];
  const author = demoAuthor(story.username);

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

  // 5 seconds per story, then advance.
  const progressRef = useRef(0);
  useEffect(() => {
    progressRef.current = 0;
    setProgress(0);
    const t = window.setInterval(() => {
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

  if (!story) return null;

  return (
    <div
      role="dialog"
      aria-label={`${author.display_name}'s story`}
      className="fixed inset-0 z-[70] flex flex-col bg-black"
    >
      {/* Progress segments */}
      <div className="flex gap-1 px-3 pt-3">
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

      {/* Header: author + time + close */}
      <div className="flex items-center gap-3 px-4 pt-3">
        <img
          src={assetUrl(author.avatar_url ?? "/vk/default-avatar.jpg")}
          alt=""
          aria-hidden="true"
          className="h-10 w-10 rounded-full object-cover"
        />
        <span className="min-w-0 flex-1 truncate text-sm font-bold text-white">
          {author.display_name ?? author.username}
          <span className="ml-2 font-medium text-white/60">
            {timeAgo(story.created_at)}
          </span>
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close story"
          className="flex h-10 w-10 items-center justify-center rounded-full text-white transition-colors hover:bg-white/10"
        >
          <IconX className="h-6 w-6" />
        </button>
      </div>

      {/* Image + tap zones */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center p-4">
        <img
          src={assetUrl(story.image)}
          alt={`${author.display_name}'s story`}
          className="max-h-full max-w-full rounded-lg object-contain"
        />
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
          className="absolute inset-y-0 right-0 w-2/3 cursor-pointer"
        />
      </div>

      {story.caption ? (
        <p className="px-6 pb-6 text-center text-sm font-medium text-white">
          {story.caption}
        </p>
      ) : (
        <p className="pb-6 text-center text-xs font-medium text-white/50">
          Tap right for the next story, left to go back.
        </p>
      )}
    </div>
  );
}

export function StoriesRow() {
  const { user } = useAuth();
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [viewed, setViewed] = useState<Set<string>>(new Set());
  // Stories created this session in the Composer go first, newest first,
  // then the demo stories.
  const userStories = useUserStories();
  const stories: ViewerStory[] = [
    ...userStories.map(toViewerStory),
    ...DEMO_STORIES.map(toViewerStory),
  ];

  const markViewed = useCallback((id: string) => {
    setViewed((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  return (
    <>
      <div
        className="flex gap-3 overflow-x-auto rounded-xl bg-white px-4 py-4 shadow-vk-card dark:bg-vk-dark-card [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        role="list"
        aria-label="Stories"
      >
        {/* Your story first — the signed-in user, with a blue + badge.
            Tapping it opens your own story in the viewer. */}
        {user && (
          <button
            type="button"
            role="listitem"
            onClick={() => setOpenIndex(0)}
            className="flex w-[60px] shrink-0 flex-col items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-cyan"
            aria-label="Your story"
          >
            <span className="relative">
              <span className="block rounded-full bg-vk-border p-[2px] dark:bg-vk-dark-border">
                <img
                  src={assetUrl(user.avatar_url ?? "/vk/default-avatar.jpg")}
                  alt=""
                  aria-hidden="true"
                  className="h-12 w-12 rounded-full border-2 border-white object-cover dark:border-vk-dark-card"
                />
              </span>
              <span className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full border-2 border-white bg-[#0095f6] text-white dark:border-vk-dark-card">
                <IconPlus className="h-2.5 w-2.5" />
              </span>
            </span>
            <span className="w-full truncate text-center text-[11px] font-medium text-vk-text-alt">
              Your story
            </span>
          </button>
        )}

        {stories.map((story, i) => {
          const author = demoAuthor(story.username);
          const seen = viewed.has(story.id);
          return (
            <button
              key={story.id}
              type="button"
              role="listitem"
              onClick={() => setOpenIndex(i)}
              className="flex w-[60px] shrink-0 flex-col items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-cyan"
              aria-label={`${author.display_name}'s story${seen ? " (viewed)" : ""}`}
            >
              <span
                className={`block rounded-full p-[2px] ${seen ? RING_VIEWED : RING_UNVIEWED}`}
              >
                <img
                  src={assetUrl(author.avatar_url ?? "/vk/default-avatar.jpg")}
                  alt=""
                  aria-hidden="true"
                  className="h-12 w-12 rounded-full border-2 border-white object-cover dark:border-vk-dark-card"
                />
              </span>
              <span className="w-full truncate text-center text-[11px] font-medium text-vk-text dark:text-vk-dark-text">
                {author.display_name ?? author.username}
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
