import { Directory, File, FileMode, Paths } from "expo-file-system";

import {
  type Annotations,
  dateKey,
  deleteScoreFiles,
  ensureScoresDir,
  loadAnnotations,
  loadPracticeLog,
  type PracticeLog,
  saveAnnotations,
  type Score,
  scoreFile,
  type Setlist,
} from "@/lib/storage";

/**
 * Backups: one .zip with every score's PDF (named after its title, so it can be opened on a
 * computer too) and backup.json with the library (titles, composers, tags, setlists), every
 * score's markings, bookmarks and page edits, and the practice log. Files are stored without
 * compression, since PDFs are already compressed. Restoring adds what this device doesn't have.
 */

const MANIFEST = "backup.json";

type Manifest = {
  app: "Winds Music Reader";
  version: 1;
  createdAt: number;
  scores: Score[];
  setlists: Setlist[];
  /** Markings (with page edits, bookmarks, layers) by score id. */
  annotations: Record<string, Annotations>;
  practiceLog: PracticeLog;
  /** Where each score's PDF is in the zip, by score id. */
  files: Record<string, string>;
};

// ---- CRC-32 (needed by the zip format) -------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++)
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

const utf8 = (text: string) => new TextEncoder().encode(text);

function dosTime(date: Date) {
  const time =
    (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const day =
    ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { time, day };
}

/** A small little-endian byte writer for the zip headers. */
function header(size: number) {
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  let at = 0;
  return {
    bytes,
    u16(n: number) {
      view.setUint16(at, n, true);
      at += 2;
    },
    u32(n: number) {
      view.setUint32(at, n >>> 0, true);
      at += 4;
    },
    put(data: Uint8Array) {
      bytes.set(data, at);
      at += data.length;
    },
  };
}

const safeName = (title: string) =>
  title.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Score";

/** Makes the backup .zip in the cache folder and returns it, ready to share or save. */
export async function makeBackup(
  data: { scores: Score[]; setlists: Setlist[] },
  onProgress: (message: string) => void,
): Promise<File> {
  const dir = new Directory(Paths.cache, "backups");
  if (!dir.exists) dir.create({ intermediates: true });
  const stamp = dateKey(new Date());
  const zip = new File(dir, `Winds Music Reader Backup ${stamp}.zip`);
  if (zip.exists) zip.delete();
  zip.create();
  const handle = zip.open(FileMode.ReadWrite);
  const central: Uint8Array[] = [];
  const { time, day } = dosTime(new Date());
  let offset = 0;
  let count = 0;

  const addEntry = async (name: string, content: Uint8Array) => {
    const nameBytes = utf8(name);
    const crc = crc32(content);
    const local = header(30 + nameBytes.length);
    local.u32(0x04034b50);
    local.u16(20); // version needed
    local.u16(0x0800); // UTF-8 names
    local.u16(0); // stored, no compression
    local.u16(time);
    local.u16(day);
    local.u32(crc);
    local.u32(content.length);
    local.u32(content.length);
    local.u16(nameBytes.length);
    local.u16(0);
    local.put(nameBytes);
    await handle.writeBytes(local.bytes);
    await handle.writeBytes(content);

    const entry = header(46 + nameBytes.length);
    entry.u32(0x02014b50);
    entry.u16(20); // made by
    entry.u16(20); // needed
    entry.u16(0x0800);
    entry.u16(0);
    entry.u16(time);
    entry.u16(day);
    entry.u32(crc);
    entry.u32(content.length);
    entry.u32(content.length);
    entry.u16(nameBytes.length);
    entry.u16(0); // extra
    entry.u16(0); // comment
    entry.u16(0); // disk
    entry.u16(0); // internal attributes
    entry.u32(0); // external attributes
    entry.u32(offset);
    entry.put(nameBytes);
    central.push(entry.bytes);
    offset += local.bytes.length + content.length;
    count++;
  };

  try {
    const files: Record<string, string> = {};
    const annotations: Record<string, Annotations> = {};
    const used = new Set<string>();
    for (const [i, score] of data.scores.entries()) {
      onProgress(`Adding “${score.title}” (${i + 1} of ${data.scores.length})…`);
      const pdf = scoreFile(score.id);
      if (!pdf.exists) continue;
      let name = `PDFs/${safeName(score.title)}.pdf`;
      for (let n = 2; used.has(name.toLowerCase()); n++)
        name = `PDFs/${safeName(score.title)} (${n}).pdf`;
      used.add(name.toLowerCase());
      await addEntry(name, new Uint8Array(await pdf.arrayBuffer()));
      files[score.id] = name;
      const marks = await loadAnnotations(score.id);
      if (Object.keys(marks).length) annotations[score.id] = marks;
    }
    onProgress("Saving the library and practice log…");
    const manifest: Manifest = {
      app: "Winds Music Reader",
      version: 1,
      createdAt: Date.now(),
      scores: data.scores,
      setlists: data.setlists,
      annotations,
      practiceLog: await loadPracticeLog(),
      files,
    };
    await addEntry(MANIFEST, utf8(JSON.stringify(manifest)));

    const centralSize = central.reduce((sum, e) => sum + e.length, 0);
    for (const entry of central) await handle.writeBytes(entry);
    const end = header(22);
    end.u32(0x06054b50);
    end.u16(0);
    end.u16(0);
    end.u16(count);
    end.u16(count);
    end.u32(centralSize);
    end.u32(offset);
    end.u16(0);
    await handle.writeBytes(end.bytes);
  } finally {
    handle.close();
  }
  return zip;
}

type ZipEntry = { name: string; size: number; method: number; headerOffset: number };

/** The files in a zip, from its central directory. */
async function readEntries(handle: ReturnType<File["open"]>): Promise<ZipEntry[]> {
  const size = handle.size ?? 0;
  const tailSize = Math.min(size, 65_557);
  handle.offset = size - tailSize;
  const tail = await handle.readBytes(tailSize);
  const tailView = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  let endAt = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tailView.getUint32(i, true) === 0x06054b50) {
      endAt = i;
      break;
    }
  }
  if (endAt < 0) throw new Error("This isn’t a backup file (it isn’t a zip).");
  const count = tailView.getUint16(endAt + 10, true);
  const dirSize = tailView.getUint32(endAt + 12, true);
  const dirOffset = tailView.getUint32(endAt + 16, true);
  handle.offset = dirOffset;
  const dir = await handle.readBytes(dirSize);
  const view = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
  const decoder = new TextDecoder();
  const entries: ZipEntry[] = [];
  let at = 0;
  for (let i = 0; i < count && at + 46 <= dir.length; i++) {
    if (view.getUint32(at, true) !== 0x02014b50) break;
    const method = view.getUint16(at + 10, true);
    const compressed = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const headerOffset = view.getUint32(at + 42, true);
    const name = decoder.decode(dir.subarray(at + 46, at + 46 + nameLength));
    entries.push({ name, size: compressed, method, headerOffset });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

async function readEntry(handle: ReturnType<File["open"]>, entry: ZipEntry) {
  if (entry.method !== 0)
    throw new Error(
      "This zip was re-compressed on a computer. Use the original backup file made by the app.",
    );
  handle.offset = entry.headerOffset;
  const local = await handle.readBytes(30);
  const view = new DataView(local.buffer, local.byteOffset, local.byteLength);
  const skip = 30 + view.getUint16(26, true) + view.getUint16(28, true);
  handle.offset = entry.headerOffset + skip;
  return handle.readBytes(entry.size);
}

export type RestoreResult = {
  scores: Score[];
  setlists: Setlist[];
  practiceLog: PracticeLog;
  skipped: number;
  /** Scores in the backup that couldn't be restored (no PDF in the zip, or it couldn't be written). */
  missing: number;
};

/**
 * Reads a backup and puts back the scores this device doesn't have (PDF and markings). Returns
 * them, with the backup's setlists and practice log, for the library and practice log to merge.
 */
export async function readBackup(
  uri: string,
  existingIds: Set<string>,
  onProgress: (message: string) => void,
): Promise<RestoreResult> {
  const handle = new File(uri).open(FileMode.ReadOnly);
  try {
    const entries = await readEntries(handle);
    const manifestEntry = entries.find((e) => e.name === MANIFEST);
    if (!manifestEntry) throw new Error("This zip isn’t a Winds Music Reader backup.");
    const manifest = JSON.parse(
      new TextDecoder().decode(await readEntry(handle, manifestEntry)),
    ) as Manifest;
    if (manifest.app !== "Winds Music Reader")
      throw new Error("This zip isn’t a Winds Music Reader backup.");
    const byName = new Map(entries.map((e) => [e.name, e]));
    const backedUp = manifest.scores ?? [];
    ensureScoresDir();
    const restored: Score[] = [];
    let skipped = 0;
    let missing = 0;
    for (const [i, score] of backedUp.entries()) {
      if (existingIds.has(score.id)) {
        skipped++;
        continue;
      }
      const entry = byName.get(manifest.files?.[score.id] ?? "");
      if (!entry) {
        missing++;
        continue;
      }
      onProgress(`Restoring “${score.title}” (${i + 1} of ${backedUp.length})…`);
      try {
        const pdf = scoreFile(score.id);
        if (pdf.exists) pdf.delete();
        pdf.create();
        await pdf.write(await readEntry(handle, entry));
        const marks = manifest.annotations?.[score.id];
        if (marks) await saveAnnotations(score.id, marks);
      } catch (error) {
        // Don't leave a half-written score behind; carry on with the others.
        console.warn(`Restoring "${score.title}" failed`, error);
        deleteScoreFiles(score.id);
        missing++;
        continue;
      }
      restored.push({
        ...score,
        // Made again on this device.
        thumbnail: undefined,
        thumbnailIsPhoto: undefined,
        needsName: false,
      });
    }
    return {
      scores: restored,
      setlists: manifest.setlists ?? [],
      practiceLog: manifest.practiceLog ?? {},
      skipped,
      missing,
    };
  } finally {
    handle.close();
  }
}
