import {
  createContext,
  type ReactNode,
  use,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { AppState, Platform, StyleSheet, View } from "react-native";
import {
  WebView as RNWebView,
  type WebViewMessageEvent,
} from "react-native-webview";

import { File } from "expo-file-system";

import { AUDIO_ENGINE_HTML } from "@/lib/audio-engine-html";
import { useLibrary } from "@/lib/library-context";
import {
  type CustomSound,
  deleteSound,
  newId,
  readSoundBase64,
  saveSound,
  type TunerKey,
} from "@/lib/storage";

const WebView = RNWebView<object>;
type WebViewHandle = InstanceType<typeof RNWebView<object>>;
// An https base URL makes the page a secure context, which the microphone needs.
const ENGINE_SOURCE = {
  html: AUDIO_ENGINE_HTML,
  baseUrl: "https://localhost/",
};

export type ToolWindow = "metronome" | "tuner" | "drone" | "timer" | "recorder";

/** Where a tool window sits: docked under the reader's top bar, or popped out (free to move and resize). */
export type WindowFrame = {
  floating: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
};

export const DEFAULT_FRAMES: Record<ToolWindow, WindowFrame> = {
  metronome: { floating: false, x: 0, y: 0, width: 300, height: 450 },
  tuner: { floating: false, x: 0, y: 0, width: 280, height: 250 },
  drone: { floating: false, x: 0, y: 0, width: 290, height: 300 },
  timer: { floating: false, x: 0, y: 0, width: 300, height: 330 },
  recorder: { floating: false, x: 0, y: 0, width: 300, height: 320 },
};

export type Pitch = { freq: number; level: number };

type TimerState =
  | { state: "idle" }
  | { state: "running"; endsAt: number; total: number }
  | { state: "paused"; remaining: number; total: number }
  | { state: "done" };

type ToolsValue = {
  open: Record<ToolWindow, boolean>;
  toggle: (tool: ToolWindow, open?: boolean) => void;
  frames: Record<ToolWindow, WindowFrame>;
  setFrame: (tool: ToolWindow, frame: WindowFrame) => void;

  metronome: { running: boolean; bpm: number; beats: number; beat: number };
  setBpm: (bpm: number) => void;
  setBeats: (beats: number) => void;
  startStopMetronome: () => void;

  pitch: Pitch | null;
  micError: string | null;

  drone: { playing: boolean };
  startStopDrone: () => void;

  /** Plays one metronome sound (a built-in name or "custom:<id>"). */
  previewSound: (sound: string) => void;
  /**
   * Adds a sound file as a metronome sound: converted to WAV and trimmed to MAX_SOUND_SECONDS
   * if longer. Resolves with the new sound, and whether it was trimmed.
   */
  importSound: (
    uri: string,
    name: string,
  ) => Promise<{
    sound: CustomSound;
    trimmed: boolean;
    originalSeconds: number;
  }>;
  removeSound: (id: string) => void;

  timer: TimerState;
  startTimer: (seconds: number) => void;
  pauseTimer: () => void;
  resumeTimer: () => void;
  cancelTimer: () => void;
  dismissTimer: () => void;
};

const ToolsContext = createContext<ToolsValue | null>(null);

/** Custom metronome sounds longer than this are cut down. */
export const MAX_SOUND_SECONDS = 1.5;
/** Files bigger than this aren't accepted as sounds (a whole song, most likely). */
const MAX_SOUND_FILE_BYTES = 25 * 1024 * 1024;

/** Semitones from the sounding pitch to the written note for each instrument key. */
export const KEY_SHIFT: Record<TunerKey, number> = {
  C: 0,
  Bb: 2,
  Eb: 9,
  F: 7,
  A: 3,
  G: 5,
  D: -2,
};

/** Frequency of a written note (0 = C … 11 = B) in an octave, for an instrument key and A4 tuning. */
export function droneFrequency(
  note: number,
  octave: number,
  key: TunerKey,
  a4: number,
) {
  const written = (octave + 1) * 12 + note;
  const concert = written - KEY_SHIFT[key];
  return a4 * 2 ** ((concert - 69) / 12);
}

export const MIN_BPM = 0;
export const MAX_BPM = 500;
export const clampBpm = (bpm: number) =>
  Math.round(Math.min(MAX_BPM, Math.max(MIN_BPM, bpm)) * 100) / 100;

/**
 * Metronome, tuner and timer: state, plus a hidden WebView that makes the sound and listens
 * to the microphone. Lives at the root so the metronome and timer keep going between screens.
 */
export function ToolsProvider({ children }: { children: ReactNode }) {
  const library = useLibrary();
  const {
    metronomeBpm,
    metronomeBeats,
    timerAlert,
    metronomeSound,
    customSounds,
    droneNote,
    droneOctave,
    droneVolume,
    tunerKey,
    tunerA4,
    metronomeVolume,
  } = library.settings;
  const engine = useRef<WebViewHandle>(null);
  /** Bumped to build a new engine web view after iOS closes the old one. */
  const [engineKey, setEngineKey] = useState(0);
  const engineReady = useRef(false);
  const queued = useRef<string[]>([]);

  const [open, setOpen] = useState<Record<ToolWindow, boolean>>({
    metronome: false,
    tuner: false,
    drone: false,
    timer: false,
    recorder: false,
  });
  const [dronePlaying, setDronePlaying] = useState(false);
  /** Sound conversions waiting for the engine's answer. */
  const conversions = useRef(
    new Map<
      string,
      {
        resolve: (r: {
          wav: string;
          seconds: number;
          originalSeconds: number;
          trimmed: boolean;
        }) => void;
        reject: (e: Error) => void;
      }
    >(),
  );
  const [frames, setFrames] = useState(DEFAULT_FRAMES);
  const [running, setRunning] = useState(false);
  const [bpm, setBpmState] = useState(metronomeBpm);
  const [beats, setBeatsState] = useState(metronomeBeats);
  const [beat, setBeat] = useState(-1);
  const [pitch, setPitch] = useState<Pitch | null>(null);
  const [micError, setMicError] = useState<string | null>(null);
  const [timer, setTimer] = useState<TimerState>({ state: "idle" });

  const run = (js: string) => {
    if (!engineReady.current) {
      queued.current.push(js);
      return;
    }
    engine.current?.injectJavaScript(`${js}; true;`);
  };

  // Remember the tempo, without writing the library file on every step of a slider drag.
  const saveTempo = useEffectEvent(() => {
    if (bpm !== metronomeBpm || beats !== metronomeBeats)
      library.updateSettings({ metronomeBpm: bpm, metronomeBeats: beats });
  });
  useEffect(() => {
    const t = setTimeout(saveTempo, 800);
    return () => clearTimeout(t);
  }, [bpm, beats]);

  const setBpm = (value: number) => {
    const next = clampBpm(value);
    setBpmState(next);
    run(`window.engine.setTempo(${next})`);
    if (!(next > 0) && running) {
      setRunning(false);
      setBeat(-1);
    }
  };
  const setBeats = (value: number) => {
    const next = Math.min(12, Math.max(1, Math.round(value)));
    setBeatsState(next);
    run(`window.engine.setTempo(undefined, ${next})`);
  };
  const startStopMetronome = () => {
    if (running) {
      run("window.engine.stopMetronome()");
      setRunning(false);
      setBeat(-1);
    } else if (bpm > 0) {
      run(`window.engine.startMetronome(${bpm}, ${beats})`);
      setRunning(true);
    }
  };

  // The metronome's sound, and the user's own sounds loaded into the engine.
  const loadSounds = useEffectEvent(async () => {
    for (const sound of customSounds) {
      const data = await readSoundBase64(sound.id);
      if (data)
        run(
          `window.engine.loadSound(${JSON.stringify(`custom:${sound.id}`)}, ${JSON.stringify(data)})`,
        );
    }
  });
  const customSoundIds = customSounds.map((s) => s.id).join(",");
  useEffect(() => {
    loadSounds();
  }, [customSoundIds]);
  useEffect(() => {
    run(`window.engine.setSound(${JSON.stringify(metronomeSound)})`);
  }, [metronomeSound]);
  useEffect(() => {
    run(`window.engine.setMetronomeVolume(${metronomeVolume})`);
  }, [metronomeVolume]);

  // The drone follows note, octave, volume, key and tuning changes while it plays.
  const droneFreq = droneFrequency(droneNote, droneOctave, tunerKey, tunerA4);
  useEffect(() => {
    if (dronePlaying)
      run(`window.engine.setDrone(${droneFreq}, ${droneVolume})`);
  }, [droneFreq, droneVolume, dronePlaying]);

  // The tuner listens only while its window is open.
  useEffect(() => {
    if (!open.tuner) return;
    run("window.engine.startTuner()");
    return () => {
      run("window.engine.stopTuner()");
      setPitch(null);
    };
  }, [open.tuner]);

  // Timer: fire when time is up (also checked when the app comes back to the foreground).
  const finishIfDue = useEffectEvent(() => {
    if (timer.state === "running" && Date.now() >= timer.endsAt) {
      setTimer({ state: "done" });
      if (timerAlert !== "visual") run("window.engine.startAlarm()");
    }
  });
  useEffect(() => {
    if (timer.state !== "running") return;
    const t = setTimeout(finishIfDue, Math.max(0, timer.endsAt - Date.now()));
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") finishIfDue();
    });
    return () => {
      clearTimeout(t);
      sub.remove();
    };
  }, [timer]);

  const onMessage = (event: WebViewMessageEvent) => {
    let message:
      | { type: "ready" }
      | { type: "beat"; beat: number }
      | { type: "pitch"; freq: number; level: number }
      | { type: "micError"; message: string }
      | {
          type: "converted";
          requestId: string;
          wav: string;
          seconds: number;
          originalSeconds: number;
          trimmed: boolean;
        }
      | { type: "convertError"; requestId: string; message: string };
    try {
      message = JSON.parse(event.nativeEvent.data);
    } catch {
      return;
    }
    switch (message.type) {
      case "ready":
        engineReady.current = true;
        for (const js of queued.current.splice(0))
          engine.current?.injectJavaScript(`${js}; true;`);
        break;
      case "beat":
        setBeat(message.beat);
        break;
      case "pitch":
        setPitch({ freq: message.freq, level: message.level });
        break;
      case "micError":
        setMicError(message.message);
        break;
      case "converted": {
        const waiting = conversions.current.get(message.requestId);
        conversions.current.delete(message.requestId);
        waiting?.resolve(message);
        break;
      }
      case "convertError": {
        const waiting = conversions.current.get(message.requestId);
        conversions.current.delete(message.requestId);
        waiting?.reject(new Error(message.message));
        break;
      }
    }
  };

  const value: ToolsValue = {
    open,
    toggle: (tool, next) => {
      if (tool === "tuner") setMicError(null);
      setOpen((current) => ({ ...current, [tool]: next ?? !current[tool] }));
    },
    frames,
    setFrame: (tool, frame) =>
      setFrames((current) => ({ ...current, [tool]: frame })),
    metronome: { running, bpm, beats, beat },
    setBpm,
    setBeats,
    startStopMetronome,
    pitch,
    micError,
    drone: { playing: dronePlaying },
    startStopDrone: () => {
      if (dronePlaying) {
        run("window.engine.stopDrone()");
        setDronePlaying(false);
      } else {
        run(`window.engine.startDrone(${droneFreq}, ${droneVolume})`);
        setDronePlaying(true);
      }
    },
    previewSound: (sound) =>
      run(`window.engine.preview(${JSON.stringify(sound)})`),
    importSound: async (uri, name) => {
      const file = new File(uri);
      if ((file.size ?? 0) > MAX_SOUND_FILE_BYTES)
        throw new Error(
          "That file is too big for a metronome sound. Choose a short clip (under 25 MB).",
        );
      const base64 = await file.base64();
      const requestId = newId();
      const result = await new Promise<{
        wav: string;
        seconds: number;
        originalSeconds: number;
        trimmed: boolean;
      }>((resolve, reject) => {
        conversions.current.set(requestId, { resolve, reject });
        run(
          `window.engine.convertSound(${JSON.stringify(requestId)}, ${JSON.stringify(base64)}, ${MAX_SOUND_SECONDS})`,
        );
        setTimeout(() => {
          if (conversions.current.delete(requestId))
            reject(new Error("Converting the sound took too long."));
        }, 30000);
      });
      const id = newId();
      await saveSound(id, result.wav);
      const sound: CustomSound = {
        id,
        name: name.replace(/\.[a-z0-9]{2,4}$/i, "").trim() || "My Sound",
        seconds: Math.round(result.seconds * 100) / 100,
      };
      library.updateSettings({ customSounds: [...customSounds, sound] });
      return {
        sound,
        trimmed: result.trimmed,
        originalSeconds: result.originalSeconds,
      };
    },
    removeSound: (id) => {
      deleteSound(id);
      library.updateSettings({
        customSounds: customSounds.filter((s) => s.id !== id),
        ...(metronomeSound === `custom:${id}`
          ? { metronomeSound: "click" }
          : {}),
      });
    },
    timer,
    startTimer: (seconds) => {
      if (seconds <= 0) return;
      setTimer({
        state: "running",
        endsAt: Date.now() + seconds * 1000,
        total: seconds,
      });
    },
    pauseTimer: () => {
      if (timer.state === "running")
        setTimer({
          state: "paused",
          remaining: Math.max(0, timer.endsAt - Date.now()),
          total: timer.total,
        });
    },
    resumeTimer: () => {
      if (timer.state === "paused")
        setTimer({
          state: "running",
          endsAt: Date.now() + timer.remaining,
          total: timer.total,
        });
    },
    cancelTimer: () => setTimer({ state: "idle" }),
    dismissTimer: () => {
      run("window.engine.stopAlarm()");
      setTimer({ state: "idle" });
    },
  };

  return (
    <ToolsContext value={value}>
      {children}
      {Platform.OS === "web" ? null : (
        <View style={styles.hidden} pointerEvents="none">
          <WebView
            key={engineKey}
            ref={engine}
            source={ENGINE_SOURCE}
            originWhitelist={["*"]}
            onMessage={onMessage}
            allowsInlineMediaPlayback
            mediaPlaybackRequiresUserAction={false}
            mediaCapturePermissionGrantType="grant"
            onContentProcessDidTerminate={() => {
              engineReady.current = false;
              setRunning(false);
              setDronePlaying(false);
              setEngineKey((k) => k + 1);
            }}
          />
        </View>
      )}
    </ToolsContext>
  );
}

export function useTools() {
  const value = use(ToolsContext);
  if (!value) throw new Error("useTools must be used inside <ToolsProvider>");
  return value;
}

const styles = StyleSheet.create({
  hidden: {
    position: "absolute",
    width: 1,
    height: 1,
    opacity: 0,
    left: -10,
    top: -10,
  },
});
