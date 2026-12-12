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
import { parseProfileRedirect } from "../lib/profile-link";

export default function NotFound() {
  const [redirecting, setRedirecting] = useState(false);

  useEffect(() => {
    const target = parseProfileRedirect(
      window.location.pathname,
      window.location.search,
    );
    if (!target) return;
    setRedirecting(true);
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
        aria-label="Opening profile"
      >
        <span className="h-6 w-6 animate-spin rounded-full border-[3px] border-vk-border border-t-vk-violet dark:border-vk-dark-border dark:border-t-vk-violet" />
        <p className="text-sm font-medium text-vk-text-alt dark:text-vk-dark-muted">
          Opening profile…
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
      <Link href="/" className="dx-btn dx-btn-primary mt-6">
        Go to the feed
      </Link>
    </div>
  );
}
