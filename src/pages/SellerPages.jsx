import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Activity,
  BriefcaseBusiness,
  Check,
  CheckCircle2,
  CircleDollarSign,
  Clock3,
  Code2,
  Eye,
  EyeOff,
  FileImage,
  Globe2,
  LayoutDashboard,
  Languages,
  LogOut,
  Mail,
  MapPin,
  MessageCircle,
  Pencil,
  Plus,
  Settings,
  ShoppingBag,
  ShieldAlert,
  Sparkles,
  Star,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import DashboardLayout from "../components/DashboardLayout.jsx";
import GoogleOAuthButton from "../components/GoogleOAuthButton.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { useSiteSettings } from "../context/SiteSettingsContext.jsx";
import { brandNameWithoutTrailingPeriod } from "../lib/platformSettings.js";
import {
  checkUsernameAvailability,
  duplicateUsernameMessage,
  getDuplicateUsernameErrorMessage,
  getEmailValidationError,
  getLoginErrorMessage,
  getRegistrationPasswordError,
  getUserProfile,
  isClientProfileUsernameTaken,
  normalizeEmail,
  normalizeUsername,
  saveUserProfile,
  signInWithIdentifier,
  signUpWithEmail,
  updateUserMetadata,
} from "../lib/auth.js";
import { grantSellerAccess } from "../lib/sellerAccess.js";
import { useMarketplace } from "../context/MarketplaceContext.jsx";

const imageTypes = ["image/jpeg", "image/png", "image/webp"];
const allowedPortfolioExtensions = [".pdf", ".png", ".jpg", ".jpeg", ".webp"];
const maxAvatarSize = 5 * 1024 * 1024;
const maxPortfolioSize = 10 * 1024 * 1024;

function isHttpUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function DemoNotice({ children }) {
  return (
    <div className="seller-demo-notice" role="note">
      <ShieldAlert size={17} />
      <p>{children}</p>
    </div>
  );
}

function ErrorMessage({ id, children }) {
  return children ? <span className="seller-field-error" id={id} role="alert">{children}</span> : null;
}

function SellerPageHeading({ eyebrow, title, description }) {
  return (
    <header className="seller-page-heading">
      <span className="market-eyebrow">{eyebrow}</span>
      <h1>{title}</h1>
      {description && <p>{description}</p>}
    </header>
  );
}

export function SellerIntro() {
  const benefits = [
    { Icon: Code2, title: "Showcase Your Skills", description: "Tell customers what you do best and the technologies you work with." },
    { Icon: Sparkles, title: "Build Your Portfolio", description: "Bring your experience and website projects together in one profile." },
    { Icon: MessageCircle, title: "Connect With Customers", description: "Help people with great ideas find a developer who fits their needs." },
  ];

  return (
    <main className="market-section seller-page seller-intro-page">
      <Link className="seller-back-link" to="/"><ArrowLeft size={14} /> Back to marketplace</Link>
      <section className="seller-intro-hero">
        <div className="seller-intro-copy">
          <span className="market-eyebrow">FOR WEBSITE DEVELOPERS</span>
          <h1>Become a Seller on <span>NexTech</span></h1>
          <p>Share your website development skills, showcase your work and connect with customers.</p>
          <Link className="market-button market-button-primary seller-primary-cta" to="/seller/register">Start Selling <ArrowRight size={16} /></Link>
          <span className="seller-intro-login">Already have an account? <Link to="/seller/login">Log in</Link></span>
        </div>
        <div className="seller-intro-art" aria-hidden="true">
          <span className="seller-intro-art-card seller-intro-art-card-back"><Code2 size={20} /><span>Build something great</span></span>
          <span className="seller-intro-art-card seller-intro-art-card-front"><span className="seller-intro-art-avatar"><UserRound size={23} /></span><span><strong>Your next chapter</strong><small>Share your talent with NexTech</small></span><ArrowUpRight size={18} /></span>
        </div>
      </section>

      <section className="seller-benefits-section">
        <div className="seller-benefits-heading">
          <span className="market-eyebrow">A place for your next opportunity</span>
          <h2>Make your skills easier to find.</h2>
        </div>
        <div className="seller-benefit-grid">
          {benefits.map(({ Icon, title, description }, index) => (
            <article className="seller-benefit-card" key={title}>
              <span className={`seller-benefit-icon seller-benefit-icon-${index + 1}`}><Icon size={20} /></span>
              <h3>{title}</h3>
              <p>{description}</p>
            </article>
          ))}
        </div>
        <div className="seller-intro-bottom-cta">
          <div><h2>Ready to share what you build?</h2><p>Create a seller account and save your professional profile details.</p></div>
          <Link className="market-button market-button-primary" to="/seller/register">Start Selling <ArrowRight size={15} /></Link>
        </div>
        <DemoNotice>Seller accounts use Supabase authentication. Seller profile details are saved to your account; service listings and selected image or portfolio files are not published or uploaded.</DemoNotice>
      </section>
    </main>
  );
}

