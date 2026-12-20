import type { Session } from "@supabase/supabase-js";
import { Redirect } from "expo-router";
import { type ReactNode, useEffect, useEffectEvent, useState } from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { newId } from "@/lib/storage";
import { SCORES_BUCKET, supabase } from "@/lib/supabase";

/**
 * Web page for sending scores from a Windows or Mac computer: sign in with the sync account,
 * choose or drop PDFs, and they are uploaded to sync storage. iPhones and iPads signed in to the
 * same account download them on their next sync. Open it at <dev server address>/upload.
 */

type Upload = {
  key: string;
  name: string;
  status: "uploading" | "done" | "skipped" | "failed";
  message?: string;
};

const titleFromFileName = (name: string) =>
  name.replace(/\.pdf$/i, "").trim() || "Untitled";

function friendlyError(message: string) {
  if (/maximum allowed size|payload too large|\b413\b/i.test(message)) {
    return "Too large for your Supabase upload limit. Import it on the iPad instead (it can compress it), or raise the limit in Supabase → Storage → Settings.";
  }
  return message;
}

export default function UploadScreen() {
  if (Platform.OS !== "web") return <Redirect href="/" />;
  return <UploadPage />;
}

function UploadPage() {
  const [session, setSession] = useState<Session | null>(null);
  const [checked, setChecked] = useState(false);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setChecked(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, next) =>
      setSession(next),
    );
    return () => data.subscription.unsubscribe();
  }, []);

  const update = (key: string, patch: Partial<Upload>) =>
    setUploads((list) =>
      list.map((u) => (u.key === key ? { ...u, ...patch } : u)),
    );

  const uploadFiles = async (files: File[]) => {
    const userId = session?.user.id;
    if (!supabase || !userId) return;
    const pdfs = files.filter(
      (f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name),
    );
    if (!pdfs.length) return;
    const batch = pdfs.map((file) => ({ file, key: newId(), name: file.name }));
    setUploads((list) => [
      ...batch.map(({ key, name }) => ({
        key,
        name,
        status: "uploading" as const,
      })),
      ...list,
    ]);

    // Titles already in the library, so the same PDF isn't added twice.
    const { data: existing } = await supabase
      .from("scores")
      .select("title")
      .eq("deleted", false);
    const titles = new Set(
      (existing ?? []).map((row: { title: string }) => row.title.toLowerCase()),
    );

    for (const { file, key } of batch) {
      const title = titleFromFileName(file.name);
      if (titles.has(title.toLowerCase())) {
        update(key, { status: "skipped", message: "Already in your library." });
        continue;
      }
      const id = newId();
      try {
        const stored = await supabase.storage
          .from(SCORES_BUCKET)
          .upload(`${userId}/${id}.pdf`, file, {
            contentType: "application/pdf",
            upsert: true,
          });
        if (stored.error) throw new Error(stored.error.message);
        const now = Date.now();
        const fields = {
          user_id: userId,
          id,
          title,
          added_at: now,
          last_page: 0,
          updated_at: now,
          annotations_updated_at: 0,
          deleted: false,
        };
        // needs_name: the app asks for a name when the score arrives. Older databases
        // (before the column was added) still accept the score without it.
        let row = await supabase
          .from("scores")
          .insert({ ...fields, needs_name: true });
        if (row.error && /needs_name/.test(row.error.message))
          row = await supabase.from("scores").insert(fields);
        if (row.error) throw new Error(row.error.message);
        titles.add(title.toLowerCase());
        update(key, { status: "done" });
      } catch (error) {
        update(key, {
          status: "failed",
          message: friendlyError(
            error instanceof Error ? error.message : String(error),
          ),
        });
      }
    }
  };
  const onDrop = useEffectEvent((files: File[]) => uploadFiles(files));

  // Drag and drop PDFs anywhere on the page.
  useEffect(() => {
    const over = (event: DragEvent) => {
      event.preventDefault();
      setDragging(true);
    };
    const leave = (event: DragEvent) => {
      if (!event.relatedTarget) setDragging(false);
    };
    const drop = (event: DragEvent) => {
      event.preventDefault();
      setDragging(false);
      onDrop(Array.from(event.dataTransfer?.files ?? []));
    };
    document.addEventListener("dragover", over);
    document.addEventListener("dragleave", leave);
    document.addEventListener("drop", drop);
    return () => {
      document.removeEventListener("dragover", over);
      document.removeEventListener("dragleave", leave);
      document.removeEventListener("drop", drop);
    };
  }, []);

  const chooseFiles = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/pdf,.pdf";
    input.multiple = true;
    input.onchange = () => uploadFiles(Array.from(input.files ?? []));
    input.click();
  };

  if (!supabase) {
    return (
      <Page>
        <Text style={styles.title}>Sync isn’t set up</Text>
        <Text style={styles.body}>
          Add your Supabase details to .env.local first (see SYNC_SETUP.md).
        </Text>
      </Page>
    );
  }
  if (!checked) return <Page />;
  if (!session) return <SignIn />;

  const done = uploads.filter((u) => u.status === "done").length;
  return (
    <Page>
      <Text style={styles.title}>Send Scores to Your iPad and iPhone</Text>
      <Text style={styles.body}>
        Signed in as {session.user.email}. Scores you add here appear on every
        device signed in to this account the next time it syncs (open the app,
        or tap Sync Now in Settings).
      </Text>
      <Pressable
        onPress={chooseFiles}
        style={({ pressed, hovered }) => [
          styles.dropZone,
          (dragging || hovered) && styles.dropZoneActive,
          pressed && { opacity: 0.8 },
        ]}
      >
        <Text style={styles.dropTitle}>
          {dragging ? "Drop to upload" : "Drop PDFs here"}
        </Text>
        <Text style={styles.dropBody}>or click to choose files</Text>
      </Pressable>
      {uploads.length ? (
        <View style={styles.list}>
          {done ? (
            <Text style={styles.summary}>{`${done} uploaded`}</Text>
          ) : null}
          {uploads.map((u) => (
            <View key={u.key} style={styles.item}>
              <Text style={styles.itemName} numberOfLines={1}>
                {u.name}
              </Text>
              <Text
                style={[
                  styles.itemStatus,
                  u.status === "done" && { color: "#1e8c3a" },
                  u.status === "failed" && { color: "#d0021b" },
                ]}
              >
                {u.status === "uploading"
                  ? "Uploading…"
                  : u.status === "done"
                    ? "Uploaded ✓"
                    : u.status === "skipped"
                      ? u.message
                      : `Failed: ${u.message}`}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
      <Pressable
        onPress={() => supabase?.auth.signOut()}
        style={styles.linkButton}
      >
        <Text style={styles.link}>Sign out</Text>
      </Pressable>
    </Page>
  );
}

function SignIn() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const signIn = async () => {
    if (!supabase) return;
    setBusy(true);
    setError(null);
    const { error: failure } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setBusy(false);
    if (failure) setError(failure.message);
  };

  return (
    <Page>
      <Text style={styles.title}>Send Scores to Your iPad and iPhone</Text>
      <Text style={styles.body}>
        Sign in with the same account you use for sync in the app (Settings →
        Sync).
      </Text>
      <View style={styles.form}>
        <TextInput
          value={email}
          onChangeText={setEmail}
          placeholder="Email"
          autoCapitalize="none"
          autoComplete="email"
          inputMode="email"
          style={styles.input}
        />
        <TextInput
          value={password}
          onChangeText={setPassword}
          placeholder="Password"
          secureTextEntry
          autoComplete="password"
          onSubmitEditing={signIn}
          style={styles.input}
        />
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <Pressable
          onPress={signIn}
          disabled={busy || !email || !password}
          style={({ pressed }) => [
            styles.button,
            (busy || !email || !password) && { opacity: 0.5 },
            pressed && { opacity: 0.8 },
          ]}
        >
          <Text style={styles.buttonText}>
            {busy ? "Signing In…" : "Sign In"}
          </Text>
        </Pressable>
      </View>
    </Page>
  );
}

function Page({ children }: { children?: ReactNode }) {
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.column}>{children}</View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#f2f2f7" },
  content: { padding: 32, alignItems: "center" },
  column: { width: "100%", maxWidth: 640, gap: 16 },
  title: { fontSize: 28, fontWeight: "700", color: "#000" },
  body: { fontSize: 16, lineHeight: 22, color: "#3c3c43" },
  dropZone: {
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: "#aeaeb2",
    borderRadius: 16,
    paddingVertical: 48,
    alignItems: "center",
    gap: 6,
    backgroundColor: "#fff",
  },
  dropZoneActive: { borderColor: "#007aff", backgroundColor: "#eaf3ff" },
  dropTitle: { fontSize: 20, fontWeight: "600", color: "#000" },
  dropBody: { fontSize: 15, color: "#6e6e73" },
  list: { backgroundColor: "#fff", borderRadius: 12, padding: 12, gap: 10 },
  summary: { fontSize: 13, color: "#6e6e73" },
  item: { gap: 2 },
  itemName: { fontSize: 15, fontWeight: "500", color: "#000" },
  itemStatus: { fontSize: 13, color: "#6e6e73" },
  form: { gap: 10 },
  input: {
    backgroundColor: "#fff",
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#c7c7cc",
  },
  error: { color: "#d0021b", fontSize: 14 },
  button: {
    backgroundColor: "#007aff",
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: "center",
  },
  buttonText: { color: "#fff", fontSize: 17, fontWeight: "600" },
  linkButton: { alignSelf: "flex-start" },
  link: { color: "#007aff", fontSize: 15 },
});
