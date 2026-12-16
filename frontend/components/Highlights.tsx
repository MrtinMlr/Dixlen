"use client";

// Profile highlights row (Martin, 2026-12-12): saved own stories as
// titled circles under the profile header, Instagram model. Tapping
// a circle plays its stories tap-through in the story viewer --
// expired items included, because saving before the 24h deadline
// exempts a story from the backend purge. Other people's highlights
// render the same way (public endpoint); only the owner gets the
// New circle and the viewer's remove / rename / delete menu rows.

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { assetUrl } from "../lib/asset";
import {
  MAX_HIGHLIGHT_TITLE,
  deleteHighlight,
  listHighlights,
  removeHighlightItem,
  renameHighlight,
  type Highlight,
} from "../lib/highlights-api";
import {
  activeStories,
  humanDeleteError,
  listUserPosts,
  type RealPost,
} from "../lib/posts-api";
import { RealApiError } from "../lib/real-api";
import { HighlightCover, SaveToHighlightSheet } from "./HighlightPicker";
import { StoryViewer, openCreateStory, realToViewerStory } from "./Stories";
import { IconPlus, IconX } from "./icons";
import { SafeImage, SafeVideo } from "./SafeMedia";
import { useOverlayFocus } from "../lib/use-overlay-focus";

export function Highlights({
  username,
  isOwn,
  initialHighlights,
}: {
  username: string;
  isOwn: boolean;
  /** Highlights from an already-loaded profile bundle, when available. */
  initialHighlights?: Highlight[];
}) {
  const [highlights, setHighlights] = useState<Highlight[]>(
    initialHighlights ?? [],
  );
  const [loaded, setLoaded] = useState(Boolean(initialHighlights));
  const [openId, setOpenId] = useState<string | null>(null);
  const [viewerIndex, setViewerIndex] = useState(0);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Owner management sheets: rename / confirm delete / empty highlight.
  const [manage, setManage] = useState<
    | { kind: "rename"; highlight: Highlight }
    | { kind: "delete"; highlight: Highlight }
    | { kind: "empty"; highlight: Highlight }
    | null
  >(null);
  const [renameTitle, setRenameTitle] = useState("");
  // New-highlight flow from the profile: pick a live story first.
  const [pickingStory, setPickingStory] = useState(false);
  const [ownStories, setOwnStories] = useState<RealPost[] | null>(null);
  const [savePostId, setSavePostId] = useState<string | null>(null);
  const viewerIndexRef = useRef(0);

  const load = useCallback(() => {
    listHighlights(username)
      .then((next) => {
        setHighlights(next);
        setLoaded(true);
      })
      .catch(() => {
        // Keep bundle data if the refresh fails; a profile with no
        // highlights and a failed load simply shows no row (owner
        // still gets the New circle below once loaded flag settles).
        setLoaded(true);
      });
  }, [username]);

  useEffect(() => {
    // Bundle-supplied highlights (even an empty list) are already
    // the answer: fetching /highlights again on every profile
    // mount duplicated the bundle. Only fetch when the caller had
    // no bundle, and on later change events below.
    if (initialHighlights === undefined) load();
    const onDeleted = (event: Event) => {
      const id = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (id) {
        setHighlights((prev) =>
          prev.map((h) => {
            const items = h.items.filter((i) => i.id !== id);
            return items.length === h.items.length
              ? h
              : {
                  ...h,
                  items,
                  item_count: items.length,
                  cover: items[0] ?? null,
                  cover_url: items[0]?.media_url ?? null,
                  cover_post_id: items[0]?.id ?? null,
                };
          }),
        );
      }
      load();
    };
    window.addEventListener("dixlen:highlights-changed", load);
    window.addEventListener("dixlen:post-deleted", onDeleted);
    return () => {
      window.removeEventListener("dixlen:highlights-changed", load);
      window.removeEventListener("dixlen:post-deleted", onDeleted);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only gate on initialHighlights
  }, [load]);

  useEffect(() => {
    if (initialHighlights !== undefined) {
      setHighlights(initialHighlights);
      setLoaded(true);
    }
  }, [initialHighlights]);

  const open = highlights.find((h) => h.id === openId) ?? null;

  const fail = (err: unknown) =>
    setError(
      err instanceof RealApiError
        ? err.message
        : "Something went wrong. Try again.",
    );

  const startNew = () => {
    setError("");
    setNotice("");
    setPickingStory(true);
    setOwnStories(null);
    listUserPosts(username, { kind: "story", limit: 60 })
      .then((posts) =>
        setOwnStories(
          activeStories(posts)
            .filter((p) => p.media_url || p.caption)
            .sort((a, b) => a.created_at - b.created_at),
        ),
      )
      .catch((err) => {
        setOwnStories([]);
        fail(err);
      });
  };

  const removeCurrentItem = async () => {
    if (!open || busy) return;
    const item = open.items[Math.min(viewerIndexRef.current, open.items.length - 1)];
    if (!item) return;
    setBusy(true);
    setError("");
    try {
      // Optimistic: the item leaves the circle/cover at once.
      setHighlights((prev) =>
        prev.map((h) =>
          h.id === open.id
            ? {
                ...h,
                items: h.items.filter((i) => i.id !== item.id),
                item_count: Math.max(0, h.item_count - 1),
                cover:
                  h.items.find((i) => i.id !== item.id) ?? null,
                cover_url:
                  h.items.find((i) => i.id !== item.id)?.media_url ?? null,
                cover_post_id:
                  h.items.find((i) => i.id !== item.id)?.id ?? null,
              }
            : h,
        ),
      );
      const updated = await removeHighlightItem(open.id, item.id);
      if (!updated || updated.item_count === 0) {
        setOpenId(null);
        setNotice(
          updated
            ? `Removed. “${open.title}” is empty now.`
            : "Removed from highlight.",
        );
      } else {
        setViewerIndex((i) => Math.min(i, updated.item_count - 1));
        setNotice(`Removed from “${open.title}”.`);
      }
      load();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!manage || manage.kind !== "delete" || busy) return;
    const { highlight } = manage;
    setBusy(true);
    setError("");
    try {
      await deleteHighlight(highlight.id);
      // Circle leaves the row immediately; load() reconciles.
      setHighlights((prev) => prev.filter((h) => h.id !== highlight.id));
      setManage(null);
      setOpenId(null);
      setNotice(`Highlight “${highlight.title}” deleted.`);
      load();
    } catch (err) {
      setError(humanDeleteError(err, "highlight"));
    } finally {
      setBusy(false);
    }
  };

  const confirmRename = async () => {
    if (!manage || manage.kind !== "rename" || busy) return;
    const name = renameTitle.trim();
    if (!name) return;
    setBusy(true);
    setError("");
    try {
      await renameHighlight(manage.highlight.id, name);
      setManage(null);
      setNotice(`Renamed to “${name}”.`);
      load();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  // Nothing to show: other profiles without highlights get no row.
  // The owner always gets the row (at minimum the New circle), but
  // only once we know the load settled, so it never flashes empty.
  if (!isOwn && highlights.length === 0) return null;
  if (isOwn && !loaded && highlights.length === 0) return null;

  return (
    <div className="px-1 pt-5">
      <div
        className="dx-no-scrollbar flex gap-4 overflow-x-auto py-1"
        role="list"
        aria-label="Highlights"
      >
        {isOwn && (
          <button
            type="button"
            role="listitem"
            onClick={startNew}
            className="flex w-16 shrink-0 flex-col items-center gap-1.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet"
            aria-label="New highlight"
          >
            <span className="flex h-16 w-16 items-center justify-center rounded-full border border-vk-border text-vk-text dark:border-vk-dark-border dark:text-vk-dark-text">
              <IconPlus className="h-6 w-6" />
            </span>
            <span className="w-full truncate text-center text-xs text-vk-text dark:text-vk-dark-text">
              New
            </span>
          </button>
        )}
        {highlights.map((highlight) => (
          <button
            key={highlight.id}
            type="button"
            role="listitem"
            onClick={() => {
              setError("");
              setNotice("");
              if (highlight.item_count === 0) {
                if (isOwn) setManage({ kind: "empty", highlight });
                return;
              }
              viewerIndexRef.current = 0;
              setViewerIndex(0);
              setOpenId(highlight.id);
            }}
            className="flex w-16 shrink-0 flex-col items-center gap-1.5 self-start rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet"
            aria-label={`Highlight ${highlight.title}, ${highlight.item_count} ${
              highlight.item_count === 1 ? "story" : "stories"
            }`}
          >
            <span className="block shrink-0 rounded-full border border-vk-border p-[2.5px] dark:border-vk-dark-border">
              <span className="block h-[54px] w-[54px] overflow-hidden rounded-full">
                <HighlightCover highlight={highlight} />
              </span>
            </span>
            <span
              title={highlight.title}
              className="w-16 break-words text-center text-xs font-medium leading-4 text-vk-text dark:text-vk-dark-text"
            >
              {highlight.title}
            </span>
          </button>
        ))}
      </div>

      {notice && (
        <p
          role="status"
          className="mt-3 rounded-[10px] bg-vk-highlight px-4 py-3 text-sm font-medium text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"
        >
          {notice}
        </p>
      )}
      {error && !manage && !pickingStory && (
        <p role="alert" className="mt-3 text-sm font-semibold text-vk-error dark:text-vk-error-light">
          {error}
        </p>
      )}

      {open && open.item_count > 0 && (
        <StoryViewer
          key={open.id}
          stories={open.items.map(realToViewerStory)}
          startIndex={Math.min(viewerIndex, open.items.length - 1)}
          headerLabel={open.title}
          onIndexChange={(i) => {
            viewerIndexRef.current = i;
          }}
          onClose={() => setOpenId(null)}
          onViewed={() => {}}
          onDeleted={(id) => {
            setHighlights((prev) =>
              prev.map((h) => {
                const items = h.items.filter((i) => i.id !== id);
                return items.length === h.items.length
                  ? h
                  : {
                  ...h,
                  items,
                  item_count: items.length,
                  cover: items[0] ?? null,
                  cover_url: items[0]?.media_url ?? null,
                  cover_post_id: items[0]?.id ?? null,
                };
              }),
            );
            setNotice("Story deleted.");
            load();
          }}
          menuItems={
            isOwn
              ? [
                  {
                    label: "Remove from highlight",
                    onClick: () => void removeCurrentItem(),
                  },
                  {
                    label: "Rename highlight",
                    onClick: () => {
                      setRenameTitle(open.title);
                      setManage({ kind: "rename", highlight: open });
                    },
                  },
                  {
                    label: "Delete highlight",
                    danger: true,
                    onClick: () => setManage({ kind: "delete", highlight: open }),
                  },
                ]
              : undefined
          }
        />
      )}

      {/* Pick one of your live stories, then name / choose the
          highlight. Expired stories cannot be picked: unsaved ones
          are already hard-deleted by the backend. */}
      {pickingStory && (
        <Sheet title="New highlight" onClose={() => setPickingStory(false)}>
          {ownStories === null ? (
            <p className="py-4 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
              Loading your stories…
            </p>
          ) : ownStories.length === 0 ? (
            <div className="px-1 pb-2 text-center">
              <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
                Highlights are made from your stories. Publish a story,
                then save it here before its 24 hours end — saved
                stories stay on your profile.
              </p>
              <button
                type="button"
                onClick={() => {
                  setPickingStory(false);
                  openCreateStory();
                }}
                className="dx-btn dx-btn-primary mt-4 min-h-11 w-full"
              >
                Add a story
              </button>
            </div>
          ) : (
            <>
              <p className="px-1 pb-3 text-center text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
                Pick a story to save. It stays on your profile after
                the 24 hours end.
              </p>
              <div className="grid grid-cols-3 gap-2">
                {ownStories.map((story) => (
                  <button
                    key={story.id}
                    type="button"
                    onClick={() => {
                      setPickingStory(false);
                      setSavePostId(story.id);
                    }}
                    className="relative aspect-[3/4] overflow-hidden rounded-2xl bg-vk-highlight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet dark:bg-vk-dark-alt"
                    aria-label={`Save story${story.caption ? `: ${story.caption}` : ""} to a highlight`}
                  >
                    {story.media_url &&
                    story.media_type?.startsWith("video/") ? (
                      <SafeVideo
                        src={assetUrl(story.media_url)}
                        label={`Your story${story.caption ? `: ${story.caption}` : ""}`}
                        caption={story.caption}
                        compact
                        className="h-full w-full object-cover"
                      />
                    ) : story.media_url ? (
                      <SafeImage
                        src={assetUrl(story.media_url)}
                        alt={`Your story${story.caption ? `: ${story.caption}` : ""}`}
                        caption={story.caption}
                        compact
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center p-2 text-center text-xs font-semibold text-vk-text dark:text-vk-dark-text">
                        {story.caption}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </>
          )}
          {error && (
            <p role="alert" className="px-1 pt-3 text-sm font-semibold text-vk-error dark:text-vk-error-light">
              {error}
            </p>
          )}
        </Sheet>
      )}

      {savePostId && (
        <SaveToHighlightSheet
          postId={savePostId}
          onClose={() => setSavePostId(null)}
          onSaved={() => load()}
        />
      )}

      {manage?.kind === "empty" && (
        <Sheet title={manage.highlight.title} onClose={() => setManage(null)}>
          <p className="px-1 pb-2 text-center text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            This highlight is empty. Add a story from its menu while
            viewing it, or delete the highlight.
          </p>
          <div className="flex flex-col gap-1">
            <button
              type="button"
              onClick={() => {
                setRenameTitle(manage.highlight.title);
                setManage({ kind: "rename", highlight: manage.highlight });
              }}
              className="flex min-h-12 w-full items-center rounded-2xl px-4 text-left text-[15px] font-semibold text-vk-text transition-colors hover:bg-vk-highlight dark:text-vk-dark-text dark:hover:bg-vk-dark-alt"
            >
              Rename highlight
            </button>
            <button
              type="button"
              onClick={() =>
                setManage({ kind: "delete", highlight: manage.highlight })
              }
              className="flex min-h-12 w-full items-center rounded-2xl px-4 text-left text-[15px] font-semibold text-vk-error dark:text-vk-error-light transition-colors hover:bg-vk-highlight dark:hover:bg-vk-dark-alt"
            >
              Delete highlight
            </button>
          </div>
        </Sheet>
      )}

      {manage?.kind === "rename" && (
        <Sheet title="Rename highlight" onClose={() => setManage(null)}>
          <div className="flex gap-2 px-1 pb-1">
            <input
              value={renameTitle}
              onChange={(e) =>
                setRenameTitle(e.target.value.slice(0, MAX_HIGHLIGHT_TITLE))
              }
              onKeyDown={(e) => {
                if (e.key === "Enter") void confirmRename();
              }}
              maxLength={MAX_HIGHLIGHT_TITLE}
              data-autofocus
              aria-label="Highlight title"
              className="min-h-11 min-w-0 flex-1 rounded-full bg-vk-highlight px-4 text-base text-vk-text outline-none focus:ring-2 focus:ring-vk-violet dark:bg-vk-dark-alt dark:text-vk-dark-text"
            />
            <button
              type="button"
              disabled={!renameTitle.trim() || busy}
              onClick={() => void confirmRename()}
              className="dx-btn dx-btn-primary min-h-11 shrink-0 px-5 disabled:opacity-50"
            >
              Save
            </button>
          </div>
          {error && (
            <p role="alert" className="px-1 pt-2 text-sm font-semibold text-vk-error dark:text-vk-error-light">
              {error}
            </p>
          )}
        </Sheet>
      )}

      {manage?.kind === "delete" && (
        <Sheet title="Delete highlight?" onClose={() => setManage(null)}>
          <p className="px-1 pb-4 text-center text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            “{manage.highlight.title}” and its place on your profile
            will be deleted. Stories still inside their 24 hours stay
            in your story ring; expired ones this highlight was
            keeping will be deleted for good.
          </p>
          <div className="flex flex-col gap-2 px-1 pb-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => void confirmDelete()}
              className="flex min-h-11 w-full items-center justify-center rounded-full bg-vk-error px-5 text-[15px] font-semibold text-white disabled:opacity-50"
            >
              Delete highlight
            </button>
            <button
              type="button"
              data-autofocus
              onClick={() => setManage(null)}
              className="dx-btn dx-btn-secondary min-h-11 w-full"
            >
              Cancel
            </button>
          </div>
          {error && (
            <p role="alert" className="px-1 pt-2 text-sm font-semibold text-vk-error dark:text-vk-error-light">
              {error}
            </p>
          )}
        </Sheet>
      )}
    </div>
  );
}

function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const panelRef = useOverlayFocus(true, onClose);

  // Portal + z above the story viewer (z-95): delete/rename
  // confirms opened from inside the viewer must never hide under it.
  return createPortal(
    <div
      className="fixed inset-0 z-[120]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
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
        <div className="flex items-center gap-1 pb-2">
          <span className="w-9 shrink-0" aria-hidden="true" />
          <h2 className="min-w-0 flex-1 break-words text-center text-base font-bold text-vk-text dark:text-vk-dark-text">
            {title}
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
        {children}
      </div>
    </div>,
    document.body,
  );
}
