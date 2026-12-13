"use client";

// "Add to highlight" sheet: pick one of your existing highlights or
// name a new one. Used from the story viewer's own menu and from
// the profile highlights row (after picking a live story there).
// Saving only works while the story is inside its 24h life; the
// backend exempts saved stories from the expiry purge, and its
// error (e.g. story_expired) is shown verbatim here.

import { useEffect, useState } from "react";
import { assetUrl } from "../lib/asset";
import { useAuth } from "../lib/auth";
import {
  MAX_HIGHLIGHT_TITLE,
  addToHighlight,
  createHighlight,
  listHighlights,
  type Highlight,
} from "../lib/highlights-api";
import { RealApiError } from "../lib/real-api";
import { IconCheck, IconPlus, IconX } from "./icons";
import { SafeImage, SafeVideo } from "./SafeMedia";
import { useOverlayFocus } from "../lib/use-overlay-focus";

export function HighlightCover({
  highlight,
  className = "h-full w-full object-cover",
}: {
  highlight: Pick<Highlight, "title" | "cover" | "cover_url">;
  className?: string;
}) {
  const cover = highlight.cover;
  const url = highlight.cover_url ?? cover?.media_url ?? null;
  if (url && cover?.media_type?.startsWith("video/")) {
    return <SafeVideo src={assetUrl(url)} label="" tiny className={className} />;
  }
  if (url) {
    return <SafeImage src={assetUrl(url)} alt="" tiny className={className} />;
  }
  return (
    <span
      aria-hidden="true"
      className="flex h-full w-full items-center justify-center bg-vk-violet text-lg font-bold text-white"
    >
      {(highlight.title.trim()[0] ?? "H").toUpperCase()}
    </span>
  );
}

