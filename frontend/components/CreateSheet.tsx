"use client";

// Instagram Create sheet (Martin, 2026-12-12): every + in the app
// (mobile home/profile header, Reels, desktop rail) opens this.
// Handle, "Create" title, icon rows: Reel, Post, Story, Highlights,
// Live. Reel/Post/Story open a real composer in real mode: pick
// from the device (or camera), preview, caption, publish through
// POST /media then POST /posts. Highlights are real: the row goes
// to your profile, where the New circle saves a live story into a
// highlight (also from the story viewer's own menu). Live is
// honestly labelled not connected yet; tapping it shows that note,
// never a fake flow. Without a real account every row says plainly that
// publishing needs one, with the sign-in path right there — there
// is no demo persona to post as any more.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "../lib/auth";
import { loginHref } from "../lib/login-href";
import {
  MAX_CAPTION_CHARS,
  MAX_MEDIA_BYTES,
  createRealPost,
  mimeFromFilename,
  publishOutcomeUnknown,
  uploadMedia,
  type RealPost,
  type RealPostKind,
} from "../lib/posts-api";
import { uploadReelPoster } from "../lib/reel-poster";
import {
  createVideoVariants,
  type VideoVariantFile,
} from "../lib/video-variants";
import { RealApiError } from "../lib/real-api";
import { useOverlayFocus } from "../lib/use-overlay-focus";
import { SheetHandle, useDraggableSheet } from "./DraggableSheet";
import { StoryViewer, realToViewerStory } from "./Stories";
import {
  IconBroadcast,
  IconCamera,
  IconCheckCircle,
  IconChevronLeft,
  IconGrid,
  IconHighlights,
  IconImage,
  IconPoll,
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
  // While a publish is in flight the sheet cannot be closed or
  // backed out of: abandoning it mid-request is how a confirmed
  // post ends up looking unposted and getting published twice.
  const [publishBusy, setPublishBusy] = useState(false);
  // The story add-rings dispatch dixlen:create with detail.kind=
  // "story" (components/Stories.tsx); remember it so opening lands
  // straight on that composer instead of the menu. The sheet stays
  // mounted in the rail, so this listener sees the event even while
  // closed. A plain dixlen:create (every other +) means the menu.
  const pendingKindRef = useRef<RealPostKind | null>(null);
  const publishBusyRef = useRef(false);
  publishBusyRef.current = publishBusy;
  useEffect(() => {
    const onCreate = (event: Event) => {
      const kind = (event as CustomEvent<{ kind?: string }>).detail?.kind;
      pendingKindRef.current =
        kind === "story" || kind === "post" || kind === "reel" ? kind : null;
    };
    window.addEventListener("dixlen:create", onCreate);
    return () => window.removeEventListener("dixlen:create", onCreate);
  }, []);

  // Focus in on open, Tab trapped, Escape closes (unless a
  // publish is in flight), focus returns to the + that opened it.
  const panelRef = useOverlayFocus(open, () => {
    if (!publishBusyRef.current) onClose();
  }, { focusKey: view.name });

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
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [open, onClose]);

  // Hooks must run on every render, open or closed: this hook used
  // to sit below the closed early-return, so tapping + crashed the
  // sheet ("rendered more hooks") and the Create list never appeared.
  const drag = useDraggableSheet(() => {
    if (!publishBusyRef.current) onClose();
  });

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
    disabled?: boolean;
    onClick: () => void;
  }[] = [
    {
      key: "reel",
      label: "Reel", hint: "Short vertical video",
      icon: <IconReels className="h-6 w-6" />,
      onClick: () => pick("reel"),
    },
    {
      key: "post",
      label: "Post", hint: "Text or photo",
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
      hint: "Save a story to your profile",
      icon: <IconHighlights className="h-6 w-6" />,
      onClick: () => {
        if (!realUser) {
          setNote(
            "Highlights need a real account. Log in to save your stories to your profile.",
          );
          return;
        }
        onClose();
        router.push("/profile");
      },
    },
    {
      // No poll endpoint on the backend yet (no poll table, votes
      // would be local-only and lost), so this row is honest about
      // it instead of publishing a plain text post dressed as a poll.
      key: "poll",
      label: "Poll",
      hint: "Ask a question with options",
      icon: <IconPoll className="h-6 w-6" />,
      onClick: () =>
        pick("post"),
    },
    {
      key: "live",
      label: "Live (not connected yet)",
      hint: "Live streaming is not available yet",
      disabled: true,
      icon: <IconBroadcast className="h-6 w-6" />,
      onClick: () =>
        setNote("Going live is not connected yet. There is no live streaming backend, so nothing starts when you tap this."),
    },
  ];

  const title =
    view.name === "composer"
      ? `New ${KIND_LABEL[view.kind].toLowerCase()}`
      : view.name === "done"
        ? view.post.scheduled
          ? "Scheduled"
          : "Published"
        : "Create";

  return (
    <div className="fixed inset-0 z-[90]" role="dialog" aria-modal="true" aria-label={title}>
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        onClick={() => {
          if (!publishBusy) onClose();
        }}
        className="dx-fade-in absolute inset-0 cursor-default bg-black/60"
      />
      <div ref={panelRef} tabIndex={-1} style={drag.sheetStyle} className="dx-sheet-up absolute inset-x-0 bottom-0 max-h-[92dvh] outline-none overflow-y-auto rounded-t-3xl bg-white px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-2 shadow-vk-over-dark dark:bg-vk-dark-card sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-full sm:max-w-[560px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl sm:pb-5 sm:pt-3">
        <SheetHandle {...drag.handleProps} className="-mt-1 sm:hidden" />
        <div className="sticky top-0 z-10 flex items-center gap-1 bg-white pb-2 dark:bg-vk-dark-card">
          {view.name !== "menu" && view.name !== "done" ? (
            <button
              type="button"
              onClick={() => setView({ name: "menu" })}
              disabled={publishBusy}
              aria-label="Back to create menu"
              className="dx-icon-btn -ml-2 shrink-0 disabled:opacity-40"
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
            disabled={publishBusy}
            aria-label="Close"
            className="dx-icon-btn -mr-2 shrink-0 disabled:opacity-40"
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
                  href={loginHref()}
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
                    disabled={row.disabled}
                    aria-disabled={row.disabled || undefined}
                    className="flex min-h-14 w-full items-center gap-4 rounded-[10px] px-2 py-2 text-left transition-colors hover:bg-vk-highlight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent dark:hover:bg-vk-dark-alt dark:disabled:hover:bg-transparent"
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
            onPublishingChange={setPublishBusy}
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
  const [viewingStory, setViewingStory] = useState(false);
  const go = (href: string) => {
    onClose();
    router.push(href);
  };
  return (
    <div className="px-2 pb-2 pt-2 text-center">
      <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-vk-violet-soft text-vk-violet-ink dark:bg-vk-violet/15 dark:text-vk-cyan-light">
        <IconCheckCircle className="h-8 w-8" />
      </span>
      <p className="mt-3 text-base font-bold text-vk-text dark:text-vk-dark-text">
        {post.scheduled
          ? `Your ${KIND_LABEL[post.kind].toLowerCase()} is scheduled`
          : `Your ${KIND_LABEL[post.kind].toLowerCase()} is live`}
      </p>
      <p className="mx-auto mt-1 max-w-xs text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
        {post.scheduled
          ? `Nobody can see it until ${new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(post.publish_at ?? post.created_at))}. Then it publishes on its own. Manage it in Settings, under Scheduled.`
          : post.kind === "story"
            ? "It shows in the story row at the top of the feed and on your profile ring for 24 hours. Stories do not appear in Explore or your profile grid."
            : "It is published on your profile and in Explore."}
      </p>
      <div className="mt-5 flex flex-col gap-2 sm:flex-row">
        {post.scheduled ? (
          <button
            type="button"
            onClick={() => go("/settings#scheduled")}
            className="dx-btn dx-btn-primary min-h-11 flex-1"
          >
            View scheduled
          </button>
        ) : post.kind === "story" ? (
          <button
            type="button"
            onClick={() => setViewingStory(true)}
            className="dx-btn dx-btn-primary min-h-11 flex-1"
          >
            View story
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
          onClick={() =>
            go(post.scheduled || post.kind === "story" ? "/profile" : "/search")
          }
          className="dx-btn dx-btn-secondary min-h-11 flex-1"
        >
          {post.scheduled || post.kind === "story"
            ? "View profile"
            : "Open Explore"}
        </button>
      </div>
      <button
        type="button"
        onClick={onAnother}
        className="dx-btn dx-btn-outline mt-2 min-h-11 w-full"
      >
        Create another
      </button>
      {viewingStory && post.kind === "story" && (
        <StoryViewer
          stories={[realToViewerStory(post)]}
          startIndex={0}
          onClose={() => setViewingStory(false)}
          onViewed={() => {}}
          onDeleted={() => {
            setViewingStory(false);
            onClose();
          }}
        />
      )}
    </div>
  );
}

function RealComposer({
  kind: initialKind,
  onPublished,
  onPublishingChange,
}: {
  kind: RealPostKind;
  onPublished: (post: RealPost) => void;
  onPublishingChange: (busy: boolean) => void;
}) {
  // A photo picked for a reel converts to a post (with a message),
  // never publishes as a reel with no video/thumbnail (audit-6).
  const [kind, setKind] = useState<RealPostKind>(initialKind);
  const [notice, setNotice] = useState("");
  const [posterUrl, setPosterUrl] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const [error, setError] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [scheduleOn, setScheduleOn] = useState(false);
  const [attachedAudio, setAttachedAudio] = useState<{id:string;title:string;owner:string}|null>(null);
  const [audioMode, setAudioMode] = useState<"replace"|"mix">("replace");
  const [audioVolume, setAudioVolume] = useState(100);
  useEffect(() => {
    if (initialKind !== "reel" && initialKind !== "story") return;
    try { const raw = window.sessionStorage.getItem("dixlen:use-audio");
      if (raw) setAttachedAudio(JSON.parse(raw)); } catch {}
  }, [initialKind]);
  const [scheduleValue, setScheduleValue] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [preparing, setPreparing] = useState(false);
  // Realtime 360p/720p transcode pass before a reel uploads.
  const [transcoding, setTranscoding] = useState(false);
  const libraryRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  // Draft identity for idempotent publish: one client_id per draft,
  // generated on the first attempt and reused on every retry of the
  // same draft (same kind/caption/media/schedule). Editing the
  // draft after a failure is a new draft and gets a fresh id, so
  // the server never returns the old post for changed content.
  const draftRef = useRef<{ key: string; clientId: string } | null>(null);
  // Media already uploaded for this file: a retry after the post
  // step failed reuses it instead of uploading a second copy.
  const uploadedRef = useRef<{
    fileKey: string;
    mediaKey: string;
    mediaType: string;
    media360Key?: string;
    media720Key?: string;
    mediaDurationMs?: number;
  } | null>(null);
  // Transcoded variant files for this file, kept across a retry
  // so a failed upload does not pay the realtime pass again.
  const variantFilesRef = useRef<{
    fileKey: string;
    durationMs: number | null;
    variants: VideoVariantFile[];
  } | null>(null);
  // Synchronous double-submit guard (state updates are async, so a
  // fast double tap could otherwise start two publishes).
  const publishingRef = useRef(false);
  // Caption draft on this device, per kind: closing the sheet or
  // reloading must not lose what was written. Media files cannot
  // be stored, so only the caption is kept; cleared on publish.
  const captionDraftKey = `dixlen-create-caption-draft:${initialKind}`;
  const [captionDraftLoaded, setCaptionDraftLoaded] = useState(false);
  useEffect(() => {
    try {
      setCaption(window.localStorage.getItem(captionDraftKey) ?? "");
    } catch {
      /* draft stays in memory */
    }
    setCaptionDraftLoaded(true);
     
  }, [captionDraftKey]);
  useEffect(() => {
    if (!captionDraftLoaded) return;
    try {
      if (caption) window.localStorage.setItem(captionDraftKey, caption);
      else window.localStorage.removeItem(captionDraftKey);
    } catch {
      /* storage unavailable */
    }
  }, [caption, captionDraftKey, captionDraftLoaded]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const needsMedia = kind !== "post";
  const fileMime = file ? file.type || mimeFromFilename(file.name) || "" : "";
  const isVideo = fileMime.startsWith("video/");
  const photoAsReel = kind === "reel" && fileMime.startsWith("image/");
  const canPublish =
    !publishing &&
    !photoAsReel &&
    caption.length <= MAX_CAPTION_CHARS &&
    (needsMedia ? Boolean(file) : Boolean(file) || caption.trim().length > 0);

  const choose = (chosen: File | undefined) => {
    setError("");
    setNotice("");
    setPosterUrl(null);
    if (!chosen) return;
    // Validate before anything uploads (audit-7 story failures):
    // empty files, missing MIME types (some Android pickers) and
    // unsupported formats get plain copy here, not a server error
    // after a long upload.
    if (chosen.size === 0) {
      setError("That file is empty. Choose a different photo or video.");
      return;
    }
    const mime = chosen.type || mimeFromFilename(chosen.name) || "";
    if (!mime.startsWith("image/") && !mime.startsWith("video/")) {
      setError(
        `That file type is not supported for a ${KIND_LABEL[kind].toLowerCase()}. Choose a JPG, PNG, GIF or WebP photo, or an MP4/WebM video.`,
      );
      return;
    }
    if (mime.startsWith("video/") && chosen.size > MAX_MEDIA_BYTES) {
      setError(
        `That video is ${(chosen.size / 1024 / 1024).toFixed(1)} MB. The limit is 25 MB — trim it or choose a shorter clip.`,
      );
      return;
    }
    // Photos of any size are accepted here: they are downscaled and
    // compressed before upload, so a large phone photo succeeds.
    // Except as a reel: a reel must be video. Keep the photo and
    // offer the one-tap convert to a post below instead of
    // publishing a photo "reel" with no playable media.
    if (kind === "reel" && mime.startsWith("image/")) {
      setError("That is a photo, and reels need a video. Publish it as a post instead, or choose a video.");
    }
    setFile(chosen);
    setPreviewUrl(URL.createObjectURL(chosen));
  };

  const clearFile = () => {
    setFile(null);
    setPosterUrl(null);
    setError("");
    setPreviewUrl(null);
    if (libraryRef.current) libraryRef.current.value = "";
    if (cameraRef.current) cameraRef.current.value = "";
  };

  const publish = async () => {
    if (!canPublish || publishingRef.current) return;
    if (kind === "reel" && !fileMime.startsWith("video/")) {
      setError("Reels need a video. Choose a video, or publish this photo as a post.");
      return;
    }
    setError("");
    let publishAt: number | undefined;
    if (scheduleOn && kind !== "story") {
      publishAt = scheduleValue ? new Date(scheduleValue).getTime() : NaN;
      if (!Number.isFinite(publishAt) || publishAt <= Date.now()) {
        setError("Pick a future date and time, or turn scheduling off to publish now.");
        return;
      }
    }
    const fileKey = file
      ? `${file.name}:${file.size}:${file.lastModified}`
      : "";
    const draftKey = [
      kind,
      caption.trim(),
      fileKey,
      publishAt ?? "",
    ].join("|");
    if (draftRef.current?.key !== draftKey) {
      // Restore the identity of an identical draft from a previous
      // sheet session (closed after an unknown outcome), so even
      // that retry reuses the same client_id and uploaded media.
      try {
        const saved = JSON.parse(
          window.sessionStorage.getItem("dixlen:create-draft") ?? "null",
        ) as {
          key: string;
          clientId: string;
          uploaded: typeof uploadedRef.current;
        } | null;
        if (saved?.key === draftKey && saved.clientId) {
          draftRef.current = { key: draftKey, clientId: saved.clientId };
          if (saved.uploaded?.fileKey === fileKey) {
            uploadedRef.current = saved.uploaded;
          }
        }
      } catch {
        /* storage unavailable: in-memory identity still applies */
      }
    }
    if (draftRef.current?.key !== draftKey) {
      draftRef.current = { key: draftKey, clientId: crypto.randomUUID() };
    }
    const clientId = draftRef.current.clientId;
    const persistDraftIdentity = () => {
      try {
        window.sessionStorage.setItem(
          "dixlen:create-draft",
          JSON.stringify({
            key: draftKey,
            clientId,
            uploaded: uploadedRef.current,
          }),
        );
      } catch {
        /* storage unavailable */
      }
    };
    persistDraftIdentity();
    publishingRef.current = true;
    setPublishing(true);
    onPublishingChange(true);
    // Which step failed decides the copy: an upload failure or a
    // server rejection means nothing was posted; only a failure
    // after the create request left this device is unknown.
    let stage: "upload" | "create" = file ? "upload" : "create";
    try {
      let mediaKey: string | undefined;
      let mediaType: string | undefined;
      let media360Key: string | undefined;
      let media720Key: string | undefined;
      let mediaDurationMs: number | undefined;
      if (file) {
        if (uploadedRef.current?.fileKey === fileKey) {
          mediaKey = uploadedRef.current.mediaKey;
          mediaType = uploadedRef.current.mediaType;
          media360Key = uploadedRef.current.media360Key;
          media720Key = uploadedRef.current.media720Key;
          mediaDurationMs = uploadedRef.current.mediaDurationMs;
        } else {
          // Reels: transcode 360p/720p variants on-device first
          // (one realtime pass), then upload original + variants.
          // Any failure falls back to publishing the original
          // only; variants never block the reel.
          let variantFiles: VideoVariantFile[] = [];
          if (kind === "reel" && fileMime.startsWith("video/")) {
            if (variantFilesRef.current?.fileKey === fileKey) {
              variantFiles = variantFilesRef.current.variants;
              mediaDurationMs =
                variantFilesRef.current.durationMs ?? undefined;
            } else {
              setTranscoding(true);
              setProgress(0);
              setNotice(
                "Preparing smaller 360p/720p versions for slow connections. This plays through the video once; keep this open.",
              );
              try {
                const result = await createVideoVariants(file, (fraction) =>
                  setProgress(fraction));
                variantFiles = result.variants;
                mediaDurationMs = result.durationMs ?? undefined;
              } catch {
                variantFiles = [];
              }
              variantFilesRef.current = {
                fileKey, durationMs: mediaDurationMs ?? null, variants: variantFiles,
              };
              setTranscoding(false);
              setProgress(null);
              setNotice(variantFiles.length
                ? `Uploading your reel with ${variantFiles.map((v) => v.label).join(" and ")} versions for slow connections.`
                : "");
            }
          }
          setPreparing(file.type.startsWith("image/"));
          setProgress(0);
          const uploaded = await uploadMedia(file, (fraction) => {
            setPreparing(false);
            setProgress(fraction);
          });
          setPreparing(false);
          mediaKey = uploaded.key;
          mediaType = uploaded.content_type;
          for (const variant of variantFiles) {
            try {
              setNotice(`Uploading the ${variant.label} version…`);
              const uploadedVariant = await uploadMedia(
                variant.file, (fraction) => setProgress(fraction));
              if (variant.label === "360p") media360Key = uploadedVariant.key;
              else media720Key = uploadedVariant.key;
            } catch {
              // One variant failing never blocks the reel.
            }
          }
          if (variantFiles.length) setNotice("");
          uploadedRef.current = {
            fileKey, mediaKey, mediaType,
            media360Key, media720Key, mediaDurationMs,
          };
          persistDraftIdentity();
          setProgress(null);
        }
      }
      stage = "create";
      // Reel poster: capture+upload a frame (decoration only;
      // null on any failure, never blocks publishing).
      const posterKey = kind === "reel" && file
        ? await uploadReelPoster(file)
        : null;
      const post = await createRealPost({
        kind,
        caption,
        mediaKey,
        mediaType,
        publishAt,
        clientId,
        posterKey: posterKey ?? undefined,
        media360Key,
        media720Key,
        mediaDurationMs,
        ...((kind === "reel" || kind === "story") && attachedAudio ? { audioId: attachedAudio.id, audioMode, audioVolume } : {}),
      });
      // Success is only ever shown on the server's confirmed post.
      draftRef.current = null;
      uploadedRef.current = null;
      variantFilesRef.current = null;
      try {
        window.sessionStorage.removeItem("dixlen:create-draft");
        window.localStorage.removeItem(captionDraftKey);
      } catch {
        /* storage unavailable */
      }
      setCaption("");
      onPublished(post);
    } catch (err) {
      setPreparing(false);
      setTranscoding(false);
      setProgress(null);
      const detail =
        err instanceof RealApiError
          ? err.message
          : err instanceof Error && /^[A-Z]/.test(err.message)
            ? err.message
            : "Publishing failed.";
      if (stage === "upload") {
        setError(
          `Not posted: your media did not upload. ${detail} Your caption and media are still here.`,
        );
      } else if (publishOutcomeUnknown(err)) {
        setError(
          "We could not confirm whether this posted. Check your profile before retrying. Retrying here reuses the same draft, so it will not create a duplicate.",
        );
      } else {
        setError(
          `Not posted: the server rejected it. ${detail} Your caption and media are still here.`,
        );
      }
    } finally {
      publishingRef.current = false;
      setPublishing(false);
      onPublishingChange(false);
    }
  };

  return (
    <div className="px-1 pb-1">
      <input
        ref={libraryRef}
        type="file"
        accept={kind === "reel" ? "video/*" : "image/*,video/*"}
        className="sr-only"
        aria-label={`Choose media for your ${KIND_LABEL[kind].toLowerCase()}`}
        onChange={(e) => choose(e.target.files?.[0])}
      />
      <input
        ref={cameraRef}
        type="file"
        accept={kind === "reel" ? "video/*" : "image/*,video/*"}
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
              poster={posterUrl ?? undefined}
              preload="metadata"
              muted
              onLoadedMetadata={(e) => {
                // Thumbnail fallback: paint the first frame as the
                // poster so the preview is never a black box.
                const v = e.currentTarget;
                try { v.currentTime = Math.min(0.1, (v.duration || 1) / 2); } catch { /* keep default */ }
              }}
              onSeeked={(e) => {
                const v = e.currentTarget;
                try {
                  const canvas = document.createElement("canvas");
                  canvas.width = Math.min(v.videoWidth || 360, 360);
                  canvas.height = Math.round(canvas.width * ((v.videoHeight || 640) / (v.videoWidth || 360)));
                  canvas.getContext("2d")?.drawImage(v, 0, 0, canvas.width, canvas.height);
                  setPosterUrl(canvas.toDataURL("image/jpeg", 0.7));
                } catch { /* poster is decoration */ }
              }}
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
            <IconImage className="h-7 w-7 text-vk-violet-ink dark:text-vk-violet-light" />
            <span className="text-sm font-semibold text-vk-text dark:text-vk-dark-text">
              Choose from device
            </span>
            <span className="text-xs leading-5 text-vk-text-alt dark:text-vk-dark-muted">
              {kind === "reel" ? "Video up to 25 MB" : "Photo (any size) or video up to 25 MB"}
            </span>
          </button>
          <button
            type="button"
            onClick={() => cameraRef.current?.click()}
            className="flex min-h-28 flex-col items-center justify-center gap-2 rounded-[14px] border border-dashed border-vk-border px-3 py-4 text-center transition-colors hover:bg-vk-highlight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet dark:border-vk-dark-border dark:hover:bg-vk-dark-alt"
          >
            <IconCamera className="h-7 w-7 text-vk-violet-ink dark:text-vk-violet-light" />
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

      {(kind === "reel" || kind === "story") && attachedAudio && (
        <div className="mt-4 rounded-[14px] bg-vk-highlight px-4 py-3 dark:bg-vk-dark-alt">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-semibold">♪ {attachedAudio.title} · @{attachedAudio.owner}</p>
            <button type="button" className="min-h-11 text-sm font-semibold text-red-500"
              onClick={() => { setAttachedAudio(null); try{window.sessionStorage.removeItem("dixlen:use-audio")}catch{} }}>Remove</button>
          </div>
          <div className="mt-1 flex gap-2">
            {(["replace","mix"] as const).map((m) => (
              <button key={m} type="button" onClick={() => setAudioMode(m)}
                className={`min-h-11 flex-1 rounded-full text-sm font-bold ${audioMode===m ? "bg-vk-violet text-white" : "bg-black/5 dark:bg-white/10"}`}>
                {m === "replace" ? "Replace my sound" : "Mix with my sound"}
              </button>))}
          </div>
          <label className="mt-2 block text-[13px]">Audio volume {audioVolume}%
            <input type="range" min={0} max={100} value={audioVolume}
              onChange={(e)=>setAudioVolume(Number(e.target.value))} className="w-full" />
          </label>
        </div>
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
        {caption ? " · Draft saved on this device" : ""}
        {needsMedia && !file ? ` · a ${KIND_LABEL[kind].toLowerCase()} needs media` : ""}
      </p>
      {kind === "story" && (
        <p className="mt-1 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
          Stories disappear after 24 hours and only show in the story
          row and on your profile ring, not in Explore or your grid.
        </p>
      )}

      {kind !== "story" && (
        <div className="mt-4 rounded-[14px] bg-vk-highlight px-4 py-3 dark:bg-vk-dark-alt">
          <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4">
            <span>
              <span className="block text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                Schedule for later
              </span>
              <span className="block text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
                Hidden from everyone until the time you pick.
              </span>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={scheduleOn}
              disabled={publishing}
              onChange={(e) => {
                setScheduleOn(e.target.checked);
                if (e.target.checked && !scheduleValue) {
                  const d = new Date(Date.now() + 60 * 60 * 1000);
                  d.setMinutes(0, 0, 0);
                  const pad = (n: number) => String(n).padStart(2, "0");
                  setScheduleValue(
                    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`,
                  );
                }
              }}
              className="dx-switch"
              aria-label="Schedule for later"
            />
          </label>
          {scheduleOn && (
            <div className="mt-2">
              <label htmlFor={`create-schedule-${kind}`} className="dx-label">
                Publish at
              </label>
              <input
                id={`create-schedule-${kind}`}
                type="datetime-local"
                value={scheduleValue}
                disabled={publishing}
                onChange={(e) => setScheduleValue(e.target.value)}
                className="dx-input"
              />
              <p className="mt-1.5 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
                Your local time. Manage it later in Settings, under
                Scheduled.
              </p>
            </div>
          )}
        </div>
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
            {transcoding
              ? `Preparing 360p/720p versions… ${Math.round(progress * 100)}%`
              : preparing
                ? "Preparing your photo…"
                : `Uploading… ${Math.round(progress * 100)}%`}
          </p>
        </div>
      )}

      {notice && (
        <p role="status" className="mt-3 rounded-[10px] border border-vk-border bg-vk-highlight px-4 py-3 text-sm font-medium text-vk-text dark:border-vk-dark-border dark:bg-vk-dark-alt dark:text-vk-dark-text">
          {notice}
        </p>
      )}
      {error && (
        <div role="alert" className="mt-3 rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-medium text-vk-error dark:text-vk-error-light dark:bg-red-950/40">
          <p>{error}</p>
          {file && !photoAsReel && (
            <button
              type="button"
              disabled={publishing}
              aria-busy={publishing}
              onClick={() => void publish()}
              className="dx-btn dx-btn-primary mt-3 min-h-11 w-full disabled:opacity-50"
            >
              {publishing
                ? "Retrying…"
                : kind === "story"
                  ? "Retry story upload"
                  : `Retry ${KIND_LABEL[kind].toLowerCase()} upload`}
            </button>
          )}
          {photoAsReel && (
            <button
              type="button"
              onClick={() => {
                setKind("post");
                setError("");
                setNotice("Switched to a post. Your photo and caption are kept.");
              }}
              className="dx-btn dx-btn-primary mt-3 min-h-11 w-full"
            >
              Publish as a post instead
            </button>
          )}
        </div>
      )}

      {/* Sticky footer: Publish stays visible however tall the
          preview/caption/schedule form gets; the sheet itself is
          capped at 92dvh and scrolls behind it. */}
      <div className="sticky bottom-0 -mx-1 mt-4 bg-white px-1 pb-1 pt-2 dark:bg-vk-dark-card">
        <button
          type="button"
          onClick={() => void publish()}
          disabled={!canPublish}
          className="dx-btn dx-btn-primary min-h-12 w-full text-[15px]"
        >
          {publishing
            ? transcoding
              ? "Preparing versions…"
              : preparing
                ? "Preparing photo…"
                : progress !== null
                  ? "Uploading…"
                  : scheduleOn && kind !== "story"
                    ? "Scheduling…"
                    : "Publishing…"
            : scheduleOn && kind !== "story"
              ? `Schedule ${KIND_LABEL[kind].toLowerCase()}`
              : kind === "post"
                ? "Publish post"
                : kind === "reel"
                  ? "Publish reel"
                  : "Publish story"}
        </button>
      </div>
    </div>
  );
}
