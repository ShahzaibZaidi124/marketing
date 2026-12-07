// Trusted client IP extraction.
//
// Only a platform-set value is trusted: the CDN header CF-Connecting-IP, and only when
// it is a valid IP literal. X-Forwarded-For is NOT used at all: the left-most entry is
// client-controlled and trivially spoofable, and the trustworthiness of any later hop
// depends on the proxy chain rather than on this platform.
//
// Supabase Edge Functions do not guarantee CF-Connecting-IP is present (it can be
// missing), so callers must treat an empty result as a normal case: they skip local
// IP throttling and rely on Supabase Auth's own per-IP and per-account rate limits.
export const trustedClientIpHeader = "cf-connecting-ip";

const ipv4Pattern = /^\d{1,3}(\.\d{1,3}){3}$/;
const ipv6Pattern = /^[0-9a-f]{0,4}(:[0-9a-f]{0,4}){2,7}$/i;

function isIpLiteral(value) {
  if (typeof value !== "string") return false;
  const candidate = value.trim();
  if (!candidate) return false;
  if (ipv4Pattern.test(candidate)) {
    return candidate.split(".").every((part) => part.length <= 3 && Number(part) <= 255);
  }
  return candidate.includes(":") && ipv6Pattern.test(candidate);
}

// Returns a trustworthy client IP, or "" when none is available. Never throws and never
// inspects a client-controlled value.
export function readTrustedClientIp(headers) {
  if (!headers || typeof headers.get !== "function") return "";

  const cdnIp = headers.get(trustedClientIpHeader);
  if (isIpLiteral(cdnIp)) return cdnIp.trim();

  return "";
}
