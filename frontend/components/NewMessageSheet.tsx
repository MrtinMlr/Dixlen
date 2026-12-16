"use client";

// New Message sheet (Telegram pattern): New Group / New Channel,
// Suggested AI chats, and contacts sorted by last seen, with search
// across contacts + people. Full-screen on mobile, centered panel on
// desktop. Real-account only: signed out, the sheet shows an honest
// note and the AI rows labelled as needing an account. No sample
// people are ever listed.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { assetUrl } from "../lib/asset";
import {
  SocialApiError,
  createChannel,
  createDm,
  createGroup,
  hasRealSession,
  listContacts,
  searchUsers,
  type Contact,
  type SocialUser,
} from "../lib/social-api";
import {
  RealApiError,
  uploadConversationAvatar,
} from "../lib/real-api";
import { useOverlayFocus } from "../lib/use-overlay-focus";
import {
  IconCamera,
  IconCheck,
  IconFriends,
  IconSearch,
  IconX,
} from "./icons";

// --- AI suggestions ---------------------------------------------------
// Claude and ChatGPT have real brand assets in the repo
// (public/ai/*.svg, already used by the chat list); the rest get an
// original initial-letter disc in a brand-ish colour. No hotlinked
// logos, no logo artwork redrawn from memory.

interface AiSuggestion {
  username: string;
  name: string;
  /** Repo asset path, when one exists. */
  logo?: string;
  /** Initial-letter disc colour when there is no asset. */
  disc?: string;
  initial?: string;
  /** Tool bots do real work on-device; never "not connected". */
  tagline?: string;
}

const AI_SUGGESTIONS: AiSuggestion[] = [
  // Gif first: it actually works today (video -> GIF on-device,
  // lib/gif-bot.ts), ahead of the AI chats still waiting on keys.
  {
    username: "gif",
    name: "Gif",
    disc: "#9333ea",
    initial: "GIF",
    tagline: "Send a video, get a GIF",
  },
  { username: "claude", name: "Claude", logo: "/ai/claude.svg" },
  { username: "chatgpt", name: "ChatGPT", logo: "/ai/chatgpt.svg" },
  { username: "deepseek", name: "DeepSeek", disc: "#4d6bfe", initial: "D" },
  { username: "gemini", name: "Gemini", disc: "#1b7fdb", initial: "G" },
  { username: "grok", name: "Grok", disc: "#3f3f46", initial: "G" },
];

/**
 * Bots matching a member/people search. searchUsers() deliberately
 * filters is_bot out, so searching "claude" in the member picker
 * found nobody even though bots are real accounts that can be added
 * to a group. Merge the known AI accounts back in locally (matched
 * on username/name), deduped against the server results.
 */
function botMatches(query: string, existing: SocialUser[]): SocialUser[] {
  const q = query.trim().toLowerCase().replace(/^@/, "");
  if (!q) return [];
  const have = new Set(existing.map((u) => u.username.toLowerCase()));
  return AI_SUGGESTIONS.filter(
    (ai) =>
      !have.has(ai.username) &&
      (ai.username.includes(q) ||
        ai.name.toLowerCase().includes(q) ||
        (ai.tagline?.toLowerCase().includes(q) ?? false)),
  ).map((ai) => ({
    id: `bot-${ai.username}`,
    username: ai.username,
    display_name: ai.name,
    avatar_url: ai.logo ? assetUrl(ai.logo) : null,
    is_bot: true,
  }));
}

// --- Inline icons (24px, stroke 1.8 family; not in icons.tsx yet) -----

function IconArrowLeft({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M20 12H4.5" />
      <path d="m10.5 5.5-6 6.5 6 6.5" />
    </svg>
  );
}

function IconMegaphone({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M3.5 10.5v3a1.5 1.5 0 0 0 1.5 1.5h2l11 5.5V3.5L7 9H5a1.5 1.5 0 0 0-1.5 1.5z" />
      <path d="M7 15v3.2A1.8 1.8 0 0 0 8.8 20h.4a1.8 1.8 0 0 0 1.8-1.8V16.4" />
    </svg>
  );
}

