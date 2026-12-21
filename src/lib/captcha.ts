import { router } from "expo-router";

import type { CaptchaProvider } from "@/lib/captcha-html";

/**
 * CAPTCHA before signing in, creating an account or asking for a password-reset code, so bots
 * can't hammer the sign-up form. Turn it on by setting EXPO_PUBLIC_CAPTCHA_SITE_KEY (the public
 * site key from hCaptcha or Cloudflare Turnstile) when building the app, then enable the same
 * provider with its secret key in Supabase (see SYNC_SETUP.md). Without a site key the app
 * asks for nothing.
 */

export const captchaSiteKey = process.env.EXPO_PUBLIC_CAPTCHA_SITE_KEY?.trim() || undefined;
export const captchaProvider: CaptchaProvider =
  process.env.EXPO_PUBLIC_CAPTCHA_PROVIDER?.trim().toLowerCase() === "turnstile"
    ? "turnstile"
    : "hcaptcha";
/** The web address the in-app page pretends to be on; it must be allowed for your site key. */
export const captchaHost = process.env.EXPO_PUBLIC_CAPTCHA_HOST?.trim() || "localhost";
export const captchaEnabled = !!captchaSiteKey;

let pending: ((token: string | null) => void) | null = null;

/** Called by the CAPTCHA screen with the token, or null if it was closed without one. */
export function settleCaptcha(token: string | null) {
  const resolve = pending;
  pending = null;
  resolve?.(token);
}

/**
 * Shows the CAPTCHA and resolves with its token (undefined when CAPTCHA isn't turned on, so
 * nothing is shown), or null when the user closed it without solving it.
 */
export function getCaptchaToken(): Promise<string | null | undefined> {
  if (!captchaEnabled) return Promise.resolve(undefined);
  settleCaptcha(null);
  return new Promise((resolve) => {
    pending = resolve;
    router.push("/captcha");
  });
}
