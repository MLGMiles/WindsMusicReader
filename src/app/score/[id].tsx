import { router, useLocalSearchParams } from "expo-router";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { StatusBar } from "expo-status-bar";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActionSheetIOS,
  Alert,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSystemReduceMotion } from "@/lib/use-reduce-motion";
import {
  WebView as RNWebView,
  type WebViewMessageEvent,
} from "react-native-webview";

import {
  AnnotationToolbar,
  askLayerName,
  ReaderTopBar,
  type ToolKind,
  topBarHeight,
  viewerTool,
} from "@/components/reader-controls";
import { BookmarksSheet } from "@/components/bookmarks-sheet";
import { BusyOverlay } from "@/components/busy-overlay";
import { PageBar } from "@/components/page-bar";
import { useShareScore } from "@/components/share-score";
import { ToolWindows } from "@/components/tool-windows";
import { useLibrary } from "@/lib/library-context";
import { usePractice } from "@/lib/practice-context";
import {
  ANIMATION_DURATIONS,
  type Annotations,
  joinLayout,
  layersOf,
  newId,
  type ScoreExtras,
  type PageOrder,
  type ShortcutAction,
  splitLayout,
  loadAnnotations,
  readScoreBase64,
  saveAnnotations,
} from "@/lib/storage";
import { useTools } from "@/lib/tools-context";
import { VIEWER_HTML } from "@/viewer/viewer-html.generated";

// The package types default the generic to `undefined`, which turns every prop into `never`.
const WebView = RNWebView<object>;
type WebViewHandle = InstanceType<typeof RNWebView<object>>;

// Kept at module level so the WebView never sees a new source and reloads.
const VIEWER_SOURCE = { html: VIEWER_HTML };

