/**
 * The small page shown inside the app's web view for the CAPTCHA (hCaptcha or Cloudflare
 * Turnstile). It posts {token}, {expired} or {error} back to the app. No imports, so it can be
 * tested on its own.
 */

export type CaptchaProvider = "hcaptcha" | "turnstile";

export const CAPTCHA_SCRIPTS: Record<CaptchaProvider, string> = {
  hcaptcha: "https://js.hcaptcha.com/1/api.js?render=explicit&onload=initCaptcha",
  turnstile: "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=initCaptcha",
};

/** JSON that is safe inside a <script> tag. */
const safeJson = (value: string) =>
  JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028|\u2029/g, "");

export function captchaHtml(provider: CaptchaProvider, siteKey: string, dark = false) {
  const widget = provider === "turnstile" ? "turnstile" : "hcaptcha";
  const theme = dark ? "dark" : "light";
  return `<!doctype html>
<html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  html, body { margin: 0; height: 100%; background: ${dark ? "#000" : "#f2f2f7"}; }
  body { display: flex; align-items: center; justify-content: center; }
</style>
<script>
  function send(message) { window.ReactNativeWebView.postMessage(JSON.stringify(message)); }
  function initCaptcha() {
    try {
      ${widget}.render("#box", {
        sitekey: ${safeJson(siteKey)},
        theme: "${theme}",
        callback: function (token) { send({ token: token }); },
        "expired-callback": function () { send({ expired: true }); },
        "error-callback": function (error) { send({ error: String(error || "error") }); }
      });
    } catch (error) { send({ error: String(error) }); }
  }
</script>
<script src="${CAPTCHA_SCRIPTS[provider]}" async defer></script>
</head>
<body><div id="box"></div></body>
</html>`;
}
