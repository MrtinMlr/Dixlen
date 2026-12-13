"use client";

// Scheduled posts + Insights panels for Settings (Martin,
// 2026-12-12). Both are author-only backend surfaces: scheduled
// posts stay hidden from everyone (including the author's own
// profile grid) until their publish time, and insights are the
// real view/like/repost/share counts for published posts and
// reels. No demographics exist, so none are shown.

import { useCallback, useEffect, useState } from "react";
import {
  deleteRealPost,
  getMyInsights,
  listScheduledPosts,
  publishScheduledNow,
  type PostInsights,
  type RealPost,
} from "../lib/posts-api";
import { RealApiError } from "../lib/real-api";

function formatWhen(ts: number): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(ts));
}

function errorText(err: unknown, fallback: string): string {
  if (!(err instanceof RealApiError)) return fallback;
  // Raw server strings ("Server error. Please retry.", storage /
  // quota internals) never reach the user; 5xx and timeouts get
  // plain copy with the retry the panel now offers.
  if (err.status === 0 || err.status >= 500) {
    return "The Dixlen server could not answer just now. Nothing is lost — try again in a moment.";
  }
  const msg = err.message.trim();
  return /^[A-Z][^_]*[.!]$/.test(msg) && !/request failed/i.test(msg)
    ? msg
    : fallback;
}

const mutedCls =
  "text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted";
const errorCls =
  "rounded-[10px] border border-vk-error/30 bg-red-50 px-4 py-3 text-sm font-medium text-vk-error dark:text-vk-error-light dark:bg-red-950/40";

