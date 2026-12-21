import { Link } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { webStyles } from "@/components/web/account";
import { removeAccountFromServer } from "@/lib/account-delete";
import { supabase } from "@/lib/supabase";

/**
 * The website's Account tab: change the password, get the app, read the legal text, delete the
 * account. Web only.
 */
export function AccountView({ userId, email }: { userId: string; email?: string | null }) {
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (work: () => Promise<string | void>) => {
    setBusy(true);
    setMessage(null);
    try {
      const done = await work();
      if (done) setMessage({ text: done });
    } catch (failure) {
      setMessage({ text: failure instanceof Error ? failure.message : String(failure), bad: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.gap}>
      <View style={[webStyles.card, styles.gap]}>
        <Text style={styles.heading}>Account</Text>
        <Text style={webStyles.body}>{email ?? "Signed in"}</Text>
        <Text style={styles.label}>Change password</Text>
        <TextInput
          value={password}
          onChangeText={setPassword}
          placeholder="New password (at least 6 characters)"
          secureTextEntry
          autoComplete="new-password"
          style={webStyles.input}
        />
        <Pressable
          disabled={busy || password.length < 6}
          onPress={() =>
            run(async () => {
              if (!supabase) return;
              const { error } = await supabase.auth.updateUser({ password });
              if (error) throw new Error(error.message);
              setPassword("");
              return "Password changed.";
            })
          }
          style={[
            webStyles.button,
            { alignSelf: "flex-start" },
            (busy || password.length < 6) && { opacity: 0.5 },
          ]}
        >
          <Text style={webStyles.buttonText}>Change Password</Text>
        </Pressable>
        {message ? (
          <Text style={message.bad ? styles.bad : webStyles.muted}>{message.text}</Text>
        ) : null}
      </View>

      <View style={[webStyles.card, styles.gap]}>
        <Text style={styles.heading}>The app</Text>
        <Text style={webStyles.body}>
          Mark up scores, record yourself and use the metronome and tuner in the iPhone and iPad app.
          Everything you sync shows up here too.
        </Text>
        <Link href="https://github.com/MLGMiles/WindsMusicReader/releases" style={webStyles.link}>
          Download the app
        </Link>
        <Link href="/legal" style={webStyles.link}>
          Legal, copyright and privacy
        </Link>
      </View>

      <View style={[webStyles.card, styles.gap]}>
        <Text style={styles.heading}>Delete account</Text>
        <Text style={webStyles.body}>
          Permanently deletes your account and everything stored for it on the server: synced scores
          and markings, setlists, settings, practice log and shared setlists. Scores already on your
          devices stay there. This can’t be undone.
        </Text>
        <Pressable
          disabled={busy}
          onPress={() => {
            if (!window.confirm("Delete your account and all its synced data? This can’t be undone.")) return;
            if (!window.confirm("Really delete it? Everything on the server is removed now.")) return;
            void run(async () => {
              await removeAccountFromServer(userId);
              await supabase?.auth.signOut({ scope: "local" }).catch(() => {});
            });
          }}
          style={[webStyles.smallButton, { backgroundColor: "#ffe5e5", alignSelf: "flex-start" }]}
        >
          <Text style={[webStyles.smallButtonText, { color: "#d0021b" }]}>Delete My Account</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: 12 },
  heading: { fontSize: 18, fontWeight: "700", color: "#000" },
  label: { fontSize: 14, fontWeight: "600", color: "#3c3c43" },
  bad: { color: "#d0021b", fontSize: 14 },
});
