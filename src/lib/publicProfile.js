import { getSupabaseClient } from "./supabase.js";

// NexTech public profile reader.
//
// A visitor to /profile/<username> sees only what public.public_profile(text) returns: the
// display fields the account owner published. The function is SECURITY DEFINER, so the
// browser never reads a profile row directly and never receives an email, an internal id,
// a storage path or any other private column. The client simply passes the username typed
// in the URL and renders whatever safe fields come back.

export const publicProfileNotConfiguredMessage =
  "Public profiles are not set up yet. Apply the NexTech public profile migration, then try again.";

// PostgREST reports a missing function or table as PGRST202 / PGRST205; Postgres reports the
// same conditions as 42P01 / 42883.
export function isMissingPublicProfileError(error) {
  return ["PGRST205", "PGRST202", "42P01", "42883"].includes(error?.code ?? "");
}

// Returns the public profile object for a username, or null when no such profile exists.
// A missing migration is surfaced as a clear "not configured" error instead of a false
// "profile not found", so a real setup problem is never hidden behind the empty state.
export async function fetchPublicProfile(username) {
  const normalizedUsername = typeof username === "string" ? username.trim() : "";
  if (!normalizedUsername) return null;

  const { data, error } = await getSupabaseClient().rpc("public_profile", {
    candidate_username: normalizedUsername,
  });
  if (error) {
    if (isMissingPublicProfileError(error)) throw new Error(publicProfileNotConfiguredMessage);
    throw error;
  }
  return data && typeof data === "object" ? data : null;
}
