// Gif bot (username "gif", registered in lib/bots.ts): send it a
// video in messages and it replies with a GIF.
//
// Conversion is 100% client-side: the video file never uploads.
// Frames are pulled off a <video> element onto a canvas and encoded
// with gifenc (dynamically imported, so only the Gif chat pays for
// the encoder). Only the finished GIF uploads, through the normal
// media path, and lands in the thread as a regular kind:"gif"
// message — so the existing Save GIF / forward / saved-GIF picker
// machinery works on it unchanged. RealChat.tsx owns the thread
// hooks (handleGifBotVideo / deliverGifBotResult); this module owns
// validation, limits and the encoder.
//
// Honest limits, shown in the chat before anyone picks a file:
// input <= 50 MB, the first 10 seconds are converted (longer clips
// are trimmed, and the result says so), 10 fps, <= 480px wide, and
// the encoder retries smaller rather than uploading a huge GIF.

import { GIF_BOT_USERNAME, isGifBotUsername } from "./bots";
import { formatBytes } from "./image-compress";

export { GIF_BOT_USERNAME, isGifBotUsername };

export const GIF_BOT_LIMITS = {
  /** Largest video file accepted for conversion. */
  maxInputBytes: 50 * 1024 * 1024,
  /** Seconds of video converted; longer clips use the first part. */
  maxConvertSeconds: 10,
  /** Output frame rate. */
  fps: 10,
  /** Widest output frame; narrower sources keep their size. */
  maxWidth: 480,
  /** Encoder retries smaller above this size. */
  targetOutputBytes: 6 * 1024 * 1024,
  /** Refuse to upload a GIF bigger than this (media lives in the DB). */
  hardOutputBytes: 10 * 1024 * 1024,
} as const;

/** One honest sentence for banners/empty states, from the limits. */
export function gifBotLimitsText(): string {
  return (
    `Videos up to ${formatBytes(GIF_BOT_LIMITS.maxInputBytes)}; ` +
    `the first ${GIF_BOT_LIMITS.maxConvertSeconds} seconds become the GIF ` +
    `(${GIF_BOT_LIMITS.fps} fps, up to ${GIF_BOT_LIMITS.maxWidth}px wide). ` +
    `Conversion happens on your device — the video itself is not uploaded.`
  );
}

export type GifBotStage = "reading" | "converting" | "optimizing";

export interface GifBotProgress {
  stage: GifBotStage;
  /** 0..1 within the whole conversion. */
  ratio: number;
  /** Human line for the progress card, e.g. "Frame 42 of 100". */
  label: string;
}

export interface GifBotResult {
  /** The finished GIF, ready for realUploadMedia. */
  file: File;
  width: number;
  height: number;
  frames: number;
  /** Seconds of source video actually converted. */
  convertedSeconds: number;
  /** Full source duration, when the browser reported one. */
  sourceSeconds: number | null;
  /** True when the clip was longer than the convert cap. */
  trimmed: boolean;
}

export class GifBotError extends Error {}
export class GifBotCancelled extends Error {
  constructor() {
    super("Conversion cancelled.");
    this.name = "GifBotCancelled";
  }
}

const VIDEO_EXTENSIONS = [".mp4", ".m4v", ".webm", ".mov", ".ogv", ".mkv"];

/** Some pickers hand over video files with an empty MIME type. */
export function isVideoFile(file: File): boolean {
  if (file.type.startsWith("video/")) return true;
  const name = file.name.toLowerCase();
  return VIDEO_EXTENSIONS.some((ext) => name.endsWith(ext));
}

/**
 * Media-name marker for GIFs the bot made. The thread uses it to
 * offer Save / Send to chat / Copy under the result (and only
 * there), without any schema change: media_name already round-trips
 * through the backend.
 */
const GIF_BOT_MEDIA_PREFIX = "dixlen-gif-bot-";

