import { test } from "node:test";
import assert from "node:assert/strict";
import {
  GUEST_CREATION_LIMIT, GUEST_CREATION_WINDOW_MS, GUEST_TTL_MS,
  generateGuestUsername, isGuestRestrictedRoute,
  isReservedGuestUsername,
} from "../src/guest.ts";
import { REFRESH_TOKEN_TTL_SECONDS } from "../src/auth.ts";
import { validUsername } from "../src/validate.ts";

test("guest username: guest_<8 hex>, valid, unique in practice", () => {
  assert.equal(
    generateGuestUsername(new Uint8Array([0xab, 0x01, 0xef, 0x42])),
    "guest_ab01ef42");
  const seen = new Set();
  for (let i = 0; i < 500; i++) {
    const name = generateGuestUsername();
    assert.match(name, /^guest_[0-9a-f]{8}$/);
    assert.ok(validUsername(name), name);
    seen.add(name);
  }
  assert.equal(seen.size, 500);
});

test("guest_ namespace is reserved for guest login", () => {
  assert.equal(isReservedGuestUsername("guest_ab01ef42"), true);
  assert.equal(isReservedGuestUsername("guest_"), true);
  assert.equal(isReservedGuestUsername("guest"), false);
  assert.equal(isReservedGuestUsername("my_guest_1"), false);
  assert.equal(isReservedGuestUsername("marina"), false);
});

test("guest restricted routes: password/recovery/2FA/delete only", () => {
  for (const [method, path] of [
    ["POST", "/auth/change-password"],
    ["POST", "/auth/recovery-code"],
    ["POST", "/auth/totp/enroll"],
    ["POST", "/auth/totp/verify"],
    ["POST", "/auth/totp/disable"],
    ["DELETE", "/me"],
  ]) {
    assert.equal(isGuestRestrictedRoute(method, path), true,
      `${method} ${path}`);
  }
  // The normal session surface stays open: refresh/logout are how
  // a guest session lives and ends, GET /auth/totp renders
  // {enabled:false}, and profile/feed routes are the demo itself.
  for (const [method, path] of [
    ["POST", "/auth/refresh"],
    ["POST", "/auth/logout"],
    ["POST", "/auth/logout-all"],
    ["GET", "/auth/totp"],
    ["GET", "/me"],
    ["PATCH", "/me"],
    ["GET", "/posts"],
    ["POST", "/posts"],
    ["POST", "/auth/guest"],
    ["DELETE", "/me/avatar"],
    ["DELETE", "/posts/abc"],
  ]) {
    assert.equal(isGuestRestrictedRoute(method, path), false,
      `${method} ${path}`);
  }
});

test("guest lifetime matches the refresh TTL; creation is IP-capped", () => {
  // guest_expires_at = creation + GUEST_TTL_MS and the response
  // reports refresh_expires_in = REFRESH_TOKEN_TTL_SECONDS; they
  // must agree or one of them lies about the session length.
  assert.equal(GUEST_TTL_MS, REFRESH_TOKEN_TTL_SECONDS * 1000);
  assert.ok(GUEST_CREATION_LIMIT >= 1 && GUEST_CREATION_LIMIT <= 20);
  assert.equal(GUEST_CREATION_WINDOW_MS, 60 * 60 * 1000);
});
