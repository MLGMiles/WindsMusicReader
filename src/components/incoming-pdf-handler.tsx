import { router } from "expo-router";
import { useEffect, useEffectEvent } from "react";
import { Alert } from "react-native";

import { subscribeIncomingPdfs, takeIncomingPdfs } from "@/lib/incoming-pdf";
import { useLibrary } from "@/lib/library-context";

/** Imports PDFs opened from other apps (Files, Mail, Safari…) and offers to name them. */
export function IncomingPdfHandler() {
  const { loaded, addScoreFile } = useLibrary();

  const importQueued = useEffectEvent(async () => {
    if (!loaded) return;
    const files = takeIncomingPdfs();
    if (!files.length) return;
    const ids: string[] = [];
    for (const file of files) {
      try {
        ids.push(await addScoreFile(file.uri, file.name));
      } catch (error) {
        Alert.alert("Couldn’t import “" + file.name + "”", String(error));
      }
    }
    if (ids.length)
      router.push({ pathname: "/name-scores", params: { ids: ids.join(",") } });
  });

  useEffect(() => {
    importQueued();
    return subscribeIncomingPdfs(() => importQueued());
  }, [loaded]);

  return null;
}
