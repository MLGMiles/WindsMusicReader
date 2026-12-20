import type { SFSymbol } from "expo-symbols";
import { SymbolView } from "expo-symbols";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export type ToolId = "pen-black" | "pen-red" | "pen-blue" | "highlighter" | "eraser";

export const TOOLS: Record<ToolId, { mode: "draw" | "erase"; color: string; width: number; swatch: string }> = {
  "pen-black": { mode: "draw", color: "#111111", width: 2.5, swatch: "#111111" },
  "pen-red": { mode: "draw", color: "#d0021b", width: 2.5, swatch: "#e0242f" },
  "pen-blue": { mode: "draw", color: "#0a5bd6", width: 2.5, swatch: "#1a6fe8" },
  highlighter: { mode: "draw", color: "rgba(255, 214, 0, 0.38)", width: 18, swatch: "#ffd600" },
  eraser: { mode: "erase", color: "#000", width: 0, swatch: "#ffffff" },
};

const BAR_BG = "rgba(28, 28, 30, 0.92)";

export function RoundButton({
  icon,
  onPress,
  active,
  disabled,
  label,
}: {
  icon: SFSymbol;
  onPress: () => void;
  active?: boolean;
  disabled?: boolean;
  label: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityLabel={label}
      hitSlop={6}
      style={({ pressed }) => [
        styles.round,
        active && styles.roundActive,
        (pressed || disabled) && { opacity: disabled ? 0.35 : 0.6 },
      ]}
    >
      <SymbolView name={icon} size={18} tintColor={active ? "#000" : "#fff"} />
    </Pressable>
  );
}

type TopBarProps = {
  title: string;
  pageLabel: string;
  setlistLabel?: string;
  annotating: boolean;
  onClose: () => void;
  onToggleAnnotate: () => void;
  onPrevScore?: () => void;
  onNextScore?: () => void;
};

export function ReaderTopBar(props: TopBarProps) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.topBar, { paddingTop: insets.top + 6, paddingLeft: insets.left + 12, paddingRight: insets.right + 12 }]}>
      <RoundButton icon="xmark" label="Close score" onPress={props.onClose} />
      <View style={styles.titleBlock}>
        <Text style={styles.title} numberOfLines={1}>
          {props.title}
        </Text>
        <Text style={styles.subtitle} numberOfLines={1}>
          {props.setlistLabel ? `${props.setlistLabel} · ${props.pageLabel}` : props.pageLabel}
        </Text>
      </View>
      {props.onPrevScore || props.onNextScore ? (
        <>
          <RoundButton
            icon="backward.end.fill"
            label="Previous score"
            disabled={!props.onPrevScore}
            onPress={() => props.onPrevScore?.()}
          />
          <RoundButton
            icon="forward.end.fill"
            label="Next score"
            disabled={!props.onNextScore}
            onPress={() => props.onNextScore?.()}
          />
        </>
      ) : null}
      <RoundButton
        icon="pencil.tip.crop.circle"
        label="Annotate"
        active={props.annotating}
        onPress={props.onToggleAnnotate}
      />
    </View>
  );
}

type ToolbarProps = {
  tool: ToolId;
  canUndo: boolean;
  onSelect: (tool: ToolId) => void;
  onUndo: () => void;
  onClearPage: () => void;
  onDone: () => void;
};

export function AnnotationToolbar({ tool, canUndo, onSelect, onUndo, onClearPage, onDone }: ToolbarProps) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.toolbarWrap, { paddingBottom: insets.bottom + 10 }]} pointerEvents="box-none">
      <View style={styles.toolbar}>
        {(["pen-black", "pen-red", "pen-blue", "highlighter"] as const).map((id) => (
          <Pressable
            key={id}
            onPress={() => onSelect(id)}
            accessibilityLabel={id === "highlighter" ? "Highlighter" : `Pen, ${id.slice(4)}`}
            hitSlop={4}
            style={[styles.swatchRing, tool === id && styles.swatchRingActive]}
          >
            <View
              style={[
                styles.swatch,
                { backgroundColor: TOOLS[id].swatch },
                id === "highlighter" && styles.swatchHighlighter,
              ]}
            />
          </Pressable>
        ))}
        <RoundButton icon="eraser" label="Eraser" active={tool === "eraser"} onPress={() => onSelect("eraser")} />
        <View style={styles.divider} />
        <RoundButton icon="arrow.uturn.backward" label="Undo" disabled={!canUndo} onPress={onUndo} />
        <RoundButton icon="trash" label="Clear visible pages" onPress={onClearPage} />
        <Pressable onPress={onDone} hitSlop={6} style={({ pressed }) => [styles.done, pressed && { opacity: 0.6 }]}>
          <Text style={styles.doneText}>Done</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  topBar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingBottom: 10,
    backgroundColor: BAR_BG,
  },
  titleBlock: { flex: 1, paddingHorizontal: 6 },
  title: { color: "#fff", fontSize: 16, fontWeight: "600" },
  subtitle: { color: "#aeaeb2", fontSize: 12, fontVariant: ["tabular-nums"], marginTop: 1 },
  round: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.14)",
  },
  roundActive: { backgroundColor: "#fff" },
  toolbarWrap: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
  },
  toolbar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 30,
    borderCurve: "continuous",
    backgroundColor: BAR_BG,
    maxWidth: "96%",
  },
  swatchRing: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "transparent",
  },
  swatchRingActive: { borderColor: "#fff" },
  swatch: { width: 22, height: 22, borderRadius: 11, borderWidth: 1, borderColor: "rgba(255,255,255,0.3)" },
  swatchHighlighter: { borderRadius: 5, width: 14, height: 24, transform: [{ rotate: "20deg" }] },
  divider: { width: StyleSheet.hairlineWidth, height: 24, backgroundColor: "rgba(255,255,255,0.3)" },
  done: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, backgroundColor: "#0a84ff" },
  doneText: { color: "#fff", fontWeight: "600", fontSize: 15 },
});
