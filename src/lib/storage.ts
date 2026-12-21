import { Directory, File, Paths } from "expo-file-system";

export type Score = {
  id: string;
  title: string;
  addedAt: number;
  /** Known once the score has been opened in the reader. */
  pageCount?: number;
  /** Zero-based index of the page the reader was last on. */
  lastPage: number;
  /** Set once a thumbnail has been generated (or could not be). Cleared to make a new one. */
  thumbnail?: "ok" | "failed";
  /** Zero-based page shown as the thumbnail (default: the first page). This device only. */
  thumbnailPage?: number;
  /** True when the thumbnail is a photo the user picked instead of a page. */
  thumbnailIsPhoto?: boolean;
  /** Changes whenever the thumbnail image is replaced, so the image cache shows the new one. */
  thumbnailVersion?: number;
  /** Last change to title or reading position, for sync (ms since epoch). */
  updatedAt?: number;
  /** Last change to the markings, for sync. */
  annotationsUpdatedAt?: number;
  /** When the score was last opened on this device (for "Last Used" sorting). */
  openedAt?: number;
  /** Just imported: the user still chooses between the suggested name and their own. */
  needsName?: boolean;
  /** Name found in the PDF (its title, or the biggest text at the top of page 1); "" if none. */
  suggestedTitle?: string;
  /** Uploaded from a computer (the upload page): ask for a name once it arrives. */
  fromComputer?: boolean;
  /** Bumped when the pages are rotated, reordered or duplicated, so an open reader reloads. */
  layoutVersion?: number;
  /** Composer (or arranger), for searching and filtering. */
  composer?: string;
  /** The user's own labels, e.g. "Band", "Solo", "Etudes". */
  tags?: string[];
  /** When composer or tags last changed, for sync. */
  metaUpdatedAt?: number;
  /** When the title was last changed here or by sync (so a page turn can't undo a rename). */
  titleUpdatedAt?: number;
};

/**
 * The score's pages as shown: each is a page of the PDF (`p`, zero-based) turned by `r`
 * degrees (0, 90, 180, 270). Lets pages be rotated, reordered and duplicated without
 * changing the PDF. Saved with the markings (under LAYOUT_KEY), so the two sync together.
 */
export type PageOrder = { p: number; r: number }[];
export const LAYOUT_KEY = "_layout";

/** A named place in a score, e.g. a movement or an étude. `page` is zero-based, as shown. */
export type Bookmark = { name: string; page: number };
/** A set of markings that can be shown or hidden, e.g. "Lesson" or "Concert". */
export type MarkingLayer = { id: string; name: string; hidden?: boolean };
/** The layer markings are on unless they say otherwise. */
export const MAIN_LAYER: MarkingLayer = { id: "main", name: "Main" };

/**
 * Per-score extras saved with the markings (as "_bookmarks", "_layers", "_crop"), so they sync
 * with them. Any other "_" entries from newer versions are kept as they are.
 */
export type ScoreExtras = {
  bookmarks?: Bookmark[];
  layers?: MarkingLayer[];
  /** Page by page: crop the white margins. */
  crop?: boolean;
  [key: string]: unknown;
};

/** The score's layers, always starting with Main. */
export function layersOf(extras: ScoreExtras): MarkingLayer[] {
  const saved = Array.isArray(extras.layers) ? extras.layers : [];
  const main = saved.find((l) => l.id === MAIN_LAYER.id);
  return [{ ...MAIN_LAYER, ...main }, ...saved.filter((l) => l.id !== MAIN_LAYER.id)];
}

/** Markings by page, without the page layout and the extras. */
export function splitLayout(saved: Annotations): {
  annotations: Annotations;
  layout: PageOrder | null;
  extras: ScoreExtras;
} {
  const annotations: Record<string, unknown> = {};
  const extras: ScoreExtras = {};
  let layout: unknown = null;
  for (const [key, value] of Object.entries(saved as Record<string, unknown>)) {
    if (key === LAYOUT_KEY) layout = value;
    else if (key.startsWith("_")) extras[key.slice(1)] = value;
    else annotations[key] = value;
  }
  return {
    annotations: annotations as Annotations,
    layout: Array.isArray(layout) && layout.length ? (layout as PageOrder) : null,
    extras,
  };
}

