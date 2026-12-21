import * as ImagePicker from "expo-image-picker";
import { Color, router, Stack, useLocalSearchParams } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { EmptyState } from "@/components/empty-state";
import { ScoreThumbnail } from "@/components/score-thumbnail";
import { useLibrary } from "@/lib/library-context";

/** Edit a score's title (synced) and its thumbnail (a page of the score or a photo; this device only). */
export default function EditScoreScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const library = useLibrary();
  const score = library.getScore(id);
  const [title, setTitle] = useState(score?.title ?? "");
  const [composer, setComposer] = useState(score?.composer ?? "");
  const [tags, setTags] = useState<string[]>(score?.tags ?? []);
  const [newTag, setNewTag] = useState("");
  // Tags used anywhere in the library, to pick from.
  const knownTags = [
    ...new Set([...library.scores.flatMap((s) => s.tags ?? []), ...tags]),
  ].sort((a, b) => a.localeCompare(b));

  if (!score) {
    return (
      <EmptyState
        icon="questionmark.folder"
        title="Score Not Found"
        message="It may have been deleted."
      />
    );
  }

  const page = score.thumbnailPage ?? 0;
  const pageCount = score.pageCount;
  const usingPhoto = !!score.thumbnailIsPhoto;

  const save = () => {
    const trimmed = title.trim();
    if (trimmed && trimmed !== score.title)
      library.renameScore(score.id, trimmed);
    const allTags = newTag.trim() ? [...new Set([...tags, newTag.trim()])] : tags;
    const sameTags =
      allTags.length === (score.tags ?? []).length &&
      allTags.every((t) => score.tags?.includes(t));
    if (composer.trim() !== (score.composer ?? "") || !sameTags)
      library.setScoreMeta(score.id, { composer, tags: allTags });
    router.back();
  };

  const choosePage = (next: number) => {
    const max = pageCount ? pageCount - 1 : Infinity;
    library.setThumbnailPage(score.id, Math.min(Math.max(0, next), max));
  };

  const choosePhoto = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [3, 4],
        quality: 0.8,
      });
      if (result.canceled || !result.assets[0]) return;
      library.setThumbnailPhoto(score.id, result.assets[0].uri);
    } catch (error) {
      Alert.alert(
        "Couldn’t use that photo",
        error instanceof Error ? error.message : String(error),
      );
    }
  };

  return (
    <>
      <ScrollView
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="interactive"
        contentContainerStyle={styles.content}
      >
        <View style={styles.preview}>
          <View style={styles.shadow}>
            <ScoreThumbnail score={score} style={styles.thumbnail} />
          </View>
        </View>

        <Text style={styles.sectionTitle}>TITLE</Text>
        <View style={styles.group}>
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder="Title"
            placeholderTextColor={Color.ios.placeholderText}
            style={styles.input}
            clearButtonMode="while-editing"
            returnKeyType="done"
            onSubmitEditing={save}
            accessibilityLabel="Title"
          />
        </View>

        <Text style={styles.sectionTitle}>COMPOSER</Text>
        <View style={styles.group}>
          <TextInput
            value={composer}
            onChangeText={setComposer}
            placeholder="Composer or arranger"
            placeholderTextColor={Color.ios.placeholderText}
            style={styles.input}
            clearButtonMode="while-editing"
            autoCapitalize="words"
            accessibilityLabel="Composer"
          />
        </View>

        <Text style={styles.sectionTitle}>TAGS</Text>
        <View style={[styles.group, styles.tagBox]}>
          {knownTags.map((tag) => {
            const on = tags.includes(tag);
            return (
              <Pressable
                key={tag}
                onPress={() =>
                  setTags((current) =>
                    on ? current.filter((t) => t !== tag) : [...current, tag],
                  )
                }
                accessibilityState={{ selected: on }}
                style={[styles.tag, on && styles.tagOn]}
              >
                <Text style={[styles.tagText, on && styles.tagTextOn]}>
                  {on ? `✓ ${tag}` : tag}
                </Text>
              </Pressable>
            );
          })}
          <TextInput
            value={newTag}
            onChangeText={setNewTag}
            placeholder="New tag, e.g. Band, Solo, Etudes"
            placeholderTextColor={Color.ios.placeholderText}
            style={styles.tagInput}
            autoCapitalize="words"
            returnKeyType="done"
            onSubmitEditing={() => {
              const tag = newTag.trim();
              if (tag) setTags((current) => [...new Set([...current, tag])]);
              setNewTag("");
            }}
            accessibilityLabel="New tag"
          />
        </View>

        <Text style={styles.sectionTitle}>THUMBNAIL</Text>
        <View style={styles.group}>
          <View style={styles.row}>
            <Text style={styles.label}>
              {usingPhoto
                ? "Photo"
                : pageCount
                  ? `Page ${page + 1} of ${pageCount}`
                  : `Page ${page + 1}`}
            </Text>
            <View style={styles.stepper}>
              <StepButton
                icon="minus"
                label="Previous page"
                disabled={!usingPhoto && page <= 0}
                onPress={() => choosePage(usingPhoto ? page : page - 1)}
              />
              <View style={styles.stepDivider} />
              <StepButton
                icon="plus"
                label="Next page"
                disabled={
                  !usingPhoto &&
                  pageCount !== undefined &&
                  page >= pageCount - 1
                }
                onPress={() => choosePage(usingPhoto ? page : page + 1)}
              />
            </View>
          </View>
          <View style={styles.separator} />
          <Pressable
            onPress={choosePhoto}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          >
            <Text style={styles.action}>Choose Photo…</Text>
          </Pressable>
          {usingPhoto || page !== 0 ? (
            <>
              <View style={styles.separator} />
              <Pressable
                onPress={() => choosePage(0)}
                style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              >
                <Text style={styles.action}>Use First Page</Text>
              </Pressable>
            </>
          ) : null}
        </View>
        <Text style={styles.footer}>
          The title, composer and tags sync to your other devices. The
          thumbnail is saved on this device only. Filter the library by
          composer or tag with the Filter button.
        </Text>
      </ScrollView>
      <Stack.Screen options={{ title: "Edit Score" }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button onPress={() => router.back()}>
          Cancel
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          variant="done"
          disabled={!title.trim()}
          onPress={save}
        >
          Done
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
    </>
  );
}

