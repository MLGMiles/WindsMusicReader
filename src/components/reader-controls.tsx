import { Host, Slider } from "@expo/ui";
import type { SFSymbol } from "expo-symbols";
import { SymbolView } from "expo-symbols";
import { type ReactNode, useState } from "react";
import {
  Alert,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ColorWell } from "@/components/color-well";
import {
  type MarkingLayer,
  type MarkupSettings,
  type PenShape,
  type SignKind,
  STAMP_GROUPS,
  type StampGroup,
  type StampKind,
} from "@/lib/storage";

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

/** The close-score button: a solid white pill with a bold X and "Close", so it stands out. */
function CloseButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Close score"
      hitSlop={8}
      style={({ pressed }) => [styles.closePill, pressed && { opacity: 0.6 }]}
    >
      <SymbolView name="xmark" size={15} weight="bold" tintColor="#000" />
      <Text style={styles.closeText}>Close</Text>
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
  /** The zoom and markup buttons appear only after the page has been tapped. */
  showTools: boolean;
  canZoomIn: boolean;
  canZoomOut: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  metronomeOpen: boolean;
  tunerOpen: boolean;
  timerOpen: boolean;
  /** The metronome is ticking (shown even when its window is closed). */
  metronomeRunning: boolean;
  timerRunning: boolean;
  onMetronome: () => void;
  onTuner: () => void;
  onTimer: () => void;
  droneOpen: boolean;
  /** The drone is sounding (shown even when its window is closed). */
  droneRunning: boolean;
  onDrone: () => void;
  /** The More menu: bookmarks, record, crop, performance lock, settings. */
  onMore: () => void;
  /** Something in the More menu is on (recording window open, margins cropped). */
  moreActive?: boolean;
  onShare: () => void;
};

/** Height of the top bar below the safe area, so tool windows can dock under it. */
export function topBarHeight(width: number, showTools: boolean) {
  return 48 + (showTools && width < WIDE_BAR ? 44 : 0);
}
/** Narrower than this, the tool buttons go on a second row. */
const WIDE_BAR = 760;

export function ReaderTopBar(props: TopBarProps) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const wide = width >= WIDE_BAR;
  const tools = props.showTools ? (
    <>
      <RoundButton
        icon="metronome"
        label="Metronome"
        active={props.metronomeOpen || props.metronomeRunning}
        onPress={props.onMetronome}
      />
      <RoundButton
        icon="tuningfork"
        label="Tuner"
        active={props.tunerOpen}
        onPress={props.onTuner}
      />
      <RoundButton
        icon="waveform"
        label="Drone"
        active={props.droneOpen || props.droneRunning}
        onPress={props.onDrone}
      />
      <RoundButton
        icon="timer"
        label="Timer"
        active={props.timerOpen || props.timerRunning}
        onPress={props.onTimer}
      />
      <View style={styles.barDivider} />
      <RoundButton
        icon="minus.magnifyingglass"
        label="Zoom out"
        disabled={!props.canZoomOut}
        onPress={props.onZoomOut}
      />
      <RoundButton
        icon="plus.magnifyingglass"
        label="Zoom in"
        disabled={!props.canZoomIn}
        onPress={props.onZoomIn}
      />
      <RoundButton
        icon="pencil.tip.crop.circle"
        label="Annotate"
        active={props.annotating}
        onPress={props.onToggleAnnotate}
      />
      <RoundButton
        icon="ellipsis"
        label="More: bookmarks, record, crop margins, performance lock, settings"
        active={props.moreActive}
        onPress={props.onMore}
      />
    </>
  ) : null;
  return (
    <View
      style={[
        styles.topBarWrap,
        {
          paddingTop: insets.top + 6,
          paddingLeft: insets.left + 12,
          paddingRight: insets.right + 12,
        },
      ]}
    >
    <View style={styles.topBar}>
      <CloseButton onPress={props.onClose} />
      <View style={styles.titleBlock}>
        <Text style={styles.title} numberOfLines={1}>
          {props.title}
        </Text>
        <Text style={styles.subtitle} numberOfLines={1}>
          {props.setlistLabel
            ? `${props.setlistLabel} · ${props.pageLabel}`
            : props.pageLabel}
        </Text>
      </View>
      <RoundButton icon="square.and.arrow.up" label="Share PDF" onPress={props.onShare} />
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
      {wide ? tools : null}
    </View>
    {!wide && tools ? <View style={styles.toolRow}>{tools}</View> : null}
    </View>
  );
}

