import { Directory, File, Paths } from "expo-file-system";

export type Score = {
  id: string;
  title: string;
  addedAt: number;
  /** Known once the score has been opened in the reader. */
  pageCount?: number;
  /** Zero-based index of the page the reader was last on. */
  lastPage: number;
  /** Set once a first-page thumbnail has been generated (or could not be). */
  thumbnail?: "ok" | "failed";
  /** Last change to title or reading position, for sync (ms since epoch). */
  updatedAt?: number;
  /** Last change to the markings, for sync. */
  annotationsUpdatedAt?: number;
};

export type Setlist = {
  id: string;
  name: string;
  createdAt: number;
  scoreIds: string[];
  updatedAt?: number;
};

export type ThumbnailSize = "small" | "medium" | "large";

export type Settings = {
  thumbnailSize: ThumbnailSize;
};

export const DEFAULT_SETTINGS: Settings = { thumbnailSize: "medium" };

export type LibraryData = {
  version: 1;
  scores: Score[];
  setlists: Setlist[];
  /** Deletions not yet pushed to sync, keyed "score:<id>" or "setlist:<id>", value = time deleted. */
  deleted: Record<string, number>;
  settings: Settings;
};

/** One stroke of ink, in coordinates normalized to the page (0..1). */
export type Stroke = {
  /** CSS color, e.g. "#d00000" or "rgba(255,220,0,0.4)". */
  c: string;
  /** Width in thousandths of the page width. */
  w: number;
  /** Flat list of points: x0, y0, x1, y1, ... */
  p: number[];
};

/** Strokes keyed by zero-based page index. */
export type Annotations = Record<string, Stroke[]>;

export const EMPTY_LIBRARY: LibraryData = {
  version: 1,
  scores: [],
  setlists: [],
  deleted: {},
  settings: DEFAULT_SETTINGS,
};

const scoresDir = () => new Directory(Paths.document, "scores");
const annotationsDir = () => new Directory(Paths.document, "annotations");
const thumbnailsDir = () => new Directory(Paths.document, "thumbnails");
const libraryFile = () => new File(Paths.document, "library.json");

export function ensureScoresDir() {
  ensureDir(scoresDir());
}

function ensureDir(dir: Directory) {
  if (!dir.exists) dir.create({ intermediates: true });
}

export function newId() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function scoreFile(id: string) {
  return new File(scoresDir(), `${id}.pdf`);
}

export function thumbnailFile(id: string) {
  return new File(thumbnailsDir(), `${id}.jpg`);
}

function annotationsFile(id: string) {
  return new File(annotationsDir(), `${id}.json`);
}

export async function loadLibrary(): Promise<LibraryData> {
  const file = libraryFile();
  if (!file.exists) return EMPTY_LIBRARY;
  try {
    const data = JSON.parse(await file.text()) as LibraryData;
    return {
      version: 1,
      scores: data.scores ?? [],
      setlists: data.setlists ?? [],
      deleted: data.deleted ?? {},
      settings: { ...DEFAULT_SETTINGS, ...data.settings },
    };
  } catch (error) {
    console.warn("Could not read library.json", error);
    return EMPTY_LIBRARY;
  }
}

export async function saveLibrary(data: LibraryData) {
  const file = libraryFile();
  if (!file.exists) file.create();
  await file.write(JSON.stringify(data));
}

/** Copies a picked PDF into the app's documents folder and returns its new score entry. */
export async function importPdf(sourceUri: string, originalName: string): Promise<Score> {
  ensureDir(scoresDir());
  const id = newId();
  await new File(sourceUri).copy(scoreFile(id));
  return {
    id,
    title: originalName.replace(/\.pdf$/i, "").trim() || "Untitled",
    addedAt: Date.now(),
    updatedAt: Date.now(),
    lastPage: 0,
  };
}

export function deleteScoreFiles(id: string) {
  for (const file of [scoreFile(id), annotationsFile(id), thumbnailFile(id)]) {
    if (file.exists) file.delete();
  }
}

export async function readScoreBase64(id: string) {
  return scoreFile(id).base64();
}

export async function loadAnnotations(id: string): Promise<Annotations> {
  const file = annotationsFile(id);
  if (!file.exists) return {};
  try {
    return JSON.parse(await file.text()) as Annotations;
  } catch {
    return {};
  }
}

export async function saveAnnotations(id: string, annotations: Annotations) {
  ensureDir(annotationsDir());
  const file = annotationsFile(id);
  if (!file.exists) file.create();
  await file.write(JSON.stringify(annotations));
}

/** Saves a JPEG thumbnail given as base64 (without the data: URL prefix). */
export async function saveThumbnail(id: string, jpegBase64: string) {
  ensureDir(thumbnailsDir());
  const file = thumbnailFile(id);
  if (file.exists) file.delete();
  file.create();
  await file.write(jpegBase64, { encoding: "base64" });
}
