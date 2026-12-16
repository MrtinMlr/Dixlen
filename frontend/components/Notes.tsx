"use client";

// Notes, Instagram model: one short thought (<=60 chars) above your
// avatar for 24 hours, visible to followers and DM contacts. The
// inbox row sits at the top of Messages; the same bubble rides on
// profiles. Tapping someone else's note opens a reply box that
// starts/continues the DM with the note as context
// (kind:"note_reply"); tapping your own edits or deletes it.

import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { useAuth } from "../lib/auth";
import {
  NOTE_MAX_CHARS,
  RealApiError,
  deleteMyNote,
  listNotes,
  replyToNote,
  setMyNote,
  type RealNote,
} from "../lib/real-api";
import { Avatar } from "./Avatar";
import { useOverlayFocus } from "../lib/use-overlay-focus";
import { IconSend, IconX } from "./icons";

function errorText(err: unknown, fallback: string): string {
  return err instanceof RealApiError ? err.message : fallback;
}

/** Live notes list (mine + following/contacts), refreshed on focus
 *  and whenever a note is set/deleted in this tab. */
function useNotes(enabled: boolean) {
  const [notes, setNotes] = useState<RealNote[]>([]);
  const [loaded, setLoaded] = useState(false);
  const load = useCallback(() => {
    if (!enabled) return;
    listNotes()
      .then((next) => setNotes(next))
      .catch(() => {
        /* offline/older backend: keep whatever we have */
      })
      .finally(() => setLoaded(true));
  }, [enabled]);
  useEffect(() => {
    load();
    window.addEventListener("focus", load);
    window.addEventListener("dixlen:note-changed", load);
    return () => {
      window.removeEventListener("focus", load);
      window.removeEventListener("dixlen:note-changed", load);
    };
  }, [load]);
  return { notes, loaded, reload: load };
}

/** The thought bubble itself, with the little tail dots. */
function NoteBubble({
  text,
  muted = false,
  className = "",
}: {
  text: string;
  muted?: boolean;
  className?: string;
}) {
  return (
    <span
      className={`relative block max-w-full rounded-2xl border border-vk-border bg-white px-2.5 py-1.5 text-center text-xs font-medium leading-4 shadow-sm dark:border-vk-dark-border dark:bg-vk-dark-card ${
        muted
          ? "text-vk-text-alt2 dark:text-vk-dark-muted2"
          : "text-vk-text dark:text-vk-dark-text"
      } ${className}`}
    >
      <span className="line-clamp-3 break-words" dir="auto">
        {text}
      </span>
      <span
        aria-hidden="true"
        className="absolute -bottom-[5px] left-1/2 h-2 w-2 -translate-x-1/2 rounded-full border border-vk-border bg-white dark:border-vk-dark-border dark:bg-vk-dark-card"
      />
      <span
        aria-hidden="true"
        className="absolute -bottom-[10px] left-1/2 h-1 w-1 -translate-x-[2px] rounded-full border border-vk-border bg-white dark:border-vk-dark-border dark:bg-vk-dark-card"
      />
    </span>
  );
}

function NoteSheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const panelRef = useOverlayFocus(true, onClose, { initial: "input" });
  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-black/50 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className="dx-pop w-full max-w-md outline-none rounded-t-[24px] bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-vk-over dark:bg-vk-dark-card sm:rounded-[24px] sm:pb-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center gap-2">
          <h2 className="min-w-0 flex-1 truncate text-base font-bold text-vk-text dark:text-vk-dark-text">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="dx-press flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-vk-text-alt hover:bg-vk-highlight dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
          >
            <IconX className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Set / edit / delete your own note. */
