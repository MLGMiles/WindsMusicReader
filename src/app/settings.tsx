import {
  Button,
  FieldGroup,
  Host,
  Picker,
  RNHostView,
  Row,
  Slider,
  Spacer,
  Switch,
  Text,
  TextInput,
} from "@expo/ui";
import * as DocumentPicker from "expo-document-picker";
import * as Clipboard from "expo-clipboard";
import Constants from "expo-constants";
import * as Device from "expo-device";
import { Color, router, Stack } from "expo-router";
import { useEffect, useRef, useState } from "react";
import * as Sharing from "expo-sharing";
import { Alert, Platform } from "react-native";

import { SyncProgressBar } from "@/components/sync-progress";
import {
  TIMER_ALERT_LABELS,
  TUNER_KEY_INSTRUMENTS,
  TUNER_KEY_MENU,
} from "@/components/tool-panels";
import { makeBackup, readBackup } from "@/lib/backup";
import { getCaptchaToken } from "@/lib/captcha";
import { ACCENTS, type AccentColor } from "@/lib/accent";
import {
  checkAndDownloadUpdate,
  restartToUpdate,
  runningUpdateLabel,
  updatesEnabled,
} from "@/lib/app-update";
import { COPYRIGHT_NOTICE } from "@/lib/legal";
import { usePractice } from "@/lib/practice-context";
import { ensureReminderPermission, hourLabel } from "@/lib/practice-reminder";
import { deleteAllRecordings, loadRecordings, recordingFile } from "@/lib/recordings";
import { BUILT_IN_SOUNDS } from "@/lib/storage";
import { MAX_SOUND_SECONDS, useTools } from "@/lib/tools-context";
import { useLibrary } from "@/lib/library-context";
import type {
  AnimationSpeed,
  FrameRate,
  KeepAwake,
  MetronomeControl,
  PageFit,
  PageLayout,
  PedalKeys,
  ReaderMode,
  ThemeSetting,
  ThumbnailSize,
  TimerAlert,
  SettingsSectionId,
  TunerKey,
} from "@/lib/storage";
import { SIGNUPS_CLOSED_MESSAGE, SIGNUPS_OPEN } from "@/lib/signups";
import { retryLargeFiles } from "@/lib/sync";
import { useSync } from "@/lib/sync-context";

const SECONDARY = { fontSize: 13, color: Color.ios.secondaryLabel };

/** "iPad", "iPhone", or a general name on other platforms. */
function deviceKind() {
  if (Platform.OS === "ios") return Platform.isPad ? "iPad" : "iPhone";
  if (Platform.OS === "web") return "Web";
  return Device.deviceType === Device.DeviceType.TABLET ? "Tablet" : "Phone";
}

export default function SettingsScreen() {
  const library = useLibrary();

  return (
    <>
      <Host style={{ flex: 1 }}>
        <FieldGroup>
          {library.settings.settingsOrder.map((id) => {
            const Section = SECTIONS[id];
            return <Section key={id} />;
          })}
        </FieldGroup>
      </Host>
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          icon="arrow.up.arrow.down"
          onPress={() => router.push("/arrange-settings")}
          accessibilityLabel="Reorder settings sections"
        >
          Reorder
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button variant="done" onPress={() => router.back()}>
          Done
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
    </>
  );
}

function LibrarySection() {
  const library = useLibrary();
  return (
    <FieldGroup.Section title="Library">
      <Row alignment="center">
        <Text>Thumbnail Size</Text>
        <Spacer />
        <Picker
          selectedValue={library.settings.thumbnailSize}
          onValueChange={(value: ThumbnailSize) =>
            library.updateSettings({ thumbnailSize: value })
          }
          appearance="menu"
          accessibilityLabel="Thumbnail size"
        >
          <Picker.Item label="Small" value="small" />
          <Picker.Item label="Medium" value="medium" />
          <Picker.Item label="Large" value="large" />
        </Picker>
      </Row>
      <Button
        label="Rename Scores…"
        onPress={() => router.push("/choose-scores-to-name")}
      />
      <Text textStyle={SECONDARY}>
        Choose scores and get the same naming choices you get when adding
        them: a name found in the score, or your own.
      </Text>
    </FieldGroup.Section>
  );
}

/** Over-the-air updates: shows which update is running and checks for a newer one. */
function AppUpdateRows() {
  const [checking, setChecking] = useState(false);
  const check = async () => {
    setChecking(true);
    try {
      const result = await checkAndDownloadUpdate();
      if (result === "ready")
        Alert.alert("Update Downloaded", "Restart now to use the new version?", [
          { text: "Later", style: "cancel" },
          {
            text: "Restart Now",
            onPress: () =>
              restartToUpdate().catch((error) => Alert.alert("Couldn’t restart", String(error))),
          },
        ]);
      else Alert.alert("You’re Up to Date", "This is the newest version for this install.");
    } catch (error) {
      Alert.alert(
        "Couldn’t check for updates",
        `Check your internet connection and try again.\n\n${String(error)}`,
      );
    } finally {
      setChecking(false);
    }
  };
  return (
    <>
      <Row>
        <Text>Update</Text>
        <Spacer />
        <Text textStyle={{ color: Color.ios.secondaryLabel }}>{runningUpdateLabel()}</Text>
      </Row>
      {updatesEnabled ? (
        <Button
          label={checking ? "Checking…" : "Check for Updates"}
          onPress={checking ? undefined : check}
        />
      ) : null}
      <Text textStyle={SECONDARY}>
        {updatesEnabled
          ? "The app looks for updates each time it opens and installs them without reinstalling. Some bigger updates still need a new download from the releases page."
          : "This build can’t update itself. Install a newer release from the releases page to get automatic updates."}
      </Text>
    </>
  );
}