function StepButton({
  icon,
  label,
  disabled,
  onPress,
}: {
  icon: "minus" | "plus";
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={({ pressed }) => [
        styles.stepButton,
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      <SymbolView
        name={icon}
        size={15}
        weight="semibold"
        tintColor={Color.ios.label}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, paddingBottom: 40, gap: 8 },
  preview: { alignItems: "center", marginBottom: 16 },
  shadow: { borderRadius: 6, boxShadow: "0 2px 8px rgba(0, 0, 0, 0.2)" },
  thumbnail: { width: 160 },
  sectionTitle: {
    fontSize: 13,
    color: Color.ios.secondaryLabel,
    marginLeft: 16,
    marginTop: 12,
  },
  group: {
    backgroundColor: Color.ios.secondarySystemGroupedBackground,
    borderRadius: 12,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  row: {
    minHeight: 48,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  input: {
    minHeight: 48,
    paddingHorizontal: 16,
    fontSize: 17,
    color: Color.ios.label,
  },
  label: {
    fontSize: 17,
    color: Color.ios.label,
    fontVariant: ["tabular-nums"],
  },
  action: { fontSize: 17, color: Color.ios.link },
  separator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: Color.ios.separator,
    marginLeft: 16,
  },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Color.ios.tertiarySystemFill,
    borderRadius: 8,
    borderCurve: "continuous",
  },
  stepButton: {
    width: 46,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  stepDivider: {
    width: StyleSheet.hairlineWidth,
    height: 18,
    backgroundColor: Color.ios.separator,
  },
  tagBox: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    padding: 12,
  },
  tag: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: Color.ios.tertiarySystemFill,
  },
  tagOn: { backgroundColor: Color.ios.systemBlue },
  tagText: { fontSize: 15, color: Color.ios.label },
  tagTextOn: { color: "#fff", fontWeight: "600" },
  tagInput: {
    minWidth: "100%",
    minHeight: 40,
    fontSize: 16,
    color: Color.ios.label,
  },
  pressed: { opacity: 0.5 },
  disabled: { opacity: 0.3 },
  footer: {
    fontSize: 13,
    color: Color.ios.secondaryLabel,
    marginHorizontal: 16,
  },
});
