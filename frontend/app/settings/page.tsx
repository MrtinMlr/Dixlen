"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError } from "../../lib/api";
import { useAuth } from "../../lib/auth";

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

const INPUT_CLS =
  "h-[54px] w-full rounded-xl border border-vk-border bg-vk-card-alt px-[18px] text-base font-semibold outline-none placeholder:text-sm placeholder:font-medium placeholder:text-vk-text-alt2 focus:border-vk-violet focus:bg-white dark:border-vk-dark-border dark:bg-vk-dark-alt dark:text-vk-dark-text dark:focus:bg-vk-dark-card";

export default function SettingsPage() {
  const { token, user, loading, refreshMe } = useAuth();
  const router = useRouter();
  const [form, setForm] = useState({
    display_name: "",
    bio: "",
    avatar_url: "",
    cover_url: "",
    location: "",
    website: "",
  });
  const [profileMsg, setProfileMsg] = useState("");
  const [profileError, setProfileError] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [prefsSaved, setPrefsSaved] = useState(false);

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  useEffect(() => {
    if (user) {
      setForm({
        display_name: user.display_name ?? "",
        bio: user.bio ?? "",
        avatar_url: user.avatar_url ?? "",
        cover_url: user.cover_url ?? "",
        location: user.location ?? "",
        website: user.website ?? "",
      });
    }
    setPrefs(loadPrefs());
  }, [user]);

  const saveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || savingProfile) return;
    setProfileError("");
    setProfileMsg("");
    setSavingProfile(true);
    try {
      await api.updateProfile(token, {
        display_name: form.display_name,
        bio: form.bio,
        avatar_url: form.avatar_url,
        cover_url: form.cover_url,
        location: form.location,
        website: form.website,
      });
      setProfileMsg("Profile saved.");
      await refreshMe();
    } catch (err) {
      setProfileError(
        err instanceof ApiError ? err.message : "Could not save your profile.",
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

  if (loading || !user) {
    return (
      <p className="py-10 text-center text-sm font-medium text-vk-text-alt">
        Loading…
      </p>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <section className="relative min-h-[120px] overflow-hidden rounded-xl bg-vk-violet px-8 py-6">
        <div className="relative">
          <h1 className="text-2xl font-semibold text-white sm:text-3xl">
            Settings
          </h1>
          <p className="mt-1.5 hidden text-base font-medium text-white/90 sm:block">
            Your profile and notification preferences.
          </p>
        </div>
      </section>

      {/* Profile */}
      <section className="rounded-xl bg-white p-7 shadow-vk-card dark:bg-vk-dark-card">
        <h2 className="text-lg font-semibold text-vk-text dark:text-vk-dark-text">
          Edit profile
        </h2>
        <p className="mt-1 text-sm font-medium text-vk-text-alt">
          This is the same profile people see at{" "}
          <Link href={`/u/${user.username}`} className="font-semibold text-vk-violet hover:underline">
            /u/{user.username}
          </Link>
          .
        </p>
        <form onSubmit={(e) => void saveProfile(e)} className="mt-5 space-y-4">
          <Field
            label="Display name"
            value={form.display_name}
            maxLength={100}
            onChange={(v) => setForm((f) => ({ ...f, display_name: v }))}
          />
          <div>
            <label className="mb-1.5 block text-sm font-semibold text-vk-text dark:text-vk-dark-text">
              Bio
            </label>
            <textarea
              value={form.bio}
              maxLength={500}
              rows={3}
              onChange={(e) => setForm((f) => ({ ...f, bio: e.target.value }))}
              placeholder="Tell the community a little about yourself…"
              className="w-full resize-none rounded-xl border border-vk-border bg-vk-card-alt px-[18px] py-3 text-base font-semibold outline-none placeholder:text-sm placeholder:font-medium placeholder:text-vk-text-alt2 focus:border-vk-violet focus:bg-white dark:border-vk-dark-border dark:bg-vk-dark-alt dark:text-vk-dark-text"
            />
          </div>
          <Field
            label="Avatar URL"
            value={form.avatar_url}
            maxLength={2048}
            placeholder="https://…"
            onChange={(v) => setForm((f) => ({ ...f, avatar_url: v }))}
          />
          <Field
            label="Cover URL"
            value={form.cover_url}
            maxLength={2048}
            placeholder="https://…"
            onChange={(v) => setForm((f) => ({ ...f, cover_url: v }))}
          />
          <Field
            label="Location"
            value={form.location}
            maxLength={100}
            placeholder="City, Country"
            onChange={(v) => setForm((f) => ({ ...f, location: v }))}
          />
          <Field
            label="Website"
            value={form.website}
            maxLength={2048}
            placeholder="your-site.com"
            onChange={(v) => setForm((f) => ({ ...f, website: v }))}
          />
          {profileError && (
            <p role="alert" className="rounded-xl border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-semibold text-vk-error dark:bg-red-950/40">
              {profileError}
            </p>
          )}
          {profileMsg && (
            <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-400">
              {profileMsg}
            </p>
          )}
          <button
            type="submit"
            disabled={savingProfile}
            className="h-12 rounded-[10px] bg-vk-violet px-5 text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover disabled:opacity-50"
          >
            {savingProfile ? "Saving…" : "Save profile"}
          </button>
        </form>
      </section>

      {/* Notification preferences (stored on this device) */}
      <section className="rounded-xl bg-white p-7 shadow-vk-card dark:bg-vk-dark-card">
        <h2 className="text-lg font-semibold text-vk-text dark:text-vk-dark-text">
          Notifications
        </h2>
        <p className="mt-1 text-sm font-medium text-vk-text-alt">
          These preferences live on this device, in your browser.
        </p>
        <div className="mt-5 space-y-3">
          {(
            [
              { key: "newFollowers", label: "New followers" },
              { key: "messages", label: "Direct messages" },
              { key: "reactions", label: "Reactions and comments on my posts" },
            ] as const
          ).map((row) => (
            <label
              key={row.key}
              className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-vk-border px-4 py-3 dark:border-vk-dark-border"
            >
              <span className="text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                {row.label}
              </span>
              <input
                type="checkbox"
                checked={prefs[row.key]}
                onChange={() => togglePref(row.key)}
                className="h-5 w-5 accent-[#615dfa]"
                aria-label={row.label}
              />
            </label>
          ))}
        </div>
        {prefsSaved && (
          <p role="status" className="mt-3 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
            Preferences saved on this device.
          </p>
        )}
      </section>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  maxLength,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  maxLength?: number;
  placeholder?: string;
}) {
  return (
    <div>
      <label className="mb-1.5 block text-sm font-semibold text-vk-text dark:text-vk-dark-text">
        {label}
      </label>
      <input
        type="text"
        value={value}
        maxLength={maxLength}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={INPUT_CLS}
      />
    </div>
  );
}
