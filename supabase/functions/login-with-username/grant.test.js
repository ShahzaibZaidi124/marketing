import assert from "node:assert/strict";
import test from "node:test";
import { invalidCredentialsMessage } from "./validation.js";
import {
  isRateLimitedGrant,
  tooManyAttemptsCode,
  tooManyAttemptsMessage,
  toFailedGrantResponse,
} from "./grant.js";

test("maps a wrong password or unknown user to one generic 401", () => {
  assert.deepEqual(
    toFailedGrantResponse(400, { error: "invalid_grant", error_description: "Invalid login credentials" }),
    { status: 401, body: { error: invalidCredentialsMessage } },
  );
  assert.deepEqual(toFailedGrantResponse(400, null), { status: 401, body: { error: invalidCredentialsMessage } });
});

test("maps an unverified account to the same generic 401 as a wrong password or an unknown user", () => {
  // The unverified case must be indistinguishable from every other credential failure:
  // distinguishing it would depend on GoTrue's error ordering and leak account existence.
  const unverified = toFailedGrantResponse(400, { error_code: "email_not_confirmed" });
  const unverifiedLegacy = toFailedGrantResponse(400, { msg: "Email not confirmed" });
  const wrongPassword = toFailedGrantResponse(400, {
    error: "invalid_grant",
    error_description: "Invalid login credentials",
  });
  const unknownUser = toFailedGrantResponse(400, { error_code: "user_not_found" });

  assert.deepEqual(unverified, { status: 401, body: { error: invalidCredentialsMessage } });
  assert.deepEqual(unverified, unverifiedLegacy);
  assert.deepEqual(unverified, wrongPassword);
  assert.deepEqual(unverified, unknownUser);
  assert.equal(unverified.body.code, undefined);
});

test("maps Supabase's own password-grant rate limit to 429", () => {
  assert.equal(isRateLimitedGrant(429, null), true);
  assert.equal(isRateLimitedGrant(400, { error_code: "over_request_rate_limit" }), true);
  assert.equal(isRateLimitedGrant(400, { error_code: "invalid_grant" }), false);

  const failure = toFailedGrantResponse(400, { error_code: "over_request_rate_limit" });
  assert.equal(failure.status, 429);
  assert.equal(failure.body.code, tooManyAttemptsCode);
  assert.equal(failure.body.error, tooManyAttemptsMessage);
});

test("never leaks account details from the grant payload", () => {
  const failure = toFailedGrantResponse(400, {
    error: "invalid_grant",
    error_description: "Invalid login credentials",
    user: { email: "sam@example.com" },
  });

  assert.doesNotMatch(JSON.stringify(failure), /sam@example\.com/);
});
