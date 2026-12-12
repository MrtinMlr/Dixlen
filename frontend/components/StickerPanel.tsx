"use client";

// Emoji + sticker panels for the chat composer (Telegram pattern:
// a tab row on top, a grid below). Stickers are built in: large
// emoji stickers (sticker_id "emoji:🔥") and Dixlen artwork
// stickers (sticker_id "art:/vk/avatars/03.jpg"). Sending one
// creates a kind:"sticker" message; rendering parses the same id.

import { useEffect, useState } from "react";
import { assetUrl } from "../lib/asset";
import {
  BUILTIN_GIFS,
  builtinGifArt,
  builtinGifUrl,
  resolveGifUrl,
} from "../lib/chat-gifs";
import {
  deleteSavedGif,
  getRealToken,
  listSavedGifs,
  type SavedGif,
} from "../lib/real-api";
import { IconGIF, IconSmile, IconSticker, IconX } from "./icons";

export const EMOJI_LIST = [
  "😀", "😂", "🥰", "😍", "😎", "🤔", "😢", "😡",
  "👍", "👏", "🙏", "🔥", "❤️", "🎉", "👀", "💯",
  "😴", "🤯", "🥳", "😇", "🙄", "😱", "🤝", "💪",
  "✨", "⭐", "🌙", "☀️", "🍕", "☕", "🎮", "🎵",
  "🚀", "💡", "📌", "✅", "❌", "⚡", "🌈", "🦄",
];

export const REACTION_EMOJIS = ["❤️", "👍", "🔥", "😂", "😮", "😢", "👏"];

const EMOJI_STICKERS = [
  "🔥", "❤️", "😂", "👍", "🎉", "😍",
  "🤯", "🥳", "💯", "👀", "🙏", "😎",
  "🚀", "⭐", "🌈", "🦄", "🍕", "🎮",
];

const ART_STICKERS = Array.from(
  { length: 15 },
  (_, i) => `/vk/avatars/${String(i + 1).padStart(2, "0")}.jpg`,
);

/** Parse a sticker_id into what to render, or null if unknown. */
export function parseSticker(
  stickerId: string | null | undefined,
): { type: "emoji"; emoji: string } | { type: "art"; path: string } | null {
  if (!stickerId) return null;
  if (stickerId.startsWith("emoji:")) {
    const emoji = stickerId.slice("emoji:".length);
    return emoji ? { type: "emoji", emoji } : null;
  }
  if (stickerId.startsWith("art:")) {
    const path = stickerId.slice("art:".length);
    return path ? { type: "art", path } : null;
  }
  return null;
}

/** Plain-text preview of a sticker, for lists and quotes. */
export function stickerPreview(stickerId: string | null | undefined): string {
  const parsed = parseSticker(stickerId);
  if (parsed?.type === "emoji") return `${parsed.emoji} Sticker`;
  return "Sticker";
}

export function EmojiPanel({ onPick }: { onPick: (emoji: string) => void }) {
  return (
    <div
      className="dx-pop mb-2 grid grid-cols-8 gap-0.5 rounded-[24px] bg-white p-2 shadow-vk-over ring-1 ring-black/5 dark:bg-vk-dark-card"
      aria-label="Emoji picker"
    >
      {EMOJI_LIST.map((emoji) => (
        <button
          key={emoji}
          type="button"
          aria-label={`Insert ${emoji}`}
          onClick={() => onPick(emoji)}
          className="dx-press flex h-11 items-center justify-center rounded-full text-[22px] hover:bg-vk-highlight dark:hover:bg-vk-dark-alt"
        >
          {emoji}
        </button>
      ))}
    </div>
  );
}

