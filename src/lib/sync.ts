import { File } from "expo-file-system";

import { COMPRESSION_LEVELS, compressPdf } from "@/components/pdf-compressor";
import { kvStorage } from "@/lib/kv-storage";
import {
  type Annotations,
  deleteScoreFiles,
  ensureScoresDir,
  type LibraryData,
  loadAnnotations,
  moveScoreFiles,
  saveAnnotations,
  type Score,
  scoreFile,
  type Setlist,
  type Settings,
  DEFAULT_MARKUP,
  DEFAULT_SHORTCUTS,
  fullSettingsOrder,
  DEVICE_SETTINGS,
} from "@/lib/storage";
import { SCORES_BUCKET, supabase } from "@/lib/supabase";

/**
 * Two-way sync between this device and Supabase.
 *
 * Every score and setlist carries an `updatedAt` time; for each one the newer side wins
 * (markings have their own time, so reading position and markings merge independently).
 * Deletions are recorded locally until pushed, and as `deleted` rows remotely, so they
 * propagate to other devices. PDFs live in the private "scores" storage bucket under
 * `<user id>/<score id>.pdf`.
 */

type RemoteScore = {
  id: string;
  title: string;
  added_at: number;
  page_count: number | null;
  last_page: number;
  updated_at: number;
  annotations_updated_at: number;
  deleted: boolean;
  /** Uploaded from a computer and not named yet (see supabase/setup.sql). */
  needs_name?: boolean;
  /** Composer and tags, with when they last changed (see supabase/setup.sql). */
  meta?: RemoteMeta | null;
};

/** `at`: when composer or tags changed; `titleAt`: when the title was last renamed. */
type RemoteMeta = { composer?: string; tags?: string[]; at: number; titleAt?: number };

type RemoteSetlist = {
  id: string;
  name: string;
  created_at: number;
  score_ids: string[];
  updated_at: number;
  deleted: boolean;
};

export type SyncTarget = {
  getData: () => LibraryData;
  apply: (fn: (data: LibraryData) => LibraryData) => void;
};

export type SyncResult = {
  uploaded: number;
  downloaded: number;
  updated: number;
  /** Titles of scores that were too large and were uploaded as a compressed copy. */
  compressed: string[];
  /** Titles of scores still over the Supabase size limit after compressing; they stay on this device only. */
  tooLarge: string[];
  /** Titles of large scores the user chose not to compress this time; they stay on this device only. */
  skipped: string[];
  /** Titles of scores that could not be synced this time: a missing file, or a failed download or compression. */
  failed: string[];
};

export type SyncProgress = {
  /** 0 to 1. */
  fraction: number;
  /** What is happening now, e.g. "Uploading “Clair de Lune”…". */
  message: string;
};

/** A score that is over the upload limit and would need compressing before it can sync. */
export type LargeScore = { id: string; title: string; size: number };

export type SyncOptions = {
  /**
   * Asked before anything is uploaded when some scores are over the upload limit.
   * Resolve with the ids to compress (the others are skipped), or "cancel" to stop this sync.
   */
  decideLargeFiles?: (scores: LargeScore[]) => Promise<Set<string> | "cancel">;
  onProgress?: (progress: SyncProgress) => void;
};

/** Thrown by runSync when the user chose Cancel; nothing was changed. */
export class SyncCancelled extends Error {
  constructor() {
    super("Sync cancelled.");
  }
}

/** Supabase Storage rejects files over the project's upload size limit with this kind of error. */
function isTooLarge(error: unknown) {
  return /maximum allowed size|payload too large|\b413\b/i.test(
    error instanceof Error ? error.message : String(error),
  );
}

/** Supabase's default (and the Free plan's maximum) file size limit; used until the real limit is learned. */
const DEFAULT_UPLOAD_LIMIT = 50 * 1024 * 1024;
const REJECTED_KEY = "sync.smallestRejected";
const ACCEPTED_KEY = "sync.largestAccepted";

function readNumber(key: string, fallback: number) {
  try {
    const value = Number(kvStorage.getItem(key));
    return value > 0 ? value : fallback;
  } catch {
    return fallback;
  }
}

