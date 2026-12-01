"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  api,
  ApiError,
  displayNameOf,
  timeAgo,
  type CommentView,
  type PostView,
} from "../lib/api";
import { useAuth } from "../lib/auth";
import { Avatar } from "./Avatar";
import { IconComment, IconDots } from "./icons";

export const REACTIONS = [
  { key: "like", emoji: "👍", label: "Like" },
  { key: "love", emoji: "❤️", label: "Love" },
  { key: "haha", emoji: "😂", label: "Haha" },
  { key: "wow", emoji: "😮", label: "Wow" },
  { key: "sad", emoji: "😢", label: "Sad" },
  { key: "angry", emoji: "😡", label: "Angry" },
] as const;

function totalReactions(counts: Record<string, number>): number {
  return Object.values(counts).reduce((a, b) => a + b, 0);
}

export function PostCard({
  post: initialPost,
  defaultCommentsOpen = false,
}: {
  post: PostView;
  defaultCommentsOpen?: boolean;
}) {
  const { user, token } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const loginHref = `/?next=${encodeURIComponent(pathname)}`;
  const [post, setPost] = useState(initialPost);
  const [commentsOpen, setCommentsOpen] = useState(defaultCommentsOpen);
  const [comments, setComments] = useState<CommentView[] | null>(null);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentBody, setCommentBody] = useState("");
  const [replyTo, setReplyTo] = useState<CommentView | null>(null);
  const [commentError, setCommentError] = useState("");
  const [commenting, setCommenting] = useState(false);
  const [reacting, setReacting] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const author = displayNameOf(post.author);

  // Keep the card in sync when the feed refreshes the post (e.g. the
  // silent signed-in refresh after server rendering merges in
  // my_reaction / reaction counts). Local state (comments, menu) is
  // untouched — only the post data is replaced with server truth.
  useEffect(() => {
    setPost(initialPost);
  }, [initialPost]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [menuOpen]);

  const loadComments = useCallback(async () => {
    setCommentsLoading(true);
    try {
      const detail = await api.post(post.id, token);
      setComments(detail.comments);
      setPost(detail.post);
    } catch {
      setComments([]);
    } finally {
      setCommentsLoading(false);
    }
  }, [post.id, token]);

  useEffect(() => {
    if (commentsOpen && comments === null) void loadComments();
  }, [commentsOpen, comments, loadComments]);

  const onReact = async (reaction: string) => {
    // Guests are sent to sign in (and back here) instead of seeing a
    // dead disabled button.
    if (!token) {
      router.push(loginHref);
      return;
    }
    if (reacting) return;
    if (post.my_reaction === reaction) return; // already set
    setReacting(true);
    try {
      const res = await api.react(token, post.id, reaction);
      setPost((p) => ({
        ...p,
        my_reaction: res.my_reaction,
        reaction_counts: res.reaction_counts,
      }));
    } catch {
      // Reaction failures are non-fatal; the counts simply stay as-is.
    } finally {
      setReacting(false);
    }
  };

  const onComment = async () => {
    const text = commentBody.trim();
    if (!token || !text || commenting) return;
    setCommentError("");
    setCommenting(true);
    try {
      const created = await api.comment(token, post.id, {
        body: text,
        parent_id: replyTo ? replyTo.id : undefined,
      });
      setComments((prev) => [...(prev ?? []), created]);
      setPost((p) => ({ ...p, comments_count: p.comments_count + 1 }));
      setCommentBody("");
      setReplyTo(null);
    } catch (err) {
      setCommentError(
        err instanceof ApiError ? err.message : "Could not comment.",
      );
    } finally {
      setCommenting(false);
    }
  };

  const copyPostText = async () => {
    setMenuOpen(false);
    try {
      await navigator.clipboard.writeText(post.body);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard unavailable — nothing to show */
    }
  };

  const topLevel = (comments ?? []).filter((c) => !c.parent_id);
  const repliesOf = (parentId: string) =>
    (comments ?? []).filter((c) => c.parent_id === parentId);

  return (
    <article className="rounded-xl bg-white p-7 shadow-vk-card dark:bg-vk-dark-card">
      <div className="flex items-start gap-3">
        <Link href={`/u/${post.author.username}`} className="shrink-0">
          <Avatar
            username={post.author.username}
            displayName={post.author.display_name}
            avatarUrl={post.author.avatar_url}
          />
        </Link>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <Link
              href={`/u/${post.author.username}`}
              className="text-base font-bold text-vk-text hover:underline dark:text-vk-dark-text"
            >
              {author.name}
            </Link>
            <span className="text-xs font-bold text-vk-text-alt2">
              {timeAgo(post.created_at)}
            </span>
          </div>
          <p className="mt-1 whitespace-pre-wrap break-words text-sm font-medium leading-6 text-vk-text dark:text-vk-dark-text">
            {post.body}
          </p>
        </div>
        <div className="relative shrink-0" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="Post options"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-vk-text-alt2 transition-colors hover:bg-vk-highlight hover:text-vk-text dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
          >
            <IconDots className="h-5 w-5" />
          </button>
          {menuOpen && (
            <div className="absolute right-0 z-10 mt-2 w-44 overflow-hidden rounded-xl bg-white shadow-vk-over-dark dark:bg-vk-dark-card">
              <Link
                href={`/u/${post.author.username}`}
                onClick={() => setMenuOpen(false)}
                className="block px-4 py-2.5 text-sm font-bold text-vk-text hover:bg-vk-highlight dark:text-vk-dark-text dark:hover:bg-vk-dark-alt"
              >
                View profile
              </Link>
              <button
                type="button"
                onClick={() => void copyPostText()}
                className="block w-full px-4 py-2.5 text-left text-sm font-bold text-vk-text hover:bg-vk-highlight dark:text-vk-dark-text dark:hover:bg-vk-dark-alt"
              >
                {copied ? "Copied!" : "Copy post text"}
              </button>
            </div>
          )}
        </div>
      </div>

      {post.image_url && (
        <div className="relative mt-4 aspect-[16/9] w-full overflow-hidden rounded-xl bg-vk-highlight dark:bg-vk-dark-alt">
          <Image
            src={post.image_url}
            alt="Post image"
            fill
            sizes="(max-width: 768px) 100vw, 640px"
            className="object-cover"
            unoptimized
          />
        </div>
      )}

      <div className="mt-4 border-t border-vk-divider pt-4 dark:border-vk-dark-border">
        <div className="flex flex-wrap items-center gap-1.5">
          {REACTIONS.map((r) => {
            const count = post.reaction_counts[r.key] ?? 0;
            const active = post.my_reaction === r.key;
            return (
              <button
                key={r.key}
                type="button"
                onClick={() => void onReact(r.key)}
                title={token ? r.label : "Sign in to react"}
                className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-sm font-bold transition-colors ${
                  active
                    ? "border-vk-cyan bg-vk-cyan text-white shadow-vk-btn-cyan"
                    : "border-vk-border text-vk-text-alt hover:border-vk-text-alt2 hover:bg-vk-highlight dark:border-vk-dark-border dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
                }`}
              >
                <span aria-hidden="true">{r.emoji}</span>
                {count > 0 && <span>{count}</span>}
              </button>
            );
          })}
          <span className="ml-1 text-xs font-bold text-vk-text-alt2">
            {totalReactions(post.reaction_counts)} reactions
          </span>
          <button
            type="button"
            onClick={() => setCommentsOpen((v) => !v)}
            className="ml-auto flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold text-vk-text-alt transition-colors hover:bg-vk-highlight hover:text-vk-text dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
          >
            <IconComment className="h-4 w-4" />
            {post.comments_count} comments
          </button>
        </div>

        {commentsOpen && (
          <div className="mt-4 border-t border-vk-divider pt-4 dark:border-vk-dark-border">
            {commentsLoading && (
              <p className="py-2 text-sm font-medium text-vk-text-alt">
                Loading comments…
              </p>
            )}
            {!commentsLoading && topLevel.length === 0 && (
              <p className="py-2 text-sm font-medium text-vk-text-alt">
                No comments yet — be the first to say something.
              </p>
            )}
            {topLevel.map((c) => (
              <CommentItem
                key={c.id}
                comment={c}
                replies={repliesOf(c.id)}
                signedIn={!!token}
                onReply={(parent) => setReplyTo(parent)}
              />
            ))}

            {token ? (
              <div className="mt-3">
                {replyTo && (
                  <p className="mb-1.5 text-xs font-bold text-vk-text-alt">
                    Replying to{" "}
                    <span className="text-vk-cyan-dark">
                      @{replyTo.author.username}
                    </span>{" "}
                    <button
                      type="button"
                      onClick={() => setReplyTo(null)}
                      className="ml-1 font-bold text-vk-text-alt2 underline"
                    >
                      cancel
                    </button>
                  </p>
                )}
                <div className="flex gap-2">
                  <input
                    value={commentBody}
                    onChange={(e) => setCommentBody(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        void onComment();
                      }
                    }}
                    maxLength={2000}
                    placeholder="Write a comment…"
                    className="h-12 min-w-0 flex-1 rounded-xl border border-vk-border bg-vk-card-alt px-4 text-sm font-medium outline-none placeholder:text-vk-text-alt2 focus:border-vk-violet dark:border-vk-dark-border dark:bg-vk-dark-alt dark:text-vk-dark-text"
                  />
                  <button
                    type="button"
                    onClick={() => void onComment()}
                    disabled={!commentBody.trim() || commenting}
                    className="h-12 shrink-0 rounded-[10px] bg-vk-violet px-4 text-sm font-bold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover disabled:opacity-40"
                  >
                    {commenting ? "…" : "Reply"}
                  </button>
                </div>
                {commentError && (
                  <p role="alert" className="mt-1.5 text-sm font-bold text-vk-error">
                    {commentError}
                  </p>
                )}
              </div>
            ) : (
              <p className="mt-3 text-sm font-medium text-vk-text-alt">
                <Link
                  href={loginHref}
                  className="font-bold text-vk-cyan-dark hover:underline"
                >
                  Sign in
                </Link>{" "}
                to join the conversation.
              </p>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

function CommentItem({
  comment,
  replies,
  signedIn,
  onReply,
}: {
  comment: CommentView;
  replies: CommentView[];
  signedIn: boolean;
  onReply: (parent: CommentView) => void;
}) {
  const author = displayNameOf(comment.author);
  return (
    <div className="py-2">
      <div className="flex items-start gap-2.5">
        <Link href={`/u/${comment.author.username}`} className="shrink-0">
          <Avatar
            username={comment.author.username}
            displayName={comment.author.display_name}
            avatarUrl={comment.author.avatar_url}
            size="sm"
          />
        </Link>
        <div className="min-w-0 flex-1 rounded-xl rounded-tl-sm bg-vk-highlight px-3 py-2 dark:bg-vk-dark-alt">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <Link
              href={`/u/${comment.author.username}`}
              className="text-sm font-bold text-vk-text hover:underline dark:text-vk-dark-text"
            >
              {author.name}
            </Link>
            <span className="text-xs font-bold text-vk-text-alt2">
              {timeAgo(comment.created_at)}
            </span>
          </div>
          <p className="mt-0.5 whitespace-pre-wrap break-words text-sm font-medium leading-6 text-vk-text dark:text-vk-dark-text">
            {comment.body}
          </p>
        </div>
      </div>
      <div className="ml-11 mt-1 flex gap-3">
        {signedIn && (
          <button
            type="button"
            onClick={() => onReply(comment)}
            className="text-xs font-bold text-vk-text-alt hover:text-vk-cyan-dark"
          >
            Reply
          </button>
        )}
      </div>
      {replies.length > 0 && (
        <div className="ml-6 border-l-2 border-vk-divider pl-3 dark:border-vk-dark-border">
          {replies.map((r) => (
            <CommentItem
              key={r.id}
              comment={r}
              replies={[]}
              signedIn={signedIn}
              onReply={onReply}
            />
          ))}
        </div>
      )}
    </div>
  );
}
