import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Loader2, LogIn, MailCheck, RefreshCw, ShieldAlert } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import GoogleOAuthButton from "./GoogleOAuthButton.jsx";
import { isOwnerAccount } from "../lib/messages.js";
import { hasAdminAccess } from "../lib/adminAccess.js";
import { hasSellerAccess } from "../lib/sellerAccess.js";

function GuardState({ icon: Icon, title, children, tone = "" }) {
  return (
    <section className={`route-guard${tone ? ` ${tone}` : ""}`} aria-live="polite">
      <div>
        <span className="route-guard-icon"><Icon size={22} aria-hidden="true" /></span>
        <h1>{title}</h1>
        {children}
      </div>
    </section>
  );
}

function GuardLoading({ label }) {
  return (
    <section className="route-guard" aria-live="polite">
      <div>
        <span className="route-guard-icon"><Loader2 className="messages-spinner" size={22} aria-hidden="true" /></span>
        <h1>{label}</h1>
      </div>
    </section>
  );
}

// Shown when a session exists but the address has not been confirmed yet.
// Supabase normally issues no session until the emailed link is opened, so this is
// a second layer that keeps an unverified account out of protected areas.
function UnverifiedEmailState({ email }) {
  return (
    <GuardState icon={MailCheck} title="Verify your email to continue">
      <p>
        Confirm {email || "your email address"} before this area is available.
        Enter the 6-digit verification code we emailed you to finish setting up your account.
      </p>
      <Link className="route-guard-link" to="/verify-email" state={{ email }}>Verify your email</Link>
    </GuardState>
  );
}

// Route-level gate for pages that only make sense for a signed-in account. The
// database still enforces access through RLS; this only avoids an empty page.
export function RequireAuth({ children }) {
  const { user, loading, isEmailVerified } = useAuth();

  if (loading) return <GuardLoading label="Checking your session…" />;

  if (user && !isEmailVerified) return <UnverifiedEmailState email={user.email} />;

  if (!user) {
    return (
      <GuardState icon={LogIn} title="Sign in to use messages">
        <p>Messages are private to your NexTech account. Sign in with Google to start a conversation with the NexTech team.</p>
        <GoogleOAuthButton />
        <Link className="route-guard-link" to="/services">Browse services instead</Link>
      </GuardState>
    );
  }

  return children;
}

// Owner gate for owner-only areas (the admin inbox, Platform Configuration).
// public.is_owner() is the existing server-side check — SECURITY DEFINER, owned
// by postgres, reading only public.owner_accounts — and it fails closed here, so
// a forged front-end flag never grants access. The copy defaults to the owner
// inbox wording and a caller can override it for another owner-only area.
export function RequireOwner({
  children,
  signInMessage = <>This inbox is limited to the NexTech owner. Sign in with the owner account to continue.</>,
  errorNote = "Owner access could not be confirmed, so the inbox stays closed.",
  deniedMessage = <>This account is not the NexTech owner, so the customer inbox is not available. Customer messaging stays at <Link className="route-guard-link" to="/messages">Messages</Link>.</>,
}) {
  const { user, loading, isEmailVerified } = useAuth();
  const [status, setStatus] = useState("checking");
  const [errorMessage, setErrorMessage] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (loading) return undefined;
    if (!user) {
      setStatus("signed-out");
      return undefined;
    }
    if (!isEmailVerified) {
      setStatus("unverified");
      return undefined;
    }

    let active = true;
    setStatus("checking");
    setErrorMessage("");

    isOwnerAccount()
      .then((isOwner) => {
        if (!active) return;
        setStatus(isOwner ? "owner" : "denied");
      })
      .catch((error) => {
        if (!active) return;
        setErrorMessage(error instanceof Error ? error.message : "The owner check could not be completed.");
        setStatus("error");
      });

    return () => { active = false; };
  }, [user, loading, attempt, isEmailVerified]);

  const retry = useCallback(() => setAttempt((current) => current + 1), []);

  if (loading) return <GuardLoading label="Verifying owner access…" />;

  if (user && !isEmailVerified) return <UnverifiedEmailState email={user.email} />;

  if (user && status === "checking") {
    return <GuardLoading label="Verifying owner access…" />;
  }

  if (!user || status === "signed-out") {
    return (
      <GuardState icon={LogIn} title="Owner sign-in required">
        <p>{signInMessage}</p>
        <GoogleOAuthButton />
      </GuardState>
    );
  }

  if (status === "error") {
    return (
      <GuardState icon={ShieldAlert} title="Owner check unavailable" tone="is-error">
        <p>{errorMessage} {errorNote}</p>
        <button className="route-guard-button" type="button" onClick={retry}><RefreshCw size={14} aria-hidden="true" /> Try again</button>
      </GuardState>
    );
  }

  if (status === "denied") {
    return (
      <GuardState icon={ShieldAlert} title="Owner access required" tone="is-denied">
        <p>{deniedMessage}</p>
      </GuardState>
    );
  }

  return children;
}

