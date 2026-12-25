import assert from "node:assert/strict";
import test from "node:test";
import { isMissingRelationError } from "./errors.js";

test("maps missing table and missing column codes to not-configured errors", () => {
  for (const code of ["PGRST205", "42P01", "42703", "PGRST204"]) {
    assert.equal(isMissingRelationError({ code }), true);
  }
});

test("ignores absent errors and unrelated error codes", () => {
  assert.equal(isMissingRelationError(null), false);
  assert.equal(isMissingRelationError(undefined), false);
  assert.equal(isMissingRelationError({}), false);
  assert.equal(isMissingRelationError({ code: "23505" }), false);
});
