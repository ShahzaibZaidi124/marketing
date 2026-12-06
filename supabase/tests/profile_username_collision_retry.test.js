// Static review of the username collision migration. These tests do not connect to
// a database and do not execute SQL. They pin the safety properties of:
//   supabase/migrations/20261127120000_profile_username_collision_retry.sql
//
//   * handle_new_user_profile() keeps the chosen username when it is free;
//   * it normalizes with lower(btrim(...)) to match both username constraints;
//   * every generated username (chosen name, collision suffix and UUID fallback)
//     stays inside the app's existing 3-20 character rule;
//   * it retries a real unique_violation with bounded, deterministic suffixes;
//   * when every bounded attempt is taken it raises instead of inserting a duplicate;
//   * it does NOT drop or weaken any unique constraint, index, policy or the table;
//   * the id-conflict path never overwrites username or role.
//
// Run: node --test supabase/tests/profile_username_collision_retry.test.js
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), "..", "migrations");
const sql = readFileSync(join(migrationsDir, "20261127120000_profile_username_collision_retry.sql"), "utf8");

// The executable SQL, with every `--` comment line stripped, so the rollback block
// and the explanatory comments cannot satisfy (or break) a structural assertion.
const code = sql.replace(/^[ \t]*--.*$/gm, "");

function functionBody(marker) {
  const start = code.indexOf(marker);
  assert.notEqual(start, -1, `missing ${marker}`);
  const end = code.indexOf("\n$$;", start);
  assert.notEqual(end, -1, `missing the end of ${marker}`);
  return code.slice(start, end + 4);
}

const body = functionBody("create or replace function public.handle_new_user_profile(");

// The username rules the app already enforces client-side
// (^[a-z0-9_]{3,20}$ after lower(btrim(...))). Re-implemented here so the migration's
// candidate formula can be exercised without a database.
const minUsernameLength = 3;
const maxUsernameLength = 20;

// Mirrors the SQL exactly:
//   candidate := coalesce(base_username, 'u_' || left(id_token, 18));
//   ... on collision ...
//   suffix_len := least(18, 3 + attempt);
//   candidate := left(coalesce(base_username, 'u'), 20 - 1 - suffix_len)
//                || '_' || left(id_token, suffix_len);
function nextCandidate(baseUsername, idToken, attempt) {
  const suffixLen = Math.min(18, 3 + attempt);
  const base = baseUsername ?? "u";
  return `${base.slice(0, maxUsernameLength - 1 - suffixLen)}_${idToken.slice(0, suffixLen)}`;
}

const sampleIdToken = "0123456789abcdef0123456789abcdef"; // 32 hex chars, like a dash-stripped UUID.

// Mirrors the SQL server-side validation exactly:
//   raw_username  := lower(btrim(coalesce(meta->>'username', '')));
//   base_username := case when raw_username ~ '^[a-z0-9_]{3,20}$' then raw_username else null end;
const usernamePattern = /^[a-z0-9_]{3,20}$/;
function validateBaseUsername(rawMetaUsername) {
  const raw = String(rawMetaUsername ?? "").trim().toLowerCase();
  return usernamePattern.test(raw) ? raw : null;
}

