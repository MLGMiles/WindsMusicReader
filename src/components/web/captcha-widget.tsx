import { type ComponentRef, useEffect, useRef } from "react";
import { Platform, View } from "react-native";

import { captchaEnabled, captchaProvider, captchaSiteKey } from "@/lib/captcha";
import { CAPTCHA_SCRIPTS } from "@/lib/captcha-html";

/**
 * The CAPTCHA on the website's sign-in form (web only). Calls onToken with the token when it is
 * solved and with null when it expires; changing `resetKey` asks for a fresh one (a token works
 * once).
 */

type Widget = {
  render: (node: HTMLElement, options: Record<string, unknown>) => string | number;
  reset: (id?: string | number) => void;
};

function widgetApi(): Widget | undefined {
  const w = window as unknown as { hcaptcha?: Widget; turnstile?: Widget };
  return captchaProvider === "turnstile" ? w.turnstile : w.hcaptcha;
}

let scriptReady: Promise<void> | null = null;
function loadScript() {
  scriptReady ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = CAPTCHA_SCRIPTS[captchaProvider].replace("&onload=initCaptcha", "");
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptReady = null;
      reject(new Error("The CAPTCHA couldn’t load."));
    };
    document.head.appendChild(script);
  });
  return scriptReady;
}

export function CaptchaWidget({
  onToken,
  resetKey,
}: {
  onToken: (token: string | null) => void;
  resetKey: number;
}) {
  const box = useRef<ComponentRef<typeof View>>(null);
  const id = useRef<string | number | null>(null);
  const callback = useRef(onToken);
  useEffect(() => {
    callback.current = onToken;
  });

  useEffect(() => {
    if (Platform.OS !== "web" || !captchaEnabled || !captchaSiteKey) return;
    let cancelled = false;
    loadScript()
      .then(() => {
        const api = widgetApi();
        const node = box.current as unknown as HTMLElement | null;
        if (cancelled || !api || !node || id.current !== null) return;
        id.current = api.render(node, {
          sitekey: captchaSiteKey,
          callback: (token: string) => callback.current(token),
          "expired-callback": () => callback.current(null),
          "error-callback": () => callback.current(null),
        });
      })
      .catch(() => callback.current(null));
    return () => {
      cancelled = true;
    };
  }, []);

  // A fresh challenge after each attempt.
  useEffect(() => {
    if (resetKey === 0 || id.current === null) return;
    widgetApi()?.reset(id.current);
  }, [resetKey]);

  if (!captchaEnabled) return null;
  return <View ref={box} style={{ minHeight: 78 }} />;
}
