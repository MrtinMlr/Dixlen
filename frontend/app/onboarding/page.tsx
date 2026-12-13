"use client";

// Onboarding: the step right after signup, after the recovery code
// has been saved (that gate always comes first, see AuthForms).
// Pick interests, optionally write a bio, and follow real people or
// open real groups when the backend has any to suggest. Everything
// here is skippable. Interests are stored on this device, and the
// bio (with the interests line, when it fits) is saved through
// PATCH /me on the real backend, or PATCH /me/profile on the Rust
// API build. No suggested person or group is ever invented: when
// there is nobody real to suggest yet, the page says so.

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Avatar } from "../../components/Avatar";
import { api } from "../../lib/api";
import { loginHref } from "../../lib/login-href";
import { useAuth } from "../../lib/auth";
import { MAX_BIO_CHARS, patchMe } from "../../lib/posts-api";
import { profileHref } from "../../lib/profile-link";
import { realListConversations, type RealConversation } from "../../lib/real-api";
import {
  followSeedOverride,
  hasRealSession,
  toggleFollowUser,
} from "../../lib/social-api";
import { loadSuggestedPeople, type SuggestedPerson } from "../../lib/suggestions";

const INTERESTS = [
  "Art and design",
  "Photography",
  "Music",
  "Film",
  "Books",
  "Technology",
  "Programming",
  "AI",
  "Business",
  "Finance",
  "Gaming",
  "Sport",
  "Food",
  "Travel",
  "Language learning",
  "Science",
] as const;

const INTERESTS_KEY = "dixlen_interests";
const ONBOARDED_KEY = "dixlen_onboarding_done";

function safeNext(raw: string | null): string {
  return raw && raw.startsWith("/") && !raw.startsWith("//") ? raw : "/";
}

