import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { LogIn, UserPlus } from "lucide-react";
import GoogleOAuthButton from "../components/GoogleOAuthButton.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import {
  checkUsernameAvailability,
  duplicateUsernameMessage,
  getEmailValidationError,
  getLoginErrorMessage,
  getRegistrationPasswordError,
  normalizeEmail,
  normalizeUsername,
  signInWithIdentifier,
  signUpWithEmail,
  usernamePattern,
} from "../lib/auth.js";

// NexTech customer authentication. Both screens are customer-first: a new or
// returning account always lands on the customer dashboard. Selling is no longer
// part of the product, so there is no seller registration or seller login.
//
// Email/password and Google OAuth are separate but equivalent paths into the same
// Supabase account. Google sign-in is delegated to the shared GoogleOAuthButton;
// email sign-up hands off to /verify-email, where the 6-digit code confirms the
// account (the database trigger owns the profile - this screen never writes it).

const usernameFormatMessage = "Use 3-20 characters: lowercase letters, numbers or underscores.";

function AuthCard({ icon: Icon, eyebrow, title, children }) {
  return (
    <main className="market-section seller-page seller-login-page">
      <div className="seller-login-card">
        <span className="seller-login-icon"><Icon size={22} /></span>
        <span className="market-eyebrow">{eyebrow}</span>
        <h1>{title}</h1>
        {children}
      </div>
    </main>
  );
}

function AuthLoading({ label }) {
  return (
    <main className="market-section seller-page seller-login-page">
      <div className="seller-login-card" role="status" aria-live="polite">
        <span className="market-eyebrow">NEXTECH ACCOUNT</span>
        <h1>{label}</h1>
      </div>
    </main>
  );
}