export type ToolKind = "pen" | "highlighter" | "sign" | "stamp" | "text" | "link" | "eraser";

/** Highlighter ink is always see-through, so the music shows through it. */
const HIGHLIGHTER_OPACITY = 0.38;

/** What the viewer needs to know about the selected tool. */
export function viewerTool(kind: ToolKind, m: MarkupSettings) {
  switch (kind) {
    case "pen":
      return {
        mode: "draw",
        color: m.penColor,
        width: m.penSize,
        opacity: m.penOpacity,
        shape: m.penShape,
      };
    case "highlighter":
      return {
        mode: "draw",
        color: m.highlighterColor,
        width: m.highlighterSize,
        opacity: HIGHLIGHTER_OPACITY,
      };
    case "sign":
      return {
        mode: "sign",
        sign: m.sign,
        color: m.signColor,
        size: m.signSize,
        thickness: m.signThickness,
      };
    case "stamp":
      return {
        mode: "sign",
        sign: m.stamp,
        color: m.stampColor,
        size: m.stampSize,
        thickness: 0,
        opening: m.hairpinOpening,
      };
    case "text":
      return { mode: "text", color: m.textColor, size: m.textSize };
    case "link":
      return { mode: "link" };
    case "eraser":
      return { mode: "erase", size: m.eraserSize };
  }
}

/** How each stamp looks on its button. */
const STAMP_LABELS: Record<StampKind, string> = {
  ppp: "ppp",
  pp: "pp",
  p: "p",
  mp: "mp",
  mf: "mf",
  f: "f",
  ff: "ff",
  fff: "fff",
  sfz: "sfz",
  fp: "fp",
  cresc: "cresc. <",
  dim: "dim. >",
  f0: "0",
  f1: "1",
  f2: "2",
  f3: "3",
  f4: "4",
  f5: "5",
  downBow: "⊓ Down",
  upBow: "V Up",
  accent: "> Accent",
  staccato: "• Staccato",
  tenuto: "— Tenuto",
  marcato: "^ Marcato",
  fermata: "⌒ Fermata",
  breath: "’ Breath",
  caesura: "// Caesura",
};
const STAMP_NAMES: Partial<Record<StampKind, string>> = {
  ppp: "pianississimo",
  pp: "pianissimo",
  p: "piano",
  mp: "mezzo piano",
  mf: "mezzo forte",
  f: "forte",
  ff: "fortissimo",
  fff: "fortississimo",
  sfz: "sforzando",
  fp: "forte piano",
  cresc: "crescendo hairpin",
  dim: "diminuendo hairpin",
  f0: "fingering 0",
  f1: "fingering 1",
  f2: "fingering 2",
  f3: "fingering 3",
  f4: "fingering 4",
  f5: "fingering 5",
  downBow: "down bow",
  upBow: "up bow",
};
const groupOf = (stamp: StampKind) =>
  (Object.keys(STAMP_GROUPS) as StampGroup[]).find((g) =>
    (STAMP_GROUPS[g] as readonly string[]).includes(stamp),
  ) ?? "Dynamics";

const PEN_SWATCHES = [
  "#111111",
  "#d0021b",
  "#0a5bd6",
  "#1e8c3a",
  "#ff8c00",
  "#8e44ad",
];
const SIGN_GLYPHS: Record<SignKind, string> = {
  flat: "♭",
  natural: "♮",
  sharp: "♯",
};
const DYNAMIC_STAMPS = new Set<string>(["ppp", "pp", "p", "mp", "mf", "f", "ff", "fff", "sfz", "fp"]);
const SHAPES: { value: PenShape; label: string }[] = [
  { value: "round", label: "Round" },
  { value: "flat", label: "Flat" },
  { value: "line", label: "Line" },
];

export type LayerActions = {
  layers: MarkingLayer[];
  current: string;
  onSelect: (id: string) => void;
  onToggle: (id: string) => void;
  onAdd: () => void;
  onEdit: (id: string) => void;
};

type ToolbarProps = {
  layers: LayerActions;
  tool: ToolKind;
  markup: MarkupSettings;
  canUndo: boolean;
  canRedo: boolean;
  onSelect: (tool: ToolKind) => void;
  onChange: (patch: Partial<MarkupSettings>) => void;
  onUndo: () => void;
  onRedo: () => void;
  onDone: () => void;
};

