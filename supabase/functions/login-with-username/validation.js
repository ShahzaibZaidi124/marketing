// Request validation and shared copy for the login-with-username Edge Function.
//
// Plain JavaScript with no Deno APIs, so it is unit-testable with `node --test`.
// The handler never trusts the request body: only a normalized username and a
// non-empty password are read, and an email is never accepted or echoed back.

// Same rule the frontend and handle_new_user_profile() enforce, and the same
// normalization the case-insensitive unique index uses (lower(btrim(...))).
const usernamePattern = /^[a-z0-9_]{3,20}$/;
// Payload guard only: Supabase enforces the real password policy. Kept generous so a
// legitimate long password is never rejected here.
const maximumPasswordLength = 1024;

// One generic message for a malformed body, a malformed username and a wrong
// password, so the endpoint cannot be used to tell those cases apart.
export const invalidCredentialsMessage = "Invalid username or password.";

export function normalizeUsername(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function parseUsernameLoginBody(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { value: null, error: invalidCredentialsMessage };
  }

  const username = normalizeUsername(body.username);
  const password = typeof body.password === "string" ? body.password : "";

  if (!usernamePattern.test(username) || password.length === 0 || password.length > maximumPasswordLength) {
    return { value: null, error: invalidCredentialsMessage };
  }

  return { value: { username, password }, error: "" };
}
