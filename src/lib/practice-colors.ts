/**
 * Calendar day colors. Default: blank with no practice, red at 1 second, through to bright green at
 * the goal. Color-blind friendly: pale yellow through to deep blue (lightness changes, so it also
 * works without telling hues apart).
 */
export function dayColor(seconds: number, goalSeconds: number, colorBlind = false) {
  if (seconds <= 0) return null;
  if (colorBlind) {
    const progress = Math.min(1, seconds / goalSeconds);
    return `hsl(${Math.round(50 + progress * 170)}, 90%, ${Math.round(80 - progress * 45)}%)`;
  }
  if (seconds >= goalSeconds) return "#2ee55a";
  const progress = seconds / goalSeconds;
  return `hsl(${Math.round(progress * 110)}, 85%, 50%)`;
}

/** Readable numbers on the day colors: dark on light colors, white on the dark ones. */
export function dayTextColor(seconds: number, goalSeconds: number, colorBlind = false) {
  if (colorBlind) return seconds / goalSeconds >= 0.55 ? "#ffffff" : "#1c1c1e";
  return seconds / goalSeconds >= 0.3 ? "#1c1c1e" : "#ffffff";
}
