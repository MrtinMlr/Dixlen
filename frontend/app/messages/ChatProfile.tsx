"use client";

// Shared chat extras (2026-12-12 orders): the IG-DM-style profile
// sheet opened from the centred thread header pill, the one-time
// notification-permission prompt, double-tap heart handling, the
// visualViewport thread height, and the small fetch helpers for the
// nickname / disappearing / block / report endpoints (lib/real-api
// is read-only for this workstream, so these live here). Everything
// backend-shaped is defensive: fields may be absent until the
// parallel backend lands, and failures surface as honest messages.

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { Avatar } from "../../components/Avatar";
import {
  IconBell,
  IconCamera,
  IconCheck,
  IconChevronRight,
  IconClock,
  IconDots,
  IconIgHeart,
  IconLink,
  IconDelete,
  IconLeaveGroup,
  IconLock,
  IconMute,
  IconRemoveUser,
  IconReport,
  IconSearch,
  IconUser,
  IconUserPlus,
  IconUsers,
  IconX,
} from "../../components/icons";
import {
  REAL_API_URL,
  RealApiError,
  fetchWithRealAuth,
  getRealToken,
  getStoredRealUser,
  realAvatarUrl,
  realListConversations,
  realSearchUsers,
  uploadConversationAvatar,
  type RealUser,
} from "../../lib/real-api";
import {
  addParticipants,
  deleteGroup,
  leaveConversation,
  listParticipants,
  removeParticipant,
  type ConversationParticipant,
} from "../../lib/group-api";
import { Sheet, WALLPAPERS, WallpaperLayer } from "./ChatBits";

// --- Backend helpers -----------------------------------------------------

