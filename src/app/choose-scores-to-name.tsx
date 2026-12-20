import { Color, router, Stack } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";

import { ScoreThumbnail } from "@/components/score-thumbnail";
import { useLibrary } from "@/lib/library-context";

/** Pick scores to run through the naming screen again (opened from Settings). */
export default function ChooseScoresToNameScreen() {
  const library = useLibrary();
  const scores = [...library.scores].sort((a, b) =>
    a.title.localeCompare(b.title, undefined, { sensitivity: "base" }),
  );
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const allSelected = scores.length > 0 && selected.size === scores.length;

  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const next = () => {
    const ids = scores.filter((s) => selected.has(s.id)).map((s) => s.id);
    // Asks the thumbnail generator to look for a name in scores that haven't been checked yet.
    for (const id of ids) library.updateScoreLocal(id, { needsName: true });
    router.replace({ pathname: "/name-scores", params: { ids: ids.join(",") } });
  };

  return (
    <>
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button onPress={() => router.back()}>
          Cancel
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          variant="done"
          disabled={selected.size === 0}
          onPress={next}
        >
          Next
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <FlatList
        data={scores}
        keyExtractor={(s) => s.id}
        extraData={selected}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <View style={styles.headerRow}>
            <Text style={styles.intro}>
              {selected.size === 0
                ? "Choose the scores to rename."
                : `${selected.size} selected`}
            </Text>
            {scores.length > 0 ? (
              <Pressable
                onPress={() =>
                  setSelected(
                    allSelected ? new Set() : new Set(scores.map((s) => s.id)),
                  )
                }
                accessibilityRole="button"
                hitSlop={8}
              >
                <Text style={styles.selectAll}>
                  {allSelected ? "Deselect All" : "Select All"}
                </Text>
              </Pressable>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <Text style={styles.empty}>Your library is empty.</Text>
        }
        renderItem={({ item, index }) => {
          const on = selected.has(item.id);
          return (
            <Pressable
              onPress={() => toggle(item.id)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={item.title}
              style={({ pressed }) => [
                styles.row,
                index === 0 && styles.first,
                index === scores.length - 1 && styles.last,
                pressed && styles.pressed,
              ]}
            >
              <SymbolView
                name={on ? "checkmark.circle.fill" : "circle"}
                size={22}
                tintColor={on ? Color.ios.systemBlue : Color.ios.tertiaryLabel}
              />
              <View style={styles.thumb}>
                <ScoreThumbnail score={item} compact />
              </View>
              <Text style={styles.title} numberOfLines={2}>
                {item.title}
              </Text>
            </Pressable>
          );
        }}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
      />
    </>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 40 },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginHorizontal: 4,
    marginBottom: 10,
  },
  intro: { fontSize: 15, color: Color.ios.secondaryLabel },
  selectAll: { fontSize: 15, color: Color.ios.link },
  empty: {
    fontSize: 15,
    color: Color.ios.secondaryLabel,
    textAlign: "center",
    marginTop: 40,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: Color.ios.secondarySystemGroupedBackground,
  },
  first: {
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    borderCurve: "continuous",
  },
  last: {
    borderBottomLeftRadius: 12,
    borderBottomRightRadius: 12,
    borderCurve: "continuous",
  },
  pressed: { backgroundColor: Color.ios.systemGray5 },
  thumb: { width: 33 },
  title: { flex: 1, fontSize: 17, color: Color.ios.label },
  separator: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 48,
    backgroundColor: Color.ios.separator,
  },
});
