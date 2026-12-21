/**
 * Whether the app offers "Create Account". Closed while the Supabase project is on the free
 * plan. To reopen: set this to true AND turn "Allow new users to sign up" back on in Supabase
 * (Authentication → Sign In / Providers). The Supabase switch is what actually blocks new
 * accounts; this only hides the button.
 */
export const SIGNUPS_OPEN = false;

export const SIGNUPS_CLOSED_MESSAGE =
  "New accounts are closed for now. If you already have an account, you can still sign in.";
