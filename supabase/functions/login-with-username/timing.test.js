import assert from "node:assert/strict";
import test from "node:test";
import { minimumResponseDurationMs, padResponseTime } from "./timing.js";

function recordingSleep() {
  const slept = [];
  return {
    slept,
    sleep: (delayMs) => {
      slept.push(delayMs);
      return Promise.resolve();
    },
  };
}

test("waits the remaining time when the handler finished faster than the floor", async () => {
  const { slept, sleep } = recordingSleep();

  await padResponseTime(1_000, { minimumMs: 600, now: () => 1_400, sleep });

  assert.deepEqual(slept, [200]);
});

test("does not wait when the handler already exceeded the floor", async () => {
  const { slept, sleep } = recordingSleep();

  await padResponseTime(1_000, { minimumMs: 600, now: () => 1_900, sleep });

  assert.deepEqual(slept, []);
});

test("does not wait when the handler landed exactly on the floor", async () => {
  const { slept, sleep } = recordingSleep();

  await padResponseTime(0, { minimumMs: 600, now: () => 600, sleep });

  assert.deepEqual(slept, []);
});

test("pads to a floor that is large enough to cover a typical grant round trip", () => {
  // The floor only helps if it comfortably exceeds the early-return path; a floor that
  // is too small would leave the unknown-username branch measurably faster.
  assert.equal(typeof minimumResponseDurationMs, "number");
  assert.ok(minimumResponseDurationMs >= 400);
});