test("the migration replaces exactly one trigger function and nothing else", () => {
  assert.equal(code.match(/create or replace function public\.handle_new_user_profile\(/g)?.length, 1);
  // The trigger itself is reused, not recreated.
  assert.doesNotMatch(code, /drop trigger/);
  assert.doesNotMatch(code, /create trigger/);
  // The availability helper is not touched by this migration.
  assert.doesNotMatch(code, /is_profile_username_taken/);
});

test("the supplied username is validated and normalized on the server", () => {
  // Trim + lowercase, matching profiles_username_normalized_unique_idx.
  assert.match(body, /lower\(btrim\(coalesce\(new\.raw_user_meta_data ->> 'username', ''\)\)\)/);
  // The same rule the frontend enforces; anything else becomes NULL and falls back.
  assert.match(body, /raw_username ~ '\^\[a-z0-9_\]\{3,20\}\$'/);
  assert.match(body, /security definer/);
  assert.match(body, /set search_path = ''/);
});

test("the server keeps a valid supplied name and falls back for a missing or invalid one", () => {
  assert.equal(validateBaseUsername("  Sam_Doe  "), "sam_doe");
  assert.equal(validateBaseUsername("a".repeat(20)), "a".repeat(20));
  for (const invalid of [null, undefined, "", "ab", "a".repeat(21), "sam doe", "sam-doe", "Sam@doe", "sám"]) {
    assert.equal(validateBaseUsername(invalid), null, `"${invalid}" must be rejected`);
    // A rejected name uses the UUID fallback, which is itself a valid username.
    const fallback = `u_${sampleIdToken.slice(0, 18)}`;
    assert.match(fallback, usernamePattern);
    assert.equal(fallback.length, 20);
  }
});

test("collisions are retried with a bounded, deterministic loop", () => {
  // Bounded loop, not a WHILE that could spin.
  assert.match(body, /for attempt in 1\.\.12 loop/);
  assert.doesNotMatch(body, /while /i);
  // A real duplicate-key error is what drives the retry (covers both username constraints).
  assert.match(body, /exception when unique_violation then/);
  // Deterministic suffix derived from the caller's own unique id.
  assert.match(body, /suffix_len := least\(18, 3 \+ attempt\);/);
  assert.match(body, /left\(coalesce\(base_username, 'u'\), 20 - 1 - suffix_len\)/);
  assert.match(body, /\|\| '_' \|\| left\(id_token, suffix_len\)/);
  assert.match(body, /return new;/);
});

test("collision suffixes grow with each attempt and never repeat", () => {
  const seen = new Set();
  for (let attempt = 1; attempt <= 12; attempt += 1) {
    const candidate = nextCandidate("sam", sampleIdToken, attempt);
    assert.ok(!seen.has(candidate), `attempt ${attempt} produced a duplicate candidate`);
    seen.add(candidate);
  }
  // The suffix is a slice of this user's own UUID, so two users with the same chosen
  // name never resolve to the same value.
  const first = nextCandidate("sam", sampleIdToken, 1);
  const other = nextCandidate("sam", "fedcba9876543210fedcba9876543210", 1);
  assert.notEqual(first, other);
});

test("every generated username stays within the 3-20 character rule", () => {
  // The chosen name is client-validated to 3-20 characters before signup, so it is
  // preserved as-is; the null case exercises the UUID fallback. The suffix and the
  // fallback are the values the trigger *generates*, and both must stay 3-20.
  const bases = [null, "abc", "sam_doe", "a".repeat(20)];
  for (const base of bases) {
    // The very first candidate the trigger inserts.
    const initial = base ?? `u_${sampleIdToken.slice(0, 18)}`;
    assert.ok(
      initial.length >= minUsernameLength && initial.length <= maxUsernameLength,
      `initial candidate "${initial}" (${initial.length}) is outside 3-20`,
    );
    for (let attempt = 1; attempt <= 12; attempt += 1) {
      const candidate = nextCandidate(base, sampleIdToken, attempt);
      assert.ok(
        candidate.length >= minUsernameLength && candidate.length <= maxUsernameLength,
        `attempt ${attempt} produced "${candidate}" (${candidate.length}), outside 3-20`,
      );
      assert.match(candidate, /^[a-z0-9_]+$/, `attempt ${attempt} produced a non-conforming username`);
    }
  }
});

test("the UUID-derived fallback is at most 20 characters", () => {
  assert.match(body, /coalesce\(base_username, 'u_' \|\| left\(id_token, 18\)\)/);
  assert.ok(`u_${sampleIdToken.slice(0, 18)}`.length <= maxUsernameLength);
});

test("exhausting every attempt raises instead of inserting a duplicate", () => {
  // Exactly one INSERT exists: the one inside the bounded loop.
  assert.equal(body.match(/insert into public\.profiles/g)?.length, 1);
  // The old unbounded post-loop fallback insert is gone.
  assert.doesNotMatch(body, /'user_' \|\| id_token/);
  assert.match(body, /raise exception 'Could not assign a unique profile username/);
});

test("the id-conflict path never overwrites username or role", () => {
  const doUpdateClauses = body.match(/on conflict \(id\) do update[\s\S]*?;/g) || [];
  assert.ok(doUpdateClauses.length >= 1, "the insert must keep its ON CONFLICT (id) clause");
  for (const clause of doUpdateClauses) {
    assert.match(clause, /set email = excluded\.email/);
    assert.match(clause, /full_name = excluded\.full_name/);
    assert.doesNotMatch(clause, /username/);
    assert.doesNotMatch(clause, /role/);
  }
});

test("the migration is non-destructive", () => {
  assert.doesNotMatch(code, /drop constraint/i);
  assert.doesNotMatch(code, /drop index/i);
  assert.doesNotMatch(code, /alter table\s+public\.profiles/i);
  assert.doesNotMatch(code, /drop policy/i);
  assert.doesNotMatch(code, /create policy/i);
  assert.doesNotMatch(code, /truncate/i);
  assert.doesNotMatch(code, /delete from/i);
  // It never redefines the existing uniqueness objects.
  assert.doesNotMatch(code, /create unique index/i);
  assert.doesNotMatch(code, /drop function/i);
});

test("postconditions guard the uniqueness guarantees", () => {
  assert.match(code, /to_regprocedure\('public\.handle_new_user_profile\(\)'\)/);
  assert.match(code, /conname = 'profiles_username_key'/);
  assert.match(code, /to_regclass\('public\.profiles_username_normalized_unique_idx'\)/);
  assert.match(code, /raise exception/);
});

test("a rollback path back to the original function is documented", () => {
  assert.match(sql, /-- Rollback/);
});