function writeNumber(key: string, value: number | null) {
  try {
    if (value === null) kvStorage.removeItem(key);
    else kvStorage.setItem(key, String(value));
  } catch {
    // Only a hint for next time.
  }
}

/**
 * Smallest file size the server has rejected as too large. Bigger files are not uploaded again
 * (that would only waste data). Cleared by `retryLargeFiles()`, e.g. after the user raised the
 * limit and taps Sync Now. Largest accepted size: files up to it are known to fit.
 */
let smallestRejected = readNumber(REJECTED_KEY, Infinity);
let largestAccepted = readNumber(ACCEPTED_KEY, 0);

/**
 * True for the next sync after Sync Now: files over the guessed limit are still offered to the
 * server once, in case the limit was raised. Otherwise they go straight to compressing, without
 * spending time uploading a file the server will reject.
 */
let probeLimit = false;

export function retryLargeFiles() {
  smallestRejected = Infinity;
  writeNumber(REJECTED_KEY, null);
  probeLimit = true;
}

/** Whether a file of this size could be accepted, so it is worth uploading. */
const worthUploading = (size: number) =>
  size < smallestRejected && (probeLimit || size <= uploadLimit());

/** Best guess of the largest file the server accepts. */
function uploadLimit() {
  return Number.isFinite(smallestRejected)
    ? smallestRejected - 1
    : Math.max(DEFAULT_UPLOAD_LIMIT, largestAccepted);
}

const updatedAt = (s: {
  updatedAt?: number;
  addedAt?: number;
  createdAt?: number;
}) => s.updatedAt ?? s.addedAt ?? s.createdAt ?? 0;

const filePath = (userId: string, scoreId: string) =>
  `${userId}/${scoreId}.pdf`;

function check<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

function required<T>(value: T | null, what: string): T {
  if (value === null || value === undefined)
    throw new Error(`No ${what} returned by the server.`);
  return value;
}

/** Uploads a score's PDF (the original or a compressed copy). False if the server says it is too large. */
async function uploadPdf(
  userId: string,
  scoreId: string,
  file: File = scoreFile(scoreId),
) {
  if (!supabase) return true;
  if (!file.exists) throw new Error(`Missing PDF for score ${scoreId}`);
  const size = file.size ?? 0;
  if (size >= smallestRejected) return false;
  const body = await file.arrayBuffer();
  const { error } = await supabase.storage
    .from(SCORES_BUCKET)
    .upload(filePath(userId, scoreId), body, {
      contentType: "application/pdf",
      upsert: true,
    });
  if (!error) {
    if (size > largestAccepted)
      writeNumber(ACCEPTED_KEY, (largestAccepted = size));
    return true;
  }
  if (!isTooLarge(error.message)) throw new Error(error.message);
  smallestRejected = Math.min(smallestRejected, size);
  writeNumber(REJECTED_KEY, smallestRejected);
  return false;
}

/**
 * Uploads a score's PDF, compressing it first when it is over the size limit: each level
 * redraws the pages at a lower resolution. The original on this device is not changed.
 * Returns "uploaded", "compressed", "tooLarge", or "failed" when compressing itself failed.
 */
export async function uploadScore(
  userId: string,
  score: Score,
  onProgress: (message: string, fraction: number) => void,
): Promise<"uploaded" | "compressed" | "tooLarge" | "failed"> {
  let compressFailed = false;
  let lastSize = scoreFile(score.id).size ?? Infinity;
  if (worthUploading(lastSize)) {
    onProgress(`Uploading “${score.title}”…`, 0);
    if (await uploadPdf(userId, score.id)) return "uploaded";
  }
  // The first level's pass makes all the copies (most of the time); the others are then ready at once.
  for (const [i, level] of COMPRESSION_LEVELS.entries()) {
    const uploadShare = 0.85 + (0.15 * i) / COMPRESSION_LEVELS.length;
    if (i === 0) onProgress(`Compressing “${score.title}”…`, 0);
    let copy: File;
    try {
      copy = await compressPdf(score.id, level, (fraction) =>
        onProgress(
          `Compressing “${score.title}” — ${Math.round(fraction * 100)}%`,
          fraction * 0.85,
        ),
      );
    } catch (error) {
      console.warn(`Compressing "${score.title}" failed`, error);
      compressFailed = true;
      break;
    }
    const size = copy.size ?? Infinity;
    if (size >= lastSize) continue; // no smaller than the last try
    lastSize = size;
    // A smaller level is ready instantly, so skip uploads the server would reject.
    if (i < COMPRESSION_LEVELS.length - 1 && !worthUploading(size)) continue;
    onProgress(`Uploading “${score.title}” (compressed)…`, uploadShare);
    if (await uploadPdf(userId, score.id, copy)) return "compressed";
  }
  return compressFailed ? "failed" : "tooLarge";
}

