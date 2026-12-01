"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PostCard } from "../../../components/PostCard";
import { api, ApiError, type PostView } from "../../../lib/api";
import { useAuth } from "../../../lib/auth";

// Post detail: the full PostCard with all comments open, plus the same
// comment composer PostCard already provides (comments are loaded and
// rendered inside PostCard — no second comment system here).
export default function PostDetailClient({ id }: { id: string }) {
  const { token } = useAuth();
  const [post, setPost] = useState<PostView | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setNotFound(false);
    api
      .post(id, token)
      .then((res) => {
        if (!cancelled) setPost(res.post);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 404) setNotFound(true);
        else
          setError(err instanceof ApiError ? err.message : "Could not load the post.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, token]);

  if (loading) {
    return (
      <p className="py-10 text-center text-sm font-medium text-vk-text-alt">
        Loading post…
      </p>
    );
  }

  if (notFound || !post) {
    return (
      <div className="mx-auto max-w-2xl rounded-xl bg-white px-4 py-16 text-center shadow-vk-card dark:bg-vk-dark-card">
        <h1 className="text-2xl font-bold text-vk-text dark:text-vk-dark-text">
          No post here
        </h1>
        <p className="mt-2 font-medium text-vk-text-alt">
          {error || "There is no post with that address on Dixlen."}
        </p>
        <Link
          href="/"
          className="mt-6 inline-block h-12 rounded-[10px] bg-vk-violet px-5 py-3 text-sm font-bold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
        >
          Back to the feed
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl">
      <Link
        href="/"
        className="mb-4 inline-block text-sm font-bold text-vk-cyan-dark hover:underline"
      >
        ← Back to the feed
      </Link>
      <PostCard post={post} defaultCommentsOpen />
    </div>
  );
}
