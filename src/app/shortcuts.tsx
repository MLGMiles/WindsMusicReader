import {
  Button,
  FieldGroup,
  Host,
  Picker,
  Row,
  Spacer,
  Text,
} from "@expo/ui";
import { Color, router, Stack } from "expo-router";

import { useLibrary } from "@/lib/library-context";
import {
  DEFAULT_SHORTCUTS,
  type Gesture,
  type ShortcutAction,
} from "@/lib/storage";

const SECONDARY = { fontSize: 13, color: Color.ios.secondaryLabel };

const GESTURE_LABELS: Record<Gesture, string> = {
  tapLeft: "Tap Left Side",
  tapMiddle: "Tap Middle",
  tapRight: "Tap Right Side",
  doubleTap: "Double Tap",
  tripleTap: "Triple Tap",
  twoFingerTap: "Two-Finger Tap",
  swipeLeft: "Swipe Left",
  swipeRight: "Swipe Right",
  swipeUp: "Swipe Up",
  swipeDown: "Swipe Down",
};

const ACTION_LABELS: Record<ShortcutAction, string> = {
  none: "Nothing",
  nextPage: "Next Page",
  prevPage: "Previous Page",
  firstPage: "First Page",
  lastPage: "Last Page",
  toggleControls: "Show or Hide Buttons",
  back: "Back to Library",
  markup: "Markup On or Off",
  zoomIn: "Zoom In",
  zoomOut: "Zoom Out",
  resetZoom: "Fit Page (Reset Zoom)",
  metronome: "Open or Close Metronome",
  metronomeStartStop: "Start or Stop Metronome",
  tuner: "Open or Close Tuner",
  timer: "Open or Close Timer",
  nextScore: "Next Score in Setlist",
  prevScore: "Previous Score in Setlist",
};

const SECTIONS: { title: string; gestures: Gesture[]; footer: string }[] = [
  {
    title: "Taps",
    gestures: ["tapLeft", "tapMiddle", "tapRight"],
    footer:
      "The left and right sides are the outer third of the screen on each side.",
  },
  {
    title: "Multiple Taps",
    gestures: ["doubleTap", "tripleTap", "twoFingerTap"],
    footer:
      "Double and triple taps work anywhere on the page. While one of them has an action, single taps wait a moment to see whether another tap follows, so page turns respond a little later. Quick taps on a side with no matching shortcut still count one by one, so you can flip several pages fast.",
  },
  {
    title: "Swipes",
    gestures: ["swipeLeft", "swipeRight", "swipeUp", "swipeDown"],
    footer:
      "Swipes always turn whole pages. With Half-Page Turns on, the left and right swipes swap so swiping right goes forward (you can turn that off under Reading → Swipe Right to Go Forward). Up and down swipes only count at the bottom or top of the page, so scrolling still works.",
  },
];

export default function ShortcutsScreen() {
  const library = useLibrary();
  const shortcuts = library.settings.shortcuts;
  const set = (gesture: Gesture, action: ShortcutAction) =>
    library.updateSettings({ shortcuts: { ...shortcuts, [gesture]: action } });
  const canShowButtons = Object.values(shortcuts).includes("toggleControls");

  return (
    <>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button variant="done" onPress={() => router.back()}>
          Done
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Host style={{ flex: 1 }}>
        <FieldGroup>
          {SECTIONS.map((section) => (
            <FieldGroup.Section key={section.title} title={section.title}>
              {section.gestures.map((gesture) => (
                <Row key={gesture} alignment="center">
                  <Text>{GESTURE_LABELS[gesture]}</Text>
                  <Spacer />
                  <Picker
                    selectedValue={shortcuts[gesture]}
                    onValueChange={(value: ShortcutAction) =>
                      set(gesture, value)
                    }
                    appearance="menu"
                    accessibilityLabel={GESTURE_LABELS[gesture]}
                  >
                    {(Object.keys(ACTION_LABELS) as ShortcutAction[]).map(
                      (action) => (
                        <Picker.Item
                          key={action}
                          label={ACTION_LABELS[action]}
                          value={action}
                        />
                      ),
                    )}
                  </Picker>
                </Row>
              ))}
              <Text textStyle={SECONDARY}>{section.footer}</Text>
            </FieldGroup.Section>
          ))}
          <FieldGroup.Section>
            {canShowButtons ? null : (
              <Text textStyle={{ fontSize: 13, color: Color.ios.systemOrange }}>
                No gesture is set to Show or Hide Buttons, so the reader’s
                buttons (markup, zoom, metronome, tuner and timer) can’t be
                opened. Give one gesture that action.
              </Text>
            )}
            <Button
              label="Reset to Defaults"
              onPress={() =>
                library.updateSettings({ shortcuts: DEFAULT_SHORTCUTS })
              }
            />
          </FieldGroup.Section>
        </FieldGroup>
      </Host>
    </>
  );
}