export function SaveToHighlightSheet({
  postId,
  onClose,
  onSaved,
}: {
  postId: string;
  onClose: () => void;
  onSaved?: (title: string) => void;
}) {
  const { realUser } = useAuth();
  const [highlights, setHighlights] = useState<Highlight[] | null>(null);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  useEffect(() => {
    if (!realUser) return;
    let cancelled = false;
    listHighlights(realUser.username)
      .then((next) => {
        if (!cancelled) setHighlights(next);
      })
      .catch((err) => {
        if (!cancelled) {
          setHighlights([]);
          setError(
            err instanceof RealApiError
              ? err.message
              : "Could not load your highlights.",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [realUser]);

  const panelRef = useOverlayFocus(true, onClose, { focusKey: done });

  const fail = (err: unknown) =>
    setError(
      err instanceof RealApiError
        ? err.message
        : "Could not save to the highlight. Try again.",
    );

  const saveExisting = async (highlight: Highlight) => {
    if (busy) return;
    setBusy(highlight.id);
    setError("");
    try {
      const res = await addToHighlight(highlight.id, postId);
      setDone(
        res.added
          ? `Saved to “${highlight.title}”.`
          : `Already in “${highlight.title}”.`,
      );
      onSaved?.(highlight.title);
    } catch (err) {
      fail(err);
    } finally {
      setBusy("");
    }
  };

  const saveNew = async () => {
    const name = title.trim();
    if (!name || busy) return;
    setBusy("new");
    setError("");
    try {
      const highlight = await createHighlight(name, postId);
      setDone(`Saved to “${highlight.title}”.`);
      onSaved?.(highlight.title);
    } catch (err) {
      fail(err);
    } finally {
      setBusy("");
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120]"
      role="dialog"
      aria-modal="true"
      aria-label="Add to highlight"
    >
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        onClick={onClose}
        className="dx-fade-in absolute inset-0 cursor-default bg-black/60"
      />
      <div ref={panelRef} tabIndex={-1} className="dx-sheet-up absolute inset-x-0 bottom-0 max-h-[88dvh] outline-none overflow-y-auto rounded-t-3xl bg-white px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-2 shadow-vk-over-dark dark:bg-vk-dark-card sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-full sm:max-w-[440px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl sm:pb-5 sm:pt-3">
        <div
          aria-hidden="true"
          className="mx-auto mb-1 h-1.5 w-10 rounded-full bg-vk-border dark:bg-vk-dark-border sm:hidden"
        />
        <div className="flex items-center gap-1 pb-1">
          <span className="w-9 shrink-0" aria-hidden="true" />
          <h2 className="min-w-0 flex-1 text-center text-base font-bold text-vk-text dark:text-vk-dark-text">
            Add to highlight
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="dx-icon-btn -mr-2 shrink-0"
          >
            <IconX className="h-5 w-5" />
          </button>
        </div>
        <p className="px-1 pb-3 text-center text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
          Saved stories stay on your profile after the 24 hours end.
        </p>

        {done ? (
          <div className="px-1 pb-2 text-center">
            <p role="status" className="text-sm font-semibold text-vk-text dark:text-vk-dark-text">
              {done}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="dx-btn dx-btn-primary mt-4 min-h-11 w-full"
            >
              Done
            </button>
          </div>
        ) : (
          <>
            {highlights === null ? (
              <p className="px-1 py-4 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
                Loading your highlights…
              </p>
            ) : highlights.length > 0 ? (
              <ul className="flex flex-col">
                {highlights.map((highlight) => {
                  const contains = highlight.items.some(
                    (item) => item.id === postId,
                  );
                  return (
                    <li key={highlight.id}>
                      <button
                        type="button"
                        disabled={Boolean(busy)}
                        onClick={() => void saveExisting(highlight)}
                        className="flex min-h-14 w-full items-center gap-3 rounded-[14px] px-2 py-2 text-left transition-colors hover:bg-vk-highlight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet disabled:opacity-50 dark:hover:bg-vk-dark-alt"
                      >
                        <span className="block h-11 w-11 shrink-0 overflow-hidden rounded-full">
                          <HighlightCover highlight={highlight} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">
                            {highlight.title}
                          </span>
                          <span className="block text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                            {highlight.item_count}{" "}
                            {highlight.item_count === 1 ? "story" : "stories"}
                            {contains ? " · already saved" : ""}
                          </span>
                        </span>
                        {contains && (
                          <IconCheck className="h-5 w-5 shrink-0 text-vk-violet-ink dark:text-vk-violet-light" />
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="px-1 py-2 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
                No highlights yet. Name your first one below.
              </p>
            )}

            <div className="mt-3 border-t border-vk-divider pt-4 dark:border-vk-dark-border">
              <label
                htmlFor="new-highlight-title"
                className="px-1 text-sm font-semibold text-vk-text dark:text-vk-dark-text"
              >
                New highlight
              </label>
              <div className="mt-2 flex gap-2">
                <input
                  id="new-highlight-title"
                  value={title}
                  onChange={(e) =>
                    setTitle(e.target.value.slice(0, MAX_HIGHLIGHT_TITLE))
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void saveNew();
                  }}
                  placeholder="Title, like Trips or Work"
                  maxLength={MAX_HIGHLIGHT_TITLE}
                  className="min-h-11 min-w-0 flex-1 rounded-full bg-vk-highlight px-4 text-base text-vk-text outline-none placeholder:text-vk-text-alt2 focus:ring-2 focus:ring-vk-violet dark:bg-vk-dark-alt dark:text-vk-dark-text dark:placeholder:text-vk-dark-muted2"
                />
                <button
                  type="button"
                  disabled={!title.trim() || Boolean(busy)}
                  onClick={() => void saveNew()}
                  className="dx-btn dx-btn-primary min-h-11 shrink-0 px-4 disabled:opacity-50"
                >
                  <IconPlus className="h-4 w-4" />
                  Create
                </button>
              </div>
            </div>
            {error && (
              <p role="alert" className="px-1 pt-3 text-sm font-semibold text-vk-error dark:text-vk-error-light">
                {error}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
