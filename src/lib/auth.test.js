import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  confirmationLinkErrorMessage,
  duplicateUsernameMessage,
  genericConfirmationMessage,
  getClientProfilePictureValidationError,
  getConfirmationErrorMessage,
  getDuplicateUsernameErrorMessage,
  getEmailValidationError,
  getEmailSendErrorMessage,
  getLoginErrorMessage,
  getOtpValidationError,
  getOtpVerificationErrorMessage,
  getRegistrationPasswordError,
  invalidCredentialsMessage,
  isConfirmationLinkFailure,
  isEmailIdentifier,
  isEmailVerified,
  isRateLimitError,
  isUsernameIdentifier,
  normalizeEmail,
  normalizeUsername,
  otpCodeRequiredMessage,
  otpExpiredMessage,
  otpGenericMessage,
  otpInvalidMessage,
  otpSentMessage,
  rateLimitMessage,
  readAllowedDestination,
  readAuthCallbackParams,
  recoveryOtpSentMessage,
  registrationPasswordMessage,
  signInRateLimitMessage,
} from "./auth.js";

const customerAuthPagesSource = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "..", "pages", "CustomerAuthPages.jsx"),
  "utf8",
);
const authCallbackSource = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "..", "pages", "AuthCallback.jsx"),
  "utf8",
);
const authLibSource = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "auth.js"),
  "utf8",
);
const appSource = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "..", "App.jsx"),
  "utf8",
);
const verifyEmailSource = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "..", "pages", "VerifyEmail.jsx"),
  "utf8",
);
const forgotPasswordSource = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "..", "pages", "ForgotPassword.jsx"),
  "utf8",
);
const customerDashboardSource = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "..", "pages", "CustomerDashboard.jsx"),
  "utf8",
);

test("maps case-insensitive username unique violations to the profile validation message", () => {
  assert.equal(
    getDuplicateUsernameErrorMessage({
      code: "23505",
      constraint: "profiles_username_normalized_unique_idx",
    }),
    duplicateUsernameMessage,
  );
  assert.equal(
    getDuplicateUsernameErrorMessage({
      code: "23505",
      message: 'duplicate key value violates unique constraint "profiles_username_key"',
    }),
    duplicateUsernameMessage,
  );
});

test("does not map unrelated unique violations to username errors", () => {
  assert.equal(
    getDuplicateUsernameErrorMessage({
      code: "23505",
      constraint: "profiles_pkey",
    }),
    "",
  );
  assert.equal(
    getDuplicateUsernameErrorMessage({
      code: "PGRST116",
      message: "No rows found",
    }),
    "",
  );
});

test("accepts supported profile pictures up to and including 2 MB", () => {
  for (const type of ["image/jpeg", "image/png", "image/webp"]) {
    assert.equal(
      getClientProfilePictureValidationError({ type, size: 2 * 1024 * 1024 }),
      "",
    );
  }
});

test("rejects profile pictures larger than 2 MB", () => {
  assert.equal(
    getClientProfilePictureValidationError({ type: "image/png", size: 2 * 1024 * 1024 + 1 }),
    "Profile pictures must be 2 MB or smaller.",
  );
});

test("rejects unsupported image formats and missing files", () => {
  assert.equal(
    getClientProfilePictureValidationError({ type: "image/gif", size: 100 }),
    "Choose a JPG, PNG, or WebP profile picture.",
  );
  assert.equal(getClientProfilePictureValidationError(null), "Choose a profile picture to upload.");
});

test("normalizes emails by trimming and lowercasing so one account maps to one address", () => {
  assert.equal(normalizeEmail("  Sam@Example.COM  "), "sam@example.com");
  assert.equal(normalizeEmail(""), "");
  assert.equal(normalizeEmail(undefined), "");
  assert.equal(normalizeEmail(null), "");
});

test("normalizes usernames exactly like the database's lower(btrim(...)) and keeps them 3-20 characters", () => {
  // Same canonical form as the trigger and profiles_username_normalized_unique_idx.
  assert.equal(normalizeUsername("  Sam_Doe  "), "sam_doe");
  assert.equal(normalizeUsername(""), "");
  assert.equal(normalizeUsername(undefined), "");
  assert.equal(normalizeUsername(null), "");
  // A normalized username still satisfies the app's 3-20 character rule.
  for (const username of ["sam_doe", "  SamDoe  ", "a".repeat(20)]) {
    const normalized = normalizeUsername(username);
    assert.ok(normalized.length >= 3 && normalized.length <= 20, `"${username}" normalized out of range`);
    assert.match(normalized, /^[a-z0-9_]+$/);
  }
});

