import { File } from "expo-file-system";

import {
  type Annotations,
  deleteScoreFiles,
  ensureScoresDir,
  type LibraryData,
  loadAnnotations,
  saveAnnotations,
  type Score,
  scoreFile,
  type Setlist,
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
};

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

export type SyncResult = { uploaded: number; downloaded: number; updated: number };

const updatedAt = (s: { updatedAt?: number; addedAt?: number; createdAt?: number }) =>
  s.updatedAt ?? s.addedAt ?? s.createdAt ?? 0;

const filePath = (userId: string, scoreId: string) => `${userId}/${scoreId}.pdf`;

function check<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

function required<T>(value: T | null, what: string): T {
  if (value === null || value === undefined) throw new Error(`No ${what} returned by the server.`);
  return value;
}

async function uploadPdf(userId: string, scoreId: string) {
  if (!supabase) return;
  const file = scoreFile(scoreId);
  if (!file.exists) throw new Error(`Missing PDF for score ${scoreId}`);
  const body = await file.arrayBuffer();
  check(
    await supabase.storage
      .from(SCORES_BUCKET)
      .upload(filePath(userId, scoreId), body, { contentType: "application/pdf", upsert: true })
  );
}

async function downloadPdf(userId: string, scoreId: string) {
  if (!supabase) return;
  const { signedUrl } = required(
    check(await supabase.storage.from(SCORES_BUCKET).createSignedUrl(filePath(userId, scoreId), 600)),
    "download link"
  );
  ensureScoresDir();
  const destination = scoreFile(scoreId);
  if (destination.exists) destination.delete();
  await File.downloadFileAsync(signedUrl, destination, { idempotent: true });
}

async function fetchRemoteAnnotations(scoreId: string): Promise<Annotations> {
  if (!supabase) return {};
  const row = check(
    await supabase.from("scores").select("annotations").eq("id", scoreId).single<{ annotations: Annotations | null }>()
  );
  return required(row, "markings").annotations ?? {};
}

/**
 * Upserts rows grouped by their set of columns. A bulk upsert fills columns missing from a
 * row with null, which would wipe e.g. markings when only the title changed.
 */
async function upsertGrouped(table: "scores" | "setlists", userId: string, rows: Record<string, unknown>[]) {
  if (!supabase) return;
  const groups = new Map<string, Record<string, unknown>[]>();
  for (const row of rows) {
    const key = Object.keys(row).sort().join(",");
    groups.set(key, [...(groups.get(key) ?? []), { ...row, user_id: userId }]);
  }
  for (const group of groups.values()) {
    check(await supabase.from(table).upsert(group, { onConflict: "user_id,id" }));
  }
}

