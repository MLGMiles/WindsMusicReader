import { Color, router, Stack } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { useLibrary } from "@/lib/library-context";
import { DEFAULT_TEMPO_MARKINGS } from "@/lib/storage";

type Draft = { key: number; name: string; from: string };

let nextKey = 1;
const toDrafts = (markings: { name: string; from: number }[]): Draft[] =>
  markings.map((m) => ({ key: nextKey++, name: m.name, from: String(m.from) }));

/** Rename, add and remove the tempo markings the metronome shows. */
export default function TempoMarkingsScreen() {
  const library = useLibrary();
  const [drafts, setDrafts] = useState(() =>
    toDrafts(library.settings.tempoMarkings),
  );

  const update = (key: number, patch: Partial<Draft>) =>
    setDrafts((all) => all.map((d) => (d.key === key ? { ...d, ...patch } : d)));

  const save = () => {
    const markings = drafts
      .map((d) => ({
        name: d.name.trim(),
        from: Number(d.from.replace(",", ".")),
      }))
      .filter((m) => m.name && Number.isFinite(m.from) && m.from >= 0)
      .sort((a, b) => a.from - b.from);
    library.updateSettings({ tempoMarkings: markings });
    router.back();
  };

  const add = () => {
    const last = drafts.reduce(
      (max, d) => Math.max(max, Number(d.from) || 0),
      0,
    );
    setDrafts((all) => [
      ...all,
      { key: nextKey++, name: "", from: String(Math.min(500, last + 10)) },
    ]);
  };

  return (
    <>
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
        <Text style={styles.intro}>
          The metronome shows the marking whose starting tempo is the closest at
          or below the current BPM. Tap a name or number to change it.
        </Text>
        <View style={styles.headerRow}>
          <Text style={[styles.headerText, { flex: 1 }]}>Name</Text>
          <Text style={[styles.headerText, { width: 92 }]}>From BPM</Text>
          <View style={{ width: 30 }} />
        </View>
        <View style={styles.group}>
          {drafts.map((d, i) => (
            <View
              key={d.key}
              style={[styles.row, i > 0 && styles.rowBorder]}
            >
              <TextInput
                value={d.name}
                onChangeText={(name) => update(d.key, { name })}
                placeholder="Marking name"
                placeholderTextColor={Color.ios.placeholderText}
                style={[styles.input, { flex: 1 }]}
                accessibilityLabel={`Name of marking ${i + 1}`}
                autoCapitalize="words"
              />
              <TextInput
                value={d.from}
                onChangeText={(from) => update(d.key, { from })}
                keyboardType="decimal-pad"
                style={[styles.input, styles.number]}
                accessibilityLabel={`Starting BPM for ${d.name || "marking"}`}
              />
              <Pressable
                onPress={() =>
                  setDrafts((all) => all.filter((x) => x.key !== d.key))
                }
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${d.name || "marking"}`}
              >
                <SymbolView
                  name="minus.circle.fill"
                  size={22}
                  tintColor={Color.ios.systemRed}
                />
              </Pressable>
            </View>
          ))}
        </View>
        <Pressable
          onPress={add}
          style={({ pressed }) => [styles.group, styles.action, pressed && { opacity: 0.6 }]}
          accessibilityRole="button"
        >
          <SymbolView
            name="plus.circle.fill"
            size={22}
            tintColor={Color.ios.systemGreen}
          />
          <Text style={styles.actionText}>Add Marking</Text>
        </Pressable>
        <Pressable
          onPress={() =>
            Alert.alert(
              "Reset tempo markings?",
              "This puts back the standard markings and removes your changes.",
              [
                { text: "Cancel", style: "cancel" },
                {
                  text: "Reset",
                  style: "destructive",
                  onPress: () => setDrafts(toDrafts(DEFAULT_TEMPO_MARKINGS)),
                },
              ],
            )
          }
          style={({ pressed }) => [styles.group, styles.action, pressed && { opacity: 0.6 }]}
          accessibilityRole="button"
        >
          <Text style={[styles.actionText, { color: Color.ios.systemRed }]}>
            Reset to Standard Markings
          </Text>
        </Pressable>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 40, gap: 12 },
  intro: { fontSize: 13, color: Color.ios.secondaryLabel, marginHorizontal: 4 },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    marginBottom: -6,
  },
  headerText: {
    fontSize: 12,
    color: Color.ios.secondaryLabel,
    textTransform: "uppercase",
  },
  group: {
    backgroundColor: Color.ios.secondarySystemGroupedBackground,
    borderRadius: 12,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  rowBorder: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Color.ios.separator,
  },
  input: { fontSize: 17, color: Color.ios.label, paddingVertical: 8 },
  number: {
    width: 92,
    textAlign: "right",
    fontVariant: ["tabular-nums"],
    paddingHorizontal: 8,
    borderRadius: 8,
    backgroundColor: Color.ios.tertiarySystemFill,
  },
  action: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  actionText: { fontSize: 17, color: Color.ios.link },
});
