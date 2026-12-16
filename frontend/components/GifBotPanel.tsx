"use client";

// Gif bot thread UI (lib/gif-bot.ts owns conversion): the how-to
// banner with its video picker, the live progress card while a
// video converts on-device, and the Save / Send to chat / Copy /
// Download row under a finished GIF. RealChat.tsx wires these to
// the thread; nothing here talks to the server.

import { useRef } from "react";
import { BotAvatar } from "../lib/bot-avatar";
import { GIF_BOT_USERNAME, gifBotLimitsText, type GifBotProgress } from "../lib/gif-bot";
import { IconFilm, IconGIF, IconIgBookmark, IconLink, IconSend } from "./icons";

/**
 * Banner at the top of the Gif DM: what the bot does, the honest
 * limits, and the primary "Send a video" picker. The attach sheet
 * and drag-free file tab route here too (RealChat intercepts video
 * files in this thread), this is just the obvious door.
 */
export function GifBotBanner({
  busy,
  onPickVideo,
}: {
  busy: boolean;
  onPickVideo: (file: File) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="rounded-2xl bg-vk-violet-soft px-4 py-3 shadow-lg dark:bg-vk-dark-alt">
      <div className="flex items-start gap-3">
        <BotAvatar username={GIF_BOT_USERNAME} size={40} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-vk-text dark:text-vk-dark-text">
            Send Gif a video, get a GIF back
          </p>
          <p className="mt-0.5 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
            {gifBotLimitsText()} The GIF lands here, ready to save and
            use in any chat.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            className="dx-press mt-2.5 inline-flex min-h-11 items-center gap-2 rounded-full bg-vk-violet px-4 text-sm font-semibold text-white disabled:opacity-50"
          >
            <IconFilm className="h-5 w-5" />
            {busy ? "Making your GIF…" : "Send a video"}
          </button>
          <input
            ref={inputRef}
            type="file"
            accept="video/*,.mp4,.m4v,.webm,.mov,.mkv"
            className="sr-only"
            aria-label="Choose a video for Gif to convert"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) onPickVideo(file);
            }}
          />
        </div>
      </div>
    </div>
  );
}

/** Live conversion card, styled like a bot bubble with a bar. */
export function GifBotProgressCard({
  fileName,
  progress,
  onCancel,
}: {
  fileName: string;
  progress: GifBotProgress;
  onCancel: () => void;
}) {
  const pct = Math.round(Math.min(1, Math.max(0, progress.ratio)) * 100);
  return (
    <div className="mt-2.5 flex items-end gap-2" role="status" aria-live="polite">
      <BotAvatar username={GIF_BOT_USERNAME} size={32} />
      <div className="w-64 max-w-[80%] rounded-[20px] rounded-bl-md bg-white px-3.5 py-3 shadow-sm dark:bg-vk-dark-alt">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-vk-text dark:text-vk-dark-text">
          <IconGIF className="h-5 w-5 shrink-0 text-vk-violet-ink dark:text-vk-cyan-light" />
          <span className="min-w-0 truncate">{fileName}</span>
        </p>
        <div
          className="mt-2 h-2 overflow-hidden rounded-full bg-vk-highlight dark:bg-vk-dark-card"
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="GIF conversion progress"
        >
          <div
            className="h-full rounded-full bg-vk-violet transition-[width] duration-150"
            style={{ width: `${pct}%` }}
          />
        </div>
        <p className="mt-1.5 text-[13px] font-medium text-vk-text-alt dark:text-vk-dark-muted">
          {progress.label} {pct > 0 && pct < 100 ? `· ${pct}%` : ""}
        </p>
        <button
          type="button"
          onClick={onCancel}
          className="dx-press mt-1 flex min-h-11 items-center px-1 text-[13px] font-semibold text-vk-violet-ink hover:underline dark:text-vk-cyan-light"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

/**
 * Actions under a GIF the bot made: save it to the GIF picker,
 * forward it into another chat, copy its link, or download the
 * file. Save/forward reuse the thread's existing handlers.
 */
export function GifBotResultActions({
  downloadUrl,
  downloadName,
  onSave,
  onSendToChat,
  onCopy,
}: {
  downloadUrl: string | null;
  downloadName: string;
  onSave: () => void;
  onSendToChat: () => void;
  onCopy: () => void;
}) {
  const btn =
    "dx-press inline-flex min-h-11 items-center gap-1.5 rounded-full bg-white px-3 text-[13px] font-semibold text-vk-text shadow-sm ring-1 ring-black/5 dark:bg-vk-dark-alt dark:text-vk-dark-text dark:ring-white/10";
  return (
    <div className="mt-1.5 flex max-w-72 flex-wrap gap-1.5" aria-label="GIF actions">
      <button type="button" onClick={onSave} className={btn}>
        <IconIgBookmark className="h-4 w-4" />
        Save GIF
      </button>
      <button type="button" onClick={onSendToChat} className={btn}>
        <IconSend className="h-4 w-4" />
        Send to chat
      </button>
      <button type="button" onClick={onCopy} className={btn}>
        <IconLink className="h-4 w-4" />
        Copy link
      </button>
      {downloadUrl && (
        <a
          href={downloadUrl}
          download={downloadName}
          target="_blank"
          rel="noreferrer"
          className={btn}
        >
          Download
        </a>
      )}
    </div>
  );
}