function AboutSection() {
  const library = useLibrary();
  return (
    <FieldGroup.Section title="About">
      <Row>
        <Text>Version</Text>
        <Spacer />
        <Text textStyle={{ color: Color.ios.secondaryLabel }}>
          {`${Constants.expoConfig?.version ?? "1.0.0"} (${deviceKind()})`}
        </Text>
      </Row>
      <Row>
        <Text>Device</Text>
        <Spacer />
        <Text textStyle={{ color: Color.ios.secondaryLabel }}>
          {Device.modelName ?? deviceKind()}
        </Text>
      </Row>
      <Row>
        <Text>Scores</Text>
        <Spacer />
        <Text textStyle={{ color: Color.ios.secondaryLabel }}>
          {String(library.scores.length)}
        </Text>
      </Row>
      <Switch
        label="Send Crash Reports"
        value={library.settings.sendCrashReports}
        onValueChange={(value) => library.updateSettings({ sendCrashReports: value })}
      />
      <Text textStyle={SECONDARY}>
        When the app hits an error it sends a short report (the error, app version and device
        type). No scores, titles or account details are attached.
      </Text>
      <AppUpdateRows />
      <Button label="Legal, Copyright & Privacy" onPress={() => router.push("/legal")} />
      <Text textStyle={SECONDARY}>
        Only add and share sheet music you have the right to use. Don’t use this app for pirated or
        illegally obtained music; you are responsible for your files and the developer is not.
      </Text>
    </FieldGroup.Section>
  );
}

function ReadingSection() {
  const library = useLibrary();
  const {
    readerMode,
    pageFit,
    pageLayout,
    darkPages,
    halfPageTurns,
    halfPageSwapSwipes,
  } =
    library.settings;
  const halfAvailable = readerMode === "paged" && pageFit === "page";
  const paged = readerMode === "paged";

  return (
    <FieldGroup.Section title="Reading">
      <Row alignment="center">
        <Text>Page Turning</Text>
        <Spacer />
        <Picker
          selectedValue={readerMode}
          onValueChange={(value: ReaderMode) =>
            library.updateSettings({ readerMode: value })
          }
          appearance="menu"
          accessibilityLabel="Page turning"
        >
          <Picker.Item label="Page by Page" value="paged" />
          <Picker.Item label="Continuous Scroll" value="scroll" />
        </Picker>
      </Row>
      {paged ? (
        <Row alignment="center">
          <Text>Page Size</Text>
          <Spacer />
          <Picker
            selectedValue={pageFit}
            onValueChange={(value: PageFit) =>
              library.updateSettings({ pageFit: value })
            }
            appearance="menu"
            accessibilityLabel="Page size"
          >
            <Picker.Item label="Fit Whole Page" value="page" />
            <Picker.Item label="Fit Width" value="width" />
          </Picker>
        </Row>
      ) : null}
      {paged ? (
        <Row alignment="center">
          <Text>Two Pages Side by Side</Text>
          <Spacer />
          <Picker
            selectedValue={pageLayout}
            onValueChange={(value: PageLayout) =>
              library.updateSettings({ pageLayout: value })
            }
            appearance="menu"
            accessibilityLabel="Two pages side by side"
          >
            <Picker.Item label="Automatic" value="auto" />
            <Picker.Item label="In Landscape" value="double" />
            <Picker.Item label="Never" value="single" />
          </Picker>
        </Row>
      ) : null}
      {halfAvailable ? (
        <Switch
          label="Half-Page Turns"
          value={halfPageTurns}
          onValueChange={(value) =>
            library.updateSettings({ halfPageTurns: value })
          }
        />
      ) : null}
      {halfAvailable && halfPageTurns ? (
        <>
          <Switch
            label="Swipe Right to Go Forward"
            value={halfPageSwapSwipes}
            onValueChange={(value) =>
              library.updateSettings({ halfPageSwapSwipes: value })
            }
          />
          <Text textStyle={SECONDARY}>
            {"Half-page turns: tapping the right side turns half a page — the top half of the screen shows the top of the next page while the bottom half still shows the end of this one (a blue line marks where they meet), so you can read ahead without a sudden jump. Tap again to show the next page whole. Tapping the left side steps back the same way. Swipes always turn whole pages. " +
              (halfPageSwapSwipes
                ? "With Swipe Right to Go Forward on, swipe right to go one full page forward and swipe left to go one full page back (the left and right swipe shortcuts swap places). Turn it off to swipe the usual way: left for forward, right for back."
                : "Swipes work the usual way: swipe left to go one full page forward and right to go back (or whatever you set in Shortcuts). Turn on Swipe Right to Go Forward to reverse them.") +
              " Works with one page at a time; when two pages are shown side by side, or when zoomed in, pages turn normally."}
          </Text>
        </>
      ) : null}
      <Row alignment="center">
        <Text>Keep Screen On</Text>
        <Spacer />
        <Picker
          selectedValue={library.settings.keepAwake}
          onValueChange={(value: KeepAwake) =>
            library.updateSettings({ keepAwake: value })
          }
          appearance="menu"
          accessibilityLabel="Keep screen on"
        >
          <Picker.Item label="While Reading" value="reading" />
          <Picker.Item label="Always" value="always" />
          <Picker.Item label="Never" value="never" />
        </Picker>
      </Row>
      <Switch
        label="Remember Last Page"
        value={library.settings.rememberPage}
        onValueChange={(value) =>
          library.updateSettings({ rememberPage: value })
        }
      />
      <Text textStyle={SECONDARY}>
        {library.settings.rememberPage
          ? "Scores open at the page you were on when you went back to the library (or to another score), on every device you sign in on."
          : "Scores always open at the first page."}
      </Text>
      <Switch
        label="Dark Pages"
        value={darkPages}
        onValueChange={(value) => library.updateSettings({ darkPages: value })}
      />
      <Text textStyle={SECONDARY}>
        {paged
          ? pageFit === "width"
            ? "Pages fill the screen width. Scroll down to see the rest of a page, then tap or swipe to turn."
            : "Each page fits on screen. Tap the sides or swipe to turn. Automatic shows two pages on large screens in landscape."
          : "Scroll up and down through the whole score. Tapping the sides scrolls by a screen, so a page-turn pedal still works."}
      </Text>
    </FieldGroup.Section>
  );
}

