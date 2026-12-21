import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { webStyles } from "@/components/web/account";
import { dayColor, dayTextColor } from "@/lib/practice-colors";
import { formatDuration } from "@/lib/practice-context";
import { computeStreaks, dayCount } from "@/lib/streaks";
import { dateKey } from "@/lib/storage";
import { supabase } from "@/lib/supabase";

/**
 * The computer website's Practice Log tab: the same month calendar as the app, with the time
 * from all your devices added up, the daily goal colors and your notes. Web only.
 */

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

type Days = Record<
  string,
  { seconds: number; note?: string; scores?: Record<string, number> }
>;

const NOT_SET_UP =
  "The practice log isn’t on the server yet. Run the newest supabase/setup.sql in Supabase → SQL Editor, then open the app on each device while signed in so it can send its practice time.";

export function PracticeView({ userId }: { userId: string }) {
  const [days, setDays] = useState<Days | null>(null);
  const [titles, setTitles] = useState<Record<string, string>>({});
  const [goalMinutes, setGoalMinutes] = useState(30);
  const [colorBlind, setColorBlind] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const today = new Date();
  const [month, setMonth] = useState({
    year: today.getFullYear(),
    month: today.getMonth(),
  });
  const [selected, setSelected] = useState<string>(dateKey(today));

  useEffect(() => {
    let cancelled = false;
    const loadTime = async () => {
      const withScores: { data: unknown[] | null; error: { message: string } | null } =
        await supabase!.from("practice_time").select("day, seconds, scores");
      if (withScores.error && /scores/.test(withScores.error.message))
        return supabase!.from("practice_time").select("day, seconds");
      return withScores;
    };
    Promise.all([
      loadTime(),
      supabase!.from("practice_notes").select("day, note"),
      supabase!.from("user_settings").select("settings").maybeSingle(),
      supabase!.from("scores").select("id, title"),
    ]).then(([time, notes, settings, scoreRows]) => {
      if (cancelled) return;
      if (time.error || notes.error) {
        const message = (time.error ?? notes.error)!.message;
        setError(
          /does not exist|schema cache|not find the table/i.test(message)
            ? NOT_SET_UP
            : message,
        );
        return;
      }
      const next: Days = {};
      for (const row of (time.data ?? []) as {
        day: string;
        seconds: number;
        scores?: Record<string, number> | null;
      }[]) {
        const scores = { ...next[row.day]?.scores };
        for (const [id, n] of Object.entries(row.scores ?? {}))
          scores[id] = (scores[id] ?? 0) + n;
        next[row.day] = {
          ...next[row.day],
          seconds: (next[row.day]?.seconds ?? 0) + row.seconds,
          ...(Object.keys(scores).length ? { scores } : {}),
        };
      }
      setTitles(
        Object.fromEntries(
          ((scoreRows.data ?? []) as { id: string; title: string }[]).map((r) => [r.id, r.title]),
        ),
      );
      for (const row of (notes.data ?? []) as { day: string; note: string }[]) {
        if (!row.note) continue;
        next[row.day] = { ...next[row.day], seconds: next[row.day]?.seconds ?? 0, note: row.note };
      }
      const goal = Number(
        (settings.data as { settings?: { practiceGoalMinutes?: number } } | null)
          ?.settings?.practiceGoalMinutes,
      );
      if (goal > 0) setGoalMinutes(goal);
      setColorBlind(
        !!(settings.data as { settings?: { colorBlindColors?: boolean } } | null)?.settings
          ?.colorBlindColors,
      );
      setError(null);
      setDays(next);
    });
    return () => {
      cancelled = true;
    };
  }, [userId, reload]);

  if (error) {
    return (
      <View style={styles.gap}>
        <Text style={webStyles.body}>{error}</Text>
        <Pressable
          onPress={() => setReload((n) => n + 1)}
          style={[webStyles.smallButton, styles.start]}
        >
          <Text style={webStyles.smallButtonText}>Try Again</Text>
        </Pressable>
      </View>
    );
  }
  if (!days) return <Text style={webStyles.muted}>Loading…</Text>;

  const goalSeconds = goalMinutes * 60;
  const first = new Date(month.year, month.month, 1);
  const daysInMonth = new Date(month.year, month.month + 1, 0).getDate();
  const cells: (number | null)[] = [
    ...Array.from({ length: first.getDay() }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7) cells.push(null);
  const keyFor = (day: number) => dateKey(new Date(month.year, month.month, day));
  const todayKey = dateKey(today);

  let total = 0;
  let practiced = 0;
  let goalDays = 0;
  for (let day = 1; day <= daysInMonth; day++) {
    const seconds = days[keyFor(day)]?.seconds ?? 0;
    total += seconds;
    if (seconds > 0) practiced++;
    if (seconds >= goalSeconds) goalDays++;
  }
  const streaks = computeStreaks(days, today);
  const allTime = Object.values(days).reduce((sum, d) => sum + d.seconds, 0);
  const monthNotes = Array.from({ length: daysInMonth }, (_, i) => i + 1)
    .map((day) => ({ day, key: keyFor(day), note: days[keyFor(day)]?.note }))
    .filter((entry) => entry.note);

  const shift = (by: number) =>
    setMonth(({ year, month: m }) => {
      const date = new Date(year, m + by, 1);
      return { year: date.getFullYear(), month: date.getMonth() };
    });

  const chosen = days[selected];
  /** Time per piece, longest first. */
  const piecesOf = (scores?: Record<string, number>) =>
    Object.entries(scores ?? {})
      .filter(([, seconds]) => seconds >= 30)
      .map(([id, seconds]) => ({ id, seconds, title: titles[id] ?? "A deleted score" }))
      .sort((a, b) => b.seconds - a.seconds);
  const monthScores: Record<string, number> = {};
  for (let day = 1; day <= daysInMonth; day++)
    for (const [id, n] of Object.entries(days[keyFor(day)]?.scores ?? {}))
      monthScores[id] = (monthScores[id] ?? 0) + n;
  const monthPieces = piecesOf(monthScores).slice(0, 10);
  const chosenDate = new Date(`${selected}T12:00:00`);

  return (
    <View style={styles.gap}>
      <View style={styles.header}>
        <Pressable onPress={() => shift(-1)} style={webStyles.smallButton}>
          <Text style={webStyles.smallButtonText}>‹</Text>
        </Pressable>
        <Text style={styles.monthTitle}>
          {first.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
        </Text>
        <Pressable onPress={() => shift(1)} style={webStyles.smallButton}>
          <Text style={webStyles.smallButtonText}>›</Text>
        </Pressable>
        <View style={styles.spacer} />
        <Pressable
          onPress={() => setReload((n) => n + 1)}
          style={webStyles.smallButton}
        >
          <Text style={webStyles.smallButtonText}>Refresh</Text>
        </Pressable>
      </View>

      <View style={styles.stats}>
        <Stat label="Current Streak" value={dayCount(streaks.current)} />
        <Stat label="Longest Streak" value={dayCount(streaks.longest)} />
        <Stat label="This Month" value={formatDuration(total)} />
        <Stat label="Days Practiced" value={String(practiced)} />
        <Stat label={`Days at Goal (${goalMinutes}m)`} value={String(goalDays)} />
        <Stat label="All Time" value={formatDuration(allTime)} />
      </View>

      <View style={[webStyles.card, styles.calendar]}>
        <View style={styles.week}>
          {WEEKDAYS.map((name) => (
            <Text key={name} style={styles.weekday}>
              {name}
            </Text>
          ))}
        </View>
        {Array.from({ length: cells.length / 7 }, (_, row) => (
          <View key={row} style={styles.week}>
            {cells.slice(row * 7, row * 7 + 7).map((day, i) => {
              if (!day) return <View key={i} style={styles.cell} />;
              const key = keyFor(day);
              const seconds = days[key]?.seconds ?? 0;
              const color = dayColor(seconds, goalSeconds, colorBlind);
              return (
                <Pressable
                  key={i}
                  onPress={() => setSelected(key)}
                  style={[
                    styles.cell,
                    styles.day,
                    color ? { backgroundColor: color } : null,
                    key === todayKey && styles.today,
                    key === selected && styles.selected,
                  ]}
                >
                  <Text
                    style={[
                      styles.dayNumber,
                      color ? { color: dayTextColor(seconds, goalSeconds, colorBlind) } : null,
                    ]}
                  >
                    {day}
                  </Text>
                  {seconds > 0 ? (
                    <Text
                      style={[
                        styles.dayTime,
                        { color: dayTextColor(seconds, goalSeconds, colorBlind) },
                      ]}
                    >
                      {formatDuration(seconds)}
                    </Text>
                  ) : null}
                  {days[key]?.note ? (
                    <Text
                      style={[
                        styles.noteDot,
                        color ? { color: dayTextColor(seconds, goalSeconds, colorBlind) } : null,
                      ]}
                    >
                      ✎
                    </Text>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>

      <View style={[webStyles.card, styles.gapSmall]}>
        <Text style={styles.cardTitle}>
          {chosenDate.toLocaleDateString(undefined, {
            weekday: "long",
            month: "long",
            day: "numeric",
            year: "numeric",
          })}
        </Text>
        <Text style={webStyles.body}>
          {chosen?.seconds
            ? `Practiced ${formatDuration(chosen.seconds)}${chosen.seconds >= goalSeconds ? " — goal reached ✓" : ""}`
            : "No practice."}
        </Text>
        {piecesOf(chosen?.scores).map((piece) => (
          <View key={piece.id} style={styles.pieceRow}>
            <Text style={styles.pieceTitle} numberOfLines={1}>
              {piece.title}
            </Text>
            <Text style={webStyles.muted}>{formatDuration(piece.seconds)}</Text>
          </View>
        ))}
        {chosen?.note ? <Text style={styles.note}>{chosen.note}</Text> : null}
      </View>

      {monthPieces.length ? (
        <View style={[webStyles.card, styles.gapSmall]}>
          <Text style={styles.cardTitle}>Most Practiced This Month</Text>
          {monthPieces.map((piece) => (
            <View key={piece.id} style={styles.pieceRow}>
              <Text style={styles.pieceTitle} numberOfLines={1}>
                {piece.title}
              </Text>
              <Text style={webStyles.muted}>{formatDuration(piece.seconds)}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {monthNotes.length ? (
        <View style={[webStyles.card, styles.gapSmall]}>
          <Text style={styles.cardTitle}>Notes This Month</Text>
          {monthNotes.map((entry) => (
            <Pressable key={entry.key} onPress={() => setSelected(entry.key)}>
              <Text style={styles.note}>
                <Text style={styles.noteDate}>
                  {new Date(month.year, month.month, entry.day).toLocaleDateString(
                    undefined,
                    { month: "short", day: "numeric" },
                  )}
                  {"  "}
                </Text>
                {entry.note}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      <Text style={webStyles.muted}>
        Time is added up from every device signed in to this account. Notes are
        added in the app (tap a day in the Practice Log tab).
      </Text>
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={[webStyles.card, styles.stat]}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={webStyles.muted}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: 12 },
  gapSmall: { gap: 6 },
  start: { alignSelf: "flex-start" },
  header: { flexDirection: "row", alignItems: "center", gap: 10 },
  monthTitle: { fontSize: 22, fontWeight: "700", color: "#000", minWidth: 200, textAlign: "center" },
  spacer: { flexGrow: 1 },
  stats: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  stat: { flexGrow: 1, minWidth: 140, gap: 2 },
  statValue: { fontSize: 22, fontWeight: "700", color: "#000" },
  calendar: { gap: 6 },
  week: { flexDirection: "row", gap: 6 },
  weekday: { flex: 1, textAlign: "center", fontSize: 13, color: "#6e6e73", fontWeight: "600" },
  cell: { flex: 1, minHeight: 72 },
  day: {
    borderRadius: 10,
    padding: 6,
    backgroundColor: "#f2f2f7",
    gap: 2,
  },
  today: { borderWidth: 2, borderColor: "#007aff" },
  selected: { outlineWidth: 2, outlineColor: "#000", outlineStyle: "solid" },
  dayNumber: { fontSize: 15, fontWeight: "600", color: "#000" },
  dayTime: { fontSize: 12, fontWeight: "500" },
  noteDot: { fontSize: 12, color: "#6e6e73" },
  cardTitle: { fontSize: 17, fontWeight: "700", color: "#000" },
  pieceRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  pieceTitle: { flex: 1, fontSize: 15, color: "#1c1c1e" },
  note: { fontSize: 15, lineHeight: 21, color: "#1c1c1e" },
  noteDate: { fontWeight: "600", color: "#6e6e73" },
});
