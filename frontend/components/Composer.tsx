"use client";

import Link from "next/link";
import { useState } from "react";
import { api, ApiError, type PostView } from "../lib/api";
import { useAuth } from "../lib/auth";
import {
  IconBook,
  IconCamera,
  IconHashtag,
  IconPen,
  IconPoll,
} from "./icons";

// The template's .quick-post composer: three tabs (Status / Blog Post /
// Poll, each 1/3 width, 65px tall, dividers 1x20px #EAEAF5, active
// border-bottom 4px #23D2E2), a borderless textarea on #FCFCFD with a
// remaining/1000 counter, and a footer (min-height 76px, border-top
// #EAEAF5) with action icons on the left and 80px Discard / Post
// buttons on the right. No avatar next to the textarea. Blog Post and
// Poll are honest dead ends: the API has no blog-post or poll endpoint
// yet, so those tabs say so instead of pretending to work.

const MAX_BODY = 1000;

type Tab = "status" | "blog" | "poll";

const TABS: { key: Tab; label: string; icon: React.ReactNode }[] = [
  { key: "status", label: "Status", icon: <IconPen className="h-5 w-5" /> },
  { key: "blog", label: "Blog Post", icon: <IconBook className="h-5 w-5" /> },
  { key: "poll", label: "Poll", icon: <IconPoll className="h-5 w-5" /> },
];