export function AnnotationToolbar(props: ToolbarProps) {
  const { tool, markup, onSelect, onChange, layers } = props;
  const insets = useSafeAreaInsets();
  const [layersOpen, setLayersOpen] = useState(false);
  const currentLayer =
    layers.layers.find((l) => l.id === layers.current) ?? layers.layers[0];
  return (
    <View
      style={[styles.toolbarWrap, { paddingBottom: insets.bottom + 10 }]}
      pointerEvents="box-none"
    >
      <View style={styles.options}>
        <Chip
          label={`${layersOpen ? "▾" : "▸"} Layer: ${currentLayer?.name ?? "Main"}`}
          active={layersOpen}
          accessibilityLabel="Marking layers"
          onPress={() => setLayersOpen((open) => !open)}
        />
        {layersOpen ? (
          <LayersPanel {...layers} />
        ) : (
          <ToolOptions tool={tool} markup={markup} onChange={onChange} />
        )}
      </View>
      <View style={styles.toolbar}>
        <ToolButton
          label="Pen"
          active={tool === "pen"}
          onPress={() => onSelect("pen")}
          dot={markup.penColor}
        >
          <SymbolView
            name="pencil.tip"
            size={18}
            tintColor={tool === "pen" ? "#000" : "#fff"}
          />
        </ToolButton>
        <ToolButton
          label="Highlighter"
          active={tool === "highlighter"}
          onPress={() => onSelect("highlighter")}
          dot={markup.highlighterColor}
        >
          <SymbolView
            name="highlighter"
            size={18}
            tintColor={tool === "highlighter" ? "#000" : "#fff"}
          />
        </ToolButton>
        <ToolButton
          label="Flats, naturals and sharps"
          active={tool === "sign"}
          onPress={() => onSelect("sign")}
        >
          <Text
            style={[styles.glyph, { color: tool === "sign" ? "#000" : "#fff" }]}
          >
            {SIGN_GLYPHS[markup.sign]}
          </Text>
        </ToolButton>
        <ToolButton
          label="Stamps: dynamics, fingerings, bowings, articulations"
          active={tool === "stamp"}
          onPress={() => onSelect("stamp")}
        >
          <Text
            style={[styles.stampGlyph, { color: tool === "stamp" ? "#000" : "#fff" }]}
          >
            {/^f\d$/.test(markup.stamp) ? markup.stamp.slice(1) : DYNAMIC_STAMPS.has(markup.stamp) ? markup.stamp : "mf"}
          </Text>
        </ToolButton>
        <ToolButton
          label="Text"
          active={tool === "text"}
          onPress={() => onSelect("text")}
          dot={markup.textColor}
        >
          <SymbolView
            name="character.textbox"
            size={18}
            tintColor={tool === "text" ? "#000" : "#fff"}
          />
        </ToolButton>
        <ToolButton
          label="Jump links"
          active={tool === "link"}
          onPress={() => onSelect("link")}
        >
          <SymbolView
            name="arrow.turn.down.right"
            size={18}
            tintColor={tool === "link" ? "#000" : "#fff"}
          />
        </ToolButton>
        <ToolButton
          label="Eraser"
          active={tool === "eraser"}
          onPress={() => onSelect("eraser")}
        >
          <SymbolView
            name="eraser"
            size={18}
            tintColor={tool === "eraser" ? "#000" : "#fff"}
          />
        </ToolButton>
        <View style={styles.divider} />
        <RoundButton
          icon="arrow.uturn.backward"
          label="Undo"
          disabled={!props.canUndo}
          onPress={props.onUndo}
        />
        <RoundButton
          icon="arrow.uturn.forward"
          label="Redo"
          disabled={!props.canRedo}
          onPress={props.onRedo}
        />
        <Pressable
          onPress={props.onDone}
          hitSlop={6}
          style={({ pressed }) => [styles.done, pressed && { opacity: 0.6 }]}
        >
          <Text style={styles.doneText}>Done</Text>
        </Pressable>
      </View>
    </View>
  );
}

