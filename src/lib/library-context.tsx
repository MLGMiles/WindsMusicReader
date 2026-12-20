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
  EMPTY_LIBRARY,
  importPdf,
  type LibraryData,
  loadLibrary,
  newId,
  saveLibrary,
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
  /** Opens the Files picker. Resolves with the number of scores imported. */
  importScores: () => Promise<number>;
  renameScore: (id: string, title: string) => void;
  deleteScore: (id: string) => void;
  /** Reading position: synced across devices. */
  setLastPage: (id: string, lastPage: number) => void;
  /** Call after saving markings so sync knows they changed. */
  markAnnotationsChanged: (id: string) => void;
  /** Device-local details (page count, thumbnail state): not synced. */
  updateScoreLocal: (id: string, patch: Partial<Pick<Score, "pageCount" | "thumbnail">>) => void;
  createSetlist: (name: string) => string;
  renameSetlist: (id: string, name: string) => void;
  deleteSetlist: (id: string) => void;
  setSetlistScores: (id: string, scoreIds: string[]) => void;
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
  const commit = useCallback((fn: (draft: LibraryData) => LibraryData, local: boolean) => {
    const next = fn(latest.current);
    latest.current = next;
    setData(next);
    if (local) setLocalRevision((r) => r + 1);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      saveLibrary(latest.current).catch((error) => console.warn("Saving library failed", error));
    }, 300);
  }, []);

  const mutate = useCallback((fn: (draft: LibraryData) => LibraryData) => commit(fn, true), [commit]);

  const patchScore = useCallback(
    (id: string, patch: Partial<Score>, local = true) =>
      commit(
        (d) => ({ ...d, scores: d.scores.map((s) => (s.id === id ? { ...s, ...patch } : s)) }),
        local
      ),
    [commit]
  );

  const patchSetlist = useCallback(
    (id: string, patch: Partial<Setlist>) =>
      mutate((d) => ({
        ...d,
        setlists: d.setlists.map((l) => (l.id === id ? { ...l, ...patch, updatedAt: Date.now() } : l)),
      })),
    [mutate]
  );

  const importScores = useCallback(async () => {
    const result = await DocumentPicker.getDocumentAsync({
      type: "application/pdf",
      multiple: true,
      copyToCacheDirectory: true,
    });
    if (result.canceled) return 0;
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
    return imported.length;
  }, [mutate]);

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
      renameScore: (id, title) => patchScore(id, { title, updatedAt: Date.now() }),
      deleteScore: (id) => {
        deleteScoreFiles(id);
        const now = Date.now();
        mutate((d) => ({
          ...d,
          scores: d.scores.filter((s) => s.id !== id),
          setlists: d.setlists.map((l) =>
            l.scoreIds.includes(id) ? { ...l, scoreIds: l.scoreIds.filter((sid) => sid !== id), updatedAt: now } : l
          ),
          deleted: { ...d.deleted, [`score:${id}`]: now },
        }));
      },
      setLastPage: (id, lastPage) => patchScore(id, { lastPage, updatedAt: Date.now() }),
      markAnnotationsChanged: (id) => patchScore(id, { annotationsUpdatedAt: Date.now() }),
      updateScoreLocal: (id, patch) => patchScore(id, patch, false),
      createSetlist: (name) => {
        const id = newId();
        const now = Date.now();
        mutate((d) => ({
          ...d,
          setlists: [{ id, name, createdAt: now, updatedAt: now, scoreIds: [] }, ...d.setlists],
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
      updateSettings: (patch) =>
        commit((d) => ({ ...d, settings: { ...d.settings, ...patch } }), false),
      sync: {
        getData: () => latest.current,
        apply: (fn) => commit(fn, false),
      },
    }),
    [data, loaded, localRevision, importScores, mutate, commit, patchScore, patchSetlist]
  );

  return <LibraryContext value={value}>{children}</LibraryContext>;
}

export function useLibrary() {
  const value = use(LibraryContext);
  if (!value) throw new Error("useLibrary must be used inside <LibraryProvider>");
  return value;
}
