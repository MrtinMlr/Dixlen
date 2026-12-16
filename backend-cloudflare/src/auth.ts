// Auth primitives: PBKDF2-SHA256 password hashing + HS256 JWT.
// Pure WebCrypto so the same code runs in Workers and in Node tests.
//
// CPU tradeoff (honest): Workers Free allows ~10ms CPU per invocation.
// OWASP recommends 600k PBKDF2-SHA256 iterations, which does not fit.
// We use 100k and store the iteration count per user, so hashes can be
// upgraded transparently later (paid Workers, or Argon2 on the Rust VPS
// path). For a two-person test backend this is acceptable; it is not
// the final production setting.

export const PBKDF2_ITERATIONS = 100_000;
// Short-lived access token (security batch, migration 0024): 15
// minutes. Long-lived authority lives in the rotating refresh token
// (refresh_tokens table, hash-only at rest, reuse revokes the
// family), so a leaked access JWT is useful for minutes, not a
// month. verifyJwt caps lifetime at this TTL, which also means
// pre-0024 30-day tokens stop verifying the moment this deploys:
// every existing session signs in once more. That one forced
// re-login is the price of actually retiring the long tokens.
export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const JWT_TTL_SECONDS = ACCESS_TOKEN_TTL_SECONDS;

const enc = new TextEncoder();
const dec = new TextDecoder();

export function base64UrlEncode(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlDecode(text: string): Uint8Array {
  const padded = text.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(text.length / 4) * 4, "=");
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export async function hashPassword(password: string, saltB64?: string, iterations = PBKDF2_ITERATIONS) {
  const salt = saltB64 ? base64UrlDecode(saltB64) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations },
    key,
    256,
  );
  return {
    hash: base64UrlEncode(new Uint8Array(bits)),
    salt: base64UrlEncode(salt),
    iterations,
  };
}

export async function verifyPassword(password: string, hash: string, salt: string, iterations: number): Promise<boolean> {
  const candidate = await hashPassword(password, salt, iterations);
  return timingSafeEqual(candidate.hash, hash);
}

export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export interface JwtPayload {
  sub: string;
  username: string;
  iat: number;
  exp: number;
  // Token version (migration 0021): must equal users.token_version.
  // Absent on pre-0021 tokens, which read as version 0.
  tv?: number;
}

async function hmacKey(secret: string) {
  // Fail closed: an unset/empty JWT_SECRET must never sign or
  // verify with a guessable empty key.
  if (typeof secret !== "string" || secret.trim().length === 0) {
    throw new Error("JWT_SECRET is not configured");
  }
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function signJwt(userId: string, username: string, secret: string, tokenVersion = 0, nowSeconds = Math.floor(Date.now() / 1000)): Promise<string> {
  const header = base64UrlEncode(enc.encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const payload: JwtPayload = { sub: userId, username, iat: nowSeconds, exp: nowSeconds + JWT_TTL_SECONDS, tv: tokenVersion };
  const body = base64UrlEncode(enc.encode(JSON.stringify(payload)));
  const data = `${header}.${body}`;
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(data));
  return `${data}.${base64UrlEncode(new Uint8Array(sig))}`;
}

export async function verifyJwt(token: string, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): Promise<JwtPayload | null> {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  try {
    const headerJson = JSON.parse(dec.decode(base64UrlDecode(header)));
    // Pin alg AND typ: no alg-confusion, no other token kinds.
    if (headerJson.alg !== "HS256" || headerJson.typ !== "JWT") return null;
    const ok = await crypto.subtle.verify(
      "HMAC",
      await hmacKey(secret),
      base64UrlDecode(sig) as BufferSource,
      enc.encode(`${header}.${body}`),
    );
    if (!ok) return null;
    const payload = JSON.parse(dec.decode(base64UrlDecode(body))) as JwtPayload & {
      purpose?: unknown;
    };
    // Strict claim shape: a session JWT is exactly what signJwt
    // mints — string sub/username, numeric iat/exp, lifetime at
    // most the access TTL, not issued in the future (60s skew).
    // Anything else (incl. purpose-scoped tokens) is rejected even
    // if the signature is valid.
    if (typeof payload.sub !== "string" || !payload.sub) return null;
    if (typeof payload.username !== "string" || !payload.username) return null;
    if (typeof payload.iat !== "number" || !Number.isFinite(payload.iat)) return null;
    if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) return null;
    if (payload.purpose !== undefined) return null;
    if (payload.tv !== undefined &&
        (!Number.isInteger(payload.tv) || (payload.tv as number) < 0)) return null;
    if (payload.exp <= nowSeconds) return null;
    if (payload.iat > nowSeconds + 60) return null;
    if (payload.exp - payload.iat > JWT_TTL_SECONDS + 60) return null;
    return payload;
  } catch {
    return null;
  }
}

