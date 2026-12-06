"use client";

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
import { assetUrl } from "../lib/asset";
import {
  demoGroupById,
  getCarouselImages,
  whyForPost,
} from "../lib/demo-feed";
import {
  collectionsContaining,
  collectionsFor,
  createCollection,
  isPostSaved,
  removePostFromCollection,
  savePostToCollection,
} from "../lib/demo-identity";
import { levelForPoints } from "../lib/rank";
import { Avatar } from "./Avatar";
import { IconDots, IconImage, IconInfo, IconVerified } from "./icons";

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

function youtubeId(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.hostname.includes("youtu.be")) return u.pathname.slice(1) || null;
    return u.searchParams.get("v");
  } catch {
    return null;
  }
}

// Demo-only rich media, rendered like the theme's full-bleed post media:
// a real YouTube embed for video, a real image for photo, and the GIF
// still on a dark tile (no real GIF asset ships in the template zip —
// the Forum illustrations are 64x64, so they show as a still, not a
// full-bleed image). A failed image falls back to a dark tile.
function MediaTile({
  media,
}: {
  media: NonNullable<PostView["media"]>;
}) {
  const [failed, setFailed] = useState(false);
  const darkTile = (
    <div className="flex aspect-video w-full flex-col items-center justify-center bg-vk-text px-4 dark:bg-vk-dark-alt">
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
    </div>
  );

  if (media.kind === "video") {
    const id = youtubeId(media.url);
    if (id) {
      return (
        <div className="mt-4 -mx-5 w-[calc(100%+2.5rem)] sm:-mx-7 sm:w-[calc(100%+3.5rem)]">
          <iframe
            src={`https://www.youtube.com/embed/${id}`}
            title={media.title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            className="aspect-video w-full border-0"
          />
        </div>
      );
    }
    return (
      <div className="mt-4 -mx-5 w-[calc(100%+2.5rem)] sm:-mx-7 sm:w-[calc(100%+3.5rem)]">
        {media.url ? (
          <a href={media.url} target="_blank" rel="noreferrer" aria-label={`Watch video: ${media.title}`}>
            {darkTile}
          </a>
        ) : (
          darkTile
        )}
      </div>
    );
  }

  if (media.kind === "gif") {
    return (
      <div className="relative mt-4 -mx-5 w-[calc(100%+2.5rem)] sm:-mx-7 sm:w-[calc(100%+3.5rem)]">
        <div className="flex aspect-video w-full flex-col items-center justify-center bg-vk-text px-4 dark:bg-vk-dark-alt">
          {media.url && !failed ? (
            <img
              src={media.url}
              alt={media.title}
              className="h-40 w-40 object-contain"
              onError={() => setFailed(true)}
            />
          ) : (
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/20 text-base font-black tracking-wide text-white">
              GIF
            </span>
          )}
          <span className="mt-3 block max-w-full truncate px-4 text-center text-sm font-bold text-white">
            {media.title}
          </span>
        </div>
        <span className="absolute bottom-3 left-3 rounded-md bg-black/60 px-2 py-1 text-[11px] font-bold text-white">
          GIF
        </span>
      </div>
    );
  }

  // photo
  if (media.url && !failed) {
    return (
      <div className="mt-4 -mx-5 w-[calc(100%+2.5rem)] sm:-mx-7 sm:w-[calc(100%+3.5rem)]">
        <img
          src={media.url}
          alt={media.title}
          className="block h-auto w-full"
          onError={() => setFailed(true)}
        />
      </div>
    );
  }
  return (
    <div className="mt-4 -mx-5 w-[calc(100%+2.5rem)] sm:-mx-7 sm:w-[calc(100%+3.5rem)]">
      {darkTile}
    </div>
  );
}

// Demo-only poll, as the theme's .poll-box: a nested box (32px/28px,
// over-box shadow) with the question, the options as bordered rows, a
// 140px Vote button, and results as gradient progress bars
// (#615DFA→#41EFFF on #E7E8EE) with a meta line under each. Voting is
// local state (the real API has no poll endpoint yet).
function PollBox({ poll }: { poll: NonNullable<PostView["poll"]> }) {
  const [selected, setSelected] = useState<number | null>(null);
  const [voted, setVoted] = useState<number | null>(null);
  const [options, setOptions] = useState(poll.options);
  const total = options.reduce((a, o) => a + o.votes, 0);
  const vote = () => {
    if (selected === null || voted !== null) return;
    setVoted(selected);
    setOptions((prev) =>
      prev.map((o, j) => (j === selected ? { ...o, votes: o.votes + 1 } : o)),
    );
  };
  return (
    <div className="mt-4 rounded-xl bg-white px-7 py-8 shadow-vk-over dark:bg-vk-dark-card">
      <p className="text-base font-bold text-vk-text dark:text-vk-dark-text">
        {poll.question}
      </p>
      <p className="mt-1 text-sm font-medium leading-6 text-vk-text-alt">
        Poll ends {timeAgo(poll.ends_at)}
      </p>
      {voted === null ? (
        <div className="mt-7 space-y-2.5">
          {options.map((o, i) => (
            <button
              key={o.label}
              type="button"
              onClick={() => setSelected(i)}
              aria-pressed={selected === i}
              className={`flex h-[54px] w-full items-center rounded-xl border px-[18px] text-left text-base font-bold transition-colors ${
                selected === i
                  ? "border-vk-violet bg-vk-violet/5 text-vk-violet dark:text-vk-cyan-light"
                  : "border-vk-border bg-white text-vk-text hover:border-vk-violet dark:border-vk-dark-border dark:bg-vk-dark-card dark:text-vk-dark-text"
              }`}
            >
              {o.label}
            </button>
          ))}
          <div className="pt-7">
            <button
              type="button"
              onClick={vote}
              disabled={selected === null}
              className="h-12 w-[140px] rounded-[10px] bg-vk-violet text-sm font-bold text-white shadow-vk-btn-violet transition-colors hover:bg-vk-violet-hover disabled:opacity-40"
            >
              Vote
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-7 space-y-[22px]">
          {options.map((o, i) => {
            const pct = total > 0 ? Math.round((o.votes / total) * 100) : 0;
            return (
              <div key={o.label}>
                <div className="h-1 w-full max-w-[472px] overflow-hidden rounded-full bg-vk-progress-track">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-vk-violet to-vk-cyan-light"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <p className="mt-2.5 text-sm font-bold text-vk-text dark:text-vk-dark-text">
                  {o.label}
                  <span className="ml-2 font-medium text-vk-text-alt">
                    {pct}% · {o.votes} vote{o.votes === 1 ? "" : "s"}
                    {voted === i ? " · Your vote" : ""}
                  </span>
                </p>
              </div>
            );
          })}
          <p className="text-xs font-bold text-vk-cyan-dark">
            Thanks for voting — {total} votes so far.
          </p>
        </div>
      )}
    </div>
  );
}

// The action sentence after the author's name, from the post's activity
// kind / media / poll — the theme's feed shows "posted an update",
// "uploaded a video", "replied to the topic …", "joined the group …",
// "shared a post", not a bare name + timestamp.
function ActionSentence({ post }: { post: PostView }) {
  const target = post.activity_target ? (
    <Link
      href={post.activity_target_href ?? "#"}
      className="font-semibold text-vk-cyan hover:underline"
    >
      {post.activity_target}
    </Link>
  ) : null;
  const text = (s: string) => (
    <span className="font-medium text-vk-text-alt">{s} </span>
  );
  switch (post.activity_kind) {
    case "forum_topic":
      return (
        <>
          {text("started the topic")}
          {target}
        </>
      );
    case "forum_reply":
      return (
        <>
          {text("replied to the topic")}
          {target}
        </>
      );
    case "new_group":
      return (
        <>
          {text("created the group")}
          {target}
        </>
      );
    case "joined_group":
      return (
        <>
          {text("joined the group")}
          {target}
        </>
      );
    case "share":
      return (
        <>
          {text("shared")}
          {target}
        </>
      );
    case "friendship":
      return (
        <>
          {text("became friends with")}
          {target}
        </>
      );
    default:
      break;
  }
  if (post.media?.kind === "video") return text("uploaded a video");
  if (post.media?.kind === "gif") return text("shared a GIF");
  if (post.media?.kind === "photo" || post.image_url) return text("shared a photo");
  if (post.poll) return text("created a poll");
  return text("posted an update");
}

export function PostCard({
  post: initialPost,
  defaultCommentsOpen = false,
}: {
  post: PostView;
  defaultCommentsOpen?: boolean;
}) {
  const { token, user: me } = useAuth();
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
  const [menuView, setMenuView] = useState<"main" | "save">("main");
  const [newCollectionName, setNewCollectionName] = useState("");
  const [whyOpen, setWhyOpen] = useState(false);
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
  // The three most-used reactions, for the footer faces.
  const topReactions = [...REACTIONS]
    .map((r) => ({ ...r, count: post.reaction_counts[r.key] ?? 0 }))
    .filter((r) => r.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 3);
  const shares = post.shares_count ?? 0;
  // The level badge shows only when the author carries points (the demo
  // sets them; the real API sends no points on authors yet).
  const authorLevel =
    post.author.points !== undefined
      ? levelForPoints(post.author.points)
      : undefined;
  // Group chip: posts that belong to a group show the group (research
  // §7 — group posts show the group chip on the card). Demo-only
  // resolution: the real API sends a group id with no name attached.
  const postGroup = post.group_id ? demoGroupById(post.group_id) : undefined;
  // Audience label: Friends / Close Friends posts say so next to the
  // timestamp; Everyone posts say nothing.
  const audienceLabel =
    post.visibility === "friends"
      ? "Friends only"
      : post.visibility === "close_friends"
        ? "Close Friends only"
        : null;
  // Carousel extras from the Composer's Photo format (demo): the first
  // photo is image_url; the rest live in lib/demo-feed.ts.
  const carouselExtras = getCarouselImages(post.id);
  // A poll whose body is just its question would show the question
  // twice (body + PollBox) — the Composer posts the question as the
  // body when there is no context, so hide the body in that case.
  const showBody = post.body && !(post.poll && post.body === post.poll.question);
  // Save state for the ⋯ menu (demo collections, session-only).
  const myCollections = me ? collectionsFor(me.username) : [];
  const savedHere = me ? collectionsContaining(me.username, post.id) : [];
  const isSaved = me ? isPostSaved(me.username, post.id) : false;

  return (
    <article className="rounded-xl bg-white px-5 py-6 shadow-vk-card sm:px-7 sm:py-8 dark:bg-vk-dark-card">
      {/* Header: .user-status — avatar + name/tick/pill/action on line 1,
          timestamp on line 2, "…" menu at the right. */}
      <div className="flex items-start gap-3">
        <Link href={`/u/${post.author.username}`} className="shrink-0">
          <Avatar
            username={post.author.username}
            displayName={post.author.display_name}
            avatarUrl={post.author.avatar_url}
            level={authorLevel}
          />
        </Link>
        <div className="min-w-0 flex-1 pt-0.5">
          <p className="flex flex-wrap items-center gap-x-1.5 text-sm leading-5">
            <Link
              href={`/u/${post.author.username}`}
              className="font-bold text-vk-text hover:underline dark:text-vk-dark-text"
            >
              {author.name}
            </Link>
            {post.author.verified && (
              <IconVerified className="h-4 w-4 shrink-0" aria-label="Verified" />
            )}
            {post.author.pro && (
              <span className="rounded-full bg-vk-violet px-2 py-0.5 text-[11px] font-bold leading-none text-white">
                Pro Member
              </span>
            )}
            <ActionSentence post={post} />
          </p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs font-medium text-vk-text-alt">
            {postGroup && (
              <Link
                href={`/groups/${postGroup.slug}`}
                className="flex items-center gap-1 rounded-full bg-vk-highlight px-2 py-0.5 text-[11px] font-bold text-vk-violet hover:bg-vk-border dark:bg-vk-dark-alt dark:text-vk-cyan-light"
              >
                <span className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-vk-violet text-[9px] font-black text-white">
                  {postGroup.name.charAt(0)}
                </span>
                {postGroup.name}
              </Link>
            )}
            <span>{timeAgo(post.created_at)}</span>
            {audienceLabel && (
              <span className="rounded-full bg-vk-highlight px-2 py-0.5 text-[11px] font-bold text-vk-text-alt2 dark:bg-vk-dark-alt">
                {audienceLabel}
              </span>
            )}
          </p>
          {showBody && (
            <p className="mt-2 whitespace-pre-wrap break-words text-sm font-medium leading-6 text-vk-text dark:text-vk-dark-text">
              {post.body}
            </p>
          )}
        </div>
        <div className="relative shrink-0" ref={menuRef}>
          <button
            type="button"
            onClick={() => {
              setMenuView("main");
              setMenuOpen((v) => !v);
            }}
            aria-label="Post options"
            className="flex h-[22px] w-[22px] items-center justify-center rounded-lg text-vk-text-alt2 transition-colors hover:bg-vk-highlight hover:text-vk-text dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
          >
            <IconDots className="h-[22px] w-[22px]" />
          </button>
          {menuOpen && (
            <div
              className={`absolute right-0 z-10 mt-2 overflow-hidden rounded-xl bg-white shadow-vk-over-dark dark:bg-vk-dark-card ${
                menuView === "save" ? "w-64" : "w-52"
              }`}
            >
              {menuView === "main" ? (
                <>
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
                  {me && (
                    <button
                      type="button"
                      onClick={() => setMenuView("save")}
                      className="block w-full px-4 py-2.5 text-left text-sm font-bold text-vk-text hover:bg-vk-highlight dark:text-vk-dark-text dark:hover:bg-vk-dark-alt"
                    >
                      {isSaved ? "Saved ✓ — change collection" : "Save to collection"}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setWhyOpen((v) => !v);
                    }}
                    className="flex w-full items-center gap-1.5 px-4 py-2.5 text-left text-sm font-bold text-vk-text hover:bg-vk-highlight dark:text-vk-dark-text dark:hover:bg-vk-dark-alt"
                  >
                    <IconInfo className="h-4 w-4 shrink-0" />
                    Why am I seeing this?
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setMenuView("main")}
                    className="block w-full px-4 py-2.5 text-left text-sm font-bold text-vk-cyan-dark hover:bg-vk-highlight dark:hover:bg-vk-dark-alt"
                  >
                    ← Back
                  </button>
                  {myCollections.length === 0 && (
                    <p className="px-4 py-2 text-xs font-medium leading-5 text-vk-text-alt">
                      No collections yet — create one below.
                    </p>
                  )}
                  {myCollections.map((c) => {
                    const inHere = savedHere.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          if (inHere) {
                            removePostFromCollection(me!.username, post.id, c.id);
                          } else {
                            savePostToCollection(me!.username, post.id, c.id);
                          }
                        }}
                        className="flex w-full items-center justify-between px-4 py-2.5 text-left text-sm font-bold text-vk-text hover:bg-vk-highlight dark:text-vk-dark-text dark:hover:bg-vk-dark-alt"
                      >
                        <span className="min-w-0 truncate">{c.name}</span>
                        {inHere && (
                          <span className="ml-2 shrink-0 text-vk-cyan-dark">✓</span>
                        )}
                      </button>
                    );
                  })}
                  <div className="flex gap-1.5 border-t border-vk-divider p-2 dark:border-vk-dark-border">
                    <input
                      type="text"
                      value={newCollectionName}
                      maxLength={60}
                      onChange={(e) => setNewCollectionName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && newCollectionName.trim()) {
                          const made = createCollection(
                            me!.username,
                            newCollectionName,
                          );
                          savePostToCollection(me!.username, post.id, made.id);
                          setNewCollectionName("");
                        }
                      }}
                      placeholder="New collection…"
                      className="h-9 min-w-0 flex-1 rounded-lg border border-vk-border bg-vk-card-alt px-2.5 text-xs font-semibold outline-none placeholder:text-vk-text-alt2 focus:border-vk-violet dark:border-vk-dark-border dark:bg-vk-dark-alt dark:text-vk-dark-text"
                    />
                    <button
                      type="button"
                      disabled={!newCollectionName.trim()}
                      onClick={() => {
                        const made = createCollection(
                          me!.username,
                          newCollectionName,
                        );
                        savePostToCollection(me!.username, post.id, made.id);
                        setNewCollectionName("");
                      }}
                      className="h-9 shrink-0 rounded-lg bg-vk-violet px-3 text-xs font-bold text-white disabled:opacity-40"
                    >
                      Save
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* "Why am I seeing this?" — the feed's ranking, in plain
          language, on the card that raised the question. */}
      {whyOpen && (
        <div className="mt-3 flex items-start gap-2 rounded-xl bg-vk-highlight px-3 py-2.5 dark:bg-vk-dark-alt">
          <IconInfo className="mt-0.5 h-4 w-4 shrink-0 text-vk-cyan-dark" />
          <p className="min-w-0 flex-1 text-xs font-medium leading-5 text-vk-text dark:text-vk-dark-text">
            {whyForPost(post)} Home ranks posts by your Favorites, people
            you follow, and recent activity — saves and comments weigh more
            than likes. Following is newest first, with no suggestions.
          </p>
          <button
            type="button"
            onClick={() => setWhyOpen(false)}
            aria-label="Close explanation"
            className="shrink-0 text-sm font-bold text-vk-text-alt2 hover:text-vk-text dark:hover:text-vk-dark-text"
          >
            ×
          </button>
        </div>
      )}

      {post.media && <MediaTile media={post.media} />}

      {post.poll && <PollBox poll={post.poll} />}

      {post.image_url && !imageFailed && (
        <div className="mt-4 -mx-5 w-[calc(100%+2.5rem)] sm:-mx-7 sm:w-[calc(100%+3.5rem)]">
          <img
            src={post.image_url}
            alt="Post image"
            className="block h-auto w-full"
            onError={() => setImageFailed(true)}
          />
        </div>
      )}

      {/* Carousel extras (Composer Photo format, demo): the remaining
          photos as a swipeable strip under the cover photo. */}
      {carouselExtras.length > 0 && (
        <div className="mt-2 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {carouselExtras.map((url, i) => (
            <img
              key={`${post.id}-extra-${i}`}
              src={assetUrl(url)}
              alt={`Photo ${i + 2} of ${carouselExtras.length + 1}`}
              className="h-40 w-auto shrink-0 rounded-lg object-cover"
              onError={(e) => {
                (e.target as HTMLImageElement).style.display = "none";
              }}
            />
          ))}
        </div>
      )}

      {/* Footer: .content-actions — reaction faces + count on the left,
          "N Comments" / "N Shares" on the right. */}
      <div className="mt-4 flex h-[52px] items-center justify-between border-t border-vk-divider dark:border-vk-dark-border">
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
            className="flex items-center"
          >
            {total > 0 ? (
              <>
                <span className="flex items-center">
                  {topReactions.map((r, i) => (
                    <span
                      key={r.key}
                      aria-hidden="true"
                      className={`flex h-6 w-6 items-center justify-center rounded-full bg-white text-lg leading-none dark:bg-vk-dark-card ${
                        i === 0 ? "" : "-ml-1.5"
                      }`}
                    >
                      {r.emoji}
                    </span>
                  ))}
                </span>
                <span className="ml-2 text-sm font-bold text-vk-text dark:text-vk-dark-text">
                  {total}
                </span>
              </>
            ) : (
              <span className="text-sm font-bold text-vk-text-alt transition-colors hover:text-vk-text dark:text-vk-dark-muted dark:hover:text-vk-dark-text">
                {myReaction ? myReaction.label : "React"}
              </span>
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
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => setCommentsOpen((v) => !v)}
            className="text-xs font-bold text-vk-text-alt transition-colors hover:text-vk-text dark:text-vk-dark-muted dark:hover:text-vk-dark-text"
          >
            {post.comments_count} Comment{post.comments_count === 1 ? "" : "s"}
          </button>
          <button
            type="button"
            onClick={() => void sharePost()}
            className="text-xs font-bold text-vk-text-alt transition-colors hover:text-vk-text dark:text-vk-dark-muted dark:hover:text-vk-dark-text"
          >
            {linkCopied ? "Link copied" : `${shares} Share${shares === 1 ? "" : "s"}`}
          </button>
        </div>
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
