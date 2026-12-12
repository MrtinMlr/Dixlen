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
