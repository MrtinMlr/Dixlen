"use client";

import Link from "next/link";

// Shared Telegram-style chat pieces used by the real thread
// (RealChat.tsx):
// wallpapers, ticks, the long-press context menu with its reaction
// row, the attach sheet (Gallery/File/Location/Contact), the forward
// picker, confirm dialogs and swipe-to-reply. Data and persistence
// stay with each thread; these components only render and report.

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import {
  IconAttach,
  IconCamera,
  IconGIF,
  IconSticker,
  IconCheck,
  IconChevronDown,
  IconDelete,
  IconEdit,
  IconGallery,
  IconImage,
  IconMic,
  IconReply,
  IconSearch,
  IconSend,
  IconSmile,
  IconThumbtack,
  IconTranslate,
  IconUser,
  IconX,
  IconForward,
  IconCopy,
  IconDownload,
  IconFileDoc,
  IconLocationPin,
  IconPlay,
  IconPause,
  IconLockSmall,
  IconLockOff,
  IconMusic,
} from "../../components/icons";
export { IconForward, IconCopy, IconDownload, IconFileDoc, IconLocationPin, IconPlay, IconPause, IconLockSmall, IconLockOff };
import { EMOJI_LIST, REACTION_EMOJIS } from "../../components/StickerPanel";
import { EmojiImg, EmojiText } from "../../components/EmojiGlyph";
import { EMOJI_CATEGORIES } from "./emoji-data";
import { assetUrl } from "../../lib/asset";
import { resolveGifUrl } from "../../lib/chat-gifs";
import { SafeImage, SafeVideo } from "../../components/SafeMedia";
import { formatVoiceDuration } from "../../lib/chat-voice";
import { useOverlayFocus } from "../../lib/use-overlay-focus";
import { SheetHandle, useDraggableSheet } from "../../components/DraggableSheet";
import { listRealPosts } from "../../lib/posts-api";
import {
  ImageEditorSheet,
  MediaLibraryGrid,
  POST_ASPECTS,
  type PickedMedia,
} from "../../components/MediaPicker";
import {
  REAL_API_URL,
  deleteSavedGif,
  fetchWithRealAuth,
  getRealToken,
  listSavedGifs,
  listSavedStickers,
  listStickerPacks,
  realAvatarUrl,
  realMediaUrl,
  realListConversations,
  type StickerPack,
  type RealPostSummary,
  type SavedGif,
} from "../../lib/real-api";


// --- Formatting --------------------------------------------------------

export function tsOf(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

export function clockTime(ms: number): string {
  return new Date(ms).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function dayLabel(ms: number): string {
  const d = new Date(ms);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return "Today";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], {
    month: "short",
    day: "numeric",
    year: d.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
}

export function listTime(ms: number | null): string {
  if (!ms) return "";
  const d = new Date(ms);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return clockTime(ms);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  if (now.getTime() - ms < 7 * 24 * 3600 * 1000) {
    return d.toLocaleDateString([], { weekday: "short" });
  }
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

export function lastSeenLabel(ms: number | null): string {
  if (!ms) return "last seen recently";
  const diff = Date.now() - ms;
  if (diff < 60_000) return "last seen just now";
  if (diff < 3600_000) {
    const mins = Math.max(1, Math.round(diff / 60_000));
    return `last seen ${mins} minute${mins === 1 ? "" : "s"} ago`;
  }
  const d = new Date(ms);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return `last seen today at ${clockTime(ms)}`;
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) {
    return `last seen yesterday at ${clockTime(ms)}`;
  }
  return `last seen ${d.toLocaleDateString([], { month: "short", day: "numeric" })}`;
}

export function fileSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Sent (single) / read (double) ticks, Telegram style. */
export function Ticks({ read, className = "" }: { read: boolean; className?: string }) {
  return (
    <span className={`inline-flex items-center ${className}`} aria-hidden="true">
      <IconCheck className="h-3.5 w-3.5" />
      {read && <IconCheck className="-ml-2 h-3.5 w-3.5" />}
    </span>
  );
}

/**
 * Pinned-message bar: Telegram-slim single line (~40px) — pin icon,
 * "Pinned message" label and a truncated one-line preview on one row,
 * close X at the end. Rendered by each thread inside its absolute
 * overlay stack, so it floats over the messages and never shrinks
 * the thread. Tapping the row jumps to the pinned message.
 */
export function PinnedBar({
  preview, onJump, onUnpin,
}: { preview: string; onJump: () => void; onUnpin: () => void }) {
  return (
    <div className="dx-pinned flex min-h-[52px] items-stretch bg-white/95 shadow-sm backdrop-blur dark:bg-vk-dark-card/95">
      <button type="button" onClick={onJump} aria-label={`Jump to pinned message: ${preview}`} className="flex min-w-0 flex-1 items-center gap-2.5 py-1.5 pl-3 text-left">
        <span className="w-[3px] shrink-0 self-stretch rounded-full bg-vk-violet" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1 text-[13px] font-bold leading-4 text-vk-violet-ink dark:text-vk-cyan-light"><IconThumbtack className="h-3.5 w-3.5" />Pinned message</span>
          <span className="block truncate text-[13px] leading-[18px] text-vk-text-alt dark:text-vk-dark-muted">{preview}</span>
        </span>
      </button>
      <button type="button" onClick={onUnpin} aria-label="Unpin message" className="flex w-11 shrink-0 items-center justify-center text-vk-text-alt hover:bg-vk-hover dark:text-vk-dark-muted dark:hover:bg-vk-dark-border"><IconX className="h-4 w-4" /></button>
    </div>
  );
}

/**
 * Sticky date pill (telegram-tt pattern, clean-room): rendered at
 * the top of each day section; position:sticky keeps the current
 * day visible while scrolling that section, the next day pushes it
 * away. Pointer-events off so it never blocks bubbles under it.
 */
export function StickyDateDivider({ label }: { label: string }) {
  return (
    <div className="pointer-events-none sticky top-1 z-10 flex justify-center py-1.5" role="separator" aria-label={label}>
      <span className="rounded-full bg-black/55 px-3 py-1 text-xs font-semibold text-white shadow dark:bg-white/20">
        {label}
      </span>
    </div>
  );
}

/** Animated three-dot typing bubble at the end of the thread. */
export function TypingBubble({ name }: { name?: string | null }) {
  return (
    <div className="dx-msg-in dx-msg-in-left mt-2.5 flex items-end gap-2" role="status" aria-label={name ? `${name} is typing` : "Typing"}>
      <div className="rounded-[18px] rounded-bl-[6px] bg-white px-4 py-3 shadow-sm dark:bg-vk-dark-alt">
        {name && (
          <p className="mb-1 text-[13px] font-bold text-vk-violet-ink dark:text-vk-cyan-light">{name}</p>
        )}
        <span className="flex items-center gap-1" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className="h-2 w-2 animate-bounce rounded-full bg-vk-text-alt2 dark:bg-vk-dark-muted2"
              style={{ animationDelay: `${i * 160}ms`, animationDuration: "900ms" }}
            />
          ))}
        </span>
      </div>
    </div>
  );
}

// --- Wallpaper ---------------------------------------------------------
// Four built-in tints/patterns, device-local. Index 0 is the existing
// dx-chat-wallpaper; the rest layer a subtle pattern over a tint that
// has a dark variant. Changing crossfades via a keyed fade-in layer.

export const WALLPAPERS: {
  name: string;
  className: string;
  style?: CSSProperties;
}[] = [
  { name: "Violet mist", className: "dx-chat-wallpaper" },
  {
    name: "Mint dots",
    className: "bg-[#e9f5ee] dark:bg-[#0d1712]",
    style: {
      backgroundImage:
        "radial-gradient(rgba(46,160,90,.16) 1.5px, transparent 1.6px)",
      backgroundSize: "22px 22px",
    },
  },
  {
    name: "Sand stripes",
    className: "bg-[#fdf3e7] dark:bg-[#1a130c]",
    style: {
      backgroundImage:
        "repeating-linear-gradient(45deg, rgba(230,150,60,.10) 0 10px, transparent 10px 22px)",
    },
  },
  { name: "Rose", className: "bg-[#fdeef2] dark:bg-[#1c1016]", style:{backgroundImage:"radial-gradient(rgba(230,80,120,.14) 1.5px, transparent 1.6px)",backgroundSize:"24px 24px"} },
  { name: "Ocean", className: "bg-[#e8f4fb] dark:bg-[#0b1620]", style:{backgroundImage:"repeating-linear-gradient(0deg, rgba(50,140,220,.09) 0 1px, transparent 1px 26px)"} },
  { name: "Amber", className: "bg-[#fdf6e3] dark:bg-[#1a160b]", style:{backgroundImage:"radial-gradient(rgba(220,160,40,.15) 1.5px, transparent 1.6px)",backgroundSize:"20px 20px"} },
  { name: "Graphite", className: "bg-[#eef0f2] dark:bg-[#101214]", style:{backgroundImage:"linear-gradient(rgba(120,130,140,.10) 1px, transparent 1px), linear-gradient(90deg, rgba(120,130,140,.10) 1px, transparent 1px)",backgroundSize:"30px 30px"} },
  {
    name: "Violet grid",
    className: "bg-[#eef0ff] dark:bg-[#11121f]",
    style: {
      backgroundImage:
        "linear-gradient(rgba(97,93,250,.10) 1px, transparent 1px), linear-gradient(90deg, rgba(97,93,250,.10) 1px, transparent 1px)",
      backgroundSize: "28px 28px",
    },
  },
];

const WALLPAPER_KEY = "dixlen-chat-wallpaper";

export function useWallpaper() {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    try {
      const saved = Number(window.localStorage.getItem(WALLPAPER_KEY));
      if (Number.isInteger(saved) && saved >= 0 && saved < WALLPAPERS.length) {
        setIndex(saved);
      }
    } catch {
      /* default wallpaper */
    }
  }, []);
  const setWallpaper = (next: number) => {
    if (!Number.isInteger(next) || next < 0 || next >= WALLPAPERS.length) return;
    setIndex(next);
    try {
      window.localStorage.setItem(WALLPAPER_KEY, String(next));
    } catch {
      /* device-local only */
    }
  };
  const cycle = () => setWallpaper((index + 1) % WALLPAPERS.length);
  return { wallpaperIndex: index, wallpaper: WALLPAPERS[index], cycle, setWallpaper };
}

