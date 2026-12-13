// Create a real group or channel: title plus members picked from
// real user search, created on the backend (POST
// /conversations/group or /conversations/channel), then opened in
// Messages. No templates or settings the backend cannot save.
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Avatar } from "../../../components/Avatar";
import { PageBanner } from "../../../components/PageBanner";
import { IconSearch, IconX } from "../../../components/icons";
import { AI_BOTS } from "../../../lib/bots";
import {
  createChannel,
  createGroup,
  searchUsers,
  SocialApiError,
  type SocialUser,
} from "../../../lib/social-api";

type Kind = "group" | "channel";

export default function NewGroupPage() {
  const router = useRouter();
  const [kind, setKind] = useState<Kind>("group");
  const [title, setTitle] = useState("");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SocialUser[]>([]);
  const [searching, setSearching] = useState(false);
  const [members, setMembers] = useState<SocialUser[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const searchSeq = useRef(0);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults([]);
      setSearching(false);
      return;
    }
    const seq = ++searchSeq.current;
    setSearching(true);
    const timer = window.setTimeout(() => {
      // searchUsers filters bots out; merge matching AI accounts
      // back in so member search finds them (they are real
      // accounts and can join a group).
      const bots = AI_BOTS.filter(
        (b) =>
          b.username.includes(q.trim().toLowerCase().replace(/^@/, "")) ||
          b.name.toLowerCase().includes(q.trim().toLowerCase()),
      ).map((b) => ({
        id: `bot-${b.username}`,
        username: b.username,
        display_name: b.name,
        avatar_url: null,
        is_bot: true,
      }));
      searchUsers(q)
        .then((users) => {
          if (searchSeq.current !== seq) return;
          const have = new Set(users.map((u) => u.username));
          setResults(
            [...bots.filter((b) => !have.has(b.username)), ...users].filter(
              (u) => !members.some((m) => m.username === u.username),
            ),
          );
        })
        .catch(() => {
          if (searchSeq.current === seq) {
            setResults(
              bots.filter(
                (u) => !members.some((m) => m.username === u.username),
              ),
            );
          }
        })
        .finally(() => {
          if (searchSeq.current === seq) setSearching(false);
        });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query, members]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const name = title.trim();
    if (!name || busy) return;
    setBusy(true);
    setError("");
    try {
      const usernames = members.map((m) => m.username);
      const created =
        kind === "channel"
          ? await createChannel(name, usernames)
          : await createGroup(name, usernames);
      router.push(
        `/messages/thread?id=${encodeURIComponent(created.conversation_id)}`,
      );
    } catch (err) {
      setError(
        err instanceof SocialApiError
          ? err.missing.length > 0
            ? `These usernames were not found: ${err.missing.join(", ")}`
            : err.message
          : "Could not create it. Check your connection and try again.",
      );
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-[640px]">
      <PageBanner
        title="Create a group"
        subtitle="A group is a shared conversation. A channel is one where only admins post."
      />

      <form onSubmit={submit} className="dx-card px-5 py-5 sm:px-6">
        <div
          className="grid grid-cols-2 gap-1 rounded-xl bg-vk-highlight p-1 dark:bg-vk-dark-alt"
          role="group"
          aria-label="Group or channel"
        >
          {(["group", "channel"] as Kind[]).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
              className={`min-h-11 rounded-lg text-sm font-bold capitalize transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet ${
                kind === k
                  ? "bg-white text-vk-text shadow-sm dark:bg-vk-dark-card dark:text-vk-dark-text"
                  : "text-vk-text-alt hover:text-vk-text dark:text-vk-dark-muted dark:hover:text-vk-dark-text"
              }`}
            >
              {k}
            </button>
          ))}
        </div>

        {/* Privacy label, always English: groups and channels are
            private, members-only conversations. */}
        <p className="mt-3 text-[13px] font-medium text-vk-text-alt dark:text-vk-dark-muted">
          Private {kind}: only people you add can see it. There is no
          public {kind} directory.
        </p>

        <label className="mt-5 block">
          <span className="text-sm font-bold text-vk-text dark:text-vk-dark-text">
            Name
          </span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={80}
            placeholder={kind === "channel" ? "Channel name" : "Group name"}
            className="dx-input mt-1.5"
            autoFocus
          />
        </label>

        <div className="mt-5">
          <span className="text-sm font-bold text-vk-text dark:text-vk-dark-text">
            Add {kind === "channel" ? "subscribers" : "members"}
          </span>
          <p className="mt-0.5 text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
            Optional. You can add{" "}
            {kind === "channel" ? "subscribers" : "members"} later from
            inside the conversation.
          </p>

          {members.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-2" aria-label={kind === "channel" ? "Selected subscribers" : "Selected members"}>
              {members.map((member) => (
                <li
                  key={member.username}
                  className="flex items-center gap-1.5 rounded-full bg-vk-violet-soft py-1 pl-3 pr-1.5 text-sm font-semibold text-vk-violet-ink dark:bg-vk-violet/15 dark:text-vk-cyan-light"
                >
                  @{member.username}
                  <button
                    type="button"
                    aria-label={`Remove @${member.username}`}
                    onClick={() =>
                      setMembers((prev) =>
                        prev.filter((m) => m.username !== member.username),
                      )
                    }
                    className="relative flex h-6 w-6 items-center justify-center rounded-full transition-colors after:absolute after:-inset-2.5 after:content-[''] hover:bg-vk-violet/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet"
                  >
                    <IconX className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <label className="relative mt-3 block">
            <span className="sr-only">Search people by username</span>
            <IconSearch className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-vk-text-alt2 dark:text-vk-dark-muted2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by username"
              className="dx-input pl-11"
            />
          </label>

          {query.trim() && (
            <div className="mt-2">
              {searching ? (
                <p className="px-1 py-2 text-sm text-vk-text-alt dark:text-vk-dark-muted" role="status">
                  Searching…
                </p>
              ) : results.length === 0 ? (
                <p className="px-1 py-2 text-sm text-vk-text-alt dark:text-vk-dark-muted">
                  No one found with that username.
                </p>
              ) : (
                <ul className="divide-y divide-vk-divider dark:divide-vk-dark-border">
                  {results.map((user) => (
                    <li key={user.username}>
                      <button
                        type="button"
                        onClick={() => {
                          setMembers((prev) => [...prev, user]);
                          setQuery("");
                        }}
                        className="flex min-h-11 w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-vk-highlight/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet dark:hover:bg-vk-dark-alt/60"
                      >
                        <Avatar
                          username={user.username}
                          displayName={user.display_name}
                          avatarUrl={user.avatar_url}
                          size="sm"
                          ring={false}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
                            {user.display_name || user.username}
                          </span>
                          <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                            @{user.username}
                            {user.is_bot ? " · BOT" : ""}
                          </span>
                        </span>
                        <span className="shrink-0 text-sm font-bold text-vk-violet-ink dark:text-vk-cyan-light">
                          Add
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        {error && (
          <p
            role="alert"
            className="mt-4 rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-medium text-vk-error dark:text-vk-error-light dark:bg-red-950/40"
          >
            {error}
          </p>
        )}

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={busy || !title.trim()}
            className="dx-btn dx-btn-primary min-h-11 px-6 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? "Creating…" : `Create ${kind}`}
          </button>
          <Link href="/groups" className="dx-btn dx-btn-secondary min-h-11">
            Cancel
          </Link>
        </div>
      </form>
    </div>
  );
}
