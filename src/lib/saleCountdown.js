import { SALE_END_MS, SALE_PHASE, SALE_START_MS, getSalePhase } from "../../supabase/functions/_shared/salePricing.js";

export {
  SALE_END_MS,
  SALE_PHASE,
  SALE_START_MS,
  getSalePhase,
  getSalePricing,
} from "../../supabase/functions/_shared/salePricing.js";

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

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
