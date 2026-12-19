"use client";

// Media that can fail without leaving a black dead tile (Martin
// audit, 2026-12-12): every photo/video tile in Discover, feed,
// profile grids, search and Reels renders through here (or uses
// MediaErrorState directly, like the Reels stage). A failed load
// shows a poster-style placeholder with the caption and a Retry
// control that cache-busts the URL; it never navigates the
// surrounding tile link and never sits as a silent black box.
import { useEffect, useRef, useState, type RefObject } from "react";
import { IconFilm, IconImage } from "./icons";
import { useLocalPrefs } from "../lib/local-prefs";

/** Sensitive-media gate: when the device setting blurs media, the
 *  tile renders blurred behind a reveal button. Only full-size
 *  post media is gated (not tiny thumbs or compact grid tiles, and
 *  never avatars, which do not render through here). */
function SensitiveGate({
  gated,
  children,
}: {
  gated: boolean;
  children: React.ReactNode;
}) {
  const [revealed, setRevealed] = useState(false);
  if (!gated || revealed) return <>{children}</>;
  return (
    <span className="relative block h-full w-full overflow-hidden">
      <span aria-hidden="true" className="block blur-2xl saturate-50">
        {children}
      </span>
      <button
        type="button"
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setRevealed(true);
        }}
        className="absolute inset-0 flex min-h-11 flex-col items-center justify-center gap-1 bg-black/35 px-4 text-center text-white"
        aria-label="Media hidden by your settings. Tap to reveal."
      >
        <span className="text-sm font-bold">Media hidden</span>
        <span className="text-[13px]">Tap to reveal</span>
      </button>
    </span>
  );
}

/** Append a cache-busting retry marker before any #fragment. */
export function mediaRetryUrl(src: string, attempt: number): string {
  if (attempt <= 0) return src;
  const hashAt = src.indexOf("#");
  const base = hashAt >= 0 ? src.slice(0, hashAt) : src;
  const hash = hashAt >= 0 ? src.slice(hashAt) : "";
  return `${base}${base.includes("?") ? "&" : "?"}retry=${attempt}${hash}`;
}

export function MediaErrorState({
  kind = "video",
  caption,
  message,
  compact = false,
  tiny = false,
  className = "",
  onRetry,
}: {
  kind?: "video" | "image";
  caption?: string;
  message?: string;
  /** Small grid tile: icon + short label + retry pill only. */
  compact?: boolean;
  /** 44px thumb: icon only (tap opens the post, retry lives there). */
  tiny?: boolean;
  className?: string;
  onRetry?: () => void;
}) {
  const retry = (event: { preventDefault: () => void; stopPropagation: () => void }) => {
    // Tiles are links / tap targets: retrying must not navigate.
    event.preventDefault();
    event.stopPropagation();
    onRetry?.();
  };
  return (
    <span
      role="alert"
      className={`flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-vk-violet-soft via-vk-highlight to-vk-highlight px-3 text-center dark:from-vk-dark-alt dark:via-vk-dark-alt dark:to-vk-dark-card ${className}`}
    >
      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white/70 text-vk-violet-ink dark:bg-white/10 dark:text-vk-dark-text">
        {kind === "video" ? (
          <IconFilm className="h-6 w-6" />
        ) : (
          <IconImage className="h-6 w-6" />
        )}
      </span>
      {!tiny && (
        <span className="text-[13px] font-bold leading-tight text-vk-text dark:text-vk-dark-text">
          {kind === "video" ? "This video could not load" : "This photo could not load"}
        </span>
      )}
      {!compact && (
        <span className="max-w-xs text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
          {message ??
            "It may have been removed, or your connection dropped. Try again."}
        </span>
      )}
      {caption && !compact && (
        <span className="line-clamp-2 max-w-xs break-words text-[13px] font-medium text-vk-text-alt dark:text-vk-dark-muted">
          {caption}
        </span>
      )}
      {onRetry && !tiny && (
        <span
          role="button"
          tabIndex={0}
          aria-label={kind === "video" ? "Retry loading video" : "Retry loading photo"}
          onClick={retry}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") retry(event);
          }}
          className="mt-1 inline-flex min-h-11 cursor-pointer items-center rounded-full bg-vk-violet px-4 text-[13px] font-bold text-white transition-transform active:scale-95"
        >
          Retry
        </span>
      )}
    </span>
  );
}

