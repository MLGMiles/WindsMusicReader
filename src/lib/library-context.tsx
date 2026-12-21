import * as DocumentPicker from "expo-document-picker";
import {
  createContext,
  type ReactNode,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  deleteScoreFiles,
  DEFAULT_SETTINGS,
  DEVICE_SETTINGS,
  EMPTY_LIBRARY,
  importPdf,
  type LibraryData,
  loadLibrary,
  newId,
  saveLibrary,
  saveThumbnailFromFile,
  type Score,
  type Setlist,
  type Settings,
} from "@/lib/storage";

type LibraryContextValue = {
  loaded: boolean;
  scores: Score[];
  setlists: Setlist[];
  settings: Settings;
  /** Increases on every change made on this device (not on changes applied by sync). */
  localRevision: number;
  getScore: (id: string) => Score | undefined;
  getSetlist: (id: string) => Setlist | undefined;
  /** Opens the Files picker. Resolves with the ids of the scores imported. */
  importScores: () => Promise<string[]>;
  /** Adds a PDF file (e.g. a new scan) to the library; returns the new score's id. */
  addScoreFile: (uri: string, name: string) => Promise<string>;
  /** Records that a score was opened now (for "Last Used" sorting). This device only. */
  markOpened: (id: string) => void;
  /** Gives a just-imported score its chosen name. */
  nameScore: (id: string, title: string) => void;
  renameScore: (id: string, title: string) => void;
  /** Composer and tags (synced). */
  setScoreMeta: (id: string, meta: { composer?: string; tags?: string[] }) => void;
  deleteScore: (id: string) => void;
  /** Empties the library (after a different account signs in); device-only settings stay. */
  clearAccountData: () => void;
  /** Reading position: synced across devices. */
  setLastPage: (id: string, lastPage: number) => void;
  /** Call after saving markings so sync knows they changed. */
  markAnnotationsChanged: (id: string) => void;
  /** Device-local details (page count, thumbnail state): not synced. */
  updateScoreLocal: (
    id: string,
    patch: Partial<
      Pick<
        Score,
        | "pageCount"
        | "thumbnail"
        | "thumbnailVersion"
        | "suggestedTitle"
        | "needsName"
        | "fromComputer"
        | "layoutVersion"
      >
    >,
  ) => void;
  /** Use a page of the score as its thumbnail (zero-based). This device only. */
  setThumbnailPage: (id: string, page: number) => void;
  /** Use a picked image as the thumbnail. This device only. */
  setThumbnailPhoto: (id: string, imageUri: string) => void;
  createSetlist: (name: string) => string;
  renameSetlist: (id: string, name: string) => void;
  deleteSetlist: (id: string) => void;
  setSetlistScores: (id: string, scoreIds: string[]) => void;
  /** Adds scores and setlists from a backup (their files are already in place). */
  restoreFromBackup: (scores: Score[], setlists: Setlist[]) => void;
  updateSettings: (patch: Partial<Settings>) => void;
  /** For the sync engine: current data and a way to apply remote changes. */
  sync: {
    getData: () => LibraryData;
    apply: (fn: (data: LibraryData) => LibraryData) => void;
  };
};

const LibraryContext = createContext<LibraryContextValue | null>(null);

