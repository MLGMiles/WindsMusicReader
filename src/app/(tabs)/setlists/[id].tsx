import { Color, router, Stack, useLocalSearchParams } from "expo-router";
import type { SFSymbol } from "expo-symbols";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { type ColorValue, FlatList, Pressable, StyleSheet, Text, View } from "react-native";

import { BusyOverlay } from "@/components/busy-overlay";
import { EmptyState } from "@/components/empty-state";
import { useShareSetlist } from "@/components/shared-setlist";
import { ListRow, scoreSubtitle, Separator } from "@/components/score-row";
import { ScoreThumbnail } from "@/components/score-thumbnail";
import { useLibrary } from "@/lib/library-context";

export default function SetlistScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const library = useLibrary();
  const [editing, setEditing] = useState(false);
  const setlist = library.getSetlist(id);
  const sharing = useShareSetlist();

  if (!setlist) {
    return library.loaded ? (
      <EmptyState icon="questionmark.folder" title="Setlist Not Found" message="It may have been deleted." />
    ) : null;
  }

  // Scores that were deleted from the library are skipped.
  const entries = setlist.scoreIds
    .map((scoreId, index) => ({ index, score: library.getScore(scoreId) }))
    .filter((e) => e.score !== undefined);

  const open = (position: number) =>
    router.push({
      pathname: "/score/[id]",
      params: { id: setlist.scoreIds[position], setlist: setlist.id, pos: String(position), start: "first" },
    });

  const move = (from: number, to: number) => {
    if (to < 0 || to >= setlist.scoreIds.length) return;
    const ids = [...setlist.scoreIds];
    const [moved] = ids.splice(from, 1);
    ids.splice(to, 0, moved);
    library.setSetlistScores(setlist.id, ids);
  };

  const removeAt = (index: number) =>
    library.setSetlistScores(
      setlist.id,
      setlist.scoreIds.filter((_, i) => i !== index)
    );

  const addScores = () => router.push({ pathname: "/add-scores/[id]", params: { id: setlist.id } });

  return (
    <>
      <Stack.Screen options={{ title: setlist.name }} />
      <FlatList
        data={entries}
        keyExtractor={(e) => `${e.index}-${e.score!.id}`}
        contentInsetAdjustmentBehavior="automatic"
        ItemSeparatorComponent={Separator}
        contentContainerStyle={entries.length === 0 ? { flexGrow: 1 } : undefined}
        ListEmptyComponent={
          <EmptyState
            icon="music.note.list"
            title="Empty Setlist"
            message="Add scores from your library in the order you'll play them."
            actionLabel="Add Scores"
            onAction={addScores}
          />
        }
        renderItem={({ item, index: position }) => {
          const row = (
            <ListRow
              title={item.score!.title}
              subtitle={scoreSubtitle(item.score!)}
              image={
                <View style={styles.numbered}>
                  <Text style={styles.number}>{position + 1}</Text>
                  <ScoreThumbnail score={item.score!} compact />
                </View>
              }
              trailing={
                editing ? (
                  <View style={styles.editButtons}>
                    <IconButton
                      icon="arrow.up"
                      disabled={item.index === 0}
                      onPress={() => move(item.index, item.index - 1)}
                    />
                    <IconButton
                      icon="arrow.down"
                      disabled={item.index === setlist.scoreIds.length - 1}
                      onPress={() => move(item.index, item.index + 1)}
                    />
                    <IconButton icon="minus.circle.fill" tint={Color.ios.systemRed} onPress={() => removeAt(item.index)} />
                  </View>
                ) : null
              }
            />
          );
          return editing ? (
            row
          ) : (
            <Pressable onPress={() => open(item.index)} style={({ pressed }) => pressed && { opacity: 0.6 }}>
              {row}
            </Pressable>
          );
        }}
      />
      <Stack.Toolbar placement="right">
        {entries.length > 0 && !editing ? (
          <Stack.Toolbar.Button
            icon="person.2.badge.plus"
            accessibilityLabel="Share with bandmates"
            onPress={() => sharing.share(setlist)}
          />
        ) : null}
        <Stack.Toolbar.Button icon="plus" onPress={addScores} />
        <Stack.Toolbar.Button onPress={() => setEditing((e) => !e)} variant={editing ? "done" : "plain"}>
          {editing ? "Done" : "Edit"}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      {entries.length > 0 && !editing ? (
        <Stack.Toolbar placement="bottom">
          <Stack.Toolbar.Spacer />
          <Stack.Toolbar.Button icon="play.fill" onPress={() => open(entries[0].index)}>
            Play from Start
          </Stack.Toolbar.Button>
          <Stack.Toolbar.Spacer />
        </Stack.Toolbar>
      ) : null}
      <BusyOverlay message={sharing.busy} />
    </>
  );
}

function IconButton({
  icon,
  onPress,
  disabled,
  tint,
}: {
  icon: SFSymbol;
  onPress: () => void;
  disabled?: boolean;
  tint?: ColorValue;
}) {
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={6} style={styles.iconButton}>
      <SymbolView
        name={icon}
        size={20}
        tintColor={disabled ? Color.ios.quaternaryLabel : (tint ?? Color.ios.systemBlue)}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  number: {
    minWidth: 22,
    textAlign: "right",
    fontSize: 17,
    fontWeight: "600",
    color: Color.ios.systemBlue,
    fontVariant: ["tabular-nums"],
  },
  numbered: { flexDirection: "row", alignItems: "center", gap: 10 },
  editButtons: { flexDirection: "row", gap: 4 },
  iconButton: { padding: 6 },
});
