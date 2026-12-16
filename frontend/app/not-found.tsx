"use client";

// GitHub Pages 404 trick (Martin, 2026-12-12): profile links are
// /@username, but the static export cannot prerender every real
// username, so Pages serves this page (exported as 404.html) for
// /Dixlen/@name. It parses the pathname and replaces it with the
// real profile route /u/?username=name, preserving the query. Old
// /u/name links to real users are rescued the same way. Anything
// that is not a profile path renders the honest 404 below.
//
// The redirect uses location.replace with the basePath re-applied
// (detected from the current path), because the router cannot
// client-navigate from a document Pages served as a 404.

import Link from "next/link";
import { useEffect, useState } from "react";
import { parseProfileRedirect, stripBasePath } from "../lib/profile-link";

/** /posts/<id> -> /posts/?id=<id> (real ids are not prerendered). */
function parsePostRedirect(pathname: string, search: string): string | null {
  // Idempotent: a doubled /Dixlen/Dixlen/posts/<id> (the old
  // export-navigation bug) rescues exactly like the single form.
  let path = stripBasePath(pathname || "/");
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  const m = path.match(/^\/posts\/([^/]+)$/);
  if (!m) return null;
  let id: string;
  try { id = decodeURIComponent(m[1]); } catch { return null; }
  if (!id || id === "__none__" || id.length > 128 || /[\s/?#]/.test(id)) return null;
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  params.delete("id");
  const rest = params.toString();
  return `/posts/?id=${encodeURIComponent(id)}${rest ? `&${rest}` : ""}`;
}

/** Alias routes people type: /explore, /create, /settings/profile. */
function parseAliasRedirect(pathname: string, search: string): string | null {
  let path = stripBasePath(pathname || "/");
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  if (path === "/explore" || path === "/discover") {
    const q = params.get("q");
    return q ? `/search?q=${encodeURIComponent(q)}` : "/search";
  }
  if (path === "/create") {
    const kind = params.get("kind");
    return kind ? `/create/?kind=${encodeURIComponent(kind)}` : "/create/";
  }
  if (path === "/settings/profile") return "/settings#edit-profile";
  if (path === "/signup" || path === "/sign-up") {
    const rest = params.toString();
    return rest ? `/register/?${rest}` : "/register/";
  }
  return null;
}

export default function NotFound() {
  const [redirecting, setRedirecting] = useState<"profile" | "post" | "page" | null>(null);

  useEffect(() => {
    const postTarget = parsePostRedirect(
      window.location.pathname,
      window.location.search,
    );
    const aliasTarget = parseAliasRedirect(
      window.location.pathname,
      window.location.search,
    );
    const target =
      postTarget ??
      aliasTarget ??
      parseProfileRedirect(window.location.pathname, window.location.search);
    if (!target) return;
    setRedirecting(postTarget ? "post" : aliasTarget ? "page" : "profile");
    const base = window.location.pathname.startsWith("/Dixlen/")
      ? "/Dixlen"
      : "";
    window.location.replace(`${base}${target}`);
  }, []);

  if (redirecting) {
    return (
      <div
        className="flex min-h-[50dvh] flex-col items-center justify-center gap-4 px-4"
        aria-busy="true"
        aria-label={redirecting === "post" ? "Opening post" : redirecting === "page" ? "Opening page" : "Opening profile"}
      >
        <span className="h-6 w-6 animate-spin rounded-full border-[3px] border-vk-border border-t-vk-violet dark:border-vk-dark-border dark:border-t-vk-violet" />
        <p className="text-sm font-medium text-vk-text-alt dark:text-vk-dark-muted">
          {redirecting === "post" ? "Opening post…" : redirecting === "page" ? "Opening page…" : "Opening profile…"}
        </p>
      </div>
    );
  }

  return (
    <div className="dx-card mx-auto max-w-xl px-6 py-12 text-center">
      <h1 className="text-xl font-bold text-vk-text dark:text-vk-dark-text">
        This page does not exist
      </h1>
      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
        The link may be old, or the page may have moved.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Link href="/" className="dx-btn dx-btn-primary min-h-11 px-5">
          Go to the feed
        </Link>
        <Link href="/search" className="dx-btn dx-btn-secondary min-h-11 px-5">
          Explore
        </Link>
      </div>
    </div>
  );
}
