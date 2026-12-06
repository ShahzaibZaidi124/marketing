import { useState } from "react";
import { Link } from "react-router-dom";
import { KeyRound } from "lucide-react";
import { getEmailSendErrorMessage, getEmailValidationError, normalizeEmail, sendPasswordResetEmail } from "../lib/auth.js";

// The same confirmation is shown whether or not the email has an account, so the
// page cannot be used to discover which addresses are registered.
const resetSentMessage = "If an account exists for that email, we've sent a password reset link. Check your inbox and spam folder.";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState("");
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    const normalizedEmail = normalizeEmail(email);
    const nextEmailError = getEmailValidationError(normalizedEmail);
    setEmailError(nextEmailError);
    if (nextEmailError) return;

    setSubmitting(true);
    setNotice("");
    try {
      await sendPasswordResetEmail(normalizedEmail);
      setNotice(resetSentMessage);
    } catch (error) {
      setEmailError(getEmailSendErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="market-section seller-page seller-login-page">
      <div className="seller-login-card">
        <span className="seller-login-icon"><KeyRound size={22} /></span>
        <span className="market-eyebrow">PASSWORD HELP</span>
        <h1>Reset your password</h1>
        <p>Enter the email address for your account and we'll email you a secure link to set a new password.</p>
        <form className="seller-login-form" onSubmit={handleSubmit} noValidate>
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
          {notice && <p className="seller-auth-message" role="status">{notice}</p>}
          <button className="market-button market-button-primary seller-submit-button" type="submit" disabled={submitting} aria-busy={submitting}>
            {submitting ? "Sending…" : "Send reset link"}
          </button>
        </form>
        <div className="seller-login-actions">
          <Link className="market-button market-button-outline" to="/seller/login">Back to log in</Link>
        </div>
      </div>
    </main>
  );
}
