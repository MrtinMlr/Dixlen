import { test } from "node:test";
import assert from "node:assert/strict";
import { hashPassword, verifyPassword, signJwt, verifyJwt } from "../src/auth.ts";
import { validUsername, validPassword, validMessageBody, validClientId } from "../src/validate.ts";

test("password hash roundtrip", async () => {
  const { hash, salt, iterations } = await hashPassword("correct horse battery", undefined, 1000);
  assert.equal(await verifyPassword("correct horse battery", hash, salt, iterations), true);
  assert.equal(await verifyPassword("wrong password", hash, salt, iterations), false);
});

test("jwt sign/verify, tamper and expiry rejected", async () => {
  const token = await signJwt("user-1", "marina", "test-secret", 1_700_000_000);
  const payload = await verifyJwt(token, "test-secret", 1_700_000_100);
  assert.equal(payload.sub, "user-1");
  assert.equal(payload.username, "marina");
  assert.equal(await verifyJwt(token, "other-secret", 1_700_000_100), null);
  assert.equal(await verifyJwt(token + "x", "test-secret", 1_700_000_100), null);
  assert.equal(await verifyJwt(token, "test-secret", 1_700_000_000 + 8 * 24 * 3600), null);
});

test("validation", () => {
  assert.equal(validUsername("marina_2"), true);
  assert.equal(validUsername("Ma"), false);
  assert.equal(validUsername("bad name!"), false);
  assert.equal(validPassword("12345678"), true);
  assert.equal(validPassword("short"), false);
  assert.equal(validMessageBody("hello"), true);
  assert.equal(validMessageBody("   "), false);
  assert.equal(validClientId("abc12345"), true);
  assert.equal(validClientId("x"), false);
});

import { validBio, validTitle, validEmoji } from "../src/validate.ts";

test("v2 validation", () => {
  assert.equal(validBio(""), true);
  assert.equal(validBio("x".repeat(280)), true);
  assert.equal(validBio("x".repeat(281)), false);
  assert.equal(validTitle("My Group"), true);
  assert.equal(validTitle("   "), false);
  assert.equal(validTitle("x".repeat(81)), false);
  assert.equal(validEmoji("🔥"), true);
  assert.equal(validEmoji("❤️"), true);
  assert.equal(validEmoji(""), false);
  assert.equal(validEmoji("a b"), false);
});

import { checkRateLimit, windowStart } from "../src/ratelimit.ts";
import { randomToken, sha256Hex, base64UrlEncode } from "../src/auth.ts";
import { validPublicKeyJwk } from "../src/validate.ts";

test("rate limit fixed window with fake D1", async () => {
  const counts = new Map();
  const fakeDb = {
    prepare(sql) {
      return {
        bind(key, start) {
          return {
            async first() {
              const id = `${key}:${start}`;
              const n = (counts.get(id) ?? 0) + 1;
              counts.set(id, n);
              return { count: n };
            },
            async run() { return {}; },
          };
        },
      };
    },
  };
  assert.equal(windowStart(61_500, 60_000), 60_000);
  const now = 120_000;
  assert.equal((await checkRateLimit(fakeDb, "login:1.2.3.4:alice", 2, 60_000, now)).allowed, true);
  assert.equal((await checkRateLimit(fakeDb, "login:1.2.3.4:alice", 2, 60_000, now)).allowed, true);
  const blocked = await checkRateLimit(fakeDb, "login:1.2.3.4:alice", 2, 60_000, now);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfterSeconds >= 1 && blocked.retryAfterSeconds <= 60);
  // Different bucket and next window are unaffected.
  assert.equal((await checkRateLimit(fakeDb, "login:1.2.3.4:bob", 2, 60_000, now)).allowed, true);
  assert.equal((await checkRateLimit(fakeDb, "login:1.2.3.4:alice", 2, 60_000, now + 60_000)).allowed, true);
  // Bucket keys are stored hashed, never raw.
  for (const id of counts.keys()) assert.ok(!id.includes("alice") && !id.includes("1.2.3.4"));
});

test("jwt strict claims: purpose token and wrong typ rejected", async () => {
  const enc = new TextEncoder();
  const craft = async (header, payload) => {
    const h = base64UrlEncode(enc.encode(JSON.stringify(header)));
    const b = base64UrlEncode(enc.encode(JSON.stringify(payload)));
    const key = await crypto.subtle.importKey(
      "raw", enc.encode("test-secret"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const sig = await crypto.subtle.sign("HMAC", key, enc.encode(`${h}.${b}`));
    return `${h}.${b}.${base64UrlEncode(new Uint8Array(sig))}`;
  };
  const now = 1_700_000_000;
  const base = { sub: "u1", username: "alice", iat: now, exp: now + 3600 };
  assert.ok(await verifyJwt(await craft({ alg: "HS256", typ: "JWT" }, base), "test-secret", now));
  assert.equal(await verifyJwt(
    await craft({ alg: "HS256", typ: "JWT" }, { ...base, purpose: "ws" }), "test-secret", now), null);
  assert.equal(await verifyJwt(
    await craft({ alg: "HS256", typ: "at+jwt" }, base), "test-secret", now), null);
  assert.equal(await verifyJwt(
    await craft({ alg: "HS256", typ: "JWT" }, { ...base, exp: now + 30 * 24 * 3600 }), "test-secret", now), null);
  assert.equal(await verifyJwt(
    await craft({ alg: "HS256", typ: "JWT" }, { ...base, iat: now + 3600 }), "test-secret", now), null);
});

test("ws ticket token + hash helpers", async () => {
  const t1 = randomToken();
  const t2 = randomToken();
  assert.equal(t1.length, 43);
  assert.notEqual(t1, t2);
  const hash = await sha256Hex(t1);
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.ok(!hash.includes(t1));
});

test("public key JWK coordinate length", async () => {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  assert.ok(validPublicKeyJwk(jwk));
  assert.equal(validPublicKeyJwk({ ...jwk, x: jwk.x.slice(0, 42) }), null);
  assert.equal(validPublicKeyJwk({ ...jwk, crv: "P-384" }), null);
});
