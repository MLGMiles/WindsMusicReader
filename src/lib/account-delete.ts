import { SCORES_BUCKET, supabase } from "@/lib/supabase";

/**
 * Deletes the signed-in user's account: first their PDFs through the Storage API (deleting the
 * database rows would leave the files behind), then the account itself with the server function
 * delete_my_account (supabase/setup.sql), which removes every row that belongs to it.
 */
export async function removeAccountFromServer(userId: string) {
  if (!supabase) return;
  const bucket = supabase.storage.from(SCORES_BUCKET);
  for (let guard = 0; guard < 1000; guard++) {
    const { data, error } = await bucket.list(userId, { limit: 100 });
    if (error) throw new Error(error.message);
    if (!data?.length) break;
    const removed = await bucket.remove(data.map((file) => `${userId}/${file.name}`));
    if (removed.error) throw new Error(removed.error.message);
  }
  const { error } = await supabase.rpc("delete_my_account");
  if (error)
    throw new Error(
      /delete_my_account|function|schema cache/i.test(error.message)
        ? "Deleting accounts isn’t set up on the server yet. Run the newest supabase/setup.sql in Supabase → SQL Editor."
        : error.message,
    );
}
