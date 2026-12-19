// Profile links are /@username everywhere (Martin, 2026-12-12),
// like youtube.com/@handle. The static GitHub Pages export cannot
// prerender every real username, so /@name is served by the exported
// 404 page (app/not-found.tsx), which parses the path with
// parseProfileRedirect() below and replaces it with the real profile
// route /u/?username=name. In-app links use profileHref(); the
// share/copy link uses shareProfileUrl(), which is origin + basePath
// aware so the same code produces
// https://mrtinmlr.github.io/Dixlen/@name today and
// https://dixlen.com/@name later with no change.
//
// This file is pure (no imports, no window access except the default
// argument of shareProfileUrl) so the redirect parsing can be
// simulated in node without a browser.

const USERNAME_RE = /^[A-Za-z0-9_]{1,30}$/;

/**
 * In-app href for a post: the query route /posts/?id=, which the
 * static export actually prerenders. Linking to /posts/<id> (not
 * prerendered) made Next's export navigation fall out to Pages'
 * 404 with the /Dixlen basePath doubled. The posts page rewrites
 * the address bar to the canonical /posts/<id> once it lands, so
 * copied links keep the pretty form.
 */
export function postHref(postId: string): string {
  return `/posts/?id=${encodeURIComponent(postId)}`;
}

/** Strip the /Dixlen basePath, however many times it was doubled. */
export function stripBasePath(pathname: string): string {
  let path = pathname || "/";
  while (path === "/Dixlen" || path.startsWith("/Dixlen/")) {
    path = path === "/Dixlen" ? "/" : path.slice("/Dixlen".length);
  }
  return path;
}

/** In-app href for a profile: the real prerendered route
 * /u/?username=name, NOT /@username. /@name is not a route in the
 * static export, so a Next <Link> to it fell out to the 404 page,
 * full-reloaded, then redirected back — the 1-2s profile loading
 * flash (Martin, 2026-12-19). The /u page rewrites the address
 * bar to canonical /@username on mount; shareProfileUrl() still
 * produces /@username for copying. */
export function profileHref(username: string): string {
  return `/u/?username=${encodeURIComponent(
    username.trim().replace(/^@/, "").toLowerCase(),
  )}`;
}

/**
 * Absolute share URL for a profile. The basePath is detected from the
 * current path (/Dixlen/... on GitHub Pages, nothing at a domain
 * root), never hard-coded, so dixlen.com works unchanged.
 */
export function shareProfileUrl(
  username: string,
  loc: { origin: string; pathname: string } = window.location,
): string {
  const base =
    loc.pathname === "/Dixlen" || loc.pathname.startsWith("/Dixlen/")
      ? "/Dixlen"
      : "";
  return `${loc.origin}${base}/@${encodeURIComponent(username.trim().replace(/^@/, ""))}`;
}

/**
 * Parse a pathname that should land on a profile and return the
 * in-app route to replace it with, or null when the path is not a
 * profile path. Handles, with or without the /Dixlen basePath and
 * with or without a trailing slash:
 *   /@name            -> /u/?username=name
 *   /Dixlen/@name     -> /u/?username=name
 *   /u/name           -> /u/?username=name   (old links to real users,
 *                                             which the static export
 *                                             cannot prerender)
 * Any existing query string is preserved after the username param.
 * Anything else (/login, /@name/extra, /@, /groups/x) returns null
 * and the caller renders the real 404.
 */
export function parseProfileRedirect(
  pathname: string,
  search = "",
): string | null {
  let path = stripBasePath(pathname || "/");
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);

  const segments = path.split("/").filter(Boolean);
  let raw: string | null = null;
  if (segments.length === 1 && segments[0].startsWith("@")) {
    raw = segments[0].slice(1);
  } else if (segments.length === 2 && segments[0] === "u") {
    raw = segments[1];
  }
  if (!raw) return null;

  let username: string;
  try {
    username = decodeURIComponent(raw);
  } catch {
    return null;
  }
  if (!USERNAME_RE.test(username)) return null;

  const params = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search,
  );
  params.delete("username");
  const rest = params.toString();
  return `/u/?username=${encodeURIComponent(username.toLowerCase())}${
    rest ? `&${rest}` : ""
  }`;
}

/** Absolute share URL for a post, basePath applied exactly once. */
export function sharePostUrl(
  postId: string,
  loc: { origin: string; pathname: string } = window.location,
): string {
  const base =
    loc.pathname === "/Dixlen" || loc.pathname.startsWith("/Dixlen/")
      ? "/Dixlen"
      : "";
  return `${loc.origin}${base}/posts/${encodeURIComponent(postId)}`;
}

/**
 * Absolute share URL for a reel deep link (/reels?id=<postId>),
 * basePath-aware like shareProfileUrl: a bare origin + /reels?id=
 * is a dead link on GitHub Pages (/Dixlen/...).
 */
export function shareReelUrl(
  postId: string,
  loc: { origin: string; pathname: string } = window.location,
): string {
  const base =
    loc.pathname === "/Dixlen" || loc.pathname.startsWith("/Dixlen/")
      ? "/Dixlen"
      : "";
  return `${loc.origin}${base}/reels?id=${encodeURIComponent(postId)}`;
}
