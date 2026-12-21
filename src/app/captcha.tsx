import { router, Stack } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Platform, Text, useColorScheme, View } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";

import {
  captchaEnabled,
  captchaHost,
  captchaProvider,
  captchaSiteKey,
  settleCaptcha,
} from "@/lib/captcha";
import { captchaHtml } from "@/lib/captcha-html";

/** "Verify you're human": the CAPTCHA, shown before signing in or creating an account. */
export default function CaptchaScreen() {
  const dark = useColorScheme() === "dark";
  const solved = useRef(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  // Closing the screen without a token tells the waiting sign-in that it was cancelled.
  useEffect(
    () => () => {
      if (!solved.current) settleCaptcha(null);
    },
    [],
  );

  const onMessage = (event: WebViewMessageEvent) => {
    try {
      const message = JSON.parse(event.nativeEvent.data) as {
        token?: string;
        expired?: boolean;
        error?: string;
      };
      if (message.token) {
        solved.current = true;
        settleCaptcha(message.token);
        router.back();
      } else if (message.error) {
        setProblem(message.error);
      }
    } catch {
      // Not ours.
    }
  };

  if (!captchaEnabled || !captchaSiteKey || Platform.OS === "web") {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24 }}>
        <Text>No CAPTCHA is needed.</Text>
      </View>
    );
  }

  return (
    <>
      <View style={{ flex: 1, backgroundColor: dark ? "#000" : "#f2f2f7" }}>
        {problem ? (
          <Text style={{ color: "#d0021b", padding: 16, textAlign: "center" }}>
            {`The check couldn’t load (${problem}). Check your connection, then close this and try again.`}
          </Text>
        ) : null}
        <WebView
          key={attempt}
          originWhitelist={["*"]}
          source={{
            html: captchaHtml(captchaProvider, captchaSiteKey, dark),
            baseUrl: `https://${captchaHost}`,
          }}
          onMessage={onMessage}
          onError={(event) => setProblem(event.nativeEvent.description)}
          onHttpError={(event) => setProblem(`HTTP ${event.nativeEvent.statusCode}`)}
          javaScriptEnabled
          style={{ flex: 1, backgroundColor: "transparent" }}
        />
      </View>
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button onPress={() => router.back()}>Cancel</Stack.Toolbar.Button>
      </Stack.Toolbar>
      {problem ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            onPress={() => {
              setProblem(null);
              setAttempt((n) => n + 1);
            }}
          >
            Retry
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      ) : null}
    </>
  );
}
