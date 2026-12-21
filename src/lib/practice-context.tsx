import {
  createContext,
  type ReactNode,
  use,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppState, Platform } from "react-native";

import { accountClaimed, subscribeAccount } from "@/lib/account";
import { syncPractice } from "@/lib/practice-sync";
import {
  dateKey,
  loadPracticeLog,
  type PracticeDay,
  type PracticeLog,
  savePracticeLog,
} from "@/lib/storage";
import { supabase } from "@/lib/supabase";

type PracticeContextValue = {
  loaded: boolean;
  log: PracticeLog;
  setNote: (date: string, note: string) => void;
  /** The score open in the reader (or null), so time is also counted per piece. */
  setActiveScore: (scoreId: string | null) => void;
  /** Adds days from a backup: a day takes the backup's time when it's longer. */
  mergeLog: (log: PracticeLog) => void;
};

/** Adds seconds to a day's total and to the open score's. */
function addTime(day: PracticeDay | undefined, seconds: number, scoreId: string | null): PracticeDay {
  const scores = { ...day?.scores };
  if (scoreId) scores[scoreId] = (scores[scoreId] ?? 0) + seconds;
  return {
    ...day,
    seconds: (day?.seconds ?? 0) + seconds,
    ...(Object.keys(scores).length ? { scores } : {}),
  };
}

/** Adds up two sets of per-score seconds. */
function sumScores(a?: Record<string, number>, b?: Record<string, number>) {
  if (!a) return b;
  if (!b) return a;
  const out = { ...a };
  for (const [id, n] of Object.entries(b)) out[id] = (out[id] ?? 0) + n;
  return out;
}

const PracticeContext = createContext<PracticeContextValue | null>(null);

/** How often open time is added to today's total while the app is in use. */
const TICK_MS = 15_000;
/** How often the log is synced while signed in. */
const SYNC_MS = 120_000;

/**
 * Practice log: counts how long the app is open (in the foreground) each day, and keeps a note
 * per day. Saved on this device, and synced when signed in: `log` then includes the time counted
 * on the user's other devices.
 */
