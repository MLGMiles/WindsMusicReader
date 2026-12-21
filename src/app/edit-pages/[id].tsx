import { Image } from "expo-image";
import { Color, router, Stack, useLocalSearchParams } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  WebView as RNWebView,
  type WebViewMessageEvent,
} from "react-native-webview";

import { useLibrary } from "@/lib/library-context";
import {
  type Annotations,
  joinLayout,
  loadAnnotations,
  type Marking,
  type PageOrder,
  readScoreBase64,
  saveAnnotations,
  splitLayout,
  type ScoreExtras,
} from "@/lib/storage";
import { VIEWER_HTML } from "@/viewer/viewer-html.generated";

const WebView = RNWebView<object>;
type WebViewHandle = InstanceType<typeof RNWebView<object>>;
const SOURCE = { html: VIEWER_HTML };

/** One page as shown. `from` is its position before editing (for moving its markings along). */
type Entry = { key: number; p: number; r: number; from: number };

let nextKey = 1;

/** Turns a page's markings with the page (coordinates are fractions of the page). */
function rotateMarkings(items: Marking[] | undefined, degrees: number) {
  const turns = (((degrees / 90) % 4) + 4) % 4;
  if (!items || turns === 0) return items ? [...items] : undefined;
  const turn = (x: number, y: number): [number, number] =>
    turns === 1 ? [1 - y, x] : turns === 2 ? [1 - x, 1 - y] : [y, 1 - x];
  const r4 = (n: number) => Math.round(n * 10000) / 10000;
  return items.map((item) => {
    if ("x" in item) {
      const [x, y] = turn(item.x, item.y);
      return { ...item, x: r4(x), y: r4(y) };
    }
    const p: number[] = [];
    for (let i = 0; i + 1 < item.p.length; i += 2) {
      const [x, y] = turn(item.p[i], item.p[i + 1]);
      p.push(r4(x), r4(y));
    }
    return { ...item, p };
  });
}

