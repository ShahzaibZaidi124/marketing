// BEST-EFFORT, in-process login throttle. This is explicitly NOT a security boundary.
//
// Supabase Auth (GoTrue) rate-limits its own password grant per IP and per account, and
// that is the authoritative limit. This secondary guard only stops a single warm Edge
// Function isolate from hammering the username lookup.
//
// It is keyed ONLY on a trusted client IP. There is deliberately NO per-username bucket:
// a username-keyed limit is an account-lockout vector (an attacker could spend a victim's
// budget and lock them out), so the username is never used as a key here.
//
// Remaining limitations (residual risk, by design):
//  - State is per-isolate: it lives in one isolate's memory, is lost on cold start and
//    is not shared between concurrent isolates, so an attacker with many connections or
//    spread across isolates can outrun it. It slows abuse; it does not prevent it.
//  - The IP key depends on the platform supplying a trustworthy client IP. When none is
//    available (see clientIp.js) the local throttle is skipped entirely rather than guess,
//    leaving Supabase Auth's own per-IP and per-account limits as the only limit.
//  - `retryAfterMs` is advisory only and must never be surfaced as a guarantee to callers.
// Never treat this throttle, or its `retryAfterMs`, as a security boundary.

export const loginAttemptLimit = 8;
export const loginAttemptWindowMs = 60_000;

const attempts = new Map();
const maximumTrackedKeys = 5000;

function pruneExpired(now) {
  for (const [key, timestamps] of attempts) {
    const recent = timestamps.filter((at) => now - at < loginAttemptWindowMs);
    if (recent.length === 0) attempts.delete(key);
    else attempts.set(key, recent);
  }
}

// Records one attempt for `key` and reports whether it is allowed. A missing or empty
// key collapses to a shared bucket so it can never bypass the throttle.
export function checkLoginRateLimit(key, now = Date.now()) {
  if (attempts.size > maximumTrackedKeys) pruneExpired(now);

  const safeKey = typeof key === "string" && key ? key : "unknown";
  const recent = (attempts.get(safeKey) ?? []).filter((at) => now - at < loginAttemptWindowMs);

  if (recent.length >= loginAttemptLimit) {
    attempts.set(safeKey, recent);
    return { allowed: false, retryAfterMs: Math.max(0, loginAttemptWindowMs - (now - recent[0])) };
  }

  recent.push(now);
  attempts.set(safeKey, recent);
  return { allowed: true, retryAfterMs: 0 };
}

// Applies the best-effort throttle for one login attempt.
//
// The trusted client IP is the ONLY key, so every caller has its own budget and one
// caller can never lock out another. When no trustworthy client IP is available the
// function applies NO local block at all: an unattributable block would let a single
// caller lock a victim out, so Supabase Auth's own limits stay authoritative instead.
export function checkLoginAttempts({ clientIp }, now = Date.now()) {
  if (!clientIp) return { allowed: true, retryAfterMs: 0, scope: "none" };

  const perClient = checkLoginRateLimit(`ip:${clientIp}`, now);
  if (!perClient.allowed) return { allowed: false, retryAfterMs: perClient.retryAfterMs, scope: "ip" };

  return { allowed: true, retryAfterMs: 0, scope: "none" };
}

// Test-only reset. The handler never calls this.
export function resetLoginRateLimit() {
  attempts.clear();
}