function ToolOptions({
  tool,
  markup: m,
  onChange,
}: {
  tool: ToolKind;
  markup: MarkupSettings;
  onChange: (patch: Partial<MarkupSettings>) => void;
}) {
  switch (tool) {
    case "pen":
      return (
        <>
          <ColorChoice
            color={m.penColor}
            onChange={(penColor) => onChange({ penColor })}
          />
          <SizeSlider
            label="Size"
            value={m.penSize}
            min={1}
            max={12}
            step={0.5}
            onChange={(penSize) => onChange({ penSize })}
          />
          <View style={styles.chips}>
            {SHAPES.map((shape) => (
              <Chip
                key={shape.value}
                label={shape.label}
                active={m.penShape === shape.value}
                onPress={() => onChange({ penShape: shape.value })}
              />
            ))}
          </View>
          <SizeSlider
            label="Opacity"
            value={m.penOpacity}
            min={0.1}
            max={1}
            step={0.05}
            percent
            onChange={(penOpacity) => onChange({ penOpacity })}
          />
        </>
      );
    case "highlighter":
      return (
        <>
          <ColorChoice
            color={m.highlighterColor}
            onChange={(highlighterColor) => onChange({ highlighterColor })}
          />
          <SizeSlider
            label="Size"
            value={m.highlighterSize}
            min={6}
            max={40}
            step={1}
            onChange={(highlighterSize) => onChange({ highlighterSize })}
          />
        </>
      );
    case "sign":
      return (
        <>
          <View style={styles.chips}>
            {(Object.keys(SIGN_GLYPHS) as SignKind[]).map((sign) => (
              <Chip
                key={sign}
                label={SIGN_GLYPHS[sign]}
                accessibilityLabel={sign}
                large
                active={m.sign === sign}
                onPress={() => onChange({ sign })}
              />
            ))}
          </View>
          <ColorChoice
            color={m.signColor}
            swatches={PEN_SWATCHES}
            onChange={(signColor) => onChange({ signColor })}
          />
          <SizeSlider
            label="Size"
            value={m.signSize}
            min={15}
            max={90}
            step={1}
            onChange={(signSize) => onChange({ signSize })}
          />
          <SizeSlider
            label="Thickness"
            value={m.signThickness}
            min={0}
            max={10}
            step={1}
            onChange={(signThickness) => onChange({ signThickness })}
          />
          <Text style={styles.hint}>
            Tap the music to place a sign; drag to move it before letting go.
          </Text>
        </>
      );
    case "stamp": {
      const group = groupOf(m.stamp);
      return (
        <>
          <View style={styles.chips}>
            {(Object.keys(STAMP_GROUPS) as StampGroup[]).map((g) => (
              <Chip
                key={g}
                label={g}
                active={group === g}
                onPress={() => onChange({ stamp: STAMP_GROUPS[g][0] })}
              />
            ))}
          </View>
          <View style={styles.chips}>
            {STAMP_GROUPS[group].map((stamp) => (
              <Chip
                key={stamp}
                label={STAMP_LABELS[stamp]}
                accessibilityLabel={STAMP_NAMES[stamp] ?? STAMP_LABELS[stamp]}
                italic={group === "Dynamics" && DYNAMIC_STAMPS.has(stamp)}
                active={m.stamp === stamp}
                onPress={() => onChange({ stamp })}
              />
            ))}
          </View>
          <ColorChoice
            color={m.stampColor}
            swatches={PEN_SWATCHES}
            onChange={(stampColor) => onChange({ stampColor })}
          />
          <SizeSlider
            label="Size"
            value={m.stampSize}
            min={12}
            max={80}
            step={1}
            onChange={(stampSize) => onChange({ stampSize })}
          />
          {m.stamp === "cresc" || m.stamp === "dim" ? (
            <SizeSlider
              label="Opening"
              value={m.hairpinOpening}
              min={4}
              max={120}
              step={1}
              onChange={(hairpinOpening) => onChange({ hairpinOpening })}
            />
          ) : null}
          <Text style={styles.hint}>
            {group === "Dynamics"
              ? "Tap to place a stamp. For cresc. and dim., drag across the music to draw the hairpin as long as you like. Drag an end to change its length, drag the wide end up or down (or use Opening) to change how wide it opens, and drag the middle to move it."
              : "Tap the music to place a stamp; drag to move it before letting go."}
          </Text>
        </>
      );
    }
    case "text":
      return (
        <>
          <ColorChoice
            color={m.textColor}
            swatches={PEN_SWATCHES}
            onChange={(textColor) => onChange({ textColor })}
          />
          <SizeSlider
            label="Size"
            value={m.textSize}
            min={10}
            max={70}
            step={1}
            onChange={(textSize) => onChange({ textSize })}
          />
          <Text style={styles.hint}>
            Tap where the text should start, then type. Tap existing text to change or delete it.
          </Text>
        </>
      );
    case "link":
      return (
        <Text style={styles.hint}>
          Tap a spot (like a D.S. or repeat sign) and choose the page it should jump to. While
          reading, tap the blue tag to jump there, and “Back” to return. Tap a tag here to change
          or delete it.
        </Text>
      );
    case "eraser":
      return (
        <>
          <SizeSlider
            label="Eraser Size"
            value={m.eraserSize}
            min={4}
            max={60}
            step={1}
            onChange={(eraserSize) => onChange({ eraserSize })}
          />
          <View style={styles.eraserPreviewBox}>
            <View
              style={[
                styles.eraserPreview,
                {
                  width: 4 + m.eraserSize * 0.6,
                  height: 4 + m.eraserSize * 0.6,
                  borderRadius: 2 + m.eraserSize * 0.3,
                },
              ]}
            />
          </View>
        </>
      );
  }
}

