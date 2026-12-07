import assert from "node:assert/strict";
import test from "node:test";
import { toSessionResponseBody } from "./session.js";

test("returns only the access and refresh tokens", () => {
  const body = toSessionResponseBody({
    access_token: "access",
    refresh_token: "refresh",
    token_type: "bearer",
    user: { id: "abc", email: "sam@example.com" },
  });

  assert.deepEqual(body, { session: { access_token: "access", refresh_token: "refresh" } });
});

test("never exposes the email or any Supabase key", () => {
  const serialized = JSON.stringify(toSessionResponseBody({
    access_token: "access",
    refresh_token: "refresh",
    user: { email: "sam@example.com" },
    service_role: "secret",
  }));

  assert.doesNotMatch(serialized, /email/i);
  assert.doesNotMatch(serialized, /service_role/i);
  assert.doesNotMatch(serialized, /sam@example\.com/);
});

test("falls back to empty strings when a token is missing or not a string", () => {
  assert.deepEqual(toSessionResponseBody(null), { session: { access_token: "", refresh_token: "" } });
  assert.deepEqual(
    toSessionResponseBody({ access_token: 1, refresh_token: undefined }),
    { session: { access_token: "", refresh_token: "" } },
  );
});
