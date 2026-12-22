import { getSupabaseClient } from "./supabase.js";

// NexTech email + password authentication.
//
// Email/password is intentionally independent of Google OAuth: the OAuth path
// (signInWithGoogle) and the PKCE callback exchange are untouched. Supabase Auth
// owns account uniqueness, the verification codes and the recovery links, so no
// verification code or password is ever written to an application table.
//
// New accounts confirm their email with a 6-digit code emailed by Supabase (its
// `{{ .Token }}` template): the user enters the code on /verify-email and
// supabase.auth.verifyOtp({ type: "signup" }) returns (and stores) the authenticated
// session. Password recovery follows the same pattern on the Reset Password template:
// the code is verified with verifyOtp({ type: "recovery" }) and the new password is
// saved with updateUser({ password }). Google OAuth keeps the PKCE link through
// /auth/callback, which remains untouched.

export const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Normalized (trimmed + lowercased) so one account is always keyed by one email,
// matching Supabase Auth's own case-insensitive email handling.
export function normalizeEmail(email) {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

// Mirrors the database's lower(btrim(...)) normalization used by the profile
// trigger and profiles_username_normalized_unique_idx, so the client and the
// database always agree on one canonical username.
export function normalizeUsername(username) {
  return typeof username === "string" ? username.trim().toLowerCase() : "";
}

export function getEmailValidationError(email) {
  return emailPattern.test(normalizeEmail(email)) ? "" : "Enter a valid email address.";
}

// New passwords: at least 8 characters, one letter and one number. Existing
// users keep their current passwords — this only applies to new passwords.
export const registrationPasswordMessage = "Use at least 8 characters, with at least one letter and one number.";

export function getRegistrationPasswordError(password) {
  const value = typeof password === "string" ? password : "";
  const isValid = value.length >= 8 && /[A-Za-z]/.test(value) && /[0-9]/.test(value);
  return isValid ? "" : registrationPasswordMessage;
}

export const rateLimitMessage = "For security, please wait a moment before requesting another email.";
export const genericEmailSendMessage = "We couldn't send that email right now. Please try again shortly.";

export function isRateLimitError(error) {
  const code = error?.code ?? "";
  const text = typeof error?.message === "string" ? error.message.toLowerCase() : "";
  return code === "over_email_send_rate_limit"
    || code === "over_request_rate_limit"
    || text.includes("rate limit")
    || text.includes("security purposes")
    || text.includes("only request this after");
}

export function getEmailSendErrorMessage(error) {
  return isRateLimitError(error) ? rateLimitMessage : genericEmailSendMessage;
}

// Failures that come back through the PKCE link callback (/auth/callback), which is
// still used by Google OAuth and password recovery. Supabase reports the same
// otp_expired result for an expired, invalid or already-used link, so the copy stays
// deliberately broad and reveals nothing about any other account.
export const confirmationLinkErrorMessage = "That confirmation link is invalid or has expired. Resend the confirmation email and open the newest link.";
export const genericConfirmationMessage = "Email confirmation could not be completed. Resend the confirmation email and try again.";

export function getConfirmationErrorMessage(error) {
  const code = error?.code ?? "";
  const text = typeof error?.message === "string" ? error.message.toLowerCase() : "";
  if (code === "otp_expired" || text.includes("expired") || text.includes("invalid") || text.includes("email link") || text.includes("token")) {
    return confirmationLinkErrorMessage;
  }
  if (isRateLimitError(error)) return rateLimitMessage;
  return genericConfirmationMessage;
}

// Signup confirmation now uses a 6-digit code (Supabase's `{{ .Token }}` template)
// instead of a confirmation link. A code is exactly six digits and is kept as a string
// so a leading zero ("012345") is never lost.
export const otpLength = 6;
export const otpPattern = /^\d{6}$/;
export const otpCodeRequiredMessage = `Enter the ${otpLength}-digit code we emailed you.`;
export const otpInvalidMessage = "That verification code is incorrect. Check the 6-digit code in your email and try again.";
export const otpExpiredMessage = "That verification code has expired. Request a new code and enter the newest one.";
export const otpSentMessage = "We emailed a 6-digit verification code. Enter it to activate your NexTech account — check your inbox and spam folder.";
export const otpGenericMessage = "We couldn't verify that code right now. Please try again shortly.";
export const recoveryOtpSentMessage = "We emailed a 6-digit password reset code. Enter it below to choose a new password — check your inbox and spam folder.";

export function getOtpValidationError(code) {
  const value = typeof code === "string" ? code.trim() : "";
  return otpPattern.test(value) ? "" : otpCodeRequiredMessage;
}

// Supabase returns the same `otp_expired` code and the message "Token has expired or
// is invalid" for a wrong or an expired code, so the invalid/expired split is best
// effort; both stay vague about any other account. A send rate limit is reported
// distinctly so the screen can lock the resend button.
export function getOtpVerificationErrorMessage(error) {
  if (isRateLimitError(error)) return rateLimitMessage;
  const code = error?.code ?? "";
  const text = typeof error?.message === "string" ? error.message.toLowerCase() : "";
  if (code === "otp_expired" || text.includes("expired")) return otpExpiredMessage;
  if (code === "invalid_otp" || text.includes("invalid") || text.includes("token")) return otpInvalidMessage;
  return otpGenericMessage;
}

// Destinations NexTech itself issues; anything else falls back to the marketplace,
// so a `next` parameter can never be used as an open redirect. Registration is
// customer-first: a new account finishes on /customer/dashboard and never on a seller
// page, so the seller workspace is not an issued destination and profile setup is never
// mandatory. Seller access is an optional upgrade taken later from the dashboard.
const allowedCallbackDestinations = ["/customer/dashboard", "/reset-password"];

export function readAllowedDestination(value) {
  return allowedCallbackDestinations.includes(value) ? value : "/";
}

// The Google OAuth link (and, if the Reset Password email still carries a link rather
// than only a `{{ .Token }}` code, password recovery) returns through /auth/callback
// with a PKCE `code` (or, on failure, an `error` / `error_code` in the query or hash).
// Parsed once, in one place, so the callback stays a thin shell and the parsing is
// unit-testable.
export function readAuthCallbackParams(href) {
  const callbackUrl = new URL(href);
  const hashParams = new URLSearchParams(callbackUrl.hash.slice(1));
  const firstString = (...values) => values.find((value) => typeof value === "string" && value.length > 0) || "";
  const requestedNext = callbackUrl.searchParams.get("next");
  return {
    code: firstString(callbackUrl.searchParams.get("code"), hashParams.get("code")),
    type: firstString(callbackUrl.searchParams.get("type"), hashParams.get("type")),
    returnTo: readAllowedDestination(requestedNext),
    error: firstString(
      callbackUrl.searchParams.get("error_description"),
      callbackUrl.searchParams.get("error"),
      hashParams.get("error_description"),
      hashParams.get("error"),
    ),
    errorCode: firstString(callbackUrl.searchParams.get("error_code"), hashParams.get("error_code")),
  };
}

// True when a callback failure is an expired or invalid email confirmation link,
// which belongs on the verification screen (where it can be resent) rather than
// on the login screen.
export function isConfirmationLinkFailure({ error, errorCode }) {
  const code = typeof errorCode === "string" ? errorCode : "";
  const text = typeof error === "string" ? error.toLowerCase() : "";
  return code === "otp_expired" || text.includes("email link") || text.includes("confirmation");
}

// OAuth sessions and confirmed email/password sessions both carry a confirmation
// timestamp; an account created but not yet verified does not.
export function isEmailVerified(user) {
  if (!user) return false;
  return Boolean(user.email_confirmed_at || user.confirmed_at);
}

// Username sign-in. A username is resolved to an account only inside the
// login-with-username Edge Function, so the browser never receives an email address:
// public.profiles is readable only by its own row and `anon` holds no grants at all.
//
// A login identifier is an email when it looks like one and a username otherwise. The
// username rule mirrors the database (3-20 characters of [a-z0-9_] after
// lower(btrim(...))), so the client and the Edge Function agree on one canonical form.
export const usernamePattern = /^[a-z0-9_]{3,20}$/;

export const invalidCredentialsMessage = "Invalid username or password.";
export const signInRateLimitMessage = "Too many sign-in attempts. Please wait a moment and then try again.";

export function isEmailIdentifier(identifier) {
  return emailPattern.test(normalizeEmail(identifier));
}

export function isUsernameIdentifier(identifier) {
  return usernamePattern.test(normalizeUsername(identifier));
}

// Turns either login failure into one message. A rate limit is the only distinct case;
// an unverified account is folded into the SAME generic message as an unknown account or
// a wrong password, so a login response never reveals whether an account exists. (This
// is why the raw GoTrue sentence is never surfaced here either.)
export function getLoginErrorMessage(error) {
  if (error?.code === "rate_limited" || isRateLimitError(error)) return signInRateLimitMessage;
  if (error?.code === "email_not_confirmed") return invalidCredentialsMessage;
  const message = typeof error?.message === "string" ? error.message : "";
  return message || invalidCredentialsMessage;
}

function createLoginError(message, code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

// supabase-js surfaces a non-2xx Edge Function response as FunctionsHttpError with the
// raw Response on `context`; the function's own JSON body carries `error` and `code`.
async function readFunctionErrorPayload(response) {
  if (!response || typeof response.clone !== "function") return null;
  try {
    const payload = await response.clone().json();
    return payload && typeof payload === "object" ? payload : null;
  } catch {
    return null;
  }
}

export async function signInWithGoogle() {
  const { error } = await getSupabaseClient().auth.signInWithOAuth({
    provider: "google",
    options: {
      queryParams: {
        prompt: "select_account",
      },
      // New and returning Google accounts are customer-first, so sign-in lands on the
      // customer dashboard. Seller access is an optional upgrade taken from there.
      redirectTo: `${window.location.origin}/auth/callback?next=/customer/dashboard`,
    },
  });

  if (error) throw error;
}

export async function signInWithEmail({ email, password }) {
  const { data, error } = await getSupabaseClient().auth.signInWithPassword({
    email: normalizeEmail(email),
    password,
  });

  if (error) throw error;
  return data;
}

// Signs in with either an email or a username.
//
// An email identifier keeps the existing Supabase password grant (signInWithEmail).
// A username identifier is resolved and verified server-side by the
// login-with-username Edge Function, which returns only the session tokens; those are
// applied with setSession, which fires onAuthStateChange exactly like a normal sign in,
// so the rest of the app is unchanged.
export async function signInWithIdentifier({ identifier, password }) {
  const email = normalizeEmail(identifier);
  if (isEmailIdentifier(email)) return signInWithEmail({ email, password });

  const username = normalizeUsername(identifier);
  if (!isUsernameIdentifier(username)) {
    throw createLoginError(invalidCredentialsMessage, "invalid_credentials");
  }

  const supabase = getSupabaseClient();
  const { data, error, response } = await supabase.functions.invoke("login-with-username", {
    body: { username, password },
  });

  if (error) {
    const payload = await readFunctionErrorPayload(error?.context ?? response);
    throw createLoginError(
      payload?.error || invalidCredentialsMessage,
      payload?.code || "invalid_credentials",
    );
  }

  const session = data?.session;
  if (!session?.access_token || !session?.refresh_token) {
    throw createLoginError("The sign-in service returned an unexpected response. Please try again.", "invalid_response");
  }

  const { error: setSessionError } = await supabase.auth.setSession({
    access_token: session.access_token,
    refresh_token: session.refresh_token,
  });
  if (setSessionError) throw setSessionError;
  return session;
}

export async function signUpWithEmail({ email, password, fullName, username, sellerDetails }) {
  const { data, error } = await getSupabaseClient().auth.signUp({
    email: normalizeEmail(email),
    password,
    options: {
      data: {
        full_name: fullName,
        // The role is NEVER sent from the client. handle_new_user_profile() always
        // creates the profile as role = 'customer', and the role-protection trigger
        // rejects anything else. Seller access is granted later, separately.
        username: normalizeUsername(username),
        seller_details: sellerDetails,
      },
      emailRedirectTo: `${window.location.origin}/auth/callback?next=/customer/dashboard`,
    },
  });

  if (error) throw error;
  return data;
}

// Re-sends the Supabase signup email (now the 6-digit `{{ .Token }}` code). Supabase
// enforces its own send rate limit; the screen adds a client cooldown on top of it.
export async function resendConfirmationEmail({ email }) {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) throw new Error("Enter the email address you registered with.");

  const { error } = await getSupabaseClient().auth.resend({ type: "signup", email: normalizedEmail });
  if (error) throw error;
}

// Verifies the 6-digit signup code. Unlike the confirmation link, verifyOtp stores
// the authenticated session itself (returned in `data.session`), so there is no PKCE
// `code` to exchange and the code can be entered from any browser or device.
export async function verifySignupOtp({ email, token }) {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) throw new Error("Enter the email address you registered with.");
  const normalizedToken = typeof token === "string" ? token.trim() : "";
  const validationError = getOtpValidationError(normalizedToken);
  if (validationError) throw new Error(validationError);

  const { data, error } = await getSupabaseClient().auth.verifyOtp({
    email: normalizedEmail,
    token: normalizedToken,
    type: "signup",
  });
  if (error) throw error;
  return data;
}

