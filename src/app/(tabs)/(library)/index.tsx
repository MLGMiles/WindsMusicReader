import { Color, Link, router, Stack } from "expo-router";
import { useMemo, useState } from "react";
import { Alert, FlatList, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";

import { EmptyState } from "@/components/empty-state";
import { scoreSubtitle } from "@/components/score-row";
import { ScoreThumbnail } from "@/components/score-thumbnail";
import { useLibrary } from "@/lib/library-context";
import type { Score, ThumbnailSize } from "@/lib/storage";

export default function LibraryScreen() {
  const library = useLibrary();
  const [query, setQuery] = useState("");
  const { width } = useWindowDimensions();
  const size = library.settings.thumbnailSize;
  const minCardWidth = CARD_WIDTHS[size];
  const columns = Math.max(size === "large" ? 1 : 2, Math.floor((width - PADDING * 2 + GAP) / (minCardWidth + GAP)));

  const scores = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q ? library.scores.filter((s) => s.title.toLowerCase().includes(q)) : library.scores;
    return [...list].sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
  }, [library.scores, query]);

  const importScores = async () => {
    try {
      await library.importScores();
    } catch (error) {
      Alert.alert("Import failed", String(error));
    }
  };

  const rename = (score: Score) =>
    Alert.prompt(
      "Rename Score",
      undefined,
      (title) => title.trim() && library.renameScore(score.id, title.trim()),
      "plain-text",
      score.title
    );

  const remove = (score: Score) =>
    Alert.alert(`Delete “${score.title}”?`, "The PDF and its markings are removed from this device.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => library.deleteScore(score.id) },
    ]);

  const addToSetlist = (score: Score, setlistId: string) => {
    const setlist = library.getSetlist(setlistId);
    if (!setlist) return;
    library.setSetlistScores(setlistId, [...setlist.scoreIds, score.id]);
  };

  return (
    <>
      <FlatList
        key={`grid-${columns}`}
        data={scores}
        numColumns={columns}
        keyExtractor={(s) => s.id}
        contentInsetAdjustmentBehavior="automatic"
        columnWrapperStyle={styles.columns}
        contentContainerStyle={scores.length === 0 ? { flexGrow: 1 } : styles.grid}
        ListEmptyComponent={
          !library.loaded ? undefined : query ? (
            <EmptyState icon="magnifyingglass" title="No Results" message={`No scores match “${query}”.`} />
          ) : (
            <EmptyState
              icon="music.note.list"
              title="No Scores Yet"
              message="Import sheet music PDFs from the Files app, iCloud Drive or any other storage provider."
              actionLabel="Import PDFs"
              onAction={importScores}
            />
          )
        }
        renderItem={({ item }) => (
          <Link href={{ pathname: "/score/[id]", params: { id: item.id } }} asChild>
            <Link.Trigger>
              <Pressable
                style={({ pressed }) => [{ width: `${100 / columns}%` }, styles.cardSlot, pressed && { opacity: 0.6 }]}
              >
                <View style={styles.card}>
                  <View style={styles.shadow}>
                    <ScoreThumbnail score={item} />
                  </View>
                  <Text style={styles.title} numberOfLines={2}>
                    {item.title}
                  </Text>
                  <Text style={styles.subtitle} numberOfLines={1}>
                    {scoreSubtitle(item)}
                  </Text>
                </View>
              </Pressable>
            </Link.Trigger>
            <Link.Menu>
              <Link.MenuAction title="Rename" icon="pencil" onPress={() => rename(item)} />
              <Link.Menu title="Add to Setlist" icon="text.badge.plus">
                {library.setlists.length === 0 ? (
                  <Link.MenuAction title="No setlists yet" disabled onPress={() => {}} />
                ) : (
                  library.setlists.map((setlist) => (
                    <Link.MenuAction
                      key={setlist.id}
                      title={setlist.name}
                      onPress={() => addToSetlist(item, setlist.id)}
                    />
                  ))
                )}
              </Link.Menu>
              <Link.MenuAction title="Delete" icon="trash" destructive onPress={() => remove(item)} />
            </Link.Menu>
          </Link>
        )}
      />
      <Stack.SearchBar placeholder="Search scores" onChangeText={(e) => setQuery(e.nativeEvent.text)} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button icon="plus" onPress={importScores} />
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu icon="square.grid.2x2" title="Thumbnail Size">
          {SIZE_OPTIONS.map(({ value, label, icon }) => (
            <Stack.Toolbar.MenuAction
              key={value}
              icon={icon}
              isOn={size === value}
              onPress={() => library.updateSettings({ thumbnailSize: value })}
            >
              {label}
            </Stack.Toolbar.MenuAction>
          ))}
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
      <Stack.Toolbar placement="bottom">
        <Stack.Toolbar.Spacer />
        <Stack.Toolbar.Button icon="gearshape" onPress={() => router.push("/settings")} />
      </Stack.Toolbar>
    </>
  );
}

const PADDING = 16;
const GAP = 16;
/** Minimum card width per thumbnail size; the grid fits as many columns as it can. */
const CARD_WIDTHS: Record<ThumbnailSize, number> = { small: 105, medium: 150, large: 220 };

const SIZE_OPTIONS = [
  { value: "small", label: "Small", icon: "square.grid.3x3" },
  { value: "medium", label: "Medium", icon: "square.grid.2x2" },
  { value: "large", label: "Large", icon: "square" },
] as const;

const styles = StyleSheet.create({
  grid: { paddingHorizontal: PADDING - GAP / 2, paddingTop: 8, paddingBottom: 24, rowGap: 22 },
  columns: { alignItems: "flex-start" },
  cardSlot: { paddingHorizontal: GAP / 2 },
  card: { gap: 4 },
  shadow: {
    borderRadius: 6,
    boxShadow: "0 1px 4px rgba(0, 0, 0, 0.18)",
    marginBottom: 6,
  },
  title: { fontSize: 15, fontWeight: "600", color: Color.ios.label },
  subtitle: { fontSize: 12, color: Color.ios.secondaryLabel, fontVariant: ["tabular-nums"] },
});
