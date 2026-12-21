import * as Updates from "expo-updates";
import { Platform } from "react-native";

/**
 * Over-the-air updates: new JavaScript (screens, fixes, features that don't need new native code)
 * downloaded from EAS Update, so the app updates without reinstalling the IPA. Only in release
 * builds made with updates turned on (see app.config.js); never in Expo Go, development or the web.
 */
export const updatesEnabled = Platform.OS !== "web" && Updates.isEnabled;

export type UpdateCheck = "disabled" | "none" | "ready";

/** Looks for a newer update and downloads it. "ready" means a restart will apply it. */
export async function checkAndDownloadUpdate(): Promise<UpdateCheck> {
  if (!updatesEnabled) return "disabled";
  const check = await Updates.checkForUpdateAsync();
  if (!check.isAvailable) return "none";
  const result = await Updates.fetchUpdateAsync();
  return result.isNew ? "ready" : "none";
}

/** Restarts the app on the downloaded update. */
export function restartToUpdate() {
  return Updates.reloadAsync();
}

/** "Built-in" or the date of the update the app is running. */
export function runningUpdateLabel() {
  if (!updatesEnabled) return "Not available in this build";
  if (Updates.isEmbeddedLaunch || !Updates.createdAt) return "Built-in (no updates yet)";
  return Updates.createdAt.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
