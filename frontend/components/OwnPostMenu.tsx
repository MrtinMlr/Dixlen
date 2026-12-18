"use client";

// Own-post ... menu pieces shared by feed/profile/reels/post
// detail: edit caption (PATCH /posts/:id) and delete own post
// (DELETE /posts/:id). The dropdown flips up when the button sits
// near the viewport bottom so the menu is never cut off.

import { useEffect, useRef, useState } from "react";
import {
  MAX_CAPTION_CHARS,
  deleteRealPost,
  humanDeleteError,
  updatePostCaption,
  type RealPost,
} from "../lib/posts-api";
import { RealApiError } from "../lib/real-api";
import { purgeSavedPost } from "../lib/local-social";
import { IconDelete, IconDots, IconEdit } from "./icons";
import { useOverlayFocus } from "../lib/use-overlay-focus";
import { SheetHandle, useDraggableSheet } from "./DraggableSheet";

/** True when a menu of `menuHeight` would spill past the viewport. */
export function menuOpensUp(button: HTMLElement | null, menuHeight = 220): boolean {
  if (!button) return false;
  const rect = button.getBoundingClientRect();
  return window.innerHeight - rect.bottom < menuHeight && rect.top > menuHeight;
}

export function EditCaptionDialog({
  post,
  onClose,
  onSaved,
}: {
  post: Pick<RealPost, "id" | "caption">;
  onClose: () => void;
  onSaved: (caption: string) => void;
}) {
  const [caption, setCaption] = useState(post.caption);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const areaRef = useRef<HTMLTextAreaElement>(null);

  // Focus the caption field on open; Tab trapped, Escape closes,
  // focus returns to the ... button that opened the menu.
  const panelRef = useOverlayFocus(true, onClose, { initial: "input" });
  const drag = useDraggableSheet(onClose);

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const updated = await updatePostCaption(post.id, caption.trim());
      onSaved(updated.caption);
      onClose();
    } catch (err) {
      setError(
        err instanceof RealApiError ? err.message : "Could not save the caption.",
      );
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label="Edit caption"
    >
      <button
        type="button"
        aria-label="Cancel editing"
        onClick={onClose}
        className="dx-fade-in absolute inset-0 cursor-default bg-black/55"
      />
      <div ref={panelRef} tabIndex={-1} style={drag.sheetStyle} className="dx-sheet-up relative z-10 w-full max-w-[520px] outline-none rounded-t-[24px] bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl dark:bg-vk-dark-card sm:rounded-[24px] sm:pb-5">
        <SheetHandle {...drag.handleProps} className="-mt-3 sm:hidden" />
        <h2 className="text-[17px] font-bold text-vk-text dark:text-vk-dark-text">
          Edit caption
        </h2>
        <label className="mt-3 block">
          <span className="sr-only">Caption</span>
          <textarea
            ref={areaRef}
            value={caption}
            onChange={(event) => setCaption(event.target.value)}
            maxLength={MAX_CAPTION_CHARS}
            rows={5}
            placeholder="Write a caption…"
            className="dx-input w-full resize-y text-[15px] leading-6"
          />
        </label>
        <p className="mt-1 text-right text-xs tabular-nums text-vk-text-alt2 dark:text-vk-dark-muted2">
          {caption.length}/{MAX_CAPTION_CHARS}
        </p>
        {error && (
          <p role="alert" className="mt-2 text-sm font-semibold text-vk-error dark:text-vk-error-light">
            {error}
          </p>
        )}
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="dx-btn dx-btn-secondary min-h-11 flex-1"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving}
            className="dx-btn dx-btn-primary min-h-11 flex-1 disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * The own-post ... menu (edit caption / delete), shared by every
 * surface that shows your own post: "tile" overlays a profile /
 * explore grid tile, "inline" sits in a card/detail header. Feed
 * and post detail carry the same actions in the PostCard menu and
 * reels in its More sheet; all of them edit/delete for real.
 * Only render it for the signed-in user's own posts. The tile link
 * sits underneath; this button stops the tap from opening the post.
 */
