"use client";

// Settings and activity, Instagram pattern (Martin, 2026-12-12):
// back + title, a search field that filters rows, grouped sections
// of icon rows with chevrons and value labels. Every row either
// works or says plainly that it is not connected yet; there are no
// dead rows. Theme is device-local and really applied; profile
// privacy, notification preferences, blocked accounts, Close
// Friends and muted chats are real server state
// (lib/settings-api.ts). Panels are a multi-open accordion:
// opening one never closes another.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Avatar } from "../../components/Avatar";
import { AuditLog } from "../../components/AuditLog";
import {
  ContentPrivacyPanel,
  TwoFactorPanel,
} from "../../components/SettingsExtras";
import { useOverlayFocus } from "../../lib/use-overlay-focus";
import { EditProfile } from "../../components/EditProfile";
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
  IconBell,
  IconCalendar,
  IconChevronDown,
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
  IconSearch,
  IconSendInvites,
  IconTranslate,
  IconUserCheck,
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
  keywords: string;
  href?: string;
  panel?: string;
  danger?: boolean;
  onClick?: () => void;
};

export default function SettingsPage() {
  const { token, user, realUser, loading, refreshMe, logout } = useAuth();
  const router = useRouter();
  const [query, setQuery] = useState("");
  // Multi-open accordion: any number of panels can stay open.
  const [openPanels, setOpenPanels] = useState<string[]>([]);
  const togglePanel = (id: string) =>
    setOpenPanels((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  const closePanel = (id: string) =>
    setOpenPanels((prev) => prev.filter((x) => x !== id));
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
  const [backupMsg, setBackupMsg] = useState("");
  const [backupError, setBackupError] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteConfirming, setDeleteConfirming] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  useEffect(() => {
    if (!loading && !user) router.replace(loginHref("/settings"));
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
    setRealProfile(getStoredRealProfile());
    // Deep links: /settings#archive, #scheduled, #insights
    const hashPanel = window.location.hash.slice(1);
    if (
      ["archive", "scheduled", "insights", "content-privacy", "two-factor"].includes(
        hashPanel,
      )
    ) {
      setOpenPanels((prev) => (prev.includes(hashPanel) ? prev : [...prev, hashPanel]));
      window.setTimeout(() => {
        document
          .getElementById(`settings-${hashPanel}`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 60);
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
    ]).then(([privacy, blockedRes, closeRes, mutedRes, prefsRes, invitesRes]) => {
      if (cancelled) return;
      if (privacy.status === "fulfilled") setIsPrivate(privacy.value);
      if (blockedRes.status === "fulfilled") setBlocked(blockedRes.value);
      if (closeRes.status === "fulfilled") setCloseFriends(closeRes.value);
      if (mutedRes.status === "fulfilled") setMutedChats(mutedRes.value);
      if (invitesRes.status === "fulfilled") setInvites(invitesRes.value);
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
    if (!realUser || !openPanels.includes("activity")) return;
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
  }, [realUser, openPanels]);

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
    let res: Response;
    try {
      res = await fetchWithRealAuth(`${REAL_API_URL}${path}`, {
        method: options.method ?? "GET",
        headers,
        body:
          options.body !== undefined ? JSON.stringify(options.body) : undefined,
      });
    } catch {
      throw new RealApiError(
        "Could not reach the Dixlen server. Check your connection and try again.",
        0,
        "network",
      );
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
      await authRequest("/me/key-backup", {
        method: "PUT",
        body: { blob },
      });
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
      await importKeyBackup(realUser.username, res.blob, restorePassphrase);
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
      await authRequest("/me/key-backup", { method: "DELETE" });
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

  const sections: { title: string; rows: Row[] }[] = useMemo(() => {
    if (!user) return [];
    const iconCls = "h-5 w-5";
    return [
      {
        title: "Your account",
        rows: [
          {
            id: "edit-profile",
            label: "Edit profile",
            sub: "Photo, display name and bio",
            icon: <IconEdit className={iconCls} />,
            keywords: "edit profile photo avatar name bio",
            onClick: realUser
              ? () => setEditOpen(true)
              : () => togglePanel("edit-profile"),
            panel: realUser ? undefined : "edit-profile",
          },
          {
            id: "username",
            label: "Username",
            value: `@${user.username}`,
            icon: <IconAtSign className={iconCls} />,
            keywords: "username handle account name",
            panel: "username",
          },
          {
            id: "recovery-code",
            label: "Recovery code",
            sub: "The only way back in if you forget your password",
            icon: <IconLock className={iconCls} />,
            keywords: "recovery code password forgot reset security",
            panel: "recovery-code",
          },
          {
            id: "change-password",
            label: "Change password",
            sub: "Signs out every other device",
            icon: <IconLock className={iconCls} />,
            keywords: "change password security sign out devices sessions",
            panel: "change-password",
          },
          {
            id: "key-backup",
            label: "Message key backup",
            sub: "Encrypted backup of your chat key",
            icon: <IconLock className={iconCls} />,
            keywords: "key backup encryption e2e messages restore passphrase",
            panel: "key-backup",
          },
          {
            id: "two-factor",
            label: "Two-factor authentication",
            sub: "6-digit code from an authenticator app",
            icon: <IconLock className={iconCls} />,
            keywords: "two factor 2fa totp authenticator code security login",
            panel: "two-factor",
          },
          {
            id: "invite",
            label: "Invite friends",
            sub: "Your personal invite link",
            value:
              realUser && invites && invites.invite_count > 0
                ? `${invites.invite_count} joined`
                : undefined,
            icon: <IconSendInvites className={iconCls} />,
            keywords: "invite friends link referral ref share join",
            panel: "invite",
          },
          {
            id: "export-data",
            label: "Download your data",
            sub: "Export your account as JSON",
            icon: <IconList className={iconCls} />,
            keywords: "download export data json backup copy account",
            panel: "export-data",
          },
        ],
      },
      {
        title: "Privacy and content",
        rows: [
          {
            id: "privacy-dashboard",
            label: "Privacy dashboard",
            sub: "Which chats are encrypted, and what metadata exists",
            icon: <IconLock className={iconCls} />,
            keywords: "privacy dashboard encryption e2e metadata media chats",
            href: "/privacy-dashboard",
          },
          {
            id: "content-privacy",
            label: "Content and privacy controls",
            sub: "Read receipts, online status, autoplay, muted words",
            icon: <IconEyeOff className={iconCls} />,
            keywords: "read receipts presence online autoplay sensitive blur muted words keywords filter",
            panel: "content-privacy",
          },
        ],
      },
      {
        title: "How you use Dixlen",
        rows: [
          {
            id: "saved",
            label: "Saved",
            icon: <IconIgBookmark className={iconCls} />,
            keywords: "saved bookmark collection",
            href: "/search?saved=1",
          },
          {
            id: "archive",
            label: "Archive",
            value:
              chatLists.archived.length > 0
                ? `${chatLists.archived.length} chats`
                : undefined,
            icon: <IconArchive className={iconCls} />,
            keywords: "archive archived posts stories chats",
            panel: "archive",
          },
          {
            id: "activity",
            label: "Your activity",
            icon: <IconClock className={iconCls} />,
            keywords: "activity history posts time",
            panel: "activity",
          },
          {
            id: "scheduled",
            label: "Scheduled",
            sub: "Posts and reels waiting to publish",
            icon: <IconCalendar className={iconCls} />,
            keywords: "scheduled schedule later publish queue timer",
            panel: "scheduled",
          },
          {
            id: "insights",
            label: "Insights",
            sub: "Views, likes, reposts and shares",
            icon: <IconIgEye className={iconCls} />,
            keywords: "insights analytics views likes shares stats reach",
            panel: "insights",
          },
          {
            id: "notifications",
            label: "Notifications",
            sub: "Saved on this device",
            icon: <IconBell className={iconCls} />,
            keywords: "notifications alerts push messages followers reactions",
            panel: "notifications",
          },
          {
            id: "appearance",
            label: "Appearance",
            value: theme === "dark" ? "Dark" : "Light",
            icon: <IconMoon className={iconCls} />,
            keywords: "appearance theme dark light mode",
            panel: "appearance",
          },
          {
            id: "language",
            label: "Language",
            value: "English only",
            icon: <IconTranslate className={iconCls} />,
            keywords: "language english persian translation",
            panel: "language",
          },
        ],
      },
      {
        title: "Who can see your content",
        rows: [
          {
            id: "privacy",
            label: "Profile privacy",
            value: realUser
              ? isPrivate === null
                ? undefined
                : isPrivate
                  ? "Private"
                  : "Public"
              : "Public",
            icon: <IconLock className={iconCls} />,
            keywords: "privacy private public profile visibility",
            panel: "privacy",
          },
          {
            id: "close-friends",
            label: "Close Friends",
            value:
              realUser && closeFriends && closeFriends.length > 0
                ? String(closeFriends.length)
                : undefined,
            icon: <IconUserCheck className={iconCls} />,
            keywords: "close friends list story audience",
            panel: "close-friends",
          },
        ],
      },
      {
        title: "Blocked and muted",
        rows: [
          {
            id: "blocked",
            label: "Blocked accounts",
            value:
              realUser && blocked && blocked.length > 0
                ? String(blocked.length)
                : undefined,
            icon: <IconKickBan className={iconCls} />,
            keywords: "blocked block accounts safety",
            panel: "blocked",
          },
          {
            id: "muted",
            label: "Muted chats",
            value: realUser
              ? mutedChats && mutedChats.length > 0
                ? String(mutedChats.length)
                : undefined
              : chatLists.muted.length > 0
                ? String(chatLists.muted.length)
                : undefined,
            icon: <IconEyeOff className={iconCls} />,
            keywords: "muted mute chats accounts",
            panel: "muted",
          },
        ],
      },
      {
        title: "Help and about",
        rows: [
          {
            id: "help",
            label: "Help",
            icon: <IconHelpCircle className={iconCls} />,
            keywords: "help support report problem",
            panel: "help",
          },
          {
            id: "about",
            label: "About",
            icon: <IconInfoCircle className={iconCls} />,
            keywords: "about version privacy terms legal",
            panel: "about",
          },
        ],
      },
      {
        title: "Danger zone",
        rows: [
          {
            id: "delete-account",
            label: "Delete account",
            sub: "Permanently delete your account and data",
            icon: <IconDelete className={iconCls} />,
            keywords: "delete account remove erase danger permanent close",
            danger: true,
            panel: "delete-account",
          },
        ],
      },
      {
        title: "",
        rows: [
          {
            id: "logout-everywhere",
            label: "Log out everywhere",
            sub: "Revoke every signed-in session",
            icon: <IconLogout className={iconCls} />,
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
          {
            id: "logout",
            label: "Log out",
            icon: <IconLogout className={iconCls} />,
            keywords: "log out sign out exit",
            danger: true,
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
  }, [user, realUser, theme, chatLists, isPrivate, blocked, closeFriends, mutedChats, invites, logout, router]);

  const q = query.trim().toLowerCase();
  const visibleSections = sections
    .map((section) => ({
      ...section,
      rows: q
        ? section.rows.filter(
            (row) =>
              row.label.toLowerCase().includes(q) ||
              row.keywords.includes(q) ||
              section.title.toLowerCase().includes(q),
          )
        : section.rows,
    }))
    .filter((section) => section.rows.length > 0);

  if (loading || !user) {
    return (
      <p className="py-10 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
        Loading settings…
      </p>
    );
  }

  const panelBody = (id: string): React.ReactNode => {
    switch (id) {
      case "edit-profile":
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
              closePanel("recovery-code");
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
        return (
          <div className="space-y-3 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            <p>
              Archiving posts and stories is not connected yet. Everything
              you publish stays on your profile until you delete it.
            </p>
            {chatLists.archived.length > 0 ? (
              <>
                <p className="font-semibold text-vk-text dark:text-vk-dark-text">
                  Archived chats on this device
                </p>
                <ul className="divide-y divide-vk-divider dark:divide-vk-dark-border">
                  {chatLists.archived.map((id) => (
                    <li key={id} className="flex min-h-11 items-center justify-between gap-3 py-1">
                      <span className="truncate">{chatLabel(id)}</span>
                      <Link href="/messages" className="shrink-0 font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light">
                        Open Messages
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p>No archived chats on this device.</p>
            )}
            <Link href="/profile" className="inline-flex min-h-11 items-center font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light">
              View your profile
            </Link>
          </div>
        );
      case "activity":
        return (
          <div className="space-y-2 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            {realUser ? (
              <p>{activity || "Counting what you have published…"}</p>
            ) : (
              <p>Log in to see your activity.</p>
            )}
            <div className="flex flex-wrap gap-x-5">
              <Link href="/profile" className="inline-flex min-h-11 items-center font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light">
                Your profile
              </Link>
              <Link href="/notifications" className="inline-flex min-h-11 items-center font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light">
                Notifications
              </Link>
            </div>
          </div>
        );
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
          <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            English is the only language for now. More languages are not
            connected yet, so there is no language picker to fake.
          </p>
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
      default:
        return null;
    }
  };

  return (
    <div className="mx-auto w-full min-w-0 max-w-[640px]">
      {/* Desktop header; mobile gets back + title from MobileHeader. */}
      <div className="hidden items-center gap-2 pb-4 lg:flex">
        <button
          type="button"
          onClick={() => router.back()}
          aria-label="Back"
          className="dx-icon-btn -ml-2"
        >
          <IconChevronLeft className="h-6 w-6" />
        </button>
        <h1 className="text-[22px] font-bold leading-tight text-vk-text dark:text-vk-dark-text">
          Settings and activity
        </h1>
      </div>

      <div className="flex h-11 items-center gap-2 rounded-full bg-vk-highlight pl-3.5 pr-2 focus-within:bg-white focus-within:ring-2 focus-within:ring-vk-violet dark:bg-vk-dark-alt dark:focus-within:bg-vk-dark-card">
        <IconSearch className="h-5 w-5 shrink-0 text-vk-text-alt2 dark:text-vk-dark-muted" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search settings"
          aria-label="Search settings"
          className="min-w-0 flex-1 bg-transparent text-base text-vk-text outline-none placeholder:text-vk-text-alt2 dark:text-vk-dark-text dark:placeholder:text-vk-dark-muted2 [&::-webkit-search-cancel-button]:hidden"
        />
      </div>

      {!q && (
        <button
          type="button"
          onClick={() => (realUser ? setEditOpen(true) : router.push("/profile"))}
          className="mt-4 flex min-h-16 w-full items-center gap-3 rounded-[14px] border border-vk-divider bg-white px-4 py-3 text-left transition-colors hover:bg-vk-highlight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet dark:border-vk-dark-border dark:bg-vk-dark-card dark:hover:bg-vk-dark-alt"
        >
          <Avatar
            username={user.username}
            displayName={realProfile?.display_name ?? user.display_name}
            avatarUrl={realProfile?.avatar_url ?? user.avatar_url}
            size="md"
            ring={false}
          />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
              {realProfile?.display_name ?? user.display_name ?? user.username}
            </span>
            <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
              @{user.username}
            </span>
          </span>
          <IconChevronRight className="h-5 w-5 shrink-0 text-vk-text-alt2 dark:text-vk-dark-muted2" />
        </button>
      )}

      {visibleSections.length === 0 && (
        <p className="py-12 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
          No settings match &ldquo;{query.trim()}&rdquo;.
        </p>
      )}

      {visibleSections.map((section) => (
        <section key={section.title || "session"} className="mt-6">
          {section.title && (
            <h2 className="px-1 pb-1 text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
              {section.title}
            </h2>
          )}
          <div className="overflow-hidden rounded-[14px] border border-vk-divider bg-white dark:border-vk-dark-border dark:bg-vk-dark-card">
            {section.rows.map((row, index) => {
              const expanded = row.panel !== undefined && openPanels.includes(row.panel);
              const rowContent = (
                <>
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                      row.danger
                        ? "bg-red-50 text-vk-red dark:text-vk-error-light dark:bg-red-950/40"
                        : "bg-vk-highlight text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"
                    }`}
                  >
                    {row.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span
                      className={`block truncate text-[15px] font-medium ${
                        row.danger
                          ? "font-semibold text-vk-red dark:text-vk-error-light"
                          : "text-vk-text dark:text-vk-dark-text"
                      }`}
                    >
                      {row.label}
                    </span>
                    {row.sub && (
                      <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                        {row.sub}
                      </span>
                    )}
                  </span>
                  {row.value && (
                    <span className="max-w-[40%] shrink-0 truncate text-sm text-vk-text-alt dark:text-vk-dark-muted">
                      {row.value}
                    </span>
                  )}
                  {row.panel ? (
                    <IconChevronDown
                      className={`h-5 w-5 shrink-0 text-vk-text-alt2 transition-transform dark:text-vk-dark-muted2 ${expanded ? "rotate-180" : ""}`}
                    />
                  ) : (
                    !row.danger && (
                      <IconChevronRight className="h-5 w-5 shrink-0 text-vk-text-alt2 dark:text-vk-dark-muted2" />
                    )
                  )}
                </>
              );
              const rowCls = `flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-vk-highlight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-vk-violet dark:hover:bg-vk-dark-alt ${
                index > 0 ? "border-t border-vk-divider dark:border-vk-dark-border" : ""
              }`;
              return (
                <div key={row.id} id={`settings-${row.id}`} className="scroll-mt-20">
                  {row.href ? (
                    <Link href={row.href} className={rowCls}>
                      {rowContent}
                    </Link>
                  ) : (
                    <button
                      type="button"
                      aria-expanded={row.panel ? expanded : undefined}
                      onClick={() => {
                        if (row.onClick) row.onClick();
                        else if (row.panel) togglePanel(row.panel);
                      }}
                      className={rowCls}
                    >
                      {rowContent}
                    </button>
                  )}
                  {expanded && row.panel && (
                    <div className="border-t border-vk-divider bg-vk-card-alt px-4 py-4 dark:border-vk-dark-border dark:bg-vk-dark-bg">
                      {panelBody(row.panel)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}

      {/* Account activity: real sessions only (the audit log is
          account state; demo mode has none to show). Hidden while
          searching settings so it never fights the filter. */}
      {!q && realUser && <AuditLog />}

      {confirmAction && (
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
      )}

      <EditProfile
        open={editOpen}
        onClose={() => setEditOpen(false)}
        onSaved={(saved) => setRealProfile(saved)}
      />
    </div>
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
