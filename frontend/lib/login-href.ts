"use client";

// One way to build /login?next=… links: the FULL current path AND
// query survive the login round-trip (e.g. /search?saved=1,
// /messages/thread?id=…, /posts/?id=…), the static-export basePath
// (/Dixlen) is stripped so `next` is app-relative, and next never
// points back at /login itself (that would loop).

import { stripBasePath } from "./profile-link";

export function loginHref(next?: string): string {
  let target = next ?? "";
  if (!target && typeof window !== "undefined") {
    const { pathname, search } = window.location;
    target = `${stripBasePath(pathname)}${search}`;
  }
  // An explicit next may already carry the basePath (copied link,
  // canonical /Dixlen/posts/<id> address bar): strip it, however
  // many times doubled, or the router re-adds it -> /Dixlen/Dixlen/...
  if (target.startsWith("/")) {
    const cut = target.search(/[?#]/);
    const path = cut === -1 ? target : target.slice(0, cut);
    const rest = cut === -1 ? "" : target.slice(cut);
    target = `${stripBasePath(path)}${rest}`;
  }
  if (!target.startsWith("/") || target.startsWith("//")) target = "/";
  if (target === "/login" || target.startsWith("/login?") || target.startsWith("/login/"))
    target = "/";
  return `/login?next=${encodeURIComponent(target)}`;
}
