import type { Session } from "@supabase/supabase-js";
import { Link } from "expo-router";
import { type ReactNode, useEffect, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { CaptchaWidget } from "@/components/web/captcha-widget";
import { captchaEnabled } from "@/lib/captcha";
import { supabase } from "@/lib/supabase";

/**
 * Pieces shared by the computer website's pages (/library and /upload): who is signed in,
 * the sign-in form, the page frame and the top bar. Web only.
 */

/** The signed-in session; `checked` turns true once the saved sign-in has been read. */
export function useSession() {
  const [session, setSession] = useState<Session | null>(null);
  const [checked, setChecked] = useState(false);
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
  return { session, checked };
}

export function NotSetUp() {
  return (
    <Page>
      <Text style={webStyles.title}>Sync isn’t set up</Text>
      <Text style={webStyles.body}>
        Add your Supabase details to .env.local first (see SYNC_SETUP.md).
      </Text>
    </Page>
  );
}

export function SignIn({ title }: { title: string }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaReset, setCaptchaReset] = useState(0);
  const needsCaptcha = captchaEnabled && !captchaToken;

  const signIn = async () => {
    if (!supabase || needsCaptcha) return;
    setBusy(true);
    setError(null);
    const { error: failure } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
      options: { captchaToken: captchaToken ?? undefined },
    });
    setBusy(false);
    if (failure) setError(failure.message);
    // A solved CAPTCHA works once: ask for a new one.
    setCaptchaToken(null);
    setCaptchaReset((n) => n + 1);
  };

  return (
    <Page>
      <Text style={webStyles.title}>{title}</Text>
      <Text style={webStyles.body}>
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
          style={webStyles.input}
        />
        <TextInput
          value={password}
          onChangeText={setPassword}
          placeholder="Password"
          secureTextEntry
          autoComplete="password"
          onSubmitEditing={signIn}
          style={webStyles.input}
        />
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <CaptchaWidget onToken={setCaptchaToken} resetKey={captchaReset} />
        <Link href="/legal" style={webStyles.link}>
          Legal &amp; Privacy
        </Link>
        <Pressable
          onPress={signIn}
          disabled={busy || !email || !password || needsCaptcha}
          style={({ pressed }) => [
            webStyles.button,
            (busy || !email || !password || needsCaptcha) && { opacity: 0.5 },
            pressed && { opacity: 0.8 },
          ]}
        >
          <Text style={webStyles.buttonText}>
            {busy ? "Signing In…" : "Sign In"}
          </Text>
        </Pressable>
      </View>
    </Page>
  );
}

export function Page({
  children,
  wide,
}: {
  children?: ReactNode;
  wide?: boolean;
}) {
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={[styles.column, wide && { maxWidth: 1100 }]}>
        {children}
      </View>
    </ScrollView>
  );
}

type Tab = "scores" | "setlists" | "practice" | "upload" | "account";

/** Links between the website's pages, plus the account and Sign Out. */
export function TopBar({
  current,
  email,
}: {
  current: Tab;
  email?: string | null;
}) {
  const tabs: {
    id: Tab;
    label: string;
    href: "/library" | "/library?tab=setlists" | "/library?tab=practice" | "/upload" | "/library?tab=account";
  }[] = [
    { id: "scores", label: "Scores", href: "/library" },
    { id: "setlists", label: "Setlists", href: "/library?tab=setlists" },
    { id: "practice", label: "Practice Log", href: "/library?tab=practice" },
    { id: "upload", label: "Upload", href: "/upload" },
    { id: "account", label: "Account", href: "/library?tab=account" },
  ];
  return (
    <View style={styles.bar}>
      <Text style={styles.brand}>Winds Music Reader</Text>
      <View style={styles.tabs}>
        {tabs.map((tab) => (
          <Link
            key={tab.id}
            href={tab.href}
            style={[styles.tab, current === tab.id && styles.tabCurrent]}
          >
            <Text
              style={[
                styles.tabText,
                current === tab.id && styles.tabTextCurrent,
              ]}
            >
              {tab.label}
            </Text>
          </Link>
        ))}
      </View>
      <View style={styles.account}>
        {email ? (
          <Text style={styles.email} numberOfLines={1}>
            {email}
          </Text>
        ) : null}
        <Pressable onPress={() => supabase?.auth.signOut()}>
          <Text style={webStyles.link}>Sign Out</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** Saves bytes or a blob as a file in the browser's Downloads. */
export function downloadFile(data: Blob, fileName: string) {
  const url = URL.createObjectURL(data);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** A file name from a title, without characters file names can't have. */
export function pdfName(title: string, suffix = "") {
  const name =
    title
      .replace(/[\\/:*?"<>|]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80) || "Score";
  return `${name}${suffix}.pdf`;
}

export const webStyles = StyleSheet.create({
  title: { fontSize: 28, fontWeight: "700", color: "#000" },
  body: { fontSize: 16, lineHeight: 22, color: "#3c3c43" },
  input: {
    backgroundColor: "#fff",
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#c7c7cc",
  },
  button: {
    backgroundColor: "#007aff",
    borderRadius: 10,
    paddingVertical: 14,
    paddingHorizontal: 18,
    alignItems: "center",
  },
  buttonText: { color: "#fff", fontSize: 17, fontWeight: "600" },
  smallButton: {
    backgroundColor: "#e5e5ea",
    borderRadius: 8,
    paddingVertical: 7,
    paddingHorizontal: 12,
    alignItems: "center",
  },
  smallButtonText: { color: "#000", fontSize: 14, fontWeight: "500" },
  link: { color: "#007aff", fontSize: 15 },
  card: { backgroundColor: "#fff", borderRadius: 12, padding: 12 },
  muted: { fontSize: 13, color: "#6e6e73" },
});

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#f2f2f7" },
  content: { padding: 32, alignItems: "center" },
  column: { width: "100%", maxWidth: 640, gap: 16 },
  form: { gap: 10 },
  error: { color: "#d0021b", fontSize: 14 },
  bar: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 16,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#c7c7cc",
  },
  brand: { fontSize: 18, fontWeight: "700", color: "#000" },
  tabs: { flexDirection: "row", gap: 4, flexGrow: 1 },
  tab: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 8 },
  tabCurrent: { backgroundColor: "#007aff" },
  tabText: { fontSize: 15, color: "#007aff", fontWeight: "500" },
  tabTextCurrent: { color: "#fff" },
  account: { flexDirection: "row", alignItems: "center", gap: 12 },
  email: { fontSize: 13, color: "#6e6e73", maxWidth: 240 },
});
