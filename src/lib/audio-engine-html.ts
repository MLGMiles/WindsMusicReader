/**
 * A small web page, run in a hidden WebView, that does the app's audio with the Web Audio API:
 * metronome clicks (scheduled ahead on the audio clock, so they stay steady even at 500 BPM)
 * in several sounds or the user's own, the drone, the timer alarm, pitch detection from the
 * microphone for the tuner, and converting and trimming sound files the user adds.
 *
 * React Native calls `window.engine.*`; the page posts { type: "ready" | "beat" | "pitch" |
 * "micError" | "converted" | "convertError" }.
 */
export const AUDIO_ENGINE_HTML = `<!DOCTYPE html>
<html><head><meta charset="utf-8"></head><body><script>
const post = (type, data = {}) => window.ReactNativeWebView?.postMessage(JSON.stringify({ type, ...data }));
let ctx = null;
const met = { running: false, bpm: 100, beats: 4, next: 0, beat: 0, timer: null, sound: "click" };
const tuner = { stream: null, source: null, analyser: null, buf: null, timer: null };
const drone = { master: null, oscs: [], freq: 440, volume: 0.5 };
const customBuffers = {};
let alarmTimer = null;
let noise = null;
/** The metronome's own volume control; its sounds play through it. */
let metOut = null;
let metVolume = 0.8;
/** Where envelope() sends sound: the metronome's volume while a click is made, else straight out. */
let soundTarget = null;

function metronomeOut() {
  if (!metOut) {
    metOut = ctx.createGain();
    metOut.gain.value = metVolume;
    metOut.connect(ctx.destination);
  }
  return metOut;
}

/** Playback ignores the ring/silent switch (like a music app); the tuner also records. */
function setSession() {
  try {
    if (navigator.audioSession)
      navigator.audioSession.type = tuner.stream
        ? "play-and-record"
        : met.running || alarmTimer || drone.master
          ? "playback"
          : "auto";
  } catch (e) {}
}

function audio() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state !== "running") ctx.resume().catch(() => {});
  return ctx;
}

const base64ToBytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
function bytesToBase64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** A gain node that rises to \`peak\` at \`time\` and dies away over \`length\` seconds. */
function envelope(time, peak, length) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, time);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), time + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, time + length);
  g.connect(soundTarget ?? ctx.destination);
  return g;
}

function osc(type, freq, time, length, into) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  o.connect(into);
  o.start(time);
  o.stop(time + length + 0.03);
  return o;
}

function noiseSource(time, length, into) {
  if (!noise) {
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.connect(into);
  src.start(time);
  src.stop(time + length + 0.03);
}

function filter(type, freq, q, into) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  f.connect(into);
  return f;
}

/** One metronome sound; the first beat of a bar is accented (louder and higher). */
function playSound(sound, time, accent) {
  soundTarget = metronomeOut();
  try {
    makeSound(sound, time, accent);
  } finally {
    soundTarget = null;
  }
}

function makeSound(sound, time, accent) {
  const v = accent ? 1 : 0.6;
  const up = accent ? 1.25 : 1;
  switch (sound) {
    case "beep":
      osc("square", 880 * up, time, 0.08, envelope(time, 0.3 * v, 0.08));
      break;
    case "woodblock": {
      const g = envelope(time, 0.9 * v, 0.07);
      osc("sine", 880 * up, time, 0.07, g);
      osc("triangle", 1760 * up, time, 0.03, envelope(time, 0.25 * v, 0.03));
      break;
    }
    case "clave":
      osc("sine", 2500 * up, time, 0.05, envelope(time, 0.8 * v, 0.05));
      break;
    case "cowbell": {
      const g = envelope(time, 0.5 * v, 0.3);
      const bp = filter("bandpass", 800 * up, 1.2, g);
      osc("square", 540 * up, time, 0.3, bp);
      osc("square", 800 * up, time, 0.3, bp);
      break;
    }
    case "hihat":
      noiseSource(time, 0.09, filter("highpass", 7000, 0.7, envelope(time, 0.6 * v, accent ? 0.09 : 0.05)));
      break;
    case "rimshot":
      noiseSource(time, 0.05, filter("bandpass", 1800 * up, 2, envelope(time, 0.9 * v, 0.05)));
      osc("triangle", 420 * up, time, 0.04, envelope(time, 0.5 * v, 0.04));
      break;
    case "click":
      osc("sine", accent ? 1760 : 1100, time, 0.05, envelope(time, accent ? 0.9 : 0.55, 0.045));
      break;
    default: {
      const buffer = customBuffers[sound];
      if (!buffer) return makeSound("click", time, accent); // not on this device
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = accent ? 1.12 : 1;
      const g = ctx.createGain();
      g.gain.value = v;
      src.connect(g).connect(metronomeOut());
      src.start(time);
    }
  }
}

function schedule() {
  const lookahead = Math.max(0.12, Math.min(0.3, 60 / met.bpm));
  while (met.next < ctx.currentTime + lookahead) {
    const beat = met.beat % met.beats;
    playSound(met.sound, met.next, met.beats > 1 && beat === 0);
    const delay = Math.max(0, (met.next - ctx.currentTime) * 1000);
    setTimeout(() => met.running && post("beat", { beat }), delay);
    met.beat += 1;
    met.next += 60 / met.bpm;
  }
}

function autoCorrelate(buf, rate) {
  let size = buf.length;
  let rms = 0;
  for (let i = 0; i < size; i++) rms += buf[i] * buf[i];
  rms = Math.sqrt(rms / size);
  if (rms < 0.008) return { freq: -1, level: rms };
  // Trim the quiet ends so the correlation sees whole cycles.
  let r1 = 0, r2 = size - 1;
  let peak = 0;
  for (let i = 0; i < size; i++) peak = Math.max(peak, Math.abs(buf[i]));
  const threshold = 0.2 * peak;
  for (let i = 0; i < size / 2; i++) if (Math.abs(buf[i]) < threshold) { r1 = i; break; }
  for (let i = 1; i < size / 2; i++) if (Math.abs(buf[size - i]) < threshold) { r2 = size - i; break; }
  const b = buf.slice(r1, r2);
  size = b.length;
  // Lags for 30 Hz to 4200 Hz.
  const maxLag = Math.min(size - 1, Math.ceil(rate / 30));
  const c = new Float32Array(maxLag + 1);
  for (let lag = 0; lag <= maxLag; lag++) {
    let sum = 0;
    for (let j = 0; j < size - lag; j++) sum += b[j] * b[j + lag];
    c[lag] = sum;
  }
  let d = 0;
  while (d < maxLag && c[d] > c[d + 1]) d++;
  let best = -1, bestLag = -1;
  for (let i = Math.max(d, Math.floor(rate / 4200)); i <= maxLag; i++) if (c[i] > best) { best = c[i]; bestLag = i; }
  if (bestLag <= 0 || best < c[0] * 0.3) return { freq: -1, level: rms };
  let t0 = bestLag;
  if (t0 > 0 && t0 < maxLag) {
    const x1 = c[t0 - 1], x2 = c[t0], x3 = c[t0 + 1];
    const a = (x1 + x3 - 2 * x2) / 2, bb = (x3 - x1) / 2;
    if (a) t0 = t0 - bb / (2 * a);
  }
  return { freq: rate / t0, level: rms };
}

/** 16-bit mono WAV of a mono sample array. */
function encodeWav(samples, rate) {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const text = (offset, s) => { for (let i = 0; i < s.length; i++) bytes[offset + i] = s.charCodeAt(i); };
  text(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
  }
  return bytes;
}

window.engine = {
  startMetronome(bpm, beats) {
    this.setTempo(bpm, beats);
    if (met.running || !(met.bpm > 0)) return;
    audio();
    met.running = true;
    setSession();
    met.beat = 0;
    met.next = ctx.currentTime + 0.08;
    schedule();
    met.timer = setInterval(schedule, 25);
  },
  stopMetronome() {
    met.running = false;
    clearInterval(met.timer);
    met.timer = null;
    setSession();
  },
  setTempo(bpm, beats) {
    if (typeof beats === "number" && beats >= 1) met.beats = Math.round(beats);
    if (typeof bpm === "number") {
      met.bpm = bpm;
      if (!(bpm > 0)) this.stopMetronome();
    }
  },
  /** 0 to 1. */
  setMetronomeVolume(volume) {
    metVolume = Math.max(0, Math.min(1, volume));
    if (metOut) metOut.gain.setTargetAtTime(metVolume, ctx.currentTime, 0.03);
  },
  setSound(sound) {
    met.sound = sound || "click";
  },
  /** Loads a custom sound (WAV, base64) so the metronome can play it. */
  async loadSound(id, base64) {
    try {
      audio();
      customBuffers[id] = await ctx.decodeAudioData(base64ToBytes(base64).buffer);
    } catch (e) {}
  },
  preview(sound) {
    audio();
    playSound(sound, ctx.currentTime + 0.05, false);
  },
  /**
   * Turns any audio file the device can play (MP3, M4A, AAC, WAV, AIFF, CAF…) into a short
   * mono WAV: leading silence cut, at most \`maxSeconds\` long, with a quick fade at the end.
   */
  async convertSound(requestId, base64, maxSeconds) {
    try {
      audio();
      const decoded = await ctx.decodeAudioData(base64ToBytes(base64).buffer);
      const rate = decoded.sampleRate;
      const mono = new Float32Array(decoded.length);
      for (let c = 0; c < decoded.numberOfChannels; c++) {
        const data = decoded.getChannelData(c);
        for (let i = 0; i < data.length; i++) mono[i] += data[i] / decoded.numberOfChannels;
      }
      let peak = 0;
      for (let i = 0; i < mono.length; i++) peak = Math.max(peak, Math.abs(mono[i]));
      if (peak < 0.001) throw new Error("The file is silent.");
      let start = 0;
      while (start < mono.length && Math.abs(mono[start]) < peak * 0.05) start++;
      start = Math.max(0, start - Math.round(rate * 0.003));
      const maxLength = Math.round(rate * maxSeconds);
      const end = Math.min(mono.length, start + maxLength);
      const out = mono.slice(start, end);
      // Bring quiet files up to a usable level.
      const gain = Math.min(4, 0.9 / peak);
      for (let i = 0; i < out.length; i++) out[i] *= gain;
      const fade = Math.min(out.length, Math.round(rate * 0.02));
      for (let i = 0; i < fade; i++) out[out.length - 1 - i] *= i / fade;
      post("converted", {
        requestId,
        wav: bytesToBase64(encodeWav(out, rate)),
        seconds: out.length / rate,
        originalSeconds: decoded.duration,
        trimmed: mono.length - start > maxLength,
      });
    } catch (error) {
      post("convertError", { requestId, message: String(error?.message ?? error) });
    }
  },
  startDrone(freq, volume) {
    audio();
    if (drone.master) return this.setDrone(freq, volume);
    drone.freq = freq;
    drone.volume = volume;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, ctx.currentTime);
    master.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume * 0.35), ctx.currentTime + 0.3);
    master.connect(ctx.destination);
    // A soft organ-like tone: the note with a few quiet overtones and a slightly detuned twin.
    const parts = [
      [1, 1, 0], [1, 0.5, 2], [2, 0.28, 0], [3, 0.12, 0], [4, 0.05, 0],
    ];
    drone.oscs = parts.map(([multiple, level, cents]) => {
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.value = freq * multiple;
      o.detune.value = cents;
      const g = ctx.createGain();
      g.gain.value = level;
      o.connect(g).connect(master);
      o.start();
      return { o, multiple };
    });
    drone.master = master;
    setSession();
  },
  setDrone(freq, volume) {
    if (!drone.master) return;
    const t = ctx.currentTime;
    if (typeof freq === "number") {
      drone.freq = freq;
      for (const { o, multiple } of drone.oscs) o.frequency.setTargetAtTime(freq * multiple, t, 0.03);
    }
    if (typeof volume === "number") {
      drone.volume = volume;
      drone.master.gain.setTargetAtTime(Math.max(0.0001, volume * 0.35), t, 0.05);
    }
  },
  stopDrone() {
    if (!drone.master) return;
    const { master, oscs } = drone;
    const t = ctx.currentTime;
    master.gain.cancelScheduledValues(t);
    master.gain.setTargetAtTime(0.0001, t, 0.08);
    for (const { o } of oscs) o.stop(t + 0.5);
    drone.master = null;
    drone.oscs = [];
    setTimeout(setSession, 600);
  },
  async startTuner() {
    if (tuner.stream) return;
    try {
      audio();
      tuner.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      setSession();
      tuner.source = ctx.createMediaStreamSource(tuner.stream);
      tuner.analyser = ctx.createAnalyser();
      tuner.analyser.fftSize = 4096;
      tuner.source.connect(tuner.analyser);
      tuner.buf = new Float32Array(tuner.analyser.fftSize);
      tuner.timer = setInterval(() => {
        tuner.analyser.getFloatTimeDomainData(tuner.buf);
        post("pitch", autoCorrelate(tuner.buf, ctx.sampleRate));
      }, 90);
    } catch (error) {
      tuner.stream = null;
      post("micError", { message: String(error?.message ?? error) });
    }
  },
  stopTuner() {
    clearInterval(tuner.timer);
    tuner.timer = null;
    tuner.source?.disconnect();
    tuner.stream?.getTracks().forEach((t) => t.stop());
    tuner.stream = null;
    setSession();
  },
  startAlarm() {
    if (alarmTimer) return;
    audio();
    const ring = () => {
      const t = ctx.currentTime + 0.05;
      for (let i = 0; i < 4; i++) osc("sine", 1318.5, t + i * 0.16, 0.12, envelope(t + i * 0.16, 0.8, 0.12));
    };
    alarmTimer = setInterval(ring, 1400);
    setSession();
    ring();
  },
  stopAlarm() {
    clearInterval(alarmTimer);
    alarmTimer = null;
    setSession();
  },
};
post("ready");
</script></body></html>`;
