// Guest accounts (migration 0026): per-session ephemeral users
// minted by POST /auth/guest. A guest is a real users row (so
// feed/explore/follows/messages all work through the normal
// authenticated paths) with no password and no recovery code:
// the refresh token issued at creation is the only credential,
// and guest_expires_at caps the account's life at the refresh
// TTL. Pure helpers only, so the rules are unit-testable in Node
// (src/index.ts itself imports cloudflare:workers).

// 30 days, matching REFRESH_TOKEN_TTL_SECONDS in auth.ts: the
// refresh_expires_in in the guest response is honest, and a
// rotated refresh token can never extend a guest past this cap
// (auth + refresh both re-check guest_expires_at).
export const GUEST_TTL_MS = 30 * 24 * 60 * 60 * 1000;

// Account creation is the abuse surface (each guest is a fresh
// identity that resets per-user rate limits), so creation is
// limited per IP far tighter than login: 10 guests/hour/IP.
// Shared NATs still get a usable demo; farming identities does
// not scale. Fixed window, same approximation as ratelimit.ts.
export const GUEST_CREATION_LIMIT = 10;
export const GUEST_CREATION_WINDOW_MS = 60 * 60 * 1000;

export const GUEST_USERNAME_PREFIX = "guest_";

// guest_<8 hex> = 32 bits of suffix; the insert retries on the
// UNIQUE(username) collision, so a clash is a retry, not an
// error. Always matches validUsername (lowercase, underscore,
// 14 chars). randomBytes is injectable for tests.
export function generateGuestUsername(
  randomBytes: Uint8Array = crypto.getRandomValues(new Uint8Array(4)),
): string {
  const suffix = [...randomBytes.slice(0, 4)]
    .map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${GUEST_USERNAME_PREFIX}${suffix}`;
}

// The guest_ namespace is reserved: a registered account must
// never be able to squat or impersonate a guest identity.
export function isReservedGuestUsername(username: string): boolean {
  return username.startsWith(GUEST_USERNAME_PREFIX);
}

// Routes a guest session must never reach (403 guest_restricted,
// enforced centrally right after authentication in index.ts).
// A guest has no password to change, no recovery code to rotate,
// no 2FA to enroll (there is no password factor for it to be a
// second factor to), and account deletion is meaningless for an
// account that expires on its own. Everything else -- feed,
// explore, follows, posts, messages, profile edits, logout,
// refresh -- is the normal authenticated surface, which is the
// point of a guest session. GET /auth/totp stays allowed so
// settings can render {enabled:false} honestly.
export function isGuestRestrictedRoute(method: string, path: string): boolean {
  if (method === "DELETE" && path === "/me") return true;
  // Key material needs password re-auth (verifySensitiveAuth),
  // which a passwordless guest can never pass: 403 here instead
  // of a misleading 401 reauth prompt. GET key-backup/public-key
  // reads stay allowed.
  if (method === "PUT" && path === "/me/public-key") return true;
  if ((method === "PUT" || method === "DELETE") &&
      path === "/me/key-backup") return true;
  if (method !== "POST") return false;
  return path === "/auth/change-password" ||
    path === "/auth/recovery-code" ||
    path.startsWith("/auth/totp/");
}