// Requests the Supabase password-recovery email. The Reset Password template must carry
// the 6-digit `{{ .Token }}` code (not only a link) for verifyRecoveryOtp to have a code
// to verify. The redirectTo is kept so a template that still contains
// `{{ .ConfirmationURL }}` keeps working through the PKCE callback.
export async function sendRecoveryOtp(email) {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) throw new Error("Enter the email address for your account.");

  const { error } = await getSupabaseClient().auth.resetPasswordForEmail(normalizedEmail, {
    redirectTo: `${window.location.origin}/auth/callback?next=/reset-password`,
  });

  if (error) throw error;
}

// Verifies the 6-digit recovery code. verifyOtp stores the authenticated recovery
// session itself, so the user can immediately set a new password on /reset-password
// without a recovery link.
export async function verifyRecoveryOtp({ email, token }) {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) throw new Error("Enter the email address for your account.");
  const normalizedToken = typeof token === "string" ? token.trim() : "";
  const validationError = getOtpValidationError(normalizedToken);
  if (validationError) throw new Error(validationError);

  const { data, error } = await getSupabaseClient().auth.verifyOtp({
    email: normalizedEmail,
    token: normalizedToken,
    type: "recovery",
  });
  if (error) throw error;
  return data;
}

export async function updateUserMetadata(metadata) {
  const { data, error } = await getSupabaseClient().auth.updateUser({ data: metadata });

  if (error) throw error;
  return data.user;
}

