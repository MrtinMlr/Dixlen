// Members: real people only (AI bots never list here). Search
// hits the backend user search; with no query it shows your
// contacts — people you already talk to.
// There is no public member directory endpoint yet, and no sample
// people are shown.
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Avatar } from "../../components/Avatar";
import { PageBanner } from "../../components/PageBanner";
import { IconSearch } from "../../components/icons";
import { useAuth } from "../../lib/auth";
import { botForUsername } from "../../lib/bots";
import { profileHref } from "../../lib/profile-link";
import {
  createDm,
  hasRealSession,
  listContacts,
  searchUsers,
  type SocialUser,
} from "../../lib/social-api";

function PersonRow({ person, isOwn }: { person: SocialUser; isOwn: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const name = person.display_name || person.username;

  const message = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const conversationId = await createDm(person.username);
      router.push(`/messages/thread?id=${encodeURIComponent(conversationId)}`);
    } catch {
      setError("Could not open messages. Try again.");
      setBusy(false);
    }
  };

  return (
    <article className="flex flex-wrap items-center gap-x-3 gap-y-3 px-4 py-3.5 sm:px-5">
      <Link href={profileHref(person.username)} className="shrink-0" aria-label={name}>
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
          {isOwn && (
            <span className="ml-2 text-[13px] font-semibold text-vk-text-alt dark:text-vk-dark-muted">
              You
            </span>
          )}
        </h2>
        <p className="truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
          @{person.username}
        </p>
        {person.bio && (
          <p className="mt-0.5 line-clamp-1 text-sm text-vk-text-alt dark:text-vk-dark-muted">
            {person.bio}
          </p>
        )}
        {error && (
          <p role="alert" className="mt-1 text-[13px] font-medium text-vk-error">
            {error}
          </p>
        )}
      </div>
      {!isOwn && (
        <button
          type="button"
          onClick={() => void message()}
          disabled={busy}
          aria-busy={busy}
          className="dx-btn dx-btn-primary shrink-0 disabled:opacity-50"
        >
          {busy ? "Opening…" : "Message"}
        </button>
      )}
    </article>
  );
}

export default function MembersPage() {
  const { realUser } = useAuth();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SocialUser[]>([]);
  const [contacts, setContacts] = useState<SocialUser[]>([]);
  const [searching, setSearching] = useState(false);
  const [contactsLoading, setContactsLoading] = useState(true);
  const [error, setError] = useState("");
  const searchSeq = useRef(0);

  useEffect(() => {
    if (!hasRealSession()) {
      setContactsLoading(false);
      return;
    }
    let cancelled = false;
    listContacts()
      .then((people) => {
        if (!cancelled)
          setContacts(
            people.filter((c) => !c.is_bot && !botForUsername(c.username)),
          );
      })
      .catch(() => {
        /* contacts are a convenience; search still works */
      })
      .finally(() => {
        if (!cancelled) setContactsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults([]);
      setSearching(false);
      setError("");
      return;
    }
    const seq = ++searchSeq.current;
    setSearching(true);
    const timer = window.setTimeout(() => {
      searchUsers(q)
        .then((users) => {
          if (searchSeq.current !== seq) return;
          setResults(users);
          setError("");
        })
        .catch(() => {
          if (searchSeq.current !== seq) return;
          setResults([]);
          setError("Search could not reach the server. Try again.");
        })
        .finally(() => {
          if (searchSeq.current === seq) setSearching(false);
        });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  const searchingNow = query.trim().length > 0;
  const people = searchingNow ? results : contacts;

  return (
    <div className="mx-auto max-w-[760px]">
      <PageBanner
        title="Members"
        subtitle="Find people by username. With no search, this shows your contacts."
      />

      <label className="relative block">
        <span className="sr-only">Search people by username</span>
        <IconSearch className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-vk-text-alt2 dark:text-vk-dark-muted2" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by username"
          className="dx-input pl-11"
        />
      </label>

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-medium text-vk-error dark:bg-red-950/40"
        >
          {error}
        </p>
      )}

      {(searching || (!searchingNow && contactsLoading)) && (
        <div className="dx-card mt-4 animate-pulse px-5 py-5" aria-busy="true">
          <p className="sr-only" role="status">
            Loading people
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

      {!searching && !( !searchingNow && contactsLoading) && people.length === 0 && (
        <div className="dx-card mt-4 px-6 py-12 text-center">
          <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
            {searchingNow ? "No one found" : "No people yet"}
          </h2>
          <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            {searchingNow
              ? "No account matches that username. Check the spelling and try again."
              : "You have not talked to anyone yet. Search a username above to find someone."}
          </p>
        </div>
      )}

      {people.length > 0 && (
        <>
          {!searchingNow && (
            <h2 className="mt-5 px-1 text-sm font-bold text-vk-text-alt dark:text-vk-dark-muted">
              Your contacts
            </h2>
          )}
          <div className="dx-card mt-2 divide-y divide-vk-divider dark:divide-vk-dark-border">
            {people.map((person) => (
              <PersonRow
                key={person.username}
                person={person}
                isOwn={realUser?.username === person.username}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
