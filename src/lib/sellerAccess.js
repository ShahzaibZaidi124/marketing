import { getSupabaseClient } from "./supabase.js";

// NexTech seller capability.
//
// Seller access is NOT the profiles.role column and is NOT inferred from
// seller_details. A signed-in account opts in once and the database records the grant
// in public.seller_accounts; the browser only ever asks the server. This keeps one
// account usable as both a buyer and a seller while every new profile still starts as
// role = 'customer' (which is what the role-protection trigger requires).

export const sellerAccessNotConfiguredMessage =
  "Seller access is not set up yet. Apply the NexTech seller capability migration, then try again.";

// PostgREST reports a missing table or function as PGRST205 / PGRST202; Postgres
// reports the same conditions as 42P01 / 42883.
export function isMissingSellerAccessError(error) {
  return ["PGRST205", "PGRST202", "42P01", "42883"].includes(error?.code ?? "");
}

// public.has_seller_access() is the server-side capability check: true only for an
// account recorded in seller_accounts. A missing function means "no access" rather than
// "allow", exactly like hasAdminAccess().
export async function hasSellerAccess() {
  const { data, error } = await getSupabaseClient().rpc("has_seller_access");
  if (error) {
    if (isMissingSellerAccessError(error)) return false;
    throw error;
  }
  return data === true;
}

// Self-service opt-in. The database grants only for the caller's own verified identity
// (authenticated AND email-confirmed), so the client cannot choose the account and
// cannot grant access to anyone else. It never looks at seller_details.
export async function grantSellerAccess() {
  const { data, error } = await getSupabaseClient().rpc("grant_seller_access");
  if (error) {
    if (isMissingSellerAccessError(error)) throw new Error(sellerAccessNotConfiguredMessage);
    throw error;
  }
  return data === true;
}
