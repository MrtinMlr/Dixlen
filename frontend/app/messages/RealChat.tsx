"use client";

// Real-account messages, Telegram-exact: pill header, pinned bar,
// wallpaper, grouped bubbles with ticks/reactions/reply quotes,
// sticker/image/file messages, emoji+sticker panels, the Telegram
// attach sheet, long-press context menu, swipe-to-reply, forward
// picker, channel mute bar and bot system notes. Everything here is
// wired to the Cloudflare backend (lib/real-api.ts); the only
// device-local bits are the wallpaper choice and drafts. "Hide for
// me" is server-side now (lib/group-api.ts), so it follows the
// account across devices. Shared UI pieces live in ChatBits.tsx.

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Avatar } from "../../components/Avatar";
import {
  IconArchive,
  IconChat,
  IconCheck,
  IconChevronDown,
  IconCompose,
  IconDots,
  IconIgBookmark,
  IconDelete,
  IconImage,
  IconMute,
  IconSettings,
  IconSearch,
  IconThumbtack,
  IconUsers,
  IconVolume,
  IconX,
} from "../../components/icons";
import { EmojiImg } from "../../components/EmojiGlyph";
import { NewMessageSheet } from "@/components/NewMessageSheet";
import { NotesRow } from "../../components/Notes";
import {
  parseSticker,
  stickerPreview,
} from "../../components/StickerPanel";
import { assetUrl } from "../../lib/asset";
import {
  UNDECRYPTABLE,
  acceptPeerKey,
  decryptText,
  dmKeyFor,
  encryptText,
  ensurePublicKeyUploaded,
  replacePublicKey,
  type DmKey,
} from "../../lib/chat-crypto";
import { botForUsername } from "../../lib/bots";
import { gifLabel, resolveGifUrl } from "../../lib/chat-gifs";
import {
  GifBotBanner,
  GifBotProgressCard,
  GifBotResultActions,
} from "../../components/GifBotPanel";
import { BotAvatar } from "../../lib/bot-avatar";
import {
  GIF_BOT_USERNAME,
  GifBotCancelled,
  GifBotError,
  convertVideoFileToGif,
  isGifBotMediaName,
  isGifBotUsername,
  isVideoFile,
  type GifBotProgress,
  type GifBotResult,
} from "../../lib/gif-bot";
import { createDm } from "../../lib/social-api";
import { StickerBotBanner, StickerResultActions } from "../../components/StickerBotPanel";
import { STICKER_BOT_USERNAME, StickerBotError, convertPhotoToSticker, isStickerBotUsername, stickerIdForKey } from "../../lib/sticker-bot";
import {
  MAX_VOICE_SECONDS,
  VoiceRecorder,
  formatVoiceDuration,
} from "../../lib/chat-voice";
import { useAuth } from "../../lib/auth";
import {
  useReauthPrompt,
  withReauthRetry,
} from "../../components/ReauthDialog";
import { getLocalPrefs, useLocalPrefs } from "../../lib/local-prefs";
import { useOverlayFocus } from "../../lib/use-overlay-focus";
import {
  RealApiError,
  connectConversation,
  newClientId,
  realClearHistory,
  realDeleteChat,
  realEditMessage,
  realForwardMessage,
  realHistoryPage,
  realListConversations,
  realMarkRead,
  realMediaUrl,
  realAvatarUrl,
  peekStaleCache,
  realMuteConversation,
  realPinMessage,
  realSetConversationTheme,
  saveGif,
  getStickerPack,
  installStickerPack,
  realSend,
  realToggleReaction,
  realUploadMedia,
  type RealConversation,
  type RealConversationInfo,
  type RealMessage,
  type RealSocket,
} from "../../lib/real-api";
import { hideMessageForMe } from "../../lib/group-api";
import {
  AttachSheet,
  ChatEmojiPanel,
  ConfirmDialog,
  ForwardPicker,
  IconDownload,
  IconFileDoc,
  LegacyPostShare,
  TelegramComposer,
  LinkifiedText,
  parseLegacyReelShare,
  MessageContextMenu,
  PinnedBar,
  PostShareCard,
  StoryReplyCard,
  StickyDateDivider,
  SwipeToReply,
  ThemePickerSheet,
  Ticks,
  TypingBubble,
  VoiceBubble,
  VoiceRecordingBar,
  WallpaperLayer,
  clockTime,
  dayLabel,
  fileSize,
  lastSeenLabel,
  listTime,
  menuIcons,
  tsOf,
  useThreadViewportStyle,
  useWallpaper,
  type ContextMenuAction,
  type ForwardTarget,
} from "./ChatBits";
import {
  ChatProfileSheet,
  GroupCreateSheet,
  HeartBurst,
  NotifyPrompt,
  extractLinks,
  notifyIncoming,
  reportUser,
  setConversationNickname,
  setDisappearing,
  toggleBlockUser,
  useDoubleTapHeart,
  useGroupHandoff,
  writeGroupHandoff,
  type ChatSharedLink,
  type ChatSharedMedia,
  type ChatSharedRepost,
} from "./ChatProfile";

function threadHref(c: {
  conversation_id: string;
  kind?: string | null;
  title?: string | null;
  other_username?: string | null;
  other_display_name?: string | null;
}) {
  const params = new URLSearchParams({ id: c.conversation_id });
  if (c.other_username) params.set("u", c.other_username);
  if (c.other_display_name) params.set("n", c.other_display_name);
  if (c.kind && c.kind !== "dm") params.set("k", c.kind);
  if (c.title) params.set("t", c.title);
  return `/messages/thread?${params}`;
}

function errorText(err: unknown, fallback: string): string {
  return err instanceof RealApiError ? err.message : fallback;
}

type NicknameMap = Record<string, string> | null | undefined;

function nicknameOf(
  nicknames: NicknameMap,
  username: string | null | undefined,
): string {
  if (!nicknames || !username) return "";
  const value = nicknames[username];
  return typeof value === "string" ? value.trim() : "";
}

function conversationTitle(c: RealConversation): string {
  if (c.kind === "saved") return "Saved Messages";
  if (c.kind === "group" || c.kind === "channel") return c.title || "Untitled";
  const nickname = nicknameOf(
    (c as { nicknames?: NicknameMap }).nicknames,
    c.other_username,
  );
  return nickname || c.other_display_name || c.other_username || "Conversation";
}

function messagePreview(
  m: RealMessage | null | undefined,
  decrypted?: Record<string, string>,
): string {
  if (!m) return "";
  if (m.deleted_at) return "Message deleted";
  const decryptedBody = decrypted?.[m.id];
  const body = m.enc
    ? decryptedBody === UNDECRYPTABLE
      ? "Message unavailable on this device"
      : (decryptedBody ?? "Decrypting…")
    : m.body;
  switch (m.kind) {
    case "sticker":
      return stickerPreview(m.sticker_id);
    case "image":
      return body && !m.enc ? `Photo · ${body}` : m.enc && decrypted?.[m.id] ? `Photo · ${body}` : "Photo";
    case "file":
      if (m.media_mime?.startsWith("video/")) return body ? `Video · ${body}` : "Video";
      return m.media_name || "File";
    case "gif":
      return gifLabel(m.media_url);
    case "voice":
      return `🎤 Voice message${m.duration ? ` · ${formatVoiceDuration(m.duration)}` : ""}`;
    case "post_share":
      return "Shared post";
    case "story_reply":
      return body ? `Story reply: ${body}` : "Story reply";
    case "note_reply":
      return body ? `Note reply: ${body}` : "Note reply";
    default:
      // Legacy text share (pre-post_share reels link): preview as
      // the card it renders as, not the raw multi-line link text.
      return parseLegacyReelShare(body) ? "Shared post" : (body ?? "");
  }
}

function listPreview(c: RealConversation): string {
  if (c.last_enc) return "Message";
  switch (c.last_kind) {
    case "sticker":
      return "Sticker";
    case "image":
      return c.last_body ? `Photo · ${c.last_body}` : "Photo";
    case "file":
      return c.last_body || "File";
    case "gif":
      return "GIF";
    case "voice":
      return "🎤 Voice message";
    case "post_share":
      return "Shared post";
    case "story_reply":
      // Backend last_body already reads "Story reply: <text>".
      return c.last_body || "Story reply";
    case "note_reply":
      return c.last_body || "Note reply";
    default:
      return parseLegacyReelShare(c.last_body)
        ? "Shared post"
        : (c.last_body ?? "Say hello");
  }
}

/** Detail of the dixlen:conversation-avatar window event. */
function conversationAvatarDetail(event: Event): {
  conversation_id?: string;
  avatar_url?: string | null;
} | undefined {
  return (
    event as CustomEvent<{
      conversation_id?: string;
      avatar_url?: string | null;
    }>
  ).detail;
}

/**
 * Group/channel disc: the conversation photo when avatar_url is set,
 * the initial otherwise, with the kind badge kept on top either way
 * (badgeClassName null = no badge, e.g. the empty-thread hero).
 */
function GroupDisc({
  title,
  kind,
  avatarUrl,
  className,
  badgeClassName,
  iconClassName = "h-3 w-3",
}: {
  title: string;
  kind: string;
  avatarUrl?: string | null;
  className: string;
  badgeClassName: string | null;
  iconClassName?: string;
}) {
  const url = realAvatarUrl(avatarUrl);
  return (
    <span
      className={`relative flex shrink-0 items-center justify-center rounded-full bg-vk-violet font-bold text-white ${className}`}
      aria-hidden="true"
    >
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- backend media URL, static export
        <img
          src={url}
          alt=""
          className="absolute inset-0 h-full w-full rounded-full object-cover"
        />
      ) : (
        (title || "?").charAt(0).toUpperCase()
      )}
      {badgeClassName && (
        <span
          className={`absolute -bottom-0.5 -right-0.5 flex items-center justify-center rounded-full border-2 bg-vk-violet text-white ${badgeClassName}`}
        >
          {kind === "group" ? (
            <IconUsers className={iconClassName} />
          ) : (
            <IconVolume className={iconClassName} />
          )}
        </span>
      )}
    </span>
  );
}

