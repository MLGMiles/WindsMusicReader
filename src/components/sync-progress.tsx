import { Color } from "expo-router";
import { StyleSheet, Text, View } from "react-native";

import type { SyncProgress } from "@/lib/sync";

/** A thin progress bar with a line of text about what sync is doing. */
export function SyncProgressBar({ progress, compact }: { progress?: SyncProgress; compact?: boolean }) {
  const fraction = progress?.fraction ?? 0;
  const percent = Math.round(fraction * 100);
  return (
    <View
      style={[styles.container, compact && styles.compact]}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Sync progress"
      accessibilityValue={{ min: 0, max: 100, now: percent }}
    >
      <View style={styles.labels}>
        <Text style={styles.message} numberOfLines={1}>
          {progress?.message ?? "Syncing…"}
        </Text>
        <Text style={styles.percent}>{`${percent}%`}</Text>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${Math.max(2, percent)}%` }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 6, paddingVertical: 4 },
  compact: { paddingHorizontal: 16, paddingVertical: 8 },
  labels: { flexDirection: "row", alignItems: "baseline", gap: 8 },
  message: { flex: 1, fontSize: 13, color: Color.ios.secondaryLabel },
  percent: { fontSize: 13, color: Color.ios.secondaryLabel, fontVariant: ["tabular-nums"] },
  track: {
    height: 6,
    borderRadius: 3,
    backgroundColor: Color.ios.systemFill,
    overflow: "hidden",
  },
  fill: { height: "100%", borderRadius: 3, backgroundColor: Color.ios.systemBlue },
});
