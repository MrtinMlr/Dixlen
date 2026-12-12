"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { realToPostView } from "../../../components/FeedClient";
import { PostCard } from "../../../components/PostCard";
import { listRealPosts, type RealPost } from "../../../lib/posts-api";

// Post detail: the real post from the backend, in the same card as
// the feed. There is no get-post-by-id endpoint yet, so the post is
// looked up in the recent posts list; anything not found there gets
// an honest not-found state instead of a sample post.
export default function PostDetailClient({ id }: { id: string }) {
  const [post, setPost] = useState<RealPost | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setNotFound(false);
    setError("");
    listRealPosts({ limit: 60 })
      .then((posts) => {
        if (cancelled) return;
        const found = posts.find((p) => p.id === id) ?? null;
        setPost(found);
        setNotFound(!found);
      })
      .catch(() => {
        if (!cancelled) {
          setError("Could not reach the server. Check your connection and try again.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, attempt]);

  return (
    <div className="mx-auto w-full max-w-[640px]">
      <Link
        href="/"
        className="-ml-2 mb-2 inline-flex min-h-11 items-center rounded-full px-2 text-sm font-semibold text-vk-text-alt transition-colors hover:bg-vk-highlight hover:text-vk-text dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt dark:hover:text-vk-dark-text"
      >
        Back to feed
      </Link>

      {loading && (
        <div className="dx-card animate-pulse px-4 py-4 sm:px-5" aria-busy="true">
          <p className="sr-only" role="status">
            Loading post
          </p>
          <div className="flex items-center gap-3" aria-hidden="true">
            <span className="h-11 w-11 shrink-0 rounded-full bg-vk-highlight dark:bg-vk-dark-alt" />
            <span className="min-w-0 flex-1 space-y-2">
              <span className="block h-3.5 w-36 max-w-full rounded bg-vk-highlight dark:bg-vk-dark-alt" />
              <span className="block h-3 w-24 max-w-full rounded bg-vk-highlight dark:bg-vk-dark-alt" />
            </span>
          </div>
          <div className="mt-4 space-y-2" aria-hidden="true">
            <span className="block h-3.5 w-full rounded bg-vk-highlight dark:bg-vk-dark-alt" />
            <span className="block h-3.5 w-4/5 rounded bg-vk-highlight dark:bg-vk-dark-alt" />
            <span className="block h-3.5 w-3/5 rounded bg-vk-highlight dark:bg-vk-dark-alt" />
          </div>
        </div>
      )}

      {!loading && notFound && (
        <div className="dx-card px-4 py-10 text-center sm:px-5">
          <h1 className="text-lg font-bold text-vk-text dark:text-vk-dark-text">
            This post is not here
          </h1>
          <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            It may have been deleted, or the link may be wrong.
          </p>
          <Link href="/" className="dx-btn dx-btn-primary mt-4">
            Go to your feed
          </Link>
        </div>
      )}

      {!loading && !notFound && error && (
        <div className="dx-card px-4 py-10 text-center sm:px-5" role="alert">
          <h1 className="text-lg font-bold text-vk-text dark:text-vk-dark-text">
            The post could not load
          </h1>
          <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            {error}
          </p>
          <button
            type="button"
            onClick={() => setAttempt((v) => v + 1)}
            className="dx-btn dx-btn-primary mt-4"
          >
            Try again
          </button>
        </div>
      )}

      {!loading && post && (
        <PostCard post={realToPostView(post)} realPost={post} defaultCommentsOpen />
      )}
    </div>
  );
}
