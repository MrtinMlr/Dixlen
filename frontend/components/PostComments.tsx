"use client";

// Real post comments (backend migration 0015), one component for
// every surface: the feed/post-detail card ("card", light) and the
// reels bottom sheet ("sheet", dark). Lists avatar + name + time,
// adds a comment, and deletes comments you wrote or comments on
// your own post (the backend enforces both). Counts are reported
// up via onCountChange so the comment button stays honest.

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { timeAgo } from "../lib/api";
import { loginHref } from "../lib/login-href";
import { useAuth } from "../lib/auth";
import {
  MAX_COMMENT_CHARS,
  createPostComment,
  deletePostComment,
  humanDeleteError,
  listPostComments,
  type RealComment,
} from "../lib/posts-api";
import { profileHref } from "../lib/profile-link";
import { RealApiError } from "../lib/real-api";
import { Avatar } from "./Avatar";
import { IconDelete } from "./icons";

export function PostComments({
  postId,
  postAuthorUsername,
  variant = "card",
  initialCount,
  onCountChange,
}: {
  postId: string;
  postAuthorUsername: string;
  variant?: "card" | "sheet";
  /** Count the parent button already shows (server value on load). */
  initialCount?: number;
  onCountChange?: (count: number) => void;
}) {
  const { user, realUser } = useAuth();
  const meUsername = realUser?.username ?? user?.username ?? null;
  const isPostAuthor = meUsername !== null && meUsername === postAuthorUsername;
  const dark = variant === "sheet";

  const [comments, setComments] = useState<RealComment[] | null>(null);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState("");
  const [posting, setPosting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const countRef = useRef(onCountChange);
  countRef.current = onCountChange;
  // Last count the parent button shows, so optimistic add/delete
  // can move it immediately and roll it back exactly on error.
  const knownCountRef = useRef<number | null>(initialCount ?? null);
  const reportCount = useCallback((count: number | null) => {
    if (count === null || !Number.isFinite(count)) return;
    const next = Math.max(0, Math.floor(count));
    knownCountRef.current = next;
    countRef.current?.(next);
  }, []);

  const load = useCallback(async () => {
    setError("");
    try {
      const res = await listPostComments(postId);
      setComments(res.comments);
      reportCount(res.comment_count);
    } catch (err) {
      setComments((prev) => prev ?? []);
      setError(
        err instanceof RealApiError
          ? err.message
          : "Comments could not load. Check your connection.",
      );
    }
  }, [postId, reportCount]);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async () => {
    const text = draft.trim();
    if (!text || posting) return;
    if (!realUser) {
      setError("Log in to comment.");
      return;
    }
    setPosting(true);
    setError("");
    // Optimistic: the comment and the count move now, then the
    // server response replaces the temp row and reconciles the
    // count. On error both roll back and the draft comes back.
    const tempId = `temp-${crypto.randomUUID()}`;
    const optimistic: RealComment = {
      id: tempId,
      post_id: postId,
      body: text,
      created_at: Date.now(),
      author_id: realUser.id,
      mine: true,
      author: {
        id: realUser.id,
        username: realUser.username,
        display_name: realUser.display_name,
        avatar_url: user?.avatar_url ?? null,
      },
    };
    const previousCount = knownCountRef.current;
    setComments((prev) => [...(prev ?? []), optimistic]);
    if (previousCount !== null) reportCount(previousCount + 1);
    setDraft("");
    requestAnimationFrame(() => {
      listRef.current?.scrollTo({
        top: listRef.current.scrollHeight,
        behavior: "smooth",
      });
    });
    try {
      const res = await createPostComment(postId, text);
      setComments((prev) =>
        (prev ?? []).map((c) => (c.id === tempId ? res.comment : c)),
      );
      // Server count wins; if it sent none, the optimistic count
      // (already reported) stands.
      reportCount(res.comment_count);
    } catch (err) {
      setComments((prev) => (prev ?? []).filter((c) => c.id !== tempId));
      reportCount(previousCount);
      setDraft((prev) => prev || text);
      setError(
        err instanceof RealApiError ? err.message : "Could not post that comment.",
      );
    } finally {
      setPosting(false);
    }
  };

  const remove = async (comment: RealComment) => {
    if (deletingId || comment.id.startsWith("temp-")) return;
    setDeletingId(comment.id);
    setError("");
    // Optimistic delete with exact rollback (same index, same
    // count) if the server refuses.
    const index = (comments ?? []).findIndex((c) => c.id === comment.id);
    const previousCount = knownCountRef.current;
    setComments((prev) => (prev ?? []).filter((c) => c.id !== comment.id));
    if (previousCount !== null) reportCount(previousCount - 1);
    try {
      const res = await deletePostComment(postId, comment.id);
      reportCount(res.comment_count);
    } catch (err) {
      setComments((prev) => {
        const next = [...(prev ?? [])];
        next.splice(Math.max(0, index), 0, comment);
        return next;
      });
      reportCount(previousCount);
      setError(humanDeleteError(err, "comment"));
    } finally {
      setDeletingId(null);
    }
  };

  const muted = dark
    ? "text-white/55"
    : "text-vk-text-alt dark:text-vk-dark-muted";
  const bodyText = dark ? "text-white" : "text-vk-text dark:text-vk-dark-text";

  return (
    <div className={dark ? "flex min-h-0 flex-1 flex-col" : ""}>
      <ul
        ref={listRef}
        className={
          dark
            ? "dx-no-scrollbar min-h-0 flex-1 overflow-y-auto px-5 pb-3 pt-2"
            : "max-h-[420px] overflow-y-auto"
        }
        aria-label="Comments"
      >
        {comments === null && (
          <li className={`py-6 text-center text-sm ${muted}`} role="status">
            Loading comments…
          </li>
        )}
        {comments !== null && comments.length === 0 && !error && (
          <li className="py-8 text-center">
            <p className={`font-bold ${bodyText}`}>No comments yet</p>
            <p className={`mt-1 text-sm ${muted}`}>
              Be the first to say something.
            </p>
          </li>
        )}
        {(comments ?? []).map((comment) => {
          const canDelete =
            isPostAuthor ||
            comment.mine === true ||
            (meUsername !== null && comment.author.username === meUsername);
          return (
            <li key={comment.id} className="flex gap-3 py-3">
              <Link
                href={profileHref(comment.author.username)}
                className="shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet"
                aria-label={`${comment.author.display_name || comment.author.username}'s profile`}
              >
                <Avatar
                  username={comment.author.username}
                  displayName={comment.author.display_name}
                  avatarUrl={comment.author.avatar_url}
                  isBot={Boolean(comment.author.is_bot)}
                  size="sm"
                  pixelSize={40}
                  ring={false}
                />
              </Link>
              <div className="min-w-0 flex-1">
                <p className={`text-sm ${bodyText}`}>
                  <Link
                    href={profileHref(comment.author.username)}
                    className="font-bold hover:underline"
                  >
                    {comment.author.display_name || comment.author.username}
                  </Link>{" "}
                  <span className={muted}>
                    @{comment.author.username} ·{" "}
                    {timeAgo(new Date(comment.created_at).toISOString())}
                  </span>
                </p>
                <p
                  className={`mt-0.5 whitespace-pre-wrap break-words text-[15px] leading-5 ${bodyText}`}
                >
                  {comment.body}
                </p>
              </div>
              {canDelete && confirmingId === comment.id ? (
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <span className={`text-[13px] font-semibold ${bodyText}`}>
                    Delete this comment?
                  </span>
                  <span className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => setConfirmingId(null)}
                      className={`flex min-h-11 items-center rounded-full px-3 text-sm font-semibold ${dark ? "text-white/70 hover:bg-white/10" : "text-vk-text-alt hover:bg-vk-highlight dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"}`}
                    >
                      Keep
                    </button>
                    <button
                      type="button"
                      disabled={deletingId === comment.id}
                      onClick={() => {
                        setConfirmingId(null);
                        void remove(comment);
                      }}
                      className="flex min-h-11 items-center rounded-full bg-vk-error px-3 text-sm font-semibold text-white disabled:opacity-50"
                    >
                      {deletingId === comment.id ? "Deleting…" : "Delete"}
                    </button>
                  </span>
                </span>
              ) : canDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmingId(comment.id)}
                  disabled={deletingId === comment.id}
                  aria-label={
                    comment.author.username === meUsername
                      ? "Delete your comment"
                      : `Delete comment by @${comment.author.username}`
                  }
                  title="Delete comment"
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-50 ${
                    dark
                      ? "text-white/60 hover:bg-white/10 hover:text-red-400"
                      : "text-vk-text-alt2 hover:bg-vk-highlight hover:text-vk-error dark:text-vk-dark-muted2 dark:hover:text-vk-error-light dark:hover:bg-vk-dark-alt"
                  }`}
                >
                  <IconDelete className="h-5 w-5" />
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>

      {error && (
        <p
          role="alert"
          className={`px-1 pb-2 text-sm font-semibold ${dark ? "text-red-400" : "text-vk-error dark:text-vk-error-light"}`}
        >
          {error}{" "}
          {comments !== null && comments.length === 0 && (
            <button
              type="button"
              onClick={() => void load()}
              className="underline"
            >
              Try again
            </button>
          )}
        </p>
      )}

      <div
        className={
          dark
            ? "shrink-0 border-t border-white/10 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3"
            : "border-t border-vk-divider pt-3 dark:border-vk-dark-border"
        }
      >
        {realUser ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
            className="flex items-center gap-2.5"
          >
            <Avatar
              username={realUser.username}
              displayName={realUser.display_name}
              avatarUrl={user?.avatar_url ?? null}
              size="sm"
              pixelSize={40}
              ring={false}
            />
            <label
              className={`flex min-h-12 min-w-0 flex-1 items-center rounded-full border px-4 ${
                dark
                  ? "border-white/25"
                  : "border-vk-border dark:border-vk-dark-border"
              }`}
            >
              <span className="sr-only">Add a comment</span>
              <input
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                maxLength={MAX_COMMENT_CHARS}
                placeholder={`Add a comment for ${postAuthorUsername}`}
                className={`min-w-0 flex-1 bg-transparent text-[15px] outline-none ${
                  dark
                    ? "text-white placeholder:text-white/55"
                    : "text-vk-text placeholder:text-vk-text-alt2 dark:text-vk-dark-text dark:placeholder:text-vk-dark-muted2"
                }`}
              />
            </label>
            {/* Send is always visible (disabled until there is
                text), never appearing only after typing starts. */}
            <button
              type="submit"
              disabled={posting || !draft.trim()}
              aria-label="Send comment"
              className={`min-h-11 shrink-0 rounded-full px-4 font-bold transition-opacity disabled:opacity-40 ${
                dark
                  ? "bg-sky-500 text-white"
                  : "bg-vk-violet text-white"
              }`}
            >
              {posting ? "Posting…" : "Post"}
            </button>
          </form>
        ) : (
          <p className={`pb-1 text-sm ${muted}`}>
            <Link href={loginHref()} className="font-semibold text-vk-violet-ink dark:text-vk-violet-light hover:underline">
              Log in
            </Link>{" "}
            to join the conversation.
          </p>
        )}
      </div>
    </div>
  );
}