function AppearanceSection() {
  const library = useLibrary();
  return (
    <FieldGroup.Section title="Appearance">
      <Row alignment="center">
        <Text>Theme</Text>
        <Spacer />
        <Picker
          selectedValue={library.settings.theme}
          onValueChange={(value: ThemeSetting) =>
            library.updateSettings({ theme: value })
          }
          appearance="menu"
          accessibilityLabel="Theme"
        >
          <Picker.Item label="Match System" value="system" />
          <Picker.Item label="Light" value="light" />
          <Picker.Item label="Dark" value="dark" />
        </Picker>
      </Row>
      <Row alignment="center">
        <Text>Menu Color</Text>
        <Spacer />
        <Picker
          selectedValue={library.settings.accentColor}
          onValueChange={(value: AccentColor) =>
            library.updateSettings({ accentColor: value })
          }
          appearance="menu"
          accessibilityLabel="Menu color"
        >
          {(Object.keys(ACCENTS) as AccentColor[]).map((key) => (
            <Picker.Item key={key} label={ACCENTS[key].label} value={key} />
          ))}
        </Picker>
      </Row>
      <Text textStyle={SECONDARY}>
        Match System follows your iPhone or iPad’s Light or Dark setting. For
        light music on a dark page while reading, use Dark Pages below.
      </Text>
    </FieldGroup.Section>
  );
}

function AccessibilitySection() {
  const library = useLibrary();
  const { followReduceMotion, colorBlindColors, announcePages } = library.settings;
  return (
    <FieldGroup.Section title="Accessibility">
      <Switch
        label="Follow Reduce Motion"
        value={followReduceMotion}
        onValueChange={(value) => library.updateSettings({ followReduceMotion: value })}
      />
      <Text textStyle={SECONDARY}>
        Turns animations off while Reduce Motion is on in your device’s Accessibility settings.
      </Text>
      <Switch
        label="Color-Blind Friendly Colors"
        value={colorBlindColors}
        onValueChange={(value) => library.updateSettings({ colorBlindColors: value })}
      />
      <Text textStyle={SECONDARY}>
        The Practice Log calendar goes from pale yellow to deep blue instead of red to green.
      </Text>
      <Switch
        label="VoiceOver Page Announcements"
        value={announcePages}
        onValueChange={(value) => library.updateSettings({ announcePages: value })}
      />
      <Text textStyle={SECONDARY}>
        VoiceOver says “Page 3 of 12” whenever the page changes in the reader. Text size follows your
        device’s Larger Text setting, and buttons have VoiceOver labels.
      </Text>
    </FieldGroup.Section>
  );
}

function AnimationSection() {
  const library = useLibrary();
  const { animations, animationSpeed, frameRate } = library.settings;
  return (
    <FieldGroup.Section title="Animations">
      <Switch
        label="Animations"
        value={animations}
        onValueChange={(value) => library.updateSettings({ animations: value })}
      />
      {animations ? (
        <Row alignment="center">
          <Text>Speed</Text>
          <Spacer />
          <Picker
            selectedValue={animationSpeed}
            onValueChange={(value: AnimationSpeed) =>
              library.updateSettings({ animationSpeed: value })
            }
            appearance="menu"
            accessibilityLabel="Animation speed"
          >
            <Picker.Item label="Slow" value="slow" />
            <Picker.Item label="Normal" value="normal" />
            <Picker.Item label="Fast" value="fast" />
          </Picker>
        </Row>
      ) : null}
      {animations ? (
        <Row alignment="center">
          <Text>Frame Rate</Text>
          <Spacer />
          <Picker
            selectedValue={frameRate}
            onValueChange={(value: FrameRate) =>
              library.updateSettings({ frameRate: value })
            }
            appearance="menu"
            accessibilityLabel="Frame rate"
          >
            <Picker.Item label="Auto" value="auto" />
            <Picker.Item label="Maximum" value="max" />
            <Picker.Item label="60 fps" value="60" />
            <Picker.Item label="30 fps" value="30" />
          </Picker>
        </Row>
      ) : null}
      <Text textStyle={SECONDARY}>
        {animations
          ? "Pages slide when they turn (half-page turns fade), and scores slide up when opened and down when closed. " +
            (frameRate === "auto"
              ? "Auto: full speed (up to 120 fps on ProMotion screens) while pages turn or scroll and while you use the menus; while you look at a still page nothing is redrawn, so the screen drops to its lowest refresh rate to save battery. "
              : frameRate === "max"
                ? "Maximum: as smooth as your screen allows (up to 120 fps on ProMotion screens). "
                : `Page turns and scrolling are capped at ${frameRate} fps to save battery. `) +
            "Frame rate applies inside a score; opening and closing scores always use the system’s own animation."
          : "Pages turn and scores open instantly, with no motion."}
      </Text>
    </FieldGroup.Section>
  );
}

/** The upload page on EAS Hosting: works from any computer, any time. */
const UPLOAD_URL = "https://mlg-miles-stickersmash.expo.app/upload";
/** The website's library: synced scores with markings, downloads, and the practice log. */
const LIBRARY_URL = "https://mlg-miles-stickersmash.expo.app/library";

