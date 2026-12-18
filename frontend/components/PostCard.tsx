"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { displayNameOf, timeAgo, type PostView } from "../lib/api";
import { loginHref as loginHrefFor } from "../lib/login-href";
import { useAuth } from "../lib/auth";
import { AiBadge } from "../lib/bot-avatar";
import { botForUsername } from "../lib/bots";
import {
  collectionsContaining,
  createCollection,
  isFavoriteAuthor,
  removePostFromCollection,
  savePostToCollection,
  toggleFavoriteAuthor,
  purgeSavedPost,
  toggleSavedPost,
  useCollections,
  useIsPostSaved,
} from "../lib/local-social";
import {
  changePostReaction,
  deleteRealPost,
  humanDeleteError,
  myReactionOf,
  reactionCountsOf,
  type PostEngagementDetail,
  recordPostShare,
  togglePostSave,
  toggleRepost,
  type ReactionKey,
  type RealPost,
} from "../lib/posts-api";
import { profileHref, sharePostUrl, shareReelUrl, postHref } from "../lib/profile-link";
import { RealApiError, sendPostShare } from "../lib/real-api";
import {
  createDm,
  isTestUsername,
  listContacts,
  searchUsers,
  type SocialUser,
} from "../lib/social-api";
import { Avatar } from "./Avatar";
import { LinkPreviewCard } from "./LinkPreviewCard";
import { FounderBadge, isFounder } from "./FounderBadge";
import { RichText } from "./RichText";
import { QuotePostDialog, QuotedPostCard, splitQuotedLink } from "./QuotePost";
import { useOverlayFocus } from "../lib/use-overlay-focus";
import { SheetHandle, useDraggableSheet } from "./DraggableSheet";
import { EditCaptionDialog, menuOpensUp } from "./OwnPostMenu";
import { PostComments } from "./PostComments";
import { MediaErrorState, SafeImage, SafeVideo } from "./SafeMedia";
import {
  IconChat,
  IconChevronDown,
  IconDelete,
  IconEdit,
  IconCheck,
  IconDots,
  IconIgBookmark,
  IconIgHeart,
  IconIgRepost,
  IconIgPlay,
  IconImage,
  IconInfo,
  IconMute,
  IconSend,
  IconShare,
  IconThumbsUp,
  IconVerified,
  IconX,
} from "./icons";

// A post the way people already know it (Jakob): avatar, name,
// handle and time, a menu at the right, content, then four actions
// at most: Like, Comment, Share, Save. Everything else (copy link,
// favorites, why am I seeing this, and the safety actions) lives in
// the menu, grouped, with mute / block / report separated at the
// bottom where they are easy to find but hard to hit by accident.
//
// Comments are real (backend migration 0015) and your own posts
// get Edit caption / Delete in the menu. There is no report, mute
// or block endpoint yet, so those flows say so plainly instead of
// faking success. No level badge, Pro pill or points chip on the card:
// gamification does not compete with the post itself.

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

// Full-bleed media inside the card padding (px-4 / sm:px-5).
const BLEED = "mt-3 -mx-4 w-[calc(100%+2rem)] sm:-mx-5 sm:w-[calc(100%+2.5rem)]";

