import { Color } from "expo-router";
import { SymbolView } from "expo-symbols";
import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";

import type { Score } from "@/lib/storage";

export function scoreSubtitle(score: Score) {
  if (!score.pageCount) return score.composer || "Not opened yet";
  const pages = `${score.pageCount} page${score.pageCount === 1 ? "" : "s"}`;
  const detail = score.lastPage > 0 ? `${pages} · on page ${score.lastPage + 1}` : pages;
  return score.composer ? `${score.composer} · ${detail}` : detail;
}

type Props = {
  title: string;
  subtitle?: string;
  /** Shown instead of the default sheet-music icon, e.g. a setlist position. */
  leading?: ReactNode;
  /** Replaces the leading icon box entirely, e.g. a score thumbnail. */
  image?: ReactNode;
  trailing?: ReactNode;
};

export function ListRow({ title, subtitle, leading, image, trailing }: Props) {
  return (
    <View style={styles.row}>
      {image ?? (
        <View style={styles.leading}>
          {leading ?? <SymbolView name="music.note" size={20} tintColor={Color.ios.systemBlue} />}
        </View>
      )}
      <View style={styles.text}>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing}
    </View>
  );
}

export function Separator() {
  return <View style={styles.separator} />;
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 20,
    paddingVertical: 12,
    minHeight: 60,
    backgroundColor: Color.ios.systemBackground,
  },
  leading: {
    width: 36,
    height: 36,
    borderRadius: 8,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Color.ios.secondarySystemFill,
  },
  text: { flex: 1, gap: 2 },
  title: { fontSize: 17, color: Color.ios.label },
  subtitle: {
    fontSize: 13,
    color: Color.ios.secondaryLabel,
    fontVariant: ["tabular-nums"],
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 70,
    backgroundColor: Color.ios.separator,
  },
});
