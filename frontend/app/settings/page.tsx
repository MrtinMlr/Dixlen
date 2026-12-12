"use client";

// Settings and activity, Instagram pattern (Martin, 2026-12-12):
// back + title, a search field that filters rows, grouped sections
// of icon rows with chevrons and value labels. Every row either
// works or says plainly that it is not connected yet; there are no
// dead rows. Theme and notification choices are device-local and
// really applied/persisted; profile privacy has no backend field,
// so it is labelled not connected instead of faking a toggle.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Avatar } from "../../components/Avatar";
import { EditProfile } from "../../components/EditProfile";
import {
  IconArchive,
  IconAtSign,
  IconBell,
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconClock,
  IconEdit,
  IconEyeOff,
  IconHelpCircle,
  IconIgBookmark,
  IconInfoCircle,
  IconKickBan,
  IconLock,
  IconLogout,
  IconMoon,
  IconSearch,
  IconTranslate,
  IconUserCheck,
} from "../../components/icons";
import { api, ApiError } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { IS_DEMO } from "../../lib/demo";
import {
  getStoredRealProfile,
  listUserPosts,
  type RealProfile,
} from "../../lib/posts-api";
import { currentTheme, setTheme } from "../../lib/theme";

const PREFS_KEY = "dixlen_notif_prefs";
const CHAT_PREFS_KEY = "dixlen-chat-prefs-v1";

type Prefs = {
  newFollowers: boolean;
  messages: boolean;
  reactions: boolean;
};

const DEFAULT_PREFS: Prefs = {
  newFollowers: true,
  messages: true,
  reactions: true,
};

function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    return { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<Prefs>) };
  } catch {
    return DEFAULT_PREFS;
  }
}

