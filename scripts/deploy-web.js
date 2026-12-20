// Builds the web version (including the /upload page) and puts it on EAS Hosting:
// https://mlg-miles-stickersmash.expo.app
const { execSync } = require("node:child_process");

const env = { ...process.env, STICKERSMASH_EAS_LINK: "1" };
const run = (command) => execSync(command, { stdio: "inherit", env });

run("npx expo export -p web");
run("npx --yes eas-cli@latest deploy --prod --non-interactive");
