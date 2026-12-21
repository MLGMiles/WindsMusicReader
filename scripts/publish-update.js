// Sends an over-the-air update to every installed copy of the current release, so people get
// the newest JavaScript without reinstalling:  npm run publish:update -- "What changed"
//
// Only for JavaScript changes. If anything native changed since the release (a new package,
// app.json settings, plugins), make a new release instead: an update would crash older installs.
// Updates reach only installs of the same app.json version (runtime version "appVersion").
const { execSync } = require("node:child_process");
const fs = require("node:fs");

const args = process.argv.slice(2);
const noCaptcha = args.includes("--no-captcha");
const message = args.filter((a) => !a.startsWith("--")).join(" ").trim();
const fail = (text) => {
  console.error(`\n${text}\n`);
  process.exit(1);
};

if (!message) fail('Add a short description: npm run publish:update -- "Fix page turns"');

const git = (command) => execSync(`git ${command}`, { encoding: "utf8" }).trim();
const version = require("../app.json").expo.version;
const tag = `v${version}`;

// 1. Publish only committed code, so the update matches what's on GitHub.
const dirty = git("status --porcelain")
  .split("\n")
  .filter((line) => line && !line.startsWith("??"));
if (dirty.length) fail(`Commit your changes first:\n${dirty.join("\n")}`);

// 2. The release this update is for must exist, and nothing native may have changed since.
try {
  git(`rev-parse --verify --quiet ${tag}`);
} catch {
  fail(`There is no ${tag} release tag yet. Make the release first; updates are for installed releases.`);
}
const nativeFiles = ["app.json", "app.config.js", "package.json", "package-lock.json", "plugins"];
const changed = git(`diff --name-only ${tag} HEAD -- ${nativeFiles.join(" ")}`);
if (changed)
  fail(
    `These files changed since ${tag}, which can change native code:\n${changed}\n\n` +
      "An update could crash installs of the current release. Make a new release instead.",
  );

// 3. The update is built here, so it must get the same public settings as the GitHub build.
const envFile = fs.existsSync(".env.local") ? fs.readFileSync(".env.local", "utf8") : "";
const has = (name) => !!process.env[name] || new RegExp(`^${name}=.+`, "m").test(envFile);
for (const name of ["EXPO_PUBLIC_SUPABASE_URL", "EXPO_PUBLIC_SUPABASE_KEY"])
  if (!has(name)) fail(`${name} is missing. Add it to .env.local (the same value as the GitHub secret).`);
if (!has("EXPO_PUBLIC_CAPTCHA_SITE_KEY") && !noCaptcha)
  fail(
    "EXPO_PUBLIC_CAPTCHA_SITE_KEY isn't set. If your GitHub builds use a CAPTCHA, add the same\n" +
      "EXPO_PUBLIC_CAPTCHA_* lines to .env.local, or the update would turn it off.\n" +
      "If you don't use a CAPTCHA, run again with --no-captcha.",
  );

// 4. Publish to the channel the release builds listen to.
const env = { ...process.env, STICKERSMASH_EAS_LINK: "1", STICKERSMASH_OTA: "1" };
const { UPDATE_CHANNEL } = require("../app.config.js");
const eas = (command, options = {}) =>
  execSync(`npx --yes eas-cli@latest ${command}`, { stdio: "inherit", env, ...options });

try {
  // Makes the channel (and its branch) the first time; afterwards it already exists.
  eas(`channel:create ${UPDATE_CHANNEL} --non-interactive`, { stdio: "ignore" });
} catch {}
eas(
  `update --channel ${UPDATE_CHANNEL} --platform ios --non-interactive --message ${JSON.stringify(
    `${message} (for ${tag})`,
  )}`,
);
console.log(`\nPublished. Installs of ${version} download it the next time they open the app.`);
