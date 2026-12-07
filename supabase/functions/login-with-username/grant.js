// Interprets a GoTrue password-grant response.
//
// Plain JavaScript with no Deno APIs, so it is unit-testable with `node --test`.
// Every branch here is a failure path: success is handled by the caller, which only
// ever reads the two session tokens. The password, the email and any token in the
// payload are never returned or logged.
//
// A wrong password, an unknown account and an unverified account all collapse to ONE
// generic 401. The unverified case is deliberately NOT distinguished: distinguishing it
// would depend on GoTrue's internal error ordering and would leak whether an account
// exists. Supabase's own rate limit is the only distinct failure, because it says
// nothing about any specific account.
import { invalidCredentialsMessage } from "./validation.js";

// Shown when Supabase's own password-grant rate limit rejects the attempt.
export const tooManyAttemptsMessage =
  "Too many sign-in attempts. Please wait a moment and then try again.";
export const tooManyAttemptsCode = "rate_limited";

function readString(payload, key) {
  const value = payload && typeof payload === "object" ? payload[key] : undefined;
  return typeof value === "string" ? value : "";
}

// GoTrue reports its own throttle with HTTP 429 or a dedicated error code; both mean
// the same thing to the client.
export function isRateLimitedGrant(status, payload) {
  if (status === 429) return true;
  const errorCode = readString(payload, "error_code") || readString(payload, "error");
  return ["over_request_rate_limit", "over_email_send_rate_limit"].includes(errorCode);
}

// Maps a failed password grant to the exact response the browser receives. An unknown
// user, a wrong password and an unverified account all collapse to one generic 401 so
// the endpoint can never be used to probe whether an account exists.
export function toFailedGrantResponse(status, payload) {
  if (isRateLimitedGrant(status, payload)) {
    return { status: 429, body: { error: tooManyAttemptsMessage, code: tooManyAttemptsCode } };
  }
  return { status: 401, body: { error: invalidCredentialsMessage } };
}