test("validates email format case-insensitively", () => {
  assert.equal(getEmailValidationError("Sam@Example.com"), "");
  assert.equal(getEmailValidationError("  buyer@nextech.io "), "");
  assert.notEqual(getEmailValidationError("not-an-email"), "");
  assert.notEqual(getEmailValidationError("missing@domain"), "");
  assert.notEqual(getEmailValidationError(""), "");
});

test("requires new passwords of at least 8 characters with a letter and a number", () => {
  assert.equal(getRegistrationPasswordError("abc12345"), "");
  assert.equal(getRegistrationPasswordError("Passw0rd!"), "");
  assert.equal(getRegistrationPasswordError("abc123"), registrationPasswordMessage);
  assert.equal(getRegistrationPasswordError("abcdefgh"), registrationPasswordMessage);
  assert.equal(getRegistrationPasswordError("12345678"), registrationPasswordMessage);
});

test("reads the PKCE code and honors only NexTech's own callback destinations", () => {
  const signup = readAuthCallbackParams("https://nextech.example/auth/callback?code=abc123&next=/customer/dashboard");
  assert.equal(signup.code, "abc123");
  assert.equal(signup.returnTo, "/customer/dashboard");

  const recovery = readAuthCallbackParams("https://nextech.example/auth/callback?code=xyz&next=/reset-password");
  assert.equal(recovery.returnTo, "/reset-password");
});

test("falls back to the marketplace for an unknown or missing next destination", () => {
  assert.equal(readAuthCallbackParams("https://nextech.example/auth/callback?code=abc&next=https://evil.example").returnTo, "/");
  assert.equal(readAuthCallbackParams("https://nextech.example/auth/callback?code=abc").returnTo, "/");
  // Seller destinations are no longer issued, so a new customer is never sent to one.
  assert.equal(readAuthCallbackParams("https://nextech.example/auth/callback?code=abc&next=/seller/dashboard").returnTo, "/");
  assert.equal(readAuthCallbackParams("https://nextech.example/auth/callback?code=abc&next=/seller/profile").returnTo, "/");
});

test("reads an expired confirmation link error from the query or the hash", () => {
  const fromQuery = readAuthCallbackParams(
    "https://nextech.example/auth/callback?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired",
  );
  assert.equal(fromQuery.error, "Email link is invalid or has expired");
  assert.equal(fromQuery.errorCode, "otp_expired");
  assert.equal(isConfirmationLinkFailure(fromQuery), true);

  const fromHash = readAuthCallbackParams("https://nextech.example/auth/callback#error=access_denied&error_description=Email+link+is+invalid+or+has+expired");
  assert.equal(fromHash.error, "Email link is invalid or has expired");
  assert.equal(isConfirmationLinkFailure(fromHash), true);
});

test("does not treat a cancelled Google sign-in as a confirmation-link failure", () => {
  const oauthCancel = readAuthCallbackParams("https://nextech.example/auth/callback?error=access_denied&error_description=The+user+denied+the+request");
  assert.equal(isConfirmationLinkFailure(oauthCancel), false);
});

test("maps expired, invalid and used confirmation links to one neutral message", () => {
  assert.equal(getConfirmationErrorMessage({ code: "otp_expired" }), confirmationLinkErrorMessage);
  assert.equal(getConfirmationErrorMessage({ message: "Email link is invalid or has expired" }), confirmationLinkErrorMessage);
  assert.equal(getConfirmationErrorMessage({ code: "over_email_send_rate_limit" }), rateLimitMessage);
  assert.equal(getConfirmationErrorMessage({ code: "unexpected_failure" }), genericConfirmationMessage);
});

test("maps email send rate limits distinctly from other send failures", () => {
  assert.equal(isRateLimitError({ code: "over_email_send_rate_limit" }), true);
  assert.equal(isRateLimitError({ message: "For security purposes, you can only request this after 43 seconds" }), true);
  assert.equal(isRateLimitError({ code: "unexpected_failure" }), false);
  assert.equal(getEmailSendErrorMessage({ code: "over_email_send_rate_limit" }), rateLimitMessage);
  assert.notEqual(getEmailSendErrorMessage(new Error("network down")), rateLimitMessage);
});

test("treats only confirmed users as verified so unverified signups stay locked out", () => {
  assert.equal(isEmailVerified(null), false);
  assert.equal(isEmailVerified({}), false);
  assert.equal(isEmailVerified({ email: "sam@example.com" }), false);
  assert.equal(isEmailVerified({ email_confirmed_at: "2026-01-01T00:00:00Z" }), true);
  assert.equal(isEmailVerified({ confirmed_at: "2026-01-01T00:00:00Z" }), true);
});

