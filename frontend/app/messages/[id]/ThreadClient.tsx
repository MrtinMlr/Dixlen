"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Avatar } from "../../../components/Avatar";
import { api, ApiError, fmtK, timeAgo, type AuthorView, type MessageView } from "../../../lib/api";
import { assetUrl } from "../../../lib/asset";
import { useAuth } from "../../../lib/auth";
import { IS_DEMO } from "../../../lib/demo";
import { demoChatMeta } from "../../../lib/demo-data";
import { IconIgEye, IconSend } from "../../../components/icons";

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

export default function ThreadClient({ id }: { id: string }) {
  const { token, user, loading } = useAuth();
  const router = useRouter();
  const [messages, setMessages] = useState<MessageView[]>([]);
  const [pageLoading, setPageLoading] = useState(true);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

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
    setPageLoading(true);
    void load().finally(() => setPageLoading(false));
    // Refresh while the thread is open, so new replies arrive.
    const t = window.setInterval(() => void load(), 15000);
    return () => window.clearInterval(t);
  }, [token, load]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length]);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const text = body.trim();
    if (!token || !text || sending) return;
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

  const other = messages.find((m) => m.sender_id !== user.id)?.sender ??
    messages[0]?.sender;
  // Group / channel / AI threads (demo): the header comes from the
  // chat registry, not from a message sender.
  const meta = IS_DEMO ? demoChatMeta(id) : undefined;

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
        ) : (
          other && (
            <>
              <Link href={`/u/${other.username}`} className="shrink-0">
                <Avatar
                  username={other.username}
                  displayName={other.display_name}
                  avatarUrl={other.avatar_url}
                  size="sm"
                />
              </Link>
              <Link
                href={`/u/${other.username}`}
                className="truncate text-sm font-semibold text-vk-text hover:underline dark:text-vk-dark-text"
              >
                {other.display_name ?? other.username}
              </Link>
            </>
          )
        )}
      </div>

      {error && (
        <p role="alert" className="mt-4 rounded-xl border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-semibold text-vk-error dark:bg-red-950/40">
          {error}
        </p>
      )}

      {pageLoading ? (
        <p className="py-10 text-center text-sm font-medium text-vk-text-alt">
          Loading messages…
        </p>
      ) : messages.length === 0 ? (
        <div className="mt-4 rounded-xl bg-white px-6 py-10 text-center shadow-vk-card dark:bg-vk-dark-card">
          <p className="text-sm font-medium text-vk-text-alt">
            No messages yet — say hello.
          </p>
        </div>
      ) : (
        <div className="mt-4 space-y-3 px-1">
          {messages.map((m) => {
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
