"use client";

// Privacy dashboard: one honest page for what is end-to-end
// encrypted, what is not, and what metadata the server holds.
// Chat classification is computed live from the conversation list
// plus each DM peer's public key (the same signal the thread UI
// uses), never from a static claim.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { IconChevronLeft, IconLock } from "../../components/icons";
import { useAuth } from "../../lib/auth";
import { loginHref } from "../../lib/login-href";
import { useLocalPrefs } from "../../lib/local-prefs";
import {
  getPeerPublicKey,
  realListConversations,
  type RealConversation,
} from "../../lib/real-api";

type ChatClass =
  | "e2e"
  | "e2e-pending"
  | "saved"
  | "bot"
  | "group"
  | "channel"
  | "unknown";

interface ClassifiedChat {
  conversation: RealConversation;
  cls: ChatClass;
  label: string;
}

const CLASS_COPY: Record<
  ChatClass,
  { badge: string; detail: string; encrypted: boolean }
> = {
  e2e: {
    badge: "End-to-end encrypted",
    detail: "Text and captions are encrypted on your devices. The server stores ciphertext it cannot read.",
    encrypted: true,
  },
  "e2e-pending": {
    badge: "Not encrypted yet",
    detail: "The other person has no encryption key on the server yet, so messages are stored in readable form until both keys exist.",
    encrypted: false,
  },
  saved: {
    badge: "End-to-end encrypted",
    detail: "Saved Messages text is encrypted with this device's key.",
    encrypted: true,
  },
  bot: {
    badge: "Not encrypted",
    detail: "AI bots have no device or key, so messages are stored on the server where the bot service can read them.",
    encrypted: false,
  },
  group: {
    badge: "Not encrypted",
    detail: "Group messages are stored on the server so every member can read them.",
    encrypted: false,
  },
  channel: {
    badge: "Not encrypted",
    detail: "Channel messages are stored on the server for subscribers.",
    encrypted: false,
  },
  unknown: {
    badge: "Could not check",
    detail: "Encryption state could not be confirmed just now. Open the chat to see its current state.",
    encrypted: false,
  },
};

function chatLabel(c: RealConversation): string {
  if (c.kind === "saved") return "Saved Messages";
  if (c.kind === "group" || c.kind === "channel")
    return c.title || "Untitled";
  return c.other_display_name || (c.other_username ? `@${c.other_username}` : "Direct message");
}