function Onboarding() {
  const { user, realUser, token, loading } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const destination = safeNext(searchParams.get("next"));

  const [picked, setPicked] = useState<string[]>([]);
  const [bio, setBio] = useState("");
  const [people, setPeople] = useState<SuggestedPerson[]>([]);
  const [groups, setGroups] = useState<RealConversation[]>([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(true);
  const [following, setFollowing] = useState<Record<string, boolean>>({});
  const [followBusy, setFollowBusy] = useState<Record<string, boolean>>({});
  // Username whose unfollow is awaiting its inline confirm, if any.
  const [confirmingUnfollow, setConfirmingUnfollow] = useState<string | null>(
    null,
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!loading && !user) {
      router.replace(
        loginHref(
          destination && destination !== "/"
            ? `/onboarding?next=${encodeURIComponent(destination)}`
            : "/onboarding",
        ),
      );
    }
  }, [loading, user, router, destination]);

  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(INTERESTS_KEY) ?? "[]") as unknown;
      if (Array.isArray(stored)) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- stored interests are browser-only, read on mount
        setPicked(stored.filter((v): v is string => typeof v === "string"));
      }
    } catch {
      /* storage unavailable; start empty */
    }
  }, []);

  useEffect(() => {
    if (loading || !user) return;
    let cancelled = false;
    const seedStartedAt = Date.now();
    (async () => {
      const [suggested, conversations] = await Promise.all([
        hasRealSession()
          ? loadSuggestedPeople(realUser?.username ?? user.username, 8, {
              withFollowState: true,
            }).catch(() => [] as SuggestedPerson[])
          : Promise.resolve([] as SuggestedPerson[]),
        hasRealSession()
          ? realListConversations().catch(() => [] as RealConversation[])
          : Promise.resolve([] as RealConversation[]),
      ]);
      if (cancelled) return;
      // Real people only here: AI chats stay in their labelled spots
      // elsewhere in the app, not in a new member's first follows.
      const realPeople = suggested.filter((p) => !p.isBot);
      setPeople(realPeople);
      // Seed Following from the server (audit-6): someone already
      // followed must read "Following" (tap asks to confirm the
      // unfollow), never "Follow" (which silently unfollowed).
      setFollowing((prev) => {
        const next = { ...prev };
        for (const p of realPeople) {
          // Unknown state seeds nothing: an enabled "Follow" on
          // someone already followed would silently unfollow.
          const following =
            followSeedOverride(p.username, seedStartedAt) ??
            (p.followState === "unknown" ? undefined : p.isFollowing);
          if (following !== undefined) next[p.username] = following;
        }
        return next;
      });
      setGroups(
        conversations.filter((c) => c.kind === "group" || c.kind === "channel"),
      );
      setSuggestionsLoading(false);
    })();
    return () => {
      cancelled = true;
    };
    // Load once per signed-in user.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, user?.username]);

  const toggleInterest = (interest: string) =>
    setPicked((prev) =>
      prev.includes(interest)
        ? prev.filter((i) => i !== interest)
        : [...prev, interest],
    );

  const toggleFollow = async (username: string) => {
    // Fail-safe: unknown state (seed lookup failed / no
    // is_following) must never toggle -- the endpoint toggles, so
    // an enabled "Follow" could silently unfollow.
    if (followBusy[username] || !(username in following)) return;
    const next = !following[username];
    setFollowing((f) => ({ ...f, [username]: next }));
    setFollowBusy((f) => ({ ...f, [username]: true }));
    setError("");
    try {
      const res = await toggleFollowUser(username);
      // Server truth wins over the optimistic flip.
      setFollowing((f) => ({ ...f, [username]: res.following }));
    } catch {
      setFollowing((f) => ({ ...f, [username]: !next }));
      setError(`Could not ${next ? "follow" : "unfollow"} @${username}. Check your connection and try again.`);
    } finally {
      setFollowBusy((f) => ({ ...f, [username]: false }));
    }
  };

  const finish = async (skip: boolean) => {
    if (saving) return;
    setError("");
    try {
      localStorage.setItem(INTERESTS_KEY, JSON.stringify(picked));
      localStorage.setItem(ONBOARDED_KEY, "1");
    } catch {
      /* storage unavailable; onboarding still completes */
    }
    if (skip) {
      router.replace(destination);
      return;
    }
    const interestsLine = picked.length ? `Interests: ${picked.join(", ")}` : "";
    const composedBio = [bio.trim(), interestsLine].filter(Boolean).join("\n");
    if (composedBio) {
      if (composedBio.length > MAX_BIO_CHARS) {
        setError(
          `Your bio plus interests is ${composedBio.length} of ${MAX_BIO_CHARS} characters. Shorten the bio or pick fewer interests, or skip for now.`,
        );
        return;
      }
      setSaving(true);
      try {
        if (hasRealSession()) {
          await patchMe({ bio: composedBio });
        } else if (token) {
          await api.updateProfile(token, { bio: composedBio });
        }
      } catch {
        setSaving(false);
        setError(
          "Your interests are saved on this device, but your bio could not be saved to your profile. Check your connection, try again, or skip and add it later in Settings.",
        );
        return;
      }
      setSaving(false);
    }
    router.replace(destination);
  };

  if (loading || !user) {
    return (
      <div className="mx-auto max-w-[560px] px-4 py-16 text-center">
        <p role="status" className="text-sm font-medium text-vk-text-alt dark:text-vk-dark-muted">
          Loading…
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[560px] px-4 py-10 sm:px-6">
      <p className="text-center text-sm font-semibold text-vk-violet-ink dark:text-vk-violet-light">
        Welcome to Dixlen, @{user.username}
      </p>
      <h1 className="mt-2 text-center text-[26px] font-bold leading-tight text-vk-text dark:text-vk-dark-text">
        Make it yours
      </h1>
      <p className="mx-auto mt-2 max-w-md text-center text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
        Pick a few interests and follow some real people. Everything here
        is optional, and you can change it later.
      </p>

      <section aria-labelledby="onboarding-interests" className="dx-card mt-8 p-5 sm:p-6">
        <h2 id="onboarding-interests" className="text-base font-bold text-vk-text dark:text-vk-dark-text">
          What are you into?
        </h2>
        <p className="mt-1 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
          Saved on this device, and added to your bio if you save below.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {INTERESTS.map((interest) => {
            const active = picked.includes(interest);
            return (
              <button
                key={interest}
                type="button"
                aria-pressed={active}
                onClick={() => toggleInterest(interest)}
                className={`min-h-11 rounded-full border px-4 text-sm font-semibold transition-colors ${
                  active
                    ? "border-vk-violet bg-vk-violet text-white dark:border-vk-violet dark:bg-vk-violet"
                    : "border-vk-border bg-white text-vk-text hover:bg-vk-highlight dark:border-vk-dark-border dark:bg-vk-dark-card dark:text-vk-dark-text dark:hover:bg-vk-dark-alt"
                }`}
              >
                {interest}
              </button>
            );
          })}
        </div>
        <p aria-live="polite" className="mt-3 text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
          {picked.length === 0
            ? "Nothing picked yet. That is fine."
            : `${picked.length} picked: ${picked.join(", ")}`}
        </p>
      </section>

      <section aria-labelledby="onboarding-bio" className="dx-card mt-4 p-5 sm:p-6">
        <h2 id="onboarding-bio" className="text-base font-bold text-vk-text dark:text-vk-dark-text">
          A line about you
        </h2>
        <label htmlFor="onboarding-bio-input" className="dx-label mt-3">
          Bio (optional)
        </label>
        <textarea
          id="onboarding-bio-input"
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          maxLength={MAX_BIO_CHARS}
          rows={3}
          placeholder="Creator, builder, or just here for good conversation."
          className="dx-input resize-none"
        />
        <p className="mt-1.5 text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
          {bio.length} of {MAX_BIO_CHARS} characters. Your interests are
          added under it when they fit.
        </p>
      </section>

      <section aria-labelledby="onboarding-people" className="dx-card mt-4 p-5 sm:p-6">
        <h2 id="onboarding-people" className="text-base font-bold text-vk-text dark:text-vk-dark-text">
          People to follow
        </h2>
        {suggestionsLoading ? (
          <p role="status" className="mt-3 text-sm text-vk-text-alt dark:text-vk-dark-muted">
            Looking for real people who have posted recently…
          </p>
        ) : people.length === 0 ? (
          <p className="mt-3 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            Nobody to suggest yet. Dixlen is still small, so there are no
            recent posters to show you. Search for people by username once
            you are in, or invite someone you know.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-vk-border dark:divide-vk-dark-border">
            {people.map((person) => (
              <li key={person.username} className="flex min-h-11 items-center gap-3 py-2.5">
                <Avatar
                  username={person.username}
                  displayName={person.displayName}
                  avatarUrl={person.avatarUrl}
                  size="sm"
                />
                <span className="min-w-0 flex-1">
                  <Link
                    href={profileHref(person.username)}
                    className="block truncate text-sm font-bold text-vk-text hover:underline dark:text-vk-dark-text"
                  >
                    {person.displayName}
                  </Link>
                  <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                    @{person.username} · {person.reason}
                  </span>
                </span>
                {confirmingUnfollow === person.username ? (
                  <span className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      disabled={followBusy[person.username]}
                      aria-busy={Boolean(followBusy[person.username])}
                      aria-label={`Unfollow @${person.username}`}
                      onClick={() => {
                        setConfirmingUnfollow(null);
                        void toggleFollow(person.username);
                      }}
                      className="dx-btn dx-btn-secondary min-h-11 shrink-0 px-3 text-sm text-vk-error dark:text-vk-error-light"
                    >
                      Unfollow?
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmingUnfollow(null)}
                      className="dx-btn dx-btn-secondary min-h-11 shrink-0 px-3 text-sm"
                    >
                      Keep
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={
                      followBusy[person.username] ||
                      !(person.username in following)
                    }
                    aria-busy={Boolean(followBusy[person.username])}
                    aria-pressed={
                      person.username in following
                        ? Boolean(following[person.username])
                        : undefined
                    }
                    aria-label={
                      !(person.username in following)
                        ? `Checking follow status for @${person.username}`
                        : following[person.username]
                          ? `Following @${person.username}. Tap to unfollow`
                          : `Follow @${person.username}`
                    }
                    onClick={() =>
                      following[person.username]
                        ? setConfirmingUnfollow(person.username)
                        : void toggleFollow(person.username)
                    }
                    className={
                      following[person.username]
                        ? "dx-btn dx-btn-secondary min-h-11 shrink-0 px-4 text-sm"
                        : "dx-btn dx-btn-primary min-h-11 shrink-0 px-4 text-sm"
                    }
                  >
                    {!(person.username in following)
                      ? "…"
                      : following[person.username]
                        ? "Following"
                        : "Follow"}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="onboarding-groups" className="dx-card mt-4 p-5 sm:p-6">
        <h2 id="onboarding-groups" className="text-base font-bold text-vk-text dark:text-vk-dark-text">
          Groups and channels
        </h2>
        {suggestionsLoading ? (
          <p role="status" className="mt-3 text-sm text-vk-text-alt dark:text-vk-dark-muted">
            Checking your groups…
          </p>
        ) : groups.length === 0 ? (
          <p className="mt-3 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            You are not in any group or channel yet, and Dixlen has no
            public group directory to browse. Start your own room and
            invite people by username.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-vk-border dark:divide-vk-dark-border">
            {groups.map((group) => (
              <li key={group.conversation_id}>
                <Link
                  href={`/messages/thread?id=${encodeURIComponent(group.conversation_id)}`}
                  className="flex min-h-11 items-center gap-3 py-2.5 hover:underline"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-vk-text dark:text-vk-dark-text">
                      {group.title ?? "Untitled"}
                    </span>
                    <span className="block text-[13px] capitalize text-vk-text-alt dark:text-vk-dark-muted">
                      {group.kind}
                      {group.member_count ? ` · ${group.member_count} members` : ""}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <Link
          href="/groups/new"
          onClick={() => {
            try {
              localStorage.setItem(INTERESTS_KEY, JSON.stringify(picked));
              localStorage.setItem(ONBOARDED_KEY, "1");
            } catch { /* ignore */ }
          }}
          className="dx-btn dx-btn-secondary mt-4 min-h-11 w-full text-sm"
        >
          Create a group
        </Link>
      </section>

      {error && (
        <p
          role="alert"
          aria-live="assertive"
          className="mt-4 rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-medium text-vk-error dark:bg-red-950/40 dark:text-vk-error-light"
        >
          {error}
        </p>
      )}

      <button
        type="button"
        disabled={saving}
        onClick={() => void finish(false)}
        className="dx-btn dx-btn-primary mt-6 min-h-12 w-full text-[15px]"
      >
        {saving ? "Saving…" : "Save and enter Dixlen"}
      </button>
      <button
        type="button"
        disabled={saving}
        onClick={() => void finish(true)}
        className="mt-2 flex min-h-12 w-full items-center justify-center rounded-full text-[15px] font-semibold text-vk-violet-ink transition-colors hover:bg-vk-violet-soft dark:text-vk-violet-light dark:hover:bg-vk-dark-alt"
      >
        Skip for now
      </button>
    </div>
  );
}

export default function OnboardingPage() {
  return (
    <Suspense>
      <Onboarding />
    </Suspense>
  );
}
