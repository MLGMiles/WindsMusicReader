import { Color, type ErrorBoundaryProps, Stack } from "expo-router";
import {
  DarkTheme,
  DefaultTheme,
  ThemeProvider,
} from "expo-router/react-navigation";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { useEffect } from "react";
import { Appearance, Platform, Pressable, Text, useColorScheme, View } from "react-native";

import { accentHex } from "@/lib/accent";
import { IncomingPdfHandler } from "@/components/incoming-pdf-handler";
import { UpdatePrompt } from "@/components/update-prompt";
import { ComputerUploadNamer } from "@/components/computer-upload-namer";
import { PdfCompressor } from "@/components/pdf-compressor";
import { ViewerJobs } from "@/components/viewer-jobs";
import { ThumbnailGenerator } from "@/components/thumbnail-generator";
import { TimerAlert } from "@/components/timer-alert";
import { installErrorReporting, reportError, setErrorReporting } from "@/lib/error-report";
import { LibraryProvider, useLibrary } from "@/lib/library-context";
import { scheduleReminder } from "@/lib/practice-reminder";
import { PracticeProvider } from "@/lib/practice-context";
import { ANIMATION_DURATIONS } from "@/lib/storage";
import { SyncProvider } from "@/lib/sync-context";
import { ToolsProvider } from "@/lib/tools-context";
import { useHydrated } from "@/lib/use-hydrated";
import { useSystemReduceMotion } from "@/lib/use-reduce-motion";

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
            <IncomingPdfHandler />
            <UpdatePrompt />
          </ToolsProvider>
        </PracticeProvider>
      </SyncProvider>
    </LibraryProvider>
  );
}

/** Shown instead of a blank screen when a screen crashes; the error is also reported. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => {
    reportError(error, "screen");
  }, [error]);
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 12 }}>
      <Text style={{ fontSize: 20, fontWeight: "600" }}>Something went wrong</Text>
      <Text style={{ fontSize: 14, textAlign: "center", opacity: 0.7 }}>
        {error.message}
      </Text>
      <Pressable
        onPress={retry}
        style={{ backgroundColor: "#007aff", borderRadius: 10, paddingVertical: 12, paddingHorizontal: 20 }}
      >
        <Text style={{ color: "#fff", fontSize: 16, fontWeight: "600" }}>Try Again</Text>
      </Pressable>
    </View>
  );
}

/** The screens, themed and animated according to the user's settings. */
function AppStack() {
  const { settings } = useLibrary();
  const { theme, animationSpeed, keepAwake, sendCrashReports } = settings;
  const systemReduceMotion = useSystemReduceMotion();
  const animations = settings.animations && !(settings.followReduceMotion && systemReduceMotion);
  const { practiceReminder, practiceReminderHour } = settings;

  // The daily practice reminder (Settings → Practice Log).
  useEffect(() => {
    scheduleReminder(practiceReminder, practiceReminderHour).catch((error) =>
      console.warn("Scheduling the practice reminder failed", error),
    );
  }, [practiceReminder, practiceReminderHour]);

  // Crash reports (Settings → About turns them off).
  useEffect(() => {
    installErrorReporting();
  }, []);
  useEffect(() => {
    setErrorReporting(sendCrashReports);
  }, [sendCrashReports]);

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

  const base = colorScheme === "dark" ? DarkTheme : DefaultTheme;
  const navTheme = {
    ...base,
    colors: {
      ...base.colors,
      primary: accentHex(settings.accentColor, colorScheme === "dark"),
    },
  };

  return (
    <ThemeProvider value={navTheme}>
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
          name="captcha"
          options={{
            presentation: "modal",
            headerShown: true,
            title: "Verify You’re Human",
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
