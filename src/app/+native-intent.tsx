import { isIncomingPdf, queueIncomingPdf } from "@/lib/incoming-pdf";

/**
 * Runs for every link or file the system opens the app with. A PDF sent from another app is queued
 * for import (see IncomingPdfHandler) and the app just opens to the library; anything else is
 * routed as usual. Never throws: a crash here would stop the app from opening.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  try {
    if (isIncomingPdf(path)) {
      queueIncomingPdf(path);
      return "/";
    }
    return path;
  } catch {
    return "/";
  }
}