export async function updateUserEmail(email) {
  const { data, error } = await getSupabaseClient().auth.updateUser({ email: email.trim() });

  if (error) throw error;
  return data.user;
}

export async function updateUserPassword(password) {
  const { error } = await getSupabaseClient().auth.updateUser({ password });

  if (error) throw error;
}

// Upserts the profile's mutable text fields. The role column is deliberately NEVER
// written here: it is protected by the role-protection trigger, and seller access is a
// separate capability (public.has_seller_access()), never a client-chosen role. On the
// insert path the role falls back to the column default 'customer'. Country and city
// reuse the existing public.profiles columns and are only written when provided.
export async function saveUserProfile({ userId, email, fullName, username, country, city, sellerDetails }) {
  const normalizedUsername = normalizeUsername(username);
  const profileFields = {
    id: userId,
    email,
    full_name: fullName,
    username: normalizedUsername || null,
    seller_details: sellerDetails,
    updated_at: new Date().toISOString(),
  };
  if (country !== undefined) profileFields.country = country;
  if (city !== undefined) profileFields.city = city;
  const { error } = await getSupabaseClient().from("profiles").upsert(profileFields, { onConflict: "id" });

  if (error) throw error;
}

const profilePictureBucket = "profile-pictures";
const maxProfilePictureSize = 2 * 1024 * 1024;
const profilePictureExtensions = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
const clientProfileColumns = "id, email, full_name, username, role, country, city, bio, services_interested, project_interests, avatar_path";
export const duplicateUsernameMessage = "This username is already taken. Please choose another username.";

