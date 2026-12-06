import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { MailCheck } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import {
  getEmailSendErrorMessage,
  getEmailValidationError,
  getOtpValidationError,
  getOtpVerificationErrorMessage,
  getUserProfile,
  isRateLimitError,
  normalizeEmail,
  otpLength,
  otpSentMessage,
  readAllowedDestination,
  resendConfirmationEmail,
  verifySignupOtp,
} from "../lib/auth.js";

// Supabase enforces the resend rate limit server-side; this is a matching client
// cooldown so the button cannot be hammered before the server would refuse.
const resendCooldownSeconds = 60;

function readInitialEmail(location) {
  const fromState = location.state?.email;
  const fromQuery = new URLSearchParams(window.location.search).get("email");
  return normalizeEmail(fromState || fromQuery || "");
}

// Only a destination NexTech itself issued is honored, so the query string can never
// turn /verify-email into an open redirect.
function readInitialDestination(location) {
  const fromState = location.state?.next;
  const fromQuery = new URLSearchParams(window.location.search).get("next");
  return readAllowedDestination(fromState || fromQuery || "");
}

// Seller onboarding reads its draft from location.state on /seller/profile. The profile
// trigger owns the username, so once the OTP session exists the stored value wins over
// the signup metadata (mirrors the PKCE callback in AuthCallback.jsx).
async function buildSellerOnboardingDraft(session) {
  const metadata = session?.user?.user_metadata || {};
  const sellerDetails = metadata.seller_details || {};
  let username = metadata.username || "";
  try {
    const persistedProfile = await getUserProfile(session.user.id);
    if (persistedProfile?.username) username = persistedProfile.username;
  } catch {
    // Best effort: fall back to the metadata username if the profile is not readable yet.
  }
  return {
    fullName: metadata.full_name || "",
    username,
    email: session?.user?.email || "",
    about: sellerDetails.about || "",
    skills: Array.isArray(sellerDetails.skills) ? sellerDetails.skills : [],
    experience: sellerDetails.experience || "",
    portfolioUrl: sellerDetails.portfolioUrl || "",
  };
}

