import {
  createContext,
  type ReactNode,
  use,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppState } from "react-native";

import {
  dateKey,
  loadPracticeLog,
  type PracticeLog,
  savePracticeLog,
} from "@/lib/storage";

type PracticeContextValue = {
  loaded: boolean;
  log: PracticeLog;
  setNote: (date: string, note: string) => void;
};

const PracticeContext = createContext<PracticeContextValue | null>(null);

/** How often open time is added to today's total while the app is in use. */
const TICK_MS = 15_000;

/**
 * Practice log: counts how long the app is open (in the foreground) each day, and keeps a note
 * per day. Saved on this device.
 */
export function PracticeProvider({ children }: { children: ReactNode }) {
  const [log, setLog] = useState<PracticeLog>({});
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
      updateRef.current((current) => ({
        ...current,
        [today]: {
          ...current[today],
          seconds: (current[today]?.seconds ?? 0) + seconds,
        },
      }));
    };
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

  const value = useMemo<PracticeContextValue>(
    () => ({
      loaded,
      log,
      setNote: (date, note) =>
        updateRef.current((current) => ({
          ...current,
          [date]: {
            seconds: current[date]?.seconds ?? 0,
            note: note || undefined,
          },
        })),
    }),
    [loaded, log],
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
