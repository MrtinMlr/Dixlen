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
import { IconComment, IconDots, IconHeart, IconImage, IconShare } from "./icons";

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

// Demo-only rich media tile (video / GIF / photo). No external embeds:
// a video tile is a gradient card with a play mark that links out to
// the video page; a GIF tile is a gradient card, never a dead embed.
function MediaTile({
  media,
}: {
  media: NonNullable<PostView["media"]>;
}) {
  const gradient =
    media.kind === "video"
      ? "from-vk-violet to-vk-cyan"
      : media.kind === "gif"
        ? "from-amber-500 to-rose-500"
        : "from-sky-500 to-emerald-500";
  const inner = (
    <>
      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/20">
        {media.kind === "video" ? (
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="ml-1 h-7 w-7 text-white">
            <path d="M8 5.5v13l11-6.5z" />
          </svg>
        ) : media.kind === "gif" ? (
          <span className="text-base font-black tracking-wide text-white">GIF</span>
        ) : (
          <IconImage className="h-7 w-7 text-white" />
        )}
      </span>
      <span className="mt-3 block max-w-full truncate px-4 text-center text-sm font-bold text-white">
        {media.title}
      </span>
    </>
  );
  const cls = `mt-4 flex aspect-[16/9] w-full flex-col items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br shadow-vk-card ${gradient}`;
  if (media.kind === "video" && media.url) {
    return (
      <a href={media.url} target="_blank" rel="noreferrer" className={cls} aria-label={`Watch video: ${media.title}`}>
        {inner}
      </a>
    );
  }
  return (
    <div className={cls} role="img" aria-label={media.title}>
      {inner}
    </div>
  );
}