/** Markings plus the page layout and extras, as saved and synced. */
export function joinLayout(
  annotations: Annotations,
  layout: PageOrder | null,
  extras: ScoreExtras = {},
): Annotations {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(annotations as Record<string, unknown>))
    if (!key.startsWith("_")) out[key] = value;
  if (layout) out[LAYOUT_KEY] = layout;
  for (const [key, value] of Object.entries(extras))
    if (value !== undefined && value !== null && value !== false) out[`_${key}`] = value;
  return out as Annotations;
}

export type Setlist = {
  id: string;
  name: string;
  createdAt: number;
  scoreIds: string[];
  updatedAt?: number;
};

export type ThumbnailSize = "small" | "medium" | "large";

/** Turn pages one at a time, or scroll through all pages in one long column. */
export type ReaderMode = "paged" | "scroll";
/** In page-by-page mode: fit the whole page on screen, or fill the width and scroll down the page. */
export type PageFit = "page" | "width";
/** When to show two pages side by side (page-by-page mode only). */
export type PageLayout = "auto" | "single" | "double";

/** Pen tip: round, flat (square ends and corners), or a straight line from start to end. */
export type PenShape = "round" | "flat" | "line";
export type SignKind = "flat" | "natural" | "sharp";

/** Stamps: dynamics, fingerings, bowings and articulations. Placed like signs. */
export const STAMP_GROUPS = {
  Dynamics: ["ppp", "pp", "p", "mp", "mf", "f", "ff", "fff", "sfz", "fp", "cresc", "dim"],
  Fingering: ["f0", "f1", "f2", "f3", "f4", "f5"],
  Bowing: ["downBow", "upBow"],
  Articulation: ["accent", "staccato", "tenuto", "marcato", "fermata", "breath", "caesura"],
} as const;
export type StampGroup = keyof typeof STAMP_GROUPS;
export type StampKind = (typeof STAMP_GROUPS)[StampGroup][number];

/** The last-used options of each markup tool. Sizes are in thousandths of the page width. */
export type MarkupSettings = {
  penColor: string;
  penSize: number;
  penShape: PenShape;
  penOpacity: number;
  highlighterColor: string;
  highlighterSize: number;
  sign: SignKind;
  stamp: StampKind;
  stampColor: string;
  stampSize: number;
  /** Opening of new crescendo and diminuendo hairpins, in thousandths of the page width. */
  hairpinOpening: number;
  textColor: string;
  textSize: number;
  signColor: string;
  signSize: number;
  /** How bold signs are drawn: 0 = as the font draws them. */
  signThickness: number;
  eraserSize: number;
};

export const DEFAULT_MARKUP: MarkupSettings = {
  penColor: "#d0021b",
  penSize: 2.5,
  penShape: "round",
  penOpacity: 1,
  highlighterColor: "#ffd600",
  highlighterSize: 18,
  sign: "flat",
  stamp: "mf",
  stampColor: "#111111",
  stampSize: 30,
  hairpinOpening: 18,
  textColor: "#111111",
  textSize: 22,
  signColor: "#111111",
  signSize: 35,
  signThickness: 0,
  eraserSize: 12,
};

/** App appearance: follow the device, or always light / always dark. */
export type ThemeSetting = "system" | "light" | "dark";
export type AnimationSpeed = "slow" | "normal" | "fast";
/**
 * Frame rate for the reader's own animations. "auto": full speed while pages move, and nothing
 * is redrawn while a page sits still (so the screen can drop to its lowest refresh rate).
 * "max" = as smooth as the screen allows (up to 120 fps).
 */
export type FrameRate = "auto" | "max" | "60" | "30";
export type LibrarySort = "recent" | "added" | "az" | "za";
/** Keep the screen from dimming and locking: never, only while a score is open, or always. */
export type KeepAwake = "never" | "reading" | "always";

/** Touch gestures on the page that can be given an action (Settings → Shortcuts). */
export type Gesture =
  | "tapLeft"
  | "tapMiddle"
  | "tapRight"
  | "doubleTap"
  | "tripleTap"
  | "twoFingerTap"
  | "swipeLeft"
  | "swipeRight"
  | "swipeUp"
  | "swipeDown";