function NoteEditor({
  note,
  onClose,
  onChanged,
}: {
  note: RealNote | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { realUser } = useAuth();
  const [text, setText] = useState(note?.body ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const chars = [...text.trim()].length;

  const save = async () => {
    if (busy || chars === 0 || chars > NOTE_MAX_CHARS) return;
    setBusy(true);
    setError("");
    try {
      await setMyNote(text);
      onChanged();
      onClose();
    } catch (err) {
      setError(errorText(err, "Could not save your note. Try again."));
      setBusy(false);
    }
  };

  const remove = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await deleteMyNote();
      onChanged();
      onClose();
    } catch (err) {
      setError(errorText(err, "Could not delete your note. Try again."));
      setBusy(false);
    }
  };

  return (
    <NoteSheet title={note ? "Edit note" : "New note"} onClose={onClose}>
      <div className="flex flex-col items-center">
        <div className="relative mb-3 mt-1 flex w-full max-w-[240px] justify-center">
          <NoteBubble
            text={text.trim() || "Share a thought…"}
            muted={!text.trim()}
          />
        </div>
        <Avatar
          username={realUser?.username ?? "?"}
          displayName={realUser?.display_name}
          avatarUrl={realUser?.avatar_url}
          size="md"
          ring={false}
        />
        <p className="mt-2 text-sm font-semibold text-vk-text dark:text-vk-dark-text">
          {realUser?.display_name || realUser?.username}
        </p>
      </div>

      <label className="mt-4 block">
        <span className="sr-only">Your note</span>
        <textarea
          value={text}
          autoFocus
          rows={2}
          onChange={(e) => {
            const next = e.target.value.replace(/\n/g, " ");
            // Cap by code points so emoji/Persian count fairly.
            setText([...next].slice(0, NOTE_MAX_CHARS).join(""));
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void save();
            }
          }}
          placeholder="Share a thought…"
          aria-label="Your note"
          className="w-full resize-none rounded-2xl bg-vk-highlight px-4 py-3 text-base text-vk-text outline-none placeholder:text-vk-text-alt2 focus:ring-2 focus:ring-vk-violet dark:bg-vk-dark-alt dark:text-vk-dark-text dark:placeholder:text-vk-dark-muted2"
        />
      </label>
      <div className="mt-1.5 flex items-center justify-between gap-3">
        <p className="text-xs leading-5 text-vk-text-alt dark:text-vk-dark-muted">
          Visible to followers and people you message. Disappears in
          24 hours.
        </p>
        <span
          className={`shrink-0 text-xs font-semibold tabular-nums ${
            chars >= NOTE_MAX_CHARS
              ? "text-vk-error dark:text-vk-error-light"
              : "text-vk-text-alt2 dark:text-vk-dark-muted2"
          }`}
          aria-live="polite"
        >
          {chars}/{NOTE_MAX_CHARS}
        </span>
      </div>

      {error && (
        <p role="alert" className="mt-3 text-sm font-semibold text-vk-error dark:text-vk-error-light">
          {error}
        </p>
      )}

      <div className="mt-4 flex gap-2">
        {note && (
          <button
            type="button"
            onClick={() => void remove()}
            disabled={busy}
            className="dx-btn min-h-11 flex-1 bg-red-50 font-semibold text-vk-error dark:text-vk-error-light hover:bg-red-100 disabled:opacity-50 dark:bg-red-950/40"
          >
            Delete note
          </button>
        )}
        <button
          type="button"
          onClick={() => void save()}
          disabled={busy || chars === 0}
          className="dx-btn dx-btn-primary min-h-11 flex-1 disabled:opacity-50"
        >
          {busy ? "Saving…" : note ? "Save" : "Share"}
        </button>
      </div>
    </NoteSheet>
  );
}

/** Reply to someone else's note; sends into the DM with context. */
function NoteReply({
  note,
  onClose,
}: {
  note: RealNote;
  onClose: () => void;
}) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const name = note.display_name || note.username;

  const send = async () => {
    const reply = text.trim();
    if (busy || !reply) return;
    setBusy(true);
    setError("");
    try {
      const { conversation_id } = await replyToNote(note.username, reply);
      onClose();
      router.push(
        `/messages/thread?id=${encodeURIComponent(conversation_id)}&u=${encodeURIComponent(note.username)}&n=${encodeURIComponent(name)}`,
      );
    } catch (err) {
      setError(errorText(err, "Could not send that reply. Try again."));
      setBusy(false);
    }
  };

  return (
    <NoteSheet title={`Reply to ${name}`} onClose={onClose}>
      <div className="flex flex-col items-center">
        <div className="relative mb-3 mt-1 flex w-full max-w-[260px] justify-center">
          <NoteBubble text={note.body} />
        </div>
        <Avatar
          username={note.username}
          displayName={note.display_name}
          avatarUrl={note.avatar_url}
          isBot={note.is_bot}
          size="md"
          ring={false}
        />
        <p className="mt-2 text-sm font-semibold text-vk-text dark:text-vk-dark-text">
          {name}
        </p>
        <p className="text-xs text-vk-text-alt dark:text-vk-dark-muted">
          @{note.username}
        </p>
      </div>

      <div className="mt-4 flex items-center gap-2">
        <input
          value={text}
          autoFocus
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void send();
          }}
          placeholder={`Reply to ${name}…`}
          aria-label={`Reply to ${name}'s note`}
          className="min-h-11 min-w-0 flex-1 rounded-full bg-vk-highlight px-4 text-base text-vk-text outline-none placeholder:text-vk-text-alt2 focus:ring-2 focus:ring-vk-violet dark:bg-vk-dark-alt dark:text-vk-dark-text dark:placeholder:text-vk-dark-muted2"
        />
        <button
          type="button"
          onClick={() => void send()}
          disabled={busy || !text.trim()}
          aria-label="Send reply"
          className="dx-press flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-vk-violet text-white disabled:opacity-40"
        >
          <IconSend className="h-5 w-5" />
        </button>
      </div>
      <p className="mt-2 text-xs leading-5 text-vk-text-alt dark:text-vk-dark-muted">
        Your reply goes to your direct messages with {name}, with
        this note attached.
      </p>
      {error && (
        <p role="alert" className="mt-3 text-sm font-semibold text-vk-error dark:text-vk-error-light">
          {error}
        </p>
      )}
    </NoteSheet>
  );
}

