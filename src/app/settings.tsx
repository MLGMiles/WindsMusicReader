import { Button, FieldGroup, Host, Picker, Row, Spacer, Text, TextInput } from "@expo/ui";
import Constants from "expo-constants";
import { Color, router, Stack } from "expo-router";
import { useRef, useState } from "react";
import { Alert } from "react-native";

import { useLibrary } from "@/lib/library-context";
import type { ThumbnailSize } from "@/lib/storage";
import { useSync } from "@/lib/sync-context";

const SECONDARY = { fontSize: 13, color: Color.ios.secondaryLabel };

export default function SettingsScreen() {
  const library = useLibrary();

  return (
    <>
      <Host style={{ flex: 1 }}>
        <FieldGroup>
          <FieldGroup.Section title="Library">
            <Row alignment="center">
              <Text>Thumbnail Size</Text>
              <Spacer />
              <Picker
                selectedValue={library.settings.thumbnailSize}
                onValueChange={(value: ThumbnailSize) => library.updateSettings({ thumbnailSize: value })}
                appearance="menu"
                accessibilityLabel="Thumbnail size"
              >
                <Picker.Item label="Small" value="small" />
                <Picker.Item label="Medium" value="medium" />
                <Picker.Item label="Large" value="large" />
              </Picker>
            </Row>
          </FieldGroup.Section>

          <SyncSection />

          <FieldGroup.Section title="About">
            <Row>
              <Text>Version</Text>
              <Spacer />
              <Text textStyle={{ color: Color.ios.secondaryLabel }}>{Constants.expoConfig?.version ?? "1.0.0"}</Text>
            </Row>
            <Row>
              <Text>Scores</Text>
              <Spacer />
              <Text textStyle={{ color: Color.ios.secondaryLabel }}>{String(library.scores.length)}</Text>
            </Row>
          </FieldGroup.Section>
        </FieldGroup>
      </Host>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button variant="done" onPress={() => router.back()}>
          Done
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
    </>
  );
}

function SyncSection() {
  const sync = useSync();
  const email = useRef("");
  const password = useRef("");
  const [busy, setBusy] = useState(false);

  if (!sync.configured) {
    return (
      <FieldGroup.Section title="Sync">
        <Text>Sync isn’t set up yet</Text>
        <Text textStyle={SECONDARY}>
          Add your Supabase project URL and key to .env.local and restart the development server. See SYNC_SETUP.md in
          the project folder.
        </Text>
      </FieldGroup.Section>
    );
  }

  const withBusy = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      Alert.alert("Sync", error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  if (!sync.email) {
    const credentials = () => {
      const e = email.current.trim();
      if (!e || password.current.length < 6) {
        throw new Error("Enter your email and a password of at least 6 characters.");
      }
      return [e, password.current] as const;
    };
    return (
      <FieldGroup.Section title="Sync">
        <Text textStyle={SECONDARY}>
          Sign in with the same account on each iPhone and iPad to keep scores, setlists, markings and your place in
          each score in sync.
        </Text>
        <TextInput
          placeholder="Email"
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          onChangeText={(text) => (email.current = text)}
        />
        <TextInput
          placeholder="Password"
          secureTextEntry
          autoComplete="password"
          onChangeText={(text) => (password.current = text)}
        />
        <Button
          label={busy ? "Signing In…" : "Sign In"}
          disabled={busy}
          onPress={() => withBusy(() => sync.signIn(...credentials()))}
        />
        <Button
          label="Create Account"
          variant="text"
          disabled={busy}
          onPress={() =>
            withBusy(async () => {
              const { needsConfirmation } = await sync.signUp(...credentials());
              if (needsConfirmation) {
                Alert.alert(
                  "Check your email",
                  "Open the confirmation link we sent you, then come back and sign in."
                );
              }
            })
          }
        />
      </FieldGroup.Section>
    );
  }

  const { status } = sync;
  const statusText =
    status.state === "syncing"
      ? "Syncing…"
      : status.state === "error"
        ? `Last sync failed: ${status.message}`
        : status.lastSyncedAt
          ? `Last synced ${new Date(status.lastSyncedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
          : "Not synced yet";

  return (
    <FieldGroup.Section title="Sync">
      <Row>
        <Text>Account</Text>
        <Spacer />
        <Text textStyle={{ color: Color.ios.secondaryLabel }}>{sync.email}</Text>
      </Row>
      <Text textStyle={status.state === "error" ? { fontSize: 13, color: Color.ios.systemRed } : SECONDARY}>
        {statusText}
      </Text>
      <Button
        label={status.state === "syncing" ? "Syncing…" : "Sync Now"}
        disabled={status.state === "syncing"}
        onPress={() => sync.syncNow()}
      />
      <Button
        label="Sign Out"
        variant="text"
        onPress={() =>
          Alert.alert("Sign out?", "Your scores stay on this device. Sync stops until you sign in again.", [
            { text: "Cancel", style: "cancel" },
            { text: "Sign Out", style: "destructive", onPress: () => withBusy(sync.signOut) },
          ])
        }
      />
    </FieldGroup.Section>
  );
}