export type ShortcutAction =
  | "none"
  | "nextPage"
  | "prevPage"
  | "firstPage"
  | "lastPage"
  | "toggleControls"
  | "back"
  | "markup"
  | "zoomIn"
  | "zoomOut"
  | "resetZoom"
  | "metronome"
  | "metronomeStartStop"
  | "tuner"
  | "timer"
  | "nextScore"
  | "prevScore";

export type Shortcuts = Record<Gesture, ShortcutAction>;

export const DEFAULT_SHORTCUTS: Shortcuts = {
  tapLeft: "prevPage",
  tapMiddle: "toggleControls",
  tapRight: "nextPage",
  doubleTap: "none",
  tripleTap: "none",
  twoFingerTap: "none",
  swipeLeft: "nextPage",
  swipeRight: "prevPage",
  swipeUp: "none",
  swipeDown: "back",
};

/** Keyboard keys and Bluetooth page-turn pedals: turn pages, the other way round, or nothing. */
export type PedalKeys = "pages" | "swapped" | "off";

/** A tempo marking that starts at a BPM and lasts until the next marking's BPM. */
export type TempoMarking = { name: string; from: number };

export const DEFAULT_TEMPO_MARKINGS: TempoMarking[] = [
  { name: "Larghissimo", from: 0 },
  { name: "Grave", from: 25 },
  { name: "Largo", from: 40 },
  { name: "Larghetto", from: 60 },
  { name: "Adagio", from: 66 },
  { name: "Andante", from: 76 },
  { name: "Moderato", from: 108 },
  { name: "Allegro", from: 120 },
  { name: "Vivace", from: 156 },
  { name: "Presto", from: 176 },
  { name: "Prestissimo", from: 200 },
];

/** The marking for a BPM: the last one whose starting BPM is at or below it. */
export function tempoMarkingFor(bpm: number, markings: TempoMarking[]) {
  let found: TempoMarking | undefined;
  for (const m of [...markings].sort((a, b) => a.from - b.from))
    if (m.from <= bpm) found = m;
  return found?.name ?? "";
}

/** Concert pitch (C) or the key of a transposing instrument. */
export type TunerKey = "C" | "Bb" | "Eb" | "F" | "A" | "G" | "D";
export type MetronomeControl = "dial" | "slider";
export type TimerAlert = "visual" | "sound" | "both";

/** Animation lengths in milliseconds for each speed. */
export const ANIMATION_DURATIONS: Record<
  AnimationSpeed,
  { page: number; screen: number }
> = {
  slow: { page: 450, screen: 550 },
  normal: { page: 280, screen: 380 },
  fast: { page: 170, screen: 240 },
};

export type Settings = {
  thumbnailSize: ThumbnailSize;
  readerMode: ReaderMode;
  pageFit: PageFit;
  pageLayout: PageLayout;
  /** Show pages as light-on-dark, for dark stages. Markings keep their colors. */
  darkPages: boolean;
  /**
   * Page by page: taps turn half a page at a time (the top half shows the next page while the
   * bottom half still shows this one); swipes turn whole pages.
   */
  halfPageTurns: boolean;
  /**
   * While half-page turns are on, swap the left and right swipes (so swiping right goes
   * forward). Off: swipes work as they do without half-page turns.
   */
  halfPageSwapSwipes: boolean;
  theme: ThemeSetting;
  librarySort: LibrarySort;
  keepAwake: KeepAwake;
  animations: boolean;
  animationSpeed: AnimationSpeed;
  frameRate: FrameRate;
  /** An Apple Pencil touching the page starts markup, even when the markup tools are closed. */
  pencilStartsMarkup: boolean;
  /** Set once an Apple Pencil has been used on this device: then fingers never draw (palm rejection). */
  pencilDetected: boolean;
  markup: MarkupSettings;
  shortcuts: Shortcuts;
  metronomeControl: MetronomeControl;
  metronomeBpm: number;
  /** Beats in a bar; the first is accented. 1 = no accent. */
  metronomeBeats: number;
  tempoMarkings: TempoMarking[];
  tunerKey: TunerKey;
  /** Frequency of A4 in Hz. */
  tunerA4: 440 | 442;
  timerAlert: TimerAlert;
  /** Open a score at the page it was left on (otherwise at the first page). */
  rememberPage: boolean;
  /** How see-through each tool window is: 0.3 (faint) to 1 (solid). */
  windowOpacity: Record<"metronome" | "tuner" | "drone" | "timer", number>;
  /** Built-in click name, or "custom:<id>". */
  metronomeSound: string;
  /** Sounds the user added (stored as WAV files on this device). */
  customSounds: CustomSound[];
  /** Drone note as written in the tuner's key: 0 = C … 11 = B. */
  droneNote: number;
  droneOctave: number;
  /** 0 to 1. */
  droneVolume: number;
  /** 0 to 1. */
  metronomeVolume: number;
  /** Daily practice goal: a day turns bright green in the Practice Log once it's reached. */
  practiceGoalMinutes: number;
  /** Order of the sections in Settings, as the user arranged them. */
  settingsOrder: SettingsSectionId[];
  /** What a page-turn pedal (or keyboard) does in the reader. */
  pedalKeys: PedalKeys;
};

