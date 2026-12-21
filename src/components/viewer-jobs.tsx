import { useEffect, useReducer, useRef, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import {
  WebView as RNWebView,
  type WebViewMessageEvent,
} from "react-native-webview";

import { VIEWER_HTML } from "@/viewer/viewer-html.generated";

const WebView = RNWebView<object>;
type WebViewHandle = InstanceType<typeof RNWebView<object>>;
const SOURCE = { html: VIEWER_HTML };

/** A message from the viewer: { type, id, ...details }. */
export type ViewerJobMessage = { type: string; id?: string } & Record<
  string,
  unknown
>;

type Job = {
  id: string;
  /** The JavaScript that starts the work, e.g. `window.viewer.exportPdf(...)`. */
  script: () => Promise<string>;
  /** Handles one message for this job; returns true once the job is over. */
  onMessage: (message: ViewerJobMessage) => boolean;
  fail: (error: Error) => void;
  timeoutMs: number;
};

const queue: Job[] = [];
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());
/** The hidden viewer stays loaded a little while after the last job, so the next one starts at once. */
let keepAlive = false;
let idleTimer: ReturnType<typeof setTimeout> | null = null;

/** After the last job: unload the hidden viewer in 30 seconds unless more work arrives. */
function scheduleIdle() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (queue.length) return;
    keepAlive = false;
    notify();
  }, 30_000);
}

let nextJob = 1;
export const newJobId = (kind: string) => `${kind}-${Date.now()}-${nextJob++}`;

/**
 * Runs work in a hidden copy of the score viewer (pdf.js and a canvas): exporting PDFs,
 * cleaning up scans. Jobs run one at a time. `handle` gets each message with the job's id and
 * calls resolve or reject when the job is over.
 */
export function runViewerJob<T>(
  id: string,
  script: () => Promise<string>,
  handle: (
    message: ViewerJobMessage,
    resolve: (value: T) => void,
    reject: (error: Error) => void,
  ) => void,
  timeoutMs = 10 * 60 * 1000,
): Promise<T> {
  if (Platform.OS === "web")
    return Promise.reject(new Error("Not available on the web."));
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const finish = () => {
      settled = true;
    };
    queue.push({
      id,
      script,
      timeoutMs,
      onMessage: (message) => {
        handle(
          message,
          (value) => {
            finish();
            resolve(value);
          },
          (error) => {
            finish();
            reject(error);
          },
        );
        return settled;
      },
      fail: (error) => {
        if (settled) return;
        finish();
        reject(error);
      },
    });
    if (idleTimer) clearTimeout(idleTimer);
    keepAlive = true;
    notify();
  });
}

/** Mount once near the app root. Renders a hidden web view only while there is work. */
export function ViewerJobs() {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    listeners.add(rerender);
    return () => {
      listeners.delete(rerender);
    };
  }, []);
  if (!queue.length && !keepAlive) return null;
  return <Runner />;
}

function Runner() {
  const webView = useRef<WebViewHandle>(null);
  /** Bumped to build a new web view after iOS closes the old one. */
  const [viewKey, setViewKey] = useState(0);
  const ready = useRef(false);
  const current = useRef<Job | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const done = (job: Job, error?: Error) => {
    if (timer.current) clearTimeout(timer.current);
    if (error) job.fail(error);
    const at = queue.indexOf(job);
    if (at >= 0) queue.splice(at, 1);
    current.current = null;
    if (!queue.length) scheduleIdle();
    startNext();
  };

  const startNext = () => {
    if (!ready.current || current.current) return;
    const job = queue[0];
    if (!job) return;
    current.current = job;
    timer.current = setTimeout(
      () => done(job, new Error("This took too long.")),
      job.timeoutMs,
    );
    job
      .script()
      .then((js) => webView.current?.injectJavaScript(`${js}; true;`))
      .catch((error) =>
        done(job, error instanceof Error ? error : new Error(String(error))),
      );
  };

  // New jobs arrive with a re-render.
  useEffect(() => {
    startNext();
  });

  const onMessage = (event: WebViewMessageEvent) => {
    let message: ViewerJobMessage;
    try {
      message = JSON.parse(event.nativeEvent.data);
    } catch {
      return;
    }
    if (message.type === "ready") {
      ready.current = true;
      return startNext();
    }
    const job = current.current;
    if (!job || message.id !== job.id) return;
    if (job.onMessage(message)) done(job);
  };

  return (
    <View style={styles.hidden} pointerEvents="none">
      <WebView
        key={viewKey}
        ref={webView}
        source={SOURCE}
        originWhitelist={["*"]}
        onMessage={onMessage}
        onContentProcessDidTerminate={() => {
          const job = current.current;
          ready.current = false;
          if (job)
            done(job, new Error("Ran out of memory. Try a shorter score."));
          setViewKey((k) => k + 1);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  hidden: {
    position: "absolute",
    width: 1,
    height: 1,
    opacity: 0,
    left: -10,
    top: -10,
  },
});