// --- Last seen ----------------------------------------------------------
// last_active_at is their last sent message to me (the backend has no
// global presence), so the label stays a plain "last seen" relative
// time with Telegram-style thresholds.

export function lastSeenLabel(ts: number | null, now = Date.now()): string {
  if (!ts) return "last seen a long time ago";
  const diff = now - ts;
  if (diff < 60_000) return "last seen just now";
  if (diff < 5 * 60_000) return "last seen recently";
  const d = new Date(ts);
  const today = new Date(now);
  const sameDay =
    d.getFullYear() === today.getFullYear() &&
    d.getMonth() === today.getMonth() &&
    d.getDate() === today.getDate();
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (sameDay) return `last seen today at ${time}`;
  const yesterday = new Date(now - 86_400_000);
  const wasYesterday =
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate();
  if (wasYesterday) return `last seen yesterday at ${time}`;
  if (diff < 7 * 86_400_000) {
    return `last seen ${d.toLocaleDateString([], { weekday: "short" })} at ${time}`;
  }
  if (diff < 30 * 86_400_000) {
    return `last seen ${d.toLocaleDateString([], { month: "short", day: "numeric" })}`;
  }
  return "last seen a long time ago";
}

// --- Small pieces -------------------------------------------------------

function PersonAvatar({
  user,
  size = "h-12 w-12 text-base",
}: {
  user: { username: string; display_name: string | null; avatar_url: string | null };
  size?: string;
}) {
  if (user.avatar_url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- remote/user avatar, unoptimized by design
      <img
        src={assetUrl(user.avatar_url)}
        alt=""
        aria-hidden="true"
        className={`${size} shrink-0 rounded-full object-cover`}
      />
    );
  }
  const initial = ((user.display_name ?? "").trim() || user.username).charAt(0).toUpperCase();
  return (
    <span
      aria-hidden="true"
      className={`${size} flex shrink-0 items-center justify-center rounded-full bg-vk-violet-soft font-semibold text-vk-violet-ink dark:text-vk-violet-light dark:bg-vk-dark-alt`}
    >
      {initial}
    </span>
  );
}

