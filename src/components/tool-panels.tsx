import { Host, Picker, Slider } from "@expo/ui";
import { SymbolView } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import {
  type GestureResponderEvent,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { useLibrary } from "@/lib/library-context";
import {
  BUILT_IN_SOUNDS,
  type TimerAlert,
  tempoMarkingFor,
  type TunerKey,
} from "@/lib/storage";
import {
  clampBpm,
  KEY_SHIFT,
  MAX_BPM,
  type Pitch,
  useTools,
} from "@/lib/tools-context";

const ACCENT = "#0a84ff";

/** Maelzel's standard metronome markings: the only tempos the dial stops at. */
export const STANDARD_BPMS = [
  40, 42, 44, 46, 48, 50, 52, 54, 56, 58, 60, 63, 66, 69, 72, 76, 80, 84, 88, 92,
  96, 100, 104, 108, 112, 116, 120, 126, 132, 138, 144, 152, 160, 168, 176, 184,
  192, 200, 208,
];
const DIAL_LABELS = new Set([40, 60, 80, 100, 120, 144, 168, 208]);
/** The dial is a 270° arc, like a knob: from -135° (bottom left) to +135° (bottom right). */
const ARC = 270;

const formatBpm = (bpm: number) =>
  Number.isInteger(bpm) ? String(bpm) : bpm.toFixed(2).replace(/0$/, "");

const nearestStandard = (bpm: number) =>
  STANDARD_BPMS.reduce((best, value) =>
    Math.abs(value - bpm) < Math.abs(best - bpm) ? value : best,
  );

// ---------------------------------------------------------------------------
// Metronome

export function MetronomePanel({
  width,
  height,
}: {
  width: number;
  height: number;
}) {
  const tools = useTools();
  const library = useLibrary();
  const { metronomeControl, tempoMarkings, metronomeSound, customSounds } =
    library.settings;
  const { bpm, beats, beat, running } = tools.metronome;
  const marking = tempoMarkingFor(bpm, tempoMarkings);
  const controlsHeight = 190;
  const dialSize = Math.max(
    120,
    Math.min(width - 24, height - controlsHeight - 8),
  );

  return (
    <View style={styles.panel}>
      {metronomeControl === "dial" ? (
        <View style={styles.center}>
          <TempoDial
            size={dialSize}
            bpm={bpm}
            marking={marking}
            onChange={tools.setBpm}
          />
        </View>
      ) : (
        <View style={[styles.center, { gap: 10 }]}>
          <BpmNumber bpm={bpm} onChange={tools.setBpm} size={46} />
          <View style={styles.sliderRow}>
            <SmallButton
              icon="minus"
              label="Slower"
              onPress={() => tools.setBpm(Math.floor(bpm - 1e-9))}
            />
            <Host style={{ flex: 1, height: 36 }} colorScheme="dark">
              <Slider
                value={bpm}
                min={0}
                max={MAX_BPM}
                step={1}
                onValueChange={(value) => tools.setBpm(Math.round(value))}
              />
            </Host>
            <SmallButton
              icon="plus"
              label="Faster"
              onPress={() => tools.setBpm(Math.ceil(bpm + 1e-9))}
            />
          </View>
          <Text style={styles.marking}>{marking}</Text>
        </View>
      )}

      <BeatDots beats={beats} beat={running ? beat : -1} />

      <View style={styles.controlsRow}>
        <View style={styles.stepper}>
          <SmallButton
            icon="minus"
            label="Fewer beats in a bar"
            onPress={() => tools.setBeats(beats - 1)}
          />
          <Text style={styles.stepperText}>
            {beats === 1 ? "No accent" : `${beats}/bar`}
          </Text>
          <SmallButton
            icon="plus"
            label="More beats in a bar"
            onPress={() => tools.setBeats(beats + 1)}
          />
        </View>
        <Pressable
          onPress={tools.startStopMetronome}
          disabled={!(bpm > 0)}
          accessibilityRole="button"
          accessibilityLabel={running ? "Stop metronome" : "Start metronome"}
          style={({ pressed }) => [
            styles.playButton,
            running && styles.playButtonOn,
            (pressed || !(bpm > 0)) && { opacity: 0.6 },
          ]}
        >
          <SymbolView
            name={running ? "stop.fill" : "play.fill"}
            size={20}
            tintColor="#fff"
          />
        </Pressable>
        <Pressable
          onPress={() =>
            library.updateSettings({
              metronomeControl:
                metronomeControl === "dial" ? "slider" : "dial",
            })
          }
          accessibilityRole="button"
          accessibilityLabel={
            metronomeControl === "dial"
              ? "Switch to the slider"
              : "Switch to the dial"
          }
          style={({ pressed }) => [styles.modeButton, pressed && { opacity: 0.6 }]}
        >
          <SymbolView
            name={metronomeControl === "dial" ? "slider.horizontal.3" : "dial.low"}
            size={15}
            tintColor="#fff"
          />
          <Text style={styles.modeText}>
            {metronomeControl === "dial" ? "Slider" : "Dial"}
          </Text>
        </Pressable>
      </View>
      <View style={styles.soundRow}>
        <Text style={styles.soundLabel}>Sound</Text>
        <Host matchContents colorScheme="dark">
          <Picker
            selectedValue={metronomeSound}
            onValueChange={(value: string) => {
              library.updateSettings({ metronomeSound: value });
              tools.previewSound(value);
            }}
            appearance="menu"
            accessibilityLabel="Metronome sound"
          >
            {[
              ...BUILT_IN_SOUNDS.map((b) => ({ value: b.id, label: b.label })),
              ...customSounds.map((c) => ({
                value: `custom:${c.id}`,
                label: c.name,
              })),
            ].map((item) => (
              <Picker.Item key={item.value} label={item.label} value={item.value} />
            ))}
          </Picker>
        </Host>
      </View>
      <VolumeRow
        value={library.settings.metronomeVolume}
        label="Metronome volume"
        onChange={(metronomeVolume) => library.updateSettings({ metronomeVolume })}
      />
    </View>
  );
}

/** A volume slider between a quiet and a loud speaker. */
function VolumeRow({
  value,
  label,
  onChange,
}: {
  value: number;
  label: string;
  onChange: (value: number) => void;
}) {
  return (
    <View style={styles.sliderRow} accessibilityLabel={label}>
      <SymbolView name="speaker.fill" size={14} tintColor="rgba(255,255,255,0.7)" />
      <Host style={{ flex: 1, height: 32 }} colorScheme="dark">
        <Slider
          value={value}
          min={0}
          max={1}
          onValueChange={(v) => onChange(Math.round(v * 100) / 100)}
        />
      </Host>
      <SymbolView name="speaker.wave.3.fill" size={14} tintColor="rgba(255,255,255,0.7)" />
    </View>
  );
}

// ---------------------------------------------------------------------------
// Drone

const DRONE_NOTES = ["C", "C♯/D♭", "D", "E♭", "E", "F", "F♯/G♭", "G", "A♭", "A", "B♭", "B"];
const DRONE_OCTAVES = [1, 2, 3, 4, 5, 6];

export function DronePanel({ height }: { width: number; height: number }) {
  const tools = useTools();
  const library = useLibrary();
  const { droneNote, droneOctave, droneVolume, tunerKey, tunerA4 } =
    library.settings;
  const playing = tools.drone.playing;
  const wheelHeight = Math.max(90, Math.min(150, height - 150));
  return (
    <View style={[styles.panel, { gap: 8 }]}>
      <View style={styles.wheels}>
        <View style={styles.wheelColumn}>
          <Host style={{ width: 110, height: wheelHeight }} colorScheme="dark">
            <Picker
              selectedValue={droneNote}
              onValueChange={(v: number) =>
                library.updateSettings({ droneNote: v })
              }
              appearance="wheel"
              accessibilityLabel="Drone note"
            >
              {DRONE_NOTES.map((name, i) => (
                <Picker.Item key={name} label={name} value={i} />
              ))}
            </Picker>
          </Host>
          <Text style={styles.wheelLabel}>note</Text>
        </View>
        <View style={styles.wheelColumn}>
          <Host style={{ width: 70, height: wheelHeight }} colorScheme="dark">
            <Picker
              selectedValue={droneOctave}
              onValueChange={(v: number) =>
                library.updateSettings({ droneOctave: v })
              }
              appearance="wheel"
              accessibilityLabel="Drone octave"
            >
              {DRONE_OCTAVES.map((o) => (
                <Picker.Item key={o} label={String(o)} value={o} />
              ))}
            </Picker>
          </Host>
          <Text style={styles.wheelLabel}>octave</Text>
        </View>
      </View>
      <VolumeRow
        value={droneVolume}
        label="Drone volume"
        onChange={(value) => library.updateSettings({ droneVolume: value })}
      />
      <View style={styles.controlsRow}>
        <Text style={styles.tunerSub}>
          {tunerKey === "C" ? "Concert pitch" : `Written for ${TUNER_KEY_LABELS[tunerKey]} instruments`}
          {"\n"}A4 = {tunerA4} Hz
        </Text>
        <Pressable
          onPress={tools.startStopDrone}
          accessibilityRole="button"
          accessibilityLabel={playing ? "Stop drone" : "Play drone"}
          style={({ pressed }) => [
            styles.playButton,
            playing && styles.playButtonOn,
            pressed && { opacity: 0.6 },
          ]}
        >
          <SymbolView
            name={playing ? "stop.fill" : "play.fill"}
            size={20}
            tintColor="#fff"
          />
        </Pressable>
      </View>
    </View>
  );
}

function BeatDots({ beats, beat }: { beats: number; beat: number }) {
  return (
    <View style={styles.dots} accessibilityElementsHidden>
      {Array.from({ length: beats }, (_, i) => (
        <View
          key={i}
          style={[
            styles.dot,
            i === 0 && beats > 1 && styles.dotAccent,
            i === beat && (i === 0 && beats > 1 ? styles.dotOnAccent : styles.dotOn),
          ]}
        />
      ))}
    </View>
  );
}

/** The BPM, which can be tapped to type an exact tempo (decimals allowed). */
function BpmNumber({
  bpm,
  onChange,
  size,
}: {
  bpm: number;
  onChange: (bpm: number) => void;
  size: number;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const commit = () => {
    if (editing === null) return;
    const value = Number(editing.replace(",", "."));
    if (editing.trim() !== "" && Number.isFinite(value)) onChange(clampBpm(value));
    setEditing(null);
  };
  if (editing !== null) {
    return (
      <View style={styles.editRow}>
        <TextInput
          value={editing}
          onChangeText={setEditing}
          onBlur={commit}
          onSubmitEditing={commit}
          autoFocus
          selectTextOnFocus
          keyboardType="decimal-pad"
          keyboardAppearance="dark"
          returnKeyType="done"
          style={[styles.bpmInput, { fontSize: size * 0.7 }]}
          accessibilityLabel="Beats per minute, 0 to 500"
        />
        <Pressable onPress={commit} hitSlop={8} accessibilityRole="button">
          <Text style={styles.setText}>Set</Text>
        </Pressable>
      </View>
    );
  }
  return (
    <Pressable
      onPress={() => setEditing(formatBpm(bpm))}
      accessibilityRole="button"
      accessibilityLabel={`${formatBpm(bpm)} beats per minute. Tap to type a tempo`}
      style={styles.bpmBlock}
    >
      <Text style={[styles.bpm, { fontSize: size }]}>{formatBpm(bpm)}</Text>
      <Text style={styles.bpmUnit}>BPM</Text>
    </Pressable>
  );
}

/**
 * A round dial that stops only at the standard metronome markings. Drag around the ring;
 * the middle shows the tempo and its marking, and the number can be tapped to type a tempo.
 */
function TempoDial({
  size,
  bpm,
  marking,
  onChange,
}: {
  size: number;
  bpm: number;
  marking: string;
  onChange: (bpm: number) => void;
}) {
  const radius = size / 2;
  const n = STANDARD_BPMS.length;
  const angleOf = (index: number) => -ARC / 2 + (index / (n - 1)) * ARC;
  const shown = Math.min(Math.max(bpm, STANDARD_BPMS[0]), STANDARD_BPMS[n - 1]);
  const currentIndex = STANDARD_BPMS.indexOf(nearestStandard(shown));

  // The dial's centre on screen, found when a drag starts (only read inside touch handlers).
  const center = useRef({ x: 0, y: 0 });
  const update = (pageX: number, pageY: number) => {
    const dx = pageX - center.current.x;
    const dy = pageY - center.current.y;
    // Clockwise from straight up, in degrees; in the gap at the bottom, the nearer end.
    const angle = Math.min(
      ARC / 2,
      Math.max(-ARC / 2, (Math.atan2(dx, -dy) * 180) / Math.PI),
    );
    const index = Math.round(((angle + ARC / 2) / ARC) * (n - 1));
    const value = STANDARD_BPMS[Math.min(n - 1, Math.max(0, index))];
    if (value !== bpm) onChange(value);
  };
  const dialHandlers = {
    onStartShouldSetResponder: () => true,
    onMoveShouldSetResponder: () => true,
    onResponderTerminationRequest: () => false,
    onResponderGrant: (e: GestureResponderEvent) => {
      // The touch landed on the dial itself, so its location is relative to the dial.
      center.current = {
        x: e.nativeEvent.pageX - e.nativeEvent.locationX + radius,
        y: e.nativeEvent.pageY - e.nativeEvent.locationY + radius,
      };
      update(e.nativeEvent.pageX, e.nativeEvent.pageY);
    },
    onResponderMove: (e: GestureResponderEvent) =>
      update(e.nativeEvent.pageX, e.nativeEvent.pageY),
  };

  const knobAngle = angleOf(currentIndex);
  const ringInset = 16;
  return (
    <View
      style={[styles.dial, { width: size, height: size, borderRadius: radius }]}
      {...dialHandlers}
      accessibilityRole="adjustable"
      accessibilityLabel={`Tempo dial, ${formatBpm(bpm)} BPM`}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(event) => {
        const step = event.nativeEvent.actionName === "increment" ? 1 : -1;
        onChange(STANDARD_BPMS[Math.min(n - 1, Math.max(0, currentIndex + step))]);
      }}
    >
      {STANDARD_BPMS.map((value, i) => {
        const major = DIAL_LABELS.has(value);
        const active = i === currentIndex;
        return (
          <View
            key={value}
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              { transform: [{ rotate: `${angleOf(i)}deg` }] },
            ]}
          >
            <View
              style={{
                position: "absolute",
                top: 6,
                left: radius - (active ? 2 : 1),
                width: active ? 4 : 2,
                height: major ? 12 : 7,
                borderRadius: 2,
                backgroundColor: active
                  ? ACCENT
                  : major
                    ? "rgba(255,255,255,0.85)"
                    : "rgba(255,255,255,0.35)",
              }}
            />
            {major && size >= 170 ? (
              <Text
                style={[
                  styles.dialLabel,
                  { top: 20, left: radius - 16, width: 32 },
                ]}
              >
                {value}
              </Text>
            ) : null}
          </View>
        );
      })}
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          { transform: [{ rotate: `${knobAngle}deg` }] },
        ]}
      >
        <View
          style={[
            styles.knob,
            {
              top: size >= 170 ? 38 : 22,
              left: radius - 7,
            },
          ]}
        />
      </View>
      <View
        style={[
          styles.dialCenter,
          {
            width: size - ringInset * 2 - (size >= 170 ? 60 : 30),
            height: size - ringInset * 2 - (size >= 170 ? 60 : 30),
          },
        ]}
      >
        <BpmNumber bpm={bpm} onChange={onChange} size={Math.max(24, size * 0.2)} />
        <Text style={styles.marking} numberOfLines={1} adjustsFontSizeToFit>
          {marking}
        </Text>
      </View>
    </View>
  );
}

