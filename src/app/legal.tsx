import { router, Stack } from "expo-router";
import { Linking, Platform, ScrollView, StyleSheet, Text, useColorScheme, View } from "react-native";

import { CONTACT_URL, LEGAL_SECTIONS, LEGAL_UPDATED } from "@/lib/legal";

/**
 * Copyright notice and privacy policy. In the app it opens from Settings → About; on the website
 * it is a public page at /legal.
 */
export default function LegalScreen() {
  const dark = useColorScheme() === "dark";
  const text = dark ? "#ffffff" : "#000000";
  const muted = dark ? "#98989f" : "#6e6e73";
  return (
    <>
      <ScrollView
        style={{ flex: 1, backgroundColor: dark ? "#000000" : "#f2f2f7" }}
        contentContainerStyle={styles.content}
      >
        <View style={styles.column}>
          <Text style={[styles.title, { color: text }]}>Legal &amp; Privacy</Text>
          <Text style={{ color: muted, fontSize: 13 }}>{`Winds Music Reader · ${LEGAL_UPDATED}`}</Text>
          {LEGAL_SECTIONS.map((section) => (
            <View key={section.title} style={styles.section}>
              <Text style={[styles.heading, { color: text }]}>{section.title}</Text>
              {section.paragraphs.map((paragraph) =>
                paragraph.includes(CONTACT_URL) ? (
                  <Text key={paragraph} style={[styles.body, { color: text }]}>
                    {paragraph.split(CONTACT_URL)[0]}
                    <Text
                      accessibilityRole="link"
                      style={styles.link}
                      onPress={() => void Linking.openURL(CONTACT_URL)}
                    >
                      {CONTACT_URL}
                    </Text>
                  </Text>
                ) : (
                  <Text key={paragraph} style={[styles.body, { color: text }]}>
                    {paragraph}
                  </Text>
                ),
              )}
            </View>
          ))}
        </View>
      </ScrollView>
      {Platform.OS === "web" ? null : (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button variant="done" onPress={() => router.back()}>
            Done
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, alignItems: "center" },
  column: { width: "100%", maxWidth: 680, gap: 12 },
  title: { fontSize: 28, fontWeight: "700" },
  section: { gap: 8, marginTop: 12 },
  heading: { fontSize: 18, fontWeight: "600" },
  body: { fontSize: 15, lineHeight: 22 },
  link: { color: "#007aff", textDecorationLine: "underline" },
});
