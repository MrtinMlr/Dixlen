// TOTP two-factor authentication (RFC 4226 HOTP / RFC 6238 TOTP).
// Pure WebCrypto, zero dependencies, same code in Workers and Node
// tests. SHA-1 is what authenticator apps speak for TOTP; it is not
// used here as a general-purpose hash, only as the RFC 4226 HMAC.
//
// Secret storage: the base32 secret is never stored in plaintext.
// It is AES-GCM encrypted under a key derived from the Worker's
// signing secret (domain-separated), so a D1 dump alone does not
// reveal TOTP secrets. Rotating that signing secret therefore also
// invalidates stored TOTP secrets (users re-enroll); that coupling
// is deliberate and documented in migration 0024.

import { base64UrlDecode, base64UrlEncode, timingSafeEqual } from "./auth.ts";

export const TOTP_PERIOD_SECONDS = 30;
export const TOTP_DIGITS = 6;
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string): Uint8Array | null {
  const clean = text.toUpperCase().replace(/[\s=-]/g, "");
  if (!clean) return null;
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx < 0) return null;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

// 160-bit secret (RFC 4226 recommended minimum is 128 bits).
export function generateTotpSecret(): string {
  return base32Encode(crypto.getRandomValues(new Uint8Array(20)));
}

export function totpAuthUrl(username: string, secretBase32: string): string {
  const label = encodeURIComponent(`Dixlen:${username}`);
  const params = new URLSearchParams({
    secret: secretBase32,
    issuer: "Dixlen",
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

export async function hotpCode(
  secretBase32: string, counter: number, digits = TOTP_DIGITS,
): Promise<string | null> {
  const secret = base32Decode(secretBase32);
  if (!secret || secret.length === 0) return null;
  const counterBytes = new Uint8Array(8);
  let remaining = BigInt(counter);
  for (let i = 7; i >= 0; i--) {
    counterBytes[i] = Number(remaining & 0xffn);
    remaining >>= 8n;
  }
  const key = await crypto.subtle.importKey(
    "raw", secret as BufferSource,
    { name: "HMAC", hash: "SHA-1" }, false, ["sign"],
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, counterBytes as BufferSource),
  );
  const offset = sig[sig.length - 1] & 0x0f;
  const binary =
    ((sig[offset] & 0x7f) << 24) |
    ((sig[offset + 1] & 0xff) << 16) |
    ((sig[offset + 2] & 0xff) << 8) |
    (sig[offset + 3] & 0xff);
  return String(binary % 10 ** digits).padStart(digits, "0");
}

export function totpCounter(nowMs = Date.now()): number {
  return Math.floor(nowMs / 1000 / TOTP_PERIOD_SECONDS);
}

export async function totpCode(
  secretBase32: string, nowMs = Date.now(),
): Promise<string | null> {
  return hotpCode(secretBase32, totpCounter(nowMs));
}

// Accept the current step plus one step either side (clock drift).
// Returns the matched counter so the caller can persist it and
// reject replays of the same (or an older) code; null = no match.
// Input is what a human types: spaces/hyphens optional, exactly
// TOTP_DIGITS digits after cleaning.
export async function verifyTotpCode(
  secretBase32: string, input: unknown, nowMs = Date.now(),
): Promise<number | null> {
  if (typeof input !== "string") return null;
  const code = input.replace(/[\s-]/g, "");
  if (!new RegExp(`^\\d{${TOTP_DIGITS}}$`).test(code)) return null;
  const counter = totpCounter(nowMs);
  for (const candidate of [counter - 1, counter, counter + 1]) {
    if (candidate < 0) continue;
    const expected = await hotpCode(secretBase32, candidate);
    if (expected && timingSafeEqual(expected, code)) return candidate;
  }
  return null;
}

// --- Secret encryption at rest -------------------------------------
// AES-GCM, key = SHA-256("dixlen-totp-v1:" + signing secret).
// Stored form: base64url(iv) + "." + base64url(ciphertext).

const enc = new TextEncoder();
const dec = new TextDecoder();

async function totpEncryptionKey(signingSecret: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest(
    "SHA-256", enc.encode(`dixlen-totp-v1:${signingSecret}`),
  );
  return crypto.subtle.importKey(
    "raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"],
  );
}

export async function encryptTotpSecret(
  secretBase32: string, signingSecret: string,
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    await totpEncryptionKey(signingSecret),
    enc.encode(secretBase32),
  );
  return `${base64UrlEncode(iv)}.${base64UrlEncode(new Uint8Array(cipher))}`;
}

export async function decryptTotpSecret(
  stored: string, signingSecret: string,
): Promise<string | null> {
  try {
    const [ivPart, cipherPart, ...rest] = stored.split(".");
    if (!ivPart || !cipherPart || rest.length > 0) return null;
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64UrlDecode(ivPart) as BufferSource },
      await totpEncryptionKey(signingSecret),
      base64UrlDecode(cipherPart) as BufferSource,
    );
    const secret = dec.decode(plain);
    return base32Decode(secret) ? secret : null;
  } catch {
    return null;
  }
}