function SmallButton({
  icon,
  label,
  onPress,
}: {
  icon: React.ComponentProps<typeof SymbolView>["name"];
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={label}
      accessibilityRole="button"
      hitSlop={6}
      style={({ pressed }) => [styles.small, pressed && { opacity: 0.6 }]}
    >
      <SymbolView name={icon} size={15} tintColor="#fff" />
    </Pressable>
  );
}

// ---------------------------------------------------------------------------
// Tuner

const NOTE_NAMES = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];
export const TUNER_KEY_LABELS: Record<TunerKey, string> = {
  C: "C (Concert Pitch)",
  Bb: "B♭",
  Eb: "E♭",
  F: "F",
  A: "A",
  G: "G",
  D: "D",
};

/** Short menu labels for the Settings key picker: key plus its main instruments. */
export const TUNER_KEY_MENU: Record<TunerKey, string> = {
  C: "C – Concert Pitch",
  Bb: "B♭ – Trumpet, Clarinet",
  Eb: "E♭ – Alto & Bari Sax",
  F: "F – French Horn",
  A: "A – A Clarinet",
  G: "G – Alto Flute",
  D: "D – D Trumpet",
};

/** Instruments that read in each key, shown in the Settings menu. */
export const TUNER_KEY_INSTRUMENTS: Record<TunerKey, string> = {
  C: "Piano, Flute, Oboe, Bassoon, Violin, Viola, Cello, Bass, Guitar, Voice, Trombone, Euphonium (bass clef), Tuba",
  Bb: "Trumpet, Cornet, Clarinet, Bass Clarinet, Soprano Sax, Tenor Sax, Euphonium & Baritone (treble clef)",
  Eb: "Alto Sax, Baritone Sax, E♭ Clarinet, Alto Horn",
  F: "French Horn, English Horn, Mellophone",
  A: "A Clarinet",
  G: "Alto Flute",
  D: "D Trumpet",
};