export function StickerPanel({
  onPick,
  onPickGif,
}: {
  onPick: (stickerId: string) => void;
  /**
   * Send a GIF (built-in `dixlen-gif:<id>` or a saved url). When
   * omitted (demo thread) the GIF/Saved tabs are hidden.
   */
  onPickGif?: (url: string) => void;
}) {
  const [tab, setTab] = useState<"emoji" | "art" | "gif" | "saved">("emoji");
  const [saved, setSaved] = useState<SavedGif[] | null>(null);
  const [savedError, setSavedError] = useState("");

  useEffect(() => {
    if (tab !== "saved" || saved !== null) return;
    if (!getRealToken()) {
      setSaved([]);
      setSavedError("Saved GIFs need a real account.");
      return;
    }
    let cancelled = false;
    listSavedGifs()
      .then((gifs) => {
        if (!cancelled) setSaved(gifs);
      })
      .catch(() => {
        if (!cancelled) {
          setSaved([]);
          setSavedError("Saved GIFs could not be loaded.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [tab, saved]);

  const removeSaved = async (url: string) => {
    setSaved((prev) => (prev ?? []).filter((g) => g.url !== url));
    try {
      await deleteSavedGif(url);
    } catch {
      setSavedError("That GIF could not be removed.");
      setSaved(null);
    }
  };
  const tabBtn = (active: boolean) =>
    `dx-press flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full text-sm font-semibold ${
      active
        ? "bg-vk-violet text-white"
        : "text-vk-text-alt hover:bg-vk-highlight dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
    }`;
  return (
    <div
      className="dx-pop mb-2 rounded-[24px] bg-white p-2 shadow-vk-over ring-1 ring-black/5 dark:bg-vk-dark-card"
      aria-label="Sticker picker"
    >
      <div className="flex gap-1 rounded-full bg-vk-highlight p-1 dark:bg-vk-dark-alt" role="tablist" aria-label="Sticker packs">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "emoji"}
          onClick={() => setTab("emoji")}
          className={tabBtn(tab === "emoji")}
        >
          <IconSmile className="h-4 w-4" /> Emoji
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "art"}
          onClick={() => setTab("art")}
          className={tabBtn(tab === "art")}
        >
          <IconSticker className="h-4 w-4" /> Dixlen art
        </button>
        {onPickGif && (
          <>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "gif"}
              onClick={() => setTab("gif")}
              className={tabBtn(tab === "gif")}
            >
              <IconGIF className="h-4 w-4" /> GIFs
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "saved"}
              onClick={() => setTab("saved")}
              className={tabBtn(tab === "saved")}
            >
              Saved
            </button>
          </>
        )}
      </div>
      {tab === "gif" && onPickGif ? (
        <div className="mt-1">
          <div className="grid max-h-72 grid-cols-3 gap-1.5 overflow-y-auto">
            {BUILTIN_GIFS.map((gif) => (
              <button
                key={gif.id}
                type="button"
                aria-label={`Send ${gif.label} GIF`}
                onClick={() => onPickGif(builtinGifUrl(gif.id))}
                className="dx-press overflow-hidden rounded-2xl hover:opacity-85"
              >
                <img
                  src={builtinGifArt(gif)}
                  alt=""
                  aria-hidden="true"
                  loading="lazy"
                  className="aspect-[4/3] w-full object-cover"
                />
              </button>
            ))}
          </div>
          <p className="px-1 pb-1 pt-2 text-xs text-vk-text-alt2 dark:text-vk-dark-muted2">
            Built-in GIFs. Long-press a GIF in chat to save it here.
          </p>
        </div>
      ) : tab === "saved" && onPickGif ? (
        <div className="mt-1">
          {savedError && (
            <p role="alert" className="px-1 py-2 text-sm text-vk-error">
              {savedError}
            </p>
          )}
          {saved === null ? (
            <p className="px-1 py-6 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
              Loading saved GIFs…
            </p>
          ) : saved.length === 0 && !savedError ? (
            <p className="px-1 py-6 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
              No saved GIFs yet. Long-press a GIF in chat and choose
              Save GIF.
            </p>
          ) : (
            <div className="grid max-h-72 grid-cols-3 gap-1.5 overflow-y-auto">
              {saved.map((gif) => {
                const src = resolveGifUrl(gif.url);
                if (!src) return null;
                return (
                  <span key={gif.url} className="relative block">
                    <button
                      type="button"
                      aria-label="Send saved GIF"
                      onClick={() => onPickGif(gif.url)}
                      className="dx-press block w-full overflow-hidden rounded-2xl hover:opacity-85"
                    >
                      <img
                        src={src}
                        alt=""
                        aria-hidden="true"
                        loading="lazy"
                        className="aspect-[4/3] w-full object-cover"
                      />
                    </button>
                    <button
                      type="button"
                      aria-label="Remove saved GIF"
                      onClick={() => void removeSaved(gif.url)}
                      className="dx-press absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white"
                    >
                      <IconX className="h-4 w-4" />
                    </button>
                  </span>
                );
              })}
            </div>
          )}
        </div>
      ) : tab === "emoji" ? (
        <div className="mt-1 grid grid-cols-6 gap-0.5">
          {EMOJI_STICKERS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              aria-label={`Send ${emoji} sticker`}
              onClick={() => onPick(`emoji:${emoji}`)}
              className="dx-press flex h-14 items-center justify-center rounded-2xl text-[34px] leading-none hover:bg-vk-highlight dark:hover:bg-vk-dark-alt"
            >
              {emoji}
            </button>
          ))}
        </div>
      ) : (
        <div className="mt-1 grid grid-cols-5 gap-1.5">
          {ART_STICKERS.map((path) => (
            <button
              key={path}
              type="button"
              aria-label="Send artwork sticker"
              onClick={() => onPick(`art:${path}`)}
              className="dx-press overflow-hidden rounded-2xl hover:opacity-85"
            >
              <img
                src={assetUrl(path)}
                alt=""
                aria-hidden="true"
                loading="lazy"
                className="aspect-square w-full object-cover"
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
