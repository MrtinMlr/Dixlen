"use client";

import { useState } from "react";
import { api, ApiError, type PostView } from "../lib/api";
import { useAuth } from "../lib/auth";
import { Avatar } from "./Avatar";
import { IconCamera } from "./icons";

const MAX_BODY = 5000;

export function Composer({
  onPosted,
  groupId,
}: {
  onPosted: (post: PostView) => void;
  /** Post into this group (API group_id). */
  groupId?: string;
}) {
  const { user, token } = useAuth();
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

  return (
    <section className="rounded-xl bg-white shadow-vk-card dark:bg-vk-dark-card">
      {/* Status is the only post type the API supports. */}
      <div className="flex border-b border-vk-divider dark:border-vk-dark-border">
        <span className="border-b-4 border-vk-cyan px-6 py-4 text-sm font-bold text-vk-text dark:text-vk-dark-text">
          Status
        </span>
      </div>

      <div className="p-5 sm:p-7">
        <div className="flex gap-3">
          <Avatar
            username={user.username}
            displayName={user.display_name}
            avatarUrl={user.avatar_url}
          />
          <div className="min-w-0 flex-1">
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={3}
              maxLength={MAX_BODY}
              placeholder={`Hi ${user.display_name ?? user.username}! Share your post here…`}
              className="w-full resize-none rounded-xl border border-transparent bg-vk-card-alt px-3 py-2 text-[15px] font-medium leading-6 text-vk-text outline-none placeholder:text-vk-text-alt2 focus:border-vk-violet focus:bg-white dark:bg-vk-dark-alt dark:text-vk-dark-text dark:focus:bg-vk-dark-card"
            />
            <p className="mt-1 text-right text-xs font-bold text-vk-text-alt2">
              {body.length}/{MAX_BODY}
            </p>

            {showImage && (
              <input
                type="url"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="Image URL (optional) — paste a link to an image"
                className="mt-2 h-[54px] w-full rounded-xl border border-vk-border bg-vk-card-alt px-[18px] text-base font-bold outline-none placeholder:text-sm placeholder:font-medium placeholder:text-vk-text-alt2 focus:border-vk-violet dark:border-vk-dark-border dark:bg-vk-dark-alt dark:text-vk-dark-text"
              />
            )}

            {error && (
              <p role="alert" className="mt-2 text-sm font-bold text-vk-error">
                {error}
              </p>
            )}
            {justEarned && (
              <p className="mt-2 text-sm font-bold text-amber-600 dark:text-amber-400">
                +10 points earned!
              </p>
            )}
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between border-t border-vk-divider pt-4 dark:border-vk-dark-border">
          <button
            type="button"
            onClick={() => setShowImage((v) => !v)}
            aria-label={showImage ? "Remove image" : "Add image"}
            title={showImage ? "Remove image" : "Add image"}
            className={`flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
              showImage
                ? "bg-vk-cyan text-white shadow-vk-btn-cyan"
                : "text-vk-text-alt2 hover:bg-vk-highlight hover:text-vk-text dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
            }`}
          >
            <IconCamera className="h-5 w-5" />
          </button>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={discard}
              className="text-sm font-bold text-vk-text-alt transition-colors hover:text-vk-text dark:text-vk-dark-muted dark:hover:text-vk-dark-text"
            >
              Discard
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={!body.trim() || posting}
              className="h-12 rounded-[10px] bg-vk-violet px-6 text-sm font-bold text-white shadow-vk-btn-violet transition-colors hover:bg-vk-violet-hover disabled:cursor-not-allowed disabled:opacity-40"
            >
              {posting ? "Posting…" : "Post"}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
