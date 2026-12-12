"use client";

// New Message sheet (Telegram pattern): New Group / New Channel,
// Suggested AI chats, and contacts sorted by last seen, with search
// across contacts + people. Full-screen on mobile, centered panel on
// desktop. Real-account only for anything that creates a conversation;
// in demo mode the sheet opens with an honest note, the AI rows
// labelled as needing a real account, and the demo people list —
// nothing is ever faked as created.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { assetUrl } from "../lib/asset";
import { DEMO_USERS } from "../lib/demo-data";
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
import { IconCheck, IconFriends, IconSearch, IconX } from "./icons";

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
}

const AI_SUGGESTIONS: AiSuggestion[] = [
  { username: "claude", name: "Claude", logo: "/ai/claude.svg" },
  { username: "chatgpt", name: "ChatGPT", logo: "/ai/chatgpt.svg" },
  { username: "deepseek", name: "DeepSeek", disc: "#4d6bfe", initial: "D" },
  { username: "gemini", name: "Gemini", disc: "#1b7fdb", initial: "G" },
  { username: "grok", name: "Grok", disc: "#17171c", initial: "G" },
];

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
        className={`${size} shrink-0 rounded-full object-cover`}
      />
    );
  }
  const initial = ((user.display_name ?? "").trim() || user.username).charAt(0).toUpperCase();
  return (
    <span
      aria-hidden="true"
      className={`${size} flex shrink-0 items-center justify-center rounded-full bg-vk-violet-soft font-semibold text-vk-violet dark:bg-vk-dark-alt`}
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
        <img src={assetUrl(ai.logo)} alt="" className="h-7 w-7 object-contain" />
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-lg font-bold text-white"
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
  const searchSeq = useRef(0);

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
          if (searchSeq.current === seq) setResults(users);
        })
        .catch((err) => {
          if (searchSeq.current === seq) {
            setResults([]);
            setSearchError(errorText(err));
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
      onCreated(res.conversation_id);
    } catch (err) {
      setError(errorText(err));
      setCreating(false);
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
          className="dx-icon-btn flex h-10 w-10 items-center justify-center rounded-full bg-vk-card text-vk-text shadow-vk-card dark:bg-vk-dark-card dark:text-vk-dark-text"
        >
          <IconArrowLeft />
        </button>
        <h2 className="flex-1 text-center text-[17px] font-semibold text-vk-text dark:text-vk-dark-text">
          {isGroup ? "New Group" : "New Channel"}
        </h2>
        <span className="h-10 w-10" aria-hidden="true" />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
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
            Only admins can post in a channel. Members can read and react.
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
                className="dx-chip flex items-center gap-1.5 rounded-full bg-vk-violet-soft py-1 pl-1 pr-2.5 text-[13px] font-medium text-vk-violet dark:bg-vk-dark-alt"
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
            <p role="alert" className="px-4 py-3 text-sm text-vk-error">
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
                  <span className="block truncate text-[15px] font-medium text-vk-text dark:text-vk-dark-text">
                    {u.display_name || u.username}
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
          <p role="alert" aria-live="assertive" className="px-1 pb-2.5 text-sm font-medium text-vk-error">
            {error}
          </p>
        )}
        <button
          type="button"
          onClick={create}
          disabled={creating || !title.trim()}
          className="dx-press w-full rounded-xl bg-vk-violet py-3 text-[15px] font-semibold text-white transition-opacity disabled:opacity-50"
        >
          {creating
            ? "Creating…"
            : isGroup
              ? "Create group"
              : "Create channel"}
        </button>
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

  // Escape closes; body scroll locks while the sheet is up.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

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
            setPeople(users);
            setPeopleState("done");
          }
        })
        .catch((err) => {
          if (peopleSeq.current === seq) {
            setPeople([]);
            setPeopleState("done");
            setError(errorText(err));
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
  const demoPeople = DEMO_USERS.filter((u) => u.username !== "marina").filter(
    (u) =>
      !q ||
      u.username.toLowerCase().includes(q) ||
      (u.display_name ?? "").toLowerCase().includes(q),
  );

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
        aria-label="Close"
        onClick={onClose}
        className="dx-fade-in absolute inset-0 bg-black/45"
      />
      <div className="dx-sheet-up relative flex h-full w-full flex-col bg-vk-bg dark:bg-vk-dark-bg sm:h-auto sm:max-h-[86dvh] sm:max-w-[520px] sm:rounded-3xl sm:shadow-vk-over sm:dark:shadow-vk-over-dark">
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
                className="dx-icon-btn flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-vk-card text-vk-text shadow-vk-card dark:bg-vk-dark-card dark:text-vk-dark-text"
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
                className="dx-icon-btn flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-vk-card text-vk-text shadow-vk-card dark:bg-vk-dark-card dark:text-vk-dark-text"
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

            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
              {!real && (
                <p className="mt-3 rounded-2xl bg-vk-violet-soft px-4 py-3 text-sm leading-relaxed text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text">
                  Groups, channels and AI chats need a real account —
                  log in to create them. The people below are demo
                  profiles.
                </p>
              )}

              {error && (
                <p role="alert" className="px-1 pt-3 text-sm text-vk-error">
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
                          : real
                            ? `@${ai.username} · AI chat · replies not connected yet`
                            : `@${ai.username} · AI chat · needs a real account`}
                      </span>
                    </span>
                  </button>
                ))}
              </div>

              {/* Contacts / demo people */}
              <p className={sectionLabelClass}>{real ? "Contacts" : "Demo people"}</p>
              <div className={cardClass}>
                {!real &&
                  demoPeople.map((u, i) => (
                    <div
                      key={u.id}
                      className={`${rowClass} cursor-default`}
                      style={{ animationDelay: `${Math.min(i, 8) * 30}ms` }}
                    >
                      <PersonAvatar user={u} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-medium text-vk-text dark:text-vk-dark-text">
                          {u.display_name}
                        </span>
                        <span className="block truncate text-[13px] text-vk-text-alt2 dark:text-vk-dark-muted2">
                          @{u.username} · demo profile
                        </span>
                      </span>
                    </div>
                  ))}
                {!real && demoPeople.length === 0 && (
                  <p className="px-4 py-3 text-sm text-vk-text-alt2 dark:text-vk-dark-muted2">
                    No demo people match “{query.trim()}”.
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
                          {c.is_bot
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