export function PracticeProvider({ children }: { children: ReactNode }) {
  const [log, setLog] = useState<PracticeLog>({});
  /** Seconds counted on other devices, by day (from the last sync). */
  const [others, setOthers] = useState<
    Record<string, { seconds: number; scores?: Record<string, number> }>
  >({});
  /** The score open in the reader. */
  const activeScore = useRef<string | null>(null);
  /** Counts the time so far (to the score that was open) before the open score changes. */
  const flushElapsed = useRef<() => void>(() => {});
  const [userId, setUserId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const latest = useRef<PracticeLog>({});
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Nothing is written until the saved log has been read, so it can't be overwritten. */
  const fileRead = useRef(false);

  const update = (fn: (log: PracticeLog) => PracticeLog) => {
    latest.current = fn(latest.current);
    setLog(latest.current);
    if (!fileRead.current) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      savePracticeLog(latest.current).catch((error) =>
        console.warn("Saving practice log failed", error),
      );
    }, 1000);
  };
  const updateRef = useRef(update);
  useEffect(() => {
    updateRef.current = update;
  });

  useEffect(() => {
    let cancelled = false;
    loadPracticeLog().then((saved) => {
      if (cancelled) return;
      // Keep any time counted before the file finished loading.
      const merged = { ...saved };
      for (const [date, day] of Object.entries(latest.current)) {
        merged[date] = {
          ...merged[date],
          seconds: (merged[date]?.seconds ?? 0) + day.seconds,
          scores: sumScores(merged[date]?.scores, day.scores),
        };
      }
      fileRead.current = true;
      updateRef.current(() => merged);
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Count time while the app is in the foreground.
  useEffect(() => {
    let since: number | null =
      AppState.currentState === "active" ? Date.now() : null;
    const addElapsed = () => {
      if (since === null) return;
      const now = Date.now();
      const seconds = Math.round((now - since) / 1000);
      since = now;
      if (seconds <= 0) return;
      const today = dateKey(new Date(now));
      const scoreId = activeScore.current;
      updateRef.current((current) => ({
        ...current,
        [today]: addTime(current[today], seconds, scoreId),
      }));
    };
    flushElapsed.current = addElapsed;
    const timer = setInterval(addElapsed, TICK_MS);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        since = Date.now();
      } else {
        addElapsed();
        since = null;
      }
    });
    return () => {
      addElapsed();
      clearInterval(timer);
      sub.remove();
    };
  }, []);

  // Who is signed in, for syncing.
  useEffect(() => {
    if (!supabase) return;
    supabase.auth
      .getSession()
      .then(({ data }) => setUserId(data.session?.user.id ?? null));
    const { data } = supabase.auth.onAuthStateChange((_event, session) =>
      setUserId(session?.user.id ?? null),
    );
    return () => data.subscription.unsubscribe();
  }, []);

  // A different account signed in: the previous account's time and notes were removed from this
  // device, so start from nothing. Any account being claimed lets the sync below start.
  const [accountTick, setAccountTick] = useState(0);
  useEffect(
    () =>
      subscribeAccount((switched) => {
        if (switched) {
          if (saveTimer.current) clearTimeout(saveTimer.current);
          latest.current = {};
          setLog({});
          setOthers({});
        }
        setAccountTick((n) => n + 1);
      }),
    [],
  );

  // Sync when signed in: at the start, every couple of minutes, and when the app goes to or
  // comes back from the background. Errors (e.g. the tables aren't set up yet) are ignored.
  useEffect(() => {
    // Not from the website: time spent there isn't practice on a device.
    if (!userId || !loaded || Platform.OS === "web") return;
    let busy = false;
    let stopped = false;
    const run = async () => {
      // Never send this device's time to an account the data hasn't been checked against yet.
      if (busy || stopped || !accountClaimed(userId)) return;
      busy = true;
      try {
        const result = await syncPractice(userId, latest.current);
        if (!result || stopped) return;
        setOthers(result.others);
        const incoming = Object.entries(result.notes);
        if (incoming.length) {
          updateRef.current((current) => {
            const next = { ...current };
            for (const [date, remote] of incoming) {
              next[date] = {
                ...current[date],
                seconds: current[date]?.seconds ?? 0,
                note: remote.note || undefined,
                noteAt: remote.at,
              };
            }
            return next;
          });
        }
      } catch (error) {
        console.warn("Practice log sync failed", error);
      } finally {
        busy = false;
      }
    };
    void run();
    const timer = setInterval(run, SYNC_MS);
    const sub = AppState.addEventListener("change", () => void run());
    return () => {
      stopped = true;
      clearInterval(timer);
      sub.remove();
    };
  }, [userId, loaded, accountTick]);

  const shown = useMemo(() => {
    if (!userId) return log;
    const merged: PracticeLog = { ...log };
    for (const [date, other] of Object.entries(others)) {
      merged[date] = {
        ...merged[date],
        seconds: (merged[date]?.seconds ?? 0) + other.seconds,
        scores: sumScores(merged[date]?.scores, other.scores),
      };
    }
    return merged;
  }, [log, others, userId]);

  const value = useMemo<PracticeContextValue>(
    () => ({
      loaded,
      log: shown,
      setNote: (date, note) =>
        updateRef.current((current) => ({
          ...current,
          [date]: {
            ...current[date],
            seconds: current[date]?.seconds ?? 0,
            note: note || undefined,
            noteAt: Date.now(),
          },
        })),
      mergeLog: (incoming) =>
        updateRef.current((current) => {
          const next = { ...current };
          for (const [date, day] of Object.entries(incoming)) {
            const here = current[date];
            next[date] = {
              ...(day.seconds > (here?.seconds ?? 0) ? day : here),
              seconds: Math.max(day.seconds, here?.seconds ?? 0),
              ...(here?.note || day.note
                ? { note: here?.note || day.note, noteAt: here?.note ? here.noteAt : day.noteAt }
                : {}),
            };
          }
          return next;
        }),
      setActiveScore: (scoreId) => {
        if (activeScore.current === scoreId) return;
        flushElapsed.current();
        activeScore.current = scoreId;
      },
    }),
    [loaded, shown],
  );

  return <PracticeContext value={value}>{children}</PracticeContext>;
}

export function usePractice() {
  const value = use(PracticeContext);
  if (!value)
    throw new Error("usePractice must be used inside <PracticeProvider>");
  return value;
}

/** "45m", "1h 5m", or "under 1m". */
export function formatDuration(seconds: number) {
  if (seconds < 60) return seconds > 0 ? "under 1m" : "0m";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return minutes % 60 ? `${hours}h ${minutes % 60}m` : `${hours}h`;
}