export function OwnPostMenu({
  post,
  onDeleted,
  onCaptionSaved,
  variant = "tile",
}: {
  post: RealPost;
  onDeleted?: (id: string) => void;
  onCaptionSaved?: (id: string, caption: string) => void;
  variant?: "tile" | "inline";
}) {
  const [open, setOpen] = useState(false);
  const [opensUp, setOpensUp] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Delete copy follows the real kind (audit-6 #9): deleting a
  // reel says "reel", a story says "story", only a post says post.
  const kindNoun =
    post.kind === "reel" ? "reel" : post.kind === "story" ? "story" : "post";
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Menu keyboard: focus first item on open, arrows move,
  // Escape/Tab close and return focus to the ... button. The
  // delete-confirm view focuses its safe "Keep it" button.
  const menuRef = useOverlayFocus(open, () => {
    setOpen(false);
    setConfirmingDelete(false);
  }, { mode: "menu", focusKey: confirmingDelete });
  useEffect(() => {
    if (!open) return;
    const onDocClick = (event: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
        setConfirmingDelete(false);
      }
    };
    document.addEventListener("pointerdown", onDocClick);
    return () => document.removeEventListener("pointerdown", onDocClick);
  }, [open]);

  const remove = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await deleteRealPost(post.id);
      purgeSavedPost(post.id);
      setOpen(false);
      setConfirmingDelete(false);
      onDeleted?.(post.id);
    } catch (err) {
      if (err instanceof RealApiError && err.status === 404) {
        // Already gone on the server: purge the local orphan
        // (saved copy + parent list entry) instead of leaving a
        // repost/grid ghost behind (audit-6 #4).
        purgeSavedPost(post.id);
        setOpen(false);
        setConfirmingDelete(false);
        onDeleted?.(post.id);
        return;
      }
      setError(humanDeleteError(err, kindNoun));
      setBusy(false);
    }
  };

  return (
    <div
      ref={wrapRef}
      className={
        variant === "tile" ? "absolute bottom-1.5 right-1.5 z-20" : "relative z-20"
      }
    >
      <button
        ref={buttonRef}
        type="button"
        aria-label={`Your ${kindNoun} options`}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setOpensUp(menuOpensUp(buttonRef.current, 200));
          setConfirmingDelete(false);
          setOpen((value) => !value);
        }}
        className={
          variant === "tile"
            ? "flex h-11 w-11 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm transition-colors hover:bg-black/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet"
            : "dx-icon-btn"
        }
      >
        <IconDots className="h-5 w-5" />
      </button>
      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={`Your ${kindNoun} options`}
          className={`dx-menu absolute right-0 z-30 w-56 max-w-[calc(100vw-2rem)] ${
            opensUp ? "bottom-full mb-1" : "top-full mt-1"
          }`}
          onClick={(event) => event.stopPropagation()}
        >
          {confirmingDelete ? (
            <div className="px-3 py-2">
              <p className="text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
                Delete this {kindNoun}?
              </p>
              <p className="mt-1 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
                It will be removed for everyone, with its comments,
                likes and reposts.
              </p>
              {error && (
                <p role="alert" className="mt-2 text-sm font-semibold text-vk-error dark:text-vk-error-light">
                  {error}
                </p>
              )}
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  data-autofocus
                  onClick={() => setConfirmingDelete(false)}
                  className="dx-btn dx-btn-secondary min-h-11 flex-1"
                >
                  Keep it
                </button>
                <button
                  type="button"
                  onClick={() => void remove()}
                  disabled={busy}
                  className="dx-btn min-h-11 flex-1 bg-vk-error text-white hover:bg-vk-red-hover disabled:opacity-50"
                >
                  {busy ? "Deleting…" : "Delete"}
                </button>
              </div>
            </div>
          ) : (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  setEditing(true);
                }}
                className="dx-menu-item"
              >
                <IconEdit className="h-4 w-4 shrink-0" />
                Edit caption
              </button>
              <button type="button" role="menuitem" className="dx-menu-item" onClick={() => { try{ const cur=localStorage.getItem("dixlen-pinned-post"); if(cur===post.id) localStorage.removeItem("dixlen-pinned-post"); else localStorage.setItem("dixlen-pinned-post", post.id);}catch{} setOpen(false); }}>
                Pin to profile
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => setConfirmingDelete(true)}
                className="dx-menu-item text-vk-error dark:text-vk-error-light"
              >
                <IconDelete className="h-4 w-4 shrink-0" />
                Delete {kindNoun}
              </button>
            </>
          )}
        </div>
      )}
      {editing && (
        <EditCaptionDialog
          post={post}
          onClose={() => setEditing(false)}
          onSaved={(caption) => onCaptionSaved?.(post.id, caption)}
        />
      )}
    </div>
  );
}

/** Profile/explore grid-tile spelling of OwnPostMenu. */
export function OwnPostTileMenu(props: {
  post: RealPost;
  onDeleted?: (id: string) => void;
  onCaptionSaved?: (id: string, caption: string) => void;
}) {
  return <OwnPostMenu {...props} variant="tile" />;
}
