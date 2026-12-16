export function validUsername(username: unknown): username is string {
  return typeof username === "string" && /^[a-z0-9_]{3,24}$/.test(username);
}

// Reserved usernames: staff/system identities, the product name,
// the seeded AI/tool bots and the founder handle. Registering,
// renaming or guest-upgrading into any of these is impersonation
// (the founder badge is username === 'mart1n'), so all three paths
// reject them. Existing accounts with these names are untouched:
// a rename to the SAME name is a no-op before this check runs.
export const RESERVED_USERNAMES = new Set([
  "admin", "administrator", "support", "dixlen", "claude",
  "chatgpt", "gif", "system", "root", "moderator", "mod", "staff",
  "team", "official", "help", "security", "abuse", "postmaster",
  "webmaster", "info", "contact", "api", "www", "mail", "bot",
  "ai", "gemini", "grok", "deepseek", "openai", "meta",
  "instagram", "telegram", "mart1n", "dixlen_official",
  "dixlen_support", "dixlen_admin",
]);
export function isReservedUsername(username: string): boolean {
  return RESERVED_USERNAMES.has(username.toLowerCase());
}

// Explicit signup consent: the register checkbox ("I am 13 or
// older and agree to Terms and Privacy") sends age_confirmed:true.
// Strictly the boolean true — missing, false, "true", 1 all reject.
export function validSignupConsent(value: unknown): value is true {
  return value === true;
}

export function validPassword(password: unknown): password is string {
  return typeof password === "string" && password.length >= 8 && password.length <= 128;
}

export function validDisplayName(name: unknown): name is string {
  return typeof name === "string" && name.trim().length >= 1 && name.trim().length <= 50;
}

export function validMessageBody(body: unknown): body is string {
  return typeof body === "string" && body.trim().length >= 1 && body.length <= 4000;
}

export function validClientId(id: unknown): id is string {
  return typeof id === "string" && id.length >= 8 && id.length <= 64;
}

export function validBio(bio: unknown): bio is string {
  return typeof bio === "string" && bio.trim().length <= 280;
}

export function validTitle(title: unknown): title is string {
  return typeof title === "string" && title.trim().length >= 1 && title.trim().length <= 80;
}

// Message reactions are an allowlist, not arbitrary text: the
// frontend reaction row + expanded grid (StickerPanel EMOJI_LIST /
// REACTION_EMOJIS) plus a few common extras. Anything else (words,
// ZWJ sequences, flags, skin-tone stacks) is rejected so the
// reactions table cannot become a free-text / spam surface.
export const MESSAGE_REACTION_EMOJIS = new Set([
  "❤️", "❤", "👍", "👎", "🔥", "😂", "🤣", "😮", "😢", "😭",
  "👏", "🙌", "🙏", "😍", "🥰", "😀", "😎", "🤔", "😡", "🎉",
  "👀", "💯", "😴", "🤯", "🥳", "😇", "🙄", "😱", "🤝", "💪",
  "✨", "⭐", "🌙", "☀️", "🍕", "☕", "🎮", "🎵", "🚀", "💡",
  "📌", "✅", "❌", "⚡", "🌈", "🦄", "💔",
]);
export function validEmoji(emoji: unknown): emoji is string {
  return typeof emoji === "string" && MESSAGE_REACTION_EMOJIS.has(emoji);
}

// E2E public key: an EC P-256 JWK as exported by WebCrypto
// (crypto.subtle.exportKey("jwk", publicKey)). x/y are the
// base64url-encoded 32-byte coordinates (43 chars unpadded).
export interface PublicKeyJwk {
  kty: "EC";
  crv: "P-256";
  x: string;
  y: string;
}

export function validPublicKeyJwk(value: unknown): PublicKeyJwk | null {
  let jwk: unknown = value;
  if (typeof jwk === "string") {
    try { jwk = JSON.parse(jwk); } catch { return null; }
  }
  if (typeof jwk !== "object" || jwk === null) return null;
  const { kty, crv, x, y } = jwk as Record<string, unknown>;
  const coord = (v: unknown): v is string => {
    if (typeof v !== "string" || !/^[A-Za-z0-9_-]{40,48}={0,2}$/.test(v)) return false;
    // A P-256 coordinate is exactly 32 bytes; reject other lengths
    // so the directory never serves a key clients cannot import.
    // (Point-on-curve is still the importing client's check.)
    try {
      const b64 = v.replace(/-/g, "+").replace(/_/g, "/")
        .padEnd(Math.ceil(v.length / 4) * 4, "=");
      return atob(b64).length === 32;
    } catch {
      return false;
    }
  };
  if (kty !== "EC" || crv !== "P-256" || !coord(x) || !coord(y)) return null;
  // Store only the key material; ext/key_ops from the export are
  // client-side usage hints, not part of the directory entry.
  return { kty, crv, x, y };
}

// Encrypted message body: base64/base64url ciphertext, opaque to
// the server. Capped well above any 4000-char plaintext (which
// encrypts to ~5.4k base64 chars) but bounded against abuse.
export const MAX_CIPHERTEXT_CHARS = 64 * 1024;

export function validCiphertext(body: unknown): body is string {
  return typeof body === "string" && body.length >= 1 &&
    body.length <= MAX_CIPHERTEXT_CHARS && /^[A-Za-z0-9+/=_-]+$/.test(body);
}

export function validIv(iv: unknown): iv is string {
  return typeof iv === "string" && iv.length >= 8 && iv.length <= 64 &&
    /^[A-Za-z0-9+/=_-]+$/.test(iv);
}

// Saved GIFs and gif messages reference either an https URL or a
// built-in GIF as dixlen-gif:<id> (the frontend GIF pack).
export function validGifRef(url: unknown): url is string {
  return typeof url === "string" && /^dixlen-gif:[A-Za-z0-9._-]{1,128}$/.test(url);
}

export function validGifUrl(url: unknown): url is string {
  if (validGifRef(url)) return true;
  if (typeof url !== "string" || url.length < 1 || url.length > 2048) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.hostname.includes(".") &&
      !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

export function validDurationMs(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) &&
    Math.round(value) >= 1 && Math.round(value) <= 60 * 60 * 1000;
}