/** Saved Messages disc: violet circle, white bookmark (Telegram). */
function SavedDisc({ className }: { className: string }) {
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-full bg-vk-violet text-white ${className}`}
      aria-hidden="true"
    >
      <IconIgBookmark filled className="h-[55%] w-[55%]" />
    </span>
  );
}

function KindTile({ c, size = "md" }: { c: RealConversation; size?: "sm" | "md" }) {
  const box = size === "sm" ? "h-11 w-11" : "h-14 w-14";
  if (c.kind === "saved") return <SavedDisc className={box} />;
  if (c.kind === "group" || c.kind === "channel") {
    return (
      <GroupDisc
        title={c.title || "?"}
        kind={c.kind}
        avatarUrl={c.avatar_url}
        className={`${box} text-base`}
        badgeClassName="h-5 w-5 border-white dark:border-vk-dark-card"
      />
    );
  }
  return (
    <Avatar
      username={c.other_username ?? "?"}
      displayName={c.other_display_name}
      avatarUrl={c.other_avatar_url}
      size={size}
      ring={false}
    />
  );
}

// --- Conversation list ---------------------------------------------------

function RealRow({
  c,
  index,
  draft,
  onMute,
  onRead,
  onDelete,
}: {
  c: RealConversation;
  index: number;
  draft?: string;
  onMute: () => void;
  onRead: () => void;
  onDelete: () => void;
}) {
  const [offset, setOffset] = useState(0);
  // Swipe actions stay hidden until a drag actually opens them:
  // rendered behind the row at rest, the red Delete block showed
  // as a thin red strip down the right edge of every row.
  const [actionsShown, setActionsShown] = useState(false);
  const drag = useRef<{ startX: number; base: number; moved: boolean } | null>(null);
  const ACTIONS_W = 192;
  const actionBtn =
    "flex w-16 flex-col items-center justify-center gap-1 text-[11px] font-semibold text-white dx-press";
  const title = conversationTitle(c);
  const isSaved = c.kind === "saved";
  return (
    <li
      className="dx-row-in relative min-w-0 max-w-full overflow-hidden rounded-2xl bg-vk-bg dark:bg-vk-dark-bg"
      style={{ animationDelay: `${Math.min(index, 8) * 35}ms` }}
    >
      {!isSaved && (
      <div
        className={`absolute inset-y-0 right-0 flex ${actionsShown ? "" : "invisible"}`}
        aria-hidden={offset === 0}
      >
        <button type="button" tabIndex={offset === 0 ? -1 : 0} onClick={() => { onMute(); setOffset(0); }} className={`${actionBtn} bg-neutral-500`}>
          <IconMute className="h-5 w-5" />{c.muted ? "Unmute" : "Mute"}
        </button>
        <button type="button" tabIndex={offset === 0 ? -1 : 0} onClick={() => { onRead(); setOffset(0); }} className={`${actionBtn} bg-vk-violet`}>
          <IconCheck className="h-5 w-5" />Read
        </button>
        <button type="button" tabIndex={offset === 0 ? -1 : 0} onClick={() => { onDelete(); setOffset(0); }} className={`${actionBtn} bg-vk-red`}>
          <IconArchive className="h-5 w-5" />Delete
        </button>
      </div>
      )}
      <Link
        href={threadHref(c)}
        draggable={false}
        onPointerDown={(e) => {
          if (isSaved) return;
          drag.current = { startX: e.clientX, base: offset, moved: false };
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          const dx = e.clientX - drag.current.startX;
          if (Math.abs(dx) > 8) drag.current.moved = true;
          if (drag.current.moved) {
            setActionsShown(true);
            setOffset(Math.max(-ACTIONS_W, Math.min(0, drag.current.base + dx)));
          }
        }}
        onPointerUp={() => {
          if (!drag.current) return;
          // Already back at 0: no transition will fire to hide the
          // actions, so hide them now.
          if (offset === 0) setActionsShown(false);
          setOffset((o) => (o < -ACTIONS_W / 2 ? -ACTIONS_W : 0));
          window.setTimeout(() => { drag.current = null; }, 0);
        }}
        onPointerCancel={() => { drag.current = null; setOffset(0); }}
        onClickCapture={(e) => {
          if (drag.current?.moved || offset !== 0) {
            e.preventDefault();
            if (offset !== 0 && !drag.current?.moved) setOffset(0);
          }
        }}
        onTransitionEnd={() => {
          if (offset === 0) setActionsShown(false);
        }}
        style={{
          transform: `translateX(${offset}px)`,
          transition: drag.current?.moved ? "none" : "transform .28s cubic-bezier(.32,.72,0,1)",
          touchAction: "pan-y",
        }}
        className="relative flex min-h-11 min-w-0 max-w-full items-center gap-3 overflow-hidden rounded-2xl bg-vk-bg px-2 py-2.5 transition-colors hover:bg-vk-highlight dark:bg-vk-dark-bg dark:hover:bg-vk-dark-alt"
      >
        <KindTile c={c} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-1.5">
            {c.pinned_message && (
              <>
                <IconThumbtack className="h-4 w-4 shrink-0 self-center text-vk-text-alt2" />
                <span className="sr-only">Has a pinned message</span>
              </>
            )}
            <span className={`min-w-0 truncate text-[15px] text-vk-text dark:text-vk-dark-text ${c.unread > 0 ? "font-bold" : "font-semibold"}`}>
              {title}
            </span>
            {isSaved && (
              <span className="shrink-0 text-[13px] text-vk-text-alt2 dark:text-vk-dark-muted2">
                private to you
              </span>
            )}
            {c.other_is_bot && !isSaved && (
              <span className="shrink-0 rounded-full bg-vk-violet-soft px-1.5 py-0.5 text-[10px] font-bold text-vk-violet-ink dark:bg-vk-dark-alt dark:text-vk-cyan-light">
                BOT
              </span>
            )}
            {(c.kind === "group" || c.kind === "channel") && c.member_count !== null && (
              <span className="shrink-0 text-[13px] text-vk-text-alt2 dark:text-vk-dark-muted2">
                {c.member_count} {c.kind === "channel" ? "subscribers" : "members"}
              </span>
            )}
            {c.muted && (
              <>
                <IconMute className="h-4 w-4 shrink-0 self-center text-vk-text-alt2" />
                <span className="sr-only">Muted</span>
              </>
            )}
            <span className={`ml-auto shrink-0 text-xs ${c.unread > 0 && !c.muted ? "font-semibold text-vk-violet-ink" : "text-vk-text-alt2 dark:text-vk-dark-muted2"}`}>
              {listTime(c.last_at)}
            </span>
          </span>
          <span className="mt-0.5 flex items-center gap-2">
            <span className={`min-w-0 flex-1 truncate text-sm ${c.unread > 0 ? "font-semibold text-vk-text dark:text-vk-dark-text" : "text-vk-text-alt dark:text-vk-dark-muted"}`}>
              {draft ? (
                <>
                  <span className="font-semibold text-vk-red dark:text-vk-error-light">Draft: </span>
                  {draft}
                </>
              ) : isSaved && !c.last_kind ? "Save messages, links and media here" : listPreview(c)}
              {c.unread > 0 && <span className="sr-only"> ({c.unread} unread)</span>}
            </span>
            {!isSaved && c.unread > 0 && (
              <span className={`flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-bold text-white ${c.muted ? "bg-vk-text-alt2" : "bg-vk-violet"}`}>
                {c.unread > 99 ? "99+" : c.unread}
              </span>
            )}
          </span>
        </span>
      </Link>
    </li>
  );
}

// Last list this tab painted. Module cache seeds first paint on
// remount (reading sessionStorage in a state initializer would
// disagree with the static-export HTML); the session stale cache
// realListConversations writes is peeked in load() below.
let cachedConversations: RealConversation[] | null = null;

export function RealMessagesList() {
  const { realUser } = useAuth();
  const router = useRouter();
  const { peer: groupPeer, clearPeer: clearGroupPeer } = useGroupHandoff();
  const [conversations, setConversations] = useState<RealConversation[]>(
    () => cachedConversations ?? [],
  );
  const [loading, setLoading] = useState(() => !cachedConversations);
  const [error, setError] = useState("");
  // Slow-load state (audit-7): after 12s with nothing on screen
  // the skeleton gives way to an error + Retry, and the fallback
  // poll never stacks overlapping loads.
  const [slowLoad, setSlowLoad] = useState(false);
  const loadSeqRef = useRef(0);
  const loadInFlightRef = useRef(false);
  const hasConversationsRef = useRef(Boolean(cachedConversations?.length));
  const [query, setQuery] = useState("");
  const [composeOpen, setComposeOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<RealConversation | null>(null);
  const [busy, setBusy] = useState(false);

  // Publish this device's E2E public key as soon as chat opens, so
  // peers can start encrypting to us without opening a thread first.
  useEffect(() => {
    if (realUser?.username) void ensurePublicKeyUploaded(realUser.username);
  }, [realUser?.username]);

  // Mobile header compose icon opens the same new-message sheet.
  useEffect(() => {
    const open = () => setComposeOpen(true);
    window.addEventListener("dixlen:compose-message", open);
    return () => window.removeEventListener("dixlen:compose-message", open);
  }, []);

  const load = useCallback(async (force = false) => {
    if (loadInFlightRef.current && !force) return;
    const seq = ++loadSeqRef.current;
    loadInFlightRef.current = true;
    if (force) {
      setSlowLoad(false);
      setError("");
      if (!hasConversationsRef.current) setLoading(true);
    }
    // First paint from cache: paint the session stale list (written
    // by realListConversations) immediately, then reconcile with the
    // server. The skeleton only shows when there is nothing cached,
    // and only until the slow-load cutoff swaps it for error+Retry.
    if (!hasConversationsRef.current) {
      const cached = peekStaleCache<RealConversation[]>("conversations", {
        storage: "session",
      });
      if (cached && cached.data.length > 0) {
        cachedConversations = cached.data;
        hasConversationsRef.current = true;
        setConversations(cached.data);
        setLoading(false);
      }
    }
    const slowTimer = window.setTimeout(() => {
      if (loadSeqRef.current === seq && !hasConversationsRef.current)
        setSlowLoad(true);
    }, 12_000);
    try {
      const rows = await realListConversations();
      if (loadSeqRef.current !== seq) return;
      hasConversationsRef.current = rows.length > 0;
      cachedConversations = rows;
      setConversations(rows);
      setError("");
      setSlowLoad(false);
    } catch (err) {
      if (loadSeqRef.current !== seq) return;
      setError(errorText(err, "Could not load your messages."));
      setSlowLoad(false);
    } finally {
      window.clearTimeout(slowTimer);
      if (loadSeqRef.current === seq) {
        loadInFlightRef.current = false;
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void load();
    // Fallback poll only: while a thread socket is online it
    // carries new messages, so the list does not poll at all.
    // With no socket (list alone, or socket down) poll every 30s,
    // paused while hidden. Focus reloads are throttled the same.
    let socketOnline = false;
    let lastFocusLoadAt = Date.now();
    const onWsStatus = (event: Event) => {
      socketOnline = Boolean(
        (event as CustomEvent<{ online?: unknown }>).detail?.online,
      );
    };
    const t = window.setInterval(() => {
      if (socketOnline) return;
      if (document.visibilityState !== "visible") return;
      void load();
    }, 30_000);
    const onFocus = () => {
      if (Date.now() - lastFocusLoadAt < 30_000) return;
      lastFocusLoadAt = Date.now();
      void load();
    };
    window.addEventListener("dixlen:ws-status", onWsStatus);
    // A group/channel photo changed (profile sheet upload): patch the
    // row in place; reload only when the event carries no usable id.
    const onAvatar = (event: Event) => {
      const detail = conversationAvatarDetail(event);
      if (!detail?.conversation_id) {
        void load();
        return;
      }
      setConversations((prev) =>
        prev.map((c) =>
          c.conversation_id === detail.conversation_id
            ? { ...c, avatar_url: realAvatarUrl(detail.avatar_url) }
            : c,
        ),
      );
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("dixlen:conversation-avatar", onAvatar);
    return () => {
      window.clearInterval(t);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("dixlen:ws-status", onWsStatus);
      window.removeEventListener("dixlen:conversation-avatar", onAvatar);
    };
  }, [load]);

  const toggleMute = async (c: RealConversation) => {
    setConversations((prev) =>
      prev.map((x) => (x.conversation_id === c.conversation_id ? { ...x, muted: !x.muted } : x)),
    );
    try {
      await realMuteConversation(c.conversation_id, !c.muted);
    } catch (err) {
      setError(errorText(err, "Could not change mute."));
      void load();
    }
  };

  const markRead = async (c: RealConversation) => {
    setConversations((prev) =>
      prev.map((x) => (x.conversation_id === c.conversation_id ? { ...x, unread: 0 } : x)),
    );
    // Read receipts off on this device: clear locally only, the
    // server (and the other person) is not told.
    if (!getLocalPrefs().readReceipts) return;
    try {
      await realMarkRead(c.conversation_id);
    } catch {
      void load();
    }
  };

  const deleteChat = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await realDeleteChat(deleteTarget.conversation_id);
      setConversations((prev) => {
        const next = prev.filter(
          (x) => x.conversation_id !== deleteTarget.conversation_id,
        );
        cachedConversations = next;
        return next;
      });
      setDeleteTarget(null);
    } catch (err) {
      setError(errorText(err, "Could not delete that chat."));
    } finally {
      setBusy(false);
    }
  };

  // Per-chat drafts (device-local, written by the thread composer)
  // surface in the list like Telegram: "Draft: ..." in red.
  const [folder, setFolder] = useState("all");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  useEffect(() => {
    const read = () => {
      const next: Record<string, string> = {};
      for (const c of conversations) {
        try {
          const d = window.localStorage.getItem(`dixlen-real-draft-${c.conversation_id}`);
          if (d?.trim()) next[c.conversation_id] = d.trim();
        } catch { /* storage unavailable */ }
      }
      setDrafts(next);
    };
    read();
    window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, [conversations]);

  const visible = useMemo(() => {
    // Saved Messages is pinned to the top of the list, always.
    const ordered = [...conversations].sort((a, b) =>
      a.kind === "saved" ? -1 : b.kind === "saved" ? 1 : 0,
    );
    const inFolder = ordered.filter((c) => folder==="all" || (folder==="unread" ? c.unread>0 : folder==="groups" ? c.kind==="group" : folder==="channels" ? c.kind==="channel" : true));
    const q = query.trim().toLowerCase();
    if (!q) return inFolder;
    return inFolder.filter(
      (c) =>
        conversationTitle(c).toLowerCase().includes(q) ||
        (c.other_username ?? "").toLowerCase().includes(q) ||
        (c.last_body ?? "").toLowerCase().includes(q),
    );
  }, [conversations, query, folder]);

  // Gif bot entry: until a Gif DM exists it sits in the chat list
  // as a starter row (like Saved Messages); once the DM exists the
  // real conversation row above takes its place. Tapping creates /
  // opens the DM through the normal path.
  const [gifOpening, setGifOpening] = useState(false);
  const hasGifChat = conversations.some((c) =>
    isGifBotUsername(c.other_username),
  );
  const gifQuery = query.trim().toLowerCase();
  const showGifEntry =
    !loading &&
    !hasGifChat &&
    (!gifQuery ||
      "gif".includes(gifQuery) ||
      "send a video, get a gif".includes(gifQuery));
  const [stickerOpening, setStickerOpening] = useState(false);
  const hasStickerChat = conversations.some((c) => isStickerBotUsername(c.other_username));
  const showStickerEntry = !loading && !hasStickerChat &&
    (!gifQuery || "sticker".includes(gifQuery) || "send a photo, get a sticker".includes(gifQuery));
  const openStickerBotChat = async () => {
    if (stickerOpening) return;
    setStickerOpening(true); setError("");
    try {
      const conversationId = await createDm(STICKER_BOT_USERNAME);
      router.push(`/messages/thread?id=${encodeURIComponent(conversationId)}&u=${STICKER_BOT_USERNAME}&n=Sticker`);
    } catch (err) { setError(err instanceof Error ? err.message : "Sticker could not be opened."); setStickerOpening(false); }
  };
  // Shared pack link: /messages/?pack=<slug> installs on confirm.
  const [packOffer, setPackOffer] = useState<{ slug: string; title: string; count: number } | null>(null);
  useEffect(() => {
    const slug = new URLSearchParams(window.location.search).get("pack");
    if (!slug) return;
    getStickerPack(slug).then((pack) => setPackOffer({ slug, title: pack.title, count: pack.stickers.length })).catch(() => {});
  }, []);
  const openGifBotChat = async () => {
    if (gifOpening) return;
    setGifOpening(true);
    setError("");
    try {
      const conversationId = await createDm(GIF_BOT_USERNAME);
      router.push(
        `/messages/thread?id=${encodeURIComponent(conversationId)}&u=${GIF_BOT_USERNAME}&n=Gif`,
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Gif could not be opened. Try again.",
      );
      setGifOpening(false);
    }
  };

  return (
    <div className="min-w-0 lg:grid lg:grid-cols-[minmax(320px,400px)_minmax(0,1fr)] lg:items-start lg:gap-6">
      <div className="min-w-0">
      <div className="relative hidden items-center gap-2 pb-3 lg:flex">
        <h1 className="min-w-0 flex-1 truncate text-center text-[28px] font-bold leading-9 text-vk-text dark:text-vk-dark-text">
          Messages
        </h1>
        <div className="absolute right-0 flex items-center gap-2">
        <Link
          href="/settings"
          aria-label="Settings"
          title="Settings"
          className="dx-press flex h-11 w-11 items-center justify-center rounded-full bg-vk-highlight text-vk-text hover:bg-vk-hover dark:bg-vk-dark-alt dark:text-vk-dark-text"
        >
          <IconSettings className="h-5 w-5" />
        </Link>
        <button
          type="button"
          onClick={() => setComposeOpen(true)}
          aria-label="New message"
          className="dx-press flex h-11 w-11 items-center justify-center rounded-full bg-vk-highlight text-vk-text hover:bg-vk-hover dark:bg-vk-dark-alt dark:text-vk-dark-text"
        >
          <IconCompose className="h-5 w-5" />
        </button>
        </div>
      </div>
      <p className="hidden pb-3 text-sm text-vk-text-alt dark:text-vk-dark-muted lg:block">
        Signed in as @{realUser?.username}. These are your real conversations.
      </p>

      <NotifyPrompt enabled={Boolean(realUser)} />

      <NotesRow />

      <div className="mt-1 flex h-12 items-center gap-2 rounded-full bg-vk-highlight pl-4 pr-1.5 focus-within:bg-white dark:bg-vk-dark-alt dark:focus-within:bg-vk-dark-card">
        <IconSearch className="h-5 w-5 shrink-0 text-vk-text-alt2 dark:text-vk-dark-muted" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setQuery("");
          }}
          placeholder="Search chats"
          aria-label="Search chats"
          className="min-w-0 flex-1 bg-transparent text-base text-vk-text outline-none placeholder:text-vk-text-alt2 dark:text-vk-dark-text dark:placeholder:text-vk-dark-muted2 [&::-webkit-search-cancel-button]:hidden"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery("")}
            aria-label="Clear chat search"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-vk-text-alt hover:bg-vk-hover dark:text-vk-dark-muted dark:hover:bg-vk-dark-border"
          >
            <IconX className="h-5 w-5" />
          </button>
        )}
      </div>

      <div className="mt-3 flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Chat folders">
        {([["all","All"],["unread","Unread"],["groups","Groups"],["channels","Channels"]] as const).map(([k,l])=>(
          <button key={k} type="button" role="tab" aria-selected={folder===k} onClick={()=>setFolder(k)} className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-bold ${folder===k?"bg-vk-violet text-white":"bg-vk-highlight dark:bg-vk-dark-alt"}`}>{l}</button>))}
      </div>
      {error && conversations.length > 0 && (
        <div role="alert" className="mt-4 rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-medium text-vk-error dark:text-vk-error-light dark:bg-red-950/40">
          <p>{error}</p>
          <button
            type="button"
            onClick={() => void load(true)}
            className="mt-2 min-h-11 font-semibold underline"
          >
            Try again
          </button>
        </div>
      )}

      {showGifEntry && (
        <button
          type="button"
          onClick={() => void openGifBotChat()}
          disabled={gifOpening}
          className="dx-row-in mt-2 flex min-h-11 w-full min-w-0 items-center gap-3 rounded-2xl px-2 py-2.5 text-left transition-colors hover:bg-vk-highlight disabled:opacity-60 dark:hover:bg-vk-dark-alt"
        >
          <BotAvatar username={GIF_BOT_USERNAME} size={56} />
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline gap-1.5">
              <span className="truncate text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">
                Gif
              </span>
              <span className="shrink-0 rounded-full bg-vk-violet-soft px-1.5 py-0.5 text-[10px] font-bold text-vk-violet-ink dark:bg-vk-dark-alt dark:text-vk-cyan-light">
                BOT
              </span>
            </span>
            <span className="mt-0.5 block truncate text-sm text-vk-text-alt dark:text-vk-dark-muted">
              {gifOpening ? "Opening…" : "Send a video, get a GIF"}
            </span>
          </span>
        </button>
      )}

      {packOffer && (
        <div className="mt-2 flex items-center gap-3 rounded-2xl bg-vk-violet-soft px-3 py-2.5 dark:bg-vk-dark-alt" role="status">
          <p className="min-w-0 flex-1 text-sm font-medium text-vk-text dark:text-vk-dark-text">
            Sticker pack “{packOffer.title}” · {packOffer.count} stickers
          </p>
          <button type="button" className="dx-press min-h-11 shrink-0 rounded-full bg-vk-violet px-4 text-sm font-semibold text-white"
            onClick={() => { installStickerPack(packOffer.slug).then(() => { setPackOffer(null); setError(""); }).catch(() => setError("Could not add that pack.")); }}>
            Add pack
          </button>
          <button type="button" aria-label="Dismiss pack" className="dx-press flex h-11 w-11 shrink-0 items-center justify-center rounded-full" onClick={() => setPackOffer(null)}>
            <IconX className="h-5 w-5" />
          </button>
        </div>
      )}
      {showStickerEntry && (
        <button type="button" onClick={() => void openStickerBotChat()} disabled={stickerOpening}
          className="dx-row-in mt-2 flex min-h-11 w-full min-w-0 items-center gap-3 rounded-2xl px-2 py-2.5 text-left transition-colors hover:bg-vk-highlight disabled:opacity-60 dark:hover:bg-vk-dark-alt">
          <BotAvatar username={STICKER_BOT_USERNAME} size={56} />
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline gap-1.5">
              <span className="truncate text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">Sticker</span>
              <span className="shrink-0 rounded-full bg-vk-violet-soft px-1.5 py-0.5 text-[10px] font-bold text-vk-violet-ink dark:bg-vk-dark-alt dark:text-vk-cyan-light">BOT</span>
            </span>
            <span className="mt-0.5 block truncate text-sm text-vk-text-alt dark:text-vk-dark-muted">
              {stickerOpening ? "Opening…" : "Send a photo, get a sticker"}
            </span>
          </span>
        </button>
      )}

      {slowLoad || (error && conversations.length === 0 && !loading) ? (
        <div className="dx-card mt-4 px-5 py-6 text-center" role="alert">
          <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
            Messages are taking too long to load
          </h2>
          <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            {error ||
              "The Dixlen server has not answered yet. Your conversations are safe — this is a connection problem, not an empty inbox."}
          </p>
          <button
            type="button"
            onClick={() => void load(true)}
            className="dx-btn dx-btn-primary mt-4 min-h-11 px-5"
          >
            Try again
          </button>
        </div>
      ) : loading && conversations.length === 0 ? (
        <div className="mt-4 space-y-2" aria-label="Loading conversations">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-3 px-2 py-2">
              <span className="dx-skeleton h-14 w-14 shrink-0 rounded-full" />
              <span className="min-w-0 flex-1 space-y-2">
                <span className="dx-skeleton block h-4 w-2/5 rounded" />
                <span className="dx-skeleton block h-3.5 w-3/5 rounded" />
              </span>
            </div>
          ))}
        </div>
      ) : conversations.length === 0 ? (
        <div className="dx-card mt-4 px-5 py-6 text-center">
          <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
            No conversations yet
          </h2>
          <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            Start a DM, group or channel. The other person needs a real
            account too.
          </p>
          <button
            type="button"
            onClick={() => setComposeOpen(true)}
            className="dx-btn dx-btn-primary mt-4"
          >
            New message
          </button>
        </div>
      ) : visible.length === 0 ? (
        <p className="mt-6 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
          No chats match “{query}”.
        </p>
      ) : (
        <ul className="mt-2">
          {visible.map((c, i) => (
            <RealRow
              key={c.conversation_id}
              c={c}
              index={i}
              draft={drafts[c.conversation_id]}
              onMute={() => void toggleMute(c)}
              onRead={() => void markRead(c)}
              onDelete={() => setDeleteTarget(c)}
            />
          ))}
        </ul>
      )}

      <NewMessageSheet
        open={composeOpen}
        onClose={() => setComposeOpen(false)}
        onOpenConversation={(id) => {
          setComposeOpen(false);
          const found = conversations.find((c) => c.conversation_id === id);
          router.push(
            found ? threadHref(found) : `/messages/thread?id=${encodeURIComponent(id)}`,
          );
        }}
      />

      {groupPeer && (
        <GroupCreateSheet
          peer={groupPeer}
          mode="real"
          onClose={clearGroupPeer}
          onCreated={(id) => {
            clearGroupPeer();
            router.push(`/messages/thread?id=${encodeURIComponent(id)}&k=group`);
          }}
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          title="Delete chat?"
          body={`“${conversationTitle(deleteTarget)}” and its history will be deleted for you. This cannot be undone.`}
          confirmLabel="Delete"
          danger
          busy={busy}
          onConfirm={() => void deleteChat()}
          onClose={() => setDeleteTarget(null)}
        />
      )}
      </div>

      {/* Desktop, no conversation open: the list used to leave most
          of the viewport as blank white. This panel fills the
          thread column until a conversation is picked (threads
          open on their own route). */}
      <aside className="sticky top-20 hidden h-[calc(100dvh-10rem)] flex-col items-center justify-center rounded-[24px] border border-vk-divider bg-vk-highlight/60 px-8 text-center dark:border-vk-dark-border dark:bg-vk-dark-alt/60 lg:flex">
        <span className="flex h-20 w-20 items-center justify-center rounded-full bg-vk-violet-soft text-vk-violet-ink dark:bg-vk-dark-card dark:text-vk-cyan-light">
          <IconChat className="h-10 w-10" />
        </span>
        <h2 className="mt-5 text-xl font-bold text-vk-text dark:text-vk-dark-text">
          Select a conversation
        </h2>
        <p className="mt-1.5 max-w-sm text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
          Pick a chat from the list to read and reply, or start a new
          message.
        </p>
        <button
          type="button"
          onClick={() => setComposeOpen(true)}
          className="dx-btn dx-btn-primary mt-5"
        >
          New message
        </button>
      </aside>
    </div>
  );
}

// --- Thread --------------------------------------------------------------

const SENDER_COLORS = [
  "text-vk-violet-ink dark:text-vk-cyan-light",
  "text-emerald-700 dark:text-emerald-400",
  "text-amber-700 dark:text-amber-400",
  "text-rose-700 dark:text-rose-400",
  "text-sky-700 dark:text-sky-400",
  "text-fuchsia-700 dark:text-fuchsia-400",
];

/**
 * Free client-side translation for the message menu: Google's
 * public gtx endpoint first (auto-detects the source language),
 * MyMemory as fallback. No key, no Dixlen server involved; the
 * text goes to that service only when the user taps Translate.
 * Persian text translates to English, everything else to Persian.
 */