/**
 * Top-of-inbox notes row: your bubble first (always, so you can
 * share a thought), then active notes from following + contacts.
 */
export function NotesRow() {
  const { realUser } = useAuth();
  const { notes, reload } = useNotes(Boolean(realUser));
  const [editing, setEditing] = useState(false);
  const [replyTo, setReplyTo] = useState<RealNote | null>(null);

  if (!realUser) return null;
  const myNote = notes.find((n) => n.is_own) ?? null;
  const others = notes.filter((n) => !n.is_own);

  const cell = (
    key: string,
    bubble: string,
    muted: boolean,
    username: string,
    displayName: string,
    avatarUrl: string | null,
    isBot: boolean,
    label: string,
    ariaLabel: string,
    onClick: () => void,
  ) => (
    <button
      key={key}
      type="button"
      role="listitem"
      onClick={onClick}
      aria-label={ariaLabel}
      className="flex w-[92px] shrink-0 flex-col items-center rounded-2xl px-1 pb-1 pt-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet"
    >
      <span className="flex min-h-[52px] w-full items-end justify-center pb-2.5">
        <NoteBubble text={bubble} muted={muted} className="min-w-[76px]" />
      </span>
      <Avatar
        username={username}
        displayName={displayName}
        avatarUrl={avatarUrl}
        isBot={isBot}
        size="md"
        ring={false}
      />
      <span className="mt-1.5 w-full truncate text-center text-xs text-vk-text-alt dark:text-vk-dark-muted">
        {label}
      </span>
    </button>
  );

  return (
    <>
      <div
        className="dx-no-scrollbar -mx-1 flex gap-1 overflow-x-auto px-1"
        role="list"
        aria-label="Notes"
      >
        {cell(
          "me",
          myNote?.body ?? "Share a thought",
          !myNote,
          realUser.username,
          realUser.display_name,
          realUser.avatar_url ?? null,
          false,
          "Your note",
          myNote
            ? `Your note: ${myNote.body}. Tap to edit or delete`
            : "Share a thought as a note",
          () => setEditing(true),
        )}
        {others.map((note) =>
          cell(
            note.user_id || note.username,
            note.body,
            false,
            note.username,
            note.display_name,
            note.avatar_url,
            Boolean(note.is_bot),
            note.display_name || note.username,
            `Note from ${note.display_name || note.username}: ${note.body}. Tap to reply`,
            () => setReplyTo(note),
          ),
        )}
      </div>

      {editing && (
        <NoteEditor
          note={myNote}
          onClose={() => setEditing(false)}
          onChanged={reload}
        />
      )}
      {replyTo && (
        <NoteReply note={replyTo} onClose={() => setReplyTo(null)} />
      )}
    </>
  );
}

/**
 * Profile header wrapper: the note bubble floats above the avatar
 * (children). Your own profile always shows the bubble (tap to
 * share/edit/delete); someone else's shows it only while their
 * note is active and visible to you (tap to reply in DM).
 */
export function ProfileNoteWrap({
  username,
  displayName,
  avatarUrl,
  isOwn = false,
  initialNote,
  children,
}: {
  username: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  isOwn?: boolean;
  initialNote?: RealNote | null;
  children: ReactNode;
}) {
  const { realUser } = useAuth();
  const { notes, loaded, reload } = useNotes(Boolean(realUser));
  const [editing, setEditing] = useState(false);
  const [replying, setReplying] = useState(false);

  const fromList = notes.find(
    (n) => n.username.toLowerCase() === username.toLowerCase(),
  );
  const initial =
    initialNote && initialNote.expires_at > Date.now() ? initialNote : null;
  // Once the list has answered it wins (it knows about deletions);
  // before that, the profile bundle's note paints without a flash.
  const note = loaded ? (fromList ?? null) : (fromList ?? initial);
  const showBubble = isOwn || Boolean(note);
  const name = displayName || username;

  const replyNote: RealNote | null = note
    ? {
        ...note,
        username,
        display_name: note.display_name || name,
        avatar_url: note.avatar_url ?? avatarUrl ?? null,
      }
    : null;

  return (
    <div
      className={`relative shrink-0 ${showBubble ? "pt-9" : ""}`}
    >
      {showBubble && (
        <button
          type="button"
          onClick={() => (isOwn ? setEditing(true) : setReplying(true))}
          aria-label={
            isOwn
              ? note
                ? `Your note: ${note.body}. Tap to edit or delete`
                : "Share a thought as a note"
              : `Note from ${name}: ${note?.body}. Tap to reply`
          }
          className="absolute left-1/2 top-0 z-10 w-max max-w-[150px] -translate-x-1/2 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet"
        >
          <NoteBubble
            text={note?.body ?? "Share a thought"}
            muted={!note}
          />
        </button>
      )}
      {children}

      {editing && (
        <NoteEditor
          note={note}
          onClose={() => setEditing(false)}
          onChanged={reload}
        />
      )}
      {replying && replyNote && (
        <NoteReply note={replyNote} onClose={() => setReplying(false)} />
      )}
    </div>
  );
}