export type CustomSound = { id: string; name: string; seconds: number };

/** Settings that stay on this device instead of following the account. */
export const DEVICE_SETTINGS: (keyof Settings)[] = [
  "thumbnailSize",
  "pencilDetected",
  "customSounds",
  "windowOpacity",
];

export const BUILT_IN_SOUNDS: { id: string; label: string }[] = [
  { id: "click", label: "Click" },
  { id: "woodblock", label: "Woodblock" },
  { id: "cowbell", label: "Cowbell" },
  { id: "hihat", label: "Hi-Hat" },
  { id: "rimshot", label: "Rimshot" },
  { id: "clave", label: "Clave" },
  { id: "beep", label: "Beep" },
];

/** Sections of the Settings screen, in their default order (Sync first). */
export const SETTINGS_SECTIONS = [
  "sync",
  "library",
  "appearance",
  "reading",
  "animations",
  "shortcuts",
  "pencil",
  "pedal",
  "metronome",
  "tuner",
  "timer",
  "recordings",
  "practice",
  "windows",
  "computer",
  "backup",
  "about",
] as const;
export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number];

export const SETTINGS_SECTION_NAMES: Record<SettingsSectionId, string> = {
  sync: "Sync",
  library: "Library",
  appearance: "Appearance",
  reading: "Reading",
  animations: "Animations",
  shortcuts: "Shortcuts",
  pencil: "Apple Pencil",
  pedal: "Page-Turn Pedal",
  recordings: "Recordings",
  backup: "Backup",
  metronome: "Metronome",
  tuner: "Tuner",
  timer: "Timer",
  practice: "Practice Log",
  windows: "Tool Windows",
  computer: "Add Scores from a Computer",
  about: "About",
};

/** A saved section order, without unknown ids and with any new sections added at the end. */
export function fullSettingsOrder(saved: readonly string[] | undefined): SettingsSectionId[] {
  const known = (saved ?? []).filter((id, i, all): id is SettingsSectionId =>
    (SETTINGS_SECTIONS as readonly string[]).includes(id) && all.indexOf(id) === i,
  );
  return [...known, ...SETTINGS_SECTIONS.filter((id) => !known.includes(id))];
}

export const DEFAULT_SETTINGS: Settings = {
  thumbnailSize: "medium",
  readerMode: "paged",
  pageFit: "page",
  pageLayout: "auto",
  darkPages: false,
  halfPageTurns: false,
  halfPageSwapSwipes: true,
  theme: "system",
  librarySort: "az",
  keepAwake: "reading",
  animations: true,
  animationSpeed: "normal",
  frameRate: "auto",
  pencilStartsMarkup: true,
  pencilDetected: false,
  markup: DEFAULT_MARKUP,
  shortcuts: DEFAULT_SHORTCUTS,
  metronomeControl: "dial",
  metronomeBpm: 100,
  metronomeBeats: 4,
  tempoMarkings: DEFAULT_TEMPO_MARKINGS,
  tunerKey: "C",
  tunerA4: 440,
  timerAlert: "both",
  rememberPage: true,
  windowOpacity: { metronome: 0.95, tuner: 0.95, drone: 0.95, timer: 0.95 },
  metronomeSound: "click",
  customSounds: [],
  droneNote: 9,
  droneOctave: 4,
  droneVolume: 0.5,
  metronomeVolume: 0.8,
  practiceGoalMinutes: 30,
  settingsOrder: [...SETTINGS_SECTIONS],
  pedalKeys: "pages",
};

