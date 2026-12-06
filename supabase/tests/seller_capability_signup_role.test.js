// Static review of the corrective seller-capability migration. These tests do not
// connect to a database and do not execute SQL. They pin the safety properties of:
//   supabase/migrations/20261127130000_seller_capability_and_signup_role_fix.sql
//
//   * handle_new_user_profile() ALWAYS inserts role = 'customer' and never reads a
//     role from the signup metadata (this is the fix for the 42501 signup failure);
//   * the role-protection trigger is never disabled, bypassed or redefined;
//   * the server-side username validation and the bounded 12-attempt retry survive;
//   * seller access is a SEPARATE capability (seller_accounts + grant/has functions),
//     never inferred from profiles.role or from seller_details;
//   * existing sellers are backfilled, and nothing existing is dropped or weakened.
//
// Run: node --test supabase/tests/seller_capability_signup_role.test.js
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), "..", "migrations");
const sql = readFileSync(
  join(migrationsDir, "20261127130000_seller_capability_and_signup_role_fix.sql"),
  "utf8",
);

// The executable SQL, with every `--` comment line stripped, so the rollback block and
// the explanatory comments cannot satisfy (or break) a structural assertion.
const code = sql.replace(/^[ \t]*--.*$/gm, "");

function functionBody(marker) {
  const start = code.indexOf(marker);
  assert.notEqual(start, -1, `missing ${marker}`);
  const end = code.indexOf("\n$$;", start);
  assert.notEqual(end, -1, `missing the end of ${marker}`);
  return code.slice(start, end + 4);
}

const triggerBody = functionBody("create or replace function public.handle_new_user_profile(");

test("the trigger function ALWAYS creates a customer profile", () => {
  // The role is the literal 'customer', never taken from the signup metadata.
  assert.doesNotMatch(triggerBody, /raw_user_meta_data\s*->>\s*'role'/);
  assert.doesNotMatch(triggerBody, /then\s+'seller'/);
  assert.match(triggerBody, /'customer'/);
  assert.match(
    triggerBody,
    /insert into public\.profiles \(id, email, full_name, username, role, seller_details\)/,
  );
});

test("the trigger function keeps seller_details, username validation and the bounded retry", () => {
  assert.match(triggerBody, /raw_user_meta_data -> 'seller_details'/);
  assert.match(triggerBody, /raw_username ~ '\^\[a-z0-9_\]\{3,20\}\$'/);
  assert.match(triggerBody, /for attempt in 1\.\.12 loop/);
  assert.match(triggerBody, /exception when unique_violation then/);
  assert.match(triggerBody, /raise exception 'Could not assign a unique profile username/);
  assert.match(triggerBody, /security definer/);
  assert.match(triggerBody, /set search_path = ''/);
});

test("the role-protection trigger is never disabled, bypassed or redefined", () => {
  assert.doesNotMatch(code, /create or replace function public\.nextech_protect_profile_role/);
  assert.doesNotMatch(code, /drop trigger/i);
  assert.doesNotMatch(code, /disable trigger/i);
  assert.doesNotMatch(code, /drop function[^;]*nextech_protect_profile_role/i);
  assert.doesNotMatch(code, /alter table\s+public\.profiles\s+disable row level security/i);
});

test("the migration does not run as a role that would bypass the trigger", () => {
  assert.doesNotMatch(code, /set\s+role\s+postgres/i);
  assert.doesNotMatch(code, /session_replication_role/i);
  assert.doesNotMatch(code, /alter table\s+public\.profiles\s+disable trigger/i);
});

test("seller access is a separate capability, never a role or seller_details", () => {
  assert.match(code, /create table public\.seller_accounts/);
  assert.match(code, /create or replace function public\.grant_seller_access\(\)/);
  assert.match(code, /create or replace function public\.has_seller_access\(\)/);

  // grant_seller_access() derives the identity from the verified JWT (auth.uid()) and
  // requires a confirmed email; it never reads a role or seller_details from the caller.
  const grantBody = functionBody("create or replace function public.grant_seller_access(");
  assert.match(grantBody, /auth\.uid\(\)/);
  assert.match(grantBody, /email_confirmed_at/);
  assert.match(grantBody, /insert into public\.seller_accounts/);
  assert.match(grantBody, /security definer/);
  assert.match(grantBody, /set search_path = ''/);
  assert.doesNotMatch(grantBody, /raw_user_meta_data/);
  assert.doesNotMatch(grantBody, /seller_details/);

  // has_seller_access() reads only the capability table.
  const hasBody = functionBody("create or replace function public.has_seller_access(");
  assert.match(hasBody, /seller_accounts/);
  assert.match(hasBody, /auth\.uid\(\)/);
  assert.match(hasBody, /security definer/);
});

test("seller_accounts is locked down: RLS on, read-your-own only, no write policy", () => {
  assert.match(code, /alter table public\.seller_accounts enable row level security/);
  assert.match(code, /create policy "Sellers read their own seller account"/);
  assert.match(code, /for select/);
  assert.doesNotMatch(code, /for insert/i);
  assert.doesNotMatch(code, /for update/i);
  assert.doesNotMatch(code, /for delete/i);
});

test("existing sellers are backfilled non-destructively", () => {
  assert.match(code, /insert into public\.seller_accounts/);
  assert.match(code, /where p\.role = 'seller'/);
  assert.match(code, /on conflict \(user_id\) do nothing/);
});

test("the migration is non-destructive to existing objects", () => {
  assert.doesNotMatch(code, /drop constraint/i);
  assert.doesNotMatch(code, /drop index/i);
  assert.doesNotMatch(code, /drop policy/i);
  assert.doesNotMatch(code, /drop table public\.profiles/i);
  assert.doesNotMatch(code, /truncate\s+public\./i);
  assert.doesNotMatch(code, /delete from public\.profiles/i);
  assert.doesNotMatch(code, /update public\.profiles/i);
  assert.doesNotMatch(code, /alter table\s+public\.profiles\b/i);
});

test("postconditions guard the end state", () => {
  assert.match(code, /to_regprocedure\('public\.handle_new_user_profile\(\)'\)/);
  assert.match(code, /conname = 'profiles_username_key'/);
  assert.match(code, /to_regclass\('public\.profiles_username_normalized_unique_idx'\)/);
  assert.match(code, /pg_policies/);
  assert.match(code, /raise exception/);
});

test("a rollback path is documented", () => {
  assert.match(sql, /-- Rollback/);
});
