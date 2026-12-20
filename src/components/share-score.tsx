import { useState } from "react";
import { Alert } from "react-native";

import { exportScorePdf, sharePdf } from "@/lib/export-score";
import type { Score } from "@/lib/storage";

/** Share a score as a PDF: asks "With Markings" or "Original PDF", then opens the share sheet. */
export function useShareScore() {
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (score: Score, withMarkings: boolean) => {
    setBusy("Preparing the PDF…");
    try {
      const file = await exportScorePdf(score, withMarkings, (done, total) =>
        setBusy(total ? `Preparing page ${Math.min(done + 1, total)} of ${total}…` : "Preparing the PDF…"),
      );
      setBusy(null);
      await sharePdf(file);
    } catch (error) {
      setBusy(null);
      Alert.alert("Could not share the score", error instanceof Error ? error.message : String(error));
    }
  };

  const ask = (score: Score) =>
    Alert.alert(
      `Share “${score.title}”`,
      "With Markings saves every page as it looks in the app: your markings, page order and turns. Original PDF is the file as you added it.",
      [
        { text: "With Markings", onPress: () => void run(score, true) },
        { text: "Original PDF", onPress: () => void run(score, false) },
        { text: "Cancel", style: "cancel" },
      ],
    );

  return { ask, busy };
}