export type LibraryData = {
  version: 1;
  scores: Score[];
  setlists: Setlist[];
  /** Deletions not yet pushed to sync, keyed "score:<id>" or "setlist:<id>", value = time deleted. */
  deleted: Record<string, number>;
  settings: Settings;
  /** When account-wide settings last changed here (for sync). */
  settingsUpdatedAt?: number;
};

/** One stroke of ink, in coordinates normalized to the page (0..1). */
export type Stroke = {
  t?: undefined;
  /** CSS color, e.g. "#d00000" or "rgba(255,220,0,0.4)". */
  c: string;
  /** Width in thousandths of the page width. */
  w: number;
  /** Flat list of points: x0, y0, x1, y1, ... */
  p: number[];
  /** Opacity 0..1 (default 1). */
  o?: number;
  /** Tip shape (default round). */
  s?: PenShape;
};

/** A flat, natural or sharp sign, or a stamp (dynamic, fingering…), placed on the page. */
export type Sign = {
  t: "sign";
  k: SignKind | StampKind;
  /** Center, normalized to the page (0..1). */
  x: number;
  y: number;
  /** Height in thousandths of the page width. */
  h: number;
  c: string;
  /** Hairpins: length and opening, in thousandths of the page width. */
  w?: number;
  g?: number;
  /** Extra thickness (0 or missing = as drawn by the font). */
  b?: number;
  /** Opacity 0..1 (older signs). */
  o?: number;
};

/** Typed text on the page. */
export type TextMark = {
  t: "text";
  s: string;
  x: number;
  y: number;
  /** Text height in thousandths of the page width. */
  h: number;
  c: string;
};

/** A jump link: tapping it while reading goes to page `to` (zero-based, as shown). */
export type LinkMark = {
  t: "link";
  to: number;
  x: number;
  y: number;
  h: number;
};

export type Marking = Stroke | Sign | TextMark | LinkMark;

/** Markings keyed by zero-based page index. */
export type Annotations = Record<string, Marking[]>;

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

// ---------------------------------------------------------------------------
// Safe JSON files: written to a ".tmp" file and moved into place, so a crash while saving can't
// leave a half-written file. A file that can't be read is kept as ".corrupt" instead of being
// silently replaced by the next save.

const writeQueues = new Map<string, Promise<unknown>>();

function tempFile(file: File) {
  return new File(file.parentDirectory, `${file.name}.tmp`);
}

/** Writes text to a file in one piece; writes to the same file are done one after another. */
function writeFileSafely(file: File, text: string) {
  const previous = writeQueues.get(file.uri) ?? Promise.resolve();
  const run = previous
    .catch(() => {})
    .then(async () => {
      const tmp = tempFile(file);
      if (tmp.exists) tmp.delete();
      tmp.create();
      await tmp.write(text);
      if (file.exists) file.delete();
      tmp.moveSync(file);
    });
  writeQueues.set(file.uri, run);
  return run;
}

/** Reads a JSON file (or the copy a save was interrupted on); undefined if there is none. */
async function readJsonFile<T>(file: File): Promise<T | undefined> {
  for (const candidate of [file, tempFile(file)]) {
    if (!candidate.exists) continue;
    try {
      return JSON.parse(await candidate.text()) as T;
    } catch (error) {
      console.warn(`Could not read ${candidate.name}`, error);
      if (candidate.uri === file.uri) {
        try {
          const kept = new File(file.parentDirectory, `${file.name}.corrupt`);
          if (kept.exists) kept.delete();
          file.copySync(kept);
        } catch {
          // Keeping a copy is only a precaution.
        }
      }
    }
  }
  return undefined;
}