async function downloadPdf(userId: string, scoreId: string) {
  if (!supabase) return;
  const { signedUrl } = required(
    check(
      await supabase.storage
        .from(SCORES_BUCKET)
        .createSignedUrl(filePath(userId, scoreId), 600),
    ),
    "download link",
  );
  ensureScoresDir();
  const destination = scoreFile(scoreId);
  if (destination.exists) destination.delete();
  await File.downloadFileAsync(signedUrl, destination, { idempotent: true });
}

async function fetchRemoteAnnotations(scoreId: string): Promise<Annotations> {
  if (!supabase) return {};
  const row = check(
    await supabase
      .from("scores")
      .select("annotations")
      .eq("id", scoreId)
      .single<{ annotations: Annotations | null }>(),
  );
  return required(row, "markings").annotations ?? {};
}

/**
 * Upserts rows grouped by their set of columns. A bulk upsert fills columns missing from a
 * row with null, which would wipe e.g. markings when only the title changed.
 */
async function upsertGrouped(
  table: "scores" | "setlists",
  userId: string,
  rows: Record<string, unknown>[],
) {
  if (!supabase) return;
  const groups = new Map<string, Record<string, unknown>[]>();
  for (const row of rows) {
    const key = Object.keys(row).sort().join(",");
    groups.set(key, [...(groups.get(key) ?? []), { ...row, user_id: userId }]);
  }
  for (const group of groups.values()) {
    check(
      await supabase.from(table).upsert(group, { onConflict: "user_id,id" }),
    );
  }
}

/** Whether the database has the needs_name column (added later; older setups don't). */
let hasNeedsName = false;
/** Whether the database has the meta column (composer and tags). */
let hasMeta = false;

function metaOf(score: Score): RemoteMeta {
  return {
    ...(score.composer ? { composer: score.composer } : {}),
    ...(score.tags?.length ? { tags: score.tags } : {}),
    at: score.metaUpdatedAt ?? 0,
    ...(score.titleUpdatedAt ? { titleAt: score.titleUpdatedAt } : {}),
  };
}

/** The meta both sides should end up with: newer composer and tags, newer rename time. */
function mergeMeta(local: Score, remote: RemoteMeta | null | undefined): RemoteMeta {
  const localAt = local.metaUpdatedAt ?? 0;
  const remoteAt = remote?.at ?? 0;
  const from =
    remoteAt > localAt
      ? { composer: remote?.composer, tags: remote?.tags }
      : { composer: local.composer, tags: local.tags };
  const titleAt = Math.max(local.titleUpdatedAt ?? 0, remote?.titleAt ?? 0);
  return {
    ...(from.composer ? { composer: from.composer } : {}),
    ...(from.tags?.length ? { tags: from.tags } : {}),
    at: Math.max(localAt, remoteAt),
    ...(titleAt ? { titleAt } : {}),
  };
}

/**
 * When the user last changed the score itself (not just turned a page): used to decide whether
 * an edit made here should bring back a score deleted on another device.
 */
const editedAt = (s: Score) =>
  Math.max(
    s.addedAt ?? 0,
    s.titleUpdatedAt ?? 0,
    s.metaUpdatedAt ?? 0,
    s.annotationsUpdatedAt ?? 0,
  );