/**
 * Marking layers: tap one to draw on it, the eye shows or hides it, hold one to rename or
 * delete it. New markings go on the selected layer; the eraser only erases that layer.
 */
function LayersPanel({ layers, current, onSelect, onToggle, onAdd, onEdit }: LayerActions) {
  return (
    <View style={styles.layerList}>
      {layers.map((layer) => (
        <View key={layer.id} style={styles.layerItem}>
          <Pressable
            onPress={() => onSelect(layer.id)}
            onLongPress={() => onEdit(layer.id)}
            accessibilityLabel={`Draw on ${layer.name}`}
            accessibilityState={{ selected: layer.id === current }}
            style={({ pressed }) => [
              styles.chip,
              layer.id === current && styles.chipActive,
              pressed && { opacity: 0.6 },
            ]}
          >
            <Text
              style={[styles.chipText, layer.id === current && styles.chipTextActive]}
            >
              {layer.name}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => onToggle(layer.id)}
            hitSlop={6}
            accessibilityLabel={layer.hidden ? `Show ${layer.name}` : `Hide ${layer.name}`}
          >
            <SymbolView
              name={layer.hidden ? "eye.slash" : "eye"}
              size={18}
              tintColor={layer.hidden ? "#8e8e93" : "#fff"}
            />
          </Pressable>
        </View>
      ))}
      <Chip label="+ New Layer" active={false} onPress={onAdd} />
      <Text style={styles.layerHint}>Hold a layer to rename or delete it.</Text>
    </View>
  );
}

/** Asks for a layer name (new or renamed). */
export function askLayerName(title: string, current: string, onName: (name: string) => void) {
  Alert.prompt(
    title,
    "For example Lesson, Concert or Breathing.",
    [
      { text: "Cancel", style: "cancel" },
      { text: "OK", onPress: (value?: string) => value?.trim() && onName(value.trim().slice(0, 30)) },
    ],
    "plain-text",
    current,
  );
}

function ToolButton({
  label,
  active,
  onPress,
  dot,
  children,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  dot?: string;
  children: ReactNode;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      hitSlop={4}
      style={({ pressed }) => [
        styles.round,
        active && styles.roundActive,
        pressed && { opacity: 0.6 },
      ]}
    >
      {children}
      {dot ? <View style={[styles.toolDot, { backgroundColor: dot }]} /> : null}
    </Pressable>
  );
}

/** The iOS color picker, with optional quick swatches before it. */
function ColorChoice({
  color,
  swatches = [],
  onChange,
}: {
  color: string;
  swatches?: string[];
  onChange: (color: string) => void;
}) {
  return (
    <View style={styles.colorRow}>
      {swatches.length === 0 ? (
        <Text style={styles.sliderLabel}>Color</Text>
      ) : null}
      {swatches.map((swatch) => (
        <Pressable
          key={swatch}
          onPress={() => onChange(swatch)}
          accessibilityLabel={`Color ${swatch}`}
          hitSlop={3}
          style={[
            styles.swatchRing,
            color.toLowerCase() === swatch && styles.swatchRingActive,
          ]}
        >
          <View style={[styles.swatch, { backgroundColor: swatch }]} />
        </Pressable>
      ))}
      <ColorWell color={color} onChange={onChange} />
    </View>
  );
}