export async function loadLibrary(): Promise<LibraryData> {
  const file = libraryFile();
  try {
    const data = await readJsonFile<LibraryData>(file);
    if (!data) return EMPTY_LIBRARY;
    return {
      version: 1,
      scores: data.scores ?? [],
      setlists: data.setlists ?? [],
      deleted: data.deleted ?? {},
      settingsUpdatedAt: data.settingsUpdatedAt,
      settings: {
        ...DEFAULT_SETTINGS,
        ...data.settings,
        markup: { ...DEFAULT_MARKUP, ...data.settings?.markup },
        shortcuts: { ...DEFAULT_SHORTCUTS, ...data.settings?.shortcuts },
        windowOpacity: {
          ...DEFAULT_SETTINGS.windowOpacity,
          ...data.settings?.windowOpacity,
        },
        settingsOrder: fullSettingsOrder(data.settings?.settingsOrder),
      },
    };
  } catch (error) {
    console.warn("Could not read library.json", error);
    return EMPTY_LIBRARY;
  }
}

export async function saveLibrary(data: LibraryData) {
  await writeFileSafely(libraryFile(), JSON.stringify(data));
}

/**
 * A readable name from a file name: "208781780-Overture-Egmont-Beethoven-pdf.pdf" becomes
 * "Overture Egmont Beethoven".
 */
export function nameFromFileName(fileName: string) {
  const cleaned = cleanTitle(cleanTitle(fileName).replace(/[_-]+/g, " "));
  return cleaned || fileName.replace(/\.pdf$/i, "").trim() || "Untitled";
}

/** Names of sites that score downloads often carry in their titles or file names. */
const SITE_WORDS =
  /(?<![a-z])(?:imslp|pmlp\d*|petrucci\s+music\s+library|pdf\s*coffee|scribd|dokumen\s*pub|musescore|musicnotes|sheet\s*music\s*plus|sheetmusicplus|free\s*scores|8notes|vdoc\s*pub|idoc\s*pub|pdfroom|z\s*library)(?![a-z])/gi;
const DOMAIN =
  /(?<![\w.])[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|org|net|io|info|pub|co|uk|de|fr|it|ru|edu|gov|biz|me|us|ca|au|nl|es|pl|jp|cz|app|site|online)(?![a-z0-9])(?:\/\S*)?/gi;
const SEPARATOR = "[-–—|:_~/]";

/** Catalogue numbers that mix letters and digits on purpose: BWV1007, K525, Op27, HWV56… */
const CATALOGUE = /^(?:bwv|kv?|op|opus|no|nr|hob|d|rv|hwv|woo|s|l|twv|sz|bb|m|mvt|wq|h)\.?\d+[a-z]?$/i;

/**
 * True for a word that is an ID or a code rather than part of a title: a mix of letters
 * and digits that switches back and forth (a8f3k2, 5f2e9c1d), a long code
 * (Xk29Pq83Lm0z), or a long run of letters with almost no vowels (xkqzrtplmn).
 */