// Demo-only poll box. Voting is local state (the real API has no poll
// endpoint yet) — picking an option shows the results.
function PollBox({ poll }: { poll: NonNullable<PostView["poll"]> }) {
  const [voted, setVoted] = useState<number | null>(null);
  const [options, setOptions] = useState(poll.options);
  const total = options.reduce((a, o) => a + o.votes, 0);
  const vote = (i: number) => {
    if (voted !== null) return;
    setVoted(i);
    setOptions((prev) =>
      prev.map((o, j) => (j === i ? { ...o, votes: o.votes + 1 } : o)),
    );
  };
  return (
    <div className="mt-4 rounded-xl border border-vk-border bg-vk-card-alt p-5 dark:border-vk-dark-border dark:bg-vk-dark-alt">
      <p className="text-base font-bold text-vk-text dark:text-vk-dark-text">
        {poll.question}
      </p>
      <p className="mt-0.5 text-xs font-bold text-vk-text-alt2">
        Poll ends {timeAgo(poll.ends_at)}
      </p>
      <div className="mt-4 space-y-2.5">
        {options.map((o, i) => {
          const pct = total > 0 ? Math.round((o.votes / total) * 100) : 0;
          const selected = voted === i;
          return (
            <button
              key={o.label}
              type="button"
              onClick={() => vote(i)}
              disabled={voted !== null}
              className={`relative block w-full overflow-hidden rounded-[10px] border px-4 py-2.5 text-left text-sm font-bold transition-colors ${
                selected
                  ? "border-vk-violet bg-vk-violet/10 text-vk-violet dark:text-vk-cyan-light"
                  : "border-vk-border bg-white text-vk-text hover:border-vk-violet dark:border-vk-dark-border dark:bg-vk-dark-card dark:text-vk-dark-text"
              }`}
            >
              {voted !== null && (
                <span
                  aria-hidden="true"
                  className="absolute inset-y-0 left-0 bg-vk-violet/10 dark:bg-vk-cyan/10"
                  style={{ width: `${pct}%` }}
                />
              )}
              <span className="relative flex items-center justify-between gap-2">
                <span>{o.label}</span>
                {voted !== null && (
                  <span className="text-xs font-bold text-vk-text-alt2">
                    {pct}% · {o.votes} vote{o.votes === 1 ? "" : "s"}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
      {voted === null ? (
        <p className="mt-3 text-xs font-bold text-vk-text-alt2">
          Pick an option to see the results.
        </p>
      ) : (
        <p className="mt-3 text-xs font-bold text-vk-cyan-dark">
          Thanks for voting — {total} votes so far.
        </p>
      )}
    </div>
  );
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
  // A post image that fails to load (e.g. a static asset not deployed
  // yet in the Pages demo) hides instead of showing a broken image.
  const [imageFailed, setImageFailed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);

  const author = displayNameOf(post.author);

  // Keep the card in sync when the feed refreshes the post (e.g. the
  // silent signed-in refresh after server rendering merges in
  // my_reaction / reaction counts). Local state (comments, menu) is
  // untouched — only the post data is replaced with server truth.
  useEffect(() => {
    setPost(initialPost);
  }, [initialPost]);

  useEffect(() => {
    if (!menuOpen && !pickerOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setPickerOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [menuOpen, pickerOpen]);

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

  const sharePost = async () => {
    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}/posts/${post.id}`,
      );
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 2000);
    } catch {
      /* clipboard unavailable — nothing to show */
    }
  };

  const topLevel = (comments ?? []).filter((c) => !c.parent_id);
  const repliesOf = (parentId: string) =>
    (comments ?? []).filter((c) => c.parent_id === parentId);
  const total = totalReactions(post.reaction_counts);
  const myReaction = REACTIONS.find((r) => r.key === post.my_reaction);
  // The three most-used reactions, for the quiet summary line.
  const topReactions = [...REACTIONS]
    .map((r) => ({ ...r, count: post.reaction_counts[r.key] ?? 0 }))
    .filter((r) => r.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 3);

  return (
    <article className="rounded-xl bg-white p-5 shadow-vk-card sm:p-7 dark:bg-vk-dark-card">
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

      {post.media && <MediaTile media={post.media} />}

      {post.poll && <PollBox poll={post.poll} />}

      {post.image_url && !imageFailed && (
        <div className="relative mt-4 aspect-[16/9] w-full overflow-hidden rounded-xl bg-vk-highlight dark:bg-vk-dark-alt">
          <Image
            src={post.image_url}
            alt="Post image"
            fill
            sizes="(max-width: 768px) 100vw, 640px"
            className="object-cover"
            unoptimized
            onError={() => setImageFailed(true)}
          />
        </div>
      )}

      <div className="mt-4 border-t border-vk-divider pt-4 dark:border-vk-dark-border">
        {total > 0 && (
          <p className="text-xs font-bold text-vk-text-alt2">
            <span aria-hidden="true" className="mr-1.5 text-sm">
              {topReactions.map((r) => r.emoji).join(" ")}
            </span>
            {total} reaction{total === 1 ? "" : "s"}
          </p>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-1">
          <div className="relative" ref={pickerRef}>
            <button
              type="button"
              onClick={() => {
                if (!token) {
                  router.push(loginHref);
                  return;
                }
                setPickerOpen((v) => !v);
              }}
              aria-label={
                myReaction
                  ? `Your reaction: ${myReaction.label}`
                  : "React to this post"
              }
              aria-expanded={pickerOpen}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-bold transition-colors ${
                myReaction
                  ? "text-vk-cyan-dark hover:bg-vk-highlight dark:text-vk-cyan-light dark:hover:bg-vk-dark-alt"
                  : "text-vk-text-alt hover:bg-vk-highlight hover:text-vk-text dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
              }`}
            >
              {myReaction ? (
                <>
                  <span aria-hidden="true">{myReaction.emoji}</span>
                  {myReaction.label}
                </>
              ) : (
                <>
                  <IconHeart className="h-5 w-5" />
                  React
                </>
              )}
            </button>
            {pickerOpen && (
              <div className="absolute bottom-full left-0 z-10 mb-2 flex gap-1 rounded-full bg-white p-1.5 shadow-vk-over-dark dark:bg-vk-dark-card">
                {REACTIONS.map((r) => (
                  <button
                    key={r.key}
                    type="button"
                    title={r.label}
                    aria-label={r.label}
                    onClick={() => {
                      setPickerOpen(false);
                      void onReact(r.key);
                    }}
                    className={`flex h-9 w-9 items-center justify-center rounded-full text-lg transition-transform hover:scale-125 ${
                      post.my_reaction === r.key
                        ? "bg-vk-cyan/15 ring-2 ring-vk-cyan"
                        : ""
                    }`}
                  >
                    {r.emoji}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setCommentsOpen((v) => !v)}
            className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-bold text-vk-text-alt transition-colors hover:bg-vk-highlight hover:text-vk-text dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
          >
            <IconComment className="h-5 w-5" />
            {post.comments_count > 0
              ? `${post.comments_count} comment${post.comments_count === 1 ? "" : "s"}`
              : "Comment"}
          </button>
          <button
            type="button"
            onClick={() => void sharePost()}
            className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-bold text-vk-text-alt transition-colors hover:bg-vk-highlight hover:text-vk-text dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
          >
            <IconShare className="h-5 w-5" />
            {linkCopied ? "Link copied" : "Share"}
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
