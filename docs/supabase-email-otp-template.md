# NexTech signup email — 6-digit OTP template

This documents the **manual** Supabase changes required to switch the signup email from
a confirmation link (`{{ .ConfirmationURL }}`) to a **6-digit verification code**
(`{{ .Token }}`). NexTech code cannot change your Supabase project for you — apply the
steps below in the Supabase Dashboard yourself.

The frontend already supports the code flow:

- Signup still uses `supabase.auth.signUp()` (unchanged).
- The verification screen calls `supabase.auth.verifyOtp({ email, token, type: "signup" })`.
- "Resend Code" calls `supabase.auth.resend({ type: "signup", email })`.

For `verifyOtp({ type: "signup" })` to work, the **Confirm signup** email must contain the
raw `{{ .Token }}` code, otherwise the user never receives a code to type.

---

## 1. Exact template text

Open **Authentication → Emails → Templates**, select the **Confirm signup** template, and
replace the Subject and Message with the values below.

### Subject

```
Confirm your NexTech email
```

### Message (HTML)

```html
<h2>Confirm your email</h2>
<p>Enter this 6-digit code to verify your NexTech email address:</p>
<p style="font-size: 28px; font-weight: bold; letter-spacing: 6px;">{{ .Token }}</p>
<p>Type the code into the <strong>Verification code</strong> field on the NexTech
“Verify your email” page. The code expires in 1 hour.</p>
<p>If you did not create a NexTech account, you can ignore this email.</p>
```

> `{{ .Token }}` is the 6-digit code. `{{ .ConfirmationURL }}` is the clickable link and is
> **not** needed for the code flow — do not rely on it here.

---

## 2. Supabase Dashboard instructions (step by step)

1. Sign in to <https://supabase.com/dashboard> and open the **NexTech** project.
2. Go to **Authentication → Providers → Email**.
   - Ensure **Confirm email** is **enabled** (this is what makes signup send a verification
     email and withhold a session until the account is confirmed).
   - Confirm **Email OTP Length** is `6`.
   - Confirm **Email OTP Expiration** is a reasonable window (default `3600` seconds = 1 hour).
3. Go to **Authentication → Emails → Templates**.
4. Select the **Confirm signup** template.
5. Set the **Subject** to `Confirm your NexTech email`.
6. Paste the HTML from §1 into the **Message** body.
7. Click **Save**.
8. (Optional) Keep the **Magic Link / Reset Password** templates as they are — the OTP change
   applies only to signup confirmation. **Reset Password** and Google OAuth keep their
   link-based flows.

### Do not change

- The **Reset Password** template (password reset still uses the PKCE link through
  `/auth/callback`).
- The **Google** provider settings.
- Any database schema, RLS policy, trigger, or migration.

---

## 3. Manual verification checklist

After saving the template, create a brand-new seller account with email + password and:

1. The verify screen shows the registered email, a **Verification code** field, a
   **Verify Email** button, and a **Resend Code** button.
2. The email contains a 6-digit code (not only a link).
3. Entering the correct code signs the user in and continues to `/seller/profile`.
4. Entering a wrong code shows the invalid/expired message.
5. Requesting a new code is blocked for 60 seconds, then works again.

If step 2 still shows only a link, the **Confirm signup** template was not saved, or the
wrong template was edited.
