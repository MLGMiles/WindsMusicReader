import { Color, Link, router, Stack } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EmptyState } from "@/components/empty-state";
import { scoreSubtitle } from "@/components/score-row";
import { ScoreThumbnail } from "@/components/score-thumbnail";
import { SyncProgressBar } from "@/components/sync-progress";
import { BusyOverlay } from "@/components/busy-overlay";
import { useShareScore } from "@/components/share-score";
import { useOpenSharedSetlist } from "@/components/shared-setlist";
import { useLibrary } from "@/lib/library-context";
import { useSync } from "@/lib/sync-context";
import type { Score, ThumbnailSize } from "@/lib/storage";

export default function LibraryScreen() {
  const library = useLibrary();
  const sync = useSync();
  const [query, setQuery] = useState("");
  /** Show only one composer's scores, or only scores with a tag. */
  const [filter, setFilter] = useState<{ composer?: string; tag?: string }>({});
  const composers = useMemo(
    () =>
      [...new Set(library.scores.map((s) => s.composer).filter((c): c is string => !!c))].sort(
        (a, b) => a.localeCompare(b),
      ),
    [library.scores],
  );
  const tags = useMemo(
    () => [...new Set(library.scores.flatMap((s) => s.tags ?? []))].sort((a, b) => a.localeCompare(b)),
    [library.scores],
  );
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const size = library.settings.thumbnailSize;
  // iPad (or any large screen) gets bigger cards than iPhone for the same size setting.
  const tablet =
    (Platform.OS === "ios" && Platform.isPad) || Math.min(width, height) >= 600;
  // Width the grid can use: the screen minus the notch / home-indicator areas in landscape.
  const gridWidth =
    width - insets.left - insets.right - (PADDING - GAP / 2) * 2;
  const columns = Math.max(
    1,
    Math.round(
      gridWidth / (tablet ? TABLET_CARD_WIDTHS : PHONE_CARD_WIDTHS)[size],
    ),
  );
  // Exact pixel width per card: percentages break inside the link wrapper of each card.
  const slotWidth = Math.floor(gridWidth / columns);

  const sort = library.settings.librarySort;
  const scores = useMemo(() => {
    // Every word must match the title, composer or a tag.
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const list = library.scores.filter((s) => {
      if (filter.composer && s.composer !== filter.composer) return false;
      if (filter.tag && !s.tags?.includes(filter.tag)) return false;
      if (!words.length) return true;
      const text = [s.title, s.composer ?? "", ...(s.tags ?? [])].join(" ").toLowerCase();
      return words.every((w) => text.includes(w));
    });
    const byName = (a: Score, b: Score) =>
      a.title.localeCompare(b.title, undefined, { numeric: true });
    const sorted = [...list];
    switch (sort) {
      case "recent":
        // Most recently opened first; never-opened scores after, newest added first.
        sorted.sort(
          (a, b) =>
            (b.openedAt ?? 0) - (a.openedAt ?? 0) || b.addedAt - a.addedAt,
        );
        break;
      case "added":
        sorted.sort((a, b) => b.addedAt - a.addedAt || byName(a, b));
        break;
      case "za":
        sorted.sort((a, b) => byName(b, a));
        break;
      default:
        sorted.sort(byName);
    }
    return sorted;
  }, [library.scores, query, sort, filter]);
  const filterLabel = filter.composer ?? filter.tag;
  const openShared = useOpenSharedSetlist();

  const share = useShareScore();

  const importScores = async () => {
    try {
      const ids = await library.importScores();
      // Ask whether to use the name found in each score or a custom one.
      if (ids.length) {
        router.push({
          pathname: "/name-scores",
          params: { ids: ids.join(",") },
        });
      }
    } catch (error) {
      Alert.alert("Import failed", String(error));
    }
  };

  /** Makes a setlist with this score in it (the Setlists tab appears once one exists). */
  const newSetlistWith = (score: Score) =>
    Alert.prompt("New Setlist", undefined, (name) => {
      if (!name.trim()) return;
      const id = library.createSetlist(name.trim());
      library.setSetlistScores(id, [score.id]);
    });

  const remove = (score: Score) =>
    Alert.alert(
      `Delete “${score.title}”?`,
      "The PDF and its markings are removed from this device.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => library.deleteScore(score.id),
        },
      ],
    );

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
        // FlatList throws if columnWrapperStyle is set on a single-column list (Large thumbnails on iPhone).
        columnWrapperStyle={columns > 1 ? styles.columns : undefined}
        contentContainerStyle={
          scores.length === 0
            ? { flexGrow: 1 }
            : [
                styles.grid,
                {
                  paddingLeft: insets.left + PADDING - GAP / 2,
                  paddingRight: insets.right + PADDING - GAP / 2,
                },
              ]
        }
        ListHeaderComponent={
          filterLabel ? (
            <Pressable
              onPress={() => setFilter({})}
              accessibilityLabel={`Showing ${filterLabel}. Tap to show all scores.`}
              style={({ pressed }) => [styles.filterChip, pressed && { opacity: 0.6 }]}
            >
              <Text style={styles.filterText}>{`${filterLabel}  ✕`}</Text>
            </Pressable>
          ) : sync.status.state !== "syncing" ? undefined : sync.status.manual ? (
            <View style={styles.syncBar}>
              <SyncProgressBar progress={sync.status.progress} />
            </View>
          ) : (
            // Automatic syncs: just a small sign that something is happening.
            <View
              style={styles.syncIcon}
              accessible
              accessibilityLabel="Syncing"
            >
              <ActivityIndicator size="small" />
              <Text style={styles.syncIconText}>Syncing</Text>
            </View>
          )
        }
        ListEmptyComponent={
          !library.loaded ? undefined : query || filterLabel ? (
            <EmptyState
              icon="magnifyingglass"
              title="No Results"
              message={
                query ? `No scores match “${query}”.` : `No scores for “${filterLabel}”.`
              }
            />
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
        // Re-render the cells when the card width or size setting changes.
        extraData={`${slotWidth}-${size}`}
        renderItem={({ item }) => (
          // The width lives on a plain wrapper: Link's asChild merging drops function styles
          // (like Pressable's pressed style), which is why the size setting used to do nothing.
          <View style={[styles.cardSlot, { width: slotWidth }]}>
            <Link
              href={{ pathname: "/score/[id]", params: { id: item.id } }}
              asChild
            >
              <Link.Trigger>
                <Pressable style={styles.pressable}>
                  <View style={styles.card}>
                    <View style={styles.shadow}>
                      <ScoreThumbnail score={item} />
                    </View>
                    <Text
                      style={[
                        styles.title,
                        size === "small" && styles.titleSmall,
                      ]}
                      numberOfLines={2}
                    >
                      {item.title}
                    </Text>
                    <Text style={styles.subtitle} numberOfLines={1}>
                      {scoreSubtitle(item)}
                    </Text>
                  </View>
                </Pressable>
              </Link.Trigger>
              <Link.Menu>
                <Link.MenuAction
                  title="Edit Title, Composer & Tags"
                  icon="pencil"
                  onPress={() =>
                    router.push({
                      pathname: "/edit-score/[id]",
                      params: { id: item.id },
                    })
                  }
                />
                <Link.MenuAction
                  title="Rotate, Reorder & Duplicate Pages"
                  icon="square.grid.2x2"
                  onPress={() =>
                    router.push({
                      pathname: "/edit-pages/[id]",
                      params: { id: item.id },
                    })
                  }
                />
                <Link.MenuAction
                  title="Share PDF…"
                  icon="square.and.arrow.up"
                  onPress={() => share.ask(item)}
                />
                <Link.Menu title="Add to Setlist" icon="text.badge.plus">
                  {library.setlists.map((setlist) => (
                    <Link.MenuAction
                      key={setlist.id}
                      title={setlist.name}
                      onPress={() => addToSetlist(item, setlist.id)}
                    />
                  ))}
                  <Link.MenuAction
                    title="New Setlist…"
                    icon="plus"
                    onPress={() => newSetlistWith(item)}
                  />
                </Link.Menu>
                <Link.MenuAction
                  title="Delete"
                  icon="trash"
                  destructive
                  onPress={() => remove(item)}
                />
              </Link.Menu>
            </Link>
          </View>
        )}
      />
      <Stack.SearchBar
        placeholder="Search titles, composers, tags"
        onChangeText={(e) => setQuery(e.nativeEvent.text)}
      />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Menu icon="plus" title="Add Scores">
          <Stack.Toolbar.MenuAction icon="doc.badge.plus" onPress={importScores}>
            Import PDFs
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction icon="doc.viewfinder" onPress={() => router.push("/scan")}>
            Scan Paper Music
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction
            icon="magnifyingglass"
            onPress={() =>
              WebBrowser.openBrowserAsync("https://imslp.org/").catch(() => {})
            }
          >
            Find Free Scores…
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction icon="person.2" onPress={openShared.open}>
            Open a Shared Setlist…
          </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
      <BusyOverlay message={share.busy ?? openShared.busy} />
      <Stack.Toolbar placement="right">
        {composers.length || tags.length ? (
          <Stack.Toolbar.Menu
            icon={
              filterLabel
                ? "line.3.horizontal.decrease.circle.fill"
                : "line.3.horizontal.decrease.circle"
            }
            title="Filter"
          >
            <Stack.Toolbar.MenuAction isOn={!filterLabel} onPress={() => setFilter({})}>
              All Scores
            </Stack.Toolbar.MenuAction>
            {composers.length ? (
              <Stack.Toolbar.Menu title="Composer" icon="person">
                {composers.map((composer) => (
                  <Stack.Toolbar.MenuAction
                    key={composer}
                    isOn={filter.composer === composer}
                    onPress={() => setFilter({ composer })}
                  >
                    {composer}
                  </Stack.Toolbar.MenuAction>
                ))}
              </Stack.Toolbar.Menu>
            ) : null}
            {tags.length ? (
              <Stack.Toolbar.Menu title="Tag" icon="tag">
                {tags.map((tag) => (
                  <Stack.Toolbar.MenuAction
                    key={tag}
                    isOn={filter.tag === tag}
                    onPress={() => setFilter({ tag })}
                  >
                    {tag}
                  </Stack.Toolbar.MenuAction>
                ))}
              </Stack.Toolbar.Menu>
            ) : null}
          </Stack.Toolbar.Menu>
        ) : null}
        <Stack.Toolbar.Menu icon="arrow.up.arrow.down" title="Sort By">
          {SORT_OPTIONS.map(({ value, label, icon }) => (
            <Stack.Toolbar.MenuAction
              key={value}
              icon={icon}
              isOn={sort === value}
              onPress={() => library.updateSettings({ librarySort: value })}
            >
              {label}
            </Stack.Toolbar.MenuAction>
          ))}
        </Stack.Toolbar.Menu>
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
        {/* In the top bar so the tab bar never covers it on iPhone. */}
        <Stack.Toolbar.Button
          icon="gearshape"
          onPress={() => router.push("/settings")}
        />
      </Stack.Toolbar>
    </>
  );
}