export function WallpaperLayer({ index, customUrl, fixed = false }: { index: number; customUrl?: string | null; fixed?: boolean }) {
  const wp = WALLPAPERS[index] ?? WALLPAPERS[0];
  // Thread use (`fixed`): the layer is pinned to the LARGE viewport
  // (100lvh = keyboard-closed height) instead of the thread box, so
  // opening the keyboard - which shrinks the thread to the visual
  // viewport - never moves, rescales or re-crops the background.
  // Desktop (lg) keeps the absolute, rounded-column behaviour; the
  // small preview tiles in ChatProfile stay absolute too.
  const pos = fixed
    ? "fixed inset-x-0 top-0 lg:absolute lg:inset-0 lg:h-auto"
    : "absolute inset-0";
  // ROOT CAUSE of the moving background: interactiveWidget=
  // resizes-content shrinks even 100lvh when the Android keyboard
  // opens, so any viewport-unit height re-crops the wallpaper.
  // Lock the layer to the largest pixel height seen at this width
  // (keyboard-closed); only a width change (rotation) re-measures.
  const [lockedH, setLockedH] = useState<number | null>(null);
  useEffect(() => {
    if (!fixed) return;
    let width = window.innerWidth;
    const measure = () => {
      if (window.innerWidth !== width) { width = window.innerWidth; setLockedH(null); return; }
      const h = Math.max(window.innerHeight, window.visualViewport?.height ?? 0);
      setLockedH((prev) => (prev === null || h > prev ? h : prev));
    };
    measure();
    window.addEventListener("resize", measure);
    window.visualViewport?.addEventListener("resize", measure);
    return () => { window.removeEventListener("resize", measure); window.visualViewport?.removeEventListener("resize", measure); };
  }, [fixed]);
  // Contrast scrim over the artwork (stronger over a custom photo)
  // so date pills / system text stay readable on any wallpaper;
  // bubbles are solid and unaffected.
  const scrim = customUrl
    ? "bg-gradient-to-b from-black/25 via-black/10 to-black/25 dark:from-black/45 dark:via-black/25 dark:to-black/45"
    : "bg-gradient-to-b from-white/25 via-transparent to-white/25 dark:from-black/25 dark:via-transparent dark:to-black/25";
  return (
    <div
      key={customUrl ?? index}
      aria-hidden="true"
      className={`pointer-events-none ${pos} ${customUrl ? "bg-cover bg-center" : wp.className}`}
      style={{ ...(customUrl ? { backgroundImage: `url(${customUrl})` } : wp.style), ...(fixed && lockedH ? { height: lockedH } : {}) }}
    >
      <div className={`absolute inset-0 ${scrim}`} />
    </div>
  );
}

export function ThemePickerSheet({ open, index, customUrl, busy, onClose, onPick, onUpload, onRemove }: {
  open: boolean; index: number | null; customUrl?: string | null; busy?: boolean;
  onClose: () => void; onPick: (i: number | null) => void; onUpload: (f: File) => void; onRemove: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  if (!open) return null;
  return (
    <Sheet label="Select theme" onClose={onClose}>
      <div className="flex items-center justify-between"><h2 className="text-lg font-bold text-vk-text dark:text-vk-dark-text">Select theme</h2>
      <button type="button" onClick={onClose} aria-label="Close theme picker" className="dx-icon-btn -mr-2"><IconX className="h-5 w-5" /></button></div>
      <p className="mt-1 text-[13px] text-vk-text-alt dark:text-vk-dark-muted">Shared with everyone in this chat.</p>
      <div className="mt-4 flex gap-2 overflow-x-auto pb-2">
        <button type="button" disabled={busy} onClick={() => onPick(null)} className={`flex h-28 w-20 shrink-0 flex-col items-center justify-center gap-2 rounded-2xl bg-vk-highlight text-[13px] font-semibold text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text ${index===null&&!customUrl?"ring-2 ring-vk-violet":""}`}>No Theme<span className="text-xl text-vk-red">✕</span></button>
        {WALLPAPERS.map((wp,i)=>(
          <button key={wp.name} type="button" disabled={busy} onClick={()=>onPick(i)} aria-label={wp.name} className={`relative h-28 w-20 shrink-0 overflow-hidden rounded-2xl ${wp.className} ${index===i&&!customUrl?"ring-2 ring-vk-violet":"ring-1 ring-black/10"}`} style={wp.style}>
            <span className="absolute left-2 top-3 h-4 w-10 rounded-full bg-vk-violet/70" /><span className="absolute left-2 top-9 h-4 w-8 rounded-full bg-black/25 dark:bg-white/25" />
            <span className="absolute inset-x-1 bottom-1 truncate rounded-full bg-black/55 px-2 py-0.5 text-center text-xs font-semibold text-white">{wp.name}</span>
          </button>))}
        {customUrl && <span className="relative h-28 w-20 shrink-0 overflow-hidden rounded-2xl bg-cover bg-center ring-2 ring-vk-violet" style={{backgroundImage:`url(${customUrl})`}}><span className="absolute inset-x-1 bottom-1 truncate rounded-full bg-black/55 px-2 py-0.5 text-center text-xs font-bold text-white">Custom</span></span>}
      </div>
      <button type="button" disabled={busy} onClick={()=>input.current?.click()} className="mt-2 flex min-h-11 w-full items-center justify-center text-[15px] font-semibold text-vk-violet-ink disabled:opacity-50 dark:text-cyan-300">{busy?"Applying…":"Choose a New Wallpaper"}</button>
      {(customUrl || index!==null) && <button type="button" disabled={busy} onClick={onRemove} className="flex min-h-11 w-full items-center justify-center text-[15px] font-semibold text-vk-red disabled:opacity-50">Remove Wallpaper</button>}
      <input ref={input} type="file" accept="image/*" hidden aria-label="Upload chat wallpaper" onChange={(e)=>{const f=e.target.files?.[0]; e.target.value=""; if(f) onUpload(f);}} />
    </Sheet>
  );
}

/**
 * Mobile thread height = the FULL visual viewport. The thread bleeds
 * edge-to-edge (negative margins cancel the shell padding), so there
 * is no 1rem subtraction: the wallpaper runs from the very top of
 * the screen to above the keyboard. Canonical copy; ChatProfile
 * re-exports it.
 * Desktop keeps its class-based height (no inline style).
 */
export function useThreadViewportStyle(): CSSProperties | undefined {
  const [style, setStyle] = useState<CSSProperties | undefined>(undefined);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      if (window.innerWidth >= 1024) {
        setStyle(undefined);
        return;
      }
      // Height tracks the visual viewport so the composer rides
      // above the keyboard; the wallpaper layer does NOT (it is
      // fixed at 100lvh, see WallpaperLayer), so the background
      // stays put while this box shrinks. No transform here: a
      // transform would become the containing block for the fixed
      // wallpaper and re-couple it to this resizing box. iOS
      // visual-viewport offset (page scrolled up by the keyboard)
      // is absorbed by pinning the document scroll instead.
      if (vv.offsetTop > 0 && window.scrollY > 0) window.scrollTo(0, 0);
      setStyle({ height: `${Math.max(320, vv.height)}px` });
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
    };
  }, []);
  return style;
}

// --- Telegram composer -------------------------------------------------
// One pill (emoji/sticker left, Message input, attach clip right) and
// a separate round violet button that morphs mic -> send when text
// appears, Telegram-style. Camera/gallery live in the attach sheet.
// Keyboard: mic / send cancel pointerdown+mousedown so the textarea
// never blurs (touchstart is NOT cancelled: cancelling it suppresses
// the click itself on mobile browsers). The emoji button deliberately
// does NOT: tapping it blurs the textarea so the emoji/GIF/sticker
// panel replaces the keyboard below the composer (Telegram), and
// tapping it again refocuses. Focusing the textarea closes the panel.

const keepFocus = {
  onPointerDown: (e: ReactPointerEvent) => e.preventDefault(),
  onMouseDown: (e: { preventDefault: () => void }) => e.preventDefault(),
};

export function TelegramComposer({
  value,
  onChange,
  textareaRef,
  editing = false,
  sending = false,
  maxLength,
  onEnterSend,
  onToggleStickers,
  stickersOpen = false,
  onComposerFocus,
  onAttach,
  onMic,
  micLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  editing?: boolean;
  sending?: boolean;
  maxLength: number;
  onEnterSend: () => void;
  onToggleStickers: () => void;
  stickersOpen?: boolean;
  /** Textarea focused (keyboard opening) - closes the emoji panel. */
  onComposerFocus?: () => void;
  onAttach: () => void;
  onMic: () => void;
  micLabel: string;
}) {
  const hasText = value.trim().length > 0;
  const iconBtn =
    "dx-hit dx-press mb-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-vk-text-alt hover:bg-vk-highlight dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt";
  return (
    <div className="flex min-w-0 items-end gap-2">
      <div className="flex min-w-0 flex-1 items-end gap-0.5 rounded-[26px] bg-white py-1 pl-1 pr-1 shadow-sm ring-1 ring-black/5 dark:bg-vk-dark-card dark:ring-white/10">
        <button
          type="button"
          onClick={onToggleStickers}
          aria-label={stickersOpen ? "Show keyboard" : "Emoji, GIFs and stickers"}
          aria-expanded={stickersOpen}
          className={`${iconBtn} ${stickersOpen ? "text-vk-violet-ink dark:text-vk-cyan-light" : ""}`}
        >
          <IconSmile className="h-6 w-6" />
        </button>
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.nativeEvent.isComposing &&
              // Ctrl/Cmd+Enter sends on any device. Plain Enter
              // sends on desktop (Shift+Enter = newline); touch
              // keyboards keep Enter as newline. Width OR fine
              // pointer, so desktop touchscreens still send.
              (e.ctrlKey ||
                e.metaKey ||
                (!e.shiftKey &&
                  (window.matchMedia("(pointer: fine)").matches ||
                    window.innerWidth >= 1024)))
            ) {
              e.preventDefault();
              onEnterSend();
            }
          }}
          rows={1}
          onFocus={onComposerFocus}
          maxLength={maxLength}
          placeholder="Message"
          aria-label="Write a message"
          dir="auto"
          className="max-h-32 min-h-10 min-w-0 flex-1 resize-none overflow-y-auto bg-transparent py-2 text-base leading-6 text-vk-text outline-none placeholder:text-vk-text-alt2 dark:text-vk-dark-text dark:placeholder:text-vk-dark-muted2"
        />
        <button type="button" onClick={onAttach} aria-label="Attach" className={iconBtn}>
          <IconAttach className="h-6 w-6" />
        </button>
      </div>
      <button
        type={hasText ? "submit" : "button"}
        disabled={sending}
        onClick={hasText ? undefined : onMic}
        {...keepFocus}
        aria-label={hasText ? (editing ? "Save edit" : "Send message") : micLabel}
        className="dx-press relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-vk-violet text-white shadow-md disabled:opacity-60"
      >
        <span
          aria-hidden="true"
          className={`absolute transition-all duration-200 ${hasText ? "translate-x-6 opacity-0" : "translate-x-0 opacity-100"}`}
        >
          <IconMic className="h-6 w-6" />
        </span>
        <span
          aria-hidden="true"
          className={`absolute transition-all duration-200 ${hasText ? "translate-x-0 opacity-100" : "-translate-x-6 opacity-0"}`}
        >
          {editing ? <IconCheck className="h-6 w-6" /> : <IconSend className="h-6 w-6" />}
        </span>
      </button>
    </div>
  );
}

// --- Emoji / GIF / sticker panel ---------------------------------------
// Telegram pattern: the panel replaces the keyboard below the composer
// (the thread blurs the textarea when it opens), content scrolls, and
// a small pill bar pinned at the BOTTOM switches Emoji / GIFs /
// Stickers. There is no Saved tab: saved GIFs live at the top of the
// GIFs tab, above the built-ins. Emoji are the full categorized
// native-glyph set from emoji-data.ts, with search and recents.
// Sticker ids reuse StickerPanel's scheme ("emoji:<glyph>" /
// "art:<path>") so rendering/sending are unchanged.

