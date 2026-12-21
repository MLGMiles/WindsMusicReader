import { moveItem, parseTags } from "@/lib/list-utils";
import { newId } from "@/lib/storage";
import { SCORES_BUCKET, supabase } from "@/lib/supabase";

/**
 * What the website changes on the server, written the way the app's sync writes it (the newer
 * time wins, deletions leave a "deleted" row), so the iPhone and iPad pick the changes up on
 * their next sync. Web only.
 */

export { moveItem, parseTags };

export type ScoreMeta = { composer?: string; tags?: string[]; at?: number; titleAt?: number };

export type ScoreDetails = { title: string; composer: string; tags: string[] };

export type WebSetlist = {
  id: string;
  name: string;
  created_at: number;
  score_ids: string[];
  updated_at: number;
};

function client() {
  if (!supabase) throw new Error("Sync isn’t set up.");
  return supabase;
}

/**
 * Saves a score's title, composer and tags. A new title gets its own rename time so a page turn
 * on another device can't undo it. Returns the values to show.
 */
export async function saveScoreDetails(
  score: { id: string; title: string; meta?: ScoreMeta | null },
  details: ScoreDetails,
) {
  const title = details.title.trim();
  if (!title) throw new Error("A score needs a title.");
  const composer = details.composer.trim();
  const tags = details.tags;
  const now = Date.now();
  const old = score.meta ?? {};
  const metaChanged =
    (old.composer ?? "") !== composer || (old.tags ?? []).join("\n") !== tags.join("\n");
  const titleAt = title !== score.title ? now : old.titleAt;
  const meta: ScoreMeta = {
    ...(composer ? { composer } : {}),
    ...(tags.length ? { tags } : {}),
    at: metaChanged ? now : (old.at ?? 0),
    ...(titleAt ? { titleAt } : {}),
  };
  const supabase = client();
  let result = await supabase
    .from("scores")
    .update({ title, updated_at: now, meta })
    .eq("id", score.id);
  // A database set up before composers and tags has no meta column: save the title only.
  if (result.error && /meta/.test(result.error.message))
    result = await supabase.from("scores").update({ title, updated_at: now }).eq("id", score.id);
  if (result.error) throw new Error(result.error.message);
  return { title, meta, updated_at: now };
}

/** Deletes a score everywhere: a deleted row for the devices, and its PDF from storage. */
export async function deleteScoreOnServer(userId: string, id: string) {
  const supabase = client();
  const { error } = await supabase
    .from("scores")
    .update({ deleted: true, updated_at: Date.now(), annotations: null })
    .eq("id", id);
  if (error) throw new Error(error.message);
  // Best effort: a leftover file only costs storage space.
  await supabase.storage.from(SCORES_BUCKET).remove([`${userId}/${id}.pdf`]);
}

/** Remembers the page the reader is on, so the devices open the score there too. */
export async function saveReadingPage(id: string, page: number) {
  const { error } = await client()
    .from("scores")
    .update({ last_page: Math.max(0, Math.round(page)), updated_at: Date.now() })
    .eq("id", id);
  if (error) throw new Error(error.message);
}

const SETLIST_COLUMNS = "id,name,created_at,score_ids,updated_at";

export async function loadSetlists(): Promise<WebSetlist[]> {
  const { data, error } = await client()
    .from("setlists")
    .select(SETLIST_COLUMNS)
    .eq("deleted", false);
  if (error) throw new Error(error.message);
  return ((data ?? []) as WebSetlist[]).map((s) => ({
    ...s,
    score_ids: Array.isArray(s.score_ids) ? s.score_ids : [],
  }));
}

export async function createSetlist(userId: string, name: string): Promise<WebSetlist> {
  const title = name.trim();
  if (!title) throw new Error("Give the setlist a name.");
  const now = Date.now();
  const row = {
    user_id: userId,
    id: newId(),
    name: title,
    created_at: now,
    score_ids: [] as string[],
    updated_at: now,
    deleted: false,
  };
  const { error } = await client().from("setlists").insert(row);
  if (error) throw new Error(error.message);
  return { id: row.id, name: row.name, created_at: now, score_ids: [], updated_at: now };
}

export async function saveSetlist(
  id: string,
  patch: { name?: string; score_ids?: string[] },
): Promise<number> {
  const now = Date.now();
  const { error } = await client()
    .from("setlists")
    .update({ ...patch, updated_at: now })
    .eq("id", id);
  if (error) throw new Error(error.message);
  return now;
}

export async function deleteSetlistOnServer(id: string) {
  const { error } = await client()
    .from("setlists")
    .update({ deleted: true, updated_at: Date.now(), score_ids: [] })
    .eq("id", id);
  if (error) throw new Error(error.message);
}
