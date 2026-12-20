import { Image } from "expo-image";
import { Color } from "expo-router";
import { SymbolView } from "expo-symbols";
import {
  ActivityIndicator,
  type StyleProp,
  StyleSheet,
  View,
  type ViewStyle,
} from "react-native";

import { type Score, thumbnailFile } from "@/lib/storage";

type Props = {
  score: Score;
  style?: StyleProp<ViewStyle>;
  /** Small variant for list rows. */
  compact?: boolean;
};

/** A page of a score (or a picked photo), shown like a sheet of paper. */
export function ScoreThumbnail({ score, style, compact }: Props) {
  return (
    <View style={[styles.page, compact && styles.compact, style]}>
      {score.thumbnail === "ok" ? (
        <Image
          // cacheKey changes when the thumbnail is replaced, so the new image is shown.
          source={{
            uri: thumbnailFile(score.id).uri,
            cacheKey: `${score.id}-${score.thumbnailVersion ?? 0}`,
          }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          contentPosition="top"
          transition={150}
          recyclingKey={score.id}
        />
      ) : score.thumbnail === "failed" ? (
        <SymbolView
          name="music.note"
          size={compact ? 14 : 32}
          tintColor="#8e8e93"
        />
      ) : (
        <ActivityIndicator size="small" color="#8e8e93" />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    aspectRatio: 0.75,
    backgroundColor: "#ffffff",
    borderRadius: 6,
    borderCurve: "continuous",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Color.ios.separator,
  },
  compact: { width: 33, borderRadius: 3 },
});
