"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Avatar } from "../../components/Avatar";
import { PageBanner } from "../../components/PageBanner";
import { api, ApiError } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { currentTheme, setTheme } from "../../lib/theme";

// Settings, grouped into five sections people already expect:
// Account, Notifications, Privacy and safety, Appearance, and
// About and legal (with sign out separated at the very bottom).
// Nothing here pretends to exist: notification choices are stored
// on this device only, and block, mute, report and account
// deletion have no backend yet, so the page says that plainly
// instead of showing dead controls.

const PREFS_KEY = "dixlen_notif_prefs";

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

function Section({
  id,
  title,
  sub,
  children,
}: {
  id?: string;
  title: string;
  sub?: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="dx-card scroll-mt-20 p-5 sm:p-6">
      <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">{title}</h2>
      {sub ? (
        <p className="mt-1 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">{sub}</p>
      ) : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}

export default function SettingsPage() {
  const { token, user, loading, refreshMe, logout } = useAuth();
  const router = useRouter();
  const [form, setForm] = useState<ProfileForm>(EMPTY_FORM);
  const [savedForm, setSavedForm] = useState<ProfileForm>(EMPTY_FORM);
  const [profileMsg, setProfileMsg] = useState("");
  const [profileError, setProfileError] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [prefsSaved, setPrefsSaved] = useState(false);
  const [theme, setThemeState] = useState<"dark" | "light">("light");

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  useEffect(() => {
    if (user) {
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
  }, [user]);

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
    setPrefsSaved(true);
    window.setTimeout(() => setPrefsSaved(false), 3000);
  };

  const pickTheme = (next: "dark" | "light") => {
    setTheme(next);
    setThemeState(next);
  };

  if (loading || !user) {
    return (
      <p className="py-10 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
        Loading settings…
      </p>
    );
  }

  return (
    <div className="mx-auto max-w-[720px]">
      <PageBanner title="Settings" subtitle="Your account, notifications and appearance." />

      <div className="space-y-4">
        <Section
          title="Account"
          sub="This is what people see on your profile."
        >
          <div className="flex items-center gap-3">
            <Avatar
              username={user.username}
              displayName={user.display_name}
              avatarUrl={user.avatar_url}
              size="md"
              ring={false}
            />
            <div className="min-w-0">
              <p className="truncate text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
                {user.display_name ?? user.username}
              </p>
              <p className="truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                @{user.username}
                {user.email ? ` · ${user.email}` : ""}
              </p>
            </div>
            <Link
              href={`/u/${user.username}`}
              className="dx-btn dx-btn-secondary ml-auto shrink-0"
            >
              View profile
            </Link>
          </div>

          <form onSubmit={(e) => void saveProfile(e)} className="mt-5 space-y-4">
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
              <p
                role="alert"
                className="rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-medium text-vk-error dark:bg-red-950/40"
              >
                {profileError}
              </p>
            )}
            {profileMsg && !dirty && (
              <p role="status" className="text-sm font-medium text-vk-text-alt dark:text-vk-dark-muted">
                {profileMsg}
              </p>
            )}
            <button type="submit" disabled={savingProfile || !dirty} className="dx-btn dx-btn-primary">
              {savingProfile ? "Saving…" : dirty ? "Save changes" : "Saved"}
            </button>
          </form>
        </Section>

        <Section
          id="notifications"
          title="Notifications"
          sub="Choose what Dixlen tells you about. These choices are saved on this device only, in your browser."
        >
          <div className="divide-y divide-vk-divider dark:divide-vk-dark-border">
            {(
              [
                { key: "newFollowers", label: "New followers", hint: "When someone starts following you" },
                { key: "messages", label: "Direct messages", hint: "When you get a new message" },
                {
                  key: "reactions",
                  label: "Reactions and comments",
                  hint: "When people react to or comment on your posts",
                },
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
                  className="h-6 w-6 shrink-0 accent-[#615dfa]"
                  aria-label={row.label}
                />
              </label>
            ))}
          </div>
          {prefsSaved && (
            <p role="status" className="mt-2 text-sm font-medium text-vk-text-alt dark:text-vk-dark-muted">
              Saved on this device.
            </p>
          )}
        </Section>

        <Section title="Privacy and safety">
          <ul className="space-y-3 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            <li>
              Your profile, posts and group activity are visible to other members. Private
              messages are shown only to the people in the conversation. Details are on the{" "}
              <Link href="/privacy" className="font-semibold text-vk-violet hover:underline">
                Privacy page
              </Link>
              .
            </li>
            <li>
              Report, mute and block appear in post, profile and group menus so they are
              easy to find, but they are not connected yet. Confirming one will not send or
              change anything. The community rules are in the{" "}
              <Link href="/terms" className="font-semibold text-vk-violet hover:underline">
                Terms
              </Link>
              .
            </li>
            <li>
              There is no delete-account button yet. To have your account removed, contact
              Dixlen through the site, as described on the Privacy page.
            </li>
          </ul>
        </Section>

        <Section title="Appearance" sub="Saved on this device.">
          <div className="flex gap-2" role="group" aria-label="Theme">
            {(["light", "dark"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => pickTheme(t)}
                aria-pressed={theme === t}
                className={`dx-chip min-h-11 px-5 capitalize`}
                data-active={theme === t}
              >
                {t}
              </button>
            ))}
          </div>
        </Section>

        <Section title="About and legal">
          <nav aria-label="About and legal" className="divide-y divide-vk-divider dark:divide-vk-dark-border">
            <Link
              href="/privacy"
              className="flex min-h-11 items-center justify-between py-2 text-sm font-semibold text-vk-text hover:underline dark:text-vk-dark-text"
            >
              Privacy
              <span aria-hidden="true" className="text-vk-text-alt2">›</span>
            </Link>
            <Link
              href="/terms"
              className="flex min-h-11 items-center justify-between py-2 text-sm font-semibold text-vk-text hover:underline dark:text-vk-dark-text"
            >
              Terms and community rules
              <span aria-hidden="true" className="text-vk-text-alt2">›</span>
            </Link>
          </nav>
          <div className="mt-4 border-t border-vk-divider pt-4 dark:border-vk-dark-border">
            <button
              type="button"
              onClick={() => {
                logout();
                router.replace("/login");
              }}
              className="dx-btn dx-btn-danger"
            >
              Sign out
            </button>
          </div>
        </Section>
      </div>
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
