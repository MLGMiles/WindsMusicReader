import { useEffect, useRef } from "react";
import { StyleSheet, View } from "react-native";
import {
  WebView as RNWebView,
  type WebViewMessageEvent,
} from "react-native-webview";

import { useLibrary } from "@/lib/library-context";
import { readScoreBase64, saveThumbnail } from "@/lib/storage";
import { VIEWER_HTML } from "@/viewer/viewer-html.generated";

const WebView = RNWebView<object>;
type WebViewHandle = InstanceType<typeof RNWebView<object>>;
const SOURCE = { html: VIEWER_HTML };

/** Pixel width of generated thumbnails (sharp at ~170pt on 3x screens). */
const THUMBNAIL_WIDTH = 480;

/**
 * Renders first-page thumbnails for scores that don't have one yet, one at a time,
 * in a hidden WebView. It also looks for a name in scores waiting to be named that were
 * never checked (added before names were suggested). It only exists while there is work to do.
 */
export function ThumbnailGenerator() {
  const library = useLibrary();
  const next = library.loaded
    ? library.scores.find(
        (s) => !s.thumbnail || (s.needsName && s.suggestedTitle === undefined),
      )
    : undefined;
  if (!next) return null;
  return <Worker scoreId={next.id} />;
}

function Worker({ scoreId }: { scoreId: string }) {
  const library = useLibrary();
  const webView = useRef<WebViewHandle>(null);
  const ready = useRef(false);
  const started = useRef<string | null>(null);

  const start = (id: string) => {
    const page = library.getScore(id)?.thumbnailPage ?? 0;
    // Keyed by page too, so choosing another page while one renders starts the new one.
    if (!ready.current || started.current === `${id}:${page}`) return;
    started.current = `${id}:${page}`;
    readScoreBase64(id)
      .then((data) =>
        webView.current?.injectJavaScript(
          `window.viewer.thumbnail(${JSON.stringify(id)}, ${JSON.stringify(data)}, ${THUMBNAIL_WIDTH}, ${page}); true;`,
        ),
      )
      .catch(() =>
        library.updateScoreLocal(
          id,
          library.getScore(id)?.thumbnail
            ? { suggestedTitle: "" }
            : { thumbnail: "failed", suggestedTitle: "" },
        ),
      );
  };

  // Move on to the next score once the previous one is finished.
  useEffect(() => {
    start(scoreId);
  });

  const onMessage = async (event: WebViewMessageEvent) => {
    let message: {
      type: string;
      id?: string;
      page?: number;
      /** Name found in the PDF, "" if none. */
      title?: string;
      data?: string;
      numPages?: number;
      message?: string;
    };
    try {
      message = JSON.parse(event.nativeEvent.data);
    } catch {
      return;
    }
    if (message.type === "ready") {
      ready.current = true;
      start(scoreId);
    } else if (message.type === "thumbnail" && message.id && message.data) {
      // A page that is no longer the chosen one (the user picked another meanwhile).
      if (
        (library.getScore(message.id)?.thumbnailPage ?? 0) !==
        (message.page ?? 0)
      )
        return;
      // Only the name was wanted: keep the thumbnail it already has (it may be a photo).
      if (library.getScore(message.id)?.thumbnail) {
        library.updateScoreLocal(message.id, {
          pageCount: message.numPages,
          suggestedTitle: message.title ?? "",
        });
        return;
      }
      try {
        await saveThumbnail(
          message.id,
          message.data.replace(/^data:image\/\w+;base64,/, ""),
        );
        library.updateScoreLocal(message.id, {
          thumbnail: "ok",
          pageCount: message.numPages,
          thumbnailVersion: Date.now(),
          suggestedTitle: message.title ?? "",
        });
      } catch {
        library.updateScoreLocal(message.id, {
          thumbnail: "failed",
          suggestedTitle: "",
        });
      }
    } else if (message.type === "thumbnailError" && message.id) {
      console.warn("Thumbnail failed:", message.message);
      library.updateScoreLocal(
        message.id,
        library.getScore(message.id)?.thumbnail
          ? { suggestedTitle: "" }
          : { thumbnail: "failed", suggestedTitle: "" },
      );
    }
  };

  return (
    <View style={styles.hidden} pointerEvents="none">
      <WebView
        ref={webView}
        source={SOURCE}
        originWhitelist={["*"]}
        onMessage={onMessage}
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
