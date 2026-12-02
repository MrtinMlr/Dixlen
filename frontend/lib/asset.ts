// Asset URLs that work under the GitHub Pages basePath AND in the normal app.
//
// The demo is served from /Dixlen on GitHub Pages (basePath '/Dixlen' in
// next.config.ts); the normal app runs at the domain root (no basePath).
// Plain <img src> and CSS url() do NOT get Next's automatic basePath
// prefix — only <Link> / router navigation and <script>/<link> tags do —
// so every image the app references by a root-relative path ("/vk/...",
// "/landing-community.jpg", ...) 404s on Pages: the browser asks for
// mrtinmlr.github.io/vk/... instead of mrtinmlr.github.io/Dixlen/vk/....
// (next/image with `unoptimized` also passes src through untouched.)
//
// Every image URL in the app must go through assetUrl(): demo-data
// tables, demo-art helpers, and every literal "/vk/..." fallback in a
// component. IS_DEMO is inlined at build time (see lib/demo.ts), so in
// the normal build BASE_PATH is "" and assetUrl() is the identity
// function — dead-code-eliminated, zero runtime cost, zero behaviour
// change. The "/Dixlen" here must stay in sync with the demo branch of
// next.config.ts; both are set by the same demo build (NEXT_PUBLIC_DEMO=1).
import { IS_DEMO } from "./demo";

export const BASE_PATH = IS_DEMO ? "/Dixlen" : "";

// Prefix a root-relative app asset path with the base path. Absolute
// URLs (remote images, user-pasted links) and data:/blob: URLs pass
// through untouched, and a path that already carries the prefix is
// returned as-is, so wrapping a value twice is harmless.
export function assetUrl(path: string): string {
  if (!path) return path;
  if (
    path.startsWith("http://") ||
    path.startsWith("https://") ||
    path.startsWith("data:") ||
    path.startsWith("blob:")
  ) {
    return path;
  }
  if (BASE_PATH && (path === BASE_PATH || path.startsWith(`${BASE_PATH}/`))) {
    return path;
  }
  return `${BASE_PATH}${path}`;
}
