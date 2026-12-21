import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { FloatingWindow } from "@/components/floating-window";
import { RecorderPanel } from "@/components/recorder-panel";
import {
  DronePanel,
  MetronomePanel,
  TimerPanel,
  TunerPanel,
} from "@/components/tool-panels";
import { useLibrary } from "@/lib/library-context";
import { type ToolWindow, useTools } from "@/lib/tools-context";

const ORDER: ToolWindow[] = ["metronome", "tuner", "drone", "timer", "recorder"];
const TITLES: Record<ToolWindow, string> = {
  metronome: "Metronome",
  tuner: "Tuner",
  drone: "Drone",
  timer: "Timer",
  recorder: "Record",
};
const MIN_SIZE: Record<ToolWindow, { width: number; height: number }> = {
  metronome: { width: 230, height: 250 },
  tuner: { width: 200, height: 180 },
  drone: { width: 230, height: 250 },
  timer: { width: 220, height: 260 },
  recorder: { width: 240, height: 220 },
};

/** The open tool windows, over the score. Docked ones stack down the right side. */
export function ToolWindows({
  topOffset,
  score = null,
}: {
  topOffset: number;
  /** The open score, for the recorder. */
  score?: { id: string; title: string } | null;
}) {
  const tools = useTools();
  const { windowOpacity } = useLibrary().settings;
  const insets = useSafeAreaInsets();
  const openTools = ORDER.filter((tool) => tools.open[tool]);
  // Docked windows stack down the right side, each below the one before.
  const dockedTops = openTools.map((tool, i) =>
    openTools
      .slice(0, i)
      .filter((t) => !tools.frames[t].floating)
      .reduce((y, t) => y + tools.frames[t].height + 8, insets.top + topOffset),
  );

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {openTools.map((tool, i) => {
        const frame = tools.frames[tool];
        const top = dockedTops[i];
        return (
          <FloatingWindow
            key={tool}
            title={TITLES[tool]}
            opacity={tool === "recorder" ? 0.95 : windowOpacity[tool]}
            frame={frame}
            dockedTop={top}
            minWidth={MIN_SIZE[tool].width}
            minHeight={MIN_SIZE[tool].height}
            onChange={(next) => tools.setFrame(tool, next)}
            onClose={() => tools.toggle(tool, false)}
          >
            {(size) =>
              tool === "metronome" ? (
                <MetronomePanel {...size} />
              ) : tool === "tuner" ? (
                <TunerPanel {...size} />
              ) : tool === "drone" ? (
                <DronePanel {...size} />
              ) : tool === "recorder" ? (
                <RecorderPanel {...size} score={score} />
              ) : (
                <TimerPanel {...size} />
              )
            }
          </FloatingWindow>
        );
      })}
    </View>
  );
}