/** Rotate, reorder, duplicate and remove pages. The PDF itself isn't changed. */
export default function EditPagesScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const library = useLibrary();
  const score = library.getScore(id);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();

  const webView = useRef<WebViewHandle>(null);
  const saved = useRef<{
    annotations: Annotations;
    layout: PageOrder | null;
    extras: ScoreExtras;
  }>({
    annotations: {},
    layout: null,
    extras: {},
  });
  const requested = useRef(false);
  /** Pages in the PDF file itself. */
  const pdfPageCount = useRef(0);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);

  const run = (js: string) =>
    webView.current?.injectJavaScript(`${js}; true;`);

  const start = useRef<{ data: string } | null>(null);
  const ready = useRef(false);
  const openWhenReady = () => {
    if (!ready.current || !start.current) return;
    const { data } = start.current;
    start.current = null;
    run(`window.viewer.open(${JSON.stringify(data)}, {})`);
  };

  const openLoaded = useEffectEvent(openWhenReady);
  useEffect(() => {
    let cancelled = false;
    Promise.all([readScoreBase64(id), loadAnnotations(id)])
      .then(([data, raw]) => {
        if (cancelled) return;
        saved.current = splitLayout(raw);
        start.current = { data };
        openLoaded();
      })
      .catch((e) => setError(String(e)));
    return () => {
      cancelled = true;
    };
  }, [id]);

  const onMessage = (event: WebViewMessageEvent) => {
    let message: {
      type: string;
      numPages?: number;
      index?: number;
      data?: string;
      message?: string;
    };
    try {
      message = JSON.parse(event.nativeEvent.data);
    } catch {
      return;
    }
    if (message.type === "ready") {
      ready.current = true;
      openWhenReady();
    } else if (message.type === "loaded" && message.numPages) {
      const pdfPages = message.numPages;
      pdfPageCount.current = pdfPages;
      const layout =
        saved.current.layout?.filter((e) => e.p < pdfPages) ??
        Array.from({ length: pdfPages }, (_, p) => ({ p, r: 0 }));
      setEntries(
        layout.map((e, i) => ({ key: nextKey++, p: e.p, r: e.r || 0, from: i })),
      );
      if (!requested.current) {
        requested.current = true;
        run(
          `window.viewer.sourceThumbs(${JSON.stringify(Array.from({ length: pdfPages }, (_, i) => i))}, 110)`,
        );
      }
    } else if (
      message.type === "sourceThumb" &&
      message.index !== undefined &&
      message.data
    ) {
      const { index, data } = message;
      setThumbs((all) => ({ ...all, [index]: data }));
    } else if (message.type === "error" && message.message && !entries) {
      setError(message.message);
    }
  };

  const original = saved.current.layout;
  const originalTurn = (from: number) => original?.[from]?.r ?? 0;

  const save = async () => {
    if (!entries) return router.back();
    const layout: PageOrder = entries.map((e) => ({ p: e.p, r: e.r }));
    const isPlain = layout.every((e, i) => e.p === i && e.r === 0);
    const pdfPages = pdfPageCount.current;
    const annotations: Annotations = {};
    entries.forEach((e, i) => {
      const moved = rotateMarkings(
        saved.current.annotations[String(e.from)],
        e.r - originalTurn(e.from),
      );
      if (moved?.length) annotations[String(i)] = moved;
    });
    // Jump links follow their target page to its new place (the first copy, if duplicated).
    const newIndex = new Map<number, number>();
    entries.forEach((e, i) => {
      if (!newIndex.has(e.from)) newIndex.set(e.from, i);
    });
    for (const items of Object.values(annotations))
      for (const [n, item] of items.entries())
        if ("t" in item && item.t === "link")
          items[n] = {
            ...item,
            to: newIndex.get(item.to) ?? Math.min(item.to, entries.length - 1),
          };
    // Bookmarks follow their page too.
    const extras = { ...saved.current.extras };
    if (Array.isArray(extras.bookmarks))
      extras.bookmarks = extras.bookmarks.map((b) => ({
        ...b,
        page: newIndex.get(b.page) ?? Math.min(b.page, entries.length - 1),
      }));
    try {
      await saveAnnotations(
        id,
        joinLayout(
          annotations,
          isPlain && layout.length === pdfPages ? null : layout,
          extras,
        ),
      );
      library.markAnnotationsChanged(id);
      library.updateScoreLocal(id, {
        layoutVersion: Date.now(),
        pageCount: layout.length,
      });
      if ((score?.lastPage ?? 0) >= layout.length)
        library.setLastPage(id, layout.length - 1);
      router.back();
    } catch (e) {
      Alert.alert("Could not save the pages", String(e));
    }
  };

  const update = (fn: (all: Entry[]) => Entry[]) =>
    setEntries((all) => (all ? fn(all) : all));

  const rotate = (degrees: number) =>
    update((all) =>
      all.map((e) =>
        selected.has(e.key) ? { ...e, r: (((e.r + degrees) % 360) + 360) % 360 } : e,
      ),
    );

  const duplicate = () => {
    const copies = new Set<number>();
    update((all) =>
      all.flatMap((e) => {
        if (!selected.has(e.key)) return [e];
        const copy = { ...e, key: nextKey++ };
        copies.add(copy.key);
        return [e, copy];
      }),
    );
    setSelected(copies);
  };

  const move = (direction: -1 | 1) =>
    update((all) => {
      const list = [...all];
      const order =
        direction < 0
          ? list.map((_, i) => i)
          : list.map((_, i) => list.length - 1 - i);
      for (const i of order) {
        const j = i + direction;
        if (!selected.has(list[i].key) || j < 0 || j >= list.length) continue;
        if (selected.has(list[j].key)) continue; // blocked by another selected page at the edge
        [list[i], list[j]] = [list[j], list[i]];
      }
      return list;
    });

  const remove = () => {
    if (!entries) return;
    if (selected.size >= entries.length) {
      Alert.alert("Keep at least one page", "A score needs at least one page.");
      return;
    }
    update((all) => all.filter((e) => !selected.has(e.key)));
    setSelected(new Set());
  };

  const toggle = (key: number) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const columns = Math.max(3, Math.floor((width - 24) / 120));
  const tileWidth = (width - 24 - (columns - 1) * 10) / columns;
  const none = selected.size === 0;

  return (
    <>
      <Stack.Screen
        options={{ title: score ? `Pages – ${score.title}` : "Edit Pages" }}
      />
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

      <View style={styles.hidden} pointerEvents="none">
        <WebView
          ref={webView}
          source={SOURCE}
          originWhitelist={["*"]}
          onMessage={onMessage}
        />
      </View>

      {!entries ? (
        <View style={styles.center}>
          {error ? (
            <Text style={styles.hint}>{error}</Text>
          ) : (
            <ActivityIndicator />
          )}
        </View>
      ) : (
        <FlatList
          data={entries}
          key={columns}
          numColumns={columns}
          keyExtractor={(e) => String(e.key)}
          extraData={{ selected, thumbs }}
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={[
            styles.grid,
            { paddingBottom: insets.bottom + 90 },
          ]}
          columnWrapperStyle={{ gap: 10 }}
          ListHeaderComponent={
            <View style={styles.header}>
              <Text style={styles.hint}>
                Tap pages to select them, then rotate, move, duplicate or
                remove them below. Markings move and turn with their pages. The
                PDF file itself isn’t changed.
              </Text>
              <Pressable
                onPress={() =>
                  setSelected(
                    selected.size === entries.length
                      ? new Set()
                      : new Set(entries.map((e) => e.key)),
                  )
                }
                hitSlop={8}
                accessibilityRole="button"
              >
                <Text style={styles.selectAll}>
                  {selected.size === entries.length ? "Deselect All" : "Select All"}
                </Text>
              </Pressable>
            </View>
          }
          renderItem={({ item, index }) => {
            const on = selected.has(item.key);
            const sideways = item.r % 180 !== 0;
            return (
              <Pressable
                onPress={() => toggle(item.key)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={`Page ${index + 1}${item.r ? `, turned ${item.r} degrees` : ""}`}
                style={{ width: tileWidth, alignItems: "center", gap: 4 }}
              >
                <View
                  style={[
                    styles.tile,
                    { width: tileWidth, height: tileWidth * 1.3 },
                    on && styles.tileOn,
                  ]}
                >
                  {thumbs[item.p] ? (
                    <Image
                      source={{ uri: thumbs[item.p] }}
                      contentFit="contain"
                      style={{
                        width: sideways ? tileWidth * 1.3 - 8 : tileWidth - 8,
                        height: sideways ? tileWidth - 8 : tileWidth * 1.3 - 8,
                        transform: [{ rotate: `${item.r}deg` }],
                      }}
                    />
                  ) : (
                    <ActivityIndicator />
                  )}
                  {on ? (
                    <View style={styles.check}>
                      <SymbolView
                        name="checkmark.circle.fill"
                        size={22}
                        tintColor={Color.ios.systemBlue}
                      />
                    </View>
                  ) : null}
                </View>
                <Text style={styles.pageNumber}>
                  {index + 1}
                  {item.p !== index ? (
                    <Text style={styles.source}>{`  (PDF p. ${item.p + 1})`}</Text>
                  ) : null}
                </Text>
              </Pressable>
            );
          }}
        />
      )}

      <View style={[styles.actions, { paddingBottom: insets.bottom + 8 }]}>
        <Action icon="rotate.left" label="Rotate Left" disabled={none} onPress={() => rotate(-90)} />
        <Action icon="rotate.right" label="Rotate Right" disabled={none} onPress={() => rotate(90)} />
        <Action icon="arrow.left" label="Move Earlier" disabled={none} onPress={() => move(-1)} />
        <Action icon="arrow.right" label="Move Later" disabled={none} onPress={() => move(1)} />
        <Action icon="plus.square.on.square" label="Duplicate" disabled={none} onPress={duplicate} />
        <Action icon="trash" label="Remove" disabled={none} destructive onPress={remove} />
      </View>
    </>
  );
}

