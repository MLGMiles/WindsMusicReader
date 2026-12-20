import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { Directory, File, Paths } from "expo-file-system";
import { Color, router, Stack } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BusyOverlay } from "@/components/busy-overlay";
import { CornerEditor, type Corners, WHOLE_PHOTO } from "@/components/corner-editor";
import { newJobId, runViewerJob } from "@/components/viewer-jobs";
import { useLibrary } from "@/lib/library-context";
import { base64ToBytes, buildImagePdf } from "@/lib/pdf-writer";

/** One scanned page: the photo, how to straighten and clean it, and the finished picture. */
type ScanPage = {
  key: string;
  photo: string;
  aspect: number;
  corners: Corners;
  enhance: boolean;
  rotate: number;
  result?: { uri: string; width: number; height: number };
};

const scansDir = () => new Directory(Paths.cache, "scans");
let nextKey = 1;

function clearScans() {
  try {
    const dir = scansDir();
    if (dir.exists) dir.delete();
  } catch {
    // Only temporary files.
  }
}

async function findPage(photo: string): Promise<Corners | null> {
  const id = newJobId("detect");
  return runViewerJob<Corners | null>(
    id,
    async () =>
      `window.viewer.detectPage(${JSON.stringify(id)}, ${JSON.stringify(await new File(photo).base64())})`,
    (message, resolve, reject) => {
      if (message.type === "pageCorners") resolve((message.corners as Corners | null) ?? null);
      else if (message.type === "scanError") reject(new Error(String(message.message)));
    },
    60_000,
  );
}

async function cleanPage(page: ScanPage): Promise<ScanPage["result"]> {
  const id = newJobId("scan");
  const options = { corners: page.corners, enhance: page.enhance, rotate: page.rotate };
  const { jpeg, width, height } = await runViewerJob<{ jpeg: string; width: number; height: number }>(
    id,
    async () =>
      `window.viewer.processScan(${JSON.stringify(id)}, ${JSON.stringify(await new File(page.photo).base64())}, ${JSON.stringify(options)})`,
    (message, resolve, reject) => {
      if (message.type === "scanResult")
        resolve({ jpeg: String(message.jpeg), width: Number(message.width), height: Number(message.height) });
      else if (message.type === "scanError") reject(new Error(String(message.message)));
    },
    120_000,
  );
  const dir = scansDir();
  if (!dir.exists) dir.create({ intermediates: true });
  // A new name each time, so the picture on screen updates.
  const file = new File(dir, `${page.key}-${Date.now()}.jpg`);
  file.create();
  await file.write(jpeg, { encoding: "base64" });
  return { uri: file.uri, width, height };
}

