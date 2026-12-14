import { test } from "node:test";
import assert from "node:assert/strict";
import {
  base32Decode, base32Encode, decryptTotpSecret, encryptTotpSecret,
  generateTotpSecret, hotpCode, totpAuthUrl, totpCode, verifyTotpCode,
} from "../src/totp.ts";
import {
  ACCESS_TOKEN_TTL_SECONDS, REFRESH_TOKEN_TTL_SECONDS,
  generateRefreshToken, hashRefreshToken, isRefreshTokenShape,
  signJwt, signTotpChallenge, verifyJwt, verifyTotpChallenge,
} from "../src/auth.ts";

// RFC 4226 Appendix D: secret is the ASCII string "12345678901234567890".
const RFC_SECRET = base32Encode(new TextEncoder().encode("12345678901234567890"));

test("base32 roundtrip (RFC 4648 vectors)", () => {
  assert.equal(base32Encode(new TextEncoder().encode("f")), "MY");
  assert.equal(base32Encode(new TextEncoder().encode("fo")), "MZXQ");
  assert.equal(base32Encode(new TextEncoder().encode("foo")), "MZXW6");
  assert.equal(base32Encode(new TextEncoder().encode("foob")), "MZXW6YQ");
  assert.equal(base32Encode(new TextEncoder().encode("fooba")), "MZXW6YTB");
  assert.equal(base32Encode(new TextEncoder().encode("foobar")), "MZXW6YTBOI");
  assert.deepEqual(
    [...base32Decode("MZXW6YTBOI======")],
    [...new TextEncoder().encode("foobar")]);
  assert.equal(base32Decode("not!base32"), null);
  assert.equal(base32Decode(""), null);
});

test("hotp matches RFC 4226 test vectors", async () => {
  const expected = [
    "755224", "287082", "359152", "969429", "338314",
    "254676", "287922", "162583", "399871", "520489",
  ];
  for (let counter = 0; counter < expected.length; counter++) {
    assert.equal(await hotpCode(RFC_SECRET, counter), expected[counter]);
  }
});

test("totp matches RFC 6238 SHA-1 vectors (8-digit)", async () => {
  // RFC 6238 Appendix B, SHA1 column, T0=0, period 30s.
  const vectors = [
    [59, "94287082"],
    [1111111109, "07081804"],
    [1111111111, "14050471"],
    [1234567890, "89005924"],
    [2000000000, "69279037"],
  ];
  for (const [seconds, code] of vectors) {
    assert.equal(
      await hotpCode(RFC_SECRET, Math.floor(seconds / 30), 8), code);
  }
});

test("verifyTotpCode: window, formatting, replay counter", async () => {
  const secret = generateTotpSecret();
  assert.match(secret, /^[A-Z2-7]{32}$/);
  const nowMs = 1_700_000_000_000;
  const code = await totpCode(secret, nowMs);
  const counter = Math.floor(nowMs / 1000 / 30);
  assert.equal(await verifyTotpCode(secret, code, nowMs), counter);
  // Spaces/hyphens a human types are accepted.
  assert.equal(
    await verifyTotpCode(secret, `${code.slice(0, 3)} ${code.slice(3)}`, nowMs),
    counter);
  // One step of clock drift either side still verifies, and the
  // returned counter is the code's own step (replay bookkeeping).
  assert.equal(await verifyTotpCode(secret, code, nowMs + 30_000), counter);
  assert.equal(await verifyTotpCode(secret, code, nowMs - 30_000), counter);
  // Two steps away, wrong shapes and non-strings fail.
  assert.equal(await verifyTotpCode(secret, code, nowMs + 90_000), null);
  assert.equal(await verifyTotpCode(secret, "12345", nowMs), null);
  assert.equal(await verifyTotpCode(secret, "1234567", nowMs), null);
  assert.equal(await verifyTotpCode(secret, "abcdef", nowMs), null);
  assert.equal(await verifyTotpCode(secret, 123456, nowMs), null);
  assert.equal(await verifyTotpCode(secret, null, nowMs), null);
  const wrong = code === "000000" ? "111111" : "000000";
  // (000000/111111 could theoretically be a neighbour step's code;
  // accept either null or a neighbouring counter, never this one.)
  const wrongResult = await verifyTotpCode(secret, wrong, nowMs);
  assert.notEqual(wrongResult, counter);
});

