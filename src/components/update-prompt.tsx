import * as Updates from "expo-updates";
import { useEffect, useRef } from "react";
import { Alert } from "react-native";

import { restartToUpdate, updatesEnabled } from "@/lib/app-update";

/**
 * When the app finishes downloading an update in the background (it checks on every launch),
 * offers to restart now. "Later" applies it the next time the app is opened.
 */
export function UpdatePrompt() {
  if (!updatesEnabled) return null;
  return <PendingUpdateAlert />;
}

function PendingUpdateAlert() {
  const { isUpdatePending } = Updates.useUpdates();
  const asked = useRef(false);
  useEffect(() => {
    if (!isUpdatePending || asked.current) return;
    asked.current = true;
    Alert.alert(
      "Update Ready",
      "A new version of Winds Music Reader has been downloaded. Restart now to use it? Otherwise it starts the next time you open the app.",
      [
        { text: "Later", style: "cancel" },
        {
          text: "Restart Now",
          onPress: () =>
            restartToUpdate().catch((error) =>
              Alert.alert("Couldn’t restart", String(error)),
            ),
        },
      ],
    );
  }, [isUpdatePending]);
  return null;
}
