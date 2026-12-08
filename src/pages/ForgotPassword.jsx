import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { KeyRound } from "lucide-react";
import {
  getEmailSendErrorMessage,
  getEmailValidationError,
  getOtpValidationError,
  getOtpVerificationErrorMessage,
  isRateLimitError,
  normalizeEmail,
  otpLength,
  recoveryOtpSentMessage,
  sendRecoveryOtp,
  verifyRecoveryOtp,
} from "../lib/auth.js";

// Supabase enforces the recovery-email rate limit server-side; this is a matching client
// cooldown so the resend button cannot be hammered before the server would refuse.
const resendCooldownSeconds = 60;

export default function ForgotPassword() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [emailError, setEmailError] = useState("");
  const [codeError, setCodeError] = useState("");
  const [notice, setNotice] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const timerRef = useRef(null);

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

  const handleSend = async (event) => {
    event.preventDefault();
    if (submitting) return;
    const normalizedEmail = normalizeEmail(email);
    const nextEmailError = getEmailValidationError(normalizedEmail);
    setEmailError(nextEmailError);
    setCodeError("");
    if (nextEmailError) return;

    setSubmitting(true);
    setNotice("");
    try {
      await sendRecoveryOtp(normalizedEmail);
      setCodeSent(true);
      setCode("");
      setNotice(recoveryOtpSentMessage);
      startCooldown();
    } catch (error) {
      setEmailError(getEmailSendErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerify = async (event) => {
    event.preventDefault();
    if (submitting) return;
    const normalizedEmail = normalizeEmail(email);
    const nextEmailError = getEmailValidationError(normalizedEmail);
    const nextCodeError = getOtpValidationError(code);
    setEmailError(nextEmailError);
    setCodeError(nextCodeError);
    setNotice("");
    if (nextEmailError || nextCodeError) return;

    setSubmitting(true);
    try {
      // verifyRecoveryOtp stores the authenticated recovery session, so the reset screen
      // can update the password. A wrong or expired code throws and stays on this screen.
      await verifyRecoveryOtp({ email: normalizedEmail, token: code });
      navigate("/reset-password", { replace: true });
    } catch (error) {
      setCodeError(getOtpVerificationErrorMessage(error));
    } finally {
      setSubmitting(false);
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
      await sendRecoveryOtp(normalizedEmail);
      setNotice(recoveryOtpSentMessage);
      startCooldown();
    } catch (error) {
      setEmailError(getEmailSendErrorMessage(error));
      // Only a server rate limit needs to lock the button; other failures can retry.
      if (isRateLimitError(error)) startCooldown();
    } finally {
      setResending(false);
    }
  };

  return (
    <main className="market-section seller-page seller-login-page">
      <div className="seller-login-card">
        <span className="seller-login-icon"><KeyRound size={22} /></span>
        <span className="market-eyebrow">PASSWORD HELP</span>
        <h1>Reset your password</h1>
        <p>
          {codeSent ? (
            <>
              Enter the {otpLength}-digit reset code we emailed to{" "}
              {email ? <strong>{email}</strong> : "your email address"} to choose a new password.
            </>
          ) : (
            "Enter the email address for your account and we'll email you a 6-digit code to reset your password."
          )}
        </p>
        <form className="seller-login-form" onSubmit={codeSent ? handleVerify : handleSend} noValidate>
          <div className="seller-field">
            <label htmlFor="resetEmail">Email address</label>
            <input
              id="resetEmail"
              name="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => { setEmail(event.target.value); setEmailError(""); }}
              aria-invalid={Boolean(emailError)}
              aria-describedby={emailError ? "resetEmail-error" : undefined}
              placeholder="you@example.com"
            />
            {emailError && <span className="seller-field-error" id="resetEmail-error" role="alert">{emailError}</span>}
          </div>
          {codeSent && (
            <div className="seller-field">
              <label htmlFor="resetCode">Reset code</label>
              <input
                id="resetCode"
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
                aria-describedby={codeError ? "resetCode-error" : undefined}
                placeholder={"1".repeat(otpLength)}
              />
              {codeError && <span className="seller-field-error" id="resetCode-error" role="alert">{codeError}</span>}
            </div>
          )}
          {notice && <p className="seller-auth-message" role="status">{notice}</p>}
          <button className="market-button market-button-primary seller-submit-button" type="submit" disabled={submitting} aria-busy={submitting}>
            {codeSent
              ? (submitting ? "Verifying…" : "Verify code")
              : (submitting ? "Sending…" : "Send code")}
          </button>
          {codeSent && (
            <button
              className="market-button market-button-outline seller-submit-button"
              type="button"
              onClick={handleResend}
              disabled={resending || cooldown > 0}
              aria-busy={resending}
            >
              {resending ? "Sending…" : cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend code"}
            </button>
          )}
        </form>
        <div className="seller-login-actions">
          <Link className="market-button market-button-outline" to="/seller/login">Back to log in</Link>
        </div>
      </div>
    </main>
  );
}