export function CustomerLogin() {
  const navigate = useNavigate();
  const { user, loading, isEmailVerified } = useAuth();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [identifierError, setIdentifierError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (loading) return <AuthLoading label="Checking your session…" />;
  if (user) {
    return <Navigate to={isEmailVerified ? "/customer/dashboard" : "/verify-email"} state={{ email: user.email }} replace />;
  }

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    const trimmedIdentifier = identifier.trim();
    const nextIdentifierError = trimmedIdentifier ? "" : "Enter your email or username.";
    const nextPasswordError = password ? "" : "Enter your password.";
    setIdentifierError(nextIdentifierError);
    setPasswordError(nextPasswordError);
    setFormError("");
    if (nextIdentifierError || nextPasswordError) return;

    setSubmitting(true);
    try {
      await signInWithIdentifier({ identifier: trimmedIdentifier, password });
      navigate("/customer/dashboard", { replace: true });
    } catch (error) {
      setFormError(getLoginErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthCard icon={LogIn} eyebrow="CUSTOMER LOGIN" title="Log in to NexTech">
      <p>Sign in with your email or username, or continue with Google. Your orders and messages stay tied to your NexTech account.</p>
      <form className="seller-login-form" onSubmit={handleSubmit} noValidate>
        <div className="seller-field">
          <label htmlFor="loginIdentifier">Email or username</label>
          <input
            id="loginIdentifier"
            name="identifier"
            type="text"
            autoComplete="username"
            value={identifier}
            onChange={(event) => { setIdentifier(event.target.value); setIdentifierError(""); setFormError(""); }}
            aria-invalid={Boolean(identifierError)}
            aria-describedby={identifierError ? "loginIdentifier-error" : undefined}
            placeholder="you@example.com"
          />
          {identifierError && <span className="seller-field-error" id="loginIdentifier-error" role="alert">{identifierError}</span>}
        </div>
        <div className="seller-field">
          <label htmlFor="loginPassword">Password</label>
          <input
            id="loginPassword"
            name="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => { setPassword(event.target.value); setPasswordError(""); setFormError(""); }}
            aria-invalid={Boolean(passwordError)}
            aria-describedby={passwordError ? "loginPassword-error" : undefined}
            placeholder="Your password"
          />
          {passwordError && <span className="seller-field-error" id="loginPassword-error" role="alert">{passwordError}</span>}
        </div>
        {formError && <p className="seller-auth-message" role="alert">{formError}</p>}
        <button className="market-button market-button-primary seller-submit-button" type="submit" disabled={submitting} aria-busy={submitting}>
          {submitting ? "Signing in…" : "Log in"}
        </button>
      </form>
      <GoogleOAuthButton />
      <p className="seller-form-footer">
        New to NexTech? <Link to="/register">Create an account</Link> · <Link to="/forgot-password">Forgot password</Link>
      </p>
    </AuthCard>
  );
}

export function CustomerRegister() {
  const navigate = useNavigate();
  const { user, loading, isEmailVerified } = useAuth();
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (loading) return <AuthLoading label="Checking your session…" />;
  if (user && isEmailVerified) return <Navigate to="/customer/dashboard" replace />;

  const validate = () => {
    const normalizedUsername = normalizeUsername(username);
    return {
      fullName: fullName.trim() ? "" : "Enter your name.",
      username: !normalizedUsername
        ? "Choose a username."
        : (usernamePattern.test(normalizedUsername) ? "" : usernameFormatMessage),
      email: getEmailValidationError(email),
      password: getRegistrationPasswordError(password),
    };
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    const nextErrors = validate();
    setFieldErrors(nextErrors);
    setFormError("");
    if (Object.values(nextErrors).some(Boolean)) return;

    const normalizedEmail = normalizeEmail(email);
    const normalizedUsername = normalizeUsername(username);
    setSubmitting(true);
    try {
      const available = await checkUsernameAvailability(normalizedUsername);
      if (!available) {
        setFieldErrors((current) => ({ ...current, username: duplicateUsernameMessage }));
        return;
      }
      // The database trigger creates the profile with role 'customer'; no role is ever
      // sent from the client. With email confirmation enabled there is no session yet,
      // so the account is handed to /verify-email to enter the 6-digit code.
      await signUpWithEmail({
        email: normalizedEmail,
        password,
        fullName: fullName.trim(),
        username: normalizedUsername,
      });
      navigate("/verify-email", { replace: true, state: { email: normalizedEmail, next: "/customer/dashboard" } });
    } catch (error) {
      setFormError(error instanceof Error
        ? error.message
        : "Your account could not be created. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const updateField = (setter, key) => (event) => {
    setter(event.target.value);
    setFieldErrors((current) => ({ ...current, [key]: "" }));
    setFormError("");
  };

  return (
    <AuthCard icon={UserPlus} eyebrow="CREATE ACCOUNT" title="Create your NexTech account">
      <p>Create a customer account to order services from the NexTech catalog, or continue with Google. We’ll email you a 6-digit code to confirm your address.</p>
      <form className="seller-login-form" onSubmit={handleSubmit} noValidate>
        <div className="seller-field">
          <label htmlFor="registerName">Full name</label>
          <input
            id="registerName"
            name="fullName"
            type="text"
            autoComplete="name"
            value={fullName}
            onChange={updateField(setFullName, "fullName")}
            aria-invalid={Boolean(fieldErrors.fullName)}
            aria-describedby={fieldErrors.fullName ? "registerName-error" : undefined}
            placeholder="Your name"
          />
          {fieldErrors.fullName && <span className="seller-field-error" id="registerName-error" role="alert">{fieldErrors.fullName}</span>}
        </div>
        <div className="seller-field">
          <label htmlFor="registerUsername">Username</label>
          <input
            id="registerUsername"
            name="username"
            type="text"
            autoComplete="username"
            value={username}
            onChange={updateField(setUsername, "username")}
            aria-invalid={Boolean(fieldErrors.username)}
            aria-describedby={fieldErrors.username ? "registerUsername-error" : undefined}
            placeholder="your_username"
          />
          {fieldErrors.username && <span className="seller-field-error" id="registerUsername-error" role="alert">{fieldErrors.username}</span>}
        </div>
        <div className="seller-field">
          <label htmlFor="registerEmail">Email address</label>
          <input
            id="registerEmail"
            name="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={updateField(setEmail, "email")}
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldErrors.email ? "registerEmail-error" : undefined}
            placeholder="you@example.com"
          />
          {fieldErrors.email && <span className="seller-field-error" id="registerEmail-error" role="alert">{fieldErrors.email}</span>}
        </div>
        <div className="seller-field">
          <label htmlFor="registerPassword">Password</label>
          <input
            id="registerPassword"
            name="password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={updateField(setPassword, "password")}
            aria-invalid={Boolean(fieldErrors.password)}
            aria-describedby={fieldErrors.password ? "registerPassword-error" : "registerPassword-hint"}
            placeholder="Create a password"
          />
          {fieldErrors.password
            ? <span className="seller-field-error" id="registerPassword-error" role="alert">{fieldErrors.password}</span>
            : <span className="seller-field-hint" id="registerPassword-hint">At least 8 characters, with a letter and a number.</span>}
        </div>
        {formError && <p className="seller-auth-message" role="alert">{formError}</p>}
        <button className="market-button market-button-primary seller-submit-button" type="submit" disabled={submitting} aria-busy={submitting}>
          {submitting ? "Creating account…" : "Create account"}
        </button>
      </form>
      <GoogleOAuthButton />
      <p className="seller-form-footer">
        Already have an account? <Link to="/login">Log in</Link>
      </p>
    </AuthCard>
  );
}