function toRemoteScore(score: Score) {
  return {
    id: score.id,
    title: score.title,
    added_at: score.addedAt,
    page_count: score.pageCount ?? null,
    last_page: score.lastPage,
    updated_at: updatedAt(score),
    deleted: false,
    // Still waiting for a name on this device: other devices keep asking too.
    ...(hasNeedsName
      ? { needs_name: !!(score.fromComputer && score.needsName) }
      : {}),
    ...(hasMeta ? { meta: metaOf(score) } : {}),
  };
}

const SCORE_COLUMNS =
  "id,title,added_at,page_count,last_page,updated_at,annotations_updated_at,deleted";

async function fetchRemoteScores(): Promise<RemoteScore[]> {
  const withMeta = await supabase!
    .from("scores")
    .select(`${SCORE_COLUMNS},needs_name,meta`);
  if (!withMeta.error) {
    hasNeedsName = true;
    hasMeta = true;
    return withMeta.data as RemoteScore[];
  }
  hasMeta = false;
  const withName = await supabase!
    .from("scores")
    .select(`${SCORE_COLUMNS},needs_name`);
  if (!withName.error) {
    hasNeedsName = true;
    return withName.data as RemoteScore[];
  }
  if (!/needs_name/.test(withName.error.message)) check(withName);
  hasNeedsName = false;
  return check(await supabase!.from("scores").select(SCORE_COLUMNS)) as RemoteScore[];
}

/** Account-wide settings, newest wins (device-only settings such as thumbnail size stay put). */
async function syncSettings(target: SyncTarget, userId: string) {
  const remote = await supabase!
    .from("user_settings")
    .select("settings,updated_at")
    .maybeSingle();
  if (remote.error) return; // the table isn't set up yet (supabase/setup.sql)
  const data = target.getData();
  const local = data.settingsUpdatedAt ?? 0;
  const row = remote.data as { settings: Partial<Settings>; updated_at: number } | null;

  if (row && row.updated_at > local) {
    const incoming = { ...row.settings };
    for (const key of DEVICE_SETTINGS) delete incoming[key];
    target.apply((d) => ({
      ...d,
      settings: {
        ...d.settings,
        ...incoming,
        shortcuts: { ...DEFAULT_SHORTCUTS, ...incoming.shortcuts },
        markup: { ...DEFAULT_MARKUP, ...d.settings.markup, ...incoming.markup },
        settingsOrder: fullSettingsOrder(incoming.settingsOrder ?? d.settings.settingsOrder),
      },
      settingsUpdatedAt: row.updated_at,
    }));
    return;
  }
  if (row && row.updated_at === local) return;

  const outgoing: Partial<Settings> = { ...data.settings };
  for (const key of DEVICE_SETTINGS) delete outgoing[key];
  const stamp = local || Date.now();
  const pushed = await supabase!
    .from("user_settings")
    .upsert({ user_id: userId, settings: outgoing, updated_at: stamp });
  if (!pushed.error && !local)
    target.apply((d) => ({ ...d, settingsUpdatedAt: d.settingsUpdatedAt ?? stamp }));
}

function toRemoteSetlist(setlist: Setlist) {
  return {
    id: setlist.id,
    name: setlist.name,
    created_at: setlist.createdAt,
    score_ids: setlist.scoreIds,
    updated_at: updatedAt(setlist),
    deleted: false,
  };
}