async function translateText(text: string): Promise<string> {
  const target = /[\u0600-\u06FF]/.test(text) ? "en" : "fa";
  const q = encodeURIComponent(text.slice(0, 2000));
  const fetchJson = async (url: string): Promise<unknown> => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) throw new Error(`translate ${res.status}`);
      return await res.json();
    } finally {
      window.clearTimeout(timer);
    }
  };
  try {
    const data = await fetchJson(
      `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${target}&dt=t&q=${q}`,
    );
    const segments = Array.isArray(data) ? data[0] : null;
    const out = Array.isArray(segments)
      ? segments
          .map((seg) => (Array.isArray(seg) && typeof seg[0] === "string" ? seg[0] : ""))
          .join("")
      : "";
    if (out) return out;
    throw new Error("empty translation");
  } catch {
    const source = target === "fa" ? "en" : "fa";
    const data = (await fetchJson(
      `https://api.mymemory.translated.net/get?q=${q}&langpair=${source}|${target}`,
    )) as { responseData?: { translatedText?: unknown } };
    const out = data.responseData?.translatedText;
    if (typeof out !== "string" || !out) throw new Error("empty translation");
    return out;
  }
}

function senderColor(username: string): string {
  let hash = 0;
  for (let i = 0; i < username.length; i++) hash = (hash * 31 + username.charCodeAt(i)) >>> 0;
  return SENDER_COLORS[hash % SENDER_COLORS.length];
}

