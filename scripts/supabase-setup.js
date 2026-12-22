#!/usr/bin/env node
/**
 * Does the Supabase steps in SYNC_SETUP.md for you, through the Supabase Management API:
 *   1. runs supabase/setup.sql (safe to repeat);
 *   2. opens or closes sign-ups to match SIGNUPS_OPEN in src/lib/signups.ts;
 *   3. sets the Reset Password email to send the 6-digit code;
 *   4. optional, from .env.local:
 *        SUPABASE_SKIP_EMAIL_CONFIRM=1            sign in without a confirmation email
 *        SUPABASE_CAPTCHA_SECRET=...              turn on the CAPTCHA (needs EXPO_PUBLIC_CAPTCHA_SITE_KEY
 *                                                 too, or the app couldn't sign in)
 *        SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_ADMIN_EMAIL, SMTP_SENDER_NAME
 *
 * Needs SUPABASE_ACCESS_TOKEN (supabase.com → Account → Access Tokens) and
 * EXPO_PUBLIC_SUPABASE_URL in .env.local. Never prints secrets.
 *
 *   npm run supabase:setup             apply everything
 *   npm run supabase:setup -- --dry-run   show what would change, change nothing
 */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const dryRun = process.argv.includes("--dry-run");

function fail(message) {
  console.error(`\n✗ ${message}\n`);
  process.exit(1);
}

// .env.local first, the real environment wins.
const env = {};
const envPath = path.join(root, ".env.local");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, "$2");
  }
}
Object.assign(env, process.env);

const token = env.SUPABASE_ACCESS_TOKEN;
if (!token) fail("SUPABASE_ACCESS_TOKEN is missing. Add it to .env.local.");
const ref = (env.EXPO_PUBLIC_SUPABASE_URL || "").match(/^https:\/\/([a-z0-9]+)\.supabase\.co/)?.[1];
if (!ref) fail("EXPO_PUBLIC_SUPABASE_URL is missing or isn't a https://<project>.supabase.co address.");

const signupsSource = fs.readFileSync(path.join(root, "src/lib/signups.ts"), "utf8");
const signupsOpen = signupsSource.match(/SIGNUPS_OPEN\s*=\s*(true|false)/)?.[1];
if (!signupsOpen) fail("Couldn't read SIGNUPS_OPEN from src/lib/signups.ts.");

async function api(method, route, body) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${ref}${route}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) {
    const hint =
      res.status === 401 ? " The access token is wrong or was revoked." :
      res.status === 403 || res.status === 404 ? " The token's account can't see this project." : "";
    fail(`Supabase said ${res.status} for ${method} ${route}.${hint}\n${text.slice(0, 500)}`);
  }
  return text ? JSON.parse(text) : {};
}

// What the auth settings should be. Only keys listed here are changed.
const auth = {
  disable_signup: signupsOpen !== "true",
};
// Supabase only allows template changes with your own SMTP sender (free plan).
const RESET_EMAIL = {
  mailer_subjects_recovery: "Your Winds Music Reader code",
  mailer_templates_recovery_content:
    "<h2>Reset your password</h2>\n<p>Your Winds Music Reader code is: <strong>{{ .Token }}</strong></p>",
};
if (env.SUPABASE_SKIP_EMAIL_CONFIRM === "1") auth.mailer_autoconfirm = true;
if (env.SUPABASE_CAPTCHA_SECRET) {
  if (!env.EXPO_PUBLIC_CAPTCHA_SITE_KEY) {
    fail("SUPABASE_CAPTCHA_SECRET is set but EXPO_PUBLIC_CAPTCHA_SITE_KEY isn't. Turning the CAPTCHA on\n" +
      "without the app knowing the site key would stop everyone signing in.");
  }
  auth.security_captcha_enabled = true;
  auth.security_captcha_provider = env.EXPO_PUBLIC_CAPTCHA_PROVIDER === "turnstile" ? "turnstile" : "hcaptcha";
  auth.security_captcha_secret = env.SUPABASE_CAPTCHA_SECRET;
}
if (env.SMTP_HOST) {
  for (const k of ["SMTP_PORT", "SMTP_USER", "SMTP_PASS", "SMTP_ADMIN_EMAIL"]) {
    if (!env[k]) fail(`SMTP_HOST is set but ${k} isn't.`);
  }
  Object.assign(auth, {
    smtp_host: env.SMTP_HOST,
    smtp_port: String(env.SMTP_PORT),
    smtp_user: env.SMTP_USER,
    smtp_pass: env.SMTP_PASS,
    smtp_admin_email: env.SMTP_ADMIN_EMAIL,
    smtp_sender_name: env.SMTP_SENDER_NAME || "Winds Music Reader",
  });
}

const SECRET = /secret|pass/;
const show = (k, v) => (SECRET.test(k) ? "(hidden)" : JSON.stringify(v));

(async () => {
  console.log(`Supabase project: ${ref}${dryRun ? "  (dry run, nothing will change)" : ""}\n`);

  const current = await api("GET", "/config/auth");
  const canEditEmails = Boolean(env.SMTP_HOST || current.smtp_host);
  if (canEditEmails) Object.assign(auth, RESET_EMAIL);
  const changes = Object.entries(auth).filter(([k, v]) => current[k] !== v);

  console.log("1. Database: run supabase/setup.sql");
  const sql = fs.readFileSync(path.join(root, "supabase/setup.sql"), "utf8");
  if (!dryRun) {
    await api("POST", "/database/query", { query: sql });
    console.log("   ✓ done");
  }

  console.log(`2. Auth settings: ${changes.length ? `${changes.length} to change` : "already up to date"}`);
  for (const [k, v] of changes) {
    const before = SECRET.test(k) ? "" : `${show(k, current[k])} → `;
    console.log(`   ${k}: ${before}${show(k, v)}`);
  }
  if (changes.length && !dryRun) {
    await api("PATCH", "/config/auth", Object.fromEntries(changes));
    console.log("   ✓ done");
  }

  console.log(`\nSign-ups are ${auth.disable_signup ? "CLOSED" : "OPEN"} (SIGNUPS_OPEN in src/lib/signups.ts).`);
  if (!auth.security_captcha_enabled && !current.security_captcha_enabled) {
    console.log("CAPTCHA is off. To turn it on, see \"CAPTCHA\" in SYNC_SETUP.md.");
  }
  if (!canEditEmails) {
    console.log(
      "! Password reset email NOT set: Supabase needs your own SMTP sender for that. Until then\n" +
        "  \"Forgot Password?\" in the app won't work. Add SMTP_* to .env.local (see the top of this script).",
    );
  }
})().catch((e) => fail(e.message));
