// The app's settings live in app.json. This file adds the EAS project link only while
// deploying the website (npm run deploy:web).
//
// Why not keep the link in app.json: once a project ID is there, Expo Go keeps the app's
// files (downloaded scores, sign-in) in a different folder, so the library looks empty.
const EAS_PROJECT_ID = "ca1d498b-3c7c-41e6-bb76-5b432193ea34";

module.exports = ({ config }) =>
  process.env.STICKERSMASH_EAS_LINK === "1"
    ? {
        ...config,
        owner: "mlg_miles",
        extra: { ...config.extra, eas: { projectId: EAS_PROJECT_ID } },
      }
    : config;
