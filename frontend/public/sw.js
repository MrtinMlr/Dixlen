/* Dixlen service worker.
 *
 * Scope: registered from the app root, so on GitHub Pages its scope
 * is /Dixlen/ and at a domain root it is /. All paths below are
 * resolved relative to that scope — never hard-code /Dixlen here.
 *
 * What it caches (and only this):
 *   - the offline fallback page and the PWA icons (precache)
 *   - Next.js build assets under _next/static/ (hashed, immutable)
 *   - the app-shell HTML for "/" (network-first, cache is fallback)
 *
 * What it NEVER caches: API responses (the API is a different origin,
 * dixlen-api.dixlen.workers.dev, and is skipped outright), auth pages
 * (/login, /register), user media (images/video/audio destinations
 * and everything under vk/), and any non-GET request.
 *
 * Updates: bump VERSION to ship a new worker. The new worker waits;
 * the page posts SKIP_WAITING (see components/ServiceWorkerRegister)
 * and activation deletes every older dixlen-* cache. No forced reload.
 */
const VERSION = "v11-20261219";
const SHELL_CACHE = `dixlen-shell-${VERSION}`;
const STATIC_CACHE = `dixlen-static-${VERSION}`;
const KEEP = [SHELL_CACHE, STATIC_CACHE];

const SCOPE_PATH = new URL(self.registration.scope).pathname; // "/Dixlen/" or "/"

// Path relative to the scope, without a leading slash: "" for the
// app root, "login/" for the login page, "_next/static/..." etc.
function scopeRelative(url) {
  if (!url.pathname.startsWith(SCOPE_PATH)) return null;
  return url.pathname.slice(SCOPE_PATH.length);
}

const PRECACHE = [
  "offline.html",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
  "icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) =>
      // Relative to the worker script URL, so basePath just works.
      cache.addAll(PRECACHE),
    ),
  );
  // No skipWaiting() here: a new version waits until the page asks
  // (SKIP_WAITING message) so an open tab is never swapped mid-use.
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith("dixlen-") && !KEEP.includes(name))
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

function isAuthPath(rel) {
  return (
    rel === "login" ||
    rel.startsWith("login/") ||
    rel === "register" ||
    rel.startsWith("register/")
  );
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  // Cross-origin (API, user media CDNs, fonts): never touch.
  if (url.origin !== self.location.origin) return;

  const rel = scopeRelative(url);
  if (rel === null) return; // outside our scope (other Pages sites)

  // Auth and API-shaped paths: network only, never cached.
  if (isAuthPath(rel) || rel.startsWith("api/")) return;

  // Navigations: network-first so a deploy is picked up immediately.
  // Only the app root shell is kept as an offline fallback; every
  // other route falls back to the offline page (its HTML is a
  // login-gated shell and stale copies help nobody).
  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          if (response.ok && rel === "") {
            const cache = await caches.open(SHELL_CACHE);
            cache.put("./", response.clone());
          }
          return response;
        } catch {
          const cache = await caches.open(SHELL_CACHE);
          if (rel === "") {
            const shell = await cache.match("./");
            if (shell) return shell;
          }
          const offline = await cache.match("offline.html");
          if (offline) return offline;
          throw new Error("offline and no fallback cached");
        }
      })(),
    );
    return;
  }

  // Hashed build assets only. Images/video/audio (user media, vk/
  // artwork) are deliberately not runtime-cached.
  if (rel.startsWith("_next/static/")) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(STATIC_CACHE);
        const hit = await cache.match(request);
        if (hit) return hit;
        const response = await fetch(request);
        if (response.ok) cache.put(request, response.clone());
        return response;
      })(),
    );
  }
  // Everything else: default network handling, no caching.
});