export function SellerRegistration() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const { settings } = useSiteSettings();
  // The about column repeats the site wordmark, so it stays in step with the header.
  const brandName = brandNameWithoutTrailingPeriod(settings.websiteName);
  const existingDraft = location.state?.sellerDraft;
  const [errors, setErrors] = useState({});
  const [authError, setAuthError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  // The password field is masked by default with an explicit show/hide control.
  const [showPassword, setShowPassword] = useState(false);
  // The username field is controlled so its availability can be probed as the user types.
  const [usernameValue, setUsernameValue] = useState(
    () => existingDraft?.username || user?.user_metadata?.username || "",
  );

  const clearError = (event) => {
    const { name } = event.target;
    if (name) setErrors((current) => ({ ...current, [name]: "" }));
  };

  const handleUsernameChange = (event) => {
    setUsernameValue(event.target.value);
    clearError(event);
  };

  // Debounced availability check that surfaces the inline duplicate-username error.
  // New sign-ups use the anon-safe is_username_available RPC; a signed-in visitor uses the
  // own-row-excluding is_profile_username_taken RPC, so re-entering their own username is
  // never flagged. Both keys use lower(btrim()). A missing/offline backend leaves the final
  // guard to the secure re-check on submit.
  const userId = user?.id ?? null;
  useEffect(() => {
    const normalized = normalizeUsername(usernameValue);
    if (!/^[a-z0-9_]{3,20}$/.test(normalized)) return undefined;

    let active = true;
    const timer = setTimeout(async () => {
      try {
        const available = userId
          ? !(await isClientProfileUsernameTaken({ userId, username: normalized }))
          : await checkUsernameAvailability(normalized);
        if (!active) return;
        setErrors((current) => (
          available
            ? (current.username === duplicateUsernameMessage ? { ...current, username: "" } : current)
            : { ...current, username: duplicateUsernameMessage }
        ));
      } catch {
        // Availability is unverifiable right now; the submit re-check still protects the write.
      }
    }, 450);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [usernameValue, userId]);

  const submitRegistration = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = form.elements;
    const nextErrors = {};
    const username = values.namedItem("username").value.trim();
    const email = normalizeEmail(values.namedItem("email").value);
    const password = user ? "" : values.namedItem("password").value;

    if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) nextErrors.username = "Use 3–20 letters, numbers or underscores.";
    const emailError = getEmailValidationError(email);
    if (emailError) nextErrors.email = emailError;
    const passwordError = user ? "" : getRegistrationPasswordError(password);
    if (passwordError) nextErrors.password = passwordError;

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      const firstInvalidField = Object.keys(nextErrors)[0];
      values.namedItem(firstInvalidField)?.focus();
      return;
    }

    const normalizedUsername = username.toLowerCase();

    setSubmitting(true);
    setAuthError("");
    let accountExists = Boolean(user);
    try {
      if (user) {
        if (await isClientProfileUsernameTaken({ userId: user.id, username: normalizedUsername })) {
          setErrors((current) => ({ ...current, username: duplicateUsernameMessage }));
          return;
        }
        // Registration collects only the username and email, so an existing signed-in
        // account keeps its stored full name and seller details (never wiped) and only
        // its username is refreshed. The account is already authenticated and verified, so
        // the seller capability is enabled immediately; there is no mandatory profile step
        // to pass first - profile details are completed later from Dashboard -> Edit Profile.
        const existingProfile = await getUserProfile(user.id);
        const fullName = existingProfile?.full_name || user.user_metadata?.full_name || "";
        const sellerDetails = existingProfile?.seller_details || user.user_metadata?.seller_details || {};
        await saveUserProfile({
          userId: user.id,
          email: user.email || email,
          fullName,
          username: normalizedUsername,
          sellerDetails,
        });
        await updateUserMetadata({
          full_name: fullName,
          username: normalizedUsername,
          seller_details: sellerDetails,
        });
        await grantSellerAccess();
      } else {
        // Final secure guard before the account is created: the signup trigger would
        // otherwise silently suffix a taken username, so re-check against the server and
        // stop with the same inline message. The unique index and trigger stay the last line
        // of defence for the actual write.
        if (!(await checkUsernameAvailability(normalizedUsername))) {
          setErrors((current) => ({ ...current, username: duplicateUsernameMessage }));
          values.namedItem("username")?.focus();
          return;
        }
        const signup = await signUpWithEmail({
          email,
          password,
          username: normalizedUsername,
        });
        accountExists = Boolean(signup.user);
        if (!signup.user?.id) throw new Error("Supabase created no user account. Please try again.");
        if (!signup.session) {
          // Confirm email is ON: there is no authenticated session yet, so the
          // trigger-created profile is not readable (RLS requires auth.uid() = id).
          // Leave the profile entirely to the database trigger and hand the account to
          // the verification screen, which emails a 6-digit code. verifyOtp then
          // establishes the session, enables the seller capability and continues to the
          // seller dashboard - profile setup is optional and lives behind
          // Dashboard -> Edit Profile. The normalized email and the destination ride in
          // the query so the screen survives a refresh, a new tab or a copied URL.
          navigate(
            `/verify-email?email=${encodeURIComponent(email)}&next=%2Fseller%2Fdashboard`,
            { replace: true, state: { email, next: "/seller/dashboard" } },
          );
          return;
        }
        // Confirm email is OFF: the user is already confirmed and the trigger has created
        // the profile (with the authoritative, possibly suffixed username). The account is
        // authenticated and verified, so the seller capability is enabled right away; there
        // is no mandatory profile step to gate it.
        await grantSellerAccess();
      }
      // Onboarding ends here: the user lands on the seller dashboard and completes the
      // profile whenever they choose, rather than being forced through profile setup.
      navigate("/seller/dashboard", { replace: true });
    } catch (registrationError) {
      const duplicateMessage = getDuplicateUsernameErrorMessage(registrationError);
      if (duplicateMessage) {
        setErrors((current) => ({ ...current, username: duplicateMessage }));
        return;
      }
      const details = registrationError instanceof Error
        ? registrationError.message
        : "Please try again.";
      setAuthError(accountExists
        ? `Your account exists, but its profile could not be saved: ${details}`
        : details);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="market-section seller-page signup-page">
      <div className="signup-layout">
        <section className="signup-about">
          <h1 className="signup-about-title">{brandName}</h1>
          <p className="signup-about-tagline">Your ideas. Your talent. Your marketplace.</p>
          <p className="signup-about-description">
            Connect with talented developers, discover digital services, and bring your projects to life.
          </p>
        </section>

        <section className="signup-card">
          {!user && <GoogleOAuthButton />}
          {!user && <div className="google-oauth-divider"><span>OR</span></div>}

          <form className="signup-form" onSubmit={submitRegistration} noValidate>
            <div className="seller-form-grid">
              <div className="seller-field seller-field-full">
                <label htmlFor="sellerUsername">Username</label>
                <input id="sellerUsername" name="username" autoComplete="username" value={usernameValue} onChange={handleUsernameChange} placeholder="e.g. samdev" aria-invalid={Boolean(errors.username)} aria-describedby={errors.username ? "sellerUsername-error" : undefined} />
                <ErrorMessage id="sellerUsername-error">{errors.username}</ErrorMessage>
              </div>
              <div className="seller-field seller-field-full">
                <label htmlFor="sellerEmail">Email</label>
                <input id="sellerEmail" name="email" type="email" autoComplete="email" defaultValue={existingDraft?.email || user?.email || ""} onChange={clearError} placeholder="you@example.com" aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? "sellerEmail-error" : undefined} />
                <ErrorMessage id="sellerEmail-error">{errors.email}</ErrorMessage>
              </div>
              {!user && (
                <div className="seller-field seller-field-full">
                  <label htmlFor="sellerPassword">Password</label>
                  <div className="signup-password-field">
                    <input id="sellerPassword" name="password" type={showPassword ? "text" : "password"} autoComplete="new-password" onChange={clearError} placeholder="At least 8 characters" aria-invalid={Boolean(errors.password)} aria-describedby={errors.password ? "sellerPassword-error" : undefined} />
                    <button
                      className="signup-password-toggle"
                      type="button"
                      onClick={() => setShowPassword((visible) => !visible)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      aria-pressed={showPassword}
                    >
                      {showPassword ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
                    </button>
                  </div>
                  <ErrorMessage id="sellerPassword-error">{errors.password}</ErrorMessage>
                </div>
              )}
            </div>
            {authError && <p className="google-oauth-error" role="alert">{authError}</p>}
            <button className="market-button market-button-primary seller-submit-button" type="submit" disabled={submitting || authLoading} aria-busy={submitting}>
              {authLoading ? "Checking account…" : submitting ? (user ? "Saving…" : "Creating account…") : user ? "Continue" : "Create Account"} <ArrowRight size={15} />
            </button>
          </form>

          <p className="signup-switch">Already have an account? <Link to="/seller/login">Sign in</Link></p>
        </section>
      </div>
    </main>
  );
}

