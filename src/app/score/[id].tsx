import { router, useLocalSearchParams } from "expo-router";
import { useKeepAwake } from "expo-keep-awake";
import { StatusBar } from "expo-status-bar";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Alert, StyleSheet, useWindowDimensions, View } from "react-native";
import { WebView as RNWebView, type WebViewMessageEvent } from "react-native-webview";

import { AnnotationToolbar, ReaderTopBar, type ToolId, TOOLS } from "@/components/reader-controls";
import { useLibrary } from "@/lib/library-context";
import { type Annotations, loadAnnotations, readScoreBase64, saveAnnotations } from "@/lib/storage";
import { VIEWER_HTML } from "@/viewer/viewer-html.generated";

// The package types default the generic to `undefined`, which turns every prop into `never`.
const WebView = RNWebView<object>;
type WebViewHandle = InstanceType<typeof RNWebView<object>>;

// Kept at module level so the WebView never sees a new source and reloads.
const VIEWER_SOURCE = { html: VIEWER_HTML };

type ViewerMessage =
  | { type: "ready" }
  | { type: "loaded"; numPages: number }
  | { type: "page"; page: number }
  | { type: "end" }
  | { type: "start" }
  | { type: "toggleChrome" }
  | { type: "annotations"; annotations: Annotations; canUndo: boolean }
  | { type: "error"; message: string };

type Params = {
  id: string;
  /** When opened from a setlist: the setlist id and this score's position in it. */
  setlist?: string;
  pos?: string;
  /** Where to open: the remembered page (default), the first page or the last page. */
  start?: "first" | "last";
};