// Muted/archived chats live in the chat prefs blob (demo layer).
// Read/write that same key directly so Settings reflects Messages.
function loadChatLists(): { muted: string[]; archived: string[] } {
  try {
    const raw = localStorage.getItem(CHAT_PREFS_KEY);
    if (!raw) {
      return IS_DEMO
        ? { muted: ["group-living-in-japan", "channel-dixlen"], archived: [] }
        : { muted: [], archived: [] };
    }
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
  const [openPanel, setOpenPanel] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [realProfile, setRealProfile] = useState<RealProfile | null>(null);
  const [activity, setActivity] = useState<string>("");

  const [form, setForm] = useState<ProfileForm>(EMPTY_FORM);
  const [savedForm, setSavedForm] = useState<ProfileForm>(EMPTY_FORM);
  const [profileMsg, setProfileMsg] = useState("");
  const [profileError, setProfileError] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [theme, setThemeState] = useState<"dark" | "light">("light");
  const [chatLists, setChatLists] = useState<{ muted: string[]; archived: string[] }>({
    muted: [],
    archived: [],
  });

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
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
    setPrefs(loadPrefs());
    setThemeState(currentTheme());
    setChatLists(loadChatLists());
    setRealProfile(getStoredRealProfile());
    // Deep link from the profile menu: /settings#archive
    if (window.location.hash === "#archive") {
      setOpenPanel("archive");
      window.setTimeout(() => {
        document
          .getElementById("settings-archive")
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 60);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.username, realUser?.username]);

  useEffect(() => {
    if (!realUser || openPanel !== "activity") return;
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
  }, [realUser, openPanel]);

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

  const togglePref = (key: keyof Prefs) => {
    const next = { ...prefs, [key]: !prefs[key] };
    setPrefs(next);
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(next));
    } catch {
      /* prefs stay in memory */
    }
  };

  const pickTheme = (next: "dark" | "light") => {
    setTheme(next);
    setThemeState(next);
  };

  const unmute = (id: string) => {
    const next = {
      ...chatLists,
      muted: chatLists.muted.filter((m) => m !== id),
    };
    setChatLists(next);
    saveChatLists(next);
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
            sub: realUser
              ? "Photo, display name and bio"
              : "Name, bio and profile details (demo)",
            icon: <IconEdit className={iconCls} />,
            keywords: "edit profile photo avatar name bio",
            onClick: realUser
              ? () => setEditOpen(true)
              : () => setOpenPanel(openPanel === "edit-profile" ? null : "edit-profile"),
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
            value: "English",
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
            value: "Public",
            icon: <IconLock className={iconCls} />,
            keywords: "privacy private public profile visibility",
            panel: "privacy",
          },
          {
            id: "close-friends",
            label: "Close Friends",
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
            icon: <IconKickBan className={iconCls} />,
            keywords: "blocked block accounts safety",
            panel: "blocked",
          },
          {
            id: "muted",
            label: "Muted chats",
            value:
              chatLists.muted.length > 0 ? String(chatLists.muted.length) : undefined,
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
        title: "",
        rows: [
          {
            id: "logout",
            label: "Log out",
            icon: <IconLogout className={iconCls} />,
            keywords: "log out sign out exit",
            danger: true,
            onClick: () => {
              logout();
              router.replace("/login");
            },
          },
        ],
      },
    ];
  }, [user, realUser, theme, chatLists, openPanel, logout, router]);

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
              <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-vk-violet hover:underline">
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
              <p role="alert" className="rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-medium text-vk-error dark:bg-red-950/40">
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
                      <Link href="/messages" className="shrink-0 font-semibold text-vk-violet hover:underline">
                        Open Messages
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p>No archived chats on this device.</p>
            )}
            <Link href="/profile" className="inline-flex min-h-11 items-center font-semibold text-vk-violet hover:underline">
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
              <p>
                Log in with a real account to see your activity. Sample
                content marked Demo is not a record of a real account.
              </p>
            )}
            <div className="flex flex-wrap gap-x-5">
              <Link href="/profile" className="inline-flex min-h-11 items-center font-semibold text-vk-violet hover:underline">
                Your profile
              </Link>
              <Link href="/notifications" className="inline-flex min-h-11 items-center font-semibold text-vk-violet hover:underline">
                Notifications
              </Link>
            </div>
          </div>
        );
      case "notifications":
        return (
          <div>
            <div className="divide-y divide-vk-divider dark:divide-vk-dark-border">
              {(
                [
                  { key: "newFollowers", label: "New followers", hint: "When someone starts following you" },
                  { key: "messages", label: "Direct messages", hint: "When you get a new message" },
                  { key: "reactions", label: "Reactions and comments", hint: "When people react to or comment on your posts" },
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
                    onChange={() => togglePref(row.key)}
                    className="dx-switch"
                    aria-label={row.label}
                  />
                </label>
              ))}
            </div>
            <p className="mt-2 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
              Saved on this device. Push notifications are not connected
              yet, so these choices apply to this browser only.
            </p>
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
            Dixlen is in English right now. More languages are not connected
            yet, so there is no language picker to fake.
          </p>
        );
      case "privacy":
        return (
          <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            Your profile is public to signed-in members. Private accounts
            are not connected yet; the server has no privacy setting, so a
            toggle here would change nothing. Details are on the{" "}
            <Link href="/privacy" className="font-semibold text-vk-violet hover:underline">
              Privacy page
            </Link>
            .
          </p>
        );
      case "close-friends":
        return (
          <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            Close Friends is not connected yet. Stories you publish are
            visible to signed-in members; a close-friends list comes with
            private accounts.
          </p>
        );
      case "blocked":
        return (
          <p className="text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            Blocking accounts is not connected yet, so nobody is blocked
            and there is no list to manage. The community rules are in the{" "}
            <Link href="/terms" className="font-semibold text-vk-violet hover:underline">
              Terms
            </Link>
            .
          </p>
        );
      case "muted":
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
          <div className="space-y-1 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            <p>
              Reporting and a help centre are not connected yet. Until
              they are, the rules and data details live on these pages:
            </p>
            <div className="flex flex-wrap gap-x-5">
              <Link href="/terms" className="inline-flex min-h-11 items-center font-semibold text-vk-violet hover:underline">
                Terms and community rules
              </Link>
              <Link href="/privacy" className="inline-flex min-h-11 items-center font-semibold text-vk-violet hover:underline">
                Privacy
              </Link>
            </div>
          </div>
        );
      case "about":
        return (
          <div className="space-y-1 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            <p>
              Dixlen, a small community being built in the open.
              {realUser
                ? " You are signed in with a real account; messages and publishing are real."
                : " You are in the demo; sign in with a real account for real messages and publishing."}
            </p>
            <div className="flex flex-wrap gap-x-5">
              <Link href="/privacy" className="inline-flex min-h-11 items-center font-semibold text-vk-violet hover:underline">
                Privacy
              </Link>
              <Link href="/terms" className="inline-flex min-h-11 items-center font-semibold text-vk-violet hover:underline">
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
              {realUser ? " · Real account" : " · Demo"}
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
              const expanded = row.panel !== undefined && openPanel === row.panel;
              const rowContent = (
                <>
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                      row.danger
                        ? "bg-red-50 text-vk-red dark:bg-red-950/40"
                        : "bg-vk-highlight text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"
                    }`}
                  >
                    {row.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span
                      className={`block truncate text-[15px] font-medium ${
                        row.danger
                          ? "font-semibold text-vk-red"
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
                        else if (row.panel)
                          setOpenPanel(expanded ? null : row.panel);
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
