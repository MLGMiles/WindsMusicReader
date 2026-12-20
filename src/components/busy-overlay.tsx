import { Color } from "expo-router";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";

/** A dimmed screen with a spinner and a line of progress, while something slow runs. */
export function BusyOverlay({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <View style={styles.dim} accessibilityViewIsModal accessibilityLiveRegion="polite">
      <View style={styles.card}>
        <ActivityIndicator size="large" />
        <Text style={styles.text}>{message}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(0,0,0,0.45)",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 100,
  },
  card: {
    minWidth: 200,
    maxWidth: 300,
    padding: 22,
    gap: 14,
    borderRadius: 16,
    borderCurve: "continuous",
    alignItems: "center",
    backgroundColor: Color.ios.secondarySystemBackground,
  },
  text: { fontSize: 15, color: Color.ios.label, textAlign: "center" },
});
