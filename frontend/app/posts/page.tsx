"use client";

// Post view route behind /posts/<id> links (audit-6): the static
// GitHub Pages export cannot prerender a page per real post id, so
// Pages serves the exported 404 page for /Dixlen/posts/<id>, which
// redirects here as /posts/?id=<id> (app/not-found.tsx), exactly like
// /@username -> /u/?username=. In-app "Open post" links keep the
// canonical /posts/<id> href; the client router / 404 rescue lands
// here either way. Logged out, the Shell gate sends guests to
// /login?next=/posts (pathname only, query dropped), so the id is
// stashed in sessionStorage for AuthForms to restore after login.

import { Suspense, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import PostDetailClient from "./[id]/PostDetailClient";

const PENDING_POST_KEY = "dixlen:pending-post-id";

function PostFromQuery() {
  const searchParams = useSearchParams();
  const id = (searchParams.get("id") ?? "").trim();
  // Canonical post URL: /posts/?id= is only the static export's
  // internal route. Rewrite the address bar to /posts/<id>
  // (basePath-aware) without navigating, so copied links carry the
  // canonical form; a reload is served by the 404 redirect back here.
  useEffect(() => {
    if (!id || id === "__none__") return;
    try {
      window.sessionStorage.setItem(PENDING_POST_KEY, id);
    } catch {
      /* storage unavailable; logged-in view still works */
    }
    const base = window.location.pathname.startsWith("/Dixlen/")
      ? "/Dixlen"
      : "";
    const rest = new URLSearchParams(window.location.search);
    rest.delete("id");
    const query = rest.toString();
    const canonical = `${base}/posts/${encodeURIComponent(id)}${query ? `?${query}` : ""}`;
    if (window.location.pathname + window.location.search !== canonical) {
      window.history.replaceState(window.history.state, "", canonical);
    }
  }, [id]);
  if (!id || id === "__none__") {
    return (
      <div className="dx-card mx-auto max-w-[640px] px-4 py-10 text-center sm:px-5">
        <h1 className="text-lg font-bold text-vk-text dark:text-vk-dark-text">
          This post is not here
        </h1>
        <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
          This link does not name a post. It may be old, or the post may
          have been deleted.
        </p>
      </div>
    );
  }
  return <PostDetailClient id={id} />;
}

export default function PostQueryPage() {
  return (
    <Suspense
      fallback={
        <p className="py-10 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
          Loading post…
        </p>
      }
    >
      <PostFromQuery />
    </Suspense>
  );
}