async function chatApi<T>(
  path: string,
  method: string,
  body?: unknown,
): Promise<T> {
  const token = getRealToken();
  let res: Response;
  try {
    res = await fetchWithRealAuth(`${REAL_API_URL}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Could not reach the Dixlen server. Check your connection.");
  }
  const data = (await res.json().catch(() => ({}))) as {
    error?: { message?: string };
  } & T;
  if (!res.ok) {
    throw new Error(data.error?.message ?? `Request failed (${res.status})`);
  }
  return data;
}

export function setConversationNickname(
  conversationId: string,
  username: string,
  nickname: string,
): Promise<unknown> {
  return chatApi(`/conversations/${encodeURIComponent(conversationId)}/nickname`, "PUT", {
    username,
    nickname,
  });
}

export function setDisappearing(
  conversationId: string,
  seconds: number,
): Promise<{ disappearing_seconds?: number }> {
  return chatApi(`/conversations/${encodeURIComponent(conversationId)}/disappearing`, "PUT", {
    seconds,
  });
}

export async function toggleBlockUser(username: string): Promise<boolean> {
  const res = await chatApi<{ blocked?: boolean }>(
    `/users/${encodeURIComponent(username)}/block`,
    "POST",
    {},
  );
  return Boolean(res.blocked);
}

export function reportUser(username: string, reason: string): Promise<unknown> {
  return chatApi(`/users/${encodeURIComponent(username)}/report`, "POST", { reason });
}

/** Create a group with the peer preselected (messages-page handoff). */
export async function createGroupWith(
  title: string,
  usernames: string[],
): Promise<string> {
  const res = await chatApi<{ conversation_id: string }>("/conversations/group", "POST", {
    title: title.trim(),
    usernames: usernames.map((u) => u.trim().toLowerCase().replace(/^@/, "")),
  });
  return res.conversation_id;
}

// --- Group-create handoff --------------------------------------------------
// NewMessageSheet has no preselect API, so "Create a group chat" in a
// thread stores the peer here and navigates to /messages?create=group;
// the messages page picks it up and opens its group flow with the
// peer already added.

export const GROUP_HANDOFF_KEY = "dixlen-group-handoff";

export function writeGroupHandoff(username: string, displayName?: string | null) {
  try {
    window.localStorage.setItem(
      GROUP_HANDOFF_KEY,
      JSON.stringify({ username, displayName: displayName ?? null, at: Date.now() }),
    );
  } catch {
    /* the query param still carries the username */
  }
}

export function readGroupHandoff(): { username: string; displayName: string | null } | null {
  try {
    const raw = window.localStorage.getItem(GROUP_HANDOFF_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { username?: string; displayName?: string | null };
    return parsed.username
      ? { username: parsed.username, displayName: parsed.displayName ?? null }
      : null;
  } catch {
    return null;
  }
}

export function clearGroupHandoff() {
  try {
    window.localStorage.removeItem(GROUP_HANDOFF_KEY);
  } catch {
    /* nothing to clear */
  }
}

// --- Notification permission ----------------------------------------------

const NOTIFY_DISMISSED_KEY = "dixlen-notify-prompt-dismissed";

/**
 * One-time in-app prompt, shown on first entering chat with a real
 * session. Dismissal or denial is remembered forever (localStorage);
 * a granted permission never shows it again either.
 */
export function NotifyPrompt({
  enabled,
  className = "mb-3 mt-2",
}: {
  enabled: boolean;
  /** Margin override: the thread's in-flow bar stack passes "" so
   * the stack's own gap/padding is the only spacing. */
  className?: string;
}) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    try {
      if (typeof Notification === "undefined") return;
      if (Notification.permission !== "default") return;
      if (window.localStorage.getItem(NOTIFY_DISMISSED_KEY)) return;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- permission state is browser-only, read on mount
      setVisible(true);
    } catch {
      /* notifications unsupported here */
    }
  }, [enabled]);

  if (!visible) return null;

  const dismiss = () => {
    try {
      window.localStorage.setItem(NOTIFY_DISMISSED_KEY, "1");
    } catch {
      /* still hide for this session */
    }
    setVisible(false);
  };

  const enable = async () => {
    try {
      await Notification.requestPermission();
    } catch {
      /* browser refused; never nag again */
    }
    dismiss();
  };

  return (
    <div
      role="status"
      className={`dx-pop flex items-center gap-3 rounded-[20px] bg-vk-highlight px-4 py-3 dark:bg-vk-dark-alt ${className}`}
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-vk-violet text-white">
        <IconBell className="h-5 w-5" />
      </span>
      <p className="min-w-0 flex-1 text-sm leading-5 text-vk-text dark:text-vk-dark-text">
        <span className="font-semibold">Get notified about new messages?</span>{" "}
        <span className="text-vk-text-alt dark:text-vk-dark-muted">
          Dixlen can show a notification while this tab is in the background.
        </span>
      </p>
      <span className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={dismiss}
          className="dx-press min-h-11 rounded-full px-3 text-sm font-semibold text-vk-text-alt hover:bg-vk-hover dark:text-vk-dark-muted dark:hover:bg-vk-dark-border"
        >
          Not now
        </button>
        <button
          type="button"
          onClick={() => void enable()}
          className="dx-press min-h-11 rounded-full bg-vk-violet px-4 text-sm font-semibold text-white"
        >
          Enable
        </button>
      </span>
    </div>
  );
}

/** Fire a system notification for an incoming message in a hidden tab. */
export function notifyIncoming(title: string, body: string) {
  try {
    if (typeof Notification === "undefined") return;
    if (Notification.permission !== "granted") return;
    if (!document.hidden) return;
    const notification = new Notification(title, { body: body.slice(0, 140) });
    notification.onclick = () => window.focus();
  } catch {
    /* notification construction can throw on some mobile browsers */
  }
}

// --- visualViewport thread height -------------------------------------------
// On mobile the thread fills the visual viewport (minus the shell's
// 1rem top padding) so the composer sits above the on-screen
// keyboard on iOS too, where 100dvh does not shrink. Desktop keeps
// its class-based height (no inline style).

export function useThreadViewportStyle(): CSSProperties | undefined {
  const [height, setHeight] = useState<number | null>(null);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      setHeight(window.innerWidth < 1024 ? Math.max(320, vv.height - 16) : null);
    };
    update();
    vv.addEventListener("resize", update);
    window.addEventListener("resize", update);
    return () => {
      vv.removeEventListener("resize", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  return height === null ? undefined : { height: `${height}px` };
}

// --- Double-tap heart --------------------------------------------------------
// Touch: two short taps on the same bubble within 320ms. Mouse:
// double-click. Long-press (450ms) and swipe-to-reply (movement)
// cancel a tap, so the three gestures do not fight. The heart only
// ever adds (Instagram behaviour); removing stays on the reaction
// chip / context menu.

export function useDoubleTapHeart() {
  const [burstId, setBurstId] = useState<string | null>(null);
  const [burstKey, setBurstKey] = useState(0);
  const downRef = useRef<{ x: number; y: number; t: number; type: string } | null>(null);
  const lastTapRef = useRef<{ id: string; t: number; x: number; y: number } | null>(null);
  const lastPointerTypeRef = useRef<string>("mouse");
  const burstTimerRef = useRef(0);

  const burst = useCallback((id: string) => {
    setBurstId(id);
    setBurstKey((k) => k + 1);
    window.clearTimeout(burstTimerRef.current);
    burstTimerRef.current = window.setTimeout(() => setBurstId(null), 850);
  }, []);

  const onPointerDown = useCallback((e: ReactPointerEvent) => {
    lastPointerTypeRef.current = e.pointerType;
    downRef.current = { x: e.clientX, y: e.clientY, t: Date.now(), type: e.pointerType };
  }, []);

  const onPointerUp = useCallback(
    (e: ReactPointerEvent, id: string, onHeart: () => void) => {
      const down = downRef.current;
      downRef.current = null;
      if (!down || down.type === "mouse") return;
      // Taps on inner controls (photo, reply quote, reaction chip,
      // download) belong to those controls, not the heart gesture.
      if ((e.target as HTMLElement).closest("button, a, input, textarea")) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      if (moved > 12 || Date.now() - down.t > 350) {
        lastTapRef.current = null;
        return;
      }
      const now = Date.now();
      const last = lastTapRef.current;
      if (
        last &&
        last.id === id &&
        now - last.t < 320 &&
        Math.hypot(e.clientX - last.x, e.clientY - last.y) < 48
      ) {
        lastTapRef.current = null;
        burst(id);
        onHeart();
      } else {
        lastTapRef.current = { id, t: now, x: e.clientX, y: e.clientY };
      }
    },
    [burst],
  );

  const onDoubleClick = useCallback(
    (id: string, onHeart: () => void, e?: React.MouseEvent) => {
      if (e && (e.target as HTMLElement).closest("button, a, input, textarea")) return;
      // Touch double-taps already fired via pointerup; some browsers
      // also synthesise dblclick after them — do not heart twice.
      if (lastPointerTypeRef.current !== "mouse") return;
      burst(id);
      onHeart();
    },
    [burst],
  );

  return { burstId, burstKey, onPointerDown, onPointerUp, onDoubleClick };
}

export function HeartBurst() {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center"
    >
      <IconIgHeart filled className="dx-heart-burst h-16 w-16 text-vk-red dark:text-vk-error-light drop-shadow-lg" />
    </span>
  );
}

// --- Shared media / links / reposts -----------------------------------------

export interface ChatSharedMedia {
  id: string;
  url: string;
  label: string;
}
export interface ChatSharedLink {
  id: string;
  url: string;
  label: string;
}
export interface ChatSharedRepost {
  id: string;
  label: string;
  sublabel?: string;
}

const LINK_RE = /https?:\/\/[^\s<>"')\]]+/gi;

export function extractLinks(body: string | null | undefined): string[] {
  if (!body) return [];
  return Array.from(body.matchAll(LINK_RE)).map((m) => m[0].replace(/[.,!?;:]+$/, ""));
}

export const DISAPPEARING_OPTIONS: { seconds: number; label: string }[] = [
  { seconds: 0, label: "Off" },
  { seconds: 3600, label: "1 hour" },
  { seconds: 86400, label: "24 hours" },
  { seconds: 604800, label: "7 days" },
  { seconds: 2592000, label: "30 days" },
];

export function disappearingLabel(seconds: number | null | undefined): string {
  if (!seconds) return "Off";
  return (
    DISAPPEARING_OPTIONS.find((o) => o.seconds === seconds)?.label ??
    `${Math.round(seconds / 3600)} hours`
  );
}

// --- Profile sheet -----------------------------------------------------------

type SheetView = "main" | "theme" | "disappearing" | "privacy" | "nicknames" | "report" | "encryption" | "members";

/** Encryption state for the profile sheet (real thread supplies it). */
export interface ChatEncryptionInfo {
  /** on = both keys exist, new DM text is E2E; off = peer has no key yet; bot = AI bot, which has no device or key, so the chat is never E2E; group = groups/channels; checking = still resolving. */
  state: "on" | "off" | "bot" | "group" | "checking";
  safetyNumber?: string | null;
}

const REPORT_REASONS = [
  "Spam",
  "Harassment or bullying",
  "Hate speech",
  "Sexual content",
  "Scam or fraud",
  "Something else",
];

export interface ChatProfileSheetProps {
  open: boolean;
  onClose: () => void;
  mode: "real" | "demo";
  /** Display title (nickname when set). */
  title: string;
  /** Peer username for DMs; null for groups/channels. */
  username?: string | null;
  avatarUrl?: string | null;
  /** Custom big avatar (group tile, AI logo, stacked members). */
  avatarNode?: ReactNode;
  /**
   * Group/channel photo editing. All optional: when the thread does
   * not pass them, the sheet resolves id from the thread URL and
   * kind/role/avatar_url from the conversation list itself.
   */
  conversationId?: string | null;
  conversationKind?: string | null;
  myRole?: string | null;
  groupAvatarUrl?: string | null;
  onGroupAvatarChanged?: (avatarUrl: string) => void;
  status?: string;
  muted: boolean;
  onToggleMute: () => void;
  onSearch: () => void;
  onOptions: () => void;
  profileHref?: string | null;
  wallpaperIndex: number;
  onPickWallpaper: (index: number) => void;
  disappearingSeconds?: number | null;
  onSetDisappearing?: (seconds: number) => Promise<void>;
  nickname?: string;
  onSetNickname?: (nickname: string) => Promise<void>;
  blocked?: boolean | null;
  onToggleBlock?: () => Promise<boolean>;
  onReport?: (reason: string) => Promise<void>;
  onCreateGroup?: () => void;
  encryption?: ChatEncryptionInfo | null;
  media: ChatSharedMedia[];
  links: ChatSharedLink[];
  reposts: ChatSharedRepost[];
  onOpenMedia?: (url: string) => void;
}

/**
 * Key verification: copyable safety number plus a compare box.
 * No QR library is bundled, so the code itself is the shareable
 * artifact. A match can be marked verified on this device; the
 * mark is keyed to the exact number, so a changed key un-verifies
 * automatically.
 */
function SafetyNumberVerify({
  safetyNumber,
  username,
}: {
  safetyNumber: string;
  username?: string | null;
}) {
  const [copied, setCopied] = useState(false);
  const [compare, setCompare] = useState("");
  const [verified, setVerified] = useState(false);
  const storageKey = `dixlen-verified-safety:${(username ?? "chat").toLowerCase()}`;
  const digits = (value: string) => value.replace(/\D/g, "");
  const compareDigits = digits(compare);
  const matches =
    compareDigits.length > 0 && compareDigits === digits(safetyNumber);

  useEffect(() => {
    try {
      setVerified(window.localStorage.getItem(storageKey) === safetyNumber);
    } catch {
      setVerified(false);
    }
  }, [storageKey, safetyNumber]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(safetyNumber);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const toggleVerified = () => {
    const next = !verified;
    setVerified(next);
    try {
      if (next) window.localStorage.setItem(storageKey, safetyNumber);
      else window.localStorage.removeItem(storageKey);
    } catch {
      /* mark stays in memory */
    }
  };

  return (
    <div className="rounded-[16px] bg-vk-highlight px-4 py-3 dark:bg-vk-dark-alt">
      <p className="flex flex-wrap items-center justify-between gap-2 text-[13px] font-semibold text-vk-text-alt dark:text-vk-dark-muted">
        Safety number
        {verified && (
          <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
            Verified on this device
          </span>
        )}
      </p>
      <p className="mt-1 select-all break-words font-mono text-sm leading-6">
        {safetyNumber}
      </p>
      <p className="mt-1 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
        Compare this with {username ? `@${username}` : "the other person"} in
        person or over a trusted channel. If it matches, nobody is in
        the middle. If either of you changes device or key, this
        number changes and must be checked again.
      </p>
      <button
        type="button"
        onClick={() => void copy()}
        className="dx-btn dx-btn-secondary mt-3 min-h-11 px-4 text-sm"
      >
        {copied ? "Copied" : "Copy safety number"}
      </button>
      <div className="mt-4">
        <label
          htmlFor="safety-number-compare"
          className="text-[13px] font-semibold text-vk-text dark:text-vk-dark-text"
        >
          Paste the number they see
        </label>
        <input
          id="safety-number-compare"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={compare}
          onChange={(e) => setCompare(e.target.value)}
          placeholder="12345 67890 …"
          aria-describedby="safety-number-compare-status"
          className="dx-input mt-2 font-mono"
        />
        <p
          id="safety-number-compare-status"
          role="status"
          className={`mt-1.5 text-[13px] leading-5 ${
            matches
              ? "font-semibold text-emerald-700 dark:text-emerald-400"
              : "text-vk-text-alt dark:text-vk-dark-muted"
          }`}
        >
          {matches
            ? "Matches. You are both looking at the same keys."
            : compareDigits
              ? "Does not match yet. Check every group of digits."
              : "Spaces do not matter; only the digits are compared."}
        </p>
      </div>
      <button
        type="button"
        onClick={toggleVerified}
        disabled={!verified && !matches}
        className="dx-btn dx-btn-primary mt-3 min-h-11 px-4 text-sm disabled:opacity-50"
      >
        {verified ? "Remove verified mark" : "Mark as verified"}
      </button>
      {!verified && !matches && (
        <p className="mt-1.5 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
          The verified mark unlocks after a matching comparison, so it
          cannot be set by accident.
        </p>
      )}
    </div>
  );
}

export function ChatProfileSheet(props: ChatProfileSheetProps) {
  const {
    open,
    onClose,
    mode,
    title,
    username,
    avatarUrl,
    avatarNode,
    conversationId,
    conversationKind,
    myRole,
    groupAvatarUrl,
    onGroupAvatarChanged,
    status,
    muted,
    onToggleMute,
    onSearch,
    onOptions,
    profileHref,
    wallpaperIndex,
    onPickWallpaper,
    disappearingSeconds,
    onSetDisappearing,
    nickname,
    onSetNickname,
    blocked,
    onToggleBlock,
    onReport,
    onCreateGroup,
    encryption,
    media,
    links,
    reposts,
    onOpenMedia,
  } = props;

  const [view, setView] = useState<SheetView>("main");
  const [tab, setTab] = useState<"media" | "reposts" | "links">("media");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [nicknameDraft, setNicknameDraft] = useState("");
  const [demoDisappearing, setDemoDisappearing] = useState(0);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [blockedState, setBlockedState] = useState<boolean | null>(blocked ?? null);
  // Group/channel photo: resolved identity + upload state.
  const [groupInfo, setGroupInfo] = useState<{
    id: string;
    kind: string;
    role: string | null;
    avatarUrl: string | null;
  } | null>(null);
  const [avatarProgress, setAvatarProgress] = useState<number | null>(null);
  const router = useRouter();
  // Members view (groups/channels): server-searched list incl. bots,
  // add picker, remove/leave/delete with confirms.
  const [members, setMembers] = useState<ConversationParticipant[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [memberQuery, setMemberQuery] = useState("");
  const [addQuery, setAddQuery] = useState("");
  const [addResults, setAddResults] = useState<RealUser[]>([]);
  const [addSearching, setAddSearching] = useState(false);
  const [confirmRemove, setConfirmRemove] =
    useState<ConversationParticipant | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [confirmDeleteGroup, setConfirmDeleteGroup] = useState(false);
  const [deleteGroupText, setDeleteGroupText] = useState("");
  const membersSeqRef = useRef(0);
  const addSeqRef = useRef(0);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  // Resolve the group/channel behind this sheet. Props win; missing
  // pieces come from the thread URL (?id=) + conversation list,
  // whose payloads carry kind, role and avatar_url.
  useEffect(() => {
    if (!open || mode !== "real" || username) return;
    let cancelled = false;
    const urlId =
      conversationId ??
      new URLSearchParams(window.location.search).get("id");
    if (!urlId) return;
    // Never flash another conversation's photo while resolving.
    setGroupInfo((prev) => (prev?.id === urlId ? prev : null));
    if (conversationKind && myRole !== undefined && groupAvatarUrl !== undefined) {
      setGroupInfo({
        id: urlId,
        kind: conversationKind,
        role: myRole,
        avatarUrl: realAvatarUrl(groupAvatarUrl),
      });
      return;
    }
    realListConversations()
      .then((list) => {
        if (cancelled) return;
        const found = list.find((c) => c.conversation_id === urlId);
        if (!found) return;
        setGroupInfo({
          id: urlId,
          kind: conversationKind ?? found.kind,
          role: myRole ?? found.role,
          avatarUrl: realAvatarUrl(groupAvatarUrl ?? found.avatar_url),
        });
      })
      .catch(() => {
        /* photo editing stays hidden; the sheet still works */
      });
    const onAvatar = (event: Event) => {
      const detail = (
        event as CustomEvent<{ conversation_id?: string; avatar_url?: string }>
      ).detail;
      if (detail?.conversation_id === urlId && detail.avatar_url) {
        setGroupInfo((prev) =>
          prev ? { ...prev, avatarUrl: detail.avatar_url as string } : prev,
        );
      }
    };
    window.addEventListener("dixlen:conversation-avatar", onAvatar);
    return () => {
      cancelled = true;
      window.removeEventListener("dixlen:conversation-avatar", onAvatar);
    };
  }, [open, mode, username, conversationId, conversationKind, myRole, groupAvatarUrl]);

  const changeGroupPhoto = async (chosen: File | undefined) => {
    if (!chosen || !groupInfo) return;
    if (!chosen.type.startsWith("image/")) {
      setError("Choose an image file for the photo.");
      return;
    }
    setError("");
    setNotice("");
    setAvatarProgress(0);
    try {
      const url = await uploadConversationAvatar(
        groupInfo.id,
        chosen,
        setAvatarProgress,
      );
      setGroupInfo((prev) => (prev ? { ...prev, avatarUrl: url } : prev));
      onGroupAvatarChanged?.(url);
      setNotice(
        groupInfo.kind === "channel"
          ? "Channel photo updated."
          : "Group photo updated.",
      );
    } catch (err) {
      setError(
        err instanceof RealApiError
          ? err.message
          : "The photo could not be uploaded. Try again.",
      );
    } finally {
      setAvatarProgress(null);
      if (avatarInputRef.current) avatarInputRef.current.value = "";
    }
  };

  useEffect(() => {
    if (open) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset sheet state on open
      setView("main");
      setTab("media");
      setError("");
      setNotice("");
      setConfirmBlock(false);
      setMemberQuery("");
      setAddQuery("");
      setAddResults([]);
      setConfirmRemove(null);
      setConfirmLeave(false);
      setConfirmDeleteGroup(false);
      setDeleteGroupText("");
      setNicknameDraft(nickname ?? "");
      setBlockedState(blocked ?? null);
    }
    // Reset only when the sheet opens, not on every prop change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open ]);

  const groupId =
    groupInfo?.id ??
    conversationId ??
    (typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("id")
      : null);
  const myUsername = getStoredRealUser()?.username ?? null;

  const loadMembers = useCallback(
    async (query: string) => {
      if (!groupId) return;
      const seq = ++membersSeqRef.current;
      setMembersLoading(true);
      try {
        const rows = await listParticipants(groupId, query);
        if (membersSeqRef.current !== seq) return;
        setMembers(rows);
      } catch (err) {
        if (membersSeqRef.current !== seq) return;
        setError(
          err instanceof Error ? err.message : "Could not load members.",
        );
      } finally {
        if (membersSeqRef.current === seq) setMembersLoading(false);
      }
    },
    [groupId],
  );

  // Member search is server-side (?q=, bots included), debounced.
  useEffect(() => {
    if (!open || view !== "members") return;
    const t = window.setTimeout(() => void loadMembers(memberQuery), 250);
    return () => window.clearTimeout(t);
  }, [open, view, memberQuery, loadMembers]);

  // Add-member picker: search real accounts (bots included when the
  // server returns them); typing a full username and tapping Add
  // works even when search finds nothing.
  useEffect(() => {
    if (!open || view !== "members") return;
    const q = addQuery.trim().replace(/^@/, "");
    if (q.length < 2) return;
    const seq = ++addSeqRef.current;
    const t = window.setTimeout(() => {
      setAddSearching(true);
      realSearchUsers(q)
        .then((rows) => {
          if (addSeqRef.current === seq) setAddResults(rows);
        })
        .catch(() => {
          if (addSeqRef.current === seq) setAddResults([]);
        })
        .finally(() => {
          if (addSeqRef.current === seq) setAddSearching(false);
        });
    }, 300);
    return () => window.clearTimeout(t);
  }, [open, view, addQuery]);

  if (!open) return null;

  const isDm = Boolean(username);
  const disappearingValue =
    mode === "real" ? (disappearingSeconds ?? 0) : demoDisappearing;

  const run = async (fn: () => Promise<void>, done: string) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      setNotice(done);
    } catch (err) {
      setError(err instanceof Error ? err.message : "That could not be done.");
    } finally {
      setBusy(false);
    }
  };

  const groupKindLabel = groupInfo?.kind === "channel" ? "channel" : "group";
  const effectiveRole = groupInfo?.role ?? myRole;
  const canModerateMembers = effectiveRole === "owner" || effectiveRole === "admin";
  const canAddMembers =
    canModerateMembers || groupInfo?.kind === "group" || !groupInfo;

  const addMember = async (rawUsername: string) => {
    const name = rawUsername.trim().toLowerCase().replace(/^@/, "");
    if (!name || !groupId) return;
    await run(async () => {
      const updated = await addParticipants(groupId, [name]);
      if (updated) setMembers(updated);
      else await loadMembers(memberQuery);
      setAddQuery("");
      setAddResults([]);
    }, `@${name} added to this ${groupKindLabel}.`);
  };

  const exitToMessages = () => {
    onClose();
    router.push("/messages");
  };

  const actionBtn =
    "dx-press flex min-w-0 flex-1 flex-col items-center gap-1.5 rounded-[18px] bg-vk-highlight px-2 py-3 text-[13px] font-semibold text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text";
  const rowBtn =
    "dx-press flex min-h-14 w-full items-center gap-3 rounded-[16px] px-3 text-left hover:bg-vk-highlight dark:hover:bg-vk-dark-alt";
  const rowIcon =
    "flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-vk-highlight text-vk-text-alt dark:bg-vk-dark-alt dark:text-vk-dark-muted";

  const header = (label: string) => (
    <div className="flex items-center justify-between gap-2">
      <h2 className="min-w-0 truncate text-lg font-bold text-vk-text dark:text-vk-dark-text">
        {label}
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
  );

  const backRow = (
    <button
      type="button"
      onClick={() => setView("main")}
      className="dx-press mb-1 flex min-h-11 items-center gap-1 rounded-full pr-3 text-sm font-semibold text-vk-violet-ink dark:text-vk-cyan-light"
    >
      <IconChevronRight className="h-4 w-4 rotate-180" /> Back
    </button>
  );

  const feedback = (
    <>
      {error && (
        <p role="alert" className="mt-3 rounded-[12px] border border-vk-error/30 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-vk-error dark:text-vk-error-light dark:bg-red-950/40">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="dx-pop mt-3 rounded-[12px] bg-vk-violet-soft px-3.5 py-2.5 text-sm font-medium text-vk-violet-dark dark:bg-vk-dark-alt dark:text-vk-cyan-light">
          {notice}
        </p>
      )}
    </>
  );

  return (
    <Sheet label={`${title} details`} onClose={onClose} focusKey={view}>
      {view === "main" && (
        <div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="dx-icon-btn -mr-2 -mt-1"
            >
              <IconX className="h-5 w-5" />
            </button>
          </div>
          <div className="flex flex-col items-center px-2 text-center">
            {(() => {
              const isGroupLike = mode === "real" && !username;
              const canEditPhoto =
                isGroupLike &&
                groupInfo !== null &&
                (groupInfo.role === "owner" || groupInfo.role === "admin");
              const photo = isGroupLike ? groupInfo?.avatarUrl : null;
              const disc = photo ? (
                <img
                  src={photo}
                  alt=""
                  aria-hidden="true"
                  className="h-[100px] w-[100px] rounded-full object-cover"
                />
              ) : (
                (avatarNode ?? (
                  <Avatar
                    username={username ?? title}
                    displayName={title}
                    avatarUrl={avatarUrl}
                    size="lg"
                    ring={false}
                  />
                ))
              );
              if (!canEditPhoto) return disc;
              // Owner/admin: tap the photo to change it. Members
              // only ever see the photo itself, no edit affordance.
              return (
                <>
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    aria-label={`Choose a new ${groupInfo.kind} photo`}
                    onChange={(e) =>
                      void changeGroupPhoto(e.target.files?.[0])
                    }
                  />
                  <button
                    type="button"
                    onClick={() => avatarInputRef.current?.click()}
                    disabled={avatarProgress !== null}
                    aria-label={`Change ${groupInfo.kind} photo`}
                    className="relative rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet disabled:opacity-60"
                  >
                    {disc}
                    <span className="absolute -bottom-0.5 -right-0.5 flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-vk-violet text-white dark:border-vk-dark-card">
                      <IconCamera className="h-4 w-4" />
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => avatarInputRef.current?.click()}
                    disabled={avatarProgress !== null}
                    className="mt-1 flex min-h-11 items-center px-2 text-sm font-semibold text-vk-violet-ink dark:text-vk-violet-light hover:underline disabled:opacity-60"
                  >
                    {photo ? "Change photo" : "Add photo"}
                  </button>
                  {avatarProgress !== null && (
                    <div
                      className="w-44"
                      role="status"
                      aria-label="Uploading photo"
                    >
                      <div className="h-2 overflow-hidden rounded-full bg-vk-highlight dark:bg-vk-dark-alt">
                        <div
                          className="h-full rounded-full bg-vk-violet transition-[width] duration-150"
                          style={{
                            width: `${Math.round(avatarProgress * 100)}%`,
                          }}
                        />
                      </div>
                      <p className="pt-1.5 text-[13px] font-medium text-vk-text-alt2 dark:text-vk-dark-muted2">
                        Uploading… {Math.round(avatarProgress * 100)}%
                      </p>
                    </div>
                  )}
                </>
              );
            })()}
            <h2 className="mt-3 max-w-full truncate text-xl font-bold text-vk-text dark:text-vk-dark-text">
              {title}
            </h2>
            {username && (
              <p className="text-sm font-medium text-vk-text-alt dark:text-vk-dark-muted">
                @{username}
                {nickname ? ` · nickname “${nickname}”` : ""}
              </p>
            )}
            {status && (
              <p className="mt-0.5 text-sm text-vk-text-alt2 dark:text-vk-dark-muted2">{status}</p>
            )}
            {mode === "demo" && (
              <p className="mt-1.5 rounded-full bg-vk-highlight px-3 py-1 text-xs font-semibold text-vk-text-alt dark:bg-vk-dark-alt dark:text-vk-dark-muted">
                Demo chat — changes stay on this device
              </p>
            )}
          </div>

          <div className="mt-4 flex gap-2">
            {profileHref ? (
              <Link href={profileHref} onClick={onClose} className={actionBtn}>
                <IconUser className="h-5 w-5" /> Profile
              </Link>
            ) : (
              <button
                type="button"
                onClick={() =>
                  setNotice(
                    isDm
                      ? "No public profile page for this account yet."
                      : "Groups and channels do not have a profile page.",
                  )
                }
                className={actionBtn}
              >
                <IconUser className="h-5 w-5" /> Profile
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onClose();
                onSearch();
              }}
              className={actionBtn}
            >
              <IconSearch className="h-5 w-5" /> Search
            </button>
            <button type="button" onClick={onToggleMute} aria-pressed={muted} className={actionBtn}>
              <IconMute className="h-5 w-5" /> {muted ? "Unmute" : "Mute"}
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOptions();
              }}
              className={actionBtn}
            >
              <IconDots className="h-5 w-5" /> Options
            </button>
          </div>

          <div className="mt-3">
            <button type="button" onClick={() => setView("theme")} className={rowBtn}>
              <span className={rowIcon}>
                <span
                  aria-hidden="true"
                  className="h-5 w-5 rounded-full border border-vk-border dark:border-vk-dark-border"
                  style={{ background: "linear-gradient(135deg,#615dfa,#a5a1ff)" }}
                />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-medium text-vk-text dark:text-vk-dark-text">Theme</span>
                <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                  {WALLPAPERS[wallpaperIndex]?.name ?? "Violet mist"} · this device
                </span>
              </span>
              <IconChevronRight className="h-5 w-5 shrink-0 text-vk-text-alt2" />
            </button>

            <button type="button" onClick={() => setView("disappearing")} className={rowBtn}>
              <span className={rowIcon}>
                <IconClock className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-medium text-vk-text dark:text-vk-dark-text">
                  Disappearing messages
                </span>
                <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                  {disappearingLabel(disappearingValue)}
                  {mode === "demo" ? " · demo, not enforced" : ""}
                </span>
              </span>
              <IconChevronRight className="h-5 w-5 shrink-0 text-vk-text-alt2" />
            </button>

            {encryption && (
              <button type="button" onClick={() => setView("encryption")} className={rowBtn}>
                <span className={rowIcon}>
                  <IconLock className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-medium text-vk-text dark:text-vk-dark-text">
                    Encryption
                  </span>
                  <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                    {encryption.state === "on"
                      ? "End-to-end encrypted"
                      : encryption.state === "group" || encryption.state === "bot"
                        ? "Not end-to-end encrypted"
                        : encryption.state === "checking"
                          ? "Checking…"
                          : "Not end-to-end encrypted yet"}
                  </span>
                </span>
                <IconChevronRight className="h-5 w-5 shrink-0 text-vk-text-alt2" />
              </button>
            )}

            {isDm && (
              <button type="button" onClick={() => setView("privacy")} className={rowBtn}>
                <span className={rowIcon}>
                  <IconLock className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-medium text-vk-text dark:text-vk-dark-text">
                    Privacy &amp; safety
                  </span>
                  <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                    {blockedState ? "Blocked · " : ""}Block or report
                    {mode === "demo" ? " · demo" : ""}
                  </span>
                </span>
                <IconChevronRight className="h-5 w-5 shrink-0 text-vk-text-alt2" />
              </button>
            )}

            {isDm && (
              <button type="button" onClick={() => setView("nicknames")} className={rowBtn}>
                <span className={rowIcon}>
                  <IconUser className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-medium text-vk-text dark:text-vk-dark-text">
                    Nicknames
                  </span>
                  <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                    {nickname ? `“${nickname}”` : "Set a nickname for this chat"}
                    {mode === "demo" ? " · this device" : ""}
                  </span>
                </span>
                <IconChevronRight className="h-5 w-5 shrink-0 text-vk-text-alt2" />
              </button>
            )}

            {isDm && onCreateGroup && (
              <button type="button" onClick={onCreateGroup} className={rowBtn}>
                <span className={rowIcon}>
                  <IconUsers className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-medium text-vk-text dark:text-vk-dark-text">
                    Create a group chat
                  </span>
                  <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                    Start a group with @{username}
                  </span>
                </span>
                <IconChevronRight className="h-5 w-5 shrink-0 text-vk-text-alt2" />
              </button>
            )}
            {mode === "real" && !username && groupInfo?.kind !== "saved" && (
              <button type="button" onClick={() => setView("members")} className={rowBtn}>
                <span className={rowIcon}>
                  <IconUsers className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-medium text-vk-text dark:text-vk-dark-text">
                    Members
                  </span>
                  <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                    Search, add or remove members
                    {effectiveRole ? ` · you are ${effectiveRole}` : ""}
                  </span>
                </span>
                <IconChevronRight className="h-5 w-5 shrink-0 text-vk-text-alt2" />
              </button>
            )}
          </div>

          {feedback}

          <div className="mt-4 border-t border-vk-divider pt-2 dark:border-vk-dark-border">
            <div className="dx-tabs" role="tablist" aria-label="Shared content">
              {(
                [
                  ["media", "Shared media"],
                  ["reposts", "Reposts"],
                  ["links", "Links"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={tab === key}
                  onClick={() => setTab(key)}
                  className="dx-tab"
                >
                  {label}
                </button>
              ))}
            </div>

            {tab === "media" &&
              (media.length === 0 ? (
                <p className="py-8 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
                  No photos shared in this conversation yet.
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-1.5 pt-3">
                  {media.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onOpenMedia?.(m.url)}
                      aria-label={`Open ${m.label}`}
                      className="dx-press overflow-hidden rounded-[14px]"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- shared media is remote/blob, unoptimized by design */}
                      <img
                        src={m.url}
                        alt={m.label}
                        loading="lazy"
                        className="aspect-square w-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              ))}

            {tab === "reposts" &&
              (reposts.length === 0 ? (
                <p className="py-8 text-center text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
                  No shared posts in this conversation yet.
                </p>
              ) : (
                <ul className="pt-2">
                  {reposts.map((r) => (
                    <li
                      key={r.id}
                      className="flex items-center gap-3 rounded-[14px] px-2 py-2.5"
                    >
                      <span className={rowIcon}>
                        <IconLink className="h-5 w-5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-medium text-vk-text dark:text-vk-dark-text">
                          {r.label}
                        </span>
                        {r.sublabel && (
                          <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                            {r.sublabel}
                          </span>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              ))}

            {tab === "links" &&
              (links.length === 0 ? (
                <p className="py-8 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
                  No links shared in this conversation yet.
                </p>
              ) : (
                <ul className="pt-2">
                  {links.map((l) => (
                    <li key={l.id}>
                      <a
                        href={l.url}
                        target="_blank"
                        rel="noreferrer"
                        className="flex min-h-12 items-center gap-3 rounded-[14px] px-2 py-2 hover:bg-vk-highlight dark:hover:bg-vk-dark-alt"
                      >
                        <span className={rowIcon}>
                          <IconLink className="h-5 w-5" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-medium text-vk-violet-ink dark:text-vk-cyan-light">
                            {l.url}
                          </span>
                          <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                            {l.label}
                          </span>
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              ))}
          </div>
        </div>
      )}

      {view === "members" && (
        <div>
          {backRow}
          {header(groupInfo?.kind === "channel" ? "Subscribers" : "Members")}
          <div className="mt-3 flex h-12 items-center gap-2 rounded-full bg-vk-highlight pl-4 pr-1.5 dark:bg-vk-dark-alt">
            <IconSearch className="h-5 w-5 shrink-0 text-vk-text-alt2 dark:text-vk-dark-muted" />
            <input
              type="search"
              value={memberQuery}
              onChange={(e) => setMemberQuery(e.target.value)}
              placeholder="Search members"
              aria-label="Search members"
              className="min-w-0 flex-1 bg-transparent text-base text-vk-text outline-none placeholder:text-vk-text-alt2 dark:text-vk-dark-text [&::-webkit-search-cancel-button]:hidden"
            />
          </div>

          {membersLoading && members.length === 0 ? (
            <p role="status" className="py-8 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
              Loading members…
            </p>
          ) : members.length === 0 ? (
            <p className="py-8 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
              {memberQuery.trim()
                ? `No members match “${memberQuery.trim()}”.`
                : "No members to show."}
            </p>
          ) : (
            <ul className="mt-2">
              {members.map((member) => {
                const isSelf =
                  member.is_self ||
                  (myUsername !== null &&
                    member.username.toLowerCase() === myUsername.toLowerCase());
                const canRemove =
                  canModerateMembers &&
                  !isSelf &&
                  member.role !== "owner" &&
                  // Admins cannot remove other admins (server rule);
                  // only the owner can.
                  !(member.role === "admin" && effectiveRole !== "owner");
                return (
                  <li
                    key={member.user_id ?? member.username}
                    className="flex min-h-14 items-center gap-3 rounded-[16px] px-2 py-1.5"
                  >
                    <Avatar
                      username={member.username}
                      displayName={member.display_name}
                      avatarUrl={member.avatar_url}
                      size="sm"
                      ring={false}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 truncate text-[15px] font-medium text-vk-text dark:text-vk-dark-text">
                        <span className="truncate">
                          {member.display_name || member.username}
                          {isSelf ? " (you)" : ""}
                        </span>
                        {member.is_bot && (
                          <span className="shrink-0 rounded-full bg-vk-violet-soft px-1.5 py-0.5 text-[10px] font-bold text-vk-violet-ink dark:bg-vk-dark-alt dark:text-vk-cyan-light">
                            BOT
                          </span>
                        )}
                      </span>
                      <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                        @{member.username}
                        {member.role ? ` · ${member.role}` : ""}
                      </span>
                    </span>
                    {canRemove && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmRemove(member)}
                        aria-label={`Remove @${member.username} from this ${groupKindLabel}`}
                        className="dx-press flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-vk-red dark:text-vk-error-light hover:bg-vk-highlight disabled:opacity-50 dark:hover:bg-vk-dark-alt"
                      >
                        <IconRemoveUser className="h-5 w-5" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {confirmRemove && (
            <div className="mt-3 rounded-[18px] bg-vk-highlight px-4 py-3.5 dark:bg-vk-dark-alt" role="alertdialog" aria-label={`Remove @${confirmRemove.username}`}>
              <p className="text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                Remove @{confirmRemove.username} from this {groupKindLabel}?
              </p>
              <p className="mt-0.5 text-sm text-vk-text-alt dark:text-vk-dark-muted">
                They will lose access to this {groupKindLabel}. You can add
                them back later.
              </p>
              <div className="mt-3 flex gap-2">
                <button type="button" autoFocus onClick={() => setConfirmRemove(null)} className="dx-btn dx-btn-secondary flex-1">
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    const target = confirmRemove;
                    void run(async () => {
                      if (!groupId) throw new Error("This conversation is not loaded yet.");
                      const updated = await removeParticipant(groupId, target.username);
                      setConfirmRemove(null);
                      if (updated) setMembers(updated);
                      else await loadMembers(memberQuery);
                    }, `@${target.username} removed.`);
                  }}
                  className="dx-btn dx-btn-danger flex-1"
                >
                  {busy ? "Working…" : "Remove"}
                </button>
              </div>
            </div>
          )}

          {canAddMembers && (
            <div className="mt-5 border-t border-vk-divider pt-4 dark:border-vk-dark-border">
              <h3 className="flex items-center gap-2 text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
                <IconUserPlus className="h-5 w-5" /> Add member
              </h3>
              <div className="mt-2 flex gap-2">
                <input
                  type="text"
                  value={addQuery}
                  onChange={(e) => setAddQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void addMember(addQuery);
                  }}
                  placeholder="Username"
                  aria-label="Username to add"
                  autoComplete="off"
                  className="dx-input min-w-0 flex-1"
                />
                <button
                  type="button"
                  disabled={busy || !addQuery.trim()}
                  onClick={() => void addMember(addQuery)}
                  className="dx-btn dx-btn-primary shrink-0 px-5"
                >
                  Add
                </button>
              </div>
              {addSearching && (
                <p role="status" className="pt-2 text-sm text-vk-text-alt dark:text-vk-dark-muted">
                  Searching…
                </p>
              )}
              {addQuery.trim().replace(/^@/, "").length >= 2 && addResults.length > 0 && (
                <ul className="mt-1">
                  {addResults.map((candidate) => {
                    const already = members.some(
                      (m) => m.username.toLowerCase() === candidate.username.toLowerCase(),
                    );
                    return (
                      <li key={candidate.id} className="flex min-h-14 items-center gap-3 rounded-[16px] px-2 py-1.5">
                        <Avatar
                          username={candidate.username}
                          displayName={candidate.display_name}
                          avatarUrl={candidate.avatar_url}
                          size="sm"
                          ring={false}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5 truncate text-[15px] font-medium text-vk-text dark:text-vk-dark-text">
                            <span className="truncate">{candidate.display_name || candidate.username}</span>
                            {candidate.is_bot && (
                              <span className="shrink-0 rounded-full bg-vk-violet-soft px-1.5 py-0.5 text-[10px] font-bold text-vk-violet-ink dark:bg-vk-dark-alt dark:text-vk-cyan-light">
                                BOT
                              </span>
                            )}
                          </span>
                          <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                            @{candidate.username}
                          </span>
                        </span>
                        <button
                          type="button"
                          disabled={busy || already}
                          onClick={() => void addMember(candidate.username)}
                          className="dx-btn dx-btn-secondary shrink-0 px-4 disabled:opacity-50"
                        >
                          {already ? "Added" : "Add"}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          <div className="mt-5 space-y-1 border-t border-vk-divider pt-3 dark:border-vk-dark-border">
            {(confirmLeave ? (
                <div className="rounded-[18px] bg-vk-highlight px-4 py-3.5 dark:bg-vk-dark-alt" role="alertdialog" aria-label={`Leave this ${groupKindLabel}`}>
                  <p className="text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                    Leave this {groupKindLabel}?
                  </p>
                  <p className="mt-0.5 text-sm text-vk-text-alt dark:text-vk-dark-muted">
                    You will stop receiving its messages. Someone in the{" "}
                    {groupKindLabel} would have to add you back.
                    {effectiveRole === "owner"
                      ? " As owner, leaving hands ownership to the next admin or member."
                      : ""}
                  </p>
                  <div className="mt-3 flex gap-2">
                    <button type="button" autoFocus onClick={() => setConfirmLeave(false)} className="dx-btn dx-btn-secondary flex-1">
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          if (!groupId) throw new Error("This conversation is not loaded yet.");
                          await leaveConversation(groupId);
                          exitToMessages();
                        }, `You left this ${groupKindLabel}.`)
                      }
                      className="dx-btn dx-btn-danger flex-1"
                    >
                      {busy ? "Working…" : "Leave"}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmLeave(true)}
                  className={`${rowBtn} text-vk-red dark:text-vk-error-light`}
                >
                  <span className={rowIcon}>
                    <IconLeaveGroup className="h-5 w-5" />
                  </span>
                  <span className="flex-1 text-[15px] font-semibold">
                    Leave {groupKindLabel}
                  </span>
                </button>
              ))}

            {effectiveRole === "owner" &&
              (confirmDeleteGroup ? (
                <div className="rounded-[18px] bg-vk-highlight px-4 py-3.5 dark:bg-vk-dark-alt" role="alertdialog" aria-label={`Delete this ${groupKindLabel}`}>
                  <p className="text-sm font-semibold text-vk-red dark:text-vk-error-light">
                    Delete this {groupKindLabel} for everyone?
                  </p>
                  <p className="mt-0.5 text-sm text-vk-text-alt dark:text-vk-dark-muted">
                    This permanently deletes the {groupKindLabel} and its
                    history for every member. It cannot be undone. Type
                    DELETE to confirm.
                  </p>
                  <input
                    type="text"
                    value={deleteGroupText}
                    onChange={(e) => setDeleteGroupText(e.target.value)}
                    placeholder="DELETE"
                    autoFocus
                    aria-label="Type DELETE to confirm"
                    autoComplete="off"
                    className="dx-input mt-3"
                  />
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteGroup(false);
                        setDeleteGroupText("");
                      }}
                      className="dx-btn dx-btn-secondary flex-1"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={busy || deleteGroupText.trim() !== "DELETE"}
                      onClick={() =>
                        void run(async () => {
                          if (!groupId) throw new Error("This conversation is not loaded yet.");
                          await deleteGroup(groupId);
                          exitToMessages();
                        }, `This ${groupKindLabel} was deleted.`)
                      }
                      className="dx-btn dx-btn-danger flex-1 disabled:opacity-50"
                    >
                      {busy ? "Working…" : `Delete ${groupKindLabel}`}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteGroup(true)}
                  className={`${rowBtn} text-vk-red dark:text-vk-error-light`}
                >
                  <span className={rowIcon}>
                    <IconDelete className="h-5 w-5" />
                  </span>
                  <span className="flex-1 text-[15px] font-semibold">
                    Delete {groupKindLabel}
                  </span>
                </button>
              ))}
          </div>

          {feedback}
        </div>
      )}

      {view === "encryption" && encryption && (
        <div>
          {backRow}
          {header("Encryption")}
          <div className="mt-3 space-y-3 text-[15px] leading-6 text-vk-text dark:text-vk-dark-text">
            {encryption.state === "on" ? (
              <>
                <p>
                  Messages in this chat are{" "}
                  <strong>end-to-end encrypted</strong>. Text and
                  captions are encrypted on your device and can only
                  be read on your and {username ? `@${username}'s` : "the other person's"} devices.
                </p>
                {encryption.safetyNumber && (
                  <SafetyNumberVerify
                    safetyNumber={encryption.safetyNumber}
                    username={username}
                  />
                )}
              </>
            ) : encryption.state === "bot" ? (
              <p>
                Chats with AI bots are{" "}
                <strong>not end-to-end encrypted</strong>. A bot has
                no device and no encryption key, so messages are
                stored on the Dixlen server where the bot service
                can read them. Only one-to-one chats between people
                whose devices both have keys are end-to-end
                encrypted.
              </p>
            ) : encryption.state === "group" ? (
              <p>
                Groups and channels are{" "}
                <strong>not end-to-end encrypted</strong>. Messages
                are stored on the Dixlen server so every member and
                subscriber can read them. Only one-to-one chats are
                end-to-end encrypted.
              </p>
            ) : encryption.state === "checking" ? (
              <p>Checking encryption for this chat…</p>
            ) : (
              <p>
                This chat is{" "}
                <strong>not end-to-end encrypted yet</strong>
                {username ? ` because @${username} has no encryption key on the server yet (they may be on an older version of Dixlen)` : ""}.
                Messages are sent as plain text for now so the chat
                keeps working. As soon as both of you have keys, new
                messages encrypt automatically.
              </p>
            )}
            <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
              Honest limits: photos, files, voice messages, GIFs,
              stickers and shared posts are uploaded to the Dixlen
              server and are server-readable; only their captions
              are encrypted. Your encryption key lives on this
              device only, so on a new device (or after clearing
              site data) older encrypted messages cannot be read
              here.
            </p>
          </div>
          {feedback}
        </div>
      )}

      {view === "theme" && (
        <div>
          {backRow}
          {header("Theme")}
          <p className="mt-1 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            Chat wallpaper for this device. It does not change what the other
            person sees.
          </p>
          <div className="mt-4 grid grid-cols-2 gap-2.5">
            {WALLPAPERS.map((wp, i) => (
              <button
                key={wp.name}
                type="button"
                onClick={() => onPickWallpaper(i)}
                aria-pressed={wallpaperIndex === i}
                className={`dx-press relative h-28 overflow-hidden rounded-[18px] text-left ring-2 ${
                  wallpaperIndex === i ? "ring-vk-violet" : "ring-transparent"
                }`}
              >
                <WallpaperLayer index={i} />
                <span className="absolute bottom-2 left-2 flex items-center gap-1.5 rounded-full bg-black/50 px-2.5 py-1 text-xs font-semibold text-white">
                  {wallpaperIndex === i && <IconCheck className="h-3.5 w-3.5" />}
                  {wp.name}
                </span>
              </button>
            ))}
          </div>
          {feedback}
        </div>
      )}

      {view === "disappearing" && (
        <div>
          {backRow}
          {header("Disappearing messages")}
          <p className="mt-1 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            {mode === "real"
              ? "New messages in this chat will be deleted for everyone after the timer you pick. Messages already sent keep their current setting."
              : "Demo chat: you can preview the timer here, but nothing is enforced and no message will actually disappear."}
          </p>
          <div className="mt-3" role="radiogroup" aria-label="Disappearing timer">
            {DISAPPEARING_OPTIONS.map((opt) => {
              const selected = disappearingValue === opt.seconds;
              return (
                <button
                  key={opt.seconds}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={busy}
                  onClick={() => {
                    if (mode === "demo" || !onSetDisappearing) {
                      setDemoDisappearing(opt.seconds);
                      setNotice(
                        mode === "demo"
                          ? `Timer set to ${opt.label} in the demo only. Nothing will be deleted.`
                          : "Disappearing messages are not connected for this chat yet.",
                      );
                      return;
                    }
                    void run(
                      () => onSetDisappearing(opt.seconds),
                      opt.seconds === 0
                        ? "Disappearing messages are off."
                        : `New messages will disappear after ${opt.label}.`,
                    );
                  }}
                  className={rowBtn}
                >
                  <span
                    aria-hidden="true"
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${
                      selected
                        ? "border-vk-violet bg-vk-violet text-white"
                        : "border-vk-border text-transparent dark:border-vk-dark-border"
                    }`}
                  >
                    <IconCheck className="h-3.5 w-3.5" />
                  </span>
                  <span className="flex-1 text-[15px] font-medium text-vk-text dark:text-vk-dark-text">
                    {opt.label}
                  </span>
                </button>
              );
            })}
          </div>
          {feedback}
        </div>
      )}

      {view === "privacy" && (
        <div>
          {backRow}
          {header("Privacy & safety")}
          <p className="mt-1 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            {mode === "real"
              ? `Blocking stops @${username} from messaging you. Reporting sends the reason to Dixlen for review; they are not told.`
              : "Demo chat: block and report are not connected here, so nothing is sent. You can mute or archive this chat instead."}
          </p>
          <div className="mt-4 space-y-2">
            {confirmBlock ? (
              <div className="rounded-[18px] bg-vk-highlight px-4 py-3.5 dark:bg-vk-dark-alt">
                <p className="text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                  {blockedState ? `Unblock @${username}?` : `Block @${username}?`}
                </p>
                <p className="mt-0.5 text-sm text-vk-text-alt dark:text-vk-dark-muted">
                  {blockedState
                    ? "They will be able to message you again."
                    : "They will not be able to message you. You can unblock later."}
                </p>
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    autoFocus
                    onClick={() => setConfirmBlock(false)}
                    className="dx-btn dx-btn-secondary flex-1"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (mode === "demo" || !onToggleBlock) {
                        setConfirmBlock(false);
                        setNotice("Blocking is not connected in this demo. Nothing changed.");
                        return;
                      }
                      void run(async () => {
                        const next = await onToggleBlock();
                        setBlockedState(next);
                        setConfirmBlock(false);
                      }, blockedState ? `@${username} unblocked.` : `@${username} blocked.`);
                    }}
                    className="dx-btn dx-btn-danger flex-1"
                  >
                    {busy ? "Working…" : blockedState ? "Unblock" : "Block"}
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmBlock(true)}
                className={`${rowBtn} text-vk-red dark:text-vk-error-light`}
              >
                <span className={rowIcon}>
                  <IconLock className="h-5 w-5" />
                </span>
                <span className="flex-1 text-[15px] font-semibold">
                  {blockedState ? `Unblock @${username}` : `Block @${username}`}
                </span>
              </button>
            )}
            <button type="button" onClick={() => setView("report")} className={`${rowBtn} text-vk-red dark:text-vk-error-light`}>
              <span className={rowIcon}>
                <IconReport className="h-5 w-5" />
              </span>
              <span className="flex-1 text-[15px] font-semibold">Report @{username}</span>
              <IconChevronRight className="h-5 w-5 shrink-0 text-vk-text-alt2" />
            </button>
          </div>
          {feedback}
        </div>
      )}

      {view === "report" && (
        <div>
          <button
            type="button"
            onClick={() => setView("privacy")}
            className="dx-press mb-1 flex min-h-11 items-center gap-1 rounded-full pr-3 text-sm font-semibold text-vk-violet-ink dark:text-vk-cyan-light"
          >
            <IconChevronRight className="h-4 w-4 rotate-180" /> Back
          </button>
          {header(`Report @${username}`)}
          <p className="mt-1 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            {mode === "real"
              ? "Pick a reason. The report goes to Dixlen for review; they are not told who reported them."
              : "Demo chat: reporting is not connected here, so nothing will be sent."}
          </p>
          <div className="mt-3">
            {REPORT_REASONS.map((reason) => (
              <button
                key={reason}
                type="button"
                disabled={busy}
                onClick={() => {
                  if (mode === "demo" || !onReport) {
                    setNotice("Reporting is not connected in this demo. Nothing was sent.");
                    return;
                  }
                  void run(
                    () => onReport(reason),
                    "Report sent. Thank you — Dixlen will review it.",
                  ).then(() => setView("privacy"));
                }}
                className={rowBtn}
              >
                <span className="flex-1 text-[15px] font-medium text-vk-text dark:text-vk-dark-text">
                  {reason}
                </span>
                <IconChevronRight className="h-5 w-5 shrink-0 text-vk-text-alt2" />
              </button>
            ))}
          </div>
          {feedback}
        </div>
      )}

      {view === "nicknames" && (
        <div>
          {backRow}
          {header("Nicknames")}
          <p className="mt-1 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            {mode === "real"
              ? `A nickname for @${username} in this chat. It replaces their name in the thread header and your chat list. Leave it empty to clear it.`
              : `A nickname for @${username} in this demo chat, kept on this device only. Leave it empty to clear it.`}
          </p>
          <label className="dx-label mt-4" htmlFor="chat-nickname">
            Nickname
          </label>
          <input
            id="chat-nickname"
            type="text"
            value={nicknameDraft}
            onChange={(e) => setNicknameDraft(e.target.value)}
            maxLength={40}
            placeholder={title}
            autoComplete="off"
            className="dx-input"
          />
          <button
            type="button"
            disabled={busy || !onSetNickname}
            onClick={() => {
              if (!onSetNickname) return;
              void run(
                () => onSetNickname(nicknameDraft.trim()),
                nicknameDraft.trim()
                  ? `Nickname set to “${nicknameDraft.trim()}”.`
                  : "Nickname cleared.",
              );
            }}
            className="dx-btn dx-btn-primary mt-4 w-full"
          >
            {busy ? "Saving…" : "Save nickname"}
          </button>
          {feedback}
        </div>
      )}
    </Sheet>
  );
}

// --- Group-create handoff sheet ----------------------------------------------
// Landed on from a thread's "Create a group chat": the peer is
// already added; the user only names the group. Real mode creates it
// on the backend; demo mode says plainly that nothing is created.

export function useGroupHandoff(): {
  peer: { username: string; displayName: string | null } | null;
  clearPeer: () => void;
} {
  const [peer, setPeer] = useState<{ username: string; displayName: string | null } | null>(
    null,
  );
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const stored = readGroupHandoff();
      const withUser = params.get("with");
      if (params.get("create") === "group" && (withUser || stored)) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- handoff lives in URL/localStorage, read on mount
        setPeer(
          stored && (!withUser || stored.username === withUser)
            ? stored
            : { username: withUser as string, displayName: null },
        );
        clearGroupHandoff();
        params.delete("create");
        params.delete("with");
        const qs = params.toString();
        window.history.replaceState(
          null,
          "",
          `${window.location.pathname}${qs ? `?${qs}` : ""}`,
        );
      }
    } catch {
      /* no handoff */
    }
  }, []);
  return { peer, clearPeer: () => setPeer(null) };
}

export function GroupCreateSheet({
  peer,
  mode,
  onClose,
  onCreated,
}: {
  peer: { username: string; displayName: string | null };
  mode: "real" | "demo";
  onClose: () => void;
  onCreated: (conversationId: string) => void;
}) {
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const peerName = peer.displayName || `@${peer.username}`;

  const create = async () => {
    if (!title.trim()) {
      setError("Give the group a name first.");
      return;
    }
    if (mode === "demo") {
      setNotice(
        "Demo chat: groups are not created here. With a real account this makes a group with " +
          peerName +
          " already added.",
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      const id = await createGroupWith(title, [peer.username]);
      onCreated(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create that group.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet label="Create a group chat" onClose={onClose}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-bold text-vk-text dark:text-vk-dark-text">
          Create a group chat
        </h2>
        <button type="button" onClick={onClose} aria-label="Close" className="dx-icon-btn -mr-2">
          <IconX className="h-5 w-5" />
        </button>
      </div>
      <p className="mt-1 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
        {peerName} is already added. Name the group to create it.
      </p>
      <div className="mt-3 flex flex-wrap gap-1.5">
        <span className="flex items-center gap-2 rounded-full bg-vk-violet-soft py-1 pl-1 pr-3 text-[13px] font-semibold text-vk-violet-ink dark:bg-vk-dark-alt dark:text-vk-cyan-light">
          <span aria-hidden="true" className="flex h-6 w-6 items-center justify-center rounded-full bg-vk-violet text-[11px] font-bold text-white">{(peer.displayName || peer.username).charAt(0).toUpperCase()}</span>
          {peerName}
          <IconCheck className="h-3.5 w-3.5" aria-label="Added" />
        </span>
      </div>
      <label className="dx-label mt-4" htmlFor="group-handoff-title">
        Group name
      </label>
      <input
        id="group-handoff-title"
        type="text"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") void create();
        }}
        maxLength={80}
        placeholder="Group name"
        autoFocus
        className="dx-input"
      />
      {error && (
        <p role="alert" className="mt-3 rounded-[12px] border border-vk-error/30 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-vk-error dark:text-vk-error-light dark:bg-red-950/40">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="dx-pop mt-3 rounded-[12px] bg-vk-violet-soft px-3.5 py-2.5 text-sm font-medium text-vk-violet-dark dark:bg-vk-dark-alt dark:text-vk-cyan-light">
          {notice}
        </p>
      )}
      <button
        type="button"
        disabled={busy || !title.trim()}
        onClick={() => void create()}
        className="dx-btn dx-btn-primary mt-4 w-full"
      >
        {busy ? "Creating…" : "Create group"}
      </button>
    </Sheet>
  );
}
