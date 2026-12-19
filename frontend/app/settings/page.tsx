"use client";

// Settings and privacy, best-of pattern (Martin, 2026-12-19):
// Instagram/TikTok grouped sections with plain outline icons and
// value labels, X-style search on top, YouTube-style playback and
// data controls. Earlier Instagram pattern (2026-12-12):
// back + title, a search field that filters rows, grouped sections
// of icon rows with chevrons and value labels. Every row either
// works or says plainly that it is not connected yet; there are no
// dead rows. Theme is device-local and really applied; profile
// privacy, notification preferences, blocked accounts, Close
// Friends and muted chats are real server state
// (lib/settings-api.ts). Nothing expands under a row: every
// category and every panel row navigates to its own subpage at
// /settings/?section=<id> (a query route, because the static
// export cannot prerender a page per section), with a back
// button to its parent list. Legacy /settings#<id> links are
// replaced with the matching ?section= URL on load.

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Avatar } from "../../components/Avatar";
import { AuditLog } from "../../components/AuditLog";
import {
  AccessibilityPanel,
  ContentPrivacyPanel,
  TwoFactorPanel,
} from "../../components/SettingsExtras";
import { useOverlayFocus } from "../../lib/use-overlay-focus";
import {
  useReauthPrompt,
  withReauthRetry,
} from "../../components/ReauthDialog";
import { EditProfile } from "../../components/EditProfile";
import {
  ActivityListPanel,
  ArchivePanel,
  CrosspostingPanel,
  DevicePermissionsPanel,
  FreeSpacePanel,
  HideStoryPanel,
  ManagePostsPanel,
  OfflineVideosPanel,
  ProfileToolsPanel,
  RestrictedPanel,
  ReviewsPanel,
  ShareProfilePanel,
  SupportPanel,
  WallpaperPanel,
  YourActivityPanel,
} from "../../components/SettingsActivity";
import {
  InsightsPanel,
  ScheduledPanel,
} from "../../components/ScheduledInsights";
import {
  RecoveryCodePanel,
  recoveryErrorMessage,
} from "../../components/AuthForms";
import {
  IconArchive,
  IconAtSign,
  IconChat,
  IconCheck,
  IconFilm,
  IconFlame,
  IconListView,
  IconMonitor,
  IconUser,
  IconBell,
  IconCalendar,
  IconChevronLeft,
  IconChevronRight,
  IconClock,
  IconEdit,
  IconEyeOff,
  IconDelete,
  IconHelpCircle,
  IconIgBookmark,
  IconIgEye,
  IconInfoCircle,
  IconKickBan,
  IconList,
  IconLock,
  IconLogout,
  IconMoon,
  IconPlayCircle,
  IconEye,
  IconSearch,
  IconSendInvites,
  IconTranslate,
  IconUserCheck,
  IconCamera,
  IconDownload,
  IconGlobe,
  IconGrid,
  IconHeart,
  IconIgRepost,
  IconLocationPin,
  IconMessage,
  IconMic,
  IconReport,
  IconSettings,
  IconShare,
  IconSmile,
  IconSticker,
  IconUsers,
  IconVideo,
} from "../../components/icons";
import { api, ApiError } from "../../lib/api";
import { loginHref } from "../../lib/login-href";
import {
  REAL_API_URL,
  RealApiError,
  fetchWithRealAuth,
  getRealToken,
  realNewRecoveryCode,
  realSearchUsers,
  storeRealSession,
  type RealUser,
} from "../../lib/real-api";
import {
  KeyBackupError,
  exportKeyBackup,
  importKeyBackup,
} from "../../lib/chat-crypto";
import {
  addCloseFriend,
  DEFAULT_NOTIFICATION_PREFS,
  deleteMyAccount,
  downloadMyExport,
  getMyInvites,
  getMyPrivacy,
  inviteLinkFor,
  getNotificationPrefs,
  listBlocked,
  listCloseFriends,
  listMutedChats,
  removeCloseFriend,
  setMyPrivacy,
  setNotificationPrefs,
  unblockUser,
  unmuteChat,
  getAccountSettings,
  setAccountSettings,
  type AccountSettings,
  type MutedChat,
  type MyInvites,
  type NotificationPrefs,
  type SettingsUser,
} from "../../lib/settings-api";
import { useAuth } from "../../lib/auth";
import {
  getStoredRealProfile,
  listUserPosts,
  type RealProfile,
} from "../../lib/posts-api";
import { setTheme, useTheme } from "../../lib/theme";
import { setLocalPrefs, useLocalPrefs } from "../../lib/local-prefs";
import {
  QUALITY_OPTIONS,
  loadQualityPref,
  saveQualityPref,
  type QualityPref,
} from "../../lib/adaptive-quality";

const PREFS_KEY = "dixlen_notif_prefs";
const CHAT_PREFS_KEY = "dixlen-chat-prefs-v1";

// Notification switches are server state (GET/PATCH
// /me/notification-prefs). localStorage is only a first-paint
// mirror of the last server answer, never the source of truth.
function loadPrefsCache(): NotificationPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_NOTIFICATION_PREFS;
    const parsed = JSON.parse(raw) as Partial<NotificationPrefs> & {
      newFollowers?: boolean;
      reactions?: boolean;
    };
    return {
      likes: parsed.likes ?? parsed.reactions ?? true,
      comments: parsed.comments ?? true,
      follows: parsed.follows ?? parsed.newFollowers ?? true,
      messages: parsed.messages ?? true,
    };
  } catch {
    return DEFAULT_NOTIFICATION_PREFS;
  }
}

function savePrefsCache(prefs: NotificationPrefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* mirror only */
  }
}

// Muted/archived chats live in the chat prefs blob. Read/write that
// same key directly so Settings reflects Messages. Defaults are
// empty: no sample chats are ever listed.
function loadChatLists(): { muted: string[]; archived: string[] } {
  try {
    const raw = localStorage.getItem(CHAT_PREFS_KEY);
    if (!raw) return { muted: [], archived: [] };
    const parsed = JSON.parse(raw) as { muted?: string[]; archived?: string[] };
    return {
      muted: Array.isArray(parsed.muted) ? parsed.muted : [],
      archived: Array.isArray(parsed.archived) ? parsed.archived : [],
    };
  } catch {
    return { muted: [], archived: [] };
  }
}

