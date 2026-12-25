// NexTech New Year Sale 2027 schedule, expressed in Pakistan Standard Time
// (UTC+5). Pakistan does not observe daylight saving, so the offset is fixed
// and the window can be declared as absolute UTC instants.
//
//   Sale starts: 27 December 2026, 8:00 PM PKT  -> 2026-12-27T15:00:00Z
//   Sale ends:   2 January 2027, 11:59 PM PKT   -> 2027-01-02T18:59:00Z
//
// The helpers below take `nowMs` (milliseconds since the epoch) so the live
// component and the unit tests share one source of truth. Tests exercise the
// before / during / after phases with their own timestamps and never change
// the real sale dates declared here.
export const SALE_START_MS = Date.UTC(2026, 11, 27, 15, 0, 0);
export const SALE_END_MS = Date.UTC(2027, 0, 2, 18, 59, 0);

export const SALE_PHASE = Object.freeze({
  BEFORE: "before",
  ACTIVE: "active",
  ENDED: "ended",
});

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export function getSalePhase(nowMs) {
  if (nowMs < SALE_START_MS) return SALE_PHASE.BEFORE;
  if (nowMs >= SALE_END_MS) return SALE_PHASE.ENDED;
  return SALE_PHASE.ACTIVE;
}

export function getSaleCountdown(nowMs) {
  const phase = getSalePhase(nowMs);
  const targetMs = phase === SALE_PHASE.BEFORE ? SALE_START_MS : SALE_END_MS;
  const remainingMs = phase === SALE_PHASE.ENDED ? 0 : Math.max(0, targetMs - nowMs);
  const totalSeconds = Math.floor(remainingMs / SECOND_MS);

  return {
    phase,
    remainingMs,
    days: Math.floor(totalSeconds / (DAY_MS / SECOND_MS)),
    hours: Math.floor((totalSeconds % (DAY_MS / SECOND_MS)) / (HOUR_MS / SECOND_MS)),
    minutes: Math.floor((totalSeconds % (HOUR_MS / SECOND_MS)) / (MINUTE_MS / SECOND_MS)),
    seconds: totalSeconds % (MINUTE_MS / SECOND_MS),
  };
}
