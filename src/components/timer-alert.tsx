import { SymbolView } from "expo-symbols";
import { useEffect, useState } from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useLibrary } from "@/lib/library-context";
import { useTools } from "@/lib/tools-context";

/**
 * Shown over everything when the timer is up. Visual alerts flash the screen; sound-only
 * alerts show a small bar to stop the alarm.
 */
export function TimerAlert() {
  const tools = useTools();
  const { timerAlert } = useLibrary().settings;
  const insets = useSafeAreaInsets();
  const [flash] = useState(() => new Animated.Value(0));
  const done = tools.timer.state === "done";
  const visual = timerAlert !== "sound";

  useEffect(() => {
    if (!done || !visual) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(flash, {
          toValue: 1,
          duration: 450,
          useNativeDriver: true,
        }),
        Animated.timing(flash, {
          toValue: 0,
          duration: 450,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [done, visual, flash]);

  if (!done) return null;

  if (!visual) {
    return (
      <View
        style={[styles.pillWrap, { top: insets.top + 8 }]}
        pointerEvents="box-none"
      >
        <Pressable
          onPress={tools.dismissTimer}
          style={styles.pill}
          accessibilityRole="button"
          accessibilityLabel="Timer done. Stop alarm"
        >
          <SymbolView name="timer" size={18} tintColor="#fff" />
          <Text style={styles.pillText}>Time’s up</Text>
          <Text style={styles.pillButton}>Stop</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={StyleSheet.absoluteFill}>
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          styles.flash,
          {
            opacity: flash.interpolate({
              inputRange: [0, 1],
              outputRange: [0.55, 0.92],
            }),
          },
        ]}
        pointerEvents="none"
      />
      <View style={styles.center}>
        <SymbolView name="timer" size={64} tintColor="#fff" />
        <Text style={styles.title}>Time’s Up</Text>
        <Pressable
          onPress={tools.dismissTimer}
          style={({ pressed }) => [styles.button, pressed && { opacity: 0.7 }]}
          accessibilityRole="button"
        >
          <Text style={styles.buttonText}>Dismiss</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flash: { backgroundColor: "#ff3b30" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 18 },
  title: { color: "#fff", fontSize: 40, fontWeight: "800" },
  button: {
    backgroundColor: "#fff",
    borderRadius: 30,
    paddingHorizontal: 36,
    paddingVertical: 14,
  },
  buttonText: { color: "#ff3b30", fontSize: 20, fontWeight: "700" },
  pillWrap: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#ff3b30",
    borderRadius: 24,
    paddingHorizontal: 18,
    paddingVertical: 10,
    boxShadow: "0 4px 14px rgba(0,0,0,0.3)",
  },
  pillText: { color: "#fff", fontSize: 16, fontWeight: "600" },
  pillButton: {
    color: "#ff3b30",
    backgroundColor: "#fff",
    fontSize: 15,
    fontWeight: "700",
    borderRadius: 14,
    overflow: "hidden",
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
});
