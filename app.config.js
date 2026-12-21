// The app's settings live in app.json. This file adds two things only when asked to:
//
// - STICKERSMASH_EAS_LINK=1: the EAS project link, for deploying the website (npm run deploy:web)
//   and publishing app updates (npm run publish:update).
// - STICKERSMASH_OTA=1: over-the-air updates. Set by the GitHub IPA build for the author's
//   repository, and by npm run publish:update. The app then downloads new JavaScript from
//   EAS Update by itself, without reinstalling.
//
// Why not keep the link in app.json: once a project ID is there, Expo Go keeps the app's
// files (downloaded scores, sign-in) in a different folder, so the library looks empty.
//
// Forks that host their own copy: set STICKERSMASH_EAS_PROJECT_ID to your own EAS project
// (and STICKERSMASH_EAS_OWNER to your Expo account), or leave STICKERSMASH_OTA unset so your
// builds never look for updates.
const EAS_PROJECT_ID = process.env.STICKERSMASH_EAS_PROJECT_ID || "ca1d498b-3c7c-41e6-bb76-5b432193ea34";
const EAS_OWNER = process.env.STICKERSMASH_EAS_OWNER || "mlg_miles";

/** Every app built from the same app.json version shares updates; a new version needs a new IPA. */
const UPDATE_CHANNEL = "production";

module.exports = ({ config }) => {
  const link = process.env.STICKERSMASH_EAS_LINK === "1";
  const ota = process.env.STICKERSMASH_OTA === "1";
  if (!link && !ota) return config;
  return {
    ...config,
    owner: EAS_OWNER,
    extra: { ...config.extra, eas: { projectId: EAS_PROJECT_ID } },
    ...(ota
      ? {
          runtimeVersion: { policy: "appVersion" },
          updates: {
            url: `https://u.expo.dev/${EAS_PROJECT_ID}`,
            requestHeaders: { "expo-channel-name": UPDATE_CHANNEL },
            checkAutomatically: "ON_LOAD",
            fallbackToCacheTimeout: 0,
          },
        }
      : {}),
  };
};

module.exports.UPDATE_CHANNEL = UPDATE_CHANNEL;
