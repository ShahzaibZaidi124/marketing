import assert from "node:assert/strict";
import test from "node:test";
import { readTrustedClientIp } from "./clientIp.js";

test("trusts only the platform-set CF-Connecting-IP header", () => {
  assert.equal(readTrustedClientIp(new Headers({ "cf-connecting-ip": "203.0.113.7" })), "203.0.113.7");
});

test("never trusts X-Forwarded-For, even when it is the only header", () => {
  // A caller can set any X-Forwarded-For value, so it is never used as a client identity.
  assert.equal(readTrustedClientIp(new Headers({ "x-forwarded-for": "6.6.6.6" })), "");
  assert.equal(readTrustedClientIp(new Headers({ "x-forwarded-for": "6.6.6.6, 198.51.100.9" })), "");
});

test("ignores X-Forwarded-For even when CF-Connecting-IP is also present", () => {
  const headers = new Headers({
    "cf-connecting-ip": "203.0.113.7",
    "x-forwarded-for": "6.6.6.6",
  });

  assert.equal(readTrustedClientIp(headers), "203.0.113.7");
});

test("returns an empty string when no trustworthy value is present", () => {
  assert.equal(readTrustedClientIp(new Headers()), "");
  assert.equal(readTrustedClientIp(new Headers({ "cf-connecting-ip": "" })), "");
  assert.equal(readTrustedClientIp(new Headers({ "cf-connecting-ip": "  " })), "");
  assert.equal(readTrustedClientIp(undefined), "");
});

test("rejects values that are not IP literals", () => {
  assert.equal(readTrustedClientIp(new Headers({ "cf-connecting-ip": "not-an-ip" })), "");
  assert.equal(readTrustedClientIp(new Headers({ "cf-connecting-ip": "999.1.1.1" })), "");
});

test("accepts IPv6 literals", () => {
  assert.equal(readTrustedClientIp(new Headers({ "cf-connecting-ip": "2001:db8::1" })), "2001:db8::1");
});
