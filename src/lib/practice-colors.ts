/** Calendar day colors: blank with no practice, red at 1 second, through to bright green at the goal. */
export function dayColor(seconds: number, goalSeconds: number) {
  if (seconds <= 0) return null;
  if (seconds >= goalSeconds) return "#2ee55a";
  const progress = seconds / goalSeconds;
  return `hsl(${Math.round(progress * 110)}, 85%, 50%)`;
}

/** Dark numbers on the light colors (orange-yellow to green), white on red. */
export function dayTextColor(seconds: number, goalSeconds: number) {
  return seconds / goalSeconds >= 0.3 ? "#1c1c1e" : "#ffffff";
}
