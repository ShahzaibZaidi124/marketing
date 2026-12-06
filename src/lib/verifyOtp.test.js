// Tests for the signup email-OTP client helpers in src/lib/auth.js.
//
// supabase.auth.verifyOtp() and supabase.auth.resend() are stubbed so these tests
// assert the exact request shape (email normalized, token kept as a string, type
// "signup") without any network access.
//
// Run: node --experimental-test-module-mocks --test src/lib/verifyOtp.test.js
import assert from "node:assert/strict";
import test, { mock } from "node:test";

const calls = [];
let responder = () => ({ data: null, error: null });

// Stands in for supabase-js: records the call and resolves like a real request.
mock.module(new URL("./supabase.js", import.meta.url), {
  exports: {
    getSupabaseClient: () => ({
      auth: {
        verifyOtp(args) {
          calls.push({ method: "verifyOtp", args });
          return Promise.resolve(responder("verifyOtp", args));
        },
        resend(args) {
          calls.push({ method: "resend", args });
          return Promise.resolve(responder("resend", args));
        },
      },
    }),
  },
});

const {
  otpCodeRequiredMessage,
  resendConfirmationEmail,
  verifySignupOtp,
} = await import("./auth.js");

test("verifySignupOtp verifies a signup code with the normalized email and the raw token", async () => {
  calls.length = 0;
  responder = () => ({ data: { user: { id: "u1" }, session: { access_token: "token-1" } }, error: null });
  const result = await verifySignupOtp({ email: "  Sam@Example.COM ", token: "012345" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, "verifyOtp");
  assert.deepEqual(calls[0].args, { email: "sam@example.com", token: "012345", type: "signup" });
  // verifyOtp returns (and stores) the authenticated session; the caller uses it.
  assert.equal(result.session.access_token, "token-1");
});

test("verifySignupOtp rejects a code that is not six digits before calling Supabase", async () => {
  calls.length = 0;
  await assert.rejects(
    () => verifySignupOtp({ email: "sam@example.com", token: "12345" }),
    new RegExp(otpCodeRequiredMessage.replace(".", "\\.")),
  );
  assert.equal(calls.length, 0);
});

test("verifySignupOtp requires an email address", async () => {
  calls.length = 0;
  await assert.rejects(() => verifySignupOtp({ email: "", token: "123456" }));
  assert.equal(calls.length, 0);
});

test("verifySignupOtp surfaces the Supabase error unchanged so the screen can map it", async () => {
  const dbError = { code: "otp_expired", message: "Token has expired or is invalid" };
  responder = () => ({ data: null, error: dbError });
  await assert.rejects(() => verifySignupOtp({ email: "sam@example.com", token: "123456" }), (error) => error === dbError);
});

test("resendConfirmationEmail resends the signup email for the normalized address", async () => {
  calls.length = 0;
  responder = () => ({ data: {}, error: null });
  await resendConfirmationEmail({ email: " Sam@Example.com " });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, "resend");
  assert.deepEqual(calls[0].args, { type: "signup", email: "sam@example.com" });
});
