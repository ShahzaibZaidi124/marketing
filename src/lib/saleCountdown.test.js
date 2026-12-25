import test from "node:test";
import assert from "node:assert/strict";
import {
  SALE_END_MS,
  SALE_PHASE,
  SALE_START_MS,
  getSaleCountdown,
  getSalePhase,
  getSalePricing,
} from "./saleCountdown.js";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const PKT_OFFSET = 5 * HOUR;

function parts(countdown) {
  return {
    days: countdown.days,
    hours: countdown.hours,
    minutes: countdown.minutes,
    seconds: countdown.seconds,
  };
}

// The declared window must equal the requested PKT wall-clock times.
test("the sale window matches 27 Dec 2026 20:00 PKT and 2 Jan 2027 23:59 PKT", () => {
  assert.equal(new Date(SALE_START_MS + PKT_OFFSET).toISOString(), "2026-12-27T20:00:00.000Z");
  assert.equal(new Date(SALE_END_MS + PKT_OFFSET).toISOString(), "2027-01-02T23:59:00.000Z");
});

test("the sale runs for six days, three hours and fifty-nine minutes", () => {
  assert.equal(SALE_END_MS - SALE_START_MS, 6 * DAY + 3 * HOUR + 59 * MINUTE);
});

// BEFORE — counts down to the start.
test("before the sale it counts down to the start time", () => {
  const now = SALE_START_MS - (1 * DAY + 2 * HOUR + 3 * MINUTE + 4 * SECOND);
  const countdown = getSaleCountdown(now);
  assert.equal(countdown.phase, SALE_PHASE.BEFORE);
  assert.deepEqual(parts(countdown), { days: 1, hours: 2, minutes: 3, seconds: 4 });
});

test("the moment the sale starts it switches to the active phase", () => {
  assert.equal(getSalePhase(SALE_START_MS), SALE_PHASE.ACTIVE);
  assert.equal(getSaleCountdown(SALE_START_MS).phase, SALE_PHASE.ACTIVE);
});

test("sale pricing switches on at the start and off at the end", () => {
  const before = getSalePricing(5000, SALE_START_MS - 1);
  const active = getSalePricing(5000, SALE_START_MS);
  const lastSaleMoment = getSalePricing(5000, SALE_END_MS - 1);
  const ended = getSalePricing(5000, SALE_END_MS);

  assert.deepEqual(before, { originalPrice: 5000, price: 5000, discountedPrice: 4000, discountActive: false });
  assert.deepEqual(active, { originalPrice: 5000, price: 4000, discountedPrice: 4000, discountActive: true });
  assert.equal(lastSaleMoment.price, 4000);
  assert.equal(lastSaleMoment.discountActive, true);
  assert.equal(ended.price, 5000);
  assert.equal(ended.discountActive, false);
  assert.equal(getSalePricing(1200.5, SALE_START_MS).price, 960.4);
});

// DURING — counts down to the end.
test("during the sale it counts down to the end time", () => {
  const now = SALE_END_MS - (3 * DAY + 4 * HOUR + 5 * MINUTE + 6 * SECOND);
  const countdown = getSaleCountdown(now);
  assert.equal(countdown.phase, SALE_PHASE.ACTIVE);
  assert.deepEqual(parts(countdown), { days: 3, hours: 4, minutes: 5, seconds: 6 });
});

test("during the sale the countdown never goes negative", () => {
  const countdown = getSaleCountdown(SALE_END_MS - 1);
  assert.equal(countdown.phase, SALE_PHASE.ACTIVE);
  assert.deepEqual(parts(countdown), { days: 0, hours: 0, minutes: 0, seconds: 0 });
});

// AFTER — clear ended state with a zeroed timer.
test("at the exact end time the sale is reported as ended", () => {
  assert.equal(getSalePhase(SALE_END_MS), SALE_PHASE.ENDED);
});

test("after the sale it reports the ended phase and zeroes the timer", () => {
  const countdown = getSaleCountdown(SALE_END_MS + SECOND);
  assert.equal(countdown.phase, SALE_PHASE.ENDED);
  assert.equal(countdown.remainingMs, 0);
  assert.deepEqual(parts(countdown), { days: 0, hours: 0, minutes: 0, seconds: 0 });
});
