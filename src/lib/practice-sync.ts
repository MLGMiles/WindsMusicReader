import { kvStorage } from "@/lib/kv-storage";
import { newId, type PracticeLog } from "@/lib/storage";
import { supabase } from "@/lib/supabase";

/**
 * Practice log sync (tables practice_time and practice_notes in supabase/setup.sql).
 *
 * Each device stores only the time it counted itself, one row per device and day, so two
 * devices never overwrite each other; totals are the sum. Notes are one per day, newest wins.
 */

const DEVICE_KEY = "practice-device-id";

/** A random id for this install, so its practice time is kept apart from other devices'. */
export function practiceDeviceId() {
  let id = kvStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = newId();
    kvStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

export type RemoteNote = { note: string; at: number };

export type PracticeSyncResult = {
  /** Seconds counted on other devices, by day, with the seconds per score. */
  others: Record<string, { seconds: number; scores?: Record<string, number> }>;
  /** Notes that are newer on the server than here. */
  notes: Record<string, RemoteNote>;
};

function roundScores(scores?: Record<string, number>) {
  if (!scores) return {};
  const out: Record<string, number> = {};
  for (const [id, n] of Object.entries(scores)) if (n >= 1) out[id] = Math.round(n);
  return out;
}

/** Seconds already sent for each day, so unchanged days aren't sent again. */
const sent = new Map<string, number>();
let sentFor = "";

export async function syncPractice(
  userId: string,
  log: PracticeLog,
): Promise<PracticeSyncResult | null> {
  if (!supabase) return null;
  const device = practiceDeviceId();
  if (sentFor !== userId) {
    sent.clear();
    sentFor = userId;
  }
  const now = Date.now();

  const timeRows = Object.entries(log)
    .filter(([day, entry]) => entry.seconds > 0 && sent.get(day) !== entry.seconds)
    .map(([day, entry]) => ({
      user_id: userId,
      device_id: device,
      day,
      seconds: Math.round(entry.seconds),
      scores: roundScores(entry.scores),
      updated_at: now,
    }));
  if (timeRows.length) {
    let { error } = await supabase.from("practice_time").upsert(timeRows);
    // Databases set up before per-piece time (no "scores" column) still get the totals.
    if (error && /scores/.test(error.message)) {
      ({ error } = await supabase
        .from("practice_time")
        .upsert(timeRows.map(({ scores: _scores, ...row }) => row)));
    }
    if (error) throw new Error(error.message);
    for (const row of timeRows) sent.set(row.day, row.seconds);
  }

  let time: { data: unknown[] | null; error: { message: string } | null } = await supabase
    .from("practice_time")
    .select("day, seconds, scores")
    .neq("device_id", device);
  if (time.error && /scores/.test(time.error.message)) {
    time = await supabase
      .from("practice_time")
      .select("day, seconds")
      .neq("device_id", device);
  }
  if (time.error) throw new Error(time.error.message);
  const others: PracticeSyncResult["others"] = {};
  for (const row of (time.data ?? []) as {
    day: string;
    seconds: number;
    scores?: Record<string, number> | null;
  }[]) {
    const day = (others[row.day] ??= { seconds: 0 });
    day.seconds += row.seconds;
    for (const [id, n] of Object.entries(row.scores ?? {})) {
      day.scores = { ...day.scores, [id]: (day.scores?.[id] ?? 0) + n };
    }
  }

  const { data: noteRows, error: noteError } = await supabase
    .from("practice_notes")
    .select("day, note, updated_at");
  if (noteError) throw new Error(noteError.message);
  const remote = new Map(
    ((noteRows ?? []) as { day: string; note: string; updated_at: number }[]).map(
      (row) => [row.day, row],
    ),
  );

  const notes: Record<string, RemoteNote> = {};
  const push: { user_id: string; day: string; note: string; updated_at: number }[] = [];
  for (const [day, entry] of Object.entries(log)) {
    const there = remote.get(day);
    const at = entry.noteAt ?? 0;
    if (there ? at > there.updated_at : !!entry.note) {
      push.push({ user_id: userId, day, note: entry.note ?? "", updated_at: at || now });
    }
  }
  for (const [day, row] of remote) {
    const at = log[day]?.noteAt ?? 0;
    if (row.updated_at > at && (row.note || log[day]?.note)) {
      notes[day] = { note: row.note, at: row.updated_at };
    }
  }
  if (push.length) {
    const { error } = await supabase.from("practice_notes").upsert(push);
    if (error) throw new Error(error.message);
  }

  return { others, notes };
}
