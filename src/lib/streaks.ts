/** Practice streaks. Pure (no imports) so it can be unit tested and used by the website too. */

export type StreakDays = Record<string, { seconds: number } | undefined>;

function pad(n: number) {
  return String(n).padStart(2, "0");
}

/** "2026-12-20" for a date, in local time (the same format the practice log uses). */
function keyOf(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The day before a "YYYY-MM-DD" key. Uses noon so daylight-saving shifts can't skip a day. */
function previousKey(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  return keyOf(new Date(y, m - 1, d - 1, 12));
}

export type Streaks = {
  /** Consecutive days up to today (or up to yesterday if you haven't practiced yet today). */
  current: number;
  /** The longest run of consecutive days ever logged. */
  longest: number;
  /** True when today already counts toward the current streak. */
  today: boolean;
};

/**
 * A day counts when at least `minSeconds` were logged (any practice by default, or pass the
 * daily goal to count only days that reached it). The streak isn't lost until a whole day is missed.
 */
export function computeStreaks(
  log: StreakDays,
  today: Date,
  minSeconds = 1,
): Streaks {
  const counts = (key: string) => (log[key]?.seconds ?? 0) >= minSeconds;
  const todayKey = keyOf(today);
  const todayCounts = counts(todayKey);

  let current = 0;
  let key = todayCounts ? todayKey : previousKey(todayKey);
  while (counts(key)) {
    current++;
    key = previousKey(key);
  }

  const keys = Object.keys(log).filter(counts).sort();
  let longest = 0;
  let run = 0;
  let last: string | null = null;
  for (const k of keys) {
    run = last !== null && previousKey(k) === last ? run + 1 : 1;
    if (run > longest) longest = run;
    last = k;
  }
  return { current, longest, today: todayCounts };
}

/** "3 days" / "1 day". */
export function dayCount(n: number) {
  return `${n} ${n === 1 ? "day" : "days"}`;
}
