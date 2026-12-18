"use client";

// Quote posts, coordinated through existing APIs only: there is no
// quote column or endpoint on the backend yet, so a quote is a real
// text post (POST /posts) whose caption ends with the quoted post's
// Dixlen link on its own line. Cards detect that trailing link,
// fetch the original through GET /posts/:id, and render it as an
// embedded mini-card instead of showing the raw URL. If the original
// is deleted or not visible to the viewer, the card says so and the
// quote text still stands on its own. Nothing here invents counts
// or a relationship the server does not know about.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { timeAgo } from "../lib/api";
import { useAuth } from "../lib/auth";
import { loginHref } from "../lib/login-href";
import {
  MAX_CAPTION_CHARS,
  createRealPost,
  getRealPost,
  publishOutcomeUnknown,
  type RealPost,
} from "../lib/posts-api";
import { profileHref, postHref } from "../lib/profile-link";
import { useOverlayFocus } from "../lib/use-overlay-focus";
import { SheetHandle, useDraggableSheet } from "./DraggableSheet";
import { Avatar } from "./Avatar";
import { FounderBadge } from "./FounderBadge";
import { RichText } from "./RichText";
import { SafeImage } from "./SafeMedia";
import { IconIgPlay, IconX } from "./icons";

// Trailing standalone Dixlen post/reel link, e.g.
//   https://mrtinmlr.github.io/Dixlen/posts/<id>
//   https://dixlen.com/reels?id=<id>
const QUOTED_LINK_RE =
  /(?:^|\n)\s*https?:\/\/[^\s]+\/(?:posts\/([A-Za-z0-9_-]{1,128})|reels\?id=([A-Za-z0-9_-]{1,128}))\s*$/;

export function splitQuotedLink(caption: string): {
  text: string;
  quotedId: string | null;
} {
  const match = caption.match(QUOTED_LINK_RE);
  if (!match) return { text: caption, quotedId: null };
  return {
    text: caption.slice(0, match.index).trimEnd(),
    quotedId: match[1] ?? match[2] ?? null,
  };
}

const quoteCache = new Map<string, Promise<RealPost | null>>();

function loadQuoted(id: string): Promise<RealPost | null> {
  let pending = quoteCache.get(id);
  if (!pending) {
    pending = getRealPost(id).catch(() => null);
    quoteCache.set(id, pending);
  }
  return pending;
}

