import type { Session } from "@supabase/supabase-js";
import { createContext, type ReactNode, use, useEffect, useEffectEvent, useRef, useState } from "react";
import { AppState } from "react-native";

import { useLibrary } from "@/lib/library-context";
import { supabase } from "@/lib/supabase";
import { runSync, type SyncResult } from "@/lib/sync";

type SyncStatus =
  | { state: "idle"; lastSyncedAt?: number; lastResult?: SyncResult }
  | { state: "syncing"; lastSyncedAt?: number }
  | { state: "error"; message: string; lastSyncedAt?: number };

type SyncContextValue = {
  /** False when no Supabase URL/key is configured (see SYNC_SETUP.md). */
  configured: boolean;
  email: string | null;
  status: SyncStatus;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<{ needsConfirmation: boolean }>;
  signOut: () => Promise<void>;
  syncNow: () => Promise<void>;
};

const SyncContext = createContext<SyncContextValue | null>(null);

/** Wait this long after the last local change before syncing it. */
const CHANGE_DEBOUNCE_MS = 4000;

export function SyncProvider({ children }: { children: ReactNode }) {
  const library = useLibrary();
  const [session, setSession] = useState<Session | null>(null);
  const [status, setStatus] = useState<SyncStatus>({ state: "idle" });
  const running = useRef<Promise<void> | null>(null);
  const again = useRef(false);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    // Supabase recommends refreshing tokens only while the app is in the foreground.
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") supabase?.auth.startAutoRefresh();
      else supabase?.auth.stopAutoRefresh();
    });
    supabase.auth.startAutoRefresh();
    return () => {
      data.subscription.unsubscribe();
      sub.remove();
    };
  }, []);

  const syncNow = async () => {
    const userId = session?.user.id;
    if (!supabase || !userId || !library.loaded) return;
    if (running.current) {
      // A sync is in progress: run once more afterwards to pick up newer changes.
      again.current = true;
      return running.current;
    }
    const lastSyncedAt = status.lastSyncedAt;
    setStatus({ state: "syncing", lastSyncedAt });
    running.current = (async () => {
      try {
        do {
          again.current = false;
          const result = await runSync(library.sync, userId);
          setStatus({ state: "idle", lastSyncedAt: Date.now(), lastResult: result });
        } while (again.current);
      } catch (error) {
        setStatus({ state: "error", message: error instanceof Error ? error.message : String(error), lastSyncedAt });
      } finally {
        running.current = null;
      }
    })();
    return running.current;
  };

  const autoSync = useEffectEvent(() => {
    syncNow();
  });

  const signedInUser = session?.user.id;

  // Sync on sign-in / app start, and whenever the app returns to the foreground.
  useEffect(() => {
    if (!signedInUser || !library.loaded) return;
    autoSync();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") autoSync();
    });
    return () => sub.remove();
  }, [signedInUser, library.loaded]);

  // Sync shortly after changes made on this device.
  useEffect(() => {
    if (!signedInUser || library.localRevision === 0) return;
    const timer = setTimeout(autoSync, CHANGE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [library.localRevision, signedInUser]);

  const value: SyncContextValue = {
    configured: supabase !== null,
    email: session?.user.email ?? null,
    status,
    signIn: async (email, password) => {
      if (!supabase) return;
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
    },
    signUp: async (email, password) => {
      if (!supabase) return { needsConfirmation: false };
      const { data, error } = await supabase.auth.signUp({ email, password });
      if (error) throw error;
      return { needsConfirmation: !data.session };
    },
    signOut: async () => {
      await supabase?.auth.signOut();
      setStatus({ state: "idle" });
    },
    syncNow,
  };

  return <SyncContext value={value}>{children}</SyncContext>;
}

export function useSync() {
  const value = use(SyncContext);
  if (!value) throw new Error("useSync must be used inside <SyncProvider>");
  return value;
}