export function SafeImage({
  src,
  alt,
  caption,
  compact = false,
  tiny = false,
  className = "",
  errorClassName,
  loading = "lazy",
  priority = false,
}: {
  src: string;
  /**
   * Required (a11y pass): meaningful alt (caption/author) for
   * content photos, or "" only when truly decorative (a thumb
   * inside an already-labelled link, an avatar beside the name).
   */
  alt: string;
  caption?: string;
  compact?: boolean;
  tiny?: boolean;
  className?: string;
  /** Sizing for the error placeholder when the img sizes itself. */
  errorClassName?: string;
  loading?: "lazy" | "eager";
  /** Above-the-fold grid tile: fetch first, decode async. */
  priority?: boolean;
}) {
  const prefs = useLocalPrefs();
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Reset per src WITHOUT clobbering a load that already fired:
  // a cached image can complete before this effect runs, and the
  // old blind reset left it stuck at opacity-60 forever (the
  // faded/translucent feed photos, audit-7). The ref callback
  // below also catches already-complete images on mount.
  const srcRef = useRef(src);
  useEffect(() => {
    if (srcRef.current === src) return;
    srcRef.current = src;
    setFailed(false);
    setLoaded(false);
    setAttempt(0);
  }, [src]);
  if (failed) {
    return (
      <MediaErrorState
        kind="image"
        caption={caption}
        compact={compact}
        tiny={tiny}
        className={errorClassName ?? className}
        onRetry={() => {
          setAttempt((n) => n + 1);
          setLoaded(false);
          setFailed(false);
        }}
      />
    );
  }
  return (
    <SensitiveGate gated={prefs.sensitiveMedia === "blur" && !tiny && !compact}>
    {
    // Plain img: media URLs are backend /media keys, not
    // next/image-optimizable assets. Until it loads it paints a
    // violet-tinted placeholder (never flat grey / broken icon);
    // one automatic cache-busted retry runs before the error tile.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      key={attempt}
      ref={(el) => {
        if (el?.complete && el.naturalWidth > 0) setLoaded(true);
      }}
      src={mediaRetryUrl(src, attempt)}
      alt={alt}
      aria-hidden={alt ? undefined : true}
      loading={priority ? "eager" : loading}
      fetchPriority={priority ? "high" : "auto"}
      decoding="async"
      draggable={false}
      onLoad={() => setLoaded(true)}
      onError={() => {
        // Grid posters are decoration: transient media failures
        // retry quietly with backoff and never replace a healthy
        // tile with the big error/Retry card Martin saw in Explore.
        if (compact || tiny) {
          if (attempt < 4) window.setTimeout(() => setAttempt(attempt + 1), 900 * (attempt + 1));
        } else if (attempt === 0) {
          window.setTimeout(() => setAttempt(1), 700);
        } else {
          setFailed(true);
        }
      }}
      className={`${className} select-none [-webkit-touch-callout:none] bg-gradient-to-br from-vk-violet-soft to-vk-highlight transition-opacity dark:from-vk-dark-alt dark:to-vk-dark-card ${loaded ? "opacity-100" : "opacity-60"}`}
    />
    }
    </SensitiveGate>
  );
}

