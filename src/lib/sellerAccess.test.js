// Tests for the NexTech seller-capability client wrapper.
//
// public.has_seller_access() is the server-side capability check and
// public.grant_seller_access() the self-service opt-in. Both are RPCs, so these tests
// stub supabase-js and assert the client's request shape and its fail-closed handling.
//
// Run: node --experimental-test-module-mocks --test src/lib/sellerAccess.test.js
import assert from "node:assert/strict";
import test, { mock } from "node:test";

const rpcCalls = [];
let rpcResponder = () => ({ data: null, error: null });

// Stands in for supabase-js: records the RPC name/arguments and resolves like a real
// request. Nothing here touches the network.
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
  grantSellerAccess,
  hasSellerAccess,
  isMissingSellerAccessError,
  sellerAccessNotConfiguredMessage,
} = await import("./sellerAccess.js");

test("treats a missing seller migration as not-configured, not as an allow", () => {
  for (const code of ["PGRST202", "PGRST205", "42P01", "42883"]) {
    assert.equal(isMissingSellerAccessError({ code }), true);
  }
  assert.equal(isMissingSellerAccessError({ code: "23505" }), false);
  assert.equal(isMissingSellerAccessError(undefined), false);
});

test("hasSellerAccess() returns true only when the server says exactly true", async () => {
  rpcCalls.length = 0;
  rpcResponder = () => ({ data: true, error: null });
  assert.equal(await hasSellerAccess(), true);
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].name, "has_seller_access");

  rpcResponder = () => ({ data: false, error: null });
  assert.equal(await hasSellerAccess(), false);

  // Anything that is not exactly true is treated as no access.
  rpcResponder = () => ({ data: "true", error: null });
  assert.equal(await hasSellerAccess(), false);
});

test("hasSellerAccess() fails closed when the function is missing", async () => {
  rpcResponder = () => ({ data: null, error: { code: "PGRST202", message: "function not found" } });
  assert.equal(await hasSellerAccess(), false);
});

test("hasSellerAccess() surfaces a real error instead of pretending there is no access", async () => {
  const dbError = { code: "57014", message: "canceling statement due to statement timeout" };
  rpcResponder = () => ({ data: null, error: dbError });
  await assert.rejects(() => hasSellerAccess(), (error) => error === dbError);
});

test("grantSellerAccess() calls the server-side grant with no arguments", async () => {
  rpcCalls.length = 0;
  rpcResponder = () => ({ data: true, error: null });
  assert.equal(await grantSellerAccess(), true);
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].name, "grant_seller_access");
  // The account is chosen by auth.uid() server-side; the client sends no identity.
  assert.equal(rpcCalls[0].args, undefined);
});

test("grantSellerAccess() maps a missing migration to a clear not-configured message", async () => {
  rpcResponder = () => ({ data: null, error: { code: "PGRST202" } });
  await assert.rejects(() => grantSellerAccess(), new RegExp(sellerAccessNotConfiguredMessage));
});

test("grantSellerAccess() surfaces a real authorization failure from the server", async () => {
  const dbError = { code: "42501", message: "Confirm your email address before enabling seller access." };
  rpcResponder = () => ({ data: null, error: dbError });
  await assert.rejects(() => grantSellerAccess(), (error) => error === dbError);
});