function AiAvatar({ ai }: { ai: AiSuggestion }) {
  if (ai.logo) {
    return (
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white ring-1 ring-vk-border dark:ring-vk-dark-border">
        {/* eslint-disable-next-line @next/next/no-img-element -- repo brand asset via assetUrl */}
        <img src={assetUrl(ai.logo)} alt="" aria-hidden="true" className="h-7 w-7 object-contain" />
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full font-bold text-white ${
        ai.username === "grok" ? "ring-1 ring-black/10 dark:ring-white/25" : ""
      } ${(ai.initial?.length ?? 1) > 1 ? "text-[13px] tracking-wide" : "text-lg"}`}
      style={{ backgroundColor: ai.disc }}
    >
      {ai.initial}
    </span>
  );
}

const rowClass =
  "dx-row-in flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-vk-highlight disabled:opacity-60 dark:hover:bg-vk-dark-alt";
const cardClass =
  "overflow-hidden rounded-2xl bg-vk-card shadow-vk-card dark:bg-vk-dark-card";
const sectionLabelClass =
  "px-4 pb-1.5 pt-5 text-[13px] font-semibold uppercase tracking-wide text-vk-text-alt2 dark:text-vk-dark-muted2";
// Shared dx-input primitive (dark-aware via .dark .dx-input in
// globals.css) instead of ad-hoc utilities: the member-search field
// rendered white in dark theme, helped by Chrome autofill painting
// its own light background over a "username" field. color-scheme
// keeps native chrome (caret, autofill) in the active theme, and
// every sheet input sets autoComplete="off" + a non-credential name.
const inputClass =
  "dx-input appearance-none [color-scheme:light] dark:[color-scheme:dark]";

function errorText(err: unknown): string {
  if (err instanceof SocialApiError) {
    if (err.missing.length > 0) {
      return `${err.message} Not found: ${err.missing.map((m) => `@${m}`).join(", ")}`;
    }
    return err.message;
  }
  return "Something went wrong. Try again.";
}

// --- Create group / channel --------------------------------------------

function CreateFlow({
  kind,
  onBack,
  onCreated,
}: {
  kind: "group" | "channel";
  onBack: () => void;
  onCreated: (conversationId: string) => void;
}) {
  const [title, setTitle] = useState("");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SocialUser[]>([]);
  const [selected, setSelected] = useState<SocialUser[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Optional group/channel photo: picked + previewed here, uploaded
  // via PATCH /conversations/:id/avatar right after creation.
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  // Set when the conversation exists but its photo upload failed, so
  // the user can retry the photo or just open the chat.
  const [createdId, setCreatedId] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const searchSeq = useRef(0);

  useEffect(() => {
    return () => {
      if (photoPreview) URL.revokeObjectURL(photoPreview);
    };
  }, [photoPreview]);

  const choosePhoto = (chosen: File | undefined) => {
    if (!chosen) return;
    if (!chosen.type.startsWith("image/")) {
      setError("Choose an image file for the photo.");
      return;
    }
    setError(null);
    setPhoto(chosen);
    setPhotoPreview(URL.createObjectURL(chosen));
  };

  const clearPhoto = () => {
    setPhoto(null);
    setPhotoPreview(null);
    if (photoInputRef.current) photoInputRef.current.value = "";
  };

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    setSearchError(null);
    const seq = ++searchSeq.current;
    const timer = window.setTimeout(() => {
      searchUsers(q)
        .then((users) => {
          if (searchSeq.current === seq) {
            setResults([...botMatches(q, users), ...users]);
          }
        })
        .catch((err) => {
          if (searchSeq.current === seq) {
            const bots = botMatches(q, []);
            setResults(bots);
            if (bots.length === 0) setSearchError(errorText(err));
          }
        })
        .finally(() => {
          if (searchSeq.current === seq) setSearching(false);
        });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  const toggle = (user: SocialUser) =>
    setSelected((prev) =>
      prev.some((u) => u.username === user.username)
        ? prev.filter((u) => u.username !== user.username)
        : [...prev, user],
    );

  const create = async () => {
    if (creating) return;
    const name = title.trim();
    if (!name) {
      setError(kind === "group" ? "Give the group a name first." : "Give the channel a name first.");
      return;
    }
    if (name.length > 80) {
      setError("Title must be 1-80 characters.");
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const usernames = selected.map((u) => u.username);
      const res =
        kind === "group"
          ? await createGroup(name, usernames)
          : await createChannel(name, usernames);
      if (photo) {
        setCreatedId(res.conversation_id);
        setUploadProgress(0);
        try {
          await uploadConversationAvatar(
            res.conversation_id,
            photo,
            setUploadProgress,
          );
        } catch (err) {
          // The chat exists; only the photo failed. Stay here with a
          // retry / open-anyway choice instead of pretending either
          // that creation failed or that the photo saved.
          setUploadProgress(null);
          setCreating(false);
          setError(
            `The ${kind} was created, but the photo could not be uploaded: ${
              err instanceof RealApiError ? err.message : errorText(err)
            }`,
          );
          return;
        }
        setUploadProgress(null);
      }
      onCreated(res.conversation_id);
    } catch (err) {
      setError(errorText(err));
      setCreating(false);
    }
  };

  const retryPhoto = async () => {
    if (!createdId || !photo || creating) return;
    setCreating(true);
    setError(null);
    setUploadProgress(0);
    try {
      await uploadConversationAvatar(createdId, photo, setUploadProgress);
      setUploadProgress(null);
      onCreated(createdId);
    } catch (err) {
      setUploadProgress(null);
      setCreating(false);
      setError(
        `The photo still could not be uploaded: ${
          err instanceof RealApiError ? err.message : errorText(err)
        }`,
      );
    }
  };

  const isGroup = kind === "group";

  return (
    <div className="dx-fade-in flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 px-3 pb-2 pt-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="dx-icon-btn dx-hit flex h-10 w-10 items-center justify-center rounded-full bg-vk-card text-vk-text shadow-vk-card dark:bg-vk-dark-card dark:text-vk-dark-text"
        >
          <IconArrowLeft />
        </button>
        <h2 className="flex-1 text-center text-[17px] font-semibold text-vk-text dark:text-vk-dark-text">
          {isGroup ? "New Group" : "New Channel"}
        </h2>
        <span className="h-10 w-10" aria-hidden="true" />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        {/* Optional photo, Telegram-style: tap the circle to pick. */}
        <div className="flex flex-col items-center pb-1 pt-2">
          <input
            ref={photoInputRef}
            type="file"
            accept="image/*"
            className="sr-only"
            aria-label={`Choose a ${kind} photo`}
            onChange={(e) => choosePhoto(e.target.files?.[0])}
          />
          <button
            type="button"
            onClick={() => photoInputRef.current?.click()}
            disabled={creating}
            aria-label={photo ? `Change ${kind} photo` : `Add a ${kind} photo (optional)`}
            className="relative rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet disabled:opacity-60"
          >
            {photoPreview ? (
              <img
                src={photoPreview}
                alt=""
                aria-hidden="true"
                className="h-[72px] w-[72px] rounded-full object-cover"
              />
            ) : (
              <span
                aria-hidden="true"
                className="flex h-[72px] w-[72px] items-center justify-center rounded-full bg-vk-violet text-2xl font-bold text-white"
              >
                {(title.trim() || "?").charAt(0).toUpperCase()}
              </span>
            )}
            <span className="absolute -bottom-0.5 -right-0.5 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-vk-violet text-white dark:border-vk-dark-bg">
              <IconCamera className="h-3.5 w-3.5" />
            </span>
          </button>
          <span className="pt-2 text-[13px] font-medium text-vk-text-alt2 dark:text-vk-dark-muted2">
            {photo ? "Photo ready" : "Add a photo (optional)"}
          </span>
          {photo && !creating && (
            <button
              type="button"
              onClick={clearPhoto}
              className="flex min-h-11 items-center px-2 text-[13px] font-semibold text-vk-violet-ink dark:text-vk-violet-light hover:underline"
            >
              Remove photo
            </button>
          )}
        </div>

        <label className="sr-only" htmlFor="nm-title">
          {isGroup ? "Group name" : "Channel name"}
        </label>
        <input
          id="nm-title"
          name="dixlen-conversation-title"
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={80}
          placeholder={isGroup ? "Group name" : "Channel name"}
          className={`${inputClass} mt-2`}
          autoComplete="off"
          autoCorrect="off"
          autoFocus
        />
        {!isGroup && (
          <p className="px-1 pt-2 text-[13px] text-vk-text-alt2 dark:text-vk-dark-muted2">
            Only admins can post in a channel. Subscribers can read and react.
          </p>
        )}

        <p className={sectionLabelClass}>
          Add {isGroup ? "members" : "subscribers"}
          {selected.length > 0 ? ` · ${selected.length} selected` : ""}
        </p>

        {selected.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pb-3">
            {selected.map((u) => (
              <button
                key={u.username}
                type="button"
                onClick={() => toggle(u)}
                aria-label={`Remove @${u.username}`}
                className="dx-chip flex items-center gap-1.5 rounded-full bg-vk-violet-soft py-1 pl-1 pr-2.5 text-[13px] font-medium text-vk-violet-ink dark:text-vk-violet-light dark:bg-vk-dark-alt"
              >
                <PersonAvatar user={u} size="h-5 w-5 text-[10px]" />
                {u.display_name || `@${u.username}`}
                <IconX className="h-3.5 w-3.5" />
              </button>
            ))}
          </div>
        )}

        <label className="sr-only" htmlFor="nm-member-search">
          Search by username
        </label>
        <input
          id="nm-member-search"
          name="dixlen-member-picker"
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by username"
          className={inputClass}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
        />

        <div className={`${cardClass} mt-3`}>
          {searching && (
            <p className="px-4 py-3 text-sm text-vk-text-alt2 dark:text-vk-dark-muted2">
              Searching…
            </p>
          )}
          {!searching && searchError && (
            <p role="alert" className="px-4 py-3 text-sm text-vk-error dark:text-vk-error-light">
              Search failed: {searchError}
            </p>
          )}
          {!searching && !searchError && query.trim() && results.length === 0 && (
            <p className="px-4 py-3 text-sm text-vk-text-alt2 dark:text-vk-dark-muted2">
              No one found for “{query.trim()}”.
            </p>
          )}
          {!searching && !query.trim() && (
            <p className="px-4 py-3 text-sm text-vk-text-alt2 dark:text-vk-dark-muted2">
              You can create it empty and add people later, or search by
              username to add them now.
            </p>
          )}
          {results.map((u, i) => {
            const isSelected = selected.some((s) => s.username === u.username);
            return (
              <button
                key={u.id}
                type="button"
                onClick={() => toggle(u)}
                aria-pressed={isSelected}
                className={rowClass}
                style={{ animationDelay: `${Math.min(i, 8) * 30}ms` }}
              >
                <PersonAvatar user={u} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 truncate text-[15px] font-medium text-vk-text dark:text-vk-dark-text">
                    <span className="min-w-0 truncate">{u.display_name || u.username}</span>
                    {u.is_bot && (
                      <span className="shrink-0 rounded-full bg-vk-violet-soft px-1.5 py-0.5 text-[10px] font-bold text-vk-violet-ink dark:bg-vk-dark-alt dark:text-vk-cyan-light">
                        BOT
                      </span>
                    )}
                  </span>
                  <span className="block truncate text-[13px] text-vk-text-alt2 dark:text-vk-dark-muted2">
                    @{u.username}
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${
                    isSelected
                      ? "border-vk-violet bg-vk-violet text-white"
                      : "border-vk-border text-transparent dark:border-vk-dark-border"
                  }`}
                >
                  <IconCheck className="h-3.5 w-3.5" />
                </span>
              </button>
            );
          })}
        </div>

      </div>

      {/* Error lives in the footer, always on screen: inside the
          scroll area it could sit below the fold (or under the FAB),
          making a failed create look like a silent no-op. */}
      <div className="border-t border-vk-divider px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 dark:border-vk-dark-border">
        {error && (
          <p role="alert" aria-live="assertive" className="px-1 pb-2.5 text-sm font-medium text-vk-error dark:text-vk-error-light">
            {error}
          </p>
        )}
        {uploadProgress !== null && (
          <div className="px-1 pb-2.5" role="status" aria-label="Uploading photo">
            <div className="h-2 overflow-hidden rounded-full bg-vk-highlight dark:bg-vk-dark-alt">
              <div
                className="h-full rounded-full bg-vk-violet transition-[width] duration-150"
                style={{ width: `${Math.round(uploadProgress * 100)}%` }}
              />
            </div>
            <p className="pt-1.5 text-[13px] font-medium text-vk-text-alt2 dark:text-vk-dark-muted2">
              Uploading photo… {Math.round(uploadProgress * 100)}%
            </p>
          </div>
        )}
        {createdId && error ? (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void retryPhoto()}
              disabled={creating}
              className="dx-press flex-1 rounded-xl bg-vk-violet py-3 text-[15px] font-semibold text-white transition-opacity disabled:opacity-50"
            >
              Retry photo
            </button>
            <button
              type="button"
              onClick={() => onCreated(createdId)}
              disabled={creating}
              className="dx-press flex-1 rounded-xl bg-vk-highlight py-3 text-[15px] font-semibold text-vk-text transition-opacity disabled:opacity-50 dark:bg-vk-dark-alt dark:text-vk-dark-text"
            >
              {isGroup ? "Open group" : "Open channel"}
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={create}
            disabled={creating || !title.trim()}
            className="dx-press w-full rounded-xl bg-vk-violet py-3 text-[15px] font-semibold text-white transition-opacity disabled:opacity-50"
          >
            {creating
              ? uploadProgress !== null
                ? "Uploading photo…"
                : "Creating…"
              : isGroup
                ? "Create group"
                : "Create channel"}
          </button>
        )}
      </div>
    </div>
  );
}

