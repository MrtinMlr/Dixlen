// Normalize a usePathname() value for route comparisons.
//
// With trailingSlash: true (the GitHub Pages demo) usePathname()
// returns "/login/" — with a trailing slash — so exact comparisons
// like PUBLIC_PATHS.includes(pathname) or pathname === "/login" fail
// and the shell renders its loading state instead of the page. Strip
// one trailing slash (never the root "/") so the same checks work with
// or without trailingSlash. Null (router not ready) passes through.
// Generic so a `string` input still types as `string` at call sites.
export function normalizePathname<T extends string | null>(pathname: T): T {
  if (!pathname) return pathname;
  return (pathname.length > 1 ? pathname.replace(/\/$/, "") : pathname) as T;
}
