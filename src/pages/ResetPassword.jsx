import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { KeyRound, ShieldAlert } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { getRegistrationPasswordError, updateUserPassword } from "../lib/auth.js";

export default function ResetPassword() {
  const navigate = useNavigate();
  const { user, loading } = useAuth();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    const nextErrors = {};
    const passwordError = getRegistrationPasswordError(password);
    if (passwordError) nextErrors.password = passwordError;
    if (password !== confirmPassword) nextErrors.confirmPassword = "Passwords do not match.";
    setErrors(nextErrors);
    setSubmitError("");
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      await updateUserPassword(password);
      navigate("/", { replace: true });
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "Your password could not be updated. Please request a new reset code.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <main className="market-section seller-page seller-login-page">
        <div className="seller-login-card" role="status" aria-live="polite">
          <span className="market-eyebrow">PASSWORD RESET</span>
          <h1>Checking your reset link…</h1>
          <p>Verifying your secure NexTech session with Supabase.</p>
        </div>
      </main>
    );
  }

  // A verified recovery code (verifyOtp({ type: "recovery" })) stores the session, so the
  // user reaches this screen already authenticated. Without a session the code was never
  // verified, or it is invalid or expired.
  if (!user) {
    return (
      <main className="market-section seller-page seller-login-page">
        <div className="seller-login-card">
          <span className="seller-login-icon"><ShieldAlert size={22} /></span>
          <span className="market-eyebrow">PASSWORD RESET</span>
          <h1>Your reset code is invalid or expired</h1>
          <p>Request a new 6-digit code, then enter the newest code to choose a new password.</p>
          <div className="seller-login-actions">
            <Link className="market-button market-button-primary" to="/forgot-password">Request a new code</Link>
            <Link className="market-button market-button-outline" to="/seller/login">Back to log in</Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="market-section seller-page seller-login-page">
      <div className="seller-login-card">
        <span className="seller-login-icon"><KeyRound size={22} /></span>
        <span className="market-eyebrow">PASSWORD RESET</span>
        <h1>Choose a new password</h1>
        <p>Set a new password for {user.email}. Existing passwords are never stored by the NexTech app.</p>
        <form className="seller-login-form" onSubmit={handleSubmit} noValidate>
          <div className="seller-field">
            <label htmlFor="newPassword">New password</label>
            <input
              id="newPassword"
              name="password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(event) => { setPassword(event.target.value); setErrors((current) => ({ ...current, password: "" })); }}
              aria-invalid={Boolean(errors.password)}
              aria-describedby={errors.password ? "newPassword-error" : "newPassword-help"}
            />
            <span className="seller-field-hint" id="newPassword-help">At least 8 characters, with at least one letter and one number.</span>
            {errors.password && <span className="seller-field-error" id="newPassword-error" role="alert">{errors.password}</span>}
          </div>
          <div className="seller-field">
            <label htmlFor="confirmPassword">Confirm new password</label>
            <input
              id="confirmPassword"
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => { setConfirmPassword(event.target.value); setErrors((current) => ({ ...current, confirmPassword: "" })); }}
              aria-invalid={Boolean(errors.confirmPassword)}
              aria-describedby={errors.confirmPassword ? "confirmPassword-error" : undefined}
            />
            {errors.confirmPassword && <span className="seller-field-error" id="confirmPassword-error" role="alert">{errors.confirmPassword}</span>}
          </div>
          {submitError && <p className="google-oauth-error" role="alert">{submitError}</p>}
          <button className="market-button market-button-primary seller-submit-button" type="submit" disabled={submitting} aria-busy={submitting}>
            {submitting ? "Saving…" : "Set new password"}
          </button>
        </form>
      </div>
    </main>
  );
}