const PADDING = 16;
const GAP = 16;
/**
 * Target card width per thumbnail size; the grid picks the column count closest to it.
 * iPhone portrait (~390pt): small 4, medium 3, large 2 columns.
 * iPad portrait (~820pt): small 6, medium 5, large 3 columns. More columns in landscape.
 */
const PHONE_CARD_WIDTHS: Record<ThumbnailSize, number> = {
  small: 90,
  medium: 125,
  large: 185,
};
const TABLET_CARD_WIDTHS: Record<ThumbnailSize, number> = {
  small: 130,
  medium: 175,
  large: 260,
};

const SORT_OPTIONS = [
  { value: "recent", label: "Last Used", icon: "clock" },
  { value: "added", label: "Date Added", icon: "calendar" },
  { value: "az", label: "Name (A to Z)", icon: "textformat" },
  { value: "za", label: "Name (Z to A)", icon: "textformat" },
] as const;

const SIZE_OPTIONS = [
  { value: "small", label: "Small", icon: "square.grid.3x3" },
  { value: "medium", label: "Medium", icon: "square.grid.2x2" },
  { value: "large", label: "Large", icon: "square" },
] as const;

const styles = StyleSheet.create({
  // Extra bottom room so the last row clears the tab bar on iPhone.
  grid: { paddingTop: 8, paddingBottom: 48, rowGap: 22 },
  columns: { alignItems: "flex-start" },
  cardSlot: { paddingHorizontal: GAP / 2 },
  pressable: { width: "100%" },
  syncBar: { paddingHorizontal: GAP / 2, paddingBottom: 12 },
  syncIcon: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingBottom: 8,
  },
  syncIconText: { fontSize: 12, color: Color.ios.secondaryLabel },
  filterChip: {
    alignSelf: "flex-start",
    marginHorizontal: GAP / 2,
    marginBottom: 12,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: Color.ios.systemBlue,
  },
  filterText: { color: "#fff", fontSize: 14, fontWeight: "600" },
  card: { gap: 4 },
  shadow: {
    borderRadius: 6,
    boxShadow: "0 1px 4px rgba(0, 0, 0, 0.18)",
    marginBottom: 6,
  },
  title: { fontSize: 15, fontWeight: "600", color: Color.ios.label },
  titleSmall: { fontSize: 13 },
  subtitle: {
    fontSize: 12,
    color: Color.ios.secondaryLabel,
    fontVariant: ["tabular-nums"],
  },
});