function describePitch(freq: number, a4: number, key: TunerKey) {
  const midi = 69 + 12 * Math.log2(freq / a4);
  const nearest = Math.round(midi);
  const cents = Math.round((midi - nearest) * 100);
  const written = nearest + KEY_SHIFT[key];
  const name = NOTE_NAMES[((written % 12) + 12) % 12];
  const octave = Math.floor(written / 12) - 1;
  return { name, octave, cents };
}

export function TunerPanel({ height }: { width: number; height: number }) {
  const tools = useTools();
  const { tunerKey, tunerA4 } = useLibrary().settings;
  // Keeps the last note on screen briefly between readings, and smooths jitter.
  const [shown, setShown] = useState<{ freq: number; at: number } | null>(null);
  const recent = useRef<number[]>([]);
  const [now, setNow] = useState(() => Date.now());

  const pitch: Pitch | null = tools.pitch;
  useEffect(() => {
    if (!pitch) return;
    if (pitch.freq > 0) {
      recent.current = [...recent.current.slice(-4), pitch.freq];
      const sorted = [...recent.current].sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)];
      setShown({ freq: median, at: Date.now() });
    } else {
      recent.current = [];
    }
    setNow(Date.now());
  }, [pitch]);

  const fresh = shown && now - shown.at < 700;
  const info = fresh ? describePitch(shown.freq, tunerA4, tunerKey) : null;
  const inTune = info && Math.abs(info.cents) <= 5;
  const big = Math.max(36, Math.min(72, height * 0.32));

  if (tools.micError) {
    return (
      <View style={[styles.panel, styles.center]}>
        <SymbolView name="mic.slash" size={30} tintColor="#ff9f0a" />
        <Text style={styles.hint}>
          The tuner can’t use the microphone. Allow microphone access for this
          app in the Settings app (Privacy & Security → Microphone), then close
          and reopen the tuner.
        </Text>
      </View>
    );
  }

  return (
    <View style={[styles.panel, styles.center, { gap: 8 }]}>
      <Text
        style={[
          styles.note,
          { fontSize: big, color: info ? (inTune ? "#30d158" : "#fff") : "rgba(255,255,255,0.3)" },
        ]}
      >
        {info ? info.name : "–"}
        {info ? <Text style={styles.octave}>{info.octave}</Text> : null}
      </Text>
      <CentsMeter cents={info?.cents ?? null} />
      <Text style={styles.tunerInfo}>
        {info
          ? `${info.cents > 0 ? "+" : ""}${info.cents} cents · ${shown!.freq.toFixed(1)} Hz`
          : "Play a note"}
      </Text>
      <Text style={styles.tunerSub}>
        {tunerKey === "C" ? "Concert pitch" : `${TUNER_KEY_LABELS[tunerKey]} instrument`}{" "}
        · A4 = {tunerA4} Hz
      </Text>
    </View>
  );
}

