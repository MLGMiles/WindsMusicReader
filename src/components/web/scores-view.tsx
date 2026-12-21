import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";

import {
  downloadFile,
  pdfName,
  webStyles,
} from "@/components/web/account";
import {
  blobToBase64,
  exportWithMarkings,
  FRAME_HTML,
  hiddenLayersOf,
  listenToFrame,
  viewerOf,
} from "@/components/web/viewer-frame";
import {
  type Annotations,
  type PageOrder,
  type ScoreExtras,
  splitLayout,
} from "@/lib/storage";
import { SCORES_BUCKET, supabase } from "@/lib/supabase";
import {
  deleteScoreOnServer,
  parseTags,
  saveReadingPage,
  saveScoreDetails,
  type ScoreMeta,
} from "@/lib/web-data";

/**
 * The computer website's Scores tab: every synced score, opened in the app's own viewer (with
 * your markings and page edits), and downloaded as the original PDF or with markings. Web only.
 */

export type WebScore = {
  id: string;
  title: string;
  added_at: number;
  page_count: number | null;
  updated_at: number;
  annotations_updated_at: number;
  last_page?: number;
  meta?: ScoreMeta | null;
};

type Saved = { annotations: Annotations; layout: PageOrder | null; extras: ScoreExtras };

const COLUMNS = "id,title,added_at,page_count,last_page,updated_at,annotations_updated_at";

async function fetchPdf(userId: string, id: string) {
  const { data, error } = await supabase!.storage
    .from(SCORES_BUCKET)
    .download(`${userId}/${id}.pdf`);
  if (error || !data)
    throw new Error(
      error?.message ||
        "The PDF isn’t on the server yet. Sync on the device that has it.",
    );
  return data;
}

async function fetchMarkings(id: string): Promise<Saved> {
  const { data, error } = await supabase!
    .from("scores")
    .select("annotations")
    .eq("id", id)
    .maybeSingle<{ annotations: Annotations | null }>();
  if (error) throw new Error(error.message);
  return splitLayout(data?.annotations ?? {});
}

const hasEdits = (score: WebScore) => score.annotations_updated_at > 0;