// --- Sheet ---------------------------------------------------------------

type View = "main" | "group" | "channel";

export function NewMessageSheet({
  open,
  onClose,
  onOpenConversation,
}: {
  open: boolean;
  onClose: () => void;
  onOpenConversation: (id: string) => void;
}) {
  const [view, setView] = useState<View>("main");
  const [real, setReal] = useState(false);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [contactsState, setContactsState] = useState<"idle" | "loading" | "error" | "done">("idle");
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<SocialUser[]>([]);
  const [peopleState, setPeopleState] = useState<"idle" | "loading" | "done">("idle");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const peopleSeq = useRef(0);

  // Fresh state on every open; contacts refetch so last-seen is current.
  useEffect(() => {
    if (!open) return;
    setView("main");
    setSearchOpen(false);
    setQuery("");
    setPeople([]);
    setError(null);
    setBusy(null);
    const isReal = hasRealSession();
    setReal(isReal);
    if (!isReal) {
      setContacts([]);
      setContactsState("idle");
      return;
    }
    setContactsState("loading");
    let cancelled = false;
    listContacts()
      .then((list) => {
        if (cancelled) return;
        setContacts(list);
        setContactsState("done");
      })
      .catch((err) => {
        if (cancelled) return;
        setContactsState("error");
        setError(errorText(err));
      });
    return () => {
      cancelled = true;
    };
  }, [open ]);

  // Focus in on open, Tab trapped, Escape closes, focus returns
  // to the compose button; body scroll locks while the sheet is up.
  const panelRef = useOverlayFocus(open, onClose, { focusKey: view });
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus();
  }, [searchOpen]);

  // People search (debounced) alongside the local contacts filter.
  useEffect(() => {
    const q = query.trim();
    if (!real || !q) {
      setPeople([]);
      setPeopleState("idle");
      return;
    }
    setPeopleState("loading");
    const seq = ++peopleSeq.current;
    const timer = window.setTimeout(() => {
      searchUsers(q)
        .then((users) => {
          if (peopleSeq.current === seq) {
            setPeople([...botMatches(q, users), ...users]);
            setPeopleState("done");
          }
        })
        .catch((err) => {
          if (peopleSeq.current === seq) {
            const bots = botMatches(q, []);
            setPeople(bots);
            setPeopleState("done");
            if (bots.length === 0) setError(errorText(err));
          }
        });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query, real]);

  const openConversation = useCallback(
    (id: string) => {
      onOpenConversation(id);
      onClose();
    },
    [onOpenConversation, onClose],
  );

  const startDm = useCallback(
    async (username: string) => {
      if (busy) return;
      setBusy(username);
      setError(null);
      try {
        openConversation(await createDm(username));
      } catch (err) {
        setError(errorText(err));
        setBusy(null);
      }
    },
    [busy, openConversation],
  );

  const sortedContacts = useMemo(
    () =>
      [...contacts].sort(
        (a, b) =>
          (b.last_active_at ?? b.last_message_at ?? 0) -
          (a.last_active_at ?? a.last_message_at ?? 0),
      ),
    [contacts],
  );

  const q = query.trim().toLowerCase();
  const visibleContacts = q
    ? sortedContacts.filter(
        (c) =>
          c.username.toLowerCase().includes(q) ||
          c.display_name.toLowerCase().includes(q),
      )
    : sortedContacts;
  // People results that aren't already shown as contacts.
  const contactUsernames = new Set(sortedContacts.map((c) => c.username));
  const visiblePeople = people.filter((u) => !contactUsernames.has(u.username));
  if (!open) return null;

  return (
    // z-[90]: above the mobile bottom nav (z-[80]) and the compose
    // FAB (z-[85]). At z-50 both floated over the sheet and the nav
    // covered the Create group/channel footer button on mobile,
    // making creation look broken; the FAB was visible in Martin's
    // screenshot sitting on top of the sheet.
    <div
      className="fixed inset-0 z-[90] flex items-stretch justify-center sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="New Message"
    >
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        onClick={onClose}
        className="dx-fade-in absolute inset-0 bg-black/45"
      />
      <div ref={panelRef} tabIndex={-1} className="dx-sheet-up relative flex h-full w-full flex-col outline-none bg-vk-bg dark:bg-vk-dark-bg sm:h-auto sm:max-h-[86dvh] sm:max-w-[520px] sm:rounded-3xl sm:shadow-vk-over sm:dark:shadow-vk-over-dark">
        {view !== "main" ? (
          <CreateFlow
            kind={view}
            onBack={() => setView("main")}
            onCreated={openConversation}
          />
        ) : (
          <>
            {/* Header: back circle, centered title, search toggle */}
            <div className="flex items-center gap-2 px-3 pb-1 pt-3">
              <button
                type="button"
                onClick={onClose}
                aria-label="Back"
                className="dx-icon-btn dx-hit flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-vk-card text-vk-text shadow-vk-card dark:bg-vk-dark-card dark:text-vk-dark-text"
              >
                <IconArrowLeft />
              </button>
              <h2 className="flex-1 text-center text-[17px] font-semibold text-vk-text dark:text-vk-dark-text">
                New Message
              </h2>
              <button
                type="button"
                onClick={() => {
                  setSearchOpen((v) => !v);
                  if (searchOpen) setQuery("");
                }}
                aria-label={searchOpen ? "Close search" : "Search"}
                aria-expanded={searchOpen}
                className="dx-icon-btn dx-hit flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-vk-card text-vk-text shadow-vk-card dark:bg-vk-dark-card dark:text-vk-dark-text"
              >
                {searchOpen ? <IconX /> : <IconSearch />}
              </button>
            </div>

            {searchOpen && (
              <div className="dx-fade-in px-4 pb-1 pt-2">
                <label className="sr-only" htmlFor="nm-search">
                  Search contacts and people
                </label>
                <input
                  id="nm-search"
                  name="dixlen-people-picker"
                  type="text"
                  ref={searchInputRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search contacts and people"
                  className={inputClass}
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                />
              </div>
            )}

            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
              {!real && (
                <p className="mt-3 rounded-2xl bg-vk-violet-soft px-4 py-3 text-sm leading-relaxed text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text">
                  Groups, channels and AI chats need an account —
                  log in to create them.
                </p>
              )}

              {error && (
                <p role="alert" className="px-1 pt-3 text-sm text-vk-error dark:text-vk-error-light">
                  {error}
                </p>
              )}

              {/* New Group / New Channel */}
              <div className={`${cardClass} mt-3`}>
                <button
                  type="button"
                  disabled={!real}
                  onClick={() => setView("group")}
                  className={rowClass}
                  style={{ animationDelay: "0ms" }}
                >
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#2f7cf6] text-white">
                    <IconFriends className="h-6 w-6" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-medium text-vk-text dark:text-vk-dark-text">
                      New Group
                    </span>
                    {!real && (
                      <span className="block text-[13px] text-vk-text-alt2 dark:text-vk-dark-muted2">
                        Needs a real account
                      </span>
                    )}
                  </span>
                </button>
                <div className="ml-[72px] border-t border-vk-divider dark:border-vk-dark-border" />
                <button
                  type="button"
                  disabled={!real}
                  onClick={() => setView("channel")}
                  className={rowClass}
                  style={{ animationDelay: "40ms" }}
                >
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#1a9e4b] text-white">
                    <IconMegaphone className="h-6 w-6" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-medium text-vk-text dark:text-vk-dark-text">
                      New Channel
                    </span>
                    <span className="block text-[13px] text-vk-text-alt2 dark:text-vk-dark-muted2">
                      {real ? "Only admins can post" : "Needs a real account"}
                    </span>
                  </span>
                </button>
              </div>

              {/* Suggested AI */}
              <p className={sectionLabelClass}>Suggested</p>
              <div className={cardClass}>
                {AI_SUGGESTIONS.map((ai, i) => (
                  <button
                    key={ai.username}
                    type="button"
                    disabled={!real || busy !== null}
                    onClick={() => startDm(ai.username)}
                    className={rowClass}
                    style={{ animationDelay: `${80 + i * 40}ms` }}
                  >
                    <AiAvatar ai={ai} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium text-vk-text dark:text-vk-dark-text">
                        {ai.name}
                      </span>
                      <span className="block truncate text-[13px] text-vk-text-alt2 dark:text-vk-dark-muted2">
                        {busy === ai.username
                          ? "Opening…"
                          : ai.tagline
                            ? `@${ai.username} · ${ai.tagline}${real ? "" : " · needs a real account"}`
                            : real
                              ? `@${ai.username} · AI chat · replies not connected yet`
                              : `@${ai.username} · AI chat · needs a real account`}
                      </span>
                    </span>
                  </button>
                ))}
              </div>

              {/* Contacts */}
              <p className={sectionLabelClass}>Contacts</p>
              <div className={cardClass}>
                {!real && (
                  <p className="px-4 py-3 text-sm text-vk-text-alt2 dark:text-vk-dark-muted2">
                    Log in to message real people.
                  </p>
                )}
                {real && contactsState === "loading" && (
                  <div className="space-y-3 px-4 py-4" aria-label="Loading contacts">
                    {[0, 1, 2].map((i) => (
                      <div key={i} className="flex items-center gap-3">
                        <span className="dx-skeleton h-12 w-12 rounded-full" />
                        <span className="flex-1 space-y-2">
                          <span className="dx-skeleton block h-3.5 w-2/5 rounded" />
                          <span className="dx-skeleton block h-3 w-3/5 rounded" />
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                {real && contactsState === "error" && (
                  <p className="px-4 py-3 text-sm text-vk-text-alt2 dark:text-vk-dark-muted2">
                    Contacts could not be loaded.
                  </p>
                )}
                {real &&
                  contactsState === "done" &&
                  visibleContacts.length === 0 &&
                  !q && (
                    <p className="px-4 py-3 text-sm leading-relaxed text-vk-text-alt2 dark:text-vk-dark-muted2">
                      No contacts yet. Search for someone by username to
                      start your first chat.
                    </p>
                  )}
                {real &&
                  visibleContacts.map((c, i) => (
                    <button
                      key={c.id}
                      type="button"
                      disabled={busy !== null}
                      onClick={() => openConversation(c.conversation_id)}
                      className={rowClass}
                      style={{ animationDelay: `${Math.min(i, 8) * 30}ms` }}
                    >
                      <PersonAvatar user={c} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-medium text-vk-text dark:text-vk-dark-text">
                          {c.display_name || c.username}
                        </span>
                        <span className="block truncate text-[13px] text-vk-text-alt2 dark:text-vk-dark-muted2">
                          {c.username === "gif"
                            ? "Send a video, get a GIF"
                            : c.is_bot
                              ? "AI chat · replies not connected yet"
                              : lastSeenLabel(c.last_active_at)}
                        </span>
                      </span>
                    </button>
                  ))}
              </div>

              {/* People search results */}
              {real && q && (
                <>
                  <p className={sectionLabelClass}>People</p>
                  <div className={cardClass}>
                    {peopleState === "loading" && (
                      <p className="px-4 py-3 text-sm text-vk-text-alt2 dark:text-vk-dark-muted2">
                        Searching…
                      </p>
                    )}
                    {peopleState === "done" && visiblePeople.length === 0 && (
                      <p className="px-4 py-3 text-sm text-vk-text-alt2 dark:text-vk-dark-muted2">
                        No new people found for “{query.trim()}”. Search
                        matches usernames.
                      </p>
                    )}
                    {visiblePeople.map((u, i) => (
                      <button
                        key={u.id}
                        type="button"
                        disabled={busy !== null}
                        onClick={() => startDm(u.username)}
                        className={rowClass}
                        style={{ animationDelay: `${Math.min(i, 8) * 30}ms` }}
                      >
                        <PersonAvatar user={u} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-medium text-vk-text dark:text-vk-dark-text">
                            {u.display_name || u.username}
                          </span>
                          <span className="block truncate text-[13px] text-vk-text-alt2 dark:text-vk-dark-muted2">
                            {busy === u.username ? "Opening…" : `@${u.username}`}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