function saveChatLists(lists: { muted: string[]; archived: string[] }) {
  try {
    const raw = localStorage.getItem(CHAT_PREFS_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    localStorage.setItem(
      CHAT_PREFS_KEY,
      JSON.stringify({ ...parsed, muted: lists.muted, archived: lists.archived }),
    );
  } catch {
    /* storage unavailable */
  }
}

function chatLabel(id: string): string {
  const name = id.replace(/^(conv|group|channel)-/, "").replace(/-/g, " ");
  return name.charAt(0).toUpperCase() + name.slice(1);
}

type ProfileForm = {
  display_name: string;
  bio: string;
  avatar_url: string;
  cover_url: string;
  location: string;
  website: string;
};

const EMPTY_FORM: ProfileForm = {
  display_name: "",
  bio: "",
  avatar_url: "",
  cover_url: "",
  location: "",
  website: "",
};

type Row = {
  id: string;
  label: string;
  sub?: string;
  value?: string;
  icon: React.ReactNode;
  /** Hex for the icon tile (solid on category rows, tinted below). */
  tile: string;
  keywords: string;
  href?: string;
  panel?: string;
  danger?: boolean;
  onClick?: () => void;
};

type Category = {
  id: string;
  /** Root-list section heading (Instagram/TikTok grouping). */
  group: string;
  label: string;
  sub: string;
  icon: React.ReactNode;
  tile: string;
  keywords: string;
  /** Sub-rows, or a direct panel when the category is one setting. */
  rows?: Row[];
  panel?: string;
};

// Device-local Power Saving / Chat Folders prefs. There is no
// server endpoint for either yet, so they live in localStorage on
// this device and the UI says so. Reduce-animations toggles the
// `dx-reduce-motion` class on <html> (app/globals.css); data saver
// is the real autoplay pref from lib/local-prefs.ts, inverted, so
// it can never disagree with Chat Settings. Folders are names
// only until Messages learns to filter by them.
const POWER_KEY = "dixlen-power-prefs-v1";
const FOLDERS_KEY = "dixlen-chat-folders-v1";

function loadReduceAnimations(): boolean {
  try {
    const raw = localStorage.getItem(POWER_KEY);
    return raw ? Boolean(JSON.parse(raw).reduceAnimations) : false;
  } catch {
    return false;
  }
}

function applyReduceAnimations(on: boolean) {
  document.documentElement.classList.toggle("dx-reduce-motion", on);
  try {
    localStorage.setItem(POWER_KEY, JSON.stringify({ reduceAnimations: on }));
  } catch {
    /* applies for this session */
  }
}

function loadFolders(): string[] {
  try {
    const raw = localStorage.getItem(FOLDERS_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed)
      ? parsed.filter((f): f is string => typeof f === "string" && Boolean(f.trim())).slice(0, 20)
      : [];
  } catch {
    return [];
  }
}

function saveFolders(folders: string[]) {
  try {
    localStorage.setItem(FOLDERS_KEY, JSON.stringify(folders));
  } catch {
    /* in-memory only this session */
  }
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

// One URL per settings subpage: /settings/?section=<id>, where
// <id> is a category id (its row list, or its panel when the
// category is a single setting) or a panel id. Panel ids are
// unique against category ids (the storage and device-activity
// panels live inside the data-storage / devices categories), so
// a section value always names exactly one subpage.
const sectionHref = (section: string) =>
  `/settings/?section=${encodeURIComponent(section)}`;

// Legacy /settings#<id> deep links (other pages still link that
// way) land on the same subpage the row now opens. Hashes that
// named a category, or the saved row (a link out to Explore),
// land on the owning category list.
const HASH_SECTIONS: Record<string, string> = {
  account: "account", invite: "invite", activity: "activity",
  scheduled: "scheduled", insights: "insights", saved: "account",
  archive: "archive",
  "chat-settings": "chat-settings", appearance: "appearance",
  "content-privacy": "content-privacy", muted: "muted",
  "privacy-security": "privacy-security", privacy: "privacy",
  "close-friends": "close-friends", blocked: "blocked",
  "recovery-code": "recovery-code",
  "change-password": "change-password",
  "two-factor": "two-factor", "key-backup": "key-backup",
  notifications: "notifications",
  "data-storage": "data-storage", storage: "storage",
  "export-data": "export-data",
  "chat-folders": "chat-folders",
  devices: "devices", "device-activity": "device-activity",
  "power-saving": "power-saving", language: "language",
  playback: "playback", accessibility: "accessibility",
  help: "help", about: "about", "delete-account": "delete-account",
  "manage-posts": "manage-posts", "share-profile": "share-profile",
  "profile-tools": "profile-tools", crossposting: "crossposting",
  interactions: "interactions", comments: "comments", mentions: "mentions",
  "messages-story-replies": "messages-story-replies",
  "sharing-reuse": "sharing-reuse", restricted: "restricted",
  "limit-interactions": "limit-interactions", "hidden-words": "hidden-words",
  "hide-story": "hide-story", "following-list": "following-list",
  "liked-videos": "liked-videos", viewers: "viewers",
  "display-share": "display-share", downloads: "downloads",
  "audience-control": "audience-control",
  "content-preferences": "content-preferences", timeline: "timeline",
  "explore-settings": "explore-settings", captions: "captions",
  display: "display", "chat-controls": "chat-controls",
  wallpaper: "wallpaper", "time-wellbeing": "time-wellbeing",
  "contacts-location": "contacts-location",
  "device-permissions": "device-permissions",
  "website-permissions": "website-permissions",
  "offline-videos": "offline-videos", "free-space": "free-space",
  "ask-question": "ask-question", feedback: "feedback",
  "report-problem": "report-problem", "privacy-center": "privacy-center",
  terms: "terms", "profile-status": "profile-status",
  "security-access": "security-access", general: "general",
  history: "history", "activity-center": "activity-center",
  "inbox-messaging": "inbox-messaging",
  "like-share-counts": "like-share-counts",
  "archiving-downloading": "archiving-downloading",
};

function SettingsInner() {
  const { token, user, realUser, loading, refreshMe, logout } = useAuth();
  const router = useRouter();
  const [query, setQuery] = useState("");
  // The open subpage, if any: ?section=<category-or-panel-id>.
  // No section is the root list (search, profile card, categories).
  const searchParams = useSearchParams();
  const section = searchParams.get("section");
  // Sections visited since this page mounted, oldest first. The
  // in-page back button uses real history when the user navigated
  // here from inside Settings (so browser back/forward and the
  // root search text behave), and pushes the parent list when
  // the subpage was deep-linked, where history would leave
  // Settings entirely.
  const navStackRef = useRef<(string | null)[]>([section]);
  useEffect(() => {
    const stack = navStackRef.current;
    if (stack[stack.length - 1] === section) return;
    if (stack.length > 1 && stack[stack.length - 2] === section) {
      stack.pop();
    } else {
      stack.push(section);
    }
  }, [section]);
  const goBack = (parent: string | null) => {
    if (navStackRef.current.length > 1) {
      router.back();
    } else {
      navStackRef.current = [parent];
      router.push(parent ? sectionHref(parent) : "/settings");
    }
  };
  const localPrefs = useLocalPrefs();
  const [reduceAnimations, setReduceAnimations] = useState(false);
  const [qualityPref, setQualityPref] = useState<QualityPref>("auto");
  const [folders, setFolders] = useState<string[]>([]);
  const [folderName, setFolderName] = useState("");
  const [storageUsage, setStorageUsage] = useState<{
    usage: number;
    quota: number;
  } | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [realProfile, setRealProfile] = useState<RealProfile | null>(null);
  const [activity, setActivity] = useState<string>("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryError, setRecoveryError] = useState("");

  const [form, setForm] = useState<ProfileForm>(EMPTY_FORM);
  const [savedForm, setSavedForm] = useState<ProfileForm>(EMPTY_FORM);
  const [profileMsg, setProfileMsg] = useState("");
  const [profileError, setProfileError] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  const [prefs, setPrefs] = useState<NotificationPrefs>(
    DEFAULT_NOTIFICATION_PREFS,
  );
  const [prefsState, setPrefsState] = useState<
    "loading" | "ready" | "error"
  >("loading");
  const [prefsBusy, setPrefsBusy] = useState<keyof NotificationPrefs | null>(
    null,
  );
  const [prefsError, setPrefsError] = useState("");
  const theme = useTheme();
  const [isPrivate, setIsPrivate] = useState<boolean | null>(null);
  const [privacyBusy, setPrivacyBusy] = useState(false);
  const [blocked, setBlocked] = useState<SettingsUser[] | null>(null);
  const [closeFriends, setCloseFriends] = useState<SettingsUser[] | null>(null);
  const [mutedChats, setMutedChats] = useState<MutedChat[] | null>(null);
  const [settingsError, setSettingsError] = useState("");
  const [cfQuery, setCfQuery] = useState("");
  const [cfResults, setCfResults] = useState<RealUser[]>([]);
  const [cfBusy, setCfBusy] = useState(false);
  const [chatLists, setChatLists] = useState<{ muted: string[]; archived: string[] }>({
    muted: [],
    archived: [],
  });
  const [invites, setInvites] = useState<MyInvites | null>(null);
  const [accountSettings, setAccountSettingsState] =
    useState<AccountSettings | null>(null);
  const [accountSettingsError, setAccountSettingsError] = useState("");
  const [inviteCopied, setInviteCopied] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [exportDecrypt, setExportDecrypt] = useState(true);
  const [exportSummary, setExportSummary] = useState("");
  const [exportError, setExportError] = useState("");
  const [exportDone, setExportDone] = useState(false);
  // One confirm dialog for every destructive/session action here
  // (recovery-code rotate, log out, log out everywhere, delete key
  // backup): nothing in that class fires on a single tap any more.
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    body: string;
    confirmLabel: string;
    run: () => void | Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [confirmError, setConfirmError] = useState("");
  // Confirm dialog keyboard: focus Cancel on open, Tab trapped,
  // Escape closes, focus returns to the row that opened it.
  const confirmPanelRef = useOverlayFocus(
    confirmAction !== null,
    () => {
      setConfirmError("");
      setConfirmAction(null);
    },
  );
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordMsg, setPasswordMsg] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [backupPassphrase, setBackupPassphrase] = useState("");
  const [backupPassphraseConfirm, setBackupPassphraseConfirm] = useState("");
  const [restorePassphrase, setRestorePassphrase] = useState("");
  const [backupBusy, setBackupBusy] = useState(false);
  const promptReauth = useReauthPrompt();
  const [backupMsg, setBackupMsg] = useState("");
  const [backupError, setBackupError] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteConfirming, setDeleteConfirming] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  useEffect(() => {
    if (!loading && !user) router.replace(loginHref());
  }, [loading, user, router]);

  useEffect(() => {
    if (user && !realUser) {
      const next: ProfileForm = {
        display_name: user.display_name ?? "",
        bio: user.bio ?? "",
        avatar_url: user.avatar_url ?? "",
        cover_url: user.cover_url ?? "",
        location: user.location ?? "",
        website: user.website ?? "",
      };
      setForm(next);
      setSavedForm(next);
    }
    setPrefs(loadPrefsCache());
    setChatLists(loadChatLists());
    const reduce = loadReduceAnimations();
    setReduceAnimations(reduce);
    applyReduceAnimations(reduce);
    setFolders(loadFolders());
    setQualityPref(loadQualityPref());
    if (navigator.storage?.estimate) {
      navigator.storage
        .estimate()
        .then((est) =>
          setStorageUsage({ usage: est.usage ?? 0, quota: est.quota ?? 0 }),
        )
        .catch(() => setStorageUsage(null));
    }
    setRealProfile(getStoredRealProfile());
    // Legacy hash deep links (/settings#archive, #scheduled,
    // #content-privacy, category ids, ...): replace with the
    // ?section= subpage for the same setting. Only from the root
    // list, so a hash never overrides an explicit section.
    const hashSection = HASH_SECTIONS[window.location.hash.slice(1)];
    if (hashSection && !new URLSearchParams(window.location.search).has("section")) {
      navStackRef.current = [hashSection];
      router.replace(sectionHref(hashSection));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.username, realUser?.username]);

  useEffect(() => {
    if (!realUser) return;
    let cancelled = false;
    Promise.allSettled([
      getMyPrivacy(),
      listBlocked(),
      listCloseFriends(),
      listMutedChats(),
      getNotificationPrefs(),
      getMyInvites(),
      getAccountSettings(),
    ]).then(([privacy, blockedRes, closeRes, mutedRes, prefsRes, invitesRes, settingsRes]) => {
      if (cancelled) return;
      if (privacy.status === "fulfilled") setIsPrivate(privacy.value);
      if (blockedRes.status === "fulfilled") setBlocked(blockedRes.value);
      if (closeRes.status === "fulfilled") setCloseFriends(closeRes.value);
      if (mutedRes.status === "fulfilled") setMutedChats(mutedRes.value);
      if (invitesRes.status === "fulfilled") setInvites(invitesRes.value);
      if (settingsRes.status === "fulfilled") setAccountSettingsState(settingsRes.value);
      if (prefsRes.status === "fulfilled") {
        setPrefs(prefsRes.value);
        savePrefsCache(prefsRes.value);
        setPrefsState("ready");
      } else {
        setPrefsState("error");
      }
      if ([privacy, blockedRes, closeRes, mutedRes].some((r) => r.status === "rejected")) {
        setSettingsError("Some settings could not be loaded from the server.");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [realUser]);

  useEffect(() => {
    if (!realUser || section !== "activity") return;
    let cancelled = false;
    Promise.all([
      listUserPosts(realUser.username, { kind: "post", limit: 100 }),
      listUserPosts(realUser.username, { kind: "reel", limit: 100 }),
      listUserPosts(realUser.username, { kind: "story", limit: 100 }),
    ])
      .then(([posts, reels, stories]) => {
        if (cancelled) return;
        setActivity(
          `${posts.length} post${posts.length === 1 ? "" : "s"}, ${reels.length} reel${reels.length === 1 ? "" : "s"}, ${stories.length} ${stories.length === 1 ? "story" : "stories"} published.`,
        );
      })
      .catch(() => {
        if (!cancelled) setActivity("Your activity could not be loaded.");
      });
    return () => {
      cancelled = true;
    };
  }, [realUser, section]);

  const dirty = JSON.stringify(form) !== JSON.stringify(savedForm);

  const saveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || savingProfile || !dirty) return;
    setProfileError("");
    setProfileMsg("");
    setSavingProfile(true);
    try {
      await api.updateProfile(token, { ...form });
      setSavedForm(form);
      setProfileMsg("Profile saved.");
      await refreshMe();
    } catch (err) {
      setProfileError(
        err instanceof ApiError ? err.message : "Could not save your profile. Try again.",
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const reloadPrefs = async () => {
    setPrefsState("loading");
    setPrefsError("");
    try {
      const fresh = await getNotificationPrefs();
      setPrefs(fresh);
      savePrefsCache(fresh);
      setPrefsState("ready");
    } catch {
      setPrefsState("error");
    }
  };

  const togglePref = async (key: keyof NotificationPrefs) => {
    if (!realUser || prefsState !== "ready" || prefsBusy) return;
    const previous = prefs;
    const next = { ...prefs, [key]: !prefs[key] };
    setPrefs(next);
    setPrefsBusy(key);
    setPrefsError("");
    try {
      const saved = await setNotificationPrefs({ [key]: next[key] });
      setPrefs(saved);
      savePrefsCache(saved);
    } catch {
      setPrefs(previous);
      setPrefsError("That choice could not be saved. Try again.");
    } finally {
      setPrefsBusy(null);
    }
  };

  // lib/theme.ts is the single source: setTheme notifies every
  // subscriber (this page, TopBar, other tabs) at once.
  const pickTheme = (next: "dark" | "light") => {
    setTheme(next);
  };

  const unmute = (id: string) => {
    const next = {
      ...chatLists,
      muted: chatLists.muted.filter((m) => m !== id),
    };
    setChatLists(next);
    saveChatLists(next);
  };

  const togglePrivacy = async () => {
    if (!realUser || isPrivate === null || privacyBusy) return;
    const next = !isPrivate;
    setPrivacyBusy(true);
    setSettingsError("");
    setIsPrivate(next);
    try {
      setIsPrivate(await setMyPrivacy(next));
    } catch {
      setIsPrivate(!next);
      setSettingsError("Your privacy setting could not be saved. Try again.");
    } finally {
      setPrivacyBusy(false);
    }
  };

  const doUnblock = async (username: string) => {
    setSettingsError("");
    try {
      await unblockUser(username);
      setBlocked((prev) => (prev ?? []).filter((u) => u.username !== username));
    } catch {
      setSettingsError(`@${username} could not be unblocked. Try again.`);
    }
  };

  const doUnmuteReal = async (conversationId: string) => {
    setSettingsError("");
    try {
      await unmuteChat(conversationId);
      setMutedChats((prev) =>
        (prev ?? []).filter((c) => c.conversation_id !== conversationId),
      );
    } catch {
      setSettingsError("That chat could not be unmuted. Try again.");
    }
  };

  const searchCloseFriends = async () => {
    const q = cfQuery.trim();
    if (!q || cfBusy) return;
    setCfBusy(true);
    setSettingsError("");
    try {
      const results = await realSearchUsers(q);
      const member = new Set((closeFriends ?? []).map((u) => u.username));
      setCfResults(results.filter((u) => !member.has(u.username)));
    } catch {
      setSettingsError("People search failed. Try again.");
    } finally {
      setCfBusy(false);
    }
  };

  const doAddCloseFriend = async (username: string) => {
    setSettingsError("");
    try {
      const added = await addCloseFriend(username);
      setCloseFriends((prev) => [...(prev ?? []), added]);
      setCfResults((prev) => prev.filter((u) => u.username !== username));
    } catch {
      setSettingsError(`@${username} could not be added. Try again.`);
    }
  };

  const doRemoveCloseFriend = async (username: string) => {
    setSettingsError("");
    try {
      await removeCloseFriend(username);
      setCloseFriends((prev) =>
        (prev ?? []).filter((u) => u.username !== username),
      );
    } catch {
      setSettingsError(`@${username} could not be removed. Try again.`);
    }
  };

  const generateRecoveryCode = async () => {
    if (recoveryBusy) return;
    setRecoveryError("");
    setRecoveryBusy(true);
    try {
      const { recovery_code } = realUser
        ? await realNewRecoveryCode()
        : token
          ? await api.newRecoveryCode(token)
          : (() => {
              throw new Error("Log in again to generate a recovery code.");
            })();
      setRecoveryCode(recovery_code);
    } catch (err) {
      setRecoveryError(recoveryErrorMessage(err));
    } finally {
      setRecoveryBusy(false);
    }
  };

  // Direct calls for the 2026-12-13 auth/key-backup endpoints
  // (no wrappers in lib/real-api.ts yet; same Bearer + error shape
  // as lib/settings-api.ts).
  const authRequest = async <T,>(
    path: string,
    options: { method?: string; body?: unknown } = {},
  ): Promise<T> => {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    const realToken = getRealToken();
    if (realToken) headers["Authorization"] = `Bearer ${realToken}`;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 15_000);
    let res: Response;
    try {
      res = await fetchWithRealAuth(`${REAL_API_URL}${path}`, {
        method: options.method ?? "GET",
        headers,
        body:
          options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });
    } catch (err) {
      const timedOut = err instanceof DOMException && err.name === "AbortError";
      throw new RealApiError(
        timedOut
          ? "The Dixlen server took too long to answer. Try again."
          : "Could not reach the Dixlen server. Check your connection and try again.",
        0,
        timedOut ? "timeout" : "network",
      );
    } finally {
      window.clearTimeout(timer);
    }
    const data = (await res.json().catch(() => ({}))) as {
      error?: { code?: string; message?: string } | string;
      message?: string;
    } & T;
    if (!res.ok) {
      const serverMessage =
        typeof data.error === "string"
          ? data.error
          : (data.error?.message ?? data.message);
      throw new RealApiError(
        serverMessage || `Request failed (${res.status})`,
        res.status,
        typeof data.error === "object" ? (data.error?.code ?? "") : "",
      );
    }
    return data;
  };

  const doChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!realUser || passwordBusy || !currentPassword || !newPassword) return;
    setPasswordError("");
    setPasswordMsg("");
    setPasswordBusy(true);
    try {
      const res = await authRequest<{
        ok: boolean;
        token: string;
        refresh_token?: string;
        expires_in?: number;
      }>("/auth/change-password",
        {
          method: "POST",
          body: {
            current_password: currentPassword,
            new_password: newPassword,
          },
        },
      );
      // The server revoked every other session; this device keeps
      // going on the fresh token it returned.
      if (res.token)
        storeRealSession(
          res.token,
          realUser,
          res.refresh_token ? res : undefined,
        );
      setCurrentPassword("");
      setNewPassword("");
      setPasswordMsg(
        "Password changed. Every other signed-in device has been signed out.",
      );
    } catch (err) {
      setPasswordError(
        err instanceof Error
          ? err.message
          : "Your password could not be changed. Try again.",
      );
    } finally {
      setPasswordBusy(false);
    }
  };

  const doLogoutEverywhere = async () => {
    await authRequest<{ ok: boolean; token: string }>("/auth/logout-all", {
      method: "POST",
      body: {},
    });
    // Every session (including this one) is revoked server-side;
    // clear this device and land on the login page.
    logout();
    router.replace("/login");
  };

  const doCreateKeyBackup = async () => {
    if (!realUser || backupBusy) return;
    setBackupError("");
    setBackupMsg("");
    if (backupPassphrase.length < 8) {
      setBackupError("Use a backup passphrase of at least 8 characters.");
      return;
    }
    if (backupPassphrase !== backupPassphraseConfirm) {
      setBackupError("The two passphrases do not match.");
      return;
    }
    setBackupBusy(true);
    try {
      const blob = await exportKeyBackup(realUser.username, backupPassphrase);
      const saved = await withReauthRetry(
        promptReauth,
        {
          title: "Confirm it's you",
          description:
            "Saving a key backup replaces any backup already on the server. Enter your account password to continue.",
          confirmLabel: "Save backup",
        },
        (fields) =>
          authRequest("/me/key-backup", {
            method: "PUT",
            body: { blob, ...fields },
          }),
      );
      if (!saved) return;
      setBackupPassphrase("");
      setBackupPassphraseConfirm("");
      setBackupMsg(
        "Encrypted key backup saved. Only ciphertext is on the server; your passphrase never leaves this device.",
      );
    } catch (err) {
      setBackupError(
        err instanceof KeyBackupError || err instanceof Error
          ? err.message
          : "The key backup could not be saved. Try again.",
      );
    } finally {
      setBackupBusy(false);
    }
  };

  const doRestoreKeyBackup = async () => {
    if (!realUser || backupBusy || !restorePassphrase) return;
    setBackupError("");
    setBackupMsg("");
    setBackupBusy(true);
    try {
      const res = await authRequest<{ blob?: string | null }>(
        "/me/key-backup",
      );
      if (!res.blob) {
        setBackupError("There is no key backup on the server for this account.");
        return;
      }
      const restored = await withReauthRetry(
        promptReauth,
        {
          title: "Confirm it's you",
          description:
            "Restoring makes this device your registered encryption device. Enter your account password to continue.",
          confirmLabel: "Restore key",
        },
        (fields) =>
          importKeyBackup(realUser.username, res.blob!, restorePassphrase, fields),
      );
      if (!restored) return;
      setRestorePassphrase("");
      setBackupMsg(
        "Message key restored on this device. Older encrypted messages should decrypt here now.",
      );
    } catch (err) {
      setBackupError(
        err instanceof Error
          ? err.message
          : "The key backup could not be restored. Try again.",
      );
    } finally {
      setBackupBusy(false);
    }
  };

  const doDeleteKeyBackup = async () => {
    setBackupError("");
    setBackupMsg("");
    setBackupBusy(true);
    try {
      const deleted = await withReauthRetry(
        promptReauth,
        {
          title: "Confirm it's you",
          description:
            "Deleting your key backup cannot be undone. Enter your account password to continue.",
          confirmLabel: "Delete backup",
        },
        (fields) =>
          authRequest("/me/key-backup", { method: "DELETE", body: fields }),
      );
      if (!deleted) return;
      setBackupMsg("Key backup deleted from the server.");
    } catch (err) {
      setBackupError(
        err instanceof Error
          ? err.message
          : "The key backup could not be deleted. Try again.",
      );
    } finally {
      setBackupBusy(false);
    }
  };

  const copyInviteLink = async () => {
    if (!user) return;
    const link = invites?.invite_link || inviteLinkFor(user.username);
    try {
      await navigator.clipboard.writeText(link);
      setInviteCopied(true);
      window.setTimeout(() => setInviteCopied(false), 2000);
    } catch {
      setInviteCopied(false);
    }
  };

  const doExport = async () => {
    if (!realUser || exportBusy) return;
    setExportError("");
    setExportDone(false);
    setExportSummary("");
    setExportBusy(true);
    try {
      const summary = await downloadMyExport(realUser.username, {
        decrypt: exportDecrypt,
      });
      if (summary) {
        setExportSummary(
          `${summary.decrypted} encrypted message${summary.decrypted === 1 ? "" : "s"} decrypted on this device` +
            (summary.undecryptable > 0
              ? `; ${summary.undecryptable} could not be decrypted here and stay as ciphertext.`
              : "."),
        );
      }
      setExportDone(true);
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : "Your data could not be exported. Try again.",
      );
    } finally {
      setExportBusy(false);
    }
  };

  const doDeleteAccount = async () => {
    if (!realUser || deleteBusy || !deletePassword) return;
    setDeleteError("");
    setDeleteBusy(true);
    try {
      await deleteMyAccount(deletePassword);
      // The account and every session for it are gone server-side;
      // clear this device and land on the login page.
      logout();
      router.replace("/login");
    } catch (err) {
      setDeleteError(
        err instanceof Error
          ? err.message
          : "Your account could not be deleted. Try again.",
      );
      setDeleteBusy(false);
    }
  };

  const { categories, extraSections } = useMemo((): {
    categories: Category[];
    extraSections: { title: string; rows: Row[] }[];
  } => {
    if (!user) return { categories: [], extraSections: [] };
    const iconCls = "h-6 w-6";
    const mutedCount = realUser
      ? (mutedChats?.length ?? 0)
      : chatLists.muted.length;
    const notifOn = Object.values(prefs).filter(Boolean).length;
    const powerOn = reduceAnimations || !localPrefs.autoplayVideos;
    const categories: Category[] = [
      {
        id: "account",
        group: "Your account",
        label: "Account",
        sub: `@${user.username}${realUser && isPrivate !== null ? ` · ${isPrivate ? "Private" : "Public"} account` : ""}`,
        icon: <IconUser className={iconCls} />,
        tile: "#615dfa",
        keywords: "account profile username invite activity scheduled insights saved archive",
        rows: [
          {
            id: "invite", label: "Invite friends", sub: "Your personal invite link",
            value: realUser && invites && invites.invite_count > 0 ? `${invites.invite_count} joined` : undefined,
            icon: <IconSendInvites className={iconCls} />, tile: "#22a06b",
            keywords: "invite friends link referral ref share join", panel: "invite",
          },
          {
            id: "activity", label: "Your activity", sub: "Posts, reels and stories you published",
            icon: <IconClock className={iconCls} />, tile: "#e8930c",
            keywords: "activity history posts time", panel: "activity",
          },
          {
            id: "scheduled", label: "Scheduled", sub: "Posts and reels waiting to publish",
            icon: <IconCalendar className={iconCls} />, tile: "#8e5bd6",
            keywords: "scheduled schedule later publish queue timer", panel: "scheduled",
          },
          {
            id: "insights", label: "Insights", sub: "Views, likes, reposts and shares",
            icon: <IconIgEye className={iconCls} />, tile: "#0091c8",
            keywords: "insights analytics views likes shares stats reach", panel: "insights",
          },
          {
            id: "saved", label: "Saved", sub: "Posts you bookmarked",
            icon: <IconIgBookmark className={iconCls} />, tile: "#e5488d",
            keywords: "saved bookmark collection", href: "/search?saved=1",
          },
          {
            id: "archive", label: "Archive",
            sub: chatLists.archived.length > 0 ? `${chatLists.archived.length} archived chats on this device` : "Archived chats on this device",
            icon: <IconArchive className={iconCls} />, tile: "#98a2b3",
            keywords: "archive archived posts stories chats", panel: "archive",
          },
          {
            id: "manage-posts", label: "Manage posts", sub: "Archive or review posts and reels",
            icon: <IconGrid className={iconCls} />, tile: "#5b6472",
            keywords: "manage posts reels archive delete content", panel: "manage-posts",
          },
          {
            id: "share-profile", label: "Share profile", sub: "Copy or send your profile link",
            icon: <IconShare className={iconCls} />, tile: "#2f7de1",
            keywords: "share profile link copy send", panel: "share-profile",
          },
          {
            id: "profile-tools", label: "Profile type and tools", sub: "Professional account, insights and scheduling",
            icon: <IconSettings className={iconCls} />, tile: "#615dfa",
            keywords: "profile type tools professional creator dashboard", panel: "profile-tools",
          },
          {
            id: "crossposting", label: "Crossposting", sub: "Share your Dixlen link to other apps",
            icon: <IconGlobe className={iconCls} />, tile: "#0091c8",
            keywords: "crossposting share x telegram whatsapp other apps", panel: "crossposting",
          },
          {
            id: "add-profile", label: "Add profile", sub: "Create another Dixlen account",
            icon: <IconUser className={iconCls} />, tile: "#22a06b",
            keywords: "add profile account switch create login", href: "/register",
          },
        ],
      },
      {
        id: "chat-settings",
        group: "Content and display",
        label: "Content preferences",
        sub: `${theme === "dark" ? "Dark" : "Light"} theme${mutedCount > 0 ? ` · ${mutedCount} muted chat${mutedCount === 1 ? "" : "s"}` : ""}`,
        icon: <IconChat className={iconCls} />,
        tile: "#2f7de1",
        keywords: "chat settings appearance theme dark light read receipts autoplay muted",
        rows: [
          {
            id: "appearance", label: "Appearance", value: theme === "dark" ? "Dark" : "Light",
            sub: "Light or dark theme on this device",
            icon: <IconMoon className={iconCls} />, tile: "#7c78ff",
            keywords: "appearance theme dark light mode", panel: "appearance",
          },
          {
            id: "content-privacy", label: "Messages and content controls",
            sub: "Read receipts, online status, autoplay, muted words",
            icon: <IconEyeOff className={iconCls} />, tile: "#2f7de1",
            keywords: "read receipts presence online autoplay sensitive blur muted words keywords filter",
            panel: "content-privacy",
          },
          {
            id: "muted", label: "Muted chats",
            sub: mutedCount > 0 ? `${mutedCount} chat${mutedCount === 1 ? "" : "s"} muted` : "Chats you silenced in Messages",
            value: mutedCount > 0 ? String(mutedCount) : undefined,
            icon: <IconEyeOff className={iconCls} />, tile: "#e8930c",
            keywords: "muted mute chats accounts", panel: "muted",
          },
          {
            id: "content-preferences", label: "Content preferences", sub: "Sensitive content and suggested content",
            icon: <IconEye className={iconCls} />, tile: "#5b6472",
            keywords: "content preferences sensitive suggested recommendations", panel: "content-preferences",
          },
          {
            id: "timeline", label: "Timeline", sub: "Default feed and chronological order",
            icon: <IconClock className={iconCls} />, tile: "#2f7de1",
            keywords: "timeline feed for you following chronological favorites", panel: "timeline",
          },
          {
            id: "explore-settings", label: "Explore", sub: "Personalized suggestions",
            icon: <IconSearch className={iconCls} />, tile: "#0091c8",
            keywords: "explore discover suggested personalized recommendations", panel: "explore-settings",
          },
          {
            id: "captions", label: "Captions", sub: "Caption display for videos that have them",
            icon: <IconChat className={iconCls} />, tile: "#5b6472",
            keywords: "captions subtitles cc video text size", panel: "captions",
          },
          {
            id: "like-share-counts", label: "Like and share counts", sub: "Show counts on posts and reels",
            icon: <IconHeart className={iconCls} />, tile: "#e5488d",
            keywords: "like share counts hide numbers", panel: "like-share-counts",
          },
          {
            id: "wallpaper", label: "Wallpaper", sub: "Default chat background on this device",
            icon: <IconFilm className={iconCls} />, tile: "#8e5bd6",
            keywords: "wallpaper chat background theme", panel: "wallpaper",
          },
        ],
      },
      {
        id: "privacy-security",
        group: "Who can see and reach you",
        label: "Privacy & Security",
        sub: realUser
          ? `${isPrivate === null ? "Profile privacy" : isPrivate ? "Private account" : "Public account"}${blocked && blocked.length > 0 ? ` · ${blocked.length} blocked` : ""}`
          : "Profile privacy, blocked accounts, password",
        icon: <IconLock className={iconCls} />,
        tile: "#22a06b",
        keywords: "privacy security private blocked close friends password two factor recovery key backup encryption",
        rows: [
          {
            id: "privacy", label: "Profile privacy",
            value: realUser ? (isPrivate === null ? undefined : isPrivate ? "Private" : "Public") : "Public",
            sub: "Who can see your posts, reels and stories",
            icon: <IconLock className={iconCls} />, tile: "#22a06b",
            keywords: "privacy private public profile visibility", panel: "privacy",
          },
          {
            id: "privacy-dashboard", label: "Privacy dashboard",
            sub: "Which chats are encrypted, and what metadata exists",
            icon: <IconIgEye className={iconCls} />, tile: "#0091c8",
            keywords: "privacy dashboard encryption e2e metadata media chats",
            href: "/privacy-dashboard",
          },
          {
            id: "close-friends", label: "Close Friends",
            sub: "Your list for a smaller audience",
            value: realUser && closeFriends && closeFriends.length > 0 ? String(closeFriends.length) : undefined,
            icon: <IconUserCheck className={iconCls} />, tile: "#22a06b",
            keywords: "close friends list story audience", panel: "close-friends",
          },
          {
            id: "blocked", label: "Blocked accounts",
            sub: blocked && blocked.length > 0 ? `${blocked.length} account${blocked.length === 1 ? "" : "s"} blocked` : "People who cannot message you",
            value: realUser && blocked && blocked.length > 0 ? String(blocked.length) : undefined,
            icon: <IconKickBan className={iconCls} />, tile: "#e5484d",
            keywords: "blocked block accounts safety", panel: "blocked",
          },
          {
            id: "recovery-code", label: "Recovery code",
            sub: realUser?.is_guest ? "Not available for guest accounts" : "The only way back in if you forget your password",
            icon: <IconLock className={iconCls} />, tile: "#e8930c",
            keywords: "recovery code password forgot reset security", panel: "recovery-code",
          },
          {
            id: "change-password", label: "Change password", sub: realUser?.is_guest ? "Guest accounts have no password" : "Signs out every other device",
            icon: <IconLock className={iconCls} />, tile: "#615dfa",
            keywords: "change password security sign out devices sessions", panel: "change-password",
          },
          {
            id: "two-factor", label: "Two-factor authentication",
            sub: realUser?.is_guest ? "Not available for guest accounts" : "6-digit code from an authenticator app",
            icon: <IconLock className={iconCls} />, tile: "#2f7de1",
            keywords: "two factor 2fa totp authenticator code security login", panel: "two-factor",
          },
          {
            id: "key-backup", label: "Message key backup", sub: "Encrypted backup of your chat key",
            icon: <IconLock className={iconCls} />, tile: "#8e5bd6",
            keywords: "key backup encryption e2e messages restore passphrase", panel: "key-backup",
          },
          {
            id: "security-access", label: "Security and access", sub: "Password, two-factor, recovery and devices",
            icon: <IconLock className={iconCls} />, tile: "#22a06b",
            keywords: "security access password sessions devices login", panel: "security-access",
          },
          {
            id: "hide-story", label: "Hide story and live", sub: "People excluded from your story",
            icon: <IconEyeOff className={iconCls} />, tile: "#5b6472",
            keywords: "hide story live audience exclude", panel: "hide-story",
          },
          {
            id: "following-list", label: "Following list", value: accountSettings ? String(accountSettings.following_list_visibility).replace("_", " ") : undefined,
            sub: "Who can see who you follow",
            icon: <IconUsers className={iconCls} />, tile: "#2f7de1",
            keywords: "following list visibility everyone followers only me", panel: "following-list",
          },
          {
            id: "liked-videos", label: "Liked videos", value: accountSettings ? String(accountSettings.liked_videos_visibility).replace("_", " ") : undefined,
            sub: "Who can see videos you liked",
            icon: <IconHeart className={iconCls} />, tile: "#e5488d",
            keywords: "liked videos visibility privacy", panel: "liked-videos",
          },
          {
            id: "viewers", label: "Viewers", value: accountSettings ? (accountSettings.profile_viewers ? "On" : "Off") : undefined,
            sub: "Profile viewer history",
            icon: <IconEye className={iconCls} />, tile: "#0091c8",
            keywords: "viewers profile views history", panel: "viewers",
          },
          {
            id: "display-share", label: "Display profile when sharing links",
            value: accountSettings ? (accountSettings.display_profile_on_share ? "On" : "Off") : undefined,
            icon: <IconShare className={iconCls} />, tile: "#5b6472",
            keywords: "display profile sharing links preview", panel: "display-share",
          },
          {
            id: "downloads", label: "Downloads", value: accountSettings ? (accountSettings.downloads ? "On" : "Off") : undefined,
            sub: "Allow downloads of your content",
            icon: <IconDownload className={iconCls} />, tile: "#0e9594",
            keywords: "downloads allow save video content", panel: "downloads",
          },
          {
            id: "audience-control", label: "Audience control", sub: "Default audience for new content",
            icon: <IconUsers className={iconCls} />, tile: "#615dfa",
            keywords: "audience control default everyone followers close friends", panel: "audience-control",
          },
        ],
      },
      {
        id: "notifications",
        group: "Your account",
        label: "Notifications",
        sub: !realUser
          ? "Likes, comments, follows and messages"
          : prefsState === "loading"
            ? "Loading your choices…"
            : prefsState === "error"
              ? "Could not load from the server"
              : `${notifOn} of 4 kinds on`,
        icon: <IconBell className={iconCls} />,
        tile: "#e5484d",
        keywords: "notifications alerts push messages followers reactions likes comments",
        panel: "notifications",
      },
      {
        id: "data-storage",
        group: "Data and storage",
        label: "Data and Storage",
        sub: storageUsage
          ? `${formatBytes(storageUsage.usage)} used by Dixlen on this device`
          : "Export your data and device storage",
        icon: <IconFilm className={iconCls} />,
        tile: "#0e9594",
        keywords: "data storage export download json usage cache media saver",
        rows: [
          {
            id: "data-storage-panel", label: "Storage and data saver",
            sub: storageUsage ? `${formatBytes(storageUsage.usage)} used on this device` : "How much space Dixlen uses here",
            icon: <IconInfoCircle className={iconCls} />, tile: "#0e9594",
            keywords: "storage usage data saver autoplay cache space", panel: "storage",
          },
          {
            id: "export-data", label: "Download your data", sub: "Export your account as JSON",
            icon: <IconList className={iconCls} />, tile: "#2f7de1",
            keywords: "download export data json backup copy account", panel: "export-data",
          },
          {
            id: "offline-videos", label: "Offline videos", sub: "Download your reels to this device",
            icon: <IconDownload className={iconCls} />, tile: "#0091c8",
            keywords: "offline videos download reels", panel: "offline-videos",
          },
          {
            id: "free-space", label: "Free up space", sub: "Clear cached files on this device",
            icon: <IconDelete className={iconCls} />, tile: "#5b6472",
            keywords: "free up space clear cache storage", panel: "free-space",
          },
          {
            id: "history", label: "Manage all history", sub: "Likes, comments, reposts and more",
            icon: <IconClock className={iconCls} />, tile: "#e8930c",
            keywords: "history activity likes comments reposts tags", panel: "history",
          },
          {
            id: "archiving-downloading", label: "Archiving and downloading", sub: "Archived content and your data copy",
            icon: <IconArchive className={iconCls} />, tile: "#98a2b3",
            keywords: "archiving downloading archive export data", panel: "archiving-downloading",
          },
        ],
      },
      {
        id: "chat-folders",
        group: "Data and storage",
        label: "Chat Folders",
        sub: folders.length > 0
          ? `${folders.length} folder${folders.length === 1 ? "" : "s"} on this device`
          : "Organize chats on this device",
        icon: <IconListView className={iconCls} />,
        tile: "#8e5bd6",
        keywords: "chat folders organize groups channels filter tabs",
        panel: "chat-folders",
      },
      {
        id: "devices",
        group: "Your account",
        label: "Devices",
        sub: "This device · account activity",
        icon: <IconMonitor className={iconCls} />,
        tile: "#5b6472",
        keywords: "devices sessions logged in activity sign out everywhere",
        rows: [
          {
            id: "devices-panel", label: "This device and account activity",
            sub: "Security events and signed-in sessions",
            icon: <IconMonitor className={iconCls} />, tile: "#98a2b3",
            keywords: "devices sessions activity audit log sign in", panel: "device-activity",
          },
          {
            id: "logout-everywhere", label: "Log out everywhere",
            sub: "Revoke every signed-in session",
            icon: <IconLogout className={iconCls} />, tile: "#e5484d",
            keywords: "log out everywhere all devices sessions revoke",
            danger: true,
            onClick: () =>
              setConfirmAction({
                title: "Log out everywhere?",
                body: "Every signed-in session for your account, including this device, will be signed out. You will need your password to sign back in.",
                confirmLabel: "Log out everywhere",
                run: doLogoutEverywhere,
              }),
          },
        ],
      },
      {
        id: "power-saving",
        group: "Data and storage",
        label: "Power Saving",
        sub: powerOn
          ? `On${reduceAnimations ? " · fewer animations" : ""}${!localPrefs.autoplayVideos ? " · autoplay off" : ""}`
          : "Off · animations and autoplay on",
        icon: <IconFlame className={iconCls} />,
        tile: "#e8930c",
        keywords: "power saving battery reduce animations data saver autoplay performance",
        panel: "power-saving",
      },
      {
        id: "playback",
        group: "Content and display",
        label: "Playback and data",
        sub: `Autoplay ${localPrefs.autoplayVideos ? "on" : "off"} · quality ${QUALITY_OPTIONS.find((o) => o.value === qualityPref)?.label ?? "Auto"}`,
        icon: <IconPlayCircle className={iconCls} />,
        tile: "#5b6472",
        keywords: "playback quality autoplay data saver video reels download speed",
        panel: "playback",
      },
      {
        id: "accessibility",
        group: "Content and display",
        label: "Accessibility",
        sub: "Motion, text size and contrast on this device",
        icon: <IconEye className={iconCls} />,
        tile: "#5b6472",
        keywords: "accessibility reduce motion larger text contrast captions",
        panel: "accessibility",
      },
      {
        id: "language",
        group: "Content and display",
        label: "Language",
        sub: "English · Persian coming soon",
        icon: <IconTranslate className={iconCls} />,
        tile: "#0091c8",
        keywords: "language english persian farsi translation",
        panel: "language",
      },
      {
        id: "activity-root",
        group: "Your account",
        label: "Your activity",
        sub: "Likes, comments, reposts, tags and shared content",
        icon: <IconClock className={iconCls} />,
        tile: "#e8930c",
        keywords: "your activity likes comments reposts tags sticker reviews deleted archived posts reels highlights interested",
        panel: "activity",
      },
      {
        id: "interactions",
        group: "Who can see and reach you",
        label: "Interactions",
        sub: "Comments, mentions, messages and limits",
        icon: <IconMessage className={iconCls} />,
        tile: "#2f7de1",
        keywords: "interactions comments mentions tags direct messages story replies restricted limit hidden words sharing reuse",
        rows: [
          { id: "comments", label: "Comments", sub: "Who can comment on your content", icon: <IconChat className={iconCls} />, tile: "#2f7de1", keywords: "comments who can comment audience", panel: "comments" },
          { id: "mentions", label: "Mentions", sub: "Who can mention you", icon: <IconAtSign className={iconCls} />, tile: "#615dfa", keywords: "mentions tags who can mention", panel: "mentions" },
          { id: "messages-story-replies", label: "Messages and story replies", sub: "Who can start a DM or reply to your story", icon: <IconMessage className={iconCls} />, tile: "#0091c8", keywords: "direct messages dm story replies inbox messaging", panel: "messages-story-replies" },
          { id: "sharing-reuse", label: "Sharing and reuse", sub: "Reposts, quotes and reuse of your content", icon: <IconIgRepost className={iconCls} />, tile: "#22a06b", keywords: "sharing reuse repost quote duet stitch content", panel: "sharing-reuse" },
          { id: "restricted", label: "Restricted", sub: "Limit comments and new messages quietly", icon: <IconEyeOff className={iconCls} />, tile: "#e8930c", keywords: "restricted limit accounts quiet", panel: "restricted" },
          { id: "limit-interactions", label: "Limit interactions", value: accountSettings ? String(accountSettings.limit_interactions).replace("_", " ") : undefined, icon: <IconInfoCircle className={iconCls} />, tile: "#5b6472", keywords: "limit interactions non followers new accounts", panel: "limit-interactions" },
          { id: "hidden-words", label: "Hidden Words", sub: "Words hidden from your feed on this device", icon: <IconEyeOff className={iconCls} />, tile: "#8e5bd6", keywords: "hidden words muted keywords filter", panel: "hidden-words" },
        ],
      },
      {
        id: "chat-controls-root",
        group: "Content and display",
        label: "Chat Settings",
        sub: "Wallpaper, previews, folders and muted chats",
        icon: <IconChat className={iconCls} />,
        tile: "#2f7de1",
        keywords: "chat settings wallpaper previews enter send folders muted notifications",
        panel: "chat-controls",
      },
      {
        id: "time-wellbeing",
        group: "Content and display",
        label: "Time and well-being",
        sub: "Daily limit, break reminders and quiet hours",
        icon: <IconClock className={iconCls} />,
        tile: "#22a06b",
        keywords: "time management wellbeing daily limit break reminder quiet hours",
        panel: "time-wellbeing",
      },
      {
        id: "contacts-location-root",
        group: "Who can see and reach you",
        label: "Contacts and location",
        sub: "Contact sync and location sharing choices",
        icon: <IconLocationPin className={iconCls} />,
        tile: "#e5488d",
        keywords: "contacts location sync sharing permissions",
        panel: "contacts-location",
      },
      {
        id: "device-permissions-root",
        group: "Data and storage",
        label: "Device permissions",
        sub: "Camera, microphone, location and notifications",
        icon: <IconCamera className={iconCls} />,
        tile: "#5b6472",
        keywords: "device permissions camera microphone location notifications contacts photos",
        panel: "device-permissions",
      },
    ];
    const extraSections = [
      {
        title: "Help and about",
        rows: [
          {
            id: "help", label: "Help", sub: "Rules, privacy and getting support",
            icon: <IconHelpCircle className={iconCls} />, tile: "#2f7de1",
            keywords: "help support report problem", panel: "help",
          },
          {
            id: "about", label: "About", sub: "About Dixlen, privacy and terms",
            icon: <IconInfoCircle className={iconCls} />, tile: "#98a2b3",
            keywords: "about version privacy terms legal", panel: "about",
          },
          { id: "ask-question", label: "Ask a Question", sub: "Message the Dixlen team", icon: <IconHelpCircle className={iconCls} />, tile: "#e8930c", keywords: "ask question help support", panel: "ask-question" },
          { id: "feedback", label: "Send feedback", sub: "What should Dixlen improve?", icon: <IconMessage className={iconCls} />, tile: "#2f7de1", keywords: "send feedback improve suggestion", panel: "feedback" },
          { id: "report-problem", label: "Report a problem", sub: "Something broken or unsafe", icon: <IconReport className={iconCls} />, tile: "#e5484d", keywords: "report problem bug broken safety", panel: "report-problem" },
          { id: "privacy-center", label: "Privacy Center", sub: "Encryption, metadata and your controls", icon: <IconLock className={iconCls} />, tile: "#22a06b", keywords: "privacy center encryption metadata controls", panel: "privacy-center" },
          { id: "terms", label: "Terms and Policies", sub: "Rules, terms and community guidelines", icon: <IconInfoCircle className={iconCls} />, tile: "#5b6472", keywords: "terms policies rules guidelines legal", panel: "terms" },
          { id: "profile-status", label: "Profile status", sub: "Account standing and visibility", icon: <IconUserCheck className={iconCls} />, tile: "#0091c8", keywords: "profile status account standing visibility", panel: "profile-status" },
          { id: "general", label: "General", sub: "Language, appearance and accessibility", icon: <IconSettings className={iconCls} />, tile: "#615dfa", keywords: "general language appearance accessibility display", panel: "general" },
          { id: "website-permissions", label: "Website permissions", sub: "External links and browser permissions", icon: <IconGlobe className={iconCls} />, tile: "#5b6472", keywords: "website permissions external links browser", panel: "website-permissions" },
        ],
      },
      {
        title: "",
        rows: [
          {
            id: "delete-account", label: "Delete account",
            sub: realUser?.is_guest ? "Guest accounts expire on their own" : "Permanently delete your account and data",
            icon: <IconDelete className={iconCls} />, tile: "#e5484d",
            keywords: "delete account remove erase danger permanent close",
            danger: true, panel: "delete-account",
          },
          {
            id: "logout", label: "Log out", sub: `@${user.username} on this device`,
            icon: <IconLogout className={iconCls} />, tile: "#e5484d",
            keywords: "log out sign out exit", danger: true,
            onClick: () =>
              setConfirmAction({
                title: "Log out of Dixlen?",
                body: "You will need your password (or your recovery code) to sign back in on this device.",
                confirmLabel: "Log out",
                run: () => {
                  logout();
                  router.replace("/login");
                },
              }),
          },
        ],
      },
    ];
    return { categories, extraSections };
    // doLogoutEverywhere is re-created each render; the confirm
    // dialog it opens is the behaviour that matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, realUser, theme, chatLists, isPrivate, blocked, closeFriends, mutedChats, invites, prefs, prefsState, folders, reduceAnimations, localPrefs.autoplayVideos, storageUsage, qualityPref, accountSettings, logout, router]);

  const q = query.trim().toLowerCase();
  // Search flattens categories: every sub-row (and every direct
  // panel, as its category row) is findable by name or keyword.
  const searchRows: Row[] = q
    ? [
        ...categories.flatMap((cat) =>
          cat.rows
            ? cat.rows.map((row) => ({ row, cat }))
            : [{ row: { id: cat.id, label: cat.label, sub: cat.sub, icon: cat.icon, tile: cat.tile, keywords: cat.keywords, panel: cat.panel } as Row, cat }],
        ),
        ...extraSections.flatMap((section) =>
          section.rows.map((row) => ({ row, cat: null as Category | null })),
        ),
      ]
        .filter(
          ({ row, cat }) =>
            row.label.toLowerCase().includes(q) ||
            row.keywords.includes(q) ||
            (cat?.label.toLowerCase().includes(q) ?? false),
        )
        .map(({ row }) => row)
    : [];

  if (loading || !user) {
    return (
      <p className="py-10 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
        Loading settings…
      </p>
    );
  }

  // Guest accounts (backend 0026) have no password, recovery code
  // or 2FA and cannot be deleted; the server answers those routes
  // 403 guest_restricted. Show the limitation up front with the
  // create-account path instead of a form that can only fail.
  const isGuest = Boolean(realUser?.is_guest);
  const guestRestrictedNote = (what: string) => (
    <div className="space-y-3">
      <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
        {what} is not available for guest accounts. A guest session
        has no password to protect, so there is nothing for it to
        guard. Create an account to keep your session and unlock it;
        guest posts and follows do not move over yet.
      </p>
      <Link href="/register" className="dx-btn dx-btn-primary min-h-11 px-5">
        Create account
      </Link>
    </div>
  );

  const updateAccountSetting = async (key: string, value: unknown) => {
    if (!realUser) return;
    const previous = accountSettings;
    setAccountSettingsState((cur) => (cur ? { ...cur, [key]: value } : cur));
    setAccountSettingsError("");
    try {
      setAccountSettingsState(await setAccountSettings({ [key]: value }));
    } catch (err) {
      setAccountSettingsState(previous);
      setAccountSettingsError(
        err instanceof Error ? err.message : "That setting could not be saved.",
      );
    }
  };

  const choicePanel = (
    key: string,
    options: [string, string, string?][],
    note: string,
  ) => {
    if (!realUser) return <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">Log in with a real account to change this.</p>;
    if (!accountSettings) return <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">Loading from the server…</p>;
    const current = String(accountSettings[key] ?? "");
    return (
      <div>
        <ul className="divide-y divide-vk-divider dark:divide-vk-dark-border">
          {options.map(([value, label, hint]) => (
            <li key={value}>
              <button type="button" aria-pressed={current === value}
                onClick={() => void updateAccountSetting(key, value)}
                className="flex min-h-14 w-full items-center gap-3 py-2 text-left">
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-medium text-vk-text dark:text-vk-dark-text">{label}</span>
                  {hint && <span className="block text-[13px] text-vk-text-alt dark:text-vk-dark-muted">{hint}</span>}
                </span>
                {current === value && <IconCheck className="h-5 w-5 shrink-0 text-vk-violet-ink dark:text-vk-violet-light" />}
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">{note}</p>
        {accountSettingsError && <p role="alert" className="mt-2 text-sm font-medium text-vk-error">{accountSettingsError}</p>}
      </div>
    );
  };

  const switchPanel = (key: string, label: string, note: string) => {
    if (!realUser) return <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">Log in with a real account to change this.</p>;
    if (!accountSettings) return <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">Loading from the server…</p>;
    return (
      <div>
        <label className="flex min-h-14 cursor-pointer items-center justify-between gap-4 py-1">
          <span className="text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">{label}</span>
          <input type="checkbox" role="switch" className="dx-switch shrink-0"
            checked={Boolean(accountSettings[key])}
            onChange={(e) => void updateAccountSetting(key, e.target.checked)}
            aria-label={label} />
        </label>
        <p className="mt-2 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">{note}</p>
        {accountSettingsError && <p role="alert" className="mt-2 text-sm font-medium text-vk-error">{accountSettingsError}</p>}
      </div>
    );
  };

  const audienceOptions: [string, string, string?][] = [
    ["everyone", "Everyone"],
    ["followers", "Your followers"],
    ["following", "People you follow"],
    ["close_friends", "Close Friends"],
    ["nobody", "Nobody"],
  ];
  const visibilityOptions: [string, string, string?][] = [
    ["everyone", "Everyone"],
    ["followers", "Your followers"],
    ["only_me", "Only you"],
  ];
  const linkRows = (rows: [string, string, string][]) => (
    <div className="divide-y divide-vk-divider dark:divide-vk-dark-border">
      {rows.map(([href, label, sub]) => (
        <Link key={href + label} href={href}
          className="flex min-h-14 items-center gap-3 py-2">
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-medium text-vk-text dark:text-vk-dark-text">{label}</span>
            <span className="block text-[13px] text-vk-text-alt dark:text-vk-dark-muted">{sub}</span>
          </span>
          <IconChevronRight className="h-5 w-5 shrink-0 text-vk-text-alt2 dark:text-vk-dark-muted2" />
        </Link>
      ))}
    </div>
  );

  const panelBody = (id: string): React.ReactNode => {
    if (
      isGuest &&
      (id === "recovery-code" ||
        id === "change-password" ||
        id === "two-factor" ||
        id === "delete-account")
    ) {
      return guestRestrictedNote(
        id === "recovery-code"
          ? "A recovery code"
          : id === "change-password"
            ? "Changing a password"
            : id === "two-factor"
              ? "Two-factor authentication"
              : "Account deletion",
      );
    }
    if (id.startsWith("activity-")) {
      const kind = id.slice("activity-".length);
      if (!realUser) return <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">Log in to see your activity.</p>;
      return kind === "reviews" ? <ReviewsPanel /> : <ActivityListPanel kind={kind} />;
    }
    switch (id) {
      case "edit-profile":
        if (realUser) {
          return (
            <div className="space-y-3">
              <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
                Photo, display name, bio and your other profile
                details are edited in the profile editor and saved
                to your account.
              </p>
              <button
                type="button"
                onClick={() => setEditOpen(true)}
                className="dx-btn dx-btn-primary min-h-11 px-5"
              >
                Edit profile
              </button>
            </div>
          );
        }
        return (
          <form onSubmit={(e) => void saveProfile(e)} className="space-y-4">
            <Field
              id="display-name"
              label="Display name"
              value={form.display_name}
              maxLength={100}
              autoComplete="name"
              onChange={(v) => setForm((f) => ({ ...f, display_name: v }))}
            />
            <div>
              <label htmlFor="bio" className="dx-label">
                Bio
              </label>
              <textarea
                id="bio"
                value={form.bio}
                maxLength={500}
                rows={3}
                onChange={(e) => setForm((f) => ({ ...f, bio: e.target.value }))}
                placeholder="Tell people a little about yourself"
                className="dx-input resize-none"
              />
              <p className="mt-1.5 text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                {form.bio.length} of 500 characters
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                id="location"
                label="Location"
                value={form.location}
                maxLength={100}
                placeholder="City, Country"
                onChange={(v) => setForm((f) => ({ ...f, location: v }))}
              />
              <Field
                id="website"
                label="Website"
                value={form.website}
                maxLength={2048}
                placeholder="your-site.com"
                inputMode="url"
                onChange={(v) => setForm((f) => ({ ...f, website: v }))}
              />
            </div>
            <details>
              <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light">
                Profile images
              </summary>
              <div className="space-y-4 pt-2">
                <Field
                  id="avatar-url"
                  label="Avatar image link"
                  value={form.avatar_url}
                  maxLength={2048}
                  placeholder="https://…"
                  inputMode="url"
                  onChange={(v) => setForm((f) => ({ ...f, avatar_url: v }))}
                />
                <Field
                  id="cover-url"
                  label="Cover image link"
                  value={form.cover_url}
                  maxLength={2048}
                  placeholder="https://…"
                  inputMode="url"
                  onChange={(v) => setForm((f) => ({ ...f, cover_url: v }))}
                />
              </div>
            </details>
            {profileError && (
              <p role="alert" className="rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-medium text-vk-error dark:text-vk-error-light dark:bg-red-950/40">
                {profileError}
              </p>
            )}
            {profileMsg && !dirty && (
              <p role="status" className="text-sm font-medium text-vk-text-alt dark:text-vk-dark-muted">
                {profileMsg}
              </p>
            )}
            <button type="submit" disabled={savingProfile || !dirty} className="dx-btn dx-btn-primary min-h-11">
              {savingProfile ? "Saving…" : dirty ? "Save changes" : "Saved"}
            </button>
          </form>
        );
      case "username":
        return (
          <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            Your username is{" "}
            <span className="font-semibold text-vk-text dark:text-vk-dark-text">
              @{user.username}
            </span>
            . Usernames cannot be changed yet; there is no rename on the
            server, so this stays read-only instead of pretending.
          </p>
        );
      case "recovery-code":
        return recoveryCode ? (
          <RecoveryCodePanel
            code={recoveryCode}
            continueLabel="Done"
            onContinue={() => {
              setRecoveryCode("");
              goBack("privacy-security");
            }}
          />
        ) : (
          <div className="space-y-3">
            <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
              Dixlen has no email password reset. Your recovery code is
              the only way back into your account if you forget your
              password. Generating a new code shows it once and stops
              your old code from working.
            </p>
            {recoveryError && (
              <p role="alert" className="rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-medium text-vk-error dark:bg-red-950/40 dark:text-vk-error-light">
                {recoveryError}
              </p>
            )}
            <button
              type="button"
              disabled={recoveryBusy}
              onClick={() =>
                setConfirmAction({
                  title: "Generate a new recovery code?",
                  body: "Your old recovery code will stop working immediately. The new code is shown once; if you lose it and forget your password, there is no way back into your account.",
                  confirmLabel: "Generate new code",
                  run: generateRecoveryCode,
                })
              }
              className="dx-btn dx-btn-primary min-h-11"
            >
              {recoveryBusy ? "Generating…" : "Generate new recovery code"}
            </button>
          </div>
        );
      case "change-password":
        return realUser ? (
          <form onSubmit={(e) => void doChangePassword(e)} className="space-y-3">
            <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
              Changing your password signs out every other device. This
              device stays signed in.
            </p>
            <div>
              <label htmlFor="current-password" className="dx-label">
                Current password
              </label>
              <input
                id="current-password"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="dx-input"
              />
            </div>
            <div>
              <label htmlFor="new-password" className="dx-label">
                New password
              </label>
              <input
                id="new-password"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="dx-input"
              />
            </div>
            {passwordError && (
              <p role="alert" className="rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-medium text-vk-error dark:bg-red-950/40 dark:text-vk-error-light">
                {passwordError}
              </p>
            )}
            {passwordMsg && (
              <p role="status" className="text-sm font-medium text-vk-text-alt dark:text-vk-dark-muted">
                {passwordMsg}
              </p>
            )}
            <button
              type="submit"
              disabled={passwordBusy || !currentPassword || !newPassword}
              className="dx-btn dx-btn-primary min-h-11"
            >
              {passwordBusy ? "Changing…" : "Change password"}
            </button>
          </form>
        ) : (
          <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            Log in with a real account to change your password.
          </p>
        );
      case "key-backup":
        return realUser ? (
          <div className="space-y-4">
            <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
              Your encrypted messages are locked to this device&apos;s
              message key. A key backup encrypts that key with a
              passphrase you choose, on this device, and stores only
              the ciphertext on the server. The server never sees your
              passphrase or your key. If you lose the passphrase, the
              backup cannot be recovered by anyone, including Dixlen.
            </p>
            {backupError && (
              <p role="alert" className="rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-medium text-vk-error dark:bg-red-950/40 dark:text-vk-error-light">
                {backupError}
              </p>
            )}
            {backupMsg && (
              <p role="status" className="text-sm font-medium text-vk-text-alt dark:text-vk-dark-muted">
                {backupMsg}
              </p>
            )}
            <div className="space-y-3">
              <div>
                <label htmlFor="backup-passphrase" className="dx-label">
                  Backup passphrase
                </label>
                <input
                  id="backup-passphrase"
                  type="password"
                  autoComplete="new-password"
                  value={backupPassphrase}
                  onChange={(e) => setBackupPassphrase(e.target.value)}
                  className="dx-input"
                />
              </div>
              <div>
                <label htmlFor="backup-passphrase-confirm" className="dx-label">
                  Repeat passphrase
                </label>
                <input
                  id="backup-passphrase-confirm"
                  type="password"
                  autoComplete="new-password"
                  value={backupPassphraseConfirm}
                  onChange={(e) => setBackupPassphraseConfirm(e.target.value)}
                  className="dx-input"
                />
              </div>
              <button
                type="button"
                disabled={backupBusy || !backupPassphrase}
                onClick={() => void doCreateKeyBackup()}
                className="dx-btn dx-btn-primary min-h-11"
              >
                {backupBusy ? "Working…" : "Create encrypted backup"}
              </button>
            </div>
            <div className="space-y-3 border-t border-vk-divider pt-4 dark:border-vk-dark-border">
              <div>
                <label htmlFor="restore-passphrase" className="dx-label">
                  Restore on this device
                </label>
                <input
                  id="restore-passphrase"
                  type="password"
                  autoComplete="current-password"
                  placeholder="Backup passphrase"
                  value={restorePassphrase}
                  onChange={(e) => setRestorePassphrase(e.target.value)}
                  className="dx-input"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={backupBusy || !restorePassphrase}
                  onClick={() => void doRestoreKeyBackup()}
                  className="dx-btn dx-btn-secondary min-h-11 px-4"
                >
                  Restore key backup
                </button>
                <button
                  type="button"
                  disabled={backupBusy}
                  onClick={() =>
                    setConfirmAction({
                      title: "Delete your key backup?",
                      body: "The encrypted backup will be removed from the server. If this device is lost afterwards, your older encrypted messages cannot be recovered.",
                      confirmLabel: "Delete backup",
                      run: doDeleteKeyBackup,
                    })
                  }
                  className="min-h-11 rounded-full bg-red-50 px-4 font-semibold text-vk-red dark:text-vk-error-light dark:bg-red-950/40"
                >
                  Delete backup
                </button>
              </div>
            </div>
          </div>
        ) : (
          <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            Log in with a real account to back up your message key.
          </p>
        );
      case "two-factor":
        return realUser ? (
          <TwoFactorPanel username={realUser.username} />
        ) : (
          <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            Log in with a real account to set up two-factor authentication.
          </p>
        );
      case "content-privacy":
        return <ContentPrivacyPanel />;
      case "accessibility":
        return <AccessibilityPanel />;
      case "playback":
        return (
          <div>
            <div className="divide-y divide-vk-divider dark:divide-vk-dark-border">
              <label className="flex min-h-14 cursor-pointer items-center justify-between gap-4 py-3">
                <span>
                  <span className="block text-sm font-semibold text-vk-text dark:text-vk-dark-text">Autoplay videos</span>
                  <span className="block text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
                    Play muted videos automatically in the feed, reels
                    and stories on this device.
                  </span>
                </span>
                <input type="checkbox" role="switch" checked={localPrefs.autoplayVideos}
                  onChange={(e) => setLocalPrefs({ autoplayVideos: e.target.checked })}
                  className="dx-switch shrink-0" aria-label="Autoplay videos" />
              </label>
              <label className="flex min-h-14 cursor-pointer items-center justify-between gap-4 py-3">
                <span>
                  <span className="block text-sm font-semibold text-vk-text dark:text-vk-dark-text">Data saver</span>
                  <span className="block text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
                    Stops autoplay so media loads only when you tap.
                    The same switch as Power Saving.
                  </span>
                </span>
                <input type="checkbox" role="switch" checked={!localPrefs.autoplayVideos}
                  onChange={(e) => setLocalPrefs({ autoplayVideos: !e.target.checked })}
                  className="dx-switch shrink-0" aria-label="Data saver" />
              </label>
            </div>
            <h3 className="mt-4 text-sm font-bold text-vk-text dark:text-vk-dark-text">
              Default reel quality
            </h3>
            <p className="mt-1 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
              Auto adapts to your connection. A fixed quality applies
              to new reels that have that rendition; older reels play
              their original. Saved on this device.
            </p>
            <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label="Default reel quality">
              {QUALITY_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={qualityPref === option.value}
                  onClick={() => {
                    setQualityPref(option.value);
                    saveQualityPref(option.value);
                  }}
                  className={`min-h-11 rounded-full px-4 text-sm font-semibold transition-colors ${
                    qualityPref === option.value
                      ? "bg-vk-violet text-white"
                      : "bg-vk-highlight text-vk-text hover:bg-vk-divider dark:bg-vk-dark-alt dark:text-vk-dark-text"
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        );
      case "invite":
        return realUser ? (
          <div className="space-y-3">
            <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
              Share your link. Anyone who registers through it is
              counted as invited by you
              {invites
                ? ` — ${invites.invite_count} ${invites.invite_count === 1 ? "person has" : "people have"} joined so far.`
                : "."}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                readOnly
                value={invites?.invite_link || inviteLinkFor(user.username)}
                aria-label="Your invite link"
                onFocus={(e) => e.target.select()}
                className="dx-input min-w-0 flex-1"
              />
              <button
                type="button"
                onClick={() => void copyInviteLink()}
                className="dx-btn dx-btn-primary min-h-11 shrink-0 px-4"
              >
                {inviteCopied ? "Copied" : "Copy link"}
              </button>
            </div>
            {invites && invites.invited.length > 0 && (
              <ul className="divide-y divide-vk-divider dark:divide-vk-dark-border">
                {invites.invited.map((person) => (
                  <li
                    key={person.id}
                    className="flex min-h-11 items-center gap-3 py-1 text-sm"
                  >
                    <Avatar
                      username={person.username}
                      displayName={person.display_name}
                      avatarUrl={person.avatar_url}
                      size="sm"
                      ring={false}
                    />
                    <span className="min-w-0 truncate font-medium text-vk-text dark:text-vk-dark-text">
                      {person.display_name}{" "}
                      <span className="text-vk-text-alt dark:text-vk-dark-muted">
                        @{person.username}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            Log in with a real account to get your invite link.
          </p>
        );
      case "export-data":
        return realUser ? (
          <div className="space-y-3">
            <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
              One JSON file with your profile, posts, comments,
              followers, conversations and your own messages. The
              server export holds end-to-end encrypted messages as
              ciphertext, because the server cannot decrypt them.
              This device can decrypt your own encrypted messages
              locally before saving, so the file can include readable
              text the server never saw. Media is listed with links,
              not file bytes.
            </p>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium text-vk-text dark:text-vk-dark-text">
              <input
                type="checkbox"
                checked={exportDecrypt}
                onChange={(e) => setExportDecrypt(e.target.checked)}
                className="h-5 w-5 shrink-0 accent-[#504ce0]"
              />
              Decrypt my encrypted messages on this device before saving
            </label>
            {exportDecrypt && (
              <p className="text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
                The downloaded file will contain readable message text.
                Keep it somewhere private. Messages encrypted to a key
                this device does not have stay as ciphertext and are
                counted after the download.
              </p>
            )}
            {exportError && (
              <p role="alert" className="rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-medium text-vk-error dark:bg-red-950/40 dark:text-vk-error-light">
                {exportError}
              </p>
            )}
            {exportDone && (
              <p role="status" className="text-sm font-medium text-vk-text-alt dark:text-vk-dark-muted">
                Your export downloaded as dixlen-export-{user.username}.json.
                {exportSummary ? ` ${exportSummary}` : ""}
              </p>
            )}
            <button
              type="button"
              disabled={exportBusy}
              onClick={() => void doExport()}
              className="dx-btn dx-btn-primary min-h-11"
            >
              {exportBusy ? "Preparing…" : "Download my data"}
            </button>
          </div>
        ) : (
          <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            Log in with a real account to download your data.
          </p>
        );
      case "delete-account":
        return realUser ? (
          <div className="space-y-3">
            <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
              This permanently deletes your account, your posts and
              your messages, and signs you out everywhere. People you
              invited keep their accounts. This cannot be undone —
              download your data first if you want a copy.
            </p>
            {deleteError && (
              <p role="alert" className="rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-medium text-vk-error dark:bg-red-950/40 dark:text-vk-error-light">
                {deleteError}
              </p>
            )}
            {!deleteConfirming ? (
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (deletePassword) setDeleteConfirming(true);
                }}
              >
                <div>
                  <label htmlFor="delete-password" className="dx-label">
                    Confirm with your password
                  </label>
                  <input
                    id="delete-password"
                    type="password"
                    autoComplete="current-password"
                    value={deletePassword}
                    onChange={(e) => setDeletePassword(e.target.value)}
                    className="dx-input"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!deletePassword}
                  className="dx-btn min-h-11 border border-vk-error/40 bg-red-50 font-semibold text-vk-error dark:bg-red-950/40 dark:text-vk-error-light"
                >
                  Delete my account…
                </button>
              </form>
            ) : (
              <div
                role="alertdialog"
                aria-label="Confirm account deletion"
                className="space-y-3 rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 dark:bg-red-950/40"
              >
                <p className="text-sm font-medium leading-6 text-vk-error dark:text-vk-error-light">
                  Delete @{user.username} forever? Your posts and
                  messages will be removed and you will be signed out.
                  There is no undo.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={deleteBusy}
                    onClick={() => void doDeleteAccount()}
                    className="dx-btn min-h-11 bg-vk-error px-4 font-semibold text-white"
                  >
                    {deleteBusy ? "Deleting…" : "Yes, delete my account"}
                  </button>
                  <button
                    type="button"
                    autoFocus
                    disabled={deleteBusy}
                    onClick={() => {
                      setDeleteConfirming(false);
                      setDeletePassword("");
                    }}
                    className="dx-btn dx-btn-secondary min-h-11 px-4"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            Log in with a real account to delete it.
          </p>
        );
      case "archive":
        return realUser ? <ArchivePanel /> : <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">Log in with a real account to see archived content.</p>;
      case "activity":
        return realUser ? <YourActivityPanel /> : <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">Log in to see your activity.</p>;
      case "scheduled":
        return realUser ? (
          <ScheduledPanel />
        ) : (
          <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            Log in with a real account to schedule posts.
          </p>
        );
      case "insights":
        return realUser ? (
          <InsightsPanel />
        ) : (
          <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            Log in with a real account to see your insights.
          </p>
        );
      case "notifications":
        return (
          <div>
            <div className="divide-y divide-vk-divider dark:divide-vk-dark-border">
              {(
                [
                  { key: "likes", label: "Likes", hint: "When people like your posts and reels" },
                  { key: "comments", label: "Comments", hint: "When people comment on your posts and reels" },
                  { key: "follows", label: "New followers", hint: "When someone starts following you" },
                  { key: "messages", label: "Direct messages", hint: "When you get a new message" },
                ] as const
              ).map((row) => (
                <label
                  key={row.key}
                  className="flex min-h-14 cursor-pointer items-center justify-between gap-4 py-3"
                >
                  <span>
                    <span className="block text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                      {row.label}
                    </span>
                    <span className="block text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                      {row.hint}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    checked={prefs[row.key]}
                    disabled={
                      !realUser || prefsState !== "ready" || prefsBusy !== null
                    }
                    onChange={() => void togglePref(row.key)}
                    className="dx-switch shrink-0"
                    aria-label={row.label}
                  />
                </label>
              ))}
            </div>
            <p className="mt-2 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
              {!realUser
                ? "Log in with a real account to choose which notifications you get."
                : prefsState === "loading"
                  ? "Loading your choices from the server…"
                  : prefsState === "error"
                    ? "Your choices could not be loaded from the server, so the switches are paused rather than guessing."
                    : "Saved on the server. Turning one off stops new notifications of that kind; ones already in your list stay there."}
            </p>
            {realUser && prefsState === "error" && (
              <button
                type="button"
                onClick={() => void reloadPrefs()}
                className="dx-btn dx-btn-secondary mt-3 min-h-11 px-4"
              >
                Try again
              </button>
            )}
            <div className="mt-2 divide-y divide-vk-divider border-t border-vk-divider dark:divide-vk-dark-border dark:border-vk-dark-border">
              {([
                ["notification_sound", "Sounds", "Play a sound for new notifications on this account"],
                ["notification_badge", "Badges", "Show unread counts on Dixlen icons"],
              ] as const).map(([key, label, hint]) => (
                <label key={key} className="flex min-h-14 cursor-pointer items-center justify-between gap-4 py-3">
                  <span>
                    <span className="block text-sm font-semibold text-vk-text dark:text-vk-dark-text">{label}</span>
                    <span className="block text-[13px] text-vk-text-alt dark:text-vk-dark-muted">{hint}</span>
                  </span>
                  <input type="checkbox" role="switch" className="dx-switch shrink-0"
                    checked={Boolean(accountSettings?.[key])} disabled={!accountSettings}
                    onChange={(e) => void updateAccountSetting(key, e.target.checked)}
                    aria-label={label} />
                </label>
              ))}
            </div>
            {prefsError && (
              <p role="alert" className="mt-2 text-[13px] font-medium text-vk-error dark:text-vk-error-light">
                {prefsError}
              </p>
            )}
          </div>
        );
      case "appearance":
        return (
          <div>
            <div className="flex gap-2" role="group" aria-label="Theme">
              {(["light", "dark"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => pickTheme(t)}
                  aria-pressed={theme === t}
                  className="dx-chip min-h-11 px-5 capitalize"
                  data-active={theme === t}
                >
                  {t}
                </button>
              ))}
            </div>
            <p className="mt-2 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
              Applies immediately and is saved on this device.
            </p>
          </div>
        );
      case "language":
        return (
          <div>
            <ul className="divide-y divide-vk-divider dark:divide-vk-dark-border">
              <li className="flex min-h-14 items-center gap-3 py-2" aria-current="true">
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">English</span>
                  <span className="block text-[13px] text-vk-text-alt dark:text-vk-dark-muted">Current language</span>
                </span>
                <IconCheck className="h-5 w-5 shrink-0 text-vk-violet-ink dark:text-vk-violet-light" />
              </li>
              <li className="flex min-h-14 items-center gap-3 py-2 opacity-60">
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-medium text-vk-text dark:text-vk-dark-text">Persian · فارسی</span>
                  <span className="block text-[13px] text-vk-text-alt dark:text-vk-dark-muted">Coming soon — not available yet</span>
                </span>
                <span className="shrink-0 rounded-full bg-vk-highlight px-2.5 py-1 text-[12px] font-semibold text-vk-text-alt dark:bg-vk-dark-alt dark:text-vk-dark-muted">Soon</span>
              </li>
            </ul>
            <p className="mt-2 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
              Dixlen is English-only for now. Persian is planned but not
              connected yet, so it cannot be selected and nothing here
              pretends otherwise.
            </p>
          </div>
        );
      case "privacy":
        return realUser ? (
          <div>
            <label className="flex min-h-14 cursor-pointer items-center justify-between gap-4 py-1">
              <span>
                <span className="block text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                  Private account
                </span>
                <span className="block text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
                  Only you and your followers can see your posts, reels,
                  stories, reposts and highlights. Everyone else sees
                  your name, photo and counts only.
                </span>
              </span>
              <input
                type="checkbox"
                role="switch"
                checked={Boolean(isPrivate)}
                disabled={isPrivate === null || privacyBusy}
                onChange={() => void togglePrivacy()}
                className="dx-switch shrink-0"
                aria-label="Private account"
              />
            </label>
            <p className="mt-2 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
              {isPrivate === null
                ? "Loading your current setting from the server…"
                : "Saved on the server and enforced there. Following is still instant for now: there is no follow-request approval yet, so anyone who follows you can see your content."}
            </p>
            {settingsError && (
              <p role="alert" className="mt-2 text-[13px] font-medium text-vk-error dark:text-vk-error-light">
                {settingsError}
              </p>
            )}
          </div>
        ) : (
          <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            Log in with a real account to set profile privacy. Details
            are on the{" "}
            <Link href="/privacy" className="font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light">
              Privacy page
            </Link>
            .
          </p>
        );
      case "close-friends":
        return realUser ? (
          <div className="space-y-3">
            {closeFriends === null ? (
              <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
                Loading your Close Friends from the server…
              </p>
            ) : closeFriends.length > 0 ? (
              <ul className="divide-y divide-vk-divider dark:divide-vk-dark-border">
                {closeFriends.map((person) => (
                  <li key={person.username} className="flex min-h-12 items-center gap-3 py-1">
                    <Avatar
                      username={person.username}
                      displayName={person.display_name}
                      avatarUrl={person.avatar_url}
                      size="sm"
                      ring={false}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                        {person.display_name || person.username}
                      </span>
                      <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                        @{person.username}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => void doRemoveCloseFriend(person.username)}
                      className="dx-btn dx-btn-secondary min-h-11 shrink-0 px-4"
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
                Nobody on your Close Friends list yet. Search below to add
                people.
              </p>
            )}
            <div className="flex gap-2">
              <input
                type="search"
                value={cfQuery}
                onChange={(e) => setCfQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void searchCloseFriends();
                }}
                placeholder="Search people by username"
                aria-label="Search people to add to Close Friends"
                className="dx-input min-w-0 flex-1"
              />
              <button
                type="button"
                disabled={cfBusy || !cfQuery.trim()}
                onClick={() => void searchCloseFriends()}
                className="dx-btn dx-btn-primary min-h-11 shrink-0 px-4"
              >
                {cfBusy ? "Searching…" : "Search"}
              </button>
            </div>
            {cfResults.length > 0 && (
              <ul className="divide-y divide-vk-divider dark:divide-vk-dark-border">
                {cfResults.map((person) => (
                  <li key={person.username} className="flex min-h-12 items-center gap-3 py-1">
                    <Avatar
                      username={person.username}
                      displayName={person.display_name}
                      avatarUrl={person.avatar_url}
                      size="sm"
                      ring={false}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                        {person.display_name || person.username}
                      </span>
                      <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                        @{person.username}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => void doAddCloseFriend(person.username)}
                      className="dx-btn dx-btn-secondary min-h-11 shrink-0 px-4"
                    >
                      Add
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
              Your list is saved on the server. Story audience selection
              is not connected yet, so stories are still visible to your
              followers (or everyone, on a public account) until that
              picker ships.
            </p>
            {settingsError && (
              <p role="alert" className="text-[13px] font-medium text-vk-error dark:text-vk-error-light">
                {settingsError}
              </p>
            )}
          </div>
        ) : (
          <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            Log in with a real account to manage Close Friends.
          </p>
        );
      case "blocked":
        return realUser ? (
          <div>
            {blocked === null ? (
              <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
                Loading blocked accounts from the server…
              </p>
            ) : blocked.length > 0 ? (
              <ul className="divide-y divide-vk-divider dark:divide-vk-dark-border">
                {blocked.map((person) => (
                  <li key={person.username} className="flex min-h-12 items-center gap-3 py-1">
                    <Avatar
                      username={person.username}
                      displayName={person.display_name}
                      avatarUrl={person.avatar_url}
                      size="sm"
                      ring={false}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                        {person.display_name || person.username}
                      </span>
                      <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                        @{person.username}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => void doUnblock(person.username)}
                      className="dx-btn dx-btn-secondary min-h-11 shrink-0 px-4"
                    >
                      Unblock
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
                You have not blocked anyone. Blocked people cannot start a
                DM with you or message you.
              </p>
            )}
            {settingsError && (
              <p role="alert" className="mt-2 text-[13px] font-medium text-vk-error dark:text-vk-error-light">
                {settingsError}
              </p>
            )}
          </div>
        ) : (
          <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            Log in with a real account to manage blocked accounts.
          </p>
        );
      case "muted":
        if (realUser) {
          return mutedChats === null ? (
            <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
              Loading muted chats from the server…
            </p>
          ) : mutedChats.length > 0 ? (
            <div>
              <ul className="divide-y divide-vk-divider dark:divide-vk-dark-border">
                {mutedChats.map((chat) => (
                  <li key={chat.conversation_id} className="flex min-h-12 items-center justify-between gap-3 py-1">
                    <span className="min-w-0 truncate text-sm font-medium text-vk-text dark:text-vk-dark-text">
                      {chat.title ||
                        chat.other_display_name ||
                        (chat.other_username ? `@${chat.other_username}` : "Chat")}
                    </span>
                    <button
                      type="button"
                      onClick={() => void doUnmuteReal(chat.conversation_id)}
                      className="dx-btn dx-btn-secondary min-h-11 shrink-0 px-4"
                    >
                      Unmute
                    </button>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
                Muted on the server, so this applies on every device.
                Unmuting applies in Messages right away.
              </p>
              {settingsError && (
                <p role="alert" className="mt-2 text-[13px] font-medium text-vk-error dark:text-vk-error-light">
                  {settingsError}
                </p>
              )}
            </div>
          ) : (
            <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
              No muted chats. You can mute a chat from Messages; muted
              chats also stop creating message notifications.
            </p>
          );
        }
        return chatLists.muted.length > 0 ? (
          <div>
            <ul className="divide-y divide-vk-divider dark:divide-vk-dark-border">
              {chatLists.muted.map((id) => (
                <li key={id} className="flex min-h-12 items-center justify-between gap-3 py-1">
                  <span className="min-w-0 truncate text-sm font-medium text-vk-text dark:text-vk-dark-text">
                    {chatLabel(id)}
                  </span>
                  <button
                    type="button"
                    onClick={() => unmute(id)}
                    className="dx-btn dx-btn-secondary min-h-11 shrink-0 px-4"
                  >
                    Unmute
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
              Muted chats on this device. Unmuting applies in Messages
              right away.
            </p>
          </div>
        ) : (
          <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            No muted chats on this device. You can mute a chat from
            Messages.
          </p>
        );
      case "help":
        return (
          <div className="space-y-3 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            <p>
              Reporting and a help centre are not connected yet. Until
              they are, the rules and data details live on these pages:
            </p>
            <div className="flex flex-wrap gap-x-5">
              <Link href="/terms" className="inline-flex min-h-11 items-center font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light">
                Terms and community rules
              </Link>
              <Link href="/privacy" className="inline-flex min-h-11 items-center font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light">
                Privacy
              </Link>
            </div>
          </div>
        );
      case "about":
        return (
          <div className="space-y-3 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            <p>
              Dixlen, a small community being built in the open.
              {realUser
                ? " You are signed in; messages and publishing are real."
                : " Sign in for messages and publishing."}
            </p>
            <div className="flex flex-wrap gap-x-5">
              <Link href="/privacy" className="inline-flex min-h-11 items-center font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light">
                Privacy
              </Link>
              <Link href="/terms" className="inline-flex min-h-11 items-center font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light">
                Terms
              </Link>
            </div>
          </div>
        );
      case "storage":
        return (
          <div className="space-y-3">
            <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
              {storageUsage
                ? `Dixlen uses about ${formatBytes(storageUsage.usage)} of browser storage on this device${storageUsage.quota > 0 ? ` (of roughly ${formatBytes(storageUsage.quota)} available to this site)` : ""}. That is this browser's own estimate for cached files and device settings; your posts and messages live on the server.`
                : "This browser does not report how much storage Dixlen uses on this device. Your posts and messages live on the server; device settings and cached files live here."}
            </p>
            <label className="flex min-h-14 cursor-pointer items-center justify-between gap-4 border-t border-vk-divider py-3 dark:border-vk-dark-border">
              <span>
                <span className="block text-sm font-semibold text-vk-text dark:text-vk-dark-text">Data saver</span>
                <span className="block text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
                  Stops videos autoplaying in the feed, reels and stories
                  on this device, so media loads only when you tap.
                </span>
              </span>
              <input type="checkbox" role="switch" checked={!localPrefs.autoplayVideos}
                onChange={(e) => setLocalPrefs({ autoplayVideos: !e.target.checked })}
                className="dx-switch shrink-0" aria-label="Data saver" />
            </label>
            <p className="text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
              There is no offline media cache to clear yet, so there is
              no fake &ldquo;clear cache&rdquo; button here. Use
              Download your data in Data and Storage for a copy of your account.
            </p>
          </div>
        );
      case "chat-folders":
        return (
          <div className="space-y-3">
            <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
              Name folders for the chats you want grouped — family,
              work, channels. Folders are saved on this device only for
              now: they are not synced to your account and Messages does
              not filter by them yet.
            </p>
            <form className="flex gap-2" onSubmit={(e) => {
                e.preventDefault();
                const name = folderName.trim().slice(0, 40);
                if (!name || folders.some((f) => f.toLowerCase() === name.toLowerCase())) return;
                const next = [...folders, name].slice(0, 20);
                setFolders(next); saveFolders(next); setFolderName("");
              }}>
              <input value={folderName} onChange={(e) => setFolderName(e.target.value)}
                placeholder="Folder name, e.g. Family" aria-label="New chat folder name"
                maxLength={40} className="dx-input min-w-0 flex-1" />
              <button type="submit" disabled={!folderName.trim() || folders.length >= 20}
                className="dx-btn dx-btn-primary min-h-11 shrink-0 px-4">Create</button>
            </form>
            {folders.length > 0 ? (
              <ul className="divide-y divide-vk-divider dark:divide-vk-dark-border">
                {folders.map((folder) => (
                  <li key={folder} className="flex min-h-12 items-center gap-3 py-1">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-[#8e5bd6] text-white">
                      <IconListView className="h-[18px] w-[18px]" />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[15px] font-medium text-vk-text dark:text-vk-dark-text">{folder}</span>
                    <button type="button" aria-label={`Delete folder ${folder}`}
                      onClick={() => { const next = folders.filter((f) => f !== folder); setFolders(next); saveFolders(next); }}
                      className="dx-btn dx-btn-secondary min-h-11 shrink-0 px-4">Delete</button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">No folders on this device yet.</p>
            )}
          </div>
        );
      case "device-activity":
        return (
          <div className="space-y-3">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[#5b6472] text-white">
                <IconMonitor className="h-5 w-5" />
              </span>
              <span className="min-w-0">
                <span className="block text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">This device</span>
                <span className="block break-words text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
                  {typeof navigator !== "undefined" ? navigator.userAgent : ""}
                </span>
              </span>
            </div>
            <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
              Dixlen does not list your other signed-in devices yet.
              To sign them out, change your password in Privacy &amp;
              Security, or use Log out everywhere in Devices — that revokes
              every session, including this one.
            </p>
            {realUser ? <AuditLog /> : (
              <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
                Log in with a real account to see account activity.
              </p>
            )}
          </div>
        );
      case "power-saving":
        return (
          <div>
            <div className="divide-y divide-vk-divider dark:divide-vk-dark-border">
              <label className="flex min-h-14 cursor-pointer items-center justify-between gap-4 py-3">
                <span>
                  <span className="block text-sm font-semibold text-vk-text dark:text-vk-dark-text">Reduce animations</span>
                  <span className="block text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
                    Calms page, message and button animations on this
                    device. Applies right away and is saved here.
                  </span>
                </span>
                <input type="checkbox" role="switch" checked={reduceAnimations}
                  onChange={(e) => { setReduceAnimations(e.target.checked); applyReduceAnimations(e.target.checked); }}
                  className="dx-switch shrink-0" aria-label="Reduce animations" />
              </label>
              <label className="flex min-h-14 cursor-pointer items-center justify-between gap-4 py-3">
                <span>
                  <span className="block text-sm font-semibold text-vk-text dark:text-vk-dark-text">Data saver</span>
                  <span className="block text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
                    Turns video autoplay off on this device (the same
                    switch as Chat Settings), so media loads only when
                    you tap.
                  </span>
                </span>
                <input type="checkbox" role="switch" checked={!localPrefs.autoplayVideos}
                  onChange={(e) => setLocalPrefs({ autoplayVideos: !e.target.checked })}
                  className="dx-switch shrink-0" aria-label="Data saver" />
              </label>
            </div>
            <p className="mt-2 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
              Saved on this device only; other devices keep their own
              choices. Dixlen has no background sync to pause, so these
              two are the real savings available today.
            </p>
          </div>
        );
      case "manage-posts":
        return realUser ? <ManagePostsPanel /> : <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">Log in with a real account to manage posts.</p>;
      case "share-profile":
        return <ShareProfilePanel username={user.username} />;
      case "crossposting":
        return <CrosspostingPanel username={user.username} />;
      case "profile-tools":
        return realUser ? <ProfileToolsPanel /> : <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">Log in with a real account.</p>;
      case "comments":
        return choicePanel("comments_audience", audienceOptions, "Saved on the server and enforced when someone comments on your posts, reels and stories.");
      case "mentions":
        return choicePanel("mentions_audience", audienceOptions, "Saved on the server. Tags in your activity only list mentions from people allowed here.");
      case "messages-story-replies":
        return (
          <div className="space-y-6">
            <section>
              <h3 className="mb-1 text-sm font-bold text-vk-text dark:text-vk-dark-text">Direct messages</h3>
              {choicePanel("direct_messages", audienceOptions, "Enforced when someone starts a new direct message with you. Existing chats are not deleted.")}
            </section>
            <section>
              <h3 className="mb-1 text-sm font-bold text-vk-text dark:text-vk-dark-text">Story replies</h3>
              {choicePanel("story_replies", audienceOptions, "Saved on the server for story reply controls.")}
            </section>
          </div>
        );
      case "sharing-reuse":
        return switchPanel("reuse_content", "Allow reuse of my content", "When off, other people should not reuse your posts and reels in quotes or remixes. Saved on the server.");
      case "restricted":
        return realUser ? <RestrictedPanel /> : <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">Log in with a real account.</p>;
      case "limit-interactions":
        return choicePanel("limit_interactions", [
          ["off", "Off"],
          ["non_followers", "People who do not follow you"],
          ["new_accounts", "New accounts"],
        ], "Saved on the server as your interaction limit. Restricted and blocked accounts are always limited.");
      case "hidden-words":
        return <ContentPrivacyPanel />;
      case "hide-story":
        return realUser ? <HideStoryPanel /> : <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">Log in with a real account.</p>;
      case "following-list":
        return choicePanel("following_list_visibility", visibilityOptions, "Saved on the server and used for your following list visibility.");
      case "liked-videos":
        return choicePanel("liked_videos_visibility", visibilityOptions, "Saved on the server. Your own Likes list in Your activity is always private to you.");
      case "viewers":
        return switchPanel("profile_viewers", "Profile viewers", "When on, Dixlen can show profile viewer history where that surface exists. Saved on the server.");
      case "display-share":
        return switchPanel("display_profile_on_share", "Display profile when sharing links", "Controls whether shared Dixlen links include your profile preview. Saved on the server.");
      case "downloads":
        return switchPanel("downloads", "Allow downloads", "When off, download controls for your content are disabled for other people. Saved on the server.");
      case "audience-control":
        return choicePanel("default_audience", [
          ["everyone", "Everyone"],
          ["followers", "Your followers"],
          ["close_friends", "Close Friends"],
        ], "Your default audience for new content. You can still change audience when posting where the composer offers it.");
      case "content-preferences":
        return (
          <div className="space-y-6">
            <section>
              <h3 className="mb-1 text-sm font-bold text-vk-text dark:text-vk-dark-text">Sensitive content</h3>
              {choicePanel("sensitive_content", [
                ["less", "Less", "Show less potentially sensitive content"],
                ["standard", "Standard"],
                ["more", "More", "Show more potentially sensitive content"],
              ], "Saved on the server and used by suggested content.")}
            </section>
            {linkRows([
              [sectionHref("activity-not-interested"), "Not interested", "Content you asked to see less of"],
              [sectionHref("activity-interested"), "Interested", "Content you asked to see more of"],
              [sectionHref("hidden-words"), "Hidden Words", "Words hidden from your feed"],
            ])}
          </div>
        );
      case "timeline":
        return (
          <div className="space-y-6">
            <section>
              <h3 className="mb-1 text-sm font-bold text-vk-text dark:text-vk-dark-text">Default feed</h3>
              {choicePanel("default_feed", [
                ["for_you", "For you"],
                ["following", "Following"],
                ["favorites", "Favorites"],
              ], "Saved on the server. Following is chronological.")}
            </section>
            {switchPanel("chronological_feed", "Chronological feed", "Prefer newest first in feed surfaces that support it.")}
          </div>
        );
      case "explore-settings":
        return (
          <div className="space-y-4">
            {switchPanel("explore_personalized", "Personalized Explore", "Use your Interested and Not interested signals to tune Explore.")}
            {linkRows([
              ["/explore", "Open Explore", "See suggested reels"],
              [sectionHref("activity-not-interested"), "Not interested", "Review and remove signals"],
            ])}
          </div>
        );
      case "captions":
        return (
          <div className="space-y-6">
            {switchPanel("captions_enabled", "Show captions when available", "Videos without a caption track honestly show that no captions exist.")}
            <section>
              <h3 className="mb-1 text-sm font-bold text-vk-text dark:text-vk-dark-text">Caption size</h3>
              {choicePanel("caption_size", [["small", "Small"], ["medium", "Medium"], ["large", "Large"]], "Saved on the server.")}
            </section>
          </div>
        );
      case "like-share-counts":
        return switchPanel("like_share_counts", "Show like and share counts", "Saved on the server for post and reel count display.");
      case "wallpaper":
        return <WallpaperPanel />;
      case "chat-controls":
        return (
          <div className="space-y-6">
            {switchPanel("chat_enter_to_send", "Enter to send", "Saved on the server for chat composers that support it.")}
            {switchPanel("chat_message_preview", "Message previews", "Show message text in chat list previews.")}
            {linkRows([
              [sectionHref("wallpaper"), "Wallpaper", "Default chat background"],
              [sectionHref("chat-folders"), "Chat Folders", "Organize chats"],
              [sectionHref("muted"), "Muted chats", "Chats you silenced"],
              [sectionHref("content-privacy"), "Read receipts and presence", "Chat privacy controls"],
              ["/messages", "Open Messages", "Your inbox"],
            ])}
          </div>
        );
      case "inbox-messaging":
        return linkRows([
          ["/messages", "Inbox", "All conversations"],
          [sectionHref("messages-story-replies"), "Messages and story replies", "Who can reach you"],
          [sectionHref("muted"), "Muted chats", "Silenced conversations"],
          [sectionHref("chat-folders"), "Chat Folders", "Organize your inbox"],
        ]);
      case "time-wellbeing":
        return (
          <div className="space-y-5">
            <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">Set gentle limits for yourself. These are reminders, not locks.</p>
            {([
              ["daily_limit_minutes", "Daily limit (minutes)"],
              ["break_reminder_minutes", "Break reminder every (minutes)"],
            ] as const).map(([key, label]) => (
              <label key={key} className="block">
                <span className="dx-label">{label}</span>
                <input type="number" min={0} max={1440} className="dx-input"
                  value={Number(accountSettings?.[key] ?? 0)}
                  disabled={!accountSettings}
                  onChange={(e) => void updateAccountSetting(key, Math.max(0, Math.min(1440, Number(e.target.value) || 0)))} />
                <span className="mt-1 block text-[13px] text-vk-text-alt dark:text-vk-dark-muted">0 means off.</span>
              </label>
            ))}
            {switchPanel("quiet_hours", "Quiet hours", "Batch non-urgent notifications during quiet hours where supported.")}
          </div>
        );
      case "contacts-location":
        return (
          <div className="space-y-6">
            {switchPanel("contacts_sync", "Contacts sync", "Off by default. The web cannot read your phone contacts without the contact picker; turning this on only records your choice.")}
            {switchPanel("location_sharing", "Location sharing", "Off by default. Location is only sent when you explicitly send it in a chat.")}
            {linkRows([[sectionHref("device-permissions"), "Device permissions", "Camera, microphone, location and notifications"]])}
          </div>
        );
      case "device-permissions":
        return <DevicePermissionsPanel />;
      case "website-permissions":
        return (
          <div className="space-y-5">
            {switchPanel("external_link_warning", "Warn before opening external links", "Saved on the server for link-opening surfaces.")}
            {linkRows([[sectionHref("device-permissions"), "Device permissions", "Browser permissions for Dixlen"]])}
          </div>
        );
      case "offline-videos":
        return realUser ? <OfflineVideosPanel /> : <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">Log in with a real account.</p>;
      case "free-space":
        return <FreeSpacePanel />;
      case "history":
      case "activity-center":
        return <YourActivityPanel />;
      case "archiving-downloading":
        return linkRows([
          [sectionHref("archive"), "Archived", "Hidden posts and reels"],
          [sectionHref("export-data"), "Download your data", "Export your account as JSON"],
          [sectionHref("offline-videos"), "Offline videos", "Download your reels"],
        ]);
      case "security-access":
        return linkRows([
          [sectionHref("change-password"), "Change password", "Signs out every other device"],
          [sectionHref("two-factor"), "Two-factor authentication", "Authenticator app code"],
          [sectionHref("recovery-code"), "Recovery code", "The way back in if you forget your password"],
          [sectionHref("devices"), "Devices", "Sessions and account activity"],
          [sectionHref("key-backup"), "Message key backup", "Encrypted backup of your chat key"],
        ]);
      case "general":
      case "display":
        return linkRows([
          [sectionHref("appearance"), "Appearance", theme === "dark" ? "Dark" : "Light"],
          [sectionHref("language"), "Language", "English · Persian coming soon"],
          [sectionHref("accessibility"), "Accessibility", "Motion, text size and contrast"],
          [sectionHref("playback"), "Playback and data", "Autoplay, quality and data saver"],
        ]);
      case "ask-question":
        return <SupportPanel kind="question" />;
      case "feedback":
        return <SupportPanel kind="feedback" />;
      case "report-problem":
        return <SupportPanel kind="problem" />;
      case "privacy-center":
        return linkRows([
          ["/privacy-dashboard", "Privacy dashboard", "Which chats are encrypted and what metadata exists"],
          ["/privacy", "Privacy policy", "What Dixlen stores and why"],
          [sectionHref("privacy"), "Profile privacy", isPrivate ? "Private account" : "Public account"],
          [sectionHref("export-data"), "Download your data", "Export your account"],
        ]);
      case "terms":
        return linkRows([
          ["/terms", "Terms of Service", "Rules for using Dixlen"],
          ["/guidelines", "Community guidelines", "What is allowed here"],
          ["/privacy", "Privacy policy", "Your data and controls"],
        ]);
      case "profile-status":
        return (
          <div className="space-y-3 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            <p><strong className="text-vk-text dark:text-vk-dark-text">Account:</strong> @{user.username}{isGuest ? " · guest account" : ""}</p>
            <p><strong className="text-vk-text dark:text-vk-dark-text">Visibility:</strong> {isPrivate === null ? "Loading…" : isPrivate ? "Private" : "Public"}</p>
            <p>No restrictions are recorded on this account in Dixlen. If that changes, this page is where the reason and appeal path will appear.</p>
            {linkRows([[sectionHref("privacy"), "Profile privacy", "Who can see your content"]])}
          </div>
        );
      default:
        return null;
    }
  };

  // A row either navigates (its panel subpage, or an href out
  // of Settings) or runs an action (log out, with its confirm
  // dialog). Nothing expands under the row.
  const renderRow = (row: Row, index: number) => {
    const content = (
      <>
        <span
          aria-hidden="true"
          className={`flex h-9 w-9 shrink-0 items-center justify-center ${
            row.danger
              ? "text-vk-red dark:text-vk-error-light"
              : "text-vk-text dark:text-vk-dark-text"
          }`}
        >
          {row.icon}
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-[15px] ${row.danger ? "font-semibold text-vk-red dark:text-vk-error-light" : "font-medium text-vk-text dark:text-vk-dark-text"}`}>
            {row.label}
          </span>
          {row.sub && (
            <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">{row.sub}</span>
          )}
        </span>
        {row.value && (
          <span className="max-w-[38%] shrink-0 truncate text-sm text-vk-text-alt dark:text-vk-dark-muted">{row.value}</span>
        )}
        {(row.panel || row.href || !row.danger) && (
          <IconChevronRight className="h-5 w-5 shrink-0 text-vk-text-alt2 dark:text-vk-dark-muted2" />
        )}
      </>
    );
    const cls = `flex min-h-[58px] w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-vk-highlight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-vk-violet dark:hover:bg-vk-dark-alt ${index > 0 ? "border-t border-vk-divider dark:border-vk-dark-border" : ""}`;
    if (row.panel || row.href) {
      return (
        <Link
          key={row.id}
          href={row.panel ? sectionHref(row.panel) : (row.href as string)}
          className={cls}
        >
          {content}
        </Link>
      );
    }
    return (
      <button
        key={row.id}
        type="button"
        onClick={row.onClick}
        className={cls}
      >
        {content}
      </button>
    );
  };

  const confirmDialog = confirmAction && (
      <div
        className="fixed inset-0 z-[90] flex items-center justify-center bg-black/55 px-4"
        role="dialog"
        aria-modal="true"
        aria-label={confirmAction.title}
      >
        <div ref={confirmPanelRef} tabIndex={-1} className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl outline-none dark:bg-vk-dark-card">
          <h2 className="text-[17px] font-bold text-vk-text dark:text-vk-dark-text">
            {confirmAction.title}
          </h2>
          <p className="mt-2 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            {confirmAction.body}
          </p>
          {confirmError && (
            <p role="alert" className="mt-3 rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-medium text-vk-error dark:bg-red-950/40 dark:text-vk-error-light">
              {confirmError}
            </p>
          )}
          <div className="mt-5 flex gap-2">
            <button
              type="button"
              data-autofocus
              disabled={confirmBusy}
              onClick={() => {
                setConfirmError("");
                setConfirmAction(null);
              }}
              className="dx-btn min-h-11 flex-1 bg-vk-highlight font-semibold text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={confirmBusy}
              onClick={() => {
                const action = confirmAction;
                setConfirmBusy(true);
                setConfirmError("");
                void Promise.resolve(action.run())
                  .then(() => {
                    setConfirmAction(null);
                  })
                  .catch((err: unknown) => {
                    // Stay open with the real error visible.
                    setConfirmError(
                      err instanceof Error
                        ? err.message
                        : "That could not be done. Try again.",
                    );
                  })
                  .finally(() => {
                    setConfirmBusy(false);
                  });
              }}
              className="min-h-11 flex-1 rounded-full bg-red-500 px-4 font-semibold text-white disabled:opacity-60"
            >
              {confirmBusy ? "Working…" : confirmAction.confirmLabel}
            </button>
          </div>
        </div>
      </div>
  );

  const editProfileSheet = (
    <EditProfile
      open={editOpen}
      onClose={() => setEditOpen(false)}
      onSaved={(saved) => setRealProfile(saved)}
    />
  );

  // Resolve ?section= to exactly one subpage: a category's row
  // list, a single-setting category's panel, a row's panel (back
  // to its category), or an extra-section row's panel (back to
  // the root list). An unknown section says so instead of
  // silently showing the root list.
  const activeCat = section
    ? categories.find((cat) => cat.id === section)
    : undefined;
  const categoryView = activeCat?.rows ? activeCat : null;
  let panelView: {
    panel: string;
    title: string;
    sub?: string;
    parent: string | null;
  } | null = null;
  if (section && activeCat?.panel) {
    panelView = {
      panel: activeCat.panel,
      title: activeCat.label,
      sub: activeCat.sub,
      parent: null,
    };
  } else if (section && !activeCat) {
    for (const cat of categories) {
      const row = cat.rows?.find((r) => r.panel === section);
      if (row) {
        panelView = { panel: section, title: row.label, sub: row.sub, parent: cat.id };
        break;
      }
    }
    if (!panelView && section.startsWith("activity-")) {
      const labels: Record<string, string> = {
        "activity-likes": "Likes", "activity-comments": "Comments",
        "activity-reposts": "Reposts", "activity-tags": "Tags",
        "activity-sticker-responses": "Sticker responses",
        "activity-reviews": "Reviews",
        "activity-recently-deleted": "Recently deleted",
        "activity-archived": "Archived", "activity-posts": "Posts",
        "activity-reels": "Reels", "activity-highlights": "Highlights",
        "activity-not-interested": "Not interested",
        "activity-interested": "Interested",
      };
      panelView = { panel: section, title: labels[section] ?? "Your activity", parent: "account" };
    }
    if (!panelView) {
      for (const extra of extraSections) {
        const row = extra.rows.find((r) => r.panel === section);
        if (row) {
          panelView = { panel: section, title: row.label, sub: row.sub, parent: null };
          break;
        }
      }
    }
  }

  if (section) {
    const parentCat = panelView?.parent
      ? categories.find((cat) => cat.id === panelView.parent)
      : undefined;
    const subTitle = categoryView?.label ?? panelView?.title ?? "Settings";
    const subSub = categoryView?.sub ?? panelView?.sub;
    return (
      <div className="mx-auto w-full min-w-0 max-w-[640px] pb-4">
        <div className="flex min-h-11 items-center gap-2">
          <button
            type="button"
            onClick={() => goBack(panelView?.parent ?? null)}
            aria-label={`Back to ${parentCat?.label ?? "Settings"}`}
            className="dx-icon-btn -ml-2 shrink-0"
          >
            <IconChevronLeft className="h-6 w-6" />
          </button>
          <div className="min-w-0">
            <h1 className="truncate text-[22px] font-bold leading-tight text-vk-text dark:text-vk-dark-text">
              {subTitle}
            </h1>
            {subSub && (
              <p className="truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                {subSub}
              </p>
            )}
          </div>
        </div>

        {categoryView ? (
          <div className="mt-4 overflow-hidden rounded-[16px] border border-vk-divider bg-white dark:border-vk-dark-border dark:bg-vk-dark-card">
            {(categoryView.rows ?? []).map((row, i) => renderRow(row, i))}
          </div>
        ) : panelView ? (
          <div className="mt-4 rounded-[16px] border border-vk-divider bg-white px-4 py-4 dark:border-vk-dark-border dark:bg-vk-dark-card">
            {panelBody(panelView.panel)}
          </div>
        ) : (
          <div className="mt-4 space-y-3 rounded-[16px] border border-vk-divider bg-white px-4 py-4 dark:border-vk-dark-border dark:bg-vk-dark-card">
            <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
              This settings section does not exist. It may have been
              renamed since the link was copied.
            </p>
            <Link
              href="/settings"
              className="inline-flex min-h-11 items-center font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light"
            >
              Back to Settings
            </Link>
          </div>
        )}

        {confirmDialog}
        {editProfileSheet}
      </div>
    );
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-[640px] pb-4">
      {/* Big title like TikTok/Instagram; mobile also gets back +
          title from MobileHeader, so this is desktop-only there. */}
      <div className="hidden items-center gap-2 pb-4 lg:flex">
        <button type="button" onClick={() => router.back()} aria-label="Back" className="dx-icon-btn -ml-2">
          <IconChevronLeft className="h-6 w-6" />
        </button>
        <h1 className="text-[28px] font-bold leading-tight tracking-tight text-vk-text dark:text-vk-dark-text">
          Settings and privacy
        </h1>
      </div>

      <div className="flex h-12 items-center gap-2.5 rounded-full bg-vk-highlight pl-4 pr-2 focus-within:bg-white focus-within:ring-2 focus-within:ring-vk-violet dark:bg-vk-dark-alt dark:focus-within:bg-vk-dark-card">
        <IconSearch className="h-5 w-5 shrink-0 text-vk-text-alt2 dark:text-vk-dark-muted" />
        <input
          type="search" value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder="Search settings" aria-label="Search settings"
          className="min-w-0 flex-1 bg-transparent text-base text-vk-text outline-none placeholder:text-vk-text-alt2 dark:text-vk-dark-text dark:placeholder:text-vk-dark-muted2 [&::-webkit-search-cancel-button]:hidden"
        />
      </div>


      {q ? (
        searchRows.length === 0 ? (
          <p className="py-12 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
            No settings match &ldquo;{query.trim()}&rdquo;.
          </p>
        ) : (
          <div className="mt-4 overflow-hidden rounded-[16px] border border-vk-divider bg-white dark:border-vk-dark-border dark:bg-vk-dark-card">
            {searchRows.map((row, i) => renderRow(row, i))}
          </div>
        )
      ) : (
        <>
          {[...new Set(categories.map((cat) => cat.group))].map((group) => (
            <section key={group} className="mt-6 first:mt-5">
              <h2 className="px-1.5 pb-2 text-[15px] font-bold text-vk-text-alt dark:text-vk-dark-muted">
                {group}
              </h2>
              <div className="overflow-hidden rounded-[18px] border border-vk-divider bg-white dark:border-vk-dark-border dark:bg-vk-dark-card">
                {categories
                  .filter((cat) => cat.group === group)
                  .map((cat, index) => (
                    <Link
                      key={cat.id}
                      href={sectionHref(cat.id)}
                      className={`flex min-h-[62px] w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-vk-highlight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-vk-violet dark:hover:bg-vk-dark-alt ${index > 0 ? "border-t border-vk-divider dark:border-vk-dark-border" : ""}`}
                    >
                      <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center text-vk-text dark:text-vk-dark-text">
                        {cat.icon}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[16px] font-medium text-vk-text dark:text-vk-dark-text">{cat.label}</span>
                        <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">{cat.sub}</span>
                      </span>
                      <IconChevronRight className="h-5 w-5 shrink-0 text-vk-text-alt2 dark:text-vk-dark-muted2" />
                    </Link>
                  ))}
              </div>
            </section>
          ))}

          {extraSections.map((extra) => (
            <section key={extra.title || "session"} className="mt-6">
              {extra.title && (
                <h2 className="px-1.5 pb-2 text-[15px] font-bold text-vk-text-alt dark:text-vk-dark-muted">
                  {extra.title}
                </h2>
              )}
              <div className="overflow-hidden rounded-[16px] border border-vk-divider bg-white dark:border-vk-dark-border dark:bg-vk-dark-card">
                {extra.rows.map((row, i) => renderRow(row, i))}
              </div>
            </section>
          ))}
        </>
      )}

      {confirmDialog}
      {editProfileSheet}
    </div>
  );
}

// useSearchParams needs a Suspense boundary so the static export
// can prerender /settings/ and resolve ?section= on the client,
// the same pattern as /search and /u.
export default function SettingsPage() {
  return (
    <Suspense
      fallback={
        <p className="py-10 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
          Loading settings…
        </p>
      }
    >
      <SettingsInner />
    </Suspense>
  );
}

function Field({
  id,
  label,
  value,
  onChange,
  maxLength,
  placeholder,
  autoComplete,
  inputMode,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  maxLength?: number;
  placeholder?: string;
  autoComplete?: string;
  inputMode?: "url" | "text";
}) {
  return (
    <div>
      <label htmlFor={id} className="dx-label">
        {label}
      </label>
      <input
        id={id}
        type="text"
        value={value}
        maxLength={maxLength}
        placeholder={placeholder}
        autoComplete={autoComplete}
        inputMode={inputMode}
        onChange={(e) => onChange(e.target.value)}
        className="dx-input"
      />
    </div>
  );
}
