import { Redirect } from "expo-router";
import { NativeTabs } from "expo-router/unstable-native-tabs";
import { Platform } from "react-native";

import { useLibrary } from "@/lib/library-context";

/** In a browser the app's home is the website (sign in, scores, setlists, practice log). */
export default function TabsLayout() {
  if (Platform.OS === "web") return <Redirect href="/library" />;
  return <NativeTabsLayout />;
}

function NativeTabsLayout() {
  const library = useLibrary();
  return (
    <NativeTabs>
      <NativeTabs.Trigger name="(library)">
        <NativeTabs.Trigger.Icon
          sf={{ default: "music.note.list", selected: "music.note.list" }}
          md="library_music"
        />
        <NativeTabs.Trigger.Label>Library</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      {/* Only shown once there is a setlist (make one from a score's menu: Add to Setlist → New Setlist). */}
      <NativeTabs.Trigger
        name="setlists"
        hidden={library.loaded && library.setlists.length === 0}
      >
        <NativeTabs.Trigger.Icon
          sf={{ default: "list.number", selected: "list.number" }}
          md="queue_music"
        />
        <NativeTabs.Trigger.Label>Setlists</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="practice">
        <NativeTabs.Trigger.Icon
          sf={{ default: "calendar", selected: "calendar" }}
          md="calendar_month"
        />
        <NativeTabs.Trigger.Label>Practice Log</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
