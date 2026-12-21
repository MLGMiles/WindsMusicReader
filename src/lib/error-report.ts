import Constants from "expo-constants";
import { Platform } from "react-native";

import { supabase } from "@/lib/supabase";

/**
 * Crash reports: when the app hits an error it sends a short report (message, technical details,
 * app version, system and version) to the app's own Supabase project (table error_reports in
 * supabase/setup.sql), where only the project owner can read it. No account, email, score title or
 * file is attached. The user can turn it off in Settings → About. No third-party service is used.
 */

let enabled = true;
let sent = 0;
const seen = new Set<string>();
/** At most this many reports per run of the app, so a loop of errors can't flood the server. */
const MAX_REPORTS = 5;

export function setErrorReporting(on: boolean) {
  enabled = on;
}

export function reportError(error: unknown, source = "app") {
  if (!enabled || !supabase || sent >= MAX_REPORTS) return;
  const message = String(error instanceof Error ? error.message : error).slice(0, 500);
  const stack = error instanceof Error ? (error.stack ?? "").slice(0, 4000) : "";
  const key = `${message}|${stack.slice(0, 200)}`;
  if (seen.has(key)) return;
  seen.add(key);
  sent++;
  supabase
    .from("error_reports")
    .insert({
      message,
      stack,
      source,
      app_version: Constants.expoConfig?.version ?? "",
      platform: Platform.OS,
      os_version: String(Platform.Version),
    })
    .then(
      ({ error: failure }) => {
        if (failure) console.warn("Sending the error report failed", failure.message);
      },
      () => {},
    );
}

type ErrorUtilsLike = {
  getGlobalHandler: () => (error: unknown, isFatal?: boolean) => void;
  setGlobalHandler: (handler: (error: unknown, isFatal?: boolean) => void) => void;
};

/** Reports errors nothing else caught (then lets React Native handle them as usual). */
export function installErrorReporting() {
  const utils = (globalThis as { ErrorUtils?: ErrorUtilsLike }).ErrorUtils;
  if (!utils) return;
  const previous = utils.getGlobalHandler();
  utils.setGlobalHandler((error, isFatal) => {
    reportError(error, isFatal ? "fatal" : "uncaught");
    previous(error, isFatal);
  });
}