// Opaque random token (WS tickets): 32 random bytes, base64url.
// Only its SHA-256 hash is ever stored server-side.
export function randomToken(): string {
  return base64UrlEncode(crypto.getRandomValues(new Uint8Array(32)));
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(text));
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Password recovery codes: XXXX-XXXX-XXXX from a 32-char
// unambiguous alphabet (no 0/O, 1/I; L is safe because 1 and I
// are absent). 12 chars x 5 bits = 60 bits of entropy, so a
// fast SHA-256 hash is enough at rest (offline search of 2^60
// is infeasible) and online guessing is rate-limited. The code
// is shown exactly once (register / rotate / reset response);
// only its hash is stored, salted with the username so identical
// codes on different accounts hash differently and a hash cannot
// be replayed against another username.
export const RECOVERY_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateRecoveryCode(): string {
  // 256 is divisible by 32, so byte & 31 is uniform.
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const chars = [...bytes].map((b) => RECOVERY_CODE_ALPHABET[b & 31]).join("");
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

// Accept what a human actually types back: any case, hyphens or
// spaces optional. Returns the 12-char normalized form, or null
// for anything else (wrong length, chars outside the alphabet).
export function normalizeRecoveryCode(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const normalized = input.toUpperCase().replace(/[-\s]/g, "");
  if (normalized.length !== 12) return null;
  for (const ch of normalized) {
    if (!RECOVERY_CODE_ALPHABET.includes(ch)) return null;
  }
  return normalized;
}

export async function hashRecoveryCode(username: string, normalizedCode: string): Promise<string> {
  return sha256Hex(`dixlen-recovery-v1:${username}:${normalizedCode}`);
}

// --- Refresh tokens -------------------------------------------------
// Opaque, prefixed so a leaked string is recognisable in logs and
// secret scanners. Only the SHA-256 hash is stored (refresh_tokens
// .token_hash); the plaintext is shown to the client exactly once
// per rotation. 32 random bytes = 256 bits, so a fast hash at rest
// is enough (same reasoning as recovery codes).
export const REFRESH_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
export function generateRefreshToken(): string {
  return `dxr_${randomToken()}`;
}
export function isRefreshTokenShape(value: unknown): value is string {
  return typeof value === "string" && /^dxr_[A-Za-z0-9_-]{43}$/.test(value);
}
export async function hashRefreshToken(token: string): Promise<string> {
  return sha256Hex(`dixlen-refresh-v1:${token}`);
}

// --- TOTP login challenge -------------------------------------------
// After a correct password on a 2FA account, login returns this
// short-lived purpose token instead of a session. It is NOT an
// access token: typ is pinned to "totp-challenge" and verifyJwt
// rejects both the typ and the purpose claim, so it cannot call
// any authenticated route. tv is carried so a password change /
// logout-all between the two steps kills the challenge too.
export const TOTP_CHALLENGE_TTL_SECONDS = 5 * 60;
export interface TotpChallengePayload {
  sub: string;
  username: string;
  tv: number;
  iat: number;
  exp: number;
}
export async function signTotpChallenge(
  userId: string, username: string, secret: string, tokenVersion = 0,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<string> {
  const header = base64UrlEncode(
    enc.encode(JSON.stringify({ alg: "HS256", typ: "totp-challenge" })));
  const payload = {
    sub: userId, username, tv: tokenVersion,
    purpose: "totp_login",
    iat: nowSeconds, exp: nowSeconds + TOTP_CHALLENGE_TTL_SECONDS,
  };
  const body = base64UrlEncode(enc.encode(JSON.stringify(payload)));
  const data = `${header}.${body}`;
  const sig = await crypto.subtle.sign(
    "HMAC", await hmacKey(secret), enc.encode(data));
  return `${data}.${base64UrlEncode(new Uint8Array(sig))}`;
}
export async function verifyTotpChallenge(
  token: unknown, secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<TotpChallengePayload | null> {
  if (typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  try {
    const headerJson = JSON.parse(dec.decode(base64UrlDecode(header)));
    if (headerJson.alg !== "HS256" || headerJson.typ !== "totp-challenge") {
      return null;
    }
    const ok = await crypto.subtle.verify(
      "HMAC", await hmacKey(secret),
      base64UrlDecode(sig) as BufferSource,
      enc.encode(`${header}.${body}`),
    );
    if (!ok) return null;
    const payload = JSON.parse(dec.decode(base64UrlDecode(body)));
    if (payload.purpose !== "totp_login") return null;
    if (typeof payload.sub !== "string" || !payload.sub) return null;
    if (typeof payload.username !== "string" || !payload.username) return null;
    if (!Number.isInteger(payload.tv) || payload.tv < 0) return null;
    if (typeof payload.iat !== "number" || typeof payload.exp !== "number") return null;
    if (payload.exp <= nowSeconds) return null;
    if (payload.iat > nowSeconds + 60) return null;
    if (payload.exp - payload.iat > TOTP_CHALLENGE_TTL_SECONDS + 60) return null;
    return payload as TotpChallengePayload;
  } catch {
    return null;
  }
}