export function Composer({
  onPosted,
  groupId,
}: {
  onPosted: (post: PostView) => void;
  /** Post into this group (API group_id). */
  groupId?: string;
}) {
  const { user, token } = useAuth();
  const [tab, setTab] = useState<Tab>("status");
  const [body, setBody] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [showImage, setShowImage] = useState(false);
  const [error, setError] = useState("");
  const [posting, setPosting] = useState(false);
  const [justEarned, setJustEarned] = useState(false);

  // Signed-in only: guests are gated out at the Shell / server feed
  // gate and never reach the composer.
  if (!user || !token) return null;

  const submit = async () => {
    const text = body.trim();
    if (!text || posting) return;
    setError("");
    setPosting(true);
    try {
      const post = await api.createPost(token, {
        body: text,
        image_url: imageUrl.trim() ? imageUrl.trim() : undefined,
        group_id: groupId,
      });
      setBody("");
      setImageUrl("");
      setShowImage(false);
      onPosted(post);
      setJustEarned(true);
      window.setTimeout(() => setJustEarned(false), 4000);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not post. Try again.",
      );
    } finally {
      setPosting(false);
    }
  };

  const discard = () => {
    setBody("");
    setImageUrl("");
    setShowImage(false);
    setError("");
  };

  const insertHashtag = () => {
    setBody((prev) => (prev ? `${prev} #` : "#"));
  };

  return (
    <section className="rounded-xl bg-white shadow-vk-card dark:bg-vk-dark-card">
      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Post type"
        className="flex h-20 items-center border-b border-vk-divider px-7 dark:border-vk-dark-border"
      >
        {TABS.map((t, i) => {
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(t.key)}
              className={`relative flex h-[65px] w-1/3 items-center justify-center gap-4 border-b-4 text-sm font-bold transition-colors ${
                active
                  ? "border-vk-cyan text-vk-text dark:text-vk-dark-text"
                  : "border-transparent text-vk-text-alt2 hover:text-vk-text dark:text-vk-dark-muted dark:hover:text-vk-dark-text"
              }`}
            >
              <span className={active ? "text-vk-text dark:text-vk-dark-text" : "text-vk-text-alt2"}>
                {t.icon}
              </span>
              {t.label}
              {i < TABS.length - 1 && (
                <span
                  aria-hidden="true"
                  className="absolute right-0 top-1/2 h-5 w-px -translate-y-1/2 bg-vk-divider dark:bg-vk-dark-border"
                />
              )}
            </button>
          );
        })}
      </div>

      {tab === "status" ? (
        <>
          <div>
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={3}
              maxLength={MAX_BODY}
              placeholder={`Hi ${user.display_name ?? user.username}! Share your post here…`}
              aria-label="Write a post"
              className="w-full resize-none bg-vk-card-alt px-7 py-4 text-[15px] font-medium leading-6 text-vk-text outline-none placeholder:font-medium placeholder:text-vk-text-alt2 dark:bg-vk-dark-alt dark:text-vk-dark-text"
            />
            <p className="bg-vk-card-alt px-7 pb-3 text-right text-xs font-bold text-vk-text-alt2 dark:bg-vk-dark-alt">
              {MAX_BODY - body.length}/{MAX_BODY}
            </p>

            {showImage && (
              <div className="bg-vk-card-alt px-7 pb-4 dark:bg-vk-dark-alt">
                <input
                  type="url"
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                  placeholder="Image URL (optional) — paste a link to an image"
                  className="h-[54px] w-full rounded-xl border border-vk-border bg-white px-[18px] text-base font-bold outline-none placeholder:text-sm placeholder:font-medium placeholder:text-vk-text-alt2 focus:border-vk-violet dark:border-vk-dark-border dark:bg-vk-dark-card dark:text-vk-dark-text"
                />
              </div>
            )}

            {error && (
              <p role="alert" className="bg-vk-card-alt px-7 pb-3 text-sm font-bold text-vk-error dark:bg-vk-dark-alt">
                {error}
              </p>
            )}
            {justEarned && (
              <p className="bg-vk-card-alt px-7 pb-3 text-sm font-bold text-amber-600 dark:bg-vk-dark-alt dark:text-amber-400">
                +10 points earned!
              </p>
            )}
          </div>

          <div className="flex min-h-[76px] items-center justify-between border-t border-vk-divider px-7 dark:border-vk-dark-border">
            <div className="flex items-center">
              <button
                type="button"
                onClick={() => setShowImage((v) => !v)}
                aria-label={showImage ? "Remove image" : "Add image"}
                title={showImage ? "Remove image" : "Add image"}
                className={`mr-[22px] flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
                  showImage
                    ? "bg-vk-cyan text-white shadow-vk-btn-cyan"
                    : "text-vk-text-alt2 hover:text-vk-text dark:text-vk-dark-muted dark:hover:text-vk-dark-text"
                }`}
              >
                <IconCamera className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={insertHashtag}
                aria-label="Insert hashtag"
                title="Insert hashtag"
                className="flex h-10 w-10 items-center justify-center rounded-xl text-vk-text-alt2 transition-colors hover:text-vk-text dark:text-vk-dark-muted dark:hover:text-vk-dark-text"
              >
                <IconHashtag className="h-5 w-5" />
              </button>
            </div>
            <div className="flex items-center">
              <button
                type="button"
                onClick={discard}
                className="mr-1.5 h-12 w-20 text-sm font-bold text-vk-text-alt2 transition-colors hover:text-vk-text dark:text-vk-dark-muted dark:hover:text-vk-dark-text"
              >
                Discard
              </button>
              <button
                type="button"
                onClick={() => void submit()}
                disabled={!body.trim() || posting}
                className="h-12 w-20 rounded-[10px] bg-vk-violet text-sm font-bold text-white shadow-vk-btn-violet transition-colors hover:bg-vk-violet-hover disabled:cursor-not-allowed disabled:opacity-40"
              >
                {posting ? "Posting…" : "Post"}
              </button>
            </div>
          </div>
        </>
      ) : tab === "blog" ? (
        <div className="px-7 py-8">
          <p className="text-sm font-medium leading-6 text-vk-text-alt">
            Blog posts live on the blog — write one there and it shows up
            in the feed.
          </p>
          <Link
            href="/blog"
            className="mt-4 inline-flex h-12 items-center rounded-[10px] bg-vk-violet px-6 text-sm font-bold text-white shadow-vk-btn-violet transition-colors hover:bg-vk-violet-hover"
          >
            Go to the blog
          </Link>
        </div>
      ) : (
        <div className="px-7 py-8">
          <p className="text-sm font-medium leading-6 text-vk-text-alt">
            Polls aren’t available yet — they’re coming with the next
            update. For now, ask the question as a status post.
          </p>
          <button
            type="button"
            onClick={() => setTab("status")}
            className="mt-4 inline-flex h-12 items-center rounded-[10px] bg-vk-violet px-6 text-sm font-bold text-white shadow-vk-btn-violet transition-colors hover:bg-vk-violet-hover"
          >
            Write a status instead
          </button>
        </div>
      )}
    </section>
  );
}
