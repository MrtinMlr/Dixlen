"use client";

// Instagram Create sheet (Martin, 2026-12-12): every + in the app
// (mobile home/profile header, Reels, desktop rail) opens this.
// Handle, "Create" title, icon rows: Reel, Post, Story, Highlights,
// Live. Reel/Post/Story open a real composer in real mode: pick
// from the device (or camera), preview, caption, publish through
// POST /media then POST /posts. Highlights and Live are honestly
// labelled not connected yet; tapping one shows that note, never a
// fake flow. Without a real account every row says plainly that
// publishing needs one, with the sign-in path right there — there
// is no demo persona to post as any more.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "../lib/auth";
import {
  MAX_CAPTION_CHARS,
  MAX_MEDIA_BYTES,
  createRealPost,
  uploadMedia,
  type RealPost,
  type RealPostKind,
} from "../lib/posts-api";
import { RealApiError } from "../lib/real-api";
import {
  IconBroadcast,
  IconCamera,
  IconCheckCircle,
  IconChevronLeft,
  IconGrid,
  IconHighlights,
  IconImage,
  IconReels,
  IconStoryPlus,
  IconX,
} from "./icons";

type View =
  | { name: "menu" }
  | { name: "composer"; kind: RealPostKind }
  | { name: "done"; post: RealPost };

const KIND_LABEL: Record<RealPostKind, string> = {
  reel: "Reel",
  post: "Post",
  story: "Story",
};