export function SafeVideo({
  src,
  label,
  poster,
  caption,
  compact = false,
  tiny = false,
  className = "",
  errorClassName,
  muted = true,
  loop = false,
  preload = "metadata",
  lazy = false,
  autoPlay = false,
  videoRef,
}: {
  src: string;
  /** Accessible name, same rule as SafeImage alt; "" = decorative. */
  label: string;
  poster?: string;
  caption?: string;
  compact?: boolean;
  tiny?: boolean;
  className?: string;
  errorClassName?: string;
  muted?: boolean;
  loop?: boolean;
  preload?: "none" | "metadata" | "auto";
  /** Grid tile without a poster: mount the <video> only near the
   *  viewport so 30 tiles never fight for bandwidth at once. */
  lazy?: boolean;
  autoPlay?: boolean;
  videoRef?: RefObject<HTMLVideoElement | null>;
}) {
  const prefs = useLocalPrefs();
  const [failed, setFailed] = useState(false);
  // A poster paints instantly, so the tile is never a blank box
  // waiting on metadata; without one, the metadata timeout below
  // retries once and then shows the honest error tile.
  const [loaded, setLoaded] = useState(Boolean(poster));
  const [attempt, setAttempt] = useState(0);
  const ownRef = useRef<HTMLVideoElement>(null);
  const [nearViewport, setNearViewport] = useState(!lazy);
  const wrapRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!lazy || nearViewport) return;
    const el = wrapRef.current;
    if (!el || typeof IntersectionObserver === "undefined") { setNearViewport(true); return; }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setNearViewport(true); observer.disconnect(); }
    }, { rootMargin: "260px 0px" });
    observer.observe(el);
    return () => observer.disconnect();
  }, [lazy, nearViewport]);
  // Autoplay (device setting): muted preview while on screen,
  // paused when scrolled away. Tiny thumbs never autoplay, and a
  // caller-managed videoRef (profile viewer) keeps its own control.
  useEffect(() => {
    const video = ownRef.current;
    // Compact grid tiles are thumbnails, not players. Autoplaying
    // every visible Explore tile made them compete for the same
    // slow media connection and intermittently fail together.
    if (!video || videoRef || tiny || compact) return;
    if (!prefs.autoplayVideos) {
      video.pause();
      return;
    }
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            video.muted = true;
            void video.play().catch(() => {
              /* autoplay refused: poster frame stays */
            });
          } else {
            video.pause();
          }
        }
      },
      { threshold: 0.5 },
    );
    observer.observe(video);
    return () => observer.disconnect();
  }, [prefs.autoplayVideos, tiny, compact, videoRef, attempt]);
  const srcRef = useRef(src);
  useEffect(() => {
    if (srcRef.current === src) return;
    srcRef.current = src;
    setFailed(false);
    setLoaded(Boolean(poster));
    setAttempt(0);
  }, [src, poster]);
  // Metadata stall timeout. Full-size media retries once, then
  // shows its honest error. Compact Explore/profile thumbnails
  // keep the quiet placeholder and retry with backoff instead:
  // a slow first frame is not a broken video, and the old 5s
  // cutoff made healthy tiles flip to Retry at random.
  useEffect(() => {
    if (loaded || failed || poster || (lazy && !nearViewport)) return;
    const timer = window.setTimeout(() => {
      if (compact || tiny) {
        if (attempt < 4) setAttempt(attempt + 1);
      } else if (attempt === 0) setAttempt(1);
      else setFailed(true);
    }, compact || tiny ? 12_000 : 5_000);
    return () => window.clearTimeout(timer);
  }, [loaded, failed, poster, attempt, src, lazy, nearViewport, compact, tiny]);
  if (lazy && !nearViewport) {
    return <span ref={wrapRef} aria-hidden="true" className={`${className} block bg-gradient-to-br from-vk-violet-soft to-vk-highlight dark:from-vk-dark-alt dark:to-vk-dark-card`} />;
  }
  if (failed) {
    return (
      <MediaErrorState
        kind="video"
        caption={caption}
        compact={compact}
        tiny={tiny}
        className={errorClassName ?? className}
        onRetry={() => {
          setAttempt((n) => n + 1);
          setLoaded(false);
          setFailed(false);
        }}
      />
    );
  }
  // No poster field exists on posts: #t=0.1 makes the browser paint
  // the first frame as the poster (cheap now that /media answers
  // Range requests with 206 instead of the whole file).
  const base = mediaRetryUrl(src, attempt);
  const withFirstFrame =
    !poster && base.startsWith("http") && !base.includes("#")
      ? `${base}#t=0.1`
      : base;
  return (
    <SensitiveGate gated={prefs.sensitiveMedia === "blur" && !tiny && !compact}>
    <video
      key={attempt}
      ref={(el) => {
        if (videoRef) videoRef.current = el;
        else ownRef.current = el;
        if (el && el.readyState >= 2) setLoaded(true);
      }}
      src={withFirstFrame}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : true}
      poster={poster}
      muted={muted}
      autoPlay={autoPlay}
      loop={loop}
      playsInline
      preload={preload}
      onLoadedMetadata={(e) => {
        // Explicit first-frame seek: #t=0.1 alone leaves some
        // browsers on a grey/black cover until playback.
        const video = e.currentTarget;
        setLoaded(true);
        if (!poster && video.paused && video.currentTime === 0) {
          try {
            video.currentTime = Math.min(0.1, (video.duration || 1) / 2);
          } catch {
            /* seek queues once data arrives */
          }
        }
      }}
      onLoadedData={() => setLoaded(true)}
      onCanPlay={() => setLoaded(true)}
      onSeeked={() => setLoaded(true)}
      onError={() => {
        // Grid posters are decoration: transient media failures
        // retry quietly with backoff and never replace a healthy
        // tile with the big error/Retry card Martin saw in Explore.
        if (compact || tiny) {
          if (attempt < 4) window.setTimeout(() => setAttempt(attempt + 1), 900 * (attempt + 1));
        } else if (attempt === 0) {
          window.setTimeout(() => setAttempt(1), 700);
        } else {
          setFailed(true);
        }
      }}
      draggable={false}
      className={`${className} select-none [-webkit-touch-callout:none] bg-gradient-to-br from-vk-violet-soft to-vk-highlight transition-opacity dark:from-vk-dark-alt dark:to-vk-dark-card ${loaded ? "opacity-100" : "opacity-60"}`}
    />
    </SensitiveGate>
  );
}
