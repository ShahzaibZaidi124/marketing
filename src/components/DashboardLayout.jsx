import { ArrowRight, ArrowUpRight } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import SaleCountdown from "./SaleCountdown.jsx";

function NavigationItem({ item, activeSection, onSelect, onLogout, signingOut }) {
  const className = `dashboard-nav-item${item.key === activeSection ? " active" : ""}`;
  const content = (
    <>
      <item.Icon size={17} aria-hidden="true" />
      <span>{item.label}</span>
      {item.badge && <small>{item.badge}</small>}
    </>
  );

  if (item.to) {
    return (
      <Link
        className={className}
        to={item.to}
        state={item.state}
        aria-current={item.key === activeSection ? "page" : undefined}
      >
        {content}
        {item.external && <ArrowUpRight size={13} aria-hidden="true" />}
      </Link>
    );
  }

  if (item.key === "logout") {
    return (
      <button className={className} type="button" onClick={onLogout} disabled={signingOut} aria-busy={signingOut}>
        <item.Icon size={17} aria-hidden="true" />
        <span>{signingOut ? "Signing out…" : item.label}</span>
      </button>
    );
  }

  return (
    <button
      className={className}
      type="button"
      aria-current={item.key === activeSection ? "page" : undefined}
      onClick={() => onSelect(item.key)}
    >
      {content}
    </button>
  );
}

export default function DashboardLayout({
  role,
  displayName,
  avatar,
  activeSection,
  navigation,
  onSelect,
  children,
}) {
  const navigate = useNavigate();
  const { user, signOut, profilePictureUrl } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const initials = displayName.trim().split(/\s+/).slice(0, 2).map((part) => part[0] || "").join("").toUpperCase();
  const displayAvatar = profilePictureUrl || avatar;

  const handleLogout = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setSignOutError("");
    try {
      await signOut();
      navigate("/", { replace: true });
    } catch (authError) {
      setSignOutError(authError instanceof Error
        ? authError.message
        : "Could not sign out. Please try again.");
      setSigningOut(false);
    }
  };

  return (
    <main className="market-section dashboard-page">
      <header className="dashboard-page-heading">
        <div className="dashboard-heading-top">
          <div>
            <div className="dashboard-heading-brand">
              <img className="dashboard-brand-logo" src="/images/nextech-logo.png" alt="NexTech" />
              <div className="dashboard-brand-copy">
                <span className="dashboard-brand-name">NexTech</span>
                <span className="dashboard-brand-tagline">Your Digital Services Marketplace</span>
              </div>
            </div>
            <h1>{activeSection === "overview" ? `Welcome, ${displayName}.` : activeSection === "order-details" ? "Order Details" : navigation.find((item) => item.key === activeSection)?.label || "Dashboard"}</h1>
            <p>{user ? "Your NexTech account is signed in; marketplace activity here is a preview." : "This dashboard is a local preview. Sign in to use your Supabase account."}</p>
          </div>
          <div className="dashboard-heading-profile">
            {displayAvatar ? <img src={displayAvatar} alt="" /> : <span aria-hidden="true">{initials || "TS"}</span>}
            <div><strong>{displayName}</strong><small>{role} {user ? "account" : "preview"}</small></div>
          </div>
        </div>

        <section className="dashboard-sale-strip" aria-label="NexTech New Year 2027 sale">
          <img
            className="dashboard-sale-banner"
            src="/images/nextech-new-year-sale.png"
            alt="NexTech New Year Sale 2027 — 20% OFF"
          />
          <div className="dashboard-sale-content">
            <div className="dashboard-sale-copy">
              <p className="dashboard-sale-sub">Get 20% off eligible digital services!</p>
              <p className="dashboard-sale-dates">
                <span>Sale starts: 27 December 2026, 8:00 PM PKT.</span>
                <span>Sale ends: 2 January 2027, 11:59 PM PKT.</span>
              </p>
            </div>
            <div className="dashboard-sale-actions">
              <SaleCountdown variant="compact" />
              <Link className="market-button market-button-primary dashboard-sale-cta" to="/services">
                Explore Services <ArrowRight size={15} />
              </Link>
            </div>
          </div>
        </section>
      </header>

      {!user && (
        <div className="dashboard-demo-banner" role="note">
          <strong>Marketplace preview</strong>
          <span>Sign in to load your Supabase profile and private order history. Checkout does not yet create orders.</span>
        </div>
      )}

      <div className="dashboard-layout">
        <aside className="dashboard-sidebar" aria-label={`${role} dashboard navigation`}>
          <div className="dashboard-sidebar-profile">
            {displayAvatar ? <img src={displayAvatar} alt="" /> : <span aria-hidden="true">{initials || "TS"}</span>}
            <div><strong>{displayName}</strong><small>{role} {user ? "account" : "preview"}</small></div>
          </div>
          <nav className="dashboard-nav">
            {navigation.map((item) => (
              <NavigationItem
                key={item.key}
                item={item}
                activeSection={activeSection}
                onSelect={onSelect}
                onLogout={handleLogout}
                signingOut={signingOut}
              />
            ))}
          </nav>
          {signOutError && <p className="dashboard-signout-error" role="alert">{signOutError}</p>}
          {!user && <p className="dashboard-sidebar-note">No Supabase session is active.</p>}
        </aside>
        <section className="dashboard-main" aria-live="polite">
          {children}
        </section>
      </div>
    </main>
  );
}
