import { createClient } from "@supabase/supabase-js";

import { kvStorage } from "@/lib/kv-storage";

/**
 * Supabase connection for sync. Set these in `.env.local` (see SYNC_SETUP.md):
 *   EXPO_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
 *   EXPO_PUBLIC_SUPABASE_KEY=sb_publishable_...   (the publishable / anon key, never the secret one)
 */
const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_KEY;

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