test("the new-signup path never writes the profile and hands off to verification", () => {
  const registerStart = customerAuthPagesSource.indexOf("export function CustomerRegister");
  assert.notEqual(registerStart, -1);
  const registerSource = customerAuthPagesSource.slice(registerStart);

  // The database trigger owns the profile, so the signup path must never write it -
  // that write is what could clobber the trigger-assigned username.
  assert.doesNotMatch(registerSource, /saveUserProfile/);
  // Confirm email is ON: the account is handed to /verify-email before any profile read,
  // because there is no authenticated session yet (RLS needs auth.uid() = id).
  assert.match(registerSource, /await signUpWithEmail\(\{/);
  assert.match(registerSource, /navigate\("\/verify-email", \{ replace: true, state: \{ email: normalizedEmail, next: "\/customer\/dashboard" \} \}\)/);
  assert.doesNotMatch(registerSource, /getUserProfile\(/);
});

test("no auth screen writes the profile or grants a protected capability", () => {
  // The former "Become a Seller" profile-write and capability-grant paths went away with
  // the seller flow, so registration, login and verification only read authentication.
  assert.doesNotMatch(customerAuthPagesSource, /saveUserProfile/);
  assert.doesNotMatch(customerAuthPagesSource, /updateUserMetadata/);
  assert.doesNotMatch(customerAuthPagesSource, /grantSellerAccess/);
  assert.doesNotMatch(verifyEmailSource, /grantSellerAccess/);
  assert.doesNotMatch(authCallbackSource, /grantSellerAccess/);
});

test("the client never sends or writes the protected profile role", () => {
  // The role column is owned by the database: handle_new_user_profile() always inserts
  // 'customer', and the role-protection trigger rejects anything else. A client role
  // write is exactly what produced the 42501 signup failure, so none may remain.
  assert.doesNotMatch(authLibSource, /\brole\s*:/);
  assert.doesNotMatch(authLibSource, /role\s*\|\|\s*["']customer["']/);
});

test("the seller routes are gone and customer login and register are routed", () => {
  assert.doesNotMatch(appSource, /\/seller/);
  assert.doesNotMatch(appSource, /RequireSeller|SellerPages|SellerLogin|SellerRegistration|SellerIntro/);
  assert.match(appSource, /import \{ CustomerLogin, CustomerRegister \} from "\.\/pages\/CustomerAuthPages\.jsx"/);
  assert.match(appSource, /<Route path="\/login" element=\{<CustomerLogin \/>\}/);
  assert.match(appSource, /<Route path="\/register" element=\{<CustomerRegister \/>\}/);
});

test("the customer dashboard keeps its Explore Services link and drops the seller opt-in", () => {
  assert.match(customerDashboardSource, /to="\/services"[\s\S]*?<strong>Explore Services<\/strong>/);
  assert.doesNotMatch(customerDashboardSource, /Become a Seller/);
  assert.doesNotMatch(customerDashboardSource, /to="\/seller"/);
});

test("validates a 6-digit verification code and keeps leading zeros", () => {
  assert.equal(getOtpValidationError("012345"), "");
  assert.equal(getOtpValidationError(" 654321 "), "");
  assert.equal(getOtpValidationError("12345"), otpCodeRequiredMessage);
  assert.equal(getOtpValidationError("1234567"), otpCodeRequiredMessage);
  assert.equal(getOtpValidationError("12a456"), otpCodeRequiredMessage);
  assert.equal(getOtpValidationError(""), otpCodeRequiredMessage);
  assert.equal(getOtpValidationError(undefined), otpCodeRequiredMessage);
});

test("maps invalid, expired and rate-limited verification codes to distinct messages", () => {
  // Supabase reports a wrong and an expired code with the same otp_expired result, so
  // the screen shows one clear "expired" message for both.
  assert.equal(
    getOtpVerificationErrorMessage({ code: "otp_expired", message: "Token has expired or is invalid" }),
    otpExpiredMessage,
  );
  assert.equal(getOtpVerificationErrorMessage({ message: "Email link is invalid" }), otpInvalidMessage);
  assert.equal(getOtpVerificationErrorMessage({ code: "over_email_send_rate_limit" }), rateLimitMessage);
  assert.equal(getOtpVerificationErrorMessage({ code: "unexpected_failure" }), otpGenericMessage);
});

test("honors only NexTech's own verification destinations", () => {
  assert.equal(readAllowedDestination("/customer/dashboard"), "/customer/dashboard");
  assert.equal(readAllowedDestination("/reset-password"), "/reset-password");
  assert.equal(readAllowedDestination("/seller/dashboard"), "/");
  assert.equal(readAllowedDestination("/seller/profile"), "/");
  assert.equal(readAllowedDestination("https://evil.example"), "/");
  assert.equal(readAllowedDestination(""), "/");
  assert.equal(readAllowedDestination(undefined), "/");
});

test("the verification screen collects a code, resends with a cooldown and verifies via Supabase", () => {
  assert.match(verifyEmailSource, /verifySignupOtp\(\{ email: normalizedEmail, token: code \}\)/);
  assert.match(verifyEmailSource, /getOtpValidationError\(code\)/);
  assert.match(verifyEmailSource, /getOtpVerificationErrorMessage\(error\)/);
  assert.match(verifyEmailSource, /getEmailSendErrorMessage\(error\)/);
  assert.match(verifyEmailSource, /"Resend Code"/);
  assert.match(verifyEmailSource, /resendCooldownSeconds = 60/);
});

test("the resend notice describes an emailed code, not a confirmation link", () => {
  assert.match(otpSentMessage, /6-digit verification code/);
  assert.match(verifyEmailSource, /setNotice\(otpSentMessage\)/);
});

test("a new customer signup lands on the customer dashboard after verification", () => {
  // The signing-up customer is sent to /verify-email with next=/customer/dashboard, so the
  // verified session lands on the customer dashboard - never a seller page or a mandatory
  // profile setup step.
  assert.match(customerAuthPagesSource, /next: "\/customer\/dashboard"/);
  assert.doesNotMatch(customerAuthPagesSource, /\/seller/);
  // The verification screen defaults the destination to the customer dashboard.
  assert.match(verifyEmailSource, /\|\|\s*"\/customer\/dashboard"/);
});

test("classifies a login identifier as an email or a username, never both", () => {
  assert.equal(isEmailIdentifier("Sam@Example.com"), true);
  assert.equal(isUsernameIdentifier("Sam@Example.com"), false);
  assert.equal(isUsernameIdentifier("  Sam_Doe  "), true);
  assert.equal(isEmailIdentifier("sam_doe"), false);
  assert.equal(isEmailIdentifier("sam doe"), false);
  assert.equal(isUsernameIdentifier("sam doe"), false);
});

test("maps login failures to a generic message, never a distinct unverified state", () => {
  // Only a rate limit is distinct. Every credential failure — including an unverified
  // account — is the same generic message, so the screen reveals nothing about accounts.
  assert.equal(getLoginErrorMessage({ code: "email_not_confirmed" }), invalidCredentialsMessage);
  assert.equal(getLoginErrorMessage({ code: "rate_limited" }), signInRateLimitMessage);
  assert.equal(getLoginErrorMessage({ code: "over_request_rate_limit" }), signInRateLimitMessage);
  assert.equal(getLoginErrorMessage(new Error(invalidCredentialsMessage)), invalidCredentialsMessage);
  assert.equal(getLoginErrorMessage({}), invalidCredentialsMessage);
});

test("the login form accepts an email or a username and never fabricates an email", () => {
  const loginSource = customerAuthPagesSource.slice(
    customerAuthPagesSource.indexOf("export function CustomerLogin"),
    customerAuthPagesSource.indexOf("export function CustomerRegister"),
  );
  assert.notEqual(loginSource.length, 0);
  assert.match(loginSource, /signInWithIdentifier\(\{ identifier: trimmedIdentifier, password \}\)/);
  assert.doesNotMatch(loginSource, /signInWithEmail\(/);
  assert.match(loginSource, /autoComplete="username"/);
  // An unverified account is never singled out, so there is no verification shortcut to
  // leak it and no email is ever fabricated from a username.
  assert.doesNotMatch(loginSource, /needsVerification/);
  assert.doesNotMatch(loginSource, /isEmailIdentifier/);
});

test("the password reset screen collects a recovery code, resends with a cooldown and verifies via Supabase", () => {
  assert.match(forgotPasswordSource, /sendRecoveryOtp\(normalizedEmail\)/);
  assert.match(forgotPasswordSource, /verifyRecoveryOtp\(\{ email: normalizedEmail, token: code \}\)/);
  assert.match(forgotPasswordSource, /getOtpValidationError\(code\)/);
  assert.match(forgotPasswordSource, /getOtpVerificationErrorMessage\(error\)/);
  assert.match(forgotPasswordSource, /getEmailSendErrorMessage\(error\)/);
  assert.match(forgotPasswordSource, /"Resend code"/);
  assert.match(forgotPasswordSource, /resendCooldownSeconds = 60/);
});

test("the reset notice describes an emailed code, not a reset link", () => {
  assert.match(recoveryOtpSentMessage, /6-digit password reset code/);
  assert.match(forgotPasswordSource, /setNotice\(recoveryOtpSentMessage\)/);
});
