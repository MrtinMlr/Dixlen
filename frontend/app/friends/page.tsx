// Contacts (route /friends kept for old links; audit2 unified the
// relationship labels — Follow on profiles, Contacts for people
// you talk to, no "friends" relation the backend does not have).
// AI bots are not contacts and never list here. No sample people.
"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Avatar } from "../../components/Avatar";
import { PageBanner } from "../../components/PageBanner";
import { botForUsername } from "../../lib/bots";
import { profileHref } from "../../lib/profile-link";
import { peekStaleCache, resilientLoad } from "../../lib/real-api";
import { hasRealSession, listContacts, type Contact } from "../../lib/social-api";

/**
 * Preview text honoring a cleared history: the server's last_body
 * is the source of truth, but if it also sends cleared_at and the
 * newest message predates the clear, the preview must be empty
 * even if a stale payload still carries the old body.
 */
function previewBody(person: Contact): string | null {
  const clearedAt = (person as Contact & { cleared_at?: number | null })
    .cleared_at;
  if (
    typeof clearedAt === "number" &&
    person.last_message_at !== null &&
    person.last_message_at <= clearedAt
  ) {
    return null;
  }
  return person.last_body;
}

export default function FriendsPage() {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);

  const load = useCallback(async (quiet = false) => {
    if (!hasRealSession()) {
      setLoading(false);
      return;
    }
    if (!quiet) setLoading(true);
    try {
      const { data, stale: fromCache } = await resilientLoad(
        "contacts",
        listContacts,
        { storage: "session" },
      );
      setContacts(
        data.filter((c) => !c.is_bot && !botForUsername(c.username)),
      );
      setStale(fromCache);
      setError("");
    } catch {
      // Keep any list already on screen; only a cold failure errors.
      setContacts((prev) => {
        if (prev.length === 0) {
          setError(
            "Could not load your people. Check your connection and try again.",
          );
        } else {
          setStale(true);
        }
        return prev;
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const cached = peekStaleCache<Contact[]>("contacts", {
      storage: "session",
    });
    if (cached) {
      setContacts(
        cached.data.filter((c) => !c.is_bot && !botForUsername(c.username)),
      );
      setLoading(false);
    }
    void load(Boolean(cached));
    // A cleared/deleted chat, or returning to this tab, must not
    // leave the pre-clear preview sitting here: refetch quietly.
    const refresh = () => void load(true);
    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("dixlen:history-cleared", refresh);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("dixlen:history-cleared", refresh);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [load]);

  return (
    <div className="mx-auto max-w-[760px]">
      <PageBanner
        title="Contacts"
        subtitle="People you already talk to. Follow someone from their profile to keep up with their posts."
        action={
          <Link href="/members" className="dx-btn dx-btn-primary">
            Find people
          </Link>
        }
      />

      {stale && contacts.length > 0 && (
        <p
          role="status"
          className="mb-3 rounded-[10px] bg-vk-highlight px-4 py-3 text-sm font-medium text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text"
        >
          Connection hiccup — showing your saved contacts while we retry.
        </p>
      )}

      {error && contacts.length === 0 && (
        <div className="dx-card px-6 py-10 text-center" role="alert">
          <p className="text-sm font-medium text-vk-text-alt dark:text-vk-dark-muted">
            {error}
          </p>
          <button
            type="button"
            onClick={() => void load()}
            className="dx-btn dx-btn-primary mt-4"
          >
            Try again
          </button>
        </div>
      )}

      {loading && contacts.length === 0 && (
        <div className="dx-card animate-pulse px-5 py-5" aria-busy="true">
          <p className="sr-only" role="status">
            Loading your people
          </p>
          <div className="space-y-4" aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-3">
                <span className="h-11 w-11 shrink-0 rounded-full bg-vk-highlight dark:bg-vk-dark-alt" />
                <span className="min-w-0 flex-1 space-y-2">
                  <span className="block h-3.5 w-36 max-w-full rounded bg-vk-highlight dark:bg-vk-dark-alt" />
                  <span className="block h-3 w-24 max-w-full rounded bg-vk-highlight dark:bg-vk-dark-alt" />
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {!error && !loading && contacts.length === 0 && (
        <div className="dx-card px-6 py-12 text-center">
          <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
            No one here yet
          </h2>
          <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            People you message will show up here as contacts. Find someone
            by username to start.
          </p>
          <Link href="/members" className="dx-btn dx-btn-primary mt-5">
            Find people
          </Link>
        </div>
      )}

      {contacts.length > 0 && (
        <div className="dx-card divide-y divide-vk-divider dark:divide-vk-dark-border">
          {contacts.map((person) => {
            const name = person.display_name || person.username;
            return (
              <article
                key={person.username}
                className="flex flex-wrap items-center gap-x-3 gap-y-3 px-4 py-3.5 sm:px-5"
              >
                <Link
                  href={profileHref(person.username)}
                  className="shrink-0"
                  aria-label={name}
                >
                  <Avatar
                    username={person.username}
                    displayName={person.display_name}
                    avatarUrl={person.avatar_url}
                    size="sm"
                    ring={false}
                  />
                </Link>
                <div className="min-w-0 flex-1 basis-40">
                  <h2 title={name} className="truncate text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
                    <Link href={profileHref(person.username)} className="hover:underline">
                      {name}
                    </Link>
                  </h2>
                  <p className="truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                    @{person.username}
                  </p>
                  {previewBody(person) && (
                    <p className="mt-0.5 line-clamp-1 text-sm text-vk-text-alt dark:text-vk-dark-muted">
                      {previewBody(person)}
                    </p>
                  )}
                </div>
                <Link
                  href={`/messages/thread?id=${encodeURIComponent(person.conversation_id)}`}
                  className="dx-btn dx-btn-primary shrink-0"
                >
                  Message
                </Link>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