export function RealThread({
  id,
  username,
  displayName,
  kind: kindProp,
  title: titleProp,
}: {
  id: string;
  username?: string | null;
  displayName?: string | null;
  kind?: string | null;
  title?: string | null;
}) {
  const { realUser } = useAuth();
  const router = useRouter();
  const [messages, setMessages] = useState<RealMessage[]>([]);
  const [pinned, setPinned] = useState<RealMessage | null>(null);
  const [info, setInfo] = useState<RealConversationInfo | null>(null);
  const [muted, setMuted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [slowThread, setSlowThread] = useState(false);
  const [threadAttempt, setThreadAttempt] = useState(0);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [systemNote, setSystemNote] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [typingName, setTypingName] = useState<string | null>(null);
  const localPrefs = useLocalPrefs();
  const [onlineIds, setOnlineIds] = useState<string[]>([]);
  const [otherReadAt, setOtherReadAt] = useState(0);
  const [lastSeenAt, setLastSeenAt] = useState<number | null>(null);
  const [socketOnline, setSocketOnline] = useState(false);
  const [replyTo, setReplyTo] = useState<RealMessage | null>(null);
  const [editing, setEditing] = useState<RealMessage | null>(null);
  const [panel, setPanel] = useState<"none" | "picker">("none");
  const panelRef = useRef(panel);
  panelRef.current = panel;
  const [attachOpen, setAttachOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const [themeBusy, setThemeBusy] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchIdx, setSearchIdx] = useState(0);
  const [flashId, setFlashId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{ msg: RealMessage; x: number; y: number } | null>(null);
  const [translation, setTranslation] = useState<{ original: string; text: string | null } | null>(null);
  const [forwardMsg, setForwardMsg] = useState<RealMessage | null>(null);
  const [forwardTargets, setForwardTargets] = useState<ForwardTarget[]>([]);
  const [confirmKind, setConfirmKind] = useState<"clear" | "delete" | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RealMessage | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [lightbox, setLightbox] = useState<string | null>(null);
  // Header menu + photo lightbox keyboard: focus in on open,
  // Escape closes, Tab trapped in the lightbox, focus returns
  // to the button/photo that opened them.
  const headerMenuRef = useOverlayFocus(menuOpen, () => setMenuOpen(false), {
    mode: "menu",
  });
  const lightboxRef = useOverlayFocus(
    lightbox !== null,
    () => setLightbox(null),
    { initial: "first" },
  );
  const translationRef = useOverlayFocus(
    translation !== null,
    () => setTranslation(null),
    { initial: "first" },
  );
  // Emoji/GIF/sticker panel replaces the keyboard below the
  // composer (opening it blurs the textarea); Escape closes it. Bubble phase: an overlay on top
  // (context menu, sheet) consumes Escape first via the hook.
  useEffect(() => {
    if (panel === "none") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPanel("none");
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [panel]);
  const [hiddenIds, setHiddenIds] = useState<string[]>([]);
  const [other, setOther] = useState<{ username: string; name: string } | null>(
    username ? { username, name: displayName || username } : null,
  );
  const [profileOpen, setProfileOpen] = useState(false);
  const [nicknames, setNicknames] = useState<Record<string, string>>({});
  const [disappearingSeconds, setDisappearingSeconds] = useState<number | null>(null);
  const [blocked, setBlocked] = useState<boolean | null>(null);
  // E2E: derived DM key (null = peer has no key yet / group), the
  // resolved state for header+profile, and decrypted bodies by id.
  const [dmKey, setDmKey] = useState<DmKey | null>(null);
  const promptReauth = useReauthPrompt();
  const [encChecked, setEncChecked] = useState(false);
  const [decrypted, setDecrypted] = useState<Record<string, string>>({});
  const [voiceSeconds, setVoiceSeconds] = useState<number | null>(null);
  const [showScrollFab, setShowScrollFab] = useState(false);
  const [unreadBelow, setUnreadBelow] = useState(0);
  const [unreadDividerId, setUnreadDividerId] = useState<string | null>(null);
  const prevMsgCountRef = useRef(0);
  const [voiceSending, setVoiceSending] = useState(false);
  // Gif bot conversion in flight (progress card in the thread).
  const [gifBotJob, setGifBotJob] = useState<{
    fileName: string;
    progress: GifBotProgress;
  } | null>(null);
  const gifBotAbortRef = useRef<AbortController | null>(null);
  const { wallpaperIndex: localWallpaperIndex, setWallpaper } = useWallpaper();
  const sharedTheme = info && ("theme_index" in info || "wallpaper_url" in info);
  const wallpaperIndex = sharedTheme ? (info?.theme_index ?? 0) : localWallpaperIndex;
  const customWallpaperUrl = sharedTheme ? (info?.wallpaper_url ?? null) : null;
  const applyTheme = async (themeIndex: number | null, wallpaperKey: string | null) => {
    setThemeBusy(true);
    try {
      const res = await realSetConversationTheme(id, themeIndex, wallpaperKey);
      setInfo((prev) => ({ ...prev, theme_index: res.theme_index, wallpaper_key: res.wallpaper_key, wallpaper_url: res.wallpaper_url }));
      if (themeIndex !== null) setWallpaper(themeIndex);
    } catch (err) { setError(errorText(err, "Could not change the chat theme.")); }
    finally { setThemeBusy(false); }
  };
  const uploadWallpaper = async (file: File) => {
    setThemeBusy(true);
    try { const up = await realUploadMedia(file); await applyTheme(null, up.key); }
    catch (err) { setError(errorText(err, "Could not upload that wallpaper.")); setThemeBusy(false); }
  };
  const threadStyle = useThreadViewportStyle();
  const doubleTap = useDoubleTapHeart();
  // Latest peer name for WS notifications without resubscribing.
  const peerNameRef = useRef("Dixlen");

  const scrollRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const socketRef = useRef<RealSocket | null>(null);
  const typingTimerRef = useRef(0);
  const typingSentRef = useRef(false);
  const typingClearRef = useRef(0);
  const nearBottomRef = useRef(true);
  const firstScrollRef = useRef(true);
  const seenIdsRef = useRef<Set<string> | null>(null);
  const longPressRef = useRef<{ timer: number; x: number; y: number } | null>(null);
  // Single-tap menu opens immediately on pointer-up (it takes
  // priority over the double-tap heart; long-press still works).
  const tapRef = useRef<{ id: string; x: number; y: number; t: number } | null>(null);
  const noticeTimerRef = useRef(0);
  const dmKeyRef = useRef<DmKey | null>(null);
  const encCheckedAtRef = useRef(0);
  const recorderRef = useRef<VoiceRecorder | null>(null);
  const decryptedRef = useRef<Record<string, string>>({});
  decryptedRef.current = decrypted;
  const voiceTimerRef = useRef(0);

  const kind = info?.kind ?? kindProp ?? "dm";
  const isGroup = kind === "group";
  const isChannel = kind === "channel";
  const isSaved = kind === "saved";
  const role = info?.role ?? null;
  const canPost = !isChannel || role === "owner" || role === "admin";
  const isBot =
    !isSaved &&
    Boolean(info?.other_is_bot || botForUsername(other?.username ?? ""));
  const peerNickname = nicknameOf(nicknames, other?.username);
  // Peer identity fallback from the messages themselves: opening a
  // DM from a notification carries no ?u=/?n=, and if the list
  // fallback has not landed yet the header must still name the peer
  // (their sender payload), never "Conversation" with a "?" disc.
  const peerFromMessages = !isGroup && !isChannel && !isSaved
    ? messages.find(
        (m) =>
          m.sender_id !== realUser?.id &&
          (m.sender?.username || m.sender_username),
      )
    : undefined;
  const peerUsername =
    other?.username ??
    info?.other_username ??
    peerFromMessages?.sender?.username ??
    peerFromMessages?.sender_username ??
    null;
  // Gif tool bot DM: video files convert on-device (lib/gif-bot.ts)
  // instead of uploading; every other chat is untouched.
  const isGifBot =
    !isGroup && !isChannel && !isSaved && isGifBotUsername(peerUsername ?? username);
  const isStickerBot =
    !isGroup && !isChannel && !isSaved && isStickerBotUsername(peerUsername ?? username);
  const [stickerBusy, setStickerBusy] = useState(false);
  const peerName =
    peerNickname ||
    other?.name ||
    info?.other_display_name ||
    peerFromMessages?.sender?.display_name ||
    peerUsername;
  const title = isSaved
    ? "Saved Messages"
    : isGroup || isChannel
      ? info?.title || titleProp || (isChannel ? "Channel" : "Group")
      : peerName || "Conversation";
  peerNameRef.current = title;
  // Mirror for socket/send callbacks that must not resubscribe.
  const isGifBotRef = useRef(false);
  isGifBotRef.current = isGifBot;
  // Keep the Gif progress card in view when a conversion starts.
  const gifBotBusy = gifBotJob !== null;
  useEffect(() => {
    if (!gifBotBusy) return;
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [gifBotBusy]);
  const memberCount = info?.member_count ?? null;
  // Header/profile avatar: conversation info first, then the peer's
  // own messages (their sender payload carries avatar_url), so the
  // photo shows even before the list fallback lands. Initials only
  // when neither source has one.
  const peerAvatarUrl =
    info?.other_avatar_url ??
    messages.find(
      (m) => m.sender_id !== realUser?.id && m.sender?.avatar_url,
    )?.sender?.avatar_url ??
    null;
  const presenceHidden = localPrefs.presence === "nobody";
  const otherOnline =
    !presenceHidden && onlineIds.some((uid) => uid !== realUser?.id);
  // One E2E story everywhere (audit2): a bot has no device/key, so
  // its chat is permanently "bot" (not E2E), never "off" ("not yet",
  // which promised encryption once both sides have keys).
  const encState: "on" | "off" | "bot" | "group" | "checking" =
    isGroup || isChannel
      ? "group"
      : isBot
        ? "bot"
        : dmKey
          ? "on"
          : encChecked
            ? "off"
            : "checking";
  const dmKeyFingerprint = dmKey
    ? `${dmKey.myJwk.x}:${dmKey.peerJwk.x}:${dmKey.ownKeyMismatch}`
    : "";
  const lastDmKeyFingerprintRef = useRef("");
  useEffect(() => {
    if (!dmKeyFingerprint || dmKeyFingerprint === lastDmKeyFingerprintRef.current) return;
    lastDmKeyFingerprintRef.current = dmKeyFingerprint;
    setDecrypted((prev) => {
      if (!Object.values(prev).includes(UNDECRYPTABLE)) return prev;
      return Object.fromEntries(
        Object.entries(prev).filter(([, v]) => v !== UNDECRYPTABLE),
      );
    });
  }, [dmKeyFingerprint]);

  /** Plaintext to show for a message (decrypted when enc). */
  const displayBody = useCallback(
    (m: RealMessage): string | null =>
      m.enc ? (decrypted[m.id] ?? null) : m.body,
    [decrypted],
  );

  const showNotice = useCallback((text: string) => {
    setNotice(text);
    window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setNotice(""), 4000);
  }, []);

  // Resolve the DM encryption key: upload ours, fetch the peer's.
  // No peer key yet -> plaintext with a visible lock-off notice,
  // rechecked periodically so encryption turns on by itself once
  // the peer opens a current version.
  useEffect(() => {
    if (!realUser?.username) return;
    if (isGroup || isChannel) {
      void ensurePublicKeyUploaded(realUser.username);
      setEncChecked(true);
      return;
    }
    // Saved Messages: encrypt to our own key (ECDH with ourselves),
    // so saved text is ciphertext on the server like a DM. If the
    // key cannot be resolved it stays plaintext and the header
    // labels it private to you, never "encrypted".
    const peerForKey = isSaved ? realUser.username : other?.username;
    if (!peerForKey) return;
    let cancelled = false;
    let timer = 0;
    const resolve = async () => {
      const key = await dmKeyFor(realUser.username, peerForKey, id);
      if (cancelled) return;
      encCheckedAtRef.current = Date.now();
      setEncChecked(true);
      if (key) {
        dmKeyRef.current = key;
        setDmKey(key);
        // A changed peer key shows the persistent banner below and
        // blocks sending until explicitly accepted -- never a
        // 4-second toast that can be missed.
      } else {
        dmKeyRef.current = null;
        setDmKey(null);
        timer = window.setTimeout(() => void resolve(), 20_000);
      }
    };
    void resolve();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [id, realUser?.username, other?.username, isGroup, isChannel, isSaved, showNotice]);

  // Decrypt enc messages (and reply quotes) as they arrive.
  useEffect(() => {
    const pending: Array<{ id: string; body: string | null; iv?: string | null }> = [];
    for (const m of messages) {
      if (m.enc && !(m.id in decrypted)) pending.push(m);
      if (m.reply_to?.enc && !(m.reply_to.id in decrypted)) {
        pending.push({ id: m.reply_to.id, body: m.reply_to.body, iv: m.reply_to.iv });
      }
    }
    if (pinned?.enc && !(pinned.id in decrypted)) pending.push(pinned);
    if (pending.length === 0) return;
    if (!dmKey) {
      // No key resolved yet: leave pending (locked placeholder).
      // Marking UNDECRYPTABLE here used to poison the cache: when
      // the key resolved seconds later, these ids were excluded
      // from retry and stayed "Can't decrypt" for the session.
      return;
    }
    let cancelled = false;
    void Promise.all(
      pending.map(async (item) => ({
        id: item.id,
        text: (await decryptText(dmKey.key, item.body, item.iv)) ?? UNDECRYPTABLE,
      })),
    ).then((results) => {
      if (cancelled) return;
      setDecrypted((prev) => {
        const next = { ...prev };
        for (const r of results) next[r.id] = r.text;
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [messages, pinned, dmKey, encChecked, decrypted]);

  /**
   * Key to encrypt the next send with. Rechecks a stale "no peer
   * key" result so we never send plaintext after the peer's key
   * has appeared.
   */
  const keyForSend = useCallback(async (): Promise<CryptoKey | null> => {
    const peerForKey = isSaved ? realUser?.username : other?.username;
    if (isGroup || isChannel || !realUser?.username || !peerForKey) {
      return null;
    }
    if (dmKeyRef.current?.ownKeyMismatch && !isSaved) {
      throw new Error(
        "This device can’t read older messages in this chat, so this message would be unreadable for them. Use the banner above the chat to fix it first.",
      );
    }
    if (dmKeyRef.current?.peerKeyChanged && !isSaved) {
      throw new Error(
        "The safety number for this chat changed, so sending is paused. Verify it, then accept the new key in the banner above the chat.",
      );
    }
    if (
      dmKeyRef.current &&
      Date.now() - encCheckedAtRef.current < 60_000
    ) {
      return dmKeyRef.current.key;
    }
    if (!dmKeyRef.current && Date.now() - encCheckedAtRef.current < 15_000) return null;
    const key = await dmKeyFor(realUser.username, peerForKey, id);
    encCheckedAtRef.current = Date.now();
    setEncChecked(true);
    if (key) {
      dmKeyRef.current = key;
      setDmKey(key);
      if (key.ownKeyMismatch && !isSaved) {
        throw new Error(
          "This device can’t read older messages in this chat, so this message would be unreadable for them. Use the banner above the chat to fix it first.",
        );
      }
      if (key.peerKeyChanged && !isSaved) {
        throw new Error(
          "The safety number for this chat changed, so sending is paused. Verify it, then accept the new key in the banner above the chat.",
        );
      }
      return key.key;
    }
    return dmKeyRef.current?.key ?? null;
  }, [id, isGroup, isChannel, isSaved, realUser?.username, other?.username]);

  /** Body fields for a text/caption: encrypted when a DM key exists. */
  const bodyFields = useCallback(
    async (text: string) => {
      const key = await keyForSend();
      return key ? encryptText(key, text) : { body: text };
    },
    [keyForSend],
  );

  const upsertMessage = useCallback((message: RealMessage) => {
    setMessages((prev) => {
      const idx = prev.findIndex(
        (m) => m.id === message.id || (message.client_id && m.client_id === message.client_id),
      );
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], ...message };
        return next;
      }
      return [...prev, message].sort((a, b) => tsOf(a.created_at) - tsOf(b.created_at));
    });
  }, []);

  const markRead = useCallback(() => {
    if (!getLocalPrefs().readReceipts) return;
    void realMarkRead(id).catch(() => {
      /* read receipt retries on next open/message */
    });
  }, [id]);

  const applyPage = useCallback(
    (page: Awaited<ReturnType<typeof realHistoryPage>>, merge: boolean) => {
      setMessages((prev) => {
        if (!merge) return page.messages;
        const known = new Set(prev.map((m) => m.id));
        return [...prev, ...page.messages.filter((m) => !known.has(m.id))].sort(
          (a, b) => tsOf(a.created_at) - tsOf(b.created_at),
        );
      });
      setPinned(page.pinned_message);
      if (page.conversation) {
        // Merge, never replace: GET .../messages' conversationMeta has
        // no other_* fields (backend), so replacing would wipe the
        // peer avatar the list fallback supplied and the header would
        // fall back to the initials disc.
        setInfo((prev) => ({
          ...prev,
          ...page.conversation,
          other_username:
            page.conversation?.other_username ?? prev?.other_username ?? null,
          other_display_name:
            page.conversation?.other_display_name ?? prev?.other_display_name ?? null,
          avatar_url:
            page.conversation?.avatar_url ?? prev?.avatar_url ?? null,
          other_avatar_url:
            page.conversation?.other_avatar_url ?? prev?.other_avatar_url ?? null,
          other_is_bot: page.conversation?.other_is_bot ?? prev?.other_is_bot,
        }));
        if (typeof page.conversation.muted === "boolean") setMuted(page.conversation.muted);
        if (
          page.conversation.other_username &&
          page.conversation.kind !== "saved"
        ) {
          setOther({
            username: page.conversation.other_username,
            name:
              page.conversation.other_display_name || page.conversation.other_username,
          });
        }
        const seen = (page.conversation as { other_last_seen?: unknown }).other_last_seen;
        if (typeof seen === "number") setLastSeenAt(seen);
        if (typeof page.conversation.other_last_read_at === "number") {
          const at = page.conversation.other_last_read_at;
          setOtherReadAt((prev) => Math.max(prev, at));
        }
        const extra = page.conversation as {
          nicknames?: NicknameMap;
          disappearing_seconds?: unknown;
          blocked?: unknown;
          other_blocked?: unknown;
        };
        if (extra.nicknames && typeof extra.nicknames === "object") {
          setNicknames(extra.nicknames);
        }
        if (typeof extra.disappearing_seconds === "number") {
          setDisappearingSeconds(extra.disappearing_seconds);
        }
        if (typeof extra.blocked === "boolean") setBlocked(extra.blocked);
        else if (typeof extra.other_blocked === "boolean") setBlocked(extra.other_blocked);
      }
    },
    [],
  );

  // Initial load + identity fallback from the conversation list.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setSlowThread(false);
    setError("");
    seenIdsRef.current = null;
    const slowTimer = window.setTimeout(() => {
      if (!cancelled) setSlowThread(true);
    }, 12_000);
    realHistoryPage(id, { limit: 50 })
      .then((page) => {
        if (cancelled) return;
        applyPage(page, false);
        setHasOlder(page.messages.length >= 50);
        markRead();
        // The thread payload carries no peer avatar (see applyPage),
        // so whenever it is missing, borrow identity + avatar from the
        // conversation list, which does include other_avatar_url.
        // This must run on the normal path too: navigating from the
        // list passes ?u=, and gating on !username skipped it exactly
        // then, leaving the header on initials.
        if (
          !page.conversation?.other_avatar_url ||
          !page.conversation?.other_username ||
          !page.conversation?.other_display_name ||
          ((page.conversation?.kind === "group" ||
            page.conversation?.kind === "channel") &&
            !page.conversation?.avatar_url)
        ) {
          realListConversations()
            .then((list) => {
              const found = list.find((c) => c.conversation_id === id);
              if (cancelled || !found) return;
              setMuted(found.muted);
              const foundExtra = found as {
                nicknames?: NicknameMap;
                disappearing_seconds?: unknown;
                blocked?: unknown;
              };
              if (foundExtra.nicknames && typeof foundExtra.nicknames === "object") {
                setNicknames(foundExtra.nicknames);
              }
              if (typeof foundExtra.disappearing_seconds === "number") {
                setDisappearingSeconds(foundExtra.disappearing_seconds);
              }
              if (typeof foundExtra.blocked === "boolean") setBlocked(foundExtra.blocked);
              setInfo((prev) => ({
                kind: found.kind,
                title: found.title,
                role: found.role,
                member_count: found.member_count,
                ...prev,
                other_username: prev?.other_username ?? found.other_username,
                other_display_name:
                  prev?.other_display_name ?? found.other_display_name,
                avatar_url: prev?.avatar_url ?? found.avatar_url ?? null,
                other_avatar_url: prev?.other_avatar_url ?? found.other_avatar_url,
                other_is_bot: prev?.other_is_bot ?? found.other_is_bot,
              }));
              if (found.other_username && found.kind !== "saved") {
                setOther({
                  username: found.other_username,
                  name: found.other_display_name || found.other_username,
                });
              }
            })
            .catch(() => {
              /* header stays generic */
            });
        }
      })
      .catch((err) => {
        if (!cancelled) setError(errorText(err, "Could not load this conversation."));
      })
      .finally(() => {
        window.clearTimeout(slowTimer);
        if (!cancelled) {
          setLoading(false);
          setSlowThread(false);
        }
      });
    return () => {
      cancelled = true;
      window.clearTimeout(slowTimer);
    };
  }, [id, username, applyPage, markRead, threadAttempt]);

  // Group/channel photo changed in the profile sheet: update the
  // header/sheet disc in place, no reload.
  useEffect(() => {
    const onAvatar = (event: Event) => {
      const detail = conversationAvatarDetail(event);
      if (detail?.conversation_id !== id) return;
      setInfo((prev) => ({
        ...prev,
        avatar_url: realAvatarUrl(detail.avatar_url),
      }));
    };
    window.addEventListener("dixlen:conversation-avatar", onAvatar);
    return () =>
      window.removeEventListener("dixlen:conversation-avatar", onAvatar);
  }, [id]);

  // Hidden messages ("hide for me") are server-side now: history
  // already excludes them, hiddenIds only covers the optimistic
  // hide in this session. Drop the old device-local list so a stale
  // entry can never hide a message the server would show.
  useEffect(() => {
    setHiddenIds([]);
    try {
      window.localStorage.removeItem(`dixlen-hidden-${id}`);
    } catch {
      /* storage unavailable */
    }
    try {
      setBody(
        window.localStorage.getItem(`dixlen-real-draft-${id}`) ??
          window.sessionStorage.getItem(`dixlen-real-draft-${id}`) ??
          "",
      );
    } catch {
      setBody("");
    }
    firstScrollRef.current = true;
    nearBottomRef.current = true;
    setReplyTo(null);
    setEditing(null);
    setPanel("none");
    setSearchOpen(false);
    setSearchQuery("");
  }, [id]);

  useEffect(() => {
    const socket = connectConversation(id, {
      onStatus: setSocketOnline,
      onOpen: (reconnected, downMs) => {
        if (!reconnected) return;
        // A blink reconnect (<3s) does not refetch history at all;
        // a short gap merges just the latest 20, only a long
        // outage pays for the full 50-message page.
        if (downMs < 3_000) return;
        realHistoryPage(id, { limit: downMs > 60_000 ? 50 : 20 })
          .then((page) => {
            applyPage(page, true);
            markRead();
          })
          .catch(() => {
            /* next reconnect retries */
          });
      },
      onEvent: (event) => {
        switch (event.type) {
          case "message:new":
            upsertMessage(event.message);
            if (event.message.sender_id !== realUser?.id) {
              setTypingName(null);
              markRead();
              notifyIncoming(
                event.message.sender?.display_name ||
                  event.message.sender?.username ||
                  peerNameRef.current,
                messagePreview(event.message, decryptedRef.current) || "New message",
              );
            }
            break;
          case "message:edited":
            upsertMessage(event.message);
            setPinned((prev) =>
              prev?.id === event.message.id ? event.message : prev,
            );
            setDecrypted((prev) => {
              if (!(event.message.id in prev)) return prev;
              const next = { ...prev };
              delete next[event.message.id];
              return next;
            });
            break;
          case "message:deleted":
            setMessages((prev) => prev.filter((m) => m.id !== event.message_id));
            setPinned((prev) => (prev?.id === event.message_id ? null : prev));
            break;
          case "reaction:update":
            setMessages((prev) =>
              prev.map((m) =>
                m.id === event.message_id ? { ...m, reactions: event.reactions } : m,
              ),
            );
            break;
          case "pin:update":
            setPinned(event.pinned_message);
            break;
          case "theme:update":
            setInfo((prev) => ({ ...prev, theme_index: event.theme_index, wallpaper_key: event.wallpaper_key, wallpaper_url: realAvatarUrl(event.wallpaper_url) }));
            break;
          case "participants:update":
            if (typeof event.member_count === "number") {
              setInfo((prev) => (prev ? { ...prev, member_count: event.member_count } : prev));
            }
            break;
          case "bot:offline":
            // Gif is a tool bot that works on-device; the backend's
            // AI-offline note must never label it "not connected".
            if (event.system_note && !isGifBotRef.current)
              setSystemNote(event.system_note);
            break;
          case "typing:start":
            if (event.user_id !== realUser?.id) {
              setTypingName(event.username);
              window.clearTimeout(typingClearRef.current);
              typingClearRef.current = window.setTimeout(() => setTypingName(null), 5000);
            }
            break;
          case "typing:stop":
            if (event.user_id !== realUser?.id) setTypingName(null);
            break;
          case "presence":
            setOnlineIds((prev) => {
              const wasOnline = prev.some((uid) => uid !== realUser?.id);
              const nowOnline = event.online.some((uid) => uid !== realUser?.id);
              if (wasOnline && !nowOnline) setLastSeenAt(Date.now());
              return event.online;
            });
            break;
          case "read":
            if (event.user_id !== realUser?.id) {
              setOtherReadAt((prev) => Math.max(prev, event.read_at));
            }
            break;
          default: {
            // Newer backend events (disappearing timer, nicknames,
            // block state) arrive before lib/real-api types them.
            const extra = event as unknown as {
              type?: string;
              disappearing_seconds?: unknown;
              seconds?: unknown;
              nicknames?: NicknameMap;
              blocked?: unknown;
            };
            if (extra.type === "disappearing:update") {
              const secs =
                typeof extra.disappearing_seconds === "number"
                  ? extra.disappearing_seconds
                  : typeof extra.seconds === "number"
                    ? extra.seconds
                    : null;
              if (secs !== null) setDisappearingSeconds(secs);
            } else if (
              extra.type === "nickname:update" &&
              extra.nicknames &&
              typeof extra.nicknames === "object"
            ) {
              setNicknames(extra.nicknames);
            } else if (
              extra.type === "block:update" &&
              typeof extra.blocked === "boolean"
            ) {
              setBlocked(extra.blocked);
            }
            break;
          }
        }
      },
    });
    socketRef.current = socket;
    return () => {
      socket.close();
      socketRef.current = null;
    };
  }, [id, realUser?.id, upsertMessage, applyPage, markRead]);

  const visibleMessages = useMemo(
    () => messages.filter((m) => !hiddenIds.includes(m.id)),
    [messages, hiddenIds],
  );

  if (seenIdsRef.current === null && visibleMessages.length > 0 && !loading) {
    seenIdsRef.current = new Set(visibleMessages.map((m) => m.id));
  }

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || visibleMessages.length === 0) return;
    if (firstScrollRef.current) {
      el.scrollTop = el.scrollHeight;
      firstScrollRef.current = false;
    } else if (nearBottomRef.current) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
      setUnreadBelow(0);
      setUnreadDividerId(null);
    } else if (visibleMessages.length > prevMsgCountRef.current) {
      const fresh = visibleMessages.slice(prevMsgCountRef.current).filter(
        (m) => m.sender_id !== realUser?.id,
      );
      if (fresh.length > 0) {
        setUnreadBelow((n) => n + fresh.length);
        setUnreadDividerId((cur) => cur ?? fresh[0].id);
      }
    }
    prevMsgCountRef.current = visibleMessages.length;
  }, [visibleMessages, typingName]);

  // Ctrl/Cmd+F = search in this chat (Telegram pattern), instead
  // of the browser find over the whole shell.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // Unread below always offers the scroll-to-bottom button, even
  // when the gap alone is under the show threshold.
  useEffect(() => {
    if (unreadBelow > 0) setShowScrollFab(true);
  }, [unreadBelow]);

  // Composer grows with the draft.
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [body]);

  const updateBody = (value: string) => {
    setBody(value);
    if (!editing) {
      try {
        if (value) window.localStorage.setItem(`dixlen-real-draft-${id}`, value);
        else window.localStorage.removeItem(`dixlen-real-draft-${id}`);
      } catch {
        /* draft stays in memory */
      }
    }
    if (value.trim()) {
      if (!typingSentRef.current) {
        typingSentRef.current = true;
        socketRef.current?.sendTyping(true);
      }
      window.clearTimeout(typingTimerRef.current);
      typingTimerRef.current = window.setTimeout(() => {
        typingSentRef.current = false;
        socketRef.current?.sendTyping(false);
      }, 2500);
    }
  };

  const jumpToMessage = useCallback((messageId: string) => {
    setFlashId(messageId);
    window.setTimeout(() => {
      document
        .getElementById(`msg-${messageId}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 30);
    window.setTimeout(() => setFlashId(null), 1400);
  }, []);

  const loadOlder = async () => {
    const oldest = messages[0];
    if (!oldest || loadingOlder) return;
    setLoadingOlder(true);
    const el = scrollRef.current;
    const prevHeight = el?.scrollHeight ?? 0;
    try {
      const page = await realHistoryPage(id, { before: tsOf(oldest.created_at), limit: 50 });
      setHasOlder(page.messages.length >= 50);
      page.messages.forEach((m) => seenIdsRef.current?.add(m.id));
      setMessages((prev) => {
        const known = new Set(prev.map((m) => m.id));
        return [...page.messages.filter((m) => !known.has(m.id)), ...prev];
      });
      requestAnimationFrame(() => {
        if (el) el.scrollTop += el.scrollHeight - prevHeight;
      });
    } catch (err) {
      setError(errorText(err, "Could not load older messages."));
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleSendResult = (res: Awaited<ReturnType<typeof realSend>>) => {
    upsertMessage(res.message);
    // Gif bot: conversion is on-device, so the backend AI-offline
    // note is wrong here and stays hidden (see lib/gif-bot.ts).
    if (!isGifBotRef.current) {
      if (res.system_note) setSystemNote(res.system_note);
      else if (res.bot_offline) {
        setSystemNote("AI replies are not connected yet, so this bot cannot answer.");
      }
    }
    nearBottomRef.current = true;
  };

  const send = async () => {
    const text = body.trim();
    if (!text || sending) return;
    // Sending must not close the keyboard: the Send button cancels
    // pointerdown/mousedown (IgComposer) so focus never leaves the
    // textarea, and we refocus here as a belt-and-braces for paths
    // that did blur (e.g. a browser ignoring the cancellation).
    const hadFocus = document.activeElement === composerRef.current;
    const refocus = () => {
      if (hadFocus) composerRef.current?.focus({ preventScroll: true });
    };
    setError("");
    if (editing) {
      setSending(true);
      try {
        // Edited text goes through the same body fields as a send,
        // so a DM edit stays ciphertext on the server.
        const fields =
          editing.kind === "text" ? await bodyFields(text) : { body: text };
        const updated = await realEditMessage(id, editing.id, fields);
        if (updated.enc) {
          setDecrypted((prev) => ({ ...prev, [updated.id]: text }));
        }
        upsertMessage(updated);
        setEditing(null);
        updateBody("");
      } catch (err) {
        setError(errorText(err, "Could not edit that message."));
      } finally {
        setSending(false);
        refocus();
      }
      return;
    }
    const clientId = newClientId();
    const optimistic: RealMessage = {
      id: `tmp-${clientId}`,
      conversation_id: id,
      sender_id: realUser?.id ?? "",
      body: text,
      kind: "text",
      reply_to_id: replyTo?.id ?? null,
      forwarded_from_id: null,
      sticker_id: null,
      media_key: null,
      media_url: null,
      media_name: null,
      media_mime: null,
      media_size: null,
      client_id: clientId,
      edited_at: null,
      deleted_at: null,
      created_at: Date.now(),
      sender_username: realUser?.username,
      reply_to: replyTo
        ? {
            id: replyTo.id,
            sender_username: replyTo.sender?.username ?? replyTo.sender_username ?? null,
            body: messagePreview(replyTo, decrypted),
            kind: replyTo.kind,
          }
        : null,
      reactions: [],
    };
    upsertMessage(optimistic);
    nearBottomRef.current = true;
    const replyId = replyTo?.id;
    updateBody("");
    setReplyTo(null);
    typingSentRef.current = false;
    socketRef.current?.sendTyping(false);
    setSending(true);
    try {
      const fields = await bodyFields(text);
      const res = await realSend(id, {
        ...fields,
        client_id: clientId,
        ...(replyId ? { reply_to_id: replyId } : {}),
      });
      if (res.message.enc) {
        setDecrypted((prev) => ({ ...prev, [res.message.id]: text }));
      }
      handleSendResult(res);
      if (isGifBotRef.current) {
        showNotice("Gif converts videos — tap “Send a video” above.");
      }
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== optimistic.id));
      updateBody(text);
      setError(errorText(err, "Message could not be sent. Your draft is kept."));
    } finally {
      setSending(false);
      refocus();
    }
  };

  // Non-text sends bypass bodyFields, so they check the same
  // peer-key-change block explicitly.
  const peerKeyChangeBlocksSend = (): boolean => {
    if (!dmKeyRef.current?.peerKeyChanged || isSaved) return false;
    setError(
      "Sending is paused: the safety number for this chat changed. Verify it, then accept the new key in the banner above the chat.",
    );
    return true;
  };

  const stickerSendingRef = useRef(false);
  const sendSticker = async (stickerId: string) => {
    if (peerKeyChangeBlocksSend()) return;
    // Double-send guard: a second tap while one is in flight is a
    // no-op (the panel disables its buttons too).
    if (stickerSendingRef.current) return;
    stickerSendingRef.current = true;
    setError("");
    const clientId = newClientId();
    // Optimistic bubble: the tap gets instant feedback instead of
    // waiting on the network; upsert swaps in the server copy by
    // client_id, and a failure removes it with an error.
    upsertMessage({
      id: `tmp-${clientId}`,
      conversation_id: id,
      sender_id: realUser?.id ?? "",
      body: null,
      kind: "sticker",
      reply_to_id: replyTo?.id ?? null,
      forwarded_from_id: null,
      sticker_id: stickerId,
      media_key: null,
      media_url: null,
      media_name: null,
      media_mime: null,
      media_size: null,
      client_id: clientId,
      edited_at: null,
      deleted_at: null,
      created_at: Date.now(),
      sender_username: realUser?.username,
      reactions: [],
    });
    nearBottomRef.current = true;
    try {
      const res = await realSend(id, {
        kind: "sticker",
        sticker_id: stickerId,
        client_id: clientId,
        ...(replyTo ? { reply_to_id: replyTo.id } : {}),
      });
      handleSendResult(res);
      setReplyTo(null);
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.client_id !== clientId));
      setError(errorText(err, "Sticker could not be sent."));
    } finally {
      stickerSendingRef.current = false;
      // Panel open = keyboard stays down (panel replaces it);
      // only refocus when sending from the keyboard state.
      if (panelRef.current === "none") {
        composerRef.current?.focus({ preventScroll: true });
      }
    }
  };

  const sendImages = async (files: File[], caption: string) => {
    if (peerKeyChangeBlocksSend()) return;
    setUploading(true);
    setError("");
    try {
      for (let i = 0; i < files.length; i++) {
        const up = await realUploadMedia(files[i]);
        // Media itself is server-readable (not E2E), so its caption
        // travels plain like the file name; encrypted fields are
        // text-message only on the backend.
        const captionFields = i === 0 && caption ? { body: caption } : {};
        const res = await realSend(id, {
          kind: up.content_type.startsWith("video/") ? "file" : "image",
          media_key: up.key,
          media_name: up.name,
          media_mime: up.content_type,
          media_size: up.size,
          client_id: newClientId(),
          ...captionFields,
          ...(i === 0 && replyTo ? { reply_to_id: replyTo.id } : {}),
        });
        if (res.message.enc && caption) {
          setDecrypted((prev) => ({ ...prev, [res.message.id]: caption }));
        }
        handleSendResult(res);
      }
      setReplyTo(null);
      setAttachOpen(false);
    } catch (err) {
      setError(errorText(err, "Media could not be sent."));
    } finally {
      setUploading(false);
    }
  };

  const sendFiles = async (files: File[]) => {
    if (peerKeyChangeBlocksSend()) return;
    setUploading(true);
    setError("");
    try {
      for (const file of files) {
        const up = await realUploadMedia(file);
        const res = await realSend(id, {
          kind: "file",
          media_key: up.key,
          media_name: up.name,
          media_mime: up.content_type,
          media_size: up.size,
          client_id: newClientId(),
          ...(replyTo ? { reply_to_id: replyTo.id } : {}),
        });
        handleSendResult(res);
      }
      setReplyTo(null);
      setAttachOpen(false);
    } catch (err) {
      setError(errorText(err, "File could not be sent."));
    } finally {
      setUploading(false);
    }
  };

  const gifSendingRef = useRef(false);
  const sendGif = async (url: string) => {
    if (peerKeyChangeBlocksSend()) return;
    if (gifSendingRef.current) return;
    gifSendingRef.current = true;
    setError("");
    try {
      const res = await realSend(id, {
        kind: "gif",
        media_url: url,
        client_id: newClientId(),
        ...(replyTo ? { reply_to_id: replyTo.id } : {}),
      });
      handleSendResult(res);
      setReplyTo(null);
    } catch (err) {
      setError(errorText(err, "GIF could not be sent."));
    } finally {
      gifSendingRef.current = false;
      if (panelRef.current === "none") {
        composerRef.current?.focus({ preventScroll: true });
      }
    }
  };

  const saveGifMessage = async (msg: RealMessage) => {
    // Built-ins save as their dixlen-gif:<id> ref; uploaded GIFs
    // (incl. Gif bot results) save by their absolute media URL.
    const url = msg.media_url?.startsWith("dixlen-gif:")
      ? msg.media_url
      : realMediaUrl(msg) || msg.media_url;
    if (!url) return;
    try {
      await saveGif(url);
      showNotice("GIF saved — find it in the GIF picker");
    } catch (err) {
      setError(errorText(err, "GIF could not be saved."));
    }
  };

  const copyGifLink = async (msg: RealMessage) => {
    const url = realMediaUrl(msg) || resolveGifUrl(msg.media_url);
    if (!url || url.startsWith("data:")) {
      showNotice("This GIF has no shareable link; save it instead.");
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      showNotice("GIF link copied");
    } catch {
      showNotice("Copy is not available here");
    }
  };

  /**
   * Gif bot reply delivery: upload the converted GIF through the
   * normal media path and post it into this thread as a regular
   * kind:"gif" message, so Save GIF / forward / the saved-GIF
   * picker all work on it. The media_name marker
   * (isGifBotMediaName) is what offers the result actions under
   * the bubble. NOTE for backend coordination: the message is
   * sent by the user because the API has no bot-insert endpoint
   * yet; a future POST .../bot-reply could take media_key here
   * and insert it as @gif without changing the conversion flow.
   */
  const deliverGifBotResult = async (
    result: GifBotResult,
    signal?: AbortSignal,
  ) => {
    // Cancel stays honest during upload: checked before the
    // upload and again before posting, so a cancelled GIF is
    // never sent into the thread.
    if (signal?.aborted) throw new GifBotCancelled();
    const up = await realUploadMedia(result.file);
    if (signal?.aborted) throw new GifBotCancelled();
    const res = await realSend(id, {
      kind: "gif",
      media_key: up.key,
      media_name: up.name,
      media_mime: "image/gif",
      media_size: up.size,
      client_id: newClientId(),
    });
    handleSendResult(res);
    showNotice(
      result.trimmed
        ? `GIF ready — made from the first ${Math.round(result.convertedSeconds)} seconds. Save it or send it to a chat.`
        : "GIF ready — save it or send it to a chat.",
    );
  };

  /**
   * Gif bot entry point: a video file sent in the Gif DM converts
   * on this device (the video never uploads), with a progress card
   * + Cancel in the thread, then deliverGifBotResult posts the
   * GIF. One conversion at a time; other chats never call this.
   */
  const handleGifBotVideo = async (file: File) => {
    if (gifBotAbortRef.current) {
      showNotice("Gif is already making a GIF — wait for it to finish.");
      return;
    }
    const controller = new AbortController();
    gifBotAbortRef.current = controller;
    setError("");
    setAttachOpen(false);
    nearBottomRef.current = true;
    setGifBotJob({
      fileName: file.name,
      progress: { stage: "reading", ratio: 0, label: "Reading your video…" },
    });
    try {
      // Progress paints at ~4Hz, not per frame: each update
      // re-renders this whole thread component.
      let lastProgressAt = 0;
      const result = await convertVideoFileToGif(file, {
        signal: controller.signal,
        onProgress: (progress) => {
          const now = Date.now();
          if (progress.ratio < 1 && now - lastProgressAt < 250) return;
          lastProgressAt = now;
          setGifBotJob({ fileName: file.name, progress });
        },
      });
      setGifBotJob({
        fileName: file.name,
        progress: {
          stage: "optimizing",
          ratio: 1,
          label: "Uploading your GIF…",
        },
      });
      await deliverGifBotResult(result, controller.signal);
    } catch (err) {
      if (err instanceof GifBotCancelled) {
        showNotice("GIF conversion cancelled. Nothing was sent.");
      } else if (err instanceof GifBotError) {
        setError(err.message);
      } else {
        setError(errorText(err, "Gif could not make that GIF. Try another video."));
      }
    } finally {
      gifBotAbortRef.current = null;
      setGifBotJob(null);
    }
  };

  const cancelGifBotJob = () => gifBotAbortRef.current?.abort();
  // Leaving the thread stops a conversion instead of letting it
  // upload into a chat nobody is looking at.
  useEffect(() => () => gifBotAbortRef.current?.abort(), []);

  /**
   * Attach-sheet routing: in the Gif DM, video files convert
   * instead of uploading as files; everything else (and every
   * other chat) keeps the normal send paths.
   */
  const handleStickerPhoto = async (file: File) => {
    if (stickerBusy) { showNotice("Sticker is already making one — wait for it to finish."); return; }
    setStickerBusy(true); setError(""); setAttachOpen(false); nearBottomRef.current = true;
    try {
      const stickerFile = await convertPhotoToSticker(file);
      const up = await realUploadMedia(stickerFile);
      const res = await realSend(id, { kind: "sticker", sticker_id: stickerIdForKey(up.key), client_id: newClientId() });
      handleSendResult(res);
      showNotice("Sticker ready — save it or add it to a pack.");
    } catch (err) {
      setError(err instanceof StickerBotError ? err.message : errorText(err, "Sticker could not make that. Try another photo."));
    } finally { setStickerBusy(false); }
  };
  const routeAttachFiles = async (files: File[]) => {
    if (isStickerBot) {
      const photos = files.filter((f) => f.type.startsWith("image/"));
      const rest = files.filter((f) => !f.type.startsWith("image/"));
      for (const photo of photos) await handleStickerPhoto(photo);
      if (rest.length > 0) await sendFiles(rest);
      return;
    }
    if (!isGifBot) return sendFiles(files);
    const videos = files.filter(isVideoFile);
    const rest = files.filter((f) => !isVideoFile(f));
    for (const video of videos) await handleGifBotVideo(video);
    if (rest.length > 0) await sendFiles(rest);
  };
  const routeAttachImages = async (files: File[], caption: string) => {
    if (isStickerBot) {
      for (const f of files.filter((x) => x.type.startsWith("image/"))) await handleStickerPhoto(f);
      const rest = files.filter((x) => !x.type.startsWith("image/"));
      if (rest.length) await sendFiles(rest); else setAttachOpen(false);
      return;
    }
    if (!isGifBot) return sendImages(files, caption);
    const videos = files.filter(isVideoFile);
    const rest = files.filter((f) => !isVideoFile(f));
    for (const video of videos) await handleGifBotVideo(video);
    if (rest.length > 0) await sendImages(rest, caption);
    else setAttachOpen(false);
  };


  // Location/contact cards from the attach sheet: plain text through
  // the same encrypted body path as a typed message.
  const sendAttachText = async (text: string) => {
    if (peerKeyChangeBlocksSend()) return;
    const clientId = newClientId();
    upsertMessage({
      id: `tmp-${clientId}`, conversation_id: id, sender_id: realUser?.id ?? "",
      body: text, kind: "text", reply_to_id: null, forwarded_from_id: null,
      sticker_id: null, media_key: null, media_url: null, media_name: null,
      media_mime: null, media_size: null, client_id: clientId, edited_at: null,
      deleted_at: null, created_at: Date.now(), sender_username: realUser?.username,
      reply_to: null, reactions: [],
    });
    nearBottomRef.current = true;
    try {
      const fields = await bodyFields(text);
      const res = await realSend(id, { ...fields, client_id: clientId });
      if (res.message.enc) setDecrypted((prev) => ({ ...prev, [res.message.id]: text }));
      handleSendResult(res);
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.client_id !== clientId));
      setError(errorText(err, "Message could not be sent."));
    }
  };

  const finishVoice = async (cancelIn: boolean) => {
    const cancel = cancelIn || peerKeyChangeBlocksSend();
    const recorder = recorderRef.current;
    window.clearInterval(voiceTimerRef.current);
    setVoiceSeconds(null);
    if (!recorder) return;
    recorderRef.current = null;
    const recording = await recorder.stop(cancel);
    if (!recording) return;
    if (recording.durationSeconds < 1) {
      showNotice("Voice message was too short.");
      return;
    }
    setVoiceSending(true);
    setError("");
    try {
      const up = await realUploadMedia(recording.file);
      const res = await realSend(id, {
        kind: "voice",
        media_key: up.key,
        media_name: up.name,
        media_mime: up.content_type,
        media_size: up.size,
        duration: recording.durationSeconds,
        client_id: newClientId(),
        ...(replyTo ? { reply_to_id: replyTo.id } : {}),
      });
      handleSendResult(res);
      setReplyTo(null);
    } catch (err) {
      setError(errorText(err, "Voice message could not be sent."));
    } finally {
      setVoiceSending(false);
    }
  };

  const startVoice = async () => {
    if (recorderRef.current) return;
    const recorder = new VoiceRecorder();
    try {
      await recorder.start();
    } catch (err) {
      // Permission denied / unsupported: honest notice, no fake UI.
      setError(err instanceof Error ? err.message : "Voice recording failed.");
      return;
    }
    recorderRef.current = recorder;
    setPanel("none");
    setVoiceSeconds(0);
    window.clearInterval(voiceTimerRef.current);
    voiceTimerRef.current = window.setInterval(() => {
      const elapsed = recorder.elapsedSeconds();
      setVoiceSeconds(Math.floor(elapsed));
      if (elapsed >= MAX_VOICE_SECONDS) void finishVoice(false);
    }, 250);
  };

  // Never leave the mic live when leaving the thread.
  useEffect(
    () => () => {
      window.clearInterval(voiceTimerRef.current);
      void recorderRef.current?.stop(true);
      recorderRef.current = null;
    },
    [],
  );

  const react = async (msg: RealMessage, emoji: string) => {
    setContextMenu(null);
    // Optimistic toggle; the server/WS response reconciles.
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== msg.id) return m;
        const reactions = [...(m.reactions ?? [])];
        const idx = reactions.findIndex((r) => r.emoji === emoji);
        if (idx >= 0 && reactions[idx].mine) {
          const next = { ...reactions[idx], count: reactions[idx].count - 1, mine: false };
          if (next.count <= 0) reactions.splice(idx, 1);
          else reactions[idx] = next;
        } else if (idx >= 0) {
          reactions[idx] = { ...reactions[idx], count: reactions[idx].count + 1, mine: true };
        } else {
          reactions.push({ emoji, count: 1, mine: true, user_ids: realUser ? [realUser.id] : [] });
        }
        return { ...m, reactions };
      }),
    );
    try {
      const reactions = await realToggleReaction(id, msg.id, emoji);
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, reactions } : m)));
    } catch (err) {
      setError(errorText(err, "Reaction could not be saved."));
    }
  };

  const togglePin = async (msg: RealMessage) => {
    const unpin = pinned?.id === msg.id;
    try {
      const next = await realPinMessage(id, unpin ? null : msg.id);
      setPinned(unpin ? null : next ?? msg);
      showNotice(unpin ? "Message unpinned" : "Message pinned");
    } catch (err) {
      setError(errorText(err, "Could not change the pinned message."));
    }
  };

  const toggleMute = async () => {
    const next = !muted;
    setMuted(next);
    try {
      await realMuteConversation(id, next);
      showNotice(next ? "Chat muted" : "Chat unmuted");
    } catch (err) {
      setMuted(!next);
      setError(errorText(err, "Could not change mute."));
    }
  };

  const openForward = async (msg: RealMessage) => {
    setForwardMsg(msg);
    try {
      const list = await realListConversations();
      // Saved Messages first in the forward picker, like Telegram.
      const ordered = [...list].sort((a, b) =>
        a.kind === "saved" ? -1 : b.kind === "saved" ? 1 : 0,
      );
      setForwardTargets(
        ordered.map((c) => ({
          id: c.conversation_id,
          title: conversationTitle(c),
          subtitle:
            c.kind === "saved"
              ? "Private to you"
              : c.kind === "group"
              ? `${c.member_count ?? 0} members`
              : c.kind === "channel"
                ? `${c.member_count ?? 0} subscribers`
                : c.other_username
                  ? `@${c.other_username}`
                  : undefined,
          avatar: <KindTile c={c} size="sm" />,
        })),
      );
    } catch (err) {
      setError(errorText(err, "Could not load chats to forward to."));
    }
  };

  const doForward = async (targetId: string) => {
    if (!forwardMsg) return;
    try {
      const forwarded = await realForwardMessage(id, forwardMsg.id, targetId);
      if (targetId === id) upsertMessage(forwarded);
      showNotice("Message forwarded");
    } catch (err) {
      setError(errorText(err, "Could not forward that message."));
    } finally {
      setForwardMsg(null);
    }
  };

  const hideForMe = async (msg: RealMessage) => {
    // Optimistic, then the server call: hide-for-me is account-wide
    // (every device), so a failure must put the message back and say
    // so instead of silently keeping a device-local hide.
    setHiddenIds((prev) => (prev.includes(msg.id) ? prev : [...prev, msg.id]));
    try {
      await hideMessageForMe(id, msg.id);
      showNotice("Hidden for you on all your devices");
    } catch (err) {
      setHiddenIds((prev) => prev.filter((x) => x !== msg.id));
      setError(errorText(err, "Could not hide that message. It is still visible to you."));
    }
  };

  const runConfirm = async () => {
    setConfirmBusy(true);
    try {
      if (deleteTarget) {
        await hideMessageForMe(id, deleteTarget.id);
        setHiddenIds((prev) => (prev.includes(deleteTarget.id) ? prev : [...prev, deleteTarget.id]));
        setDeleteTarget(null);
      } else if (confirmKind === "clear") {
        await realClearHistory(id);
        setMessages([]);
        setPinned(null);
        setConfirmKind(null);
        showNotice("History cleared");
      } else if (confirmKind === "delete") {
        await realDeleteChat(id);
        router.push("/messages");
        return;
      }
    } catch (err) {
      setError(errorText(err, "That could not be done."));
    } finally {
      setConfirmBusy(false);
    }
  };

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return visibleMessages.filter((m) => (displayBody(m) ?? "").toLowerCase().includes(q));
  }, [visibleMessages, searchQuery, displayBody]);

  const jumpSearch = (dir: 1 | -1) => {
    if (searchMatches.length === 0) return;
    const next = (searchIdx + dir + searchMatches.length) % searchMatches.length;
    setSearchIdx(next);
    jumpToMessage(searchMatches[next].id);
  };

  const status = isSaved
    ? "private to you"
    : gifBotJob
      ? "making your GIF…"
      : typingName
      ? isGroup
        ? `${typingName} is typing…`
        : "typing…"
      : isChannel
      ? `${memberCount ?? "…"} subscribers`
      : isGroup
        ? `${memberCount ?? "…"} members${!presenceHidden && onlineIds.length > 1 ? `, ${onlineIds.length} online` : ""}`
        : isGifBot
          ? "send a video, get a GIF"
          : isBot
            ? "bot"
            : presenceHidden
            ? "online status hidden"
            : otherOnline
              ? "online"
              : lastSeenLabel(lastSeenAt);

  const menuOpenedAtRef = useRef(0);
  const openContextMenu = (msg: RealMessage, x: number, y: number) => {
    // Long-press and the browser's own contextmenu can both fire
    // for one hold (Android); the second open is a no-op.
    const now = Date.now();
    if (now - menuOpenedAtRef.current < 500) return;
    menuOpenedAtRef.current = now;
    setContextMenu({ msg, x, y });
  };

  /** Read-at (own DM message the peer has read) / sent-at line. */
  const menuHeader = (msg: RealMessage): ReactNode => {
    const when = (ts: number) =>
      dayLabel(ts) === "Today" ? clockTime(ts) : `${dayLabel(ts)}, ${clockTime(ts)}`;
    const created = tsOf(msg.created_at);
    if (isMine(msg) && !isGroup && !isChannel && otherReadAt >= created && otherReadAt > 0) {
      return (
        <>
          <Ticks read />
          Read at {when(otherReadAt)}
        </>
      );
    }
    return (
      <>
        <Ticks read={false} />
        Sent at {when(created)}
        {msg.edited_at ? ` · edited ${when(tsOf(msg.edited_at))}` : ""}
      </>
    );
  };

  const translateMessage = (plain: string) => {
    setTranslation({ original: plain, text: null });
    void translateText(plain)
      .then((text) =>
        setTranslation((prev) =>
          prev?.original === plain ? { ...prev, text } : prev,
        ),
      )
      .catch(() => {
        setTranslation(null);
        showNotice("Translation isn't available right now.");
      });
  };

  const isMine = (msg: RealMessage): boolean =>
    Boolean(realUser) &&
    (msg.sender_id === realUser!.id ||
      (msg.sender?.username ?? msg.sender_username) === realUser!.username);

  const contextActions = (msg: RealMessage): ContextMenuAction[] => {
    const mine = isMine(msg);
    const actions: ContextMenuAction[] = [
      {
        key: "reply",
        label: "Reply",
        icon: menuIcons.reply,
        onClick: () => {
          setReplyTo(msg);
          setEditing(null);
          composerRef.current?.focus();
        },
      },
    ];
    const plain = displayBody(msg);
    if (plain && plain !== UNDECRYPTABLE) {
      actions.push({
        key: "copy",
        label: "Copy",
        icon: menuIcons.copy,
        onClick: () => {
          void navigator.clipboard
            ?.writeText(plain)
            .then(() => showNotice("Message copied"))
            .catch(() => showNotice("Copy is not available here"));
        },
      });
    }
    if (msg.kind === "gif" || msg.media_mime === "image/gif") {
      actions.push(
        {
          key: "save-gif",
          label: "Save GIF",
          icon: menuIcons.pin,
          onClick: () => void saveGifMessage(msg),
        },
        {
          key: "copy-gif-link",
          label: "Copy GIF link",
          icon: menuIcons.copy,
          onClick: () => void copyGifLink(msg),
        },
      );
    }
    // Encrypted messages cannot be forwarded (the ciphertext is
    // bound to this conversation's key) — omit, don't fake. Editing
    // works: the edited text is re-encrypted on send (see send()).
    if (!msg.enc) {
      actions.push({
        key: "forward",
        label: "Forward",
        icon: menuIcons.forward,
        onClick: () => void openForward(msg),
      });
    }
    actions.push(
      {
        key: "pin",
        label: pinned?.id === msg.id ? "Unpin" : "Pin",
        icon: menuIcons.pin,
        onClick: () => void togglePin(msg),
      },
    );
    if (plain && plain !== UNDECRYPTABLE) {
      actions.push({
        key: "translate",
        label: "Translate",
        icon: menuIcons.translate,
        onClick: () => translateMessage(plain),
      });
    }
    if (mine && msg.kind === "text" && !msg.deleted_at && !msg.id.startsWith("tmp-") && plain && plain !== UNDECRYPTABLE) {
      actions.push({
        key: "edit",
        label: "Edit",
        icon: menuIcons.edit,
        onClick: () => {
          setEditing(msg);
          setReplyTo(null);
          setBody(displayBody(msg) ?? "");
          composerRef.current?.focus();
        },
      });
    }
    if (!msg.id.startsWith("tmp-")) {
      actions.push({ key: "delete", label: "Delete", icon: menuIcons.delete, danger: true, onClick: () => setDeleteTarget(msg) });
    }
    return actions;
  };

  // Shared media / links / reposts for the profile sheet, derived
  // from the messages already loaded in this conversation.
  const sharedMedia: ChatSharedMedia[] = visibleMessages
    .filter((m) => (m.kind === "image" || m.kind === "gif" || (m.kind === "file" && m.media_mime?.startsWith("video/"))) && (realMediaUrl(m) || resolveGifUrl(m.media_url)))
    .map((m) => ({
      id: m.id,
      url: (resolveGifUrl(m.media_url) || realMediaUrl(m)) as string,
      label: displayBody(m) || m.media_name || (m.kind === "gif" ? "GIF" : m.media_mime?.startsWith("video/") ? "Video" : "Photo"),
    }))
    .reverse();
  const sharedLinks: ChatSharedLink[] = visibleMessages.flatMap((m) =>
    extractLinks(displayBody(m)).map((url, i) => ({
      id: `${m.id}-${i}`,
      url,
      label: `Shared by ${
        m.sender_id === realUser?.id
          ? "you"
          : m.sender?.display_name || m.sender?.username || title
      }`,
    })),
  ).reverse();
  const sharedReposts: ChatSharedRepost[] = visibleMessages
    .filter((m) => m.forwarded_from_id || m.kind === "post_share")
    .map((m) => ({
      id: m.id,
      label: messagePreview(m, decrypted) || "Shared post",
      sublabel: `Forwarded by ${
        m.sender_id === realUser?.id
          ? "you"
          : m.sender?.display_name || m.sender?.username || title
      }`,
    }))
    .reverse();

  // Double-tap heart: adds ❤️ via the existing reaction endpoint;
  // never removes (that stays on the chip / context menu).
  const heartMessage = (m: RealMessage) => {
    if (m.deleted_at || m.id.startsWith("tmp-")) return;
    const mine = (m.reactions ?? []).some((r) => r.emoji === "❤️" && r.mine);
    if (!mine) void react(m, "❤️");
  };

  const renderMessage = (m: RealMessage, i: number) => {
    const mine = isMine(m) && !isChannel;
    const prev = visibleMessages[i - 1];
    const next = visibleMessages[i + 1];
    const newDay = !prev || dayLabel(tsOf(prev.created_at)) !== dayLabel(tsOf(m.created_at));
    const senderKey = (x: RealMessage) =>
      x.sender_id || x.sender?.username || x.sender_username || "";
    const groupedWithPrev =
      !newDay &&
      prev !== undefined &&
      senderKey(prev) !== "" &&
      senderKey(prev) === senderKey(m) &&
      tsOf(m.created_at) - tsOf(prev.created_at) < 10 * 60 * 1000;
    const lastOfGroup =
      !next ||
      senderKey(next) !== senderKey(m) ||
      dayLabel(tsOf(next.created_at)) !== dayLabel(tsOf(m.created_at)) ||
      tsOf(next.created_at) - tsOf(m.created_at) >= 10 * 60 * 1000;
    const read = mine && !isGroup && otherReadAt >= tsOf(m.created_at);
    const senderName =
      m.sender?.display_name || m.sender?.username || m.sender_username || "Someone";
    const sticker = m.kind === "sticker" ? parseSticker(m.sticker_id) : null;
    const mediaUrl = realMediaUrl(m);
    const animate = seenIdsRef.current !== null && !seenIdsRef.current.has(m.id);
    const timeRow = (
      <span
        className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] font-medium leading-4 ${
          mine ? "text-white" : "text-vk-text-alt2 dark:text-vk-dark-muted2"
        }`}
      >
        {m.edited_at ? <span>edited</span> : null}
        {clockTime(tsOf(m.created_at))}
        {mine && (
          <>
            <Ticks read={read} />
            <span className="sr-only">{read ? "Read" : "Sent"}</span>
          </>
        )}
      </span>
    );

    // Legacy text share: a pre-post_share "Shared a reel by @x …
    // /reels/?id=<uuid>" text message renders as a PostShareCard.
    // plainBody is the displayed plaintext (decrypted when enc;
    // null/UNDECRYPTABLE while locked, which never parses), and
    // copy/reply keep reading that same raw body untouched.
    const plainBody = displayBody(m);
    const legacyShare =
      m.kind === "text" && plainBody && plainBody !== UNDECRYPTABLE
        ? parseLegacyReelShare(plainBody)
        : null;

    // Forwarded label, group sender name and reply quote. Inside a
    // text bubble they sit on the bubble colour; standalone (above
    // a share card / its text fallback) they carry their own.
    const messageMeta = (standalone: boolean): ReactNode => (
      <>
        {m.forwarded_from_id && (
          <p
            className={`text-xs font-semibold ${
              standalone
                ? "mb-1 text-vk-violet-ink dark:text-vk-cyan-light"
                : mine
                  ? "text-white"
                  : "text-vk-violet-ink dark:text-vk-cyan-light"
            }`}
          >
            Forwarded message
          </p>
        )}
        {isGroup && !mine && !groupedWithPrev && (
          <p
            className={`text-[13px] font-bold leading-[18px] ${standalone ? "mb-1 " : ""}${senderColor(m.sender?.username || senderName)}`}
          >
            {senderName}
          </p>
        )}
        {m.reply_to && (
          <button
            type="button"
            onClick={() => jumpToMessage(m.reply_to!.id)}
            className={`mb-1 block rounded-lg border-l-[3px] px-2 py-1 text-left text-[13px] leading-[18px] ${
              standalone
                ? `w-52 max-w-full shadow-sm ${
                    mine
                      ? "border-white/70 bg-vk-violet text-white"
                      : "border-vk-violet bg-white text-vk-text-alt dark:bg-vk-dark-alt dark:text-vk-dark-muted"
                  }`
                : `w-full ${
                    mine
                      ? "border-white/70 bg-white/15 text-white"
                      : "border-vk-violet bg-vk-violet-soft text-vk-text-alt dark:bg-vk-dark-card dark:text-vk-dark-muted"
                  }`
            }`}
          >
            <span className="block font-bold">{m.reply_to.sender_username || "Message"}</span>
            <span className="line-clamp-2">
              {m.reply_to.kind === "sticker"
                ? "Sticker"
                : m.reply_to.kind === "image"
                  ? "Photo"
                  : m.reply_to.kind === "file"
                    ? "File"
                    : m.reply_to.kind === "gif"
                      ? "GIF"
                      : m.reply_to.kind === "voice"
                        ? "Voice message"
                        : m.reply_to.kind === "story_reply"
                          ? "Story reply"
                          : m.reply_to.kind === "note_reply"
                            ? "Note reply"
                            : m.reply_to.kind === "post_share" ||
                            parseLegacyReelShare(
                              m.reply_to.enc
                                ? decrypted[m.reply_to.id]
                                : m.reply_to.body,
                            )
                          ? "Shared post"
                          : m.reply_to.enc
                            ? decrypted[m.reply_to.id] === UNDECRYPTABLE
                              ? "Message unavailable on this device"
                              : (decrypted[m.reply_to.id] ?? "Decrypting…")
                            : m.reply_to.body}
            </span>
          </button>
        )}
      </>
    );

    const textBubble = (includeMeta: boolean): ReactNode => (
      <div
        className={`px-[11px] py-[6px] shadow-sm ${
          mine
            ? `rounded-[16px] bg-vk-violet text-white ${lastOfGroup ? "dx-tail dx-tail-mine rounded-br-[5px]" : ""}`
            : `rounded-[16px] bg-white text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text ${lastOfGroup ? "dx-tail dx-tail-peer rounded-bl-[5px]" : ""}`
        }`}
      >
        {includeMeta && messageMeta(false)}
        {m.enc && displayBody(m) === UNDECRYPTABLE ? (
          <div>
            <p className="text-[15px] italic leading-5">
              Message unavailable on this device
            </p>
            {!mine && (
              <p className="mt-0.5 text-[13px] leading-[18px] opacity-80">
                Ask the sender to resend it.
              </p>
            )}
          </div>
        ) : m.enc && !displayBody(m) ? (
          <p className="text-[15px] italic leading-5">
            Decrypting…
          </p>
        ) : (
          <p dir="auto" className="whitespace-pre-wrap break-words text-[15px] leading-5">
            <LinkifiedText text={displayBody(m) ?? ""} mine={mine} />
            <span className="mt-0.5 flex justify-end" dir="ltr">{timeRow}</span>
          </p>
        )}
        {(!displayBody(m) || displayBody(m) === UNDECRYPTABLE) && (
          <p className="mt-0.5 flex justify-end">{timeRow}</p>
        )}
      </div>
    );

    let content: ReactNode;
    if (m.deleted_at) {
      content = (
        <div className={`rounded-[16px] px-[11px] py-[6px] shadow-sm ${mine ? "bg-vk-violet text-white" : "bg-white text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"}`}>
          <p className="text-[15px] italic leading-5">Message deleted</p>
        </div>
      );
    } else if (sticker) {
      content = (
        <div className="relative">
          {sticker.type === "emoji" ? (
            <span className="block text-[84px] leading-none" role="img" aria-label={`${sticker.emoji} sticker`}>
              <EmojiImg glyph={sticker.emoji} size={84} />
            </span>
          ) : sticker.type === "img" ? (
            <img src={realMediaUrl({ media_key: sticker.key }) ?? ""} alt={`Sticker from ${mine ? "you" : senderName}`}
              className="h-40 w-40 object-contain" loading="lazy" />
          ) : (
            <img
              src={assetUrl(sticker.path)}
              alt={`Artwork sticker from ${mine ? "you" : senderName}`}
              className="h-40 w-40 rounded-[24px] object-cover shadow-sm"
            />
          )}
          <span className="mt-1 flex justify-end">
            <span className="rounded-full bg-black/65 px-2 py-0.5 text-white [&_span]:text-white">
              {timeRow}
            </span>
          </span>
          {isStickerBot && sticker.type === "img" && (
            <StickerResultActions mediaKey={sticker.key} onNotice={showNotice} />
          )}
        </div>
      );
    } else if (m.kind === "story_reply") {
      // Story preview card (live summary or send-time snapshot)
      // above the reply text; expired stories say so on the card.
      const story = m.story ?? m.post;
      const authorUsername =
        story?.author?.username || story?.author_username || m.context_username;
      const expired =
        m.story_expired ??
        (!story ||
          (story.created_at
            ? story.created_at <= Date.now() - 24 * 60 * 60 * 1000
            : false));
      content = (
        <div>
          {messageMeta(true)}
          <StoryReplyCard
            label={
              mine
                ? `You replied to ${authorUsername ? `@${authorUsername}'s` : "their"} story`
                : "Replied to your story"
            }
            caption={story?.caption || m.context_text || null}
            mediaUrl={
              story?.media_url
                ? realAvatarUrl(story.media_url)
                : story?.media_key
                  ? realMediaUrl({ media_key: story.media_key })
                  : mediaUrl
            }
            mediaType={story?.media_type || m.media_mime}
            authorUsername={authorUsername}
            authorAvatarUrl={realAvatarUrl(
              story?.author?.avatar_url || story?.author_avatar_url,
            )}
            expired={expired}
          />
          <div className="mt-1.5">{textBubble(false)}</div>
        </div>
      );
    } else if (m.kind === "note_reply") {
      // The note being replied to, quoted above the reply text --
      // the snapshot keeps it readable after the note expires.
      content = (
        <div className="w-[min(18rem,100%)] min-w-[min(13.5rem,100%)]">
          {messageMeta(true)}
          <div
            className={`mb-1 w-full rounded-[16px] border px-[11px] py-[6px] shadow-sm ${
              mine
                ? "border-vk-violet/30 bg-vk-violet-soft dark:border-vk-dark-border dark:bg-vk-dark-alt"
                : "border-vk-border bg-white dark:border-vk-dark-border dark:bg-vk-dark-card"
            }`}
          >
            <p className="text-[11px] font-bold uppercase tracking-wide text-vk-text-alt2 dark:text-vk-dark-muted2">
              {mine
                ? `Note by @${m.context_username || "them"}`
                : "Your note"}
            </p>
            <p dir="auto" className="mt-0.5 whitespace-pre-wrap break-words text-sm font-medium leading-5 text-vk-text dark:text-vk-dark-text">
              {m.context_text || "Note"}
            </p>
          </div>
          {textBubble(false)}
        </div>
      );
    } else if (m.kind === "post_share" && (m.post_id || m.post?.id)) {
      const post = m.post;
      const caption = displayBody(m) || post?.caption || null;
      content = (
        <div>
          {messageMeta(true)}
          <PostShareCard
            postId={(m.post_id || post?.id) as string}
            caption={caption === UNDECRYPTABLE ? null : caption}
            mediaUrl={
              post?.media_url
                ? realAvatarUrl(post.media_url)
                : post?.media_key
                  ? realMediaUrl({ media_key: post.media_key })
                  : mediaUrl
            }
            mediaType={post?.media_type}
            authorUsername={post?.author?.username}
            authorName={post?.author?.display_name}
            authorAvatarUrl={realAvatarUrl(post?.author?.avatar_url)}
            timeRow={timeRow}
          />
          {displayBody(m) === UNDECRYPTABLE && (
            <p className="mt-1 max-w-72 text-xs leading-5 text-vk-text-alt dark:text-vk-dark-muted">
              <span className="font-semibold">Message unavailable on this device.</span>{" "}
              New messages in this chat still work.
            </p>
          )}
        </div>
      );
    } else if (legacyShare) {
      // Same card as a native share; if the post cannot be fetched
      // the original linkified text bubble renders instead. Meta
      // (reply quote etc.) sits above either outcome, once.
      content = (
        <div>
          {messageMeta(true)}
          <LegacyPostShare
            share={legacyShare}
            fallback={textBubble(false)}
            timeRow={timeRow}
          />
        </div>
      );
    } else if (m.kind === "voice" && mediaUrl) {
      content = (
        <VoiceBubble
          src={mediaUrl}
          durationSeconds={m.duration}
          mine={mine}
          timeRow={timeRow}
        />
      );
    } else if (m.kind === "gif" && (resolveGifUrl(m.media_url) || mediaUrl)) {
      const gifSrc = (resolveGifUrl(m.media_url) || mediaUrl) as string;
      // Gif bot results carry Save / Send to chat / Copy / Download
      // under the bubble (media_name marker, lib/gif-bot.ts).
      const gifBotResult = isGifBot && isGifBotMediaName(m.media_name);
      content = (
        <div>
          <div className="relative overflow-hidden rounded-[16px] shadow-sm">
            <img
              src={gifSrc}
              alt={`${gifLabel(m.media_url)}, from ${mine ? "you" : senderName}`}
              loading="lazy"
              className="max-h-72 w-64 max-w-full object-cover"
            />
            <span className="absolute bottom-2 left-2 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-bold text-white">
              GIF
            </span>
            <span className="absolute bottom-2 right-2 rounded-full bg-black/65 px-2 py-0.5 text-white [&_span]:text-white">
              {timeRow}
            </span>
          </div>
          {gifBotResult && (
            <GifBotResultActions
              downloadUrl={mediaUrl}
              downloadName={m.media_name || "dixlen.gif"}
              onSave={() => void saveGifMessage(m)}
              onSendToChat={() => void openForward(m)}
              onCopy={() => void copyGifLink(m)}
            />
          )}
        </div>
      );
    } else if (m.kind === "image" && mediaUrl) {
      content = (
        <div className={`overflow-hidden rounded-[16px] shadow-sm ${mine ? "rounded-br-[5px] bg-vk-violet text-white" : "rounded-bl-[5px] bg-white text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"}`}>
          <button
            type="button"
            onClick={() => setLightbox(mediaUrl)}
            aria-label="Open photo full screen"
            className="relative block w-full"
          >
            <img src={mediaUrl} alt={`Photo from ${mine ? "you" : senderName}${(displayBody(m) === UNDECRYPTABLE ? null : displayBody(m)) || m.media_name ? `: ${(displayBody(m) === UNDECRYPTABLE ? null : displayBody(m)) || m.media_name}` : ""}`} className="max-h-80 w-full min-w-52 object-cover" loading="lazy" />
            {!displayBody(m) && (
              <span className="absolute bottom-2 right-2 rounded-full bg-black/65 px-2 py-0.5 text-white [&_span]:text-white">
                {timeRow}
              </span>
            )}
          </button>
          {displayBody(m) && (
            <div className="px-[11px] py-[6px]">
              {displayBody(m) === UNDECRYPTABLE ? (
                <p className="max-w-72 text-[13px] leading-[18px]">
                  <span className="font-semibold">Message unavailable on this device.</span>{" "}
                  New messages in this chat still work.
                  <span className="mt-0.5 flex justify-end" dir="ltr">{timeRow}</span>
                </p>
              ) : (
                <p dir="auto" className="whitespace-pre-wrap break-words text-[15px] leading-5">
                  <LinkifiedText text={displayBody(m) ?? ""} mine={mine} />
                  <span className="mt-0.5 flex justify-end" dir="ltr">{timeRow}</span>
                </p>
              )}
            </div>
          )}
        </div>
      );
    } else if (m.kind === "file" && m.media_mime?.startsWith("video/") && mediaUrl) {
      content = (
        <div className={`overflow-hidden rounded-[16px] shadow-sm ${mine ? "rounded-br-[5px] bg-vk-violet text-white" : "rounded-bl-[5px] bg-white text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"}`}>
          <video src={mediaUrl} controls playsInline preload="metadata"
            aria-label={`Video from ${mine ? "you" : senderName}`}
            className="max-h-80 w-full min-w-52 bg-black object-contain" />
          <div className="px-[11px] py-[6px]">
            {displayBody(m) && displayBody(m) !== UNDECRYPTABLE && (
              <p dir="auto" className="whitespace-pre-wrap break-words text-[15px] leading-5">
                <LinkifiedText text={displayBody(m) ?? ""} mine={mine} />
              </p>
            )}
            <span className="mt-0.5 flex justify-end" dir="ltr">{timeRow}</span>
          </div>
        </div>
      );
    } else if (m.kind === "file") {
      content = (
        <div className={`flex items-center gap-2.5 rounded-[16px] px-[11px] py-2 shadow-sm ${mine ? "rounded-br-[5px] bg-vk-violet text-white" : "rounded-bl-[5px] bg-white text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"}`}>
          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${mine ? "bg-white/20 text-white" : "bg-vk-violet-soft text-vk-violet-ink dark:bg-vk-dark-card dark:text-vk-cyan-light"}`}>
            <IconFileDoc className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block max-w-52 truncate text-[15px] font-semibold leading-5">
              {m.media_name || "File"}
            </span>
            <span className={`block text-xs ${mine ? "text-white" : "text-vk-text-alt dark:text-vk-dark-muted"}`}>
              {fileSize(m.media_size)}
              {m.media_size ? " · " : ""}
              {timeRow}
            </span>
          </span>
          {mediaUrl && (
            <a
              href={mediaUrl}
              download={m.media_name || undefined}
              target="_blank"
              rel="noreferrer"
              aria-label={`Download ${m.media_name || "file"}`}
              className={`dx-hit dx-press flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${mine ? "bg-white/20 text-white" : "bg-vk-highlight text-vk-text dark:bg-vk-dark-card dark:text-vk-dark-text"}`}
            >
              <IconDownload className="h-5 w-5" />
            </a>
          )}
        </div>
      );
    } else {
      content = textBubble(true);
    }

    const reactions = m.reactions ?? [];
    return (
      <div key={m.id}>
        {unreadDividerId === m.id && (
          <div className="flex items-center gap-3 py-2" role="separator" aria-label="Unread messages">
            <span className="h-px flex-1 bg-vk-violet/50" aria-hidden="true" />
            <span className="text-xs font-bold text-vk-violet-ink dark:text-vk-cyan-light">Unread messages</span>
            <span className="h-px flex-1 bg-vk-violet/50" aria-hidden="true" />
          </div>
        )}
        <SwipeToReply
          onReply={() => {
            setReplyTo(m);
            setEditing(null);
            composerRef.current?.focus();
          }}
        >
          <div
            id={`msg-${m.id}`}
            className={`relative flex items-end gap-2 ${mine ? "justify-end" : "justify-start"} ${groupedWithPrev ? "mt-[2px]" : "mt-1.5"} ${animate ? `dx-msg-in ${mine ? "" : "dx-msg-in-left"}` : ""}`}
          >
            <div
              onContextMenu={(e) => {
                e.preventDefault();
                openContextMenu(m, e.clientX, e.clientY);
              }}
              onPointerDown={(e) => {
                doubleTap.onPointerDown(e);
                tapRef.current =
                  e.button === 0
                    ? { id: m.id, x: e.clientX, y: e.clientY, t: Date.now() }
                    : null;
                // Long-press works for touch AND mouse hold;
                // right-click arrives via onContextMenu above,
                // single tap/click via onPointerUp below.
                if (e.button !== 0) return;
                const { clientX, clientY } = e;
                longPressRef.current = {
                  x: clientX,
                  y: clientY,
                  timer: window.setTimeout(() => openContextMenu(m, clientX, clientY), 450),
                };
              }}
              onDoubleClick={(e) => doubleTap.onDoubleClick(m.id, () => heartMessage(m), e)}
              onPointerMove={(e) => {
                const lp = longPressRef.current;
                if (lp && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 10) {
                  window.clearTimeout(lp.timer);
                  longPressRef.current = null;
                }
                const tap = tapRef.current;
                if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 10) {
                  tapRef.current = null;
                }
              }}
              onPointerUp={(e) => {
                if (longPressRef.current) window.clearTimeout(longPressRef.current.timer);
                longPressRef.current = null;
                doubleTap.onPointerUp(e, m.id, () => heartMessage(m));
                // Single tap opens the reaction bar + menu. Inner
                // controls (photo, reply quote, reaction chip,
                // download, links) keep their own tap; a hold past
                // the long-press threshold already opened the menu.
                const tap = tapRef.current;
                tapRef.current = null;
                if (
                  !tap ||
                  tap.id !== m.id ||
                  Date.now() - tap.t > 400 ||
                  Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 10 ||
                  (e.target as HTMLElement).closest("button, a, input, textarea") ||
                  (window.getSelection()?.toString() ?? "") !== ""
                ) {
                  return;
                }
                const { clientX, clientY } = e;
                openContextMenu(m, clientX, clientY);
              }}
              onPointerCancel={() => {
                if (longPressRef.current) window.clearTimeout(longPressRef.current.timer);
                longPressRef.current = null;
                tapRef.current = null;
              }}
              onPointerLeave={(e) => {
                if (longPressRef.current) window.clearTimeout(longPressRef.current.timer);
                longPressRef.current = null;
                if (e.pointerType === "mouse") tapRef.current = null;
              }}
              className={`relative max-w-[78%] select-none sm:max-w-[68%] ${flashId === m.id ? "dx-flash rounded-[16px]" : ""}`}
              style={{ WebkitTouchCallout: "none" }}
            >
              {content}
              {doubleTap.burstId === m.id && <HeartBurst key={doubleTap.burstKey} />}
              {reactions.length > 0 && (
                <div className={`relative z-10 -mt-2.5 flex flex-wrap gap-1 px-2 ${mine ? "justify-end" : "justify-start"}`}>
                  {reactions.map((r) => (
                    <button
                      key={r.emoji}
                      type="button"
                      onClick={() => void react(m, r.emoji)}
                      aria-label={`${r.emoji} reaction, ${r.count}${r.mine ? ", including you" : ""}`}
                      aria-pressed={r.mine}
                      className={`dx-hit dx-reaction-pop dx-press flex h-7 items-center gap-1 rounded-full px-2 text-sm shadow-sm ring-1 ring-black/5 ${
                        r.mine
                          ? "bg-vk-violet text-white"
                          : "bg-white text-vk-text dark:bg-vk-dark-card dark:text-vk-dark-text"
                      }`}
                    >
                      <EmojiImg glyph={r.emoji} size={16} />
                      <span className="text-xs font-bold">{r.count}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </SwipeToReply>
      </div>
    );
  };

  const menuItem = (label: string, icon: ReactNode, onClick: () => void, opts?: { danger?: boolean }) => (
    <button key={label} type="button" role="menuitem" onClick={() => { onClick(); setMenuOpen(false); }}
      className={`flex min-h-11 w-full items-center gap-3 rounded-[14px] px-3 text-left text-[15px] font-medium hover:bg-vk-highlight dark:hover:bg-vk-dark-alt ${opts?.danger ? "text-vk-red dark:text-vk-error-light" : "text-vk-text dark:text-vk-dark-text"}`}>
      <span className={opts?.danger ? "" : "text-vk-text-alt dark:text-vk-dark-muted"}>{icon}</span>{label}
    </button>
  );

  return (
    <div
      // Edge-to-edge: negative margins cancel the shell's px-4/pt-4
      // (sm:px-6) so there is no black frame around the chat; the
      // wallpaper layer below covers the whole thread, header to
      // composer, and bubbles float on it. Desktop keeps the shell
      // padding and just rounds the wallpaper column.
      className="relative -mx-4 -mt-4 flex h-[100dvh] min-w-0 max-w-none flex-col overflow-hidden sm:-mx-6 lg:mx-0 lg:-mb-12 lg:mt-0 lg:h-[calc(100dvh-5rem)] lg:rounded-[24px]"
      style={threadStyle}
    >
      <WallpaperLayer index={wallpaperIndex} customUrl={customWallpaperUrl} fixed />
      {/* Telegram pill header: back circle left,
          identity pill CENTRED (tapping it opens the profile
          sheet), menu pill right. No dead call button. The pill always shows the peer: query params
          first, then conversation info, then the list fallback. */}
      <div className="relative z-40 flex h-[calc(60px+env(safe-area-inset-top))] shrink-0 items-center gap-2 px-3 pt-[env(safe-area-inset-top)]">
        <div className="flex shrink-0 items-center gap-2">
          <Link
            href="/messages"
            aria-label="Back to messages"
            className="dx-press flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-vk-highlight text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"
          >
            <IconChevronDown className="h-6 w-6 rotate-90" />
          </Link>
        </div>
        <button
          type="button"
          onClick={() => {
            if (!isSaved) setProfileOpen(true);
          }}
          aria-label={isSaved ? "Saved Messages, private to you" : `${title} details`}
          aria-haspopup={isSaved ? undefined : "dialog"}
          className="flex h-11 min-w-0 flex-1 items-center gap-2.5 rounded-full bg-vk-highlight py-0.5 pl-0.5 pr-3 text-left dark:bg-vk-dark-alt"
        >
          {isSaved ? (
            <SavedDisc className="h-10 w-10" />
          ) : isGroup || isChannel ? (
            <GroupDisc
              title={title}
              kind={kind}
              avatarUrl={info?.avatar_url}
              className="h-10 w-10 text-sm"
              badgeClassName="h-5 w-5 border-vk-highlight dark:border-vk-dark-alt"
            />
          ) : (
            <Avatar
              username={peerUsername ?? "?"}
              displayName={peerName}
              avatarUrl={peerAvatarUrl}
              size="sm"
              pixelSize={40}
              ring={false}
              online={otherOnline ? "online" : null}
            />
          )}
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 truncate text-[15px] font-semibold leading-5 text-vk-text dark:text-vk-dark-text ">
              <span className="min-w-0 truncate">{title}</span>
      {isBot && (
                <span className="shrink-0 rounded-full bg-vk-violet-soft px-1.5 py-0.5 text-[10px] font-bold text-vk-violet-ink dark:bg-vk-dark-card dark:text-vk-cyan-light">
                  BOT
                </span>
              )}
              {muted && (
                <>
                  <IconMute className="h-4 w-4 shrink-0 text-vk-text-alt2" aria-hidden="true" />
                  <span className="sr-only">Muted</span>
                </>
              )}
            </span>
            <span
              className="block truncate text-xs font-medium leading-4 text-vk-text-alt dark:text-vk-dark-muted "
              title={`${status}${!socketOnline && !loading ? " · reconnecting…" : ""}`}
            >
              {!socketOnline && !loading && status.length > 18
                ? "reconnecting…"
                : `${status}${!socketOnline && !loading ? " · reconnecting…" : ""}`}
            </span>
          </span>
        </button>
        <div className="relative flex shrink-0 items-center rounded-full bg-vk-highlight p-0.5 dark:bg-vk-dark-alt">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="Conversation options"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            className="dx-press flex h-11 w-11 items-center justify-center rounded-full text-vk-text hover:bg-vk-hover dark:text-vk-dark-text dark:hover:bg-vk-dark-border"
          >
            <IconDots className="h-5 w-5" />
          </button>
          {menuOpen && (
            <>
              <button
                type="button"
                aria-hidden="true"
                tabIndex={-1}
                className="fixed inset-0 z-40 cursor-default"
                onClick={() => setMenuOpen(false)}
              />
              <div ref={headerMenuRef} role="menu" aria-label="Conversation options" className="dx-menu absolute right-0 top-12 z-50 w-64">
                {!isSaved && menuItem(muted ? "Unmute" : "Mute", muted ? <IconVolume className="h-5 w-5" /> : <IconMute className="h-5 w-5" />, () => void toggleMute())}
                {menuItem("Search", <IconSearch className="h-5 w-5" />, () => setSearchOpen(true))}
                {menuItem("Change Wallpaper", <IconImage className="h-5 w-5" />, () => setThemeOpen(true))}
                {!isSaved && (<>
                  {menuItem("Clear History", <IconArchive className="h-5 w-5" />, () => setConfirmKind("clear"))}
                  {menuItem("Delete Chat", <IconDelete className="h-5 w-5" />, () => setConfirmKind("delete"), { danger: true })}
                </>)}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Bars (notify/pinned/search/bot/error/notice) stack in
          normal flow above the scroll region, in that order, so
          they can never cover each other or the first messages
          (the notify banner used to overlay both). The stack
          collapses entirely when no bar is showing. */}
      <div className="relative z-20 flex shrink-0 flex-col gap-2 pb-1 pt-1 [&:not(:has(>*))]:hidden [&>*]:mx-3 [&>.dx-pinned]:mx-0">
        <NotifyPrompt enabled={Boolean(realUser)} className="" />
      {pinned && (
        <PinnedBar
          preview={messagePreview(pinned, decrypted)}
          onJump={() => {
            if (visibleMessages.some((m) => m.id === pinned.id)) jumpToMessage(pinned.id);
            else showNotice("The pinned message is further up. Load older messages to reach it.");
          }}
          onUnpin={() => void togglePin(pinned)}
        />
      )}

      {searchOpen && (
        <div className="dx-pop flex shadow-lg items-center gap-1 rounded-full bg-vk-highlight py-1 pl-4 pr-1.5 focus-within:bg-white dark:bg-vk-dark-alt dark:focus-within:bg-vk-dark-card">
          <IconSearch className="h-5 w-5 shrink-0 text-vk-text-alt2 dark:text-vk-dark-muted" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setSearchIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setSearchOpen(false);
                setSearchQuery("");
              }
              if (e.key === "Enter") jumpSearch(1);
            }}
            placeholder="Search in conversation"
            aria-label="Search in conversation"
            autoFocus
            className="min-w-0 flex-1 bg-transparent text-base text-vk-text outline-none placeholder:text-vk-text-alt2 dark:text-vk-dark-text dark:placeholder:text-vk-dark-muted2 [&::-webkit-search-cancel-button]:hidden"
          />
          {searchQuery.trim() && (
            <span className="shrink-0 text-xs font-semibold text-vk-text-alt2 dark:text-vk-dark-muted2" role="status">
              {searchMatches.length === 0 ? "0 found" : `${searchIdx + 1} of ${searchMatches.length}`}
            </span>
          )}
          <button type="button" onClick={() => jumpSearch(-1)} aria-label="Previous match" className="dx-press flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-vk-text-alt hover:bg-vk-hover dark:text-vk-dark-muted dark:hover:bg-vk-dark-border">
            <IconChevronDown className="h-5 w-5 rotate-180" />
          </button>
          <button type="button" onClick={() => jumpSearch(1)} aria-label="Next match" className="dx-press flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-vk-text-alt hover:bg-vk-hover dark:text-vk-dark-muted dark:hover:bg-vk-dark-border">
            <IconChevronDown className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setSearchOpen(false);
              setSearchQuery("");
            }}
            aria-label="Close conversation search"
            className="dx-press flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-vk-text-alt hover:bg-vk-hover dark:text-vk-dark-muted dark:hover:bg-vk-dark-border"
          >
            <IconX className="h-4 w-4" />
          </button>
        </div>
      )}

      {dmKey?.peerKeyChanged && !isSaved && !isGroup && !isChannel && (
        <div role="alert" className="rounded-2xl shadow-lg bg-amber-50 px-4 py-3 text-sm dark:bg-amber-950/40">
          <p className="font-semibold text-vk-text dark:text-vk-dark-text">
            Safety number changed — sending is paused
          </p>
          <p className="mt-1 leading-5 text-vk-text-alt dark:text-vk-dark-muted">
            {title}&apos;s encryption key is different from the one this
            device saw before. That can happen when they switch
            devices, but it can also mean someone else is in the
            middle. Compare the safety number with them through
            another channel before you accept the new key.
          </p>
          <p className="mt-2 break-all font-mono text-[13px] leading-6 text-vk-text dark:text-vk-dark-text">
            {dmKey.safetyNumber}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              className="dx-press min-h-11 rounded-full bg-vk-violet px-4 text-sm font-semibold text-white"
              onClick={() => {
                const peer = other?.username ?? peerUsername;
                if (!peer || !dmKey) return;
                acceptPeerKey(peer, dmKey.peerJwk);
                const accepted = { ...dmKey, peerKeyChanged: false };
                dmKeyRef.current = accepted;
                setDmKey(accepted);
                setError("");
                showNotice("New safety number accepted. You can send again.");
              }}
            >
              I verified it — accept new key
            </button>
            <button
              type="button"
              className="dx-press min-h-11 rounded-full bg-black/5 px-4 text-sm font-semibold text-vk-text dark:bg-white/10 dark:text-vk-dark-text"
              onClick={() => setProfileOpen(true)}
            >
              View safety number
            </button>
          </div>
        </div>
      )}

      {dmKey?.ownKeyReauthNeeded && !isSaved && !isGroup && !isChannel && (
        <div role="alert" className="rounded-2xl shadow-lg bg-vk-violet-soft px-4 py-3 text-sm dark:bg-vk-dark-alt">
          <p className="font-semibold text-vk-text dark:text-vk-dark-text">
            Set up encryption on this device
          </p>
          <p className="mt-1 leading-5 text-vk-text-alt dark:text-vk-dark-muted">
            This account has no encryption key on the server yet.
            Publishing this device&apos;s key needs your account
            password, so a stolen session cannot quietly swap it.
          </p>
          <button
            type="button"
            className="dx-press mt-2 min-h-11 rounded-full bg-vk-violet px-4 text-sm font-semibold text-white"
            onClick={() => {
              if (!realUser?.username) return;
              void withReauthRetry(
                promptReauth,
                {
                  title: "Confirm it's you",
                  description:
                    "Publishing this device's encryption key needs your account password.",
                  confirmLabel: "Publish key",
                },
                (fields) => replacePublicKey(realUser.username, fields),
              )
                .then((done) => {
                  if (!done) return;
                  const peerForKey = other?.username;
                  if (peerForKey) {
                    void dmKeyFor(realUser.username, peerForKey, id).then((key) => {
                      if (key) {
                        dmKeyRef.current = key;
                        setDmKey(key);
                      }
                      setEncChecked(true);
                    });
                  }
                  showNotice("Encryption is set up on this device.");
                })
                .catch(() =>
                  showNotice("Could not publish this device's key. Try again."),
                );
            }}
          >
            Publish this device&apos;s key
          </button>
        </div>
      )}

      {dmKey?.ownKeyMismatch && !isSaved && !isGroup && !isChannel && (
        <div role="alert" className="rounded-2xl shadow-lg bg-vk-violet-soft px-4 py-3 text-sm dark:bg-vk-dark-alt">
          <p className="font-semibold text-vk-text dark:text-vk-dark-text">
            This device can’t read older messages
          </p>
          <p className="mt-1 leading-5 text-vk-text-alt dark:text-vk-dark-muted">
            Older messages in this chat were sent to another device
            or browser. Restore your backup in Settings, or set up
            this device instead — new messages will work here, older
            ones will stay unavailable.
          </p>
          <button
            type="button"
            className="dx-press mt-2 min-h-11 rounded-full bg-vk-violet px-4 text-sm font-semibold text-white"
            onClick={() => {
              if (!realUser?.username) return;
              void withReauthRetry(
                promptReauth,
                {
                  title: "Confirm it's you",
                  description:
                    "Making this device your registered encryption device replaces the key other people encrypt to. Enter your account password to continue.",
                  confirmLabel: "Use this device",
                },
                (fields) => replacePublicKey(realUser.username, fields),
              )
                .then((done) => {
                  if (!done) return;
                  dmKeyRef.current = null;
                  encCheckedAtRef.current = 0;
                  setDmKey(null);
                  setEncChecked(false);
                  setDecrypted((prev) =>
                    Object.fromEntries(
                      Object.entries(prev).filter(([, v]) => v !== UNDECRYPTABLE),
                    ),
                  );
                  showNotice("This device is now set up for this chat.");
                  // Re-resolve with the peer key.
                  const peerForKey = other?.username;
                  if (peerForKey) {
                    void dmKeyFor(realUser.username, peerForKey, id).then((key) => {
                      if (key) {
                        dmKeyRef.current = key;
                        setDmKey(key);
                      }
                      setEncChecked(true);
                    });
                  }
                })
                .catch(() => showNotice("Could not register this device. Try again."));
            }}
          >
            Use this device
          </button>
        </div>
      )}

      {isStickerBot ? (
        <StickerBotBanner busy={stickerBusy} onPickPhoto={(file) => void handleStickerPhoto(file)} />
      ) : isGifBot ? (
        <GifBotBanner
          busy={gifBotJob !== null}
          onPickVideo={(file) => void handleGifBotVideo(file)}
        />
      ) : (
        isBot && (
          <p role="status" className="rounded-2xl shadow-lg bg-vk-violet-soft px-4 py-2.5 text-sm font-medium text-vk-violet-dark dark:bg-vk-dark-alt dark:text-vk-cyan-light">
            {systemNote ||
              "This is an AI bot account. AI replies are not connected yet, so it cannot answer for now."}
          </p>
        )
      )}

      {error && (
        <p role="alert" className="rounded-[10px] shadow-lg border border-vk-error/30 bg-red-50 px-4 py-2.5 text-sm font-medium text-vk-error dark:text-vk-error-light dark:bg-red-950/40">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="dx-pop rounded-2xl shadow-lg bg-vk-text px-4 py-2 text-center text-sm font-medium text-white dark:bg-vk-dark-alt dark:text-vk-dark-text">
          {notice}
        </p>
      )}
      </div>

      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
            nearBottomRef.current = gap < 120;
            setShowScrollFab(gap > 320);
            if (gap < 120) {
              setUnreadBelow(0);
              setUnreadDividerId(null);
            }
          }}
          className="relative h-full scroll-pb-24 scroll-pt-14 overflow-y-auto overscroll-contain px-2.5 pb-24 pt-3 sm:px-4"
          aria-label="Messages"
        >
          {loading && slowThread ? (
            <div className="px-4 py-10 text-center" role="alert">
              <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
                This conversation is taking too long to load
              </h2>
              <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
                The Dixlen server has not answered yet. Your messages
                are safe — this is a connection problem.
              </p>
              <button
                type="button"
                onClick={() => setThreadAttempt((n) => n + 1)}
                className="dx-btn dx-btn-primary mt-4 min-h-11 px-5"
              >
                Try again
              </button>
            </div>
          ) : loading ? (
            <div className="space-y-3" aria-label="Loading messages">
              <span className="dx-skeleton block h-9 w-3/5 rounded-[16px]" />
              <span className="dx-skeleton ml-auto block h-9 w-2/5 rounded-[16px]" />
              <span className="dx-skeleton block h-9 w-1/2 rounded-[16px]" />
            </div>
          ) : visibleMessages.length === 0 && !gifBotJob && !error ? (
            <div className="mx-auto flex max-w-sm flex-col items-center px-4 pb-2 pt-8 text-center">
              {isSaved ? (
                <SavedDisc className="h-[100px] w-[100px]" />
              ) : isGroup || isChannel ? (
                <GroupDisc
                  title={title}
                  kind={kind}
                  avatarUrl={info?.avatar_url}
                  className="h-[100px] w-[100px] text-3xl"
                  badgeClassName={null}
                />
              ) : (
                <Avatar username={peerUsername ?? "?"} displayName={peerName} avatarUrl={peerAvatarUrl} size="lg" ring={false} />
              )}
              <h2 className="mt-3 text-lg font-bold text-vk-text dark:text-vk-dark-text">{title}</h2>
              <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">{status}</p>
              <p className="mt-2 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
                {isSaved
                  ? "Your private space. Save messages, links and media here; only you can see them."
                  : isGifBot
                    ? "Send Gif a video with the button above and it will reply with a GIF you can save and use in any chat."
                    : "This is the beginning of your conversation."}
              </p>
            </div>
          ) : (
            <>
              {hasOlder && (
                <div className="pb-2 text-center">
                  <button
                    type="button"
                    onClick={() => void loadOlder()}
                    disabled={loadingOlder}
                    className="dx-btn dx-btn-secondary min-h-11 px-4"
                  >
                    {loadingOlder ? "Loading…" : "Load older messages"}
                  </button>
                </div>
              )}
              {(() => {
                // Day sections: each section owns a sticky date
                // pill, so the current day stays pinned at the top
                // of the scroll region until the next day pushes
                // it away (telegram-tt pattern).
                const sections: { label: string; items: { m: RealMessage; i: number }[] }[] = [];
                visibleMessages.forEach((m, i) => {
                  const label = dayLabel(tsOf(m.created_at));
                  const last = sections[sections.length - 1];
                  if (last && last.label === label) last.items.push({ m, i });
                  else sections.push({ label, items: [{ m, i }] });
                });
                return sections.map((section) => (
                  <section key={`${section.label}-${section.items[0].m.id}`} aria-label={section.label}>
                    <StickyDateDivider label={section.label} />
                    {section.items.map(({ m, i }) => renderMessage(m, i))}
                  </section>
                ));
              })()}
              {typingName && !isChannel && !isSaved && (
                <TypingBubble name={isGroup ? typingName : null} />
              )}
              {gifBotJob && (
                <GifBotProgressCard
                  fileName={gifBotJob.fileName}
                  progress={gifBotJob.progress}
                  onCancel={cancelGifBotJob}
                />
              )}
            </>
          )}
        </div>
        {showScrollFab && (
          <button
            type="button"
            aria-label={unreadBelow > 0 ? `Scroll to bottom, ${unreadBelow} unread` : "Scroll to bottom"}
            onClick={() => {
              const el = scrollRef.current;
              if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
              setUnreadBelow(0);
              setUnreadDividerId(null);
            }}
            className="dx-fab-pop dx-press absolute bottom-3 right-2.5 z-30 flex h-11 w-11 items-center justify-center rounded-full bg-white/95 text-vk-text shadow-lg ring-1 ring-black/10 backdrop-blur dark:bg-vk-dark-alt/95 dark:text-vk-dark-text sm:right-3"
          >
            <IconChevronDown className="h-6 w-6" />
            {unreadBelow > 0 && (
              <span className="absolute -top-1.5 right-0 flex h-5 min-w-5 items-center justify-center rounded-full bg-vk-violet px-1 text-[11px] font-bold text-white">
                {unreadBelow > 99 ? "99+" : unreadBelow}
              </span>
            )}
          </button>
        )}
      </div>

      {!canPost ? (
        <div className="relative z-10 shrink-0 px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-2 lg:pb-3">
          <button
            type="button"
            onClick={() => void toggleMute()}
            className="dx-press flex h-12 w-full items-center justify-center gap-2 rounded-full bg-vk-highlight text-[15px] font-semibold text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"
          >
            {muted ? <IconVolume className="h-5 w-5" /> : <IconMute className="h-5 w-5" />}
            {muted ? "Unmute" : "Mute"}
          </button>
          <p className="mt-1.5 text-center text-xs text-vk-text-alt2 dark:text-vk-dark-muted2">
            Only the channel owner and admins can post here.
          </p>
        </div>
      ) : (
        <form
          className="relative z-10 shrink-0 px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-2 lg:pb-3"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          {(replyTo || editing) && (
            <div className="mb-2 flex items-center gap-3 rounded-2xl bg-vk-highlight px-4 py-2.5 dark:bg-vk-dark-alt">
              <span className="h-9 w-1 shrink-0 rounded-full bg-vk-violet" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-bold text-vk-violet-ink dark:text-vk-cyan-light">
                  {editing
                    ? "Edit message"
                    : `Reply to ${replyTo!.sender?.display_name || replyTo!.sender?.username || replyTo!.sender_username || title}`}
                </span>
                <span className="block truncate text-sm text-vk-text-alt dark:text-vk-dark-muted">
                  {messagePreview(editing ?? replyTo, decrypted)}
                </span>
              </span>
              <button
                type="button"
                onClick={() => {
                  setReplyTo(null);
                  if (editing) {
                    setEditing(null);
                    updateBody("");
                  }
                }}
                aria-label={editing ? "Cancel edit" : "Cancel reply"}
                className="dx-icon-btn shrink-0"
              >
                <IconX className="h-5 w-5" />
              </button>
            </div>
          )}

          {voiceSeconds !== null ? (
            <VoiceRecordingBar
              seconds={voiceSeconds}
              sending={voiceSending}
              onCancel={() => void finishVoice(true)}
              onSend={() => void finishVoice(false)}
            />
          ) : (
          <TelegramComposer
            value={body}
            onChange={updateBody}
            textareaRef={composerRef}
            editing={Boolean(editing)}
            sending={sending}
            maxLength={4000}
            onEnterSend={() => void send()}
            onToggleStickers={() => {
              // Telegram toggle: opening the panel closes the
              // keyboard (blur), tapping again brings it back.
              if (panel === "none") {
                composerRef.current?.blur();
                setPanel("picker");
              } else {
                setPanel("none");
                composerRef.current?.focus({ preventScroll: true });
              }
            }}
            stickersOpen={panel !== "none"}
            onComposerFocus={() => setPanel("none")}
            onAttach={() => setAttachOpen(true)}
            onMic={() => void startVoice()}
            micLabel="Record a voice message"
          />
          )}

          {panel !== "none" && voiceSeconds === null && (
            // Below the composer, where the keyboard was. Emoji
            // insert at the cursor without refocusing, so the
            // keyboard stays down and the panel stays open.
            <ChatEmojiPanel
              onPickEmoji={(emoji) => {
                const el = composerRef.current;
                const start = el?.selectionStart ?? body.length;
                const end = el?.selectionEnd ?? body.length;
                updateBody(body.slice(0, start) + emoji + body.slice(end));
                requestAnimationFrame(() => {
                  el?.setSelectionRange(start + emoji.length, start + emoji.length);
                });
              }}
              onPickSticker={(stickerId) => sendSticker(stickerId)}
              onPickGif={(url) => sendGif(url)}
            />
          )}
          {panel === "none" && (
            <p className="mt-1.5 hidden px-2 text-xs text-vk-text-alt2 dark:text-vk-dark-muted2 sm:block">
              Enter to send. Shift+Enter for a new line.
            </p>
          )}
        </form>
      )}

      <ChatProfileSheet
        open={profileOpen && !isSaved}
        onClose={() => setProfileOpen(false)}
        mode="real"
        title={title}
        username={isGroup || isChannel ? null : other?.username ?? null}
        avatarUrl={peerAvatarUrl}
        avatarNode={
          isGroup || isChannel ? (
            <GroupDisc
              title={title}
              kind={kind}
              avatarUrl={info?.avatar_url}
              className="h-[100px] w-[100px] text-3xl"
              badgeClassName="h-7 w-7 border-white dark:border-vk-dark-card"
              iconClassName="h-4 w-4"
            />
          ) : undefined
        }
        conversationId={id}
        conversationKind={isGroup || isChannel ? kind : null}
        myRole={isGroup || isChannel ? role : null}
        groupAvatarUrl={isGroup || isChannel ? (info?.avatar_url ?? null) : null}
        onGroupAvatarChanged={(url) =>
          setInfo((prev) => ({ ...prev, avatar_url: realAvatarUrl(url) }))
        }
        status={status}
        muted={muted}
        onToggleMute={() => void toggleMute()}
        onSearch={() => setSearchOpen(true)}
        onOptions={() => setMenuOpen(true)}
        profileHref={
          !isGroup && !isChannel && other ? `/u/${other.username}` : null
        }
        wallpaperIndex={wallpaperIndex}
        onPickWallpaper={(i) => void applyTheme(i, null)}
        disappearingSeconds={disappearingSeconds}
        onSetDisappearing={async (seconds) => {
          const res = await setDisappearing(id, seconds);
          setDisappearingSeconds(
            typeof res.disappearing_seconds === "number"
              ? res.disappearing_seconds
              : seconds,
          );
        }}
        nickname={peerNickname}
        onSetNickname={async (nickname) => {
          if (!other) throw new Error("Peer is still loading. Try again in a moment.");
          await setConversationNickname(id, other.username, nickname);
          setNicknames((prev) => {
            const next = { ...prev };
            if (nickname) next[other.username] = nickname;
            else delete next[other.username];
            return next;
          });
        }}
        blocked={blocked}
        onToggleBlock={async () => {
          if (!other) throw new Error("Peer is still loading. Try again in a moment.");
          const next = await toggleBlockUser(other.username);
          setBlocked(next);
          return next;
        }}
        onReport={async (reason) => {
          if (!other) throw new Error("Peer is still loading. Try again in a moment.");
          await reportUser(other.username, reason);
        }}
        onCreateGroup={
          other && !isGroup && !isChannel
            ? () => {
                writeGroupHandoff(other.username, other.name);
                router.push(
                  `/messages?create=group&with=${encodeURIComponent(other.username)}`,
                );
              }
            : undefined
        }
        encryption={{
          state: encState,
          safetyNumber: dmKey?.safetyNumber ?? null,
        }}
        media={sharedMedia}
        links={sharedLinks}
        reposts={sharedReposts}
        onOpenMedia={(url) => {
          setProfileOpen(false);
          setLightbox(url);
        }}
      />

      <AttachSheet
        open={attachOpen}
        busy={uploading}
        onClose={() => setAttachOpen(false)}
        onSendImages={(files, caption) => void routeAttachImages(files, caption)}
        onSendFiles={(files) => void routeAttachFiles(files)}
        onSendText={(text) => void sendAttachText(text)}
      />

      <ForwardPicker
        open={forwardMsg !== null}
        targets={forwardTargets}
        onPick={(targetId) => void doForward(targetId)}
        onClose={() => setForwardMsg(null)}
      />

      {contextMenu && (
        <MessageContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          myReactions={
            new Set((contextMenu.msg.reactions ?? []).filter((r) => r.mine).map((r) => r.emoji))
          }
          header={menuHeader(contextMenu.msg)}
          actions={contextActions(contextMenu.msg)}
          onReact={(emoji) => void react(contextMenu.msg, emoji)}
          onClose={() => setContextMenu(null)}
        />
      )}

      {translation && (
        <div className="fixed inset-0 z-[96] flex items-end justify-center bg-black/45 px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 sm:items-center sm:pb-3" role="dialog" aria-modal="true" aria-label="Translation">
          <button
            type="button"
            aria-hidden="true"
            tabIndex={-1}
            onClick={() => setTranslation(null)}
            className="dx-fade-in absolute inset-0 cursor-default"
          />
          <div
            ref={translationRef}
            className="dx-pop relative max-h-[80dvh] w-full max-w-sm overflow-y-auto rounded-[24px] bg-white p-5 shadow-vk-over dark:bg-vk-dark-card"
          >
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
                Translation
              </h2>
              <button
                type="button"
                onClick={() => setTranslation(null)}
                aria-label="Close translation"
                className="dx-press flex h-11 w-11 items-center justify-center rounded-full text-vk-text-alt hover:bg-vk-highlight dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
              >
                <IconX className="h-5 w-5" />
              </button>
            </div>
            <p dir="auto" className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
              {translation.original}
            </p>
            <div className="my-3 border-t border-vk-divider dark:border-vk-dark-border" aria-hidden="true" />
            {translation.text === null ? (
              <p role="status" className="text-[15px] leading-6 text-vk-text-alt dark:text-vk-dark-muted">
                Translating…
              </p>
            ) : (
              <p dir="auto" className="whitespace-pre-wrap break-words text-[15px] leading-6 text-vk-text dark:text-vk-dark-text">
                {translation.text}
              </p>
            )}
            <p className="mt-3 text-xs text-vk-text-alt2 dark:text-vk-dark-muted2">
              Translated with an online service.
            </p>
            {translation.text !== null && (
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard
                    ?.writeText(translation.text ?? "")
                    .then(() => showNotice("Translation copied"))
                    .catch(() => showNotice("Copy is not available here"));
                }}
                className="dx-btn dx-btn-secondary mt-3 min-h-11 w-full"
              >
                Copy translation
              </button>
            )}
          </div>
        </div>
      )}

      <ThemePickerSheet open={themeOpen} index={sharedTheme ? (info?.theme_index ?? null) : wallpaperIndex} customUrl={customWallpaperUrl} busy={themeBusy}
        onClose={() => setThemeOpen(false)} onPick={(i) => void applyTheme(i, null)} onUpload={(f) => void uploadWallpaper(f)} onRemove={() => void applyTheme(null, null)} />
      {(confirmKind || deleteTarget) && (
        <ConfirmDialog
          title={
            deleteTarget
              ? "Delete message"
              : confirmKind === "clear"
                ? "Clear history?"
                : "Delete chat?"
          }
          body={
            deleteTarget
              ? "This message will be deleted only for you. The other person will still see it."
              : confirmKind === "clear"
                ? "All messages in this chat will be cleared for you. This cannot be undone."
                : `“${title}” and its history will be deleted for you. This cannot be undone.`
          }
          confirmLabel={confirmKind === "clear" ? "Clear" : "Delete"}
          danger
          busy={confirmBusy}
          onConfirm={() => void runConfirm()}
          onClose={() => {
            setConfirmKind(null);
            setDeleteTarget(null);
          }}
        />
      )}

      {lightbox && (
        <div ref={lightboxRef} className="fixed inset-0 z-[96] flex items-center justify-center bg-black/90 p-4" role="dialog" aria-modal="true" aria-label="Photo">
          <button
            type="button"
            aria-hidden="true"
            tabIndex={-1}
            onClick={() => setLightbox(null)}
            className="absolute inset-0 cursor-default"
          />
          <img key={lightbox} src={lightbox} alt="Photo, full screen" className="dx-fade-in relative max-h-full max-w-full rounded-2xl object-contain" />
          <button
            type="button"
            onClick={() => setLightbox(null)}
            aria-label="Close"
            className="dx-press absolute right-4 top-[calc(1rem+env(safe-area-inset-top))] flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white"
          >
            <IconX className="h-6 w-6" />
          </button>
        </div>
      )}
    </div>
  );
}
