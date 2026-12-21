import { Directory, File, Paths } from "expo-file-system";

import { newId } from "@/lib/storage";

/**
 * Practice recordings, kept on this device (Documents/recordings) with a small index file.
 * Each belongs to the score that was open while recording. Not synced: audio is large.
 */

export type Recording = {
  id: string;
  scoreId: string;
  /** The score's title when it was recorded. */
  scoreTitle: string;
  /** When recording started (ms). */
  at: number;
  seconds: number;
  /** File name in the recordings folder. */
  file: string;
};

const recordingsDir = () => new Directory(Paths.document, "recordings");
const indexFile = () => new File(Paths.document, "recordings.json");

export function recordingFile(recording: Recording) {
  return new File(recordingsDir(), recording.file);
}

export async function loadRecordings(): Promise<Recording[]> {
  try {
    const file = indexFile();
    if (!file.exists) return [];
    const list = JSON.parse(await file.text()) as Recording[];
    // Leave out any whose audio file has gone.
    return list.filter((r) => recordingFile(r).exists);
  } catch {
    return [];
  }
}

async function saveRecordings(list: Recording[]) {
  const file = indexFile();
  if (!file.exists) file.create();
  await file.write(JSON.stringify(list));
}

/** Moves a finished recording into the recordings folder and adds it to the list. */
export async function addRecording(
  uri: string,
  info: { scoreId: string; scoreTitle: string; at: number; seconds: number },
): Promise<Recording> {
  const dir = recordingsDir();
  if (!dir.exists) dir.create({ intermediates: true });
  const source = new File(uri);
  const extension = source.extension || ".m4a";
  const id = newId();
  const recording: Recording = { id, ...info, file: `${id}${extension}` };
  source.move(new File(dir, recording.file));
  const list = await loadRecordings();
  await saveRecordings([...list, recording]);
  return recording;
}

export async function deleteRecording(id: string) {
  const list = await loadRecordings();
  const gone = list.find((r) => r.id === id);
  if (gone) {
    const file = recordingFile(gone);
    if (file.exists) file.delete();
  }
  await saveRecordings(list.filter((r) => r.id !== id));
}

export async function deleteAllRecordings() {
  const dir = recordingsDir();
  if (dir.exists) dir.delete();
  await saveRecordings([]);
}

/** Total size of all recordings, in bytes. */
export async function recordingsSize() {
  const list = await loadRecordings();
  return list.reduce((sum, r) => sum + (recordingFile(r).size ?? 0), 0);
}

/** "Mar 4, 3:15 PM" */
export function recordingLabel(recording: Recording) {
  return new Date(recording.at).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** "1:05" */
export function clockTime(seconds: number) {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}
