// ThreadClient — one chat thread: 1:1 DM, group DM (up to 10 people),
// group-channel chat, channel or AI chat.
//
// Group DMs render from lib/demo-gamification.ts (the mock API has no
// group-DM endpoint, so sending stays local to the demo). Everything
// else loads through the API exactly as before.
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Avatar } from "../../../components/Avatar";
import { api, ApiError, fmtK, timeAgo, type AuthorView, type MessageView } from "../../../lib/api";
import { assetUrl } from "../../../lib/asset";
import { useAuth } from "../../../lib/auth";
import { IS_DEMO } from "../../../lib/demo";
import { demoAuthor, demoChatMeta } from "../../../lib/demo-data";
import {
  DEMO_TYPING_CHATS,
  dmStreakFor,
  groupDmById,
  loadChatPrefs,
  presenceFor,
  presenceLabel,
  updateChatPrefs,
  type ChatPrefs,
} from "../../../lib/demo-gamification";
import { DmStreakBadge } from "../../../components/Streaks";
import { IconIgEye, IconInfo, IconSend } from "../../../components/icons";

// Thread header for a group / channel / AI chat (demo threads from
// DEMO_CHAT_THREADS): a circle tile — letter for groups, the Dixlen logo
// for the channel — and the real brand logo on a white circle for AI.
// DMs keep the old header (the other person's avatar + name).
function ThreadTile({
  kind,
  initial,
  id,
}: {
  kind: "group" | "channel" | "ai";
  initial: string;
  id?: string;
}) {
  if (kind === "ai") {
    return (
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white shadow-vk-card">
        <img
          src={assetUrl(
            id === "ai-claude" ? "/ai/claude.svg" : "/ai/chatgpt.svg",
          )}
          alt=""
          aria-hidden="true"
          className="h-7 w-7 object-contain"
        />
      </span>
    );
  }
  if (kind === "channel") {
    return (
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white dark:bg-vk-dark-alt">
        <img
          src={assetUrl("/vk/logo.png")}
          alt=""
          aria-hidden="true"
          className="h-8 w-8 object-contain"
        />
      </span>
    );
  }
  return (
    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-vk-violet text-sm font-bold text-white">
      {initial}
    </span>
  );
}

// Small avatar next to incoming messages — the real brand logo on a
// white circle for AI senders, the person's circle avatar otherwise.
function MessageAvatar({ sender }: { sender?: AuthorView | null }) {
  const url = sender?.avatar_url ?? "";
  if (url.endsWith(".svg")) {
    return (
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white shadow-vk-card">
        <img
          src={assetUrl(url)}
          alt=""
          aria-hidden="true"
          className="h-6 w-6 object-contain"
        />
      </span>
    );
  }
  return (
    <Avatar
      username={sender?.username ?? "user"}
      displayName={sender?.display_name}
      avatarUrl={sender?.avatar_url}
      size="sm"
      ring={false}
    />
  );
}

function PresenceDot({ username }: { username: string }) {
  const p = presenceFor(username);
  if (p.status === "offline") return null;
  const color =
    p.status === "online"
      ? "bg-vk-online"
      : p.status === "idle"
        ? "bg-amber-400"
        : "bg-red-500";
  return (
    <span
      className={`absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-white dark:border-vk-dark-card ${color}`}
      title={p.status}
    />
  );
}

