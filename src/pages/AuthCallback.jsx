import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getConfirmationErrorMessage, getUserProfile, isConfirmationLinkFailure, readAuthCallbackParams } from "../lib/auth.js";
import { getSupabaseClient } from "../lib/supabase.js";

export default function AuthCallback() {
  const navigate = useNavigate();
  const [callbackParams] = useState(() => readAuthCallbackParams(window.location.href));
  const completion = useRef(null);

  useEffect(() => {
    let active = true;

    if (!completion.current) {
      completion.current = (async () => {
        if (callbackParams.error) {
          throw Object.assign(new Error(callbackParams.error), { code: callbackParams.errorCode });
        }

        const supabase = getSupabaseClient();
        if (callbackParams.code) {
          const { data, error } = await supabase.auth.exchangeCodeForSession(callbackParams.code);
          if (error) throw error;
          if (!data.session) throw new Error("Supabase exchanged the authorization code without returning a session.");
        }

        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;
        if (!data.session) throw new Error("Authentication returned no authorization code or active session. Please try again.");

        return data.session;
      })();
    }

    completion.current.then(async (session) => {
      if (!active) return;
      const metadata = session.user.user_metadata || {};
      const sellerDetails = metadata.seller_details || {};
      // The profile trigger owns username uniqueness: if the chosen name was taken
      // (or lost a concurrent signup race) it stores a suffixed one. Read the stored
      // value so the frontend shows the username the account actually owns.
      let username = metadata.username || "";
      if (callbackParams.returnTo === "/seller/profile") {
        try {
          const persistedProfile = await getUserProfile(session.user.id);
          if (persistedProfile?.username) username = persistedProfile.username;
        } catch {
          // Best effort: fall back to the metadata username if the profile is not readable yet.
        }
      }
      const sellerDraft = {
        fullName: metadata.full_name || "",
        username,
        email: session.user.email || "",
        about: sellerDetails.about || "",
        skills: Array.isArray(sellerDetails.skills) ? sellerDetails.skills : [],
        experience: sellerDetails.experience || "",
        portfolioUrl: sellerDetails.portfolioUrl || "",
      };
      navigate(callbackParams.returnTo, {
        replace: true,
        state: callbackParams.returnTo === "/seller/profile" ? { sellerDraft } : undefined,
      });
    }).catch((authError) => {
      if (!active) return;
      // An expired or invalid confirmation link belongs on the verification screen,
      // where the user can resend it; every other failure keeps the login route.
      if (isConfirmationLinkFailure(callbackParams)) {
        navigate("/verify-email", {
          replace: true,
          state: { error: getConfirmationErrorMessage(authError) },
        });
        return;
      }
      const message = authError instanceof Error
        ? authError.message
        : "Sign-in could not be completed. Please try again.";
      navigate("/seller/login", { replace: true, state: { authError: message } });
    });

    return () => {
      active = false;
    };
  }, [callbackParams, navigate]);

  return (
    <main className="market-section seller-page seller-login-page">
      <div className="seller-login-card" role="status" aria-live="polite">
        <span className="market-eyebrow">ACCOUNT SIGN-IN</span>
        <h1>Completing sign-in…</h1>
        <p>Verifying your NexTech session with Supabase.</p>
      </div>
    </main>
  );
}