const EMOJI_RECENTS_KEY = "dixlen-emoji-recents";
const CATEGORY_ICONS: Record<string, string> = {
  Smileys: "😀",
  People: "👋",
  Animals: "🐶",
  Food: "🍕",
  Travel: "✈️",
  Activities: "⚽",
  Objects: "💡",
  Symbols: "❤️",
  Flags: "🏳️",
};

export type ChatPanelTab = "emoji" | "gifs" | "stickers";

export function ChatEmojiPanel({
  onPickEmoji,
  onPickSticker,
  onPickGif,
}: {
  onPickEmoji: (emoji: string) => void;
  onPickSticker: (stickerId: string) => void | Promise<void>;
  onPickGif: (url: string) => void | Promise<void>;
}) {
  const [tab, setTab] = useState<ChatPanelTab>("emoji");
  const [query, setQuery] = useState("");
  const [recents, setRecents] = useState<string[]>([]);
  // Loaded after mount (localStorage is client-only; reading it in
  // the initializer would hydration-mismatch the prerendered HTML).
  useEffect(() => {
    try {
      const raw = JSON.parse(window.localStorage.getItem(EMOJI_RECENTS_KEY) ?? "[]");
      if (Array.isArray(raw)) {
        setRecents(raw.filter((x) => typeof x === "string").slice(0, 32));
      }
    } catch {
      /* no recents */
    }
  }, []);
  const [pending, setPending] = useState<string | null>(null);
  const [saved, setSaved] = useState<SavedGif[] | null>(null);
  const [savedError, setSavedError] = useState("");
  const [packs, setPacks] = useState<StickerPack[] | null>(null);
  const [myStickers, setMyStickers] = useState<string[] | null>(null);
  useEffect(() => {
    if (tab !== "stickers" || packs !== null) return;
    if (!getRealToken()) { setPacks([]); setMyStickers([]); return; }
    let cancelled = false;
    Promise.all([listStickerPacks(), listSavedStickers()])
      .then(([pk, mine]) => { if (!cancelled) { setPacks(pk); setMyStickers(mine.map((x) => x.media_key)); } })
      .catch(() => { if (!cancelled) { setPacks([]); setMyStickers([]); } });
    return () => { cancelled = true; };
  }, [tab, packs]);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Saved GIFs load lazily on first opening the GIFs tab.
  useEffect(() => {
    if (tab !== "gifs" || saved !== null) return;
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

  const send = (key: string, run: () => void | Promise<void>) => {
    if (pending) return;
    setPending(key);
    void Promise.resolve()
      .then(run)
      .catch(() => {
        /* the thread surfaces the error; just re-enable here */
      })
      .finally(() => setPending(null));
  };

  const pickEmoji = (emoji: string) => {
    onPickEmoji(emoji);
    setRecents((prev) => {
      const next = [emoji, ...prev.filter((e) => e !== emoji)].slice(0, 32);
      try {
        window.localStorage.setItem(EMOJI_RECENTS_KEY, JSON.stringify(next));
      } catch {
        /* recents stay in memory */
      }
      return next;
    });
  };

  const removeSaved = async (url: string) => {
    setSaved((prev) => (prev ?? []).filter((g) => g.url !== url));
    try {
      await deleteSavedGif(url);
    } catch {
      setSavedError("That GIF could not be removed.");
      setSaved(null);
    }
  };

  const q = query.trim().toLowerCase();
  const searchHits = q
    ? EMOJI_CATEGORIES.flatMap((cat) =>
        cat.emoji.filter(([, name]) => q.split(/\s+/).every((w) => name.includes(w))),
      ).slice(0, 240)
    : null;

  const emojiBtn = (glyph: string, name: string) => (
    <button
      key={`${glyph}-${name}`}
      type="button"
      aria-label={`Insert ${name}`}
      title={name}
      onClick={() => pickEmoji(glyph)}
      className="dx-press flex h-11 items-center justify-center rounded-full leading-none hover:bg-vk-highlight dark:hover:bg-vk-dark-alt"
    >
      <EmojiImg glyph={glyph} size={26} />
    </button>
  );
  const sectionHead =
    "sticky top-0 z-10 bg-white/95 px-3 pb-1 pt-2.5 text-[13px] font-bold text-vk-text-alt backdrop-blur dark:bg-vk-dark-card/95 dark:text-vk-dark-muted";
  const gifGrid = "grid grid-cols-3 gap-1.5 px-2 pb-2 sm:grid-cols-4";

  const pillBtn = (active: boolean) =>
    `dx-press flex h-9 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-semibold ${
      active
        ? "bg-vk-violet text-white shadow-sm"
        : "text-vk-text-alt hover:bg-white dark:text-vk-dark-muted dark:hover:bg-vk-dark-card"
    }`;

  return (
    <div
      className="dx-pop mt-2 flex h-[min(300px,42dvh)] flex-col overflow-hidden rounded-[24px] bg-white shadow-vk-over ring-1 ring-black/5 dark:bg-vk-dark-card"
      aria-label="Emoji, GIF and sticker panel"
    >
      {tab === "emoji" && (
        <div className="flex shrink-0 items-center gap-2 px-3 pt-3">
          <div className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-full bg-vk-highlight pl-3.5 pr-1.5 focus-within:bg-white focus-within:ring-1 focus-within:ring-vk-violet/40 dark:bg-vk-dark-alt dark:focus-within:bg-vk-dark-card">
            <IconSearch className="h-[18px] w-[18px] shrink-0 text-vk-text-alt2 dark:text-vk-dark-muted" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search emoji"
              aria-label="Search emoji"
              className="min-w-0 flex-1 bg-transparent text-base text-vk-text outline-none placeholder:text-vk-text-alt2 dark:text-vk-dark-text dark:placeholder:text-vk-dark-muted2 [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear emoji search"
                className="dx-press flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-vk-text-alt hover:bg-vk-hover dark:text-vk-dark-muted dark:hover:bg-vk-dark-border"
              >
                <IconX className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      )}

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {tab === "emoji" ? (
          searchHits ? (
            searchHits.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
                No emoji match “{query.trim()}”.
              </p>
            ) : (
              <div className="grid grid-cols-8 px-1.5 py-2 sm:grid-cols-10" aria-label="Emoji search results">
                {searchHits.map(([glyph, name]) => emojiBtn(glyph, name))}
              </div>
            )
          ) : (
            <>
              {recents.length > 0 && (
                <section aria-label="Recent emoji" data-emoji-cat="Recents">
                  <h3 className={sectionHead}>Recents</h3>
                  <div className="grid grid-cols-8 px-1.5 sm:grid-cols-10">
                    {recents.map((glyph) => emojiBtn(glyph, glyph))}
                  </div>
                </section>
              )}
              {EMOJI_CATEGORIES.map((cat) => (
                <section
                  key={cat.name}
                  aria-label={`${cat.name} emoji`}
                  data-emoji-cat={cat.name}
                  className="[content-visibility:auto] [contain-intrinsic-size:auto_320px]"
                >
                  <h3 className={sectionHead}>{cat.name}</h3>
                  <div className="grid grid-cols-8 px-1.5 sm:grid-cols-10">
                    {cat.emoji.map(([glyph, name]) => emojiBtn(glyph, name))}
                  </div>
                </section>
              ))}
            </>
          )
        ) : tab === "gifs" ? (
          <div className="pb-1">
            <h3 className={sectionHead}>Saved GIFs</h3>
            {savedError && (
              <p role="alert" className="px-3 py-1.5 text-sm text-vk-error dark:text-vk-error-light">
                {savedError}
              </p>
            )}
            {saved === null ? (
              <p className="px-3 py-4 text-sm text-vk-text-alt dark:text-vk-dark-muted">
                Loading saved GIFs…
              </p>
            ) : saved.length === 0 ? (
              !savedError && (
                <p className="px-3 pb-2 text-sm text-vk-text-alt dark:text-vk-dark-muted">
                  None yet. Send a video to the Gif bot, or long-press a GIF in chat and choose Save GIF.
                </p>
              )
            ) : (
              <div className={gifGrid}>
                {saved.map((gif) => {
                  const src = resolveGifUrl(gif.url);
                  if (!src) return null;
                  return (
                    <span key={gif.url} className="relative block">
                      <button
                        type="button"
                        disabled={pending !== null}
                        aria-label="Send saved GIF"
                        onClick={() => send(`saved:${gif.url}`, () => onPickGif(gif.url))}
                        className={`dx-press block w-full overflow-hidden rounded-2xl hover:opacity-85 disabled:opacity-50 ${pending === `saved:${gif.url}` ? "animate-pulse ring-2 ring-vk-violet" : ""}`}
                      >
                        <img src={src} alt="" aria-hidden="true" loading="lazy" className="aspect-[4/3] w-full object-cover" />
                      </button>
                      <button
                        type="button"
                        aria-label="Remove saved GIF"
                        onClick={() => void removeSaved(gif.url)}
                        className="dx-press dx-hit absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white"
                      >
                        <IconX className="h-4 w-4" />
                      </button>
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="pb-2" aria-busy={pending !== null}>
            {packs === null ? (
              <p className="px-3 py-4 text-sm text-vk-text-alt dark:text-vk-dark-muted">Loading stickers…</p>
            ) : packs.length === 0 && (myStickers ?? []).length === 0 ? (
              <p className="px-4 py-8 text-center text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
                No stickers yet. Send a photo to the <b>Sticker</b> bot to make one,
                save it or build a pack — packs you add appear here.
              </p>
            ) : (
              <>
                {(myStickers ?? []).length > 0 && (
                  <>
                    <h3 className={sectionHead}>My stickers</h3>
                    <div className="grid grid-cols-5 gap-1 px-2">
                      {(myStickers ?? []).map((key) => (
                        <button key={key} type="button" disabled={pending !== null} aria-label="Send sticker"
                          onClick={() => send(`img:${key}`, () => onPickSticker(`img:${key}`))}
                          className="dx-press rounded-2xl p-1 hover:bg-vk-highlight disabled:opacity-50 dark:hover:bg-vk-dark-alt">
                          <img src={realMediaUrl({ media_key: key }) ?? ""} alt="" loading="lazy" className="aspect-square w-full object-contain" />
                        </button>
                      ))}
                    </div>
                  </>
                )}
                {packs.map((pack) => (
                  <div key={pack.id}>
                    <h3 className={sectionHead}>{pack.title}</h3>
                    <div className="grid grid-cols-5 gap-1 px-2">
                      {pack.stickers.map((st) => (
                        <button key={st.media_key} type="button" disabled={pending !== null} aria-label={`Send sticker from ${pack.title}`}
                          onClick={() => send(`img:${st.media_key}`, () => onPickSticker(`img:${st.media_key}`))}
                          className="dx-press rounded-2xl p-1 hover:bg-vk-highlight disabled:opacity-50 dark:hover:bg-vk-dark-alt">
                          <img src={realMediaUrl({ media_key: st.media_key }) ?? ""} alt="" loading="lazy" className="aspect-square w-full object-contain" />
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>
        )}
      </div>

      {/* Category jump row (emoji tab only), above the pill bar. */}
      {tab === "emoji" && !searchHits && (
        <div className="flex shrink-0 items-center justify-between gap-0.5 overflow-x-auto px-2 pb-1 pt-1" aria-label="Emoji categories">
          {recents.length > 0 && (
            <button
              type="button"
              aria-label="Jump to recent emoji"
              onClick={() =>
                scrollRef.current
                  ?.querySelector('[data-emoji-cat="Recents"]')
                  ?.scrollIntoView({ block: "start" })
              }
              className="dx-press flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[17px] hover:bg-vk-highlight dark:hover:bg-vk-dark-alt"
            >
              <EmojiImg glyph="🕘" size={19} />
            </button>
          )}
          {EMOJI_CATEGORIES.map((cat) => (
            <button
              key={cat.name}
              type="button"
              aria-label={`Jump to ${cat.name} emoji`}
              title={cat.name}
              onClick={() =>
                scrollRef.current
                  ?.querySelector(`[data-emoji-cat="${cat.name}"]`)
                  ?.scrollIntoView({ block: "start" })
              }
              className="dx-press flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[17px] hover:bg-vk-highlight dark:hover:bg-vk-dark-alt"
            >
              <EmojiImg glyph={CATEGORY_ICONS[cat.name] ?? "😀"} size={19} />
            </button>
          ))}
        </div>
      )}

      {/* Bottom pill bar: Emoji / GIFs / Stickers (Telegram). */}
      <div className="flex shrink-0 justify-center px-3 pb-2.5 pt-1">
        <div
          className="flex gap-1 rounded-full bg-vk-highlight p-1 dark:bg-vk-dark-alt"
          role="tablist"
          aria-label="Emoji, GIFs and stickers"
        >
          <button type="button" role="tab" aria-selected={tab === "emoji"} onClick={() => setTab("emoji")} className={pillBtn(tab === "emoji")}>
            <IconSmile className="h-4 w-4" /> Emoji
          </button>
          <button type="button" role="tab" aria-selected={tab === "gifs"} onClick={() => setTab("gifs")} className={pillBtn(tab === "gifs")}>
            <IconGIF className="h-4 w-4" /> GIFs
          </button>
          <button type="button" role="tab" aria-selected={tab === "stickers"} onClick={() => setTab("stickers")} className={pillBtn(tab === "stickers")}>
            <IconSticker className="h-4 w-4" /> Stickers
          </button>
        </div>
      </div>
    </div>
  );
}

// --- Sheets & dialogs --------------------------------------------------

export function Sheet({
  label,
  onClose,
  children,
  focusKey,
}: {
  label: string;
  onClose: () => void;
  children: ReactNode;
  /** View identity inside the sheet; changing it refocuses. */
  focusKey?: unknown;
}) {
  const panelRef = useOverlayFocus(true, onClose, { focusKey });
  const drag = useDraggableSheet(onClose);
  return (
    <div className="fixed inset-0 z-[90]" role="dialog" aria-modal="true" aria-label={label}>
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        onClick={onClose}
        className="dx-fade-in absolute inset-0 cursor-default bg-black/55"
      />
      <div ref={panelRef} tabIndex={-1} style={drag.sheetStyle} className="dx-sheet-up absolute inset-x-0 bottom-0 max-h-[86dvh] outline-none overflow-y-auto rounded-t-[28px] bg-white px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-3 dark:bg-vk-dark-card sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-full sm:max-w-[480px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[28px]">
        <SheetHandle {...drag.handleProps} className="-mt-1 mb-1 sm:hidden" />
        {children}
      </div>
    </div>
  );
}

export function ConfirmDialog({ title, body, confirmLabel, danger=false, busy=false, onConfirm, onClose }: {
  title: string; body: string; confirmLabel: string; danger?: boolean; busy?: boolean; onConfirm: () => void; onClose: () => void;
}) {
  const panelRef = useOverlayFocus(true, onClose);
  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-6" role="alertdialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-hidden="true" tabIndex={-1} onClick={onClose} className="absolute inset-0 cursor-default bg-black/55" />
      <div ref={panelRef} tabIndex={-1} className="relative w-full max-w-[340px] rounded-[24px] bg-white p-5 outline-none shadow-vk-over dark:bg-vk-dark-card">
        <h2 className="text-[17px] font-bold text-vk-text dark:text-vk-dark-text">{title}</h2>
        <p className="mt-2 text-[15px] leading-6 text-vk-text-alt dark:text-vk-dark-muted">{body}</p>
        <div className="mt-5 flex items-center justify-end gap-1">
          <button type="button" data-autofocus onClick={onClose} className="min-h-11 rounded-full px-4 text-[15px] font-semibold text-vk-violet-ink hover:bg-vk-highlight dark:text-cyan-300 dark:hover:bg-vk-dark-alt">Cancel</button>
          <button type="button" onClick={onConfirm} disabled={busy} className={`min-h-11 rounded-full px-4 text-[15px] font-semibold hover:bg-vk-highlight disabled:opacity-50 dark:hover:bg-vk-dark-alt ${danger?"text-vk-red":"text-vk-violet-ink dark:text-cyan-300"}`}>{busy?"Working…":confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}

// --- Message context menu ----------------------------------------------
// Single tap, long-press (touch) or right-click (desktop):
// reaction row on top
// with an expand chevron, then the action menu. Telegram's layout.

export interface ContextMenuAction {
  key: string;
  label: string;
  icon: ReactNode;
  danger?: boolean;
  onClick: () => void;
}

export function MessageContextMenu({
  x,
  y,
  header,
  myReactions,
  actions,
  onReact,
  onClose,
}: {
  x: number;
  y: number;
  /** Read-at / sent-at line at the top of the action card. */
  header?: ReactNode;
  myReactions: Set<string>;
  actions: ContextMenuAction[];
  onReact: (emoji: string) => void;
  onClose: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  // Focus the first reaction on open, arrows move through
  // reactions/actions, Escape/Tab close and return focus.
  const menuRef = useOverlayFocus(true, onClose, { mode: "menu" });

  const width = 272;
  const left = Math.max(8, Math.min(x - width / 2, window.innerWidth - width - 8));
  // Clamp by the menu's real estimated height (reaction row +
  // expanded emoji grid + actions) so long-pressing a bubble near
  // the bottom never pushes Delete off-screen.
  const estHeight = 52 + (expanded ? 196 : 0) + 8 + (header ? 34 : 0) + actions.length * 44 + 12;
  // Below the tap when the whole menu fits there; otherwise above
  // the tap, clamped so it never leaves the viewport.
  const top =
    y + 36 + estHeight <= window.innerHeight - 8
      ? y + 36
      : Math.max(
          8,
          Math.min(
            y - estHeight - 12,
            window.innerHeight - Math.min(estHeight, window.innerHeight - 16) - 8,
          ),
        );

  return (
    <div className="fixed inset-0 z-[95]" role="menu" aria-label="Message actions">
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        onClick={onClose}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
        className="dx-fade-in absolute inset-0 cursor-default bg-black/35"
      />
      <div
        ref={menuRef}
        className="dx-pop absolute"
        style={{ left, top, width, maxHeight: "calc(100dvh - 16px)", transformOrigin: `${x - left}px top` }}
      >
        <div className="flex items-center gap-0.5 rounded-full bg-white p-1.5 shadow-vk-over ring-1 ring-black/5 dark:bg-vk-dark-card">
          {REACTION_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              aria-label={`React ${emoji}`}
              aria-pressed={myReactions.has(emoji)}
              onClick={() => onReact(emoji)}
              className={`dx-hit dx-press flex h-9 w-9 items-center justify-center rounded-full text-[20px] leading-none hover:bg-vk-highlight dark:hover:bg-vk-dark-alt ${
                myReactions.has(emoji) ? "bg-vk-violet-soft dark:bg-vk-dark-alt" : ""
              }`}
            >
              <EmojiImg glyph={emoji} size={22} />
            </button>
          ))}
          <button
            type="button"
            aria-label={expanded ? "Fewer reactions" : "More reactions"}
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
            className="dx-hit dx-press flex h-9 w-9 items-center justify-center rounded-full text-vk-text-alt hover:bg-vk-highlight dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
          >
            <IconChevronDown className={`h-5 w-5 transition-transform duration-200 ${expanded ? "rotate-180" : "-rotate-90"}`} />
          </button>
        </div>
        {expanded && (
          <div className="dx-pop mt-2 grid grid-cols-8 gap-0.5 rounded-[24px] bg-white p-2 shadow-vk-over ring-1 ring-black/5 dark:bg-vk-dark-card">
            {EMOJI_LIST.map((emoji) => (
              <button
                key={emoji}
                type="button"
                aria-label={`React ${emoji}`}
                aria-pressed={myReactions.has(emoji)}
                onClick={() => onReact(emoji)}
                className={`dx-hit dx-press flex h-9 items-center justify-center rounded-full text-[19px] leading-none hover:bg-vk-highlight dark:hover:bg-vk-dark-alt ${
                  myReactions.has(emoji) ? "bg-vk-violet-soft dark:bg-vk-dark-alt" : ""
                }`}
              >
                <EmojiImg glyph={emoji} size={21} />
              </button>
            ))}
          </div>
        )}
        <div className="mt-2 max-h-[46dvh] overflow-y-auto rounded-[20px] bg-white p-1.5 shadow-vk-over ring-1 ring-black/5 dark:bg-vk-dark-card">
          {header && (
            <p className="flex items-center gap-1.5 px-3 pb-1 pt-2 text-[13px] font-medium text-vk-text-alt dark:text-vk-dark-muted">
              {header}
            </p>
          )}
          {actions.map((action, actionIdx) => (
            <div key={action.key}>
              {action.danger && actionIdx > 0 && (
                <div className="mx-2 my-1 border-t border-vk-divider dark:border-vk-dark-border" aria-hidden="true" />
              )}
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                action.onClick();
                onClose();
              }}
              className={`flex min-h-11 w-full items-center gap-3 rounded-[14px] px-3 text-left text-[15px] font-medium hover:bg-vk-highlight dark:hover:bg-vk-dark-alt ${
                action.danger
                  ? "text-vk-red dark:text-vk-error-light"
                  : "text-vk-text dark:text-vk-dark-text"
              }`}
            >
              <span className={action.danger ? "" : "text-vk-text-alt dark:text-vk-dark-muted"}>
                {action.icon}
              </span>
              {action.label}
            </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export const menuIcons = {
  reply: <IconReply className="h-5 w-5" />,
  copy: <IconCopy className="h-5 w-5" />,
  forward: <IconForward className="h-5 w-5" />,
  pin: <IconThumbtack className="h-5 w-5" />,
  translate: <IconTranslate className="h-5 w-5" />,
  edit: <IconEdit className="h-5 w-5" />,
  delete: <IconDelete className="h-5 w-5" />,
};

// --- Swipe to reply ------------------------------------------------------
// Drag a bubble right; past the threshold it springs back and opens
// the reply bar. Vertical scrolling is untouched (touch-action pan-y,
// horizontal intent required before engaging).

export function SwipeToReply({
  onReply,
  children,
}: {
  onReply: () => void;
  children: ReactNode;
}) {
  const [offset, setOffset] = useState(0);
  const drag = useRef<{ startX: number; startY: number; engaged: boolean } | null>(null);

  const onPointerDown = (e: ReactPointerEvent) => {
    if (e.pointerType === "mouse") return;
    drag.current = { startX: e.clientX, startY: e.clientY, engaged: false };
  };
  const onPointerMove = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.engaged) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) {
        drag.current = null;
        return;
      }
      if (dx > 14 && dx > Math.abs(dy)) d.engaged = true;
      else return;
    }
    setOffset(Math.max(0, Math.min(72, dx)));
  };
  const finish = () => {
    if (drag.current?.engaged && offset > 48) onReply();
    drag.current = null;
    setOffset(0);
  };

  return (
    <div className="relative" style={{ touchAction: "pan-y" }}>
      <span
        aria-hidden="true"
        className="absolute left-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-vk-violet text-white"
        style={{
          opacity: Math.min(1, offset / 48),
          transform: `translateY(-50%) scale(${0.6 + 0.4 * Math.min(1, offset / 48)})`,
        }}
      >
        <IconReply className="h-5 w-5" />
      </span>
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finish}
        onPointerCancel={finish}
        style={{
          transform: `translateX(${offset}px)`,
          transition: drag.current?.engaged ? "none" : "transform .25s cubic-bezier(.32,.72,0,1)",
        }}
      >
        {children}
      </div>
    </div>
  );
}

// --- Attach sheet --------------------------------------------------------
// Telegram's attach sheet (Martin, 2026-12-19): floating pill tabs
// Gallery / File / Location / Contact / Music. Permissions are asked
// on demand, exactly when a tab is opened: the browser prompt for
// location, the contact picker where the browser has one, and the
// native device picker for gallery/music (the web cannot read the
// whole phone gallery or music library; the user picks, and picks
// stay in the in-app library). Contact falls back to Dixlen chats.

type AttachTab = "gallery" | "file" | "location" | "contact" | "music";

interface DeviceContact { name?: string[]; tel?: string[]; email?: string[] }

export function AttachSheet({
  open,
  busy = false,
  mediaWarning,
  onClose,
  onSendImages,
  onSendFiles,
  onSendText,
}: {
  open: boolean;
  busy?: boolean;
  mediaWarning?: string;
  onClose: () => void;
  onSendImages: (files: File[], caption: string) => void;
  onSendFiles: (files: File[]) => void;
  onSendText: (text: string) => void;
}) {
  const [tab, setTab] = useState<AttachTab>("gallery");
  const [selected, setSelected] = useState<PickedMedia[]>([]);
  const [editing, setEditing] = useState<PickedMedia | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [caption, setCaption] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const musicInput = useRef<HTMLInputElement>(null);
  const [music, setMusic] = useState<File[]>([]);
  const [musicQuery, setMusicQuery] = useState("");
  const [playingIdx, setPlayingIdx] = useState<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [loc, setLoc] = useState<{ lat: number; lng: number; acc: number } | null>(null);
  const [locState, setLocState] = useState<"idle" | "asking" | "denied" | "error">("idle");
  const [liveUntil, setLiveUntil] = useState<number | null>(null);
  const liveWatch = useRef<number | null>(null);
  const liveTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const [contactQuery, setContactQuery] = useState("");
  const [chats, setChats] = useState<{ name: string; username: string }[]>([]);
  const [contactNote, setContactNote] = useState("");

  useEffect(() => {
    if (open) {
      setTab("gallery");
      setSelected([]);
      setEditing(null);
      setFiles([]);
      setCaption("");
      setLoc(null);
      setLocState("idle");
      setContactNote("");
    }
  }, [open]);

  const askLocation = () => {
    if (!("geolocation" in navigator)) { setLocState("error"); return; }
    setLocState("asking");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLoc({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy });
        setLocState("idle");
      },
      (e) => setLocState(e.code === e.PERMISSION_DENIED ? "denied" : "error"),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };

  const stopLive = () => {
    if (liveWatch.current !== null) navigator.geolocation.clearWatch(liveWatch.current);
    if (liveTimer.current) clearInterval(liveTimer.current);
    liveWatch.current = null;
    liveTimer.current = null;
    setLiveUntil(null);
  };

  const startLive = (minutes: number) => {
    if (!loc) return;
    const until = Date.now() + minutes * 60000;
    setLiveUntil(until);
    onSendText(`📍 Live location for ${minutes} min\nhttps://maps.google.com/?q=${loc.lat},${loc.lng}`);
    let latest = loc;
    liveWatch.current = navigator.geolocation.watchPosition(
      (p) => { latest = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }; },
      () => undefined,
      { enableHighAccuracy: true },
    );
    liveTimer.current = setInterval(() => {
      if (Date.now() >= until) { stopLive(); return; }
      onSendText(`📍 Live location update\nhttps://maps.google.com/?q=${latest.lat},${latest.lng}`);
    }, 120000);
    onClose();
  };

  const openTab = (t: AttachTab) => {
    setTab(t);
    if (t === "location" && !loc && locState === "idle") askLocation();
    if (t === "contact" && chats.length === 0) {
      realListConversations()
        .then((list) => setChats(list
          .filter((c) => c.other_username)
          .map((c) => ({ name: c.other_display_name || c.other_username!, username: c.other_username! }))))
        .catch(() => undefined);
    }
  };

  const pickDeviceContact = async () => {
    const nav = navigator as Navigator & {
      contacts?: { select: (props: string[], opts?: { multiple?: boolean }) => Promise<DeviceContact[]> };
    };
    if (!nav.contacts?.select) {
      setContactNote("This browser has no contact picker, so your Dixlen chats are shown below.");
      return;
    }
    try {
      const picked = await nav.contacts.select(["name", "tel", "email"], { multiple: false });
      const c = picked[0];
      if (!c) return;
      const lines = [c.name?.[0], c.tel?.[0], c.email?.[0]].filter(Boolean);
      if (lines.length) { onSendText(`👤 ${lines.join("\n")}`); onClose(); }
    } catch {
      setContactNote("Contact access was not given. Your Dixlen chats are shown below.");
    }
  };

  if (!open) return null;

  const tabs: { key: AttachTab; label: string; icon: ReactNode }[] = [
    { key: "gallery", label: "Gallery", icon: <IconGallery className="h-6 w-6" /> },
    { key: "file", label: "File", icon: <IconFileDoc className="h-6 w-6" /> },
    { key: "location", label: "Location", icon: <IconLocationPin className="h-6 w-6" /> },
    { key: "contact", label: "Contact", icon: <IconUser className="h-6 w-6" /> },
    { key: "music", label: "Music", icon: <IconMusic className="h-6 w-6" /> },
  ];

  const searchRow = (value: string, set: (v: string) => void, ph: string) => (
    <label className="mt-3 flex h-12 items-center gap-2 rounded-full bg-vk-highlight px-4 dark:bg-vk-dark-alt">
      <IconSearch className="h-5 w-5 shrink-0 text-vk-text-alt2 dark:text-vk-dark-muted2" />
      <input value={value} onChange={(e) => set(e.target.value)} placeholder={ph} aria-label={ph}
        className="min-w-0 flex-1 bg-transparent text-base text-vk-text outline-none placeholder:text-vk-text-alt2 dark:text-vk-dark-text dark:placeholder:text-vk-dark-muted2" />
    </label>
  );

  const shownChats = chats.filter((c) =>
    `${c.name} ${c.username}`.toLowerCase().includes(contactQuery.trim().toLowerCase()));
  const shownMusic = music.filter((f) => f.name.toLowerCase().includes(musicQuery.trim().toLowerCase()));

  return (
    <Sheet label="Attach" onClose={onClose}>
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold text-vk-text dark:text-vk-dark-text">Attach</h2>
        <button type="button" onClick={onClose} aria-label="Close attach" className="dx-icon-btn -mr-2">
          <IconX className="h-5 w-5" />
        </button>
      </div>

      {mediaWarning && tab === "gallery" && (
        <p role="note" className="mt-3 flex items-start gap-2 rounded-[16px] bg-amber-50 px-4 py-3 text-[13px] font-medium leading-5 text-amber-900 dark:bg-amber-950/50 dark:text-amber-100">
          <IconLockOff className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{mediaWarning}</span>
        </p>
      )}

      {tab === "gallery" && (
        <div className="mt-2">
          <MediaLibraryGrid accept="image/*,video/*" multiple maxSelection={10}
            selected={selected} onSelectedChange={setSelected} onEdit={setEditing} />
          {selected.length > 0 && (
            <div className="sticky bottom-[76px] z-10 mt-3 flex items-center gap-2 bg-white py-1 dark:bg-vk-dark-card">
              <input type="text" value={caption} onChange={(e) => setCaption(e.target.value)}
                placeholder="Add a caption…" aria-label="Media caption" maxLength={1000}
                className="h-12 min-w-0 flex-1 rounded-full bg-vk-highlight px-4 text-base text-vk-text outline-none placeholder:text-vk-text-alt2 dark:bg-vk-dark-alt dark:text-vk-dark-text dark:placeholder:text-vk-dark-muted2" />
              <button type="button" disabled={busy}
                onClick={() => onSendImages(selected.map((i) => i.file), caption.trim())}
                aria-label={`Send ${selected.length} item${selected.length === 1 ? "" : "s"}`}
                className="dx-press flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-vk-violet text-white disabled:opacity-60">
                <IconSend className="h-5 w-5" />
              </button>
            </div>
          )}
          {editing && (
            <ImageEditorSheet file={editing.file} aspects={POST_ASPECTS} initialAspect={null}
              onCancel={() => setEditing(null)}
              onDone={(file) => {
                setSelected((prev) => prev.map((item) =>
                  item.id === editing.id ? { ...item, file, url: URL.createObjectURL(file) } : item));
                setEditing(null);
              }} />
          )}
        </div>
      )}

      {tab === "file" && (
        <div className="mt-3 space-y-3">
          <div className="overflow-hidden rounded-[20px] bg-vk-highlight dark:bg-vk-dark-alt">
            <button type="button" onClick={() => fileInput.current?.click()}
              className="dx-press flex w-full items-center gap-3 px-4 py-3.5 text-left">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white"><IconFileDoc className="h-5 w-5" /></span>
              <span className="min-w-0">
                <span className="block text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">Internal Storage</span>
                <span className="block text-[13px] text-vk-text-alt dark:text-vk-dark-muted">Browse your file system</span>
              </span>
            </button>
            <button type="button" onClick={() => fileInput.current?.click()}
              className="dx-press flex w-full items-center gap-3 border-t border-vk-divider px-4 py-3.5 text-left dark:border-vk-dark-border">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-amber-500 text-white"><IconGallery className="h-5 w-5" /></span>
              <span className="min-w-0">
                <span className="block text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">Gallery</span>
                <span className="block text-[13px] text-vk-text-alt dark:text-vk-dark-muted">To send images without compression</span>
              </span>
            </button>
          </div>
          {files.length > 0 && (
            <>
              <p className="px-1 text-sm font-semibold text-vk-violet-ink dark:text-vk-cyan-light">Recent files</p>
              <ul className="divide-y divide-vk-divider dark:divide-vk-dark-border">
                {files.map((file, i) => (
                  <li key={`${file.name}-${i}`} className="flex items-center gap-3 py-2.5">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-vk-violet-soft text-vk-violet-ink dark:bg-vk-dark-alt dark:text-vk-cyan-light"><IconFileDoc className="h-5 w-5" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">{file.name}</span>
                      <span className="block text-xs text-vk-text-alt dark:text-vk-dark-muted">{fileSize(file.size)}</span>
                    </span>
                    <button type="button" aria-label={`Remove ${file.name}`}
                      onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))} className="dx-icon-btn shrink-0">
                      <IconX className="h-5 w-5" />
                    </button>
                  </li>
                ))}
              </ul>
              <button type="button" disabled={busy} onClick={() => onSendFiles(files)} className="dx-btn dx-btn-primary w-full">
                {busy ? "Uploading…" : `Send ${files.length} file${files.length === 1 ? "" : "s"}`}
              </button>
            </>
          )}
          <input ref={fileInput} type="file" multiple hidden aria-label="Choose files from your device"
            onChange={(e) => {
              if (e.target.files) setFiles((prev) => [...prev, ...Array.from(e.target.files!)]);
              e.target.value = "";
            }} />
        </div>
      )}

      {tab === "location" && (
        <div className="mt-3 space-y-3">
          <div className="flex h-44 items-center justify-center rounded-[20px] bg-vk-highlight text-center dark:bg-vk-dark-alt">
            {locState === "asking" ? (
              <p className="px-6 text-sm text-vk-text-alt dark:text-vk-dark-muted">Waiting for location permission…</p>
            ) : loc ? (
              <div className="px-6">
                <IconLocationPin className="mx-auto h-9 w-9 text-vk-violet-ink dark:text-vk-cyan-light" />
                <p className="mt-2 text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                  {loc.lat.toFixed(5)}, {loc.lng.toFixed(5)}
                </p>
                <p className="text-xs text-vk-text-alt dark:text-vk-dark-muted">Accurate to about {Math.round(loc.acc)} m</p>
              </div>
            ) : (
              <div className="px-6">
                <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
                  {locState === "denied"
                    ? "Location permission was not given. Allow it in the browser prompt or site settings, then try again."
                    : "Your location could not be read."}
                </p>
                <button type="button" onClick={askLocation} className="dx-btn dx-btn-primary mt-3">Try again</button>
              </div>
            )}
          </div>
          {loc && (
            <div className="overflow-hidden rounded-[20px] bg-vk-highlight dark:bg-vk-dark-alt">
              <button type="button"
                onClick={() => { onSendText(`📍 https://maps.google.com/?q=${loc.lat},${loc.lng}`); onClose(); }}
                className="dx-press flex w-full items-center gap-3 px-4 py-3.5 text-left">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-sky-500 text-white"><IconLocationPin className="h-5 w-5" /></span>
                <span>
                  <span className="block text-[15px] font-semibold text-sky-600 dark:text-sky-400">Send selected location</span>
                  <span className="block text-[13px] text-vk-text-alt dark:text-vk-dark-muted">{loc.lat.toFixed(5)}, {loc.lng.toFixed(5)}</span>
                </span>
              </button>
              {liveUntil ? (
                <button type="button" onClick={stopLive}
                  className="dx-press flex w-full items-center gap-3 border-t border-vk-divider px-4 py-3.5 text-left dark:border-vk-dark-border">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-red-500 text-white"><IconLocationPin className="h-5 w-5" /></span>
                  <span>
                    <span className="block text-[15px] font-semibold text-red-600 dark:text-red-400">Stop live location</span>
                    <span className="block text-[13px] text-vk-text-alt dark:text-vk-dark-muted">Sharing until {clockTime(liveUntil)}</span>
                  </span>
                </button>
              ) : (
                [15, 60, 480].map((m) => (
                  <button key={m} type="button" onClick={() => startLive(m)}
                    className="dx-press flex w-full items-center gap-3 border-t border-vk-divider px-4 py-3.5 text-left dark:border-vk-dark-border">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white"><IconLocationPin className="h-5 w-5" /></span>
                    <span>
                      <span className="block text-[15px] font-semibold text-emerald-600 dark:text-emerald-400">
                        Share My Live Location for {m === 480 ? "8 hours" : m === 60 ? "1 hour" : "15 minutes"}
                      </span>
                      <span className="block text-[13px] text-vk-text-alt dark:text-vk-dark-muted">Updated in real time as you move</span>
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {tab === "contact" && (
        <div className="mt-1">
          {searchRow(contactQuery, setContactQuery, "Search contacts")}
          <button type="button" onClick={() => void pickDeviceContact()}
            className="dx-press mt-3 flex w-full items-center gap-3 rounded-[20px] bg-vk-highlight px-4 py-3.5 text-left dark:bg-vk-dark-alt">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-vk-violet text-white"><IconUser className="h-5 w-5" /></span>
            <span>
              <span className="block text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">Choose from phone contacts</span>
              <span className="block text-[13px] text-vk-text-alt dark:text-vk-dark-muted">The browser asks permission first</span>
            </span>
          </button>
          {contactNote && <p className="mt-2 px-1 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">{contactNote}</p>}
          <p className="mt-4 px-1 text-sm font-semibold text-vk-violet-ink dark:text-vk-cyan-light">Your Dixlen chats</p>
          <ul className="mt-1 divide-y divide-vk-divider dark:divide-vk-dark-border">
            {shownChats.map((c) => (
              <li key={c.username}>
                <button type="button"
                  onClick={() => { onSendText(`👤 ${c.name}\n@${c.username}`); onClose(); }}
                  className="dx-press flex w-full items-center gap-3 py-2.5 text-left">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-vk-violet-soft text-base font-bold text-vk-violet-ink dark:bg-vk-dark-alt dark:text-vk-cyan-light">
                    {c.name.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">{c.name}</span>
                    <span className="block text-[13px] text-vk-text-alt dark:text-vk-dark-muted">@{c.username}</span>
                  </span>
                </button>
              </li>
            ))}
            {shownChats.length === 0 && (
              <li className="py-4 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">No Dixlen chats yet.</li>
            )}
          </ul>
        </div>
      )}

      {tab === "music" && (
        <div className="mt-1">
          {searchRow(musicQuery, setMusicQuery, "Search music")}
          <button type="button" onClick={() => musicInput.current?.click()}
            className="dx-press mt-3 flex w-full items-center gap-3 rounded-[20px] bg-vk-highlight px-4 py-3.5 text-left dark:bg-vk-dark-alt">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-vk-violet text-white"><IconMusic className="h-5 w-5" /></span>
            <span>
              <span className="block text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">Choose music from device</span>
              <span className="block text-[13px] text-vk-text-alt dark:text-vk-dark-muted">The browser picker opens; nothing uploads until you send</span>
            </span>
          </button>
          <ul className="mt-2 divide-y divide-vk-divider dark:divide-vk-dark-border">
            {shownMusic.map((f) => {
              const idx = music.indexOf(f);
              return (
                <li key={`${f.name}-${idx}`} className="flex items-center gap-3 py-2.5">
                  <button type="button" aria-label={playingIdx === idx ? `Pause ${f.name}` : `Play ${f.name}`}
                    onClick={() => {
                      if (playingIdx === idx) { audioRef.current?.pause(); setPlayingIdx(null); return; }
                      audioRef.current?.pause();
                      const a = new Audio(URL.createObjectURL(f));
                      audioRef.current = a;
                      void a.play();
                      a.onended = () => setPlayingIdx(null);
                      setPlayingIdx(idx);
                    }}
                    className="dx-press flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-vk-violet-soft text-vk-violet-ink dark:bg-vk-dark-alt dark:text-vk-cyan-light">
                    {playingIdx === idx ? <IconPause className="h-5 w-5" /> : <IconPlay className="h-5 w-5" />}
                  </button>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">
                      {f.name.replace(/\.[^.]+$/, "")}
                    </span>
                    <span className="block text-[13px] text-vk-text-alt dark:text-vk-dark-muted">{fileSize(f.size)}</span>
                  </span>
                  <button type="button" disabled={busy} onClick={() => onSendFiles([f])}
                    aria-label={`Send ${f.name}`}
                    className="dx-press flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-vk-violet text-white disabled:opacity-60">
                    <IconSend className="h-4 w-4" />
                  </button>
                </li>
              );
            })}
            {shownMusic.length === 0 && (
              <li className="py-4 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
                No music chosen yet.
              </li>
            )}
          </ul>
          <input ref={musicInput} type="file" accept="audio/*" multiple hidden aria-label="Choose music from your device"
            onChange={(e) => {
              if (e.target.files) setMusic((prev) => [...prev, ...Array.from(e.target.files!)]);
              e.target.value = "";
            }} />
        </div>
      )}

      <div className="sticky bottom-0 z-10 mt-4 flex gap-1 rounded-full bg-white/95 p-1.5 shadow-[0_-4px_24px_rgba(0,0,0,0.12)] backdrop-blur dark:bg-vk-dark-card/95"
        role="tablist" aria-label="Attach type">
        {tabs.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key}
            onClick={() => openTab(t.key)}
            className={`dx-press flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-1 py-1.5 text-[11px] font-semibold ${
              tab === t.key
                ? "bg-vk-violet-soft text-vk-violet-ink dark:bg-vk-dark-alt dark:text-vk-cyan-light"
                : "text-vk-text-alt dark:text-vk-dark-muted"
            }`}>
            {t.icon}
            <span className="max-w-full truncate">{t.label}</span>
          </button>
        ))}
      </div>
    </Sheet>
  );
}

// --- Forward picker ------------------------------------------------------

export interface ForwardTarget {
  id: string;
  title: string;
  subtitle?: string;
  avatar: ReactNode;
}

export function ForwardPicker({
  open,
  targets,
  onPick,
  onClose,
}: {
  open: boolean;
  targets: ForwardTarget[];
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (open) setQuery("");
  }, [open ]);
  if (!open) return null;
  const q = query.trim().toLowerCase();
  const visible = q
    ? targets.filter((t) => t.title.toLowerCase().includes(q))
    : targets;
  return (
    <Sheet label="Forward to" onClose={onClose}>
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold text-vk-text dark:text-vk-dark-text">Forward to…</h2>
        <button type="button" onClick={onClose} aria-label="Close forward picker" className="dx-icon-btn -mr-2">
          <IconX className="h-5 w-5" />
        </button>
      </div>
      <div className="mt-3 flex h-12 items-center gap-2 rounded-full bg-vk-highlight pl-4 pr-2 focus-within:bg-white dark:bg-vk-dark-alt dark:focus-within:bg-vk-dark-card">
        <IconSearch className="h-5 w-5 shrink-0 text-vk-text-alt2 dark:text-vk-dark-muted" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search chats"
          aria-label="Search chats to forward to"
          className="min-w-0 flex-1 bg-transparent text-base text-vk-text outline-none placeholder:text-vk-text-alt2 dark:text-vk-dark-text dark:placeholder:text-vk-dark-muted2 [&::-webkit-search-cancel-button]:hidden"
        />
      </div>
      {visible.length === 0 ? (
        <p className="py-8 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
          No chats match “{query}”.
        </p>
      ) : (
        <ul className="mt-2">
          {visible.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => onPick(t.id)}
                className="dx-press flex w-full items-center gap-3 rounded-[16px] px-2 py-2.5 text-left hover:bg-vk-highlight dark:hover:bg-vk-dark-alt"
              >
                {t.avatar}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">
                    {t.title}
                  </span>
                  {t.subtitle && (
                    <span className="block truncate text-sm text-vk-text-alt dark:text-vk-dark-muted">
                      {t.subtitle}
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}

// --- Linkified message text --------------------------------------------
// URLs and @mentions inside bubbles are tappable. Dixlen profile
// links (dixlen.com/@name, .../u/name, the GitHub Pages demo host,
// or same-origin) navigate in-app via <Link>; everything else opens
// a new tab with rel="noopener noreferrer". Mentions and /@name
// links go to /u/?username=name, the exported profile route (the
// /@name form itself is served by the 404 redirect trick, which a
// client-side <Link> would bypass into a prerender miss).
// Reply quotes, forwarded labels and copy stay plain text: quotes
// are <button>s (a nested <a> would be invalid) and copy reads the
// raw body. Clicks stopPropagation so bubble gestures (long-press
// menu, double-tap heart, swipe-to-reply) do not also fire.

const LINK_TOKEN_RE =
  /(https?:\/\/[^\s<>"')\]]+|www\.[^\s<>"')\]]+|(?:[a-z0-9-]+\.)+(?:com|ir|io|net|org|dev|app|me)(?:\/[^\s<>"')\]]*)?|@[a-zA-Z0-9_]{2,30})/gi;

const DIXLEN_HOSTS = new Set([
  "dixlen.com",
  "www.dixlen.com",
  "mrtinmlr.github.io",
]);

/** In-app path for a Dixlen URL, or null when it is external. */
function internalPath(href: string): string | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  const sameOrigin =
    typeof window !== "undefined" && url.hostname === window.location.hostname;
  if (!sameOrigin && !DIXLEN_HOSTS.has(url.hostname)) return null;
  let path = url.pathname.replace(/^\/Dixlen(?=\/|$)/, "") || "/";
  const profile = path.match(/^\/@([a-zA-Z0-9_]{2,30})\/?$/);
  if (profile) path = `/u/?username=${profile[1].toLowerCase()}`;
  return `${path}${url.search}${url.hash}`;
}

export function LinkifiedText({
  text,
  mine = false,
}: {
  text: string;
  /** Own (violet) bubble: white underlined links. Peer: violet/cyan. */
  mine?: boolean;
}) {
  const linkClass = mine
    ? "font-medium text-white underline decoration-white/70 underline-offset-2 [overflow-wrap:anywhere]"
    : "font-medium text-vk-violet-ink underline decoration-vk-violet/50 underline-offset-2 [overflow-wrap:anywhere] dark:text-vk-cyan-light dark:decoration-vk-cyan-light/50";
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(LINK_TOKEN_RE)) {
    const raw = match[0];
    const at = match.index ?? 0;
    // Trailing sentence punctuation is not part of the link.
    const token = raw.replace(/[.,!?;:]+$/, "");
    const before = at > 0 ? text[at - 1] : "";
    const isMention = token.startsWith("@");
    // Not a mention/domain when glued to a word or an email's @.
    if (/[a-zA-Z0-9_.@]/.test(before)) continue;
    if (at > last) parts.push(<EmojiText key={`t${at}`} text={text.slice(last, at)} />);
    if (isMention) {
      const username = token.slice(1);
      parts.push(
        <Link
          key={at}
          href={`/u/?username=${username.toLowerCase()}`}
          className={linkClass}
          draggable={false}
          onClick={(e) => e.stopPropagation()}
        >
          {token}
        </Link>,
      );
    } else {
      const href = /^https?:\/\//i.test(token) ? token : `https://${token}`;
      const internal = internalPath(href);
      parts.push(
        internal ? (
          <Link
            key={at}
            href={internal}
            className={linkClass}
            draggable={false}
            onClick={(e) => e.stopPropagation()}
          >
            {token}
          </Link>
        ) : (
          <a
            key={at}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className={linkClass}
            draggable={false}
            onClick={(e) => e.stopPropagation()}
          >
            {token}
          </a>
        ),
      );
    }
    last = at + token.length;
  }
  if (parts.length === 0) return <EmojiText text={text} />;
  if (last < text.length) parts.push(<EmojiText key="tail" text={text.slice(last)} />);
  return <>{parts}</>;
}

// --- Voice messages & shared-post cards --------------------------------

/** Play/pause + progress + duration bubble for kind:"voice". */
export function VoiceBubble({
  src,
  durationSeconds,
  mine,
  timeRow,
}: {
  src: string;
  durationSeconds: number | null | undefined;
  mine: boolean;
  timeRow?: ReactNode;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [knownDuration, setKnownDuration] = useState(durationSeconds ?? 0);
  const [speed, setSpeed] = useState(1);
  const total = knownDuration || durationSeconds || 0;
  const shown = playing || progress > 0 ? progress * total : total;
  const toggle = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) void audio.play().catch(() => setPlaying(false));
    else audio.pause();
  };
  return (
    <div
      className={`flex min-w-56 items-center gap-2.5 rounded-[16px] px-[11px] py-2 shadow-sm ${
        mine
          ? "rounded-br-[5px] bg-vk-violet text-white"
          : "rounded-bl-[5px] bg-white text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"
      }`}
    >
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? "Pause voice message" : "Play voice message"}
        className={`dx-press flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
          mine ? "bg-white/20 text-white" : "bg-vk-violet text-white"
        }`}
      >
        {playing ? <IconPause className="h-5 w-5" /> : <IconPlay className="ml-0.5 h-5 w-5" />}
      </button>
      <span className="min-w-0 flex-1">
        <span
          className="flex h-8 cursor-pointer items-center gap-[2.5px]"
          role="slider"
          aria-label="Voice message progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
          tabIndex={0}
          onClick={(e) => {
            const audio = audioRef.current;
            if (!audio || !total) return;
            const r = e.currentTarget.getBoundingClientRect();
            audio.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * total;
          }}
          onKeyDown={(e) => {
            const audio = audioRef.current;
            if (!audio || !total) return;
            if (e.key === "ArrowRight") audio.currentTime = Math.min(total, audio.currentTime + 5);
            if (e.key === "ArrowLeft") audio.currentTime = Math.max(0, audio.currentTime - 5);
          }}
        >
          {Array.from({ length: 28 }, (_, i) => {
            const h = 6 + Math.abs(Math.sin((i + 1) * (src.length % 7 + 2) * 1.7)) * 20;
            const played = i / 28 <= progress;
            return (
              <span
                key={i}
                aria-hidden="true"
                className={`w-[3px] shrink-0 rounded-full ${
                  played
                    ? mine ? "bg-white" : "bg-vk-violet"
                    : mine ? "bg-white/35" : "bg-vk-text-alt2/40 dark:bg-vk-dark-muted2/40"
                }`}
                style={{ height: `${Math.round(h)}px` }}
              />
            );
          })}
        </span>
        <span
          className={`mt-1.5 flex items-center justify-between text-xs font-medium ${
            mine ? "text-white" : "text-vk-text-alt dark:text-vk-dark-muted"
          }`}
        >
          <span>{formatVoiceDuration(shown)}</span><button type="button" aria-label="Voice playback speed" className="dx-hit min-h-8 rounded-full px-2 font-bold" onClick={() => { const next = speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1; setSpeed(next); if (audioRef.current) audioRef.current.playbackRate = next; }}>{speed}×</button>
          {timeRow}
        </span>
      </span>
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setProgress(0);
        }}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setKnownDuration(d);
        }}
        onTimeUpdate={(e) => {
          const audio = e.currentTarget;
          if (audio.duration > 0) setProgress(audio.currentTime / audio.duration);
        }}
        className="hidden"
      />
    </div>
  );
}

/** Recording bar that replaces the composer while the mic is live. */
export function VoiceRecordingBar({
  seconds,
  sending,
  onCancel,
  onSend,
}: {
  seconds: number;
  sending: boolean;
  onCancel: () => void;
  onSend: () => void;
}) {
  return (
    <div
      className="dx-pop flex items-center gap-2 rounded-[28px] border border-vk-border bg-white py-1 pl-3 pr-1.5 shadow-sm dark:border-vk-dark-border dark:bg-vk-dark-card"
      role="status"
      aria-label={`Recording voice message, ${formatVoiceDuration(seconds)}`}
    >
      <span className="dx-typing-dot h-3 w-3 shrink-0 rounded-full bg-vk-red" aria-hidden="true" />
      <span className="min-w-12 text-[15px] font-semibold tabular-nums text-vk-text dark:text-vk-dark-text">
        {formatVoiceDuration(seconds)}
      </span>
      <span className="min-w-0 flex-1 truncate text-sm text-vk-text-alt dark:text-vk-dark-muted">
        Recording…
      </span>
      <button
        type="button"
        onClick={onCancel}
        disabled={sending}
        className="dx-hit dx-press flex h-10 items-center rounded-full px-3 text-[15px] font-semibold text-vk-red dark:text-vk-error-light disabled:opacity-50"
      >
        Cancel
      </button>
      <button
        type="button"
        onClick={onSend}
        disabled={sending}
        aria-label="Send voice message"
        className="dx-hit dx-press flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-vk-violet text-white disabled:opacity-50"
      >
        <IconSend className="h-5 w-5" />
      </button>
    </div>
  );
}

/**
 * IG-style shared-post card for kind:"post_share": 9:16-ish
 * thumbnail, author overlay, play icon, tap opens the reel.
 */
export function PostShareCard({
  postId,
  caption,
  mediaUrl,
  mediaType,
  authorUsername,
  authorName,
  authorAvatarUrl,
  timeRow,
}: {
  postId: string;
  caption?: string | null;
  mediaUrl?: string | null;
  mediaType?: string | null;
  authorUsername?: string | null;
  authorName?: string | null;
  authorAvatarUrl?: string | null;
  timeRow?: ReactNode;
}) {
  // A reel's media_url is the video file itself, not a poster: an
  // <img> would show a broken-image tile, so render the first frame
  // with a muted inline <video> instead (tap still opens Reels).
  const isVideo =
    Boolean(mediaUrl) &&
    (mediaType?.startsWith("video/") ||
      /\.(mp4|webm|mov)(?:[?#]|$)/i.test(mediaUrl ?? ""));
  return (
    <Link
      href={`/reels?id=${encodeURIComponent(postId)}`}
      aria-label={`Shared post${authorUsername ? ` by @${authorUsername}` : ""}. Open in Reels`}
      className="dx-press relative block w-52 overflow-hidden rounded-[20px] bg-neutral-900 shadow-sm"
    >
      <span className="relative block aspect-[9/13] w-full">
        {mediaUrl && isVideo ? (
          <SafeVideo
            src={mediaUrl}
            label={`Shared post${authorUsername ? ` by @${authorUsername}` : ""}${caption ? `: ${caption}` : ""}`}
            caption={caption ?? undefined}
            compact
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : mediaUrl ? (
          <SafeImage
            src={mediaUrl}
            alt={`Shared post${authorUsername ? ` by @${authorUsername}` : ""}${caption ? `: ${caption}` : ""}`}
            caption={caption ?? undefined}
            compact
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <span
            className="absolute inset-0 flex items-center justify-center px-4 text-center text-sm font-semibold text-white/85"
            style={{ background: "linear-gradient(160deg,#615dfa,#312e81)" }}
          >
            {caption || "Shared post"}
          </span>
        )}
        <span className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/35" aria-hidden="true" />
        <span className="absolute left-2.5 top-2.5 flex max-w-[calc(100%-1.25rem)] items-center gap-2">
          {authorAvatarUrl ? (
            <img
              src={authorAvatarUrl}
              alt=""
              aria-hidden="true"
              className="h-8 w-8 shrink-0 rounded-full object-cover ring-2 ring-white/70"
            />
          ) : (
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-vk-violet text-xs font-bold text-white ring-2 ring-white/70" aria-hidden="true">
              {(authorName || authorUsername || "?").charAt(0).toUpperCase()}
            </span>
          )}
          <span className="min-w-0 truncate text-sm font-bold text-white">
            {authorUsername ? `@${authorUsername}` : authorName || "Dixlen"}
          </span>
        </span>
        <span className="pointer-events-none absolute left-1/2 top-1/2 flex h-14 w-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm" aria-hidden="true">
          <IconPlay className="ml-1 h-7 w-7" />
        </span>
        <span className="absolute inset-x-3 bottom-2.5 flex items-end justify-between gap-2">
          <span className="line-clamp-2 min-w-0 flex-1 text-[13px] font-medium leading-5 text-white">
            {caption || ""}
          </span>
          {timeRow && <span className="shrink-0 text-white [&_span]:text-white">{timeRow}</span>}
        </span>
      </span>
    </Link>
  );
}

/**
 * Story-reply card for kind:"story_reply": the story preview the
 * reply was sent against (live summary, or the send-time snapshot
 * after the story expired), labelled honestly once it is gone.
 * Not a link -- an expired story has nowhere to open.
 */
export function StoryReplyCard({
  label,
  caption,
  mediaUrl,
  mediaType,
  authorUsername,
  authorAvatarUrl,
  expired,
}: {
  label: string;
  caption?: string | null;
  mediaUrl?: string | null;
  mediaType?: string | null;
  authorUsername?: string | null;
  authorAvatarUrl?: string | null;
  expired?: boolean;
}) {
  const isVideo =
    Boolean(mediaUrl) &&
    (mediaType?.startsWith("video/") ||
      /\.(mp4|webm|mov)(?:[?#]|$)/i.test(mediaUrl ?? ""));
  return (
    <div className="w-44 max-w-full">
      <p className="mb-1.5 text-xs font-semibold text-vk-text-alt dark:text-vk-dark-muted">
        {label}
      </p>
      <div
        className="relative block overflow-hidden rounded-[18px] bg-neutral-900 shadow-sm"
        role="img"
        aria-label={`${label}${expired ? ". Story expired" : ""}`}
      >
        <span className="relative block aspect-[9/13] w-full">
          {mediaUrl && isVideo ? (
            <SafeVideo
              src={mediaUrl}
              label={`${label}${authorUsername ? `, story by @${authorUsername}` : ""}${caption ? `: ${caption}` : ""}`}
              caption={caption ?? undefined}
              compact
              className={`absolute inset-0 h-full w-full object-cover ${expired ? "opacity-60" : ""}`}
            />
          ) : mediaUrl ? (
            <SafeImage
              src={mediaUrl}
              alt={`${label}${authorUsername ? `, story by @${authorUsername}` : ""}${caption ? `: ${caption}` : ""}`}
              caption={caption ?? undefined}
              compact
              className={`absolute inset-0 h-full w-full object-cover ${expired ? "opacity-60" : ""}`}
            />
          ) : (
            <span
              className="absolute inset-0 flex items-center justify-center px-4 text-center text-sm font-semibold text-white/85"
              style={{ background: "linear-gradient(160deg,#615dfa,#312e81)" }}
            >
              {caption || "Story"}
            </span>
          )}
          <span className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/35" aria-hidden="true" />
          <span className="absolute left-2.5 top-2.5 flex max-w-[calc(100%-1.25rem)] items-center gap-2">
            {authorAvatarUrl ? (
              <img
                src={authorAvatarUrl}
                alt=""
                aria-hidden="true"
                className="h-7 w-7 shrink-0 rounded-full object-cover ring-2 ring-white/70"
              />
            ) : (
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-vk-violet text-[11px] font-bold text-white ring-2 ring-white/70" aria-hidden="true">
                {(authorUsername || "?").charAt(0).toUpperCase()}
              </span>
            )}
            <span className="min-w-0 truncate text-[13px] font-bold text-white">
              {authorUsername ? `@${authorUsername}` : "Story"}
            </span>
          </span>
          <span className="absolute inset-x-3 bottom-2.5 flex flex-col gap-1">
            {expired && (
              <span className="w-fit rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-bold text-white">
                Story expired
              </span>
            )}
            {caption && mediaUrl ? (
              <span className="line-clamp-2 text-[13px] font-medium leading-5 text-white">
                {caption}
              </span>
            ) : null}
          </span>
        </span>
      </div>
    </div>
  );
}

// --- Legacy text shares -------------------------------------------------
// Before kind:"post_share" existed, the reels share sheet sent a
// plain text message:
//   Shared a reel by @author
//   <caption>
//   https://<host>/reels/?id=<uuid>
// Those messages (and a bare pasted reels link) render as the same
// PostShareCard as a native share. Only that exact shape qualifies —
// a reels URL inside an ordinary sentence stays linkified text, so
// nobody's words are swallowed by a card. The plaintext fed in here
// is whatever the thread already displays (decrypted when enc), so
// E2E rendering, copy and reply quotes keep reading the raw body.

export interface LegacyReelShare {
  postId: string;
  authorUsername: string | null;
  caption: string | null;
  url: string;
}

const UUID_RE =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/** Post id when `token` is a Dixlen reels URL, else null. */
function reelsUrlPostId(token: string): string | null {
  const cleaned = token.replace(/[.,!?;:]+$/, "");
  let url: URL;
  let relative = false;
  try {
    if (cleaned.startsWith("/")) {
      relative = true;
      url = new URL(cleaned, "https://dixlen.com");
    } else {
      url = new URL(
        /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`,
      );
    }
  } catch {
    return null;
  }
  if (!relative) {
    const sameOrigin =
      typeof window !== "undefined" &&
      url.hostname === window.location.hostname;
    if (!sameOrigin && !DIXLEN_HOSTS.has(url.hostname)) return null;
  }
  // /reels, /reels/, and the GitHub Pages /Dixlen/reels/ form.
  if (!/(?:^|\/)reels\/?$/.test(url.pathname)) return null;
  const id = url.searchParams.get("id") ?? "";
  return UUID_RE.test(id) ? id : null;
}

export function parseLegacyReelShare(
  text: string | null | undefined,
): LegacyReelShare | null {
  if (!text) return null;
  const lines = text.trim().split(/\r?\n/);
  const last = lines[lines.length - 1]?.trim() ?? "";
  if (!last || /\s/.test(last)) return null;
  const postId = reelsUrlPostId(last);
  if (!postId) return null;
  if (lines.length === 1)
    return { postId, authorUsername: null, caption: null, url: last };
  const head = lines[0].trim().match(/^Shared a (?:reel|post) by @([A-Za-z0-9_]{2,30})$/);
  if (!head) return null;
  const caption = lines.slice(1, -1).join("\n").trim();
  return {
    postId,
    authorUsername: head[1],
    caption: caption || null,
    url: last,
  };
}

function normalizePostSummary(
  value: unknown,
  postId: string,
): RealPostSummary | null {
  if (!value || typeof value !== "object") return null;
  const post = value as RealPostSummary;
  if (post.id !== postId) return null;
  return {
    id: post.id,
    caption: typeof post.caption === "string" ? post.caption : null,
    media_key: post.media_key ?? null,
    media_url: post.media_url ?? null,
    media_type: post.media_type ?? null,
    author: post.author
      ? {
          id: post.author.id,
          username: post.author.username,
          display_name: post.author.display_name ?? null,
          avatar_url: post.author.avatar_url ?? null,
        }
      : null,
  };
}

// One in-flight/resolved fetch per post id for the whole session, so
// a thread full of shares of the same reel fetches once. Failures
// are evicted so a later mount can retry; the explore list itself is
// likewise fetched once and shared between different post ids.
const legacyPostCache = new Map<string, Promise<RealPostSummary | null>>();
let exploreListCache: Promise<RealPostSummary[]> | null = null;

function explorePosts(): Promise<RealPostSummary[]> {
  if (!exploreListCache) {
    exploreListCache = listRealPosts({ limit: 60 })
      .then((posts) =>
        posts
          .map((post) => normalizePostSummary(post, post.id))
          .filter((post): post is RealPostSummary => post !== null),
      )
      .catch((err) => {
        exploreListCache = null;
        throw err;
      });
  }
  return exploreListCache;
}

async function fetchLegacyPost(
  postId: string,
): Promise<RealPostSummary | null> {
  const token = getRealToken();
  let res: Response;
  try {
    res = await fetchWithRealAuth(`${REAL_API_URL}/posts/${encodeURIComponent(postId)}`, {
      headers: {
        Accept: "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
  } catch {
    return null;
  }
  if (res.ok) {
    const data = (await res.json().catch(() => null)) as {
      post?: unknown;
    } | null;
    return normalizePostSummary(data?.post ?? data, postId);
  }
  // GET /posts/:id is landing in parallel; until it (or for a post
  // it cannot see) fall back to the explore list the search page
  // already uses, and find the post there.
  if (res.status === 404 || res.status === 405) {
    const posts = await explorePosts().catch(() => []);
    return posts.find((post) => post.id === postId) ?? null;
  }
  return null;
}

function legacyPost(postId: string): Promise<RealPostSummary | null> {
  let cached = legacyPostCache.get(postId);
  if (!cached) {
    cached = fetchLegacyPost(postId).then((post) => {
      if (!post) legacyPostCache.delete(postId);
      return post;
    });
    legacyPostCache.set(postId, cached);
  }
  return cached;
}

/**
 * Legacy text share as a PostShareCard. While the post loads, the
 * card already shows the author/caption parsed from the text; if
 * the post cannot be fetched (deleted, offline), `fallback` — the
 * original linkified text bubble — renders instead.
 */
export function LegacyPostShare({
  share,
  fallback,
  timeRow,
}: {
  share: LegacyReelShare;
  fallback: ReactNode;
  timeRow?: ReactNode;
}) {
  const [post, setPost] = useState<RealPostSummary | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setPost(null);
    setFailed(false);
    legacyPost(share.postId)
      .then((found) => {
        if (cancelled) return;
        if (found) setPost(found);
        else setFailed(true);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [share.postId]);
  if (failed) return <>{fallback}</>;
  return (
    <PostShareCard
      postId={share.postId}
      caption={share.caption || post?.caption || null}
      mediaUrl={
        post?.media_url
          ? realAvatarUrl(post.media_url)
          : post?.media_key
            ? `${REAL_API_URL}/media/${post.media_key}`
            : null
      }
      mediaType={post?.media_type}
      authorUsername={post?.author?.username || share.authorUsername}
      authorName={post?.author?.display_name}
      authorAvatarUrl={realAvatarUrl(post?.author?.avatar_url)}
      timeRow={timeRow}
    />
  );
}