/** Titles compared loosely: case, spaces and punctuation don't matter. */
const titleKey = (title: string) =>
  title
    .toLowerCase()
    .replace(/\.pdf$/, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/**
 * Finds never-synced local scores that match a live server score this device doesn't have
 * (same title, and the same page count when both are known) and gives them the server's id,
 * so sync treats them as one score: nothing is uploaded or downloaded twice.
 */
function linkDuplicates(target: SyncTarget, remoteScores: RemoteScore[]) {
  const data = target.getData();
  const localIds = new Set(data.scores.map((s) => s.id));
  const remoteIds = new Set(remoteScores.map((r) => r.id));
  const candidates = remoteScores.filter(
    (r) =>
      !r.deleted &&
      !localIds.has(r.id) &&
      data.deleted[`score:${r.id}`] === undefined,
  );
  const links = new Map<string, RemoteScore>();
  for (const local of data.scores) {
    if (remoteIds.has(local.id)) continue;
    const key = titleKey(local.title);
    if (!key || key === "untitled") continue;
    const match = candidates.find(
      (r) =>
        ![...links.values()].includes(r) &&
        titleKey(r.title) === key &&
        // Both page counts must be known and equal: a title alone could be a different piece.
        r.page_count != null &&
        local.pageCount != null &&
        r.page_count === local.pageCount,
    );
    if (match) links.set(local.id, match);
  }
  if (!links.size) return;

  for (const [localId, remote] of links) moveScoreFiles(localId, remote.id);
  target.apply((d) => ({
    ...d,
    scores: d.scores.map((s) => {
      const remote = links.get(s.id);
      if (!remote) return s;
      // The server's copy is the one other devices know; keep this device's place and markings
      // only if they are newer.
      return {
        ...s,
        id: remote.id,
        updatedAt: Math.min(s.updatedAt ?? 0, remote.updated_at),
        // The server's title is the one other devices know.
        titleUpdatedAt: undefined,
      };
    }),
    setlists: d.setlists.map((l) =>
      l.scoreIds.some((id) => links.has(id))
        ? {
            ...l,
            scoreIds: l.scoreIds.map((id) => links.get(id)?.id ?? id),
            updatedAt: Date.now(),
          }
        : l,
    ),
  }));
}

export async function runSync(
  target: SyncTarget,
  userId: string,
  options: SyncOptions = {},
): Promise<SyncResult> {
  if (!supabase) throw new Error("Sync is not configured.");
  const result: SyncResult = {
    uploaded: 0,
    downloaded: 0,
    updated: 0,
    compressed: [],
    tooLarge: [],
    skipped: [],
    failed: [],
  };

  // Progress: one step for reading the server, one per PDF to upload or download, one for saving.
  let done = 0;
  let total = 2;
  const report = (message: string, partial = 0) =>
    options.onProgress?.({
      fraction: Math.min(1, (done + partial) / total),
      message,
    });
  report("Checking for changes…");

  /** Ids of over-limit scores to compress; the other over-limit scores are skipped. */
  let compressIds = new Set<string>();
  let largeIds = new Set<string>();

  /** Uploads a PDF, compressed if needed; false if it is skipped or can't be made small enough, so the rest of the sync carries on. */
  const tryUpload = async (score: Score) => {
    try {
      // A score whose file is gone can't be uploaded; it must not stop the rest of the sync.
      if (!scoreFile(score.id).exists) {
        console.warn(`Missing PDF for "${score.title}"; not uploaded`);
        result.failed.push(score.title);
        return false;
      }
      if (largeIds.has(score.id) && !compressIds.has(score.id)) {
        result.skipped.push(score.title);
        return false;
      }
      const outcome = await uploadScore(userId, score, report);
      if (outcome === "compressed") result.compressed.push(score.title);
      if (outcome === "tooLarge") result.tooLarge.push(score.title);
      if (outcome === "failed") result.failed.push(score.title);
      return outcome !== "tooLarge" && outcome !== "failed";
    } finally {
      done++;
    }
  };

  await syncSettings(target, userId);

  const [remoteScores, remoteSetlists] = await Promise.all([
    fetchRemoteScores(),
    supabase
      .from("setlists")
      .select("id,name,created_at,score_ids,updated_at,deleted")
      .then((r) => check(r) as RemoteSetlist[]),
  ]);

  // ---- Same score on both sides under different ids ----------------------
  // A score added on this device that was never synced, while the server already has it
  // (added on another device, or added again after the app's data was lost). Link the two
  // instead of uploading a second copy and downloading another.
  linkDuplicates(target, remoteScores);

  // ---- Scores -------------------------------------------------------------
  const data = target.getData();
  const localScores = new Map(data.scores.map((s) => [s.id, s]));
  const remoteScoreIds = new Set(remoteScores.map((r) => r.id));

  const scoreRowsToPush: Record<string, unknown>[] = [];
  const filesToRemove: string[] = [];
  const pushedTombstones: string[] = [];
  const removeLocally: string[] = [];
  const addLocally: Score[] = [];
  const patchLocally = new Map<string, Partial<Score>>();

  // ---- Before changing anything: what will be uploaded and downloaded? ----
  const remoteById = new Map(remoteScores.map((r) => [r.id, r]));
  const toUpload = data.scores.filter((local) => {
    const remote = remoteById.get(local.id);
    // New on this device, or edited here after it was deleted elsewhere.
    return !remote || (remote.deleted && editedAt(local) > remote.updated_at);
  });
  const toDownload = remoteScores.filter((remote) => {
    const tombstone = data.deleted[`score:${remote.id}`];
    return (
      !remote.deleted &&
      !localScores.has(remote.id) &&
      !(tombstone !== undefined && tombstone >= remote.updated_at)
    );
  });
  total += toUpload.length + toDownload.length;
  done = 1;

  const limit = uploadLimit();
  const large: LargeScore[] = toUpload
    .map((s) => {
      const file = scoreFile(s.id);
      return { id: s.id, title: s.title, size: file.exists ? (file.size ?? 0) : 0 };
    })
    .filter((s) => s.size > limit);
  if (large.length) {
    largeIds = new Set(large.map((s) => s.id));
    const decision = options.decideLargeFiles
      ? await options.decideLargeFiles(large)
      : largeIds;
    if (decision === "cancel") throw new SyncCancelled();
    compressIds = decision;
  }

  for (const remote of remoteScores) {
    const local = localScores.get(remote.id);
    const tombstone = data.deleted[`score:${remote.id}`];

    if (remote.deleted) {
      if (local && editedAt(local) <= remote.updated_at)
        removeLocally.push(remote.id);
      else if (local) {
        // Edited here after it was deleted elsewhere (turning pages doesn't count): bring it back.
        if (!(await tryUpload(local))) continue;
        scoreRowsToPush.push({
          ...toRemoteScore(local),
          annotations: await loadAnnotations(local.id),
          annotations_updated_at: local.annotationsUpdatedAt ?? 0,
        });
        result.uploaded++;
      }
      if (tombstone) pushedTombstones.push(`score:${remote.id}`);
      continue;
    }

    if (tombstone !== undefined) {
      if (tombstone >= remote.updated_at) {
        scoreRowsToPush.push({
          id: remote.id,
          title: remote.title,
          added_at: remote.added_at,
          updated_at: tombstone,
          deleted: true,
          annotations: null,
        });
        filesToRemove.push(filePath(userId, remote.id));
        pushedTombstones.push(`score:${remote.id}`);
        continue;
      }
      // Changed elsewhere after this device deleted it: the remote copy wins.
      pushedTombstones.push(`score:${remote.id}`);
    }

    if (!local) {
      report(`Downloading “${remote.title}”…`);
      let annotations: Annotations = {};
      try {
        await downloadPdf(userId, remote.id);
        if (remote.annotations_updated_at > 0)
          annotations = await fetchRemoteAnnotations(remote.id);
      } catch (error) {
        // One bad score (e.g. its file is gone from the server) must not block the whole sync.
        console.warn(`Downloading "${remote.title}" failed`, error);
        deleteScoreFiles(remote.id);
        result.failed.push(remote.title);
        done++;
        continue;
      }
      done++;
      if (Object.keys(annotations).length)
        await saveAnnotations(remote.id, annotations);
      addLocally.push({
        id: remote.id,
        title: remote.title,
        addedAt: remote.added_at,
        pageCount: remote.page_count ?? undefined,
        lastPage: remote.last_page,
        updatedAt: remote.updated_at,
        annotationsUpdatedAt: remote.annotations_updated_at,
        ...(remote.meta
          ? {
              composer: remote.meta.composer,
              tags: remote.meta.tags,
              metaUpdatedAt: remote.meta.at,
              ...(remote.meta.titleAt ? { titleUpdatedAt: remote.meta.titleAt } : {}),
            }
          : {}),
        // Uploaded from a computer: the app asks for a name (suggesting one from the score).
        ...(remote.needs_name ? { needsName: true, fromComputer: true } : {}),
      });
      result.downloaded++;
      continue;
    }

    // The PDF has gone from this device but the server has it: get it back.
    if (!scoreFile(local.id).exists) {
      try {
        await downloadPdf(userId, remote.id);
      } catch (error) {
        console.warn(`Downloading "${remote.title}" again failed`, error);
        result.failed.push(remote.title);
      }
    }

    const patch: Partial<Score> = {};
    let push: Record<string, unknown> | null = null;
    const remoteNewer = remote.updated_at > updatedAt(local);
    const localNewer = updatedAt(local) > remote.updated_at;
    // The title has its own rename time (kept in `meta`), so turning a page on one device
    // can't undo a rename made on another. Without it (older data) the newer score row wins.
    const remoteTitleAt = hasMeta ? (remote.meta?.titleAt ?? 0) : 0;
    const localTitleAt = hasMeta ? (local.titleUpdatedAt ?? 0) : 0;
    const timed = remoteTitleAt > 0 || localTitleAt > 0;
    const titleFromRemote = timed ? remoteTitleAt > localTitleAt : remoteNewer;
    const titleFromLocal = timed ? localTitleAt > remoteTitleAt : localNewer;
    if (titleFromRemote) {
      patch.title = remote.title;
      if (remoteTitleAt) patch.titleUpdatedAt = remoteTitleAt;
    }
    if (remoteNewer) {
      Object.assign(patch, {
        lastPage: remote.last_page,
        updatedAt: remote.updated_at,
      });
      // Named on another device: stop asking here.
      if (local.fromComputer && local.needsName && remote.needs_name === false)
        patch.needsName = false;
    } else if (localNewer) {
      push = toRemoteScore({
        ...local,
        title: titleFromRemote ? remote.title : local.title,
      });
    }
    /** A row that changes only what this device has newer, keeping the server's other values. */
    const remoteBase = () =>
      toRemoteScore({
        ...local,
        updatedAt: remote.updated_at,
        title: titleFromLocal ? local.title : remote.title,
        lastPage: remote.last_page,
      });
    const localMarks = local.annotationsUpdatedAt ?? 0;
    if (remote.annotations_updated_at > localMarks) {
      await saveAnnotations(local.id, await fetchRemoteAnnotations(local.id));
      patch.annotationsUpdatedAt = remote.annotations_updated_at;
    } else if (localMarks > remote.annotations_updated_at) {
      push = {
        ...(push ?? remoteBase()),
        annotations: await loadAnnotations(local.id),
        annotations_updated_at: localMarks,
      };
    }
    // Composer and tags: the newer side wins.
    const remoteMetaAt = remote.meta?.at ?? 0;
    const localMetaAt = local.metaUpdatedAt ?? 0;
    if (hasMeta) {
      if (remoteMetaAt > localMetaAt) {
        Object.assign(patch, {
          composer: remote.meta?.composer,
          tags: remote.meta?.tags,
          metaUpdatedAt: remoteMetaAt,
        });
      }
      // Send the combined meta whenever this device has something newer, or a row is pushed anyway.
      if (push || localMetaAt > remoteMetaAt || localTitleAt > remoteTitleAt) {
        push = { ...(push ?? remoteBase()), meta: mergeMeta(local, remote.meta) };
      }
    }
    if (Object.keys(patch).length) {
      patchLocally.set(local.id, patch);
      result.updated++;
    }
    if (push) {
      scoreRowsToPush.push(push);
      result.updated++;
    }
  }

  for (const local of data.scores) {
    if (remoteScoreIds.has(local.id)) continue;
    if (!(await tryUpload(local))) continue;
    scoreRowsToPush.push({
      ...toRemoteScore(local),
      annotations: await loadAnnotations(local.id),
      annotations_updated_at: local.annotationsUpdatedAt ?? 0,
    });
    result.uploaded++;
  }

  // Deletions of scores that never reached the server need nothing pushed.
  for (const key of Object.keys(data.deleted)) {
    if (key.startsWith("score:") && !remoteScoreIds.has(key.slice(6)))
      pushedTombstones.push(key);
  }

  // ---- Setlists -----------------------------------------------------------
  const localSetlists = new Map(data.setlists.map((s) => [s.id, s]));
  const remoteSetlistIds = new Set(remoteSetlists.map((r) => r.id));
  const setlistRowsToPush: Record<string, unknown>[] = [];
  const setlistUpserts = new Map<string, Setlist>();
  const setlistRemovals: string[] = [];

  for (const remote of remoteSetlists) {
    const local = localSetlists.get(remote.id);
    const tombstone = data.deleted[`setlist:${remote.id}`];
    if (remote.deleted) {
      if (local && updatedAt(local) <= remote.updated_at)
        setlistRemovals.push(remote.id);
      else if (local) setlistRowsToPush.push(toRemoteSetlist(local));
      if (tombstone) pushedTombstones.push(`setlist:${remote.id}`);
      continue;
    }
    if (tombstone !== undefined) {
      pushedTombstones.push(`setlist:${remote.id}`);
      if (tombstone >= remote.updated_at) {
        setlistRowsToPush.push({
          ...toRemoteSetlist({
            id: remote.id,
            name: remote.name,
            createdAt: remote.created_at,
            scoreIds: [],
          }),
          updated_at: tombstone,
          deleted: true,
        });
        continue;
      }
    }
    const remoteAsLocal: Setlist = {
      id: remote.id,
      name: remote.name,
      createdAt: remote.created_at,
      scoreIds: remote.score_ids ?? [],
      updatedAt: remote.updated_at,
    };
    if (!local || remote.updated_at > updatedAt(local))
      setlistUpserts.set(remote.id, remoteAsLocal);
    else if (updatedAt(local) > remote.updated_at)
      setlistRowsToPush.push(toRemoteSetlist(local));
  }
  for (const local of data.setlists) {
    if (!remoteSetlistIds.has(local.id))
      setlistRowsToPush.push(toRemoteSetlist(local));
  }
  for (const key of Object.keys(data.deleted)) {
    if (key.startsWith("setlist:") && !remoteSetlistIds.has(key.slice(8)))
      pushedTombstones.push(key);
  }

  // ---- Push ---------------------------------------------------------------
  report("Saving changes…");
  await upsertGrouped("scores", userId, scoreRowsToPush);
  await upsertGrouped("setlists", userId, setlistRowsToPush);
  result.updated += setlistRowsToPush.length;
  if (filesToRemove.length) {
    // Best effort: a leftover file only costs storage space.
    await supabase.storage.from(SCORES_BUCKET).remove(filesToRemove);
  }

  // ---- Apply locally (merged into the latest state, which may have changed meanwhile) ----
  for (const id of removeLocally) deleteScoreFiles(id);
  result.updated +=
    removeLocally.length + setlistUpserts.size + setlistRemovals.length;

  target.apply((d) => {
    const removed = new Set(removeLocally);
    const existing = new Set(d.scores.map((s) => s.id));
    const scores = [
      ...addLocally.filter((s) => !existing.has(s.id)),
      ...d.scores
        .filter((s) => !removed.has(s.id))
        .map((s) =>
          patchLocally.has(s.id) ? { ...s, ...patchLocally.get(s.id) } : s,
        ),
    ];
    const removedSetlists = new Set(setlistRemovals);
    const setlists = d.setlists
      .filter((l) => !removedSetlists.has(l.id))
      .map((l) => setlistUpserts.get(l.id) ?? l);
    for (const [id, setlist] of setlistUpserts) {
      if (!setlists.some((l) => l.id === id)) setlists.push(setlist);
    }
    const deleted = { ...d.deleted };
    for (const key of pushedTombstones) {
      // Keep a tombstone that was replaced (deleted again) while this sync ran.
      if (deleted[key] === data.deleted[key]) delete deleted[key];
    }
    return { ...d, scores, setlists, deleted };
  });

  probeLimit = false; // only the first sync after Sync Now re-tests the limit
  done = total;
  report("Done");
  return result;
}