function ComputerSection() {
  const url = UPLOAD_URL;
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (link: string) => {
    await Clipboard.setStringAsync(link);
    setCopied(link);
    setTimeout(() => setCopied(null), 2000);
  };
  return (
    <FieldGroup.Section title="Add Scores from a Computer">
      <Text textStyle={SECONDARY}>
        {"From a Windows PC or Mac:\n" +
          "1. Make sure you’re signed in under Sync (above).\n" +
          "2. On the computer, open the upload page in any web browser — the link below (tap Copy Link, then send it to the computer by email, message or a note, or just type it in):"}
      </Text>
      <Text textStyle={{ fontSize: 15, color: Color.ios.link }}>{url}</Text>
      <Button
        label={copied === url ? "Copied ✓" : "Copy Link"}
        onPress={() => copy(url)}
      />
      <Text textStyle={SECONDARY}>
        {"3. Sign in on that page with the same email and password, then drag your PDFs onto it (or click to choose them).\n" +
          "4. Back here, open the app or tap Sync Now — the new scores download to this device.\n\n" +
          "The link always works, from any computer, and never changes. New scores appear on your devices within about 30 seconds.\n\n" +
          "Without the upload page: save the PDFs to iCloud Drive, OneDrive, Google Drive or Dropbox on the computer, then tap + in the Library and pick them in the Files app. On a Mac you can also AirDrop them to this device and save them to Files first."}
      </Text>
      <Text textStyle={SECONDARY}>
        {"See your scores on a computer: open the library page and sign in. It shows every synced score with your markings and page edits, lets you download each one (the original PDF or with markings), and has your practice log with the time from all your devices."}
      </Text>
      <Text textStyle={{ fontSize: 15, color: Color.ios.link }}>
        {LIBRARY_URL}
      </Text>
      <Button
        label={copied === LIBRARY_URL ? "Copied ✓" : "Copy Library Link"}
        onPress={() => copy(LIBRARY_URL)}
      />
    </FieldGroup.Section>
  );
}

function ShortcutsSection() {
  return (
    <FieldGroup.Section title="Shortcuts">
      <Button
        label="Change Shortcuts…"
        onPress={() => router.push("/shortcuts")}
      />
      <Text textStyle={SECONDARY}>
        Choose what taps (left, middle, right), double and triple taps,
        two-finger taps and swipes do while reading: turn pages, show the
        buttons, go back, mark up, zoom, or open the metronome, tuner or timer.
      </Text>
    </FieldGroup.Section>
  );
}

function MetronomeSection() {
  const library = useLibrary();
  const { metronomeControl, tempoMarkings } = library.settings;
  return (
    <FieldGroup.Section title="Metronome">
      <Row alignment="center">
        <Text>Tempo Control</Text>
        <Spacer />
        <Picker
          selectedValue={metronomeControl}
          onValueChange={(value: MetronomeControl) =>
            library.updateSettings({ metronomeControl: value })
          }
          appearance="menu"
          accessibilityLabel="Tempo control"
        >
          <Picker.Item label="Dial" value="dial" />
          <Picker.Item label="Slider" value="slider" />
        </Picker>
      </Row>
      <Text textStyle={SECONDARY}>
        {(metronomeControl === "dial"
          ? "Turn the dial to choose a tempo. It stops only at the standard metronome markings (40, 42, 44 … 200, 208), and shows the tempo marking in its middle."
          : "Drag the slider for any whole BPM from 0 to 500. The tempo marking shows below it.") +
          " Either way, tap the number to type an exact tempo from 0 to 500, decimals included (like 92.5)."}
      </Text>
      <Button
        label={`Edit Tempo Markings (${tempoMarkings.length})…`}
        onPress={() => router.push("/tempo-markings")}
      />
      <Row alignment="center">
        <Text>{`Volume ${Math.round(library.settings.metronomeVolume * 100)}%`}</Text>
        <Spacer />
        <Slider
          value={library.settings.metronomeVolume}
          min={0}
          max={1}
          onValueChange={(value) =>
            library.updateSettings({ metronomeVolume: Math.round(value * 100) / 100 })
          }
        />
      </Row>
      <MetronomeSounds />
    </FieldGroup.Section>
  );
}