export function getDuplicateUsernameErrorMessage(error) {
  if (error?.code !== "23505") return "";
  const errorDetails = [error.constraint, error.message, error.details]
    .filter((value) => typeof value === "string")
    .join(" ")
    .toLowerCase();
  return errorDetails.includes("username") ? duplicateUsernameMessage : "";
}

export function getClientProfilePictureValidationError(file) {
  if (!file || typeof file.type !== "string" || !Number.isFinite(file.size) || file.size < 0) {
    return "Choose a profile picture to upload.";
  }
  if (!profilePictureExtensions[file.type]) {
    return "Choose a JPG, PNG, or WebP profile picture.";
  }
  if (file.size > maxProfilePictureSize) {
    return "Profile pictures must be 2 MB or smaller.";
  }
  return "";
}

export async function verifyAuthenticatedUser(userId) {
  if (!userId) throw new Error("A signed-in user is required.");
  const { data, error } = await getSupabaseClient().auth.getUser();
  if (error) throw error;
  if (!data.user) throw new Error("Please sign in again before changing your profile.");
  if (data.user.id !== userId) throw new Error("You can only change your own profile.");
  return data.user;
}

export async function isClientProfileUsernameTaken({ userId, username }) {
  await verifyAuthenticatedUser(userId);
  const normalizedUsername = normalizeUsername(username);
  if (!normalizedUsername) throw new Error("A username is required to check availability.");

  const { data, error } = await getSupabaseClient().rpc("is_profile_username_taken", {
    candidate_username: normalizedUsername,
  });
  if (error) {
    if (error.code === "PGRST202" || error.message?.includes("is_profile_username_taken")) {
      throw new Error("Username availability checking is not configured. Apply the NexTech username migration, then try again.");
    }
    throw error;
  }
  if (typeof data !== "boolean") {
    throw new Error("The username availability check returned an invalid response.");
  }
  return data;
}

