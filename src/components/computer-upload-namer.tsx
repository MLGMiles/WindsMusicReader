import { router, usePathname } from "expo-router";
import { useEffect, useRef } from "react";

import { useLibrary } from "@/lib/library-context";

/** Screens where it's fine to open the naming sheet (not over a score or another sheet). */
const CALM_SCREENS = new Set(["/", "/practice", "/setlists"]);

/**
 * When scores uploaded from a computer arrive through sync, asks for their names: the same
 * screen as after adding scores on the device, with a name suggested from each score.
 * Scores synced from other devices don't ask.
 */
export function ComputerUploadNamer() {
  const library = useLibrary();
  const pathname = usePathname();
  const waiting = library.scores
    .filter((s) => s.fromComputer && s.needsName)
    .map((s) => s.id)
    .join(",");
  const shownFor = useRef("");

  useEffect(() => {
    if (!waiting || waiting === shownFor.current) return;
    if (!CALM_SCREENS.has(pathname)) return; // wait until back in the library
    shownFor.current = waiting;
    router.push({ pathname: "/name-scores", params: { ids: waiting } });
  }, [waiting, pathname]);

  return null;
}