export function LibraryProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<LibraryData>(EMPTY_LIBRARY);
  const [loaded, setLoaded] = useState(false);
  const [localRevision, setLocalRevision] = useState(0);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(data);

  useEffect(() => {
    loadLibrary().then((library) => {
      latest.current = library;
      setData(library);
      setLoaded(true);
    });
  }, []);

  // Every change goes through here: update state now, write to disk shortly after.
  const commit = useCallback(
    (fn: (draft: LibraryData) => LibraryData, local: boolean) => {
      const next = fn(latest.current);
      latest.current = next;
      setData(next);
      if (local) setLocalRevision((r) => r + 1);
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => {
        saveLibrary(latest.current).catch((error) =>
          console.warn("Saving library failed", error),
        );
      }, 300);
    },
    [],
  );

  const mutate = useCallback(
    (fn: (draft: LibraryData) => LibraryData) => commit(fn, true),
    [commit],
  );

  const patchScore = useCallback(
    (id: string, patch: Partial<Score>, local = true) =>
      commit(
        (d) => ({
          ...d,
          scores: d.scores.map((s) => (s.id === id ? { ...s, ...patch } : s)),
        }),
        local,
      ),
    [commit],
  );

  const patchSetlist = useCallback(
    (id: string, patch: Partial<Setlist>) =>
      mutate((d) => ({
        ...d,
        setlists: d.setlists.map((l) =>
          l.id === id ? { ...l, ...patch, updatedAt: Date.now() } : l,
        ),
      })),
    [mutate],
  );

  const importScores = useCallback(async () => {
    const result = await DocumentPicker.getDocumentAsync({
      type: "application/pdf",
      multiple: true,
      copyToCacheDirectory: true,
    });
    if (result.canceled) return [];
    const imported: Score[] = [];
    for (const asset of result.assets) {
      try {
        imported.push(await importPdf(asset.uri, asset.name));
      } catch (error) {
        console.warn(`Importing ${asset.name} failed`, error);
      }
    }
    if (imported.length > 0) {
      mutate((d) => ({ ...d, scores: [...imported, ...d.scores] }));
    }
    return imported.map((score) => score.id);
  }, [mutate]);

  const addScoreFile = useCallback(
    async (uri: string, name: string) => {
      const score = await importPdf(uri, name);
      mutate((d) => ({ ...d, scores: [score, ...d.scores] }));
      return score.id;
    },
    [mutate],
  );

  const value = useMemo<LibraryContextValue>(
    () => ({
      loaded,
      scores: data.scores,
      setlists: data.setlists,
      settings: data.settings,
      localRevision,
      getScore: (id) => data.scores.find((s) => s.id === id),
      getSetlist: (id) => data.setlists.find((s) => s.id === id),
      importScores,
      addScoreFile,
      renameScore: (id, title) => {
        const now = Date.now();
        patchScore(id, { title, updatedAt: now, titleUpdatedAt: now });
      },
      setScoreMeta: (id, meta) =>
        patchScore(id, {
          composer: meta.composer?.trim() || undefined,
          tags: meta.tags?.length ? meta.tags : undefined,
          metaUpdatedAt: Date.now(),
        }),
      markOpened: (id) => patchScore(id, { openedAt: Date.now() }, false),
      nameScore: (id, title) => {
        const now = Date.now();
        patchScore(id, { title, needsName: false, updatedAt: now, titleUpdatedAt: now });
      },
      clearAccountData: () =>
        // A different account signed in: start empty (device-only settings stay).
        commit((d) => {
          const settings = { ...DEFAULT_SETTINGS };
          for (const key of DEVICE_SETTINGS)
            (settings as Record<string, unknown>)[key] = d.settings[key];
          return { ...EMPTY_LIBRARY, settings };
        }, false),
      deleteScore: (id) => {
        deleteScoreFiles(id);
        const now = Date.now();
        mutate((d) => ({
          ...d,
          scores: d.scores.filter((s) => s.id !== id),
          setlists: d.setlists.map((l) =>
            l.scoreIds.includes(id)
              ? {
                  ...l,
                  scoreIds: l.scoreIds.filter((sid) => sid !== id),
                  updatedAt: now,
                }
              : l,
          ),
          deleted: { ...d.deleted, [`score:${id}`]: now },
        }));
      },
      setLastPage: (id, lastPage) =>
        patchScore(id, { lastPage, updatedAt: Date.now() }),
      markAnnotationsChanged: (id) =>
        patchScore(id, { annotationsUpdatedAt: Date.now() }),
      updateScoreLocal: (id, patch) => patchScore(id, patch, false),
      // Clearing `thumbnail` makes the thumbnail generator render the chosen page.
      setThumbnailPage: (id, page) =>
        patchScore(
          id,
          {
            thumbnailPage: page,
            thumbnailIsPhoto: false,
            thumbnail: undefined,
          },
          false,
        ),
      setThumbnailPhoto: (id, imageUri) => {
        saveThumbnailFromFile(id, imageUri);
        patchScore(
          id,
          {
            thumbnail: "ok",
            thumbnailIsPhoto: true,
            thumbnailVersion: Date.now(),
          },
          false,
        );
      },
      restoreFromBackup: (scores, setlists) => {
        const now = Date.now();
        mutate((d) => {
          const haveScores = new Set(d.scores.map((s) => s.id));
          const haveSetlists = new Set(d.setlists.map((s) => s.id));
          const deleted = { ...d.deleted };
          for (const s of scores) delete deleted[`score:${s.id}`];
          for (const l of setlists) delete deleted[`setlist:${l.id}`];
          return {
            ...d,
            deleted,
            // Newer than any deletion on another device, so sync brings them back everywhere.
            scores: [
              ...scores
                .filter((s) => !haveScores.has(s.id))
                .map((s) => ({
                  ...s,
                  updatedAt: now,
                  annotationsUpdatedAt: s.annotationsUpdatedAt ? now : s.annotationsUpdatedAt,
                })),
              ...d.scores,
            ],
            setlists: [
              ...setlists
                .filter((l) => !haveSetlists.has(l.id))
                .map((l) => ({ ...l, updatedAt: now })),
              ...d.setlists,
            ],
          };
        });
      },
      createSetlist: (name) => {
        const id = newId();
        const now = Date.now();
        mutate((d) => ({
          ...d,
          setlists: [
            { id, name, createdAt: now, updatedAt: now, scoreIds: [] },
            ...d.setlists,
          ],
        }));
        return id;
      },
      renameSetlist: (id, name) => patchSetlist(id, { name }),
      deleteSetlist: (id) =>
        mutate((d) => ({
          ...d,
          setlists: d.setlists.filter((l) => l.id !== id),
          deleted: { ...d.deleted, [`setlist:${id}`]: Date.now() },
        })),
      setSetlistScores: (id, scoreIds) => patchSetlist(id, { scoreIds }),
      // Settings that follow the account are synced shortly after they change.
      updateSettings: (patch) => {
        const accountWide = (Object.keys(patch) as (keyof Settings)[]).some(
          (key) => !DEVICE_SETTINGS.includes(key),
        );
        commit(
          (d) => ({
            ...d,
            settings: { ...d.settings, ...patch },
            settingsUpdatedAt: accountWide ? Date.now() : d.settingsUpdatedAt,
          }),
          accountWide,
        );
      },
      sync: {
        getData: () => latest.current,
        apply: (fn) => commit(fn, false),
      },
    }),
    [
      data,
      loaded,
      localRevision,
      importScores,
      addScoreFile,
      mutate,
      commit,
      patchScore,
      patchSetlist,
    ],
  );

  return <LibraryContext value={value}>{children}</LibraryContext>;
}

export function useLibrary() {
  const value = use(LibraryContext);
  if (!value)
    throw new Error("useLibrary must be used inside <LibraryProvider>");
  return value;
}
