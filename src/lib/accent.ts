/** Accent colors for the tab bar and navigation buttons (iOS system colors, light and dark). */
export const ACCENTS = {
  blue: { label: "Blue", light: "#007aff", dark: "#0a84ff" },
  teal: { label: "Teal", light: "#30b0c7", dark: "#40c8e0" },
  green: { label: "Green", light: "#34c759", dark: "#30d158" },
  orange: { label: "Orange", light: "#ff9500", dark: "#ff9f0a" },
  red: { label: "Red", light: "#ff3b30", dark: "#ff453a" },
  pink: { label: "Pink", light: "#ff2d55", dark: "#ff375f" },
  purple: { label: "Purple", light: "#af52de", dark: "#bf5af2" },
} as const;

export type AccentColor = keyof typeof ACCENTS;

export function accentHex(accent: AccentColor | undefined, dark: boolean) {
  const entry = ACCENTS[accent ?? "blue"] ?? ACCENTS.blue;
  return dark ? entry.dark : entry.light;
}