export default function ReaderScreen() {
  useKeepAwake();
  const { id, setlist: setlistId, pos, start } = useLocalSearchParams<Params>();
  const library = useLibrary();
  const score = library.getScore(id);
  const setlist = setlistId ? library.getSetlist(setlistId) : undefined;
  const position = pos !== undefined ? Number(pos) : -1;

  const { width, height } = useWindowDimensions();
  // Two pages side by side on iPad (or any large screen) in landscape.
  const twoUp = width > height && Math.min(width, height) >= 600;

  const webView = useRef<WebViewHandle>(null);
  const viewerReady = useRef(false);
  const pending = useRef<{ data: string; annotations: Annotations } | null>(null);
  const pageEvents = useRef(0);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unsaved = useRef<Annotations | null>(null);

  const [chromeVisible, setChromeVisible] = useState(true);
  const [annotating, setAnnotating] = useState(false);
  const [tool, setTool] = useState<ToolId>("pen-red");
  const [canUndo, setCanUndo] = useState(false);
  const [page, setPage] = useState(0);
  const [numPages, setNumPages] = useState(score?.pageCount ?? 0);

  const run = (js: string) => webView.current?.injectJavaScript(`${js}; true;`);

  // Sends the PDF to the viewer once both the file and the viewer page are ready.
  const openInViewer = () => {
    if (!viewerReady.current || !pending.current) return;
    const { data, annotations } = pending.current;
    pending.current = null;
    const startPage = start === "first" ? 0 : start === "last" ? Number.MAX_SAFE_INTEGER : (score?.lastPage ?? 0);
    run(`window.viewer.open(${JSON.stringify(data)}, ${JSON.stringify({ page: startPage, twoUp, annotations })})`);
  };
  const openWhenLoaded = useEffectEvent(openInViewer);

  useEffect(() => {
    let cancelled = false;
    Promise.all([readScoreBase64(id), loadAnnotations(id)])
      .then(([data, annotations]) => {
        if (cancelled) return;
        pending.current = { data, annotations };
        openWhenLoaded();
      })
      .catch((error) => {
        if (!cancelled) Alert.alert("Could not open score", String(error), [{ text: "OK", onPress: () => router.back() }]);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    run(`window.viewer && window.viewer.setTwoUp(${twoUp})`);
  }, [twoUp]);

  useEffect(() => {
    const config = annotating ? TOOLS[tool] : { mode: "read" };
    run(`window.viewer && window.viewer.setTool(${JSON.stringify(config)})`);
  }, [annotating, tool]);

  const flushAnnotations = () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
    if (unsaved.current) {
      const data = unsaved.current;
      unsaved.current = null;
      saveAnnotations(id, data)
        .then(() => library.markAnnotationsChanged(id))
        .catch((error) => console.warn("Saving annotations failed", error));
    }
  };
  const flushOnLeave = useEffectEvent(flushAnnotations);

  // Save any pending markings when leaving the screen.
  useEffect(() => () => flushOnLeave(), []);

  const goToNeighbour = (direction: 1 | -1) => {
    if (!setlist || position < 0) return false;
    let p = position + direction;
    while (p >= 0 && p < setlist.scoreIds.length && !library.getScore(setlist.scoreIds[p])) p += direction;
    if (p < 0 || p >= setlist.scoreIds.length) return false;
    flushAnnotations();
    router.replace({
      pathname: "/score/[id]",
      params: { id: setlist.scoreIds[p], setlist: setlist.id, pos: String(p), start: direction > 0 ? "first" : "last" },
    });
    return true;
  };

  const hasNeighbour = (direction: 1 | -1) => {
    if (!setlist || position < 0) return false;
    for (let p = position + direction; p >= 0 && p < setlist.scoreIds.length; p += direction) {
      if (library.getScore(setlist.scoreIds[p])) return true;
    }
    return false;
  };

  const onMessage = (event: WebViewMessageEvent) => {
    let message: ViewerMessage;
    try {
      message = JSON.parse(event.nativeEvent.data);
    } catch {
      return;
    }
    switch (message.type) {
      case "ready":
        viewerReady.current = true;
        openInViewer();
        break;
      case "loaded":
        setNumPages(message.numPages);
        if (score?.pageCount !== message.numPages) library.updateScoreLocal(id, { pageCount: message.numPages });
        break;
      case "page":
        setPage(message.page);
        if (score?.lastPage !== message.page) library.setLastPage(id, message.page);
        // Hide the controls once the musician starts turning pages.
        if (pageEvents.current++ > 0 && !annotating) setChromeVisible(false);
        break;
      case "end":
        goToNeighbour(1);
        break;
      case "start":
        goToNeighbour(-1);
        break;
      case "toggleChrome":
        if (!annotating) setChromeVisible((v) => !v);
        break;
      case "annotations":
        setCanUndo(message.canUndo);
        unsaved.current = message.annotations;
        if (saveTimer.current) clearTimeout(saveTimer.current);
        saveTimer.current = setTimeout(flushAnnotations, 600);
        break;
      case "error":
        console.warn("Viewer:", message.message);
        break;
    }
  };

  const shownPages = twoUp && page + 1 < numPages ? `${page + 1}–${page + 2}` : `${page + 1}`;
  const pageLabel = numPages ? `Page ${shownPages} of ${numPages}` : "Loading…";
  const setlistLabel = setlist && position >= 0 ? `${setlist.name} ${position + 1}/${setlist.scoreIds.length}` : undefined;
  const showChrome = chromeVisible || annotating;

  return (
    <View style={styles.container}>
      <StatusBar hidden={!showChrome} style="light" animated />
      <WebView
        ref={webView}
        source={VIEWER_SOURCE}
        originWhitelist={["*"]}
        onMessage={onMessage}
        style={styles.webView}
        scrollEnabled={false}
        bounces={false}
        contentInsetAdjustmentBehavior="never"
        automaticallyAdjustContentInsets={false}
        allowsLinkPreview={false}
        hideKeyboardAccessoryView
        webviewDebuggingEnabled={__DEV__}
        onContentProcessDidTerminate={() => {
          // iOS may kill the web process under memory pressure; reload the score.
          viewerReady.current = false;
          webView.current?.reload();
          Promise.all([readScoreBase64(id), loadAnnotations(id)]).then(([data, annotations]) => {
            pending.current = { data, annotations };
            openInViewer();
          });
        }}
      />
      {showChrome ? (
        <ReaderTopBar
          title={score?.title ?? ""}
          pageLabel={pageLabel}
          setlistLabel={setlistLabel}
          annotating={annotating}
          onClose={() => router.back()}
          onToggleAnnotate={() => setAnnotating((a) => !a)}
          onPrevScore={setlist && hasNeighbour(-1) ? () => goToNeighbour(-1) : undefined}
          onNextScore={setlist && hasNeighbour(1) ? () => goToNeighbour(1) : undefined}
        />
      ) : null}
      {annotating ? (
        <AnnotationToolbar
          tool={tool}
          canUndo={canUndo}
          onSelect={setTool}
          onUndo={() => run("window.viewer.undo()")}
          onClearPage={() => run("window.viewer.clearPage()")}
          onDone={() => {
            setAnnotating(false);
            setChromeVisible(false);
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#1c1c1e" },
  webView: { flex: 1, backgroundColor: "#1c1c1e" },
});
