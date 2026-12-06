"use client";

import { useState } from "react";
import { assetUrl } from "../lib/asset";
import {
  createHighlight,
  deleteHighlight,
  myStoriesFor,
  useHighlights,
} from "../lib/demo-identity";
import { toViewerStory } from "../lib/demo-feed";
import { StoryViewer, type ViewerStory } from "./Stories";
import { IconPlus, IconX } from "./icons";

// Highlights — saved Stories as chapters (Instagram's model): circles
// above the profile grid. A highlight's cover is its first story's
// image; tapping it opens those stories in the viewer. On your own
// profile the + circle creates a highlight from your stories (including
// ones made this session in the Composer), and each highlight gets a
// small × to remove it. Other profiles show their chapters read-only;
// a profile with no highlights renders nothing.

export function Highlights({
  username,
  isOwn,
}: {
  username: string;
  isOwn: boolean;
}) {
  const highlights = useHighlights(username);
  const [open, setOpen] = useState<ViewerStory[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState("");

  const myStories = isOwn ? myStoriesFor(username) : [];

  if (highlights.length === 0 && !isOwn) return null;

  const create = () => {
    setError("");
    const made = createHighlight(username, title, picked);
    if (!made) {
      setError("Pick at least one of your stories first.");
      return;
    }
    setAdding(false);
    setTitle("");
    setPicked([]);
  };

  return (
    <>
      <div
        className="mt-3 flex gap-3 overflow-x-auto rounded-xl bg-white px-4 py-4 shadow-vk-card dark:bg-vk-dark-card [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        role="list"
        aria-label="Story highlights"
      >
        {highlights.map((h) => {
          const cover = h.stories[0];
          return (
            <div
              key={h.id}
              role="listitem"
              className="relative flex w-[64px] shrink-0 flex-col items-center gap-1.5"
            >
              <button
                type="button"
                onClick={() =>
                  setOpen(h.stories.map(toViewerStory))
                }
                aria-label={`Highlight: ${h.title}`}
                className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-cyan rounded-full"
              >
                <span className="block rounded-full bg-vk-border p-[2px] dark:bg-vk-dark-border">
                  <img
                    src={assetUrl(cover.image)}
                    alt=""
                    aria-hidden="true"
                    className="h-14 w-14 rounded-full border-2 border-white object-cover dark:border-vk-dark-card"
                  />
                </span>
              </button>
              <span className="w-full truncate text-center text-[11px] font-medium text-vk-text dark:text-vk-dark-text">
                {h.title}
              </span>
              {isOwn && (
                <button
                  type="button"
                  onClick={() => deleteHighlight(username, h.id)}
                  aria-label={`Remove highlight ${h.title}`}
                  className="absolute -right-0.5 -top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-vk-text text-white shadow-vk-over-dark dark:bg-vk-dark-alt"
                >
                  <IconX className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        })}

        {isOwn && (
          <button
            type="button"
            role="listitem"
            onClick={() => setAdding((v) => !v)}
            aria-label="Add a highlight"
            className="flex w-[64px] shrink-0 flex-col items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-cyan"
          >
            <span className="flex h-[60px] w-[60px] items-center justify-center rounded-full border-2 border-dashed border-vk-border text-vk-text-alt2 dark:border-vk-dark-border dark:text-vk-dark-muted">
              <IconPlus className="h-6 w-6" />
            </span>
            <span className="w-full truncate text-center text-[11px] font-medium text-vk-text-alt">
              New
            </span>
          </button>
        )}
      </div>

      {isOwn && adding && (
        <div className="mt-3 rounded-xl bg-white p-5 shadow-vk-card dark:bg-vk-dark-card">
          <h3 className="text-sm font-bold text-vk-text dark:text-vk-dark-text">
            New highlight
          </h3>
          <p className="mt-1 text-sm font-medium leading-6 text-vk-text-alt">
            Pick your stories to save as a chapter on your profile. Stories
            disappear after 24 hours — highlights keep them.
          </p>
          <input
            type="text"
            value={title}
            maxLength={30}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Chapter title, e.g. Cosplay"
            className="mt-3 h-12 w-full rounded-xl border border-vk-border bg-vk-card-alt px-4 text-sm font-semibold outline-none placeholder:text-vk-text-alt2 focus:border-vk-violet dark:border-vk-dark-border dark:bg-vk-dark-alt dark:text-vk-dark-text"
          />
          {myStories.length === 0 ? (
            <p className="mt-3 text-sm font-medium text-vk-text-alt">
              You have no stories yet — post one from the + button and it
              will show up here.
            </p>
          ) : (
            <div className="mt-3 flex gap-3 overflow-x-auto">
              {myStories.map((s) => {
                const selected = picked.includes(s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() =>
                      setPicked((prev) =>
                        selected
                          ? prev.filter((id) => id !== s.id)
                          : [...prev, s.id],
                      )
                    }
                    aria-pressed={selected}
                    className={`relative shrink-0 overflow-hidden rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-cyan ${
                      selected ? "ring-2 ring-vk-violet" : ""
                    }`}
                  >
                    <img
                      src={assetUrl(s.image)}
                      alt=""
                      aria-hidden="true"
                      className="h-24 w-16 object-cover"
                    />
                    {selected && (
                      <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-vk-violet text-[11px] font-bold text-white">
                        ✓
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
          {error && (
            <p role="alert" className="mt-2 text-sm font-bold text-vk-error">
              {error}
            </p>
          )}
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={create}
              disabled={picked.length === 0}
              className="h-12 rounded-[10px] bg-vk-violet px-5 text-sm font-bold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover disabled:opacity-40"
            >
              Save highlight
            </button>
            <button
              type="button"
              onClick={() => setAdding(false)}
              className="h-12 rounded-[10px] px-5 text-sm font-bold text-vk-text-alt hover:bg-vk-highlight dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {open && (
        <StoryViewer
          stories={open}
          startIndex={0}
          onClose={() => setOpen(null)}
          onViewed={() => {}}
        />
      )}
    </>
  );
}
