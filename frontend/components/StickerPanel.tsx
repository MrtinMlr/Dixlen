"use client";

// Emoji + sticker panels for the chat composer (Telegram pattern:
// a tab row on top, a grid below). Stickers are built in: large
// emoji stickers (sticker_id "emoji:🔥") and Dixlen artwork
// stickers (sticker_id "art:/vk/avatars/03.jpg"). Sending one
// creates a kind:"sticker" message; rendering parses the same id.

import { useState } from "react";
import { assetUrl } from "../lib/asset";
import { IconSmile, IconSticker } from "./icons";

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
}: {
  onPick: (stickerId: string) => void;
}) {
  const [tab, setTab] = useState<"emoji" | "art">("emoji");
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
      </div>
      {tab === "emoji" ? (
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