export function gifBotMediaName(sourceName: string): string {
  const base =
    sourceName
      .replace(/\.[^.]+$/, "")
      .replace(/[^a-zA-Z0-9-_]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "video";
  return `${GIF_BOT_MEDIA_PREFIX}${base}.gif`;
}

export function isGifBotMediaName(name: string | null | undefined): boolean {
  return typeof name === "string" && name.startsWith(GIF_BOT_MEDIA_PREFIX);
}

function throwIfCancelled(signal?: AbortSignal) {
  if (signal?.aborted) throw new GifBotCancelled();
}

/**
 * Wait for a video event, but never blindly: the abort signal and
 * the element's own error event both end the wait immediately, so
 * Cancel works during metadata load / seeks and an undecodable
 * file fails fast instead of sitting on "Reading your video…".
 */
function waitForEvent(
  target: HTMLVideoElement,
  event: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      window.clearTimeout(timer);
      target.removeEventListener(event, onEvent);
      target.removeEventListener("error", onError);
      signal?.removeEventListener("abort", onAbort);
    };
    const timer = window.setTimeout(() => {
      cleanup();
      resolve(false);
    }, timeoutMs);
    const onEvent = () => {
      cleanup();
      resolve(true);
    };
    const onError = () => {
      cleanup();
      reject(
        new GifBotError(
          "This browser could not read that video. Try an MP4 or WebM clip.",
        ),
      );
    };
    const onAbort = () => {
      cleanup();
      reject(new GifBotCancelled());
    };
    if (signal?.aborted) {
      onAbort();
      return;
    }
    target.addEventListener(event, onEvent, { once: true });
    target.addEventListener("error", onError, { once: true });
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** Yield to the browser so taps/paint (incl. Cancel) get a turn. */
function yieldToBrowser(): Promise<void> {
  const scheduler = (
    window as unknown as { scheduler?: { yield?: () => Promise<void> } }
  ).scheduler;
  if (scheduler?.yield) return scheduler.yield();
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

async function loadVideo(
  file: File,
  signal?: AbortSignal,
): Promise<{ video: HTMLVideoElement; url: string; duration: number }> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;
  try {
    const loaded = await waitForEvent(video, "loadedmetadata", 15_000, signal);
    throwIfCancelled(signal);
    if (!loaded || !video.videoWidth || !video.videoHeight) {
      throw new GifBotError(
        "This browser could not read that video. Try an MP4 or WebM clip.",
      );
    }
    let duration = video.duration;
    if (!Number.isFinite(duration)) {
      // Some WebM recordings report Infinity until seeked to the end.
      video.currentTime = Number.MAX_SAFE_INTEGER;
      await waitForEvent(video, "durationchange", 3_000, signal);
      duration = video.duration;
      video.currentTime = 0;
      await waitForEvent(video, "seeked", 3_000, signal);
    }
    throwIfCancelled(signal);
    if (!Number.isFinite(duration) || duration <= 0) {
      throw new GifBotError(
        "That video has no readable duration, so Gif cannot convert it. Try an MP4 or WebM clip.",
      );
    }
    return { video, url, duration };
  } catch (err) {
    URL.revokeObjectURL(url);
    video.removeAttribute("src");
    throw err;
  }
}

interface EncodeAttempt {
  maxWidth: number;
  fps: number;
}

/**
 * Convert a video file to a GIF File, entirely on this device.
 * Reports progress per frame and honours the abort signal between
 * frames (the caller shows a Cancel button on the progress card).
 */
export async function convertVideoFileToGif(
  file: File,
  options: {
    onProgress?: (progress: GifBotProgress) => void;
    signal?: AbortSignal;
  } = {},
): Promise<GifBotResult> {
  const { signal } = options;
  // Progress at ~4Hz max: per-frame callbacks re-render the whole
  // chat thread on phones. Stage changes and the final frame pass.
  let lastProgressAt = 0;
  let lastStage: GifBotStage | null = null;
  const onProgress = options.onProgress
    ? (progress: GifBotProgress) => {
        const now = Date.now();
        if (
          progress.stage === lastStage &&
          progress.ratio < 1 &&
          now - lastProgressAt < 250
        )
          return;
        lastProgressAt = now;
        lastStage = progress.stage;
        options.onProgress?.(progress);
      }
    : undefined;
  if (!isVideoFile(file)) {
    throw new GifBotError(
      "Gif converts videos. Send a video file (MP4, WebM or MOV) and it will reply with a GIF.",
    );
  }
  if (file.size > GIF_BOT_LIMITS.maxInputBytes) {
    throw new GifBotError(
      `That video is ${formatBytes(file.size)}. Gif accepts up to ${formatBytes(GIF_BOT_LIMITS.maxInputBytes)} — trim it or choose a shorter clip.`,
    );
  }
  onProgress?.({ stage: "reading", ratio: 0, label: "Reading your video…" });
  const { video, url, duration } = await loadVideo(file, signal);
  try {
    const convertedSeconds = Math.min(
      duration,
      GIF_BOT_LIMITS.maxConvertSeconds,
    );
    const trimmed = duration > GIF_BOT_LIMITS.maxConvertSeconds + 0.05;
    // Longer clips start narrower so the first encode usually lands
    // under the target size without an optimizing retry.
    const firstWidth =
      convertedSeconds <= 4
        ? GIF_BOT_LIMITS.maxWidth
        : convertedSeconds <= 7
          ? 420
          : 360;
    const attempts: EncodeAttempt[] = [
      { maxWidth: firstWidth, fps: GIF_BOT_LIMITS.fps },
      { maxWidth: 320, fps: 8 },
      { maxWidth: 240, fps: 8 },
    ];

    const { GIFEncoder, quantize, applyPalette } = await import("gifenc");
    throwIfCancelled(signal);

    let last: { bytes: Uint8Array; width: number; height: number; frames: number } | null =
      null;
    for (let attempt = 0; attempt < attempts.length; attempt++) {
      const { maxWidth, fps } = attempts[attempt];
      const scale = Math.min(1, maxWidth / video.videoWidth);
      // Even dimensions keep encoders and players happy.
      const width = Math.max(2, Math.round((video.videoWidth * scale) / 2) * 2);
      const height = Math.max(
        2,
        Math.round((video.videoHeight * scale) / 2) * 2,
      );
      const frames = Math.max(2, Math.round(convertedSeconds * fps));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new GifBotError("Canvas is not available in this browser.");

      const gif = GIFEncoder();
      for (let i = 0; i < frames; i++) {
        throwIfCancelled(signal);
        // Sample the middle of each frame's slice; the epsilon keeps
        // the first seek off the exact 0 the element starts on.
        const t = Math.min(
          convertedSeconds - 0.01,
          (i + 0.5) / fps,
        );
        if (Math.abs(video.currentTime - t) > 0.01) {
          video.currentTime = Math.max(0.01, t);
          let seeked = await waitForEvent(video, "seeked", 3_000, signal);
          if (!seeked) {
            // One retry; a second timeout would encode a stale
            // (duplicated) frame, so fail honestly instead.
            throwIfCancelled(signal);
            video.currentTime = Math.max(0.01, t);
            seeked = await waitForEvent(video, "seeked", 3_000, signal);
          }
          if (!seeked) {
            throw new GifBotError(
              "A frame of that video could not be read. Try a shorter MP4 or WebM clip.",
            );
          }
        }
        throwIfCancelled(signal);
        if (video.readyState < 2) {
          throw new GifBotError(
            "A frame of that video could not be read. Try a shorter MP4 or WebM clip.",
          );
        }
        ctx.drawImage(video, 0, 0, width, height);
        const { data } = ctx.getImageData(0, 0, width, height);
        // Yield + cancel-check between the synchronous heavy
        // steps (quantize / palette / write) so Cancel stays
        // responsive through the whole encode. A Web Worker was
        // not used: frames come off a main-thread <video> element,
        // so worker transfer would not remove the seek/draw cost.
        await yieldToBrowser();
        throwIfCancelled(signal);
        const palette = quantize(data, 256);
        await yieldToBrowser();
        throwIfCancelled(signal);
        const index = applyPalette(data, palette);
        gif.writeFrame(index, width, height, {
          palette,
          delay: Math.round(1000 / fps),
          repeat: 0,
        });
        onProgress?.({
          stage: attempt === 0 ? "converting" : "optimizing",
          ratio: (i + 1) / frames,
          label:
            attempt === 0
              ? `Making your GIF… frame ${i + 1} of ${frames}`
              : `Optimizing size… frame ${i + 1} of ${frames}`,
        });
        // Yield so the progress card paints and Cancel stays tappable;
        // quantizing a full frame is the long pole on phones.
        await yieldToBrowser();
      }
      gif.finish();
      last = { bytes: gif.bytes(), width, height, frames };
      if (last.bytes.length <= GIF_BOT_LIMITS.targetOutputBytes) break;
      if (attempt < attempts.length - 1) {
        onProgress?.({
          stage: "optimizing",
          ratio: 0,
          label: `That GIF was ${formatBytes(last.bytes.length)} — remaking it smaller…`,
        });
      }
    }
    if (!last) throw new GifBotError("Gif could not convert that video.");
    if (last.bytes.length > GIF_BOT_LIMITS.hardOutputBytes) {
      throw new GifBotError(
        `Even at the smallest size that GIF is ${formatBytes(last.bytes.length)}, over the ${formatBytes(GIF_BOT_LIMITS.hardOutputBytes)} limit. Try a shorter or calmer clip.`,
      );
    }
    const gifFile = new File(
      // Copy out of the encoder's growable buffer before handing over.
      [last.bytes.slice().buffer as ArrayBuffer],
      gifBotMediaName(file.name),
      { type: "image/gif", lastModified: Date.now() },
    );
    return {
      file: gifFile,
      width: last.width,
      height: last.height,
      frames: last.frames,
      convertedSeconds,
      sourceSeconds: duration,
      trimmed,
    };
  } finally {
    URL.revokeObjectURL(url);
    video.removeAttribute("src");
    video.load();
  }
}
