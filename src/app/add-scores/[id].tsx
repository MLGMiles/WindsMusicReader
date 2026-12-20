import { Color, router, Stack, useLocalSearchParams } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useMemo } from "react";
import { FlatList, Pressable } from "react-native";

import { EmptyState } from "@/components/empty-state";
import { ListRow, Separator } from "@/components/score-row";
import { ScoreThumbnail } from "@/components/score-thumbnail";
import { useLibrary } from "@/lib/library-context";

/** Modal for adding library scores to a setlist. Tapping toggles membership. */
export default function AddScoresScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const library = useLibrary();
  const setlist = library.getSetlist(id);

  const scores = useMemo(
    () => [...library.scores].sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true })),
    [library.scores]
  );

  if (!setlist) return null;

  const toggle = (scoreId: string) => {
    const ids = setlist.scoreIds.includes(scoreId)
      ? setlist.scoreIds.filter((s) => s !== scoreId)
      : [...setlist.scoreIds, scoreId];
    library.setSetlistScores(setlist.id, ids);
  };

  return (
    <>
      <FlatList
        data={scores}
        keyExtractor={(s) => s.id}
        contentInsetAdjustmentBehavior="automatic"
        ItemSeparatorComponent={Separator}
        contentContainerStyle={scores.length === 0 ? { flexGrow: 1 } : undefined}
        ListEmptyComponent={
          <EmptyState icon="music.note.list" title="No Scores" message="Import PDFs in the Library tab first." />
        }
        renderItem={({ item }) => {
          const added = setlist.scoreIds.includes(item.id);
          return (
            <Pressable onPress={() => toggle(item.id)} style={({ pressed }) => pressed && { opacity: 0.6 }}>
              <ListRow
                title={item.title}
                image={<ScoreThumbnail score={item} compact />}
                trailing={
                  <SymbolView
                    name={added ? "checkmark.circle.fill" : "circle"}
                    size={22}
                    tintColor={added ? Color.ios.systemBlue : Color.ios.tertiaryLabel}
                  />
                }
              />
            </Pressable>
          );
        }}
      />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button variant="done" onPress={() => router.back()}>
          Done
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
    </>
  );
}
