// Tests for the 6-digit password-recovery client helpers in src/lib/auth.js.
//
// supabase.auth.resetPasswordForEmail(), verifyOtp() and updateUser() are stubbed so
// these tests assert the exact request shape (normalized email, token kept as a string,
// type "recovery", password update) without any network access.
//
// Run: node --experimental-test-module-mocks --test src/lib/recoveryOtp.test.js
import assert from "node:assert/strict";
import test, { mock } from "node:test";

// sendRecoveryOtp builds its redirectTo from window.location.origin, which does not exist
// under `node --test`. Stub the browser global so the production code stays untouched.
globalThis.window = { location: { origin: "https://nextech.example" } };

const calls = [];
let responder = () => ({ data: null, error: null });

// Stands in for supabase-js: records each call and resolves like a real request.
mock.module(new URL("./supabase.js", import.meta.url), {
  exports: {
    getSupabaseClient: () => ({
      auth: {
        resetPasswordForEmail(email, options) {
          calls.push({ method: "resetPasswordForEmail", email, options });
          return Promise.resolve(responder("resetPasswordForEmail", { email, options }));
        },
        verifyOtp(args) {
          calls.push({ method: "verifyOtp", args });
          return Promise.resolve(responder("verifyOtp", args));
        },
        updateUser(args) {
          calls.push({ method: "updateUser", args });
          return Promise.resolve(responder("updateUser", args));
        },
      },
    }),
  },
});

const {
  otpCodeRequiredMessage,
  sendRecoveryOtp,
  updateUserPassword,
  verifyRecoveryOtp,
} = await import("./auth.js");

test("sendRecoveryOtp requests a recovery email for the normalized address", async () => {
  calls.length = 0;
  responder = () => ({ data: {}, error: null });

  await sendRecoveryOtp("  Sam@Example.COM ");

  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, "resetPasswordForEmail");
  assert.equal(calls[0].email, "sam@example.com");
});

test("sendRecoveryOtp requires an email and never calls Supabase without one", async () => {
  calls.length = 0;

  await assert.rejects(() => sendRecoveryOtp(""));

  assert.equal(calls.length, 0);
});

test("sendRecoveryOtp can be called again to resend the code", async () => {
  calls.length = 0;
  responder = () => ({ data: {}, error: null });

  await sendRecoveryOtp("sam@example.com");
  await sendRecoveryOtp("sam@example.com");

  assert.equal(calls.length, 2);
  assert.ok(calls.every((call) => call.method === "resetPasswordForEmail"));
});

test("sendRecoveryOtp surfaces the Supabase error unchanged so the screen can map it", async () => {
  calls.length = 0;
  const dbError = { code: "over_email_send_rate_limit", message: "Email rate limit exceeded" };
  responder = () => ({ data: null, error: dbError });

  await assert.rejects(() => sendRecoveryOtp("sam@example.com"), (error) => error === dbError);
});

test("verifyRecoveryOtp verifies a recovery code with the normalized email and raw token", async () => {
  calls.length = 0;
  responder = () => ({ data: { user: { id: "u1" }, session: { access_token: "recovery-1" } }, error: null });

  const result = await verifyRecoveryOtp({ email: "  Sam@Example.COM ", token: "012345" });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, "verifyOtp");
  assert.deepEqual(calls[0].args, { email: "sam@example.com", token: "012345", type: "recovery" });
  // verifyOtp returns (and stores) the recovery session; the reset screen uses it.
  assert.equal(result.session.access_token, "recovery-1");
});

test("verifyRecoveryOtp rejects a code that is not six digits before calling Supabase", async () => {
  calls.length = 0;

  await assert.rejects(
    () => verifyRecoveryOtp({ email: "sam@example.com", token: "12345" }),
    new RegExp(otpCodeRequiredMessage.replace(".", "\\.")),
  );
  assert.equal(calls.length, 0);
});

test("verifyRecoveryOtp requires an email address", async () => {
  calls.length = 0;

  await assert.rejects(() => verifyRecoveryOtp({ email: "", token: "123456" }));
  assert.equal(calls.length, 0);
});

test("verifyRecoveryOtp surfaces the Supabase error unchanged so the screen can map it", async () => {
  calls.length = 0;
  const dbError = { code: "otp_expired", message: "Token has expired or is invalid" };
  responder = () => ({ data: null, error: dbError });

  await assert.rejects(
    () => verifyRecoveryOtp({ email: "sam@example.com", token: "123456" }),
    (error) => error === dbError,
  );
});

test("updateUserPassword saves the confirmed new password", async () => {
  calls.length = 0;
  responder = () => ({ data: { user: { id: "u1" } }, error: null });

  await updateUserPassword("Passw0rd!");

  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, "updateUser");
  assert.deepEqual(calls[0].args, { password: "Passw0rd!" });
});