function Action({
  icon,
  label,
  onPress,
  disabled,
  destructive,
}: {
  icon: React.ComponentProps<typeof SymbolView>["name"];
  label: string;
  onPress: () => void;
  disabled?: boolean;
  destructive?: boolean;
}) {
  const color = destructive ? Color.ios.systemRed : Color.ios.systemBlue;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.action,
        (pressed || disabled) && { opacity: disabled ? 0.35 : 0.6 },
      ]}
    >
      <SymbolView name={icon} size={20} tintColor={color} />
      <Text style={[styles.actionText, { color }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hidden: {
    position: "absolute",
    width: 1,
    height: 1,
    opacity: 0,
    left: -10,
    top: -10,
  },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  grid: { padding: 12, gap: 14 },
  header: { gap: 8, marginBottom: 4 },
  hint: { fontSize: 13, color: Color.ios.secondaryLabel, textAlign: "left" },
  selectAll: { fontSize: 15, color: Color.ios.link },
  tile: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Color.ios.secondarySystemGroupedBackground,
    borderRadius: 8,
    borderCurve: "continuous",
    overflow: "hidden",
    borderWidth: 2,
    borderColor: "transparent",
  },
  tileOn: { borderColor: Color.ios.systemBlue },
  check: {
    position: "absolute",
    right: 4,
    bottom: 4,
    backgroundColor: "#fff",
    borderRadius: 12,
  },
  pageNumber: { fontSize: 13, color: Color.ios.label, fontVariant: ["tabular-nums"] },
  source: { fontSize: 11, color: Color.ios.secondaryLabel },
  actions: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    justifyContent: "space-around",
    paddingTop: 8,
    backgroundColor: Color.ios.secondarySystemGroupedBackground,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Color.ios.separator,
  },
  action: { alignItems: "center", gap: 3, flex: 1 },
  actionText: { fontSize: 10 },
});