export default function PrivacyDashboardPage() {
  const { user, realUser, loading } = useAuth();
  const router = useRouter();
  const prefs = useLocalPrefs();
  const [chats, setChats] = useState<ClassifiedChat[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!loading && !user) router.replace(loginHref("/privacy-dashboard"));
  }, [loading, user, router]);

  useEffect(() => {
    if (!realUser) return;
    let cancelled = false;
    (async () => {
      try {
        const conversations = await realListConversations();
        const classified = await Promise.all(
          conversations.map(async (conversation): Promise<ClassifiedChat> => {
            const base = { conversation, label: chatLabel(conversation) };
            if (conversation.kind === "saved")
              return { ...base, cls: "saved" };
            if (conversation.kind === "group")
              return { ...base, cls: "group" };
            if (conversation.kind === "channel")
              return { ...base, cls: "channel" };
            if (conversation.other_is_bot) return { ...base, cls: "bot" };
            if (!conversation.other_username)
              return { ...base, cls: "unknown" };
            try {
              const key = await getPeerPublicKey(conversation.other_username);
              return { ...base, cls: key?.x ? "e2e" : "e2e-pending" };
            } catch {
              return { ...base, cls: "unknown" };
            }
          }),
        );
        if (!cancelled) setChats(classified);
      } catch {
        if (!cancelled) {
          setChats([]);
          setError("Your chats could not be loaded, so their encryption state is not shown rather than guessed.");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [realUser]);

  if (loading || !user) {
    return (
      <p className="py-10 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
        Loading your privacy dashboard…
      </p>
    );
  }

  const encryptedCount =
    chats?.filter((c) => CLASS_COPY[c.cls].encrypted).length ?? 0;

  return (
    <div className="mx-auto w-full max-w-[680px] px-4 py-6 sm:px-6">
      <div className="flex min-h-11 items-center gap-2">
        <Link
          href="/settings"
          aria-label="Back to settings"
          className="dx-icon-btn -ml-2"
        >
          <IconChevronLeft className="h-6 w-6" />
        </Link>
        <h1 className="text-[22px] font-bold text-vk-text dark:text-vk-dark-text">
          Privacy dashboard
        </h1>
      </div>
      <p className="mt-1 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
        What is encrypted, what is not, and what the server can see.
        Checked live from your chats, not copied from a policy page.
      </p>

      <section aria-label="Your chats" className="dx-card mt-5 p-5">
        <h2 className="flex items-center gap-2 text-base font-bold text-vk-text dark:text-vk-dark-text">
          <IconLock className="h-5 w-5" /> Your chats
        </h2>
        {!realUser ? (
          <p className="mt-2 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            Log in with a real account to see which of your chats are
            end-to-end encrypted.
          </p>
        ) : chats === null ? (
          <p role="status" className="mt-2 text-sm text-vk-text-alt dark:text-vk-dark-muted">
            Checking each chat&apos;s encryption…
          </p>
        ) : (
          <>
            <p className="mt-2 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
              {encryptedCount} of {chats.length} chat
              {chats.length === 1 ? " is" : "s are"} end-to-end
              encrypted for text and captions.
            </p>
            {error && (
              <p role="alert" className="mt-2 text-sm font-medium text-vk-error dark:text-vk-error-light">
                {error}
              </p>
            )}
            {chats.length > 0 && (
              <ul className="mt-3 divide-y divide-vk-divider dark:divide-vk-dark-border">
                {chats.map(({ conversation, cls, label }) => (
                  <li
                    key={conversation.conversation_id}
                    className="py-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="min-w-0 break-words text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                        {label}
                        {conversation.other_username &&
                          conversation.kind === "dm" && (
                            <span className="font-normal text-vk-text-alt dark:text-vk-dark-muted">
                              {" "}
                              @{conversation.other_username}
                            </span>
                          )}
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${
                          CLASS_COPY[cls].encrypted
                            ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
                            : "bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
                        }`}
                      >
                        {CLASS_COPY[cls].badge}
                      </span>
                    </div>
                    <p className="mt-1 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
                      {CLASS_COPY[cls].detail}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      <section aria-label="Media" className="dx-card mt-4 p-5">
        <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
          Media is not end-to-end encrypted
        </h2>
        <p className="mt-2 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
          Photos, videos, files, voice messages, GIFs, stickers and
          shared posts are uploaded to the Dixlen server in readable
          form, in every chat type. In an encrypted DM only the
          caption text is encrypted. Anyone with server access could
          read media; treat attachments accordingly.
        </p>
      </section>

      <section aria-label="Metadata" className="dx-card mt-4 p-5">
        <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
          Metadata the server holds
        </h2>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
          <li>Who is in each conversation, and group/channel membership and roles.</li>
          <li>When messages were sent, edited, pinned, reacted to and read (read receipts), even when the text is encrypted.</li>
          <li>Typing and online presence while a chat is open.</li>
          <li>Your public encryption key, so other devices can encrypt to you. Your private key stays on your device; only an encrypted backup you create is stored.</li>
          <li>Media file names, types, sizes and voice durations.</li>
          <li>Account security events (sign-ins, password and recovery-code changes) in your audit log, which you can view in Settings.</li>
          <li>Posts, comments, likes, follows and other public or profile activity, as described on the Privacy page.</li>
        </ul>
        <p className="mt-3 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
          No email address or phone number is collected. Passwords and
          recovery codes are stored hashed, never in plain text.
        </p>
      </section>

      <section aria-label="Your controls" className="dx-card mt-4 p-5">
        <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
          Your controls on this device
        </h2>
        <ul className="mt-2 space-y-1.5 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
          <li>
            Read receipts:{" "}
            <strong className="text-vk-text dark:text-vk-dark-text">
              {prefs.readReceipts ? "on" : "off"}
            </strong>
          </li>
          <li>
            Online status:{" "}
            <strong className="text-vk-text dark:text-vk-dark-text">
              {prefs.presence === "everyone" ? "shown" : "hidden"}
            </strong>
          </li>
          <li>
            Muted words:{" "}
            <strong className="text-vk-text dark:text-vk-dark-text">
              {prefs.mutedKeywords.length}
            </strong>
          </li>
        </ul>
        <div className="mt-3 flex flex-wrap gap-x-5">
          <Link
            href="/settings#content-privacy"
            className="inline-flex min-h-11 items-center font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light"
          >
            Change these in Settings
          </Link>
          <Link
            href="/privacy"
            className="inline-flex min-h-11 items-center font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light"
          >
            Read the Privacy page
          </Link>
        </div>
      </section>
    </div>
  );
}
