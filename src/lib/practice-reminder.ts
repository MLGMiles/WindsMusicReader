import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

/**
 * The daily "time to practice" reminder: a local notification (nothing is sent to a server) that
 * repeats every day at the chosen hour. iOS only needs the user's permission.
 */

if (Platform.OS !== "web")
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });

/** Asks for notification permission if needed. True when reminders are allowed. */
export async function ensureReminderPermission() {
  if (Platform.OS === "web") return false;
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  return (await Notifications.requestPermissionsAsync()).granted;
}

/** Replaces any existing reminder with one at `hour`:00 every day, or just removes it. */
export async function scheduleReminder(enabled: boolean, hour: number) {
  if (Platform.OS === "web") return;
  await Notifications.cancelAllScheduledNotificationsAsync();
  if (!enabled) return;
  await Notifications.scheduleNotificationAsync({
    content: {
      title: "Time to practice",
      body: "Open Winds Music Reader and keep your streak going.",
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour,
      minute: 0,
    },
  });
}

/** "6 PM" for 18. */
export function hourLabel(hour: number) {
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return `${h} ${hour < 12 ? "AM" : "PM"}`;
}