export function CreateSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { realUser } = useAuth();
  const router = useRouter();
  const [view, setView] = useState<View>({ name: "menu" });
  const [note, setNote] = useState("");
  // The story add-rings dispatch dixlen:create with detail.kind=
  // "story" (components/Stories.tsx); remember it so opening lands
  // straight on that composer instead of the menu. The sheet stays
  // mounted in the rail, so this listener sees the event even while
  // closed. A plain dixlen:create (every other +) means the menu.
  const pendingKindRef = useRef<RealPostKind | null>(null);
  useEffect(() => {
    const onCreate = (event: Event) => {
      const kind = (event as CustomEvent<{ kind?: string }>).detail?.kind;
      pendingKindRef.current =
        kind === "story" || kind === "post" || kind === "reel" ? kind : null;
    };
    window.addEventListener("dixlen:create", onCreate);
    return () => window.removeEventListener("dixlen:create", onCreate);
  }, []);

  useEffect(() => {
    if (!open) return;
    const pending = pendingKindRef.current;
    pendingKindRef.current = null;
    setView(
      pending && realUser
        ? { name: "composer", kind: pending }
        : { name: "menu" },
    );
    setNote(
      pending && !realUser
        ? `${KIND_LABEL[pending]} publishing needs a real account. Log in to publish for real.`
        : "",
    );
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  const pick = (kind: RealPostKind) => {
    setNote("");
    if (!realUser) {
      setNote(
        `${KIND_LABEL[kind]} publishing needs a real account. Log in to publish for real.`,
      );
      return;
    }
    setView({ name: "composer", kind });
  };

  const rows: {
    key: string;
    label: string;
    hint?: string;
    icon: React.ReactNode;
    onClick: () => void;
  }[] = [
    {
      key: "reel",
      label: "Reel",
      icon: <IconReels className="h-6 w-6" />,
      onClick: () => pick("reel"),
    },
    {
      key: "post",
      label: "Post",
      icon: <IconGrid className="h-6 w-6" />,
      onClick: () => pick("post"),
    },
    {
      key: "story",
      label: "Story",
      icon: <IconStoryPlus className="h-6 w-6" />,
      onClick: () => pick("story"),
    },
    {
      key: "highlights",
      label: "Highlights",
      hint: "Not connected yet",
      icon: <IconHighlights className="h-6 w-6" />,
      onClick: () =>
        setNote("Highlights are not connected yet. Stories you publish are real; grouping them into highlights comes later."),
    },
    {
      key: "live",
      label: "Live",
      hint: "Not connected yet",
      icon: <IconBroadcast className="h-6 w-6" />,
      onClick: () =>
        setNote("Going live is not connected yet. There is no live streaming backend, so nothing starts when you tap this."),
    },
  ];

  const title =
    view.name === "composer"
      ? `New ${KIND_LABEL[view.kind].toLowerCase()}`
      : view.name === "done"
        ? "Published"
        : "Create";

  return (
    <div className="fixed inset-0 z-[90]" role="dialog" aria-modal="true" aria-label={title}>
      <button
        type="button"
        aria-label="Close create sheet"
        onClick={onClose}
        className="dx-fade-in absolute inset-0 cursor-default bg-black/60"
      />
      <div className="dx-sheet-up absolute inset-x-0 bottom-0 max-h-[92dvh] overflow-y-auto rounded-t-3xl bg-white px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-2 shadow-vk-over-dark dark:bg-vk-dark-card sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-full sm:max-w-[560px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl sm:pb-5 sm:pt-3">
        <div
          aria-hidden="true"
          className="mx-auto mb-1 h-1.5 w-10 rounded-full bg-vk-border dark:bg-vk-dark-border sm:hidden"
        />
        <div className="flex items-center gap-1 pb-2">
          {view.name !== "menu" && view.name !== "done" ? (
            <button
              type="button"
              onClick={() => setView({ name: "menu" })}
              aria-label="Back to create menu"
              className="dx-icon-btn -ml-2 shrink-0"
            >
              <IconChevronLeft className="h-6 w-6" />
            </button>
          ) : (
            <span className="w-9 shrink-0" aria-hidden="true" />
          )}
          <h2 className="min-w-0 flex-1 text-center text-base font-bold text-vk-text dark:text-vk-dark-text">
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

        {view.name === "menu" && (
          <div>
            {!realUser && (
              <div className="mx-1 mb-2 rounded-[14px] bg-vk-highlight px-4 py-3 dark:bg-vk-dark-alt">
                <p className="text-sm leading-6 text-vk-text dark:text-vk-dark-text">
                  Publishing needs a real account. Log in and your
                  posts, reels and stories are real.
                </p>
                <Link
                  href="/login"
                  onClick={onClose}
                  className="dx-btn dx-btn-primary mt-3 min-h-11 px-5"
                >
                  Log in
                </Link>
              </div>
            )}
            <ul className="divide-y divide-vk-divider dark:divide-vk-dark-border">
              {rows.map((row) => (
                <li key={row.key}>
                  <button
                    type="button"
                    onClick={row.onClick}
                    className="flex min-h-14 w-full items-center gap-4 rounded-[10px] px-2 py-2 text-left transition-colors hover:bg-vk-highlight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet dark:hover:bg-vk-dark-alt"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-vk-highlight text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text">
                      {row.icon}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">
                        {row.label}
                      </span>
                      {row.hint && (
                        <span className="block text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                          {row.hint}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {note && (
              <p
                role="status"
                className="mx-1 mt-3 rounded-[10px] bg-vk-highlight px-4 py-3 text-sm leading-6 text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"
              >
                {note}
              </p>
            )}
          </div>
        )}

        {view.name === "composer" && (
          <RealComposer
            kind={view.kind}
            onPublished={(post) => setView({ name: "done", post })}
          />
        )}

        {view.name === "done" && (
          <PublishedView post={view.post} onClose={onClose} onAnother={() => setView({ name: "menu" })} />
        )}
      </div>
    </div>
  );
}

function PublishedView({
  post,
  onClose,
  onAnother,
}: {
  post: RealPost;
  onClose: () => void;
  onAnother: () => void;
}) {
  const router = useRouter();
  const go = (href: string) => {
    onClose();
    router.push(href);
  };
  return (
    <div className="px-2 pb-2 pt-2 text-center">
      <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-vk-violet-soft text-vk-violet dark:bg-vk-violet/15 dark:text-vk-cyan-light">
        <IconCheckCircle className="h-8 w-8" />
      </span>
      <p className="mt-3 text-base font-bold text-vk-text dark:text-vk-dark-text">
        Your {KIND_LABEL[post.kind].toLowerCase()} is live
      </p>
      <p className="mx-auto mt-1 max-w-xs text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
        {post.kind === "story"
          ? "It shows in the story row at the top of the feed and on your profile ring for 24 hours. Stories do not appear in Explore or your profile grid."
          : "It is published on your profile and in Explore."}
      </p>
      <div className="mt-5 flex flex-col gap-2 sm:flex-row">
        {post.kind === "story" ? (
          <button
            type="button"
            onClick={() => go("/")}
            className="dx-btn dx-btn-primary min-h-11 flex-1"
          >
            View in feed
          </button>
        ) : (
          <button
            type="button"
            onClick={() => go("/profile")}
            className="dx-btn dx-btn-primary min-h-11 flex-1"
          >
            View profile
          </button>
        )}
        <button
          type="button"
          onClick={() => go(post.kind === "story" ? "/profile" : "/search")}
          className="dx-btn dx-btn-secondary min-h-11 flex-1"
        >
          {post.kind === "story" ? "View profile" : "Open Explore"}
        </button>
      </div>
      <button
        type="button"
        onClick={onAnother}
        className="dx-btn dx-btn-outline mt-2 min-h-11 w-full"
      >
        Create another
      </button>
    </div>
  );
}

function RealComposer({
  kind,
  onPublished,
}: {
  kind: RealPostKind;
  onPublished: (post: RealPost) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const [error, setError] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [preparing, setPreparing] = useState(false);
  const libraryRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const needsMedia = kind !== "post";
  const isVideo = Boolean(file?.type.startsWith("video/"));
  const canPublish =
    !publishing &&
    caption.length <= MAX_CAPTION_CHARS &&
    (needsMedia ? Boolean(file) : Boolean(file) || caption.trim().length > 0);

  const choose = (chosen: File | undefined) => {
    setError("");
    if (!chosen) return;
    if (!chosen.type.startsWith("image/") && !chosen.type.startsWith("video/")) {
      setError("Choose an image or a video file.");
      return;
    }
    if (chosen.type.startsWith("video/") && chosen.size > MAX_MEDIA_BYTES) {
      setError(
        `That video is ${(chosen.size / 1024 / 1024).toFixed(1)} MB. The limit is 25 MB — trim it or choose a shorter clip.`,
      );
      return;
    }
    // Photos of any size are accepted here: they are downscaled and
    // compressed before upload, so a large phone photo succeeds.
    setFile(chosen);
    setPreviewUrl(URL.createObjectURL(chosen));
  };

  const clearFile = () => {
    setFile(null);
    setPreviewUrl(null);
    if (libraryRef.current) libraryRef.current.value = "";
    if (cameraRef.current) cameraRef.current.value = "";
  };

  const publish = async () => {
    if (!canPublish) return;
    setError("");
    setPublishing(true);
    try {
      let mediaKey: string | undefined;
      let mediaType: string | undefined;
      if (file) {
        setPreparing(file.type.startsWith("image/"));
        setProgress(0);
        const uploaded = await uploadMedia(file, (fraction) => {
          setPreparing(false);
          setProgress(fraction);
        });
        setPreparing(false);
        mediaKey = uploaded.key;
        mediaType = uploaded.content_type;
        setProgress(null);
      }
      const post = await createRealPost({
        kind,
        caption,
        mediaKey,
        mediaType,
      });
      onPublished(post);
    } catch (err) {
      setPreparing(false);
      setProgress(null);
      setError(
        err instanceof RealApiError
          ? err.message
          : "Publishing failed. Your caption and media are still here, try again.",
      );
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="px-1 pb-1">
      <input
        ref={libraryRef}
        type="file"
        accept="image/*,video/*"
        className="sr-only"
        aria-label={`Choose media for your ${KIND_LABEL[kind].toLowerCase()}`}
        onChange={(e) => choose(e.target.files?.[0])}
      />
      <input
        ref={cameraRef}
        type="file"
        accept="image/*,video/*"
        capture="environment"
        className="sr-only"
        aria-label="Take a photo or record a video"
        onChange={(e) => choose(e.target.files?.[0])}
      />

      {previewUrl ? (
        <div className="relative overflow-hidden rounded-[14px] bg-black">
          {isVideo ? (
            <video
              src={previewUrl}
              controls
              playsInline
              className={`w-full object-contain ${kind === "post" ? "max-h-[46dvh]" : "aspect-[9/16] max-h-[52dvh]"}`}
            />
          ) : (
            <img
              src={previewUrl}
              alt="Selected media preview"
              className={`w-full object-cover ${kind === "post" ? "aspect-[4/5] max-h-[46dvh]" : "aspect-[9/16] max-h-[52dvh]"}`}
            />
          )}
          <button
            type="button"
            onClick={clearFile}
            disabled={publishing}
            aria-label="Remove selected media"
            className="absolute right-2 top-2 flex h-10 w-10 items-center justify-center rounded-full bg-black/55 text-white transition-colors hover:bg-black/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <IconX className="h-5 w-5" />
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => libraryRef.current?.click()}
            className="flex min-h-28 flex-col items-center justify-center gap-2 rounded-[14px] border border-dashed border-vk-border px-3 py-4 text-center transition-colors hover:bg-vk-highlight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet dark:border-vk-dark-border dark:hover:bg-vk-dark-alt"
          >
            <IconImage className="h-7 w-7 text-vk-violet" />
            <span className="text-sm font-semibold text-vk-text dark:text-vk-dark-text">
              Choose from device
            </span>
            <span className="text-xs leading-5 text-vk-text-alt dark:text-vk-dark-muted">
              Photo (any size) or video up to 25 MB
            </span>
          </button>
          <button
            type="button"
            onClick={() => cameraRef.current?.click()}
            className="flex min-h-28 flex-col items-center justify-center gap-2 rounded-[14px] border border-dashed border-vk-border px-3 py-4 text-center transition-colors hover:bg-vk-highlight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet dark:border-vk-dark-border dark:hover:bg-vk-dark-alt"
          >
            <IconCamera className="h-7 w-7 text-vk-violet" />
            <span className="text-sm font-semibold text-vk-text dark:text-vk-dark-text">
              Camera
            </span>
            <span className="text-xs leading-5 text-vk-text-alt dark:text-vk-dark-muted">
              Take a photo or record
            </span>
          </button>
        </div>
      )}

      {previewUrl && (
        <button
          type="button"
          onClick={() => libraryRef.current?.click()}
          disabled={publishing}
          className="dx-btn dx-btn-outline mt-2 min-h-11 w-full"
        >
          Choose different media
        </button>
      )}

      <label htmlFor={`create-caption-${kind}`} className="dx-label mt-4">
        Caption{needsMedia ? "" : " (or media, or both)"}
      </label>
      <textarea
        id={`create-caption-${kind}`}
        value={caption}
        onChange={(e) => setCaption(e.target.value)}
        maxLength={MAX_CAPTION_CHARS}
        rows={3}
        disabled={publishing}
        placeholder={
          kind === "reel"
            ? "Write a caption for your reel…"
            : kind === "story"
              ? "Add a caption to your story…"
              : "Write a caption…"
        }
        className="dx-input resize-none"
      />
      <p className="mt-1.5 text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
        {caption.length} of {MAX_CAPTION_CHARS} characters
        {needsMedia && !file ? ` · a ${KIND_LABEL[kind].toLowerCase()} needs media` : ""}
      </p>
      {kind === "story" && (
        <p className="mt-1 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
          Stories disappear after 24 hours and only show in the story
          row and on your profile ring, not in Explore or your grid.
        </p>
      )}

      {progress !== null && (
        <div className="mt-3" role="status" aria-label="Uploading media">
          <div className="h-2 overflow-hidden rounded-full bg-vk-highlight dark:bg-vk-dark-alt">
            <div
              className="h-full rounded-full bg-vk-violet transition-[width] duration-150"
              style={{ width: `${Math.round(progress * 100)}%` }}
            />
          </div>
          <p className="mt-1.5 text-[13px] font-medium text-vk-text-alt dark:text-vk-dark-muted">
            {preparing
              ? "Preparing your photo…"
              : `Uploading… ${Math.round(progress * 100)}%`}
          </p>
        </div>
      )}

      {error && (
        <p
          role="alert"
          className="mt-3 rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-medium text-vk-error dark:bg-red-950/40"
        >
          {error}
        </p>
      )}

      <button
        type="button"
        onClick={() => void publish()}
        disabled={!canPublish}
        className="dx-btn dx-btn-primary mt-4 min-h-12 w-full text-[15px]"
      >
        {publishing
          ? preparing
            ? "Preparing photo…"
            : progress !== null
              ? "Uploading…"
            : "Publishing…"
          : `Publish ${KIND_LABEL[kind].toLowerCase()}`}
      </button>
    </div>
  );
}
