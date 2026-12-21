import { createClient } from "@supabase/supabase-js";

import { kvStorage } from "@/lib/kv-storage";

/**
 * Supabase connection for sync. Set these in `.env.local` (see SYNC_SETUP.md):
 *   EXPO_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
 *   EXPO_PUBLIC_SUPABASE_KEY=sb_publishable_...   (the publishable / anon key, never the secret one)
 */
/**
 * Tidies a pasted value: build services keep stray spaces and line breaks, and iOS silently
 * drops a header that contains one, so Supabase would see no key at all. Also removes quotes
 * and a whole "NAME=" prefix pasted by mistake.
 */
function clean(value: string | undefined) {
  const tidy = (value ?? "")
    .replace(/\s+/g, "")
    .replace(/^EXPO_PUBLIC_SUPABASE_(URL|KEY)=/, "")
    .replace(/^["']+|["']+$/g, "");
  return tidy || undefined;
}

const url = clean(process.env.EXPO_PUBLIC_SUPABASE_URL)?.replace(/\/+$/, "");
const key = clean(process.env.EXPO_PUBLIC_SUPABASE_KEY);

export const supabase =
  url && key
    ? createClient(url, key, {
        auth: {
          storage: kvStorage,
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: false,
        },
      })
    : null;

export const SCORES_BUCKET = "scores";