function MediaTile({
  media,
  href,
  authorName,
  bleedClass = BLEED,
}: {
  media: NonNullable<PostView["media"]>;
  authorName: string;
  bleedClass?: string;
  /**
   * Where tapping media goes: the Reels viewer for video, the post
   * detail page for everything else. Text/photo posts never open
   * the reels player.
   */
  href: string;
}) {
  const openLabel =
    media.kind === "video"
      ? `Open in Reels: ${media.title}`
      : `Open post: ${media.title}`;
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const darkTile = failed ? (
    <MediaErrorState
      kind={media.kind === "video" ? "video" : "image"}
      caption={media.title}
      className="aspect-video w-full"
      onRetry={() => {
        setAttempt((n) => n + 1);
        setFailed(false);
      }}
    />
  ) : (
    <div className="flex aspect-video w-full flex-col items-center justify-center bg-gradient-to-br from-vk-violet to-vk-text px-4 dark:to-vk-dark-alt">
      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/20">
        {media.kind === "video" ? (
          <IconIgPlay className="ml-1 h-7 w-7 text-white" />
        ) : media.kind === "gif" ? (
          <span className="text-base font-bold text-white">GIF</span>
        ) : (
          <IconImage className="h-7 w-7 text-white" />
        )}
      </span>
      <span className="mt-3 block max-w-full break-words px-4 text-center text-sm font-semibold text-white">
        {media.title}
      </span>
    </div>
  );

  if (media.kind === "video") {
    const id = youtubeId(media.url);
    if (id) {
      return (
        <div className={bleedClass}>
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
      <div className={bleedClass}>
        <Link
          href={href}
          aria-label={openLabel}
          className="block"
        >
          {darkTile}
        </Link>
      </div>
    );
  }

  if (media.kind === "gif") {
    return (
      <Link
        href={href}
        aria-label={openLabel}
        className={`relative block ${bleedClass}`}
      >
        <div className="flex aspect-video w-full flex-col items-center justify-center bg-vk-text px-4 dark:bg-vk-dark-alt">
          {media.url && !failed ? (
            <img
              key={attempt}
              src={media.url}
              alt={`${media.title}, shared by ${authorName}`}
              className="h-40 w-40 max-w-full object-contain"
              onError={() => setFailed(true)}
            />
          ) : (
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/20 text-base font-bold text-white">
              GIF
            </span>
          )}
          <span className="mt-3 block max-w-full break-words px-4 text-center text-sm font-semibold text-white">
            {media.title}
          </span>
        </div>
        <span className="absolute bottom-3 left-3 rounded-md bg-black/60 px-2 py-1 text-[11px] font-bold text-white">
          GIF
        </span>
      </Link>
    );
  }

  // photo
  if (media.url && !failed) {
    return (
      <Link href={href} aria-label={openLabel} className={`block ${bleedClass}`}>
        <img
          key={attempt}
          src={media.url}
          alt={`${media.title}, photo by ${authorName}`}
          className="block h-auto max-h-[560px] w-full object-cover"
          onError={() => setFailed(true)}
        />
      </Link>
    );
  }
  return (
    <Link href={href} aria-label={openLabel} className={`block ${bleedClass}`}>
      {darkTile}
    </Link>
  );
}

// Poll: a quiet bordered box inside the card. Voting is local state
// (the real API has no poll endpoint yet).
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
    <div className="mt-3 rounded-xl border border-vk-divider px-4 py-4 dark:border-vk-dark-border sm:px-5">
      <p className="break-words text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
        {poll.question}
      </p>
      <p className="mt-0.5 text-[13px] text-vk-text-alt2 dark:text-vk-dark-muted2">
        Poll ends {timeAgo(poll.ends_at)}
      </p>
      {voted === null ? (
        <div className="mt-3 space-y-2">
          {options.map((o, i) => (
            <button
              key={o.label}
              type="button"
              onClick={() => setSelected(i)}
              aria-pressed={selected === i}
              className={`flex min-h-11 w-full items-center break-words rounded-xl border px-4 py-2 text-left text-[15px] font-semibold transition-colors ${
                selected === i
                  ? "border-vk-violet bg-vk-violet-soft text-vk-violet-ink dark:text-vk-violet-light dark:bg-vk-dark-alt"
                  : "border-vk-border text-vk-text hover:border-vk-violet dark:border-vk-dark-border dark:text-vk-dark-text"
              }`}
            >
              {o.label}
            </button>
          ))}
          <button
            type="button"
            onClick={vote}
            disabled={selected === null}
            className="dx-btn dx-btn-primary mt-1 min-w-24"
          >
            Vote
          </button>
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          {options.map((o, i) => {
            const pct = total > 0 ? Math.round((o.votes / total) * 100) : 0;
            return (
              <div key={o.label}>
                <div className="flex items-baseline justify-between gap-3">
                  <p className="min-w-0 break-words text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                    {o.label}
                    {voted === i && (
                      <span className="ml-2 font-medium text-vk-violet-ink dark:text-vk-violet-light">
                        Your vote
                      </span>
                    )}
                  </p>
                  <p className="shrink-0 text-sm text-vk-text-alt dark:text-vk-dark-muted">
                    {pct}% · {o.votes} vote{o.votes === 1 ? "" : "s"}
                  </p>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-vk-progress-track dark:bg-vk-dark-alt">
                  <div
                    className="h-full rounded-full bg-vk-violet"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
          <p className="text-[13px] text-vk-text-alt2 dark:text-vk-dark-muted2">
            {total} vote{total === 1 ? "" : "s"} so far.
          </p>
        </div>
      )}
    </div>
  );
}

// Only real activity gets a sentence after the name ("joined the
// group X"). A plain post, photo, video or poll needs no narration;
// the content below says it.
function ActionSentence({ post }: { post: PostView }) {
  const target = post.activity_target ? (
    <Link
      href={post.activity_target_href ?? "#"}
      className="font-semibold text-vk-violet-ink dark:text-vk-violet-light hover:underline"
    >
      {post.activity_target}
    </Link>
  ) : null;
  const text = (s: string) => (
    <span className="font-normal text-vk-text-alt dark:text-vk-dark-muted">
      {s}{" "}
    </span>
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
      return null;
  }
}

type SafetyAction = "mute" | "block" | "report";
type MenuView = "main" | "save" | "confirm" | "done" | "delete";

/**
 * Instagram-style share sheet: "Send to" a person (lands in the DM
 * as a post_share card, same flow as the Reels sheet), with Copy
 * link / native Share kept in the footer so the old one-tap copy
 * is never lost. Real people only: DM contacts first, then
 * username search; bots and test-pattern accounts never list.
 */
function ShareSheet({
  postId,
  caption,
  shareUrl,
  kindNoun,
  onClose,
  onCopyLink,
  onSent,
}: {
  postId: string;
  caption: string;
  shareUrl: string;
  kindNoun: string;
  onClose: () => void;
  onCopyLink: () => void;
  onSent: () => void;
}) {
  const { realUser } = useAuth();
  const [query, setQuery] = useState("");
  const [contacts, setContacts] = useState<SocialUser[]>([]);
  const [results, setResults] = useState<SocialUser[]>([]);
  const [loading, setLoading] = useState(Boolean(realUser));
  const [loadError, setLoadError] = useState("");
  const [sentTo, setSentTo] = useState<Set<string>>(new Set());
  const [sendingTo, setSendingTo] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const panelRef = useOverlayFocus(true, onClose);
  const drag = useDraggableSheet(onClose);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    if (!realUser) return;
    let cancelled = false;
    listContacts()
      .then((rows) => {
        if (cancelled) return;
        setContacts(
          rows.filter(
            (u) =>
              !u.is_bot &&
              !isTestUsername(u.username) &&
              u.username !== realUser.username,
          ),
        );
      })
      .catch(() => {
        if (!cancelled)
          setLoadError(
            "Your contacts could not be loaded. Search by username instead.",
          );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [realUser]);

  useEffect(() => {
    const q = query.trim();
    if (!realUser || !q) {
      setResults([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      searchUsers(q)
        .then((rows) => {
          if (!cancelled)
            setResults(rows.filter((u) => u.username !== realUser.username));
        })
        .catch(() => {
          if (!cancelled) setResults([]);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, realUser]);

  const q = query.trim().toLowerCase();
  const people = q
    ? [
        ...contacts.filter(
          (u) =>
            u.username.includes(q) ||
            u.display_name.toLowerCase().includes(q),
        ),
        ...results.filter(
          (u) => !contacts.some((c) => c.username === u.username),
        ),
      ]
    : contacts;

  const sendTo = async (person: SocialUser) => {
    if (sentTo.has(person.username) || sendingTo) return;
    setSendingTo(person.username);
    setNotice("");
    try {
      const conversationId = await createDm(person.username);
      await sendPostShare(conversationId, postId, {
        caption: caption.trim() || undefined,
      });
      setSentTo((prev) => new Set(prev).add(person.username));
      setNotice(`Sent to @${person.username}`);
      onSent();
    } catch (err) {
      setNotice(
        err instanceof Error
          ? err.message
          : `Could not send to @${person.username}. Try again.`,
      );
    } finally {
      setSendingTo(null);
    }
  };

  const nativeShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: `Dixlen ${kindNoun}`, url: shareUrl });
        onClose();
        return;
      } catch {
        /* dismissed: stay in the sheet */
        return;
      }
    }
    onCopyLink();
    onClose();
  };

  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-end justify-center sm:items-center">
      <button
        type="button"
        aria-label="Close share sheet"
        onClick={onClose}
        className="dx-fade-in absolute inset-0 cursor-default bg-black/55"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Share this ${kindNoun}`}
        style={drag.sheetStyle}
        className="dx-sheet-up relative flex max-h-[82dvh] w-full max-w-md flex-col rounded-t-3xl bg-white pb-[env(safe-area-inset-bottom)] dark:bg-vk-dark-card sm:rounded-3xl"
      >
        <SheetHandle {...drag.handleProps} className="sm:hidden" />
        <div className="flex shrink-0 items-center justify-between px-5 pb-1 pt-2">
          <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
            Share
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="dx-icon-btn -mr-2"
          >
            <IconX className="h-5 w-5" />
          </button>
        </div>

        {realUser ? (
          <>
            <div className="shrink-0 px-5 pb-2">
              <label className="flex min-h-11 items-center rounded-xl bg-vk-highlight px-3.5 dark:bg-vk-dark-alt">
                <span className="sr-only">Search people</span>
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search"
                  className="min-w-0 flex-1 bg-transparent text-base text-vk-text outline-none placeholder:text-vk-text-alt2 dark:text-vk-dark-text dark:placeholder:text-vk-dark-muted2"
                />
                {query && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setQuery("")}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-vk-text-alt dark:text-vk-dark-muted"
                  >
                    <IconX className="h-4 w-4" />
                  </button>
                )}
              </label>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-2">
              {loading ? (
                <p
                  role="status"
                  className="py-10 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted"
                >
                  Loading your people…
                </p>
              ) : people.length === 0 ? (
                <p className="py-10 text-center text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
                  {q
                    ? `No people match “${query.trim()}”.`
                    : loadError ||
                      "No chats yet. Search a username to send this."}
                </p>
              ) : (
                <>
                  {!q && (
                    <p className="pb-3 text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                      Send to
                    </p>
                  )}
                  <ul className="grid grid-cols-4 gap-x-2 gap-y-5 pb-2">
                    {people.map((person) => {
                      const sent = sentTo.has(person.username);
                      const sending = sendingTo === person.username;
                      return (
                        <li key={person.id}>
                          <button
                            type="button"
                            aria-pressed={sent}
                            aria-label={
                              sent
                                ? `Sent to @${person.username}`
                                : `Send to @${person.username}`
                            }
                            disabled={sending || sent}
                            onClick={() => void sendTo(person)}
                            className="flex w-full flex-col items-center gap-1.5 rounded-2xl transition-transform active:scale-95 disabled:opacity-70"
                          >
                            <span className="relative">
                              <Avatar
                                username={person.username}
                                displayName={person.display_name}
                                avatarUrl={person.avatar_url}
                                pixelSize={64}
                                ring={false}
                              />
                              {sent && (
                                <span className="dx-reaction-pop absolute bottom-0 right-0 flex h-6 w-6 items-center justify-center rounded-full bg-sky-500 text-white ring-2 ring-white dark:ring-vk-dark-card">
                                  <IconCheck className="h-3.5 w-3.5" />
                                </span>
                              )}
                            </span>
                            <span className="w-full truncate text-center text-[13px] font-medium text-vk-text dark:text-vk-dark-text">
                              {sending
                                ? "Sending…"
                                : sent
                                  ? "Sent"
                                  : person.username}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </div>
          </>
        ) : (
          <p className="px-5 py-6 text-center text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            Log in to send this {kindNoun} to a friend. Copy link still
            works below.
          </p>
        )}

        {notice && (
          <p
            role="status"
            className="dx-pop shrink-0 px-5 pb-1 text-center text-sm font-semibold text-vk-text dark:text-vk-dark-text"
          >
            {notice}
          </p>
        )}

        <div className="flex shrink-0 items-start justify-center gap-6 border-t border-vk-divider px-5 py-4 dark:border-vk-dark-border">
          <button
            type="button"
            onClick={() => {
              onCopyLink();
              onClose();
            }}
            className="flex w-[72px] flex-col items-center gap-1.5 text-[13px] font-medium text-vk-text transition-transform active:scale-95 dark:text-vk-dark-text"
          >
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-vk-highlight dark:bg-vk-dark-alt">
              <IconShare className="h-6 w-6" />
            </span>
            Copy link
          </button>
          <button
            type="button"
            onClick={() => void nativeShare()}
            className="flex w-[72px] flex-col items-center gap-1.5 text-[13px] font-medium text-vk-text transition-transform active:scale-95 dark:text-vk-dark-text"
          >
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-vk-highlight dark:bg-vk-dark-alt">
              <IconSend className="h-6 w-6" />
            </span>
            Share via…
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function PostCard({
  post: initialPost,
  defaultCommentsOpen = false,
  realPost,
  variant = "card",
}: {
  post: PostView;
  defaultCommentsOpen?: boolean;
  /** When set, Like/Repost toggle on the real backend for this post. */
  realPost?: RealPost;
  /** "feed" is the simple Instagram-style home post: no card chrome,
      full-bleed media, username + audio/time line in the header. */
  variant?: "card" | "feed";
}) {
  const feed = variant === "feed";
  const bleed = feed ? "mt-2 w-full" : BLEED;
  const { user: me, realUser } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const loginHref = loginHrefFor();
  const [post, setPost] = useState(initialPost);
  const [commentsOpen, setCommentsOpen] = useState(defaultCommentsOpen);
  const [commentCount, setCommentCount] = useState(
    realPost?.comment_count ?? initialPost.comments_count ?? 0,
  );
  const [menuOpensUpState, setMenuOpensUpState] = useState(false);
  const [editingCaption, setEditingCaption] = useState(false);
  const [deletingPost, setDeletingPost] = useState(false);
  const [postDeleted, setPostDeleted] = useState(false);
  const [captionOverride, setCaptionOverride] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuView, setMenuView] = useState<MenuView>("main");
  const [safetyAction, setSafetyAction] = useState<SafetyAction>("report");
  const [newCollectionName, setNewCollectionName] = useState("");
  const [whyOpen, setWhyOpen] = useState(false);
  const [captionExpanded, setCaptionExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  // Picker opened from the keyboard (ArrowDown on Like) takes
  // focus; hover/long-press opens must not steal it.
  const [pickerKeyboard, setPickerKeyboard] = useState(false);
  const [reposted, setReposted] = useState(Boolean(realPost?.reposted_by_me));
  const [repostCount, setRepostCount] = useState(realPost?.repost_count ?? 0);
  const [repostBusy, setRepostBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [linkCopied, setLinkCopied] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [quoteOpen, setQuoteOpen] = useState(false);
  const [shareCount, setShareCount] = useState<number | null>(null);
  // Double-tap heart burst on feed media + like-button pop.
  const [burst, setBurst] = useState<{ x: number; y: number; key: number } | null>(null);
  const [likePopKey, setLikePopKey] = useState(0);
  const lastTapRef = useRef<{ t: number; href: string } | null>(null);
  const navTimerRef = useRef<number | null>(null);
  const burstTimerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (navTimerRef.current) window.clearTimeout(navTimerRef.current);
      if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current);
    },
    [],
  );
  const [, setSaveTick] = useState(0);
  const menuRef = useRef<HTMLDivElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  // In-flight guards: a second tap while like/reaction/repost is
  // pending must not race the first request or its rollback.
  const reactionBusyRef = useRef(false);
  const repostBusyRef = useRef(false);
  const longPressTimerRef = useRef<number | null>(null);
  const pickerOpenTimerRef = useRef<number | null>(null);
  const pickerCloseTimerRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);
  // A picker opened by long-press / keyboard is pinned: it stays
  // until a choice, an outside tap, Escape, or its close button.
  // Only a hover-opened picker closes on mouse-leave (desktop).
  const pickerPinnedRef = useRef(false);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);
  // Last server-confirmed repost state from this session (own
  // toggle or an engagement event). A prop refresh whose snapshot
  // predates it must not flip the counter back (audit-6 #6).
  const confirmedRepostRef = useRef<{
    id: string;
    reposted: boolean;
    count: number;
    at: number;
  } | null>(null);
  // Same guard for reactions: a feed poll snapshot taken before my
  // reaction landed must not paint the counter back (1 -> 2 -> 1).
  const confirmedReactionRef = useRef<{
    id: string;
    myReaction: ReactionKey | null;
    at: number;
  } | null>(null);

  const author = displayNameOf(post.author);
  const effectivePostId = realPost?.id ?? post.id;
  const isVideoMedia = Boolean(
    realPost?.media_type?.startsWith("video/") && realPost?.media_url,
  ) || post.media?.kind === "video";
  // Only video opens the Reels viewer. Text and photo posts open
  // the post detail page instead of a static card in the player.
  const reelsHref = `/reels?id=${encodeURIComponent(effectivePostId)}`;
  const detailHref = postHref(effectivePostId);
  const mediaHref = isVideoMedia ? reelsHref : detailHref;
  const isOwnPost =
    (realUser?.username ?? me?.username) === post.author.username;
  const canManagePost = isOwnPost && Boolean(realUser);
  // Delete/report copy follows the real kind: a reel is a reel,
  // never a "post" (audit-6 #9). A video *post* stays a post.
  const kindNoun =
    realPost?.kind === "reel"
      ? "reel"
      : realPost?.kind === "story"
        ? "story"
        : realPost
          ? "post"
          : isVideoMedia
            ? "reel"
            : "post";
  const kindNounCap = kindNoun.charAt(0).toUpperCase() + kindNoun.slice(1);

  // Keep the card in sync when the feed refreshes the post (the
  // silent signed-in refresh merges in my_reaction and counts),
  // but never while a reaction request is in flight: the parent
  // re-renders with pre-request props and would wipe the
  // optimistic state (and the rollback snapshot) mid-flight.
  const prevInitialRef = useRef<PostView | null>(null);
  useEffect(() => {
    const prev = prevInitialRef.current;
    prevInitialRef.current = initialPost;
    if (reactionBusyRef.current && initialPost.id === post.id) return;
    // The feed rebuilds this object on every render. Adopt it only
    // when the server fields actually changed; otherwise a parent
    // re-render would reset a just-reconciled like/reaction count
    // back to the stale prop value.
    const changed =
      !prev ||
      prev.id !== initialPost.id ||
      prev.my_reaction !== initialPost.my_reaction ||
      prev.body !== initialPost.body ||
      prev.shares_count !== initialPost.shares_count ||
      prev.comments_count !== initialPost.comments_count ||
      prev.image_url !== initialPost.image_url ||
      JSON.stringify(prev.reaction_counts) !==
        JSON.stringify(initialPost.reaction_counts);
    if (changed) {
      const confirmed = confirmedReactionRef.current;
      const staleReaction =
        confirmed !== null &&
        confirmed.id === initialPost.id &&
        Date.now() - confirmed.at < 30_000 &&
        (initialPost.my_reaction ?? null) !== confirmed.myReaction;
      // Adopt the fresh post, but keep the confirmed reaction +
      // counts when this snapshot predates my toggle.
      setPost((current) =>
        staleReaction
          ? {
              ...initialPost,
              my_reaction: current.my_reaction,
              reaction_counts: current.reaction_counts,
            }
          : initialPost,
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPost]);

  const prevRealPostRef = useRef<RealPost | undefined>(undefined);
  useEffect(() => {
    const prev = prevRealPostRef.current;
    prevRealPostRef.current = realPost;
    if (!realPost) return;
    // Only adopt server values that actually changed in the props;
    // a re-render carrying the same stale object must not undo an
    // optimistic comment/repost count.
    if (!repostBusyRef.current) {
      // Stale-merge guard: a refresh snapshot taken before my
      // confirmed toggle (flag disagrees, confirmed moments ago)
      // would flip the count away from the server total insights
      // shows. Same-flag refreshes still adopt (other people's
      // reposts), and the guard expires so a toggle from another
      // session is picked up by a later refresh.
      const confirmed = confirmedRepostRef.current;
      const staleSnapshot =
        confirmed !== null &&
        confirmed.id === realPost.id &&
        Date.now() - confirmed.at < 30_000 &&
        (Boolean(realPost.reposted_by_me) !== confirmed.reposted ||
          (realPost.repost_count ?? 0) < confirmed.count);
      if (!staleSnapshot) {
        if (prev?.reposted_by_me !== realPost.reposted_by_me) {
          setReposted(Boolean(realPost.reposted_by_me));
        }
        if (prev?.repost_count !== realPost.repost_count) {
          setRepostCount(realPost.repost_count ?? 0);
        }
      }
    }
    if (
      typeof realPost.comment_count === "number" &&
      prev?.comment_count !== realPost.comment_count
    ) {
      setCommentCount(realPost.comment_count);
    }
  }, [realPost]);

  // Server-confirmed engagement from any surface (another tab's
  // copy of this card, Reels, profile) reconciles this card too.
  useEffect(() => {
    const onEngagement = (event: Event) => {
      const detail = (event as CustomEvent<PostEngagementDetail>).detail;
      if (!detail || detail.id !== effectivePostId) return;
      if (detail.patch === null) {
        // Deleted anywhere: purge every local trace so no repost /
        // saved orphan of it survives on this surface (audit-6 #4).
        purgeSavedPost(effectivePostId);
        setReposted(false);
        setRepostCount(0);
        setPickerOpen(false);
        pickerPinnedRef.current = false;
        setMenuOpen(false);
        setCommentsOpen(false);
        setPostDeleted(true);
        return;
      }
      const patch = detail.patch;
      if (
        patch.reposted_by_me !== undefined &&
        patch.repost_count !== undefined
      ) {
        confirmedRepostRef.current = {
          id: effectivePostId,
          reposted: Boolean(patch.reposted_by_me),
          count: patch.repost_count,
          at: Date.now(),
        };
      }
      if (!repostBusyRef.current) {
        if (patch.reposted_by_me !== undefined)
          setReposted(Boolean(patch.reposted_by_me));
        if (patch.repost_count !== undefined)
          setRepostCount(patch.repost_count);
      }
      if (patch.comment_count !== undefined)
        setCommentCount(patch.comment_count);
      if (patch.share_count !== undefined) setShareCount(patch.share_count);
      if (patch.my_reaction !== undefined) {
        confirmedReactionRef.current = {
          id: effectivePostId,
          myReaction: myReactionOf(patch),
          at: Date.now(),
        };
      }
      if (!reactionBusyRef.current && patch.my_reaction !== undefined) {
        setPost((prev) => ({
          ...prev,
          my_reaction: myReactionOf(patch),
          reaction_counts:
            patch.reactions || patch.reaction_counts ||
            patch.like_count !== undefined
              ? reactionCountsOf({
                  reactions: patch.reactions,
                  reaction_counts: patch.reaction_counts,
                  like_count: patch.like_count,
                })
              : prev.reaction_counts,
        }));
      }
    };
    const onDeleted = (event: Event) => {
      const id = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (id !== effectivePostId) return;
      purgeSavedPost(effectivePostId);
      setReposted(false);
      setRepostCount(0);
      setPostDeleted(true);
    };
    window.addEventListener("dixlen:post-engagement", onEngagement);
    window.addEventListener("dixlen:post-deleted", onDeleted);
    return () => {
      window.removeEventListener("dixlen:post-engagement", onEngagement);
      window.removeEventListener("dixlen:post-deleted", onDeleted);
    };
  }, [effectivePostId]);

  useEffect(() => {
    if (!menuOpen && !pickerOpen) return;
    const onDocClick = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        pickerPinnedRef.current = false;
        setPickerOpen(false);
      }
    };
    document.addEventListener("pointerdown", onDocClick);
    return () => {
      document.removeEventListener("pointerdown", onDocClick);
    };
  }, [menuOpen, pickerOpen]);

  // Reactions are real for every key: optimistic move, server
  // response reconciles my_reaction and the counts, error rolls
  // back to the exact previous state.
  const applyReactionOptimistic = (next: ReactionKey | null) => {
    setPost((p) => {
      const counts = { ...p.reaction_counts };
      if (p.my_reaction) {
        counts[p.my_reaction] = Math.max(
          0,
          (counts[p.my_reaction] ?? 0) - 1,
        );
        if (counts[p.my_reaction] === 0) delete counts[p.my_reaction];
      }
      if (next) counts[next] = (counts[next] ?? 0) + 1;
      return { ...p, my_reaction: next, reaction_counts: counts };
    });
  };

  const onReact = async (reaction: ReactionKey) => {
    if (!me || !realUser) {
      router.push(loginHref);
      return;
    }
    if (reactionBusyRef.current) return;
    const previous = post;
    const current = post.my_reaction as ReactionKey | null;
    // Picking my current reaction again removes it.
    const next = current === reaction ? null : reaction;
    reactionBusyRef.current = true;
    if (next) setLikePopKey((k) => k + 1);
    applyReactionOptimistic(next);
    setActionError("");
    try {
      // One sequenced move across the like + reaction endpoints
      // (lib/posts-api changePostReaction): switching from Like
      // to Love (or back) can no longer double-count or 400.
      const res = await changePostReaction(effectivePostId, current, next);
      confirmedReactionRef.current = {
        id: effectivePostId,
        myReaction: res.my_reaction,
        at: Date.now(),
      };
      setPost((p) => {
        let counts = res.has_summary
          ? res.reaction_counts
          : { ...p.reaction_counts };
        if (!res.has_summary && res.like_count !== null) {
          counts = { ...counts };
          if (res.like_count > 0) counts.like = res.like_count;
          else delete counts.like;
        }
        return { ...p, my_reaction: res.my_reaction, reaction_counts: counts };
      });
    } catch (err) {
      setPost(previous);
      setActionError(
        err instanceof RealApiError
          ? err.message
          : "Could not save that reaction.",
      );
    } finally {
      reactionBusyRef.current = false;
    }
  };

  const cancelPickerTimers = () => {
    if (pickerOpenTimerRef.current) window.clearTimeout(pickerOpenTimerRef.current);
    if (pickerCloseTimerRef.current) window.clearTimeout(pickerCloseTimerRef.current);
    pickerOpenTimerRef.current = null;
    pickerCloseTimerRef.current = null;
  };
  // Hover intent: a short delay to open (no flicker while passing
  // over) and a grace period to close, so moving the mouse up into
  // the picker -- across the bridge below -- never closes it
  // before the click lands.
  const closePicker = () => {
    cancelPickerTimers();
    pickerPinnedRef.current = false;
    setPickerKeyboard(false);
    setPickerOpen(false);
  };
  // Menu + reaction picker keyboard (shared hook): focus in on
  // open, arrows move, Escape/Tab close, focus returns to the
  // trigger. Menu view changes (delete/confirm/save) refocus the
  // new view, landing on its safe button via data-autofocus.
  const postMenuPanelRef = useOverlayFocus(
    menuOpen,
    () => setMenuOpen(false),
    { mode: "menu", focusKey: menuView },
  );
  const pickerPanelRef = useOverlayFocus(pickerOpen, closePicker, {
    mode: "menu",
    autoFocus: pickerKeyboard,
  });
  const pickerMouseEnter = () => {
    if (pickerPinnedRef.current) return;
    if (!window.matchMedia("(hover: hover)").matches) return;
    if (pickerCloseTimerRef.current) window.clearTimeout(pickerCloseTimerRef.current);
    pickerCloseTimerRef.current = null;
    if (!pickerOpen && !pickerOpenTimerRef.current) {
      pickerOpenTimerRef.current = window.setTimeout(() => {
        pickerOpenTimerRef.current = null;
        setPickerOpen(true);
      }, 220);
    }
  };
  const pickerMouseLeave = () => {
    // A pinned (long-press / keyboard) picker never auto-closes:
    // touch fires emulated mouse-leave on release, which used to
    // kill the picker before a reaction could be chosen.
    if (pickerPinnedRef.current) return;
    if (!window.matchMedia("(hover: hover)").matches) return;
    if (pickerOpenTimerRef.current) window.clearTimeout(pickerOpenTimerRef.current);
    pickerOpenTimerRef.current = null;
    if (pickerCloseTimerRef.current) window.clearTimeout(pickerCloseTimerRef.current);
    pickerCloseTimerRef.current = window.setTimeout(() => {
      pickerCloseTimerRef.current = null;
      setPickerOpen(false);
    }, 400);
  };

  const onLikeButton = () => {
    if (suppressClickRef.current) {
      // Release click of the long-press that opened the picker:
      // swallow it and leave the picker open for a choice.
      suppressClickRef.current = false;
      return;
    }
    closePicker();
    if (!me || !realUser) {
      router.push(loginHref);
      return;
    }
    // Tap toggles Like (or removes whatever reaction I have);
    // hover / long-press opens the full picker.
    void onReact(
      post.my_reaction && post.my_reaction !== "like"
        ? (post.my_reaction as ReactionKey)
        : "like",
    );
  };

  const openPickerSoon = (event: React.PointerEvent) => {
    if (!event.isPrimary || event.button > 0) return;
    // A fresh gesture clears any stale suppress flag (long-press
    // released off-button never fired its click), so the next
    // real tap still likes.
    suppressClickRef.current = false;
    longPressStartRef.current = { x: event.clientX, y: event.clientY };
    if (longPressTimerRef.current) return;
    // 420ms: inside the 400-450ms window where a deliberate press
    // registers but a tap/scroll does not (audit-7). Touch jitter
    // tolerance below is 14px so a steady finger never cancels it.
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      suppressClickRef.current = true;
      pickerPinnedRef.current = true;
      cancelPickerTimers();
      setPickerOpen(true);
    }, 420);
  };
  const cancelPickerSoon = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };
  const pickerPointerMove = (event: React.PointerEvent) => {
    // Scrolling the feed starting on Like must not open the picker.
    const start = longPressStartRef.current;
    if (!start) return;
    if (
      Math.abs(event.clientX - start.x) > 14 ||
      Math.abs(event.clientY - start.y) > 14
    ) {
      cancelPickerSoon();
    }
  };

  const onRepost = async () => {
    if (!me || !realUser) {
      router.push(loginHref);
      return;
    }
    if (repostBusy || repostBusyRef.current) return;
    const prevReposted = reposted;
    const prevCount = repostCount;
    repostBusyRef.current = true;
    setReposted(!prevReposted);
    setRepostCount(Math.max(0, prevCount + (prevReposted ? -1 : 1)));
    setActionError("");
    setRepostBusy(true);
    try {
      const res = await toggleRepost(effectivePostId);
      // Authoritative server total (the same number insights
      // shows), assigned -- never optimistic count + server count.
      const count = Math.max(res.repost_count, res.reposted ? 1 : 0);
      confirmedRepostRef.current = {
        id: effectivePostId,
        reposted: res.reposted,
        count,
        at: Date.now(),
      };
      setReposted(res.reposted);
      setRepostCount(count);
    } catch (err) {
      setReposted(prevReposted);
      setRepostCount(prevCount);
      setActionError(
        err instanceof RealApiError
          ? err.message
          : `Could not repost this ${kindNoun}.`,
      );
    } finally {
      repostBusyRef.current = false;
      setRepostBusy(false);
    }
  };

  const deleteOwnPost = async () => {
    if (deletingPost) return;
    setDeletingPost(true);
    setActionError("");
    try {
      await deleteRealPost(effectivePostId);
      purgeSavedPost(effectivePostId);
      setReposted(false);
      setRepostCount(0);
      setMenuOpen(false);
      setPostDeleted(true);
    } catch (err) {
      setMenuOpen(false);
      if (err instanceof RealApiError && err.status === 404) {
        // Already gone on the server: purge the local orphan
        // (saved copy, repost state) instead of leaving a ghost.
        purgeSavedPost(effectivePostId);
        setReposted(false);
        setRepostCount(0);
        setPostDeleted(true);
        return;
      }
      setActionError(humanDeleteError(err, kindNoun));
      setDeletingPost(false);
    }
  };

  const copyText = async (value: string, done: () => void) => {
    try {
      await navigator.clipboard.writeText(value);
      done();
    } catch {
      /* clipboard unavailable */
    }
  };

  const copyPostText = () =>
    void copyText(captionOverride ?? post.body, () => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    });

  const shareUrl = isVideoMedia
    ? shareReelUrl(effectivePostId)
    : sharePostUrl(effectivePostId);

  const sharePost = () =>
    void copyText(shareUrl, () => {
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 2000);
      // External share: count it for the author's insights. Own
      // posts are skipped server-side; share-to-chat is counted
      // from the post_share message instead.
      if (realUser && !isOwnPost) {
        void recordPostShare(effectivePostId)
          .then((count) => setShareCount(count))
          .catch(() => {
            /* counting must never break sharing */
          });
      }
    });

  // Instagram double-tap on feed media: heart burst at the tap
  // point and Like (never un-like, never switch a reaction).
  // Single tap keeps opening the post/Reels, after a short window
  // that lets the second tap land; keyboard activation (detail 0)
  // and modified clicks navigate immediately as before.
  const onMediaClickCapture = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!feed) return;
    const anchor = (event.target as HTMLElement).closest("a");
    if (!anchor) return;
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0 ||
      event.detail === 0
    )
      return;
    const href = anchor.getAttribute("href");
    if (!href) return;
    event.preventDefault();
    event.stopPropagation();
    const now = Date.now();
    const last = lastTapRef.current;
    if (last && last.href === href && now - last.t < 300) {
      lastTapRef.current = null;
      if (navTimerRef.current) window.clearTimeout(navTimerRef.current);
      navTimerRef.current = null;
      if (!me || !realUser) {
        router.push(loginHref);
        return;
      }
      const rect = event.currentTarget.getBoundingClientRect();
      setBurst({
        x: ((event.clientX - rect.left) / rect.width) * 100,
        y: ((event.clientY - rect.top) / rect.height) * 100,
        key: now,
      });
      if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current);
      burstTimerRef.current = window.setTimeout(() => setBurst(null), 850);
      if (!post.my_reaction) void onReact("like");
      else setLikePopKey((k) => k + 1);
      return;
    }
    lastTapRef.current = { t: now, href };
    if (navTimerRef.current) window.clearTimeout(navTimerRef.current);
    navTimerRef.current = window.setTimeout(() => {
      navTimerRef.current = null;
      lastTapRef.current = null;
      router.push(href);
    }, 280);
  };

  const total = totalReactions(post.reaction_counts);
  const myReaction = REACTIONS.find((r) => r.key === post.my_reaction);
  const shares = shareCount ?? post.shares_count ?? 0;
  const audienceLabel =
    post.visibility === "friends"
      ? "Contacts only"
      : post.visibility === "close_friends"
        ? "Close Friends only"
        : null;
  // A quote post's caption ends with the quoted post's link; the
  // link renders as an embedded card, not raw URL text.
  const { text: displayBody, quotedId } = splitQuotedLink(
    captionOverride ?? post.body ?? "",
  );
  const mediaCount =
    (post.media ? 1 : 0) +
    (realPost?.media_url && realPost.media_type?.startsWith("video/") ? 1 : 0) +
    (post.image_url && !realPost?.media_type?.startsWith("video/") ? 1 : 0);
  const showBody = displayBody && !(post.poll && displayBody === post.poll.question);
  // Reactive: saving in Reels / Saved unfills this bookmark too.
  const myCollections = useCollections(me?.username);
  const savedHere = me
    ? collectionsContaining(me.username, effectivePostId)
    : [];
  const localSaved = useIsPostSaved(me?.username, effectivePostId);
  // Real posts save to the account (backend post_saves, Saved page
  // reads GET /me/saved-posts); demo posts keep device-local saves.
  const [backendSaved, setBackendSaved] = useState<boolean | null>(
    realPost ? Boolean(realPost.saved_by_me) : null,
  );
  const isSaved = realPost ? Boolean(backendSaved) : localSaved;
  const authorIsFavorite = !isOwnPost && isFavoriteAuthor(post.author.username);

  // Footer Save: one tap saves to your first collection (creating
  // "Saved posts" if needed); tapping again unsaves everywhere.
  // Choosing a specific collection stays in the menu.
  const toggleSave = () => {
    if (!me) {
      router.push(loginHref);
      return;
    }
    if (realPost) {
      const was = Boolean(backendSaved);
      setBackendSaved(!was);
      togglePostSave(effectivePostId, was)
        .then((res) => setBackendSaved(res.saved))
        .catch(() => setBackendSaved(was));
      return;
    }
    toggleSavedPost(me.username, effectivePostId);
  };

  const safetyCopy: Record<
    SafetyAction,
    { title: string; body: string; confirm: string }
  > = {
    mute: {
      title: `Mute @${post.author.username}?`,
      body: "You would stop seeing their posts, without them knowing. Mute is not connected yet, so confirming will not change anything.",
      confirm: "Mute",
    },
    block: {
      title: `Block @${post.author.username}?`,
      body: "They would not be able to see your posts or contact you. Block is not connected yet, so confirming will not change anything.",
      confirm: "Block",
    },
    report: {
      title: `Report this ${kindNoun}?`,
      body: "A moderator would review it against the community rules. Reporting is not connected yet, so confirming will not send anything.",
      confirm: "Report",
    },
  };

  // Fixed height, and every label/count below reserves its slot:
  // like/save/repost must never change the card's height or shove
  // the feed around (the old in-flow "Link copied" pill and
  // appearing counts/labels shifted everything under the card).
  const actionBtn = feed
    ? "flex h-11 min-w-0 origin-left items-center gap-1.5 px-1 text-sm font-semibold text-vk-text transition hover:opacity-70 active:scale-95 dark:text-vk-dark-text"
    : "flex h-11 min-w-0 flex-1 items-center justify-center gap-1 rounded-full px-0 text-[13px] font-semibold transition-colors hover:bg-vk-highlight dark:hover:bg-vk-dark-alt sm:gap-1.5 sm:px-1 sm:text-sm";
  // Labels only where five of them truly fit; between 420-560px
  // "Comment" + count overflowed its fifth of the card and was
  // cut off (audit-6 #11). Icon + count carry it below that.
  const actionLabel = feed
    ? "hidden"
    : "hidden min-w-0 truncate whitespace-nowrap text-left min-[560px]:inline-block";
  const actionCount =
    "inline-block min-w-[1ch] shrink-0 text-left tabular-nums";

  if (postDeleted) {
    return (
      <article
        className={
          feed
            ? "min-w-0 border-b border-vk-divider px-4 py-6 text-center dark:border-vk-dark-border"
            : "dx-card min-w-0 px-4 py-6 text-center sm:px-5"
        }
        role="status"
      >
        <p className="text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
          {kindNounCap} deleted
        </p>
        <p className="mt-1 text-sm text-vk-text-alt dark:text-vk-dark-muted">
          This {kindNoun} is gone for everyone.
        </p>
      </article>
    );
  }

  return (
    <article
      className={
        feed
          ? "relative min-w-0 border-b border-vk-divider pb-3 pt-2 dark:border-vk-dark-border"
          : "dx-card relative min-w-0 px-4 py-4 sm:px-5"
      }
    >
      {/* Header: avatar, username, audio/time line, menu at right. */}
      <div className={`flex items-center gap-3 ${feed ? "px-3" : ""}`}>
        <Link
          href={profileHref(post.author.username)}
          className="shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet"
          aria-label={`${author.name}'s profile`}
        >
          {feed ? (
            <span className="block rounded-full bg-gradient-to-tr from-amber-400 via-rose-500 to-vk-violet p-[2.5px]">
              <span className="block overflow-hidden rounded-full border-2 border-white dark:border-black">
                <Avatar
                  username={post.author.username}
                  displayName={post.author.display_name}
                  avatarUrl={post.author.avatar_url}
                  isBot={Boolean(realPost?.author.is_bot)}
                  pixelSize={40}
                  ring={false}
                />
              </span>
            </span>
          ) : (
            <Avatar
              username={post.author.username}
              displayName={post.author.display_name}
              avatarUrl={post.author.avatar_url}
              isBot={Boolean(realPost?.author.is_bot)}
              size="sm"
              ring={false}
            />
          )}
        </Link>
        <div className="min-w-0 flex-1">
          {feed ? (
            <>
              <p className="flex min-w-0 items-center gap-1.5 text-sm leading-5">
                <Link
                  href={profileHref(post.author.username)}
                  title={post.author.username}
                  className="min-w-0 truncate font-bold text-vk-text hover:underline dark:text-vk-dark-text"
                >
                  {post.author.username}
                </Link>
                {(realPost?.author.is_bot ||
                  botForUsername(post.author.username)) && <AiBadge />}
                <FounderBadge username={post.author.username} />
                {post.author.verified && !isFounder(post.author.username) && (
                  <IconVerified className="h-4 w-4 shrink-0" aria-label="Verified" />
                )}
                <span aria-hidden="true" className="shrink-0 text-vk-text-alt2 dark:text-vk-dark-muted2">•</span>
                <span className="shrink-0 font-normal text-vk-text-alt dark:text-vk-dark-muted">
                  {timeAgo(post.created_at)}
                </span>
              </p>
              {audienceLabel && (
                <p className="truncate text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
                  {audienceLabel}
                </p>
              )}
            </>
          ) : (
            <>
              <p className="flex flex-wrap items-center gap-x-1.5 text-[15px] leading-5">
                <Link
                  href={profileHref(post.author.username)}
                  title={author.name}
                  className="max-w-full break-words font-bold text-vk-text hover:underline dark:text-vk-dark-text"
                >
                  {author.name}
                </Link>
                {(realPost?.author.is_bot ||
                  botForUsername(post.author.username)) && <AiBadge />}
                <FounderBadge username={post.author.username} />
                {post.author.verified && !isFounder(post.author.username) && (
                  <IconVerified className="h-4 w-4 shrink-0" aria-label="Verified" />
                )}
                <ActionSentence post={post} />
              </p>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[13px] text-vk-text-alt2 dark:text-vk-dark-muted2">
                <span title={`@${post.author.username}`} className="break-all">
                  @{post.author.username}
                </span>
                <span aria-hidden="true">·</span>
                <span>{timeAgo(post.created_at)}</span>
                {audienceLabel && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{audienceLabel}</span>
                  </>
                )}
              </p>
            </>
          )}
        </div>

        <div className="relative -mr-2 shrink-0" ref={menuRef}>
          <button
            type="button"
            onClick={(event) => {
              setMenuView("main");
              // Near the viewport bottom the menu flips up so it
              // is never cut off below the fold.
              setMenuOpensUpState(
                menuOpensUp(event.currentTarget, 440),
              );
              setMenuOpen((v) => !v);
            }}
            aria-label={`${kindNounCap} options`}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            className="dx-icon-btn"
          >
            <IconDots className="h-5 w-5" />
          </button>
          {menuOpen && (
            <div
              ref={postMenuPanelRef}
              role="menu"
              aria-label={`${kindNounCap} options`}
              className={`dx-menu absolute right-0 z-50 max-h-[70dvh] w-64 max-w-[calc(100vw-2rem)] overflow-y-auto ${
                menuOpensUpState ? "bottom-full mb-1" : "top-full mt-1"
              }`}
            >
              {menuView === "main" && (
                <>
                  {canManagePost && (
                    <>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          setEditingCaption(true);
                        }}
                        className="dx-menu-item"
                      >
                        <IconEdit className="h-4 w-4 shrink-0" />
                        Edit caption
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => setMenuView("delete")}
                        className="dx-menu-item text-vk-error dark:text-vk-error-light"
                      >
                        <IconDelete className="h-4 w-4 shrink-0" />
                        Delete {kindNoun}
                      </button>
                      <div
                        className="my-1.5 border-t border-vk-divider dark:border-vk-dark-border"
                        aria-hidden="true"
                      />
                    </>
                  )}
                  <Link
                    href={mediaHref}
                    onClick={() => setMenuOpen(false)}
                    role="menuitem"
                    className="dx-menu-item"
                  >
                    {isVideoMedia ? "Open in Reels" : "Open post"}
                  </Link>
                  <Link
                    href={profileHref(post.author.username)}
                    onClick={() => setMenuOpen(false)}
                    role="menuitem"
                    className="dx-menu-item"
                  >
                    View profile
                  </Link>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      sharePost();
                      setMenuOpen(false);
                    }}
                    className="dx-menu-item"
                  >
                    Copy link
                  </button>
                  {realPost && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        if (!me || !realUser) {
                          router.push(loginHref);
                          return;
                        }
                        setQuoteOpen(true);
                      }}
                      className="dx-menu-item"
                    >
                      Quote {kindNoun}
                    </button>
                  )}
                  {(captionOverride ?? post.body) && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        copyPostText();
                        setMenuOpen(false);
                      }}
                      className="dx-menu-item"
                    >
                      {copied ? "Copied" : `Copy ${kindNoun} text`}
                    </button>
                  )}
                  {me && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => setMenuView("save")}
                      className="dx-menu-item"
                    >
                      {isSaved ? "Saved. Change collection" : "Save to collection"}
                    </button>
                  )}
                  {me && !isOwnPost && (
                    <button
                      type="button"
                      role="menuitem"
                      aria-pressed={authorIsFavorite}
                      onClick={() => {
                        toggleFavoriteAuthor(post.author.username);
                        setSaveTick((v) => v + 1);
                        setMenuOpen(false);
                      }}
                      className="dx-menu-item justify-between"
                    >
                      {authorIsFavorite
                        ? `Remove @${post.author.username} from Favorites`
                        : `Add @${post.author.username} to Favorites`}
                      {authorIsFavorite && (
                        <IconCheck className="h-4 w-4 shrink-0 text-vk-violet-ink dark:text-vk-violet-light" />
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setWhyOpen((v) => !v);
                    }}
                    className="dx-menu-item"
                  >
                    <IconInfo className="h-4 w-4 shrink-0" />
                    Why am I seeing this?
                  </button>

                  {!isOwnPost && (
                    <>
                      <div
                        className="my-1.5 border-t border-vk-divider dark:border-vk-dark-border"
                        aria-hidden="true"
                      />
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setSafetyAction("mute");
                          setMenuView("confirm");
                        }}
                        className="dx-menu-item"
                      >
                        <IconMute className="h-4 w-4 shrink-0" />
                        Mute @{post.author.username}
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setSafetyAction("block");
                          setMenuView("confirm");
                        }}
                        className="dx-menu-item text-vk-error dark:text-vk-error-light"
                      >
                        Block @{post.author.username}
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setSafetyAction("report");
                          setMenuView("confirm");
                        }}
                        className="dx-menu-item text-vk-error dark:text-vk-error-light"
                      >
                        Report {kindNoun}
                      </button>
                    </>
                  )}
                </>
              )}

              {menuView === "delete" && canManagePost && (
                <div className="px-3 py-2">
                  <p className="text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
                    Delete this {kindNoun}?
                  </p>
                  <p className="mt-1 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
                    It will be removed for everyone, with its
                    comments, likes and reposts.
                  </p>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      data-autofocus
                      onClick={() => setMenuView("main")}
                      className="dx-btn dx-btn-secondary min-h-11 flex-1"
                    >
                      Keep it
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteOwnPost()}
                      disabled={deletingPost}
                      className="dx-btn min-h-11 flex-1 bg-vk-error text-white hover:bg-vk-red-hover disabled:opacity-50"
                    >
                      {deletingPost ? "Deleting…" : "Delete"}
                    </button>
                  </div>
                </div>
              )}

              {menuView === "save" && me && (
                <>
                  <button
                    type="button"
                    onClick={() => setMenuView("main")}
                    className="dx-menu-item font-semibold text-vk-violet-ink dark:text-vk-violet-light"
                  >
                    Back
                  </button>
                  {myCollections.length === 0 && (
                    <p className="px-3 py-2 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
                      No collections yet. Create one below.
                    </p>
                  )}
                  {myCollections.map((c) => {
                    const inHere = savedHere.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        aria-pressed={inHere}
                        onClick={() => {
                          if (inHere) {
                            removePostFromCollection(me.username, effectivePostId, c.id);
                          } else {
                            savePostToCollection(me.username, effectivePostId, c.id);
                          }
                          setSaveTick((v) => v + 1);
                        }}
                        className="dx-menu-item justify-between"
                      >
                        <span title={c.name} className="min-w-0 break-words">
                          {c.name}
                        </span>
                        {inHere && (
                          <IconCheck className="h-4 w-4 shrink-0 text-vk-violet-ink dark:text-vk-violet-light" />
                        )}
                      </button>
                    );
                  })}
                  <div className="flex gap-2 border-t border-vk-divider p-2 dark:border-vk-dark-border">
                    <input
                      type="text"
                      value={newCollectionName}
                      maxLength={60}
                      onChange={(e) => setNewCollectionName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && newCollectionName.trim()) {
                          const made = createCollection(
                            me.username,
                            newCollectionName,
                          );
                          savePostToCollection(me.username, effectivePostId, made.id);
                          setNewCollectionName("");
                          setSaveTick((v) => v + 1);
                        }
                      }}
                      placeholder="New collection"
                      aria-label="New collection name"
                      className="dx-input min-w-0 flex-1"
                    />
                    <button
                      type="button"
                      disabled={!newCollectionName.trim()}
                      onClick={() => {
                        const made = createCollection(
                          me.username,
                          newCollectionName,
                        );
                        savePostToCollection(me.username, effectivePostId, made.id);
                        setNewCollectionName("");
                        setSaveTick((v) => v + 1);
                      }}
                      className="dx-btn dx-btn-primary shrink-0 px-4"
                    >
                      Save
                    </button>
                  </div>
                </>
              )}

              {menuView === "confirm" && (
                <div className="px-3 py-2">
                  <p className="break-words text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
                    {safetyCopy[safetyAction].title}
                  </p>
                  <p className="mt-1 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
                    {safetyCopy[safetyAction].body}
                  </p>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      data-autofocus
                      onClick={() => setMenuView("main")}
                      className="dx-btn dx-btn-secondary flex-1"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => setMenuView("done")}
                      className="dx-btn flex-1 bg-vk-error text-white hover:bg-vk-red-hover"
                    >
                      {safetyCopy[safetyAction].confirm}
                    </button>
                  </div>
                </div>
              )}

              {menuView === "done" && (
                <div className="px-3 py-2">
                  <p className="text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
                    Thanks for telling us
                  </p>
                  <p className="mt-1 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
                    This is not available yet, so nothing was sent and
                    nothing changed.
                  </p>
                  <button
                    type="button"
                    onClick={() => setMenuOpen(false)}
                    className="dx-btn dx-btn-primary mt-3 w-full"
                  >
                    Done
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {whyOpen && (
        <div className={`mt-3 flex items-start gap-2 rounded-xl bg-vk-highlight px-3 py-2 dark:bg-vk-dark-alt ${feed ? "mx-3" : ""}`}>
          <IconInfo className="mt-2.5 h-4 w-4 shrink-0 text-vk-text-alt dark:text-vk-dark-muted" />
          <div className="min-w-0 flex-1 py-2 text-sm leading-6 text-vk-text dark:text-vk-dark-text">
            <p className="font-bold">Why am I seeing this?</p>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              <li>
                {me && post.author.username === me.username
                  ? "This is your own post."
                  : isFavoriteAuthor(post.author.username)
                    ? `${author.name} is in your Favorites.`
                    : "This is one of the latest real posts on Dixlen. Home shows recent posts from everyone, not only people you follow."}
              </li>
              <li>
                Home is chronological: the latest posts come first,
                in the same order for everyone.
              </li>
              <li>
                No suggestions are mixed in, and no advertiser paid
                for this placement. Muted words from Settings can
                hide posts like this on this device.
              </li>
            </ul>
          </div>
          <button
            type="button"
            onClick={() => setWhyOpen(false)}
            aria-label="Close explanation"
            className="dx-icon-btn shrink-0"
          >
            <IconX className="h-4 w-4" />
          </button>
        </div>
      )}

      {showBody && !feed && (
        // Mentions/hashtags/URLs inside the caption are real links,
        // so the body cannot itself be an anchor (nested links).
        // Tapping plain caption text still opens the detail page.
        <p
          onClick={
            pathname.startsWith("/posts/")
              ? undefined
              : (e) => {
                  if ((e.target as HTMLElement).closest("a")) return;
                  router.push(detailHref);
                }
          }
          className={`mt-2 whitespace-pre-wrap break-words text-[15px] leading-6 text-vk-text dark:text-vk-dark-text ${pathname.startsWith("/posts/") ? "" : "cursor-pointer"}`}
        >
          <RichText text={displayBody} />
        </p>
      )}
      {!feed && quotedId && quotedId !== effectivePostId && (
        <QuotedPostCard quotedId={quotedId} />
      )}

      <div
        className="relative touch-manipulation select-none [-webkit-touch-callout:none]"
        onClickCapture={onMediaClickCapture}
        onDoubleClick={(e) => {
          if (feed) e.preventDefault();
        }}
      >
      {post.media && <MediaTile media={post.media} href={mediaHref} authorName={author.name} bleedClass={bleed} />}

      {post.poll && <PollBox poll={post.poll} />}

      {/* Link preview for the first URL in the caption; renders
          nothing when the endpoint/page gives no preview. */}
      {showBody && !feed && <LinkPreviewCard text={displayBody} />}

      {realPost?.media_url && realPost.media_type?.startsWith("video/") && (
        <Link
          href={reelsHref}
          aria-label="Open video in Reels"
          className={`relative block ${bleed}`}
        >
          <SafeVideo
            src={realPost.media_url}
            label={`Video by ${author.name}${realPost.caption ? `: ${realPost.caption}` : ""}`}
            caption={realPost.caption}
            className="block max-h-[560px] w-full bg-vk-highlight object-contain dark:bg-vk-dark-alt"
            errorClassName="aspect-video w-full"
          />
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden="true">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-black/45">
              <IconIgPlay className="ml-1 h-7 w-7 text-white" />
            </span>
          </span>
        </Link>
      )}

      {post.image_url && !realPost?.media_type?.startsWith("video/") && (
        <Link href={detailHref} aria-label="Open post" className={`block ${bleed}`}>
          <SafeImage
            src={post.image_url}
            alt={`Photo by ${author.name}${realPost?.caption ? `: ${realPost.caption}` : ""}`}
            caption={realPost?.caption}
            className="block h-auto max-h-[560px] w-full object-cover"
            errorClassName="aspect-[4/3] w-full"
          />
        </Link>
      )}

      {burst && (
        <span
          key={burst.key}
          aria-hidden="true"
          className="dx-heart-burst pointer-events-none absolute z-10"
          style={{ left: `${burst.x}%`, top: `${burst.y}%` }}
        >
          <span className="block -translate-x-1/2 -translate-y-1/2">
            <IconIgHeart
              filled
              className="h-24 w-24 text-white drop-shadow-[0_4px_16px_rgba(0,0,0,0.45)]"
            />
          </span>
        </span>
      )}
      </div>

      {feed && mediaCount > 1 && (
        <div className="flex justify-center gap-1.5 pt-2" aria-hidden="true">
          {Array.from({ length: mediaCount }).map((_, i) => (
            <span key={i} className={`h-1.5 w-1.5 rounded-full ${i === 0 ? "bg-vk-violet" : "bg-vk-text-alt2/50 dark:bg-vk-dark-muted2/50"}`} />
          ))}
        </div>
      )}

      {/* Actions: Like, Comment, Repost, Share, Save. */}
      <div className={`relative mt-1 flex items-center ${feed ? "gap-3 px-3" : "gap-1 border-t border-vk-divider pt-1 dark:border-vk-dark-border"}`}>
        <div
          className={feed ? "flex min-w-0" : "flex min-w-0 flex-1"}
          ref={pickerRef}
          onMouseEnter={pickerMouseEnter}
          onMouseLeave={pickerMouseLeave}
        >
          <button
            type="button"
            onClick={onLikeButton}
            onPointerDown={openPickerSoon}
            onPointerMove={pickerPointerMove}
            onPointerUp={cancelPickerSoon}
            onPointerLeave={(e) => {
              if (e.pointerType === "mouse") cancelPickerSoon();
            }}
            onPointerCancel={cancelPickerSoon}
            onContextMenu={(e) => e.preventDefault()}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                pickerPinnedRef.current = true;
                setPickerKeyboard(true);
                setPickerOpen(true);
              }
            }}
            aria-pressed={Boolean(myReaction)}
            aria-haspopup="menu"
            aria-expanded={pickerOpen}
            aria-label={
              myReaction
                ? `Your reaction is ${myReaction.label}, ${total} total. Tap to remove it, hover or long-press to change it`
                : `Like this ${kindNoun}, ${total} so far. Hover or long-press for more reactions`
            }
            className={`${actionBtn} touch-manipulation select-none [-webkit-touch-callout:none] ${
              myReaction
                ? "text-vk-violet-ink dark:text-vk-violet-light"
                : "text-vk-text-alt dark:text-vk-dark-muted"
            }`}
          >
            <span
              key={likePopKey}
              aria-hidden="true"
              className={`w-5 shrink-0 text-center text-base leading-none ${likePopKey > 0 && myReaction ? "dx-reaction-pop" : ""}`}
            >
              {feed ? (
                myReaction && myReaction.key !== "like" ? (
                  myReaction.emoji
                ) : (
                  <IconIgHeart filled={Boolean(myReaction)} className={`h-6 w-6 ${myReaction ? "text-rose-500" : ""}`} />
                )
              ) : myReaction && myReaction.key !== "like" ? (
                myReaction.emoji
              ) : (
                <IconThumbsUp className="h-5 w-5" />
              )}
            </span>
            <span className={actionLabel}>
              {myReaction ? myReaction.label : "Like"}
            </span>
            <span className={`${actionCount} ${feed || total > 0 ? "" : "invisible"}`}>
              {total > 0 ? total : "0"}
            </span>
            <IconChevronDown
              className={`h-3.5 w-3.5 shrink-0 ${pickerOpen ? "" : "invisible"}`}
            />
          </button>
          {pickerOpen && (
            <div className="absolute bottom-full left-0 z-50 pb-2">
            <div
              ref={pickerPanelRef}
              role="menu"
              aria-label="Choose a reaction"
              onMouseEnter={pickerMouseEnter}
              onMouseLeave={pickerMouseLeave}
              className="dx-menu flex max-w-[calc(100vw-2rem)] gap-0.5 overflow-x-auto"
            >
              {REACTIONS.map((r) => (
                <button
                  key={r.key}
                  type="button"
                  role="menuitemradio"
                  aria-checked={post.my_reaction === r.key}
                  title={r.label}
                  aria-label={r.label}
                  onClick={() => {
                    closePicker();
                    void onReact(r.key);
                  }}
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl transition-transform hover:scale-110 ${
                    post.my_reaction === r.key
                      ? "bg-vk-violet-soft ring-2 ring-vk-violet dark:bg-vk-dark-alt"
                      : ""
                  }`}
                >
                  {r.emoji}
                </button>
              ))}
              <button
                type="button"
                aria-label="Close reactions"
                title="Close"
                onClick={closePicker}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-vk-text-alt transition-colors hover:bg-vk-highlight dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
              >
                <IconX className="h-5 w-5" />
              </button>
            </div>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => setCommentsOpen((v) => !v)}
          aria-expanded={commentsOpen}
          aria-label={`Comments, ${commentCount} comment${commentCount === 1 ? "" : "s"}`}
          className={`${actionBtn} text-vk-text-alt dark:text-vk-dark-muted`}
        >
          <IconChat className={`${feed ? "h-6 w-6" : "h-5 w-5"} shrink-0`} />
          <span className={actionLabel}>Comment</span>
          <span
            className={`${actionCount} ${feed || commentCount > 0 ? "" : "invisible"}`}
          >
            {commentCount > 0 ? commentCount : "0"}
          </span>
        </button>
        <button
          type="button"
          onClick={() => void onRepost()}
          disabled={repostBusy}
          aria-pressed={reposted}
          aria-label={`${reposted ? "Remove repost" : `Repost this ${kindNoun}`}, ${repostCount} repost${repostCount === 1 ? "" : "s"}`}
          className={`${actionBtn} ${
            reposted
              ? "text-emerald-700 dark:text-emerald-400"
              : "text-vk-text-alt dark:text-vk-dark-muted"
          }`}
        >
          <IconIgRepost className={`${feed ? "h-6 w-6" : "h-5 w-5"} shrink-0`} />
          <span className={actionLabel}>Repost</span>
          <span
            className={`${actionCount} ${feed || repostCount > 0 ? "" : "invisible"}`}
          >
            {repostCount > 0 ? repostCount : "0"}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setShareOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={shareOpen}
          aria-label={`Share this ${kindNoun}, ${shares} share${shares === 1 ? "" : "s"}`}
          className={`${actionBtn} text-vk-text-alt dark:text-vk-dark-muted`}
        >
          <IconShare className={`${feed ? "h-6 w-6" : "h-[18px] w-[18px]"} shrink-0`} />
          <span className={actionLabel}>Share</span>
          <span className={`${actionCount} ${feed || shares > 0 ? "" : "invisible"}`}>
            {shares > 0 ? shares : "0"}
          </span>
        </button>
        <button
          type="button"
          onClick={toggleSave}
          aria-pressed={isSaved}
          aria-label={
            isSaved ? `Remove from saved ${kindNoun}s` : `Save this ${kindNoun}`
          }
          className={`${actionBtn} ${feed ? "ml-auto" : ""} ${
            isSaved ? "text-vk-violet-ink" : "text-vk-text-alt dark:text-vk-dark-muted"
          }`}
        >
          <IconIgBookmark filled={isSaved} className={`${feed ? "h-6 w-6" : "h-5 w-5"} shrink-0`} />
          <span className={actionLabel}>Save</span>
          {!feed && <span className={`${actionCount} invisible`}>0</span>}
        </button>
      </div>

      {feed && (showBody || quotedId) && (
        <div className="px-3">
          {showBody && (
          <p dir="auto" className={`break-words text-sm leading-6 text-vk-text dark:text-vk-dark-text ${captionExpanded ? "whitespace-pre-wrap" : "line-clamp-2"}`}>
            <Link href={profileHref(post.author.username)} className="font-bold hover:underline">
              {post.author.username}
            </Link>{" "}
            <RichText text={displayBody} />
          </p>
          )}
          {quotedId && quotedId !== effectivePostId && (
            <QuotedPostCard quotedId={quotedId} />
          )}
          {displayBody.length > 90 && (
            <button type="button" onClick={() => setCaptionExpanded((v) => !v)} className="min-h-11 text-sm text-vk-text-alt transition-opacity hover:opacity-70 dark:text-vk-dark-muted">
              {captionExpanded ? "less" : "more"}
            </button>
          )}
          {!commentsOpen && commentCount > 0 && (
            <button
              type="button"
              onClick={() => setCommentsOpen(true)}
              className="flex min-h-11 items-center text-sm text-vk-text-alt transition-opacity hover:opacity-70 dark:text-vk-dark-muted"
            >
              View all {commentCount} comment{commentCount === 1 ? "" : "s"}
            </button>
          )}
          <LinkPreviewCard text={displayBody} />
        </div>
      )}

      {linkCopied && (
        <p
          role="status"
          className="dx-pop pointer-events-none absolute bottom-16 left-1/2 z-20 w-fit -translate-x-1/2 whitespace-nowrap rounded-full bg-vk-text px-4 py-2 text-sm font-medium text-white shadow-lg dark:bg-vk-dark-alt dark:text-vk-dark-text"
        >
          Link copied
        </p>
      )}

      {actionError && (
        <p
          role="alert"
          className="absolute bottom-16 left-1/2 z-20 w-max max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-2xl bg-vk-text px-4 py-2 text-center text-sm font-semibold text-white shadow-lg dark:bg-vk-dark-alt"
        >
          {actionError}
        </p>
      )}

      {commentsOpen && (
        <div className={`mt-2 border-t border-vk-divider pt-1 dark:border-vk-dark-border ${feed ? "px-3" : ""}`}>
          <PostComments
            postId={effectivePostId}
            postAuthorUsername={post.author.username}
            initialCount={commentCount}
            onCountChange={setCommentCount}
          />
        </div>
      )}

      {shareOpen && (
        <ShareSheet
          postId={effectivePostId}
          caption={displayBody}
          shareUrl={shareUrl}
          kindNoun={kindNoun}
          onClose={() => setShareOpen(false)}
          onCopyLink={sharePost}
          onSent={() =>
            setShareCount((prev) => (prev ?? post.shares_count ?? 0) + 1)
          }
        />
      )}

      {quoteOpen && realPost && (
        <QuotePostDialog
          quotedId={effectivePostId}
          quotedAuthor={post.author.username}
          shareUrl={shareUrl}
          onClose={() => setQuoteOpen(false)}
        />
      )}

      {editingCaption && (
        <EditCaptionDialog
          post={{ id: effectivePostId, caption: captionOverride ?? post.body }}
          onClose={() => setEditingCaption(false)}
          onSaved={(caption) => setCaptionOverride(caption)}
        />
      )}
    </article>
  );
}