export function SellerProfileSetup() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, loading: authLoading, profilePictureUrl } = useAuth();
  const sellerDraft = location.state?.sellerDraft;
  // The dashboard's Edit Profile passes the already-loaded profile in navigation state;
  // opening /seller/profile directly (a refresh, a bookmark) loads it from Supabase
  // instead, so the editor is reachable by every user with no mandatory setup step.
  const dashboardReturn = Boolean(sellerDraft?.dashboardReturn);
  const [username, setUsername] = useState(() => sellerDraft?.username || "");
  const [profile, setProfile] = useState(() => ({
    displayName: sellerDraft?.displayName || sellerDraft?.fullName || "",
    professionalTitle: sellerDraft?.professionalTitle || "",
    about: sellerDraft?.about || "",
    skills: Array.isArray(sellerDraft?.skills)
      ? sellerDraft.skills.join(", ")
      : sellerDraft?.skills || "",
    experience: sellerDraft?.experience || "",
    email: sellerDraft?.email || "",
    country: sellerDraft?.country || "",
    city: sellerDraft?.city || "",
    portfolioLinks: Array.isArray(sellerDraft?.portfolioLinks)
      ? sellerDraft.portfolioLinks.join("\n")
      : sellerDraft?.portfolioUrl || "",
    languages: Array.isArray(sellerDraft?.languages)
      ? sellerDraft.languages
      : typeof sellerDraft?.languages === "string"
        ? sellerDraft.languages.split(/[,\n]/).map((language) => language.trim()).filter(Boolean)
        : [],
    avatar: sellerDraft?.avatar || "",
  }));
  const [languageInput, setLanguageInput] = useState("");
  const [portfolioFiles, setPortfolioFiles] = useState(sellerDraft?.portfolioFiles || []);
  const [errors, setErrors] = useState({});
  const [profileSaveError, setProfileSaveError] = useState("");
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileLoading, setProfileLoading] = useState(() => !sellerDraft);
  const completedFields = ["displayName", "professionalTitle", "about", "skills", "experience"];
  const completion = Math.round((completedFields.filter((field) => profile[field].trim()).length / completedFields.length) * 100);
  const displayAvatar = profile.avatar.startsWith("blob:") ? profile.avatar : profilePictureUrl;
  const previewSkills = profile.skills.split(",").map((skill) => skill.trim()).filter(Boolean);
  const previewPortfolioLinks = profile.portfolioLinks.split(/\n|,/).map((url) => url.trim()).filter(Boolean);
  const previewLanguages = profile.languages;
  const previewLocation = [profile.city, profile.country].map((value) => value.trim()).filter(Boolean).join(", ");
  const hasPreviewDetails = Boolean(
    previewLocation || profile.about || previewSkills.length || profile.experience || previewLanguages.length || previewPortfolioLinks.length || portfolioFiles.length,
  );

  useEffect(() => {
    if (sellerDraft || !user?.id) {
      setProfileLoading(false);
      return undefined;
    }
    let active = true;
    getUserProfile(user.id)
      .then((record) => {
        if (!active || !record) return;
        const details = record.seller_details || {};
        setProfile({
          displayName: record.full_name || "",
          professionalTitle: details.professionalTitle || "",
          about: details.about || "",
          skills: Array.isArray(details.skills) ? details.skills.join(", ") : "",
          experience: details.experience || "",
          email: record.email || user.email || "",
          country: record.country || "",
          city: record.city || "",
          portfolioLinks: Array.isArray(details.portfolioLinks) ? details.portfolioLinks.join("\n") : "",
          languages: Array.isArray(details.languages)
            ? details.languages
            : typeof details.languages === "string"
              ? details.languages.split(/[,\n]/).map((language) => language.trim()).filter(Boolean)
              : [],
          avatar: "",
        });
        setUsername(record.username || "");
      })
      .catch((loadError) => {
        if (active) {
          setProfileSaveError(loadError instanceof Error
            ? loadError.message
            : "Your Supabase profile could not be loaded.");
        }
      })
      .finally(() => {
        if (active) setProfileLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sellerDraft, user]);

  if (authLoading || profileLoading) {
    return <main className="market-section seller-page seller-login-page"><p role="status">Loading your Supabase profile…</p></main>;
  }
  if (!user) return <Navigate to="/seller/login" replace />;

  const updateProfile = (event) => {
    const { name, value } = event.target;
    setProfile((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: "" }));
  };

  const updateProfilePicture = (event) => {
    const file = event.target.files?.[0];
    setErrors((current) => ({ ...current, avatar: "" }));
    if (!file) return;
    if (!imageTypes.includes(file.type)) {
      setErrors((current) => ({ ...current, avatar: "Choose a JPG, PNG or WebP image." }));
      event.target.value = "";
      return;
    }
    if (file.size > maxAvatarSize) {
      setErrors((current) => ({ ...current, avatar: "Profile images must be 5 MB or smaller." }));
      event.target.value = "";
      return;
    }
    if (profile.avatar.startsWith("blob:")) URL.revokeObjectURL(profile.avatar);
    setProfile((current) => ({ ...current, avatar: URL.createObjectURL(file) }));
  };

  const addLanguage = () => {
    const value = languageInput.trim();
    if (!value) return;
    setProfile((current) => {
      const normalized = value.toLowerCase();
      const exists = current.languages.some((language) => language.trim().toLowerCase() === normalized);
      return exists ? current : { ...current, languages: [...current.languages, value] };
    });
    setLanguageInput("");
  };

  const handleLanguageKeyDown = (event) => {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      addLanguage();
    }
  };

  const removeLanguage = (language) => {
    setProfile((current) => ({ ...current, languages: current.languages.filter((item) => item !== language) }));
  };

  const updatePortfolioFiles = (event) => {
    const files = Array.from(event.target.files || []);
    const allowedFiles = [];
    let message = "";
    if (files.length > 5) message = "Choose up to 5 portfolio files.";
    files.slice(0, 5).forEach((file) => {
      const extension = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
      if (!allowedPortfolioExtensions.includes(extension)) message = "Use PDF, PNG, JPG or WebP portfolio files.";
      else if (file.size > maxPortfolioSize) message = "Each portfolio file must be 10 MB or smaller.";
      else allowedFiles.push(file.name);
    });
    setPortfolioFiles(allowedFiles);
    setErrors((current) => ({ ...current, portfolioFiles: message }));
    if (message) event.target.value = "";
  };

  const completeProfile = async (event) => {
    event.preventDefault();
    const nextErrors = {};
    // The profile is optional: nothing here is required, so a partial profile saves
    // exactly as entered. Only the format of the fields that were filled in is checked.
    if (profile.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email.trim())) nextErrors.email = "Enter a valid email address.";
    const portfolioLinks = profile.portfolioLinks.split(/\n|,/).map((url) => url.trim()).filter(Boolean);
    if (portfolioLinks.some((url) => !isHttpUrl(url))) nextErrors.portfolioLinks = "Enter valid portfolio URLs starting with http:// or https://.";
    if (errors.portfolioFiles) nextErrors.portfolioFiles = errors.portfolioFiles;
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      const firstInvalidField = Object.keys(nextErrors)[0];
      const fieldId = firstInvalidField === "portfolioFiles"
        ? "sellerPortfolioFiles"
        : firstInvalidField === "avatar"
          ? "sellerProfilePhoto"
          : `profile-${firstInvalidField}`;
      document.getElementById(fieldId)?.focus();
      return;
    }

    const skills = profile.skills.split(",").map((skill) => skill.trim()).filter(Boolean);
    const displayName = profile.displayName.trim();
    const savedProfile = {
      fullName: displayName,
      displayName,
      username,
      email: profile.email.trim(),
      professionalTitle: profile.professionalTitle.trim(),
      about: profile.about.trim(),
      skills,
      experience: profile.experience,
      country: profile.country.trim(),
      city: profile.city.trim(),
      portfolioLinks,
      portfolioFiles,
      languages: profile.languages,
      avatar: profile.avatar,
    };
    const sellerDetails = {
      professionalTitle: profile.professionalTitle.trim(),
      about: profile.about.trim(),
      skills,
      experience: profile.experience,
      contactEmail: profile.email.trim(),
      portfolioLinks,
      languages: profile.languages,
    };

    setProfileSaving(true);
    setProfileSaveError("");
    try {
      if (await isClientProfileUsernameTaken({ userId: user.id, username })) {
        setProfileSaveError(duplicateUsernameMessage);
        return;
      }
      await saveUserProfile({
        userId: user.id,
        email: user.email || "",
        fullName: displayName,
        username,
        country: profile.country.trim(),
        city: profile.city.trim(),
        sellerDetails,
      });
      await updateUserMetadata({
        full_name: displayName,
        username,
        country: profile.country.trim(),
        city: profile.city.trim(),
        seller_details: sellerDetails,
      });
      // The seller capability is already enabled (at registration/verification), so saving
      // the profile never grants access and never writes the protected role column.
      navigate("/seller/dashboard", {
        state: {
          sellerProfile: savedProfile,
          section: dashboardReturn ? "profile" : "overview",
        },
      });
    } catch (saveError) {
      const duplicateMessage = getDuplicateUsernameErrorMessage(saveError);
      setProfileSaveError(saveError instanceof Error
        ? duplicateMessage || saveError.message
        : "Your profile could not be saved. Please try again.");
    } finally {
      setProfileSaving(false);
    }
  };

  return (
    <main className="market-section seller-page seller-profile-setup-page">
      <Link className="seller-back-link" to="/seller/dashboard"><ArrowLeft size={14} /> Back to dashboard</Link>
      <SellerPageHeading
        eyebrow="YOUR PROFILE · OPTIONAL"
        title="Edit your profile"
        description="A clear profile helps customers understand your experience. Everything here is optional - add what you can and update it any time."
      />

      <div className="seller-profile-setup-layout">
        <form className="seller-form-card seller-profile-form" onSubmit={completeProfile} noValidate>
          <div className="seller-form-card-heading">
            <div><h2>Professional profile</h2></div>
          </div>
          <div className="seller-profile-completion">
            <div className="seller-profile-completion-top"><span>Profile completion</span><strong>{completion}%</strong></div>
            <div className="seller-profile-progress" role="progressbar" aria-label="Profile completion" aria-valuenow={completion} aria-valuemin="0" aria-valuemax="100"><span style={{ width: `${completion}%` }} /></div>
            <small>Optional. The more you add, the clearer your profile is to customers.</small>
          </div>

          <div className="seller-profile-photo-row">
            <span className="seller-profile-photo">{displayAvatar ? <img src={displayAvatar} alt="Profile preview" /> : <UserRound size={24} />}</span>
            <div><strong>Profile picture</strong><p>JPG, PNG or WebP · Up to 5 MB · Local preview only</p>
              <label className="seller-upload-button" htmlFor="sellerProfilePhoto">Change picture</label>
              <input className="seller-visually-hidden" id="sellerProfilePhoto" type="file" accept="image/jpeg,image/png,image/webp" onChange={updateProfilePicture} aria-invalid={Boolean(errors.avatar)} aria-describedby={errors.avatar ? "profile-avatar-error" : undefined} />
              <ErrorMessage id="profile-avatar-error">{errors.avatar}</ErrorMessage>
            </div>
          </div>

          <div className="seller-form-grid">
            <div className="seller-field">
              <label htmlFor="profile-displayName">Display name</label>
              <input id="profile-displayName" name="displayName" value={profile.displayName} onChange={updateProfile} placeholder="Name customers will see" aria-invalid={Boolean(errors.displayName)} aria-describedby={errors.displayName ? "profile-displayName-error" : undefined} />
              <ErrorMessage id="profile-displayName-error">{errors.displayName}</ErrorMessage>
            </div>
            <div className="seller-field">
              <label htmlFor="profile-professionalTitle">Professional title</label>
              <input id="profile-professionalTitle" name="professionalTitle" value={profile.professionalTitle} onChange={updateProfile} placeholder="e.g. WordPress & React Developer" aria-invalid={Boolean(errors.professionalTitle)} aria-describedby={errors.professionalTitle ? "profile-professionalTitle-error" : undefined} />
              <ErrorMessage id="profile-professionalTitle-error">{errors.professionalTitle}</ErrorMessage>
            </div>
            <div className="seller-field seller-field-full">
              <label htmlFor="profile-about">About me</label>
              <textarea id="profile-about" name="about" rows="4" value={profile.about} onChange={updateProfile} placeholder="Describe your background, approach and the projects you enjoy." aria-invalid={Boolean(errors.about)} aria-describedby={errors.about ? "profile-about-error" : undefined} />
              <ErrorMessage id="profile-about-error">{errors.about}</ErrorMessage>
            </div>
            <div className="seller-field seller-field-full">
              <label htmlFor="profile-skills">Skills and technologies</label>
              <input id="profile-skills" name="skills" value={profile.skills} onChange={updateProfile} placeholder="React, WordPress, Figma" aria-invalid={Boolean(errors.skills)} aria-describedby={errors.skills ? "profile-skills-error" : "profile-skills-help"} />
              <span className="seller-field-hint" id="profile-skills-help">Separate skills with commas.</span>
              <ErrorMessage id="profile-skills-error">{errors.skills}</ErrorMessage>
            </div>
            <div className="seller-field">
              <label htmlFor="profile-experience">Experience</label>
              <select id="profile-experience" name="experience" value={profile.experience} onChange={updateProfile} aria-invalid={Boolean(errors.experience)} aria-describedby={errors.experience ? "profile-experience-error" : undefined}>
                <option value="">Select experience</option>
                <option value="Beginner">Beginner</option>
                <option value="Intermediate">Intermediate</option>
                <option value="Experienced">Experienced</option>
              </select>
              <ErrorMessage id="profile-experience-error">{errors.experience}</ErrorMessage>
            </div>
            <div className="seller-field">
              <label htmlFor="profile-country">Country</label>
              <input id="profile-country" name="country" autoComplete="country-name" value={profile.country} onChange={updateProfile} placeholder="e.g. Pakistan" />
            </div>
            <div className="seller-field">
              <label htmlFor="profile-city">City</label>
              <input id="profile-city" name="city" autoComplete="address-level2" value={profile.city} onChange={updateProfile} placeholder="e.g. Karachi" />
            </div>
            <div className="seller-field">
              <label htmlFor="profile-email">Contact email <span className="seller-optional">Optional</span></label>
              <input id="profile-email" name="email" type="email" autoComplete="email" value={profile.email} onChange={updateProfile} placeholder="you@example.com" aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? "profile-email-error" : undefined} />
              <ErrorMessage id="profile-email-error">{errors.email}</ErrorMessage>
            </div>
            <div className="seller-field seller-field-full">
              <label htmlFor="profile-portfolioLinks">Portfolio links <span className="seller-optional">Optional · One per line</span></label>
              <textarea id="profile-portfolioLinks" name="portfolioLinks" rows="3" value={profile.portfolioLinks} onChange={updateProfile} placeholder={"https://yourportfolio.com\nhttps://github.com/yourname"} aria-invalid={Boolean(errors.portfolioLinks)} aria-describedby={errors.portfolioLinks ? "profile-portfolioLinks-error" : undefined} />
              <ErrorMessage id="profile-portfolioLinks-error">{errors.portfolioLinks}</ErrorMessage>
            </div>
            <div className="seller-field seller-field-full">
              <label htmlFor="sellerPortfolioFiles">Portfolio samples <span className="seller-optional">Optional · Up to 5 files, 10 MB each</span></label>
              <div className="seller-portfolio-upload">
                <FileImage size={18} />
                <input id="sellerPortfolioFiles" type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.webp" onChange={updatePortfolioFiles} aria-invalid={Boolean(errors.portfolioFiles)} aria-describedby={errors.portfolioFiles ? "sellerPortfolioFiles-error" : "sellerPortfolioFiles-help"} />
              </div>
              <span className="seller-field-hint" id="sellerPortfolioFiles-help">PDF, PNG, JPG or WebP. Samples are selected locally and not uploaded.</span>
              <ErrorMessage id="sellerPortfolioFiles-error">{errors.portfolioFiles}</ErrorMessage>
              {portfolioFiles.length > 0 && <ul className="seller-uploaded-file-list">{portfolioFiles.map((name) => <li key={name}><Check size={13} /> {name}</li>)}</ul>}
            </div>
            <div className="seller-field seller-field-full">
              <label htmlFor="profile-language-input">Languages <span className="seller-optional">Optional</span></label>
              <div className="seller-language-entry">
                <div className="seller-input-with-icon"><Languages size={15} /><input id="profile-language-input" name="languageInput" value={languageInput} onChange={(event) => setLanguageInput(event.target.value)} onKeyDown={handleLanguageKeyDown} placeholder="Type a language and press Enter" /></div>
                <button className="market-button market-button-outline seller-language-add" type="button" onClick={addLanguage} disabled={!languageInput.trim()}>Add</button>
              </div>
              <span className="seller-field-hint">Add each language separately, for example English or Urdu.</span>
              {profile.languages.length > 0 && (
                <div className="seller-language-list">
                  {profile.languages.map((language) => (
                    <span key={language}>{language}<button type="button" onClick={() => removeLanguage(language)} aria-label={`Remove ${language}`}><X size={12} aria-hidden="true" /></button></span>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className="seller-profile-form-actions">
            <Link className="market-button market-button-outline" to="/seller/dashboard">Back to dashboard</Link>
            <button className="market-button market-button-primary" type="submit" disabled={profileSaving} aria-busy={profileSaving}>
              {profileSaving ? "Saving profile…" : "Save Profile"} <ArrowRight size={15} />
            </button>
          </div>
          {profileSaveError && <p className="google-oauth-error" role="alert">{profileSaveError}</p>}
        </form>

        <aside className="seller-profile-preview">
          <span className="market-eyebrow">PROFILE PREVIEW</span>
          <div className="seller-profile-preview-avatar">{displayAvatar ? <img src={displayAvatar} alt="" /> : <UserRound size={24} />}</div>
          {profile.displayName && <h2>{profile.displayName}</h2>}
          {profile.professionalTitle && <p>{profile.professionalTitle}</p>}
          {previewLocation && <span className="seller-profile-preview-location"><MapPin size={13} /> {previewLocation}</span>}
          {hasPreviewDetails ? (
            <>
              <div className="seller-profile-preview-divider" />
              {profile.about && (<><h3>About</h3><p className="seller-profile-preview-about">{profile.about}</p></>)}
              {previewSkills.length > 0 && (<><h3>Skills</h3><div className="seller-profile-skill-list">{previewSkills.map((skill) => <span key={skill}>{skill}</span>)}</div></>)}
              {profile.experience && <div className="seller-profile-preview-experience"><BriefcaseBusiness size={14} /> {profile.experience}</div>}
              {previewLanguages.length > 0 && (<><h3><Globe2 size={12} aria-hidden="true" /> Languages</h3><div className="seller-profile-skill-list">{previewLanguages.map((language) => <span key={language}>{language}</span>)}</div></>)}
              {previewPortfolioLinks.length > 0 && (<><h3>Portfolio links</h3><ul className="seller-profile-preview-links">{previewPortfolioLinks.map((url) => <li key={url}><a href={url} target="_blank" rel="noreferrer">{url}</a></li>)}</ul></>)}
              {portfolioFiles.length > 0 && (<><h3>Portfolio samples</h3><ul className="seller-profile-preview-links">{portfolioFiles.map((name) => <li key={name}>{name}</li>)}</ul></>)}
            </>
          ) : (
            <p className="seller-profile-preview-empty">Your profile details will appear here as you complete the form.</p>
          )}
        </aside>
      </div>
    </main>
  );
}

export function SellerDashboard() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, loading: authLoading, profilePictureUrl } = useAuth();
  const userId = user?.id;
  const userEmail = user?.email;
  const sessionSellerProfile = location.state?.sellerProfile;
  const [sellerProfile, setSellerProfile] = useState(sessionSellerProfile || null);
  const [profileLoading, setProfileLoading] = useState(!sessionSellerProfile);
  const [profileLoadError, setProfileLoadError] = useState("");
  const { getOwnedServices, deleteSellerService } = useMarketplace();
  const [deleteCandidate, setDeleteCandidate] = useState(null);
  const [deleteNotice, setDeleteNotice] = useState("");
  const [activeSection, setActiveSection] = useState(
    location.state?.section || (location.state?.serviceResult ? "services" : "overview"),
  );
  const [preferences, setPreferences] = useState({ orderUpdates: true, marketplaceUpdates: false });

  useEffect(() => {
    let active = true;
    if (sessionSellerProfile) {
      setSellerProfile(sessionSellerProfile);
      setProfileLoadError("");
      setProfileLoading(false);
      return () => {
        active = false;
      };
    }
    if (authLoading) return () => {
      active = false;
    };
    if (!userId) {
      setSellerProfile(null);
      setProfileLoading(false);
      return () => {
        active = false;
      };
    }

    setProfileLoading(true);
    setProfileLoadError("");
    getUserProfile(userId)
      .then((profile) => {
        if (!active) return;
        // Authorization is the RequireSeller guard's job (public.has_seller_access()); a
        // new account is always role = 'customer', so the role column cannot gate this.
        // Here we only confirm the profile row exists before rendering its details.
        if (!profile) {
          setSellerProfile(null);
          return;
        }
        const details = profile.seller_details || {};
        // A brand-new seller may not have filled in any optional profile details yet, so
        // fall back to the account username/email for a stable, non-empty greeting.
        const displayName = profile.full_name || profile.username || userEmail || "NexTech member";
        setSellerProfile({
          fullName: profile.full_name || "",
          displayName,
          username: profile.username || "",
          email: profile.email || userEmail || "",
          about: details.about || "",
          professionalTitle: details.professionalTitle || "",
          skills: Array.isArray(details.skills) ? details.skills : [],
          experience: details.experience || "",
          portfolioUrl: details.portfolioUrl || "",
          portfolioLinks: Array.isArray(details.portfolioLinks) ? details.portfolioLinks : [],
          country: profile.country || "",
          city: profile.city || "",
          languages: Array.isArray(details.languages)
            ? details.languages
            : typeof details.languages === "string"
              ? details.languages.split(/[,\n]/).map((language) => language.trim()).filter(Boolean)
              : [],
          avatar: "",
        });
      })
      .catch((loadError) => {
        if (active) {
          setProfileLoadError(loadError instanceof Error
            ? loadError.message
            : "Your Supabase seller profile could not be loaded.");
        }
      })
      .finally(() => {
        if (active) setProfileLoading(false);
      });

    return () => {
      active = false;
    };
  }, [authLoading, sessionSellerProfile, userEmail, userId]);

  if (authLoading || profileLoading) {
    return <main className="market-section seller-login-page" role="status">Loading your Supabase seller profile…</main>;
  }
  if (!user) return <Navigate to="/seller/login" replace />;
  if (profileLoadError) {
    return (
      <main className="market-section seller-page seller-login-page">
        <p className="google-oauth-error" role="alert">{profileLoadError}</p>
        <Link className="market-button market-button-outline" to="/seller/register">Return to seller profile</Link>
      </main>
    );
  }
  if (!sellerProfile) return <Navigate to="/seller/register" replace />;

  const dashboardAvatar = profilePictureUrl || sellerProfile.avatar;
  const ownedServices = getOwnedServices(sellerProfile.username);
  const publishedServices = ownedServices.filter((service) => service.status === "published");
  const draftServices = ownedServices.filter((service) => service.status === "draft");
  const serviceResult = location.state?.serviceResult;
  const navigation = [
    { key: "overview", label: "Overview", Icon: LayoutDashboard },
    { key: "services", label: "My Services", Icon: BriefcaseBusiness },
    { key: "create-service", label: "Create New Service", Icon: Plus, to: "/seller/services/new", state: { sellerProfile } },
    { key: "active-orders", label: "Active Orders", Icon: Clock3 },
    { key: "completed-orders", label: "Completed Orders", Icon: CheckCircle2 },
    { key: "messages", label: "Messages", Icon: MessageCircle, to: "/messages" },
    { key: "earnings", label: "Earnings", Icon: CircleDollarSign },
    { key: "reviews", label: "Reviews", Icon: Star },
    { key: "profile", label: "Edit Profile", Icon: UserRound },
    { key: "settings", label: "Account Settings", Icon: Settings },
    { key: "logout", label: "Logout", Icon: LogOut },
  ];

  const selectSection = (section) => {
    if (section === "profile") {
      navigate("/seller/profile", {
        state: { sellerDraft: { ...sellerProfile, dashboardReturn: true } },
      });
      return;
    }
    setActiveSection(section);
    setDeleteNotice("");
  };

  const removeService = (service) => {
    if (!deleteSellerService(service.id, sellerProfile.username)) {
      setDeleteNotice("This service could not be deleted from the current seller preview.");
      return;
    }
    setDeleteNotice(`“${service.title}” was removed from this browser session.`);
    setDeleteCandidate(null);
  };

  const renderServices = (services, emptyMessage) => (
    services.length === 0
      ? <div className="seller-dashboard-service-empty"><BriefcaseBusiness size={19} /><p>{emptyMessage}</p></div>
      : <div className="seller-dashboard-service-list">
        {services.map((service) => (
          <article className="seller-dashboard-service-row" key={service.id}>
            <img src={service.image} alt="" />
            <div className="seller-dashboard-service-copy">
              <span className={`seller-service-status seller-service-status-${service.status}`}>{service.status === "published" ? "Published · Session preview" : "Draft · Session preview"}</span>
              <h3>{service.title}</h3>
              <p>{service.category} · {service.packages.length} {service.packages.length === 1 ? "package" : "packages"} · {service.price ? `From PKR ${new Intl.NumberFormat("en-PK").format(service.price)}` : "Pricing not set"}</p>
            </div>
            <div className="seller-dashboard-service-actions">
              {service.status === "published" && <Link className="seller-dashboard-service-link" to={`/services/${service.id}`}>View Service <ArrowUpRight size={13} /></Link>}
              <Link className="seller-dashboard-service-link" to={`/seller/services/${service.id}/edit`} state={{ sellerProfile }}><Pencil size={13} /> Edit Service</Link>
              <button className="seller-dashboard-service-delete" type="button" onClick={() => setDeleteCandidate(service.id)}><Trash2 size={13} /> Delete</button>
            </div>
            {deleteCandidate === service.id && (
              <div className="seller-dashboard-delete-confirm" role="group" aria-label={`Confirm deleting ${service.title}`}>
                <span>Delete this session-only service?</span>
                <button type="button" onClick={() => removeService(service)}>Delete service</button>
                <button type="button" onClick={() => setDeleteCandidate(null)}>Cancel</button>
              </div>
            )}
          </article>
        ))}
      </div>
  );

  const emptyState = (Icon, title, description) => (
    <div className="dashboard-empty-state">
      <span><Icon size={20} /></span>
      <h3>{title}</h3>
      <p>{description}</p>
    </div>
  );

  const overview = (
    <>
      {serviceResult && (
        <div className="seller-dashboard-action-notice" role="status">
          <span>{serviceResult.status === "published" ? "Service published in this browser session:" : "Draft saved in this browser session:"} <strong>{serviceResult.title}</strong>. It is not stored on a server.</span>
          {serviceResult.status === "published"
            ? <Link to={`/services/${serviceResult.id}`}>View service <ArrowRight size={13} /></Link>
            : <Link to={`/seller/services/${serviceResult.id}/edit`} state={{ sellerProfile }}>Continue editing <ArrowRight size={13} /></Link>}
        </div>
      )}
      <section className="dashboard-stat-grid" aria-label="Seller overview">
        <article className="dashboard-stat-card"><span><BriefcaseBusiness size={17} /></span><small>Published services</small><strong>{publishedServices.length}</strong><p>Owned by this seller preview.</p></article>
        <article className="dashboard-stat-card"><span><Clock3 size={17} /></span><small>Active orders</small><strong>Unavailable</strong><p>No order records are connected.</p></article>
        <article className="dashboard-stat-card"><span><CheckCircle2 size={17} /></span><small>Completed orders</small><strong>Unavailable</strong><p>Order history is not available.</p></article>
        <article className="dashboard-stat-card"><span><MessageCircle size={17} /></span><small>Messages</small><strong>Demo inbox</strong><p>No real unread counts are available.</p></article>
      </section>
      <section className="dashboard-seller-profile-card">
        <div className="dashboard-seller-avatar">{dashboardAvatar ? <img src={dashboardAvatar} alt="" /> : <UserRound size={24} />}</div>
        <div>
          <span className="market-eyebrow">MY PROFILE PREVIEW</span>
          <h2>{sellerProfile.displayName}</h2>
          {sellerProfile.professionalTitle && <p>{sellerProfile.professionalTitle}</p>}
          {(sellerProfile.skills || []).length > 0 && <div className="seller-profile-skill-list">{sellerProfile.skills.map((skill) => <span key={skill}>{skill}</span>)}</div>}
          {!sellerProfile.professionalTitle && (sellerProfile.skills || []).length === 0 && (
            <p>Your profile is empty. Add a title and skills whenever you like - it is optional.</p>
          )}
        </div>
        <button className="market-button market-button-outline" type="button" onClick={() => selectSection("profile")}>Edit profile <Pencil size={14} /></button>
      </section>
      <div className="dashboard-overview-grid">
        <section className="dashboard-panel">
          <div className="dashboard-section-heading"><div><span className="market-eyebrow">RECENT ACTIVITY</span><h2>Recent activity</h2></div></div>
          {ownedServices.length
            ? <div className="dashboard-recent-list">{ownedServices.slice(-3).reverse().map((service) => (
              <div className="dashboard-recent-row" key={service.id}><span className="dashboard-recent-icon"><Activity size={15} /></span><span><strong>{service.title}</strong><small>{service.status === "published" ? "Published in this session" : "Draft saved in this session"}</small></span></div>
            ))}</div>
            : emptyState(Activity, "No activity to show", "Create a service to add activity to this session preview.")}
        </section>
        <section className="dashboard-panel">
          <div className="dashboard-section-heading"><div><span className="market-eyebrow">SERVICE PERFORMANCE</span><h2>Service performance</h2></div></div>
          {emptyState(BriefcaseBusiness, "Analytics are not connected", "Views, conversion, and performance metrics require a real listing and analytics service.")}
        </section>
      </div>
    </>
  );

  const servicesSection = (
    <section className="dashboard-panel">
      <div className="dashboard-section-heading">
        <div><span className="market-eyebrow">YOUR LISTINGS · SESSION ONLY</span><h2>My Services</h2><p>Manage services created by this seller preview.</p></div>
        <Link className="market-button market-button-primary" to="/seller/services/new" state={{ sellerProfile }}><Plus size={15} /> Create New Service</Link>
      </div>
      {serviceResult && (
        <div className="seller-dashboard-action-notice" role="status">
          <span>{serviceResult.status === "published" ? "Published in this session:" : "Draft saved in this session:"} <strong>{serviceResult.title}</strong>.</span>
          {serviceResult.status === "published"
            ? <Link to={`/services/${serviceResult.id}`}>View service <ArrowRight size={13} /></Link>
            : <Link to={`/seller/services/${serviceResult.id}/edit`} state={{ sellerProfile }}>Continue editing <ArrowRight size={13} /></Link>}
        </div>
      )}
      {deleteNotice && <div className="seller-dashboard-action-notice" role="status">{deleteNotice}</div>}
      <div className="seller-dashboard-managed-services">
        <div className="seller-dashboard-managed-heading"><div><span className="market-eyebrow">PUBLISHED SERVICES</span><h3>Published</h3></div><span>{publishedServices.length}</span></div>
        {renderServices(publishedServices, "Your published services will appear here.")}
        <div className="seller-dashboard-managed-heading seller-dashboard-drafts-heading"><div><span className="market-eyebrow">WORK IN PROGRESS</span><h3>Drafts</h3></div><span>{draftServices.length}</span></div>
        {renderServices(draftServices, "You don't have any drafts yet. Save a service as a draft to continue later.")}
      </div>
    </section>
  );

  const ordersSection = (
    <section className="dashboard-panel">
      <div className="dashboard-section-heading"><div><span className="market-eyebrow">ORDER MANAGEMENT</span><h2>{activeSection === "active-orders" ? "Active orders" : "Completed orders"}</h2><p>Only orders assigned to this seller should be shown here.</p></div></div>
      {emptyState(ShoppingBag, "No order records to show", "Customer checkout is demo-only; no real orders, customers, prices, dates, deadlines, or statuses are stored.")}
    </section>
  );

  const earningsSection = (
    <section className="dashboard-panel">
      <div className="dashboard-section-heading"><div><span className="market-eyebrow">PAYMENT SUMMARY</span><h2>Earnings</h2><p>Earnings appear only after verified payment records are connected.</p></div></div>
      <div className="dashboard-payment-empty">
        <span><CircleDollarSign size={22} /></span><strong>Payments not connected yet</strong>
        <p>No earnings, balances, or financial statistics are available in this demo.</p>
      </div>
    </section>
  );

  const reviewsSection = (
    <section className="dashboard-panel">
      <div className="dashboard-section-heading"><div><span className="market-eyebrow">CUSTOMER FEEDBACK</span><h2>Reviews</h2><p>Reviews are only available when attached to completed orders.</p></div></div>
      {emptyState(Star, "No reviews available", "There is no review system connected, and no sample ratings are generated.")}
    </section>
  );

  const profileSection = (
    <section className="dashboard-panel">
      <div className="dashboard-section-heading">
        <div><span className="market-eyebrow">MY PROFILE</span><h2>Edit profile</h2><p>Your text details are saved to Supabase. Seller listings and uploaded files are not connected yet.</p></div>
        <button className="market-button market-button-primary" type="button" onClick={() => selectSection("profile")}><Pencil size={14} /> Edit profile</button>
      </div>
      <div className="dashboard-profile-summary">
        <strong>{sellerProfile.displayName}</strong>
        {sellerProfile.professionalTitle && <span>{sellerProfile.professionalTitle}</span>}
        <p>{sellerProfile.about || "No profile description has been added."}</p>
        <div>
          {sellerProfile.email && <span>Email: {sellerProfile.email}</span>}
          {sellerProfile.city && <span>City: {sellerProfile.city}</span>}
          {sellerProfile.country && <span>Country: {sellerProfile.country}</span>}
          {sellerProfile.languages?.length > 0 && <span>Languages: {sellerProfile.languages.join(", ")}</span>}
          {sellerProfile.experience && <span>Experience: {sellerProfile.experience}</span>}
        </div>
        <div className="seller-profile-skill-list">{(sellerProfile.skills || []).map((skill) => <span key={skill}>{skill}</span>)}</div>
        {sellerProfile.portfolioLinks?.length > 0 && <ul>{sellerProfile.portfolioLinks.map((url) => <li key={url}><a href={url} target="_blank" rel="noreferrer">{url}</a></li>)}</ul>}
      </div>
    </section>
  );

  const settingsSection = (
    <section className="dashboard-panel">
      <div className="dashboard-section-heading"><div><span className="market-eyebrow">YOUR PREFERENCES</span><h2>Account settings</h2><p>Preferences are local to this page session.</p></div></div>
      <div className="dashboard-settings-list">
        <label><span><strong>Order updates</strong><small>Real order notifications are unavailable without an order backend.</small></span><input type="checkbox" checked={preferences.orderUpdates} onChange={(event) => setPreferences((current) => ({ ...current, orderUpdates: event.target.checked }))} /></label>
        <label><span><strong>Marketplace announcements</strong><small>Optional product and marketplace updates.</small></span><input type="checkbox" checked={preferences.marketplaceUpdates} onChange={(event) => setPreferences((current) => ({ ...current, marketplaceUpdates: event.target.checked }))} /></label>
      </div>
      <p className="dashboard-inline-note">Preferences are not sent to or saved on a server.</p>
    </section>
  );

  let content = overview;
  if (activeSection === "services") content = servicesSection;
  else if (activeSection === "active-orders" || activeSection === "completed-orders") content = ordersSection;
  else if (activeSection === "earnings") content = earningsSection;
  else if (activeSection === "reviews") content = reviewsSection;
  else if (activeSection === "profile") content = profileSection;
  else if (activeSection === "settings") content = settingsSection;

  return (
    <DashboardLayout
      role="SELLER"
      displayName={sellerProfile.displayName}
      avatar={dashboardAvatar}
      activeSection={activeSection}
      navigation={navigation}
      onSelect={selectSection}
    >
      {content}
    </DashboardLayout>
  );
}

export function SellerLogin() {
  const location = useLocation();
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleLogin = async (event) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setLoginError("");

    try {
      await signInWithIdentifier({ identifier, password });
      navigate("/", { replace: true });
    } catch (error) {
      // Every credential failure stays generic, so the form never reveals whether an
      // account exists. An unverified account is not distinguished from a wrong password.
      setLoginError(getLoginErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="market-section seller-page seller-login-page">
      <div className="seller-login-card">
        <span className="seller-login-icon"><ShieldAlert size={22} /></span>
        <span className="market-eyebrow">ACCOUNT ACCESS</span>
        <h1>Log in to NexTech</h1>
        <p>Sign in with your email or username and password, or continue securely with Google.</p>
        <GoogleOAuthButton initialError={location.state?.authError || ""} />
        <div className="google-oauth-divider"><span>OR SIGN IN WITH EMAIL OR USERNAME</span></div>
        <form className="seller-login-form" onSubmit={handleLogin}>
          <div className="seller-field">
            <label htmlFor="loginIdentifier">Email or username</label>
            <input id="loginIdentifier" type="text" autoComplete="username" value={identifier} onChange={(event) => setIdentifier(event.target.value)} required />
          </div>
          <div className="seller-field">
            <label htmlFor="loginPassword">Password</label>
            <input id="loginPassword" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
          </div>
          {loginError && <p className="google-oauth-error" role="alert">{loginError}</p>}
          <button className="market-button market-button-primary seller-submit-button" type="submit" disabled={submitting} aria-busy={submitting}>
            {submitting ? "Signing in…" : "Log in"}
          </button>
          <p className="seller-form-footer">Forgot your password? <Link to="/forgot-password">Reset it</Link></p>
        </form>
        <div className="seller-login-actions">
          <Link className="market-button market-button-outline" to="/seller/register">Create an account <ArrowRight size={15} /></Link>
        </div>
        <a className="seller-login-contact" href="mailto:hello@techstudio.pk?subject=NexTech%20account%20access">Contact NexTech support</a>
      </div>
    </main>
  );
}