/** Scan paper music with the camera (or photos), straighten and clean up each page, and save a PDF. */
export default function ScanScreen() {
  const library = useLibrary();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [pages, setPages] = useState<ScanPage[]>([]);
  /** The page being adjusted, and whether it was just added (Cancel then drops it). */
  const [editing, setEditing] = useState<{ page: ScanPage; isNew: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const fail = (title: string, error: unknown) => {
    setBusy(null);
    Alert.alert(title, error instanceof Error ? error.message : String(error));
  };

  const newPage = async (asset: ImagePicker.ImagePickerAsset): Promise<ScanPage> => {
    const corners = await findPage(asset.uri).catch(() => null);
    return {
      key: `p${nextKey++}`,
      photo: asset.uri,
      aspect: asset.width && asset.height ? asset.width / asset.height : 3 / 4,
      corners: corners ?? WHOLE_PHOTO,
      enhance: true,
      rotate: 0,
    };
  };

  const takePhoto = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      Alert.alert("Camera access needed", "Allow camera access in the Settings app to scan music.");
      return;
    }
    const result = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.9 });
    if (result.canceled || !result.assets[0]) return;
    setBusy("Finding the page…");
    try {
      const page = await newPage(result.assets[0]);
      setBusy(null);
      setEditing({ page, isNew: true });
    } catch (error) {
      fail("Could not read the photo", error);
    }
  };

  const choosePhotos = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsMultipleSelection: true,
      orderedSelection: true,
      quality: 0.9,
    });
    if (result.canceled || !result.assets.length) return;
    if (result.assets.length === 1) {
      setBusy("Finding the page…");
      try {
        const page = await newPage(result.assets[0]);
        setBusy(null);
        setEditing({ page, isNew: true });
      } catch (error) {
        fail("Could not read the photo", error);
      }
      return;
    }
    // Several photos: find and clean each page; adjust any of them afterwards by tapping it.
    try {
      const added: ScanPage[] = [];
      for (const [i, asset] of result.assets.entries()) {
        setBusy(`Cleaning up page ${i + 1} of ${result.assets.length}…`);
        const page = await newPage(asset);
        added.push({ ...page, result: await cleanPage(page) });
      }
      setPages((all) => [...all, ...added]);
      setBusy(null);
    } catch (error) {
      fail("Could not scan the photos", error);
    }
  };

  const finishEditing = async () => {
    if (!editing) return;
    setBusy("Cleaning up the page…");
    try {
      const page = { ...editing.page, result: await cleanPage(editing.page) };
      setPages((all) =>
        editing.isNew ? [...all, page] : all.map((p) => (p.key === page.key ? page : p)),
      );
      setEditing(null);
      setBusy(null);
    } catch (error) {
      fail("Could not clean up the page", error);
    }
  };

  const move = (index: number, by: number) =>
    setPages((all) => {
      const next = [...all];
      const [page] = next.splice(index, 1);
      next.splice(index + by, 0, page);
      return next;
    });

  const save = async () => {
    const done = pages.filter((p) => p.result);
    if (!done.length) return;
    setBusy("Making the PDF…");
    try {
      const images = await Promise.all(
        done.map(async ({ result }) => {
          const r = result!;
          const pointWidth = 612; // letter-size paper width, in points
          return {
            jpeg: base64ToBytes(await new File(r.uri).base64()),
            pixelWidth: r.width,
            pixelHeight: r.height,
            pointWidth,
            pointHeight: (pointWidth * r.height) / r.width,
          };
        }),
      );
      const dir = scansDir();
      if (!dir.exists) dir.create({ intermediates: true });
      const pdf = new File(dir, `scan-${Date.now()}.pdf`);
      pdf.create();
      await pdf.write(buildImagePdf(images));
      const date = new Date().toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
      const id = await library.addScoreFile(pdf.uri, `Scan ${date}.pdf`);
      clearScans();
      setBusy(null);
      // Name it, like any added score.
      router.replace({ pathname: "/name-scores", params: { ids: id } });
    } catch (error) {
      fail("Could not save the scan", error);
    }
  };

  const cancel = () => {
    if (!pages.length) {
      clearScans();
      return router.back();
    }
    Alert.alert("Discard this scan?", `${pages.length} scanned page${pages.length === 1 ? "" : "s"} will be lost.`, [
      { text: "Keep Scanning", style: "cancel" },
      {
        text: "Discard",
        style: "destructive",
        onPress: () => {
          clearScans();
          router.back();
        },
      },
    ]);
  };

  if (editing) {
    const page = editing.page;
    const update = (patch: Partial<ScanPage>) => setEditing({ ...editing, page: { ...page, ...patch } });
    return (
      <View style={styles.editor}>
        <Stack.Screen options={{ title: "Adjust Page" }} />
        <Stack.Toolbar placement="left">
          <Stack.Toolbar.Button onPress={() => setEditing(null)}>Cancel</Stack.Toolbar.Button>
        </Stack.Toolbar>
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button variant="done" onPress={finishEditing}>
            {editing.isNew ? "Use Page" : "Done"}
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
        <CornerEditor
          uri={page.photo}
          aspect={page.aspect}
          corners={page.corners}
          onChange={(corners) => update({ corners })}
        />
        <View style={[styles.editBar, { paddingBottom: insets.bottom + 12 }]}>
          <Text style={styles.editHint}>Drag the blue circles onto the corners of the page.</Text>
          <View style={styles.editRow}>
            <BarButton
              icon="rotate.right"
              label={page.rotate ? `Turned ${page.rotate}°` : "Turn"}
              onPress={() => update({ rotate: (page.rotate + 90) % 360 })}
            />
            <BarButton icon="arrow.up.left.and.arrow.down.right" label="Whole Photo" onPress={() => update({ corners: WHOLE_PHOTO })} />
            <View style={styles.cleanUp}>
              <Text style={styles.barLabel}>Clean Up</Text>
              <Switch value={page.enhance} onValueChange={(enhance) => update({ enhance })} />
            </View>
          </View>
        </View>
        <BusyOverlay message={busy} />
      </View>
    );
  }

  const columns = width >= 700 ? 4 : 2;
  const thumbWidth = (width - 16 * 2 - 12 * (columns - 1)) / columns;
  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: pages.length ? `Scan (${pages.length})` : "Scan Music" }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button onPress={cancel}>Cancel</Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button variant="done" disabled={!pages.length} onPress={save}>
          Save
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content}>
        {pages.length === 0 ? (
          <View style={styles.empty}>
            <SymbolView name="doc.viewfinder" size={56} tintColor={Color.ios.secondaryLabel} />
            <Text style={styles.emptyTitle}>Scan Paper Music</Text>
            <Text style={styles.emptyText}>
              Lay the page flat on a darker surface in good light and take a photo from straight
              above. The app finds the page, straightens it and cleans it up. Take one photo per
              page, then tap Save.
            </Text>
          </View>
        ) : (
          <View style={styles.grid}>
            {pages.map((page, index) => (
              <View key={page.key} style={{ width: thumbWidth, gap: 6 }}>
                <Pressable
                  onPress={() => setEditing({ page, isNew: false })}
                  accessibilityLabel={`Page ${index + 1}. Tap to adjust.`}
                  style={({ pressed }) => [styles.thumb, pressed && { opacity: 0.7 }]}
                >
                  {page.result ? (
                    <Image
                      source={{ uri: page.result.uri }}
                      style={{ width: "100%", aspectRatio: page.result.width / page.result.height }}
                      contentFit="contain"
                    />
                  ) : null}
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>{index + 1}</Text>
                  </View>
                </Pressable>
                <View style={styles.thumbActions}>
                  <SmallButton icon="chevron.left" label="Move earlier" disabled={index === 0} onPress={() => move(index, -1)} />
                  <SmallButton
                    icon="trash"
                    label={`Remove page ${index + 1}`}
                    destructive
                    onPress={() => setPages((all) => all.filter((p) => p.key !== page.key))}
                  />
                  <SmallButton
                    icon="chevron.right"
                    label="Move later"
                    disabled={index === pages.length - 1}
                    onPress={() => move(index, 1)}
                  />
                </View>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
      <View style={[styles.captureBar, { paddingBottom: insets.bottom + 12 }]}>
        <Pressable onPress={choosePhotos} style={({ pressed }) => [styles.secondary, pressed && { opacity: 0.6 }]}>
          <SymbolView name="photo.on.rectangle" size={20} tintColor={Color.ios.systemBlue} />
          <Text style={styles.secondaryText}>From Photos</Text>
        </Pressable>
        <Pressable onPress={takePhoto} style={({ pressed }) => [styles.primary, pressed && { opacity: 0.7 }]}>
          <SymbolView name="camera.fill" size={20} tintColor="#fff" />
          <Text style={styles.primaryText}>{pages.length ? "Scan Next Page" : "Scan a Page"}</Text>
        </Pressable>
      </View>
      <BusyOverlay message={busy} />
    </View>
  );
}

function BarButton({ icon, label, onPress }: { icon: "rotate.right" | "arrow.up.left.and.arrow.down.right"; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.barButton, pressed && { opacity: 0.6 }]}>
      <SymbolView name={icon} size={22} tintColor="#fff" />
      <Text style={styles.barLabel}>{label}</Text>
    </Pressable>
  );
}

function SmallButton({
  icon,
  label,
  disabled,
  destructive,
  onPress,
}: {
  icon: "chevron.left" | "chevron.right" | "trash";
  label: string;
  disabled?: boolean;
  destructive?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      style={({ pressed }) => [styles.small, (pressed || disabled) && { opacity: disabled ? 0.25 : 0.5 }]}
    >
      <SymbolView name={icon} size={15} tintColor={destructive ? Color.ios.systemRed : Color.ios.systemBlue} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Color.ios.systemGroupedBackground },
  content: { padding: 16, paddingBottom: 40, flexGrow: 1 },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, paddingHorizontal: 24, minHeight: 360 },
  emptyTitle: { fontSize: 22, fontWeight: "700", color: Color.ios.label },
  emptyText: { fontSize: 15, lineHeight: 21, textAlign: "center", color: Color.ios.secondaryLabel },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  thumb: {
    backgroundColor: "#fff",
    borderRadius: 6,
    overflow: "hidden",
    minHeight: 80,
    boxShadow: "0 1px 4px rgba(0,0,0,0.2)",
  },
  badge: {
    position: "absolute",
    left: 6,
    top: 6,
    minWidth: 24,
    height: 24,
    borderRadius: 12,
    paddingHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.65)",
  },
  badgeText: { color: "#fff", fontSize: 13, fontWeight: "700" },
  thumbActions: { flexDirection: "row", justifyContent: "space-between" },
  small: {
    width: 36,
    height: 30,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Color.ios.tertiarySystemFill,
  },
  captureBar: {
    flexDirection: "row",
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Color.ios.separator,
    backgroundColor: Color.ios.secondarySystemGroupedBackground,
  },
  primary: {
    flex: 1.4,
    height: 50,
    borderRadius: 14,
    borderCurve: "continuous",
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Color.ios.systemBlue,
  },
  primaryText: { color: "#fff", fontSize: 17, fontWeight: "600" },
  secondary: {
    flex: 1,
    height: 50,
    borderRadius: 14,
    borderCurve: "continuous",
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Color.ios.tertiarySystemFill,
  },
  secondaryText: { color: Color.ios.systemBlue, fontSize: 16, fontWeight: "600" },
  editor: { flex: 1, backgroundColor: "#000" },
  editBar: { paddingTop: 10, paddingHorizontal: 16, gap: 10, backgroundColor: "#111" },
  editHint: { color: "rgba(255,255,255,0.7)", fontSize: 13, textAlign: "center" },
  editRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-around" },
  barButton: { alignItems: "center", gap: 4, minWidth: 80, paddingVertical: 4 },
  barLabel: { color: "#fff", fontSize: 12 },
  cleanUp: { alignItems: "center", gap: 4 },
});
