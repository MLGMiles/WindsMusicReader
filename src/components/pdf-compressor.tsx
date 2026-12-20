import { Directory, File, Paths } from "expo-file-system";
import { useEffect, useReducer, useRef } from "react";
import { Platform, StyleSheet, View } from "react-native";
import {
  WebView as RNWebView,
  type WebViewMessageEvent,
} from "react-native-webview";

import { buildImagePdf, type ImagePage } from "@/lib/pdf-writer";
import { readScoreBase64 } from "@/lib/storage";
import { VIEWER_HTML } from "@/viewer/viewer-html.generated";

const WebView = RNWebView<object>;
type WebViewHandle = InstanceType<typeof RNWebView<object>>;
const SOURCE = { html: VIEWER_HTML };

export type CompressionLevel = { dpi: number; quality: number };

/** Tried in order until the copy is small enough to sync. 80 dpi is about the least that stays readable. */
export const COMPRESSION_LEVELS: CompressionLevel[] = [
  { dpi: 150, quality: 0.72 },
  { dpi: 110, quality: 0.6 },
  { dpi: 80, quality: 0.5 },
];

/** Give up on one score after this long (a long score on an older device takes a while). */
const TIMEOUT_MS = 15 * 60 * 1000;

type Waiter = {
  level: CompressionLevel;
  resolve: (file: File) => void;
  reject: (error: Error) => void;
  /** Share of pages done, 0 to 1. */
  onProgress?: (fraction: number) => void;
};

/** One pass over a score makes the copies for every level at once; everyone waiting on that score shares it. */
type Job = { scoreId: string; waiters: Waiter[] };

const queue: Job[] = [];
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

const compressedDir = () => new Directory(Paths.cache, "compressed");
const compressedFile = (scoreId: string, level: CompressionLevel) =>
  new File(compressedDir(), `${scoreId}-${level.dpi}.pdf`);

/**
 * Makes a smaller copy of a score's PDF, with every page redrawn as a JPEG at the given resolution.
 * The original stays as it is. The first call for a score draws each page once and saves the copies
 * for all levels, so asking for the next level afterwards is instant. Copies are kept in the cache
 * folder, so a later sync reuses them.
 */
export function compressPdf(
  scoreId: string,
  level: CompressionLevel,
  onProgress?: (fraction: number) => void,
): Promise<File> {
  if (Platform.OS === "web")
    return Promise.reject(
      new Error("Compressing PDFs is not available on web."),
    );
  const cached = compressedFile(scoreId, level);
  if (cached.exists && (cached.size ?? 0) > 0) return Promise.resolve(cached);
  return new Promise((resolve, reject) => {
    const waiter = { level, resolve, reject, onProgress };
    const existing = queue.find((job) => job.scoreId === scoreId);
    if (existing) existing.waiters.push(waiter);
    else {
      queue.push({ scoreId, waiters: [waiter] });
      notify();
    }
  });
}

/** Mount once near the app root. Renders a hidden web view only while there is something to compress. */
export function PdfCompressor() {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    listeners.add(rerender);
    return () => {
      listeners.delete(rerender);
    };
  }, []);
  const job = queue[0];
  if (!job) return null;
  return <Worker key={job.scoreId} job={job} />;
}

function finish(job: Job, outcome: { ok: true } | { error: Error }) {
  if (queue[0] === job) queue.shift();
  for (const waiter of job.waiters) {
    if ("error" in outcome) waiter.reject(outcome.error);
    else waiter.resolve(compressedFile(job.scoreId, waiter.level));
  }
  notify();
}

type PageImages = Omit<ImagePage, "jpeg" | "pixelWidth" | "pixelHeight"> & {
  images: Pick<ImagePage, "jpeg" | "pixelWidth" | "pixelHeight">[];
};

function base64ToBytes(base64: string) {
  const fromBase64 = (
    Uint8Array as unknown as { fromBase64?: (s: string) => Uint8Array }
  ).fromBase64;
  if (fromBase64) return fromBase64(base64);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function Worker({ job }: { job: Job }) {
  const webView = useRef<WebViewHandle>(null);
  const started = useRef(false);
  const pages = useRef<PageImages[]>([]);
  const expected = useRef(0);
  const done = useRef(false);

  const fail = (message: string) => {
    if (done.current) return;
    done.current = true;
    finish(job, { error: new Error(message) });
  };

  useEffect(() => {
    const timer = setTimeout(
      () => fail("Compressing took too long."),
      TIMEOUT_MS,
    );
    return () => clearTimeout(timer);
  });

  const start = () => {
    if (started.current) return;
    started.current = true;
    readScoreBase64(job.scoreId)
      .then((data) =>
        webView.current?.injectJavaScript(
          `window.viewer.compress(${JSON.stringify(job.scoreId)}, ${JSON.stringify(data)}, ${JSON.stringify({ levels: COMPRESSION_LEVELS })}); true;`,
        ),
      )
      .catch((error) => fail(String(error)));
  };

  const save = async () => {
    try {
      if (
        pages.current.length !== expected.current ||
        pages.current.some(
          (page) => !page || page.images.length !== COMPRESSION_LEVELS.length,
        )
      )
        throw new Error("Some pages are missing.");
      const dir = compressedDir();
      if (!dir.exists) dir.create({ intermediates: true });
      for (const [i, level] of COMPRESSION_LEVELS.entries()) {
        const bytes = buildImagePdf(
          pages.current.map(({ images, ...page }) => ({
            ...page,
            ...images[i],
          })),
        );
        const file = compressedFile(job.scoreId, level);
        if (file.exists) file.delete();
        file.create();
        await file.write(bytes);
      }
      pages.current = [];
      done.current = true;
      finish(job, { ok: true });
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error));
    }
  };

  const onMessage = (event: WebViewMessageEvent) => {
    let message: {
      type: string;
      id?: string;
      numPages?: number;
      message?: string;
      index?: number;
      images?: { jpeg: string; pixelWidth: number; pixelHeight: number }[];
      pointWidth?: number;
      pointHeight?: number;
    };
    try {
      message = JSON.parse(event.nativeEvent.data);
    } catch {
      return;
    }
    if (message.type === "ready") return start();
    if (message.id !== job.scoreId) return;
    switch (message.type) {
      case "compressStart":
        expected.current = message.numPages ?? 0;
        pages.current = [];
        break;
      case "compressPage":
        pages.current[message.index ?? pages.current.length] = {
          images: (message.images ?? []).map((image) => ({
            jpeg: base64ToBytes(image.jpeg),
            pixelWidth: image.pixelWidth || 1,
            pixelHeight: image.pixelHeight || 1,
          })),
          pointWidth: message.pointWidth ?? 612,
          pointHeight: message.pointHeight ?? 792,
        };
        if (expected.current > 0) {
          const fraction = Math.min(1, pages.current.length / expected.current);
          for (const waiter of job.waiters) waiter.onProgress?.(fraction);
        }
        break;
      case "compressDone":
        save();
        break;
      case "compressError":
        fail(message.message ?? "Could not compress this PDF.");
        break;
    }
  };

  return (
    <View style={styles.hidden} pointerEvents="none">
      <WebView
        ref={webView}
        source={SOURCE}
        originWhitelist={["*"]}
        onMessage={onMessage}
        onContentProcessDidTerminate={() =>
          fail("Ran out of memory while compressing.")
        }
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
