// Reel poster (thumbnail) generation, client-side (2026-12-13).
//
// Wired in components/CreateSheet.tsx: a reel publish captures +
// uploads the poster first and passes posterKey to createRealPost,
// which sends `poster_key` in the POST /posts body; the post
// payload returns poster_url, rendered as <video poster> in
// app/reels/page.tsx (with a #t=0.1 first-frame fallback).
//
// A poster is decoration: every failure here returns null and must
// never block publishing the reel itself.

import { realUploadMedia } from "./real-api";

/**
 * Capture one frame of a video file as a JPEG File (max 720px
 * wide), or null when the browser cannot decode/seek it.
 */
export async function captureReelPoster(file: File): Promise<File | null> {
  if (typeof document === "undefined" || !file.type.startsWith("video/")) {
    return null;
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.src = objectUrl;
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(
        () => reject(new Error("poster timeout")),
        10_000,
      );
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error("poster decode failed"));
      };
    });
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    // A frame slightly in, not the often-black first frame.
    const seekTo = duration > 0 ? Math.min(0.5, duration / 2) : 0;
    if (seekTo > 0) {
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(
          () => reject(new Error("poster seek timeout")),
          10_000,
        );
        video.onseeked = () => {
          window.clearTimeout(timer);
          resolve();
        };
        video.onerror = () => {
          window.clearTimeout(timer);
          reject(new Error("poster seek failed"));
        };
        video.currentTime = seekTo;
      });
    }
    const sourceWidth = video.videoWidth;
    const sourceHeight = video.videoHeight;
    if (!sourceWidth || !sourceHeight) return null;
    const scale = Math.min(1, 720 / sourceWidth);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(sourceWidth * scale));
    canvas.height = Math.max(1, Math.round(sourceHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.82),
    );
    if (!blob) return null;
    return new File([blob], "reel-poster.jpg", { type: "image/jpeg" });
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Capture + upload a reel poster via POST /media; resolves to the
 * uploaded media key to send as `poster_key`, or null (publish
 * without a poster) on any failure.
 */
export async function uploadReelPoster(file: File): Promise<string | null> {
  try {
    const poster = await captureReelPoster(file);
    if (!poster) return null;
    const uploaded = await realUploadMedia(poster);
    return uploaded.key || null;
  } catch {
    return null;
  }
}
