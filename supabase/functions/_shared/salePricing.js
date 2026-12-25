// PKT is UTC+5; these timestamps are shared by the countdown and trusted checkout.
export const SALE_START_MS = Date.UTC(2026, 11, 27, 15, 0, 0);
export const SALE_END_MS = Date.UTC(2027, 0, 2, 18, 59, 0);
export const SALE_DISCOUNT_RATE = 0.2;

export const SALE_PHASE = Object.freeze({
  BEFORE: "before",
  ACTIVE: "active",
  ENDED: "ended",
});

export function getSalePhase(nowMs) {
  if (nowMs < SALE_START_MS) return SALE_PHASE.BEFORE;
  if (nowMs >= SALE_END_MS) return SALE_PHASE.ENDED;
  return SALE_PHASE.ACTIVE;
}

export function getSalePricing(originalPrice, nowMs = Date.now()) {
  if (originalPrice === null || originalPrice === undefined || originalPrice === "") {
    throw new RangeError("A valid non-negative original price is required.");
  }
  const price = Number(originalPrice);
  if (!Number.isFinite(price) || price < 0) {
    throw new RangeError("A valid non-negative original price is required.");
  }
  if (!Number.isFinite(nowMs)) {
    throw new TypeError("A valid sale pricing timestamp is required.");
  }

  const discountActive = getSalePhase(nowMs) === SALE_PHASE.ACTIVE;
  const discountedPrice = Math.round((price * (1 - SALE_DISCOUNT_RATE) + Number.EPSILON) * 100) / 100;
  return {
    originalPrice: price,
    price: discountActive ? discountedPrice : price,
    discountedPrice,
    discountActive,
  };
}
