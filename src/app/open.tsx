import { Redirect } from "expo-router";
import { useEffect } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";

/**
 * Testing helper for the web build: https://<dev server>/open shows a button that hands the
 * same server to Expo Go (exp://<dev server>). Messages and Mail make https links tappable but
 * not exp:// ones, so testers can tap this link instead. In the app itself it just goes home.
 */
export default function OpenInExpoGo() {
  useEffect(() => {
    // Try right away; Safari asks "Open in Expo Go?". The button is there if that is missed.
    if (Platform.OS === "web") openInExpoGo();
  }, []);

  if (Platform.OS !== "web") return <Redirect href="/" />;

  return (
    <View style={styles.page}>
      <Text style={styles.title}>Open the app in Expo Go</Text>
      <Text style={styles.body}>
        Install Expo Go from the App Store first. Then tap the button and choose Open.
      </Text>
      <Pressable
        accessibilityRole="link"
        onPress={openInExpoGo}
        style={({ pressed }) => [styles.button, pressed && { opacity: 0.7 }]}
      >
        <Text style={styles.buttonText}>Open in Expo Go</Text>
      </Pressable>
    </View>
  );
}

/** Sends the browser to the same server as an exp:// address, which iOS hands to Expo Go. */
function openInExpoGo() {
  window.location.href = `exp://${window.location.host}`;
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 32,
    gap: 20,
    backgroundColor: "#ffffff",
  },
  title: { fontSize: 28, fontWeight: "700", color: "#000000", textAlign: "center" },
  body: { fontSize: 18, color: "#3c3c43", textAlign: "center", maxWidth: 420 },
  button: { backgroundColor: "#007aff", borderRadius: 14, paddingVertical: 18, paddingHorizontal: 36 },
  buttonText: { fontSize: 20, fontWeight: "600", color: "#ffffff" },
});