function SizeSlider({
  label,
  value,
  min,
  max,
  step,
  percent,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  percent?: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <View style={styles.sliderBlock}>
      <Text style={styles.sliderLabel}>
        {label}{" "}
        <Text style={styles.sliderValue}>
          {percent ? `${Math.round(value * 100)}%` : String(value)}
        </Text>
      </Text>
      <Host style={styles.slider} colorScheme="dark">
        <Slider
          value={value}
          min={min}
          max={max}
          step={step}
          onValueChange={onChange}
        />
      </Host>
    </View>
  );
}

function Chip({
  label,
  active,
  onPress,
  large,
  italic,
  accessibilityLabel,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  large?: boolean;
  italic?: boolean;
  accessibilityLabel?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected: active }}
      hitSlop={3}
      style={({ pressed }) => [
        styles.chip,
        active && styles.chipActive,
        pressed && { opacity: 0.6 },
      ]}
    >
      <Text
        style={[
          styles.chipText,
          large && styles.chipTextLarge,
          italic && styles.chipTextDynamic,
          active && styles.chipTextActive,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  topBarWrap: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    paddingBottom: 10,
    gap: 8,
    backgroundColor: BAR_BG,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  toolRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 8,
  },
  barDivider: {
    width: StyleSheet.hairlineWidth,
    height: 22,
    marginHorizontal: 2,
    backgroundColor: "rgba(255,255,255,0.3)",
  },
  titleBlock: { flex: 1, paddingHorizontal: 6 },
  title: { color: "#fff", fontSize: 16, fontWeight: "600" },
  subtitle: {
    color: "#aeaeb2",
    fontSize: 12,
    fontVariant: ["tabular-nums"],
    marginTop: 1,
  },
  round: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.14)",
  },
  roundActive: { backgroundColor: "#fff" },
  closePill: {
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 18,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#fff",
  },
  closeText: { color: "#000", fontSize: 15, fontWeight: "700" },
  toolbarWrap: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    gap: 8,
  },
  options: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    alignItems: "center",
    gap: 14,
    rowGap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 22,
    borderCurve: "continuous",
    backgroundColor: BAR_BG,
    maxWidth: "96%",
  },
  glyph: { fontSize: 22, lineHeight: 26, fontWeight: "500" },
  stampGlyph: { fontSize: 17, fontStyle: "italic", fontWeight: "800", fontFamily: "Times New Roman" },
  chipTextDynamic: { fontStyle: "italic", fontWeight: "800", fontFamily: "Times New Roman", fontSize: 17 },
  toolDot: {
    position: "absolute",
    bottom: 2,
    width: 8,
    height: 8,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.7)",
  },
  colorRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  sliderBlock: { gap: 2 },
  sliderLabel: { color: "#aeaeb2", fontSize: 12 },
  sliderValue: { color: "#fff", fontVariant: ["tabular-nums"] },
  slider: { width: 140, height: 30 },
  chips: { flexDirection: "row", gap: 6 },
  layerList: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  layerItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  layerHint: { color: "#aeaeb2", fontSize: 12, width: "100%", textAlign: "center" },
  chip: {
    minWidth: 40,
    height: 32,
    paddingHorizontal: 10,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.14)",
  },
  chipActive: { backgroundColor: "#fff" },
  chipText: { color: "#fff", fontSize: 14, fontWeight: "500" },
  chipTextLarge: { fontSize: 22, lineHeight: 26 },
  chipTextActive: { color: "#000" },
  hint: { color: "#aeaeb2", fontSize: 12, maxWidth: 260 },
  eraserPreviewBox: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  eraserPreview: {
    borderWidth: 1.5,
    borderColor: "#fff",
    backgroundColor: "rgba(255,255,255,0.2)",
  },
  toolbar: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    alignItems: "center",
    rowGap: 10,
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
  swatch: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.3)",
  },
  divider: {
    width: StyleSheet.hairlineWidth,
    height: 24,
    backgroundColor: "rgba(255,255,255,0.3)",
  },
  done: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 16,
    backgroundColor: "#0a84ff",
  },
  doneText: { color: "#fff", fontWeight: "600", fontSize: 15 },
});