function toRemoteScore(score: Score) {
  return {
    id: score.id,
    title: score.title,
    added_at: score.addedAt,
    page_count: score.pageCount ?? null,
    last_page: score.lastPage,
    updated_at: updatedAt(score),
    deleted: false,
  };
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

export async function runSync(target: SyncTarget, userId: string): Promise<SyncResult> {
  if (!supabase) throw new Error("Sync is not configured.");
  const result: SyncResult = { uploaded: 0, downloaded: 0, updated: 0 };

  const [remoteScores, remoteSetlists] = await Promise.all([
    supabase
      .from("scores")
      .select("id,title,added_at,page_count,last_page,updated_at,annotations_updated_at,deleted")
      .then((r) => check(r) as RemoteScore[]),
    supabase
      .from("setlists")
      .select("id,name,created_at,score_ids,updated_at,deleted")
      .then((r) => check(r) as RemoteSetlist[]),
  ]);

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

  for (const remote of remoteScores) {
    const local = localScores.get(remote.id);
    const tombstone = data.deleted[`score:${remote.id}`];

    if (remote.deleted) {
      if (local && updatedAt(local) <= remote.updated_at) removeLocally.push(remote.id);
      else if (local) {
        // Edited here after it was deleted elsewhere: bring it back.
        await uploadPdf(userId, local.id);
        scoreRowsToPush.push({ ...toRemoteScore(local), annotations: await loadAnnotations(local.id), annotations_updated_at: local.annotationsUpdatedAt ?? 0 });
        result.uploaded++;
      }
      if (tombstone) pushedTombstones.push(`score:${remote.id}`);
      continue;
    }

    if (tombstone !== undefined) {
      if (tombstone >= remote.updated_at) {
        scoreRowsToPush.push({ id: remote.id, title: remote.title, added_at: remote.added_at, updated_at: tombstone, deleted: true, annotations: null });
        filesToRemove.push(filePath(userId, remote.id));
        pushedTombstones.push(`score:${remote.id}`);
        continue;
      }
      // Changed elsewhere after this device deleted it: the remote copy wins.
      pushedTombstones.push(`score:${remote.id}`);
    }

    if (!local) {
      await downloadPdf(userId, remote.id);
      const annotations = remote.annotations_updated_at > 0 ? await fetchRemoteAnnotations(remote.id) : {};
      if (Object.keys(annotations).length) await saveAnnotations(remote.id, annotations);
      addLocally.push({
        id: remote.id,
        title: remote.title,
        addedAt: remote.added_at,
        pageCount: remote.page_count ?? undefined,
        lastPage: remote.last_page,
        updatedAt: remote.updated_at,
        annotationsUpdatedAt: remote.annotations_updated_at,
      });
      result.downloaded++;
      continue;
    }

    const patch: Partial<Score> = {};
    let push: Record<string, unknown> | null = null;
    if (remote.updated_at > updatedAt(local)) {
      Object.assign(patch, { title: remote.title, lastPage: remote.last_page, updatedAt: remote.updated_at });
    } else if (updatedAt(local) > remote.updated_at) {
      push = toRemoteScore(local);
    }
    const localMarks = local.annotationsUpdatedAt ?? 0;
    if (remote.annotations_updated_at > localMarks) {
      await saveAnnotations(local.id, await fetchRemoteAnnotations(local.id));
      patch.annotationsUpdatedAt = remote.annotations_updated_at;
    } else if (localMarks > remote.annotations_updated_at) {
      push = { ...(push ?? toRemoteScore({ ...local, updatedAt: remote.updated_at, title: remote.title, lastPage: remote.last_page })), annotations: await loadAnnotations(local.id), annotations_updated_at: localMarks };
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
    await uploadPdf(userId, local.id);
    scoreRowsToPush.push({
      ...toRemoteScore(local),
      annotations: await loadAnnotations(local.id),
      annotations_updated_at: local.annotationsUpdatedAt ?? 0,
    });
    result.uploaded++;
  }

  // Deletions of scores that never reached the server need nothing pushed.
  for (const key of Object.keys(data.deleted)) {
    if (key.startsWith("score:") && !remoteScoreIds.has(key.slice(6))) pushedTombstones.push(key);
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
      if (local && updatedAt(local) <= remote.updated_at) setlistRemovals.push(remote.id);
      else if (local) setlistRowsToPush.push(toRemoteSetlist(local));
      if (tombstone) pushedTombstones.push(`setlist:${remote.id}`);
      continue;
    }
    if (tombstone !== undefined) {
      pushedTombstones.push(`setlist:${remote.id}`);
      if (tombstone >= remote.updated_at) {
        setlistRowsToPush.push({ ...toRemoteSetlist({ id: remote.id, name: remote.name, createdAt: remote.created_at, scoreIds: [] }), updated_at: tombstone, deleted: true });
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
    if (!local || remote.updated_at > updatedAt(local)) setlistUpserts.set(remote.id, remoteAsLocal);
    else if (updatedAt(local) > remote.updated_at) setlistRowsToPush.push(toRemoteSetlist(local));
  }
  for (const local of data.setlists) {
    if (!remoteSetlistIds.has(local.id)) setlistRowsToPush.push(toRemoteSetlist(local));
  }
  for (const key of Object.keys(data.deleted)) {
    if (key.startsWith("setlist:") && !remoteSetlistIds.has(key.slice(8))) pushedTombstones.push(key);
  }

  // ---- Push ---------------------------------------------------------------
  await upsertGrouped("scores", userId, scoreRowsToPush);
  await upsertGrouped("setlists", userId, setlistRowsToPush);
  result.updated += setlistRowsToPush.length;
  if (filesToRemove.length) {
    // Best effort: a leftover file only costs storage space.
    await supabase.storage.from(SCORES_BUCKET).remove(filesToRemove);
  }

  // ---- Apply locally (merged into the latest state, which may have changed meanwhile) ----
  for (const id of removeLocally) deleteScoreFiles(id);
  result.updated += removeLocally.length + setlistUpserts.size + setlistRemovals.length;

  target.apply((d) => {
    const removed = new Set(removeLocally);
    const existing = new Set(d.scores.map((s) => s.id));
    const scores = [
      ...addLocally.filter((s) => !existing.has(s.id)),
      ...d.scores
        .filter((s) => !removed.has(s.id))
        .map((s) => (patchLocally.has(s.id) ? { ...s, ...patchLocally.get(s.id) } : s)),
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

  return result;
}