export function isJunkWord(word: string) {
  const bare = word.replace(/^[.'"]+|[.'"]+$/g, "");
  if (bare.length < 5 || CATALOGUE.test(bare)) return false;
  const hasDigit = /\d/.test(bare);
  const hasLetter = /[a-z]/i.test(bare);
  if (hasDigit && hasLetter) {
    const runs = bare.match(/\d+|[a-z]+/gi)?.length ?? 0;
    // "Trumpet1", "2ndMvt" are fine; "a8f3k2" or a 12-character code is not.
    if (runs >= 3 || bare.length >= 12) return true;
    // Hex IDs: "5f2e9c" (letters only a–f).
    return /^[0-9a-f]{6,}$/i.test(bare) && !/^[a-f]+$/i.test(bare);
  }
  if (hasLetter && /^[a-z]+$/i.test(bare) && bare.length >= 8) {
    const vowels = (bare.match(/[aeiouyäöüéèáàíóú]/gi) ?? []).length;
    if (vowels / bare.length < 0.15) return true;
    // Random mixed case such as "xKqTzPwR": many case switches inside the word.
    const switches = (bare.slice(1).match(/[a-z][A-Z]|[A-Z][a-z]/g) ?? []).length;
    if (switches >= 4) return true;
  }
  return false;
}

/** Words kept lowercase in a title unless they come first or last. */
const SMALL_WORDS = new Set(
  "a an the and but or nor for so yet as at by in of off on per to up via vs v from into with over than und et e y de da di del della des du la le les von van der den für fur zu au aux".split(" "),
);
const ROMAN = /^(?:[ivx]+)$/i;

/**
 * Title capitalization: capitalize each word except short articles, conjunctions and
 * prepositions (and, the, of, in…) in the middle. The first and last words, and words after
 * a colon or dash, are always capitalized. Words that already have capitals inside them
 * (BWV, McCartney, iPad), Roman numerals (II, IV) and key letters ("in a minor" → "in A Minor")
 * are kept or fixed up.
 */
export function titleCase(title: string) {
  const shouting = /[A-Z]/.test(title) && !/[a-z]/.test(title);
  const parts = title.split(/(\s+)/);
  const words = parts.filter((part) => part.trim());
  let index = -1;
  let afterBreak = true;
  return parts
    .map((part) => {
      if (!part.trim()) return part;
      index += 1;
      const first = index === 0 || afterBreak;
      const last = index === words.length - 1;
      afterBreak = /[:\-–—|]$/.test(part) || /^[-–—|]$/.test(part);
      const previous = words[index - 1]?.toLowerCase();
      const pieces = part.split("-");
      return pieces
        .map((piece, i) => {
          // "B-flat", "F-sharp": the accidental stays lowercase after the key letter.
          if (i > 0 && /^(?:flat|sharp)$/i.test(piece) && /^[a-g]$/i.test(pieces[0]))
            return piece.toLowerCase();
          return fixWord(piece, { first: first && i === 0, last, previous, shouting });
        })
        .join("-");
    })
    .join("");
}

function fixWord(
  word: string,
  { first, last, previous, shouting }: { first: boolean; last: boolean; previous?: string; shouting: boolean },
) {
  const match = /^([^\p{L}\d]*)([\p{L}\d'’.]*)(.*)$/u.exec(word);
  if (!match || !match[2]) return word;
  const [, lead, core, tail] = match;
  const bare = core.replace(/\.$/, "");
  // Key letters after "in": "in a minor" → "in A Minor", "in b-flat" → "in B-flat".
  if (/^[a-g]$/i.test(bare) && previous === "in") return lead + core.toUpperCase() + tail;
  // A single capital I, V or X is a numeral ("Symphony V in E"); a lowercase "v" is "versus".
  if (ROMAN.test(bare) && (bare.length > 1 || bare === "I" || bare === "V" || bare === "X")) return lead + core.toUpperCase() + tail;
  // Keep acronyms and mixed case (BWV, IMSLP, iPad, McCartney), unless the whole title is in capitals.
  if (!shouting && /[A-Z]/.test(core.slice(1))) return word;
  const lower = core.toLocaleLowerCase();
  if (!first && !last && SMALL_WORDS.has(lower.replace(/\.$/, ""))) return lead + lower + tail;
  return lead + lower.charAt(0).toLocaleUpperCase() + lower.slice(1) + tail;
}

/**
 * Tidies a suggested score name: drops web addresses and domains, site names such as IMSLP
 * and PDF Coffee, "pdf", and numbers longer than 3 digits (except years like 1824).
 */
export function cleanTitle(title: string) {
  return title
    .replace(/\.pdf$/i, "")
    .replace(/(?:https?:\/\/|www\.)\S+/gi, " ")
    .replace(DOMAIN, " ")
    .replace(SITE_WORDS, " ")
    .replace(/(?<![a-z])pdf(?:[\s_-]*free)?(?![a-z])/gi, " ")
    .replace(/(?<!\d)\d{4,}(?!\d)/g, (n) => (/^(1\d{3}|20\d{2})$/.test(n) ? n : " "))
    .replace(/[^\s_\-–—|:~/()[\],;]+/g, (word) => (isJunkWord(word) ? " " : word))
    .replace(/\(\s*\)|\[\s*\]/g, " ")
    .replace(new RegExp(`\\s*${SEPARATOR}(?:\\s*${SEPARATOR})+\\s*`, "g"), (m) =>
      ` ${m.trim()[0]} `,
    )
    .replace(new RegExp(`^[\\s,.;]*(?:${SEPARATOR}[\\s,.;]*)*|(?:[\\s,;]*${SEPARATOR})*[\\s,;]*$`, "g"), "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Copies a picked PDF into the app's documents folder and returns its new score entry. */
export async function importPdf(
  sourceUri: string,
  originalName: string,
): Promise<Score> {
  ensureDir(scoresDir());
  const id = newId();
  await new File(sourceUri).copy(scoreFile(id));
  return {
    id,
    title: originalName.replace(/\.pdf$/i, "").trim() || "Untitled",
    addedAt: Date.now(),
    updatedAt: Date.now(),
    lastPage: 0,
    needsName: true,
  };
}

// ---------------------------------------------------------------------------
// Practice log: time the app was open each day on this device, and a note per day. When signed
// in it is also synced (see practice-sync.ts), so the totals include the other devices.

export type PracticeDay = {
  seconds: number;
  /** Seconds with each score open, by score id. */
  scores?: Record<string, number>;
  note?: string;
  /** When the note was last changed (ms), so the newest edit wins across devices. */
  noteAt?: number;
};
/** Keyed by local date, "YYYY-MM-DD". */
export type PracticeLog = Record<string, PracticeDay>;

const practiceFile = () => new File(Paths.document, "practice-log.json");

export function dateKey(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export async function loadPracticeLog(): Promise<PracticeLog> {
  try {
    return (await readJsonFile<PracticeLog>(practiceFile())) ?? {};
  } catch {
    return {};
  }
}

export async function savePracticeLog(log: PracticeLog) {
  await writeFileSafely(practiceFile(), JSON.stringify(log));
}

/**
 * Gives a score's files (PDF, markings, thumbnail) a new id, e.g. to link a score added on
 * this device to the same score already synced from another one.
 */
export function moveScoreFiles(fromId: string, toId: string) {
  const pairs = [
    [scoreFile(fromId), scoreFile(toId)],
    [annotationsFile(fromId), annotationsFile(toId)],
    [thumbnailFile(fromId), thumbnailFile(toId)],
  ];
  for (const [from, to] of pairs) {
    if (!from.exists) continue;
    if (to.exists) to.delete();
    from.moveSync(to);
  }
}

/**
 * Deletes everything of the previous account's on this device: scores, markings, thumbnails,
 * the practice log and recordings. Settings and custom sounds stay (they belong to the device).
 */
export function clearUserFiles() {
  for (const dir of [
    scoresDir(),
    annotationsDir(),
    thumbnailsDir(),
    new Directory(Paths.document, "recordings"),
  ]) {
    if (dir.exists) dir.delete();
  }
  for (const name of ["practice-log.json", "recordings.json"]) {
    for (const suffix of ["", ".tmp", ".corrupt"]) {
      const file = new File(Paths.document, `${name}${suffix}`);
      if (file.exists) file.delete();
    }
  }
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
  try {
    return (await readJsonFile<Annotations>(annotationsFile(id))) ?? {};
  } catch {
    return {};
  }
}

export async function saveAnnotations(id: string, annotations: Annotations) {
  ensureDir(annotationsDir());
  await writeFileSafely(annotationsFile(id), JSON.stringify(annotations));
}

/** Replaces a score's thumbnail with a copy of an image file (e.g. a picked photo). */
export function saveThumbnailFromFile(id: string, sourceUri: string) {
  ensureDir(thumbnailsDir());
  const file = thumbnailFile(id);
  if (file.exists) file.delete();
  new File(sourceUri).copySync(file);
}

/** Saves a JPEG thumbnail given as base64 (without the data: URL prefix). */
export async function saveThumbnail(id: string, jpegBase64: string) {
  ensureDir(thumbnailsDir());
  const file = thumbnailFile(id);
  if (file.exists) file.delete();
  file.create();
  await file.write(jpegBase64, { encoding: "base64" });
}

// ---------------------------------------------------------------------------
// Custom metronome sounds (short mono WAV files, on this device only).

const soundsDir = () => new Directory(Paths.document, "sounds");
const soundFile = (id: string) => new File(soundsDir(), `${id}.wav`);

export async function saveSound(id: string, wavBase64: string) {
  ensureDir(soundsDir());
  const file = soundFile(id);
  if (file.exists) file.delete();
  file.create();
  await file.write(wavBase64, { encoding: "base64" });
}

export async function readSoundBase64(id: string) {
  const file = soundFile(id);
  return file.exists ? file.base64() : null;
}

export function deleteSound(id: string) {
  const file = soundFile(id);
  if (file.exists) file.delete();
}