/** Choose the click sound, and add or remove the user's own sounds. */
function MetronomeSounds() {
  const library = useLibrary();
  const tools = useTools();
  const { metronomeSound, customSounds } = library.settings;
  const [busy, setBusy] = useState(false);

  const addSound = async () => {
    const picked = await DocumentPicker.getDocumentAsync({
      type: "audio/*",
      copyToCacheDirectory: true,
    });
    if (picked.canceled || !picked.assets[0]) return;
    const asset = picked.assets[0];
    setBusy(true);
    try {
      const { sound, trimmed, originalSeconds } = await tools.importSound(
        asset.uri,
        asset.name,
      );
      library.updateSettings({ metronomeSound: `custom:${sound.id}` });
      tools.previewSound(`custom:${sound.id}`);
      Alert.alert(
        "Sound added",
        (trimmed
          ? `“${sound.name}” was ${originalSeconds.toFixed(1)} seconds long, so only the first ${MAX_SOUND_SECONDS} seconds (from where the sound starts) are kept. `
          : `“${sound.name}” is ready. `) +
          "It’s now the metronome sound. Sounds you add stay on this device.",
      );
    } catch (error) {
      Alert.alert(
        "Couldn’t use that file",
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Row alignment="center">
        <Text>Sound</Text>
        <Spacer />
        <Picker
          selectedValue={metronomeSound}
          onValueChange={(value: string) => {
            library.updateSettings({ metronomeSound: value });
            tools.previewSound(value);
          }}
          appearance="menu"
          accessibilityLabel="Metronome sound"
        >
          {[
            ...BUILT_IN_SOUNDS.map((b) => ({ value: b.id, label: b.label })),
            ...customSounds.map((c) => ({
              value: `custom:${c.id}`,
              label: c.name,
            })),
          ].map((item) => (
            <Picker.Item key={item.value} label={item.label} value={item.value} />
          ))}
        </Picker>
      </Row>
      <Button
        label="Play Sound"
        variant="text"
        onPress={() => tools.previewSound(metronomeSound)}
      />
      {customSounds.map((sound) => (
        <Row key={sound.id} alignment="center">
          <Text>{`${sound.name} (${sound.seconds.toFixed(2)} s)`}</Text>
          <Spacer />
          <Button
            label="Play"
            variant="text"
            onPress={() => tools.previewSound(`custom:${sound.id}`)}
          />
          <Button
            label="Delete"
            variant="text"
            onPress={() =>
              Alert.alert(`Delete “${sound.name}”?`, undefined, [
                { text: "Cancel", style: "cancel" },
                {
                  text: "Delete",
                  style: "destructive",
                  onPress: () => tools.removeSound(sound.id),
                },
              ])
            }
          />
        </Row>
      ))}
      <Button
        label={busy ? "Adding Sound…" : "Add Your Own Sound…"}
        disabled={busy}
        onPress={addSound}
      />
      <Text textStyle={SECONDARY}>
        {`Choose an audio file (MP3, M4A, WAV, AIFF and others) from the Files app. It’s converted automatically, silence at the start is cut, and anything longer than ${MAX_SOUND_SECONDS} seconds is trimmed so it works as a click. The first beat of a bar plays it slightly higher. Sounds you add stay on this device; on other devices the metronome uses Click instead.`}
      </Text>
    </>
  );
}

const WINDOW_NAMES = {
  metronome: "Metronome",
  tuner: "Tuner",
  drone: "Drone",
  timer: "Timer",
} as const;

function WindowsSection() {
  const library = useLibrary();
  const { windowOpacity } = library.settings;
  return (
    <FieldGroup.Section title="Tool Windows">
      {(Object.keys(WINDOW_NAMES) as (keyof typeof WINDOW_NAMES)[]).map(
        (tool) => (
          <Row key={tool} alignment="center">
            <Text>{`${WINDOW_NAMES[tool]} ${Math.round(windowOpacity[tool] * 100)}%`}</Text>
            <Spacer />
            <Slider
              value={windowOpacity[tool]}
              min={0.3}
              max={1}
              onValueChange={(value) =>
                library.updateSettings({
                  windowOpacity: {
                    ...windowOpacity,
                    [tool]: Math.round(value * 100) / 100,
                  },
                })
              }
            />
          </Row>
        ),
      )}
      <Text textStyle={SECONDARY}>
        How solid each tool window’s background is over the score. Lower lets
        more of the music show through; the controls stay fully visible.
      </Text>
    </FieldGroup.Section>
  );
}

function TunerSection() {
  const library = useLibrary();
  const { tunerKey, tunerA4 } = library.settings;
  return (
    <FieldGroup.Section title="Tuner">
      <Row alignment="center">
        <Text>Key</Text>
        <Spacer />
        <Picker
          selectedValue={tunerKey}
          onValueChange={(value: TunerKey) =>
            library.updateSettings({ tunerKey: value })
          }
          appearance="menu"
          accessibilityLabel="Key the tuner shows notes in"
        >
          {(Object.keys(TUNER_KEY_MENU) as TunerKey[]).map((key) => (
            <Picker.Item key={key} label={TUNER_KEY_MENU[key]} value={key} />
          ))}
        </Picker>
      </Row>
      <Text textStyle={SECONDARY}>
        {TUNER_KEY_INSTRUMENTS[tunerKey]}
      </Text>
      <Row alignment="center">
        <Text>A4 Tuning</Text>
        <Spacer />
        <Picker
          selectedValue={tunerA4}
          onValueChange={(value: number) =>
            library.updateSettings({ tunerA4: value === 442 ? 442 : 440 })
          }
          appearance="menu"
          accessibilityLabel="Frequency of A4"
        >
          <Picker.Item label="440 Hz" value={440} />
          <Picker.Item label="442 Hz" value={442} />
        </Picker>
      </Row>
      <Text textStyle={SECONDARY}>
        The tuner shows notes as written for your instrument’s key. It uses the
        microphone only while open.
      </Text>
    </FieldGroup.Section>
  );
}

function TimerSection() {
  const library = useLibrary();
  return (
    <FieldGroup.Section title="Timer">
      <Row alignment="center">
        <Text>When Time Is Up</Text>
        <Spacer />
        <Picker
          selectedValue={library.settings.timerAlert}
          onValueChange={(value: TimerAlert) =>
            library.updateSettings({ timerAlert: value })
          }
          appearance="menu"
          accessibilityLabel="When the timer is done"
        >
          {(Object.keys(TIMER_ALERT_LABELS) as TimerAlert[]).map((key) => (
            <Picker.Item key={key} label={TIMER_ALERT_LABELS[key]} value={key} />
          ))}
        </Picker>
      </Row>
      <Text textStyle={SECONDARY}>
        Flash the Screen shows a flashing “Time’s Up” over the app. Play a Sound
        rings an alarm (even with the silent switch on) until you tap Stop.
      </Text>
    </FieldGroup.Section>
  );
}

const GOAL_MINUTES = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180];

function goalLabel(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}

function PracticeLogSection() {
  const library = useLibrary();
  const goal = library.settings.practiceGoalMinutes;
  const options = GOAL_MINUTES.includes(goal) ? GOAL_MINUTES : [...GOAL_MINUTES, goal].sort((a, b) => a - b);
  const { practiceReminder, practiceReminderHour } = library.settings;
  const toggleReminder = async (on: boolean) => {
    if (on && !(await ensureReminderPermission())) {
      Alert.alert(
        "Notifications are off",
        "Allow notifications for Winds Music Reader in the Settings app to get a daily reminder.",
      );
      return;
    }
    library.updateSettings({ practiceReminder: on });
  };
  return (
    <FieldGroup.Section title="Practice Log">
      <Row alignment="center">
        <Text>Daily Goal</Text>
        <Spacer />
        <Picker
          selectedValue={goal}
          onValueChange={(value: number) =>
            library.updateSettings({ practiceGoalMinutes: value })
          }
          appearance="menu"
          accessibilityLabel="Daily practice goal"
        >
          {options.map((minutes) => (
            <Picker.Item key={minutes} label={goalLabel(minutes)} value={minutes} />
          ))}
        </Picker>
      </Row>
      <Text textStyle={SECONDARY}>
        Days turn red after any practice, shift toward green as you get closer,
        and turn bright green once you reach the goal.
      </Text>
      <Switch
        label="Daily Reminder"
        value={practiceReminder}
        onValueChange={toggleReminder}
      />
      {practiceReminder ? (
        <Row alignment="center">
          <Text>Remind Me At</Text>
          <Spacer />
          <Picker
            selectedValue={practiceReminderHour}
            onValueChange={(value: number) =>
              library.updateSettings({ practiceReminderHour: value })
            }
            appearance="menu"
            accessibilityLabel="Reminder time"
          >
            {Array.from({ length: 24 }, (_, hour) => (
              <Picker.Item key={hour} label={hourLabel(hour)} value={hour} />
            ))}
          </Picker>
        </Row>
      ) : null}
      <Text textStyle={SECONDARY}>
        A notification on this device every day, to help you keep your practice streak going.
      </Text>
    </FieldGroup.Section>
  );
}

function PencilSection() {
  const library = useLibrary();
  const { pencilStartsMarkup, pencilDetected } = library.settings;
  return (
    <FieldGroup.Section title="Apple Pencil">
      <Row>
        <Text>Apple Pencil</Text>
        <Spacer />
        <Text textStyle={{ color: Color.ios.secondaryLabel }}>
          {pencilDetected ? "Detected" : "Not used yet"}
        </Text>
      </Row>
      <Switch
        label="Pencil Starts Markup"
        value={pencilStartsMarkup}
        onValueChange={(value) =>
          library.updateSettings({ pencilStartsMarkup: value })
        }
      />
      <Text textStyle={SECONDARY}>
        {(pencilStartsMarkup
          ? "Touch a page with your Apple Pencil to start marking it up, without opening the markup tools first. "
          : "Open the markup tools (pencil button) before writing with your Apple Pencil. ") +
          (pencilDetected
            ? "Palm rejection is on: only the Pencil draws, and your hand resting on the screen is ignored. One finger scrolls."
            : "iOS doesn’t tell apps whether a Pencil is paired, so it’s detected the first time it touches a page. After that only the Pencil draws, and a resting hand is ignored.")}
      </Text>
      {pencilStartsMarkup ? (
        <Text textStyle={SECONDARY}>
          {
            "Leaving markup with a tap: while marking up, a quick tap with your finger closes markup, and the next tap turns the page as usual (or does whatever you set in Shortcuts). Dragging one finger still scrolls, and taps with the Pencil keep drawing. This works once the Pencil has been detected; before that, fingers draw, so use Done instead."
          }
        </Text>
      ) : null}
      {pencilDetected ? (
        <Button
          label="Let Fingers Draw Again"
          variant="text"
          onPress={() => library.updateSettings({ pencilDetected: false })}
        />
      ) : null}
    </FieldGroup.Section>
  );
}

function SyncSection() {
  const sync = useSync();
  const email = useRef("");
  const password = useRef("");
  const code = useRef("");
  const newPassword = useRef("");
  const [busy, setBusy] = useState(false);
  /** Signing in, asking for a password-reset code, or entering the code with a new password. */
  const [mode, setMode] = useState<"signIn" | "forgot" | "code">("signIn");
  const [resetEmail, setResetEmail] = useState("");

  if (!sync.configured) {
    return (
      <FieldGroup.Section title="Sync">
        <Text>Sync isn’t set up yet</Text>
        <Text textStyle={SECONDARY}>
          Add your Supabase project URL and key to .env.local and restart the
          development server. See SYNC_SETUP.md in the project folder.
        </Text>
      </FieldGroup.Section>
    );
  }

  const withBusy = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      Alert.alert(
        "Sync",
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      setBusy(false);
    }
  };

  if (!sync.email && mode === "forgot") {
    return (
      <FieldGroup.Section title="Sync">
        <Text textStyle={SECONDARY}>
          Enter your account’s email and we’ll send you a 6-digit code for choosing a new password.
        </Text>
        <TextInput
          placeholder="Email"
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          onChangeText={(text) => (email.current = text)}
        />
        <Button
          label={busy ? "Sending…" : "Send Code"}
          disabled={busy}
          onPress={() =>
            withBusy(async () => {
              const e = email.current.trim();
              if (!e) throw new Error("Enter your email.");
              const captcha = await getCaptchaToken();
              if (captcha === null) return;
              await sync.requestPasswordReset(e, captcha);
              setResetEmail(e);
              setMode("code");
            })
          }
        />
        <Button label="Back to Sign In" variant="text" onPress={() => setMode("signIn")} />
      </FieldGroup.Section>
    );
  }

  if (!sync.email && mode === "code") {
    return (
      <FieldGroup.Section title="Sync">
        <Text textStyle={SECONDARY}>
          {`If ${resetEmail} has an account, a 6-digit code is on its way. Enter it with your new password.`}
        </Text>
        <TextInput
          placeholder="6-digit code"
          keyboardType="number-pad"
          autoCapitalize="none"
          autoCorrect={false}
          onChangeText={(text) => (code.current = text)}
        />
        <TextInput
          placeholder="New password"
          secureTextEntry
          autoComplete="new-password"
          onChangeText={(text) => (newPassword.current = text)}
        />
        <Button
          label={busy ? "Saving…" : "Set New Password"}
          disabled={busy}
          onPress={() =>
            withBusy(async () => {
              if (!code.current.trim() || newPassword.current.length < 6)
                throw new Error("Enter the code and a new password of at least 6 characters.");
              await sync.resetPassword(resetEmail, code.current, newPassword.current);
              setMode("signIn");
              Alert.alert("Password changed", "You’re signed in with your new password.");
            })
          }
        />
        <Button label="Send a New Code" variant="text" onPress={() => setMode("forgot")} />
        <Button label="Back to Sign In" variant="text" onPress={() => setMode("signIn")} />
      </FieldGroup.Section>
    );
  }

  /** Before an account is created: a reminder about copyright, with a link to the full text. */
  const agreeToRules = () =>
    new Promise<boolean>((resolve) =>
      Alert.alert(
        "Before you create an account",
        COPYRIGHT_NOTICE,
        [
          { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
          {
            text: "Read More",
            onPress: () => {
              resolve(false);
              router.push("/legal");
            },
          },
          { text: "I Agree", onPress: () => resolve(true) },
        ],
        { cancelable: true, onDismiss: () => resolve(false) },
      ),
    );

  if (!sync.email) {
    const credentials = () => {
      const e = email.current.trim();
      if (!e || password.current.length < 6) {
        throw new Error(
          "Enter your email and a password of at least 6 characters.",
        );
      }
      return [e, password.current] as const;
    };
    return (
      <FieldGroup.Section title="Sync">
        <Text textStyle={SECONDARY}>
          Sign in with the same account on each iPhone and iPad to keep scores,
          setlists, markings and your place in each score in sync.
        </Text>
        <TextInput
          placeholder="Email"
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          onChangeText={(text) => (email.current = text)}
        />
        <TextInput
          placeholder="Password"
          secureTextEntry
          autoComplete="password"
          onChangeText={(text) => (password.current = text)}
        />
        <Button
          label={busy ? "Signing In…" : "Sign In"}
          disabled={busy}
          onPress={() =>
            withBusy(async () => {
              const [e, p] = credentials();
              const captcha = await getCaptchaToken();
              if (captcha === null) return; // closed without solving it
              await sync.signIn(e, p, captcha);
            })
          }
        />
        <Button label="Forgot Password?" variant="text" onPress={() => setMode("forgot")} />
        {SIGNUPS_OPEN ? (
          <Button
            label="Create Account"
            variant="text"
            disabled={busy}
            onPress={() =>
              withBusy(async () => {
                const [e, p] = credentials();
                if (!(await agreeToRules())) return;
                const captcha = await getCaptchaToken();
                if (captcha === null) return;
                const { needsConfirmation } = await sync.signUp(e, p, captcha);
                if (needsConfirmation) {
                  Alert.alert(
                    "Check your email",
                    "Open the confirmation link we sent you, then come back and sign in.",
                  );
                }
              })
            }
          />
        ) : (
          <Text textStyle={SECONDARY}>{SIGNUPS_CLOSED_MESSAGE}</Text>
        )}
      </FieldGroup.Section>
    );
  }

  const { status } = sync;
  const tooLarge =
    status.state === "idle" ? (status.lastResult?.tooLarge ?? []) : [];
  const compressed =
    status.state === "idle" ? (status.lastResult?.compressed ?? []) : [];
  const skipped =
    status.state === "idle" ? (status.lastResult?.skipped ?? []) : [];
  const manualSync = status.state === "syncing" && status.manual;
  const statusText =
    status.state === "syncing"
      ? "Syncing automatically…"
      : status.state === "error"
        ? `Last sync failed: ${status.message}`
        : status.lastSyncedAt
          ? `Last synced ${new Date(status.lastSyncedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
          : "Not synced yet";

  return (
    <FieldGroup.Section title="Sync">
      <Row>
        <Text>Account</Text>
        <Spacer />
        <Text textStyle={{ color: Color.ios.secondaryLabel }}>
          {sync.email}
        </Text>
      </Row>
      {manualSync ? (
        // Width from the list row, height from the bar.
        <RNHostView matchContents={{ vertical: true }}>
          <SyncProgressBar progress={status.progress} />
        </RNHostView>
      ) : (
        <Text
          textStyle={
            status.state === "error"
              ? { fontSize: 13, color: Color.ios.systemRed }
              : SECONDARY
          }
        >
          {statusText}
        </Text>
      )}
      <Text textStyle={SECONDARY}>
        Syncs automatically when the app opens, every 30 seconds while it’s
        open, shortly after you change something, and right away when another
        device adds a score. Automatic syncs show only a small icon in the
        Library; Sync Now shows the progress bar. Your settings follow your
        account too (except thumbnail size, Apple Pencil detection, your own
        sounds and tool window opacity, which stay on each device).
      </Text>
      {skipped.length ? (
        <Text textStyle={{ fontSize: 13, color: Color.ios.systemOrange }}>
          {`Not synced (too large, you chose to skip them): ${skipped.join(", ")}. Tap Sync Now to choose again.`}
        </Text>
      ) : null}
      {tooLarge.length ? (
        <Text textStyle={{ fontSize: 13, color: Color.ios.systemOrange }}>
          {`Can’t sync, even after compressing — kept on this device only: ${tooLarge.join(", ")}. Raise the upload size limit in Supabase (Storage → Settings), then tap Sync Now.`}
        </Text>
      ) : null}
      {compressed.length ? (
        <Text textStyle={SECONDARY}>
          {`Compressed to fit the upload limit: ${compressed.join(", ")}. Other devices get the smaller copy; this device keeps the original.`}
        </Text>
      ) : null}
      <Button
        label={manualSync ? "Syncing…" : "Sync Now"}
        disabled={manualSync}
        onPress={() => {
          // Try files that were too large again, in case the limit was raised.
          retryLargeFiles();
          sync.syncNow({ ask: true, manual: true });
        }}
      />
      <Button
        label="Delete Account…"
        variant="text"
        onPress={() =>
          Alert.alert(
            "Delete your account?",
            "This permanently deletes your account and everything stored for it on the server: synced scores and markings, setlists, settings, practice log and shared setlists. Scores already on this device stay. This can’t be undone.",
            [
              { text: "Cancel", style: "cancel" },
              {
                text: "Delete Account",
                style: "destructive",
                onPress: () =>
                  withBusy(async () => {
                    await sync.deleteAccount();
                    Alert.alert(
                      "Account deleted",
                      "Your account and its server data are gone. Your scores are still on this device.",
                    );
                  }),
              },
            ],
          )
        }
      />
      <Button
        label="Sign Out"
        variant="text"
        onPress={() =>
          Alert.alert(
            "Sign out?",
            "Your scores stay on this device. Sync stops until you sign in again.",
            [
              { text: "Cancel", style: "cancel" },
              {
                text: "Sign Out",
                style: "destructive",
                onPress: () => withBusy(sync.signOut),
              },
            ],
          )
        }
      />
    </FieldGroup.Section>
  );
}

const PEDAL_LABELS: Record<PedalKeys, string> = {
  pages: "Turn Pages",
  swapped: "Turn Pages (Reversed)",
  off: "Off",
};

function PedalSection() {
  const library = useLibrary();
  return (
    <FieldGroup.Section title="Page-Turn Pedal">
      <Row alignment="center">
        <Text>Pedal & Keyboard</Text>
        <Spacer />
        <Picker
          selectedValue={library.settings.pedalKeys}
          onValueChange={(value: PedalKeys) => library.updateSettings({ pedalKeys: value })}
          appearance="menu"
          accessibilityLabel="What a page-turn pedal does"
        >
          {(Object.keys(PEDAL_LABELS) as PedalKeys[]).map((key) => (
            <Picker.Item key={key} label={PEDAL_LABELS[key]} value={key} />
          ))}
        </Picker>
      </Row>
      <Text textStyle={SECONDARY}>
        {"Bluetooth page-turn pedals (AirTurn, PageFlip, Donner and others) work like a keyboard. Pair the pedal in the Settings app → Bluetooth, set it to arrow-key or page-up/down mode, then open a score.\n\n" +
          "Right, Down, Page Down, Space and Return go forward; Left, Up and Page Up go back. Reversed swaps them, for pedals set up the other way round. A hardware keyboard works the same way."}
      </Text>
    </FieldGroup.Section>
  );
}

function RecordingsSection() {
  const [summary, setSummary] = useState<{ count: number; bytes: number } | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let cancelled = false;
    loadRecordings().then((list) => {
      if (cancelled) return;
      const bytes = list.reduce((sum, r) => sum + (recordingFile(r).size ?? 0), 0);
      setSummary({ count: list.length, bytes });
    });
    return () => {
      cancelled = true;
    };
  }, [version]);
  return (
    <FieldGroup.Section title="Recordings">
      <Text textStyle={SECONDARY}>
        {"Record yourself while reading: open a score, tap the screen, tap ••• (More) → Record Yourself…, then the red button. Recordings belong to that score; listen back, share or delete them in the same window. They stay on this device (they aren’t synced or included in backups)."}
      </Text>
      <Row>
        <Text>On This Device</Text>
        <Spacer />
        <Text textStyle={{ color: Color.ios.secondaryLabel }}>
          {summary
            ? `${summary.count} · ${(summary.bytes / 1_000_000).toFixed(1)} MB`
            : "…"}
        </Text>
      </Row>
      {summary?.count ? (
        <Button
          label="Delete All Recordings…"

          onPress={() =>
            Alert.alert("Delete all recordings?", "This can’t be undone.", [
              { text: "Cancel", style: "cancel" },
              {
                text: "Delete All",
                style: "destructive",
                onPress: async () => {
                  await deleteAllRecordings();
                  setVersion((v) => v + 1);
                },
              },
            ])
          }
        />
      ) : null}
    </FieldGroup.Section>
  );
}

function BackupSection() {
  const library = useLibrary();
  const practice = usePractice();
  const [status, setStatus] = useState<string | null>(null);

  const backUp = async () => {
    try {
      setStatus("Starting…");
      const file = await makeBackup(
        { scores: library.scores, setlists: library.setlists },
        setStatus,
      );
      setStatus(null);
      if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing isn’t available.");
      await Sharing.shareAsync(file.uri, {
        mimeType: "application/zip",
        UTI: "public.zip-archive",
        dialogTitle: file.name,
      });
    } catch (error) {
      setStatus(null);
      Alert.alert("Backup failed", error instanceof Error ? error.message : String(error));
    }
  };

  const restore = async () => {
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ["application/zip", "public.zip-archive"],
        copyToCacheDirectory: true,
      });
      if (picked.canceled || !picked.assets[0]) return;
      setStatus("Reading the backup…");
      const result = await readBackup(
        picked.assets[0].uri,
        new Set(library.scores.map((s) => s.id)),
        setStatus,
      );
      library.restoreFromBackup(result.scores, result.setlists);
      practice.mergeLog(result.practiceLog);
      setStatus(null);
      Alert.alert(
        "Restored",
        [
          `${result.scores.length} score${result.scores.length === 1 ? "" : "s"} added.`,
          result.skipped ? `${result.skipped} already on this device (kept as they are).` : "",
          result.missing
            ? `${result.missing} couldn’t be restored (their PDF is missing from the backup or couldn’t be saved).`
            : "",
          "Setlists and the practice log were added too.",
        ]
          .filter(Boolean)
          .join("\n"),
      );
    } catch (error) {
      setStatus(null);
      Alert.alert("Restore failed", error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <FieldGroup.Section title="Backup">
      <Button label="Back Up Everything…" onPress={() => void backUp()} />
      <Button label="Restore from a Backup…" onPress={() => void restore()} />
      {status ? <Text textStyle={{ color: Color.ios.link }}>{status}</Text> : null}
      <Text textStyle={SECONDARY}>
        {"Makes one .zip file with every score’s PDF, your markings, bookmarks, page edits, composers, tags, setlists and practice log. Save it to Files, iCloud Drive or a computer. On a computer, unzip it to get all the PDFs.\n\n" +
          "Restoring adds the scores this device doesn’t have and leaves the others as they are. Settings and recordings aren’t included."}
      </Text>
    </FieldGroup.Section>
  );
}

/** Every section, by id, in the order the user chose in Reorder. */
const SECTIONS: Record<SettingsSectionId, () => React.ReactNode> = {
  sync: SyncSection,
  library: LibrarySection,
  appearance: AppearanceSection,
  reading: ReadingSection,
  animations: AnimationSection,
  shortcuts: ShortcutsSection,
  pencil: PencilSection,
  pedal: PedalSection,
  recordings: RecordingsSection,
  backup: BackupSection,
  metronome: MetronomeSection,
  tuner: TunerSection,
  timer: TimerSection,
  practice: PracticeLogSection,
  accessibility: AccessibilitySection,
  windows: WindowsSection,
  computer: ComputerSection,
  about: AboutSection,
};