export function QuotedPostCard({ quotedId }: { quotedId: string }) {
  const [post, setPost] = useState<RealPost | null | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    void loadQuoted(quotedId).then((loaded) => {
      if (!cancelled) setPost(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [quotedId]);

  if (post === undefined) {
    return (
      <div
        aria-busy="true"
        aria-label="Loading quoted post"
        className="mt-3 rounded-2xl border border-vk-divider px-4 py-3 dark:border-vk-dark-border"
      >
        <span className="dx-skeleton block h-4 w-2/5 rounded" />
        <span className="dx-skeleton mt-2 block h-4 w-4/5 rounded" />
      </div>
    );
  }
  if (!post) {
    return (
      <p className="mt-3 rounded-2xl border border-vk-divider px-4 py-3 text-sm text-vk-text-alt dark:border-vk-dark-border dark:text-vk-dark-muted">
        The quoted post is not available. It may have been deleted, or
        its author may not share it with you.
      </p>
    );
  }

  const href =
    post.kind === "reel" || post.media_type?.startsWith("video/")
      ? `/reels?id=${encodeURIComponent(post.id)}`
      : postHref(post.id);
  const quotedText = splitQuotedLink(post.caption ?? "").text;

  return (
    <div className="mt-3 overflow-hidden rounded-2xl border border-vk-divider dark:border-vk-dark-border">
      <div className="flex items-center gap-2.5 px-4 pt-3">
        <Link
          href={profileHref(post.author.username)}
          aria-label={`${post.author.display_name || post.author.username}'s profile`}
          className="shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet"
        >
          <Avatar
            username={post.author.username}
            displayName={post.author.display_name}
            avatarUrl={post.author.avatar_url}
            isBot={Boolean(post.author.is_bot)}
            size="xs"
            ring={false}
          />
        </Link>
        <p className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 text-sm leading-5">
          <Link
            href={profileHref(post.author.username)}
            className="max-w-full truncate font-bold text-vk-text hover:underline dark:text-vk-dark-text"
          >
            {post.author.display_name || post.author.username}
          </Link>
          <FounderBadge username={post.author.username} />
          <span className="truncate text-vk-text-alt dark:text-vk-dark-muted">
            @{post.author.username}
          </span>
          <span aria-hidden="true" className="text-vk-text-alt2 dark:text-vk-dark-muted2">
            ·
          </span>
          <span className="text-vk-text-alt dark:text-vk-dark-muted">
            {timeAgo(new Date(post.created_at).toISOString())}
          </span>
        </p>
      </div>
      <Link href={href} className="block px-4 pb-3 pt-1.5" aria-label="Open quoted post">
        {quotedText && (
          <span className="block whitespace-pre-wrap break-words text-sm leading-6 text-vk-text dark:text-vk-dark-text">
            <RichText text={quotedText} />
          </span>
        )}
        {post.media_url && post.media_type?.startsWith("video/") ? (
          <span className="relative mt-2 block overflow-hidden rounded-xl bg-vk-highlight dark:bg-vk-dark-alt">
            {post.poster_url ? (
              <SafeImage
                src={post.poster_url}
                alt=""
                className="block aspect-video w-full object-cover"
                errorClassName="aspect-video w-full"
              />
            ) : (
              <span className="block aspect-video w-full" />
            )}
            <span className="absolute inset-0 flex items-center justify-center" aria-hidden="true">
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/45">
                <IconIgPlay className="ml-0.5 h-5 w-5 text-white" />
              </span>
            </span>
          </span>
        ) : post.media_url ? (
          <SafeImage
            src={post.media_url}
            alt={quotedText ? `Photo: ${quotedText}` : "Quoted photo"}
            className="mt-2 block max-h-72 w-full rounded-xl object-cover"
            errorClassName="mt-2 aspect-[4/3] w-full rounded-xl"
          />
        ) : null}
      </Link>
    </div>
  );
}

export function QuotePostDialog({
  quotedId,
  quotedAuthor,
  shareUrl,
  onClose,
  onPublished,
}: {
  quotedId: string;
  quotedAuthor: string;
  shareUrl: string;
  onClose: () => void;
  onPublished?: () => void;
}) {
  const { realUser } = useAuth();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const clientIdRef = useRef<string | null>(null);
  const panelRef = useOverlayFocus(true, () => {
    if (!busy) onClose();
  });
  const drag = useDraggableSheet(() => {
    if (!busy) onClose();
  });

  const caption = `${text.trim()}\n\n${shareUrl}`;
  const overLimit = caption.length > MAX_CAPTION_CHARS;
  const canPublish =
    Boolean(realUser) && text.trim().length > 0 && !overLimit && !busy;

  const publish = async () => {
    if (!canPublish) return;
    setBusy(true);
    setError("");
    clientIdRef.current ??= crypto.randomUUID();
    try {
      await createRealPost({
        kind: "post",
        caption,
        clientId: clientIdRef.current,
      });
      onPublished?.();
      onClose();
    } catch (err) {
      setError(
        publishOutcomeUnknown(err)
          ? "We could not confirm whether this posted. Check your profile before retrying; retrying here reuses the same draft, so it will not duplicate."
          : err instanceof Error
            ? err.message
            : "The quote could not be published. Your text is still here.",
      );
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-end justify-center bg-black/55 px-0 sm:items-center sm:px-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Quote post by @${quotedAuthor}`}
    >
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        onClick={() => {
          if (!busy) onClose();
        }}
        className="absolute inset-0 cursor-default"
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        style={drag.sheetStyle}
        className="dx-sheet-up relative max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-white px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3 shadow-vk-over-dark outline-none dark:bg-vk-dark-card sm:rounded-3xl sm:pb-5"
      >
        <SheetHandle {...drag.handleProps} className="-mt-1 sm:hidden" />
        <div className="flex items-center gap-2">
          <h2 className="min-w-0 flex-1 text-base font-bold text-vk-text dark:text-vk-dark-text">
            Quote @{quotedAuthor}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close quote composer"
            className="dx-icon-btn shrink-0 disabled:opacity-40"
          >
            <IconX className="h-5 w-5" />
          </button>
        </div>

        {realUser ? (
          <>
            <label htmlFor={`quote-text-${quotedId}`} className="sr-only">
              Your comment on this post
            </label>
            <textarea
              id={`quote-text-${quotedId}`}
              data-autofocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={4}
              placeholder="Add your thoughts…"
              className="dx-input mt-3 min-h-28 w-full resize-y"
            />
            <p
              className={`mt-1 text-right text-xs ${
                overLimit
                  ? "font-semibold text-vk-error dark:text-vk-error-light"
                  : "text-vk-text-alt dark:text-vk-dark-muted"
              }`}
            >
              {caption.length} of {MAX_CAPTION_CHARS} characters, link
              included
            </p>
            <QuotedPostCard quotedId={quotedId} />
            {error && (
              <p
                role="alert"
                className="mt-3 rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-medium text-vk-error dark:bg-red-950/40 dark:text-vk-error-light"
              >
                {error}
              </p>
            )}
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={busy}
                className="dx-btn dx-btn-secondary min-h-11 flex-1 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void publish()}
                disabled={!canPublish}
                className="dx-btn dx-btn-primary min-h-11 flex-1 disabled:opacity-50"
              >
                {busy ? "Publishing…" : "Publish quote"}
              </button>
            </div>
          </>
        ) : (
          <div className="py-4">
            <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
              Log in to quote this post with your own comment.
            </p>
            <Link href={loginHref()} className="dx-btn dx-btn-primary mt-4 min-h-11 px-5">
              Log in
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
