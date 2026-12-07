// Uniform response-time floor.
//
// An unknown username returns early, while a known username costs an extra Supabase Auth
// admin lookup and a full password-grant round trip. Without padding that gap is a
// measurable username-enumeration oracle, so every response is held until at least
// `minimumResponseDurationMs` has elapsed since the request started.
//
// This narrows the gap; it does not close it when Supabase Auth is slower than the floor
// (see the documented residual risk in the README notes). It adds no GoTrue request and
// does not touch Supabase's own rate limits.
export const minimumResponseDurationMs = 600;

// Injectable clock and sleep keep this unit-testable without real timers.
export async function padResponseTime(startedAt, {
  minimumMs = minimumResponseDurationMs,
  now = () => Date.now(),
  sleep = (delayMs) => new Promise((resolve) => setTimeout(resolve, delayMs)),
} = {}) {
  const remaining = minimumMs - (now() - startedAt);
  if (remaining > 0) await sleep(remaining);
}
