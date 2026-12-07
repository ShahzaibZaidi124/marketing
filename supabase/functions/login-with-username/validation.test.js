import assert from "node:assert/strict";
import test from "node:test";
import { invalidCredentialsMessage, parseUsernameLoginBody } from "./validation.js";

test("normalizes the username like lower(btrim(...)) and keeps the raw password", () => {
  const result = parseUsernameLoginBody({ username: "  Sam_Doe  ", password: "hunter2!" });

  assert.equal(result.error, "");
  assert.deepEqual(result.value, { username: "sam_doe", password: "hunter2!" });
});

test("returns the same generic error for every malformed body", () => {
  for (const body of [null, undefined, "username=sam", 42, [], {}, { username: "sam_doe" }]) {
    const result = parseUsernameLoginBody(body);
    assert.equal(result.value, null);
    assert.equal(result.error, invalidCredentialsMessage);
  }
});

test("rejects usernames outside the 3-20 character [a-z0-9_] rule", () => {
  for (const username of ["ab", "a".repeat(21), "sam doe", "sam-doe", "sám", "@sam", "SAM DOE"]) {
    assert.equal(
      parseUsernameLoginBody({ username, password: "hunter2!" }).error,
      invalidCredentialsMessage,
    );
  }
});

test("guards the password payload length without enforcing a policy", () => {
  assert.equal(parseUsernameLoginBody({ username: "sam_doe", password: "x".repeat(1024) }).error, "");
  assert.equal(
    parseUsernameLoginBody({ username: "sam_doe", password: "x".repeat(1025) }).error,
    invalidCredentialsMessage,
  );
  assert.equal(
    parseUsernameLoginBody({ username: "sam_doe", password: 12345 }).error,
    invalidCredentialsMessage,
  );
});

test("reads only the username and password and never echoes an email", () => {
  const result = parseUsernameLoginBody({
    username: "sam_doe",
    password: "hunter2!",
    email: "sam@example.com",
    role: "admin",
  });

  assert.deepEqual(Object.keys(result.value).sort(), ["password", "username"]);
  assert.doesNotMatch(JSON.stringify(result.value), /sam@example\.com/);
});