function CentsMeter({ cents }: { cents: number | null }) {
  const [width, setWidth] = useState(0);
  const position =
    cents === null ? 0.5 : 0.5 + Math.max(-50, Math.min(50, cents)) / 100;
  const color =
    cents === null ? "transparent" : Math.abs(cents) <= 5 ? "#30d158" : Math.abs(cents) <= 15 ? "#ffd60a" : "#ff453a";
  return (
    <View
      style={styles.meter}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessibilityLabel={
        cents === null
          ? "No note"
          : cents === 0
            ? "In tune"
            : `${Math.abs(cents)} cents ${cents > 0 ? "sharp" : "flat"}`
      }
    >
      <View style={styles.meterZone} />
      <View style={styles.meterCenter} />
      <Text style={[styles.meterLabel, { left: 4 }]}>♭</Text>
      <Text style={[styles.meterLabel, { right: 4 }]}>♯</Text>
      {cents !== null ? (
        <View
          style={[
            styles.needle,
            { backgroundColor: color, left: position * width - 2 },
          ]}
        />
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Timer

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = Array.from({ length: 60 }, (_, i) => i);
export const TIMER_ALERT_LABELS: Record<TimerAlert, string> = {
  visual: "Flash the Screen",
  sound: "Play a Sound",
  both: "Flash and Sound",
};

const two = (n: number) => String(n).padStart(2, "0");
function formatRemaining(ms: number) {
  const total = Math.ceil(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

export function TimerPanel({ width }: { width: number; height: number }) {
  const tools = useTools();
  const library = useLibrary();
  const { timer } = tools;
  const [hours, setHours] = useState(0);
  const [minutes, setMinutes] = useState(5);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (timer.state !== "running") return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [timer.state]);

  if (timer.state === "running" || timer.state === "paused") {
    const remaining =
      timer.state === "running"
        ? Math.max(0, timer.endsAt - now)
        : timer.remaining;
    const progress = 1 - remaining / (timer.total * 1000);
    return (
      <View style={[styles.panel, styles.center, { gap: 14 }]}>
        <Text style={[styles.countdown, { fontSize: Math.min(56, width / 5) }]}>
          {formatRemaining(remaining)}
        </Text>
        <View style={styles.progressTrack}>
          <View
            style={[
              styles.progressFill,
              { width: `${Math.min(100, Math.max(0, progress * 100))}%` },
            ]}
          />
        </View>
        <View style={styles.timerButtons}>
          <TextButton label="Cancel" onPress={tools.cancelTimer} />
          <TextButton
            label={timer.state === "running" ? "Pause" : "Resume"}
            primary
            onPress={
              timer.state === "running" ? tools.pauseTimer : tools.resumeTimer
            }
          />
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.panel, { gap: 8 }]}>
      <View style={styles.wheels}>
        <View style={styles.wheelColumn}>
          <Host style={{ width: 80, height: 130 }} colorScheme="dark">
            <Picker
              selectedValue={hours}
              onValueChange={(v: number) => setHours(v)}
              appearance="wheel"
              accessibilityLabel="Hours"
            >
              {HOURS.map((h) => (
                <Picker.Item key={h} label={String(h)} value={h} />
              ))}
            </Picker>
          </Host>
          <Text style={styles.wheelLabel}>hours</Text>
        </View>
        <View style={styles.wheelColumn}>
          <Host style={{ width: 80, height: 130 }} colorScheme="dark">
            <Picker
              selectedValue={minutes}
              onValueChange={(v: number) => setMinutes(v)}
              appearance="wheel"
              accessibilityLabel="Minutes"
            >
              {MINUTES.map((m) => (
                <Picker.Item key={m} label={two(m)} value={m} />
              ))}
            </Picker>
          </Host>
          <Text style={styles.wheelLabel}>min</Text>
        </View>
      </View>
      <View style={styles.alertRow}>
        <Text style={styles.alertLabel}>When done</Text>
        <Host matchContents colorScheme="dark">
          <Picker
            selectedValue={library.settings.timerAlert}
            onValueChange={(value: TimerAlert) =>
              library.updateSettings({ timerAlert: value })
            }
            appearance="menu"
            accessibilityLabel="When the timer is done"
          >
            {(Object.keys(TIMER_ALERT_LABELS) as TimerAlert[]).map((key) => (
              <Picker.Item key={key} label={TIMER_ALERT_LABELS[key]} value={key} />
            ))}
          </Picker>
        </Host>
      </View>
      <View style={styles.timerButtons}>
        <TextButton
          label="Start"
          primary
          disabled={hours === 0 && minutes === 0}
          onPress={() => tools.startTimer(hours * 3600 + minutes * 60)}
        />
      </View>
    </View>
  );
}

function TextButton({
  label,
  onPress,
  primary,
  disabled,
}: {
  label: string;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.textButton,
        primary && styles.textButtonPrimary,
        (pressed || disabled) && { opacity: disabled ? 0.4 : 0.7 },
      ]}
    >
      <Text style={styles.textButtonLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  panel: { flex: 1, padding: 12, paddingBottom: 26 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  sliderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    alignSelf: "stretch",
  },
  marking: {
    color: "rgba(255,255,255,0.75)",
    fontSize: 15,
    fontStyle: "italic",
    fontWeight: "500",
  },
  dots: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 8,
    marginVertical: 8,
    flexWrap: "wrap",
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: "rgba(255,255,255,0.2)",
  },
  dotAccent: { borderWidth: 1.5, borderColor: "rgba(255,159,10,0.8)" },
  dotOn: { backgroundColor: ACCENT },
  dotOnAccent: { backgroundColor: "#ff9f0a" },
  controlsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  stepper: { flexDirection: "row", alignItems: "center", gap: 6 },
  stepperText: {
    color: "#fff",
    fontSize: 13,
    minWidth: 62,
    textAlign: "center",
    fontVariant: ["tabular-nums"],
  },
  playButton: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: ACCENT,
    alignItems: "center",
    justifyContent: "center",
  },
  playButtonOn: { backgroundColor: "#ff453a" },
  modeButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    height: 32,
    paddingHorizontal: 10,
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.14)",
  },
  modeText: { color: "#fff", fontSize: 13, fontWeight: "600" },
  soundRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 8,
  },
  soundLabel: { color: "rgba(255,255,255,0.8)", fontSize: 14 },
  small: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  bpmBlock: { alignItems: "center" },
  bpm: {
    color: "#fff",
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  bpmUnit: {
    color: "rgba(255,255,255,0.55)",
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 1,
    marginTop: -2,
  },
  editRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  bpmInput: {
    color: "#fff",
    fontWeight: "700",
    minWidth: 90,
    textAlign: "center",
    borderBottomWidth: 2,
    borderBottomColor: ACCENT,
    paddingVertical: 2,
  },
  setText: { color: ACCENT, fontSize: 16, fontWeight: "600" },
  dial: {
    backgroundColor: "rgba(255,255,255,0.06)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
  },
  dialLabel: {
    position: "absolute",
    color: "rgba(255,255,255,0.6)",
    fontSize: 10,
    textAlign: "center",
  },
  knob: {
    position: "absolute",
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: ACCENT,
    boxShadow: "0 0 8px rgba(10,132,255,0.8)",
  },
  dialCenter: {
    position: "absolute",
    alignSelf: "center",
    top: "50%",
    left: "50%",
    transform: [{ translateX: "-50%" }, { translateY: "-50%" }],
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  hint: {
    color: "rgba(255,255,255,0.8)",
    fontSize: 13,
    textAlign: "center",
    marginTop: 8,
  },
  note: { fontWeight: "700", fontVariant: ["tabular-nums"] },
  octave: { fontSize: 20, color: "rgba(255,255,255,0.6)" },
  tunerInfo: {
    color: "rgba(255,255,255,0.85)",
    fontSize: 13,
    fontVariant: ["tabular-nums"],
  },
  tunerSub: { color: "rgba(255,255,255,0.5)", fontSize: 11 },
  meter: {
    alignSelf: "stretch",
    height: 26,
    borderRadius: 6,
    backgroundColor: "rgba(255,255,255,0.08)",
    justifyContent: "center",
  },
  meterZone: {
    position: "absolute",
    left: "45%",
    width: "10%",
    top: 0,
    bottom: 0,
    backgroundColor: "rgba(48,209,88,0.2)",
  },
  meterCenter: {
    position: "absolute",
    left: "50%",
    width: 1,
    top: 0,
    bottom: 0,
    backgroundColor: "rgba(255,255,255,0.6)",
  },
  meterLabel: {
    position: "absolute",
    color: "rgba(255,255,255,0.5)",
    fontSize: 14,
  },
  needle: {
    position: "absolute",
    width: 4,
    top: 2,
    bottom: 2,
    borderRadius: 2,
  },
  countdown: {
    color: "#fff",
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  progressTrack: {
    alignSelf: "stretch",
    height: 6,
    borderRadius: 3,
    backgroundColor: "rgba(255,255,255,0.12)",
    overflow: "hidden",
  },
  progressFill: { height: "100%", backgroundColor: ACCENT },
  timerButtons: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 12,
  },
  textButton: {
    paddingHorizontal: 22,
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.14)",
  },
  textButtonPrimary: { backgroundColor: ACCENT },
  textButtonLabel: { color: "#fff", fontSize: 16, fontWeight: "600" },
  wheels: { flexDirection: "row", justifyContent: "center", gap: 8 },
  wheelColumn: { alignItems: "center" },
  wheelLabel: { color: "rgba(255,255,255,0.6)", fontSize: 12 },
  alertRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  alertLabel: { color: "rgba(255,255,255,0.8)", fontSize: 14 },
});
