import assert from "node:assert/strict";
import test from "node:test";
import {
  checkLoginAttempts,
  checkLoginRateLimit,
  loginAttemptLimit,
  loginAttemptWindowMs,
  resetLoginRateLimit,
} from "./rateLimit.js";

test("allows attempts up to the limit, then blocks within the window", () => {
  resetLoginRateLimit();
  const now = 1_000_000;

  for (let attempt = 0; attempt < loginAttemptLimit; attempt += 1) {
    assert.equal(checkLoginRateLimit("sam", now).allowed, true);
  }

  const blocked = checkLoginRateLimit("sam", now);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterMs > 0);
  assert.ok(blocked.retryAfterMs <= loginAttemptWindowMs);
});

test("frees the key again once the window has passed", () => {
  resetLoginRateLimit();
  const now = 1_000_000;
  for (let attempt = 0; attempt < loginAttemptLimit; attempt += 1) checkLoginRateLimit("sam", now);

  assert.equal(checkLoginRateLimit("sam", now).allowed, false);
  assert.equal(checkLoginRateLimit("sam", now + loginAttemptWindowMs + 1).allowed, true);
});

test("tracks each key separately and collapses a missing key to one shared bucket", () => {
  resetLoginRateLimit();
  const now = 1_000_000;

  for (let attempt = 0; attempt < loginAttemptLimit; attempt += 1) checkLoginRateLimit("sam", now);
  assert.equal(checkLoginRateLimit("sam", now).allowed, false);
  assert.equal(checkLoginRateLimit("other", now).allowed, true);

  resetLoginRateLimit();
  for (let attempt = 0; attempt < loginAttemptLimit; attempt += 1) checkLoginRateLimit("", now);
  assert.equal(checkLoginRateLimit(undefined, now).allowed, false);
});

// --- checkLoginAttempts: per-IP keying only, no username bucket (lockout fix) ---

test("keys the throttle only on the trusted client IP, so a caller cannot lock a victim out", () => {
  resetLoginRateLimit();
  const now = 1_000_000;

  // One attacker IP exhausts its OWN budget...
  for (let attempt = 0; attempt < loginAttemptLimit; attempt += 1) {
    assert.equal(checkLoginAttempts({ clientIp: "203.0.113.9" }, now).allowed, true);
  }
  const blocked = checkLoginAttempts({ clientIp: "203.0.113.9" }, now);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.scope, "ip");

  // ...but every other client keeps its own independent budget. There is no shared,
  // username-keyed bucket that one caller could exhaust to lock someone else out.
  const other = checkLoginAttempts({ clientIp: "198.51.100.4" }, now);
  assert.equal(other.allowed, true);
  assert.equal(other.scope, "none");
});

test("never blocks a caller for a username another IP has been hammering", () => {
  resetLoginRateLimit();
  const now = 1_000_000;

  for (let attempt = 0; attempt < loginAttemptLimit; attempt += 1) checkLoginAttempts({ clientIp: "10.0.0.1" }, now);
  assert.equal(checkLoginAttempts({ clientIp: "10.0.0.1" }, now).allowed, false);

  // The victim, from a different IP, is admitted even though the same account is targeted.
  assert.equal(checkLoginAttempts({ clientIp: "10.0.0.2" }, now).allowed, true);
});

test("applies no local block when no trustworthy client IP is available", () => {
  resetLoginRateLimit();
  const now = 1_000_000;

  // Without a trustworthy IP the local throttle stays out of the way entirely and
  // Supabase Auth's own per-IP and per-account limits remain authoritative.
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const result = checkLoginAttempts({ clientIp: "" }, now);
    assert.equal(result.allowed, true);
    assert.equal(result.scope, "none");
  }

  // It also spent no budget: a real client is still admitted afterwards.
  assert.equal(checkLoginAttempts({ clientIp: "203.0.113.1" }, now).allowed, true);
});
