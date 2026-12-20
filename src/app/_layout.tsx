import { Stack } from "expo-router";
import { DarkTheme, DefaultTheme, ThemeProvider } from "expo-router/react-navigation";
import { useColorScheme } from "react-native";

import { ThumbnailGenerator } from "@/components/thumbnail-generator";
import { LibraryProvider } from "@/lib/library-context";
import { SyncProvider } from "@/lib/sync-context";

export default function RootLayout() {
  const colorScheme = useColorScheme();
  return (
    <ThemeProvider value={colorScheme === "dark" ? DarkTheme : DefaultTheme}>
      <LibraryProvider>
        <SyncProvider>
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen
              name="score/[id]"
              options={{ animation: "fade", gestureEnabled: false, orientation: "all" }}
            />
            <Stack.Screen
              name="add-scores/[id]"
              options={{ presentation: "modal", headerShown: true, title: "Add Scores" }}
            />
            <Stack.Screen
              name="settings"
              options={{ presentation: "modal", headerShown: true, title: "Settings" }}
            />
          </Stack>
          <ThumbnailGenerator />
        </SyncProvider>
      </LibraryProvider>
    </ThemeProvider>
  );
}