// Registration-time availability probe. public.is_username_available(text) is granted
// to anon and returns only a boolean, so an anonymous visitor can check a username
// without ever reading profile rows or another account's data. The key is normalized
// with the same lower(btrim()) used by profiles_username_normalized_unique_idx, so the
// probe and the unique index always agree on what counts as a duplicate.
export async function checkUsernameAvailability(username) {
  const normalizedUsername = normalizeUsername(username);
  if (!normalizedUsername) return true;

  const { data, error } = await getSupabaseClient().rpc("is_username_available", {
    candidate_username: normalizedUsername,
  });
  if (error) {
    if (error.code === "PGRST202" || error.message?.includes("is_username_available")) {
      throw new Error("Username availability checking is not configured. Apply the NexTech username availability migration, then try again.");
    }
    throw error;
  }
  if (typeof data !== "boolean") {
    throw new Error("The username availability check returned an invalid response.");
  }
  return data;
}

function assertOwnedProfilePicturePath(userId, path) {
  const parts = typeof path === "string" ? path.split("/") : [];
  if (parts.length !== 2 || parts[0] !== userId || !parts[1]) {
    throw new Error("The profile picture does not belong to the signed-in user.");
  }
}

async function verifyOwnedProfilePicturePath(userId, path) {
  await verifyAuthenticatedUser(userId);
  assertOwnedProfilePicturePath(userId, path);
}

