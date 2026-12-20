import { Color, router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";

import { useLibrary } from "@/lib/library-context";
import { formatDuration, usePractice } from "@/lib/practice-context";
import { dateKey } from "@/lib/storage";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/**
 * A day's color: nothing without practice, red from the first second, through orange and
 * yellow as the day's goal gets closer, and bright green once it's reached.
 */
function dayColor(seconds: number, goalSeconds: number) {
  if (seconds <= 0) return null;
  if (seconds >= goalSeconds) return "#2ee55a";
  const progress = seconds / goalSeconds;
  return `hsl(${Math.round(progress * 110)}, 85%, 50%)`;
}

/** Dark numbers on the light colors (orange-yellow to green), white on red. */
function dayTextColor(seconds: number, goalSeconds: number) {
  return seconds / goalSeconds >= 0.3 ? "#1c1c1e" : "#ffffff";
}

/** A month calendar of how long the app was open each day. Tap a day to see it and add a note. */
export default function PracticeLogScreen() {
  const practice = usePractice();
  const goalMinutes = useLibrary().settings.practiceGoalMinutes;
  const goalSeconds = goalMinutes * 60;
  const { width } = useWindowDimensions();
  const today = new Date();
  const [month, setMonth] = useState({
    year: today.getFullYear(),
    month: today.getMonth(),
  });

  const first = new Date(month.year, month.month, 1);
  const daysInMonth = new Date(month.year, month.month + 1, 0).getDate();
  const cells: (number | null)[] = [
    ...Array.from({ length: first.getDay() }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7) cells.push(null);

  const keyFor = (day: number) =>
    dateKey(new Date(month.year, month.month, day));
  const todayKey = dateKey(today);
  let total = 0;
  let practicedDays = 0;
  for (let day = 1; day <= daysInMonth; day++) {
    const seconds = practice.log[keyFor(day)]?.seconds ?? 0;
    total += seconds;
    if (seconds > 0) practicedDays++;
  }

  const shift = (by: number) =>
    setMonth(({ year, month: m }) => {
      const next = new Date(year, m + by, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });

  const contentWidth = Math.min(width, 760) - 32;
  const cellSize = Math.floor(contentWidth / 7);
  const showTimes = cellSize >= 44;

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
    >
      <View style={[styles.column, { width: cellSize * 7 }]}>
        <View style={styles.monthRow}>
          <MonthButton
            icon="chevron.left"
            label="Previous month"
            onPress={() => shift(-1)}
          />
          <Text style={styles.monthTitle}>
            {first.toLocaleDateString(undefined, {
              month: "long",
              year: "numeric",
            })}
          </Text>
          <MonthButton
            icon="chevron.right"
            label="Next month"
            onPress={() => shift(1)}
          />
        </View>

        <View style={styles.summary}>
          <Summary label="This month" value={formatDuration(total)} />
          <Summary label="Days practiced" value={String(practicedDays)} />
          <Summary
            label="Today"
            value={formatDuration(practice.log[todayKey]?.seconds ?? 0)}
          />
        </View>

        <View style={styles.grid}>
          {WEEKDAYS.map((day) => (
            <Text key={day} style={[styles.weekday, { width: cellSize }]}>
              {showTimes ? day : day[0]}
            </Text>
          ))}
          {cells.map((day, i) => {
            if (day === null)
              return (
                <View
                  key={`empty-${i}`}
                  style={{ width: cellSize, height: cellSize }}
                />
              );
            const key = keyFor(day);
            const entry = practice.log[key];
            const seconds = entry?.seconds ?? 0;
            const color = dayColor(seconds, goalSeconds);
            const isToday = key === todayKey;
            return (
              <Pressable
                key={key}
                onPress={() =>
                  router.push({
                    pathname: "/practice-day/[date]",
                    params: { date: key },
                  })
                }
                accessibilityLabel={`${new Date(
                  month.year,
                  month.month,
                  day,
                ).toLocaleDateString(undefined, {
                  weekday: "long",
                  month: "long",
                  day: "numeric",
                })}: ${seconds ? formatDuration(seconds) : "no practice"}${entry?.note ? ", has a note" : ""}`}
                style={({ pressed }) => [
                  { width: cellSize, height: cellSize },
                  styles.cellOuter,
                  pressed && styles.pressed,
                ]}
              >
                <View
                  style={[
                    styles.cell,
                    color ? { backgroundColor: color } : null,
                    isToday && styles.today,
                  ]}
                >
                  <Text
                    style={[
                      styles.dayNumber,
                      color
                        ? { color: dayTextColor(seconds, goalSeconds) }
                        : null,
                    ]}
                  >
                    {day}
                  </Text>
                  {showTimes && seconds > 0 ? (
                    <Text
                      style={[
                        styles.dayTime,
                        { color: dayTextColor(seconds, goalSeconds) },
                      ]}
                      numberOfLines={1}
                    >
                      {formatDuration(seconds)}
                    </Text>
                  ) : null}
                  {entry?.note ? <View style={styles.noteDot} /> : null}
                </View>
              </Pressable>
            );
          })}
        </View>
        <Text style={styles.footer}>
          {`Time counts whenever the app is open on this device. Days turn red with any practice and shift to green as they near your daily goal of ${goalMinutes} minutes (change it in Settings → Practice Log); bright green means the goal was reached. Tap a day to see its time and add a note.`}
        </Text>
      </View>
    </ScrollView>
  );
}

function MonthButton({
  icon,
  label,
  onPress,
}: {
  icon: "chevron.left" | "chevron.right";
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={label}
      hitSlop={10}
      style={({ pressed }) => [styles.monthButton, pressed && styles.pressed]}
    >
      <SymbolView
        name={icon}
        size={18}
        weight="semibold"
        tintColor={Color.ios.systemBlue}
      />
    </Pressable>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.summaryItem}>
      <Text style={styles.summaryValue}>{value}</Text>
      <Text style={styles.summaryLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingVertical: 12, paddingBottom: 48, alignItems: "center" },
  column: { gap: 16 },
  monthRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  monthTitle: { fontSize: 20, fontWeight: "600", color: Color.ios.label },
  monthButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Color.ios.tertiarySystemFill,
  },
  summary: {
    flexDirection: "row",
    backgroundColor: Color.ios.secondarySystemGroupedBackground,
    borderRadius: 12,
    borderCurve: "continuous",
    paddingVertical: 12,
  },
  summaryItem: { flex: 1, alignItems: "center", gap: 2 },
  summaryValue: {
    fontSize: 20,
    fontWeight: "600",
    color: Color.ios.label,
    fontVariant: ["tabular-nums"],
  },
  summaryLabel: { fontSize: 12, color: Color.ios.secondaryLabel },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  weekday: {
    textAlign: "center",
    fontSize: 12,
    fontWeight: "600",
    color: Color.ios.secondaryLabel,
    paddingBottom: 6,
  },
  cellOuter: { padding: 3 },
  cell: {
    flex: 1,
    borderRadius: 10,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Color.ios.secondarySystemGroupedBackground,
    gap: 1,
  },
  today: { borderWidth: 2, borderColor: Color.ios.systemBlue },
  dayNumber: {
    fontSize: 16,
    fontWeight: "500",
    color: Color.ios.label,
    fontVariant: ["tabular-nums"],
  },
  dayTime: {
    fontSize: 11,
    color: Color.ios.secondaryLabel,
    fontVariant: ["tabular-nums"],
  },
  noteDot: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Color.ios.systemOrange,
  },
  pressed: { opacity: 0.6 },
  footer: {
    fontSize: 13,
    color: Color.ios.secondaryLabel,
    textAlign: "center",
  },
});