// Admin gate for the dashboard. public.has_admin_access() is the existing
// server-side check: it is true for the owner and for accounts approved in
// admin_accounts, and false otherwise. It fails closed here, and every write
// re-checks server-side, so manually entering an /admin URL never grants access.
export function RequireAdminAccess({ children }) {
  const { user, loading, isEmailVerified } = useAuth();
  const [status, setStatus] = useState("checking");
  const [errorMessage, setErrorMessage] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (loading) return undefined;
    if (!user) {
      setStatus("signed-out");
      return undefined;
    }
    if (!isEmailVerified) {
      setStatus("unverified");
      return undefined;
    }

    let active = true;
    setStatus("checking");
    setErrorMessage("");

    hasAdminAccess()
      .then((granted) => {
        if (!active) return;
        setStatus(granted ? "granted" : "denied");
      })
      .catch((error) => {
        if (!active) return;
        setErrorMessage(error instanceof Error ? error.message : "The admin check could not be completed.");
        setStatus("error");
      });

    return () => { active = false; };
  }, [user, loading, attempt, isEmailVerified]);

  const retry = useCallback(() => setAttempt((current) => current + 1), []);

  if (loading) return <GuardLoading label="Verifying admin access…" />;

  if (user && !isEmailVerified) return <UnverifiedEmailState email={user.email} />;

  if (user && status === "checking") {
    return <GuardLoading label="Verifying admin access…" />;
  }

  if (!user || status === "signed-out") {
    return (
      <GuardState icon={LogIn} title="Admin sign-in required">
        <p>The admin dashboard is limited to the NexTech owner and approved admins. Sign in to continue, or <Link className="route-guard-link" to="/admin-access">apply for admin access</Link>.</p>
        <GoogleOAuthButton />
      </GuardState>
    );
  }

  if (status === "error") {
    return (
      <GuardState icon={ShieldAlert} title="Admin check unavailable" tone="is-error">
        <p>{errorMessage} Admin access could not be confirmed, so the dashboard stays closed.</p>
        <button className="route-guard-button" type="button" onClick={retry}><RefreshCw size={14} aria-hidden="true" /> Try again</button>
      </GuardState>
    );
  }

  if (status === "denied") {
    return (
      <GuardState icon={ShieldAlert} title="Admin access required" tone="is-denied">
        <p>This account is not the NexTech owner and has not been approved for admin access, so the dashboard is not available. You can <Link className="route-guard-link" to="/admin-access">apply for admin access</Link>, or return to <Link className="route-guard-link" to="/">the marketplace</Link>.</p>
      </GuardState>
    );
  }

  return children;
}

// Seller gate for the seller workspace (the dashboard and the service editor).
// public.has_seller_access() is the server-side capability check: it is true only for an
// account recorded in seller_accounts — the mere presence of seller_details grants
// nothing, and profiles.role is always 'customer' for a new account. It fails closed
// here, and every seller write re-checks server-side, so manually entering a seller URL
// never grants access. The public seller pages (/seller, /seller/register, /seller/login)
// stay outside this guard.
export function RequireSeller({ children }) {
  const { user, loading, isEmailVerified } = useAuth();
  const [status, setStatus] = useState("checking");
  const [errorMessage, setErrorMessage] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (loading) return undefined;
    if (!user) {
      setStatus("signed-out");
      return undefined;
    }
    if (!isEmailVerified) {
      setStatus("unverified");
      return undefined;
    }

    let active = true;
    setStatus("checking");
    setErrorMessage("");

    hasSellerAccess()
      .then((granted) => {
        if (!active) return;
        setStatus(granted ? "granted" : "denied");
      })
      .catch((error) => {
        if (!active) return;
        setErrorMessage(error instanceof Error ? error.message : "The seller check could not be completed.");
        setStatus("error");
      });

    return () => { active = false; };
  }, [user, loading, attempt, isEmailVerified]);

  const retry = useCallback(() => setAttempt((current) => current + 1), []);

  if (loading) return <GuardLoading label="Verifying seller access…" />;

  if (user && !isEmailVerified) return <UnverifiedEmailState email={user.email} />;

  if (user && status === "checking") {
    return <GuardLoading label="Verifying seller access…" />;
  }

  if (!user || status === "signed-out") {
    return (
      <GuardState icon={LogIn} title="Seller sign-in required">
        <p>The seller workspace is limited to signed-in seller accounts. Sign in to continue, or <Link className="route-guard-link" to="/seller">become a seller</Link>.</p>
        <GoogleOAuthButton />
      </GuardState>
    );
  }

  if (status === "error") {
    return (
      <GuardState icon={ShieldAlert} title="Seller check unavailable" tone="is-error">
        <p>{errorMessage} Seller access could not be confirmed, so the workspace stays closed.</p>
        <button className="route-guard-button" type="button" onClick={retry}><RefreshCw size={14} aria-hidden="true" /> Try again</button>
      </GuardState>
    );
  }

  if (status === "denied") {
    // A customer who opens a seller URL is not refused: selling is an optional upgrade,
    // so this offers the opt-in and a way back to the customer dashboard instead.
    return (
      <GuardState icon={ShieldAlert} title="Become a Seller to open this workspace">
        <p>This area is for sellers. You can <Link className="route-guard-link" to="/seller">become a seller</Link> to enable the seller workspace, or return to <Link className="route-guard-link" to="/customer/dashboard">your dashboard</Link>.</p>
      </GuardState>
    );
  }

  return children;
}
