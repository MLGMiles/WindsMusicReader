import { Color, router, Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

import { formatDuration, usePractice } from "@/lib/practice-context";

/** One day of the practice log: time the app was open, and a note to edit. */
export default function PracticeDayScreen() {
  const { date } = useLocalSearchParams<{ date: string }>();
  const practice = usePractice();
  const entry = practice.log[date];
  const [note, setNote] = useState(entry?.note ?? "");

  const [year, month, day] = date.split("-").map(Number);
  const title = new Date(year, month - 1, day).toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });

  const save = () => {
    practice.setNote(date, note.trim());
    router.back();
  };

  return (
    <>
      <Stack.Screen options={{ title }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button onPress={() => router.back()}>
          Cancel
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button variant="done" onPress={save}>
          Save
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="interactive"
        contentContainerStyle={styles.content}
      >
        <View style={styles.card}>
          <Text style={styles.label}>Time in the app</Text>
          <Text style={styles.time}>{formatDuration(entry?.seconds ?? 0)}</Text>
        </View>
        <Text style={styles.sectionTitle}>NOTES</Text>
        <TextInput
          value={note}
          onChangeText={setNote}
          placeholder="What did you practice? Tempos, trouble spots, goals for next time…"
          placeholderTextColor={Color.ios.placeholderText}
          multiline
          textAlignVertical="top"
          style={styles.note}
          accessibilityLabel="Notes for this day"
        />
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 8 },
  card: {
    backgroundColor: Color.ios.secondarySystemGroupedBackground,
    borderRadius: 12,
    borderCurve: "continuous",
    padding: 16,
    gap: 4,
  },
  label: { fontSize: 13, color: Color.ios.secondaryLabel },
  time: {
    fontSize: 28,
    fontWeight: "700",
    color: Color.ios.label,
    fontVariant: ["tabular-nums"],
  },
  sectionTitle: {
    fontSize: 13,
    color: Color.ios.secondaryLabel,
    marginTop: 16,
    marginLeft: 16,
  },
  note: {
    minHeight: 200,
    backgroundColor: Color.ios.secondarySystemGroupedBackground,
    borderRadius: 12,
    borderCurve: "continuous",
    padding: 16,
    fontSize: 17,
    color: Color.ios.label,
  },
});
