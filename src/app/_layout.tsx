import { Color, Stack } from "expo-router";
import {
  DarkTheme,
  DefaultTheme,
  ThemeProvider,
} from "expo-router/react-navigation";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { useEffect } from "react";
import { Appearance, Platform, useColorScheme } from "react-native";

import { ComputerUploadNamer } from "@/components/computer-upload-namer";
import { PdfCompressor } from "@/components/pdf-compressor";
import { ViewerJobs } from "@/components/viewer-jobs";
import { ThumbnailGenerator } from "@/components/thumbnail-generator";
import { TimerAlert } from "@/components/timer-alert";
import { LibraryProvider, useLibrary } from "@/lib/library-context";
import { PracticeProvider } from "@/lib/practice-context";
import { ANIMATION_DURATIONS } from "@/lib/storage";
import { SyncProvider } from "@/lib/sync-context";
import { ToolsProvider } from "@/lib/tools-context";
import { useHydrated } from "@/lib/use-hydrated";

export default function RootLayout() {
  return (
    <LibraryProvider>
      <SyncProvider>
        <PracticeProvider>
          <ToolsProvider>
            <AppStack />
            <ThumbnailGenerator />
            <PdfCompressor />
            <ViewerJobs />
            <TimerAlert />
            <ComputerUploadNamer />
          </ToolsProvider>
        </PracticeProvider>
      </SyncProvider>
    </LibraryProvider>
  );
}

/** The screens, themed and animated according to the user's settings. */
function AppStack() {
  const { settings } = useLibrary();
  const { theme, animations, animationSpeed, keepAwake } = settings;

  // "Always" keeps the screen on everywhere in the app ("While Reading" is handled by the reader).
  useEffect(() => {
    if (keepAwake !== "always") return;
    activateKeepAwakeAsync("app").catch(() => {});
    return () => {
      deactivateKeepAwake("app").catch(() => {});
    };
  }, [keepAwake]);

  // Light / Dark / Match System for the whole app, native controls included.
  useEffect(() => {
    if (
      Platform.OS === "web" ||
      typeof Appearance.setColorScheme !== "function"
    )
      return;
    Appearance.setColorScheme(theme === "system" ? "unspecified" : theme);
  }, [theme]);

  const systemScheme = useColorScheme();
  const hydrated = useHydrated();
  // The web server renders in light mode; switch to dark only after the page has loaded.
  const colorScheme = !hydrated
    ? "light"
    : theme === "system"
      ? systemScheme
      : theme;

  // Opening a score slides it up; going back slides it down (like the swipe-down gesture).
  const scoreAnimation = animations
    ? ({
        animation: "slide_from_bottom",
        animationDuration: ANIMATION_DURATIONS[animationSpeed].screen,
      } as const)
    : ({ animation: "none" } as const);

  return (
    <ThemeProvider value={colorScheme === "dark" ? DarkTheme : DefaultTheme}>
      <Stack
        screenOptions={{
          headerShown: false,
          ...(animations ? {} : { animation: "none" }),
        }}
      >
        <Stack.Screen name="(tabs)" />
        <Stack.Screen
          name="score/[id]"
          options={{
            ...scoreAnimation,
            gestureEnabled: false,
            orientation: "all",
          }}
        />
        <Stack.Screen
          name="add-scores/[id]"
          options={{
            presentation: "modal",
            headerShown: true,
            title: "Add Scores",
          }}
        />
        <Stack.Screen
          name="edit-score/[id]"
          options={{
            presentation: "modal",
            headerShown: true,
            title: "Edit Score",
            contentStyle: {
              backgroundColor: Color.ios.systemGroupedBackground,
            },
          }}
        />
        <Stack.Screen
          name="name-scores"
          options={{
            presentation: "modal",
            headerShown: true,
            title: "Name Scores",
            gestureEnabled: false,
            contentStyle: {
              backgroundColor: Color.ios.systemGroupedBackground,
            },
          }}
        />
        <Stack.Screen
          name="choose-scores-to-name"
          options={{
            presentation: "modal",
            headerShown: true,
            title: "Rename Scores",
            contentStyle: {
              backgroundColor: Color.ios.systemGroupedBackground,
            },
          }}
        />
        <Stack.Screen
          name="edit-pages/[id]"
          options={{
            presentation: "fullScreenModal",
            headerShown: true,
            title: "Edit Pages",
            contentStyle: {
              backgroundColor: Color.ios.systemGroupedBackground,
            },
          }}
        />
        <Stack.Screen
          name="shortcuts"
          options={{
            presentation: "modal",
            headerShown: true,
            title: "Shortcuts",
            contentStyle: {
              backgroundColor: Color.ios.systemGroupedBackground,
            },
          }}
        />
        <Stack.Screen
          name="scan"
          options={{
            presentation: "fullScreenModal",
            headerShown: true,
            title: "Scan Music",
          }}
        />
        <Stack.Screen
          name="arrange-settings"
          options={{
            presentation: "modal",
            headerShown: true,
            title: "Reorder Settings",
            contentStyle: {
              backgroundColor: Color.ios.systemGroupedBackground,
            },
          }}
        />
        <Stack.Screen
          name="tempo-markings"
          options={{
            presentation: "modal",
            headerShown: true,
            title: "Tempo Markings",
            contentStyle: {
              backgroundColor: Color.ios.systemGroupedBackground,
            },
          }}
        />
        <Stack.Screen
          name="practice-day/[date]"
          options={{
            presentation: "formSheet",
            headerShown: true,
            title: "",
            sheetAllowedDetents: [0.6, 1],
            sheetGrabberVisible: true,
            contentStyle: {
              backgroundColor: Color.ios.systemGroupedBackground,
            },
          }}
        />
        <Stack.Screen
          name="legal"
          options={{
            presentation: "modal",
            headerShown: true,
            title: "Legal & Privacy",
          }}
        />
        <Stack.Screen
          name="settings"
          options={{
            presentation: "modal",
            headerShown: true,
            title: "Settings",
          }}
        />
      </Stack>
    </ThemeProvider>
  );
}