// New accounts confirm their email with a 6-digit code (Supabase's `{{ .Token }}`
// template). The user enters the code and verifyOtp establishes the session directly,
// which is what makes the code enterable from any browser. Google OAuth and password
// recovery keep using the PKCE link handled by /auth/callback.
export default function VerifyEmail() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, loading, isEmailVerified } = useAuth();
  const [email, setEmail] = useState(() => readInitialEmail(location));
  const [destination] = useState(() => readInitialDestination(location));
  const [code, setCode] = useState("");
  const [emailError, setEmailError] = useState("");
  const [codeError, setCodeError] = useState("");
  const [notice, setNotice] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const timerRef = useRef(null);
  // Set by /auth/callback when an expired or invalid link comes back.
  const [linkError] = useState(() => location.state?.error || "");

  useEffect(() => () => {
    if (timerRef.current) window.clearInterval(timerRef.current);
  }, []);

  const startCooldown = () => {
    setCooldown(resendCooldownSeconds);
    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = window.setInterval(() => {
      setCooldown((current) => {
        if (current <= 1) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
          return 0;
        }
        return current - 1;
      });
    }, 1000);
  };

  const handleVerify = async (event) => {
    event.preventDefault();
    if (verifying) return;
    const normalizedEmail = normalizeEmail(email);
    const nextEmailError = getEmailValidationError(normalizedEmail);
    const nextCodeError = getOtpValidationError(code);
    setEmailError(nextEmailError);
    setCodeError(nextCodeError);
    setNotice("");
    if (nextEmailError || nextCodeError) return;

    setVerifying(true);
    try {
      const data = await verifySignupOtp({ email: normalizedEmail, token: code });
      // verifyOtp returns and stores the authenticated session, so the account is
      // confirmed and signed in at this point.
      if (destination === "/seller/profile" && data?.session) {
        const sellerDraft = await buildSellerOnboardingDraft(data.session);
        navigate(destination, { replace: true, state: { sellerDraft } });
        return;
      }
      navigate(destination, { replace: true });
    } catch (error) {
      setCodeError(getOtpVerificationErrorMessage(error));
    } finally {
      setVerifying(false);
    }
  };

  const handleResend = async (event) => {
    event.preventDefault();
    if (resending || cooldown > 0) return;
    const normalizedEmail = normalizeEmail(email);
    const nextEmailError = getEmailValidationError(normalizedEmail);
    setEmailError(nextEmailError);
    setNotice("");
    setCodeError("");
    if (nextEmailError) return;

    setResending(true);
    try {
      await resendConfirmationEmail({ email: normalizedEmail });
      setNotice(otpSentMessage);
      startCooldown();
    } catch (error) {
      setEmailError(getEmailSendErrorMessage(error));
      // Only a server rate limit needs to lock the button; other failures can retry.
      if (isRateLimitError(error)) startCooldown();
    } finally {
      setResending(false);
    }
  };

  if (loading) {
    return (
      <main className="market-section seller-page seller-login-page">
        <div className="seller-login-card" role="status" aria-live="polite">
          <span className="market-eyebrow">EMAIL VERIFICATION</span>
          <h1>Checking your session…</h1>
          <p>Verifying your NexTech session with Supabase.</p>
        </div>
      </main>
    );
  }

  // Already confirmed (via the code here or a Google sign-in) — continue.
  if (user && isEmailVerified) return <Navigate to={destination} replace />;

  return (
    <main className="market-section seller-page seller-login-page">
      <div className="seller-login-card">
        <span className="seller-login-icon"><MailCheck size={22} /></span>
        <span className="market-eyebrow">EMAIL VERIFICATION</span>
        <h1>Verify your email</h1>
        <p>
          Enter the {otpLength}-digit verification code we emailed to{" "}
          {email ? <strong>{email}</strong> : "your email address"} to activate your NexTech account.
          Your account stays locked until Supabase confirms your email address.
        </p>
        <form className="seller-login-form" onSubmit={handleVerify} noValidate>
          <div className="seller-field">
            <label htmlFor="verifyEmail">Email address</label>
            <input
              id="verifyEmail"
              name="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => { setEmail(event.target.value); setEmailError(""); }}
              aria-invalid={Boolean(emailError)}
              aria-describedby={emailError ? "verifyEmail-error" : undefined}
              placeholder="you@example.com"
            />
            {emailError && <span className="seller-field-error" id="verifyEmail-error" role="alert">{emailError}</span>}
          </div>
          <div className="seller-field">
            <label htmlFor="verifyCode">Verification code</label>
            <input
              id="verifyCode"
              name="code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={otpLength}
              value={code}
              onChange={(event) => {
                setCode(event.target.value.replace(/\D/g, "").slice(0, otpLength));
                setCodeError("");
              }}
              aria-invalid={Boolean(codeError)}
              aria-describedby={codeError ? "verifyCode-error" : undefined}
              placeholder={"1".repeat(otpLength)}
            />
            {codeError && <span className="seller-field-error" id="verifyCode-error" role="alert">{codeError}</span>}
          </div>
          {linkError && <p className="google-oauth-error" role="alert">{linkError}</p>}
          {notice && <p className="seller-auth-message" role="status">{notice}</p>}
          <button
            className="market-button market-button-primary seller-submit-button"
            type="submit"
            disabled={verifying}
            aria-busy={verifying}
          >
            {verifying ? "Verifying…" : "Verify Email"}
          </button>
          <button
            className="market-button market-button-outline seller-submit-button"
            type="button"
            onClick={handleResend}
            disabled={resending || cooldown > 0}
            aria-busy={resending}
          >
            {resending ? "Sending…" : cooldown > 0 ? `Resend Code in ${cooldown}s` : "Resend Code"}
          </button>
        </form>
        <div className="seller-login-actions">
          <Link className="market-button market-button-outline" to="/seller/login">Back to log in</Link>
        </div>
        <p className="seller-form-footer">Already confirmed? <Link to="/seller/login">Log in</Link> · <Link to="/forgot-password">Forgot password</Link></p>
      </div>
    </main>
  );
}
