// NexTech username + password sign-in.
//
// Supabase Auth (GoTrue) has no username provider: its password grant always needs
// the real email. public.profiles is readable only by its own row and `anon` has no
// grants at all, so the browser can never resolve a username to an account. This
// function therefore resolves username -> user id -> email with the service role,
// verifies the password against GoTrue server-side, and hands back ONLY the session
// tokens. The email, the full user record, the password and every Supabase key stay
// on the server and are never logged.
//
// JWT verification is the platform default (enabled): supabase/config.toml sets no
// override for this function, so `verify_jwt` stays `true`. That is fine even though the
// caller is anonymous, because supabase.functions.invoke sends the anon/publishable key
// and the platform check accepts it. No database access happens with the caller's
// identity, so there is nothing to authorize; the password grant is the only credential
// check that matters.
//
// Two anti-enumeration / anti-lockout guards sit on top:
//  - every response is padded to a uniform minimum duration (see timing.js) so an
//    unknown username is not distinguishable from a wrong password by latency;
//  - the best-effort throttle is keyed on a trusted client IP (see clientIp.js and
//    rateLimit.js), never on the username alone, so one caller cannot lock out another.
import { createClient } from "npm:@supabase/supabase-js@2";
import { getLoginWithUsernameCors } from "./cors.js";
import { invalidCredentialsMessage, parseUsernameLoginBody } from "./validation.js";
import { readTrustedClientIp } from "./clientIp.js";
import { checkLoginAttempts } from "./rateLimit.js";
import { padResponseTime } from "./timing.js";
import { toFailedGrantResponse, tooManyAttemptsCode, tooManyAttemptsMessage } from "./grant.js";
import { toSessionResponseBody } from "./session.js";

const notConfiguredMessage =
  "Username sign-in is not configured. Please try again later.";

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  corsHeaders: Record<string, string>,
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (request) => {
  // Captured before any work so the floor below covers the whole request.
  const startedAt = Date.now();

  const cors = getLoginWithUsernameCors(
    request.headers.get("Origin"),
    Deno.env.get("CORS_ALLOWED_ORIGINS") || "",
  );

  // Every JSON response is padded to the same minimum duration, so the fast
  // unknown-username path cannot be told apart from the slower wrong-password path.
  const respond = async (body: Record<string, unknown>, status: number) => {
    await padResponseTime(startedAt);
    return jsonResponse(body, status, cors.headers);
  };

  if (!cors.allowed) {
    return respond({ error: "This application origin is not allowed." }, 403);
  }
  if (request.method === "OPTIONS") {
    // Preflight carries no credentials and is not padded, so it stays cheap.
    return new Response(null, { status: 204, headers: cors.headers });
  }
  if (request.method !== "POST") {
    return respond({ error: "Use POST to sign in." }, 405);
  }

  let parsedBody: unknown;
  try {
    parsedBody = await request.json();
  } catch {
    // Never echo the payload back: it contains a password.
    return respond({ error: invalidCredentialsMessage }, 401);
  }

  const parsedLogin = parseUsernameLoginBody(parsedBody);
  if (!parsedLogin.value) return respond({ error: parsedLogin.error }, 401);
  const { username, password } = parsedLogin.value;

  // Best-effort throttle (see rateLimit.js). It is keyed ONLY on a trusted client IP, so
  // a caller can only exhaust its own budget and can never lock out another account. It
  // is still NOT a security boundary: state is per-isolate and lost on cold start, and
  // GoTrue's own per-IP and per-account limits remain authoritative.
  const clientIp = readTrustedClientIp(request.headers);
  if (!checkLoginAttempts({ clientIp }).allowed) {
    return respond({ error: tooManyAttemptsMessage, code: tooManyAttemptsCode }, 429);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    console.error("Login-with-username function is missing Supabase server environment configuration.");
    return respond({ error: notConfiguredMessage }, 500);
  }

  // The service-role client is the only way to read a profile the caller does not
  // own. It is created per request and never returned or logged.
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: profile, error: profileError } = await adminClient
    .from("profiles")
    .select("id")
    .eq("username", username)
    .maybeSingle();

  if (profileError) {
    // Log only the error code: the row and the request body may hold a password.
    console.error("Login-with-username username lookup failed.", profileError.code ?? "");
    return respond({ error: invalidCredentialsMessage }, 401);
  }
  // Unknown username returns the same generic message as a wrong password so the
  // endpoint cannot be used to test whether a username exists.
  if (!profile?.id) return respond({ error: invalidCredentialsMessage }, 401);

  const { data: userData, error: userError } = await adminClient.auth.admin
    .getUserById(profile.id);
  const email = userData?.user?.email;
  if (userError || !email) {
    console.error("Login-with-username could not resolve the account email.", userError?.code ?? "");
    return respond({ error: invalidCredentialsMessage }, 401);
  }

  // Verify the password against GoTrue server-side. The password travels only over
  // HTTPS to Supabase Auth; it is never logged and never returned.
  let grantResponse: Response;
  try {
    grantResponse = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
      },
      body: JSON.stringify({ email, password }),
    });
  } catch {
    console.error("Login-with-username password grant could not reach Supabase Auth.");
    return respond({ error: "Sign-in is temporarily unavailable. Please try again." }, 502);
  }

  let grantPayload: Record<string, unknown> | null = null;
  try {
    grantPayload = await grantResponse.json();
  } catch {
    grantPayload = null;
  }

  if (!grantResponse.ok) {
    // A wrong password, an unknown account, an unverified account, a disabled user and
    // Supabase's own throttle all land here. Only the throttle is distinguished; every
    // other case is one generic 401 so the response can never reveal whether an account
    // exists. The payload is never logged because it can echo account details.
    const failure = toFailedGrantResponse(grantResponse.status, grantPayload);
    return respond(failure.body, failure.status);
  }

  // Success: hand back ONLY the two session tokens. The email, the full user record
  // and every Supabase key stay on the server.
  return respond(toSessionResponseBody(grantPayload), 200);
});
