"use client";

// One way to build /login?next=… links: the FULL current path AND
// query survive the login round-trip (e.g. /search?saved=1,
// /messages/thread?id=…, /posts/?id=…), the static-export basePath
// (/Dixlen) is stripped so `next` is app-relative, and next never
// points back at /login itself (that would loop).

export function loginHref(next?: string): string {
  let target = next ?? "";
  if (!target && typeof window !== "undefined") {
    const { pathname, search } = window.location;
    target = `${pathname.replace(/^\/Dixlen(?=\/|$)/, "") || "/"}${search}`;
  }
  if (!target.startsWith("/") || target.startsWith("//")) target = "/";
  if (target === "/login" || target.startsWith("/login?") || target.startsWith("/login/"))
    target = "/";
  return `/login?next=${encodeURIComponent(target)}`;
}
