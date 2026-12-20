import { Color, router, Stack, useLocalSearchParams } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { ScoreThumbnail } from "@/components/score-thumbnail";
import { useLibrary } from "@/lib/library-context";
import { cleanTitle, nameFromFileName, titleCase, type Score } from "@/lib/storage";

/** `edited`: the suggested name as changed by the user (null = as suggested). */
type Choice = {
  kind: "suggested" | "custom";
  custom: string;
  edited: string | null;
};

/**
 * Shown right after adding scores (and from Settings → Rename Scores): use the name found in
 * the PDF (or a tidied file name), or type your own.
 */
export default function NameScoresScreen() {
  const { ids = "" } = useLocalSearchParams<{ ids: string }>();
  const library = useLibrary();
  const scores = ids
    .split(",")
    .map((id) => library.getScore(id))
    .filter((s): s is Score => !!s);
  const [choices, setChoices] = useState<Record<string, Choice>>({});

  const choiceFor = (score: Score): Choice =>
    choices[score.id] ?? {
      kind: "suggested",
      custom: score.title,
      edited: null,
    };
  const setChoice = (id: string, patch: Partial<Choice>, score: Score) =>
    setChoices((all) => ({ ...all, [id]: { ...choiceFor(score), ...patch } }));

  /** The name found in the score, tidied up (no web addresses, site names or long numbers). */
  const suggestionFor = (score: Score) =>
    titleCase(cleanTitle(score.suggestedTitle ?? "") || nameFromFileName(score.title));
  const suggestedName = (score: Score) =>
    choiceFor(score).edited ?? suggestionFor(score);

  const save = () => {
    for (const score of scores) {
      const choice = choiceFor(score);
      const name =
        choice.kind === "custom" && choice.custom.trim()
          ? choice.custom.trim()
          : suggestedName(score).trim() || suggestionFor(score);
      library.nameScore(score.id, titleCase(name.replace(/\s+/g, " ")));
    }
    router.back();
  };

  const keepFileNames = () => {
    for (const score of scores) {
      // From a computer: tell the other devices too, so they stop asking.
      if (score.fromComputer) library.nameScore(score.id, score.title);
      else library.updateScoreLocal(score.id, { needsName: false });
    }
    router.back();
  };

  return (
    <>
      <Stack.Screen
        options={{
          title:
            scores.length === 1 ? "Name Score" : `Name ${scores.length} Scores`,
        }}
      />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button onPress={keepFileNames}>
          Skip
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button variant="done" onPress={save}>
          Done
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={styles.content}
      >
        <Text style={styles.intro}>
          {scores.some((s) => s.fromComputer)
            ? "New scores arrived from your computer. "
            : ""}
          Use the name found in the score, or type your own. Names are
          capitalized like titles when you tap Done. Skip keeps the current
          names.
        </Text>
        {scores.map((score) => {
          const choice = choiceFor(score);
          const searching = score.suggestedTitle === undefined;
          const foundInScore = !!cleanTitle(score.suggestedTitle ?? "");
          return (
            <View key={score.id} style={styles.card}>
              <View style={styles.header}>
                <View style={styles.thumb}>
                  <ScoreThumbnail score={score} compact />
                </View>
                <Text style={styles.fileName} numberOfLines={3}>
                  {score.title}
                </Text>
              </View>
              <Option
                selected={choice.kind === "suggested"}
                onPress={() =>
                  setChoice(score.id, { kind: "suggested" }, score)
                }
                label="Suggested name"
              >
                <View style={styles.suggestionRow}>
                  <TextInput
                    value={suggestedName(score)}
                    onChangeText={(edited) =>
                      setChoice(score.id, { kind: "suggested", edited }, score)
                    }
                    onFocus={() =>
                      setChoice(score.id, { kind: "suggested" }, score)
                    }
                    placeholder={suggestionFor(score)}
                    placeholderTextColor={Color.ios.placeholderText}
                    multiline
                    submitBehavior="blurAndSubmit"
                    autoCapitalize="words"
                    returnKeyType="done"
                    style={[styles.input, styles.suggestionInput]}
                    accessibilityLabel={`Suggested name for ${score.title}`}
                  />
                  {searching ? <ActivityIndicator size="small" /> : null}
                </View>
                <Text style={styles.note}>
                  {searching
                    ? "Looking for the title in the score…"
                    : (foundInScore
                        ? "Found in the score."
                        : "No title found in the score, so this is a tidied-up file name.") +
                      " Tap to change it."}
                </Text>
              </Option>
              <Option
                selected={choice.kind === "custom"}
                onPress={() => setChoice(score.id, { kind: "custom" }, score)}
                label="My own name"
              >
                <TextInput
                  value={choice.custom}
                  onChangeText={(custom) =>
                    setChoice(score.id, { kind: "custom", custom }, score)
                  }
                  onFocus={() => setChoice(score.id, { kind: "custom" }, score)}
                  placeholder="Name"
                  placeholderTextColor={Color.ios.placeholderText}
                  multiline
                  submitBehavior="blurAndSubmit"
                  autoCapitalize="words"
                  returnKeyType="done"
                  style={styles.input}
                  accessibilityLabel={`Custom name for ${score.title}`}
                />
              </Option>
            </View>
          );
        })}
      </ScrollView>
    </>
  );
}

function Option({
  selected,
  onPress,
  label,
  children,
}: {
  selected: boolean;
  onPress: () => void;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      style={styles.option}
    >
      <SymbolView
        name={selected ? "largecircle.fill.circle" : "circle"}
        size={22}
        tintColor={selected ? Color.ios.systemBlue : Color.ios.tertiaryLabel}
      />
      <View style={styles.optionBody}>
        <Text style={styles.optionLabel}>{label}</Text>
        {children}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 120, gap: 16 },
  intro: { fontSize: 15, color: Color.ios.secondaryLabel, marginHorizontal: 4 },
  card: {
    backgroundColor: Color.ios.secondarySystemGroupedBackground,
    borderRadius: 12,
    borderCurve: "continuous",
    padding: 14,
    gap: 14,
  },
  header: { flexDirection: "row", alignItems: "center", gap: 12 },
  thumb: { width: 33 },
  fileName: { flex: 1, fontSize: 13, color: Color.ios.secondaryLabel },
  option: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  optionBody: { flex: 1, gap: 4 },
  optionLabel: { fontSize: 13, color: Color.ios.secondaryLabel },
  suggestionRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  suggestionInput: { flex: 1, fontWeight: "600" },
  note: { fontSize: 12, color: Color.ios.tertiaryLabel },
  input: {
    fontSize: 17,
    color: Color.ios.label,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: Color.ios.tertiarySystemFill,
  },
});
