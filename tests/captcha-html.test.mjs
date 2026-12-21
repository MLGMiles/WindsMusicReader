import assert from "node:assert/strict";
import { test } from "node:test";

import { captchaHtml } from "../src/lib/captcha-html.ts";

test("the page loads the chosen provider's script and renders its widget", () => {
  const hcaptcha = captchaHtml("hcaptcha", "abc-123");
  assert.match(hcaptcha, /js\.hcaptcha\.com/);
  assert.match(hcaptcha, /hcaptcha\.render\("#box"/);
  const turnstile = captchaHtml("turnstile", "abc-123");
  assert.match(turnstile, /challenges\.cloudflare\.com\/turnstile/);
  assert.match(turnstile, /turnstile\.render\("#box"/);
});

test("a site key can't break out of the script", () => {
  const html = captchaHtml("hcaptcha", '"</script><script>alert(1)//');
  assert.ok(!html.includes("</script><script>alert(1)"));
  assert.match(html, /sitekey: "\\"\\u003c\/script>/);
});

test("the page reports the token to the app", () => {
  assert.match(captchaHtml("hcaptcha", "k"), /ReactNativeWebView\.postMessage/);
  assert.match(captchaHtml("hcaptcha", "k"), /send\(\{ token: token \}\)/);
});
