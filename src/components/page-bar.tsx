import { Image } from "expo-image";
import { SymbolView } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import {
  FlatList,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const TILE_WIDTH = 54;
const TILE_HEIGHT = 72;
const GAP = 8;
const ITEM = TILE_WIDTH + GAP;

type Props = {
  numPages: number;
  /** Pages shown now (zero-based): one, or two side by side. */
  current: number[];
  /** Page pictures received so far, by page index (data: URLs). */
  thumbs: Record<number, string>;
  /** Asks for pictures of these pages (already-requested ones are ignored by the caller). */
  onRequest: (indexes: number[]) => void;
  onSelect: (index: number) => void;
  /** Opens the page editor (rotate, reorder, duplicate). */
  onEdit: () => void;
};

/**
 * A strip of every page along the bottom of the reader (shown with the top bar): scroll
 * through the whole score and tap a page to go straight to it.
 */
export function PageBar({
  numPages,
  current,
  thumbs,
  onRequest,
  onSelect,
  onEdit,
}: Props) {
  const insets = useSafeAreaInsets();
  const list = useRef<FlatList<number>>(null);
  const [width, setWidth] = useState(0);
  const pages = Array.from({ length: numPages }, (_, i) => i);
  const first = current[0] ?? 0;

  /** Pictures for the pages in view, plus a few either side. */
  const requestAround = (offset: number, viewWidth: number) => {
    const from = Math.max(0, Math.floor(offset / ITEM) - 3);
    const to = Math.min(numPages - 1, Math.ceil((offset + viewWidth) / ITEM) + 3);
    const wanted: number[] = [];
    for (let i = from; i <= to; i++) if (!thumbs[i]) wanted.push(i);
    if (wanted.length) onRequest(wanted);
  };

  // Keep the current page in the middle of the strip.
  useEffect(() => {
    if (!width || !numPages) return;
    const offset = Math.max(0, first * ITEM - width / 2 + ITEM / 2);
    list.current?.scrollToOffset({ offset, animated: true });
  }, [first, width, numPages]);

  if (!numPages) return null;

  return (
    <View
      style={[
        styles.bar,
        {
          paddingBottom: insets.bottom + 8,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        },
      ]}
    >
      <Pressable
        onPress={onEdit}
        accessibilityRole="button"
        accessibilityLabel="Edit pages: rotate, reorder or duplicate"
        style={({ pressed }) => [styles.edit, pressed && { opacity: 0.6 }]}
      >
        <SymbolView name="square.grid.2x2" size={18} tintColor="#fff" />
        <Text style={styles.editText}>Edit Pages</Text>
      </Pressable>
      <FlatList
        style={{ flex: 1 }}
        ref={list}
        horizontal
        data={pages}
        keyExtractor={String}
        extraData={thumbs}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.content}
        getItemLayout={(_, index) => ({
          length: ITEM,
          offset: ITEM * index + 12,
          index,
        })}
        initialNumToRender={16}
        windowSize={7}
        onLayout={(e) => {
          const w = e.nativeEvent.layout.width;
          setWidth(w);
          requestAround(Math.max(0, first * ITEM - w / 2), w);
        }}
        onScroll={(e: NativeSyntheticEvent<NativeScrollEvent>) =>
          requestAround(
            e.nativeEvent.contentOffset.x,
            e.nativeEvent.layoutMeasurement.width,
          )
        }
        scrollEventThrottle={200}
        renderItem={({ item }) => {
          const active = current.includes(item);
          return (
            <Pressable
              onPress={() => onSelect(item)}
              accessibilityRole="button"
              accessibilityLabel={`Page ${item + 1}`}
              accessibilityState={{ selected: active }}
              style={styles.item}
            >
              <View style={[styles.tile, active && styles.tileActive]}>
                {thumbs[item] ? (
                  <Image
                    source={{ uri: thumbs[item] }}
                    style={StyleSheet.absoluteFill}
                    contentFit="contain"
                  />
                ) : null}
              </View>
              <Text style={[styles.number, active && styles.numberActive]}>
                {item + 1}
              </Text>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  edit: {
    width: 64,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: "rgba(255,255,255,0.25)",
    marginBottom: 14,
  },
  editText: { color: "#fff", fontSize: 10, textAlign: "center" },
  bar: {
    flexDirection: "row",
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: 10,
    backgroundColor: "rgba(28, 28, 30, 0.92)",
  },
  content: { paddingHorizontal: 12 },
  item: { width: ITEM, alignItems: "center", gap: 4 },
  tile: {
    width: TILE_WIDTH,
    height: TILE_HEIGHT,
    borderRadius: 4,
    backgroundColor: "#f2f2f2",
    overflow: "hidden",
    borderWidth: 2,
    borderColor: "transparent",
  },
  tileActive: { borderColor: "#0a84ff" },
  number: {
    color: "rgba(255,255,255,0.7)",
    fontSize: 11,
    fontVariant: ["tabular-nums"],
  },
  numberActive: { color: "#fff", fontWeight: "700" },
});