test("totp secret encryption at rest", async () => {
  const secret = generateTotpSecret();
  const stored = await encryptTotpSecret(secret, "signing-secret");
  assert.ok(!stored.includes(secret));
  assert.equal(await decryptTotpSecret(stored, "signing-secret"), secret);
  // Wrong signing secret and tampered ciphertext both fail closed.
  assert.equal(await decryptTotpSecret(stored, "other-secret"), null);
  const tampered = stored.slice(0, -2) + (stored.endsWith("A") ? "B" : "A") + stored.slice(-1);
  assert.equal(await decryptTotpSecret(tampered, "signing-secret"), null);
  assert.equal(await decryptTotpSecret("garbage", "signing-secret"), null);
  assert.equal(await decryptTotpSecret("", "signing-secret"), null);
  // Fresh IV per encryption: same secret stores differently.
  assert.notEqual(await encryptTotpSecret(secret, "signing-secret"), stored);
});

test("otpauth url carries issuer, digits, period", () => {
  const url = totpAuthUrl("alice", RFC_SECRET);
  assert.ok(url.startsWith("otpauth://totp/Dixlen%3Aalice?"));
  assert.ok(url.includes(`secret=${RFC_SECRET}`));
  assert.ok(url.includes("issuer=Dixlen"));
  assert.ok(url.includes("digits=6"));
  assert.ok(url.includes("period=30"));
});

test("access JWT is short-lived; legacy 30-day token rejected", async () => {
  assert.equal(ACCESS_TOKEN_TTL_SECONDS, 15 * 60);
  assert.equal(REFRESH_TOKEN_TTL_SECONDS, 30 * 24 * 3600);
  const now = 1_700_000_000;
  const token = await signJwt("u1", "alice", "test-secret", 0, now);
  const payload = await verifyJwt(token, "test-secret", now + 60);
  assert.equal(payload.exp - payload.iat, ACCESS_TOKEN_TTL_SECONDS);
  assert.equal(await verifyJwt(token, "test-secret", now + 16 * 60), null);
});

test("totp challenge token is not an access token (and vice versa)", async () => {
  const now = 1_700_000_000;
  const challenge = await signTotpChallenge("u1", "alice", "test-secret", 2, now);
  const payload = await verifyTotpChallenge(challenge, "test-secret", now + 60);
  assert.equal(payload.sub, "u1");
  assert.equal(payload.tv, 2);
  // Cannot call authenticated routes; expires in 5 minutes.
  assert.equal(await verifyJwt(challenge, "test-secret", now + 60), null);
  assert.equal(await verifyTotpChallenge(challenge, "test-secret", now + 301), null);
  assert.equal(await verifyTotpChallenge(challenge, "other-secret", now), null);
  // An access token is not a challenge either.
  const access = await signJwt("u1", "alice", "test-secret", 2, now);
  assert.equal(await verifyTotpChallenge(access, "test-secret", now), null);
  assert.equal(await verifyTotpChallenge("garbage", "test-secret", now), null);
  assert.equal(await verifyTotpChallenge(null, "test-secret", now), null);
});

test("refresh token shape and hash", async () => {
  const token = generateRefreshToken();
  assert.ok(isRefreshTokenShape(token));
  assert.notEqual(generateRefreshToken(), token);
  const hash = await hashRefreshToken(token);
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.ok(!hash.includes(token));
  assert.equal(await hashRefreshToken(token), hash);
  assert.equal(isRefreshTokenShape("dxr_short"), false);
  assert.equal(isRefreshTokenShape(token.slice(4)), false);
  assert.equal(isRefreshTokenShape(null), false);
  assert.equal(isRefreshTokenShape(42), false);
});
