import type { Session } from "@supabase/supabase-js";
import {
  createContext,
  type ReactNode,
  use,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { Alert, AppState } from "react-native";

import { claimAccount, releaseAccount } from "@/lib/account";
import { useLibrary } from "@/lib/library-context";
import { SCORES_BUCKET, supabase } from "@/lib/supabase";
import {
  type LargeScore,
  runSync,
  SyncCancelled,
  type SyncProgress,
  type SyncResult,
} from "@/lib/sync";

type SyncStatus =
  | { state: "idle"; lastSyncedAt?: number; lastResult?: SyncResult }
  | {
      state: "syncing";
      /** Started by the user (Sync Now): show the progress bar. Automatic syncs only show a small icon. */
      manual: boolean;
      lastSyncedAt?: number;
      lastResult?: SyncResult;
      progress?: SyncProgress;
    }
  | { state: "error"; message: string; lastSyncedAt?: number };

type SyncContextValue = {
  /** False when no Supabase URL/key is configured (see SYNC_SETUP.md). */
  configured: boolean;
  email: string | null;
  status: SyncStatus;
  /** `captchaToken`: the solved CAPTCHA, when the app asks for one (see lib/captcha.ts). */
  signIn: (email: string, password: string, captchaToken?: string) => Promise<void>;
  signUp: (
    email: string,
    password: string,
    captchaToken?: string,
  ) => Promise<{ needsConfirmation: boolean }>;
  signOut: () => Promise<void>;
  /** Emails a 6-digit code for choosing a new password. */
  requestPasswordReset: (email: string, captchaToken?: string) => Promise<void>;
  /** Checks the emailed code and sets the new password (which also signs in). */
  resetPassword: (email: string, code: string, newPassword: string) => Promise<void>;
  /** Deletes the account, everything stored for it on the server, and signs out. Local scores stay. */
  deleteAccount: () => Promise<void>;
  /**
   * Sync now. `ask` asks again about large files even if the user already answered this session;
   * `manual` marks a sync the user started, which shows a progress bar.
   */
  syncNow: (options?: { ask?: boolean; manual?: boolean }) => Promise<void>;
};

type LargeChoice = "compress" | "skip" | "cancel";

const formatSize = (bytes: number) =>
  `${(bytes / (1024 * 1024)).toFixed(bytes >= 100 * 1024 * 1024 ? 0 : 1)} MB`;

/** Asks what to do with scores over the upload limit: A compress and sync all, B sync only the rest, C cancel. */
function askAboutLargeFiles(scores: LargeScore[]) {
  return new Promise<LargeChoice>((resolve) => {
    const list = scores
      .map((s) => `• ${s.title} (${formatSize(s.size)})`)
      .join("\n");
    Alert.alert(
      scores.length === 1
        ? "A score is too large to sync"
        : `${scores.length} scores are too large to sync`,
      `${list}\n\n` +
        `${scores.length === 1 ? "It needs" : "They need"} compressing to fit your upload limit, which can take a few minutes. ` +
        "The copies on this device are not changed.",
      [
        { text: "Compress and Sync All", onPress: () => resolve("compress") },
        { text: "Sync Only Smaller Files", onPress: () => resolve("skip") },
        { text: "Cancel", style: "cancel", onPress: () => resolve("cancel") },
      ],
      { cancelable: true, onDismiss: () => resolve("cancel") },
    );
  });
}

const SyncContext = createContext<SyncContextValue | null>(null);

/** Wait this long after the last local change before syncing it. */
const CHANGE_DEBOUNCE_MS = 4000;
/** While the app is open, sync this often to pick up changes from other devices. */
const AUTO_SYNC_INTERVAL_MS = 30_000;

export function SyncProvider({ children }: { children: ReactNode }) {
  const library = useLibrary();
  const [session, setSession] = useState<Session | null>(null);
  const [status, setStatus] = useState<SyncStatus>({ state: "idle" });
  const running = useRef<Promise<void> | null>(null);
  const again = useRef(false);
  /** Whether the sync in progress (or the next one) was asked for by the user. */
  const manualRun = useRef(false);
  /** True while the account is being deleted, so no sync uploads anything again. */
  const deleting = useRef(false);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, next) =>
      setSession(next),
    );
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

  /** Scores the user was already told about in this session, so automatic syncs don't repeat the alert. */
  const warned = useRef(new Set<string>());
  const warnAboutUnsyncable = (titles: string[]) => {
    const fresh = titles.filter((title) => !warned.current.has(title));
    if (!fresh.length) return;
    for (const title of fresh) warned.current.add(title);
    Alert.alert(
      fresh.length === 1 ? "A score can’t sync" : "Some scores can’t sync",
      `${fresh.map((title) => `• ${title}`).join("\n")}\n\n` +
        `${fresh.length === 1 ? "This file is" : "These files are"} still over your Supabase upload size limit after compressing, so ${fresh.length === 1 ? "it stays" : "they stay"} on this device only. ` +
        "Raise the limit in Supabase (Storage → Settings), then tap Sync Now in Settings.",
    );
  };

  const warnAboutFailed = (titles: string[]) => {
    const fresh = titles.filter((title) => !warned.current.has(`failed:${title}`));
    if (!fresh.length) return;
    for (const title of fresh) warned.current.add(`failed:${title}`);
    Alert.alert(
      fresh.length === 1 ? "A score couldn’t sync" : "Some scores couldn’t sync",
      `${fresh.map((title) => `• ${title}`).join("\n")}\n\n` +
        "Their files are missing on this device or on the server, or couldn’t be downloaded or compressed. The rest of your library synced; this will be tried again on the next sync.",
    );
  };

  /**
   * Answers about large scores in this session, so automatic syncs don't ask again.
   * Cancel counts as skip for later automatic syncs; Sync Now asks again.
   */
  const largeChoices = useRef(new Map<string, LargeChoice>());
  const decideLargeFiles = async (scores: LargeScore[]) => {
    const unanswered = scores.filter((s) => !largeChoices.current.has(s.id));
    if (unanswered.length) {
      const choice = await askAboutLargeFiles(unanswered);
      for (const s of unanswered) largeChoices.current.set(s.id, choice);
      if (choice === "cancel") return "cancel" as const;
    }
    return new Set(
      scores
        .filter((s) => largeChoices.current.get(s.id) === "compress")
        .map((s) => s.id),
    );
  };

  const syncNow = async ({
    ask = false,
    manual = false,
  }: { ask?: boolean; manual?: boolean } = {}) => {
    const userId = session?.user.id;
    if (!supabase || !userId || !library.loaded || deleting.current) return;
    if (ask) largeChoices.current.clear();
    if (running.current) {
      // A sync is in progress: run once more afterwards to pick up newer changes.
      again.current = true;
      if (manual && !manualRun.current) {
        // The user asked: show the progress of the sync already running.
        manualRun.current = true;
        setStatus((current) =>
          current.state === "syncing" ? { ...current, manual: true } : current,
        );
      }
      return running.current;
    }
    manualRun.current = manual;
    const previous = status;
    const lastSyncedAt = status.lastSyncedAt;
    const lastResult = status.state === "error" ? undefined : status.lastResult;
    setStatus({ state: "syncing", manual, lastSyncedAt, lastResult });
    running.current = (async () => {
      try {
        do {
          again.current = false;
          const result = await runSync(library.sync, userId, {
            decideLargeFiles,
            onProgress: (progress) =>
              setStatus({
                state: "syncing",
                manual: manualRun.current,
                lastSyncedAt,
                lastResult,
                progress,
              }),
          });
          setStatus({
            state: "idle",
            lastSyncedAt: Date.now(),
            lastResult: result,
          });
          warnAboutUnsyncable(result.tooLarge);
          warnAboutFailed(result.failed);
        } while (again.current);
      } catch (error) {
        if (error instanceof SyncCancelled) {
          // Nothing changed: back to how it was before.
          setStatus(
            previous.state === "syncing"
              ? { state: "idle", lastSyncedAt }
              : previous,
          );
          return;
        }
        setStatus({
          state: "error",
          message: error instanceof Error ? error.message : String(error),
          lastSyncedAt,
        });
      } finally {
        running.current = null;
        manualRun.current = false;
      }
    })();
    return running.current;
  };

  const autoSync = useEffectEvent(() => {
    syncNow();
  });

  const claim = useEffectEvent((userId: string) => {
    if (claimAccount(userId)) library.clearAccountData();
  });

  const signedInUser = session?.user.id;

  // Sync on sign-in / app start, and whenever the app returns to the foreground.
  useEffect(() => {
    if (!signedInUser || !library.loaded) return;
    // A different account than the one this device's data belongs to: remove that data first.
    claim(signedInUser);
    autoSync();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") autoSync();
    });
    return () => sub.remove();
  }, [signedInUser, library.loaded]);

  // Every 30 seconds while the app is open, to pick up scores added on other devices.
  useEffect(() => {
    if (!signedInUser || !library.loaded) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    const startTimer = () => {
      if (!timer) timer = setInterval(autoSync, AUTO_SYNC_INTERVAL_MS);
    };
    const stopTimer = () => {
      if (timer) clearInterval(timer);
      timer = null;
    };
    if (AppState.currentState === "active") startTimer();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") startTimer();
      else stopTimer();
    });
    return () => {
      stopTimer();
      sub.remove();
    };
  }, [signedInUser, library.loaded]);

  // Sync as soon as another device (or the upload page) adds or changes a score or setlist.
  // Needs Realtime turned on for the tables (see supabase/setup.sql); the 30-second sync
  // covers it otherwise.
  useEffect(() => {
    if (!supabase || !signedInUser || !library.loaded) return;
    let debounce: ReturnType<typeof setTimeout> | null = null;
    const changed = () => {
      // Changes this device just pushed echo back too; the sync after them finds nothing new.
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(autoSync, 1500);
    };
    const channel = supabase
      .channel(`library-${signedInUser}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "scores",
          filter: `user_id=eq.${signedInUser}`,
        },
        changed,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "setlists",
          filter: `user_id=eq.${signedInUser}`,
        },
        changed,
      )
      .subscribe();
    return () => {
      if (debounce) clearTimeout(debounce);
      supabase?.removeChannel(channel);
    };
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
    signIn: async (email, password, captchaToken) => {
      if (!supabase) return;
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
        options: { captchaToken },
      });
      if (error) throw error;
    },
    signUp: async (email, password, captchaToken) => {
      if (!supabase) return { needsConfirmation: false };
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { captchaToken },
      });
      if (error) throw error;
      return { needsConfirmation: !data.session };
    },
    signOut: async () => {
      await supabase?.auth.signOut();
      setStatus({ state: "idle" });
    },
    requestPasswordReset: async (email, captchaToken) => {
      if (!supabase) return;
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { captchaToken });
      if (error) throw error;
    },
    resetPassword: async (email, code, newPassword) => {
      if (!supabase) return;
      const verified = await supabase.auth.verifyOtp({
        email: email.trim(),
        token: code.replace(/\s+/g, ""),
        type: "recovery",
      });
      if (verified.error) throw verified.error;
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
    },
    deleteAccount: async () => {
      const userId = session?.user.id;
      if (!supabase || !userId) return;
      deleting.current = true;
      try {
        // Let a running sync finish first, so it can't upload files after they are removed.
        await running.current?.catch(() => {});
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
        // The scores on this device stay; they just aren't tied to an account any more.
        releaseAccount();
        await supabase.auth.signOut({ scope: "local" }).catch(() => {});
        setStatus({ state: "idle" });
      } finally {
        deleting.current = false;
      }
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