function formatDate(ms: number) {
  if (!ms) return "";
  return new Date(ms).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/** Downloads, with a status line per score while they are being made. */
function useDownloads(userId: string) {
  const [status, setStatus] = useState<Record<string, string>>({});
  const set = (id: string, text: string | null) =>
    setStatus((current) => {
      const next = { ...current };
      if (text) next[id] = text;
      else delete next[id];
      return next;
    });

  const download = async (
    score: WebScore,
    withMarkings: boolean,
    loaded?: { blob: Blob; base64: string; saved: Saved },
  ) => {
    set(score.id, "Downloading…");
    try {
      const blob = loaded?.blob ?? (await fetchPdf(userId, score.id));
      if (!withMarkings) {
        downloadFile(blob, pdfName(score.title));
      } else {
        const [base64, saved] = loaded
          ? [loaded.base64, loaded.saved]
          : await Promise.all([blobToBase64(blob), fetchMarkings(score.id)]);
        const pdf = await exportWithMarkings(base64, saved, (done, total) =>
          set(score.id, `Making PDF… page ${done} of ${total}`),
        );
        downloadFile(pdf, pdfName(score.title, " (with markings)"));
      }
      set(score.id, null);
    } catch (error) {
      set(
        score.id,
        `Download failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  };

  return { status, download };
}

type Sort = "name" | "added" | "edited";

export function ScoresView({ userId, openId }: { userId: string; openId?: string }) {
  const [scores, setScores] = useState<WebScore[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("name");
  const [open, setOpen] = useState<WebScore | null>(null);
  const [reload, setReload] = useState(0);
  const [editing, setEditing] = useState<WebScore | null>(null);
  const downloads = useDownloads(userId);

  // Opened from a link (for example from a setlist): go straight to that score.
  const [linkClosed, setLinkClosed] = useState(false);
  const linked = openId && !linkClosed ? scores?.find((s) => s.id === openId) : undefined;
  const current = open ?? linked ?? null;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let result: { data: unknown[] | null; error: { message: string } | null } =
        await supabase!.from("scores").select(`${COLUMNS},meta`).eq("deleted", false);
      // Databases set up before composers and tags.
      if (result.error && /meta/.test(result.error.message))
        result = await supabase!.from("scores").select(COLUMNS).eq("deleted", false);
      if (cancelled) return;
      if (result.error) setError(result.error.message);
      else {
        setError(null);
        setScores((result.data ?? []) as WebScore[]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, reload]);

  const shown = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const list = (scores ?? []).filter((score) => {
      const text = [score.title, score.meta?.composer ?? "", ...(score.meta?.tags ?? [])]
        .join(" ")
        .toLowerCase();
      return words.every((word) => text.includes(word));
    });
    return list.sort((a, b) =>
      sort === "name"
        ? a.title.localeCompare(b.title, undefined, { sensitivity: "base" })
        : sort === "added"
          ? b.added_at - a.added_at
          : b.annotations_updated_at - a.annotations_updated_at,
    );
  }, [scores, query, sort]);

  if (current) {
    return (
      <ScoreReader
        key={current.id}
        score={current}
        userId={userId}
        status={downloads.status[current.id]}
        onDownload={(withMarkings, loaded) =>
          downloads.download(current, withMarkings, loaded)
        }
        onClose={() => {
          setOpen(null);
          setLinkClosed(true);
        }}
      />
    );
  }

  return (
    <View style={styles.gap}>
      <View style={styles.toolbar}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search titles, composers, tags"
          style={[webStyles.input, styles.search]}
        />
        <View style={styles.segment}>
          {(
            [
              ["name", "Name"],
              ["added", "Recently Added"],
              ["edited", "Recently Edited"],
            ] as const
          ).map(([id, label]) => (
            <Pressable
              key={id}
              onPress={() => setSort(id)}
              style={[styles.segmentItem, sort === id && styles.segmentOn]}
            >
              <Text
                style={[styles.segmentText, sort === id && styles.segmentTextOn]}
              >
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
        <Pressable
          onPress={() => setReload((n) => n + 1)}
          style={webStyles.smallButton}
        >
          <Text style={webStyles.smallButtonText}>Refresh</Text>
        </Pressable>
      </View>

      {editing ? (
        <ScoreEditor
          key={editing.id}
          score={editing}
          userId={userId}
          onClose={() => setEditing(null)}
          onSaved={(changes) => {
            setScores((list) =>
              (list ?? []).map((s) => (s.id === editing.id ? { ...s, ...changes } : s)),
            );
            setEditing(null);
          }}
          onDeleted={() => {
            setScores((list) => (list ?? []).filter((s) => s.id !== editing.id));
            setEditing(null);
          }}
        />
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {!scores && !error ? <Text style={webStyles.muted}>Loading…</Text> : null}
      {scores && !scores.length ? (
        <Text style={webStyles.body}>
          No synced scores yet. Sign in on your iPad or iPhone (Settings → Sync)
          and sync, or add PDFs on the Upload page.
        </Text>
      ) : null}
      {scores?.length ? (
        <Text style={webStyles.muted}>
          {query
            ? `${shown.length} of ${scores.length} scores`
            : `${scores.length} scores`}
        </Text>
      ) : null}

      <View style={[webStyles.card, styles.list]}>
        {shown.map((score, index) => (
          <View
            key={score.id}
            style={[styles.row, index > 0 && styles.rowDivider]}
          >
            <Pressable style={styles.rowMain} onPress={() => setOpen(score)}>
              <Text style={styles.rowTitle} numberOfLines={2}>
                {score.title}
              </Text>
              <Text style={webStyles.muted}>
                {[
                  score.meta?.composer || null,
                  score.meta?.tags?.length ? score.meta.tags.join(", ") : null,
                  score.page_count
                    ? `${score.page_count} page${score.page_count === 1 ? "" : "s"}`
                    : null,
                  `Added ${formatDate(score.added_at)}`,
                  hasEdits(score)
                    ? `Edited ${formatDate(score.annotations_updated_at)}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
              {downloads.status[score.id] ? (
                <Text style={styles.status}>{downloads.status[score.id]}</Text>
              ) : null}
            </Pressable>
            <View style={styles.rowButtons}>
              <Pressable
                onPress={() => setOpen(score)}
                style={[webStyles.smallButton, styles.primary]}
              >
                <Text style={[webStyles.smallButtonText, { color: "#fff" }]}>
                  Open
                </Text>
              </Pressable>
              <Pressable onPress={() => setEditing(score)} style={webStyles.smallButton}>
                <Text style={webStyles.smallButtonText}>Edit</Text>
              </Pressable>
              <Pressable
                onPress={() => downloads.download(score, false)}
                style={webStyles.smallButton}
              >
                <Text style={webStyles.smallButtonText}>Download PDF</Text>
              </Pressable>
              {hasEdits(score) ? (
                <Pressable
                  onPress={() => downloads.download(score, true)}
                  style={webStyles.smallButton}
                >
                  <Text style={webStyles.smallButtonText}>
                    With Markings
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

/** Rename a score, set its composer and tags, or delete it (the devices follow on their next sync). */
function ScoreEditor({
  score,
  userId,
  onClose,
  onSaved,
  onDeleted,
}: {
  score: WebScore;
  userId: string;
  onClose: () => void;
  onSaved: (changes: Pick<WebScore, "title" | "meta" | "updated_at">) => void;
  onDeleted: () => void;
}) {
  const [title, setTitle] = useState(score.title);
  const [composer, setComposer] = useState(score.meta?.composer ?? "");
  const [tags, setTags] = useState((score.meta?.tags ?? []).join(", "));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[webStyles.card, styles.gap]}>
      <Text style={styles.rowTitle}>Edit Score</Text>
      <TextInput value={title} onChangeText={setTitle} placeholder="Title" style={webStyles.input} />
      <TextInput
        value={composer}
        onChangeText={setComposer}
        placeholder="Composer"
        style={webStyles.input}
      />
      <TextInput
        value={tags}
        onChangeText={setTags}
        placeholder="Tags, separated by commas (Band, Solo…)"
        style={webStyles.input}
      />
      {problem ? <Text style={styles.error}>{problem}</Text> : null}
      <View style={styles.rowButtons}>
        <Pressable
          disabled={busy}
          onPress={() =>
            run(async () => {
              const saved = await saveScoreDetails(score, {
                title,
                composer,
                tags: parseTags(tags),
              });
              onSaved(saved);
            })
          }
          style={[webStyles.smallButton, styles.primary, busy && { opacity: 0.5 }]}
        >
          <Text style={[webStyles.smallButtonText, { color: "#fff" }]}>
            {busy ? "Saving…" : "Save"}
          </Text>
        </Pressable>
        <Pressable disabled={busy} onPress={onClose} style={webStyles.smallButton}>
          <Text style={webStyles.smallButtonText}>Cancel</Text>
        </Pressable>
        <View style={styles.spacer} />
        <Pressable
          disabled={busy}
          onPress={() => {
            if (
              !window.confirm(
                `Delete “${score.title}”? It is removed from all your devices and can’t be brought back.`,
              )
            )
              return;
            void run(async () => {
              await deleteScoreOnServer(userId, score.id);
              onDeleted();
            });
          }}
          style={[webStyles.smallButton, { backgroundColor: "#ffe5e5" }]}
        >
          <Text style={[webStyles.smallButtonText, { color: "#d0021b" }]}>Delete Score</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** A score in the app's viewer, with your markings and page edits. Arrow keys turn pages. */
function ScoreReader({
  score,
  userId,
  status,
  onDownload,
  onClose,
}: {
  score: WebScore;
  userId: string;
  status?: string;
  onDownload: (
    withMarkings: boolean,
    loaded?: { blob: Blob; base64: string; saved: Saved },
  ) => void;
  onClose: () => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const loaded = useRef<{ blob: Blob; base64: string; saved: Saved } | null>(
    null,
  );
  const viewerReady = useRef(false);
  const [message, setMessage] = useState<string | null>("Loading…");
  const [page, setPage] = useState(score.last_page ?? 0);
  const [numPages, setNumPages] = useState(score.page_count ?? 0);
  /** The page last saved to the server, so only real page turns are written. */
  const savedPage = useRef(score.last_page ?? 0);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** A page turn not yet written to the server. */
  const pendingPage = useRef<number | null>(null);
  const [twoUp, setTwoUp] = useState(false);
  const [marked, setMarked] = useState(false);
  const [bookmarks, setBookmarks] = useState<{ name: string; page: number }[]>([]);
  const { height } = useWindowDimensions();

  const openInViewer = () => {
    const data = loaded.current;
    const viewer = viewerOf(frame.current);
    if (!viewerReady.current || !data || !viewer) return;
    void viewer.open(data.base64, {
      mode: "paged",
      fit: "page",
      twoUp,
      dark: false,
      halfPage: false,
      animation: { enabled: true, duration: 280, fps: 0 },
      page: score.last_page ?? 0,
      annotations: data.saved.annotations,
      layout: data.saved.layout,
      crop: !!data.saved.extras.crop,
      layers: { current: "main", hidden: hiddenLayersOf(data.saved.extras) },
    });
    frame.current?.contentWindow?.focus();
  };
  const onLoaded = useEffectEvent(openInViewer);

  const onViewerMessage = useEffectEvent(
    (msg: { type: string; [key: string]: unknown }) => {
      switch (msg.type) {
        case "ready":
          viewerReady.current = true;
          openInViewer();
          break;
        case "loaded":
          setNumPages(Number(msg.numPages) || 0);
          setMessage(null);
          break;
        case "page": {
          const next = Number(msg.page) || 0;
          setPage(next);
          // Remember the place for the devices (a couple of seconds after the last turn).
          if (saveTimer.current) clearTimeout(saveTimer.current);
          pendingPage.current = next !== savedPage.current ? next : null;
          if (pendingPage.current !== null) {
            saveTimer.current = setTimeout(() => {
              if (pendingPage.current === null) return;
              savedPage.current = pendingPage.current;
              pendingPage.current = null;
              saveReadingPage(score.id, savedPage.current).catch(() => {});
            }, 2000);
          }
          break;
        }
        case "shortcut":
          if (msg.action === "back") onClose();
          break;
        case "error":
          setMessage(String(msg.message ?? "Something went wrong."));
          break;
      }
    },
  );

  useEffect(() => listenToFrame(() => frame.current, onViewerMessage), []);
  // Leaving the reader saves a page turn that is still waiting.
  useEffect(
    () => () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      if (pendingPage.current !== null)
        saveReadingPage(score.id, pendingPage.current).catch(() => {});
    },
    [score.id],
  );

  useEffect(() => {
    let cancelled = false;
    Promise.all([fetchPdf(userId, score.id), fetchMarkings(score.id)])
      .then(async ([blob, saved]) => {
        const base64 = await blobToBase64(blob);
        if (cancelled) return;
        loaded.current = { blob, base64, saved };
        setBookmarks(
          Array.isArray(saved.extras.bookmarks)
            ? [...saved.extras.bookmarks].sort((a, b) => a.page - b.page)
            : [],
        );
        setMarked(
          Object.values(saved.annotations).some(
            (items) => Array.isArray(items) && items.length > 0,
          ) || !!saved.layout,
        );
        onLoaded();
      })
      .catch((error: unknown) => {
        if (!cancelled)
          setMessage(error instanceof Error ? error.message : String(error));
      });
    return () => {
      cancelled = true;
    };
  }, [userId, score.id]);

  const viewer = () => viewerOf(frame.current);
  const goNext = useEffectEvent(() => viewer()?.next());
  const goPrev = useEffectEvent(() => viewer()?.prev());

  // Arrow keys turn pages even when the page around the viewer has the focus.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.tagName === "INPUT" || target?.tagName === "TEXTAREA") return;
      if (["ArrowRight", "ArrowDown", "PageDown", " "].includes(event.key)) {
        event.preventDefault();
        goNext();
      } else if (["ArrowLeft", "ArrowUp", "PageUp"].includes(event.key)) {
        event.preventDefault();
        goPrev();
      } else if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const toggleTwoUp = () => {
    const next = !twoUp;
    setTwoUp(next);
    viewer()?.setOptions({ twoUp: next });
  };

  const ready = !message;
  return (
    <View style={styles.gap}>
      <View style={styles.readerBar}>
        <Pressable onPress={onClose} style={webStyles.smallButton}>
          <Text style={webStyles.smallButtonText}>‹ All Scores</Text>
        </Pressable>
        <Text style={styles.readerTitle} numberOfLines={1}>
          {score.title}
        </Text>
        <View style={styles.rowButtons}>
          <Pressable
            onPress={() => onDownload(false, loaded.current ?? undefined)}
            style={webStyles.smallButton}
          >
            <Text style={webStyles.smallButtonText}>Download PDF</Text>
          </Pressable>
          {marked ? (
            <Pressable
              onPress={() => onDownload(true, loaded.current ?? undefined)}
              style={webStyles.smallButton}
            >
              <Text style={webStyles.smallButtonText}>
                Download with Markings
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>
      {status ? <Text style={styles.status}>{status}</Text> : null}
      {bookmarks.length ? (
        <View style={styles.rowButtons}>
          {bookmarks.map((b, i) => (
            <Pressable
              key={`${b.page}-${i}`}
              onPress={() => viewer()?.goTo(b.page)}
              style={webStyles.smallButton}
            >
              <Text style={webStyles.smallButtonText}>{`🔖 ${b.name} (p. ${b.page + 1})`}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      <View style={[styles.frameBox, { height: Math.max(360, height - 230) }]}>
        <iframe
          ref={frame}
          title={score.title}
          srcDoc={FRAME_HTML}
          style={{ border: 0, width: "100%", height: "100%", display: "block" }}
        />
        {message ? (
          <View style={styles.overlay} pointerEvents="none">
            <Text style={styles.overlayText}>{message}</Text>
          </View>
        ) : null}
      </View>

      <View style={styles.readerBar}>
        <Pressable
          onPress={() => viewer()?.prev()}
          style={webStyles.smallButton}
          disabled={!ready}
        >
          <Text style={webStyles.smallButtonText}>‹ Previous</Text>
        </Pressable>
        <Text style={styles.pageLabel}>
          {numPages ? `Page ${page + 1} of ${numPages}` : ""}
        </Text>
        <Pressable
          onPress={() => viewer()?.next()}
          style={webStyles.smallButton}
          disabled={!ready}
        >
          <Text style={webStyles.smallButtonText}>Next ›</Text>
        </Pressable>
        <View style={styles.spacer} />
        <Pressable onPress={() => viewer()?.zoomOut()} style={webStyles.smallButton}>
          <Text style={webStyles.smallButtonText}>−</Text>
        </Pressable>
        <Pressable onPress={() => viewer()?.zoomIn()} style={webStyles.smallButton}>
          <Text style={webStyles.smallButtonText}>+</Text>
        </Pressable>
        <Pressable
          onPress={toggleTwoUp}
          style={[webStyles.smallButton, twoUp && styles.primary]}
        >
          <Text style={[webStyles.smallButtonText, twoUp && { color: "#fff" }]}>
            Two Pages
          </Text>
        </Pressable>
      </View>
      <Text style={webStyles.muted}>
        Arrow keys or clicking the left and right sides turn pages. Esc goes back.
        Markings are made in the app; they show here after it syncs.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: 12 },
  toolbar: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 10,
  },
  search: { flexGrow: 1, minWidth: 220, paddingVertical: 9 },
  segment: {
    flexDirection: "row",
    backgroundColor: "#e5e5ea",
    borderRadius: 8,
    padding: 2,
  },
  segmentItem: { paddingVertical: 6, paddingHorizontal: 10, borderRadius: 6 },
  segmentOn: { backgroundColor: "#fff" },
  segmentText: { fontSize: 13, color: "#3c3c43" },
  segmentTextOn: { color: "#000", fontWeight: "600" },
  error: { color: "#d0021b", fontSize: 14 },
  list: { paddingVertical: 4 },
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 12,
    paddingVertical: 10,
  },
  rowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#d1d1d6",
  },
  rowMain: { flex: 1, minWidth: 220, gap: 3 },
  rowTitle: { fontSize: 16, fontWeight: "600", color: "#000" },
  rowButtons: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  primary: { backgroundColor: "#007aff" },
  status: { fontSize: 13, color: "#007aff" },
  readerBar: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 10,
  },
  readerTitle: {
    flex: 1,
    minWidth: 160,
    fontSize: 18,
    fontWeight: "700",
    color: "#000",
  },
  frameBox: {
    backgroundColor: "#1c1c1e",
    borderRadius: 12,
    overflow: "hidden",
  },
  overlay: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  overlayText: { color: "#fff", fontSize: 16, textAlign: "center" },
  pageLabel: { fontSize: 15, color: "#3c3c43", minWidth: 110, textAlign: "center" },
  spacer: { flexGrow: 1 },
});