type ViewerMessage =
  | { type: "ready" }
  | { type: "loaded"; numPages: number }
  | { type: "page"; page: number; half?: boolean }
  | { type: "end" }
  | { type: "start" }
  | { type: "shortcut"; action: ShortcutAction }
  | { type: "exitMarkup" }
  | { type: "pageThumb"; index: number; data: string }
  | {
      type: "annotations";
      annotations: Annotations;
      canUndo: boolean;
      canRedo: boolean;
    }
  | { type: "placeText"; page: number; x: number; y: number }
  | { type: "editText"; page: number; index: number; item: { s: string } }
  | { type: "placeLink"; page: number; x: number; y: number }
  | { type: "editLink"; page: number; index: number; item: { to: number } }
  | { type: "hairpinSelected"; opening: number }
  | { type: "pencilMarkup" }
  | { type: "pencilDetected" }
  | { type: "zoom"; zoom: number; canZoomIn: boolean; canZoomOut: boolean }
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
  const { id, setlist: setlistId, pos, start } = useLocalSearchParams<Params>();
  const library = useLibrary();
  const score = library.getScore(id);
  const setlist = setlistId ? library.getSetlist(setlistId) : undefined;
  const position = pos !== undefined ? Number(pos) : -1;

  const { width, height } = useWindowDimensions();
  const {
    readerMode,
    pageFit,
    pageLayout,
    darkPages,
    markup,
    pencilStartsMarkup,
    pencilDetected,
    halfPageTurns,
    halfPageSwapSwipes,
    animations: animationsSetting,
    followReduceMotion,
    announcePages,
    animationSpeed,
    frameRate,
    keepAwake,
    shortcuts,
    rememberPage,
    pedalKeys,
  } = library.settings;
  const insets = useSafeAreaInsets();
  const practice = usePractice();

  // Practice time counts toward this score while it's open.
  const setPracticeScore = useEffectEvent((scoreId: string | null) =>
    practice.setActiveScore(scoreId),
  );
  useEffect(() => {
    setPracticeScore(id);
    return () => setPracticeScore(null);
  }, [id]);
  // Changes when the pages are edited, so the score opens again with the new order.
  const layoutVersion = score?.layoutVersion ?? 0;
  const tools = useTools();

  // Keep the screen on while the score is open (unless turned off in Settings).
  useEffect(() => {
    if (keepAwake !== "reading") return;
    activateKeepAwakeAsync("reader").catch(() => {});
    return () => {
      deactivateKeepAwake("reader").catch(() => {});
    };
  }, [keepAwake]);

  // The tuner stops listening when the score is closed.
  const closeTuner = useEffectEvent(() => tools.toggle("tuner", false));
  useEffect(() => () => closeTuner(), []);

  // For "Last Used" sorting in the library.
  const markOpened = useEffectEvent(() => library.markOpened(id));
  useEffect(() => {
    markOpened();
  }, [id]);
  const landscape = width > height;
  // Two pages side by side in landscape: automatically only on large screens (iPad).
  const twoUp =
    pageLayout === "double"
      ? landscape
      : pageLayout === "auto"
        ? landscape && Math.min(width, height) >= 600
        : false;
  const systemReduceMotion = useSystemReduceMotion();
  const animations = animationsSetting && !(followReduceMotion && systemReduceMotion);
  const viewOptions = {
    mode: readerMode,
    fit: pageFit,
    twoUp,
    dark: darkPages,
    halfPage: halfPageTurns,
    halfSwapSwipes: halfPageSwapSwipes,
    animation: {
      enabled: animations,
      duration: ANIMATION_DURATIONS[animationSpeed].page,
      // Auto and Maximum animate at the screen's full rate; nothing is redrawn while a page is still.
      fps: frameRate === "max" || frameRate === "auto" ? 0 : Number(frameRate),
    },
  };
  const viewOptionsJson = JSON.stringify(viewOptions);
  // Pages that are taller than the screen need the web view to scroll.
  const scrolls = readerMode === "scroll" || pageFit === "width";

  const webView = useRef<WebViewHandle>(null);
  const viewerReady = useRef(false);
  /** Bumped to build a new web view after iOS closes the old one. */
  const [viewerKey, setViewerKey] = useState(0);
  /** The page to reopen on after that, instead of the usual start page. */
  const resumePage = useRef<number | null>(null);
  /** The page order and turns of this score (saved with the markings), or null for the PDF's own. */
  const pageOrder = useRef<PageOrder | null>(null);
  const pending = useRef<{ data: string; annotations: Annotations } | null>(
    null,
  );
  const pageEvents = useRef(0);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unsaved = useRef<Annotations | null>(null);
  /** The markings as last seen, so extras (bookmarks, layers, crop) can be saved with them. */
  const lastAnnotations = useRef<Annotations>({});
  /** Bookmarks, layers and crop, saved with the markings. */
  const extrasRef = useRef<ScoreExtras>({});
  const [extras, setExtras] = useState<ScoreExtras>({});
  /** The layer new markings go on. */
  const [layer, setLayer] = useState("main");
  /** Performance lock: only page turns work until it's unlocked. */
  const [locked, setLocked] = useState(false);
  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  const layers = layersOf(extras);
  const layersJson = JSON.stringify({
    current: layer,
    hidden: layers.filter((l) => l.hidden).map((l) => l.id),
  });

  const [chromeVisible, setChromeVisible] = useState(true);
  // Zoom and markup buttons stay hidden until the page is tapped.
  const [toolsVisible, setToolsVisible] = useState(false);
  const [zoom, setZoom] = useState({ canZoomIn: true, canZoomOut: false });
  const [annotating, setAnnotating] = useState(false);
  const [tool, setTool] = useState<ToolKind>("pen");
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [page, setPage] = useState(0);
  const [half, setHalf] = useState(false);
  const [numPages, setNumPages] = useState(score?.pageCount ?? 0);
  // Page pictures for the page bar, asked for as they scroll into view.
  const [pageThumbs, setPageThumbs] = useState<Record<number, string>>({});
  const requestedThumbs = useRef(new Set<number>());
  /** A page chosen in the page bar: keep the bars showing for that page change. */
  const jumpedFromBar = useRef(false);

  const run = (js: string) => webView.current?.injectJavaScript(`${js}; true;`);

  // Markup state for the viewer: whether the tools are open, the tool, and Apple Pencil behavior.
  const markupJson = JSON.stringify({
    annotating,
    tool: viewerTool(tool, markup),
    pencilStartsMarkup,
    pencilDetected,
  });
  const shortcutsJson = JSON.stringify(shortcuts);

  // Sends the PDF to the viewer once both the file and the viewer page are ready.
  const openInViewer = () => {
    if (!viewerReady.current || !pending.current) return;
    const { data, annotations: saved } = pending.current;
    pending.current = null;
    const { annotations, layout, extras: savedExtras } = splitLayout(saved);
    pageOrder.current = layout;
    lastAnnotations.current = annotations;
    extrasRef.current = savedExtras;
    setExtras(savedExtras);
    const hidden = layersOf(savedExtras)
      .filter((l) => l.hidden)
      .map((l) => l.id);
    const resume = resumePage.current;
    resumePage.current = null;
    const startPage =
      resume !== null
        ? resume
        : start === "first"
          ? 0
          : start === "last"
            ? Number.MAX_SAFE_INTEGER
            : rememberPage
              ? (score?.lastPage ?? 0)
              : 0;
    run(`window.viewer.setMarkup(${markupJson})`);
    run(`window.viewer.setShortcuts(${shortcutsJson})`);
    run(`window.viewer.setKeys(${JSON.stringify(pedalKeys)})`);
    run(
      `window.viewer.open(${JSON.stringify(data)}, ${JSON.stringify({ ...viewOptions, page: startPage, annotations, layout, crop: !!savedExtras.crop, layers: { current: layer, hidden } })})`,
    );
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
        if (!cancelled)
          Alert.alert("Could not open score", String(error), [
            { text: "OK", onPress: () => router.back() },
          ]);
      });
    return () => {
      cancelled = true;
    };
  }, [id, layoutVersion]);

  useEffect(() => {
    run(`window.viewer && window.viewer.setOptions(${viewOptionsJson})`);
  }, [viewOptionsJson]);

  useEffect(() => {
    run(`window.viewer && window.viewer.setMarkup(${markupJson})`);
  }, [markupJson]);

  useEffect(() => {
    run(`window.viewer && window.viewer.setShortcuts(${shortcutsJson})`);
  }, [shortcutsJson]);

  useEffect(() => {
    run(`window.viewer && window.viewer.setLayers(${layersJson})`);
  }, [layersJson]);

  const crop = !!extras.crop;
  useEffect(() => {
    run(`window.viewer && window.viewer.setCrop(${crop})`);
  }, [crop]);

  useEffect(() => {
    run(`window.viewer && window.viewer.setLocked(${locked})`);
  }, [locked]);

  useEffect(() => {
    run(`window.viewer && window.viewer.setKeys(${JSON.stringify(pedalKeys)})`);
  }, [pedalKeys]);

  // First tap shows the buttons; the next one hides everything.
  const toggleControls = () => {
    if (annotating || locked) return;
    if (chromeVisible && toolsVisible) {
      setChromeVisible(false);
      setToolsVisible(false);
    } else {
      setChromeVisible(true);
      setToolsVisible(true);
    }
  };

  /** Shortcuts the viewer hands over (page turns and zoom it does itself). */
  const runShortcut = (action: ShortcutAction) => {
    switch (action) {
      case "toggleControls":
        return toggleControls();
      case "back":
        if (!annotating) router.back();
        return;
      case "markup":
        return setAnnotating((a) => !a);
      case "metronome":
      case "tuner":
      case "timer":
        return tools.toggle(action);
      case "metronomeStartStop":
        return tools.startStopMetronome();
      case "nextScore":
        return void goToNeighbour(1);
      case "prevScore":
        return void goToNeighbour(-1);
    }
  };

  const flushAnnotations = () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
    if (!unsaved.current) return Promise.resolve();
    const data = unsaved.current;
    unsaved.current = null;
    return saveAnnotations(
      id,
      joinLayout(data, pageOrder.current, extrasRef.current),
    )
      .then(() => library.markAnnotationsChanged(id))
      .catch((error) => console.warn("Saving annotations failed", error));
  };

  /** Changes bookmarks, layers or crop and saves them with the markings. */
  const updateExtras = (patch: Partial<ScoreExtras>) => {
    const next = { ...extrasRef.current, ...patch };
    extrasRef.current = next;
    setExtras(next);
    unsaved.current = unsaved.current ?? lastAnnotations.current;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(flushAnnotations, 300);
  };

  const layerActions = {
    layers,
    current: layer,
    onSelect: (layerId: string) => {
      setLayer(layerId);
      if (layers.find((l) => l.id === layerId)?.hidden)
        updateExtras({
          layers: layers.map((l) =>
            l.id === layerId ? { ...l, hidden: false } : l,
          ),
        });
    },
    onToggle: (layerId: string) => {
      const target = layers.find((l) => l.id === layerId);
      if (!target) return;
      if (!target.hidden && layerId === layer) {
        Alert.alert(
          "This is the layer you’re drawing on",
          "Choose another layer to draw on first, then hide this one.",
        );
        return;
      }
      updateExtras({
        layers: layers.map((l) =>
          l.id === layerId ? { ...l, hidden: !l.hidden } : l,
        ),
      });
    },
    onAdd: () =>
      askLayerName("New Layer", "", (name) => {
        const layerId = newId();
        updateExtras({ layers: [...layers, { id: layerId, name }] });
        setLayer(layerId);
      }),
    onEdit: (layerId: string) => {
      const target = layers.find((l) => l.id === layerId);
      if (!target) return;
      const rename = () =>
        askLayerName("Rename Layer", target.name, (name) =>
          updateExtras({
            layers: layers.map((l) => (l.id === layerId ? { ...l, name } : l)),
          }),
        );
      if (layerId === "main") {
        rename();
        return;
      }
      Alert.alert(target.name, undefined, [
        { text: "Rename", onPress: rename },
        {
          text: "Delete Layer and Its Markings",
          style: "destructive",
          onPress: () =>
            Alert.alert(
              `Delete “${target.name}”?`,
              "Its markings are deleted too.",
              [
                { text: "Cancel", style: "cancel" },
                {
                  text: "Delete",
                  style: "destructive",
                  onPress: () => {
                    run(
                      `window.viewer.removeLayer(${JSON.stringify(layerId)})`,
                    );
                    updateExtras({
                      layers: layers.filter((l) => l.id !== layerId),
                    });
                    if (layer === layerId) setLayer("main");
                  },
                },
              ],
            ),
        },
        { text: "Cancel", style: "cancel" },
      ]);
    },
  };

  const lock = () => {
    setAnnotating(false);
    setChromeVisible(false);
    setToolsVisible(false);
    setLocked(true);
  };

  /** More: bookmarks, the recorder, cropping, the performance lock and Settings. */
  const openMore = () => {
    const items: { label: string; run: () => void }[] = [
      { label: "Bookmarks…", run: () => setBookmarksOpen(true) },
      {
        label: tools.open.recorder ? "Close Recorder" : "Record Yourself…",
        run: () => tools.toggle("recorder"),
      },
      {
        label: crop ? "Show Whole Pages (Uncrop)" : "Crop White Margins",
        run: () => {
          if (readerMode !== "paged" && !crop) {
            Alert.alert(
              "Page by Page Only",
              "Cropping works when reading page by page (Settings → Reading).",
            );
            return;
          }
          updateExtras({ crop: !crop });
        },
      },
      { label: "Performance Lock", run: lock },
      {
        label: "Settings",
        run: () => {
          flushAnnotations();
          router.push("/settings");
        },
      },
    ];
    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options: [...items.map((i) => i.label), "Cancel"],
          cancelButtonIndex: items.length,
          title: score?.title,
        },
        (index) => items[index]?.run(),
      );
    } else {
      Alert.alert("More", undefined, [
        ...items.map((i) => ({ text: i.label, onPress: i.run })),
        { text: "Cancel", style: "cancel" as const },
      ]);
    }
  };

  const share = useShareScore();
  const shareScore = async () => {
    await flushAnnotations();
    if (score) share.ask(score);
  };

  /** Asks for a page number for a jump link (1 to the last page). */
  const askLinkPage = (
    title: string,
    current: string,
    onPage: (index: number) => void,
    onDelete?: () => void,
  ) =>
    Alert.prompt(
      title,
      `Which page should it jump to? (1–${numPages})`,
      [
        ...(onDelete
          ? [
              {
                text: "Delete Link",
                style: "destructive" as const,
                onPress: onDelete,
              },
            ]
          : []),
        { text: "Cancel", style: "cancel" as const },
        {
          text: "OK",
          onPress: (value?: string) => {
            const n = Math.round(Number(value));
            if (n >= 1 && n <= numPages) onPage(n - 1);
            else
              Alert.alert(
                "No such page",
                `Choose a page from 1 to ${numPages}.`,
              );
          },
        },
      ],
      "plain-text",
      current,
      "number-pad",
    );
  const flushOnLeave = useEffectEvent(flushAnnotations);

  // Save any pending markings when leaving the screen.
  useEffect(
    () => () => {
      void flushOnLeave();
    },
    [],
  );

  const goToNeighbour = (direction: 1 | -1) => {
    if (!setlist || position < 0) return false;
    let p = position + direction;
    while (
      p >= 0 &&
      p < setlist.scoreIds.length &&
      !library.getScore(setlist.scoreIds[p])
    )
      p += direction;
    if (p < 0 || p >= setlist.scoreIds.length) return false;
    flushAnnotations();
    router.replace({
      pathname: "/score/[id]",
      params: {
        id: setlist.scoreIds[p],
        setlist: setlist.id,
        pos: String(p),
        start: direction > 0 ? "first" : "last",
      },
    });
    return true;
  };

  const hasNeighbour = (direction: 1 | -1) => {
    if (!setlist || position < 0) return false;
    for (
      let p = position + direction;
      p >= 0 && p < setlist.scoreIds.length;
      p += direction
    ) {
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
        setPageThumbs({});
        requestedThumbs.current.clear();
        if (score?.pageCount !== message.numPages)
          library.updateScoreLocal(id, { pageCount: message.numPages });
        break;
      case "page":
        setPage(message.page);
        setHalf(!!message.half);
        if (announcePages && numPages > 0)
          AccessibilityInfo.announceForAccessibility(`Page ${message.page + 1} of ${numPages}`);
        if (score?.lastPage !== message.page)
          library.setLastPage(id, message.page);
        // Hide the controls once the musician starts turning pages.
        if (jumpedFromBar.current) {
          jumpedFromBar.current = false;
          pageEvents.current++;
        } else if (pageEvents.current++ > 0 && !annotating) {
          setChromeVisible(false);
          setToolsVisible(false);
        }
        break;
      case "end":
        goToNeighbour(1);
        break;
      case "start":
        goToNeighbour(-1);
        break;
      case "shortcut":
        runShortcut(message.action);
        break;
      case "pageThumb":
        setPageThumbs((all) => ({ ...all, [message.index]: message.data }));
        break;
      case "exitMarkup":
        // A finger tap closed markup (Apple Pencil Starts Markup); the next tap turns the page.
        setAnnotating(false);
        setChromeVisible(false);
        setToolsVisible(false);
        break;
      case "zoom":
        setZoom({
          canZoomIn: message.canZoomIn,
          canZoomOut: message.canZoomOut,
        });
        break;
      case "placeText": {
        const { page: p, x, y } = message;
        Alert.prompt("Add Text", undefined, [
          { text: "Cancel", style: "cancel" },
          {
            text: "Add",
            onPress: (text?: string) =>
              text?.trim() &&
              run(
                `window.viewer.addText(${p}, ${x}, ${y}, ${JSON.stringify(text)})`,
              ),
          },
        ]);
        break;
      }
      case "editText": {
        const { page: p, index } = message;
        Alert.prompt(
          "Edit Text",
          undefined,
          [
            {
              text: "Delete",
              style: "destructive",
              onPress: () =>
                run(`window.viewer.updateItem(${p}, ${index}, null)`),
            },
            { text: "Cancel", style: "cancel" },
            {
              text: "Save",
              onPress: (text?: string) =>
                run(
                  text?.trim()
                    ? `window.viewer.updateItem(${p}, ${index}, ${JSON.stringify({ s: text })})`
                    : `window.viewer.updateItem(${p}, ${index}, null)`,
                ),
            },
          ],
          "plain-text",
          message.item.s,
        );
        break;
      }
      case "placeLink": {
        const { page: p, x, y } = message;
        askLinkPage("Add Jump Link", "", (to) =>
          run(`window.viewer.addLink(${p}, ${x}, ${y}, ${to})`),
        );
        break;
      }
      case "editLink": {
        const { page: p, index } = message;
        askLinkPage(
          "Change Jump Link",
          String(message.item.to + 1),
          (to) =>
            run(
              `window.viewer.updateItem(${p}, ${index}, ${JSON.stringify({ to })})`,
            ),
          () => run(`window.viewer.updateItem(${p}, ${index}, null)`),
        );
        break;
      }
      case "hairpinSelected":
        // Show the touched hairpin's opening on the slider (and use it for the next one).
        if (markup.hairpinOpening !== message.opening)
          library.updateSettings({
            markup: { ...markup, hairpinOpening: message.opening },
          });
        break;
      case "pencilMarkup":
        // The Apple Pencil touched the page: the viewer is already drawing; show the tools.
        if (!locked) setAnnotating(true);
        break;
      case "pencilDetected":
        if (!pencilDetected) library.updateSettings({ pencilDetected: true });
        break;
      case "annotations":
        setCanUndo(message.canUndo);
        setCanRedo(message.canRedo);
        unsaved.current = message.annotations;
        lastAnnotations.current = message.annotations;
        if (saveTimer.current) clearTimeout(saveTimer.current);
        saveTimer.current = setTimeout(flushAnnotations, 600);
        break;
      case "error":
        console.warn("Viewer:", message.message);
        break;
    }
  };

  const shownPages =
    (half || (twoUp && readerMode === "paged")) && page + 1 < numPages
      ? `${page + 1}–${page + 2}`
      : `${page + 1}`;
  const pageLabel = numPages ? `Page ${shownPages} of ${numPages}` : "Loading…";
  const setlistLabel =
    setlist && position >= 0
      ? `${setlist.name} ${position + 1}/${setlist.scoreIds.length}`
      : undefined;
  const showChrome = (chromeVisible || annotating) && !locked;

  return (
    <View style={styles.container}>
      <StatusBar hidden={!showChrome} style="light" animated />
      <WebView
        key={viewerKey}
        ref={webView}
        source={VIEWER_SOURCE}
        originWhitelist={["*"]}
        onMessage={onMessage}
        style={styles.webView}
        scrollEnabled={scrolls}
        bounces={false}
        contentInsetAdjustmentBehavior="never"
        automaticallyAdjustContentInsets={false}
        allowsLinkPreview={false}
        hideKeyboardAccessoryView
        webviewDebuggingEnabled={__DEV__}
        onContentProcessDidTerminate={() => {
          // iOS closed the web view's process (usually low memory). Calling reload() on a page built
          // from an HTML string comes back blank on iOS, so build a new web view instead.
          viewerReady.current = false;
          requestedThumbs.current.clear();
          resumePage.current = page;
          setViewerKey((k) => k + 1);
          // Save markings still waiting to be saved, then reopen with them.
          flushAnnotations()
            .then(() => Promise.all([readScoreBase64(id), loadAnnotations(id)]))
            .then(([data, annotations]) => {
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
          showTools={toolsVisible || annotating}
          canZoomIn={zoom.canZoomIn}
          canZoomOut={zoom.canZoomOut}
          onZoomIn={() => run("window.viewer.zoomIn()")}
          onZoomOut={() => run("window.viewer.zoomOut()")}
          metronomeOpen={tools.open.metronome}
          tunerOpen={tools.open.tuner}
          timerOpen={tools.open.timer}
          metronomeRunning={tools.metronome.running}
          timerRunning={tools.timer.state === "running"}
          onMetronome={() => tools.toggle("metronome")}
          onTuner={() => tools.toggle("tuner")}
          onTimer={() => tools.toggle("timer")}
          droneOpen={tools.open.drone}
          droneRunning={tools.drone.playing}
          onDrone={() => tools.toggle("drone")}
          onShare={() => void shareScore()}
          onMore={openMore}
          moreActive={tools.open.recorder}
          onPrevScore={
            setlist && hasNeighbour(-1) ? () => goToNeighbour(-1) : undefined
          }
          onNextScore={
            setlist && hasNeighbour(1) ? () => goToNeighbour(1) : undefined
          }
        />
      ) : null}
      <ToolWindows
        score={score ? { id, title: score.title } : null}
        topOffset={
          showChrome ? topBarHeight(width, toolsVisible || annotating) + 8 : 8
        }
      />
      {chromeVisible && !annotating && !locked ? (
        <PageBar
          numPages={numPages}
          current={
            (half || (twoUp && readerMode === "paged")) && page + 1 < numPages
              ? [page, page + 1]
              : [page]
          }
          thumbs={pageThumbs}
          onRequest={(indexes) => {
            const fresh = indexes.filter(
              (i) => !requestedThumbs.current.has(i),
            );
            if (!fresh.length) return;
            for (const i of fresh) requestedThumbs.current.add(i);
            run(`window.viewer.pageThumbs(${JSON.stringify(fresh)})`);
          }}
          onEdit={() => {
            flushAnnotations();
            router.push({ pathname: "/edit-pages/[id]", params: { id } });
          }}
          onSelect={(index) => {
            jumpedFromBar.current = true;
            run(`window.viewer.goTo(${index})`);
          }}
        />
      ) : null}
      {annotating ? (
        <AnnotationToolbar
          tool={tool}
          markup={markup}
          canUndo={canUndo}
          canRedo={canRedo}
          onSelect={setTool}
          onChange={(patch) => {
            library.updateSettings({ markup: { ...markup, ...patch } });
            // The Opening slider also reshapes the hairpin just drawn or touched.
            if (patch.hairpinOpening !== undefined)
              run(`window.viewer.setHairpinOpening(${patch.hairpinOpening})`);
          }}
          layers={layerActions}
          onUndo={() => run("window.viewer.undo()")}
          onRedo={() => run("window.viewer.redo()")}
          onDone={() => {
            setAnnotating(false);
            setChromeVisible(false);
            setToolsVisible(false);
          }}
        />
      ) : null}
      {locked ? (
        <Pressable
          onLongPress={() => setLocked(false)}
          delayLongPress={700}
          onPress={() =>
            Alert.alert(
              "Performance Lock Is On",
              "Only page turns work. Press and hold the lock button to unlock.",
            )
          }
          accessibilityLabel="Performance lock is on. Press and hold to unlock."
          style={({ pressed }) => [
            styles.lockBadge,
            { top: insets.top + 8, right: insets.right + 12 },
            pressed && { opacity: 0.6 },
          ]}
        >
          <Text style={styles.lockText}>🔒 Hold to Unlock</Text>
        </Pressable>
      ) : null}
      <BookmarksSheet
        visible={bookmarksOpen}
        bookmarks={Array.isArray(extras.bookmarks) ? extras.bookmarks : []}
        page={page}
        numPages={numPages}
        onGo={(index) => {
          jumpedFromBar.current = true;
          run(`window.viewer.goTo(${index})`);
        }}
        onChange={(bookmarks) => updateExtras({ bookmarks })}
        onClose={() => setBookmarksOpen(false)}
      />
      <BusyOverlay message={share.busy} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#1c1c1e" },
  webView: { flex: 1, backgroundColor: "#1c1c1e" },
  lockBadge: {
    position: "absolute",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    backgroundColor: "rgba(28,28,30,0.55)",
  },
  lockText: {
    color: "rgba(255,255,255,0.85)",
    fontSize: 13,
    fontWeight: "600",
  },
});
