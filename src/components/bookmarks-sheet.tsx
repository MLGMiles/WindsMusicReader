import { SymbolView } from "expo-symbols";
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { Bookmark } from "@/lib/storage";

/**
 * A score's bookmarks (named places such as movements or études): tap one to go there, add
 * one for the page on screen, hold one to rename or delete it.
 */
export function BookmarksSheet({
  visible,
  bookmarks,
  page,
  numPages,
  onGo,
  onChange,
  onClose,
}: {
  visible: boolean;
  bookmarks: Bookmark[];
  /** The page on screen (zero-based). */
  page: number;
  numPages: number;
  onGo: (page: number) => void;
  onChange: (bookmarks: Bookmark[]) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const sorted = [...bookmarks].sort((a, b) => a.page - b.page);

  const add = () =>
    Alert.prompt(
      "Add Bookmark",
      `A name for page ${page + 1}, e.g. “Mvt. II” or “Étude 12”.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Add",
          onPress: (name?: string) =>
            onChange([
              ...bookmarks,
              { name: name?.trim() || `Page ${page + 1}`, page },
            ]),
        },
      ],
      "plain-text",
    );

  const edit = (bookmark: Bookmark) =>
    Alert.alert(bookmark.name, `Page ${bookmark.page + 1}`, [
      {
        text: "Rename",
        onPress: () =>
          Alert.prompt(
            "Rename Bookmark",
            undefined,
            [
              { text: "Cancel", style: "cancel" },
              {
                text: "Save",
                onPress: (name?: string) =>
                  name?.trim() &&
                  onChange(
                    bookmarks.map((b) =>
                      b === bookmark ? { ...b, name: name.trim() } : b,
                    ),
                  ),
              },
            ],
            "plain-text",
            bookmark.name,
          ),
      },
      {
        text: `Move to Page ${page + 1}`,
        onPress: () =>
          onChange(bookmarks.map((b) => (b === bookmark ? { ...b, page } : b))),
      },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => onChange(bookmarks.filter((b) => b !== bookmark)),
      },
      { text: "Cancel", style: "cancel" },
    ]);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View style={[styles.sheet, { paddingBottom: insets.bottom + 12 }]}>
        <View style={styles.header}>
          <Text style={styles.title}>Bookmarks</Text>
          <Pressable onPress={onClose} hitSlop={8}>
            <Text style={styles.done}>Done</Text>
          </Pressable>
        </View>
        <Pressable
          onPress={add}
          style={({ pressed }) => [styles.addRow, pressed && { opacity: 0.6 }]}
        >
          <SymbolView name="bookmark.fill" size={18} tintColor="#0a84ff" />
          <Text style={styles.addText}>{`Add Bookmark for Page ${page + 1}`}</Text>
        </Pressable>
        <ScrollView contentContainerStyle={styles.list}>
          {sorted.length === 0 ? (
            <Text style={styles.empty}>
              No bookmarks yet. Add one for each movement or étude to jump
              straight to it.
            </Text>
          ) : null}
          {sorted.map((bookmark, i) => {
            const missing = bookmark.page >= numPages && numPages > 0;
            return (
              <Pressable
                key={`${bookmark.page}-${bookmark.name}-${i}`}
                onPress={() => {
                  if (missing) return;
                  onGo(bookmark.page);
                  onClose();
                }}
                onLongPress={() => edit(bookmark)}
                style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}
              >
                <Text style={styles.rowName} numberOfLines={1}>
                  {bookmark.name}
                </Text>
                <Text style={styles.rowPage}>
                  {missing ? "page removed" : `p. ${bookmark.page + 1}`}
                </Text>
                <Pressable onPress={() => edit(bookmark)} hitSlop={8}>
                  <SymbolView name="ellipsis.circle" size={20} tintColor="#8e8e93" />
                </Pressable>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: "#1c1c1e", paddingHorizontal: 16 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 16,
  },
  title: { color: "#fff", fontSize: 20, fontWeight: "700" },
  done: { color: "#0a84ff", fontSize: 17, fontWeight: "600" },
  addRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: "#2c2c2e",
  },
  addText: { color: "#0a84ff", fontSize: 16, fontWeight: "500" },
  list: { paddingTop: 12, gap: 8 },
  empty: { color: "#8e8e93", fontSize: 15, lineHeight: 21, paddingTop: 8 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: "#2c2c2e",
  },
  rowName: { flex: 1, color: "#fff", fontSize: 16 },
  rowPage: { color: "#8e8e93", fontSize: 14, fontVariant: ["tabular-nums"] },
});