export default function ThreadClient({ id }: { id: string }) {
  const { token, user, loading } = useAuth();
  const router = useRouter();
  const [messages, setMessages] = useState<MessageView[]>([]);
  const [pageLoading, setPageLoading] = useState(true);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [typing, setTyping] = useState(false);
  const [prefs, setPrefs] = useState<ChatPrefs>(() => loadChatPrefs());
  const bottomRef = useRef<HTMLDivElement>(null);

  // Group DM (demo only): the thread lives in demo-gamification, not
  // in the API — messages start here and sending stays local.
  const groupDm = IS_DEMO ? groupDmById(id) : undefined;
  const [localMessages, setLocalMessages] = useState<MessageView[]>(
    groupDm?.messages ?? [],
  );

  const shownMessages = groupDm ? localMessages : messages;

  // The component instance is reused when navigating between threads,
  // so the local group-DM messages reset when the thread id changes.
  useEffect(() => {
    setLocalMessages(groupDm?.messages ?? []);
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setPrefs(loadChatPrefs());
  }, []);

  // Demo-only typing simulation: in this 1:1 thread the other side
  // "types" on a slow cycle, so the indicator can be seen. No message
  // arrives at the end of it.
  useEffect(() => {
    if (!DEMO_TYPING_CHATS.includes(id)) return;
    let on = false;
    let timer = 0;
    const tick = () => {
      on = !on;
      setTyping(on);
      timer = window.setTimeout(tick, on ? 4000 : 9000);
    };
    timer = window.setTimeout(tick, 6000);
    return () => window.clearTimeout(timer);
  }, [id]);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const res = await api.messages(token, id, 50);
      setMessages(res.messages);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setNotFound(true);
      else setError(err instanceof ApiError ? err.message : "Could not load messages.");
    }
  }, [token, id]);

  useEffect(() => {
    if (!loading && !user) router.replace("/");
  }, [loading, user, router]);

  useEffect(() => {
    if (!token) return;
    if (groupDm) {
      setPageLoading(false);
      return;
    }
    setPageLoading(true);
    void load().finally(() => setPageLoading(false));
    // Refresh while the thread is open, so new replies arrive.
    const t = window.setInterval(() => void load(), 15000);
    return () => window.clearInterval(t);
  }, [token, load, groupDm]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [shownMessages.length]);

  const applyPrefs = (update: (p: ChatPrefs) => ChatPrefs) => {
    setPrefs((prev) => {
      const next = update(prev);
      updateChatPrefs(() => next);
      return next;
    });
  };

  const toggleList = (key: "pinned" | "archived" | "muted") => {
    applyPrefs((p) => ({
      ...p,
      [key]: p[key].includes(id)
        ? p[key].filter((x) => x !== id)
        : [...p[key], id],
    }));
  };

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const text = body.trim();
    if (!text || sending) return;
    if (groupDm) {
      if (!user) return;
      let sender: AuthorView;
      try {
        sender = demoAuthor(user.username);
      } catch {
        sender = {
          id: user.id,
          username: user.username,
          display_name: null,
          avatar_url: null,
        };
      }
      setLocalMessages((prev) => [
        ...prev,
        {
          id: `msg-local-${Date.now()}`,
          conversation_id: id,
          sender_id: user.id,
          sender,
          body: text,
          created_at: new Date().toISOString(),
        },
      ]);
      setBody("");
      return;
    }
    if (!token) return;
    setSending(true);
    try {
      const created = await api.sendMessage(token, id, text);
      setMessages((prev) => [...prev, created]);
      setBody("");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not send the message.");
    } finally {
      setSending(false);
    }
  };

  if (loading || !user) {
    return (
      <p className="py-10 text-center text-sm font-medium text-vk-text-alt">
        Loading…
      </p>
    );
  }

  if (notFound) {
    return (
      <div className="mx-auto max-w-2xl rounded-xl bg-white px-4 py-16 text-center shadow-vk-card dark:bg-vk-dark-card">
        <h1 className="text-2xl font-semibold text-vk-text dark:text-vk-dark-text">
          No conversation here
        </h1>
        <p className="mt-2 font-medium text-vk-text-alt">
          This conversation does not exist, or it is not yours.
        </p>
        <Link
          href="/messages"
          className="mt-6 inline-block h-12 rounded-[10px] bg-vk-violet px-5 py-3 text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
        >
          Back to messages
        </Link>
      </div>
    );
  }

  const other = shownMessages.find((m) => m.sender_id !== user.id)?.sender ??
    shownMessages[0]?.sender;
  // Group / channel / AI threads (demo): the header comes from the
  // chat registry, not from a message sender.
  const meta = IS_DEMO ? demoChatMeta(id) : undefined;
  const isDm = !meta && !groupDm && !!other;
  const otherPresence = other ? presenceFor(other.username) : null;
  const streak = dmStreakFor(id);
  const isPinned = prefs.pinned.includes(id);
  const isArchived = prefs.archived.includes(id);
  const isMuted = prefs.muted.includes(id);

  return (
    <div className="mx-auto flex max-w-3xl flex-col">
      <div className="flex items-center gap-3 rounded-xl bg-white p-4 shadow-vk-card dark:bg-vk-dark-card">
        <Link href="/messages" className="text-sm font-semibold text-vk-cyan-dark hover:underline">
          ← Messages
        </Link>
        {meta ? (
          <>
            <ThreadTile kind={meta.kind} initial={meta.initial} id={meta.id} />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2 truncate text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                {meta.title}
                {meta.kind === "ai" && (
                  <span className="shrink-0 rounded-full bg-vk-violet/10 px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-vk-violet dark:bg-vk-violet/20 dark:text-vk-cyan-light">
                    AI
                  </span>
                )}
              </span>
              <span className="block truncate text-xs font-medium text-vk-text-alt">
                {meta.subtitle}
              </span>
            </span>
          </>
        ) : groupDm ? (
          <>
            <span className="relative flex h-11 w-11 shrink-0 items-center justify-center">
              {groupDm.members.slice(0, 2).map((username, i) => {
                let avatarUrl: string | null = null;
                try {
                  avatarUrl = demoAuthor(username).avatar_url;
                } catch {
                  avatarUrl = null;
                }
                return (
                  <span
                    key={username}
                    className={`absolute h-7 w-7 overflow-hidden rounded-full border-2 border-white dark:border-vk-dark-card ${
                      i === 0 ? "left-0 top-0" : "bottom-0 right-0"
                    }`}
                  >
                    <img
                      src={assetUrl(avatarUrl ?? "/vk/default-avatar.jpg")}
                      alt=""
                      aria-hidden="true"
                      className="h-full w-full object-cover"
                    />
                  </span>
                );
              })}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                {groupDm.title}
              </span>
              <span className="block truncate text-xs font-medium text-vk-text-alt">
                Group DM · {groupDm.members.length + 1} people
              </span>
            </span>
          </>
        ) : (
          other && (
            <>
              <span className="relative shrink-0">
                <Link href={`/u/${other.username}`}>
                  <Avatar
                    username={other.username}
                    displayName={other.display_name}
                    avatarUrl={other.avatar_url}
                    size="sm"
                  />
                </Link>
                <PresenceDot username={other.username} />
              </span>
              <span className="min-w-0 flex-1">
                <Link
                  href={`/u/${other.username}`}
                  className="block truncate text-sm font-semibold text-vk-text hover:underline dark:text-vk-dark-text"
                >
                  {other.display_name ?? other.username}
                </Link>
                <span className="block truncate text-xs font-medium text-vk-text-alt">
                  {typing
                    ? "typing…"
                    : otherPresence
                      ? presenceLabel(otherPresence)
                      : ""}
                </span>
              </span>
              <DmStreakBadge conversationId={id} />
            </>
          )
        )}
        <button
          type="button"
          onClick={() => setInfoOpen((v) => !v)}
          aria-label={infoOpen ? "Close chat info" : "Chat info"}
          aria-expanded={infoOpen}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-vk-text transition-colors hover:bg-vk-highlight dark:text-vk-dark-text dark:hover:bg-vk-dark-alt"
        >
          <IconInfo className="h-5 w-5" />
        </button>
      </div>

      {/* Chat info — participants, presence, streak, mute/pin/archive,
          and the encryption state, stated plainly. */}
      {infoOpen && (
        <section className="mt-4 rounded-xl bg-white p-6 shadow-vk-card dark:bg-vk-dark-card">
          <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
            Chat info
          </h2>
          {isDm && other && (
            <p className="mt-2 text-sm font-medium leading-6 text-vk-text-alt">
              <Link href={`/u/${other.username}`} className="font-bold text-vk-cyan-dark hover:underline">
                {other.display_name ?? other.username}
              </Link>
              {" — "}
              {otherPresence ? presenceLabel(otherPresence) : ""}
              {streak && streak.optedIn && streak.days > 0 && (
                <> · {streak.days}-day DM streak — only you two can see it.</>
              )}
            </p>
          )}
          {groupDm && (
            <div className="mt-2">
              <p className="text-sm font-medium leading-6 text-vk-text-alt">
                A group DM with {groupDm.members.length + 1} people — up to
                10. Group DMs are DMs, not groups: a group chat lives
                inside its group, this lives in Messages.
              </p>
              <ul className="mt-3 space-y-2">
                {["marina", ...groupDm.members].map((username) => {
                  let author: AuthorView | null = null;
                  try {
                    author = demoAuthor(username);
                  } catch {
                    author = null;
                  }
                  if (!author) return null;
                  return (
                    <li key={username} className="flex items-center gap-2">
                      <Avatar
                        username={author.username}
                        displayName={author.display_name}
                        avatarUrl={author.avatar_url}
                        size="sm"
                        ring={false}
                      />
                      <span className="text-sm font-bold text-vk-text dark:text-vk-dark-text">
                        {author.display_name ?? author.username}
                        {username === "marina" && (
                          <span className="ml-2 text-xs font-bold text-vk-text-alt2">
                            (you)
                          </span>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {meta?.kind === "ai" && (
            <p className="mt-2 text-sm font-medium leading-6 text-vk-text-alt">
              This is a demo chat — replies are canned examples, not a
              live AI.
            </p>
          )}
          {meta?.kind === "group" && (
            <p className="mt-2 text-sm font-medium leading-6 text-vk-text-alt">
              This is a group-channel chat — it lives inside its group, not
              in your DMs. The full group (channels, members, roles) opens
              from the group page.
            </p>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => toggleList("muted")}
              aria-pressed={isMuted}
              className="h-11 rounded-[10px] bg-vk-highlight px-4 text-sm font-semibold text-vk-text-alt hover:bg-vk-border/60 dark:bg-vk-dark-alt dark:text-vk-dark-muted"
            >
              {isMuted ? "Unmute" : "Mute"}
            </button>
            <button
              type="button"
              onClick={() => toggleList("pinned")}
              aria-pressed={isPinned}
              className="h-11 rounded-[10px] bg-vk-highlight px-4 text-sm font-semibold text-vk-text-alt hover:bg-vk-border/60 dark:bg-vk-dark-alt dark:text-vk-dark-muted"
            >
              {isPinned ? "Unpin" : "Pin to top"}
            </button>
            <button
              type="button"
              onClick={() => toggleList("archived")}
              aria-pressed={isArchived}
              className="h-11 rounded-[10px] bg-vk-highlight px-4 text-sm font-semibold text-vk-text-alt hover:bg-vk-border/60 dark:bg-vk-dark-alt dark:text-vk-dark-muted"
            >
              {isArchived ? "Unarchive" : "Archive"}
            </button>
          </div>

          <div className="mt-5 border-t border-vk-divider pt-4 dark:border-vk-dark-border">
            <h3 className="text-sm font-bold text-vk-text dark:text-vk-dark-text">
              Encryption — stated plainly
            </h3>
            <p className="mt-1 text-sm font-medium leading-6 text-vk-text-alt">
              This is a demo preview: these messages live on this device
              only, and they are <strong>not end-to-end encrypted</strong>.
              In the real Dixlen, messages will be encrypted in transit
              and stored encrypted on Dixlen&apos;s servers — and they will
              still not be end-to-end encrypted, so reported messages can
              be reviewed and abuse can be stopped. We will never claim
              encryption we don&apos;t have.
            </p>
          </div>
        </section>
      )}

      {error && (
        <p role="alert" className="mt-4 rounded-xl border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-semibold text-vk-error dark:bg-red-950/40">
          {error}
        </p>
      )}

      {pageLoading ? (
        <p className="py-10 text-center text-sm font-medium text-vk-text-alt">
          Loading messages…
        </p>
      ) : shownMessages.length === 0 ? (
        <div className="mt-4 rounded-xl bg-white px-6 py-10 text-center shadow-vk-card dark:bg-vk-dark-card">
          <p className="text-sm font-medium text-vk-text-alt">
            No messages yet — say hello.
          </p>
        </div>
      ) : (
        <div className="mt-4 space-y-3 px-1">
          {shownMessages.map((m) => {
            const mine = m.sender_id === user.id;
            return (
              <div
                key={m.id}
                className={`flex items-end gap-2 ${mine ? "justify-end" : "justify-start"}`}
              >
                {!mine && <MessageAvatar sender={m.sender ?? m.author} />}
                <div
                  className={`max-w-[80%] rounded-2xl px-4 py-2.5 ${
                    mine
                      ? "rounded-br-sm bg-vk-violet text-white"
                      : "rounded-bl-sm bg-white text-vk-text shadow-vk-card dark:bg-vk-dark-card dark:text-vk-dark-text"
                  }`}
                >
                  {!mine && (
                    <p className="text-xs font-semibold text-vk-text-alt">
                      {m.sender?.display_name ?? m.sender?.username ?? "Someone"}
                    </p>
                  )}
                  <p className="whitespace-pre-wrap break-words text-sm font-medium leading-6">
                    {m.body}
                  </p>
                  <p
                    className={`mt-1 text-right text-[11px] font-medium ${
                      mine ? "text-white/70" : "text-vk-text-alt2"
                    }`}
                  >
                    {timeAgo(m.created_at)}
                  </p>
                  {m.views !== undefined && (
                    <p
                      className={`mt-0.5 flex items-center justify-end gap-1 text-[11px] font-medium ${
                        mine ? "text-white/70" : "text-vk-text-alt2"
                      }`}
                    >
                      <IconIgEye className="h-3.5 w-3.5" />
                      {fmtK(m.views)} views
                    </p>
                  )}
                </div>
              </div>
            );
          })}
          <div ref={bottomRef} />
        </div>
      )}

      {meta?.kind === "channel" ? (
        <p className="mt-6 rounded-xl bg-white px-4 py-3 text-center text-sm font-medium text-vk-text-alt shadow-vk-card dark:bg-vk-dark-card">
          This is a channel — only admins can post here.
        </p>
      ) : (
        <form
          onSubmit={(e) => void send(e)}
          className="sticky bottom-20 mt-6 flex gap-2 rounded-xl bg-white p-3 shadow-vk-card dark:bg-vk-dark-card lg:bottom-4"
        >
          <input
            type="text"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={5000}
            placeholder={
              meta?.kind === "ai"
                ? `Message ${meta.title}…`
                : meta?.kind === "group"
                  ? `Message ${meta.title}…`
                  : groupDm
                    ? `Message ${groupDm.title}…`
                    : "Write a message…"
            }
            aria-label="Write a message"
            className="h-12 min-w-0 flex-1 rounded-xl border border-vk-border bg-vk-card-alt px-4 text-sm font-medium outline-none placeholder:text-vk-text-alt2 focus:border-vk-violet dark:border-vk-dark-border dark:bg-vk-dark-alt dark:text-vk-dark-text"
          />
          <button
            type="submit"
            disabled={!body.trim() || sending}
            aria-label="Send message"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[10px] bg-vk-violet text-white shadow-vk-btn-violet hover:bg-vk-violet-hover disabled:opacity-40"
          >
            <IconSend className="h-5 w-5" />
          </button>
        </form>
      )}
    </div>
  );
}