export function ScheduledPanel() {
  const [posts, setPosts] = useState<RealPost[] | null>(null);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setPosts(await listScheduledPosts());
      setError("");
    } catch (err) {
      setError(errorText(err, "Your scheduled posts could not be loaded."));
    }
  }, []);

  useEffect(() => {
    void load();
    const onScheduled = () => void load();
    window.addEventListener("dixlen:post-scheduled", onScheduled);
    return () =>
      window.removeEventListener("dixlen:post-scheduled", onScheduled);
  }, [load]);

  const act = async (post: RealPost, action: "publish" | "delete") => {
    if (busyId) return;
    setBusyId(post.id);
    setError("");
    try {
      if (action === "publish") await publishScheduledNow(post.id);
      else await deleteRealPost(post.id);
      setPosts((prev) => (prev ?? []).filter((p) => p.id !== post.id));
      setConfirmDeleteId(null);
    } catch (err) {
      setError(
        errorText(
          err,
          action === "publish"
            ? "Could not publish this post now. Try again."
            : "Could not delete this scheduled post. Try again.",
        ),
      );
    } finally {
      setBusyId(null);
    }
  };

  if (posts === null && !error) {
    return <p className={mutedCls}>Loading your scheduled posts…</p>;
  }
  return (
    <div className="space-y-3">
      <p className={mutedCls}>
        Scheduled posts and reels stay hidden from everyone, including
        your profile, until their publish time. Then they appear on
        their own.
      </p>
      {error && (
        <p role="alert" className={errorCls}>
          {error}
        </p>
      )}
      {posts !== null && posts.length === 0 && (
        <p className={mutedCls}>
          Nothing scheduled. When you create a post or reel, turn on
          “Schedule for later” and pick a time.
        </p>
      )}
      {posts !== null && posts.length > 0 && (
        <ul className="divide-y divide-vk-divider dark:divide-vk-dark-border">
          {posts.map((post) => (
            <li key={post.id} className="flex gap-3 py-3">
              {post.media_url && !post.media_type?.startsWith("video/") ? (
                <img
                  src={post.media_url}
                  alt={post.caption ? `Scheduled ${post.kind}: ${post.caption}` : `Scheduled ${post.kind} photo`}
                  className="h-14 w-14 shrink-0 rounded-[10px] object-cover"
                />
              ) : (
                <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[10px] bg-vk-highlight text-xs font-semibold capitalize text-vk-text-alt dark:bg-vk-dark-alt dark:text-vk-dark-muted">
                  {post.kind}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 break-words text-sm font-medium text-vk-text dark:text-vk-dark-text">
                  {post.caption || `Scheduled ${post.kind}`}
                </p>
                <p className="mt-0.5 text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                  Publishes {formatWhen(post.publish_at ?? post.created_at)}
                </p>
                <div className="mt-1 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busyId === post.id}
                    onClick={() => void act(post, "publish")}
                    className="dx-btn dx-btn-secondary min-h-11 px-4 text-sm"
                  >
                    {busyId === post.id ? "Working…" : "Publish now"}
                  </button>
                  {confirmDeleteId === post.id ? (
                    <>
                      <button
                        type="button"
                        disabled={busyId === post.id}
                        onClick={() => void act(post, "delete")}
                        className="dx-btn min-h-11 bg-vk-error px-4 text-sm font-semibold text-white"
                      >
                        Delete for good
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="dx-btn dx-btn-outline min-h-11 px-4 text-sm"
                      >
                        Keep
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(post.id)}
                      className="dx-btn dx-btn-outline min-h-11 px-4 text-sm"
                    >
                      Delete
                    </button>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function InsightsPanel() {
  const [data, setData] = useState<PostInsights | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await getMyInsights(50));
      setError("");
    } catch (err) {
      // Keep any numbers already on screen; only a cold failure
      // replaces the panel with the error + retry state.
      setError(errorText(err, "Your insights could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!data && loading && !error) {
    return <p className={mutedCls}>Counting views, likes and shares…</p>;
  }
  if (!data) {
    return (
      <div role="alert" className={errorCls}>
        <p>{error || "Your insights could not be loaded."}</p>
        <button
          type="button"
          disabled={loading}
          aria-busy={loading}
          onClick={() => void load()}
          className="dx-btn dx-btn-primary mt-3 min-h-11 px-5 disabled:opacity-50"
        >
          {loading ? "Trying again…" : "Try again"}
        </button>
      </div>
    );
  }
  const t = data.totals;
  const tiles: { label: string; value: number }[] = [
    { label: "Views", value: t.view_count },
    { label: "Likes", value: t.like_count },
    { label: "Reposts", value: t.repost_count },
    { label: "Shares", value: t.share_count },
    { label: "Posts & reels", value: t.post_count },
    { label: "Followers", value: t.follower_count },
  ];
  return (
    <div className="space-y-4">
      {error && (
        <div role="alert" className={errorCls}>
          <p>{error} Showing the last numbers that loaded.</p>
          <button
            type="button"
            disabled={loading}
            aria-busy={loading}
            onClick={() => void load()}
            className="dx-btn dx-btn-primary mt-3 min-h-11 px-5 disabled:opacity-50"
          >
            {loading ? "Trying again…" : "Try again"}
          </button>
        </div>
      )}
      <p className={mutedCls}>
        Real counts for your published posts and reels. Shares count
        share-to-chat plus copy-link shares; your own views and shares
        do not count.
        {t.scheduled_count > 0
          ? ` ${t.scheduled_count} scheduled ${t.scheduled_count === 1 ? "post is" : "posts are"} not counted until published.`
          : ""}
      </p>
      <dl className="grid grid-cols-3 gap-2">
        {tiles.map((tile) => (
          <div
            key={tile.label}
            className="rounded-[12px] bg-vk-highlight px-3 py-3 text-center dark:bg-vk-dark-alt"
          >
            <dd className="text-lg font-bold tabular-nums text-vk-text dark:text-vk-dark-text">
              {tile.value.toLocaleString()}
            </dd>
            <dt className="mt-0.5 text-xs font-medium text-vk-text-alt dark:text-vk-dark-muted">
              {tile.label}
            </dt>
          </div>
        ))}
      </dl>
      {data.posts.length === 0 ? (
        <p className={mutedCls}>
          Nothing published yet. Publish a post or reel and its numbers
          show up here.
        </p>
      ) : (
        <ul className="divide-y divide-vk-divider dark:divide-vk-dark-border">
          {data.posts.map((post) => (
            <li key={post.id} className="flex gap-3 py-3">
              {post.media_url && !post.media_type?.startsWith("video/") ? (
                <img
                  src={post.media_url}
                  alt={post.caption ? `${post.kind}: ${post.caption}` : `${post.kind} photo`}
                  className="h-12 w-12 shrink-0 rounded-[10px] object-cover"
                />
              ) : (
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[10px] bg-vk-highlight text-xs font-semibold capitalize text-vk-text-alt dark:bg-vk-dark-alt dark:text-vk-dark-muted">
                  {post.kind}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="line-clamp-1 break-words text-sm font-medium text-vk-text dark:text-vk-dark-text">
                  {post.caption || `${post.kind === "reel" ? "Reel" : "Post"} · ${formatWhen(post.publish_at)}`}
                </p>
                <p className="mt-0.5 text-[13px] tabular-nums text-vk-text-alt dark:text-vk-dark-muted">
                  {post.view_count.toLocaleString()} views ·{" "}
                  {post.like_count.toLocaleString()} likes ·{" "}
                  {post.repost_count.toLocaleString()} reposts ·{" "}
                  {post.share_count.toLocaleString()} shares
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
