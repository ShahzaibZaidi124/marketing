// The ONLY success shape returned to the browser.
//
// Access and refresh tokens are the minimum needed for supabase.auth.setSession().
// The resolved email, the user record and every Supabase key stay on the server, so
// no user's email address is ever exposed to the browser and no service-role
// credential can leak through the response.
export function toSessionResponseBody(tokens) {
  return {
    session: {
      access_token: typeof tokens?.access_token === "string" ? tokens.access_token : "",
      refresh_token: typeof tokens?.refresh_token === "string" ? tokens.refresh_token : "",
    },
  };
}