export async function uploadClientProfilePicture(userId, file) {
  const validationError = getClientProfilePictureValidationError(file);
  if (validationError) throw new Error(validationError);
  if (typeof File === "undefined" || !(file instanceof File)) {
    throw new Error("Choose a valid image file to upload.");
  }
  await verifyAuthenticatedUser(userId);
  const extension = profilePictureExtensions[file.type];

  const path = `${userId}/${crypto.randomUUID()}.${extension}`;
  const { error } = await getSupabaseClient()
    .storage
    .from(profilePictureBucket)
    .upload(path, file, {
      cacheControl: "3600",
      contentType: file.type,
      upsert: false,
    });

  if (error) throw error;
  return path;
}

export async function getClientProfilePictureUrl(userId, path) {
  await verifyOwnedProfilePicturePath(userId, path);
  const { data, error } = await getSupabaseClient()
    .storage
    .from(profilePictureBucket)
    .createSignedUrl(path, 60 * 60);

  if (error) throw error;
  return data.signedUrl;
}

export async function removeClientProfilePicture(userId, path) {
  await verifyOwnedProfilePicturePath(userId, path);
  const { error } = await getSupabaseClient()
    .storage
    .from(profilePictureBucket)
    .remove([path]);

  if (error) throw error;
}

export async function getClientProfile(userId) {
  if (!userId) throw new Error("A signed-in user is required to load a client profile.");
  const { data, error } = await getSupabaseClient()
    .from("profiles")
    .select(clientProfileColumns)
    .eq("id", userId)
    .maybeSingle();

  if (error) throw error;
  return data;
}

export async function saveClientProfile({ userId, email, sellerDetails, profile }) {
  if (!userId) throw new Error("A signed-in user is required to save a client profile.");
  if (!profile || typeof profile !== "object") throw new Error("Client profile data is required.");
  await verifyAuthenticatedUser(userId);
  if (profile.avatarPath) assertOwnedProfilePicturePath(userId, profile.avatarPath);

  const profileFields = { updated_at: new Date().toISOString() };
  if (Object.prototype.hasOwnProperty.call(profile, "fullName")) profileFields.full_name = profile.fullName;
  if (Object.prototype.hasOwnProperty.call(profile, "username")) profileFields.username = profile.username || null;
  if (Object.prototype.hasOwnProperty.call(profile, "country")) profileFields.country = profile.country;
  if (Object.prototype.hasOwnProperty.call(profile, "city")) profileFields.city = profile.city;
  if (Object.prototype.hasOwnProperty.call(profile, "bio")) profileFields.bio = profile.bio;
  if (Object.prototype.hasOwnProperty.call(profile, "servicesInterested")) profileFields.services_interested = profile.servicesInterested;
  if (Object.prototype.hasOwnProperty.call(profile, "projectInterests")) profileFields.project_interests = profile.projectInterests;
  if (Object.prototype.hasOwnProperty.call(profile, "avatarPath")) profileFields.avatar_path = profile.avatarPath;

  const supabase = getSupabaseClient();
  const { data: existingProfile, error: lookupError } = await supabase
    .from("profiles")
    .select("id")
    .eq("id", userId)
    .maybeSingle();

  if (lookupError) throw lookupError;

  const result = existingProfile
    ? await supabase
      .from("profiles")
      .update(profileFields)
      .eq("id", userId)
      .select(clientProfileColumns)
      .maybeSingle()
    // The role is never sent: the insert path relies on the column default 'customer',
    // which the role-protection trigger always accepts.
    : await supabase
      .from("profiles")
      .insert({
        id: userId,
        email: email || null,
        seller_details: sellerDetails && typeof sellerDetails === "object" ? sellerDetails : {},
        ...profileFields,
      })
      .select(clientProfileColumns)
      .single();

  if (result.error) throw result.error;
  if (!result.data) throw new Error("The client profile was not updated. Confirm that your account has access to its own profile.");
  return result.data;
}

export async function getUserProfile(userId) {
  const { data, error } = await getSupabaseClient()
    .from("profiles")
    .select("id, email, full_name, username, role, country, city, seller_details")
    .eq("id", userId)
    .maybeSingle();

  if (error) throw error;
  return data;
}
