// Tests for the NexTech public-profile client wrapper.
//
// public.public_profile(text) is the single, narrow RPC that lets a visitor at
// /profile/<username> read only the safe display fields an account owner published. These
// tests stub supabase-js and assert the client's request shape and its error handling.
//
// Run: node --experimental-test-module-mocks --test src/lib/publicProfile.test.js
import assert from "node:assert/strict";
import test, { mock } from "node:test";

const rpcCalls = [];
let rpcResponder = () => ({ data: null, error: null });

// Stands in for supabase-js: records the RPC name/arguments and resolves like a real request.
mock.module(new URL("./supabase.js", import.meta.url), {
  exports: {
    getSupabaseClient: () => ({
      rpc(name, args) {
        rpcCalls.push({ name, args });
        return Promise.resolve(rpcResponder(name, args));
      },
    }),
  },
});

const {
  fetchPublicProfile,
  isMissingPublicProfileError,
  publicProfileNotConfiguredMessage,
} = await import("./publicProfile.js");

test("treats a missing migration as not-configured, not as profile-not-found", () => {
  for (const code of ["PGRST202", "PGRST205", "42P01", "42883"]) {
    assert.equal(isMissingPublicProfileError({ code }), true);
  }
  assert.equal(isMissingPublicProfileError({ code: "23505" }), false);
  assert.equal(isMissingPublicProfileError(undefined), false);
});

test("fetchPublicProfile() sends the trimmed username to public_profile", async () => {
  rpcCalls.length = 0;
  rpcResponder = () => ({ data: { display_name: "Ada" }, error: null });
  const profile = await fetchPublicProfile("  nextech_dev  ");
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].name, "public_profile");
  assert.deepEqual(rpcCalls[0].args, { candidate_username: "nextech_dev" });
  assert.deepEqual(profile, { display_name: "Ada" });
});

test("fetchPublicProfile() returns null without calling the server for an empty username", async () => {
  rpcCalls.length = 0;
  assert.equal(await fetchPublicProfile("   "), null);
  assert.equal(await fetchPublicProfile(undefined), null);
  assert.equal(rpcCalls.length, 0);
});

test("fetchPublicProfile() returns null when no profile matches the username", async () => {
  rpcResponder = () => ({ data: null, error: null });
  assert.equal(await fetchPublicProfile("nobody"), null);
});

test("fetchPublicProfile() maps a missing migration to a clear not-configured message", async () => {
  rpcResponder = () => ({ data: null, error: { code: "PGRST202", message: "function not found" } });
  await assert.rejects(() => fetchPublicProfile("nextech_dev"), new RegExp(publicProfileNotConfiguredMessage));
});

test("fetchPublicProfile() surfaces a real error instead of pretending the profile is missing", async () => {
  const dbError = { code: "57014", message: "canceling statement due to statement timeout" };
  rpcResponder = () => ({ data: null, error: dbError });
  await assert.rejects(() => fetchPublicProfile("nextech_dev"), (error) => error === dbError);
});
