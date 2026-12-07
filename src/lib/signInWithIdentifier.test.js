// Tests for the NexTech identifier login wrapper (email OR username).
//
// An email identifier keeps the Supabase password grant; a username identifier goes
// through the login-with-username Edge Function and is applied with auth.setSession.
// supabase-js is stubbed here so no request is ever made, and the assertions cover the
// request shape, the token-only success path and the fail-closed error mapping.
//
// Run: node --experimental-test-module-mocks --test src/lib/signInWithIdentifier.test.js
import assert from "node:assert/strict";
import test, { mock } from "node:test";

const calls = { signInWithPassword: [], invoke: [], setSession: [] };
let passwordResponder;
let invokeResponder;
let setSessionResponder;

mock.module(new URL("./supabase.js", import.meta.url), {
  exports: {
    getSupabaseClient: () => ({
      auth: {
        signInWithPassword(credentials) {
          calls.signInWithPassword.push(credentials);
          return Promise.resolve(passwordResponder(credentials));
        },
        setSession(session) {
          calls.setSession.push(session);
          return Promise.resolve(setSessionResponder(session));
        },
      },
      functions: {
        invoke(name, options) {
          calls.invoke.push({ name, options });
          return Promise.resolve(invokeResponder(name, options));
        },
      },
    }),
  },
});

const { invalidCredentialsMessage, signInWithIdentifier } = await import("./auth.js");

function reset() {
  calls.signInWithPassword.length = 0;
  calls.invoke.length = 0;
  calls.setSession.length = 0;
  passwordResponder = () => ({ data: { session: { access_token: "email-access" } }, error: null });
  invokeResponder = () => ({
    data: { session: { access_token: "access", refresh_token: "refresh" } },
    error: null,
    response: new Response(null, { status: 200 }),
  });
  setSessionResponder = () => ({ data: null, error: null });
}

// Mirrors how supabase-js surfaces a non-2xx Edge Function response: a FunctionsHttpError
// whose `context` is the raw Response carrying the function's JSON body.
function functionError(payload, status = 401) {
  const response = new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
  return {
    data: null,
    error: { name: "FunctionsHttpError", message: "Edge Function returned a non-2xx status code", context: response },
    response,
  };
}

test("signs in with an email through Supabase and never calls the function", async () => {
  reset();

  const session = await signInWithIdentifier({ identifier: "Sam@Example.com", password: "hunter2!" });

  assert.equal(session.session.access_token, "email-access");
  assert.equal(calls.signInWithPassword.length, 1);
  assert.deepEqual(calls.signInWithPassword[0], { email: "sam@example.com", password: "hunter2!" });
  assert.equal(calls.invoke.length, 0);
});

test("signs in with a username through the function and applies the returned session", async () => {
  reset();

  const session = await signInWithIdentifier({ identifier: "  Sam_Doe  ", password: "hunter2!" });

  assert.equal(calls.invoke.length, 1);
  assert.equal(calls.invoke[0].name, "login-with-username");
  assert.deepEqual(calls.invoke[0].options, { body: { username: "sam_doe", password: "hunter2!" } });
  assert.deepEqual(calls.setSession[0], { access_token: "access", refresh_token: "refresh" });
  assert.equal(session.access_token, "access");
});

test("rejects a malformed identifier locally without any request", async () => {
  reset();

  await assert.rejects(
    () => signInWithIdentifier({ identifier: "sam doe", password: "hunter2!" }),
    (error) => error.message === invalidCredentialsMessage && error.code === "invalid_credentials",
  );
  assert.equal(calls.signInWithPassword.length, 0);
  assert.equal(calls.invoke.length, 0);
});

test("maps a function error to the generic message and never exposes an email", async () => {
  reset();
  invokeResponder = () => functionError({ error: invalidCredentialsMessage, code: "invalid_credentials" });

  await assert.rejects(
    () => signInWithIdentifier({ identifier: "sam_doe", password: "wrong" }),
    (error) => {
      assert.equal(error.message, invalidCredentialsMessage);
      assert.equal(error.code, "invalid_credentials");
      assert.doesNotMatch(error.message, /@/);
      return true;
    },
  );
  assert.equal(calls.setSession.length, 0);
});

test("folds an unverified-account failure into the same generic message as a wrong password", async () => {
  reset();
  // The function now returns ONE generic 401 for an unknown username, a wrong password
  // AND an unverified account (no distinct code), so the client must surface the same
  // failure for all three and never special-case an unverified state.
  invokeResponder = () => functionError({ error: invalidCredentialsMessage }, 401);

  await assert.rejects(
    () => signInWithIdentifier({ identifier: "sam_doe", password: "hunter2!" }),
    (error) => {
      assert.equal(error.message, invalidCredentialsMessage);
      assert.notEqual(error.code, "email_not_confirmed");
      assert.doesNotMatch(error.message, /verif|confirm/i);
      return true;
    },
  );
  assert.equal(calls.setSession.length, 0);
});

test("fails closed when the function returns no usable session", async () => {
  reset();
  invokeResponder = () => ({
    data: { session: { access_token: "access" } },
    error: null,
    response: new Response(null, { status: 200 }),
  });

  await assert.rejects(
    () => signInWithIdentifier({ identifier: "sam_doe", password: "hunter2!" }),
    /unexpected response/,
  );
  assert.equal(calls.setSession.length, 0);
});

test("surfaces a setSession failure instead of pretending to be signed in", async () => {
  reset();
  setSessionResponder = () => ({
    data: null,
    error: { code: "refresh_token_not_found", message: "Invalid Refresh Token" },
  });

  await assert.rejects(
    () => signInWithIdentifier({ identifier: "sam_doe", password: "hunter2!" }),
    (error) => error.code === "refresh_token_not_found",
  );
});
